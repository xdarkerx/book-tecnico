/* ═══ Conector Google Workspace — conta de serviço com delegação em todo o domínio (somente leitura) ═══
 * Config (por cliente): { serviceAccountJson, adminEmail: 'admin@empresa.com' (super admin que a conta de serviço representa), customerId?: 'my_customer' }
 * No Google Cloud: crie uma conta de serviço e uma chave JSON. No Admin Console (Segurança › Acesso e controle de dados ›
 * Controles de API › Delegação em todo o domínio), autorize o Client ID dela com os escopos de SCOPES (todos de leitura).
 * As mesmas seções do Microsoft 365 (js/import/gws.js): Geral, Licenças, Drive, Gmail, Segurança e Saúde dos serviços.
 */
const crypto = require('crypto');
const dns = require('dns');
const U = require('./util');

const SCOPES = [
  'https://www.googleapis.com/auth/admin.directory.user.readonly',
  'https://www.googleapis.com/auth/admin.directory.domain.readonly',
  'https://www.googleapis.com/auth/admin.directory.customer.readonly',
  'https://www.googleapis.com/auth/admin.reports.usage.readonly',
  'https://www.googleapis.com/auth/apps.licensing',
  'https://www.googleapis.com/auth/apps.alerts'
];
const DIR = 'https://admin.googleapis.com/admin/directory/v1';
const REP = 'https://admin.googleapis.com/admin/reports/v1';
const STATUS_URL = 'https://www.google.com/appsstatus/dashboard/incidents.json';
const tokens = new Map();
const b64u = (b) => Buffer.from(b).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');

function account(cfg) {
  if (!cfg.serviceAccountJson) throw new Error('Informe o JSON da conta de serviço do Google Workspace.');
  let sa; try { sa = typeof cfg.serviceAccountJson === 'string' ? JSON.parse(cfg.serviceAccountJson) : cfg.serviceAccountJson; } catch (e) { throw new Error('JSON da conta de serviço inválido.'); }
  if (!sa.client_email || !sa.private_key) throw new Error('JSON da conta de serviço inválido (faltam client_email e private_key).');
  if (!/^[^@\s]+@[^@\s]+$/.test(String(cfg.adminEmail || '').trim())) throw new Error('Informe o e-mail de um super administrador do Workspace (a conta de serviço age em nome dele).');
  return sa;
}
async function token(cfg) {
  const sa = account(cfg); const sub = String(cfg.adminEmail).trim();
  const key = sa.client_email + '|' + sub;
  const t = tokens.get(key);
  if (t && t.pk === sa.private_key && t.exp > Date.now() + 60000) return t.token;
  const now = Math.floor(Date.now() / 1000);
  const aud = sa.token_uri || 'https://oauth2.googleapis.com/token';
  const unsigned = b64u(JSON.stringify({ alg: 'RS256', typ: 'JWT' })) + '.' + b64u(JSON.stringify({ iss: sa.client_email, sub, scope: SCOPES.join(' '), aud, iat: now, exp: now + 3600 }));
  const jwt = unsigned + '.' + b64u(crypto.sign('sha256', Buffer.from(unsigned), sa.private_key));
  let j;
  try { j = await (await U.request(aud, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwt }) })).json(); }
  catch (e) {
    if (/unauthorized_client|access_denied|invalid_grant/i.test(e.message)) throw new Error(`O Google recusou a delegação (${e.message}). No Admin Console › Segurança › Controles de API › Delegação em todo o domínio, autorize o Client ID ${sa.client_id || ''} com os escopos indicados em 🔑 Conexões, e confira se ${sub} é super administrador.`);
    throw e;
  }
  tokens.set(key, { token: j.access_token, pk: sa.private_key, exp: Date.now() + j.expires_in * 1000 });
  return j.access_token;
}
const one = async (cfg, url) => (await U.request(url, { headers: { authorization: 'Bearer ' + (await token(cfg)) }, timeout: 120000 }, 4)).json();
/** GET paginado (nextPageToken), juntando a lista `field` de cada página. */
async function list(cfg, url, field, maxPages = 200) {
  const out = []; let page = null; let n = 0;
  do {
    const j = await one(cfg, url + (page ? (url.includes('?') ? '&' : '?') + 'pageToken=' + encodeURIComponent(page) : ''));
    out.push(...(j[field] || [])); page = j.nextPageToken;
  } while (page && ++n < maxPages);
  return out;
}
/** Erro de permissão: diz qual escopo falta. */
async function need(scope, fn) {
  try { return await fn(); }
  catch (e) { if (e.status === 403 || e.status === 401) throw Object.assign(new Error(`sem acesso: autorize o escopo ${scope} na delegação em todo o domínio (Admin Console › Segurança › Controles de API) — ${e.message}`), { status: e.status }); throw e; }
}
/** Mesmo dado pedido por mais de um tipo na mesma sincronização (ex.: Drive e Gmail usam o mesmo relatório): busca uma vez. */
const memo = new Map();
function cached(cfg, what, fn) {
  const k = what + '|' + String(cfg.adminEmail || '') + '|' + String(cfg.customerId || '') + '|' + crypto.createHash('sha1').update(String(cfg.serviceAccountJson || '')).digest('hex');
  const hit = memo.get(k);
  if (hit && hit.exp > Date.now()) return hit.p;
  const p = fn(); memo.set(k, { p, exp: Date.now() + 120000 });
  p.catch(() => memo.delete(k));
  return p;
}
const cust = (cfg) => encodeURIComponent(String(cfg.customerId || '').trim() || 'my_customer');
const users = (cfg) => cached(cfg, 'users', () => need('admin.directory.user.readonly', () => list(cfg, `${DIR}/users?customer=${cust(cfg)}&maxResults=500&projection=basic&viewType=admin_view`, 'users')));
const active = (u) => !u.suspended && !u.archived;
const name = (u) => (u.name && u.name.fullName) || '';
const gbMb = (mb) => { const n = Number(mb); return isFinite(n) && String(mb).trim() !== '' ? (Math.round((n / 1024) * 100) / 100).toFixed(2).replace('.', ',') : ''; };
const day = (d) => String(d || '').slice(0, 10);
const bySize = (k) => (a, b) => Number(String(b[k]).replace(',', '.')) - Number(String(a[k]).replace(',', '.'));
const ymd = (d) => d.toISOString().slice(0, 10);

