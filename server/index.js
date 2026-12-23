#!/usr/bin/env node
/* ═══ Servidor do Book Técnico (npm run dev) ═══
 * Sem dependências obrigatórias: Node 22.5+ (SQLite nativo). O driver "mongodb" só é usado com o MongoDB.
 *  - Serve o app (index.html, css/, js/, assets/)
 *  - API REST que grava os books no banco escolhido: SQLite (padrão) ou MongoDB
 *  - Conectores que puxam inventário direto das clouds (server/cloud/*)
 *
 *   PORT=5173 HOST=127.0.0.1 npm run dev
 *
 * Integrações: OCI, AWS, Azure, GCP (inventário) · Zabbix (capacidade) · GLPI (chamados).
 *
 * Por padrão escuta só em 127.0.0.1 (esta máquina). Para a equipe acessar pela rede,
 * use HOST=0.0.0.0 — e lembre que as credenciais de cloud ficam neste servidor.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const localApp = require('./local');
localApp.applyEnv(); // app local (BOOK_LOCAL=1): pasta de dados, SQLite e arquivo do banco antes de carregar o armazenamento
const LOCAL = localApp.LOCAL;
const storage = require('./storage');
const { httpError, clientIp } = require('./storage/common');
const cloud = require('./cloud');
const msUser0 = require('./cloud/ms-user'); // Azure, Microsoft 365, Entra ID… com a conta da pessoa
const ssoUser = require('./cloud/sso-user'); // AWS (IAM Identity Center) e OCI (login pelo navegador) com a conta da pessoa
/** Login da pessoa: escolhe o módulo pelo tipo do provedor (Microsoft ou AWS/OCI). */
const msUser = {
  pick: (t) => (msUser0.supports(t) ? msUser0 : ssoUser.supports(t) ? ssoUser : null),
  supports: (t) => !!msUser.pick(t),
  start: (o) => msUser.pick(o.type).start(o),
  status: (id, who) => (ssoUser.has(id) ? ssoUser : msUser0).status(id, who),
  cancel: (id, who) => { msUser0.cancel(id, who); ssoUser.cancel(id, who); },
  info: (who, cl, conn, t, cfg) => (msUser.pick(t) ? msUser.pick(t).info(who, cl, conn, t, cfg) : null),
  logout: async (who, cl, conn, cfg) => { await msUser0.logout(who, cl, conn, cfg); await ssoUser.logout(who, cl, conn, cfg); },
  attach: (who, cl, conn, t, cfg) => (msUser.pick(t) ? msUser.pick(t).attach(who, cl, conn, t, cfg) : cfg),
  canKeep: (t) => msUser0.supports(t) && msUser0.canKeep()
};
const imageFetch = require('./image-fetch'); // ícones da topologia por link
const glpiBrowser = require('./cloud/glpi-browser'); // GLPI pela sessão de outra aba do navegador
const glpiLogin = require('./cloud/glpi-login'); // GLPI: login numa janela dedicada (app local), sessão guardada no servidor
const snmpConn = require('./cloud/snmp'); // comunidades por storage (mascarar/restaurar nas conexões)
const pages = require('./html-include');
const auth = require('./auth');
const locks = require('./auth/locks');
const logs = require('./logs');
const trash = require('./trash');
const bookHistory = require('./book-history'); // versões e revisão (comentários) de cada book
const backup = require('./backup');
const mail = require('./mail');
const automation = require('./automation');
const bookCss = require('./book-css');
const blockDefaults = require('../js/data/block-defaults');
const { cleanTeam } = require('../js/core/book-history');

const PORT = Number(process.env.PORT) || 5173;
const HOST = process.env.HOST || '127.0.0.1';
const ROOT = path.join(__dirname, '..');
const PUBLIC = ['index.html', 'html', 'css', 'js', 'assets'];
const MAX_BODY = 150 * 1024 * 1024; // books com muitas imagens
const VERSION = require('../package.json').version;

const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.woff2': 'font/woff2' };

// ── helpers ───────────────────────────────────────────────
/** Cabeçalhos de segurança em todas as respostas. */
const SECURITY = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'SAMEORIGIN',
  'Referrer-Policy': 'same-origin',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()'
};
function send(res, status, data, headers = {}) {
  const body = typeof data === 'string' || Buffer.isBuffer(data) ? data : JSON.stringify(data);
  res.writeHead(status, Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, SECURITY, headers));
  res.end(res.req && res.req.method === 'HEAD' ? undefined : body);
}
/** Bloqueia escrita vinda de outro site (CSRF): o navegador sempre manda Origin em POST/PUT/DELETE. */
function sameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;            // curl, scripts e testes
  if (origin === 'null') return false; // página sandbox/arquivo tentando escrever
  try { return new URL(origin).host === req.headers.host; } catch (e) { return false; }
}
/** Só nesta máquina e sem login: a API só responde a endereços locais. Sem isso, um site aberto no navegador podia
 *  apontar o próprio domínio para 127.0.0.1 (DNS rebinding) e ler os books e as senhas das conexões.
 *  Outros nomes (ex.: proxy na mesma máquina): BOOK_ALLOWED_HOSTS=book.empresa.com,outro.local */
