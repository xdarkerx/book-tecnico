/* ============================================================
   Book Técnico — ajuste do texto ao espaço do slide
   Quando um cartão, a faixa de leitura ou o corpo do slide não comporta
   o texto, a letra diminui aos poucos (até 60%) em vez de cortar o texto.
   Também aplica o "Tamanho do texto" escolhido na visão geral
   (window.DECK_ESCALA_TEXTO, ver opcoes.js): cada texto parte do tamanho
   original (data-fs0) multiplicado pela escala e depois é ajustado ao espaço.
   Roda depois de carregar as fontes; window.DECK_FIT_DONE avisa quem
   gera o PPTX que os tamanhos já estão definitivos.
   ============================================================ */
(function () {
  const BOXES = '.info-card, .note-band, .agenda-card, .kpi-tile';
  const MIN = 0.6, PASSO = 0.06;
  const sobra = (el) => el.scrollHeight - el.clientHeight > 1 || el.scrollWidth - el.clientWidth > 1;
  const temTexto = (e) => Array.from(e.childNodes).some((n) => n.nodeType === 3 && n.textContent.trim());
  // elementos com texto próprio (o tamanho de cada um é reduzido a partir do original)
  // (títulos dos cartões e o rótulo "Leitura" ficam no tamanho padrão, para os slides continuarem iguais entre si)
  const FIXOS = '.info-card-title, .info-card-title *, .lbl, .agenda-num';
  const textos = (el) => [el, ...el.querySelectorAll('*')].filter((e) => !e.matches(FIXOS) && temTexto(e));
  function encolhe(el, f) {
    textos(el).forEach((e) => {
      if (!e.dataset.fs) e.dataset.fs = parseFloat(getComputedStyle(e).fontSize);
      const nf = Math.min(parseFloat(e.dataset.f) || 1, f); // o que já foi reduzido num cartão não volta a crescer
      e.dataset.f = nf;
      e.style.fontSize = (e.dataset.fs * nf).toFixed(1) + 'px';
    });
  }
  function caber(el) { for (let f = 1 - PASSO; sobra(el) && f >= MIN; f -= PASSO) encolhe(el, f); }

  // tamanho original de cada texto (antes de qualquer ajuste)
  // (antes, tira os tamanhos postos pelo ajuste anterior, para um texto novo ou restaurado
  //  não herdar a letra já reduzida do elemento em volta)
  function medir() {
    document.querySelectorAll('.slide [data-fs0], .slide [data-fs]').forEach((e) => {
      e.style.removeProperty('font-size'); delete e.dataset.f; delete e.dataset.fs;
      if (e.getAttribute('style') === '') e.removeAttribute('style');
    });
    document.querySelectorAll('.slide *').forEach((e) => {
      if (!e.dataset.fs0 && temTexto(e)) e.dataset.fs0 = parseFloat(getComputedStyle(e).fontSize);
    });
  }

  function aplicar(escala) {
    escala = parseFloat(escala) || 1;
    window.DECK_ESCALA_TEXTO = escala;
    medir();
    document.querySelectorAll('.slide [data-fs0]').forEach((e) => {
      const fs = e.dataset.fs0 * escala;
      e.dataset.fs = fs.toFixed(2);
      e.style.fontSize = escala === 1 ? '' : fs.toFixed(1) + 'px';
    });
    document.querySelectorAll('.slide').forEach((slide) => {
      slide.querySelectorAll(BOXES).forEach(caber);
      const body = slide.querySelector('.slide-body');
      if (body) caber(body);
    });
    window.DECK_FIT_DONE = true;
  }

  window.DECK_AJUSTE = { aplicar, reajustar: () => aplicar(window.DECK_ESCALA_TEXTO || 1) };
  const pronto = document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve();
  window.addEventListener('load', () => pronto.then(() => requestAnimationFrame(() => aplicar(window.DECK_ESCALA_TEXTO || 1))));
})();
