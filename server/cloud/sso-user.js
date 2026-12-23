/* ═══ Login com a conta da pessoa — AWS (IAM Identity Center) e OCI (login pelo navegador) ═══
 * O mesmo "Entrar" do Microsoft (ms-user.js), sem cadastrar aplicativo antes:
 *  - AWS: o login do `aws sso login` (código de dispositivo do IAM Identity Center). O app se registra sozinho como
 *    cliente público no Identity Center do cliente, a pessoa confirma o código na página da AWS, e o book pega
 *    credenciais temporárias do papel (conta + permission set) que ela escolheu. Serve no site e no app local.
 *  - OCI: o login do `oci session authenticate`. O app cria uma chave só para a sessão, abre a página de login da Oracle
 *    e recebe o token de sessão em http://localhost:8181 (endereço fixo do aplicativo da Oracle) — por isso só funciona
 *    com o Book Técnico rodando no mesmo computador do navegador (app local).
 * A sessão é de UMA pessoa em UMA conexão de UM cliente, só na memória (nunca no banco, no backup ou no navegador).
 * Só leitura: o que aparece depende das permissões da conta.
 */
const crypto = require('crypto');
const http = require('http');
const U = require('./util');

const TYPES = ['aws', 'oci'];
const WAIT = 10 * 60 * 1000;
const OCI_PORT = Number(process.env.BOOK_OCI_LOGIN_PORT) || 8181; // o aplicativo de login da Oracle só volta para esta porta
const supports = (type) => TYPES.includes(type);
const bad = (msg, status = 400) => Object.assign(new Error(msg), { status });
const b64u = (n) => crypto.randomBytes(n).toString('base64url');
const claims = (t) => { try { return JSON.parse(Buffer.from(String(t).split('.')[1], 'base64url').toString('utf8')); } catch (e) { return {}; } };
const REGION = /^[a-z]{2}(-[a-z0-9]+){1,3}$/;

// ── parâmetros da conexão ──
function setup(type, cfg) {
  if (!supports(type)) throw bad('Este provedor não tem login com a conta da pessoa.');
  if (!cfg || cfg.authMode !== 'user') throw bad('Escolha "Minha conta" nesta conexão e salve.');
  if (type === 'aws') {
    const start = String(cfg.ssoStartUrl || '').trim().replace(/\/+$/, '');
    let host = ''; try { const u = new URL(start); host = u.protocol === 'https:' ? u.host : ''; } catch (e) { /* inválida */ }
    if (!host) throw bad('Informe a URL do portal de acesso da AWS (IAM Identity Center), ex.: https://empresa.awsapps.com/start.');
    const region = String(cfg.ssoRegion || '').trim().toLowerCase();
    if (!REGION.test(region)) throw bad('Informe a região do IAM Identity Center (ex.: us-east-1). Ela aparece nas configurações do Identity Center.');
    return { start, region, auth: start + '|' + region };
  }
  const region = String(cfg.region || '').trim().toLowerCase();
  if (!REGION.test(region)) throw bad('Informe a região da OCI (ex.: sa-saopaulo-1).');
  return { region, auth: region };
}
const keyOf = (who, cliente, conn, cfg) => [who, cliente, String(conn).split('~')[0], String((cfg && cfg.msSession) || conn)].join('|');

const sessions = new Map(); // chave → AWS { type, auth, token, exp, region, user, creds } · OCI { type, auth, token, exp, sessExp, key, pub, tenancy, region, user }
const pending = new Map();
function close(p) {
  clearTimeout(p.timer); p.closed = true;
  if (p.listener) { const l = p.listener; p.listener = null; l.close(); setTimeout(() => l.closeAllConnections && l.closeAllConnections(), 500).unref(); }
}
function end(p, error) {
  if (p.status !== 'pending') return;
  p.status = error ? 'error' : 'ok'; p.error = error || ''; close(p);
  setTimeout(() => pending.delete(p.id), 5 * 60000).unref();
}
const esc = (x) => String(x).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const page = (ok, msg) => `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>Book Técnico</title><body style="font-family:'Segoe UI',system-ui;max-width:520px;margin:16vh auto;padding:0 16px;text-align:center"><h2>${ok ? '✅ Login concluído' : '⚠️ Login não concluído'}</h2><p>${esc(msg)}</p>`;

