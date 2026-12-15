/* ═══ 👤 Janela do cliente: Conexões, Book automático e CSS do cliente em abas ═══
 * Cada aba é a janela que já existia (cloud-sync.js › connections, automation-ui.js › open,
 * admin-book-css.js › renderClient); aqui só a barra de abas e a troca entre elas.
 * Abre pelo botão 👤 Cliente do topo, por Importar › Conexões do cliente e pelo "🧰 Mais" da tela de clientes.
 * Os dados da capa continuam na barra lateral (Capa & Cliente), porque parte deles é de cada book.
 */
(function (BT) {
  const h = BT.h;

  /** Abas que esta pessoa pode usar (o servidor confere de novo ao salvar). */
  function tabs() {
    const server = BT.api.mode === 'server';
    return [
      server ? ['conn', '🔑 Conexões'] : null,
      server && !BT.api.local ? ['auto', '🤖 Book automático'] : null,
      server && BT.auth.isAdmin ? ['css', '🎨 CSS do cliente'] : null
    ].filter(Boolean);
  }

  const title = (client) => `👤 Cliente — ${client.nome || client.slug}`;

  /** Barra de abas para o topo de cada aba. Trocar de aba fecha esta janela e abre a outra no mesmo lugar. */
  function bar(client, active) {
    const list = tabs();
    if (list.length < 2) return null;
    const row = BT.ui.opt.choice(list, active, (v) => {
      if (v === active) return;
      const x = row.closest('.modal') && row.closest('.modal').querySelector('.modal-hd .btn-icon');
      if (x) x.click(); // fecha pelo ✕: roda o onClose de cada janela (ex.: para a consulta do book automático)
      open(client, v);
    }, { tabs: true, label: 'Cliente' });
    row.classList.add('cl-tabs');
    return row;
  }

  function open(client, tab) {
    const list = tabs();
    if (!list.length) return BT.ui.toast('As configurações do cliente exigem o servidor: rode "npm run dev".', { type: 'err', ms: 6000 });
    const t = list.some(([v]) => v === tab) ? tab : list[0][0];
    if (t === 'auto') return BT.editor.automation.open(client);
    if (t === 'css') return openCss(client);
    return BT.importer.cloud.connections(client.slug, client.nome);
  }

  function openCss(client) {
    const box = h('div');
    const m = BT.ui.modal.open({ title: title(client), size: 'md', body: [bar(client, 'css'), box],
      footer: [h('span', { class: 'spacer' }), h('button', { class: 'btn btn-ghost btn-sm', onclick: () => m.close() }, 'Fechar')] });
    BT.editor.bookCss.renderClient(box, client);
  }

  BT.editor.client = { open, bar, title };
})(window.BT);
