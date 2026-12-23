/* ═══ Conector Azure Recovery Services (Azure Backup + Azure Site Recovery) ═══
 * Config (por cliente): { tenantId, clientId, clientSecret, subscriptionIds?: 'vazio = todas visíveis', vaults?: 'filtra cofres pelo nome' }
 * App Registration (service principal) com a role "Backup Reader" (ou Reader) nas assinaturas / cofres,
 * ou authMode: 'user' → login com a conta da pessoa (ms-user.js), que precisa ver os cofres.
 * Traz: itens protegidos de cada cofre (último backup e saúde), jobs de backup do período (sucesso/aviso/falha por dia),
 * itens replicados pelo Site Recovery (saúde da replicação) e o uso de armazenamento dos cofres.
 */
const U = require('./util');
const BK = require('./backup-common');

const ARM = 'https://management.azure.com';
const tokens = new Map();
async function token(cfg) {
  if (cfg.authMode === 'user') return U.userToken(cfg); // login com a conta da pessoa (ms-user.js)
  ['tenantId', 'clientId', 'clientSecret'].forEach((k) => { if (!cfg[k]) throw new Error(`Configuração do Azure Recovery Services incompleta: falta "${k}".`); });
  const key = cfg.tenantId + cfg.clientId; const t = tokens.get(key);
  if (t && t.secret === cfg.clientSecret && t.exp > Date.now() + 60000) return t.token;
  const j = await (await U.request(`https://login.microsoftonline.com/${encodeURIComponent(cfg.tenantId)}/oauth2/v2.0/token`, {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: cfg.clientId, client_secret: cfg.clientSecret, scope: ARM + '/.default' }).toString()
  })).json();
  tokens.set(key, { token: j.access_token, secret: cfg.clientSecret, exp: Date.now() + j.expires_in * 1000 });
  return j.access_token;
}
async function list(cfg, path, maxPages = 30) {
  const out = []; let url = path.startsWith('http') ? path : ARM + path; let n = 0;
  while (url && n++ < maxPages) {
    const j = await (await U.request(url, { headers: { authorization: 'Bearer ' + (await token(cfg)) }, timeout: 120000 })).json();
    out.push(...(j.value || [])); url = j.nextLink;
  }
  return out;
}
async function vaults(cfg) {
  const subs = U.list(cfg.subscriptionIds).length ? U.list(cfg.subscriptionIds) : (await list(cfg, '/subscriptions?api-version=2020-01-01')).map((s) => s.subscriptionId);
  const flt = String(cfg.vaults || '').toLowerCase();
  const all = [];
  for (const s of subs) all.push(...(await list(cfg, `/subscriptions/${s}/providers/Microsoft.RecoveryServices/vaults?api-version=2023-04-01`)));
  return all.filter((v) => !flt || String(v.name).toLowerCase().includes(flt));
}
const t = (v) => { const d = v ? Date.parse(v) : NaN; return Number.isFinite(d) ? d : null; };
/** data no formato do filtro de jobs do Azure Backup: '2026-11-01 12:00:00 AM' */
function azDate(d) {
  const p = (n) => String(n).padStart(2, '0'); const h = d.getUTCHours();
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(h % 12 || 12)}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())} ${h < 12 ? 'AM' : 'PM'}`;
}
const JOB = { completed: 'ok', completedwithwarnings: 'warn', failed: 'fail', cancelled: 'fail', inprogress: 'running' };
const HEALTH = { normal: 'ok', warning: 'warn', critical: 'fail' };

async function test(cfg) {
  const vs = await vaults(cfg);
  return { message: `Conectado ao Azure — ${vs.length} cofre(s) do Recovery Services${vs.length ? ': ' + vs.slice(0, 4).map((v) => v.name).join(', ') : ''}` };
}

async function pull(cfg, kind, opts = {}) {
  const now = new Date();
  const from = opts.from ? new Date(opts.from + 'T00:00:00') : new Date(now.getFullYear(), now.getMonth(), 1);
  const to = opts.to ? new Date(opts.to + 'T23:59:59') : now;
  const vs = await vaults(cfg);
  if (!vs.length) throw new Error('Nenhum cofre do Recovery Services visível para este service principal.');
  const jobs = [], sessions = [], repos = [], extraRecs = [], warn = [];
  await U.pool(vs, 3, async (v) => {
    const id = v.id;
    try {
      const items = await list(cfg, `${id}/backupProtectedItems?api-version=2023-04-01`);
      items.forEach((it) => { const p = it.properties || {};
        jobs.push({ name: p.friendlyName || it.name, type: p.workloadType || p.protectedItemType || '', target: '→ ' + v.name, enabled: !/ProtectionStopped/i.test(p.protectionState || ''), lastRun: t(p.lastBackupTime), lastResult: /healthy|completed/i.test(p.lastBackupStatus || '') && !/unhealthy/i.test(p.lastBackupStatus || '') ? 'ok' : /unhealthy|failed/i.test(p.lastBackupStatus || '') ? 'fail' : '', nextRun: null });
        if (/ActionRequired/i.test(p.healthStatus || '')) extraRecs.push([p.friendlyName || it.name, `Item protegido no cofre ${v.name} precisa de ação (saúde: ${p.healthStatus})`, 'Ver o alerta do item no cofre e corrigir a causa.', 'Alta']);
      });
    } catch (e) { warn.push(`${v.name} (itens protegidos): ${e.message}`); }
    try {
      const f = encodeURIComponent(`operation eq 'Backup' and startTime eq '${azDate(from)}' and endTime eq '${azDate(to)}'`);
      (await list(cfg, `${id}/backupJobs?api-version=2023-04-01&$filter=${f}`)).forEach((j) => { const p = j.properties || {};
        const res = JOB[String(p.status || '').toLowerCase()] ?? '';
        sessions.push({ job: p.entityFriendlyName || '', target: v.name, start: t(p.startTime), end: t(p.endTime), result: res, size: null, message: res === 'fail' ? ((p.errorDetails || [])[0] || {}).errorString || 'Job de backup com falha' : '' });
      });
    } catch (e) { warn.push(`${v.name} (jobs): ${e.message}`); }
    try {
      (await list(cfg, `${id}/replicationProtectedItems?api-version=2023-08-01`)).forEach((r) => { const p = r.properties || {}; const d = p.providerSpecificDetails || {};
        const h = String(p.replicationHealth || '').toLowerCase();
        jobs.push({ name: p.friendlyName || r.name, type: 'Site Recovery (replicação)', target: `→ ${p.recoveryFabricFriendlyName || v.name}`, enabled: true, lastRun: t(d.lastRpoCalculatedTime) || now.getTime(), lastResult: HEALTH[h] ?? '', nextRun: null });
        if (h === 'critical' || h === 'warning') extraRecs.push([p.friendlyName || r.name, `Replicação ${h === 'critical' ? 'crítica' : 'com aviso'} no Site Recovery${d.rpoInSeconds ? ` (RPO ${Math.round(d.rpoInSeconds / 60)} min)` : ''}${p.protectionStateDescription ? ' — ' + p.protectionStateDescription : ''}`, 'Verificar a saúde da replicação e os erros do item no cofre.', h === 'critical' ? 'Alta' : 'Média']);
      });
    } catch (e) { /* cofre sem Site Recovery */ }
    let used = 0;
    try { (await list(cfg, `${id}/usages?api-version=2023-04-01`, 1)).forEach((u) => { if (/BackupStorage|StorageUsage/i.test((u.name && u.name.value) || '')) used = Math.max(used, Number(u.currentValue) || 0); }); } catch (e) { /* opcional */ }
    const red = (((v.properties || {}).redundancySettings || {}).standardTierStorageRedundancy) || (v.sku && v.sku.name) || '';
    repos.push({ name: v.name, type: `Cofre ${red}${used ? ' · ' + BK.bytes(used) + ' usados' : ''} · ${v.location || ''}`.replace(/\s+/g, ' ').trim(), capacity: 0, free: NaN, online: true });
  });
  const res = BK.summarize({ vendor: 'Azure Backup', server: cfg.name || (vs.length === 1 ? vs[0].name : `${vs.length} cofres`), version: '', jobs, sessions, repos, extraRecs }, from, to, Object.assign({}, cfg, opts));
  return [...res, ...warn.map((m) => ({ kind: 'warning', message: m }))];
}

module.exports = { label: 'Azure Recovery Services', test, pull, _azDate: azDate };
