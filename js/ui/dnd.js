/* ═══ Helpers de arrastar-e-soltar (HTML5 DnD) ═══
   O "payload" fica em memória porque dataTransfer.getData não é legível
   durante o dragover em todos os navegadores. */
(function (BT) {
  const D = {
    payload: null, // { kind: 'new-block'|'block'|'section'|'group'|'row'|'image'|'col', ... }

    start(e, payload, ghostEl) {
      D.payload = payload;
      e.dataTransfer.effectAllowed = 'move';
      try { e.dataTransfer.setData('text/plain', payload.kind); } catch (_) {}
      if (ghostEl) try { e.dataTransfer.setDragImage(ghostEl, 20, 16); } catch (_) {}
    },
    end() { D.payload = null; D.clearLines(); document.querySelectorAll('.dragging,.drop-target,.drag-over').forEach((el) => el.classList.remove('dragging', 'drop-target', 'drag-over')); },

    /** Índice de inserção dentre os filhos (selector) de container, pela posição Y (ou X). */
    indexAt(container, selector, clientY, axis = 'y') {
      const items = [...container.querySelectorAll(':scope > ' + selector)];
      for (let i = 0; i < items.length; i++) {
        const r = items[i].getBoundingClientRect();
        const mid = axis === 'y' ? r.top + r.height / 2 : r.left + r.width / 2;
        if ((axis === 'y' ? clientY : clientY) < mid) return { index: i, ref: items[i] };
      }
      return { index: items.length, ref: null };
    },

    showLine(container, ref, cls = 'blk-drop') {
      D.clearLines();
      const line = BT.h('div', { class: cls + ' dnd-line' });
      ref ? container.insertBefore(line, ref) : container.appendChild(line);
    },
    clearLines() { document.querySelectorAll('.dnd-line').forEach((l) => l.remove()); }
  };
  // ── rolagem automática: arrastando perto da borda de cima/baixo, a tela (ou o painel com rolagem) acompanha ──
  const EDGE = 90, MAX = 22;
  const auto = { y: null, el: null, raf: 0 };
  const scroller = (t) => {
    for (let el = t && t.nodeType === 1 ? t : t && t.parentElement; el && el !== document.body; el = el.parentElement) {
      const oy = getComputedStyle(el).overflowY;
      // só painéis grandes (a tela do editor, a barra lateral): uma tabela com rolagem própria não "rouba" a rolagem
      if ((oy === 'auto' || oy === 'scroll') && el.scrollHeight > el.clientHeight + 2 && el.clientHeight > window.innerHeight * 0.45) return el;
    }
    return document.scrollingElement || document.documentElement;
  };
  function tick() {
    auto.raf = 0;
    if (auto.y == null || !auto.el) return;
    const root = auto.el === document.scrollingElement || auto.el === document.documentElement;
    const r = root ? { top: 0, bottom: window.innerHeight } : auto.el.getBoundingClientRect();
    const top = Math.max(r.top, 0), bottom = Math.min(r.bottom, window.innerHeight);
    let v = 0;
    if (auto.y < top + EDGE) v = -Math.ceil(((top + EDGE - auto.y) / EDGE) * MAX);
    else if (auto.y > bottom - EDGE) v = Math.ceil(((auto.y - (bottom - EDGE)) / EDGE) * MAX);
    if (!v) return;
    const before = auto.el.scrollTop; auto.el.scrollTop += v;
    if (auto.el.scrollTop !== before) auto.raf = requestAnimationFrame(tick);
  }
  D.autoScroll = (e) => { auto.y = e.clientY; auto.el = scroller(e.target); if (!auto.raf) auto.raf = requestAnimationFrame(tick); };
  D.stopScroll = () => { auto.y = null; if (auto.raf) cancelAnimationFrame(auto.raf); auto.raf = 0; };
  document.addEventListener('dragover', (e) => { if (D.payload) D.autoScroll(e); }, true);
  document.addEventListener('drop', () => D.stopScroll(), true);
  document.addEventListener('dragend', () => { D.stopScroll(); D.end(); });
  document.addEventListener('drop', () => setTimeout(D.clearLines, 0));
  BT.ui.dnd = D;
})(window.BT);
