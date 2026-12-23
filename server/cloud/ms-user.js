/* ═══ Login com a conta da pessoa (Microsoft) — alternativa ao App Registration em Azure, Microsoft 365,
 *     Entra ID, Secure Score, Azure Recovery Services e Defender for Endpoint ═══
 * Dois jeitos de entrar, os dois com a tela de login da própria Microsoft (a senha e o MFA nunca passam pelo app):
 *  - 'browser': código de autorização + PKCE, com retorno em http://localhost:<porta livre> (só na mesma máquina);
 *  - 'code'   : código de dispositivo (microsoft.com/devicelogin), para o site em outro servidor.
 * A sessão é de UMA pessoa em UMA conexão de UM cliente:
 *  - nunca vai para o banco (nem OneDrive, backup ou ⇅ Transferir) e nunca vai para o navegador;
 *  - com login ligado (site): só na memória, e só quem entrou usa;
 *  - sem login (computador da pessoa, Windows): fica neste computador, cifrada pelo Windows (DPAPI) para o usuário dele.
 * Só leitura: o app só faz consultas, mas o que aparece depende das permissões da conta.
 */
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { execFile } = require('child_process');
const U = require('./util');

// aplicativos públicos da Microsoft (os mesmos do az login e do Connect-MgGraph); dá para usar outro em "userClientId"
const AZ_CLI = '04b07795-8ddb-461a-bbee-02f9e1bf7b46', MG = '14d82eec-204b-4c2f-b7e8-296a70dab67e';
// Graph com permissões delegadas: as pedidas (o tenant pode exigir aprovação de admin) ou só as já aprovadas (.default)
const graph = (list) => (cfg) => (cfg.userApproved ? 'https://graph.microsoft.com/.default' : list.map((x) => 'https://graph.microsoft.com/' + x).join(' '));
const APPS = {
  azure: { client: AZ_CLI, scope: () => 'https://management.azure.com/.default' },
  asr: { client: AZ_CLI, scope: () => 'https://management.azure.com/.default' }, // Azure Backup / Site Recovery: a mesma API do Azure
  defender: { client: AZ_CLI, scope: () => 'https://api.securitycenter.microsoft.com/.default' }, // TVM do Defender for Endpoint
  securescore: { client: MG, scope: graph(['SecurityEvents.Read.All']) },
  entra: { client: MG, scope: graph(['User.Read.All', 'Directory.Read.All', 'AuditLog.Read.All', 'UserAuthenticationMethod.Read.All', 'IdentityRiskyUser.Read.All']) },
  m365: {
    client: '14d82eec-204b-4c2f-b7e8-296a70dab67e',
    scope: (cfg) => (cfg.userApproved ? 'https://graph.microsoft.com/.default'
      : ['Directory.Read.All', 'Organization.Read.All', 'Reports.Read.All', 'Sites.Read.All', 'SecurityEvents.Read.All', 'ServiceHealth.Read.All', 'AuditLog.Read.All', 'UserAuthenticationMethod.Read.All'].map((x) => 'https://graph.microsoft.com/' + x).join(' '))
  }
};
const HOST = 'https://login.microsoftonline.com';
const WAIT = 10 * 60 * 1000;
const supports = (type) => Object.prototype.hasOwnProperty.call(APPS, type);
const bad = (msg, status = 400) => Object.assign(new Error(msg), { status });

/** Mensagem do Entra ID → o que fazer. */
function explain(j) {
  const d = String((j && (j.error_description || j.error)) || '');
  const code = (d.match(/AADSTS(\d+)/) || [])[1];
  if (/^(65001|90094|90093|900941|65005)$/.test(code) || /consent_required|admin approval/i.test(d)) return 'O tenant pede a aprovação de um administrador para estas permissões. Peça a aprovação, entre com um administrador ou marque "Usar só as permissões já aprovadas".';
  if (code === '65004' || (j && j.error === 'access_denied') || (j && j.error === 'authorization_declined')) return 'O login foi cancelado ou a permissão foi recusada.';
  if (/^(53000|53001|53002|53003|50105|530\d+)$/.test(code)) return `Uma regra de acesso condicional deste tenant bloqueou o login (AADSTS${code}). Tente o outro jeito de entrar ou fale com o administrador.`;
  if (code === '90002' || code === '900023') return 'Tenant não encontrado: confira o Tenant ID ou o domínio.';
  if (code === '50020' || code === '90072') return 'Esta conta não existe no tenant informado. Entre com uma conta do tenant ou convidada nele.';
  if (code === '700016') return 'O aplicativo não existe neste tenant: confira o "Client ID próprio".';
  if (code === '7000218' || code === '50011') return 'O "Client ID próprio" precisa ser um aplicativo público, com a URI de redirecionamento http://localhost (Aplicativos móveis e de área de trabalho).';
  if (j && j.error === 'expired_token') return 'O código venceu antes do login. Tente de novo.';
  return (d.split(/\r?\n/)[0] || 'Falha no login da Microsoft').slice(0, 300);
}

