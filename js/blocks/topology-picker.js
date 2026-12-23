/* ═══ Topologia: janela de ícones (por categoria) e lista de redes ═══
 *
 * Carregado DEPOIS de js/blocks/topology.js (usa BT.blocks.topo: EQ, iconSvg…).
 *
 *   BT.blocks.topoPicker.open({ d, title, current, onPick, tab })
 *       d        dados do bloco (os ícones próprios ficam em d.extra.icons)
 *       current  'firewall' | 'icon:<id>' (realça o atual)
 *       onPick   (valor) → 'tipo' ou 'icon:<id>'; sem onPick a janela só gerencia "Meus ícones"
 *       color    cor escolhida ('' = padrão) · base: cor padrão, só para a prévia · onColor(cor | ''): com ela a janela oferece a cor
 *       original { svg, onPick }: mostra "Original" em todas as categorias (volta ao ícone da sincronização)
 *       tab      categoria aberta ('mine' = Meus ícones)
 *   BT.blocks.topoPicker.addIcon(d, src, nome)   guarda uma imagem (data: URL) no book → {id, name, src}
 *   BT.blocks.topoPicker.fromLink(d, url)        baixa a imagem do link (pelo servidor, ou direto se o site deixar)
 *   BT.blocks.topoPicker.checklist({...})        lista com busca, "todas / nenhuma" e contagem (redes, gateways…)
 */