const ALLOWED_HOSTS = String(process.env.BOOK_ALLOWED_HOSTS || '').toLowerCase().split(',').map((x) => x.trim()).filter(Boolean);
function localHostOk(req) {
  const addr = server.address();
  if (auth.enabled() || !addr || !/^(127\.|::1$|::ffff:127\.)/.test(String(addr.address))) return true;
  const name = String(req.headers.host || '').toLowerCase().replace(/:\d+$/, '');
  return ['localhost', '127.0.0.1', '[::1]'].includes(name) || name.endsWith('.localhost') || ALLOWED_HOSTS.includes(name);
}
function readRaw(req, max = MAX_BODY) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > max) { reject(httpError(413, 'Conteúdo grande demais.')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}
function readBuffer(req, max = MAX_BODY) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > max) { reject(httpError(413, 'Arquivo grande demais.')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}
async function readBody(req) {
  const raw = await readRaw(req);
  let v;
  try { v = raw ? JSON.parse(raw) : {}; } catch (e) { throw httpError(400, 'JSON inválido.'); }
  // as rotas esperam um objeto: "null", número ou lista quebravam a leitura dos campos (erro 500)
  if (v === null || typeof v !== 'object' || Array.isArray(v)) throw httpError(400, 'O conteúdo precisa ser um objeto JSON.');
  return v;
}
/** Formulário HTML (application/x-www-form-urlencoded) — usado pela resposta SAML. */
async function readForm(req) { return Object.fromEntries(new URLSearchParams(await readRaw(req, 2 * 1024 * 1024))); }
function redirect(res, location, headers = {}) { res.writeHead(302, Object.assign({ Location: location, 'Cache-Control': 'no-store' }, SECURITY, headers)); res.end(); }
/** Página simples de erro de login (SAML volta direto para o servidor, não para o app). */
function loginErrorPage(res, msg) {
  const esc = String(msg).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  send(res, 401, `<!doctype html><meta charset="utf-8"><title>Login</title><body style="font-family:system-ui;max-width:520px;margin:12vh auto;padding:0 16px"><h2>Não foi possível entrar</h2><p>${esc}</p><p><a href="/">Voltar</a></p>`, { 'Content-Type': 'text/html; charset=utf-8' });
}

function serveStatic(req, res, pathname) {
  let rel;
  try { rel = decodeURIComponent(pathname).replace(/^\/+/, '') || 'index.html'; } catch (e) { return send(res, 400, 'Endereço inválido', { 'Content-Type': 'text/plain; charset=utf-8' }); }
  if (rel.includes('\0')) return send(res, 400, 'Endereço inválido', { 'Content-Type': 'text/plain; charset=utf-8' });
  // resolve ".." ANTES de conferir a pasta pública: "js/..%2fdata/…" começa com "js/", mas aponta para fora dela
  rel = path.posix.normalize(rel.replace(/\\/g, '/')).replace(/^\/+/, '');
  if (rel.split('/').includes('..') || rel.includes(':')) return send(res, 403, { error: 'Proibido' });
  if (!PUBLIC.some((p) => rel === p || rel.startsWith(p + '/'))) rel = 'index.html'; // URLs do app (?cliente=...) caem no index
  if (rel === 'index.html') {
    // monta a página com as partes de html/ (menu, header, paleta…)
    try { return send(res, 200, pages.build().replace(/\s*<script src="js\/core\/include\.js"><\/script>/, ''), { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-cache' }); }
    catch (e) { console.error(e); return send(res, 500, 'Erro ao montar a página: ' + e.message, { 'Content-Type': 'text/plain; charset=utf-8' }); }
  }
  const file = path.normalize(path.join(ROOT, rel));
  if (!PUBLIC.some((p) => file === path.join(ROOT, p) || file.startsWith(path.join(ROOT, p) + path.sep))) return send(res, 403, { error: 'Proibido' });
  fs.readFile(file, (err, buf) => {
    if (err) return send(res, 404, 'Não encontrado', { 'Content-Type': 'text/plain; charset=utf-8' });
    send(res, 200, buf, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
  });
}

// ── credenciais: nunca devolvemos segredos ao navegador ────
const SECRET = { oci: ['keyPem', 'passphrase'], aws: ['secretAccessKey', 'sessionToken'], azure: ['clientSecret'], gcp: ['serviceAccountJson'], vmware: ['password'], ovm: ['password'], zabbix: ['apiToken', 'password'], glpi: ['appToken', 'userToken', 'password'], wazuh: ['password', 'indexerPassword'], defender: ['clientSecret'], m365: ['clientSecret'], gws: ['serviceAccountJson'], snmp: ['community'], fortigate: ['apiToken'], pfsense: ['apiKey', 'password'], veeam: ['password'], commvault: ['password'],
  sophos: ['password'], meraki: ['apiKey'], proxmox: ['tokenSecret'], k8s: ['token'], hyperv: ['password'], veeamone: ['password'], asr: ['clientSecret'], securescore: ['clientSecret'], entra: ['clientSecret'], crowdstrike: ['clientSecret'], tenable: ['accessKey', 'secretKey'], restapi: ['password', 'token'] };
const MASK = '••••••••';
// várias contas por provedor: "aws" é a primeira, "aws~xyz" as demais (ex.: PRD e HML)
const provType = (k) => String(k || '').split('~')[0];
const isProv = (k) => Object.prototype.hasOwnProperty.call(SECRET, provType(k)); // não aceita "constructor", "__proto__"…
function maskConnections(c) {
  const out = JSON.parse(JSON.stringify(c || { providers: {} }));
  for (const [p, cfg] of Object.entries(out.providers || {})) for (const f of (isProv(p) && SECRET[provType(p)]) || []) if (cfg && cfg[f]) cfg[f] = MASK;
  // SNMP: a comunidade de cada storage (dentro das linhas) também não vai para o navegador
  for (const [p, cfg] of Object.entries(out.providers || {})) if (provType(p) === 'snmp' && cfg && cfg.devices) cfg.devices = snmpConn.maskDevices(cfg.devices, cfg.layout, MASK);
  return out;
}
function mergeConnections(old, incoming) {
  const out = { nome: incoming.nome || old.nome, providers: {} };
  for (const [p, cfg] of Object.entries(incoming.providers || {})) {
    if (!isProv(p) || !cfg || typeof cfg !== 'object') continue;
    const from = typeof cfg._from === 'string' ? cfg._from : p; // conta que mudou de chave (ex.: a primeira foi removida)
    out.providers[p] = Object.assign({}, cfg); delete out.providers[p]._from;
    // quando a conexão foi criada (o book automático inclui as criadas depois da última sincronização manual)
    const prevAdded = (old.providers?.[from] || {})._added; out.providers[p]._added = Number(prevAdded) || (old.providers?.[from] ? 0 : Date.now());
    for (const f of SECRET[provType(p)]) if (cfg[f] === MASK) out.providers[p][f] = (old.providers?.[from] || {})[f] || '';
    if (provType(p) === 'snmp' && typeof cfg.devices === 'string' && cfg.devices.includes(MASK)) {
      const o = old.providers?.[from] || {};
      out.providers[p].devices = snmpConn.unmaskDevices(cfg.devices, cfg.layout, o.devices, o.layout, MASK);
    }
  }
  return out;
}

/** Login com a conta Microsoft: de quem é a sessão. Sem login no app, vale só para quem está na própria máquina. */
// mesma máquina: conexão de loopback, sem cabeçalho de proxy, e aberta como localhost — um proxy reverso no mesmo servidor
// que não manda X-Forwarded-For (padrão do nginx) chega com o Host público e não vira "local" para todo mundo
const LOCAL_HOST = /^(localhost|127\.\d+\.\d+\.\d+|\[::1\])(:\d+)?$/i;
const sameMachine = (req) => /^(127\.|::1$|::ffff:127\.)/.test(String(req.socket.remoteAddress || '')) && !req.headers['x-forwarded-for'] && !req.headers['x-real-ip'] && !req.headers.forwarded && LOCAL_HOST.test(String(req.headers.host || ''));
// Sem login no app e em outro computador: a sessão Microsoft fica presa a ESTE navegador (cookie aleatório, HttpOnly),
// e só ele a usa. Assim dá para "Entrar com a Microsoft" pelo site sem ligar o login do app.
const MS_COOKIE = 'bt_msid';
const msBrowser = (req) => { const m = /(?:^|;\s*)bt_msid=([A-Za-z0-9_-]{32,64})(?:;|$)/.exec(String(req.headers.cookie || '')); return m ? m[1] : ''; };
const reqHttps = (req) => !!(req.socket && req.socket.encrypted) || String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https';
/** Quem é a pessoa para a sessão Microsoft. Com res, cria o cookie do navegador se ainda não existir. */
function msWho(req, me, res) {
  if (auth.enabled()) return me ? 'u:' + me.user.id : '';
  if (sameMachine(req)) return 'local';
  let id = msBrowser(req);
  if (!id && res) { id = require('crypto').randomBytes(24).toString('base64url'); res.setHeader('Set-Cookie', `${MS_COOKIE}=${id}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${30 * 86400}${reqHttps(req) ? '; Secure' : ''}`); }
  return id ? 'b:' + id : '';
}
async function msConn(q, provider) {
  if (!isProv(provider) || !msUser.supports(provType(provider))) throw httpError(400, 'Este provedor não tem login com a conta da pessoa.');
  return (await storage.api.getConnections(q.cliente)).providers?.[provider];
}

/** GLPI pela sessão do navegador: a conexão (precisa estar nesse modo) e onde fica o que a aba do GLPI mandou. */
async function glpiConn(q) {
  if (!q.cliente || !isProv(q.provider) || provType(q.provider) !== 'glpi') throw httpError(400, 'Conexão do GLPI inválida.');
  const cfg = (await storage.api.getConnections(q.cliente)).providers?.[q.provider];
  if (!cfg || cfg.authMode !== 'browser') throw httpError(400, 'Esta conexão do GLPI não está no modo "Sessão do navegador". Salve as conexões e tente de novo.');
  if (!glpiBrowser.originOf(cfg.url || '')) throw httpError(400, 'Informe a URL do GLPI na conexão e salve.');
  return cfg;
}
const glpiDropId = (cliente, provider) => `${cliente}/${provider}`;
/** Grava uma entrega do GLPI (favorito, janela de login ou sessão guardada). */
async function saveGlpiDrop(cliente, provider, body, how) {
  const d = glpiBrowser.clean(body);
  await storage.api.kvSet('glpi_drops', glpiDropId(cliente, provider), d);
  logs.audit('connections.glpi-drop', `GLPI: ${d.count} chamado(s) recebidos (${how}) para o cliente ${cliente}`);
  return d;
}
/**
 * Teste e sincronização no modo navegador: com sessão guardada (janela de login), exporta de novo agora;
 * sem sessão, ou se ela expirou, usa a última entrega (com aviso em _sessionError).
 */
async function withGlpiDrop(cliente, provider, cfg) {
  if (provType(provider) !== 'glpi' || !cfg || cfg.authMode !== 'browser') return cfg;
  const id = glpiDropId(cliente, provider);
  const sess = await storage.api.kvGet('glpi_sessions', id);
  let sessionError = '';
  if (sess && sess.cookie) {
    try { await saveGlpiDrop(cliente, provider, await glpiLogin.exportWithSession(sess, cfg), 'sessão guardada'); }
    catch (e) { sessionError = e.message; if (e.expired) await storage.api.kvDel('glpi_sessions', id); }
  }
  return Object.assign({}, cfg, { _drop: await storage.api.kvGet('glpi_drops', id), _sessionError: sessionError });
}

// ── login e permissões ────────────────────────────────────
const PUBLIC_API = new Set(['GET /api/health', 'GET /api/auth/me', 'POST /api/auth/login', 'POST /api/auth/logout', 'POST /api/auth/setup',
  'GET /api/auth/saml/login', 'POST /api/auth/saml/acs', 'GET /api/auth/saml/metadata',
  'GET /api/cloud/glpi/receber']); // janelinha do GLPI: sem login, mostra o aviso em HTML (e não um JSON 401)
/** Rotas que mudam a configuração do sistema: só administradores (com login ligado). */
const ADMIN_API = new Set(['GET /api/connections/export', 'POST /api/settings/storage', 'PUT /api/settings/mongo', 'POST /api/settings/mongo/test', 'POST /api/settings/storage/delete',
  'GET /api/users', 'PUT /api/users', 'DELETE /api/users', 'DELETE /api/users/sessions', 'GET /api/auth/config', 'PUT /api/auth/config',
  'POST /api/auth/graph/sync', 'POST /api/auth/graph/test',
  'GET /api/trash', 'POST /api/trash/restore', 'DELETE /api/trash', 'PUT /api/trash/settings',
  'GET /api/logs', 'GET /api/logs/retention', 'PUT /api/logs/retention', 'GET /api/mail/config', 'PUT /api/mail/config', 'POST /api/mail/test', 'GET /api/automation/base', 'PUT /api/automation/base', 'PUT /api/automation', 'POST /api/automation/run', 'GET /api/backup/config', 'PUT /api/backup/config', 'POST /api/backup/run', 'POST /api/backup/test', 'GET /api/backup/download', 'POST /api/backup/restore', 'GET /api/book-css/list', 'PUT /api/book-css']); // revisão e histórico do cliente (PUT /api/client/options): qualquer usuário logado
/** App local: rotas de site (login, usuários, MongoDB, backup do servidor, e-mail, book automático, logs completos). */
const SITE_ONLY = /^(GET|PUT|POST|DELETE) \/api\/(users|auth\/(?!me$|prefs$)|mail\/|automation(?!\/profile$)|backup\/|logs(\/retention)?$|settings\/mongo|settings\/storage\/delete)|^POST \/api\/settings\/storage$/;
async function guard(req, route) {
  if (LOCAL && SITE_ONLY.test(route)) throw httpError(404, 'Não disponível no app local.');
  const a = await auth.current(req);
  if (!auth.enabled()) return a; // login desligado: tudo liberado (como antes) — inclusive cadastrar os usuários antes de ligar
  if (PUBLIC_API.has(route)) return a;
  if (!a) throw httpError(401, 'Faça login para continuar.');
  if (ADMIN_API.has(route) && a.user.role !== 'admin') throw httpError(403, 'Somente administradores podem fazer isso.');
  return a;
}
const needAuth = (a) => { if (!a) throw httpError(401, 'Faça login para continuar.'); return a; };

// ── API ───────────────────────────────────────────────────
async function api(req, res, url) {
  const q = Object.fromEntries(url.searchParams);
  const route = `${req.method === 'HEAD' ? 'GET' : req.method} ${url.pathname}`; // HEAD = GET sem corpo (monitoramento)
  const me = await guard(req, route);
  if (me) logs.setUser(me.user);
  switch (route) {
    case 'PUT /api/auth/prefs': return send(res, 200, await auth.savePrefs(req, await readBody(req)));
    case 'POST /api/auth/graph/sync': return send(res, 200, await auth.graphSync('manual'));
    case 'POST /api/auth/graph/test': return send(res, 200, await auth.graphTest(await readBody(req)));
    // lixeira (admin)
    case 'GET /api/trash': return send(res, 200, { days: trash.retentionDays(), items: await trash.list() });
    case 'POST /api/trash/restore': { const b = await readBody(req); return send(res, 200, await trash.restore(b.tid, b.mode, me)); }
    case 'DELETE /api/trash': return send(res, 200, await trash.purge(q.tid));
    case 'PUT /api/trash/settings': { const r = trash.setRetention((await readBody(req)).days); logs.audit('config.trash', `Lixeira: itens apagados após ${r.days} dia(s)`); return send(res, 200, r); }
    // logs (admin)
    case 'GET /api/logs': return send(res, 200, await logs.query(q.kind, q));
    case 'GET /api/logs/retention': return send(res, 200, logs.retention());
    case 'PUT /api/logs/retention': {
      const r = await logs.setRetention((await readBody(req)).days || {});
      logs.audit('logs.retention', `Retenção dos logs: requisições ${r.days.http}, banco ${r.days.db}, demais ${r.days.app} e auditoria ${r.days.audit} dia(s)`);
      logs.prune().catch(() => {});
      return send(res, 200, r);
    }
    // backup (admin)
    // e-mail (admin)
    case 'GET /api/mail/config': return send(res, 200, mail.publicConfig());
    case 'PUT /api/mail/config': return send(res, 200, mail.saveConfig(await readBody(req)));
    case 'POST /api/mail/test': return send(res, 200, await mail.test((await readBody(req)).to));
    // geração automática do book (configuração: admin; perfil da última sincronização: quem sincronizou)
    case 'GET /api/automation/base': return send(res, 200, automation.base());
    case 'PUT /api/automation/base': return send(res, 200, automation.saveBase(await readBody(req)));
    case 'GET /api/automation': return send(res, 200, Object.assign(await automation.view(q.cliente, new Date(), q.draft === '1' ? q : null), { mailConfigured: mail.configured(), baseFolder: automation.base().baseFolder || process.env.BOOK_EXPORT_BASE || '' }));
    case 'PUT /api/automation': { await automation.save(q.cliente, await readBody(req)); return send(res, 200, Object.assign(await automation.view(q.cliente), { mailConfigured: mail.configured(), baseFolder: automation.base().baseFolder || process.env.BOOK_EXPORT_BASE || '' })); }
    case 'PUT /api/automation/profile': return send(res, 200, await automation.saveProfile(q.cliente, await readBody(req)));
    case 'POST /api/automation/run': {
      const b = await readBody(req);
      const month = b.ano && b.mes ? { ano: String(b.ano), mes: String(b.mes).padStart(2, '0') } : undefined;
      if (!/^\d{4}$/.test(month ? month.ano : '2000') || !/^(0[1-9]|1[0-2])$/.test(month ? month.mes : '01')) throw httpError(400, 'Mês inválido.');
      if (automation.isRunning(q.cliente) || automation.isQueued(q.cliente)) throw httpError(409, 'Já há uma geração deste cliente em andamento. Aguarde ela terminar.'); // 2 cliques = 2 e-mails
      automation.enqueue(q.cliente, { month, by: me && me.user ? { name: me.user.name || me.user.username } : null, send: b.send !== false }); // roda em segundo plano; a tela acompanha
      return send(res, 202, { queued: true });
    }
    // CSS do book: ler (todos, para a prévia e as exportações) · listar e gravar (admin)
    case 'GET /api/book-css': return send(res, 200, await bookCss.get(q.cliente));
    case 'GET /api/book-css/list': return send(res, 200, await bookCss.list());
    case 'PUT /api/book-css': return send(res, 200, await bookCss.save(q.cliente, await readBody(req), me));
    case 'GET /api/backup/config': return send(res, 200, backup.publicConfig());
    case 'PUT /api/backup/config': return send(res, 200, backup.saveConfig(await readBody(req)));
    case 'POST /api/backup/run': return send(res, 200, await backup.run('manual'));
    case 'POST /api/backup/test': { const b = await readBody(req); return send(res, 200, await backup.testDestination(b.dest, b.config)); }
    case 'GET /api/backup/download': {
      const f = await backup.download();
      logs.audit('backup.download', `Backup baixado pelo navegador: ${f.name}`);
      return send(res, 200, f.buf, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename="${f.name}"` });
    }
    case 'POST /api/backup/restore': return send(res, 200, await backup.restore(await readBuffer(req), String(req.headers['x-backup-password'] || '')));
    case 'POST /api/settings/storage/delete': { const b = await readBody(req); return send(res, 200, await backup.deleteDatabase(b.storage, b.confirm)); }
    // login
    case 'GET /api/auth/me': return send(res, 200, await auth.me(req));
    case 'POST /api/auth/login': return send(res, 200, await auth.login(req, res, await readBody(req)));
    case 'POST /api/auth/logout': return send(res, 200, await auth.logout(req, res));
    case 'POST /api/auth/setup': return send(res, 200, await auth.setup(req, res, await readBody(req)));
    case 'GET /api/auth/config': return send(res, 200, Object.assign(auth.publicConfig(), { acsUrl: auth.baseUrl(req) + '/api/auth/saml/acs', entityIdSuggestion: auth.baseUrl(req) }));
    case 'PUT /api/auth/config': return send(res, 200, await auth.saveConfig(await readBody(req)));
    case 'GET /api/auth/saml/login':
      try { return redirect(res, await auth.samlLoginUrl(req)); } catch (e) { return loginErrorPage(res, e.message); }
    case 'POST /api/auth/saml/acs':
      try { await auth.samlAcs(req, res, await readForm(req)); return redirect(res, '/', { 'Set-Cookie': res.getHeader('Set-Cookie') }); }
      catch (e) { console.error('  ⚠ SAML: ' + e.message); return loginErrorPage(res, e.status ? e.message : 'Resposta do Microsoft inválida: ' + e.message); }
    case 'GET /api/auth/saml/metadata': return send(res, 200, await auth.samlMetadata(req), { 'Content-Type': 'application/xml; charset=utf-8', 'Content-Disposition': 'attachment; filename="book-tecnico-saml-metadata.xml"' });
    // usuários (admin)
    case 'GET /api/users': return send(res, 200, await auth.listUsers());
    case 'PUT /api/users': return send(res, 200, await auth.saveUser(await readBody(req), me && me.user));
    case 'DELETE /api/users': await auth.deleteUser(q.id, me && me.user); return send(res, 200, { ok: true });
    case 'DELETE /api/users/sessions': await auth.endUserSessions(q.id); return send(res, 200, { ok: true });
    // bloqueio de edição
    case 'GET /api/locks': return send(res, 200, await locks.list(me));
    case 'GET /api/lock': return send(res, 200, locks.active() ? await locks.status(q.book, me) : { locked: false, disabled: true });
    case 'POST /api/lock': {
      const b = await readBody(req);
      if (!locks.active()) return send(res, 200, { locked: false, disabled: true, acquired: true });
      const a = needAuth(me);
      const fn = { acquire: () => locks.acquire(b.book, a), heartbeat: () => locks.heartbeat(b.book, a, !!b.active), release: () => locks.release(b.book, a),
        request: () => locks.request(b.book, a), respond: () => locks.respond(b.book, a, !!b.allow), takeover: () => locks.takeOver(b.book, a) }[b.action];
      if (!fn) throw httpError(400, 'Ação de bloqueio desconhecida.');
      return send(res, 200, await fn());
    }
    case 'GET /api/health': return send(res, 200, Object.assign({ ok: true, mode: 'server', version: VERSION, providers: cloud.list(), storage: storage.info() }, LOCAL ? { local: Object.assign({ dbFile: localApp.dbFile() }, localApp.who()) } : {}));
    // ── app local: arquivo do banco e histórico de edições ──
    case 'GET /api/local': if (!LOCAL) break;
      return send(res, 200, Object.assign({ dbFile: localApp.dbFile(), appDir: localApp.APPDIR, suggestions: localApp.suggestions(), counts: await storage.api.counts() }, localApp.who()));
    case 'POST /api/local/pick-folder': if (!LOCAL) break; return send(res, 200, await localApp.pickFolder((await readBody(req)).start));
    case 'POST /api/local/db': {
      if (!LOCAL) break;
      const b = await readBody(req);
      const r = localApp.setDbFile(b.path, ['move', 'use', 'new'].includes(b.mode) ? b.mode : 'move', () => storage.close());
      if (r.changed) logs.audit('db.file', `Banco ${{ move: 'movido para', use: 'trocado para o que já estava em', new: 'novo criado em' }[r.mode]} ${r.dbFile}`);
      return send(res, 200, Object.assign(r, { counts: await storage.api.counts() }));
    }
    case 'GET /api/edits': if (!LOCAL) break; return send(res, 200, await logs.edits(q));
    // "Sair" do ícone da bandeja (BookTecnico.exe): fecha o banco direitinho antes de encerrar
    case 'POST /api/local/quit': if (!LOCAL) break; send(res, 200, { ok: true }); setTimeout(() => shutdown('Sair'), 100); return;
    case 'GET /api/settings': return send(res, 200, await storage.getSettings());
    case 'PUT /api/settings': {
      const b = await readBody(req);
      // padrões da equipe (o que vem marcado nos books novos e nas importações): só administradores, com login ligado
      if (auth.enabled() && me && me.user.role !== 'admin' && b && b.defaults) { delete b.defaults.blockDefaults; delete b.defaults.importDefaults; delete b.defaults.clientDefaults; }
      if (b && b.defaults && b.defaults.blockDefaults) b.defaults.blockDefaults = blockDefaults.clean(b.defaults.blockDefaults);
      if (b && b.defaults && b.defaults.clientDefaults) b.defaults.clientDefaults = cleanTeam(b.defaults.clientDefaults);
      // os ícones das soluções no catálogo de Conexões são fixos (logotipo oficial): ninguém troca
      if (b && b.defaults) delete b.defaults.connIcons;
      return send(res, 200, await storage.saveSettings(b));
    }
    case 'GET /api/settings/storage': return send(res, 200, await storage.status());
    case 'POST /api/settings/storage': {
      const b = await readBody(req); const from = storage.kind();
      const r = await storage.switchStorage(b.storage, b.migrate !== false);
      if (from !== r.storage) { logs.audit('db.switch', `Banco trocado: ${from} → ${r.storage}${r.migrated ? ` (${r.migrated.books} book(s) copiados)` : ''}`); logs.app('info', `Armazenamento agora: ${storage.info().label}`); }
      return send(res, 200, r);
    }
    case 'PUT /api/settings/mongo': { const r = storage.saveMongoConfig(await readBody(req)); logs.audit('db.mongo-config', `Conexão do MongoDB alterada: ${r.url} · ${r.db}`); return send(res, 200, r); }
    case 'POST /api/settings/mongo/test': return send(res, 200, await storage.testMongo(await readBody(req)));
    case 'DELETE /api/client': await locks.assertNoneEditing(q.cliente, null, me); return send(res, 200, await trash.deleteClient(q.cliente, me));
    case 'DELETE /api/year': await locks.assertNoneEditing(q.cliente, q.ano, me); return send(res, 200, await trash.deleteYear(q.cliente, q.ano, me));
    case 'GET /api/session': return send(res, 200, (q.sid && (await storage.api.getSession(q.sid))) || {});
    case 'PUT /api/session': {
      if (!q.sid) throw httpError(400, 'sid obrigatório.');
      const b = await readBody(req);
      const data = { sid: q.sid, book: String(b.book || ''), route: String(b.route || ''), url: String(b.url || '').slice(0, 500), ua: String(req.headers['user-agent'] || '').slice(0, 200), updatedAt: Date.now() };
      await storage.api.saveSession(q.sid, data);
      return send(res, 200, { ok: true });
    }
    case 'GET /api/clients': return send(res, 200, await trash.decorateClients(await storage.api.listClients()));
    case 'GET /api/books': return send(res, 200, await storage.api.listBooks(q));
    case 'GET /api/book': return send(res, 200, await storage.api.getBook(q));
    case 'PUT /api/book': {
      const body = await readBody(req); await locks.assertCanSave(q, me);
      // a cópia para o histórico nunca impede de gravar o book
      try { await bookHistory.beforeSave(q, me); } catch (e) { logs.app('warn', 'Histórico de versões: não foi possível guardar a cópia automática: ' + e.message); }
      const saved = await storage.api.saveBook(q, body);
      if (LOCAL) logs.edit(`${(body.meta && body.meta.cliente) || q.cliente} · ${q.mes}/${q.ano} · ${(body.meta && body.meta.area) || q.area}`);
      let reopened = false; // aprovado e editado depois: volta para "Em revisão"
      try { reopened = await bookHistory.afterSave(q); } catch (e) { logs.app('warn', 'Revisão: não foi possível atualizar a situação do book: ' + e.message); }
      return send(res, 200, reopened ? Object.assign({}, saved, { reviewReopened: true }) : saved);
    }
    case 'GET /api/client/overview': return send(res, 200, await bookHistory.overview(q.cliente));
    case 'GET /api/client/options': return send(res, 200, await bookHistory.options(q.cliente));
    case 'PUT /api/client/options': return send(res, 200, await bookHistory.saveOptions(q.cliente, await readBody(req), me));
    case 'GET /api/book/versions': return send(res, 200, await bookHistory.list(q));
    case 'POST /api/book/versions': return send(res, 200, await bookHistory.snapshot(q, await readBody(req), me));
    case 'GET /api/book/version': return send(res, 200, await bookHistory.get(q, q.vid));
    case 'DELETE /api/book/version': await locks.assertCanSave(q, me); return send(res, 200, await bookHistory.remove(q, q.vid));
    case 'GET /api/book/review': return send(res, 200, await bookHistory.review(q));
    case 'POST /api/book/review': return send(res, 200, await bookHistory.reviewOp(q, await readBody(req), me));
    case 'DELETE /api/book': await locks.assertCanSave(q, me); return send(res, 200, await trash.deleteBook(q, me));
    case 'GET /api/templates': return send(res, 200, await storage.api.listTemplates());
    case 'PUT /api/templates': return send(res, 200, await storage.api.saveTemplate(await readBody(req)));
    case 'DELETE /api/templates': return send(res, 200, await trash.deleteTemplate(q.id, me));
    case 'GET /api/connections': return send(res, 200, maskConnections(await storage.api.getConnections(q.cliente)));
    // ⇅ Transferir books (com as senhas): o front cifra com a senha do arquivo antes de baixar. Só administrador (com login ligado).
    case 'GET /api/connections/export': {
      const c = await storage.api.getConnections(q.cliente);
      logs.audit('connections.export', `Conexões do cliente ${q.cliente} exportadas com senhas e chaves (arquivo de transferência de books)`);
      return send(res, 200, c);
    }
    case 'PUT /api/connections': {
      const body = await readBody(req);
      const merged = mergeConnections(await storage.api.getConnections(q.cliente), body);
      await storage.api.saveConnections(q.cliente, merged);
      // auditoria: só quais provedores ficaram ligados (nunca chaves ou senhas)
      const on = Object.entries(merged.providers || {}).filter(([, c]) => c && c.enabled !== false).map(([k]) => k);
      logs.audit('connections.save', `Conexões do cliente ${q.cliente} salvas${on.length ? ': ' + on.join(', ') : ' (nenhuma ligada)'}`);
      return send(res, 200, { ok: true });
    }
    case 'POST /api/image/fetch': { const b = await readBody(req); return send(res, 200, await imageFetch.fetchImage(b.url)); }
    case 'POST /api/cloud/test': {
      const { provider } = await readBody(req);
      const cfg = (await storage.api.getConnections(q.cliente)).providers?.[provider];
      return send(res, 200, await cloud.test(provType(provider), msUser.attach(msWho(req, me), q.cliente, provider, provType(provider), await withGlpiDrop(q.cliente, provider, cfg))));
    }
    // ── GLPI pela sessão do navegador: favorito na aba do GLPI → janelinha → servidor (cloud/glpi-browser.js) ──
    case 'GET /api/cloud/glpi/receber': {
      const page = (o) => send(res, 200, glpiBrowser.receiverHtml(o), { 'Content-Type': MIME['.html'], 'Cross-Origin-Opener-Policy': 'unsafe-none' });
      if (auth.enabled() && !me) return page({ error: 'Entre no Book Técnico neste navegador e clique no favorito de novo.' });
      let cfg; try { cfg = await glpiConn(q); } catch (e) { return page({ error: e.message }); }
      return page({ glpiOrigin: glpiBrowser.originOf(cfg.url), cliente: q.cliente, provider: q.provider, nome: cfg.name || '' });
    }
    case 'GET /api/cloud/glpi/bookmarklet': {
      const cfg = await glpiConn(q);
      if (!/^https?:\/\/[^/\s]+$/i.test(String(q.origin || ''))) throw httpError(400, 'Endereço do Book Técnico inválido.');
      const d = await storage.api.kvGet('glpi_drops', glpiDropId(q.cliente, q.provider));
      const sess = await storage.api.kvGet('glpi_sessions', glpiDropId(q.cliente, q.provider));
      return send(res, 200, { code: glpiBrowser.bookmarklet(q.origin, q.cliente, q.provider), glpi: glpiBrowser.originOf(cfg.url), last: d ? { at: d.at, count: d.count, since: d.since, method: d.method } : null,
        window: glpiLogin.available(), session: sess ? { at: sess.at } : null, login: glpiLogin.status(q.cliente, q.provider) });
    }
    case 'POST /api/cloud/glpi/drop': {
      await glpiConn(q);
      const d = await saveGlpiDrop(q.cliente, q.provider, await readBody(req), 'favorito na aba do navegador');
      return send(res, 200, { count: d.count, at: d.at });
    }
    // ── GLPI: janela de login dedicada (app local) → chamados + sessão guardada no servidor (cloud/glpi-login.js) ──
    case 'POST /api/cloud/glpi/login': {
      const cfg = await glpiConn(q); const cliente = q.cliente, provider = q.provider;
      return send(res, 200, glpiLogin.start({ cliente, provider, url: cfg.url, onDone: async (got) => {
        const d = await saveGlpiDrop(cliente, provider, got, 'janela de login');
        if (got.cookie) await storage.api.kvSet('glpi_sessions', glpiDropId(cliente, provider), { at: Date.now(), cookie: got.cookie, ua: String(got.ua || '').slice(0, 300), root: d.root });
        return d;
      } }));
    }
    case 'POST /api/cloud/glpi/cookie': { // sessão colada (F12 › Rede › Cookie), como no glpi2people: vale se exportar os chamados
      const cfg = await glpiConn(q); const body = await readBody(req);
      const sess = { at: Date.now(), cookie: glpiLogin.pastedCookie(body.cookie), ua: String(req.headers['user-agent'] || '').slice(0, 300), root: glpiLogin.rootFromUrl(cfg.url) };
      let got;
      try { got = await glpiLogin.exportWithSession(sess, cfg); }
      catch (e) { throw httpError(400, e.expired ? 'Esse cookie não abriu o GLPI (sessão expirada ou cookie incompleto). Copie de novo o valor inteiro de Cookie, com o GLPI logado.' : 'Não deu para exportar os chamados com esse cookie: ' + e.message); }
      const d = await saveGlpiDrop(q.cliente, q.provider, got, 'cookie colado');
      await storage.api.kvSet('glpi_sessions', glpiDropId(q.cliente, q.provider), sess);
      return send(res, 200, { count: d.count, at: d.at });
    }
    case 'GET /api/cloud/glpi/login': await glpiConn(q); return send(res, 200, glpiLogin.status(q.cliente, q.provider) || { state: 'idle' });
    case 'POST /api/cloud/glpi/logout': {
      await glpiConn(q);
      await storage.api.kvDel('glpi_sessions', glpiDropId(q.cliente, q.provider));
      glpiLogin.forget(q.cliente, q.provider);
      logs.audit('connections.glpi-logout', `GLPI: sessão guardada apagada para o cliente ${q.cliente}`);
      return send(res, 200, { ok: true });
    }
    // ── Microsoft, AWS e OCI com a conta da pessoa (a sessão fica no servidor, nunca no navegador nem no banco) ──
    case 'GET /api/cloud/ms/session': {
      const who = msWho(req, me); const cfg = await msConn(q, q.provider);
      // sem login no app, qualquer navegador pode entrar (a sessão fica presa a ele); com login, precisa estar logado
      return send(res, 200, { session: who ? await msUser.info(who, q.cliente, q.provider, provType(q.provider), cfg) : null, allowed: !auth.enabled() || !!who, browser: sameMachine(req), keeps: !auth.enabled() && sameMachine(req) && msUser.canKeep(provType(q.provider)), perBrowser: !auth.enabled() && !sameMachine(req) });
    }
    case 'POST /api/cloud/ms/login': {
      const { provider, mode } = await readBody(req);
      const who = msWho(req, me, res);
      if (!who) throw httpError(403, 'Entre no Book Técnico (login do app) para entrar com a sua conta (Microsoft, AWS ou OCI).');
      const cfg = await msConn(q, provider);
      if (mode === 'browser' && !sameMachine(req) && msUser0.supports(provType(provider))) throw httpError(400, 'Neste endereço, use "Entrar com código".');
      const r = await msUser.start({ who, cliente: q.cliente, conn: provider, type: provType(provider), cfg, mode: mode === 'browser' ? 'browser' : 'code', keep: who === 'local', local: sameMachine(req) });
      logs.audit('connections.ms-login', `Login com a conta da pessoa iniciado (${provType(provider)}) para o cliente ${q.cliente}`);
      return send(res, 200, r);
    }
    case 'GET /api/cloud/ms/login': return send(res, 200, msUser.status(q.id, msWho(req, me)));
    case 'DELETE /api/cloud/ms/login': msUser.cancel(q.id, msWho(req, me)); return send(res, 200, { ok: true });
    case 'DELETE /api/cloud/ms/session': {
      const who = msWho(req, me); if (who) await msUser.logout(who, q.cliente, q.provider, await msConn(q, q.provider));
      return send(res, 200, { ok: true });
    }
    case 'POST /api/cloud/pull': {
      const { provider, kinds, from, to, severities, onlyWithAlerts, newOnly, backupMode } = await readBody(req);
      const cfg = (await storage.api.getConnections(q.cliente)).providers?.[provider];
      return send(res, 200, await cloud.pull(provType(provider), msUser.attach(msWho(req, me), q.cliente, provider, provType(provider), await withGlpiDrop(q.cliente, provider, cfg)), kinds, { from, to, severities, onlyWithAlerts: !!onlyWithAlerts, newOnly: !!newOnly, backupMode: ['jobs', 'policies', 'both'].includes(backupMode) ? backupMode : 'both' }));
    }
  }
  throw httpError(404, 'Rota não encontrada: ' + route);
}

// HTTPS opcional (BOOK_HTTPS_PORT; a imagem Docker usa 8443) e redirecionamento do HTTP para ele (BOOK_HTTPS_REDIRECT=1)
const tls = require('./tls');
const HTTPS_PORT = Number(process.env.BOOK_HTTPS_PORT) || 0;
const HTTPS_REDIRECT = HTTPS_PORT && /^(1|true|sim)$/i.test(String(process.env.BOOK_HTTPS_REDIRECT || ''));
const HTTPS_PUBLIC = Number(process.env.BOOK_HTTPS_PUBLIC_PORT) || HTTPS_PORT;
let httpsServer = null;
function onRequest(req, res) {
  if (HTTPS_REDIRECT && httpsServer) { const to = tls.redirectUrl(req, HTTPS_PUBLIC); if (to) { res.writeHead(308, { location: to }); return res.end(); } }
  const ip = clientIp(req);
  logs.run({ ip }, () => handle(req, res, ip).catch((e) => { console.error(e); if (!res.headersSent) send(res, 500, { error: 'Erro interno no servidor do Book Técnico. Os detalhes ficaram em ⚙️ Configurações › Logs e auditoria › Demais informações.' }); }));
}
const server = http.createServer(onRequest);
const extraServers = []; // HTTPS, com o mesmo tratamento
async function handle(req, res, ip) {
  const url = new URL(req.url, 'http://localhost'); // só path/query interessam
  const t0 = Date.now();
  const isApi = url.pathname.startsWith('/api/');
  const isPage = !isApi && !/\.[a-z0-9]+$/i.test(url.pathname); // a página do app (não css/js/imagens)
  if (isApi || isPage) {
    const store = logs.ctx.getStore();
    res.on('finish', () => logs.http({ method: req.method, path: url.pathname + url.search, status: res.statusCode, ms: Date.now() - t0, ip, user: store && store.user, ua: String(req.headers['user-agent'] || '').slice(0, 120) }));
  }
  try {
    if (url.pathname.startsWith('/api/')) {
      if (!localHostOk(req)) throw httpError(403, 'Endereço não permitido. Abra por http://localhost ou inclua o nome em BOOK_ALLOWED_HOSTS.');
      // a resposta SAML vem do site da Microsoft (POST de outra origem) — é validada pela assinatura
      if (!['GET', 'HEAD'].includes(req.method) && url.pathname !== '/api/auth/saml/acs' && !sameOrigin(req)) throw httpError(403, 'Requisição de outra origem bloqueada.');
      return await api(req, res, url);
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'Método não permitido' });
    serveStatic(req, res, url.pathname);
  } catch (e) {
    if (!e.status) console.error(`  ✖ ${req.method} ${url.pathname}: ${e.stack || e.message}`);   // erro inesperado: pilha completa
    else if (e.status >= 500) console.error(`  ⚠ ${req.method} ${url.pathname}: ${e.message}`);
    if (!e.status || e.status >= 500) logs.app('error', `${req.method} ${url.pathname}: ${e.message}`, e.status ? undefined : { stack: String(e.stack || '').split('\n').slice(0, 6).join('\n') });
    if (res.headersSent) return res.end();
    // erro inesperado (sem status): a mensagem técnica vem com o que fazer e onde ver os detalhes
    const msg = e.status ? (e.message || 'Erro') : `Erro interno no servidor do Book Técnico (${String(e.message || 'sem detalhe').slice(0, 200)}). Tente de novo; se repetir, os detalhes ficaram em ⚙️ Configurações › Logs e auditoria › Demais informações.`;
    send(res, e.status || 500, Object.assign({ error: msg }, e.data || {}));
  }
}

server.requestTimeout = 5 * 60 * 1000; // uploads grandes, mas sem conexões penduradas para sempre
server.headersTimeout = 60 * 1000;

/** Desligamento limpo (Ctrl+C, docker stop): para de aceitar conexões e fecha o banco. */
function shutdown(signal) {
  console.log(`\n  ⏻ ${signal}: encerrando…`);
  logs.app('info', `Servidor encerrando (${signal})`);
  const force = setTimeout(() => process.exit(1), 8000); force.unref();
  extraServers.forEach((s) => { s.close(); if (s.closeIdleConnections) s.closeIdleConnections(); });
  server.close(async () => { await storage.close(); process.exit(0); });
  if (server.closeIdleConnections) server.closeIdleConnections();
}

/** Sobe o servidor. Devolve a porta em uso. port 0 = qualquer porta livre (o app local usa). */
function start({ port = PORT, host = LOCAL ? '127.0.0.1' : HOST } = {}) {
  storage.bootstrap().then((m) => { if (m) console.log(`  📥 Dados antigos de data/ importados para ${storage.info().label}: ${m.books} book(s), ${m.templates} template(s), ${m.connections} conexão(ões)`); })
    .catch((e) => console.error('  ⚠ Armazenamento indisponível: ' + e.message));
  if (!LOCAL) {
    // só no site: backup do servidor, book automático (agenda) e sincronização de grupos do Entra ID
    backup.startScheduler();
    automation.start(() => server.address().port); // geração automática dos books (agenda por cliente)
    auth.startGraphScheduler();
  }
  const housekeeping = () => {
    trash.purgeExpired().then((n) => n && logs.app('info', `Lixeira: ${n} item(ns) apagado(s) por prazo`)).catch(() => {});
    bookHistory.sweep().then((n) => n && logs.app('info', `Histórico de versões: ${n} cópia(s) automática(s) com mais de ${require('../js/core/book-history').KEEP_AUTO_DAYS} dias apagada(s)`)).catch(() => {});
    logs.prune().catch(() => {}); logs.pruneEdits().catch(() => {});
  };
  setTimeout(housekeeping, 30000).unref(); setInterval(housekeeping, 6 * 3600000).unref();
  const tlog = (lvl, msg) => { logs.app(lvl, msg); console.log(`  ${lvl === 'warn' ? '⚠' : '🔒'} ${msg}`); };
  httpsServer = LOCAL ? null : tls.start(onRequest, { host, port: HTTPS_PORT, log: tlog }); // HTTPS só no site (BOOK_HTTPS_PORT)
  if (httpsServer) { httpsServer.requestTimeout = server.requestTimeout; httpsServer.headersTimeout = server.headersTimeout; extraServers.push(httpsServer); }
  ['SIGINT', 'SIGTERM'].forEach((s) => process.on(s, () => shutdown(s)));
  process.on('unhandledRejection', (e) => console.error('  ✖ Erro não tratado:', e));
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      const info = storage.info(); const p = server.address().port;
      logs.app('info', `Servidor iniciado (v${VERSION}) em ${host}:${p} — ${info.label}`);
      console.log(`\n  📘 Book Técnico v${VERSION}${LOCAL ? ' (app local)' : ''} rodando em  http://${host === '0.0.0.0' ? 'localhost' : host}:${p}`);
      if (httpsServer) console.log(`  🔒 HTTPS                     porta ${HTTPS_PORT}${httpsServer.tlsFiles.self ? ' (certificado autoassinado — monte o seu em ' + (process.env.BOOK_TLS_CERT || 'BOOK_TLS_CERT') + ')' : ' — ' + httpsServer.tlsFiles.cert}${HTTPS_REDIRECT ? ' · HTTP redireciona para HTTPS' : ''}`);
      console.log(`  💾 Armazenamento             ${info.label} — ${info.location}`);
      console.log(`  ☁️  Conectores               ${cloud.list().join(', ')}\n`);
      resolve(p);
    });
  });
}

if (require.main === module) start().catch((e) => { console.error('  ✖ ' + e.message); process.exit(1); });
module.exports = { server, start, onRequest };