/** Relatórios de uso: os dados chegam com 2 a 4 dias de atraso — usa o dia mais recente que já existe. */
async function usage(cfg, path, field = 'usageReports') {
  let lastErr = null;
  for (let back = 2; back <= 7; back++) {
    const d = ymd(new Date(Date.now() - back * 86400000));
    try {
      const rows = await need('admin.reports.usage.readonly', () => list(cfg, path === 'customer' ? `${REP}/usage/dates/${d}` : `${REP}/usage/${path}/dates/${d}?maxResults=1000`, field, 100));
      if (rows.length) return { date: d, rows };
    } catch (e) { lastErr = e; if (e.status === 403 || e.status === 401) throw e; }
  }
  if (lastErr) throw lastErr;
  return { date: '', rows: [] };
}
/** Parâmetros de um relatório de uso → { nome: valor } */
const params = (r) => Object.fromEntries((r.parameters || []).map((p) => [p.name, p.intValue ?? p.stringValue ?? p.datetimeValue ?? p.boolValue ?? '']));
const pick = (p, re) => { const k = Object.keys(p).find((x) => re.test(x)); return k ? p[k] : ''; };

async function test(cfg) {
  const c = await need('admin.directory.customer.readonly', () => one(cfg, `${DIR}/customers/${cust(cfg)}`));
  return { message: `Conectado ao Google Workspace — ${(c.postalAddress && c.postalAddress.organizationName) || c.customerDomain || c.id} (${c.customerDomain || ''}).` };
}

/** Licenças: o relatório de uso do cliente traz compradas e atribuídas por edição (accounts:*_total_licenses / _used_licenses). */
async function licenseRows(cfg) {
  const { rows } = await usage(cfg, 'customer');
  const p = rows[0] ? params(rows[0]) : {};
  const by = {};
  Object.entries(p).forEach(([k, v]) => {
    const m = k.match(/^accounts:(.+)_(total|used)_licenses$/); if (!m) return;
    (by[m[1]] = by[m[1]] || {})[m[2]] = Number(v) || 0;
  });
  const pretty = (s) => s.replace(/^gsuite_/, 'workspace_').split('_').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
  return Object.entries(by).filter(([, x]) => x.total || x.used).map(([k, x]) => ({ 'Licença': pretty(k), 'Compradas': x.total || 0, 'Atribuídas': x.used || 0, 'Livres': Math.max(0, (x.total || 0) - (x.used || 0)) }))
    .sort((a, b) => b['Atribuídas'] - a['Atribuídas']);
}