// ── parâmetros da conexão ──
function setup(type, cfg) {
  if (!supports(type)) throw bad('Este provedor não tem login com a conta Microsoft.');
  if (!cfg || cfg.authMode !== 'user') throw bad('Escolha "Minha conta Microsoft" nesta conexão e salve.');
  const authority = String(cfg.tenantId || '').trim() || 'organizations';
  if (!/^[a-z0-9][a-z0-9.-]{0,120}$/i.test(authority)) throw bad('Tenant inválido: use o Tenant ID ou o domínio (ex.: empresa.com).');
  const client = String(cfg.userClientId || '').trim() || APPS[type].client;
  if (!/^[0-9a-f-]{36}$/i.test(client)) throw bad('Client ID próprio inválido.');
  return { authority, client, scope: APPS[type].scope(cfg) };
}
/** A sessão é da pessoa + cliente + conexão (msSession muda se a conta da conexão for removida). */
const keyOf = (who, cliente, conn, cfg) => [who, cliente, String(conn).split('~')[0], String((cfg && cfg.msSession) || conn)].join('|');

// ── guarda das sessões ──
const sessions = new Map(); // chave → { refresh, user, tenant, authority, client, scope, token, exp }
const FILE = process.env.BOOK_MS_SESSIONS || (process.platform === 'win32' && process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'BookTecnico', 'microsoft-sessions.dat') : '');
const canKeep = () => !!FILE && FILE !== 'off' && process.platform === 'win32';
/** DPAPI do Windows: só o mesmo usuário, neste computador, consegue abrir. O conteúdo vai pela entrada padrão. */
function dpapi(op, b64) {
  const ps = `$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Security; $b=[Convert]::FromBase64String([Console]::In.ReadToEnd()); [Console]::Out.Write([Convert]::ToBase64String([Security.Cryptography.ProtectedData]::${op}($b,$null,'CurrentUser')))`;
  return new Promise((resolve, reject) => {
    const p = execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { windowsHide: true, timeout: 30000, maxBuffer: 8 * 1024 * 1024 }, (err, out) => (err ? reject(err) : resolve(String(out).trim())));
    p.stdin.on('error', () => {}); p.stdin.end(b64);
  });
}
let loaded = null;
function load() {
  if (!loaded) loaded = (async () => {
    if (!canKeep() || !fs.existsSync(FILE)) return;
    try {
      const list = JSON.parse(Buffer.from(await dpapi('Unprotect', fs.readFileSync(FILE, 'utf8').trim()), 'base64').toString('utf8'));
      list.forEach(([k, s]) => { if (!sessions.has(k)) sessions.set(k, s); });
    } catch (e) { console.error('[microsoft] sessões guardadas não puderam ser lidas (entre de novo):', e.message.slice(0, 120)); }
  })();
  return loaded;
}
let saving = Promise.resolve();
function persist() {
  if (!canKeep()) return saving;
  saving = saving.then(async () => {
    const list = [...sessions].filter(([, s]) => s.keep).map(([k, s]) => [k, Object.assign({}, s, { token: '', exp: 0 })]);
    if (!list.length) { fs.rmSync(FILE, { force: true }); return; }
    const enc = await dpapi('Protect', Buffer.from(JSON.stringify(list)).toString('base64'));
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    fs.writeFileSync(FILE + '.tmp', enc, { mode: 0o600 }); fs.renameSync(FILE + '.tmp', FILE);
  }).catch((e) => console.error('[microsoft] não foi possível guardar a sessão:', e.message.slice(0, 120)));
  return saving;
}

