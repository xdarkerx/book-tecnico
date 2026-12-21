/* ═══ Conector Commvault (REST API do Web Server / Command Center) ═══
 * Config (por cliente):
 *   { url: 'https://commserve.empresa.com/webconsole/api', user, password, insecure?: true, repoWarn? }
 * A URL é a da API do Web Server (…/webconsole/api ou …/commandcenter/api). Um usuário com permissão
 * de visualização (View) nos clientes e jobs basta.
 * Traz: jobs de backup do período (resultado, tamanho, duração, falhas), storage pools (capacidade e livre)
 * e os pontos de atenção.
 */
const U = require('./util');
const BK = require('./backup-common');

const MB = 1024 ** 2;
function result(status) {
  const s = String(status || '').toLowerCase();
  if (/running|waiting|pending|queued|suspend/.test(s)) return 'running';
  if (/fail|killed/.test(s)) return 'fail';
  if (/error|warning|partial/.test(s)) return 'warn';
  if (/complet|success/.test(s)) return 'ok';
  return '';
}

async function session(cfg) {
  if (!cfg.url) throw new Error('Informe a URL da API do Commvault (ex.: https://commserve/webconsole/api).');
  if (!cfg.user || !cfg.password) throw new Error('Informe usuário e senha do Commvault.');
  let base = cfg.url.replace(/\/+$/, '');
  if (!/\/api$/i.test(base)) base += /\/(webconsole|commandcenter)$/i.test(base) ? '/api' : '/webconsole/api';
  let login;
  try {
    login = await (await U.request(base + '/Login', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ username: cfg.user, password: Buffer.from(cfg.password).toString('base64') }), insecure: !!cfg.insecure, timeout: 60000 })).json();
  } catch (e) {
    if (e.status === 401) throw new Error('Commvault recusou o login (401): confira usuário e senha.');
    throw e;
  }
  if (!login || !login.token) throw new Error('Commvault recusou o login: ' + ((login && (login.errList && login.errList[0] && login.errList[0].errLogMessage)) || 'sem token na resposta'));
  const headers = { authtoken: login.token, accept: 'application/json' };
  const get = async (path) => (await U.request(base + path, { headers, insecure: !!cfg.insecure, timeout: 120000 })).json();
  return { get, logout: () => U.request(base + '/Logout', { method: 'POST', headers, insecure: !!cfg.insecure }).catch(() => {}), user: login.userName || cfg.user };
}

async function test(cfg) {
  const s = await session(cfg);
  try {
    const cl = await s.get('/Client').catch(() => ({}));
    return { message: `Conectado ao Commvault como ${s.user} — ${((cl && cl.clientProperties) || []).length} cliente(s) de backup` };
  } finally { s.logout(); }
}

async function pull(cfg, kind, opts = {}) {
  const now = new Date();
  const from = opts.from ? new Date(opts.from + 'T00:00:00') : new Date(now.getFullYear(), now.getMonth(), 1);
  const to = opts.to ? new Date(opts.to + 'T23:59:59') : now;
  const s = await session(cfg);
  try {
    // jobs concluídos desde o início do período (segundos para trás) + os em execução
    const back = Math.max(3600, Math.ceil((Date.now() - from.getTime()) / 1000));
    const [jr, pools] = await Promise.all([
      s.get(`/Job?completedJobLookupTime=${back}&jobCategory=All&limit=10000`),
      s.get('/StoragePool').catch(() => ({}))
    ]);
    const list = ((jr && jr.jobs) || []).map((j) => j.jobSummary || j).filter((j) => !j.jobType || /backup/i.test(j.jobType));
    const sessions = list.map((j) => {
      const sc = j.subclient || {};
      return { job: [sc.subclientName && sc.subclientName !== 'default' ? sc.subclientName : '', sc.backupsetName && sc.backupsetName !== 'defaultBackupSet' ? sc.backupsetName : '', sc.appName || ''].filter(Boolean).join(' · ') || ('Job ' + j.jobId),
        target: sc.clientName || j.destClientName || '', start: Number(j.jobStartTime) * 1000 || null, end: Number(j.jobEndTime) * 1000 || null,
        result: result(j.status), size: Number(j.sizeOfApplication) || null, message: j.pendingReason || (result(j.status) !== 'ok' ? j.status : '') };
    });
    // "job" = cliente + subclient (o Commvault não tem jobs fixos como o Veeam): o último de cada um
    const byKey = {};
    sessions.forEach((x) => { const k = x.job + '|' + x.target; if (!byKey[k] || x.start > byKey[k].start) byKey[k] = x; });
    const jobs = Object.values(byKey).map((x) => ({ name: x.target ? `${x.target} · ${x.job}` : x.job, type: 'Backup', target: x.target, enabled: true, lastRun: x.start, lastResult: x.result === 'running' ? '' : x.result, size: x.size }));
    sessions.forEach((x) => { x.job = x.target ? `${x.target} · ${x.job}` : x.job; }); // mesmo nome do job (as execuções são agrupadas por ele)
    return BK.summarize({
      vendor: 'Commvault', server: cfg.name || new URL(cfg.url).hostname, version: '',
      jobs, sessions,
      repos: ((pools && pools.storagePoolList) || []).map((p) => ({ name: (p.storagePoolEntity && p.storagePoolEntity.storagePoolName) || p.name || 'Storage pool', type: typeof p.storagePoolType === 'string' ? p.storagePoolType : '',
        capacity: Number(p.totalCapacity) * MB, free: Number(p.totalFreeSpace) * MB, online: p.status == null || !/offline/i.test(String(p.status)) }))
    }, from, to, Object.assign({}, cfg, opts));
  } finally { s.logout(); }
}

module.exports = { label: 'Commvault', test, pull, result };
