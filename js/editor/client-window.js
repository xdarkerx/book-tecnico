/* ═══ 👤 Janela do cliente: Conexões, Book automático, Transferir books, CSS do cliente e Histórico de versões em abas ═══
 * Cada aba é a janela que já existia (cloud-sync.js › connections, automation-ui.js › open,
 * admin-book-css.js › renderClient); aqui só a barra de abas e a troca entre elas.
 * Abre pelo botão 👤 Cliente do topo e pelo "🧰 Mais › Configurações do cliente" da tela de clientes.
 * A aba 💬 Revisão liga a revisão (padrão: desligada), com as regras de aprovação, a lista de conferência e a situação de cada book.
 * A aba 🕘 Histórico liga o histórico de versões (padrão: desligado), com os limites e as versões de cada book.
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

  const card = (icon, t, desc, kids, cls = '') => h('section', { class: 'cw-card ' + cls }, [h('div', { class: 'cw-hd' }, [h('span', { class: 'cw-ic', 'aria-hidden': 'true' }, icon), h('div', {}, [h('b', {}, t), desc ? h('p', {}, desc) : null])]), ...[].concat(kids)].filter(Boolean));
  const pickBtn = (icon, t, desc, onclick, disabled) => h('button', { type: 'button', class: 'cw-pick', disabled: !!disabled, onclick }, [h('span', { class: 'cw-ic', 'aria-hidden': 'true' }, icon), h('span', {}, [h('b', {}, t), h('small', {}, desc)])]);

  /** ⇅ Transferir books: à esquerda o que sai (books e conexões), à direita o que entra (arquivo solto ou escolhido). */
  function openTransfer(client) {
    const T = BT.editor.transfer;
    const onDone = (t) => BT.editor.nav.show({ cliente: t.slug });
    // arquivo solto na área: o conteúdo decide para onde vai
    const take = async (file) => {
      if (!file) return;
      if (/\.zip$/i.test(file.name)) return BT.ui.toast('Para o ZIP baseline, use “ZIP para um book novo” ou “ZIP ou sessão no book aberto”, aqui ao lado.', { ms: 7000 });
      let raw; try { raw = JSON.parse(await file.text()); } catch (e) { return BT.ui.toast('Arquivo inválido (não é JSON).', { type: 'err' }); }
      m.close();
      if (BT.importer.legacy && BT.importer.legacy.isSession(raw)) return BT.importer.legacy.open(file, null, raw, { newBook: true, cliente: client.nome });
      T.importDialog(client, { raw, onDone });
    };
    const input = h('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: () => { take(input.files[0]); input.value = ''; } });
    const drop = h('button', { type: 'button', class: 'cw-drop', onclick: () => input.click() }, [h('b', {}, 'Solte aqui o arquivo de books'), h('small', {}, 'ou clique para escolher. Serve o arquivo exportado, um projeto salvo (.book.json) ou a sessão do book original.')]);
    const over = (on) => (e) => { e.preventDefault(); e.stopPropagation(); drop.classList.toggle('over', on); };
    drop.addEventListener('dragover', over(true)); drop.addEventListener('dragleave', over(false));
    drop.addEventListener('drop', (e) => { over(false)(e); take(e.dataTransfer.files[0]); });
    const out = h('div', {}, h('div', { class: 'muted' }, 'Lendo os books…')), outFoot = h('div', { class: 'cw-foot' });
    const zip = BT.importer && BT.importer.zip, here = openHere(client);
    const m = BT.ui.modal.open({ title: title(client), size: 'lg cl-win', body: [bar(client, 'transfer'),
      h('div', { class: 'cw-grid' }, [
        card('⬇', 'Levar para outro Book Técnico', 'Gera um arquivo com os books marcados, para importar do outro lado (ex.: do app no jump server para o site).', [out, outFoot], 'cw-main'),
        h('div', { class: 'cw-side' }, [
          card('⬆', 'Trazer para este cliente', 'Antes de gravar, você escolhe o que entra.', [drop, input]),
          zip ? card('📦', 'Book original e ZIP baseline', '', [
            pickBtn('＋', 'ZIP para um book novo', 'Escolha o mês e a área; o ZIP preenche o book', () => { m.close(); BT.editor.nav.newBook({ cliente: client.nome }, [], { via: 'zip' }); }),
            pickBtn('📖', 'ZIP ou sessão no book aberto', here ? 'Entra no book que está aberto agora' : isOpenBook(client) ? 'O book aberto está só para leitura: outra pessoa está editando' : 'Abra antes um book deste cliente', () => { m.close(); if (BT.store.readOnly) return BT.ui.toast('O book está só para leitura (outra pessoa está editando).', { type: 'err' }); zip.pick(); }, !here),
            pickBtn('📄', 'Baixar modelo de ZIP', 'Pastas e planilhas que o ZIP pode ter', () => zip.downloadTemplate())]) : null].filter(Boolean))])],
      footer: [h('span', { class: 'spacer' }), h('button', { class: 'btn btn-ghost btn-sm', onclick: () => m.close() }, 'Fechar')] });
    T.exportPanel(client).then((x) => {
      if (!x) { out.replaceChildren(h('div', { class: 'vh-empty' }, 'Este cliente ainda não tem books para levar.')); return; }
      out.replaceChildren(...x.body.filter(Boolean)); outFoot.append(x.prog.el, x.btn);
    }, (e) => out.replaceChildren(h('div', { class: 'err-box' }, 'Não foi possível ler os books: ' + e.message)));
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

  /** Só administrador muda as regras (com login ligado). */
  const canRule = () => BT.api.mode !== 'server' || !BT.auth.info.enabled || BT.auth.isAdmin;
  const monthOf = (b) => `${(BT.session.MONTHS || [])[Number(b.mes) - 1] || b.mes}/${b.ano}`;
  const when = (t) => (t ? new Date(t).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—');
  const kb = (n) => (n > 1048576 ? (n / 1048576).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');
  /** Abre o book (se já não for o aberto) e depois chama fn. */
  async function goBook(m, b, fn) {
    m.close();
    try { if (!BT.store || BT.store.sessionId !== b.key) await BT.editor.nav.openBook(BT.api.keyOf(b.key)); else BT.editor.nav.hide(); await fn(); }
    catch (e) { BT.ui.toast('Não foi possível abrir o book: ' + e.message, { type: 'err' }); }
  }
  const select = (opts, cur, onchange, attrs) => h('select', Object.assign({ class: 'inp', onchange: (e) => onchange(e.target.value) }, attrs || {}), opts.map(([v, l]) => h('option', { value: v, selected: String(v) === String(cur) }, l)));
  const table = (cols, rows) => h('div', { class: 'cw-tblw' }, h('table', { class: 'cw-tbl' }, [h('thead', {}, h('tr', {}, cols.map((c) => h('th', {}, c)))), h('tbody', {}, rows)]));

  /** Moldura das abas 💬 e 🕘: lê a visão geral do cliente e desenha com draw(box, dados, modal, gravar). */
  function optionTab(client, tab, draw) {
    const box = h('div', { class: 'cl-hist' }, h('div', { class: 'muted' }, 'Carregando…'));
    const m = BT.ui.modal.open({ title: title(client), size: 'lg cl-win', body: [bar(client, tab), box],
      footer: [h('span', { class: 'spacer' }), h('button', { class: 'btn btn-ghost btn-sm', onclick: () => m.close() }, 'Fechar')] });
    const load = async () => {
      try { const d = await BT.api.clientOverview(client.slug); box.replaceChildren(...draw(d, m, load).filter(Boolean)); }
      catch (e) { box.replaceChildren(h('div', { class: 'err-box' }, 'Não foi possível ler: ' + e.message)); }
    };
    load();
  }
  /** Grava uma regra (reviewCfg / versionsCfg) e avisa o book aberto. */
  async function saveRule(client, patch, msg = 'Opção salva ✓') {
    try { const o = await BT.api.saveClientOptions(client.slug, patch); BT.emit('client:options', o); BT.ui.toast(msg, { type: 'ok', ms: 2500 }); return o; }
    catch (e) { BT.ui.toast('Não foi possível salvar: ' + e.message, { type: 'err' }); return null; }
  }
  const onOff = (checked, label, desc, set, reload) => {
    const sw = h('input', { type: 'checkbox', checked, disabled: !canToggle(), onchange: async () => { sw.disabled = true; const r = await set(sw.checked); if (r) return reload(); sw.checked = !sw.checked; sw.disabled = false; } });
    return h('div', { class: 'cw-card cw-switch' }, [h('label', { class: 'cl-hist-sw' }, [sw, h('b', {}, label)]), h('p', { class: 'muted' }, desc), canToggle() ? null : h('p', { class: 'muted' }, 'Faça login para ligar ou desligar.')]);
  };

  function openReview(client) {
    optionTab(client, 'review', (d, m, reload) => {
      const o = d.options, R = o.reviewCfg, lock = !canRule();
      const top = onOff(o.review, 'Usar a revisão nos books deste cliente', o.review
        ? `Aparecem o botão 💬 Revisão no topo e o 💬 em cada bloco e seção, para um colega comentar antes do envio ao cliente.${o.reviewBy ? ` Ligada por ${o.reviewBy} em ${when(o.reviewAt)}.` : ''}`
        : 'Desligada (padrão): o botão 💬 Revisão e os 💬 dos blocos não aparecem. Comentários feitos antes continuam guardados e voltam se ligar de novo.', (on) => setReview(client, on), reload);
      if (!o.review) return [top];
      const set = (patch) => saveRule(client, { reviewCfg: patch }).then((r) => reload());
      const sel = (k, opts) => select(opts, R[k], (v) => set({ [k]: v }), { disabled: lock });
      const chk = (k, label) => { const c = BT.ui.opt.check(R[k], label, (v) => set({ [k]: v })); c.input.disabled = lock; return c; };
      const add = h('input', { class: 'inp', maxlength: 120, placeholder: 'ex.: Números conferidos com as planilhas', 'aria-label': 'Novo item de conferência', disabled: lock });
      const addItem = () => { const v = add.value.trim(); if (!v) return add.focus(); if (R.checklist.includes(v)) return BT.ui.toast('Esse item já está na lista.'); set({ checklist: [...R.checklist, v] }); };
      add.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addItem(); } });
      const SUGGEST = ['Números conferidos com as planilhas', 'Textos revisados', 'Topologia atualizada', 'Alertas e vulnerabilidades explicados', 'Capa com mês e cliente corretos'];
      const list = h('ul', { class: 'cw-list' }, R.checklist.map((x) => h('li', {}, [h('span', {}, x), h('button', { type: 'button', class: 'mini-btn', title: 'Tirar da lista', 'aria-label': 'Tirar ' + x, disabled: lock, onclick: () => set({ checklist: R.checklist.filter((y) => y !== x) }) }, '✕')])));
      const ST = BT.bookHistory.STATUS;
      const books = d.books.slice().sort((a, b) => b.ano.localeCompare(a.ano) || b.mes.localeCompare(a.mes));
      const by = (k) => books.filter((b) => b.review.status === k).length, open = books.reduce((n, b) => n + b.review.open, 0);
      return [top,
        h('div', { class: 'cw-grid even' }, [
          card('✅', 'Regras da revisão', lock ? 'Só um administrador muda as regras.' : '', [
            h('div', { class: 'cw-fields one' }, [
              BT.ui.opt.field('Quem aprova o book', sel('approve', [['any', 'Qualquer pessoa'], ['admin', 'Só administradores']])),
              BT.ui.opt.field('Quem resolve um comentário', sel('resolve', [['any', 'Qualquer pessoa'], ['author', 'Quem comentou ou um administrador']])),
              BT.ui.opt.field('Exportar um book ainda não aprovado', sel('exporting', [['warn', 'Só avisa se houver pendência'], ['confirm', 'Pede confirmação'], ['block', 'Não deixa exportar']]))]),
            h('div', { class: 'src-grid cw-checks' }, [chk('strict', 'Aprovar só com tudo resolvido e conferido'), chk('reopen', 'Editou depois de aprovado: volta para Em revisão')])]),
          card('📋', 'Lista de conferência', 'Itens para marcar em cada book antes de aprovar. Aparecem no painel 💬 Revisão.', [
            list, h('div', { class: 'cw-add' }, [add, h('button', { type: 'button', class: 'btn btn-sec btn-sm', disabled: lock, onclick: addItem }, 'Adicionar')]),
            R.checklist.length || lock ? null : h('button', { type: 'button', class: 'btn btn-ghost btn-xs', onclick: () => set({ checklist: SUGGEST }) }, 'Usar uma lista pronta (5 itens)')].filter(Boolean))]),
        card('📚', 'Situação dos books', books.length ? `${by('approved')} aprovado(s), ${by('review')} em revisão, ${by('draft')} em rascunho. ${open ? `${open} comentário(s) aberto(s).` : 'Nenhum comentário aberto.'}` : 'Este cliente ainda não tem books.', books.length ? table(['Book', 'Situação', 'Comentários', ...(R.checklist.length ? ['Conferência'] : []), 'Última atividade', ''], books.map((b) => h('tr', {}, [
          h('td', {}, [h('b', {}, monthOf(b)), ' · ' + b.area]),
          h('td', {}, h('span', { class: 'vk cw-st-' + b.review.status, title: b.review.statusBy ? 'por ' + b.review.statusBy : null }, ST[b.review.status])),
          h('td', {}, b.review.open ? `${b.review.open} de ${b.review.total} em aberto` : b.review.total ? `${b.review.total} resolvido(s)` : '—'),
          R.checklist.length ? h('td', {}, `${b.review.checks - b.review.checksLeft} de ${b.review.checks}`) : null,
          h('td', {}, when(b.review.last)),
          h('td', {}, h('button', { type: 'button', class: 'btn btn-ghost btn-xs', onclick: () => goBook(m, b, async () => { await BT.editor.review.ready(); BT.editor.review.open(); }) }, 'Abrir revisão'))]))) : [])
      ];
    });
  }

  function openHistory(client) {
    optionTab(client, 'hist', (d, m, reload) => {
      const o = d.options, V = o.versionsCfg, lock = !canRule();
      const books = d.books.filter((b) => b.versions.total).sort((a, b) => b.versions.last - a.versions.last);
      const top = onOff(o.versions, 'Guardar o histórico de versões dos books deste cliente', o.versions
        ? `Uma cópia do book é guardada sozinha antes de cada rodada de edição, e dá para salvar versões com nome em 📁 Arquivo › Salvar versão.${o.by ? ` Ligado por ${o.by} em ${when(o.at)}.` : ''}`
        : 'Desligado (padrão): nenhuma cópia nova é guardada. As versões que já existiam continuam abaixo, para comparar e recuperar.', (on) => setVersions(client, on), reload);
      const set = async (k, v) => {
        v = Number(v);
        if (k !== 'every' && v < V[k] && !(await BT.ui.modal.confirm('Guardar menos versões apaga as que passarem do novo limite, em todos os books deste cliente. Elas não voltam.', { okText: 'Guardar menos', danger: true }))) return reload();
        await saveRule(client, { versionsCfg: { [k]: v } }); reload();
      };
      const num = (k, vals, f) => select([...new Set([...vals, V[k]])].sort((a, b) => a - b).map((v) => [v, f(v)]), V[k], (v) => set(k, v), { disabled: lock });
      const opts = o.versions ? card('⚙️', 'O que guardar', lock ? 'Só um administrador muda estes limites.' : '', [h('div', { class: 'cw-fields' }, [
        BT.ui.opt.field('Cópia automática, no máximo a cada', num('every', [5, 10, 30, 60, 240], (v) => (v < 60 ? `${v} minutos` : `${v / 60} hora${v > 60 ? 's' : ''}`))),
        BT.ui.opt.field('Cópias automáticas por book', num('auto', [10, 30, 60, 100, 200], (v) => `${v} mais recentes`)),
        BT.ui.opt.field('Apagar as automáticas com mais de', num('days', [30, 90, 180, 365, 730], (v) => `${v} dias`)),
        BT.ui.opt.field('Versões com nome por book', num('named', [10, 30, 60, 100, 200], (v) => `${v} mais recentes`))])]) : null;
      return [top, opts,
        card('🧩', 'Recuperar de uma versão', books.length ? 'Abra as versões de um book para comparar, voltar tudo ou trazer só alguns itens: menus, seções, blocos ou campos da capa.' : 'Nenhuma versão guardada ainda. A primeira aparece quando um book for editado com o histórico ligado.', books.length ? table(['Book', 'Versões', 'Mais recente', 'Tamanho', ''], books.map((b) => h('tr', {}, [
          h('td', {}, [h('b', {}, monthOf(b)), ' · ' + b.area]), h('td', {}, `${b.versions.total}${b.versions.named ? ` (${b.versions.named} com nome)` : ''}`), h('td', {}, when(b.versions.last)), h('td', {}, kb(b.versions.size)),
          h('td', {}, h('button', { type: 'button', class: 'btn btn-sec btn-xs', onclick: () => goBook(m, b, () => BT.editor.versions.open()) }, 'Ver versões'))]))) : [])
      ];
    });
  }

  BT.editor.client = { open, bar, title, setVersions, setReview, canToggle };
})(window.BT);
