/* ═══ Bloco: Comparativo mensal ═══
 * Compara este book com outro book do mesmo cliente (padrão: mês anterior, mesma área).
 * data = {
 *   title, enabled,                       ← liga/desliga o comparativo (desligado = não aparece no book)
 *   against: { ano, mes, area } | null,   ← null = mês anterior automático
 *   prev: { label, key, fetchedAt, metrics:{ id:{label, value} } } ← foto do outro book (guardada no bloco)
 *   selected: [ids] | null,               ← métricas escolhidas (null = todas)
 *   manual: [{ label, prev, cur }],       ← linhas digitadas à mão
 *   showChart, chartKind ('column'|'bar' — linha não serve para dois meses; valores antigos 'line' viram colunas), showTable, hideUnchanged, hideIfNoDiff, showChanges (lista o que entrou/saiu)
 *   look, accent,                         ← estilo e cor (os mesmos dos painéis: panel-styles.js); sem look = Clássico (books antigos)
 *   order ('priority'|'change'|'menu'; 'book' = nome antigo do padrão, vale como prioridade; sem valor = 'menu'), tones ('auto'|'flat'), groupMenu, showKpis,
 *   tone: { idDaMétrica: 'up'|'down'|'flat' } ← cor escolhida na métrica (aumentar é bom | é ruim | sem cor); nas linhas manuais fica em manual[i].tone
 * }
 * Métricas automáticas: quantidade de linhas de cada planilha, valores numéricos de indicadores (KPI)
 * e totais do relatório Zabbix (hosts, alertas). Cada linha diz onde está (menu › seção), o que é comparado
 * e, nas planilhas, quais itens entraram e saíram.
 */
