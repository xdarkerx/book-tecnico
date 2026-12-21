/* ═══ Conector GLPI (API REST) — chamados do período ═══
 * Config (por cliente):
 *   { url: 'https://glpi.empresa.com' (ou .../apirest.php), appToken?, userToken? | user + password,
 *     entity?: 'Nome da entidade (filtra por texto)', insecure?: true }
 * No GLPI: Configurar › Geral › API → habilite a API REST e crie um cliente (App-Token).
 * O token pessoal fica em Preferências › Chaves de acesso remoto (API token).
 */
const U = require('./util');

const STATUS = { 1: 'Novo', 2: 'Em andamento', 3: 'Planejado', 4: 'Pendente', 5: 'Resolvido', 6: 'Fechado' };
const PRIORITY = { 1: 'Muito baixa', 2: 'Baixa', 3: 'Média', 4: 'Alta', 5: 'Muito alta', 6: 'Crítico' };
const TYPE = { 1: 'Incidente', 2: 'Requisição' };

function base(cfg) {
  if (!cfg.url) throw new Error('Informe a URL do GLPI.');
  const u = cfg.url.replace(/\/+$/, '');
  return /apirest\.php$/.test(u) ? u : u + '/apirest.php';
}
async function session(cfg) {
  const api = base(cfg);
  const headers = { 'content-type': 'application/json' };
  if (cfg.appToken) headers['App-Token'] = cfg.appToken;
  if (cfg.userToken) headers.Authorization = 'user_token ' + cfg.userToken;
  else if (cfg.user && cfg.password) headers.Authorization = 'Basic ' + Buffer.from(cfg.user + ':' + cfg.password).toString('base64');
  else throw new Error('Informe o token de usuário (API token) ou usuário/senha do GLPI.');
  const j = await (await U.request(api + '/initSession', { headers, insecure: !!cfg.insecure })).json();
  const h = { 'content-type': 'application/json', 'Session-Token': j.session_token };
  if (cfg.appToken) h['App-Token'] = cfg.appToken;
  return {
    api, headers: h,
    get: async (path) => (await U.request(api + path, { headers: h, insecure: !!cfg.insecure, timeout: 120000 })).json(),
    close: () => U.request(api + '/killSession', { headers: h, insecure: !!cfg.insecure }).catch(() => {})
  };
}

const when = (t) => new Date(t).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
/** Modo "sessão do navegador": o que o favorito mandou da aba do GLPI (glpi-browser.js). */
function dropOf(cfg) {
  const d = cfg._drop;
  if (!d || !Array.isArray(d.tickets)) throw new Error(cfg._sessionError || 'Ainda não chegou nada do GLPI: em 🔑 Conexões › GLPI, clique em "Entrar no GLPI" (app local) ou use o favorito "Book Técnico ← GLPI" numa aba do GLPI já logada.');
  return d;
}

async function test(cfg) {
  if (cfg.authMode === 'browser') {
    const d = dropOf(cfg);
    if (/sess/.test(d.method || '') && !cfg._sessionError && Date.now() - d.at < 60000) return { message: `Sessão do GLPI ativa: ${d.count} chamado(s) exportados agora.` };
    return { message: `${d.count} chamado(s) recebidos do GLPI em ${when(d.at)}.${cfg._sessionError ? ' ⚠ ' + cfg._sessionError : ' Para atualizar, entre no GLPI de novo (ou clique no favorito).'}` };
  }
  const s = await session(cfg);
  try {
    const me = await s.get('/getFullSession');
    return { message: `Conectado ao GLPI como ${me.session?.glpiname || 'usuário'}${me.session?.glpiactive_entity_name ? ' — entidade ' + me.session.glpiactive_entity_name : ''}` };
  } finally { s.close(); }
}

