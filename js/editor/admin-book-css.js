/* ═══ ⚙️ Administrador › CSS do book ═══
 * Global: o CSS de todos os books (começa igual a css/book/book.css; "Redefinir" volta a ele).
 * Por cliente: CSS extra que entra por cima do global só nos books daquele cliente.
 * Vale na prévia, no PDF, no HTML e no book automático. O Word tem layout próprio e não usa este CSS.
 * Servidor: server/book-css.js. Aplicação na página e nas exportações: js/book/book-theme.js.
 */
(function (BT) {
  const h = BT.h;
  const $ = (id) => document.getElementById(id);
  let tab = 'global', cliente = '', seq = 0;

  const EXAMPLE = `/* Exemplos (apague o que não usar) */
/* Capa com outra cor de fundo */
.bcov{background:#0b3d2e}
/* Faixa dos títulos de seção */
.bh1{background:#eef8f3;border-left-color:#0b8a5f}
/* Subtítulos */
.bh2{color:#0b8a5f}`;

  /** Área de texto do CSS: fonte de código e Tab insere espaços (em vez de sair do campo). */
  function editor(value, placeholder) {
    const ta = h('textarea', { class: 'inp css-edit', spellcheck: 'false', autocomplete: 'off', placeholder, 'aria-label': 'CSS' }, value);
    ta.value = value;
    ta.onkeydown = (e) => {
      if (e.key !== 'Tab' || e.shiftKey || e.ctrlKey || e.altKey) return;
      e.preventDefault();
      const s = ta.selectionStart;
      ta.setRangeText('  ', s, ta.selectionEnd, 'end');
    };
    return ta;
  }
  const status = (custom, txt) => h('div', { class: 'css-status ' + (custom ? 'on' : '') }, txt);
  const when = (t) => (t ? new Date(t).toLocaleString('pt-BR') : '');
  /** O book aberto usa o CSS que acabou de mudar: recarrega para a prévia já mostrar. */
  const refreshOpen = (slug) => { if (!slug || BT.book.theme.current.cliente === slug) BT.book.theme.load(); };

  async function render() {
    const box = $('set-book-css'); if (!box) return;
    box.innerHTML = '';
    let data, clients;
    try { [data, clients] = await Promise.all([BT.api.bookCssList(), BT.api.listClients()]); }
    catch (e) { box.appendChild(h('div', { class: 'db-result err' }, e.message)); return; }
    const O = BT.ui.opt;
    const body = h('div');
    const tabs = O.choice([['global', '🌐 Global (todos os books)'], ['client', '🏢 Por cliente']], tab, (v) => { tab = v; draw(); }, { tabs: true, label: 'CSS do book' });
    box.appendChild(h('div', { class: 'card set-card' }, [
      h('div', { class: 'subt', style: { marginTop: 0 } }, '🎨 CSS do book'),
      h('div', { class: 'set-help' }, ['Muda a aparência dos relatórios: prévia, ', h('b', {}, 'PDF'), ', ', h('b', {}, 'HTML'), ' e book automático. ',
        'O ', h('b', {}, 'Word'), ' tem um layout próprio e não usa este CSS. Só administradores veem esta tela.']),
      tabs, body
    ]));

    // cada desenho tem um número: se a pessoa trocar de aba/cliente durante a busca, o desenho antigo desiste
    function draw() { body.innerHTML = ''; const my = ++seq; return tab === 'global' ? drawGlobal(my) : drawClient(my); }

    async function drawGlobal(my) {
      const def = await BT.book.theme.defaultCss();
      if (my !== seq) return;
      const custom = !!data.global;
      const ta = editor(data.global || def, '');
      body.append(
        h('div', { class: 'set-help' }, 'Vale para todos os books. Começa igual ao arquivo padrão do app (css/book/book.css). Se algo der errado, "Redefinir" volta ao padrão.'),
        status(custom, custom ? `✏️ Personalizado${data.globalUpdatedAt ? ' · alterado em ' + when(data.globalUpdatedAt) : ''}` : '✓ Usando o padrão do app'),
        ta,
        O.saveBar(async () => {
          const css = ta.value.trim() === def.trim() ? '' : ta.value; // igual ao padrão: não guarda cópia
          await BT.api.saveBookCss('', css);
          data.global = css; data.globalUpdatedAt = Date.now();
          refreshOpen('');
          BT.ui.toast(css ? 'CSS global salvo ✓' : 'CSS global igual ao padrão ✓', { type: 'ok' });
          draw();
        }, { extra: [h('button', { type: 'button', class: 'btn btn-ghost btn-sm', onclick: async (e) => {
          if (!(await BT.ui.modal.confirm('Voltar o CSS global ao padrão do app? O CSS personalizado será apagado.', { okText: 'Redefinir', danger: true }))) return;
          await O.busy(e.target, async () => {
            await BT.api.saveBookCss('', '');
            data.global = ''; refreshOpen('');
            BT.ui.toast('CSS global redefinido para o padrão ✓', { type: 'ok' });
            draw();
          });
        } }, '↺ Redefinir para o padrão')] })
      );
    }

    async function drawClient(my) {
      const has = new Map(data.clients.map((c) => [c.cliente, c]));
      const list = clients.slice().sort((a, b) => String(a.nome).localeCompare(String(b.nome), 'pt-BR'));
      if (!list.length) { body.appendChild(h('div', { class: 'st-empty' }, 'Nenhum cliente ainda. Crie um book para o cliente e volte aqui.')); return; }
      if (!list.some((c) => c.slug === cliente)) cliente = (BT.book.theme.current.cliente && list.some((c) => c.slug === BT.book.theme.current.cliente)) ? BT.book.theme.current.cliente : list[0].slug;
      const sel = h('select', { class: 'inp inp-sm', onchange: (e) => { cliente = e.target.value; draw(); } },
        list.map((c) => h('option', { value: c.slug, selected: c.slug === cliente }, (has.has(c.slug) ? '● ' : '') + c.nome)));
      let css = '';
      try { css = (await BT.api.bookCss(cliente)).client || ''; } catch (e) { BT.ui.toast(e.message, { type: 'err' }); }
      if (my !== seq) return;
      const cur = has.get(cliente);
      const ta = editor(css, EXAMPLE);
      const nome = (list.find((c) => c.slug === cliente) || {}).nome || cliente;
      body.append(
        h('div', { class: 'set-help' }, 'Entra por cima do CSS global, só nos books deste cliente. Escreva apenas o que muda (ex.: cores da capa e dos títulos). ● = cliente com CSS próprio.'),
        O.field('Cliente', sel),
        status(!!css, css ? `✏️ CSS próprio${cur && cur.updatedAt ? ' · alterado em ' + when(cur.updatedAt) : ''}` : 'Sem CSS próprio: usa só o global'),
        ta,
        O.saveBar(async () => {
          await BT.api.saveBookCss(cliente, ta.value, nome);
          data = await BT.api.bookCssList(); refreshOpen(cliente);
          BT.ui.toast(ta.value.trim() ? `CSS de ${nome} salvo ✓` : `${nome} voltou a usar só o CSS global ✓`, { type: 'ok' });
          draw();
        }, { extra: css ? [h('button', { type: 'button', class: 'btn btn-ghost btn-sm', onclick: async (e) => {
          if (!(await BT.ui.modal.confirm(`Remover o CSS próprio de ${nome}? Os books dele passam a usar só o CSS global.`, { okText: 'Remover', danger: true }))) return;
          await O.busy(e.target, async () => {
            await BT.api.saveBookCss(cliente, '');
            data = await BT.api.bookCssList(); refreshOpen(cliente);
            BT.ui.toast(`CSS de ${nome} removido ✓`, { type: 'ok' });
            draw();
          });
        } }, '↺ Remover CSS do cliente')] : [] })
      );
    }
    draw();
  }

  /** Aba 🎨 CSS do cliente da janela do cliente (client-window.js): o mesmo editor "Por cliente", já no cliente certo. */
  async function renderClient(box, client) {
    box.innerHTML = '';
    const O = BT.ui.opt, nome = client.nome || client.slug;
    let css = '', cur = null;
    try {
      const [r, list] = await Promise.all([BT.api.bookCss(client.slug), BT.api.bookCssList()]);
      css = r.client || ''; cur = (list.clients || []).find((c) => c.cliente === client.slug);
    } catch (e) { box.appendChild(h('div', { class: 'db-result err' }, e.message)); return; }
    const ta = editor(css, EXAMPLE);
    box.append(
      h('div', { class: 'set-help' }, ['Entra por cima do CSS global, só nos books deste cliente: prévia, ', h('b', {}, 'PDF'), ', ', h('b', {}, 'HTML'), ' e book automático (o Word não usa CSS). Escreva apenas o que muda. O CSS global fica em ⚙️ Configurações › CSS do book.']),
      status(!!css, css ? `✏️ CSS próprio${cur && cur.updatedAt ? ' · alterado em ' + when(cur.updatedAt) : ''}` : 'Sem CSS próprio: usa só o global'),
      ta,
      O.saveBar(async () => {
        await BT.api.saveBookCss(client.slug, ta.value, nome);
        refreshOpen(client.slug);
        BT.ui.toast(ta.value.trim() ? `CSS de ${nome} salvo ✓` : `${nome} voltou a usar só o CSS global ✓`, { type: 'ok' });
        renderClient(box, client);
      }, { extra: css ? [h('button', { type: 'button', class: 'btn btn-ghost btn-sm', onclick: async (e) => {
        if (!(await BT.ui.modal.confirm(`Remover o CSS próprio de ${nome}? Os books dele passam a usar só o CSS global.`, { okText: 'Remover', danger: true }))) return;
        await O.busy(e.target, async () => {
          await BT.api.saveBookCss(client.slug, '');
          refreshOpen(client.slug);
          BT.ui.toast(`CSS de ${nome} removido ✓`, { type: 'ok' });
          renderClient(box, client);
        });
      } }, '↺ Remover CSS do cliente')] : [] })
    );
  }

  BT.editor.bookCss = { render, renderClient };
})(window.BT);
