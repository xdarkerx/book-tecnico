/* ═══ Conector Veeam Backup & Replication (REST API, v12+) ═══
 * Config (por cliente):
 *   { url: 'https://vbr.empresa.local:9419', user: 'DOMINIO\\leitura', password, apiVersion?: '1.1-rev0', insecure?: true, repoWarn? }
 * A API REST fica no próprio servidor do VBR, porta 9419. Um usuário com a função "Backup Viewer" basta.
 * Traz: jobs (último resultado, próxima execução), sessões do período (sucesso/aviso/falha por dia),
 * repositórios (capacidade e espaço livre) e os pontos de atenção.
 */
const U = require('./util');
const BK = require('./backup-common');

const RESULT = { Success: 'ok', Warning: 'warn', Failed: 'fail', None: '' };
const t = (v) => { const d = v ? Date.parse(v) : NaN; return Number.isFinite(d) ? d : null; };
const GB = 1024 ** 3;

async function session(cfg) {
  if (!cfg.url) throw new Error('Informe a URL do Veeam (ex.: https://vbr.empresa.local:9419).');
  if (!cfg.user || !cfg.password) throw new Error('Informe usuário e senha do Veeam.');
  const base = cfg.url.replace(/\/+$/, '').replace(/\/api(\/v1)?$/, '');
  const ver = cfg.apiVersion || '1.1-rev0';
  const body = new URLSearchParams({ grant_type: 'password', username: cfg.user, password: cfg.password }).toString();
  let tok;
  try {
    tok = await (await U.request(base + '/api/oauth2/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-api-version': ver, accept: 'application/json' }, body, insecure: !!cfg.insecure, timeout: 60000 })).json();
  } catch (e) {
    if (e.status === 401 || e.status === 400) throw new Error(`Veeam recusou o login (${e.status}): confira usuário e senha (formato DOMINIO\\usuario).`);
    throw e;
  }
  const headers = { authorization: 'Bearer ' + tok.access_token, 'x-api-version': ver, accept: 'application/json' };
  const get = async (path) => (await U.request(base + path, { headers, insecure: !!cfg.insecure, timeout: 120000 })).json();
  /** Lista paginada (skip/limit) até o fim ou 20 páginas. */
  const all = async (path) => {
    const out = [];
    for (let skip = 0, i = 0; i < 20; i++, skip += 500) {
      const j = await get(path + (path.includes('?') ? '&' : '?') + `skip=${skip}&limit=500`);
      const data = (j && j.data) || [];
      out.push(...data);
      const total = j && j.pagination && Number(j.pagination.total);
      if (data.length < 500 || (total && out.length >= total)) break;
    }
    return out;
  };
  return { get, all, logout: () => U.request(base + '/api/oauth2/logout', { method: 'POST', headers, insecure: !!cfg.insecure }).catch(() => {}) };
}

async function test(cfg) {
  const s = await session(cfg);
  try {
    const info = await s.get('/api/v1/serverInfo').catch(() => ({}));
    const jobs = await s.get('/api/v1/jobs/states?limit=1');
    return { message: `Conectado ao Veeam ${info.name || ''} ${info.buildVersion || ''} — ${(jobs.pagination && jobs.pagination.total) ?? '?'} job(s)`.replace(/\s+/g, ' ') };
  } finally { s.logout(); }
}

async function pull(cfg, kind, opts = {}) {
  const now = new Date();
  const from = opts.from ? new Date(opts.from + 'T00:00:00') : new Date(now.getFullYear(), now.getMonth(), 1);
  const to = opts.to ? new Date(opts.to + 'T23:59:59') : now;
  const s = await session(cfg);
  try {
    const info = await s.get('/api/v1/serverInfo').catch(() => ({}));
    const [jobs, sessions, repos] = await Promise.all([
      s.all('/api/v1/jobs/states'),
      s.all(`/api/v1/sessions?createdAfterFilter=${encodeURIComponent(from.toISOString())}&createdBeforeFilter=${encodeURIComponent(to.toISOString())}&typeFilter=BackupJob`).catch(() => s.all(`/api/v1/sessions?createdAfterFilter=${encodeURIComponent(from.toISOString())}`)),
      s.all('/api/v1/backupInfrastructure/repositories/states').catch(() => [])
    ]);
    return BK.summarize({
      vendor: 'Veeam', server: cfg.name || info.name || new URL(cfg.url).hostname, version: info.buildVersion || '',
      jobs: jobs.map((j) => ({ name: j.name, type: j.type || j.workload || '', target: j.repositoryName ? '→ ' + j.repositoryName : '', enabled: j.status !== 'Disabled' && j.isDisabled !== true,
        lastRun: t(j.lastRun), lastResult: RESULT[j.lastResult] ?? '', nextRun: t(j.nextRun) })),
      sessions: sessions.filter((x) => !x.sessionType || /Backup/i.test(x.sessionType)).map((x) => {
        const res = x.result && (x.result.result || x.result);
        return { job: x.name, target: '', start: t(x.creationTime), end: t(x.endTime), result: x.state && x.state !== 'Stopped' && !x.endTime ? 'running' : RESULT[res] ?? '', message: x.result && x.result.message || '', size: null };
      }),
      repos: repos.map((r) => ({ name: r.name, type: r.type || '', capacity: Number(r.capacityGB) * GB, free: Number(r.freeGB) * GB, online: r.isOnline !== false }))
    }, from, to, Object.assign({}, cfg, opts));
  } finally { s.logout(); }
}

module.exports = { label: 'Veeam', test, pull };
