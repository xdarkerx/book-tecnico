/* ═══ Conector Microsoft Entra ID (Azure AD) — identidades (Microsoft Graph, somente leitura) ═══
 * Config (por cliente): { tenantId, clientId, clientSecret, inactiveDays?: 90 } ou authMode: 'user'
 * Permissões de APLICATIVO: User.Read.All, Directory.Read.All, AuditLog.Read.All (último login e MFA — Entra ID P1),
 * UserAuthenticationMethod.Read.All e, opcional, IdentityRiskyUser.Read.All (usuários em risco — Entra ID P2).
 * Traz: contas sem MFA, contas inativas (sem login há N dias), convidados, administradores e usuários em risco.
 */
const U = require('./util');
const M = require('./m365').graph;

const day = (d) => String(d || '').slice(0, 10);
const dmy = (d) => (d ? new Date(d).toLocaleDateString('pt-BR') : '');
const RISK = { high: 'Alto', medium: 'Médio', low: 'Baixo', none: 'Nenhum', hidden: 'Oculto' };

async function test(cfg) {
  const org = ((await M.need('Directory.Read.All', () => M.one(cfg, '/organization?$select=displayName,verifiedDomains'))).value || [])[0] || {};
  const n = await M.one(cfg, '/users/$count').catch(() => null);
  return { message: `Conectado ao Entra ID${org.displayName ? ' de ' + org.displayName : ''}${typeof n === 'number' ? ` — ${n} usuário(s)` : ''}` };
}

async function users(cfg) {
  const sel = 'id,displayName,userPrincipalName,mail,accountEnabled,userType,createdDateTime,assignedLicenses';
  try { return { list: await M.get(cfg, `/users?$select=${sel},signInActivity&$top=999`), signIn: true }; }
  catch (e) {
    // sem Entra ID P1 ou sem AuditLog.Read.All o Graph recusa o signInActivity: segue sem o último login
    if (e.status === 403 || e.status === 400) return { list: await M.need('User.Read.All', () => M.get(cfg, `/users?$select=${sel}&$top=999`)), signIn: false };
    throw e;
  }
}

async function identity(cfg) {
  const out = [];
  const warn = (what, e) => out.push({ kind: 'warning', message: `${what}: ${e.message}` });
  const days = Number(cfg.inactiveDays) || 90;
  const cut = new Date(Date.now() - days * 86400000).toISOString();
  const { list, signIn } = await users(cfg);
  const last = (u) => { const a = u.signInActivity || {}; return [a.lastSignInDateTime, a.lastNonInteractiveSignInDateTime].filter(Boolean).sort().pop() || ''; };
  const members = list.filter((u) => u.userType !== 'Guest');
  const guests = list.filter((u) => u.userType === 'Guest');
  if (signIn) {
    const idle = members.filter((u) => u.accountEnabled && String(u.createdDateTime || '') < cut && (!last(u) || last(u) < cut))
      .map((u) => ({ 'Nome': u.displayName || '', 'Usuário': u.userPrincipalName, 'Último login': last(u) ? dmy(last(u)) : 'Nunca', 'Licenciado': (u.assignedLicenses || []).length ? 'Sim' : 'Não', 'Criado em': dmy(u.createdDateTime) }))
      .sort((a, b) => a['Usuário'].localeCompare(b['Usuário']));
    out.push(U.sheet('entra_inactive', `Contas sem login há ${days} dias ou mais`, idle));
  } else out.push({ kind: 'warning', message: 'Contas inativas: o último login exige Entra ID P1 e a permissão AuditLog.Read.All.' });
  out.push(U.sheet('entra_guests', 'Convidados (B2B)', guests.map((u) => ({ 'Nome': u.displayName || '', 'E-mail': u.mail || u.userPrincipalName, 'Situação': u.accountEnabled ? 'Ativo' : 'Bloqueado', 'Último login': signIn ? (last(u) ? dmy(last(u)) : 'Nunca') : '', 'Criado em': dmy(u.createdDateTime) }))
    .sort((a, b) => String(a['E-mail']).localeCompare(String(b['E-mail'])))));
  try { out.push(U.sheet('m365_mfa', 'Contas sem MFA', await M.noMfa(cfg))); } catch (e) { warn('MFA', e); }
  try { out.push(await M.admins(cfg)); } catch (e) { warn('Administradores', e); }
  try {
    const risky = await M.get(cfg, "/identityProtection/riskyUsers?$filter=riskState eq 'atRisk' or riskState eq 'confirmedCompromised'", 20);
    out.push(U.sheet('entra_risky', 'Usuários em risco (Identity Protection)', risky.map((r) => ({ 'Nome': r.userDisplayName || '', 'Usuário': r.userPrincipalName || '', 'Risco': RISK[r.riskLevel] || r.riskLevel || '', 'Situação': r.riskState === 'confirmedCompromised' ? 'Comprometido (confirmado)' : 'Em risco', 'Detalhe': r.riskDetail && r.riskDetail !== 'none' ? r.riskDetail : '', 'Atualizado em': dmy(r.riskLastUpdatedDateTime) }))));
  } catch (e) { warn('Usuários em risco', e.status === 403 || /sem acesso|403/.test(e.message) ? new Error('exige Entra ID P2 e a permissão IdentityRiskyUser.Read.All') : e); }
  const enabled = members.filter((u) => u.accountEnabled).length;
  out.push(U.sheet('entra_summary', 'Entra ID — resumo', [{ 'Usuários': String(members.length), 'Ativos': String(enabled), 'Bloqueados': String(members.length - enabled), 'Convidados': String(guests.length), 'Atualizado em': day(new Date().toISOString()) }]));
  return out;
}

async function pull(cfg) { return identity(cfg); }

module.exports = { label: 'Microsoft Entra ID', test, pull, OWN: ['identity'] };
