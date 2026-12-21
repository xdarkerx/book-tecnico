/* ═══ Conector Veeam ONE (REST API, v12+) ═══
 * Config (por cliente): { url: 'https://veeamone.empresa.local:1239', user: 'DOMINIO\\leitura', password, insecure?: true, repoWarn? }
 * A API REST do Veeam ONE fica no servidor do Veeam ONE (porta 1239). Use um usuário do grupo "Veeam ONE Read-Only Users".
 * Traz os alarmes disparados (ativos e resolvidos no período) e, quando a versão expõe, os jobs e repositórios dos
 * servidores VBR monitorados — no mesmo painel de backup do Veeam B&R, com os alarmes nos pontos de atenção.
 */
const U = require('./util');
const BK = require('./backup-common');

const t = (v) => { const d = v ? Date.parse(v) : NaN; return Number.isFinite(d) ? d : null; };
const GB = 1024 ** 3;
const RESULT = { success: 'ok', warning: 'warn', failed: 'fail', error: 'fail', none: '' };

async function session(cfg) {
  if (!cfg.url) throw new Error('Informe a URL do Veeam ONE (ex.: https://veeamone.empresa.local:1239).');
  if (!cfg.user || !cfg.password) throw new Error('Informe usuário e senha do Veeam ONE.');
  let base = String(cfg.url).trim().replace(/\/+$/, '').replace(/\/api$/, '');
  if (!/^https?:\/\//i.test(base)) base = 'https://' + base;
  let tok;
  try {
    tok = await (await U.request(base + '/api/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' }, body: new URLSearchParams({ grant_type: 'password', username: cfg.user, password: cfg.password }).toString(), insecure: !!cfg.insecure, timeout: 60000 })).json();
  } catch (e) { if (e.status === 400 || e.status === 401) throw new Error(`Veeam ONE recusou o login (${e.status}): confira usuário e senha (DOMINIO\\usuario).`); throw e; }
  const headers = { authorization: 'Bearer ' + tok.access_token, accept: 'application/json' };
  const get = async (path) => (await U.request(base + path, { headers, insecure: !!cfg.insecure, timeout: 120000 })).json();
  /** lista paginada (Offset/Limit); tenta as versões da API da mais nova para a mais antiga */
  const all = async (paths) => {
    let lastErr;
    for (const path of [].concat(paths)) {
      try {
        const out = [];
        for (let off = 0, i = 0; i < 20; i++, off += 500) {
          const j = await get(path + (path.includes('?') ? '&' : '?') + `Offset=${off}&Limit=500`);
          const items = (j && (j.items || j.data)) || (Array.isArray(j) ? j : []);
          out.push(...items);
          if (items.length < 500 || (j.totalCount && out.length >= j.totalCount)) break;
        }
        return out;
      } catch (e) { lastErr = e; if (e.status !== 404) throw e; }
    }
    throw lastErr;
  };
  return { get, all };
}
const V = ['v2.2', 'v2.1', 'v2'];
const paths = (p) => V.map((v) => `/api/${v}${p}`);

async function test(cfg) {
  const s = await session(cfg);
  const al = await s.all(paths('/alarms/triggeredAlarms'));
  return { message: `Conectado ao Veeam ONE — ${al.filter((a) => !/resolved/i.test(a.status)).length} alarme(s) ativo(s)` };
}

async function pull(cfg, kind, opts = {}) {
  const now = new Date();
  const from = opts.from ? new Date(opts.from + 'T00:00:00') : new Date(now.getFullYear(), now.getMonth(), 1);
  const to = opts.to ? new Date(opts.to + 'T23:59:59') : now;
  const s = await session(cfg);
  const [alarms, jobs, repos] = await Promise.all([
    s.all(paths('/alarms/triggeredAlarms')),
    s.all(paths('/vbrJobs')).catch(() => []),
    s.all(paths('/vbr/repositories')).catch(() => [])
  ]);
  const inPer = (x) => x && x >= from.getTime() && x <= to.getTime();
  const al = alarms.map((a) => ({ name: a.name || a.alarmName || '', status: String(a.status || ''), time: t(a.triggeredTime || a.time), object: (a.alarmAssignment && a.alarmAssignment.objectName) || a.objectName || '', type: (a.alarmAssignment && a.alarmAssignment.objectType) || '', desc: a.description || a.comment || '', repeat: a.repeatCount || 1 }));
  const active = al.filter((a) => !/resolved|acknowledged/i.test(a.status) && /error|warning/i.test(a.status));
  const periodAl = al.filter((a) => inPer(a.time));
  const extraRecs = active.slice(0, 15).map((a) => [a.object || a.name, `Alarme "${a.name}" ${/error/i.test(a.status) ? '(erro)' : '(aviso)'} desde ${a.time ? new Date(a.time).toLocaleDateString('pt-BR') : '?'}${a.desc ? ': ' + String(a.desc).slice(0, 140) : ''}`, 'Tratar o alarme no Veeam ONE e confirmar a resolução.', /error/i.test(a.status) ? 'Alta' : 'Média']);
  const res = BK.summarize({
    vendor: 'Veeam ONE', server: cfg.name || new URL(/^https?:/.test(cfg.url) ? cfg.url : 'https://' + cfg.url).hostname, version: '',
    jobs: jobs.map((j) => ({ name: j.name, type: j.jobType || j.type || '', target: j.backupServerName || '', enabled: !/disabled/i.test(j.status || '') && j.isEnabled !== false, lastRun: t(j.lastRun || j.lastRunTime), lastResult: RESULT[String(j.lastResult || j.status || '').toLowerCase()] ?? '', nextRun: t(j.nextRun) })),
    // o Veeam ONE informa a última execução de cada job: ela vira a execução do período
    sessions: jobs.filter((j) => inPer(t(j.lastRun || j.lastRunTime))).map((j) => ({ job: j.name, target: j.backupServerName || '', start: t(j.lastRun || j.lastRunTime), end: t(j.lastRunEnd || null), result: RESULT[String(j.lastResult || j.status || '').toLowerCase()] ?? '', size: Number(j.transferredDataBytes) || null, message: '' })),
    repos: repos.map((r) => ({ name: r.name, type: r.type || '', capacity: Number(r.capacityBytes) || Number(r.capacityGB) * GB || 0, free: Number(r.freeSpaceBytes ?? r.freeBytes) || Number(r.freeGB) * GB, online: r.state ? !/unavailable|offline/i.test(r.state) : true })),
    extraRecs
  }, from, to, Object.assign({}, cfg, opts));
  const r = res[0];
  r.summary.alarms = { active: active.length, errors: active.filter((a) => /error/i.test(a.status)).length, period: periodAl.length };
  r.sheets.alarms = U.sheet('raw', 'Alarmes do Veeam ONE', [...active, ...periodAl.filter((a) => !active.includes(a))].sort((a, b) => (b.time || 0) - (a.time || 0)).map((a) => ({
    'Data': a.time ? new Date(a.time).toLocaleString('pt-BR') : '', 'Alarme': a.name, 'Objeto': a.object, 'Tipo': a.type, 'Severidade': /error/i.test(a.status) ? 'Alta' : /warning/i.test(a.status) ? 'Média' : 'Baixa',
    'Status': /resolved/i.test(a.status) ? 'Resolvido' : /acknowledged/i.test(a.status) ? 'Reconhecido' : 'Ativo', 'Ocorrências': String(a.repeat), 'Descrição': String(a.desc || '').slice(0, 300) })));
  return res;
}

module.exports = { label: 'Veeam ONE', test, pull };
