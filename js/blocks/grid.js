/* ═══ Bloco: Grade (1, 2 ou 3 colunas com blocos dentro) ═══
 *
 * Dados: { title, cols: 1|2|3, widths: [% por coluna, soma 100], cells: [[bloco…], [bloco…], …] }
 * Cada bloco de uma célula tem o mesmo formato dos blocos da seção ({id, type, include, data}).
 *
 * Quem procura blocos por id (gráfico → planilha, KPI → soma, comparativo, cópia para o mês seguinte…)
 * usa BT.blocks.deep(section.blocks), que inclui o que está dentro das grades.
 *
 * Depuração: BT.blocks.get('grid').normalize(dados) mostra como a grade fica depois de corrigida;
 * cada coluna do editor tem data-col e cada bloco filho data-bid (mesmo id salvo no book).
 */
(function (BT) {
  const h = BT.h;
  const MIN = 15; // largura mínima de uma coluna (%)
  const NOT_INSIDE = new Set(['grid', 'pagebreak']); // não entram numa célula

  /** Corrige dados antigos ou incompletos (sem quebrar o que já existe). */
  function normalize(d) {
    d.cols = [1, 2, 3].includes(+d.cols) ? +d.cols : 2;
    if (!Array.isArray(d.cells)) d.cells = [];
    // menos colunas: os blocos das colunas que saíram vão para a última que ficou
    while (d.cells.length > d.cols) { const extra = d.cells.pop() || []; (d.cells[d.cells.length - 1] || (d.cells[0] = [])).push(...extra); }
    while (d.cells.length < d.cols) d.cells.push([]);
    d.cells = d.cells.map((c) => (Array.isArray(c) ? c.filter((b) => b && b.type && !NOT_INSIDE.has(b.type)) : []));
    let w = Array.isArray(d.widths) && d.widths.length === d.cols ? d.widths.map((x) => Math.max(MIN, +x || 0)) : Array(d.cols).fill(100 / d.cols);
    const sum = w.reduce((a, b) => a + b, 0) || 1;
    d.widths = w.map((x) => Math.round((x / sum) * 1000) / 10);
    return d;
  }

  const visibleIn = (cell) => (cell || []).filter((b) => BT.blocks.visible(b));
  const children = (b) => BT.blocks.deep((b.data && b.data.cells || []).flat());

  /** Ajusta duas colunas vizinhas ao arrastar o divisor (dx em % da largura total). */
  function resize(widths, i, dx) {
    const a = widths[i], b = widths[i + 1];
    const na = Math.min(a + b - MIN, Math.max(MIN, a + dx));
    const out = widths.slice();
    out[i] = Math.round(na * 10) / 10; out[i + 1] = Math.round((a + b - na) * 10) / 10;
    return out;
  }

  // ── Editor ──────────────────────────────────────────────
  function editor(block, ctx) {
    const d = normalize(block.data);
    const root = h('div', { class: 'grid-ed-wrap' });
    const save = () => ctx.save();
    const redraw = () => { root.replaceChildren(...build()); };
    const change = () => { normalize(d); save(); redraw(); };

    function addChild(col, type, at) {
      const def = BT.blocks.get(type); if (!def) return;
      const child = { id: BT.uid('blk'), type, include: true, data: def.create() };
      const cell = d.cells[col];
      cell.splice(at == null ? cell.length : at, 0, child);
      change();
      setTimeout(() => { const el = root.querySelector(`.grid-child[data-bid="${child.id}"] input, .grid-child[data-bid="${child.id}"] .rt`); if (el) el.focus(); }, 40);
    }
    function typeMenu(e, col) {
      BT.ui.contextMenu(e.clientX, e.clientY, BT.blocks.list().filter((x) => !NOT_INSIDE.has(x.type)).map((x) => ({ label: `${x.icon}  ${x.label}`, onClick: () => addChild(col, x.type) })));
    }
    function move(col, i, toCol, toI) {
      const [b] = d.cells[col].splice(i, 1);
      d.cells[toCol].splice(Math.max(0, Math.min(toI, d.cells[toCol].length)), 0, b);
      change();
    }

    function childFrame(child, col, i) {
      const def = BT.blocks.get(child.type);
      const el = h('div', { class: 'grid-child' + (child.include === false ? ' blk-off' : ''), 'data-bid': child.id });
      if (!def) { el.textContent = 'Tipo de bloco desconhecido: ' + child.type; return el; }
      const btn = (label, title, fn, off) => h('button', { type: 'button', class: 'mini-btn', title, disabled: off || null, onclick: fn }, label);
      const n = d.cells[col].length;
      const bar = h('div', { class: 'grid-child-bar' }, [
        h('span', { class: 'blk-type' }, `${def.icon} ${def.label}`),
        h('span', { class: 'grow' }),
        BT.ui.opt.toggle(child.include !== false, 'no book', (on) => { child.include = on; el.classList.toggle('blk-off', !child.include); save(); }, { title: 'Incluir este bloco no book' }),
        btn('↑', 'Subir', () => move(col, i, col, i - 1), i === 0),
        btn('↓', 'Descer', () => move(col, i, col, i + 1), i === n - 1),
        d.cols > 1 ? btn('←', 'Para a coluna da esquerda', () => move(col, i, col - 1, Infinity), col === 0) : null,
        d.cols > 1 ? btn('→', 'Para a coluna da direita', () => move(col, i, col + 1, Infinity), col === d.cols - 1) : null,
        btn('⧉', 'Duplicar', () => { const c = BT.core.utils.clone(child); BT.blocks.deep([c]).forEach((x) => (x.id = BT.uid('blk'))); d.cells[col].splice(i + 1, 0, c); change(); }),
        btn('✕', 'Excluir da grade', () => {
          const [gone] = d.cells[col].splice(i, 1); change();
          BT.ui.toast(`Bloco "${def.label}" excluído da grade`, { action: () => { d.cells[col].splice(Math.min(i, d.cells[col].length), 0, gone); change(); } });
        })
      ]);
      let body;
      const cctx = { save, section: ctx.section, block: child, state: ctx.state, parent: block };
      try { body = def.editor(child, cctx); } catch (err) { console.error('[grid] editor do bloco filho falhou', child.type, err); body = h('div', { class: 'muted' }, 'Erro ao abrir o editor deste bloco.'); }
      el.append(bar, h('div', { class: 'grid-child-body' }, body));
      return el;
    }

    /** Aceita tipos arrastados da paleta e blocos da seção soltos dentro da coluna. */
    function bindDrop(cellEl, col) {
      const D = BT.ui.dnd;
      const ok = () => D.payload && (D.payload.kind === 'new-block' || D.payload.kind === 'block') && D.payload.id !== block.id;
      cellEl.addEventListener('dragover', (e) => { if (!ok()) return; e.preventDefault(); e.stopPropagation(); cellEl.classList.add('drag-over'); });
      cellEl.addEventListener('dragleave', (e) => { if (!cellEl.contains(e.relatedTarget)) cellEl.classList.remove('drag-over'); });
      cellEl.addEventListener('drop', (e) => {
        if (!ok()) return;
        e.preventDefault(); e.stopPropagation(); cellEl.classList.remove('drag-over');
        const p = D.payload; D.end();
        if (p.kind === 'new-block') { if (NOT_INSIDE.has(p.type)) return BT.ui.toast('Esse tipo de bloco não entra numa grade.'); return addChild(col, p.type); }
        const f = BT.store.findBlock(p.id);
        if (!f || NOT_INSIDE.has(f.block.type)) return BT.ui.toast('Esse bloco não entra numa grade.');
        // tira da seção e põe na coluna (Ctrl+Z desfaz as duas coisas juntas)
        BT.store.commit(() => { f.section.blocks.splice(f.index, 1); d.cells[col].push(f.block); normalize(d); }, 'grid-move-in');
      });
    }

    function build() {
      const cols = BT.ui.opt.choice([[1, '▭ 1 por linha'], [2, '▭▭ 2 por linha'], [3, '▭▭▭ 3 por linha']], d.cols, (v) => { d.cols = v; d.widths = null; change(); }, { label: 'Blocos por linha' });
      const row = h('div', { class: 'grid-ed', style: `grid-template-columns:${d.widths.map((w) => w + 'fr').join(' ')}` });
      d.cells.forEach((cell, col) => {
        const cellEl = h('div', { class: 'grid-cell', 'data-col': col }, [
          h('div', { class: 'grid-cell-head' }, [h('span', {}, d.cols > 1 ? `Coluna ${col + 1}` : 'Blocos'), d.cols > 1 ? h('span', { class: 'muted grid-w' }, Math.round(d.widths[col]) + '%') : null]),
          ...cell.map((child, i) => childFrame(child, col, i)),
          h('button', { type: 'button', class: 'btn btn-ghost btn-sm grid-add', onclick: (e) => typeMenu(e, col) }, '＋ Adicionar bloco aqui')
        ]);
        bindDrop(cellEl, col);
        row.appendChild(cellEl);
        if (col < d.cols - 1) row.appendChild(gutter(row, col));
      });
      // as colunas e os divisores dividem a mesma grade: coluna, divisor, coluna…
      row.style.gridTemplateColumns = d.widths.map((w) => `minmax(0,${w}fr)`).join(' 10px ');
      return [
        h('div', { class: 'grid-ed-top' }, [BT.blocks.titleInput(block, ctx, 'Título da grade (opcional)'), cols]),
        h('div', { class: 'muted grid-hint' }, d.cols > 1 ? 'Arraste a barra entre as colunas para mudar a largura (duplo clique iguala). Arraste blocos da paleta ou da seção para dentro de uma coluna.' : 'Arraste blocos da paleta ou da seção para dentro da grade.'),
        row
      ];
    }

    function gutter(row, i) {
      const g = h('div', { class: 'grid-gutter', title: 'Arraste para mudar a largura · duplo clique iguala as colunas', role: 'separator', 'aria-orientation': 'vertical', tabindex: '0' });
      g.addEventListener('dblclick', () => { d.widths = null; change(); });
      g.addEventListener('keydown', (e) => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); d.widths = resize(d.widths, i, e.key === 'ArrowLeft' ? -5 : 5); change(); } });
      g.addEventListener('pointerdown', (e) => {
        e.preventDefault(); g.setPointerCapture(e.pointerId); g.classList.add('on');
        const total = row.getBoundingClientRect().width || 1, x0 = e.clientX, w0 = d.widths.slice();
        const mv = (ev) => {
          d.widths = resize(w0, i, ((ev.clientX - x0) / total) * 100);
          row.style.gridTemplateColumns = d.widths.map((w) => `minmax(0,${w}fr)`).join(' 10px ');
          row.querySelectorAll('.grid-w').forEach((s, k) => (s.textContent = Math.round(d.widths[k]) + '%'));
        };
        const up = () => { g.removeEventListener('pointermove', mv); g.removeEventListener('pointerup', up); g.classList.remove('on'); save(); };
        g.addEventListener('pointermove', mv); g.addEventListener('pointerup', up);
      });
      return g;
    }

    redraw();
    return root;
  }

  // ── Book ────────────────────────────────────────────────
  function render(b, ctx) {
    const d = normalize(b.data);
    const cells = d.cells.map((cell) => `<div class="bgrid-cell">${visibleIn(cell).map((x) => BT.blocks.renderBook(x, ctx)).join('')}</div>`);
    return BT.blocks.titleHtml(b, ctx) + `<div class="bgrid c${d.cols}" style="grid-template-columns:${d.widths.map((w) => `minmax(0,${w}fr)`).join(' ')}">${cells.join('')}</div>`;
  }
  function word(b, ctx) {
    const d = normalize(b.data);
    const tds = d.cells.map((cell, i) => `<td width="${Math.round(d.widths[i])}%" valign="top" style="padding:0 6pt;vertical-align:top">${visibleIn(cell).map((x) => BT.blocks.renderBook(x, ctx)).join('')}</td>`);
    return BT.blocks.titleHtml(b, ctx) + `<table width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;margin:4pt 0"><tr>${tds.join('')}</tr></table>`;
  }

  BT.blocks.register('grid', {
    label: 'Grade (colunas)', icon: '▦', desc: '1, 2 ou 3 blocos por linha, com largura ajustável', order: 1000, // sempre por último nos menus de blocos
    create: () => ({ title: '', cols: 2, widths: [50, 50], cells: [[], []] }),
    isEmpty: (b) => !(b.data.cells || []).some((c) => visibleIn(c).length),
    editor, render, word, normalize, resize
  });
  BT.blocks.gridChildren = children;
})(window.BT);
