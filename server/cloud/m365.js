/* ═══ Conector Microsoft 365 — OAuth client credentials + Microsoft Graph (somente leitura) ═══
 * Config (por cliente): { tenantId, clientId, clientSecret }
 * App Registration com permissões de APLICATIVO do Microsoft Graph e consentimento de administrador:
 *   Directory.Read.All, Organization.Read.All, Reports.Read.All, Sites.Read.All, SecurityEvents.Read.All,
 *   ServiceHealth.Read.All, AuditLog.Read.All e UserAuthenticationMethod.Read.All.
 * Ou authMode: 'user' → login com a conta da pessoa (ms-user.js), com as mesmas permissões delegadas.
 * Nada é alterado no tenant (nem a opção de ocultar nomes nos relatórios: se estiver ligada, só avisa).
 * As planilhas têm as mesmas colunas que js/import/m365.js usa para a planilha do assessment.
 */
const dns = require('dns');
const U = require('./util');
const GRAPH = 'https://graph.microsoft.com/v1.0';
const tokens = new Map();

async function token(cfg) {
  if (cfg.authMode === 'user') return U.userToken(cfg);
  ['tenantId', 'clientId', 'clientSecret'].forEach((k) => { if (!cfg[k]) throw new Error(`Configuração do Microsoft 365 incompleta: falta "${k}".`); });
  const key = cfg.tenantId + cfg.clientId;
  const t = tokens.get(key);
  if (t && t.secret === cfg.clientSecret && t.exp > Date.now() + 60000) return t.token;
  const j = await (await U.request(`https://login.microsoftonline.com/${encodeURIComponent(cfg.tenantId)}/oauth2/v2.0/token`, {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: cfg.clientId, client_secret: cfg.clientSecret, scope: 'https://graph.microsoft.com/.default' })
  })).json();
  tokens.set(key, { token: j.access_token, secret: cfg.clientSecret, exp: Date.now() + j.expires_in * 1000 });
  return j.access_token;
}
const call = async (cfg, path) => U.request(path.startsWith('http') ? path : GRAPH + path, { headers: { authorization: 'Bearer ' + (await token(cfg)) }, timeout: 120000 }, 5);
const one = async (cfg, path) => (await call(cfg, path)).json();
/** GET paginado (@odata.nextLink). */
async function get(cfg, path, maxPages = 100) {
  const out = []; let url = path; let n = 0;
  while (url && n++ < maxPages) { const j = await one(cfg, url); out.push(...(j.value || [])); url = j['@odata.nextLink']; }
  return out;
}
/** Erro de permissão: diz qual permissão falta. */
async function need(perm, fn) {
  try { return await fn(); }
  catch (e) { if (e.status === 403 || e.status === 401) { const x = new Error(`sem acesso: confira a permissão ${perm} do Microsoft Graph e o consentimento de administrador. No login com a sua conta, ela também precisa de uma função que leia isto (ex.: Leitor Global).`); x.status = e.status; throw x; } throw e; }
}

/** CSV dos relatórios de uso (aspas e vírgulas dentro das aspas). */
function parseCsv(text) {
  const rows = []; let row = [], cur = '', q = false;
  const t = String(text || '').replace(/^﻿/, '');
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"') { if (t[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; continue; }
    if (c === '"') q = true;
    else if (c === ',') { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(cur); cur = ''; if (row.some((x) => x !== '')) rows.push(row); row = []; }
    else cur += c;
  }
  row.push(cur); if (row.some((x) => x !== '')) rows.push(row);
  const head = (rows.shift() || []).map((x) => x.trim());
  return rows.map((r) => Object.fromEntries(head.map((f, i) => [f, r[i] ?? ''])));
}
const report = async (cfg, name) => need('Reports.Read.All', async () => parseCsv(await (await call(cfg, `/reports/${name}(period='D30')`)).text()));
const gb = (b) => { const n = Number(b); return isFinite(n) && String(b).trim() !== '' ? (Math.round((n / 1073741824) * 100) / 100).toFixed(2).replace('.', ',') : ''; };
const day = (d) => String(d || '').slice(0, 10);
const bySize = (k) => (a, b) => Number(String(b[k]).replace(',', '.')) - Number(String(a[k]).replace(',', '.'));
/** Nomes ocultos nos relatórios (Centro de administração › Configurações › Relatórios). */
const hidden = (rows, k) => rows.length > 0 && rows.every((r) => !String(r[k] || '').includes('@'));
const HIDDEN = { kind: 'warning', message: 'os nomes estão ocultos nos relatórios deste tenant (Centro de administração do Microsoft 365 › Configurações › Configurações da organização › Relatórios). Os números vieram; os nomes, não.' };

