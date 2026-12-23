/* ═══ Bloco: Gráfico (colunas, barras, linha, pizza, rosca, área, empilhado, combinado, medidor, treemap, radar) ═══
 * data = {
 *   title, kind: um de BT.charts.KINDS (column, bar, line, pie, donut, area, stacked, stacked100, combo, gauge, treemap, radar), source: 'manual'|'table',
 *   labels:[...], series:[{name, values:[...]}],                       ← dados manuais
 *   table:{ blockId, labelCol, valueCol(-1 = contar linhas), seriesCol('' = uma série), top },  ← ligado a uma planilha
 *   showValues, legend, height, unit, max (só medidor), origin?
 * }
 * Ligado a uma planilha, o gráfico se atualiza sozinho quando a planilha muda.
 */
(function (BT) {
  const h = BT.h;
  const C = () => BT.charts;
  /** Tipos em que a ordem dos rótulos importa (tempo, eixos do radar): não ordena por valor. */
  const KEEP_ORDER = new Set(['line', 'area', 'combo', 'radar']);
  /** Dicas de uso mostradas abaixo dos tipos. */
  const HINT = {
    area: 'Igual à linha, com a área preenchida. Bom para evolução no tempo.',
    stacked: 'Uma coluna por rótulo; cada série vira um pedaço e o total aparece no topo.',
    stacked100: 'Cada rótulo vira uma barra cheia dividida pela participação de cada série.',
    combo: 'As primeiras séries viram colunas (eixo da esquerda) e a ÚLTIMA série vira linha (eixo da direita). Use 2 séries ou mais.',
    gauge: 'Um medidor por rótulo (até 4), com o valor da 1ª série. Defina o máximo abaixo (vazio: 100 se a unidade for %, senão o maior valor arredondado).',
    treemap: 'Retângulos proporcionais aos valores da 1ª série. Bom para mostrar quem ocupa mais espaço.',
    radar: 'Um eixo por rótulo (mínimo 3); cada série vira um polígono. Bom para comparar notas.'
  };

  /** Lista todas as planilhas do book (para o seletor de origem). */
  function tablesOf(state) {
    const out = [];
    (state.groups || []).forEach((g) => g.sections.forEach((s) => BT.blocks.deep(s.blocks).forEach((b) => {
      if (b.type !== 'table') return;
      const n = (b.data.rows || []).filter((r) => r.some((v) => String(v || '').trim())).length;
      out.push({ block: b, rows: n, label: `${g.title} › ${s.title}${b.data.title ? ' › ' + b.data.title : ''} (${n} linha${n === 1 ? '' : 's'} · ${(b.data.columns || []).slice(0, 3).map((c) => c.name).join(', ')}…)` });
    })));
    return out;
  }
  function findTable(state, id) {
    for (const g of state.groups || []) for (const s of g.sections) for (const b of BT.blocks.deep(s.blocks)) if (b.id === id) return b;
    return null;
  }

  /** Resolve {labels, series} a partir dos dados do bloco. */
  function resolve(d, state) {
    if (d.source !== 'table') return { labels: d.labels || [], series: d.series || [] };
    const t = d.table && findTable(state || BT.store.state, d.table.blockId);
    if (!t) return { labels: [], series: [] };
    const rows = (t.data.rows || []).filter((r) => r.some((v) => String(v || '').trim()));
    const li = Number(d.table.labelCol) || 0, vi = Number(d.table.valueCol ?? -1);
    // célula em branco (ou "—") entra em "Outros", junto com o que passa do limite; fica sempre por último
    const lbl = (v) => { v = String(v ?? '').trim(); return !v || /^[—–-]$/.test(v) ? 'Outros' : v; };
    const agg = {};
    rows.forEach((r) => {
      const k = lbl(r[li]);
      agg[k] = (agg[k] || 0) + (vi < 0 ? 1 : C().num(r[vi]));
    });
    let others = agg.Outros, entries = Object.entries(agg).filter(([k]) => k !== 'Outros');
    if (!KEEP_ORDER.has(d.kind)) entries.sort((a, b) => b[1] - a[1]);
    const top = Number(d.table.top) || 0;
    if (top && entries.length > top) {
      others = entries.slice(top).reduce((s, e) => s + e[1], others || 0);
      entries = entries.slice(0, top);
    }
    if (others !== undefined) entries.push(['Outros', others]);
    const colName = vi < 0 ? 'Quantidade' : ((t.data.columns || [])[vi] || {}).name || 'Valor';
    const r2 = (v) => Math.round(v * 100) / 100;
    // "Separar em séries por" uma coluna (ex.: mês, ambiente, severidade): cada valor dela vira uma série
    const si = d.table.seriesCol === '' || d.table.seriesCol == null ? -1 : Number(d.table.seriesCol);
    if (si >= 0 && si !== li) {
      const labels = entries.map((e) => e[0]);
      const tot = {}, cell = {};
      rows.forEach((r) => {
        const k = lbl(r[li]), sk = lbl(r[si]), lk = labels.includes(k) ? k : 'Outros';
        const v = vi < 0 ? 1 : C().num(r[vi]);
        tot[sk] = (tot[sk] || 0) + v; (cell[sk] = cell[sk] || {})[lk] = (cell[sk][lk] || 0) + v;
      });
      // até 8 séries (as maiores); a ordem segue a planilha quando o tipo pede ordem (tempo), senão o total
      let keys = Object.keys(tot).filter((k) => k !== 'Outros');
      if (!KEEP_ORDER.has(d.kind)) keys.sort((a, b) => tot[b] - tot[a]);
      const MAXS = 8, room = MAXS - (tot.Outros === undefined ? 0 : 1);
      if (keys.length > room) {
        const o = cell.Outros = cell.Outros || {};
        keys.slice(MAXS - 1).forEach((k) => Object.entries(cell[k]).forEach(([lk, v]) => { o[lk] = (o[lk] || 0) + v; }));
        keys = keys.slice(0, MAXS - 1);
      }
      if (cell.Outros) keys.push('Outros');
      return { labels, series: keys.map((k) => ({ name: k, values: labels.map((lk) => r2((cell[k] || {})[lk] || 0)) })) };
    }
    return { labels: entries.map((e) => e[0]), series: [{ name: colName, values: entries.map((e) => r2(e[1])) }] };
  }

  function chartSvg(d, state, width = 640) {
    const r = resolve(d, state);
    return C().svg({ kind: d.kind, labels: r.labels, series: r.series, width, height: Number(d.height) || 260, showValues: d.showValues !== false, legend: d.legend !== false, unit: d.unit || '', max: d.max });
  }

  BT.blocks.register('chart', {
    label: 'Gráfico', icon: '📊', desc: 'Colunas, barras, linha, pizza, área, empilhado, medidor, treemap, radar… — manual ou de uma planilha', order: 45,
    create: () => ({ title: '', kind: 'column', source: 'manual', labels: ['Jan', 'Fev', 'Mar'], series: [{ name: 'Série 1', values: ['', '', ''] }], table: { blockId: '', labelCol: 0, valueCol: -1, top: 8 }, showValues: true, legend: true, height: 260, unit: '' }),
    isEmpty: (b) => { const r = resolve(b.data); return !r.labels.length || !r.series.some((s) => s.values.some((v) => C().num(v))); },
    resolve, chartSvg,

    editor(block, ctx) {
      const d = block.data;
      d.table = d.table || { blockId: '', labelCol: 0, valueCol: -1, top: 8 };
      const preview = h('div', { class: 'chart-preview' });
      const panel = h('div');
      const redraw = () => { preview.innerHTML = chartSvg(d, BT.store.state, 640); };
      const save = () => { ctx.save(); redraw(); };

      const hint = h('div', { class: 'muted', style: { fontSize: '11.5px', margin: '-4px 0 8px' } });
      const maxFd = BT.ui.opt.field('Máximo do medidor', h('input', { class: 'inp inp-sm', type: 'number', min: 0, placeholder: '100', value: d.max ?? '', oninput: (e) => { d.max = e.target.value === '' ? undefined : Number(e.target.value); save(); } }));
      const syncKind = () => { hint.textContent = HINT[d.kind] || ''; hint.style.display = HINT[d.kind] ? '' : 'none'; maxFd.style.display = d.kind === 'gauge' ? '' : 'none'; };
      const kinds = BT.ui.opt.choice(C().KINDS, d.kind, (k) => { d.kind = k; syncKind(); save(); }, { label: 'Tipo de gráfico' });

      const srcSel = BT.ui.opt.group('Origem dos dados', BT.ui.opt.radios([['manual', '✍️ Dados manuais'], ['table', '📋 De uma planilha do book']], d.source === 'table' ? 'table' : 'manual', (v) => { d.source = v; drawPanel(); save(); }));

      function drawPanel() {
        panel.innerHTML = '';
        if (d.source === 'table') {
          // só planilhas com dados (e a já escolhida, mesmo que tenha ficado vazia)
          const tables = tablesOf(BT.store.state).filter((x) => x.rows || x.block.id === d.table.blockId);
          if (!tables.length) { panel.appendChild(h('div', { class: 'muted' }, 'Nenhuma planilha com dados no book ainda.')); return; }
          if (!tables.some((t) => t.block.id === d.table.blockId)) d.table.blockId = tables[0].block.id;
          const t = findTable(BT.store.state, d.table.blockId);
          const cols = (t.data.columns || []).map((c, i) => [i, c.name]);
          panel.append(h('div', { class: 'fg fg2' }, [
            h('div', { class: 'fd span-all' }, [h('label', {}, 'Planilha'), h('select', { class: 'inp inp-sm', onchange: (e) => { d.table.blockId = e.target.value; d.table.labelCol = 0; d.table.valueCol = -1; d.table.seriesCol = ''; drawPanel(); save(); } }, tables.map((x) => h('option', { value: x.block.id, selected: x.block.id === d.table.blockId }, x.label)))]),
            h('div', { class: 'fd' }, [h('label', {}, 'Agrupar por (rótulos)'), h('select', { class: 'inp inp-sm', onchange: (e) => { d.table.labelCol = Number(e.target.value); if (Number(d.table.seriesCol) === d.table.labelCol) d.table.seriesCol = ''; drawPanel(); save(); } }, cols.map(([i, n]) => h('option', { value: i, selected: i === Number(d.table.labelCol) }, n)))]),
            h('div', { class: 'fd' }, [h('label', {}, 'Valor'), h('select', { class: 'inp inp-sm', onchange: (e) => { d.table.valueCol = Number(e.target.value); save(); } }, [h('option', { value: -1, selected: Number(d.table.valueCol) < 0 }, 'Contar linhas'), ...cols.map(([i, n]) => h('option', { value: i, selected: i === Number(d.table.valueCol) }, 'Somar: ' + n))])]),
            h('div', { class: 'fd' }, [h('label', {}, 'Separar em séries por'), h('select', { class: 'inp inp-sm', title: 'Cada valor desta coluna vira uma série (ex.: mês, ambiente, severidade). Use com colunas empilhadas, barras 100%, colunas + linha, área ou radar.', onchange: (e) => { d.table.seriesCol = e.target.value === '' ? '' : Number(e.target.value); save(); } }, [h('option', { value: '', selected: d.table.seriesCol === '' || d.table.seriesCol == null }, '— uma série só —'), ...cols.filter(([i]) => i !== Number(d.table.labelCol)).map(([i, n]) => h('option', { value: i, selected: d.table.seriesCol !== '' && d.table.seriesCol != null && i === Number(d.table.seriesCol) }, n))])]),
            h('div', { class: 'fd' }, [h('label', {}, 'Mostrar no máximo (resto vira "Outros")'), h('input', { class: 'inp inp-sm', type: 'number', min: 0, value: d.table.top || 0, oninput: (e) => { d.table.top = Number(e.target.value) || 0; save(); } })])
          ]));
          return;
        }
        // dados manuais: grade rótulo × séries
        const grid = h('table', { class: 'etbl chart-grid' });
        const hr = h('tr', {}, [h('th', {}, h('div', { class: 'th-wrap' }, h('span', { class: 'th-in' }, 'Rótulo')))]);
        d.series.forEach((s, si) => hr.appendChild(h('th', {}, h('div', { class: 'th-wrap' }, [
          h('input', { class: 'th-in', title: 'Nome da série', value: s.name, oninput: (e) => { s.name = e.target.value; save(); } }),
          d.series.length > 1 ? h('button', { class: 'mini-btn', title: 'Remover série', onclick: () => { d.series.splice(si, 1); drawPanel(); save(); } }, '✕') : null
        ]))));
        hr.appendChild(h('th', { class: 'act' }, h('button', { class: 'mini-btn', title: 'Adicionar série', onclick: () => { d.series.push({ name: 'Série ' + (d.series.length + 1), values: d.labels.map(() => '') }); drawPanel(); save(); } }, '＋')));
        grid.appendChild(hr);
        d.labels.forEach((l, li) => {
          const tr = h('tr', {}, [h('td', {}, h('span', { class: 'cell', contenteditable: 'true', text: l, oninput: (e) => { d.labels[li] = e.target.innerText.trim(); save(); } }))]);
          d.series.forEach((s) => tr.appendChild(h('td', {}, h('span', { class: 'cell', contenteditable: 'true', text: s.values[li] ?? '', oninput: (e) => { s.values[li] = e.target.innerText.trim(); save(); } }))));
          tr.appendChild(h('td', { class: 'act' }, h('button', { class: 'row-del', onclick: () => { d.labels.splice(li, 1); d.series.forEach((s) => s.values.splice(li, 1)); drawPanel(); save(); } }, '✕')));
          grid.appendChild(tr);
        });
        panel.append(h('div', { class: 'tb-wrap', style: { maxHeight: '260px' } }, grid),
          h('div', { class: 'tb-foot' }, [
            h('button', { class: 'btn-dashed', onclick: () => { d.labels.push('Novo'); d.series.forEach((s) => s.values.push('')); drawPanel(); save(); } }, '＋ Adicionar rótulo'),
            h('button', { class: 'btn btn-ghost btn-xs', title: 'Colar dados do Excel (1ª coluna = rótulos, demais = séries; 1ª linha = nomes)', onclick: () => pasteInto(d, () => { drawPanel(); save(); }) }, '📋 Colar do Excel')
          ]));
      }

      const O = BT.ui.opt;
      const opts = h('div', { style: { marginTop: '10px' } }, [O.group('Opções do gráfico', [
        O.check(d.showValues !== false, '🔢 Mostrar valores', (on) => { d.showValues = on; save(); }),
        O.check(d.legend !== false, '🏷️ Legenda', (on) => { d.legend = on; save(); }),
        O.field('Altura', h('input', { class: 'inp inp-sm', type: 'number', min: 140, max: 520, step: 20, value: d.height || 260, oninput: (e) => { d.height = Number(e.target.value) || 260; save(); } })),
        O.field('Unidade', h('input', { class: 'inp inp-sm', placeholder: '%, GB…', value: d.unit || '', oninput: (e) => { d.unit = e.target.value; save(); } })),
        maxFd
      ])]);
      syncKind();

      drawPanel(); redraw();
      // planilha de origem mudou → atualiza a prévia
      const off = BT.on('store:content', BT.core.utils.debounce(() => { if (!document.body.contains(preview)) return off(); if (d.source === 'table') redraw(); }, 300));
      return h('div', {}, [BT.blocks.titleInput(block, ctx), h('div', { class: 'src-row-lbl' }, 'Tipo de gráfico'), kinds, hint, srcSel, panel, opts, preview]);
    },

    render: (b, ctx) => BT.blocks.titleHtml(b, ctx) + `<div class="bchart">${chartSvg(b.data, ctx.state, 640)}</div>`,
    word: (b, ctx) => BT.blocks.titleHtml(b, ctx) + `<p style="margin:4pt 0 8pt"><img src="${C().dataUri(chartSvg(b.data, ctx.state, 640))}" width="600"></p>`
  });

  function pasteInto(d, done) {
    const ta = h('textarea', { class: 'inp', style: { minHeight: '180px', fontFamily: 'var(--mono)', fontSize: '11px' }, placeholder: 'Rótulo\tSérie 1\tSérie 2\nJan\t10\t12\nFev\t14\t9' });
    const m = BT.ui.modal.open({
      title: '📋 Colar dados do gráfico', size: 'md', body: [ta],
      footer: [h('button', { class: 'btn btn-ghost btn-sm', onclick: () => m.close() }, 'Cancelar'), h('button', { class: 'btn btn-primary btn-sm', onclick: () => {
        const g = BT.core.utils.parseDelimited(ta.value); if (g.length < 2) return BT.ui.toast('Cole ao menos o cabeçalho e uma linha.');
        const head = g.shift();
        d.labels = g.map((r) => r[0]);
        d.series = head.slice(1).map((n, i) => ({ name: n || 'Série ' + (i + 1), values: g.map((r) => r[i + 1] ?? '') }));
        if (!d.series.length) d.series = [{ name: 'Valor', values: g.map(() => '') }];
        m.close(); done();
      } }, 'Aplicar')]
    });
  }

  BT.blocks.chartData = resolve; // {labels, series} do gráfico (a apresentação usa os mesmos números)
  /** Cria dados de um gráfico ligado a uma planilha (usado pelas importações). */
  BT.blocks.chartFromTable = (tableBlockId, labelCol, opts = {}) => ({
    id: BT.uid('blk'), type: 'chart', include: true,
    data: Object.assign({ title: '', kind: 'bar', source: 'table', labels: [], series: [], table: { blockId: tableBlockId, labelCol, valueCol: -1, top: 8 }, showValues: true, legend: true, height: 220, unit: '' }, opts, { table: Object.assign({ blockId: tableBlockId, labelCol, valueCol: -1, top: 8 }, opts.table || {}) })
  });
})(window.BT);
