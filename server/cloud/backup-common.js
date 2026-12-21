/* ═══ Ferramentas de backup (Veeam, Commvault): resumo comum ═══
 * Cada conector junta o que veio da API no formato abaixo; aqui saem os indicadores, gráficos,
 * pontos de atenção e as planilhas com os nomes de coluna do template Backup do book.
 *   d = { vendor, server, version,
 *         jobs: [{ name, type, target, enabled, lastRun (ms), lastResult: 'ok'|'warn'|'fail'|'', nextRun (ms), size (bytes) }],
 *         sessions: [{ job, target, start (ms), end (ms), result: 'ok'|'warn'|'fail'|'running', size (bytes), message }],
 *         repos: [{ name, type, capacity (bytes), free (bytes), online }],
 *         extraRecs?: [[item, situação, ação, prioridade]] (alarmes do Veeam ONE, replicação do Site Recovery…) }
 */
const U = require('./util');

const RES = { ok: 'Sucesso', warn: 'Aviso', fail: 'Falha', running: 'Em execução', '': '—' };
const dmy = (ms) => (ms ? new Date(ms).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');
function bytes(n) {
  n = Number(n); if (!Number.isFinite(n) || n <= 0) return '';
  const u = ['B', 'KB', 'MB', 'GB', 'TB', 'PB']; let i = 0;
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  return `${n >= 100 ? Math.round(n) : Math.round(n * 10) / 10} ${u[i]}`.replace('.', ',');
}
function dur(a, b) {
  if (!a || !b || b < a) return '';
  const m = Math.round((b - a) / 60000);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}`;
}

function summarize(d, from, to, opts = {}) {
  const repoWarn = Number(opts.repoWarn) || 85;
  const inPer = (t) => t && t >= from.getTime() && t <= to.getTime();
  const sessions = (d.sessions || []).filter((s) => inPer(s.start));
  const jobs = d.jobs || [], repos = d.repos || [];
  const done = sessions.filter((s) => s.result !== 'running');
  const cnt = { ok: 0, warn: 0, fail: 0, running: 0 };
  sessions.forEach((s) => { cnt[s.result] = (cnt[s.result] || 0) + 1; });
  const rate = done.length ? Math.round(((cnt.ok + cnt.warn) / done.length) * 1000) / 10 : null;
  const days = Math.max(1, Math.round((to - from) / 86400000));
  const perDay = Array.from({ length: days }, (_, i) => { const dt = new Date(from.getTime() + i * 86400000); return { label: `${String(dt.getDate()).padStart(2, '0')}/${String(dt.getMonth() + 1).padStart(2, '0')}`, ok: 0, warn: 0, fail: 0 }; });
  done.forEach((s) => { const i = Math.floor((s.start - from.getTime()) / 86400000); if (perDay[i] && perDay[i][s.result] != null) perDay[i][s.result]++; });
  const repoRows = repos.map((r) => {
    const cap = Number(r.capacity) || 0, free = Number(r.free); const used = cap && Number.isFinite(free) ? cap - free : null;
    return Object.assign({}, r, { used, pct: cap && used != null ? Math.round((used / cap) * 1000) / 10 : null });
  });
  // job: última execução do período (ou a que a ferramenta informou)
  const lastOf = {};
  sessions.forEach((s) => { if (!lastOf[s.job] || s.start > lastOf[s.job].start) lastOf[s.job] = s; });
  const failingJobs = jobs.filter((j) => j.enabled !== false && (lastOf[j.name] ? lastOf[j.name].result === 'fail' : j.lastResult === 'fail'));
  const idleJobs = jobs.filter((j) => j.enabled !== false && !lastOf[j.name] && !(j.lastRun && inPer(j.lastRun)));
  const disabled = jobs.filter((j) => j.enabled === false);
  const fullRepos = repoRows.filter((r) => r.pct != null && r.pct >= repoWarn);
  const offRepos = repoRows.filter((r) => r.online === false);

  const recs = [];
  const rec = (item, sit, acao, prio) => recs.push({ 'Servidor': d.server, 'Item': item, 'Situação': sit, 'Ação sugerida': acao, 'Prioridade': prio });
  failingJobs.forEach((j) => rec(j.name, `Última execução com falha${lastOf[j.name] && lastOf[j.name].message ? ': ' + String(lastOf[j.name].message).slice(0, 160) : ''}`, 'Verificar o erro do job, executar de novo e acompanhar a próxima janela.', 'Alta'));
  fullRepos.forEach((r) => rec(r.name, `Repositório com ${String(r.pct).replace('.', ',')}% usado (${bytes(r.free)} livres)`, 'Expandir o repositório, revisar a retenção ou mover backups antigos para outra camada.', r.pct >= 95 ? 'Alta' : 'Média'));
  offRepos.forEach((r) => rec(r.name, 'Repositório indisponível (offline)', 'Verificar o acesso ao repositório (rede, credenciais, armazenamento).', 'Alta'));
  if (idleJobs.length) rec('Jobs', `${idleJobs.length} job(s) ativo(s) sem execução no período: ${idleJobs.slice(0, 4).map((j) => j.name).join(', ')}`, 'Confirmar o agendamento ou desativar o job se não for mais usado.', 'Média');
  if (disabled.length) rec('Jobs', `${disabled.length} job(s) desativado(s): ${disabled.slice(0, 4).map((j) => j.name).join(', ')}`, 'Confirmar se os servidores desses jobs estão protegidos por outra rotina.', 'Baixa');
  (d.extraRecs || []).forEach((r) => rec(...r));
  const order = { Alta: 0, 'Média': 1, Baixa: 2 };
  recs.sort((a, b) => order[a.Prioridade] - order[b.Prioridade]);

  const summary = {
    vendor: d.vendor, server: d.server, version: d.version || '', periodLabel: `${from.toLocaleDateString('pt-BR')} – ${to.toLocaleDateString('pt-BR')}`,
    jobs: { total: jobs.length, enabled: jobs.length - disabled.length, disabled: disabled.length, failing: failingJobs.length, idle: idleJobs.length },
    sessions: { total: sessions.length, ok: cnt.ok, warn: cnt.warn, fail: cnt.fail, running: cnt.running }, successRate: rate,
    protectedSize: bytes(done.reduce((a, s) => a + (Number(s.size) || 0), 0)),
    repos: { total: repos.length, full: fullRepos.length, offline: offRepos.length, capacity: bytes(repoRows.reduce((a, r) => a + (Number(r.capacity) || 0), 0)), used: bytes(repoRows.reduce((a, r) => a + (r.used || 0), 0)) },
    perDay, attention: recs.length, fetchedAt: new Date().toLocaleString('pt-BR')
  };
  const jobRows = jobs.map((j) => {
    const s = lastOf[j.name];
    const res = s ? s.result : j.lastResult || '';
    return { 'Job': j.name, 'Servidor / Recurso': (s && s.target) || j.target || '', 'Última execução': dmy(s ? s.start : j.lastRun), 'Resultado': j.enabled === false ? 'Desativado' : RES[res] || res,
      'Tamanho': bytes(s ? s.size : j.size), 'Duração': s ? dur(s.start, s.end) : '', 'Tipo': j.type || '', 'Próxima execução': dmy(j.nextRun) };
  });
  const failRows = done.filter((s) => s.result === 'fail' || s.result === 'warn').sort((a, b) => b.start - a.start).map((s) => ({
    'Data': dmy(s.start), 'Job / Servidor': s.target ? `${s.job} / ${s.target}` : s.job, 'Descrição': String(s.message || (s.result === 'fail' ? 'Execução com falha' : 'Execução com aviso')).slice(0, 300),
    'Severidade': s.result === 'fail' ? 'Alta' : 'Média', 'Status': RES[s.result], 'Ação Tomada': '' }));
  return [{
    kind: 'backupjobs', name: d.vendor, summary,
    sheets: {
      jobs: U.sheet('raw', `Status dos jobs (${d.vendor})`, jobRows),
      repos: U.sheet('raw', `Repositórios (${d.vendor})`, repoRows.map((r) => ({ 'Bucket / Repositório': r.name, 'Camada': r.type || '', 'Usado': bytes(r.used), 'Capacidade': bytes(r.capacity), 'Livre': bytes(r.free), '% usado': r.pct == null ? '' : String(r.pct).replace('.', ',') + '%', 'Status': r.online === false ? 'Offline' : 'Online' }))),
      failures: U.sheet('raw', `Falhas de backup (${d.vendor})`, failRows),
      recommendations: U.sheet('raw', `Backup — pontos de atenção (${d.vendor})`, recs)
    }
  }];
}

module.exports = { summarize, bytes, RES };