// ── AWS: IAM Identity Center (SSO OIDC + portal) ──
const oidc = (region) => `https://oidc.${region}.amazonaws.com`;
const portal = (region) => `https://portal.sso.${region}.amazonaws.com`;
async function awsPost(region, path, body) {
  const r = await U.request(oidc(region) + path, { method: 'POST', anyStatus: true, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  let j = {}; try { j = await r.json(); } catch (e) { j = { error: 'resposta inválida', error_description: `O IAM Identity Center respondeu de forma inesperada (${r.status}).` }; }
  if (!r.ok && !j.error) j.error = String(j.__type || j.code || r.status).split('#').pop();
  return j;
}
function awsExplain(j) {
  const e = String((j && (j.error || j.__type)) || ''); const d = String((j && (j.error_description || j.message)) || '');
  if (/access_denied|AccessDenied/i.test(e)) return 'O login foi recusado ou cancelado na página da AWS.';
  if (/expired_token|ExpiredToken/i.test(e)) return 'O código venceu antes do login. Tente de novo.';
  if (/invalid_request|InvalidRequest/i.test(e) && /start ?url/i.test(d)) return 'A URL do portal de acesso não pertence a este IAM Identity Center: confira a URL e a região.';
  if (/InvalidClient|invalid_client/i.test(e)) return 'O registro do app no IAM Identity Center venceu. Tente de novo.';
  return (`${e}${d ? ': ' + d : ''}` || 'Falha no login da AWS').slice(0, 300);
}
const clients = new Map(); // região → cliente público registrado (vale ~90 dias)
async function awsClient(region) {
  const c = clients.get(region);
  if (c && c.exp > Date.now() + 3600000) return c;
  const j = await awsPost(region, '/client/register', { clientName: 'book-tecnico', clientType: 'public' });
  if (!j.clientId) throw bad(awsExplain(j));
  const n = { id: j.clientId, secret: j.clientSecret, exp: (Number(j.clientSecretExpiresAt) || 0) * 1000 || Date.now() + 30 * 86400000 };
  clients.set(region, n); return n;
}
async function portalGet(region, token, path) {
  const r = await U.request(portal(region) + path, { headers: { 'x-amz-sso_bearer_token': token }, anyStatus: true });
  const txt = await r.text(); let j = {}; try { j = JSON.parse(txt); } catch (e) { /* vazio */ }
  if (r.status === 401) throw bad('A sua sessão da AWS venceu. Entre de novo em 🔑 Conexões (botão "Entrar").', 401);
  if (!r.ok) throw bad(`IAM Identity Center: ${r.status} ${U.errText(j.message || txt)}`, r.status === 403 ? 403 : 502);
  return j;
}
async function awsAccounts(region, token) {
  const out = []; let next = '';
  for (let i = 0; i < 20; i++) {
    const j = await portalGet(region, token, '/assignment/accounts?max_result=100' + (next ? '&next_token=' + encodeURIComponent(next) : ''));
    out.push(...(j.accountList || [])); next = j.nextToken; if (!next) break;
  }
  return out;
}
async function awsRoles(region, token, account) {
  const j = await portalGet(region, token, `/assignment/roles?account_id=${encodeURIComponent(account)}&max_result=100`);
  return j.roleList || [];
}

// ── OCI: login pelo navegador com chave de sessão ──
const ociAuth = (region) => `https://auth.${region}.oraclecloud.com`;
function ociKeys() {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = publicKey.export({ format: 'jwk' });
  return { key: privateKey, n: jwk.n, param: Buffer.from(JSON.stringify({ kty: 'RSA', n: jwk.n, e: jwk.e, kid: 'Ignored' })).toString('base64url') };
}
/** Confere que o token foi emitido para a NOSSA chave (o UPST leva a chave pública no claim "jwk"). */
function ociCheck(token, n) {
  const c = claims(token); let jwk = c.jwk;
  if (typeof jwk === 'string') { try { jwk = JSON.parse(jwk); } catch (e) { jwk = null; } }
  if (!jwk || jwk.n !== n) throw bad('Resposta de login inválida (o token não é desta sessão). Tente de novo.');
  if (!c.tenant) throw bad('O token da OCI não informou a tenancy. Tente de novo.');
  return c;
}
async function ociRefresh(s) {
  const url = ociAuth(s.region) + '/v1/authentication/refresh';
  const body = JSON.stringify({ currentToken: s.token });
  const u = new URL(url);
  const headers = { date: new Date().toUTCString(), host: u.host, 'content-type': 'application/json', 'content-length': String(Buffer.byteLength(body)), 'x-content-sha256': crypto.createHash('sha256').update(body).digest('base64') };
  const names = ['(request-target)', 'date', 'host', 'x-content-sha256', 'content-type', 'content-length'];
  const signing = names.map((n) => (n === '(request-target)' ? `(request-target): post ${u.pathname}` : `${n}: ${headers[n]}`)).join('\n');
  headers.authorization = `Signature version="1",keyId="ST$${s.token}",algorithm="rsa-sha256",headers="${names.join(' ')}",signature="${crypto.sign('sha256', Buffer.from(signing), s.key).toString('base64')}"`;
  const r = await U.request(url, { method: 'POST', headers, body, anyStatus: true });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.token) return null;
  return j.token;
}
const OCI_PAGE = `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>Book Técnico</title><body style="font-family:'Segoe UI',system-ui;max-width:520px;margin:16vh auto;padding:0 16px;text-align:center"><h2>Concluindo o login…</h2><script>
var h = location.hash.slice(1); history.replaceState(null, '', '/');
fetch('/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: h }).then(function (r) { return r.text(); }).then(function (t) { document.open(); document.write(t); document.close(); });
</script>`;

/** Começa um login. o: { who, cliente, conn, type, cfg, mode, local } → o que a tela mostra. */
async function start(o) {
  const s = setup(o.type, o.cfg);
  const key = keyOf(o.who, o.cliente, o.conn, o.cfg);
  for (const x of pending.values()) if (x.key === key && x.status === 'pending') end(x, 'Outro login foi iniciado para esta conexão.');
  if ([...pending.values()].filter((x) => x.status === 'pending').length >= 30) throw bad('Há logins demais em andamento. Aguarde alguns minutos.', 429);
  const p = { id: b64u(18), who: o.who, key, type: o.type, status: 'pending', auth: s.auth };
  const out = { id: p.id, mode: o.type === 'aws' ? 'code' : 'browser' };
  if (o.type === 'aws') {
    const cl = await awsClient(s.region);
    const d = await awsPost(s.region, '/device_authorization', { clientId: cl.id, clientSecret: cl.secret, startUrl: s.start });
    if (!d.deviceCode) throw bad(awsExplain(d));
    out.code = d.userCode;
    const okUrl = (x) => /^https:\/\/([a-z0-9-]+\.)*(awsapps\.com|amazonaws\.com|amazonaws\.com\.cn)\//i.test(String(x || ''));
    out.url = okUrl(d.verificationUriComplete) ? d.verificationUriComplete : okUrl(d.verificationUri) ? d.verificationUri : `https://device.sso.${s.region}.amazonaws.com/`;
    awsPoll(p, s, cl, d, o.cfg);
  } else {
    if (!o.local) throw bad('O login da OCI pelo navegador só funciona com o Book Técnico aberto no mesmo computador (app local): a Oracle devolve a sessão para http://localhost:8181. No site, use a chave de API.');
    // a porta é uma só: um login da OCI abandonado em outra conexão (aba fechada) seguraria a porta por 10 min
    for (const x of pending.values()) if (x.type === 'oci' && x.who === o.who && x.status === 'pending') end(x, 'Outro login da OCI foi iniciado neste computador.');
    const k = ociKeys(); const nonce = crypto.randomUUID();
    p.listener = http.createServer((req, res) => {
      const u = new URL(req.url, 'http://localhost');
      const html = (code, body) => { res.writeHead(code, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', Connection: 'close' }); res.end(body); };
      if (req.method === 'GET' && u.pathname === '/') return html(200, OCI_PAGE);
      if (req.method !== 'POST' || u.pathname !== '/token') { res.writeHead(404, { Connection: 'close' }); return res.end(); }
      let raw = ''; req.on('data', (c) => { raw += c; if (raw.length > 64 * 1024) req.destroy(); });
      req.on('end', () => {
        if (p.used || p.status !== 'pending') return html(400, page(false, 'Este endereço de login não vale mais. Comece de novo em Conexões.'));
        const q = new URLSearchParams(raw);
        if (q.get('error')) { p.used = true; const m = 'O login foi recusado ou cancelado na página da Oracle.'; html(400, page(false, m)); return end(p, m); }
        const token = q.get('security_token') || q.get('access_token') || '';
        try {
          const c = ociCheck(token, k.n); p.used = true;
          sessions.set(key, { type: 'oci', auth: s.auth, token, key: k.key, pub: k.n, tenancy: c.tenant, region: s.region, exp: (Number(c.exp) || 0) * 1000 || Date.now() + 3600000, sessExp: (Number(c.sess_exp) || 0) * 1000 || Date.now() + 86400000, user: c.user_name || c.name || c.sub || 'conta OCI', at: Date.now() });
          p.user = sessions.get(key).user;
          html(200, page(true, 'Pode fechar esta aba e voltar para o Book Técnico.')); end(p);
        } catch (e) { html(400, page(false, e.message)); }
      });
    });
    await new Promise((ok, no) => { p.listener.once('error', (e) => no(e.code === 'EADDRINUSE' ? bad(`A porta ${OCI_PORT} deste computador está em uso (outro login da OCI aberto?). Feche e tente de novo.`) : e)); p.listener.listen(OCI_PORT, '127.0.0.1', ok); });
    out.url = `https://login.${s.region}.oraclecloud.com/v1/oauth2/authorize?` + new URLSearchParams({ action: 'login', client_id: 'iaas_console', response_type: 'token id_token', nonce, scope: 'openid', public_key: k.param, redirect_uri: `http://localhost:${OCI_PORT}` });
  }
  pending.set(p.id, p);
  p.timer = setTimeout(() => end(p, 'O tempo para entrar acabou. Tente de novo.'), WAIT); p.timer.unref();
  return out;
}
async function awsPoll(p, s, cl, d, cfg) {
  let every = Math.max(1, Number(d.interval) || 5) * 1000;
  while (!p.closed) {
    await new Promise((r) => setTimeout(r, every).unref());
    if (p.closed) return;
    try {
      const j = await awsPost(s.region, '/token', { clientId: cl.id, clientSecret: cl.secret, grantType: 'urn:ietf:params:oauth:grant-type:device_code', deviceCode: d.deviceCode });
      if (p.closed) return;
      if (/authorization_pending|AuthorizationPending/i.test(j.error || '')) continue;
      if (/slow_down|SlowDown/i.test(j.error || '')) { every += 5000; continue; }
      if (!j.accessToken) { end(p, awsExplain(j)); return; }
      let user = new URL(s.start).host;
      try { const acc = await awsAccounts(s.region, j.accessToken); user += ` · ${acc.length} conta(s)`; } catch (e) { /* só o rótulo */ }
      sessions.set(p.key, { type: 'aws', auth: s.auth, token: j.accessToken, exp: Date.now() + (Number(j.expiresIn) || 28800) * 1000, region: s.region, user, at: Date.now() });
      p.user = user; end(p);
    } catch (e) { if (e.status) end(p, e.message); /* falha de rede: tenta até o prazo */ }
  }
}
const has = (id) => pending.has(String(id));
const status = (id, who) => { const p = pending.get(String(id)); return p && p.who === who ? { status: p.status, error: p.error || '', user: p.user || '' } : { status: 'error', error: 'Login não encontrado. Comece de novo.' }; };
function cancel(id, who) { const p = pending.get(String(id)); if (p && p.who === who) end(p, 'Login cancelado.'); }

// ── uso ──
const live = (s, type, cfg) => { try { return s && s.type === type && s.auth === setup(type, cfg).auth && (type === 'aws' ? s.exp > Date.now() : s.sessExp > Date.now()); } catch (e) { return false; } };
async function info(who, cliente, conn, type, cfg) {
  const s = sessions.get(keyOf(who, cliente, conn, cfg));
  return live(s, type, cfg) ? { user: s.user, tenant: type === 'oci' ? s.tenancy : '' } : null;
}
async function logout(who, cliente, conn, cfg) { sessions.delete(keyOf(who, cliente, conn, cfg)); }

/** Conexão pronta para o conector: cfg.userToken() entrega as credenciais desta pessoa (AWS: chaves temporárias; OCI: token + chave). */
function attach(who, cliente, conn, type, cfg) {
  if (!cfg || cfg.authMode !== 'user' || !supports(type)) return cfg;
  const key = keyOf(who, cliente, conn, cfg);
  return Object.assign({}, cfg, { userToken: () => credsFor(key, type, cfg) });
}
const NEED = { aws: 'Entre com a sua conta AWS em 🔑 Conexões (botão "Entrar").', oci: 'Entre com a sua conta OCI em 🔑 Conexões (botão "Entrar com a Oracle", no app local).' };
const renewing = new Map();
async function credsFor(key, type, cfg) {
  const s = sessions.get(key);
  if (!live(s, type, cfg)) { if (s) sessions.delete(key); throw bad(s ? `A sua sessão venceu. ${NEED[type]}` : NEED[type], 401); }
  if (renewing.has(key)) return renewing.get(key);
  const job = (async () => {
    if (type === 'aws') {
      const acc = String(cfg.accountId || '').replace(/\D/g, ''); const role = String(cfg.roleName || '').trim();
      const want = acc + '|' + role;
      if (s.creds && s.creds.want === want && s.creds.exp > Date.now() + 120000) return s.creds.v;
      let account = acc;
      if (!account) {
        const list = await awsAccounts(s.region, s.token);
        if (list.length !== 1) throw bad(list.length ? `A sua conta tem acesso a ${list.length} contas AWS: informe o "ID da conta" na conexão (${list.slice(0, 8).map((a) => `${a.accountId} ${a.accountName || ''}`.trim()).join(', ')}${list.length > 8 ? '…' : ''}).` : 'A sua conta não tem nenhuma conta AWS atribuída no IAM Identity Center.');
        account = list[0].accountId;
      }
      let roleName = role;
      if (!roleName) {
        const roles = await awsRoles(s.region, s.token, account);
        if (roles.length !== 1) throw bad(roles.length ? `Na conta ${account} você tem ${roles.length} papéis: informe o "Papel (permission set)" na conexão (${roles.map((r) => r.roleName).join(', ')}). Prefira um de leitura, como ReadOnlyAccess.` : `Você não tem nenhum papel na conta ${account}.`);
        roleName = roles[0].roleName;
      }
      const j = await portalGet(s.region, s.token, `/federation/credentials?account_id=${encodeURIComponent(account)}&role_name=${encodeURIComponent(roleName)}`);
      const rc = j.roleCredentials || {};
      if (!rc.accessKeyId) throw bad('O IAM Identity Center não devolveu credenciais para este papel.', 502);
      const v = { accessKeyId: rc.accessKeyId, secretAccessKey: rc.secretAccessKey, sessionToken: rc.sessionToken };
      s.creds = { want, v, exp: Number(rc.expiration) || Date.now() + 3600000 };
      return v;
    }
    // OCI: o token dura ~1 h e é renovado até o fim da sessão (até 24 h)
    if (s.exp < Date.now() + 120000) {
      const t = await ociRefresh(s).catch(() => null);
      if (!t) { sessions.delete(key); throw bad(`A sua sessão da OCI venceu. ${NEED.oci}`, 401); }
      const c = claims(t); s.token = t; s.exp = (Number(c.exp) || 0) * 1000 || Date.now() + 3600000;
    }
    return { token: s.token, key: s.key, tenancy: s.tenancy, region: s.region };
  })().finally(() => renewing.delete(key));
  renewing.set(key, job);
  return job;
}

module.exports = { supports, start, status, cancel, has, info, logout, attach, _setup: setup, _sessions: sessions, _clients: clients, OCI_PORT };
