/* ═══ Bloco: Indicadores (cards de KPI) ═══
 * data = { title, items: [{ label, value, sum? }], auto? }
 * sum  = { block, valueCol, valueName, labelCol, labelName, all, picks: [{ g, l }], auto }
 *   O indicador soma a coluna valueCol das linhas escolhidas de uma planilha do book (valueCol -1 = contar linhas).
 *   all = todas as linhas. picks: l = texto da linha (coluna labelCol) e g = ambiente dela ('*' = qualquer ambiente).
 *   auto = último texto montado sozinho ("Subnets/VNets"); se o rótulo for outro, foi escrito à mão e não é trocado.
 */
(function (BT) {
  const h = BT.h;
  const GROUP_COL = /^(ambiente|cloud|provedor|conta|tenancy|assinatura|projeto|localidade)$/i;
  const txt = (v) => String(v ?? '').trim();
  const colName = (c) => txt((c && c.name) || c);
  /** "1.234,5" → 1234.5 · "1.234" → 1234 · "37.6" → 37.6 · "500 GB" → 500 */
  function num(v) {
    const m = txt(v).match(/-?\d[\d.,]*/); if (!m) return 0;
    let s = m[0].replace(/[.,]+$/, '');
    if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
    else if (/^-?\d{1,3}(,\d{3})+(\.\d+)$/.test(s) || /^-?\d{1,3}(,\d{3}){2,}$/.test(s)) s = s.replace(/,/g, '');
    else if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
    const n = parseFloat(s); return isFinite(n) ? n : 0;
  }
  const show = (n) => String(Math.round(n * 100) / 100).replace('.', ',');

  function tablesOf(state) {
    const out = [];
    ((state && state.groups) || []).forEach((g) => g.sections.forEach((s) => s.blocks.forEach((b) => { if (b.type === 'table' && b.data) out.push({ block: b, section: s, group: g, rows: (b.data.rows || []).filter((r) => r.some((v) => txt(v))) }); })));
    return out;
  }
  const findTable = (state, id) => tablesOf(state).find((t) => t.block.id === id) || null;
  /** coluna pelo nome (a ordem pode mudar na sincronização) ou, sem ele, pelo número */
  function colIdx(t, name, i) { const cols = (t.block.data.columns || []).map(colName); const at = name ? cols.indexOf(name) : -1; return at >= 0 ? at : Number(i ?? -1); }
  const groupIdx = (t, li) => (t.block.data.columns || []).findIndex((c, i) => i !== li && GROUP_COL.test(colName(c)));

  /** linhas da planilha juntadas por ambiente + texto: [{ g, l, n, key }] */
  function entries(t, sum) {
    const li = colIdx(t, sum.labelName, sum.labelCol), vi = colIdx(t, sum.valueName, sum.valueCol), gi = groupIdx(t, li);
    const m = new Map();
    t.rows.forEach((r) => {
      const l = txt(r[li]) || '—', g = gi >= 0 ? txt(r[gi]) : ''; const key = g + '\u0001' + l;
      const e = m.get(key) || { g, l, n: 0, key }; e.n += vi < 0 ? 1 : num(r[vi]); m.set(key, e);
    });
    return [...m.values()];
  }
  const isPicked = (e, sum) => sum.all || (sum.picks || []).some((p) => p.l === e.l && (p.g === '*' || p.g === e.g));
  /** valor atual do indicador (null = a planilha não existe mais ou nenhuma linha escolhida existe nela) */
  function sumValue(sum, state) {
    const t = sum && findTable(state, sum.block); if (!t) return null;
    const list = entries(t, sum).filter((e) => isPicked(e, sum));
    return list.length ? show(list.reduce((x, e) => x + e.n, 0)) : null;
  }
  const autoLabel = (sum) => (sum.all ? 'Total' : [...new Set((sum.picks || []).map((p) => p.l))].join('/'));
  /** picks a partir das linhas marcadas: se todas as linhas com o mesmo texto estão marcadas, vale para qualquer ambiente */
  function toPicks(list, keys) {
    const out = [];
    keys.forEach((k) => {
      const e = list.find((x) => x.key === k); if (!e || out.some((p) => p.l === e.l && p.g === '*')) return;
      if (list.filter((x) => x.l === e.l).every((x) => keys.has(x.key))) out.push({ g: '*', l: e.l }); else out.push({ g: e.g, l: e.l });
    });
    return out;
  }

  /** Recalcula todos os indicadores ligados a planilhas. */
  function refresh(state) {
    let c = 0;
    ((state && state.groups) || []).forEach((g) => g.sections.forEach((s) => s.blocks.forEach((b) => {
      if (b.type !== 'kpi') return;
      (b.data.items || []).forEach((it) => { if (!it.sum) return; const v = sumValue(it.sum, state); if (v != null && v !== it.value) { it.value = v; c++; } });
    })));
    return c;
  }
  if (BT.on) ['store:content', 'store:structure'].forEach((ev) => BT.on(ev, () => { if (BT.store && BT.store.state) refresh(BT.store.state); }));

  /** Janela "Somar de uma planilha". done() é chamado depois de aplicar. */
  function picker(it, block, done) {
    const st = BT.store.state;
    const here = BT.store.findBlock ? BT.store.findBlock(block.id) : null; const secId = here ? here.section.id : '';
    const all = tablesOf(st).filter((t) => t.rows.length || (it.sum && it.sum.block === t.block.id)).sort((a, b) => (b.section.id === secId) - (a.section.id === secId));
    if (!all.length) return BT.ui.toast('Nenhuma planilha com dados neste book ainda.', { type: 'err' });
    let t = (it.sum && all.find((x) => x.block.id === it.sum.block)) || all[0];
    let sum, keys, label, touched;
    const guess = () => {
      const cols = t.block.data.columns || [];
      const isNum = (i) => { const v = t.rows.map((r) => txt(r[i])).filter((x) => x && x !== '—'); return v.length && v.every((x) => /^-?[\d.,]+\s*[a-z%]{0,3}$/i.test(x)); };
      let vi = cols.findIndex((c) => /quantidade|^qtd|total|uso|valor/i.test(colName(c))); if (vi < 0 || !isNum(vi)) vi = cols.map((_, i) => i).filter(isNum).pop() ?? -1;
      let li = cols.findIndex((c) => /^(categoria|tipo|nome|hostname|recurso|licença)$/i.test(colName(c))); if (li < 0) li = cols.findIndex((c, i) => i !== vi && !GROUP_COL.test(colName(c))); if (li < 0) li = 0;
      return { block: t.block.id, valueCol: vi, labelCol: li, valueName: vi >= 0 ? colName(cols[vi]) : '', labelName: colName(cols[li]), all: false, picks: [] };
    };
    const start = (keep) => {
      sum = keep ? Object.assign({}, it.sum, { valueCol: colIdx(t, it.sum.valueName, it.sum.valueCol), labelCol: colIdx(t, it.sum.labelName, it.sum.labelCol) }) : guess();
      keys = new Set();
      if (!sum.all) { const list = entries(t, sum); (sum.picks || []).forEach((p) => list.forEach((e) => { if (e.l === p.l && (p.g === '*' || p.g === e.g)) keys.add(e.key); })); }
    };
    start(!!it.sum && it.sum.block === t.block.id);
    label = txt(it.label); touched = !!label && !(it.sum ? label === it.sum.auto : true) ; // texto escrito à mão continua
    const body = h('div', { class: 'kpi-sum' });
    const list = h('div', { class: 'kpi-sum-list' });
    const total = h('div', { class: 'kpi-sum-total' });
    const lblIn = h('input', { class: 'inp inp-sm', value: label, oninput: (e) => { label = e.target.value; touched = true; } });
    let filter = '';
    const current = () => { if (!sum.all) sum.picks = toPicks(entries(t, sum), keys); return Object.assign({}, sum); };
    const upd = () => {
      const s = current(); const v = sumValue(s, st);
      const q = sum.all ? entries(t, sum).length : keys.size;
      total.textContent = v == null ? 'Marque as linhas que entram na soma.' : `Resultado: ${v}  (${q} ${q === 1 ? 'linha' : 'linhas'})`;
      if (!touched) { label = v == null ? '' : autoLabel(s); lblIn.value = label; }
      lblIn.placeholder = autoLabel(s) || 'Texto do indicador';
    };
    const drawList = () => {
      list.innerHTML = '';
      const f = filter.toLowerCase();
      entries(t, sum).filter((e) => !f || (e.g + ' ' + e.l).toLowerCase().includes(f)).forEach((e) => list.appendChild(h('label', { class: 'kpi-sum-row' + (sum.all ? ' off' : '') }, [
        h('input', { type: 'checkbox', checked: sum.all || keys.has(e.key), disabled: sum.all, onchange: (ev) => { ev.target.checked ? keys.add(e.key) : keys.delete(e.key); upd(); } }),
        h('span', { class: 't' }, e.l), e.g ? h('span', { class: 'g' }, e.g) : null, h('b', {}, show(e.n))
      ].filter(Boolean))));
      if (!list.children.length) list.appendChild(h('div', { class: 'muted' }, 'Nenhuma linha encontrada.'));
      upd();
    };
    const draw = () => {
      body.innerHTML = '';
      const cols = (t.block.data.columns || []).map(colName);
      const opt = (i, n, sel) => h('option', { value: String(i), selected: sel }, n || 'Coluna ' + (i + 1));
      body.append(
        h('div', { class: 'fg fg2' }, [
          h('div', { class: 'fd span-all' }, [h('label', {}, 'Planilha'), h('select', { class: 'inp inp-sm', onchange: (e) => { t = all.find((x) => x.block.id === e.target.value); start(!!it.sum && it.sum.block === t.block.id); draw(); } },
            all.map((x) => h('option', { value: x.block.id, selected: x === t }, `${x.section.id === secId ? '★ ' : ''}${x.group.title} › ${x.section.title}${x.block.data.title ? ' · ' + x.block.data.title : ''} (${x.rows.length} ${x.rows.length === 1 ? 'linha' : 'linhas'})`)))]),
          h('div', { class: 'fd' }, [h('label', {}, 'Coluna para somar'), h('select', { class: 'inp inp-sm', onchange: (e) => { sum.valueCol = Number(e.target.value); sum.valueName = sum.valueCol >= 0 ? cols[sum.valueCol] : ''; drawList(); } }, [opt(-1, 'Contar linhas', sum.valueCol < 0), ...cols.map((n, i) => opt(i, n, i === sum.valueCol))])]),
          h('div', { class: 'fd' }, [h('label', {}, 'Coluna do texto'), h('select', { class: 'inp inp-sm', onchange: (e) => { sum.labelCol = Number(e.target.value); sum.labelName = cols[sum.labelCol]; keys.clear(); drawList(); } }, cols.map((n, i) => opt(i, n, i === sum.labelCol)))])
        ]),
        h('div', { class: 'kpi-sum-bar' }, [
          h('label', { class: 'switch' }, [h('input', { type: 'checkbox', checked: !!sum.all, onchange: (e) => { sum.all = e.target.checked; drawList(); } }), 'Somar todas as linhas']),
          h('input', { class: 'inp inp-sm', placeholder: 'Filtrar linhas…', value: filter, oninput: (e) => { filter = e.target.value; drawList(); } })
        ]),
        list, total,
        h('div', { class: 'fd' }, [h('label', {}, 'Texto do indicador (pode editar)'), lblIn])
      );
      drawList();
    };
    draw();
    const m = BT.ui.modal.open({ title: '∑ Somar de uma planilha', body, footer: [
      it.sum ? h('button', { class: 'btn btn-ghost btn-sm', onclick: () => { delete it.sum; m.close(); done(); } }, 'Digitar o valor à mão') : null,
      h('button', { class: 'btn btn-ghost btn-sm', onclick: () => m.close() }, 'Cancelar'),
      h('button', { class: 'btn btn-primary btn-sm', onclick: () => {
        const s = current(); const v = sumValue(s, st);
        if (v == null) return BT.ui.toast('Marque pelo menos uma linha.', { type: 'err' });
        s.auto = autoLabel(s); it.sum = s; it.value = v; it.label = txt(label) || s.auto;
        m.close(); done();
      } }, 'Aplicar')
    ].filter(Boolean) });
  }

  BT.blocks.register('kpi', {
    label: 'Indicadores', icon: '📊', desc: 'Cards com números de destaque, digitados ou somados de uma planilha', order: 50,
    create: () => ({ title: '', items: [{ label: 'Servidores', value: '' }, { label: 'Ativos', value: '' }, { label: 'Incidentes', value: '' }] }),
    isEmpty: (b) => !(b.data.items || []).some((i) => String(i.value).trim()),
    sumValue, autoLabel, toPicks, entries, refresh, num,
    editor(block, ctx) {
      const grid = h('div', { class: 'kpi-edit' });
      let vals = [];
      const draw = () => {
        grid.innerHTML = ''; vals = [];
        block.data.items.forEach((it, i) => {
          const t = it.sum ? findTable(BT.store.state, it.sum.block) : null;
          const kv = h('input', { class: 'kv', value: it.value, placeholder: '0', readonly: !!it.sum, title: it.sum ? 'Valor somado da planilha' : '', oninput: (e) => { it.value = e.target.value; ctx.save(); } });
          if (it.sum) vals.push([it, kv]);
          grid.appendChild(h('div', { class: 'kpi-card' + (it.sum ? ' linked' : '') }, [
            h('button', { class: 'x', title: 'Remover', onclick: () => { block.data.items.splice(i, 1); ctx.save(); draw(); } }, '✕'),
            kv,
            h('input', { class: 'kl', value: it.label, placeholder: 'Rótulo', oninput: (e) => { it.label = e.target.value; ctx.save(); } }),
            h('button', { class: 'ks' + (it.sum && !t ? ' warn' : ''), title: it.sum ? (t ? `Soma da planilha "${t.block.data.title || t.section.title}". Clique para mudar.` : 'A planilha não existe mais neste book. Clique para escolher outra.') : 'Somar valores de uma planilha do book', onclick: () => picker(it, block, () => { ctx.save(); draw(); }) },
              it.sum ? (t ? '∑ ' + (t.block.data.title || t.section.title) : '⚠ planilha removida') : '∑ Somar planilha')
          ]));
        });
        grid.appendChild(h('button', { class: 'kpi-add', onclick: () => { block.data.items.push({ label: 'Novo', value: '' }); ctx.save(); draw(); } }, '＋ Indicador'));
      };
      draw();
      // planilha de origem mudou → atualiza o número no card
      const off = BT.on('store:content', BT.core.utils.debounce(() => { if (!document.body.contains(grid)) return off(); vals.forEach(([it, el]) => { if (el.value !== it.value) el.value = it.value; }); }, 300));
      return h('div', {}, [BT.blocks.titleInput(block, ctx), grid]);
    },
    /** itens com algo preenchido, já com a soma atual */
    _items(b, ctx) {
      return (b.data.items || []).map((i) => { const v = i.sum && ctx && ctx.state ? sumValue(i.sum, ctx.state) : null; return v == null ? i : Object.assign({}, i, { value: v }); }).filter((i) => String(i.value).trim() || String(i.label).trim());
    },
    render(b, ctx) {
      const items = BT.blocks.get('kpi')._items(b, ctx);
      return BT.blocks.titleHtml(b, ctx) + `<div class="bsg">${items.map((i) => `<div class="bsc_"><div class="bsv">${BT.esc(i.value || '—')}</div><div class="bsl">${BT.esc(i.label)}</div></div>`).join('')}</div>`;
    },
    word(b, ctx) {
      const items = BT.blocks.get('kpi')._items(b, ctx);
      const perRow = Math.min(4, items.length) || 1;
      let rows = '';
      for (let i = 0; i < items.length; i += perRow) {
        rows += '<tr>' + items.slice(i, i + perRow).map((it) =>
          `<td width="${Math.floor(100 / perRow)}%" style="border:1px solid #e8e6f8;border-top:2pt solid #5E3FE1;padding:10pt 6pt;text-align:center;background:#ffffff">
            <p style="margin:0;font-family:Arial;font-size:20pt;font-weight:bold;color:#5E3FE1">${BT.esc(it.value || '—')}</p>
            <p style="margin:4pt 0 0;font-family:Consolas,monospace;font-size:7pt;color:#9098b8;text-transform:uppercase;letter-spacing:1px">${BT.esc(it.label)}</p></td>`).join('') + '</tr>';
      }
      return BT.blocks.titleHtml(b, ctx) + `<table width="100%" cellspacing="6" cellpadding="0" style="border-collapse:separate;margin:6pt 0">${rows}</table>`;
    }
  });
})(window.BT);
