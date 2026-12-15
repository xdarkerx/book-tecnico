/* ============================================================
   Templates inventCloud — escala dinâmica do slide + auto-ocultação dos controles
   ============================================================ */
(function () {
  const BASE_W = 1600, BASE_H = 900;      // tamanho nativo do slide (styles.css)
  const PAD = 10;                          // respiro mínimo até a borda da janela

  function fit() {
    const vw = window.innerWidth, vh = window.innerHeight;
    const scale = Math.min((vw - PAD * 2) / BASE_W, (vh - PAD * 2) / BASE_H);
    document.documentElement.style.setProperty('--slide-scale', scale.toFixed(4));
  }
  window.addEventListener('resize', fit);
  window.addEventListener('orientationchange', fit);
  document.addEventListener('fullscreenchange', fit);
  fit();

  // Controles: visíveis ao interagir, discretos após 2,5 s de inatividade
  let timer;
  function wake() {
    document.body.classList.add('ui-active');
    clearTimeout(timer);
    timer = setTimeout(() => document.body.classList.remove('ui-active'), 2500);
  }
  ['mousemove', 'mousedown', 'keydown', 'touchstart', 'wheel'].forEach((ev) =>
    window.addEventListener(ev, wake, { passive: true }));
  wake();

  // F = alternar tela cheia
  document.addEventListener('keydown', (e) => {
    if (e.target && e.target.isContentEditable) return;   // editando um texto
    if (e.key === 'f' || e.key === 'F') {
      if (!document.fullscreenElement) document.documentElement.requestFullscreen?.();
      else document.exitFullscreen?.();
    }
  });
})();