/** Data do GLPI ('AAAA-MM-DD hh:mm:ss'); vazio, '0000-00-00…' ou lixo → null. */
const pd = (v) => { if (!v || typeof v !== 'string' || v.startsWith('0000')) return null; const d = new Date(v.replace(' ', 'T')); return isNaN(d) ? null : d; };
const ddmmyyyy = (d) => (pd(d) ? pd(d).toLocaleDateString('pt-BR') : '');

async function pull(cfg, kind, opts = {}) {
  const now = new Date();
  const from = opts.from ? new Date(opts.from + 'T00:00:00') : new Date(now.getFullYear(), now.getMonth(), 1);
  const to = opts.to ? new Date(opts.to + 'T23:59:59') : now;
  if (Number(opts.slaHours) > 0) cfg = Object.assign({}, cfg, { slaHours: Number(opts.slaHours) }); // prazo padrão da equipe (sem SLA no GLPI)
  if (cfg.authMode === 'browser') {
    const d = dropOf(cfg);
    const out = summarize(d.tickets, cfg, from, to);
    // o favorito traz os últimos 13 meses: avisa quando o período do book não está todo coberto
    if (cfg._sessionError) out.push({ kind: 'warning', message: `GLPI: ${cfg._sessionError} Usando os chamados coletados em ${when(d.at)}.` });
    else if (d.at < to.getTime() && Date.now() - d.at > 60000) out.push({ kind: 'warning', message: `GLPI: chamados coletados em ${when(d.at)} — o que mudou depois disso não entrou. Para atualizar, entre no GLPI de novo (🔑 Conexões › GLPI) ou clique no favorito, e sincronize.` });
    if (d.since && from < new Date(String(d.since).replace(' ', 'T'))) out.push({ kind: 'warning', message: `GLPI: a coleta pelo navegador começa em ${new Date(String(d.since).replace(' ', 'T')).toLocaleDateString('pt-BR')}; chamados abertos antes disso não entraram.` });
    return out;
  }
  const s = await session(cfg);
  const tickets = [];
  try {
    // mais recentes primeiro; para quando passar do início do período
    for (let start = 0, page = 0; page < 40; page++, start += 200) {
      // total múltiplo de 200: a página seguinte vem como 400 ERROR_RANGE_EXCEED_TOTAL — é só o fim da lista
      const list = await s.get(`/Ticket?expand_dropdowns=true&range=${start}-${start + 199}&sort=date&order=DESC`)
        .catch((e) => { if (page && e.status === 400 && /RANGE_EXCEED/.test(e.message)) return []; throw e; });
      if (!Array.isArray(list) || !list.length) break;
      tickets.push(...list);
      const oldest = new Date(String(list[list.length - 1].date || '').replace(' ', 'T'));
      if (list.length < 200 || oldest < from) break;
    }
  } finally { s.close(); }
  return summarize(tickets, cfg, from, to);
}