const users = (cfg) => need('Directory.Read.All', () => get(cfg, '/users?$select=id,displayName,userPrincipalName,accountEnabled,userType,assignedLicenses&$top=999'));

async function test(cfg) {
  const [o] = await need('Organization.Read.All', () => get(cfg, '/organization?$select=id,displayName,verifiedDomains'));
  return { message: `Conectado ao Microsoft 365 — ${(o && o.displayName) || cfg.tenantId} (${((o && o.verifiedDomains) || []).length} domínio(s)).` };
}

async function tenant(cfg) {
  const [o = {}] = await need('Organization.Read.All', () => get(cfg, '/organization?$select=id,displayName,verifiedDomains'));
  const us = await users(cfg);
  const dom = (o.verifiedDomains || []);
  return [U.sheet('tenant', 'Tenant Microsoft 365 (API)', [{ 'Tenant': o.displayName || '', 'Tenant ID': o.id || cfg.tenantId, 'Domínio padrão': (dom.find((d) => d.isDefault) || {}).name || '', 'Domínios': dom.length,
    'Usuários': us.length, 'Ativos': us.filter((u) => u.accountEnabled).length, 'Bloqueados': us.filter((u) => !u.accountEnabled).length, 'Licenciados': us.filter((u) => (u.assignedLicenses || []).length).length, 'Convidados': us.filter((u) => u.userType === 'Guest').length }])];
}

async function licenses(cfg) {
  const rows = (await need('Organization.Read.All', () => get(cfg, '/subscribedSkus'))).map((s) => {
    const total = (s.prepaidUnits && s.prepaidUnits.enabled) || 0, used = s.consumedUnits || 0;
    return { 'Licença': s.skuPartNumber, 'Compradas': total, 'Atribuídas': used, 'Livres': total - used };
  });
  return [U.sheet('m365_licenses', 'Licenças Microsoft 365', rows)];
}

async function storage(cfg) {
  const out = [];
  const sites = await report(cfg, 'getSharePointSiteUsageDetail');
  // o relatório costuma vir sem a URL: completa pelo ID do site (Sites.Read.All); sem permissão, segue sem nome
  let byId = {};
  if (sites.some((r) => !r['Site URL'])) {
    // getAllSites só aceita aplicativo; com a conta da pessoa, a busca traz os sites que ela vê
    try { (await get(cfg, cfg.authMode === 'user' ? '/sites?search=*&$select=id,displayName,webUrl&$top=200' : '/sites/getAllSites?$select=id,displayName,webUrl&$top=999')).forEach((s) => { const id = String(s.id).split(',')[1]; if (id) byId[id.toLowerCase()] = s; }); } catch (e) { byId = {}; }
  }
  const rows = sites.filter((r) => !/^true$/i.test(r['Is Deleted'])).map((r) => {
    const s = byId[String(r['Site Id'] || '').toLowerCase()] || {};
    return { 'Site': s.displayName || '', 'URL': r['Site URL'] || s.webUrl || '', 'Responsável': r['Owner Display Name'] || r['Owner Principal Name'] || '', 'Uso (GB)': gb(r['Storage Used (Byte)']), 'Arquivos': r['File Count'] || '', 'Última atividade': r['Last Activity Date'] || '' };
  }).sort(bySize('Uso (GB)'));
  out.push(U.sheet('m365_sharepoint', 'Sites SharePoint', rows));
  const od = (await report(cfg, 'getOneDriveUsageAccountDetail')).filter((r) => !/^true$/i.test(r['Is Deleted']));
  out.push(U.sheet('m365_onedrive', 'Contas OneDrive', od.map((r) => ({ 'Usuário': r['Owner Display Name'] || '', 'Conta': r['Owner Principal Name'] || '', 'Uso (GB)': gb(r['Storage Used (Byte)']), 'Arquivos': r['File Count'] || '', 'Última atividade': r['Last Activity Date'] || '' })).sort(bySize('Uso (GB)'))));
  if (hidden(od, 'Owner Principal Name')) out.push(HIDDEN);
  return out;
}

async function exchange(cfg) {
  const mb = (await report(cfg, 'getMailboxUsageDetail')).filter((r) => !/^true$/i.test(r['Is Deleted']));
  const out = [U.sheet('m365_mailboxes', 'Caixas de e-mail', mb.map((r) => ({ 'Nome': r['Display Name'] || '', 'E-mail': r['User Principal Name'] || '', 'Uso (GB)': gb(r['Storage Used (Byte)']), 'Itens': r['Item Count'] || '', 'Última atividade': r['Last Activity Date'] || '', 'Criada em': r['Created Date'] || '' })).sort(bySize('Uso (GB)')))];
  if (hidden(mb, 'User Principal Name')) out.push(HIDDEN);
  return out;
}