// ── conversa com o Entra ID ──
async function post(authority, what, params) {
  const r = await U.request(`${HOST}/${encodeURIComponent(authority)}/oauth2/v2.0/${what}`, { method: 'POST', anyStatus: true, headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(params).toString() });
  let j = {}; try { j = await r.json(); } catch (e) { j = { error: 'resposta inválida', error_description: 'O login da Microsoft respondeu de forma inesperada (' + r.status + ').' }; }
  return j;
}
const claims = (t) => { try { return JSON.parse(Buffer.from(String(t).split('.')[1], 'base64url').toString('utf8')); } catch (e) { return {}; } };
async function finish(p, j) {
  if (!j.access_token || !j.refresh_token) throw bad(j.error ? explain(j) : 'A Microsoft não devolveu uma sessão que possa ser renovada.');
  const c = claims(j.id_token);
  if (p.nonce && c.nonce !== p.nonce) throw bad('Resposta de login inválida. Tente de novo.');
  sessions.set(p.key, { refresh: j.refresh_token, user: c.preferred_username || c.upn || c.email || c.name || 'conta Microsoft', tenant: c.tid || p.authority, authority: p.authority, client: p.client, scope: p.scope, token: j.access_token, exp: Date.now() + (Number(j.expires_in) || 3600) * 1000, keep: p.keep, at: Date.now() });
  await persist();
  p.user = sessions.get(p.key).user;
}

// ── logins em andamento ──
const pending = new Map(); // id → { status: 'pending'|'ok'|'error', … }
const b64u = (n) => crypto.randomBytes(n).toString('base64url');
function close(p) {
  clearTimeout(p.timer); p.closed = true;
  if (p.listener) { const l = p.listener; p.listener = null; l.close(); setTimeout(() => l.closeAllConnections && l.closeAllConnections(), 500).unref(); }
}
function end(p, error) {
  if (p.status !== 'pending') return;
  p.status = error ? 'error' : 'ok'; p.error = error || ''; close(p);
  setTimeout(() => pending.delete(p.id), 5 * 60000).unref();
}
const page = (ok, msg) => `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>Book Técnico</title><body style="font-family:'Segoe UI',system-ui;max-width:520px;margin:16vh auto;padding:0 16px;text-align:center"><h2>${ok ? '✅ Login concluído' : '⚠️ Login não concluído'}</h2><p>${String(msg).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))}</p>`;

