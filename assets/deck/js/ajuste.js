/* ============================================================
   Book Técnico — ajuste do texto ao espaço do slide
   Quando um cartão, a faixa de leitura ou o corpo do slide não comporta
   o texto, a letra diminui aos poucos (até 60%) em vez de cortar o texto.
   Roda depois de carregar as fontes; window.DECK_FIT_DONE avisa quem
   gera o PPTX que os tamanhos já estão definitivos.
   ============================================================ */
(function () {
  const BOXES = '.info-card, .note-band, .agenda-card, .kpi-tile';
  const MIN = 0.6, PASSO = 0.06;
  const sobra = (el) => el.scrollHeight - el.clientHeight > 1 || el.scrollWidth - el.clientWidth > 1;
  // elementos com texto próprio (o tamanho de cada um é reduzido a partir do original)
  // (títulos dos cartões e o rótulo "Leitura" ficam no tamanho padrão, para os slides continuarem iguais entre si)
  const FIXOS = '.info-card-title, .info-card-title *, .lbl, .agenda-num';
  const textos = (el) => [el, ...el.querySelectorAll('*')].filter((e) => !e.matches(FIXOS) && Array.from(e.childNodes).some((n) => n.nodeType === 3 && n.textContent.trim()));
  function encolhe(el, f) {
    textos(el).forEach((e) => {
      if (!e.dataset.fs) e.dataset.fs = parseFloat(getComputedStyle(e).fontSize);
      const nf = Math.min(parseFloat(e.dataset.f) || 1, f); // o que já foi reduzido num cartão não volta a crescer
      e.dataset.f = nf;
      e.style.fontSize = (e.dataset.fs * nf).toFixed(1) + 'px';
    });
  }
  function caber(el) { for (let f = 1 - PASSO; sobra(el) && f >= MIN; f -= PASSO) encolhe(el, f); }

  function ajustar() {
    document.querySelectorAll('.slide').forEach((slide) => {
      slide.querySelectorAll(BOXES).forEach(caber);
      const body = slide.querySelector('.slide-body');
      if (body) caber(body);
    });
    window.DECK_FIT_DONE = true;
  }
  const pronto = document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve();
  window.addEventListener('load', () => pronto.then(() => requestAnimationFrame(ajustar)));
})();