(function (BT) {
  const h = BT.h;
  const T = () => BT.blocks.topo;
  const ensure = (d) => (d.extra = Object.assign({ items: [], links: [], icons: [] }, d.extra || {}));
  const ICON_OK = /^data:image\/(png|jpe?g|gif|webp|svg\+xml)[;,]/i;

  async function addIcon(d, src, name) {
    if (!ICON_OK.test(src)) { BT.ui.toast('Use uma imagem PNG, JPG, GIF, WEBP ou SVG.'); return null; }
    // ícone pequeno: até 160 px de largura (o desenho usa 40×40; o resto é margem para o PDF ficar nítido)
    if (!/^data:image\/(svg|gif)/i.test(src)) src = await BT.core.utils.compressImage(src, 160);
    if (src.length > 400000) { BT.ui.toast('Ícone grande demais (máx. ~300 KB). Use uma imagem menor.'); return null; }
    const ic = { id: BT.uid('ico'), name: String(name || 'Ícone').replace(/\.[^.]+$/, '').slice(0, 40), src };
    ensure(d).icons.push(ic);
    return ic;
  }
  async function fromLink(d, url) {
    url = String(url || '').trim(); if (!url) return null;
    try {
      const src = await BT.core.utils.imageFromUrl(url);
      const ic = await addIcon(d, src, decodeURIComponent(url.split(/[?#]/)[0].split('/').pop() || 'Ícone'));
      if (ic) BT.ui.toast('Ícone importado e guardado no book ✓', { type: 'ok' });
      return ic;
    } catch (err) {
      BT.ui.toast('Não consegui baixar a imagem: ' + (err.message || err));
      return null;
    }
  }

  /** Desenho de um tipo (ou ícone próprio) num quadrado, para botões e listas. */
  const preview = (d, value, size = 40, color = '') => {
    const svg = T().iconSvg(value, ensure(d).icons, size, color);
    return h('span', { class: 'tpk-ic', html: `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">${svg}</svg>` });
  };

  function open({ d, title = 'Escolher ícone', current = '', onPick = null, tab = '', onChange = null, color = '', base = '', onColor = null, original = null }) {
    const EQ = T().EQ;
    const cats = (BT.topoIcons ? BT.topoIcons.CATS : []).map((c) => Object.assign({}, c, { kinds: c.kinds.filter((k) => EQ[k]) }));
    // tipos que não estão em nenhuma categoria (novos em topology.js) aparecem em "Outros"
    const listed = new Set(cats.flatMap((c) => c.kinds));
    const rest = Object.keys(EQ).filter((k) => !listed.has(k));
    if (rest.length) cats.push({ id: 'other', label: '➕ Outros', kinds: rest });
    const curCat = current.startsWith('icon:') ? 'mine' : (cats.find((c) => c.kinds.includes(current)) || {}).id;
    let at = tab || curCat || (cats[0] && cats[0].id) || 'mine', q = '';
    const side = h('div', { class: 'tpk-side', role: 'tablist', 'aria-label': 'Categorias' });
    const grid = h('div', { class: 'tpk-grid' });
    const search = h('input', { class: 'inp', type: 'search', placeholder: '🔎 Buscar ícone (ex.: firewall, vpn, ec2, veeam)…', oninput: (e) => { q = e.target.value.trim().toLowerCase(); draw(); } });
    const changed = () => { onChange && onChange(); };
    const pick = (v) => { if (!onPick) return; m.close(); onPick(v); };
    const tileBtn = (value, label, extra) => h('button', { type: 'button', class: 'tpk-tile' + (value === current ? ' on' : ''), title: label, onclick: () => pick(value), disabled: onPick ? null : true }, [preview(d, value, 40, color || (/^net_/.test(value) ? base : '')), h('span', {}, label), extra || null]);
    // cor: vale na hora no desenho (a janela continua aberta para escolher o ícone também)
    const COLORS = ['#c0392b', '#e8590c', '#b86e00', '#2f9e44', '#00845f', '#0b6fa4', '#1c7ed6', '#5E3FE1', '#c23b6c', '#5f6788', '#1f2547'];
    const colors = h('div', { class: 'tpk-colors', role: 'group', 'aria-label': 'Cor do ícone' });
    const setColor = (c, typing) => { color = c; onColor(c); draw(); if (!typing) drawColors(); };
    function drawColors() {
      const cur = color.toLowerCase();
      colors.replaceChildren(h('b', {}, 'Cor'), ...COLORS.map((c) => h('button', { type: 'button', class: 'tl-c' + (c.toLowerCase() === cur ? ' on' : ''), title: 'Cor ' + c, 'aria-label': 'Cor ' + c, 'aria-pressed': String(c.toLowerCase() === cur), style: { background: c }, onclick: () => setColor(c) })),
        h('input', { type: 'color', class: 'tl-any', value: color || base || '#5E3FE1', title: 'Outra cor', 'aria-label': 'Outra cor', oninput: (e) => setColor(e.target.value, true), onchange: () => drawColors() }),
        h('button', { type: 'button', class: 'btn btn-ghost btn-xs', disabled: color ? null : true, onclick: () => setColor('') }, '↺ Cor padrão'),
        h('span', { class: 'muted' }, 'Logotipos e imagens próprias mantêm a cor deles.'));
    }
    const origTile = () => (original ? [h('button', { type: 'button', class: 'tpk-tile tpk-orig' + (!current ? ' on' : ''), title: 'Volta ao ícone e à cor que vieram da sincronização', onclick: () => { m.close(); original.onPick(); } }, [
      original.svg ? h('span', { class: 'tpk-ic', html: `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="0 0 40 40">${original.svg}</svg>` }) : h('span', { class: 'tpk-ic', style: { fontSize: '26px' } }, '↩'), h('span', {}, '↩ Original')])] : []);
    const nameOf = (k) => EQ[k][0].replace(/^\S+\s/, '');

    function mine() {
      const e = ensure(d);
      const file = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/gif,image/webp,image/svg+xml', multiple: true, style: { display: 'none' }, onchange: async (ev) => {
        let last = null;
        for (const f of ev.target.files) { if (f.size > 2 * 1024 * 1024) { BT.ui.toast(f.name + ': maior que 2 MB.'); continue; } last = (await addIcon(d, await BT.core.utils.readAsDataURL(f), f.name)) || last; }
        ev.target.value = ''; if (last) { changed(); draw(); }
      } });
      const url = h('input', { class: 'inp inp-sm', placeholder: 'https://…/icone.png', onkeydown: (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); go(); } } });
      const go = async () => { if (await fromLink(d, url.value)) { changed(); draw(); } };
      return [
        h('div', { class: 'tpk-add' }, [
          file, h('button', { type: 'button', class: 'btn btn-sec btn-sm', onclick: () => file.click() }, '📁 Enviar imagem'),
          url, h('button', { type: 'button', class: 'btn btn-ghost btn-sm', onclick: go }, '🔗 Importar do link')
        ]),
        h('div', { class: 'muted tpk-note' }, 'PNG, JPG, GIF, WEBP ou SVG. A imagem é copiada para dentro do book e desenhada em 40×40, sem distorcer. Serve para logotipos de fabricantes (Fortinet, Veeam, Oracle…).'),
        e.icons.length ? h('div', { class: 'tpk-tiles' }, e.icons.map((ic) => tileBtn('icon:' + ic.id, ic.name,
          h('span', { class: 'tpk-del', role: 'button', tabindex: '0', title: 'Apagar ícone (itens que o usam ficam com "?")', onclick: (ev) => { ev.stopPropagation(); e.icons = e.icons.filter((x) => x !== ic); changed(); draw(); } }, '✕'))))
          : h('div', { class: 'muted tpk-empty' }, 'Nenhum ícone próprio ainda.')
      ];
    }

    function draw() {
      side.innerHTML = '';
      [...cats, { id: 'mine', label: `🖼️ Meus ícones (${ensure(d).icons.length})` }].forEach((c) => side.appendChild(h('button', { type: 'button', role: 'tab', 'aria-selected': String(!q && c.id === at), class: 'tpk-cat' + (!q && c.id === at ? ' on' : ''), onclick: () => { at = c.id; q = ''; search.value = ''; draw(); } }, c.label)));
      grid.innerHTML = '';
      if (q) {
        const hits = Object.keys(EQ).filter((k) => (k + ' ' + EQ[k][0]).toLowerCase().includes(q));
        const mineHits = ensure(d).icons.filter((ic) => ic.name.toLowerCase().includes(q));
        grid.append(h('div', { class: 'tpk-hd' }, `Resultados para “${q}”`),
          hits.length || mineHits.length ? h('div', { class: 'tpk-tiles' }, [...hits.map((k) => tileBtn(k, nameOf(k))), ...mineHits.map((ic) => tileBtn('icon:' + ic.id, ic.name))])
            : h('div', { class: 'muted tpk-empty' }, 'Nada encontrado. Em “Meus ícones” dá para enviar uma imagem ou importar de um link.'));
        return;
      }
      if (at === 'mine') { grid.append(h('div', { class: 'tpk-hd' }, 'Meus ícones (guardados no book)'), ...mine()); return; }
      const c = cats.find((x) => x.id === at) || cats[0];
      grid.append(h('div', { class: 'tpk-hd' }, c.label), h('div', { class: 'tpk-tiles' }, [...origTile(), ...c.kinds.map((k) => tileBtn(k, nameOf(k)))]));
    }
    draw(); if (onColor) drawColors();
    const m = BT.ui.modal.open({
      title, size: 'lg',
      body: [h('div', { class: 'tpk' }, [search, onColor ? colors : null, h('div', { class: 'tpk-body' }, [side, grid])])],
      footer: [h('button', { class: 'btn btn-ghost btn-sm', onclick: () => m.close() }, onPick && !onColor ? 'Cancelar' : 'Fechar')]
    });
    setTimeout(() => search.focus(), 30);
    return m;
  }

  /** Lista de marcar com busca: items [{ id, label, sub, on }] · onToggle(id, ligado) · onAll(ligado) ·
   *  onMany(ids, ligado): vários de uma vez (sem ele, chama onToggle em cada) · visible(item): esconde itens da lista sem mudar a marcação.
   *  Devolve o elemento; .refresh() redesenha (ex.: quando a regra de visible muda). */
  function checklist({ title, items, onToggle, onAll, onMany, visible = () => true, where = 'no desenho', all = 'Todas', none = 'Nenhuma', placeholder = '🔎 Filtrar…', empty = 'Nada para mostrar.' }) {
    const norm = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
    const tip = (on) => (on ? `Clique para esconder ${where}` : `Clique para mostrar ${where}`);
    const box = h('div', { class: 'tchk' });
    let q = '';
    const head = h('div', { class: 'tchk-hd' });
    const list = h('div', { class: 'tchk-list' });
    const search = h('input', { class: 'inp inp-sm', type: 'search', placeholder, 'aria-label': `Filtrar: ${title}`, oninput: (e) => { q = norm(e.target.value); drawList(); } });
    function drawHead() {
      const seen = items.filter(visible), on = seen.filter((i) => i.on).length;
      head.replaceChildren(...[ // replaceChildren escreve "null": tira os vazios antes
        h('b', {}, title), h('span', { class: 'tchk-count' + (on < seen.length ? ' part' : '') }, `${on} de ${seen.length} ${where}`),
        h('span', { class: 'grow' }),
        items.length > 6 ? search : null,
        h('button', { type: 'button', class: 'btn btn-ghost btn-xs', title: 'Com um filtro digitado, vale só para as que aparecem na lista', onclick: () => setAll(true) }, all),
        h('button', { type: 'button', class: 'btn btn-ghost btn-xs', title: 'Com um filtro digitado, vale só para as que aparecem na lista', onclick: () => setAll(false) }, none)].filter(Boolean));
    }
    const match = (i) => visible(i) && (!q || norm(i.label + ' ' + (i.sub || '')).includes(q));
    function setAll(on) {
      if (q) {
        const ch = items.filter((i) => match(i) && !!i.on !== on); ch.forEach((i) => { i.on = on; });
        if (onMany) onMany(ch.map((i) => i.id), on); else ch.forEach((i) => onToggle(i.id, on));
      }
      else { items.forEach((i) => (i.on = on)); onAll(on); }
      drawHead(); drawList();
    }
    function drawList() {
      const shown = items.filter(match);
      list.replaceChildren(...(shown.length ? shown.map((i) => h('button', {
        type: 'button', class: 'tchk-it' + (i.on ? ' on' : ''), 'aria-pressed': String(!!i.on), title: `${i.label}\n${tip(i.on)}`,
        onclick: (e) => { // muda só este item: redesenhar a lista perderia o foco do teclado e a rolagem
          const el = e.currentTarget; i.on = !i.on; onToggle(i.id, i.on); drawHead();
          el.classList.toggle('on', i.on); el.setAttribute('aria-pressed', String(i.on)); el.title = `${i.label}\n${tip(i.on)}`; el.firstElementChild.textContent = i.on ? '✓' : '';
        }
      }, [h('span', { class: 'tchk-box' }, i.on ? '✓' : ''), h('span', { class: 'tchk-l' }, i.label), i.sub ? h('span', { class: 'tchk-sub' }, i.sub) : null]))
        : [h('div', { class: 'muted', style: { fontSize: '12px', padding: '6px' } }, q ? 'Nada com esse filtro.' : empty)]));
    }
    drawHead(); drawList();
    box.append(head, list);
    box.refresh = () => { drawHead(); drawList(); };
    return box;
  }

  BT.blocks.topoPicker = { open, addIcon, fromLink, preview, checklist };
})(window.BT);