async function tenant(cfg) {
  const c = await need('admin.directory.customer.readonly', () => one(cfg, `${DIR}/customers/${cust(cfg)}`));
  const dom = await need('admin.directory.domain.readonly', () => one(cfg, `${DIR}/customer/${cust(cfg)}/domains`)).then((j) => j.domains || []).catch(() => []);
  const us = await users(cfg);
  let licensed = '';
  try { const l = await licenseRows(cfg); if (l.length) licensed = l.reduce((s, x) => s + x['Atribuídas'], 0); } catch (e) { /* segue sem */ }
  const row = { 'Tenant': (c.postalAddress && c.postalAddress.organizationName) || c.customerDomain || '', 'Tenant ID': c.id || '', 'Domínio padrão': c.customerDomain || (dom.find((d) => d.isPrimary) || {}).domainName || '', 'Domínios': dom.length || '',
    'Usuários': us.length, 'Ativos': us.filter(active).length, 'Bloqueados': us.filter((u) => !active(u)).length };
  if (licensed !== '') row['Licenciados'] = licensed;
  return [U.sheet('tenant', 'Google Workspace (API)', [row])];
}

async function licenses(cfg) { return [U.sheet('gws_licenses', 'Licenças Google Workspace', await licenseRows(cfg))]; }

/** Uso por usuário (Drive e Gmail vêm no mesmo relatório). */
async function userUsage(cfg) {
  const { date, rows } = await cached(cfg, 'usage', () => usage(cfg, 'users/all'));
  return { date, list: rows.map((r) => ({ email: (r.entity && r.entity.userEmail) || '', p: params(r) })) };
}
async function drive(cfg) {
  const [{ list: us }, dir] = await Promise.all([userUsage(cfg), users(cfg)]);
  const nm = new Map(dir.map((u) => [String(u.primaryEmail).toLowerCase(), name(u)]));
  const rows = us.map(({ email, p }) => ({ 'Usuário': nm.get(email.toLowerCase()) || '', 'Conta': email, 'Uso (GB)': gbMb(p['accounts:drive_used_quota_in_mb']),
    'Itens': pick(p, /^drive:num_owned_items_total$/) || '', 'Última atividade': day(pick(p, /^drive:last_active_usage_time$|^accounts:drive_last_active/)) }))
    .filter((r) => r['Uso (GB)'] !== '').sort(bySize('Uso (GB)'));
  return [U.sheet('gws_drive', 'Uso do Google Drive', rows)];
}
async function gmail(cfg) {
  const [{ list: us }, dir] = await Promise.all([userUsage(cfg), users(cfg)]);
  const by = new Map(dir.map((u) => [String(u.primaryEmail).toLowerCase(), u]));
  const rows = us.map(({ email, p }) => { const u = by.get(email.toLowerCase()) || {}; return { 'Nome': name(u), 'E-mail': email, 'Uso (GB)': gbMb(p['accounts:gmail_used_quota_in_mb']),
    'Última atividade': day(p['gmail:last_interaction_time'] || p['accounts:last_login_time']), 'Criada em': day(u.creationTime) }; })
    .filter((r) => r['Uso (GB)'] !== '' && (!by.get(r['E-mail'].toLowerCase()) || active(by.get(r['E-mail'].toLowerCase())))).sort(bySize('Uso (GB)'));
  return [U.sheet('gws_gmail', 'Caixas do Gmail', rows)];
}

