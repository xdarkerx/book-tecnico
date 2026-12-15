/* ============================================================
   Book Técnico — opções da apresentação (na visão geral, tecla O)
     - mostrar ou ocultar "Gerado em …" no rodapé dos slides;
     - tamanho do texto (80% a 130%; o ajuste ao espaço continua valendo);
     - tamanho do arquivo exportado (PPTX e PDF);
     - editar os textos direto nos slides, com "Salvar HTML" para levar
       as alterações num arquivo novo.
   As escolhas e os textos editados ficam guardados no navegador, por
   arquivo; o "Salvar HTML" grava tudo dentro do próprio arquivo.
   ============================================================ */
(function () {
  const ID = location.pathname + ':' + document.title;
  const K_OPC = 'bt-deck-opcoes:' + ID, K_ED = 'bt-deck-edicoes:' + ID;
  const ler = (k) => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } };
  const gravar = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* modo privado */ } };
  const embutido = (nome) => { try { return JSON.parse(document.documentElement.dataset[nome] || 'null'); } catch (e) { return null; } };

  // Tamanhos do arquivo exportado: PowerPoint em polegadas, PDF em px (sempre 16:9, a proporção dos slides)
  const TAMANHOS = {
    wide: { rotulo: 'Padrão — 33,9 × 19,1 cm · 1600 × 900 px', w: 13.333, h: 7.5, px: [1600, 900] },
    compacto: { rotulo: 'Compacto — 25,4 × 14,3 cm · 1280 × 720 px', w: 10, h: 5.625, px: [1280, 720] },
    fhd: { rotulo: 'Full HD — 50,8 × 28,6 cm · 1920 × 1080 px', w: 20, h: 11.25, px: [1920, 1080] },
    uhd: { rotulo: '4K — 101,6 × 57,2 cm · 3840 × 2160 px', w: 40, h: 22.5, px: [3840, 2160] },
  };
  const ESCALAS = [0.8, 0.9, 1, 1.1, 1.2, 1.3];
  const PADRAO = { gerado: true, texto: 1, tamanho: 'wide' };
  const opc = Object.assign({}, PADRAO, embutido('opcoes') || {}, ler(K_OPC) || {});
  if (!TAMANHOS[opc.tamanho]) opc.tamanho = 'wide';
  if (!ESCALAS.includes(+opc.texto)) opc.texto = 1;

  // ---------- estilos das opções e do modo de edição ----------
  const css = document.createElement('style');
  css.id = 'deck-opcoes-css';
  css.textContent = `
.sem-gerado .foot-gerado { display: none !important; }
.deck-opcoes { max-width: 1600px; width: 100%; margin: -10px auto 0; display: flex; flex-wrap: wrap; align-items: center; gap: 10px 22px; padding: 10px 18px;
  border-radius: 14px; background: rgba(255,255,255,.04); border: 1px solid rgba(255,255,255,.10); color: #fff; font-family: 'Poppins', sans-serif; font-size: 12.5px; }
.deck-opcoes label { display: inline-flex; align-items: center; gap: 8px; cursor: pointer; white-space: nowrap; }
.deck-opcoes .rot { color: rgba(255,255,255,.6); font-weight: 600; }
.deck-opcoes select { font: inherit; font-weight: 600; color: #fff; background: rgba(255,255,255,.08); border: 1px solid rgba(255,255,255,.25); border-radius: 8px; padding: 5px 8px; cursor: pointer; }
.deck-opcoes select option { color: #171c37; }
.deck-opcoes input[type=checkbox] { width: 16px; height: 16px; accent-color: #7c5cff; cursor: pointer; }
.deck-opcoes .sep { flex: 1; }
.deck-edit-bar { position: fixed; top: 14px; left: 50%; transform: translateX(-50%); z-index: 1000; display: none; align-items: center; gap: 10px; padding: 8px 10px 8px 18px;
  border-radius: 999px; background: rgba(10,12,26,.92); border: 1px solid rgba(255,255,255,.18); color: #fff; font-family: 'Poppins', sans-serif; font-size: 12.5px;
  box-shadow: 0 10px 30px rgba(0,0,0,.35); }
.deck-edit-bar .txt { color: rgba(255,255,255,.75); margin-right: 6px; }
.deck-edit-bar, .deck-edit-bar * { white-space: nowrap; }
.deck-edit-bar .txt b { color: #fff; }
.editando .deck-edit-bar { display: flex; }
.editando .slide [contenteditable] { outline: 1px dashed rgba(94,63,225,.35); outline-offset: 2px; cursor: text; }
.editando .slide [contenteditable]:empty { display: inline-block; min-width: 60px; min-height: 1em; }
.editando .slide [contenteditable]:hover { outline-color: rgba(94,63,225,.75); }
.editando .slide [contenteditable]:focus { outline: 2px solid #5e3fe1; background: rgba(94,63,225,.06); }
@media print { .deck-edit-bar { display: none !important; } .slide [contenteditable] { outline: none !important; background: none !important; } }`;
  document.head.appendChild(css);
  const cssPrint = document.createElement('style');
  cssPrint.id = 'deck-opcoes-print';
  document.head.appendChild(cssPrint);

  // ---------- aplicar ----------
  function aplicar(mudouTexto) {
    document.body.classList.toggle('sem-gerado', !opc.gerado);
    const t = TAMANHOS[opc.tamanho];
    window.DECK_EXPORT_TAM = { w: t.w, h: t.h };
    const z = t.px[0] / 1600;
    cssPrint.textContent = z === 1 ? '' : `@media print { @page { size: ${t.px[0]}px ${t.px[1]}px; margin: 0; } .deck { zoom: ${z}; } }`;
    window.DECK_ESCALA_TEXTO = +opc.texto;
    if (mudouTexto && window.DECK_AJUSTE) window.DECK_AJUSTE.aplicar(+opc.texto);
  }
  function salvarOpcoes(mudouTexto) { gravar(K_OPC, opc); aplicar(mudouTexto); }

  // ---------- textos editáveis ----------
  // Os editáveis são os elementos com texto próprio que não estão dentro de outro com texto
  // (ex.: o parágrafo inteiro, com o rótulo em negrito dentro dele).
  const temTexto = (e) => Array.from(e.childNodes).some((n) => n.nodeType === 3 && n.textContent.trim());
  const editaveis = [];
  document.querySelectorAll('.slide').forEach((slide) => {
    slide.querySelectorAll('*').forEach((e) => {
      if (!temTexto(e) || e.matches('script, style, svg *, .slide-ic, .slide-ic *, .dot, .dot *')) return;
      for (let p = e.parentElement; p && p !== slide; p = p.parentElement) if (p.hasAttribute('data-ed-i')) return;
      e.setAttribute('data-ed-i', '');
      editaveis.push(e);
    });
  });
  editaveis.forEach((e, i) => { e.removeAttribute('data-ed-i'); if (!e.dataset.ed) e.dataset.ed = String(i); });
  // textos como vieram do Book Técnico (num HTML salvo com edições, vêm gravados no próprio arquivo)
  const original = embutido('originais') || {};
  editaveis.forEach((e) => { if (original[e.dataset.ed] == null) original[e.dataset.ed] = e.innerHTML; });
  // HTML de um editável sem os tamanhos calculados pelo ajuste (são refeitos ao abrir)
  function limpo(e) {
    const c = e.cloneNode(true);
    [c, ...c.querySelectorAll('*')].forEach((x) => {
      x.removeAttribute('contenteditable'); x.removeAttribute('spellcheck');
      if (x !== c) { delete x.dataset.fs; delete x.dataset.f; delete x.dataset.fs0; x.style && x.style.removeProperty('font-size'); if (x.getAttribute('style') === '') x.removeAttribute('style'); }
    });
    return c.innerHTML;
  }
  const edicoes = ler(K_ED) || {};
  editaveis.forEach((e) => { if (edicoes[e.dataset.ed] != null) e.innerHTML = edicoes[e.dataset.ed]; });

  let timer;
  function guardarEdicoes() {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const ed = {};
      editaveis.forEach((e) => { const h = limpo(e); if (h !== original[e.dataset.ed]) ed[e.dataset.ed] = h; });
      gravar(K_ED, Object.keys(ed).length ? ed : null);
      if (window.DECK_AJUSTE) window.DECK_AJUSTE.reajustar();
    }, 500);
  }

  const barra = document.createElement('div');
  barra.className = 'deck-edit-bar';
  barra.innerHTML = `<span class="txt"><b>✎ Modo edição</b> · clique num texto para alterar</span>
    <button type="button" class="overview-toolbar-btn" data-a="restaurar">Restaurar textos originais</button>
    <button type="button" class="overview-toolbar-btn pdf" data-a="salvar">⤓ Salvar HTML</button>
    <button type="button" class="overview-toolbar-btn primary" data-a="concluir">Concluir</button>`;
  document.body.appendChild(barra);
  barra.addEventListener('click', (ev) => {
    const a = ev.target.closest('[data-a]'); if (!a) return;
    if (a.dataset.a === 'concluir') editar(false);
    if (a.dataset.a === 'salvar') salvarHtml();
    if (a.dataset.a === 'restaurar' && confirm('Voltar todos os textos ao que veio do Book Técnico?')) {
      editaveis.forEach((e) => { e.innerHTML = original[e.dataset.ed]; });
      gravar(K_ED, null);
      if (window.DECK_AJUSTE) window.DECK_AJUSTE.reajustar();
    }
  });

  function editar(ligar) {
    document.body.classList.toggle('editando', ligar);
    editaveis.forEach((e) => {
      if (ligar) { e.setAttribute('contenteditable', 'true'); e.setAttribute('spellcheck', 'false'); }
      else { e.removeAttribute('contenteditable'); e.removeAttribute('spellcheck'); }
    });
    if (!ligar) { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); guardarEdicoes(); }
  }
  document.addEventListener('input', (ev) => { if (ev.target.closest && ev.target.closest('.slide [contenteditable]')) guardarEdicoes(); });
  document.addEventListener('keydown', (ev) => {
    if (!ev.target.closest || !ev.target.closest('.slide [contenteditable]')) return;
    if (ev.key === 'Enter') { ev.preventDefault(); document.execCommand('insertLineBreak'); }
    if (ev.key === 'Escape') { ev.preventDefault(); ev.target.blur(); }
  });
  document.addEventListener('paste', (ev) => {    // colar só o texto, sem a formatação de onde veio
    if (!ev.target.closest || !ev.target.closest('.slide [contenteditable]')) return;
    ev.preventDefault();
    document.execCommand('insertText', false, (ev.clipboardData || window.clipboardData).getData('text/plain'));
  });

  // ---------- Salvar HTML com as alterações ----------
  function salvarHtml() {
    const c = document.documentElement.cloneNode(true);
    c.dataset.opcoes = JSON.stringify(opc);
    const alterados = {};
    editaveis.forEach((e) => { const id = e.dataset.ed; if (limpo(e) !== original[id]) alterados[id] = original[id]; });
    if (Object.keys(alterados).length) c.dataset.originais = JSON.stringify(Object.assign({}, embutido('originais') || {}, alterados));
    const oc = window.DECK_OCULTOS ? window.DECK_OCULTOS() : [];
    if (oc.length) c.dataset.ocultos = JSON.stringify(oc); else delete c.dataset.ocultos;
    c.style.removeProperty('--slide-scale');
    if (c.getAttribute('style') === '') c.removeAttribute('style');
    c.querySelectorAll('#deck-opcoes-css, #deck-opcoes-print, .deck-edit-bar, .overview-toolbar, .deck-opcoes').forEach((x) => x.remove());
    const ov = c.querySelector('#overview'); if (ov) ov.classList.add('hidden');
    const grid = c.querySelector('#overviewGrid'); if (grid) grid.innerHTML = '';
    const body = c.querySelector('body');
    ['ui-active', 'editando', 'exportando-pptx', 'sem-gerado'].forEach((k) => body.classList.remove(k));
    c.querySelectorAll('[contenteditable]').forEach((x) => { x.removeAttribute('contenteditable'); x.removeAttribute('spellcheck'); });
    c.querySelectorAll('.slide').forEach((s) => s.classList.remove('active', 'is-hidden'));
    c.querySelectorAll('.slide [data-fs], .slide [data-f], .slide [style]').forEach((x) => {
      delete x.dataset.fs; delete x.dataset.f;
      if (x.dataset.fs0) x.style.removeProperty('font-size');
      if (x.getAttribute('style') === '') x.removeAttribute('style');
    });
    const html = '<!DOCTYPE html>\n' + c.outerHTML;
    const nome = (window.DECK_NOME_ARQUIVO || String)(document.title || 'apresentacao') + ' (editada).html';
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
    a.download = nome;
    document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 30000);   // remover o link na hora faz o navegador perder o nome do arquivo
  }

  // ---------- painel na visão geral (deck.js chama montar ao abrir) ----------
  let painel;
  function montar(overview, grid, fechar) {
    if (painel) return;
    painel = document.createElement('div');
    painel.className = 'deck-opcoes';
    const pct = (v) => Math.round(v * 100) + '%';
    painel.innerHTML = `
      <label title="Data em que a apresentação foi gerada, no canto do rodapé"><input type="checkbox" data-o="gerado"${opc.gerado ? ' checked' : ''}> Mostrar “Gerado em” no rodapé</label>
      <label><span class="rot">Tamanho do texto</span>
        <select data-o="texto">${ESCALAS.map((v) => `<option value="${v}"${v === +opc.texto ? ' selected' : ''}>${pct(v)}${v === 1 ? ' (padrão)' : ''}</option>`).join('')}</select></label>
      <label title="Tamanho do slide no PowerPoint e da página no PDF (a proporção continua 16:9)"><span class="rot">Tamanho do arquivo (PPTX e PDF)</span>
        <select data-o="tamanho">${Object.entries(TAMANHOS).map(([k, t]) => `<option value="${k}"${k === opc.tamanho ? ' selected' : ''}>${t.rotulo}</option>`).join('')}</select></label>
      <span class="sep"></span>
      <button type="button" class="overview-toolbar-btn" data-a="editar">✎ Editar textos</button>
      <button type="button" class="overview-toolbar-btn pdf" data-a="salvar" title="Baixa um HTML novo com os textos editados e as opções escolhidas">⤓ Salvar HTML</button>`;
    overview.insertBefore(painel, grid);
    painel.addEventListener('change', (ev) => {
      const o = ev.target.dataset.o; if (!o) return;
      if (o === 'gerado') { opc.gerado = ev.target.checked; salvarOpcoes(false); }
      if (o === 'texto') { opc.texto = parseFloat(ev.target.value); salvarOpcoes(true); }
      if (o === 'tamanho') { opc.tamanho = ev.target.value; salvarOpcoes(false); }
    });
    painel.addEventListener('click', (ev) => {
      const a = ev.target.closest('[data-a]'); if (!a) return;
      if (a.dataset.a === 'editar') { fechar(); editar(true); }
      if (a.dataset.a === 'salvar') salvarHtml();
    });
  }

  window.DECK_OPCOES = { montar, editar, salvarHtml, opcoes: opc };
  aplicar(false);
})();
