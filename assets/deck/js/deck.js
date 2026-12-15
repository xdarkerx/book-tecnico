/* ============================================================
   Templates inventCloud — navegação da apresentação
   Marca d'água inventCloud (e logo do cliente, se configurado), ícones dos
   status cards, teclado, botões, visão geral com ocultar / exibir slides
   (memória no navegador, por arquivo), Gerar PDF, Gerar PPTX (deck-pptx.js), hash (#slide-N) e swipe.

   Logo do cliente: <main class="deck" id="deck" data-logo-cliente="assets/logo-cliente.svg">
   (sem o atributo, só a marca inventCloud aparece nos slides).
   ============================================================ */
(function () {
  // ---------- Marca d'água inventCloud (+ logo do cliente) nos slides de conteúdo ----------
  const deck = document.getElementById('deck');
  const logoCliente = deck && deck.dataset.logoCliente;
  if (logoCliente) deck.classList.add('com-cliente');
  document.querySelectorAll('.slide:not(.cover):not(.thanks)').forEach((slide) => {
    if (slide.querySelector('.slide-mark')) return;
    const mark = document.createElement('img');
    mark.src = window.DECK_MARK || 'assets/inventcloud-mark.png'; // Book Técnico: a marca vem embutida (data URI) no arquivo exportado
    mark.alt = '';
    mark.className = 'slide-mark';
    slide.appendChild(mark);
    if (logoCliente) {
      const cli = document.createElement('img');
      cli.src = logoCliente;
      cli.alt = '';
      cli.className = 'slide-mark-cliente';
      slide.appendChild(cli);
    }
  });

  // ---------- Ícones dos status cards ----------
  const ICONS = {
    green: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>',
    yellow: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>',
    red: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>',
  };
  document.querySelectorAll('.status-card').forEach((card) => {
    const dot = card.querySelector('.dot');
    if (!dot) return;
    if (card.classList.contains('status-green')) dot.innerHTML = ICONS.green;
    else if (card.classList.contains('status-yellow')) dot.innerHTML = ICONS.yellow;
    else if (card.classList.contains('status-red')) dot.innerHTML = ICONS.red;
  });

  // ---------- Estado ----------
  const slides = Array.from(document.querySelectorAll('.slide'));
  const prevBtn = document.getElementById('prevBtn');
  const nextBtn = document.getElementById('nextBtn');
  const curSlideEl = document.getElementById('curSlide');
  const totalSlidesEl = document.getElementById('totalSlides');
  const overviewBtn = document.getElementById('overviewBtn');
  const overview = document.getElementById('overview');
  const overviewGrid = document.getElementById('overviewGrid');
  const progressBar = document.getElementById('progressBar');

  const STORAGE_KEY = 'inventcloud-slides-ocultos:' + location.pathname + ':' + document.title;
  let hidden = new Set();
  try {
    // Book Técnico: sem escolha guardada no navegador, vale a gravada no arquivo pelo "Salvar HTML" (opcoes.js)
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || document.documentElement.dataset.ocultos || '[]');
    if (Array.isArray(saved)) hidden = new Set(saved.map(String));
  } catch (e) { hidden = new Set(); }

  let currentIndex = 0;
  window.DECK_OCULTOS = () => Array.from(hidden);

  function slideId(i) { return String(slides[i].dataset.slide || i + 1); }
  function isHidden(i) { return hidden.has(slideId(i)); }
  function visibleIndexes() { return slides.map((_, i) => i).filter((i) => !isHidden(i)); }

  function persist() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(Array.from(hidden))); } catch (e) { /* modo privado etc. */ }
  }

  function applyHiddenClasses() {
    slides.forEach((s, i) => s.classList.toggle('is-hidden', isHidden(i)));
  }

  // ---------- Contador / progresso (contam só os visíveis) ----------
  function updateCounter() {
    const vis = visibleIndexes();
    const pos = vis.indexOf(currentIndex);
    curSlideEl.textContent = pos >= 0 ? pos + 1 : '–';
    totalSlidesEl.textContent = vis.length;
    if (progressBar) progressBar.style.width = (vis.length ? ((pos + 1) / vis.length) * 100 : 0) + '%';
  }

  function showSlide(index) {
    if (index < 0) index = 0;
    if (index >= slides.length) index = slides.length - 1;
    slides.forEach((s, i) => s.classList.toggle('active', i === index));
    currentIndex = index;
    updateCounter();
    try { if (history.replaceState) history.replaceState(null, '', `#slide-${index + 1}`); } catch (e) { /* aberto num quadro (Book Técnico gerando o PPTX): sem endereço */ }
  }

  function next() {
    const vis = visibleIndexes();
    const after = vis.filter((i) => i > currentIndex);
    if (after.length) showSlide(after[0]);
  }
  function prev() {
    const vis = visibleIndexes();
    const before = vis.filter((i) => i < currentIndex);
    if (before.length) showSlide(before[before.length - 1]);
  }
  function first() { const vis = visibleIndexes(); if (vis.length) showSlide(vis[0]); }
  function last() { const vis = visibleIndexes(); if (vis.length) showSlide(vis[vis.length - 1]); }

  prevBtn.addEventListener('click', prev);
  nextBtn.addEventListener('click', next);

  document.addEventListener('keydown', (e) => {
    if (e.target && e.target.isContentEditable) return;   // editando um texto (opcoes.js): as teclas são do texto
    const overviewOpen = !overview.classList.contains('hidden');
    if (overviewOpen) {
      if (e.key === 'Escape' || e.key === 'o' || e.key === 'O') { e.preventDefault(); toggleOverview(); }
      return;
    }
    switch (e.key) {
      case 'ArrowRight': case 'ArrowDown': case ' ': case 'PageDown':
        e.preventDefault(); next(); break;
      case 'ArrowLeft': case 'ArrowUp': case 'PageUp':
        e.preventDefault(); prev(); break;
      case 'Home': e.preventDefault(); first(); break;
      case 'End': e.preventDefault(); last(); break;
      case 'Escape': case 'o': case 'O': toggleOverview(); break;
    }
  });

  // ---------- Visão geral com ocultar / exibir ----------
  const EYE_ON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
  const EYE_OFF = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.4 10.4 0 0 1 12 19c-6.5 0-10-7-10-7a17.6 17.6 0 0 1 4.06-4.94"/><path d="M9.9 5.1A10.6 10.6 0 0 1 12 5c6.5 0 10 7 10 7a17.7 17.7 0 0 1-2.16 3.19"/><line x1="2" y1="2" x2="22" y2="22"/><path d="M14.12 14.12A3 3 0 0 1 9.88 9.88"/></svg>';

  function slideTitle(i) {
    const s = slides[i];
    const el = s.querySelector('.slide-title') || s.querySelector('.cover-title') || s.querySelector('.thanks-title');
    return el ? el.textContent.trim() : `Slide ${i + 1}`;
  }

  let toolbar;
  function buildToolbar() {
    if (toolbar) return toolbar;
    toolbar = document.createElement('div');
    toolbar.className = 'overview-toolbar';
    toolbar.innerHTML = `
      <div class="overview-toolbar-left">
        <span class="overview-toolbar-title">Visão geral</span>
        <span class="overview-toolbar-count" id="overviewCount"></span>
      </div>
      <div class="overview-toolbar-right">
        <span class="overview-toolbar-hint">Clique no olho para ocultar ou exibir um slide · slides ocultos são pulados na apresentação e no PDF</span>
        <button type="button" id="overviewShowAll" class="overview-toolbar-btn">Exibir todos</button>
        <button type="button" id="overviewPdf" class="overview-toolbar-btn pdf" title="Abre a impressão do navegador — escolha “Salvar como PDF”">⤓ Gerar PDF</button>
        <button type="button" id="overviewPptx" class="overview-toolbar-btn pdf" title="Gera um PowerPoint editável com os slides visíveis">⤓ Gerar PPTX</button>
        <button type="button" id="overviewClose" class="overview-toolbar-btn primary">Fechar</button>
      </div>`;
    overview.insertBefore(toolbar, overviewGrid);
    // Book Técnico: opções (rodapé, tamanho do texto e do arquivo, editar textos) — opcoes.js
    if (window.DECK_OPCOES) window.DECK_OPCOES.montar(overview, overviewGrid, () => overview.classList.add('hidden'));
    toolbar.querySelector('#overviewShowAll').addEventListener('click', () => {
      hidden.clear(); persist(); applyHiddenClasses(); buildOverview(); updateCounter();
    });
    toolbar.querySelector('#overviewClose').addEventListener('click', () => toggleOverview());
    toolbar.querySelector('#overviewPptx').addEventListener('click', async (ev) => {
      const btn = ev.currentTarget; const rotulo = btn.textContent;
      if (!window.DECK_PPTX) { alert('Exportação PPTX indisponível: confira js/deck-pptx.js e js/vendor/pptxgen.bundle.js.'); return; }
      btn.disabled = true; btn.textContent = 'Gerando PPTX…';
      overview.classList.add('hidden');      // a exportação mede os slides na tela
      try { const n = await window.DECK_PPTX.export(); btn.textContent = `✓ ${n} slides exportados`; }
      catch (err) { console.error(err); btn.textContent = 'Erro ao gerar'; alert('Não foi possível gerar o PPTX: ' + err.message); }
      setTimeout(() => { btn.textContent = rotulo; btn.disabled = false; }, 3000);
    });
    toolbar.querySelector('#overviewPdf').addEventListener('click', () => {
      // Fecha a visão geral e abre o diálogo de impressão do navegador (Salvar como PDF).
      // O CSS de impressão gera uma página 1600x900 por slide visível; slides ocultos ficam de fora.
      overview.classList.add('hidden');
      setTimeout(() => window.print(), 150);
    });
    return toolbar;
  }

  function updateToolbarCount() {
    const el = document.getElementById('overviewCount');
    if (!el) return;
    const vis = visibleIndexes().length;
    const hid = slides.length - vis;
    el.textContent = `${vis} de ${slides.length} slides visíveis` + (hid ? ` · ${hid} oculto${hid > 1 ? 's' : ''}` : '');
  }

  function toggleHidden(i) {
    const id = slideId(i);
    if (hidden.has(id)) hidden.delete(id); else hidden.add(id);
    // nunca deixa a apresentação sem slides
    if (visibleIndexes().length === 0) { hidden.delete(id); }
    persist();
    applyHiddenClasses();
    // se o slide atual ficou oculto, avança para o próximo visível (ou o anterior)
    if (isHidden(currentIndex)) {
      const vis = visibleIndexes();
      const after = vis.filter((k) => k > currentIndex);
      showSlide(after.length ? after[0] : vis[vis.length - 1]);
    }
    updateCounter();
    buildOverview();
  }

  function buildOverview() {
    buildToolbar();
    overviewGrid.innerHTML = '';
    slides.forEach((slide, i) => {
      const hid = isHidden(i);
      const thumb = document.createElement('div');
      thumb.className = 'overview-thumb' + (i === currentIndex ? ' active' : '') + (hid ? ' is-hidden' : '');
      thumb.innerHTML = `
        <div class="overview-thumb-num">SLIDE ${String(i + 1).padStart(2, '0')}${hid ? ' · OCULTO' : ''}</div>
        <div class="overview-thumb-title">${slideTitle(i)}</div>
        <button type="button" class="overview-eye" title="${hid ? 'Exibir slide' : 'Ocultar slide'}" aria-label="${hid ? 'Exibir slide' : 'Ocultar slide'}">${hid ? EYE_OFF : EYE_ON}</button>
      `;
      thumb.addEventListener('click', () => {
        if (hid) return; // slide oculto: só o olho reage
        showSlide(i);
        overview.classList.add('hidden');
      });
      thumb.querySelector('.overview-eye').addEventListener('click', (e) => {
        e.stopPropagation();
        toggleHidden(i);
      });
      overviewGrid.appendChild(thumb);
    });
    updateToolbarCount();
  }

  function toggleOverview() {
    const isHiddenNow = overview.classList.contains('hidden');
    if (isHiddenNow) { buildOverview(); overview.classList.remove('hidden'); }
    else overview.classList.add('hidden');
  }

  overviewBtn.addEventListener('click', toggleOverview);
  overview.addEventListener('click', (e) => { if (e.target === overview) overview.classList.add('hidden'); });

  // ---------- Hash e swipe ----------
  function initFromHash() {
    applyHiddenClasses();
    const match = location.hash.match(/slide-(\d+)/);
    if (match) {
      const idx = parseInt(match[1], 10) - 1;
      if (idx >= 0 && idx < slides.length && !isHidden(idx)) { showSlide(idx); return; }
    }
    first();
  }

  let touchStartX = 0;
  document.addEventListener('touchstart', (e) => { touchStartX = e.changedTouches[0].screenX; }, { passive: true });
  document.addEventListener('touchend', (e) => {
    const dx = e.changedTouches[0].screenX - touchStartX;
    if (Math.abs(dx) > 60) { if (dx < 0) next(); else prev(); }
  }, { passive: true });

  initFromHash();
})();