/** Começa um login. o: { who, cliente, conn, type, cfg, mode, keep } → o que a tela precisa mostrar. */
async function start(o) {
  const s = setup(o.type, o.cfg);
  const key = keyOf(o.who, o.cliente, o.conn, o.cfg);
  for (const x of pending.values()) if (x.key === key && x.status === 'pending') end(x, 'Outro login foi iniciado para esta conexão.');
  if ([...pending.values()].filter((x) => x.status === 'pending').length >= 30) throw bad('Há logins demais em andamento. Aguarde alguns minutos.', 429);
  const p = Object.assign({ id: b64u(18), who: o.who, key, status: 'pending', keep: !!o.keep }, s);
  p.scope = s.scope;
  const scope = `${s.scope} openid profile offline_access`;
  const out = { id: p.id, mode: o.mode };
  if (o.mode === 'browser') {
    const verifier = b64u(48); const state = b64u(24); p.nonce = b64u(18);
    let redirect = '';
    p.listener = http.createServer((req, res) => {
      const u = new URL(req.url, 'http://localhost');
      const answer = (ok, msg) => { res.writeHead(ok ? 200 : 400, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', Connection: 'close' }); res.end(page(ok, msg)); };
      if (u.pathname !== '/' || !(u.searchParams.has('code') || u.searchParams.has('error'))) { res.writeHead(404, { Connection: 'close' }); return res.end(); }
      const got = Buffer.from(String(u.searchParams.get('state') || '')); const want = Buffer.from(state);
      if (got.length !== want.length || !crypto.timingSafeEqual(got, want) || p.used || p.status !== 'pending') return answer(false, 'Este endereço de login não vale mais. Comece de novo em Conexões.');
      p.used = true;
      (async () => {
        if (u.searchParams.has('error')) throw bad(explain({ error: u.searchParams.get('error'), error_description: u.searchParams.get('error_description') }));
        await finish(p, await post(s.authority, 'token', { grant_type: 'authorization_code', client_id: s.client, code: u.searchParams.get('code'), redirect_uri: redirect, code_verifier: verifier, scope }));
      })().then(() => { answer(true, 'Pode fechar esta aba e voltar para o Book Técnico.'); end(p); }, (e) => { answer(false, e.message); end(p, e.message); });
    });
    await new Promise((ok, no) => { p.listener.once('error', no); p.listener.listen(0, 'localhost', ok); });
    redirect = `http://localhost:${p.listener.address().port}`;
    out.url = `${HOST}/${encodeURIComponent(s.authority)}/oauth2/v2.0/authorize?` + new URLSearchParams({ client_id: s.client, response_type: 'code', redirect_uri: redirect, response_mode: 'query', scope, state, nonce: p.nonce, prompt: 'select_account', code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256' });
  } else {
    const d = await post(s.authority, 'devicecode', { client_id: s.client, scope });
    if (!d.device_code) throw bad(explain(d));
    out.code = d.user_code;
    out.url = /^https:\/\/([a-z0-9-]+\.)*microsoft(online)?\.com\//i.test(d.verification_uri || '') ? d.verification_uri : 'https://microsoft.com/devicelogin';
    poll(p, s, d);
  }
  pending.set(p.id, p);
  p.timer = setTimeout(() => end(p, 'O tempo para entrar acabou. Tente de novo.'), WAIT); p.timer.unref();
  return out;
}
async function poll(p, s, d) {
  let every = Math.max(1, Number(d.interval) || 5) * 1000;
  while (!p.closed) {
    await new Promise((r) => setTimeout(r, every).unref());
    if (p.closed) return;
    try {
      const j = await post(s.authority, 'token', { grant_type: 'urn:ietf:params:oauth:grant-type:device_code', client_id: s.client, device_code: d.device_code });
      if (p.closed) return; // a pessoa cancelou enquanto a resposta vinha
      if (j.error === 'authorization_pending') continue;
      if (j.error === 'slow_down') { every += 5000; continue; }
      await finish(p, j); end(p);
    } catch (e) { if (e.status) end(p, e.message); /* falha de rede: tenta de novo até o prazo */ }
  }
}
const status = (id, who) => { const p = pending.get(String(id)); return p && p.who === who ? { status: p.status, error: p.error || '', user: p.user || '' } : { status: 'error', error: 'Login não encontrado. Comece de novo.' }; };
function cancel(id, who) { const p = pending.get(String(id)); if (p && p.who === who) end(p, 'Login cancelado.'); }

// ── uso ──
const matches = (s, cur) => s && s.authority.toLowerCase() === cur.authority.toLowerCase() && s.client === cur.client;
async function info(who, cliente, conn, type, cfg) {
  await load();
  const s = sessions.get(keyOf(who, cliente, conn, cfg));
  try { return s && matches(s, setup(type, cfg)) ? { user: s.user, tenant: s.tenant } : null; } catch (e) { return null; }
}
async function logout(who, cliente, conn, cfg) { await load(); sessions.delete(keyOf(who, cliente, conn, cfg)); await persist(); }

/** Devolve a conexão pronta para o conector: cfg.userToken() entrega (e renova) o token desta pessoa. */
function attach(who, cliente, conn, type, cfg) {
  if (!cfg || cfg.authMode !== 'user' || !supports(type)) return cfg;
  const key = keyOf(who, cliente, conn, cfg);
  return Object.assign({}, cfg, { userToken: () => tokenFor(key, type, cfg) });
}
const NEED = 'Entre com a sua conta Microsoft em 🔑 Conexões (botão "Entrar").';
const renewing = new Map();
async function tokenFor(key, type, cfg) {
  await load();
  const cur = setup(type, cfg); const s = sessions.get(key);
  if (!matches(s, cur)) throw bad(NEED, 401);
  if (s.token && s.exp > Date.now() + 120000 && s.scope === cur.scope) return s.token;
  if (renewing.has(key)) return renewing.get(key);
  const job = (async () => {
    // renova no tenant em que a pessoa entrou (com "organizations" o tenant só se sabe depois do login)
    const j = await post(s.tenant || s.authority, 'token', { grant_type: 'refresh_token', client_id: s.client, refresh_token: s.refresh, scope: `${cur.scope} openid profile offline_access` });
    if (!j.access_token) {
      if (['invalid_grant', 'interaction_required', 'consent_required'].includes(j.error)) { if (sessions.get(key) === s) { sessions.delete(key); await persist(); } throw bad(`A sua sessão da Microsoft venceu ou foi encerrada. ${NEED}`, 401); }
      throw bad(explain(j), 502);
    }
    const changed = j.refresh_token && j.refresh_token !== s.refresh;
    Object.assign(s, { token: j.access_token, exp: Date.now() + (Number(j.expires_in) || 3600) * 1000, refresh: j.refresh_token || s.refresh, scope: cur.scope });
    if (changed && sessions.get(key) === s) await persist();
    return s.token;
  })().finally(() => renewing.delete(key));
  renewing.set(key, job);
  return job;
}

module.exports = { supports, start, status, cancel, info, logout, attach, canKeep, _explain: explain, _setup: setup, _sessions: sessions, _forget: () => { sessions.clear(); loaded = null; } };
