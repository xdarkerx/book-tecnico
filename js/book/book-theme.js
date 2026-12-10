/* ═══ CSS do book: global + por cliente (⚙️ Configurações › CSS do book) ═══
 * Global: substitui css/book/book.css (vazio = o arquivo padrão). Cliente: entra por cima do global.
 * Aplicado na página (prévia e PDF, que imprime a página) e embutido no HTML exportado e na geração automática.
 * O Word não usa: ele tem um layout próprio com estilos inline (o motor HTML do Word não entende este CSS).
 * Recarrega sozinho quando outro book é aberto (o CSS do cliente muda com o book).
 */
(function (BT) {
  const T = { global: '', client: '', cliente: '' };
  let pending = Promise.resolve();
  let loaded = false;
  const bookLink = () => document.querySelector('link[rel="stylesheet"][href*="css/book/book.css"]');
  const clientOf = () => (BT.store && BT.store.sessionId ? BT.api.keyOf(BT.store.sessionId).cliente : '') || '';

  function styleEl(id) {
    let el = document.getElementById(id);
    if (!el) { el = document.createElement('style'); el.id = id; }
    return el;
  }
  /** Coloca o CSS na página. O global fica no lugar do book.css (antes do print.css, que continua valendo na impressão);
   *  o do cliente vai no fim do <head>, por cima de tudo. */
  function apply() {
    const link = bookLink();
    const g = styleEl('bt-css-global');
    if (T.global) {
      g.textContent = T.global;
      if (!g.isConnected) { if (link) link.after(g); else document.head.appendChild(g); }
      if (link) link.disabled = true;
    } else { g.remove(); if (link) link.disabled = false; }
    const c = styleEl('bt-css-client');
    if (T.client) { c.textContent = T.client; document.head.appendChild(c); } else c.remove();
  }

  /** Busca e aplica o CSS do cliente (e o global). Sem servidor, fica o padrão. */
  function load(cliente = clientOf()) {
    pending = (async () => {
      let r = { global: '', client: '' };
      try { if (BT.api.mode === 'server') r = await BT.api.bookCss(cliente); } catch (e) { console.warn('CSS do book:', e.message); }
      Object.assign(T, { global: r.global || '', client: r.client || '', cliente }); loaded = true;
      apply();
    })();
    return pending;
  }

  /** CSS completo para embutir num arquivo (HTML exportado). "</style" não pode fechar a tag antes da hora. */
  function css() {
    const C = BT.book.CSS || {};
    const all = [C.vars, T.global || C.book, C.print, T.client].filter(Boolean).join('\n');
    return (all || BT.book.STYLES || '').replace(/<\/(style)/gi, '<\\/$1');
  }

  /** O CSS global padrão (o arquivo css/book/book.css): usado pelo botão "Redefinir". */
  async function defaultCss() {
    try { const r = await fetch('css/book/book.css', { cache: 'no-store' }); if (r.ok) return (await r.text()).replace(/\r\n/g, '\n'); } catch (e) { /* file:// */ }
    return (BT.book.CSS && BT.book.CSS.book) || '';
  }

  BT.on('store:structure', (e) => { if (e && e.reason === 'load' && (!loaded || clientOf() !== T.cliente)) load(); });

  BT.book.theme = {
    load, apply, css, defaultCss,
    /** Espera o CSS do book aberto (a geração automática exporta só depois disso). */
    ready: () => pending,
    get current() { return { global: T.global, client: T.client, cliente: T.cliente }; }
  };
})(window.BT);
