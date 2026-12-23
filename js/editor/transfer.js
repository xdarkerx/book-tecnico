/* ═══ ⇅ Transferir books (tela do cliente) ═══
 * Leva books (e, se quiser, as conexões) de um Book Técnico para outro num arquivo .json — ex.: o app desktop
 * roda no jump server (única máquina que alcança a rede do cliente), gera os books e o arquivo é importado no site.
 *   Exportar: escolhe os books (todos os anos) e as conexões; com senhas e chaves, a parte das conexões vai cifrada
 *             (AES-256-GCM, chave pela senha do arquivo com PBKDF2) — sem a senha ninguém lê.
 *   Importar: abre o arquivo e escolhe o que entra (books, conexões), igual à revisão da sincronização.
 * Formato: { format: 'book-tecnico-transfer', version: 1, exportedAt, cliente: { nome, slug },
 *            books: [{ ano, mes, area, template, state }], connections: { secrets, providers | sealed, list: [{ key, label }] } }
 */
(function (BT) {
  const h = BT.h;
  const U = () => BT.core.utils;
  const FORMAT = 'book-tecnico-transfer';
  const ITER = 210000;
  const MONTHS = () => BT.session.MONTHS;
  const P = () => BT.data.providers;
  const typeOf = (k) => String(k).split('~')[0];
  const isServer = () => BT.api.mode === 'server';
  const bookLabel = (b) => `${MONTHS()[Number(b.mes) - 1] || b.mes}/${b.ano} · ${b.area}`;
  const connLabel = (providers, k) => {
    const p = P()[typeOf(k)] || { icon: '🔌', label: typeOf(k) };
    const same = Object.keys(providers).filter((x) => typeOf(x) === typeOf(k));
    const cfg = providers[k] || {};
    return `${p.icon} ${p.label}${cfg.name ? ' · ' + cfg.name : same.length > 1 ? ' · conta ' + (same.sort().indexOf(k) + 1) : ''}`;
  };

  // ── cifra das conexões (Web Crypto: localhost, https e o app desktop) ──
  const canCrypto = () => !!(window.crypto && window.crypto.subtle);
  const toB64 = (buf) => { const b = new Uint8Array(buf); let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(s); };
  const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  async function keyFrom(pass, salt, iterations) {
    const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  async function seal(obj, pass) {
    const salt = crypto.getRandomValues(new Uint8Array(16)); const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await keyFrom(pass, salt, ITER), new TextEncoder().encode(JSON.stringify(obj)));
    return { alg: 'PBKDF2-SHA256 / AES-256-GCM', iterations: ITER, salt: toB64(salt), iv: toB64(iv), data: toB64(data) };
  }
  async function unseal(box, pass) {
    try {
      const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(box.iv) }, await keyFrom(pass, fromB64(box.salt), Number(box.iterations) || ITER), fromB64(box.data));
      return JSON.parse(new TextDecoder().decode(plain));
    } catch (e) { throw new Error('Senha do arquivo incorreta.'); }
  }

  // ── progresso (mesma barra da sincronização) ──
  function progress() {
    const fill = h('div', { class: 'sync-bar-fill' });
    const bar = h('div', { class: 'sync-bar', hidden: true }, [fill]);
    const txt = h('div', { class: 'cx-help', 'aria-live': 'polite' });
    const el = h('div', { class: 'sync-status' }, [bar, txt]);
    return { el, set(t, done, total) { txt.textContent = t; if (total) { bar.hidden = false; fill.style.width = Math.max(3, Math.round((done / total) * 100)) + '%'; } }, clear() { bar.hidden = true; txt.textContent = ''; } };
  }
  const check = (on, label, onchange, extra) => BT.ui.opt.check(on, extra ? [label, extra] : label, (_, e) => onchange(e));
  const tag = (t, cls = '') => h('span', { class: 'tr-tag ' + cls }, t);

  // ═══ Exportar ═══
  /** Conteúdo da exportação, para a janela própria e para a aba ⇅ do cliente: { body, prog, btn } (null sem books). */
  async function exportPanel(client, { onDone = () => {}, columns = false } = {}) {
    const all = (await BT.api.listBooks({ cliente: client.slug })).sort((a, b) => b.ano.localeCompare(a.ano) || b.mes.localeCompare(a.mes) || a.area.localeCompare(b.area));
    if (!all.length) return null;
    const sel = new Set(all.map((b) => b.key));
    const bookBox = h('div'); let onCount = () => {};
    const drawBooks = () => {
      bookBox.innerHTML = ''; onCount();
      [...new Set(all.map((b) => b.ano))].forEach((ano) => {
        const list = all.filter((b) => b.ano === ano);
        const allOn = list.every((b) => sel.has(b.key));
        bookBox.append(h('div', { class: 'lbl tr-year' }, [ano, h('button', { type: 'button', class: 'btn btn-ghost btn-xs', onclick: () => { list.forEach((b) => (allOn ? sel.delete(b.key) : sel.add(b.key))); drawBooks(); } }, allOn ? 'Desmarcar o ano' : 'Marcar o ano')]),
          h('div', { class: 'tr-grid' }, list.map((b) => check(sel.has(b.key), bookLabel(b), (e) => { e.target.checked ? sel.add(b.key) : sel.delete(b.key); drawBooks(); }))));
      });
    };
    drawBooks();

    // conexões (só com servidor: no navegador sem servidor não há conexões)
    let conns = { providers: {} };
    if (isServer()) { try { conns = await BT.api.getConnections(client.slug); } catch (e) { /* sem conexões */ } }
    const keys = Object.keys(conns.providers || {});
    const selC = new Set(keys);
    let secrets = false;
    const pass1 = h('input', { class: 'inp', type: 'password', autocomplete: 'new-password', placeholder: 'Senha do arquivo (mín. 8 caracteres)' });
    const pass2 = h('input', { class: 'inp', type: 'password', autocomplete: 'new-password', placeholder: 'Repita a senha' });
    const passBox = h('div', { hidden: true }, [h('div', { class: 'tr-pw' }, [pass1, pass2])]);
    const connList = h('div', { class: 'tr-grid' });
    const drawConns = () => { connList.replaceChildren(...keys.map((k) => check(selC.has(k), connLabel(conns.providers, k), (e) => { e.target.checked ? selC.add(k) : selC.delete(k); onCount(); }))); onCount(); };
    drawConns();
    const connBox = keys.length ? h('div', {}, [
      h('div', { class: 'tr-hd' }, [h('div', { class: 'lbl' }, `Conexões (${keys.length})`), h('button', { type: 'button', class: 'btn btn-ghost btn-xs', onclick: () => { const on = selC.size !== keys.length; selC.clear(); if (on) keys.forEach((k) => selC.add(k)); drawConns(); } }, 'Marcar ou desmarcar todas')]),
      connList,
      h('div', { class: 'lbl tr-conn' }, 'Senhas e chaves das conexões'),
      h('div', { class: 'cprow tr-pass', role: 'radiogroup', 'aria-label': 'Senhas das conexões', style: { marginTop: '8px' } }, [
        ...BT.ui.opt.radios([[false, 'Não levar (digita no destino)'], [true, 'Levar no arquivo, com senha', { disabled: !canCrypto() }]], secrets, (v) => { secrets = v; passBox.hidden = !v; }, 'tr-secrets')]),
      passBox,
      h('div', { class: 'cx-help', style: { marginTop: '6px' } }, canCrypto()
        ? 'Com senhas: as credenciais vão cifradas (AES-256) e só abrem com a senha do arquivo. Passe a senha por outro canal. Com login ligado, só administradores exportam as senhas.'
        : 'Para levar as senhas, abra o Book Técnico por https ou localhost (o navegador só cifra nesses endereços).')
    ]) : null;

    const prog = progress();
    const go = async () => {
      const books = all.filter((b) => sel.has(b.key));
      const connKeys = keys.filter((k) => selC.has(k));
      if (!books.length && !connKeys.length) return BT.ui.toast('Escolha ao menos um book ou uma conexão.', { type: 'err' });
      if (secrets && connKeys.length) {
        if (pass1.value.length < 8) return BT.ui.toast('A senha do arquivo precisa de pelo menos 8 caracteres.', { type: 'err' });
        if (pass1.value !== pass2.value) return BT.ui.toast('As duas senhas não conferem.', { type: 'err' });
      }
      btn.disabled = true;
      try {
        const out = { format: FORMAT, version: 1, exportedAt: new Date().toISOString(), from: BT.api.local ? 'app' : 'site', cliente: { nome: client.nome, slug: client.slug }, books: [] };
        for (let i = 0; i < books.length; i++) {
          const b = books[i];
          prog.set(`Lendo ${bookLabel(b)}… (${i + 1} de ${books.length})`, i, books.length + 1);
          const state = await BT.api.getBook(BT.api.keyOf(b.key));
          if (state) out.books.push({ ano: b.ano, mes: b.mes, area: b.area, template: b.template || state.template || '', updatedAt: b.updatedAt || null, state });
        }
        if (connKeys.length) {
          prog.set('Preparando as conexões…', books.length, books.length + 1);
          const list = connKeys.map((k) => ({ key: k, label: connLabel(conns.providers, k) }));
          if (secrets) {
            const full = await BT.api.exportConnections(client.slug);
            const providers = Object.fromEntries(connKeys.filter((k) => full.providers && full.providers[k]).map((k) => [k, full.providers[k]]));
            out.connections = { secrets: true, list, sealed: await seal({ providers }, pass1.value) };
          } else {
            out.connections = { secrets: false, list, providers: Object.fromEntries(connKeys.map((k) => [k, conns.providers[k]])) };
          }
        }
        const day = new Date().toISOString().slice(0, 10);
        U().download(JSON.stringify(out), `transferencia-books-${client.slug}-${day}.json`, 'application/json');
        onDone();
        btn.disabled = false; prog.clear();
        BT.ui.toast(`Arquivo gerado: ${out.books.length} book(s)${connKeys.length ? ` e ${connKeys.length} conexão(ões)${secrets ? ' com senhas' : ''}` : ''} ✓`, { type: 'ok', ms: 6000 });
      } catch (e) {
        btn.disabled = false; prog.clear();
        BT.ui.toast('Não foi possível exportar: ' + e.message, { type: 'err', ms: 10000 });
      }
    };
    const btn = h('button', { class: 'btn btn-primary btn-sm', onclick: go }, '⬇ Gerar arquivo');
    const count = () => {
      const p = [sel.size ? `${sel.size} book${sel.size > 1 ? 's' : ''}` : '', selC.size ? `${selC.size} ${selC.size > 1 ? 'conexões' : 'conexão'}` : ''].filter(Boolean);
      btn.textContent = p.length ? `⬇ Exportar ${p.join(' e ')}` : '⬇ Exportar'; btn.disabled = !p.length;
    };
    onCount = count; count();
    const books = h('div', {}, [h('div', { class: 'tr-hd' }, [h('div', { class: 'lbl' }, `Books (${all.length})`), h('button', { type: 'button', class: 'btn btn-ghost btn-xs', onclick: () => { const on = sel.size !== all.length; sel.clear(); if (on) all.forEach((b) => sel.add(b.key)); drawBooks(); } }, 'Marcar ou desmarcar todos')]), bookBox]);
    return { body: columns && connBox ? [h('div', { class: 'tr-cols' }, [h('section', { class: 'cw-card' }, books), h('section', { class: 'cw-card' }, connBox)])] : [books, connBox], prog, btn };
  }
  /** Janela só de exportar: books de um lado, conexões do outro. onBack volta para a aba Transferir (também depois de gerar o arquivo). */
  async function exportDialog(client, { onBack = null } = {}) {
    let m;
    const back = () => { m.close(); if (onBack) onBack(); };
    const x = await exportPanel(client, { onDone: back, columns: true });
    if (!x) { BT.ui.toast('Este cliente ainda não tem books para exportar.', { type: 'err' }); return null; }
    m = BT.ui.modal.open({
      title: `⬇ Exportar books — ${client.nome || client.slug}`, size: 'lg cl-win',
      body: [h('p', { class: 'tr-intro' }, 'Marque o que vai no arquivo. Para abrir em outro Book Técnico, use Transferir books › Importar.'), ...x.body.filter(Boolean)],
      footer: [h('button', { class: 'btn btn-ghost btn-sm', onclick: back }, onBack ? '← Voltar' : 'Cancelar'), h('div', { class: 'tr-prog' }, x.prog.el), x.btn]
    });
    return m;
  }

  // ═══ Importar ═══
  const pickFile = () => new Promise((resolve) => {
    const inp = h('input', { type: 'file', accept: '.json,application/json', style: { display: 'none' }, onchange: () => { resolve(inp.files[0] || null); inp.remove(); } });
    document.body.appendChild(inp); inp.click();
  });
  /** Projeto salvo no editor (Arquivo › Salvar projeto, .book.json) → mesmo formato da transferência, com 1 book. */
  const isProject = (raw) => !!(raw && raw.format !== FORMAT && raw.groups && raw.meta && typeof raw.meta === 'object');
  function fromProject(raw) {
    const st = BT.store && BT.store.migrate ? BT.store.migrate(JSON.parse(JSON.stringify(raw))) : JSON.parse(JSON.stringify(raw));
    delete st.app; delete st.savedAt;
    const m = st.meta || {}; const now = new Date();
    const ano = /^\d{4}$/.test(String(m.ano)) ? String(m.ano) : String(now.getFullYear());
    const mes = /^\d{1,2}$/.test(String(m.mes)) ? String(m.mes).padStart(2, '0') : String(now.getMonth() + 1).padStart(2, '0');
    const nome = String(m.cliente || '').trim();
    return { format: FORMAT, version: 1, exportedAt: raw.savedAt || null, project: true, cliente: nome ? { nome, slug: BT.api && BT.api.slug ? BT.api.slug(nome) : nome.toLowerCase() } : null,
      books: [{ ano, mes, area: String(m.area || '').trim() || 'InfraCloud', template: st.template, state: st }] };
  }
  function validate(f) {
    if (isProject(f)) f = fromProject(f);
    if (!f || f.format !== FORMAT) throw new Error('Este arquivo não é um book do Book Técnico ("⇅ Transferir › Exportar books" ou "Arquivo › Salvar projeto") nem uma sessão do book original (sessao-<cliente>.json).');
    if (Number(f.version) > 1) throw new Error('Arquivo de uma versão mais nova do Book Técnico: atualize este antes de importar.');
    f.books = (Array.isArray(f.books) ? f.books : []).filter((b) => b && b.state && typeof b.state === 'object' && /^\d{4}$/.test(String(b.ano)) && /^\d{1,2}$/.test(String(b.mes)) && String(b.area || '').trim());
    f.cliente = f.cliente && f.cliente.nome ? f.cliente : { nome: 'Cliente importado', slug: 'cliente-importado' };
    return f;
  }

  /** "⬆ Importar arquivo de books": escolhe o tipo de arquivo e segue para a importação daquele tipo. */
  // opts.book: { meta, base, template } quando vem do "＋ Novo book" (o ZIP e a sessão viram esse book, com o mês e a área escolhidos)
  function importChooser(client, opts = {}) {
    const go = (kind) => {
      m.close();
      if (kind === 'zip' || (kind === 'legacy' && opts.book)) {
        // ZIP baseline (e a sessão, vinda do Novo book): precisam do mês/área do book; sem eles, abre o Novo book para escolher
        if (opts.book) return BT.importer.zip.pick(opts.book);
        return BT.editor.nav.newBook(client ? { cliente: client.nome } : {}, [], { via: 'zip' });
      }
      importDialog(client, Object.assign({}, opts, { kind }));
    };
    const card = (kind, icon, title, desc) => h('button', { type: 'button', class: 'tpl', onclick: () => go(kind) }, [h('span', { class: 'tpl-ic' }, icon), h('b', {}, title), h('small', {}, desc)]);
    const m = BT.ui.modal.open({
      title: '⬆ Importar arquivo de books' + (client ? ' — ' + client.nome : ''), size: 'md',
      body: [
        h('div', { class: 'cx-help', style: { marginBottom: '12px' } }, 'De onde vem o arquivo?'),
        h('div', { class: 'tpl-grid' }, [
          card('transfer', '⇅', 'Book Técnico (este app)', 'Arquivo de "⇅ Transferir › Exportar books" ou projeto salvo em "Arquivo › Salvar projeto" (.book.json) — escolha o que entra'),
          card('legacy', '📄', 'Book original (GERAR-BOOK)', 'Sessão salva pelo book original (sessao-<cliente>.json) — cria o book com revisão do que entra e do que falta'),
          card('zip', '📦', 'ZIP baseline', 'ZIP com exports das clouds, planilhas e imagens (modelo do Book Técnico)' + (opts.book ? ' — entra no book que está sendo criado' : ' — escolha o mês e a área do book em seguida'))
        ])
      ],
      footer: [h('button', { class: 'btn btn-ghost btn-sm', onclick: () => m.close() }, 'Cancelar')]
    });
  }

  /** client: cliente da tela (os books entram nele) ou null (tela de clientes: entram no cliente do arquivo).
   *  opts.kind: 'transfer' | 'legacy' (escolhido na janela) — o conteúdo do arquivo decide; o tipo só ajusta a mensagem de erro. */
  async function importDialog(client, opts = {}) {
    const file = opts.raw ? null : await pickFile(); if (!file && !opts.raw) return;
    let f;
    try {
      const raw = opts.raw || JSON.parse(await file.text());
      // sessão do book original (sessao-<cliente>.json): vira um book novo deste cliente, com a revisão do que entra e do que falta
      if (BT.importer.legacy && BT.importer.legacy.isSession(raw)) return BT.importer.legacy.open(file, null, raw, { newBook: true, cliente: client ? client.nome : '' });
      if (opts.kind === 'legacy' && !(raw && (raw.format === FORMAT || isProject(raw)))) throw new Error('Este arquivo não é uma sessão do book original (o .json salvo pelo GERAR-BOOK, ex.: sessao-cliente.json).');
      f = validate(raw);
    } catch (e) { return BT.ui.toast(e instanceof SyntaxError ? 'Arquivo inválido (não é JSON).' : e.message, { type: 'err', ms: 9000 }); }
    const c = f.connections && Array.isArray(f.connections.list) ? f.connections : null;
    if (!f.books.length && !c) return BT.ui.toast('O arquivo não tem books nem conexões.', { type: 'err' });

    // destino: o cliente da tela, ou o do arquivo
    let target = client ? { nome: client.nome, slug: client.slug } : { nome: f.cliente.nome, slug: BT.api.slug(f.cliente.nome) };
    const other = client && BT.api.slug(f.cliente.nome) !== client.slug;
    const existing = new Set();
    let existingConns = {};
    const loadTarget = async () => {
      existing.clear();
      (await BT.api.listBooks({ cliente: target.slug })).forEach((b) => existing.add(BT.api.keyOf(b.key).id));
      existingConns = {};
      if (isServer()) { try { existingConns = (await BT.api.getConnections(target.slug)).providers || {}; } catch (e) { /* sem conexões */ } }
    };
    await loadTarget();
    const keyFor = (b) => BT.api.keyOf({ cliente: target.nome, ano: b.ano, mes: String(b.mes).padStart(2, '0'), area: b.area });

    const selB = new Set(f.books.map((_, i) => i));
    const selC = new Set();
    let sealedOpen = c && !c.secrets ? c.providers || {} : null; // conexões já legíveis (sem senhas, ou depois da senha certa)
    const bookBox = h('div'); const connBox = h('div');
    const drawBooks = () => {
      bookBox.innerHTML = '';
      if (!f.books.length) return;
      const years = [...new Set(f.books.map((b) => String(b.ano)))].sort().reverse();
      bookBox.append(h('div', { class: 'lbl', style: { margin: '14px 0 6px' } }, `Books (${f.books.length})`));
      years.forEach((ano) => bookBox.append(h('div', { class: 'lbl tr-year' }, ano), h('div', { class: 'cprow' }, f.books.map((b, i) => [b, i]).filter(([b]) => String(b.ano) === ano)
        .sort(([a], [b]) => String(b.mes).localeCompare(String(a.mes))).map(([b, i]) =>
          check(selB.has(i), bookLabel(b), (e) => (e.target.checked ? selB.add(i) : selB.delete(i)), existing.has(keyFor(b).id) ? tag('substitui o atual', 'warn') : tag('novo', 'ok'))))));
    };
    const drawConns = () => {
      connBox.innerHTML = '';
      if (!c || !c.list.length) return;
      connBox.append(h('div', { class: 'lbl', style: { margin: '16px 0 6px' } }, `Conexões (${c.list.length})${c.secrets ? ' · com senhas' : ' · sem senhas'}`));
      if (!isServer()) { connBox.append(h('div', { class: 'cx-help' }, 'Conexões exigem o servidor (site ou app desktop): aqui só os books entram.')); return; }
      if (c.secrets && !sealedOpen) {
        const pass = h('input', { class: 'inp', type: 'password', autocomplete: 'off', placeholder: 'Senha do arquivo', style: { maxWidth: '260px' } });
        const open = async () => {
          if (!canCrypto()) return BT.ui.toast('Abra o Book Técnico por https ou localhost para ler as senhas do arquivo.', { type: 'err', ms: 8000 });
          try { sealedOpen = (await unseal(c.sealed, pass.value)).providers || {}; c.list.forEach((x) => { if (sealedOpen[x.key] && !existingConns[x.key]) selC.add(x.key); }); drawConns(); }
          catch (e) { BT.ui.toast(e.message, { type: 'err' }); }
        };
        pass.onkeydown = (e) => { if (e.key === 'Enter') open(); };
        connBox.append(h('div', { class: 'cprow', style: { alignItems: 'center' } }, [pass, h('button', { type: 'button', class: 'btn btn-sec btn-sm', onclick: open }, '🔓 Abrir conexões')]),
          h('div', { class: 'cx-help', style: { marginTop: '6px' } }, `No arquivo: ${c.list.map((x) => x.label).join(', ')}. Sem a senha, só os books entram.`));
        return;
      }
      connBox.append(h('div', { class: 'cprow' }, c.list.filter((x) => sealedOpen[x.key]).map((x) =>
        check(selC.has(x.key), x.label, (e) => (e.target.checked ? selC.add(x.key) : selC.delete(x.key)), existingConns[x.key] ? tag('substitui a atual', 'warn') : tag('nova', 'ok')))),
        h('div', { class: 'cx-help', style: { marginTop: '6px' } }, c.secrets ? 'As que já existem neste cliente começam desmarcadas.' : 'Sem senhas: as que já existem mantêm as senhas atuais; as novas ficam sem senha (digite em 🔑 Conexões).'));
    };
    if (c && !c.secrets) c.list.forEach((x) => { if (sealedOpen[x.key] && !existingConns[x.key]) selC.add(x.key); });

    const destBox = h('div');
    const drawDest = () => {
      destBox.innerHTML = '';
      if (!other) { destBox.append(h('div', { class: 'cx-help' }, `Entram no cliente ${target.nome}.`)); return; }
      destBox.append(h('div', { class: 'lbl', style: { marginBottom: '6px' } }, 'Importar no cliente'), h('div', { class: 'cprow', role: 'radiogroup', 'aria-label': 'Cliente de destino' }, [
        ...BT.ui.opt.radios([[client.slug, `${client.nome} (esta tela)`], [BT.api.slug(f.cliente.nome), `${f.cliente.nome} (do arquivo)`]], target.slug, async (slug) => {
          target = slug === client.slug ? { nome: client.nome, slug: client.slug } : { nome: f.cliente.nome, slug };
          await loadTarget(); selC.clear(); if (sealedOpen) c.list.forEach((x) => { if (sealedOpen[x.key] && !existingConns[x.key]) selC.add(x.key); }); drawBooks(); drawConns();
        }, 'tr-dest')]));
    };
    drawDest(); drawBooks(); drawConns();

    const prog = progress();
    const go = async () => {
      const books = f.books.filter((_, i) => selB.has(i));
      const connKeys = sealedOpen ? [...selC].filter((k) => sealedOpen[k]) : [];
      if (!books.length && !connKeys.length) return BT.ui.toast('Escolha ao menos um book ou uma conexão.', { type: 'err' });
      const replace = books.filter((b) => existing.has(keyFor(b).id));
      const replaceC = connKeys.filter((k) => existingConns[k]);
      if (replace.length || replaceC.length) {
        const what = [replace.length ? `${replace.length} book(s) (${replace.slice(0, 4).map(bookLabel).join(', ')}${replace.length > 4 ? '…' : ''})` : '', replaceC.length ? `${replaceC.length} conexão(ões)` : ''].filter(Boolean).join(' e ');
        if (!(await BT.ui.modal.confirm(`Substituir ${what} de ${target.nome} pelo que está no arquivo? O conteúdo atual será sobrescrito.`, { danger: true, okText: 'Substituir e importar' }))) return;
      }
      btn.disabled = true;
      const fails = []; let ok = 0; let reopened = null;
      const total = books.length + (connKeys.length ? 1 : 0);
      for (let i = 0; i < books.length; i++) {
        const b = books[i]; const k = keyFor(b);
        prog.set(`Importando ${bookLabel(b)}… (${i + 1} de ${books.length})`, i, total);
        try {
          const st = JSON.parse(JSON.stringify(b.state));
          st.meta = Object.assign({}, st.meta, { cliente: target.nome });
          st.savedAt = Date.now();
          await BT.api.saveBook(k, st);
          ok++;
          if (k.id === BT.store.sessionId) reopened = { st, id: k.id };
        } catch (e) { fails.push(`${bookLabel(b)}: ${e.message}`); }
      }
      if (connKeys.length) {
        prog.set('Gravando as conexões…', books.length, total);
        try {
          const cur = await BT.api.getConnections(target.slug); // senhas mascaradas: o servidor mantém as atuais
          const providers = Object.assign({}, cur.providers || {});
          connKeys.forEach((k) => { providers[k] = sealedOpen[k]; });
          await BT.api.saveConnections(target.slug, { nome: cur.nome || target.nome, providers });
        } catch (e) { fails.push('Conexões: ' + e.message); }
      }
      if (reopened) BT.store.load(reopened.st, reopened.id); // o book aberto foi substituído: mostra o importado
      m.close();
      if (fails.length) BT.ui.toast(`Importados ${ok} de ${books.length} book(s). Falharam: ${fails.join(' | ')}`, { type: 'err', ms: 14000 });
      else BT.ui.toast(`Importado: ${ok} book(s)${connKeys.length ? ` e ${connKeys.length} conexão(ões)` : ''} em ${target.nome} ✓`, { type: 'ok', ms: 6000 });
      if (opts.onDone) opts.onDone(target);
    };
    const btn = h('button', { class: 'btn btn-primary btn-sm', onclick: go }, '⬆ Importar');
    const m = BT.ui.modal.open({
      title: `⬆ Importar books — ${f.cliente.nome}`, size: 'md',
      body: [h('div', { class: 'cx-help', style: { marginBottom: '10px' } }, f.project ? `Projeto salvo${f.exportedAt ? ' em ' + new Date(f.exportedAt).toLocaleString('pt-BR') : ''} (Arquivo › Salvar projeto). Escolha o que entra.` : `Arquivo gerado em ${new Date(f.exportedAt || Date.now()).toLocaleString('pt-BR')}${f.from === 'app' ? ' no app desktop' : f.from === 'site' ? ' no site' : ''}. Escolha o que entra.`),
        destBox, bookBox, connBox],
      footer: [prog.el, h('button', { class: 'btn btn-ghost btn-sm', onclick: () => m.close() }, 'Cancelar'), btn]
    });
  }

  /** Botão "⇅ Transferir" com as duas opções. client = cliente da tela (ou null na tela de clientes). */
  function button(client, opts = {}) {
    return h('div', { class: 'dropdown' }, [
      h('button', { class: 'btn btn-sec btn-sm', 'data-dd-toggle': '', title: 'Levar books de um Book Técnico para outro (ex.: do app no jump server para o site)' }, '⇅ Transferir ▾'),
      h('div', { class: 'dropdown-menu' }, [
        client ? h('button', { onclick: () => exportDialog(client) }, '⬇ Exportar books (escolher quais)…') : null,
        h('button', { onclick: () => importChooser(client, opts) }, '⬆ Importar arquivo de books…')
      ])
    ]);
  }

  BT.editor.transfer = { button, exportDialog, exportPanel, importDialog, importChooser, _seal: seal, _unseal: unseal, _validate: validate, isProject };
})(window.BT);
