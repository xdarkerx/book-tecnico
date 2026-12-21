/* ═══ 👤 Janela do cliente: Conexões, Book automático, Transferir books, CSS do cliente e Histórico de versões em abas ═══
 * Cada aba é a janela que já existia (cloud-sync.js › connections, automation-ui.js › open,
 * admin-book-css.js › renderClient); aqui só a barra de abas e a troca entre elas.
 * Abre pelo botão 👤 Cliente do topo e pelo "🧰 Mais › Configurações do cliente" da tela de clientes.
 * A aba 💬 Revisão liga ou desliga a revisão (comentários) dos books do cliente (padrão: desligada).
 * A aba 🕘 Histórico liga ou desliga o histórico de versões dos books do cliente (padrão: desligado).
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
      BT.editor.transfer ? ['transfer', '⇅ Transferir books'] : null,
      server && BT.auth.isAdmin ? ['css', '🎨 CSS do cliente'] : null,
      ['review', '💬 Revisão'],
      ['hist', '🕘 Histórico'] // também sem servidor (cada navegador guarda o seu)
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
    const t = list.some(([v]) => v === tab) ? tab : list[0][0];
    if (t === 'auto') return BT.editor.automation.open(client);
    if (t === 'css') return openCss(client);
    if (t === 'transfer') return openTransfer(client);
    if (t === 'hist') return openHistory(client);
    if (t === 'review') return openReview(client);
    return BT.importer.cloud.connections(client.slug, client.nome);
  }

  /** ⇅ Transferir books: exportar os books escolhidos num arquivo ou importar um arquivo de books para este cliente. */
  function openTransfer(client) {
    const T = BT.editor.transfer;
    const m = BT.ui.modal.open({ title: title(client), size: 'lg cl-win', body: [bar(client, 'transfer'),
      h('p', { class: 'muted', style: { lineHeight: '1.55', margin: '0 0 12px' } }, 'Leve books de um lugar para outro (ex.: do app no jump server para o site): exporte os books escolhidos num arquivo e importe esse arquivo do outro lado.'),
      h('div', { class: 'cl-transfer' }, [
        h('button', { class: 'btn btn-sec', title: 'Gera um arquivo com os books escolhidos', onclick: () => { m.close(); T.exportDialog(client); } }, '⬇ Exportar books (escolher quais)…'),
        h('button', { class: 'btn btn-sec', onclick: () => { m.close(); T.importChooser(client, { onDone: (t) => BT.editor.nav.show({ cliente: t.slug }) }); } }, '⬆ Importar arquivo de books…')]),
      // book original / ZIP baseline (saíram do menu 📥 Importar): entram no book aberto deste cliente
      h('div', { class: 'cl-transfer-sub' }, [
        h('b', {}, '📦 Book original e ZIP baseline'),
        h('p', { class: 'muted', style: { lineHeight: '1.55', margin: '4px 0 10px' } }, openHere(client)
          ? 'Traga para o book aberto a sessão do book original (.json) ou um ZIP com os exports das clouds, planilhas e imagens.'
          : isOpenBook(client)
            ? 'O book aberto está só para leitura (outra pessoa está editando): não dá para trazer o ZIP ou a sessão agora. Para criar um book novo a partir deles, use "⬆ Importar arquivo de books".'
            : 'Para trazer para um book existente, abra o book deste cliente e volte aqui. Para criar um book novo a partir do ZIP ou da sessão, use "⬆ Importar arquivo de books".'),
        h('div', { class: 'cl-transfer' }, [
          openHere(client) ? h('button', { class: 'btn btn-sec', onclick: () => { m.close(); if (BT.store.readOnly) return BT.ui.toast('O book está só para leitura (outra pessoa está editando).', { type: 'err' }); BT.importer.zip.pick(); } }, '📦 ZIP ou sessão do book original (.json)…') : null,
          h('button', { class: 'btn btn-sec', title: 'Modelo com as pastas e planilhas que o ZIP pode ter', onclick: () => BT.importer.zip.downloadTemplate() }, '⬇ Baixar modelo de ZIP')].filter(Boolean))])],
      footer: [h('span', { class: 'spacer' }), h('button', { class: 'btn btn-ghost btn-sm', onclick: () => m.close() }, 'Fechar')] });
  }

  /** O book aberto agora é deste cliente? */
  const isOpenBook = (client) => !!(BT.store && BT.store.sessionId && BT.api.keyOf(BT.store.sessionId).cliente === client.slug);
  /** Dá para trazer o ZIP/sessão para o book aberto? (não quando ele está só para leitura: outra pessoa editando) */
  const openHere = (client) => isOpenBook(client) && !BT.store.readOnly && !!(BT.importer && BT.importer.zip);

  function openCss(client) {
    const box = h('div');
    const m = BT.ui.modal.open({ title: title(client), size: 'lg cl-win', body: [bar(client, 'css'), box],
      footer: [h('span', { class: 'spacer' }), h('button', { class: 'btn btn-ghost btn-sm', onclick: () => m.close() }, 'Fechar')] });
    BT.editor.bookCss.renderClient(box, client);
  }

  /** Pode ligar/desligar a revisão e o histórico do cliente? Qualquer usuário (com login ligado, qualquer um logado). */
  const canToggle = () => BT.api.mode !== 'server' || !BT.auth.info.enabled || !!BT.auth.user;

  /** Liga/desliga o histórico do cliente. Devolve as opções gravadas (ou null se não deu). */
  async function setVersions(client, on) {
    try {
      const o = await BT.api.saveClientOptions(client.slug, { versions: !!on });
      BT.ui.toast(o.versions ? `Histórico de versões ligado para ${client.nome || client.slug} ✓` : `Histórico de versões desligado para ${client.nome || client.slug}`, { type: 'ok' });
      BT.emit('client:options', o);
      return o;
    } catch (e) { BT.ui.toast('Não foi possível mudar o histórico de versões: ' + e.message, { type: 'err' }); return null; }
  }

  /** Liga/desliga a 💬 Revisão do cliente (comentários nos blocos e o botão Revisão do topo). Padrão: desligada. */
  async function setReview(client, on) {
    try {
      const o = await BT.api.saveClientOptions(client.slug, { review: !!on });
      BT.ui.toast(o.review ? `Revisão ligada para ${client.nome || client.slug} ✓` : `Revisão desligada para ${client.nome || client.slug}`, { type: 'ok' });
      BT.emit('client:options', o);
      return o;
    } catch (e) { BT.ui.toast('Não foi possível mudar a revisão: ' + e.message, { type: 'err' }); return null; }
  }

  function openReview(client) {
    const box = h('div', { class: 'cl-hist' }, h('div', { class: 'muted' }, 'Carregando…'));
    const m = BT.ui.modal.open({ title: title(client), size: 'lg cl-win', body: [bar(client, 'review'), box],
      footer: [h('span', { class: 'spacer' }), h('button', { class: 'btn btn-ghost btn-sm', onclick: () => m.close() }, 'Fechar')] });
    const draw = (o) => {
      box.innerHTML = '';
      const sw = h('input', { type: 'checkbox', checked: o.review, disabled: !canToggle(), onchange: async () => {
        sw.disabled = true;
        const r = await setReview(client, sw.checked);
        if (r) draw(r); else { sw.checked = !sw.checked; sw.disabled = false; }
      } });
      box.append(...[
        h('label', { class: 'cl-hist-sw' }, [sw, h('b', {}, ' Usar a revisão nos books deste cliente')]),
        h('p', { class: 'muted', style: { lineHeight: '1.55', margin: '8px 0 0' } }, o.review
          ? 'Ligada: aparecem o botão 💬 Revisão no topo e o 💬 em cada bloco e seção, para um colega comentar antes do envio ao cliente.'
          : 'Desligada (padrão): o botão 💬 Revisão e os 💬 dos blocos não aparecem. Comentários feitos antes continuam guardados e voltam se ligar de novo.'),
        canToggle() ? null : h('p', { class: 'muted', style: { margin: '8px 0 0' } }, 'Faça login para ligar ou desligar.'),
        o.review && o.reviewBy ? h('p', { class: 'muted', style: { fontSize: '12px', margin: '6px 0 0' } }, `Ligada por ${o.reviewBy}${o.reviewAt ? ' em ' + new Date(o.reviewAt).toLocaleString('pt-BR') : ''}.`) : null
      ].filter(Boolean));
    };
    BT.api.getClientOptions(client.slug).then(draw, (e) => { box.innerHTML = ''; box.append(h('div', { class: 'err-box' }, 'Não foi possível ler: ' + e.message)); });
  }

  function openHistory(client) {
    const box = h('div', { class: 'cl-hist' }, h('div', { class: 'muted' }, 'Carregando…'));
    const m = BT.ui.modal.open({ title: title(client), size: 'lg cl-win', body: [bar(client, 'hist'), box],
      footer: [h('span', { class: 'spacer' }), h('button', { class: 'btn btn-ghost btn-sm', onclick: () => m.close() }, 'Fechar')] });
    const draw = (o) => {
      box.innerHTML = '';
      const sw = h('input', { type: 'checkbox', checked: o.versions, disabled: !canToggle(), onchange: async () => {
        sw.disabled = true;
        const r = await setVersions(client, sw.checked);
        if (r) draw(r); else { sw.checked = !sw.checked; sw.disabled = false; }
      } });
      box.append(...[
        h('label', { class: 'cl-hist-sw' }, [sw, h('b', {}, ' Guardar o histórico de versões dos books deste cliente')]),
        h('p', { class: 'muted', style: { lineHeight: '1.55', margin: '8px 0 0' } }, o.versions
          ? 'Ligado: uma cópia do book é guardada sozinha antes de cada rodada de edição (no máximo a cada 10 minutos), e dá para salvar versões com nome em 📁 Arquivo › Salvar versão.'
          : 'Desligado (padrão): nenhuma cópia nova é guardada. Versões que já existiam continuam em 📁 Arquivo › Histórico de versões para comparar e restaurar.'),
        canToggle() ? null : h('p', { class: 'muted', style: { margin: '8px 0 0' } }, 'Faça login para ligar ou desligar.'),
        o.versions && o.by ? h('p', { class: 'muted', style: { fontSize: '12px', margin: '6px 0 0' } }, `Ligado por ${o.by}${o.at ? ' em ' + new Date(o.at).toLocaleString('pt-BR') : ''}.`) : null
      ].filter(Boolean));
    };
    BT.api.getClientOptions(client.slug).then(draw, (e) => { box.innerHTML = ''; box.append(h('div', { class: 'err-box' }, 'Não foi possível ler: ' + e.message)); });
  }

  BT.editor.client = { open, bar, title, setVersions, setReview, canToggle };
})(window.BT);