async function security(cfg, opts = {}) {
  const out = [];
  const warn = (what, e) => out.push({ kind: 'warning', message: `${what}: ${e.message}` });
  let us = [];
  try { us = await users(cfg); } catch (e) { warn('Usuários', e); }
  if (us.length) {
    out.push(U.sheet('gws_admins', 'Administradores do Workspace', us.filter((u) => active(u) && (u.isAdmin || u.isDelegatedAdmin))
      .map((u) => ({ 'Função': u.isAdmin ? 'Super administrador' : 'Administrador delegado', 'Nome': name(u), 'Usuário': u.primaryEmail }))
      .sort((a, b) => a['Função'].localeCompare(b['Função']) || a['Usuário'].localeCompare(b['Usuário']))));
    out.push(U.sheet('gws_2sv', 'Contas sem verificação em duas etapas', us.filter((u) => active(u) && !u.isEnrolledIn2Sv)
      .map((u) => ({ 'Nome': name(u), 'Usuário': u.primaryEmail, '2SV obrigatória': u.isEnforcedIn2Sv ? 'Sim' : 'Não', 'Último login': day(u.lastLoginTime) === '1970-01-01' ? 'Nunca' : day(u.lastLoginTime) }))
      .sort((a, b) => a['Usuário'].localeCompare(b['Usuário']))));
  }
  try { out.push(U.sheet('gws_domains', 'Autenticação de e-mail por domínio', await domains(cfg))); } catch (e) { warn('Domínios', e); }
  try {
    const from = (opts.from || ymd(new Date(Date.now() - 30 * 86400000))) + 'T00:00:00Z', to = (opts.to || '9999-12-31') + 'T23:59:59Z';
    const filter = encodeURIComponent(`createTime >= "${from}" AND createTime <= "${to}"`);
    const al = await need('apps.alerts', () => list(cfg, `https://alertcenter.googleapis.com/v1beta1/alerts?pageSize=1000&filter=${filter}`, 'alerts', 20));
    const SEV = { HIGH: 'Alta', MEDIUM: 'Média', LOW: 'Baixa' };
    const ST = { NOT_STARTED: 'Não iniciado', IN_PROGRESS: 'Em andamento', CLOSED: 'Encerrado' };
    out.push(U.sheet('gws_alerts', 'Alertas de segurança (Alert Center)', al.map((a) => { const m = a.metadata || {}; return { 'Data': day(a.createTime), 'Alerta': a.type || '', 'Origem': a.source || '', 'Severidade': SEV[m.severity] || m.severity || '', 'Status': ST[m.status] || m.status || '' }; })
      .sort((a, b) => b['Data'].localeCompare(a['Data']))));
  } catch (e) { warn('Alert Center', e); }
  return out;
}

/** SPF, DMARC e DKIM (seletor "google") de cada domínio verificado (consulta de DNS público). */
async function domains(cfg, resolver) {
  const R = resolver || new dns.promises.Resolver({ timeout: 4000, tries: 2 });
  const list = ((await need('admin.directory.domain.readonly', () => one(cfg, `${DIR}/customer/${cust(cfg)}/domains`))).domains || []).filter((d) => d.verified);
  const look = async (fn) => { try { return await fn(); } catch (e) { if (['ENOTFOUND', 'ENODATA'].includes(e.code)) return []; return null; } };
  return U.pool(list, 4, async (d) => {
    const n = d.domainName;
    const txt = await look(() => R.resolveTxt(n)); const dm = await look(() => R.resolveTxt('_dmarc.' + n)); const dk = await look(() => R.resolveTxt('google._domainkey.' + n));
    const has = (l, re) => (l === null ? null : l.map((x) => x.join('')).find((x) => re.test(x)) || '');
    const spf = has(txt, /^v=spf1/i), dmarc = has(dm, /^v=DMARC1/i), dkim = has(dk, /^v=DKIM1|k=rsa|p=/i);
    const yn = (v) => (v === null ? 'Não verificado' : v ? 'Sim' : 'Não');
    return { 'Domínio': n, 'SPF': yn(spf), 'DMARC': yn(dmarc), 'Política DMARC': dmarc ? (dmarc.match(/;\s*p=(\w+)/i) || [])[1] || '' : '', 'DKIM (google._domainkey)': yn(dkim) };
  });
}

/** Painel de status público do Google Workspace: incidentes que começaram no período. */
async function health(cfg, opts = {}) {
  const from = opts.from || '', to = opts.to || '9999';
  const all = await (await U.request(STATUS_URL, { timeout: 60000 })).json();
  const rows = (Array.isArray(all) ? all : []).filter((x) => { const s = day(x.begin); return s >= from && s <= to; }).sort((a, b) => String(b.begin).localeCompare(String(a.begin)))
    .map((x) => ({ 'ID': x.number || x.id || '', 'Serviço': x.service_name || ((x.affected_products || [])[0] || {}).title || '', 'Tipo': /high|medium/i.test(x.severity || '') ? 'Incidente' : 'Aviso',
      'Título': String(x.external_desc || '').split('\n')[0].slice(0, 300), 'Início': day(x.begin), 'Resolvido': x.end ? 'Sim' : 'Não' }));
  return [U.sheet('gws_health', 'Incidentes do Google Workspace no mês', rows)];
}

const PULL = { tenant, licenses, drive, gmail, security, health };
async function pull(cfg, kind, opts = {}) { return PULL[kind](cfg, opts); }

module.exports = { label: 'Google Workspace', test, pull, OWN: Object.keys(PULL), SCOPES, _domains: domains };