/** Microsoft Secure Score: pontuação + ações recomendadas (também usado pelo conector "Microsoft Secure Score"). */
async function secureScore(cfg) {
  const out = [];
  const last = (await need('SecurityEvents.Read.All', () => one(cfg, '/security/secureScores?$top=1'))).value || [];
  if (last[0]) {
    const s = last[0]; const prof = {};
    (await get(cfg, '/security/secureScoreControlProfiles').catch(() => [])).forEach((p) => { prof[p.id] = p; });
    const pct = s.maxScore ? Math.round((s.currentScore / s.maxScore) * 1000) / 10 : 0;
    out.push(U.sheet('score', 'Microsoft Secure Score (API)', [{ 'Fonte': 'Microsoft Secure Score', 'Pontuação': pct, 'Máximo': 100, 'Classificação': `${String(s.currentScore).replace('.', ',')} de ${String(s.maxScore).replace('.', ',')} pontos` }]));
    const recs = (s.controlScores || []).map((c) => { const p = prof[c.controlName] || {}; return { p, c, max: p.maxScore, left: p.maxScore != null ? p.maxScore - c.score : null, full: Number(c.scoreInPercentage) >= 100 }; })
      .filter((x) => !x.p.deprecated && !x.full && (x.left == null || x.left > 0)).sort((a, b) => (b.left ?? -1) - (a.left ?? -1));
    out.push(U.sheet('score_recs', 'Ações recomendadas (Secure Score)', recs.map((x) => ({ 'Recomendação': x.p.title || x.c.controlName, 'Categoria': x.p.controlCategory || x.c.controlCategory || '', 'Pontos atuais': String(x.c.score).replace('.', ','), 'Pontos possíveis': x.max == null ? '' : String(x.max).replace('.', ',') }))));
  }
  return out;
}
/** Contas com funções de administrador global / leitor global / administrador de funções privilegiadas. */
async function admins(cfg) {
  const rows = [];
  const roles = (await need('Directory.Read.All', () => get(cfg, '/directoryRoles?$select=id,displayName'))).filter((r) => /^(global administrator|company administrator|global reader|privileged role administrator)$/i.test(r.displayName));
  for (const r of roles) for (const m of await get(cfg, `/directoryRoles/${r.id}/members?$select=id,displayName,userPrincipalName`)) rows.push({ 'Função': r.displayName, 'Nome': m.displayName || '', 'Usuário': m.userPrincipalName || '' });
  return U.sheet('m365_admins', 'Administradores globais', rows.sort((a, b) => a['Função'].localeCompare(b['Função'])));
}

async function security(cfg) {
  const out = [];
  const warn = (what, e) => out.push({ kind: 'warning', message: `${what}: ${e.message}` });
  try { out.push(...await secureScore(cfg)); } catch (e) { warn('Secure Score', e); }
  try { out.push(await admins(cfg)); } catch (e) { warn('Administradores', e); }
  try { out.push(U.sheet('m365_mfa', 'Contas sem MFA', await noMfa(cfg))); } catch (e) { warn('MFA', e); }
  try { out.push(U.sheet('m365_domains', 'Autenticação de e-mail por domínio', await domains(cfg))); } catch (e) { warn('Domínios', e); }
  return out;
}

