/* ═══ Diálogo de exportação: escolher seções + formato ═══ */
(function (BT) {
  const h = BT.h;
  const FORMATS = [
    ['pdf', '📄 PDF', 'Abre a impressão do navegador → "Salvar como PDF"'],
    ['word', '📝 Word (.docx)', 'Documento editável no Microsoft Word, com imagens'],
    ['html', '🌐 HTML', 'Página única com o book, para enviar ou publicar'],
    ['deck', '🎞️ Apresentação (PowerPoint)', 'Slides 16:9 com o resumo de cada seção, gráficos, topologias e imagens — você escolhe o que entra; editáveis no PowerPoint'],
    ['deck-html', '🎞️ Apresentação (HTML)', 'Os mesmos slides para apresentar no navegador (tela cheia, setas), com Gerar PDF e Gerar PPTX; você escolhe o que entra']
  ];
  const isDeck = (f) => f === 'deck' || f === 'deck-html';

  // ── Apresentação: o que entra nos slides (lembrado neste navegador; os desmarcados um a um valem só nesta exportação) ──
  const DECK_KEY = 'bt-deck-opts';
  const DECK_PARTS = [
    ['summary', '📋 Resumo de cada seção', 'Números, barras, destaques e texto'],
    ['executive', '⭐ Resumo executivo', 'Os números principais num slide'],
    ['agenda', '🗂️ Agenda', 'Lista das seções'],
    ['charts', '📊 Gráficos', 'Um slide por gráfico'],
    ['topology', '🗺️ Topologias', 'Rede e topologia livre'],
    ['images', '🖼️ Imagens', 'Prints e fotos (até 4 por slide)']
  ];
  const GROUP_ICON = { charts: '📊', topology: '🗺️', images: '🖼️' };
  const loadDeck = () => { try { return Object.assign({}, BT.exporters.deck.DEFAULTS, JSON.parse(localStorage.getItem(DECK_KEY) || '{}'), { skip: [] }); } catch (e) { return Object.assign({}, BT.exporters.deck.DEFAULTS); } };
  const saveDeck = (o) => { try { const { skip, ...keep } = o; localStorage.setItem(DECK_KEY, JSON.stringify(keep)); } catch (e) {} };

  /** Painel "Conteúdo da apresentação": tipos de slide + lista dos gráficos/topologias/imagens para marcar um a um. */
  function deckPanel(st, sel, opts) {
    const skip = new Set(opts.skip);
    const box = h('div', { class: 'dk-opts' });
    const list = h('div', { class: 'dk-list' });
    let open = false;
    const sync = () => { opts.skip = [...skip]; saveDeck(opts); };
    function draw() {
      const chips = h('div', { class: 'dk-chips' }, DECK_PARTS.map(([k, l, d]) => h('button', {
        type: 'button', class: 'dk-chip' + (opts[k] ? ' on' : ''), 'aria-pressed': String(!!opts[k]), title: d,
        onclick: () => { opts[k] = !opts[k]; sync(); draw(); }
      }, [h('span', { class: 'dk-box' }, opts[k] ? '✓' : ''), h('span', {}, [h('b', {}, l), h('small', {}, d)])])));
      const items = BT.exporters.deck.visualList(st, sel);
      const usable = items.filter((v) => opts[v.group]);
      const on = usable.filter((v) => !skip.has(v.id)).length;
      list.replaceChildren(...(!items.length ? [h('div', { class: 'muted', style: { fontSize: '12px', padding: '4px' } }, 'As seções escolhidas não têm gráficos, topologias nem imagens.')]
        : items.map((v) => {
          const off = !opts[v.group];
          return h('label', { class: 'chk dk-it' + (off ? ' off' : ''), title: off ? 'Ligue o tipo acima para escolher' : '' }, [
            h('input', { type: 'checkbox', checked: !off && !skip.has(v.id), disabled: off || null, onchange: (e) => { e.target.checked ? skip.delete(v.id) : skip.add(v.id); sync(); draw(); } }),
            h('span', {}, `${GROUP_ICON[v.group]} ${v.title}`), h('small', { class: 'muted' }, ` · ${v.where}${v.extra ? ' · ' + v.extra : ''}`)
          ]);
        })));
      box.replaceChildren(
        h('div', { class: 'lbl', style: { margin: '18px 0 6px' } }, 'Conteúdo da apresentação'), chips,
        items.length ? h('button', { type: 'button', class: 'btn btn-ghost btn-xs dk-toggle', 'aria-expanded': String(open), onclick: () => { open = !open; draw(); } },
          `${open ? '▾' : '▸'} Escolher um a um (${on} de ${usable.length} desenho${usable.length === 1 ? '' : 's'} na apresentação)`) : null,
        open && items.length ? h('div', { class: 'wz-box', style: { maxHeight: '26vh', overflow: 'auto' } }, [
          h('div', { style: { display: 'flex', gap: '6px', marginBottom: '4px' } }, [
            h('button', { type: 'button', class: 'btn btn-ghost btn-xs', onclick: () => { items.forEach((v) => skip.delete(v.id)); sync(); draw(); } }, '☑ Todos'),
            h('button', { type: 'button', class: 'btn btn-ghost btn-xs', onclick: () => { items.forEach((v) => skip.add(v.id)); sync(); draw(); } }, '☐ Nenhum')]),
          list]) : null);
    }
    draw();
    box.refresh = draw;
    return box;
  }

  function open(defaultFormat = 'pdf', preset = null) {
    const st = BT.store.state;
    const sel = new Set();
    let format = defaultFormat;
    const deckOpts = loadDeck();
    let deckBox = null;
    const selChanged = () => { if (deckBox && isDeck(format)) deckBox.refresh(); };
    const tree = h('div', { class: 'wz-cols', style: { maxHeight: '46vh' } });

    st.groups.forEach((g) => {
      const secs = g.sections.map((s) => ({ s, has: s.blocks.some((b) => BT.blocks.visible(b) && BT.blocks.isContent(b)) }));
      secs.forEach(({ s, has }) => { if (has && (preset ? preset.has(s.id) : s.include !== false && g.include !== false)) sel.add(s.id); });
      const gChk = h('input', { type: 'checkbox' });
      const items = secs.map(({ s, has }) => {
        const c = h('input', { type: 'checkbox', checked: sel.has(s.id), disabled: !has, onchange: (e) => { e.target.checked ? sel.add(s.id) : sel.delete(s.id); syncG(); selChanged(); } });
        return { c, id: s.id, el: h('label', { class: 'chk', style: { padding: '3px 0 3px 26px', opacity: has ? 1 : 0.45 } }, [c, `${s.icon} ${s.title}`, has ? '' : h('small', { class: 'muted' }, ' (vazia)')]) };
      });
      const syncG = () => { const en = items.filter((i) => !i.c.disabled); gChk.checked = en.length && en.every((i) => i.c.checked); gChk.indeterminate = !gChk.checked && en.some((i) => i.c.checked); };
      gChk.addEventListener('change', () => items.forEach((i) => {
        if (i.c.disabled) return;
        i.c.checked = gChk.checked;
        gChk.checked ? sel.add(i.id) : sel.delete(i.id);
      }) || selChanged());
      tree.appendChild(h('label', { class: 'chk', style: { fontWeight: 700, marginTop: '6px', color: 'var(--tx)' } }, [gChk, `${g.icon} ${g.title}`]));
      items.forEach((i) => tree.appendChild(i.el));
      syncG();
    });

    const fmtBox = h('div', { class: 'wz-modes fmt-grid' });
    const drawFmt = () => {
      fmtBox.innerHTML = '';
      FORMATS.forEach(([k, l, d]) => fmtBox.appendChild(h('button', { class: 'wz-mode' + (k === format ? ' on' : ''), onclick: () => { format = k; drawFmt(); } }, [h('b', {}, l), h('small', {}, d)])));
      tip.hidden = format !== 'pdf';
      if (deckBox) { deckBox.hidden = !isDeck(format); if (isDeck(format)) deckBox.refresh(); }
      tocRow.hidden = isDeck(format); // o sumário é do book; a apresentação tem a própria agenda
    };
    const tip = h('div', { class: 'wz-hint', html: '💡 Na janela de impressão: destino <b>Salvar como PDF</b>, papel <b>A4</b>, retrato, e marque <b>Gráficos de fundo</b> (Chrome) / <b>Plano de fundo</b> (Edge).' });
    const toc = h('input', { type: 'checkbox', checked: !!st.meta.mostrarSumario, onchange: (e) => { st.meta.mostrarSumario = e.target.checked; BT.store.touch(); } });
    const tocRow = h('label', { class: 'switch', style: { marginTop: '12px' } }, [toc, 'Incluir sumário após a capa']);

    const go = async () => {
      if (!sel.size) return BT.ui.toast('Selecione ao menos uma seção com conteúdo.', { type: 'err' });
      if (isDeck(format) && !DECK_PARTS.some(([k]) => deckOpts[k])) return BT.ui.toast('Marque ao menos um tipo de conteúdo da apresentação.', { type: 'err' });
      if (BT.editor.review && !(await BT.editor.review.exportAllowed())) return;
      m.close();
      try {
        if (format === 'pdf') BT.exporters.pdf(st, sel);
        else if (format === 'deck') { BT.ui.toast('Gerando a apresentação em PowerPoint…', { ms: 6000 }); const r = await BT.exporters.deckPptx(st, sel, deckOpts); BT.ui.toast(`Apresentação gerada ✓ (${r.slides} slides)`, { type: 'ok' }); }
        else if (format === 'deck-html') { const r = await BT.exporters.deckHtml(st, sel, deckOpts); BT.ui.toast(`Apresentação gerada ✓ (${r.total} slides)`, { type: 'ok' }); }
        else if (format === 'word') { BT.ui.toast('Gerando Word…'); await BT.exporters.word(st, sel); BT.ui.toast('Word gerado ✓', { type: 'ok' }); }
        else { await BT.exporters.html(st, sel); BT.ui.toast('HTML gerado ✓', { type: 'ok' }); }
      } catch (e) { console.error(e); BT.ui.toast('Falha ao exportar: ' + e.message, { type: 'err', ms: 8000 }); }
    };

    const m = BT.ui.modal.open({
      title: '⬇ Exportar book', size: 'md',
      body: [
        BT.editor.review ? BT.editor.review.exportNote(() => m.close()) : null, // comentários abertos: avisa antes de mandar ao cliente
        h('div', { class: 'lbl', style: { marginBottom: '8px' } }, 'Formato'), fmtBox, tip,
        h('div', { class: 'lbl', style: { margin: '18px 0 6px', display: 'flex', gap: '8px', alignItems: 'center' } }, ['O que exportar',
          h('button', { class: 'btn btn-ghost btn-xs', onclick: () => { tree.querySelectorAll('input[type=checkbox]:not(:disabled)').forEach((c) => { if (!c.checked) c.click(); }); } }, '☑ Tudo'),
          h('button', { class: 'btn btn-ghost btn-xs', onclick: () => { tree.querySelectorAll('input[type=checkbox]:not(:disabled)').forEach((c) => { if (c.checked) c.click(); }); } }, '☐ Nenhum')]),
        h('div', { class: 'wz-box' }, tree),
        tocRow,
        (deckBox = deckPanel(st, sel, deckOpts))
      ],
      footer: [
        h('button', { class: 'btn btn-ghost btn-sm', onclick: () => m.close() }, 'Cancelar'),
        h('span', { class: 'spacer' }),
        h('button', { class: 'btn btn-sec btn-sm', id: 'ex-preview', onclick: () => {
          if (!sel.size) return BT.ui.toast('Selecione ao menos uma seção com conteúdo.', { type: 'err' });
          m.close();
          if (isDeck(format)) return previewDeck(st, new Set(sel), deckOpts);
          BT.book.preview.format = format; BT.book.preview.open({ selection: new Set(sel) });
        } }, '👁 Pré-visualizar'),
        h('button', { class: 'btn btn-primary btn-sm', onclick: go }, 'Exportar')]
    });
    drawFmt();
  }

  /** Pré-visualizar a apresentação: abre os slides numa aba nova (a janela abre já, antes de montar, para o navegador não bloquear). */
  async function previewDeck(st, sel, opts) {
    const w = window.open('', '_blank');
    try {
      const r = await BT.exporters.deck.build(st, sel, opts);
      const url = URL.createObjectURL(new Blob([r.html], { type: 'text/html;charset=utf-8' }));
      if (w) w.location.href = url; else window.open(url, '_blank');
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (e) { if (w) w.close(); BT.ui.toast('Falha ao montar a apresentação: ' + e.message, { type: 'err', ms: 8000 }); }
  }

  BT.exporters.dialog = { open };
})(window.BT);