(function (BT) {
  const h = BT.h;
  const num = (v) => BT.charts.num(v);
  const isNum = (v) => String(v ?? '').trim() !== '' && !isNaN(num(v)) && /\d/.test(String(v));

  // coluna que identifica cada linha de uma planilha (para dizer o que entrou e o que saiu)
  const KEY_COL = /^(hostname|host|servidor|server|nome|name|display name|vm|item|rede|vcn name|vpc|recurso|resource_name|bucket|volume|instancia|instância)$/i;

  // ── Campos adicionais: o usuário escolhe a planilha e a conta (calculada nos dois books) ──
  // d.custom = [{ id, label, table (chave da planilha), op: 'count'|'countIf'|'sum'|'distinct', col, match: 'eq'|'contains', value }]
  const OPS = [['count', 'Quantidade de linhas'], ['countIf', 'Linhas em que a coluna…'], ['sum', 'Soma da coluna'], ['distinct', 'Valores diferentes da coluna']];
  const colName = (c) => String((c && c.name) || c || '');
  /** Planilhas do book: [{ key, label, where, title, cols, rows }] (a chave é a mesma das métricas automáticas) */
  function tablesOf(state) {
    const out = [];
    state = state || BT.store.state || {}; // no editor, ctx.state pode não vir: usa o book aberto
    (state.groups || []).forEach((g) => g.sections.forEach((s) => BT.blocks.deep(s.blocks).forEach((b, bi) => {
      if (b.type !== 'table' || b.include === false) return;
      const where = g.title === s.title ? s.title : `${g.title} › ${s.title}`;
      out.push({ key: `${g.title}/${s.title}/${b.data.title || bi}`, where, title: b.data.title || '', label: `${where}${b.data.title ? ' › ' + b.data.title : ''}`,
        cols: (b.data.columns || []).map(colName), rows: (b.data.rows || []).filter((r) => r.some((v) => String(v || '').trim())) });
    })));
    return out;
  }
  // "100 GB", "2 TB", "1,5 TB", "512 MB" → GB; números sem unidade ficam como estão
  const UNIT = { kb: 1 / 1e6, mb: 1 / 1000, gb: 1, tb: 1000, pb: 1e6 };
  function numOf(v) {
    const s = String(v ?? '').trim(); if (!s) return NaN;
    const m = s.match(/^(-?[\d.,]+)\s*([kmgtp]i?b)\b/i);
    if (m) { const n = num(m[1]); return isNaN(n) ? NaN : n * (UNIT[m[2].toLowerCase().replace('i', '')] || 1); }
    return isNum(s) ? num(s) : NaN;
  }
  const hasUnit = (rows, ci) => rows.some((r) => /^\s*-?[\d.,]+\s*[kmgtp]i?b\b/i.test(String(r[ci] ?? '')));
  const norm = (v) => String(v ?? '').trim().toLowerCase();
  /** Valor de um campo adicional num book (null = a planilha ou a coluna não existe nesse book) */
  function customValue(state, c, tables = tablesOf(state)) {
    const t = tables.find((x) => x.key === c.table); if (!t) return null;
    const ci = t.cols.findIndex((x) => norm(x) === norm(c.col));
    const tname = t.title ? `"${t.title}"` : 'da seção';
    if (c.op === 'count' || !c.op) return { value: t.rows.length, where: t.where, what: `Campo adicional: linhas da planilha ${tname}` };
    if (ci < 0) return null;
    if (c.op === 'countIf') {
      const want = norm(c.value);
      const n = t.rows.filter((r) => (c.match === 'contains' ? norm(r[ci]).includes(want) : norm(r[ci]) === want)).length;
      return { value: n, where: t.where, what: `Campo adicional: linhas da planilha ${tname} com ${t.cols[ci]} ${c.match === 'contains' ? 'contendo' : '='} "${c.value || ''}"` };
    }
    if (c.op === 'sum') {
      const unit = hasUnit(t.rows, ci);
      const total = t.rows.reduce((a, r) => { const n = numOf(r[ci]); return isNaN(n) ? a : a + n; }, 0);
      return { value: Math.round(total * 100) / 100, where: t.where, what: `Campo adicional: soma de ${t.cols[ci]}${unit ? ' (em GB)' : ''} na planilha ${tname}` };
    }
    if (c.op === 'distinct') {
      return { value: new Set(t.rows.map((r) => norm(r[ci])).filter(Boolean)).size, where: t.where, what: `Campo adicional: valores diferentes de ${t.cols[ci]} na planilha ${tname}` };
    }
    return null;
  }
  /** Nome padrão de um campo adicional (quando o usuário não dá nome) */
  function customLabel(c) {
    if (c.label) return c.label;
    if (c.op === 'countIf') return `${c.col || 'coluna'} ${c.match === 'contains' ? 'contém' : '='} ${c.value || '…'}`;
    if (c.op === 'sum') return `Total de ${c.col || 'coluna'}`;
    if (c.op === 'distinct') return `${c.col || 'coluna'} (diferentes)`;
    return 'Quantidade de linhas';
  }

  /** Extrai as métricas comparáveis de um estado de book.
   *  Cada métrica: { label, value, where (menu › seção), what (o que é contado), keys? (itens da planilha) }
   *  custom = campos adicionais do bloco (calculados neste book) */
  function metricsOf(state, custom) {
    const out = {};
    (state.groups || []).forEach((g) => g.sections.forEach((s) => BT.blocks.deep(s.blocks).forEach((b, bi) => {
      if (b.include === false) return;
      const where = g.title === s.title ? s.title : `${g.title} › ${s.title}`;
      if (b.type === 'table') {
        const rows = (b.data.rows || []).filter((r) => r.some((v) => String(v || '').trim()));
        if (!rows.length) return; // planilha vazia não vira métrica (só aparece o que existe)
        const id = `tbl:${g.title}/${s.title}/${b.data.title || bi}`;
        const cols = (b.data.columns || []).map((c) => String((c && c.name) || c || ''));
        let ki = cols.findIndex((c) => KEY_COL.test(c.trim())); if (ki < 0) ki = 0;
        const keys = [...new Set(rows.map((r) => String(r[ki] ?? '').trim().slice(0, 80)).filter(Boolean))].slice(0, 400);
        out[id] = { label: `${where}${b.data.title ? ' › ' + b.data.title : ''} (itens)`, value: rows.length, where, what: `Linhas da planilha${b.data.title ? ' "' + b.data.title + '"' : ''}${cols[ki] ? ' (por ' + cols[ki] + ')' : ''}`, keys };
      } else if (b.type === 'kpi') {
        (b.data.items || []).forEach((it) => { if (isNum(it.value)) out[`kpi:${g.title}/${s.title}/${it.label}`] = { label: `${it.label}`, value: num(it.value), where, what: `Indicador "${it.label}"${it.sub ? ' — ' + it.sub : ''}` }; });
      } else if (b.type === 'monitor' && b.data.z) {
        const z = b.data.z;
        if (z.totalHosts != null) out[`zbx:hosts:${s.title}`] = { label: 'Hosts monitorados', value: num(z.totalHosts), where, what: 'Zabbix — hosts do relatório de capacidade' };
        if (z.totalAlerts != null) out[`zbx:alerts:${s.title}`] = { label: 'Alertas no período', value: num(z.totalAlerts), where, what: 'Zabbix — alertas no período' };
      }
    })));
    // campos adicionais (depois das automáticas)
    if (Array.isArray(custom) && custom.length) {
      const tables = tablesOf(state);
      custom.forEach((c) => { const v = c && c.table ? customValue(state, c, tables) : null; if (v) out['cus:' + c.id] = Object.assign({ label: customLabel(c), custom: true }, v); });
    }
    return out;
  }

  const MONTHS = () => BT.session.MONTHS;
  const pad = (m) => String(m).padStart(2, '0');
  const label = (mes, ano) => `${pad(mes)}/${ano}`;
  function prevMonth(mes, ano) { mes = Number(mes); ano = Number(ano); return mes <= 1 ? { mes: '12', ano: String(ano - 1) } : { mes: pad(mes - 1), ano: String(ano) }; }

  function curKey() { return BT.store.sessionId ? BT.api.keyOf(BT.store.sessionId) : null; }
  function targetKey(d) {
    const k = curKey(); if (!k) return null;
    const a = d.against || prevMonth(k.mes, k.ano);
    return { cliente: k.cliente, ano: a.ano, mes: pad(a.mes), area: a.area || k.area };
  }

  /** Busca o outro book e guarda a foto das métricas no bloco. */
  async function refresh(d) {
    const k = targetKey(d); if (!k) throw new Error('Abra um book para comparar.');
    const st = await BT.api.getBook(k);
    if (!st) { d.prev = { label: label(k.mes, k.ano), key: BT.api.keyOf(k).id, missing: true, fetchedAt: Date.now(), metrics: {} }; return false; }
    d.prev = { label: label(k.mes, k.ano), key: BT.api.keyOf(k).id, fetchedAt: Date.now(), metrics: metricsOf(st, d.custom) };
    return true;
  }

  /** Ao abrir o book (e antes do book automático exportar): busca o book do mês de comparação em todos os blocos.
   *  Sem book naquele mês, o comparativo fica desligado; com book, ligado — a não ser que o usuário tenha mudado na mão. */
  async function autoRefresh(state) {
    let changed = false;
    for (const g of (state && state.groups) || []) for (const s of g.sections || []) for (const b of BT.blocks.deep(s.blocks)) {
      if (b.type !== 'compare') continue;
      const d = b.data;
      const before = JSON.stringify([d.prev && d.prev.metrics, d.prev && d.prev.key, d.enabled]);
      try { await refresh(d); } catch (e) { continue; }
      if (!d.userToggled) d.enabled = !d.prev.missing;
      if (JSON.stringify([d.prev && d.prev.metrics, d.prev && d.prev.key, d.enabled]) !== before) changed = true;
    }
    return changed;
  }
  BT.on && BT.on('session:opened', async () => {
    try { if (await autoRefresh(BT.store.state)) BT.store.commit(null, 'compare-auto'); } catch (e) { /* sem servidor */ }
  });

  /** Linhas do comparativo: [{id,label,prev,cur,diff}] */
  function rowsOf(d, state) {
    const cur = metricsOf(state || BT.store.state, d.custom);
    const prev = Object.assign({}, (d.prev && d.prev.metrics) || {});
    // campos adicionais: só os que ainda existem no bloco (um removido some também do mês anterior)
    const live = new Set((d.custom || []).map((c) => 'cus:' + c.id));
    Object.keys(prev).forEach((id) => { if (id.startsWith('cus:') && !live.has(id)) delete prev[id]; });
    const ids = [...new Set([...Object.keys(prev), ...Object.keys(cur)])];
    let rows = ids.map((id) => {
      const c = cur[id] || {}, p = prev[id] || {};
      const r = { id, label: (cur[id] || prev[id]).label, prev: prev[id] ? p.value : 0, cur: cur[id] ? c.value : 0, where: c.where || p.where || '', what: c.what || p.what || '' };
      // planilhas: quais itens entraram e quais saíram (quando os dois books têm a lista)
      if (Array.isArray(c.keys) && Array.isArray(p.keys)) { const pk = new Set(p.keys), ck = new Set(c.keys); r.added = c.keys.filter((k) => !pk.has(k)); r.removed = p.keys.filter((k) => !ck.has(k)); }
      return r;
    });
    // ordem: automáticas, campos adicionais (na ordem do bloco), linhas manuais
    const order = (d.custom || []).map((c) => 'cus:' + c.id);
    rows = rows.filter((r) => !r.id.startsWith('cus:')).concat(order.map((id) => rows.find((r) => r.id === id)).filter(Boolean));
    rows.forEach((r) => {
      if (!r.id.startsWith('cus:')) return;
      r.custom = true; const c = (d.custom || []).find((x) => 'cus:' + x.id === r.id); if (c) r.label = customLabel(c);
      // o outro book não tem a planilha/coluna do campo: "—" (não é "0 → N", nem conta como mudança)
      if (!prev[r.id] && d.prev && !d.prev.missing) { r.prevMissing = true; r.prev = r.cur; }
    });
    // a escolha de métricas vale para as automáticas; campos adicionais sempre entram (para tirar, remova o campo)
    if (d.selected) rows = rows.filter((r) => r.custom || d.selected.includes(r.id));
    rows = rows.concat((d.manual || []).filter((m) => m.label).map((m, i) => ({ id: 'man:' + i, label: m.label, prev: num(m.prev), cur: num(m.cur), manual: true, tone: m.tone })));
    rows.forEach((r) => (r.diff = Math.round((r.cur - r.prev) * 100) / 100));
    return rows;
  }
  /** Tamanho da mudança para ordenar: pela porcentagem (o que surgiu do zero vem primeiro). */
  const weight = (r) => (r.prevMissing || !r.diff ? -1 : !r.prev ? 1e9 + Math.abs(r.diff) : Math.abs(r.diff / r.prev));
  function visibleRows(d, state) {
    const rows = rowsOf(d, state).filter((r) => !(d.hideUnchanged && r.diff === 0));
    const o = orderOf(d); if (o === 'menu') return rows;
    const lv = (r) => (o === 'priority' ? levelOf(r, d) : 0);
    return rows.map((r, i) => [r, i]).sort((a, b) => lv(a[0]) - lv(b[0]) || weight(b[0]) - weight(a[0]) || a[1] - b[1]).map((x) => x[0]);
  }
  const curLabel = (state) => { const m = (state || BT.store.state).meta || {}; return m.mes && m.ano ? label(m.mes, m.ano) : 'Atual'; };

  const nf = (n) => Number(n || 0).toLocaleString('pt-BR', { maximumFractionDigits: 2 });
  const prevTxt = (r) => (r.prevMissing ? '—' : nf(r.prev));
  // onde aumentar é ruim (alertas, falhas, vulnerabilidades…) o verde e o vermelho se invertem
  const WORSE = /alert|chamado|requisi|backlog|em aberto|tempo m[eé]dio|falha|cr[ií]tic|vulnerab|incident|erro|desligad|parad|problem|atrasad|pendent|expirad|vencid|sem backup|custo|gasto|despesa|fatura|fora de suporte|sobreposi/i, DONE = /resolvid|corrigid|conclu[ií]d|tratad|mitigad|sem falha/i;
  /** Pelo nome da métrica: aumentar é ruim? (só no automático) */
  const worse = (r) => { const t = shortLabel(r) + ' ' + String(r.where || '').split(' › ').pop(); return WORSE.test(t) && !DONE.test(t); };
  const PICK = ['up', 'down', 'flat'];
  /** Cor escolhida nesta métrica ('' = automática). O id vem do nome, então vale também depois de sincronizar e no book do mês seguinte. */
  const pickOf = (r, d) => { const v = r.manual ? r.tone : ((d && d.tone) || {})[r.id]; return PICK.includes(v) ? v : ''; };
  /** good · bad · flat: o que a variação quer dizer. A escolha da métrica vem antes da opção geral (d.tones 'flat' = uma cor só). */
  function toneOf(r, d) {
    if (r.prevMissing || !r.diff) return 'flat';
    const p = pickOf(r, d); if (p === 'flat' || (!p && d && d.tones === 'flat')) return 'flat';
    return (r.diff > 0) !== (p ? p === 'down' : worse(r)) ? 'good' : 'bad';
  }
  // ordem de prioridade: piorou → mudou sem ser bom nem ruim → melhorou → igual (dentro de cada um, a maior mudança primeiro)
  const LEVELS = [['Precisa de atenção', 'bad'], ['Mudou', 'flat'], ['Melhorou', 'good'], ['Sem mudança', 'same']];
  /** Posição em LEVELS. Olha o sentido da métrica, mesmo com "Uma cor só" (que é só a cor). */
  function levelOf(r, d) { if (r.prevMissing || !r.diff) return 3; const t = toneOf(r, { tone: d && d.tone }); return t === 'bad' ? 0 : t === 'good' ? 2 : 1; }
  const ORDERS = [['priority', '🚩 Por prioridade'], ['change', '↕️ Maior mudança'], ['menu', '📘 Sequência das seções']];
  const orderOf = (d) => (d.order === 'book' ? 'priority' : d.order === 'priority' || d.order === 'change' ? d.order : 'menu');
  const pctNum = (r) => { const p = Math.round((r.diff / Math.abs(r.prev)) * 1000) / 10; return p ? `${p > 0 ? '+' : ''}${nf(p)}%` : ''; }; // menos de 0,05%: só a diferença
  const pctOf = (r) => (r.prevMissing || !r.diff ? '' : !r.prev ? 'novo' : !r.cur ? 'zerou' : pctNum(r));
  const diffTxt = (r) => (r.prevMissing ? 'sem dado antes' : r.diff > 0 ? `▲ +${nf(r.diff)}` : r.diff < 0 ? `▼ ${nf(r.diff)}` : '= sem mudança');
  const TONE = { good: ['#e6f4ee', '#0e7a50'], bad: ['#fdecee', '#b5192a'], flat: ['#f0f0f6', '#5f6788'] };
  function varBadge(r, word, d) {
    if (r.prevMissing) return word ? '<span style="color:#5f6788">sem dado no mês anterior</span>' : '<span class="cmp-var" style="background:#f0f0f6;color:#5f6788">sem dado no mês anterior</span>';
    const p = pctOf(r), [bg, fg] = TONE[toneOf(r, d)], txt = diffTxt(r) + (p ? ` (${p})` : '');
    return word ? `<span style="color:${fg};font-weight:bold">${txt}</span>` : `<span class="cmp-var" style="background:${bg};color:${fg}">${txt}</span>`;
  }

  /** "Entraram (2): a, b · Saíram (1): c" (até 6 nomes de cada) */
  function changesText(r) {
    const list = (arr) => arr.slice(0, 6).join(', ') + (arr.length > 6 ? ` e mais ${arr.length - 6}` : '');
    const parts = [];
    if (r.added && r.added.length) parts.push(`Entraram (${r.added.length}): ${list(r.added)}`);
    if (r.removed && r.removed.length) parts.push(`Saíram (${r.removed.length}): ${list(r.removed)}`);
    return parts.join(' · ');
  }
  /** Nome curto da métrica (sem o "menu › seção", que vai na coluna "Onde") */
  const shortLabel = (r) => ((r.where && r.label.startsWith(r.where) ? r.label.slice(r.where.length).replace(/^ › /, '') : r.label).replace(/ \(itens\)$/, '') || (r.where ? r.where.split(' › ').pop() : r.label));

  /** Linhas exibidas no book (com o nome curto) e os rótulos dos dois meses — usado pela apresentação. */
  BT.blocks.compareOrders = ORDERS;
  BT.blocks.compareRows = (d, state) => ({ rows: visibleRows(d, state).map((r) => Object.assign({}, r, { short: shortLabel(r), tone: toneOf(r, d) })), prevLabel: (d.prev && d.prev.label) || 'Anterior', curLabel: curLabel(state), summary: summaryText, all: rowsOf(d, state), weight });
  function chartSvg(d, rows, state, width = 640) {
    const r = rows.filter((x) => x.prev || x.cur).slice(0, 14);
    return BT.charts.svg({ kind: d.chartKind === 'bar' ? 'bar' : 'column', labels: r.map((x) => shortLabel(x)), series: [{ name: (d.prev && d.prev.label) || 'Anterior', values: r.map((x) => (x.prevMissing ? 0 : x.prev)) }, { name: curLabel(state), values: r.map((x) => x.cur) }], width, height: Number(d.height) || 260, showValues: true, legend: true });
  }

  function summaryText(rows) {
    const ch = rows.filter((r) => r.diff !== 0);
    if (!ch.length) return 'Sem diferenças em relação ao mês de comparação.';
    // singular/plural certo: "1 de 5 indicadores mudou: 1 aumentou e nenhum diminuiu."
    const up = ch.filter((r) => r.diff > 0).length, down = ch.filter((r) => r.diff < 0).length;
    const verb = (n, um, varios) => (n === 0 ? `nenhum ${um}` : `${n} ${n === 1 ? um : varios}`);
    const parts = [up && verb(up, 'aumentou', 'aumentaram'), down && verb(down, 'diminuiu', 'diminuíram')].filter(Boolean);
    const ind = rows.length === 1 ? 'indicador' : 'indicadores';
    return `${ch.length} de ${rows.length} ${ind} ${ch.length === 1 ? 'mudou' : 'mudaram'}: ${parts.join(' e ')}.`;
  }

  // ── estilos (os mesmos dos painéis) ──
  const DEF = { html: true, accent: 'roxo' }; // html: tem o Clássico próprio, que vale para os blocos antigos (sem look)
  const kit = () => BT.blocks.infra && BT.blocks.infra.kit;
  const lookOf = (d) => (kit() ? kit().lookOf(DEF, d) : 'classico');
  const menuOf = (r) => (r.manual ? 'Linhas manuais' : String(r.where || '').split(' › ')[0] || 'Outros');
  /** [[título, linhas, nível]]: por prioridade (nível), por menu do book, ou um grupo só (sem título) quando não há o que separar. */
  function groupsOf(d, rows) {
    if (orderOf(d) === 'priority') return LEVELS.map(([t, k], i) => [t, rows.filter((r) => levelOf(r, d) === i), k]).filter((g) => g[1].length);
    if (d.groupMenu === false || d.order === 'change') return [['', rows]];
    const m = new Map(); rows.forEach((r) => { const k = menuOf(r); m.set(k, (m.get(k) || []).concat(r)); });
    return m.size > 1 ? [...m] : [['', rows]];
  }
  function styledHtml(d, state, look) {
    const E = BT.esc, rows = visibleRows(d, state), all = rowsOf(d, state), pl = (d.prev && d.prev.label) || 'Anterior', cl = curLabel(state);
    const w = (v, r) => Math.max(v ? 2 : 0, Math.round((Math.abs(v) / (Math.max(Math.abs(r.prev), Math.abs(r.cur)) || 1)) * 100));
    const bars = (r) => `<div class="cmx-b" role="img" aria-label="${E(`${pl}: ${prevTxt(r)}; ${cl}: ${nf(r.cur)}`)}">${r.prevMissing ? '' : `<i><span class="p" style="width:${w(r.prev, r)}%"></span></i>`}<i><span style="width:${w(r.cur, r)}%"></span></i></div>`;
    const badge = (r) => `<span class="cmx-v ${toneOf(r, d)}">${diffTxt(r)}${pctOf(r) ? `<em>${pctOf(r)}</em>` : ''}</span>`;
    const place = (r, menu) => E(r.manual ? '' : menu ? String(r.where || '').split(' › ').slice(1).join(' › ') : r.where || '');
    const names = (l) => l.slice(0, 6).map(E).join(', ') + (l.length > 6 ? ` e mais ${l.length - 6}` : '');
    const chips = (r) => (d.showChanges === false ? '' : [r.added && r.added.length ? `<div><b>${r.added.length} ${r.added.length === 1 ? 'novo' : 'novos'}:</b> ${names(r.added)}</div>` : '', r.removed && r.removed.length ? `<div><b>${r.removed.length} ${r.removed.length === 1 ? 'saiu' : 'saíram'}:</b> ${names(r.removed)}</div>` : ''].join(''));
    const chg = (r) => { const c = chips(r); return c ? `<div class="cmx-c">${c}</div>` : ''; };
    const name = (r, menu) => { const p = place(r, menu), t = shortLabel(r); return `<div class="cmx-n"><b>${E(t)}</b>${p && p !== t ? `<small>${p}</small>` : ''}</div>`; };
    const legend = `<div class="cmx-lg"><span><i class="p"></i>${E(pl)}</span><span><i></i>${E(cl)}</span></div>`;
    const dot = (lv) => (lv ? `<i class="cmx-lv ${lv}"></i>` : '');
    let body = '';
    if (d.showTable !== false) {
      if (look === 'compacto') {
        const ch = rows.filter((r) => r.diff), rest = rows.length - ch.length;
        body = `<div class="cmx-mini">${ch.map((r) => `<div class="${toneOf(r, d)}"><b>${E(shortLabel(r))}</b><span>${prevTxt(r)} → <b>${nf(r.cur)}</b></span>${badge(r)}</div>`).join('')}</div>${rest ? `<div class="pst-more">${rest} ${rest === 1 ? 'indicador' : 'indicadores'} sem mudança</div>` : ''}`;
      } else if (look === 'mosaico') {
        const cards = (l) => { const n = l.length, per = n <= 3 ? Math.max(n, 2) : n % 4 === 0 || n === 7 ? 4 : n % 3 !== 1 ? 3 : n % 2 === 0 ? 2 : 3;
          return `<div class="cmx-cards" style="--n:${per}">${l.map((r) => `<div class="cmx-card ${toneOf(r, d)}">${name(r)}<div class="cmx-big"><strong>${nf(r.cur)}</strong><span>antes ${prevTxt(r)}</span></div>${badge(r)}${bars(r)}${chg(r)}</div>`).join('')}</div>`; };
        body = legend + (orderOf(d) === 'priority' ? groupsOf(d, rows).map(([t, l, lv]) => `<div class="cmx-cards-h">${dot(lv)}${E(t)} <em>${l.length}</em></div>${cards(l)}`).join('') : cards(rows));
      } else if (look === 'executivo') {
        body = groupsOf(d, rows).map(([menu, l, lv]) => `<table class="cmx-t"><thead><tr><th>${dot(lv)}${E(menu || 'Indicador')}</th><th class="m"></th><th>${E(pl)}</th><th>${E(cl)}</th><th>Variação</th></tr></thead><tbody>${l.map((r) => `<tr><td>${name(r, lv ? '' : menu)}${chg(r)}</td><td class="m">${bars(r)}</td><td>${prevTxt(r)}</td><td><b>${nf(r.cur)}</b></td><td>${badge(r)}</td></tr>`).join('')}</tbody></table>`).join('');
      } else {
        body = legend + groupsOf(d, rows).map(([menu, l, lv]) => `<div class="pst-box cmx-g">${menu ? `<div class="pst-h">${dot(lv)}${E(menu)}${lv ? ` <em>${l.length}</em>` : ''}</div>` : ''}${l.map((r) => `<div class="cmx-r">${name(r, lv ? '' : menu)}${bars(r)}<div class="cmx-x"><span>${prevTxt(r)}</span> → <b>${nf(r.cur)}</b></div>${badge(r)}${chg(r)}</div>`).join('')}</div>`).join('');
      }
    }
    if (d.showChart !== false && look !== 'compacto') body += `<div class="pst-box cmx-ch">${chartSvg(d, rows, state, 640)}</div>`;
    const ch = all.filter((r) => r.diff), up = ch.filter((r) => r.diff > 0).length, sum = (k) => all.reduce((n, r) => n + ((r[k] || []).length), 0), G = '#16a34a', R = '#e11d48';
    const items = sum('added') + sum('removed');
    const kpis = d.showKpis === false ? [] : [{ value: `${ch.length} de ${all.length}`, label: ch.length === 1 ? 'Indicador mudou' : 'Indicadores mudaram', icon: 'chart' }, { value: nf(up), label: up === 1 ? 'Aumentou' : 'Aumentaram', icon: 'up' }, { value: nf(ch.length - up), label: ch.length - up === 1 ? 'Diminuiu' : 'Diminuíram', icon: 'down' },
      { value: nf(all.length - ch.length), label: 'Sem mudança', icon: 'check' }, ...(items && d.showChanges !== false ? [{ value: nf(sum('added')), label: sum('added') === 1 ? 'Item novo' : 'Itens novos', foot: 'nas planilhas', icon: 'doc' }, { value: nf(sum('removed')), label: sum('removed') === 1 ? 'Item saiu' : 'Itens saíram', foot: 'das planilhas', icon: 'doc' }] : [])];
    return BT.blocks.panelStyles.render({ icon: 'chart', kicker: 'Comparativo', title: (d.title || '').trim() || 'Comparativo mensal', sub: d.showKpis === false ? summaryText(rows) : '', period: `${pl} → ${cl}`, kpis, body: body || ' ' }, look, d.accent || DEF.accent, kit().icon);
  }

  BT.blocks.register('compare', {
    label: 'Comparativo mensal', icon: '📈', desc: 'Compara com outro mês (ex.: 10/2026 → 11/2026) — gráfico e variação', order: 47,
    // estilo, cor e opções: os padrões do usuário ou da equipe (js/data/defaults.js)
    create: () => {
      const D = BT.data.defaults, b = D ? D.blocks() : { compare: { showChart: false, showTable: true, hideIfNoDiff: false } };
      return Object.assign({ title: 'Comparativo mensal', enabled: true, against: null, prev: null, selected: null, manual: [], chartKind: 'column', hideUnchanged: !!b.compareHideUnchanged, height: 260 }, D ? D.lookFor('compare') : { look: 'destaque' }, b.compare);
    },
    isEmpty(b) {
      const d = b.data;
      if (d.enabled === false) return true;
      if (!d.prev && !(d.manual || []).length) return true;
      const rows = visibleRows(d);
      if (!rows.length) return true;
      return !!d.hideIfNoDiff && rows.every((r) => r.diff === 0);
    },
    metricsOf, rowsOf, autoRefresh, tablesOf, customValue, numOf,

    editor(block, ctx) {
      const d = block.data;
      d.manual = d.manual || [];
      const save = () => { ctx.save(); redraw(); };
      const k = curKey();

      // ── liga/desliga ──
      const onOff = h('label', { class: 'switch cmp-switch' }, [h('input', { type: 'checkbox', checked: d.enabled !== false, onchange: (e) => { d.enabled = e.target.checked; d.userToggled = true; body.style.display = d.enabled ? '' : 'none'; ctx.save(); } }), h('b', {}, 'Ativar comparativo neste book')]);

      // ── mês de comparação ──
      const status = h('span', { class: 'cmp-status' });
      const monthSel = h('select', { class: 'inp inp-sm' });
      const yearIn = h('input', { class: 'inp inp-sm', type: 'number', 'aria-label': 'Ano' });
      monthSel.setAttribute('aria-label', 'Mês');
      const auto = BT.ui.opt.check(!d.against, 'Mês anterior (automático)', (on) => { d.against = on ? null : Object.assign({}, prevMonth(k ? k.mes : 1, k ? k.ano : 2026)); fillMonth(); load(); });
      MONTHS().forEach((n, i) => monthSel.appendChild(h('option', { value: pad(i + 1) }, n)));
      const fillMonth = () => {
        const t = targetKey(d) || { mes: '01', ano: '' };
        monthSel.value = t.mes; yearIn.value = t.ano;
        monthSel.disabled = yearIn.disabled = !d.against;
      };
      const changeAgainst = () => { d.against = { mes: monthSel.value, ano: String(yearIn.value) }; load(); };
      monthSel.onchange = changeAgainst; yearIn.onchange = changeAgainst;
      const btn = h('button', { class: 'btn btn-sec btn-sm', onclick: () => load(true) }, '🔄 Atualizar dados');

      async function load(force) {
        if (!force && d.prev && d.prev.key === (targetKey(d) && BT.api.keyOf(targetKey(d)).id)) return redraw();
        status.textContent = 'carregando…';
        try {
          const found = await refresh(d);
          ctx.save();
          if (!found) BT.ui.toast(`Não há book de ${d.prev.label} para este cliente/área — preencha as linhas manuais ou escolha outro mês.`, { ms: 6000 });
        } catch (e) { BT.ui.toast(e.message, { type: 'err' }); }
        redraw();
      }

      // ── opções ──
      // o que aparece no book (botões em grade) e, com gráfico ligado, o tipo do gráfico logo abaixo
      const O = BT.ui.opt;
      const chk = (key, txt, def) => O.check(def ? d[key] !== false : !!d[key], txt, (on) => { d[key] = on; save(); kindBox.hidden = d.showChart === false; });
      // dois meses lado a lado: colunas ou barras (linha e pizza não servem para comparar métricas diferentes)
      const kindBox = O.group('Tipo de gráfico', O.radios([['column', '📊 Colunas'], ['bar', '📶 Barras']], d.chartKind === 'bar' ? 'bar' : 'column', (v) => { d.chartKind = v; save(); }));
      kindBox.hidden = d.showChart === false;
      const lookBox = h('div');
      const drawLook = () => lookBox.replaceChildren(...(kit() ? [kit().lookEditor(DEF, d, () => { drawLook(); styledOpts.hidden = lookOf(d) === 'classico'; save(); })] : []));
      const menuChk = chk('groupMenu', 'Separar por menu do book', true); menuChk.hidden = orderOf(d) !== 'menu';
      const styledOpts = h('div', { hidden: lookOf(d) === 'classico' }, O.group('No estilo escolhido', [chk('showKpis', 'Totais no topo', true), menuChk]));
      drawLook();
      const opts = h('div', {}, [
        O.group('Mostrar no book', [chk('showChart', '📊 Gráfico', true), chk('showTable', '📋 Lista de variação', true), chk('showChanges', '↕️ Listar o que entrou e saiu', true)]),
        kindBox, styledOpts,
        O.group('Ordem da lista', O.radios(ORDERS, orderOf(d), (v) => { d.order = v; menuChk.hidden = v !== 'menu'; save(); }),
          [h('div', { class: 'cx-help' }, [h('b', {}, 'Por prioridade: '), 'primeiro o que piorou, depois o que só mudou, o que melhorou e, no fim, o que ficou igual. ', h('b', {}, 'Maior mudança: '), 'pela porcentagem, sem separar bom de ruim. ', h('b', {}, 'Sequência das seções: '), 'na mesma ordem dos menus deste book.'])]),
        O.group('Cores da variação', O.radios([['auto', 'Verde = melhorou, vermelho = piorou'], ['flat', 'Uma cor só']], d.tones === 'flat' ? 'flat' : 'auto', (v) => { d.tones = v; save(); }),
          [h('div', { class: 'cx-help' }, 'Em cada métrica, linha manual ou campo adicional abaixo dá para escolher se subir é bom, ruim ou sem cor. Essa escolha vem antes desta opção e continua depois de sincronizar.')]),
        O.group('Quando não houver mudança', [chk('hideUnchanged', 'Ocultar itens sem mudança'), chk('hideIfNoDiff', 'Não mostrar o comparativo no book')])]);

      // ── métricas ──
      const metricsBox = h('div', { class: 'cmp-metrics' }); let metricQ = '';
      /** Cor da variação de uma métrica. Grava sem redesenhar a lista (não perde a rolagem nem a busca). */
      const toneSel = (r, set, after) => {
        const el = h('select', { class: 'inp inp-sm cmp-tone', title: 'Cor quando este número muda', 'aria-label': 'Cor da variação de ' + (r.label || 'linha manual'), onchange: (e) => { set(e.target.value); el.classList.toggle('on', !!e.target.value); if (after) after(); ctx.save(); drawPreview(); } },
          [['', 'Automático'], ['up', '🟢 Subir é bom'], ['down', '🔴 Subir é ruim'], ['flat', '⚪ Sem cor']].map(([v, l]) => h('option', { value: v, selected: pickOf(r, d) === v }, l)));
        el.classList.toggle('on', !!pickOf(r, d)); return el;
      };
      const setTone = (id) => (v) => { d.tone = Object.assign({}, d.tone); if (v) d.tone[id] = v; else delete d.tone[id]; };
      const customBox = h('div', { class: 'cmp-manual cmp-custom' });
      const manualBox = h('div', { class: 'cmp-manual' });
      d.custom = d.custom || [];
      // mudou um campo adicional: recalcula no mês de comparação (a foto do outro book é refeita)
      const reloadPrev = BT.core.utils.debounce(() => { if (d.enabled !== false) load(true); else redraw(); }, 600);
      function drawCustom() {
        customBox.innerHTML = '';
        const tables = tablesOf(ctx.state);
        const withData = tables.filter((x) => x.rows.length);
        customBox.appendChild(h('div', { class: 'cmp-mhead' }, [h('span', {}, 'Campos adicionais'), h('small', {}, 'contas sobre as planilhas do book (calculadas neste mês e no de comparação)')]));
        d.custom.forEach((c, i) => {
          const t = tables.find((x) => x.key === c.table);
          const ch = (fn) => (e) => { fn(e.target.value); ctx.save(); drawCustom(); reloadPrev(); };
          const v = customValue(ctx.state, c, tables);
          customBox.appendChild(h('div', { class: 'cmp-crow' }, [
            h('input', { class: 'inp inp-sm', placeholder: customLabel(Object.assign({}, c, { label: '' })), value: c.label || '', title: 'Nome do campo no book (vazio = nome automático)', oninput: (e) => { c.label = e.target.value; ctx.save(); drawPreview(); } }),
            h('select', { class: 'inp inp-sm', title: 'Planilha', onchange: ch((x) => { c.table = x; c.col = ''; }) }, [h('option', { value: '' }, '— planilha —'), ...tables.filter((x) => x.rows.length || x.key === c.table).map((x) => h('option', { value: x.key, selected: x.key === c.table }, `${x.label} (${x.rows.length})`)),
              c.table && !t ? h('option', { value: c.table, selected: true }, `${c.table} (não está neste book)`) : null]),
            h('select', { class: 'inp inp-sm', title: 'Conta', onchange: ch((x) => (c.op = x)) }, OPS.map(([k, l]) => h('option', { value: k, selected: (c.op || 'count') === k }, l))),
            c.op && c.op !== 'count' ? h('select', { class: 'inp inp-sm', title: 'Coluna', onchange: ch((x) => (c.col = x)) }, [h('option', { value: '' }, '— coluna —'), ...((t && t.cols) || []).map((x) => h('option', { value: x, selected: norm(x) === norm(c.col) }, x))]) : null,
            c.op === 'countIf' ? h('select', { class: 'inp inp-sm', onchange: ch((x) => (c.match = x)) }, [['eq', '='], ['contains', 'contém']].map(([k, l]) => h('option', { value: k, selected: (c.match || 'eq') === k }, l))) : null,
            c.op === 'countIf' ? h('input', { class: 'inp inp-sm', placeholder: 'valor (ex.: Desligado)', value: c.value || '', oninput: (e) => { c.value = e.target.value; ctx.save(); drawPreview(); reloadPrev(); } }) : null,
            toneSel({ id: 'cus:' + c.id, label: customLabel(c), where: (v && v.where) || '' }, setTone('cus:' + c.id)),
            h('span', { class: 'cmp-mv', title: 'Valor neste book' }, v ? `= ${nf(v.value)}` : '—'),
            h('button', { class: 'mini-btn', title: 'Remover', onclick: () => { setTone('cus:' + c.id)(''); d.custom.splice(i, 1); ctx.save(); drawCustom(); drawPreview(); } }, '✕')
          ]));
        });
        customBox.appendChild(h('button', { class: 'btn-dashed', disabled: !withData.length, title: withData.length ? '' : 'Este book não tem planilhas com dados', onclick: () => {
          d.custom.push({ id: BT.uid('cf'), label: '', table: (withData[0] && withData[0].key) || '', op: 'count', col: '', match: 'eq', value: '' }); ctx.save(); drawCustom(); reloadPrev();
        } }, '＋ Campo adicional'));
      }
      const preview = h('div', { class: 'cmp-preview' });

      function redraw() {
        status.innerHTML = d.prev ? (d.prev.missing ? `⚠ sem book em <b>${BT.esc(d.prev.label)}</b>` : `comparando <b>${BT.esc(d.prev.label)}</b> → <b>${BT.esc(curLabel(ctx.state))}</b> · atualizado ${new Date(d.prev.fetchedAt).toLocaleString('pt-BR')}`) : 'ainda não carregado';
        const all = rowsOf(Object.assign({}, d, { selected: null, manual: [], custom: [] }), ctx.state).filter((r) => !r.id.startsWith('cus:'));
        drawCustom();
        const at = (metricsBox.querySelector('.cmp-mlist') || {}).scrollTop || 0;
        metricsBox.innerHTML = '';
        if (!all.length) metricsBox.appendChild(h('div', { class: 'set-help' }, 'Nenhuma métrica automática (planilhas, indicadores ou Zabbix) nos dois books.'));
        else {
          metricsBox.appendChild(h('div', { class: 'cmp-mhead' }, [h('span', {}, 'Métricas'), h('button', { class: 'btn btn-ghost btn-xs', onclick: () => { d.selected = null; save(); } }, '☑ Tudo'), h('button', { class: 'btn btn-ghost btn-xs', onclick: () => { d.selected = []; save(); } }, '☐ Nenhum'), h('button', { class: 'btn btn-ghost btn-xs', title: 'Só as que mudaram', onclick: () => { d.selected = all.filter((r) => r.diff !== 0).map((r) => r.id); save(); } }, 'Só as que mudaram'),
            all.some((r) => pickOf(r, d)) ? h('button', { class: 'btn btn-ghost btn-xs', title: 'Tirar as cores escolhidas nas métricas', onclick: () => { all.forEach((r) => setTone(r.id)('')); save(); } }, '↺ Cores automáticas') : null].filter(Boolean)));
          // muitas métricas: busca (o texto fica entre um redesenho e outro)
          const list = h('div', { class: 'cmp-mlist' }), plain = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
          const find = () => { const w = plain(metricQ).split(/\s+/).filter(Boolean); [...list.children].forEach((el) => { el.hidden = !w.every((x) => el.dataset.t.includes(x)); }); };
          if (all.length > 8) metricsBox.appendChild(h('input', { class: 'inp inp-sm', type: 'search', placeholder: '🔎 Buscar métrica ou seção', 'aria-label': 'Buscar métrica', style: { marginBottom: '6px' }, value: metricQ, oninput: (e) => { metricQ = e.target.value; find(); } }));
          metricsBox.appendChild(list);
          all.forEach((r) => {
            const badge = h('span', { html: varBadge(r, false, d) });
            // a caixa e o nome formam o rótulo; a cor fica fora dele para o clique não marcar/desmarcar a métrica
            list.appendChild(h('div', { class: 'cmp-m', 'data-t': plain(`${r.label} ${r.where} ${r.what}`) }, [
              h('label', { class: 'chk cmp-mk' }, [
                h('input', { type: 'checkbox', checked: !d.selected || d.selected.includes(r.id), onchange: (e) => { const sel = new Set(d.selected || all.map((x) => x.id)); e.target.checked ? sel.add(r.id) : sel.delete(r.id); d.selected = [...sel]; save(); } }),
                h('span', { class: 'cmp-ml' }, [h('b', {}, shortLabel(r)), r.where ? h('small', {}, r.where + (r.what ? ' · ' + r.what : '')) : null, changesText(r) ? h('small', {}, changesText(r)) : null])]),
              h('span', { class: 'cmp-mv' }, `${prevTxt(r)} → ${nf(r.cur)}`), badge,
              toneSel(r, setTone(r.id), () => { badge.innerHTML = varBadge(r, false, d); })
            ]));
          });
          list.scrollTop = at;
          if (metricQ) find();
        }
        manualBox.innerHTML = '';
        manualBox.appendChild(h('div', { class: 'cmp-mhead' }, [h('span', {}, 'Linhas manuais'), h('small', {}, 'para números que não estão nas planilhas (ex.: custo, VMs de outra cloud)')]));
        d.manual.forEach((m, i) => manualBox.appendChild(h('div', { class: 'cmp-mrow' }, [
          h('input', { class: 'inp inp-sm', placeholder: 'Métrica', value: m.label, oninput: (e) => { m.label = e.target.value; ctx.save(); drawPreview(); } }),
          h('input', { class: 'inp inp-sm', placeholder: (d.prev && d.prev.label) || 'Anterior', value: m.prev, oninput: (e) => { m.prev = e.target.value; ctx.save(); drawPreview(); } }),
          h('input', { class: 'inp inp-sm', placeholder: curLabel(ctx.state), value: m.cur, oninput: (e) => { m.cur = e.target.value; ctx.save(); drawPreview(); } }),
          toneSel({ manual: true, label: m.label, tone: m.tone }, (v) => { if (v) m.tone = v; else delete m.tone; }),
          h('button', { class: 'mini-btn', title: 'Remover', onclick: () => { d.manual.splice(i, 1); save(); } }, '✕')
        ])));
        manualBox.appendChild(h('button', { class: 'btn-dashed', onclick: () => { d.manual.push({ label: '', prev: '', cur: '' }); save(); } }, '＋ Linha manual'));
        drawPreview();
      }
      function drawPreview() { preview.innerHTML = BT.blocks.get('compare').render(block, { state: ctx.state, target: 'preview', editing: true }) || ''; }

      const body = h('div', { class: 'cmp-body', style: { display: d.enabled === false ? 'none' : '' } }, [
        BT.blocks.titleInput(block, ctx),
        BT.ui.opt.group('Comparar com', [auto, monthSel, yearIn, btn], [h('div', { class: 'cmp-st' }, status)]),
        lookBox, opts, metricsBox, customBox, manualBox, h('div', { class: 'lbl', style: { marginTop: '12px' } }, 'Prévia'), preview
      ]);
      fillMonth();
      if (d.enabled !== false) load(false); else redraw();
      const off = BT.on('store:content', BT.core.utils.debounce(() => { if (!document.body.contains(preview)) return off(); drawPreview(); }, 400));
      return h('div', {}, [onOff, body]);
    },

    render(b, ctx) {
      const d = b.data;
      const rows = visibleRows(d, ctx.state);
      if (!rows.length) return ctx.editing ? '<div class="cmp-empty">Nada para comparar ainda.</div>' : '';
      const look = lookOf(d); if (look !== 'classico') return styledHtml(d, ctx.state, look);
      const pl = BT.esc((d.prev && d.prev.label) || 'Anterior'), cl = BT.esc(curLabel(ctx.state));
      let out = BT.blocks.titleHtml(b, ctx);
      out += `<div class="cmp-sum">📈 <b>${pl} → ${cl}</b> · ${BT.esc(summaryText(rows))}</div>`;
      if (d.showChart !== false) out += `<div class="bchart">${chartSvg(d, rows, ctx.state, 640)}</div>`;
      if (d.showTable !== false) out += `<table class="btbl compact cmp-tbl"><thead><tr><th>Métrica</th><th>Onde / o que compara</th><th>${pl}</th><th>${cl}</th><th>Variação</th></tr></thead><tbody>${rows.map((r) => {
        const ch = d.showChanges !== false ? changesText(r) : '';
        return `<tr><td><b>${BT.esc(shortLabel(r))}</b></td><td><span class="cmp-where">${BT.esc(r.where || (r.manual ? 'Linha manual' : '—'))}</span>${r.what ? `<br><small class="cmp-what">${BT.esc(r.what)}</small>` : ''}${ch ? `<br><small class="cmp-ch">${BT.esc(ch)}</small>` : ''}</td><td>${prevTxt(r)}</td><td>${nf(r.cur)}</td><td>${varBadge(r, false, d)}</td></tr>`;
      }).join('')}</tbody></table>`;
      return out;
    },
    word(b, ctx) {
      const d = b.data;
      const rows = visibleRows(d, ctx.state);
      if (!rows.length) return '';
      const pl = BT.esc((d.prev && d.prev.label) || 'Anterior'), cl = BT.esc(curLabel(ctx.state));
      const th = 'style="background:#5E3FE1;color:#fff;font-family:Arial;font-size:8pt;padding:4pt 6pt;text-align:left"', td = 'style="border-bottom:1px solid #e8e6f8;font-family:Arial;font-size:8.5pt;padding:3pt 6pt"';
      let out = BT.blocks.titleHtml(b, ctx);
      out += `<p style="font-family:Arial;font-size:9pt;color:#3a3a5c;margin:4pt 0 6pt"><b>${pl} → ${cl}</b> · ${BT.esc(summaryText(rows))}</p>`;
      if (d.showChart !== false) out += `<p style="margin:4pt 0 8pt"><img src="${BT.charts.dataUri(chartSvg(d, rows, ctx.state, 640))}" width="600"></p>`;
      if (d.showTable !== false) out += `<table width="100%" cellspacing="0" style="border-collapse:collapse"><tr><td ${th}>Métrica</td><td ${th}>Onde / o que compara</td><td ${th}>${pl}</td><td ${th}>${cl}</td><td ${th}>Variação</td></tr>${rows.map((r) => {
        const ch = d.showChanges !== false ? changesText(r) : '';
        return `<tr><td ${td}><b>${BT.esc(shortLabel(r))}</b></td><td ${td}>${BT.esc(r.where || (r.manual ? 'Linha manual' : '—'))}${r.what ? `<br><span style="color:#7a7f9c;font-size:7.5pt">${BT.esc(r.what)}</span>` : ''}${ch ? `<br><span style="color:#5E3FE1;font-size:7.5pt">${BT.esc(ch)}</span>` : ''}</td><td ${td}>${prevTxt(r)}</td><td ${td}>${nf(r.cur)}</td><td ${td}>${varBadge(r, true, d)}</td></tr>`;
      }).join('')}</table>`;
      return out;
    }
  });
  BT.blocks.compareStyle = DEF; // infra-panel.js: "Usar este estilo em todos os painéis"
})(window.BT);