/** Chamados (formato da API: /Ticket?expand_dropdowns=true) → indicadores, gráficos e planilha do período. */
function summarize(tickets, cfg, from, to) {
  const ent = String(cfg.entity || '').toLowerCase();
  const inPeriod = tickets.filter((t) => {
    const d = pd(t.date);
    if (!d || (ent && !String(t.entities_id || '').toLowerCase().includes(ent))) return false;
    return d >= from && d <= to;
  });
  const backlog = tickets.filter((t) => Number(t.status) < 5 && pd(t.date) && pd(t.date) < from && (!ent || String(t.entities_id || '').toLowerCase().includes(ent)));

  const count = (arr, f) => arr.reduce((m, t) => { const k = f(t) || '—'; m[k] = (m[k] || 0) + 1; return m; }, {});
  const solved = inPeriod.filter((t) => pd(t.solvedate));
  const hours = solved.map((t) => (pd(t.solvedate) - pd(t.date)) / 3600000).filter((x) => x >= 0);
  const days = Math.max(1, Math.round((to - from) / 86400000));
  const perDay = Array.from({ length: days }, (_, i) => { const d = new Date(from.getTime() + i * 86400000); return { label: `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`, abertos: 0, resolvidos: 0 }; });
  inPeriod.forEach((t) => { const i = Math.floor((pd(t.date) - from) / 86400000); if (perDay[i]) perDay[i].abertos++; });
  solved.forEach((t) => { const i = Math.floor((pd(t.solvedate) - from) / 86400000); if (perDay[i]) perDay[i].resolvidos++; });

  // SLA: prazo de solução do GLPI (time_to_resolve) ou, sem ele, o prazo padrão da equipe (horas após a abertura)
  const slaH = Number(cfg.slaHours) || 0; const nowMs = Date.now();
  const dueOf = (t) => pd(t.time_to_resolve) || (slaH > 0 ? new Date(pd(t.date).getTime() + slaH * 3600000) : null);
  const lateOf = (t) => { const due = dueOf(t); if (!due) return null; const end = pd(t.solvedate) || (Number(t.status) >= 5 ? null : new Date(nowMs)); return end ? end > due : null; };
  const withSla = inPeriod.filter((t) => lateOf(t) !== null);
  const late = withSla.filter((t) => lateOf(t));
  // primeira resposta: tempo até o chamado ser atendido (takeintoaccount_delay_stat, em segundos)
  const first = inPeriod.map((t) => Number(t.takeintoaccount_delay_stat)).filter((x) => Number.isFinite(x) && x > 0);
  const summary = {
    sla: withSla.length ? { total: withSla.length, late: late.length, onTime: withSla.length - late.length, pct: Math.round(((withSla.length - late.length) / withSla.length) * 1000) / 10, fallbackHours: slaH || null } : null,
    firstResponseHours: first.length ? Math.round((first.reduce((a, b) => a + b, 0) / first.length / 3600) * 10) / 10 : null,
    periodLabel: `${from.toLocaleDateString('pt-BR')} – ${to.toLocaleDateString('pt-BR')}`,
    total: inPeriod.length,
    incidentes: inPeriod.filter((t) => Number(t.type) === 1).length,
    requisicoes: inPeriod.filter((t) => Number(t.type) === 2).length,
    resolvidos: inPeriod.filter((t) => Number(t.status) >= 5).length,
    abertos: inPeriod.filter((t) => Number(t.status) < 5).length,
    backlog: backlog.length,
    mttrHoras: hours.length ? Math.round((hours.reduce((a, b) => a + b, 0) / hours.length) * 10) / 10 : null,
    byStatus: count(inPeriod, (t) => STATUS[t.status]), byPriority: count(inPeriod, (t) => PRIORITY[t.priority]),
    byCategory: count(inPeriod, (t) => (typeof t.itilcategories_id === 'string' ? t.itilcategories_id.split(' > ').pop() : '') || 'Sem categoria'),
    byType: count(inPeriod, (t) => TYPE[t.type]), perDay,
    fetchedAt: new Date().toLocaleString('pt-BR')
  };
  const rows = [...inPeriod, ...backlog].map((t) => ({
    'Chamado': '#' + t.id, 'Título': t.name == null ? '' : String(t.name), 'Tipo': TYPE[t.type] || '', 'Categoria': typeof t.itilcategories_id === 'string' ? t.itilcategories_id : '',
    'Prioridade': PRIORITY[t.priority] || '', 'Status': STATUS[t.status] || '', 'Abertura': ddmmyyyy(t.date), 'Solução': ddmmyyyy(t.solvedate),
    // colunas de SLA só quando algum chamado tem prazo
    ...(withSla.length ? { 'Prazo (SLA)': dueOf(t) ? dueOf(t).toLocaleDateString('pt-BR') : '', 'SLA': lateOf(t) === null ? '' : lateOf(t) ? 'Estourado' : 'No prazo' } : {})
  }));
  return [{ kind: 'tickets', name: 'GLPI', summary, sheets: { tickets: U.sheet('raw', 'Chamados (GLPI)', rows) } }];
}

module.exports = { label: 'GLPI', test, pull, summarize };