const METHOD = { microsoftAuthenticatorAuthenticationMethod: 'Microsoft Authenticator', phoneAuthenticationMethod: 'Telefone', fido2AuthenticationMethod: 'FIDO2', softwareOathAuthenticationMethod: 'Código (OATH)', hardwareOathAuthenticationMethod: 'Token (OATH)', windowsHelloForBusinessAuthenticationMethod: 'Windows Hello', emailAuthenticationMethod: 'E-mail', passwordAuthenticationMethod: 'Senha', temporaryAccessPassAuthenticationMethod: 'Acesso temporário' };
/** Contas ativas sem método forte. Relatório pronto (Entra ID P1) ou, sem ele, um usuário por vez. */
async function noMfa(cfg) {
  const us = (await users(cfg)).filter((u) => u.accountEnabled && u.userType !== 'Guest');
  let rep = null;
  try { rep = await get(cfg, '/reports/authenticationMethods/userRegistrationDetails?$top=999'); } catch (e) { rep = null; }
  if (rep && rep.length) {
    const by = new Map(rep.map((r) => [r.id, r]));
    return us.filter((u) => by.has(u.id) && !by.get(u.id).isMfaRegistered).map((u) => ({ 'Nome': u.displayName || '', 'Usuário': u.userPrincipalName, 'Licenciado': (u.assignedLicenses || []).length ? 'Sim' : 'Não', 'Métodos': (by.get(u.id).methodsRegistered || []).join(', ') || 'Senha' }));
  }
  const rows = [];
  let failed = 0, lastErr = null;
  await U.pool(us, 6, async (u) => {
    if (failed && failed >= 5 && !rows.length) return; // sem permissão: não insiste em todos os usuários
    try {
      const ms = (await one(cfg, `/users/${u.id}/authentication/methods`)).value || [];
      const names = ms.map((m) => String(m['@odata.type'] || '').split('.').pop());
      if (!names.some((n) => /authenticator|phone|fido2|oath|windowsHello|passkey/i.test(n))) rows.push({ 'Nome': u.displayName || '', 'Usuário': u.userPrincipalName, 'Licenciado': (u.assignedLicenses || []).length ? 'Sim' : 'Não', 'Métodos': names.map((n) => METHOD[n] || n).join(', ') || 'Senha' });
    } catch (e) { failed++; lastErr = e; }
  });
  if (failed && failed >= us.length * 0.5) throw (lastErr.status === 403 || lastErr.status === 401 ? new Error('sem acesso: confira a permissão de aplicativo UserAuthenticationMethod.Read.All (ou AuditLog.Read.All com Entra ID P1).') : lastErr);
  return rows.sort((a, b) => a['Usuário'].localeCompare(b['Usuário']));
}

/** SPF, DMARC e DKIM de cada domínio de e-mail (consulta de DNS público). */
async function domains(cfg, resolver) {
  const R = resolver || new dns.promises.Resolver({ timeout: 4000, tries: 2 });
  const list = (await need('Directory.Read.All', () => get(cfg, '/domains'))).filter((d) => d.isVerified && !/\.onmicrosoft\.com$/i.test(d.id) && (!d.supportedServices || d.supportedServices.includes('Email')));
  // "não existe" é resposta (ausente); falha de rede não é: fica "Não verificado", para não virar recomendação errada
  const look = async (fn) => { try { return await fn(); } catch (e) { if (['ENOTFOUND', 'ENODATA'].includes(e.code)) return []; return null; } };
  return U.pool(list, 4, async (d) => {
    const txt = await look(() => R.resolveTxt(d.id)); const dm = await look(() => R.resolveTxt('_dmarc.' + d.id));
    const k1 = await look(() => R.resolveCname('selector1._domainkey.' + d.id)); const k2 = await look(() => R.resolveCname('selector2._domainkey.' + d.id));
    const has = (l, re) => (l === null ? null : l.map((x) => x.join('')).find((x) => re.test(x)) || '');
    const spf = has(txt, /^v=spf1/i), dmarc = has(dm, /^v=DMARC1/i);
    const yn = (v) => (v === null ? 'Não verificado' : v ? 'Sim' : 'Não');
    return { 'Domínio': d.id, 'SPF': yn(spf), 'DMARC': yn(dmarc), 'Política DMARC': dmarc ? (dmarc.match(/;\s*p=(\w+)/i) || [])[1] || '' : '', 'DKIM (registros)': k1 === null || k2 === null ? 'Não verificado' : yn(k1.length && k2.length) };
  });
}

async function health(cfg, opts = {}) {
  const from = opts.from || '', to = opts.to || '9999';
  const all = await need('ServiceHealth.Read.All', () => get(cfg, '/admin/serviceAnnouncement/issues?$top=100'));
  const rows = all.filter((x) => { const s = day(x.startDateTime); return s >= from && s <= to; }).sort((a, b) => String(b.startDateTime).localeCompare(String(a.startDateTime)))
    .map((x) => ({ 'ID': x.id, 'Serviço': x.service || '', 'Tipo': /incident/i.test(x.classification) ? 'Incidente' : 'Aviso', 'Título': x.title || '', 'Início': day(x.startDateTime), 'Resolvido': x.isResolved ? 'Sim' : 'Não' }));
  return [U.sheet('m365_health', 'Alertas do Microsoft 365 no mês', rows)];
}

const PULL = { tenant, licenses, storage, exchange, security, health };
async function pull(cfg, kind, opts = {}) { return PULL[kind](cfg, opts); }

// OWN: tipos próprios (o servidor não usa os das clouds)
module.exports = { label: 'Microsoft 365', test, pull, OWN: Object.keys(PULL), _parseCsv: parseCsv, _domains: domains,
  // usados pelos conectores Microsoft Secure Score e Entra ID (mesmo App Registration / mesmo login)
  graph: { token, one, get, need, secureScore, admins, noMfa } };
