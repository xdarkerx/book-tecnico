/* ═══ Paleta: arraste um tipo de bloco para a seção (ou clique para adicionar ao final) ═══
 * Os tipos vêm agrupados por assunto e com busca. A janela "＋ Adicionar bloco" (pick) usa os mesmos grupos.
 * Tipo novo sem grupo aqui cai em "Painéis e segurança".
 */
(function (BT) {
  const h = BT.h;
  const CATS = [
    ['Conteúdo', ['heading', 'text', 'table', 'image', 'callout']],
    ['Números e gráficos', ['kpi', 'chart', 'compare']],
    ['Redes e desenhos', ['topology', 'diagram']],
    ['Painéis e segurança', null], // backup, VMs, storage, segurança, redes, genérico…
    ['Organização da página', ['grid', 'divider', 'pagebreak']]
  ];
  // palavras que a pessoa digita e não estão no nome do bloco
  const WORDS = { table: 'excel csv tabela', kpi: 'kpi cards numeros', chart: 'grafico pizza barras linha rosca radar', image: 'print foto figura', callout: 'nota aviso alerta risco', topology: 'rede vcn vpc vnet mapa', diagram: 'desenho backup vm mapa', grid: 'colunas lado a lado', pagebreak: 'pagina pdf', divider: 'linha separador', score: 'security score seguranca', compare: 'mes anterior variacao',
    'backup-panel': 'politica protecao indicador', 'vm-panel': 'servidores maquinas indicador', 'object-storage': 'bucket s3 blob indicador', 'storage-health': 'nas san disco indicador', 'security-panel': 'vulnerabilidade cve severidade risco alerta indicador', 'network-panel': 'rede vcn vpc vnet subnet cidr network indicador', 'indicator-panel': 'dashboard kpi planilha qualquer resumo indicador' };
  const norm = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const known = new Set(CATS.flatMap(([, l]) => l || []));
  let q = '';

  /** Tipos que batem com a busca, por grupo: [[grupo, [def…]]…] (grupos vazios saem). */
  function groups(text, skip) {
    const n = norm(text), all = BT.blocks.list().filter((d) => !skip || !skip.has(d.type));
    const ok = (d) => !n || norm([d.label, d.desc, WORDS[d.type] || ''].join(' ')).includes(n);
    return CATS.map(([name, types]) => [name, (types ? types.map((t) => all.find((d) => d.type === t)).filter(Boolean) : all.filter((d) => !known.has(d.type))).filter(ok)]).filter(([, l]) => l.length);
  }

  function render() {
    const list = document.getElementById('palette-list');
    list.innerHTML = '';
    const gs = groups(q);
    gs.forEach(([name, defs]) => {
      list.appendChild(h('div', { class: 'pl-cat' }, name));
      defs.forEach((def) => {
        const it = h('button', { class: 'pl-item', draggable: 'true', title: `${def.label}: ${def.desc}\nArraste para a seção ou clique para adicionar ao final`, 'data-type': def.type }, [
          h('span', { class: 'pl-ic' }, def.icon),
          h('span', {}, [h('b', {}, def.label), h('small', {}, def.desc)])
        ]);
        it.addEventListener('dragstart', (e) => BT.ui.dnd.start(e, { kind: 'new-block', type: def.type }));
        it.addEventListener('click', () => BT.editor.canvas.addToCurrent(def.type));
        list.appendChild(it);
      });
    });
    if (!gs.length) list.appendChild(h('div', { class: 'sb-none' }, `Nenhum bloco com “${q.trim()}”.`));
  }

  /** Janela para escolher um bloco (＋ Adicionar bloco, Inserir acima/abaixo): grupos, descrição e busca. */
  function pick(onPick, { title = '＋ Adicionar bloco', skip = null } = {}) {
    const body = h('div', { class: 'bkp' });
    let m;
    const choose = (type) => { m.close(); onPick(type); };
    const draw = (text) => {
      const gs = groups(text, skip);
      body.replaceChildren(...(gs.length ? gs.map(([name, defs]) => h('section', { class: 'bkp-g' }, [h('div', { class: 'pl-cat' }, name),
        h('div', { class: 'bkp-grid' }, defs.map((d) => h('button', { type: 'button', class: 'bkp-i', 'data-type': d.type, title: d.desc, onclick: () => choose(d.type) }, [
          h('span', { class: 'pl-ic' }, d.icon), h('span', {}, [h('b', {}, d.label), h('small', {}, d.desc)])])))]))
        : [h('div', { class: 'sb-none' }, `Nenhum bloco com “${text.trim()}”.`)]));
    };
    const search = h('input', { class: 'inp', type: 'search', placeholder: '🔎 Buscar bloco (ex.: tabela, gráfico, rede)', 'aria-label': 'Buscar bloco', autocomplete: 'off', oninput: (e) => draw(e.target.value),
      onkeydown: (e) => { if (e.key !== 'Enter') return; e.preventDefault(); const f = body.querySelector('.bkp-i'); if (f) choose(f.dataset.type); } });
    draw('');
    m = BT.ui.modal.open({ title, size: 'lg', body: [search, body], footer: [
      skip ? null : h('button', { class: 'btn btn-ghost btn-sm', onclick: () => { m.close(); BT.importer.wizard.open(); } }, '☁️ Importar dados de cloud…'),
      h('span', { style: { flex: 1 } }),
      h('button', { class: 'btn btn-ghost btn-sm', onclick: () => m.close() }, 'Cancelar')].filter(Boolean) });
    return m;
  }

  function init() {
    const inp = document.getElementById('pl-search');
    if (inp) {
      inp.addEventListener('input', () => { q = inp.value; render(); });
      inp.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && q) { e.stopPropagation(); q = inp.value = ''; render(); }
        if (e.key === 'Enter') { const f = q.trim() && document.querySelector('#palette-list .pl-item'); if (f) { e.preventDefault(); f.click(); } }
      });
    }
    // recolhida só com ícones a busca some: não deixa a lista filtrada sem a pessoa ver por quê
    document.getElementById('pl-toggle').addEventListener('click', () => { if (q && inp) { q = inp.value = ''; render(); } });
    render();
  }
  BT.editor.palette = { init, render, pick, groups };
})(window.BT);
