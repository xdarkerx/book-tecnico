/* ═══ 💬 Revisão: comentários para um colega revisar antes de enviar ao cliente ═══
 * - 💬 em cada bloco (ou no título da seção) abre o painel já com o comentário apontado para ele.
 *   Selecione um trecho do texto antes de clicar em 💬 e ele entra citado no comentário.
 * - Painel à direita: comentários desta seção ou do book todo, abertos ou resolvidos, com respostas,
 *   "✓ Resolver", "Reabrir", editar e excluir; "Ir para" leva ao bloco.
 * - Situação do book: Rascunho → Em revisão → Aprovado (quem mudou e quando).
 * - Os comentários ficam fora do book: não mudam o conteúdo, não entram no desfazer, não aparecem no
 *   PDF/Word/HTML e podem ser feitos com o book aberto só para leitura (outra pessoa editando).
 * - A exportação avisa quando ainda há comentários abertos.
 * Regras (quem pode editar/excluir, limites) em js/core/book-history.js.
 */
(function (BT) {
  const h = BT.h;
  const S = () => BT.store;
  const $ = (id) => document.getElementById(id);
  const AUTHOR = 'bt_review_author';
  let doc = null, docKey = null;
  let panel = null, open_ = false;
  let scope = 'section', show = 'open';
  let draft = null;              // { sec, blk, quote, where, text } comentário sendo escrito
  let replyTo = null, editing = null, replyText = '';
  let poll = null, busy = false;
  let gen = 0, lastLoad = 0;     // gen conta as ações gravadas: uma leitura que começou antes não passa por cima delas
  let focusNext = null;          // caixa de texto que acabou de abrir e recebe o foco no próximo desenho

  const key = () => S().sessionId;
  // ligada por cliente (👤 Cliente › 💬 Revisão); desligada por padrão: sem botão no topo e sem 💬 nos blocos
  let enabled = false, enabledFor = null, rules = null; // rules: regras do cliente (aprovação, conferência, exportação)
  const R = () => rules || H().REV_DEF;
  const clientOf = (k) => (k && BT.api && BT.api.keyOf ? BT.api.keyOf(k).cliente : '');
  const active = () => enabled && !!key() && enabledFor === clientOf(key());
  let optSeq = 0; // só a leitura mais recente vale (ligar/desligar rápido não volta ao estado antigo)
  let loading = Promise.resolve(); // leitura das opções em andamento (ready)
  const loadEnabled = (known) => (loading = readEnabled(known));
  async function readEnabled(known) {
    const c = clientOf(key()); if (!c) { enabled = false; enabledFor = null; return; }
    const my = ++optSeq;
    let on;
    let cfg = rules;
    if (known && typeof known.review === 'boolean') { on = known.review; cfg = known.reviewCfg; }
    else {
      try { const o = await BT.api.getClientOptions(c); on = o.review === true; cfg = o.reviewCfg; }
      catch (e) { if (enabledFor !== c) { enabled = false; enabledFor = c; } return; } // falha de rede: mantém como estava
    }
    if (my !== optSeq || clientOf(key()) !== c) return;
    const changed = on !== enabled || enabledFor !== c;
    enabled = on; enabledFor = c; rules = cfg || null;
    if (!on && open_) closePanel();
    if (!changed) refreshAll(); // as regras podem ter mudado
    else { refreshAll(); if (BT.editor.router) BT.editor.router.render(); }
  }
  const H = () => BT.bookHistory;
  const meId = () => (BT.auth && BT.auth.user ? BT.auth.user.id : '');
  const meName = () => (BT.auth && BT.auth.user ? BT.auth.user.name || BT.auth.user.username : authorName());
  function authorName() { try { return localStorage.getItem(AUTHOR) || ''; } catch (e) { return ''; } }
  const mine = (x) => (meId() ? x.byId === meId() : x.by === meName());
  const isAdmin = () => !!(BT.auth && BT.auth.isAdmin);
  const ago = (ts) => {
    const m = Math.round((Date.now() - ts) / 60000);
    if (m < 1) return 'agora'; if (m < 60) return `há ${m} min`;
    const hr = Math.round(m / 60); if (hr < 24) return `há ${hr} h`;
    return new Date(ts).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) + ' ' + new Date(ts).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  };

  /** Sem login no app: pergunta uma vez o nome que aparece nos comentários. */
  async function ensureAuthor() {
    if (BT.auth && BT.auth.user) return true;
    if (authorName()) return true;
    const n = await BT.ui.modal.prompt({ title: 'Seu nome nos comentários', label: 'Como você quer aparecer para quem revisar (fica guardado neste navegador)', placeholder: 'ex.: Ana Souza', okText: 'Continuar', validate: (v) => (String(v || '').trim() ? '' : 'Informe um nome.') });
    if (!n || !String(n).trim()) return false;
    try { localStorage.setItem(AUTHOR, String(n).trim().slice(0, 80)); } catch (e) { /* sem storage */ }
    return true;
  }

  async function load(force) {
    const k = key();
    if (!k) { if (open_) closePanel(); doc = null; docKey = null; refreshAll(); return; }
    if (!force && docKey === k && doc) return;
    const g = gen;
    let d = null, err = null;
    try { d = await BT.api.getReview(k); } catch (e) { err = e; }
    if (key() !== k) return;                         // trocou de book enquanto lia: a resposta é do anterior
    lastLoad = Date.now();
    if (err) {
      if (docKey !== k) { doc = H().emptyReview(); docKey = k; }
      if (force && open_) BT.ui.toast('Não foi possível ler os comentários: ' + err.message, { type: 'err' });
    } else if (g === gen || docKey !== k) { doc = H().normReview(d); docKey = k; }
    else return;                                     // uma ação terminou no meio da leitura: o que ela trouxe é mais novo
    refreshAll();
  }

  async function act(op) {
    if (busy) return null;
    if (!(await ensureAuthor())) return null;
    const k = key();
    if (!k) return null;
    busy = true;
    try {
      const d = await BT.api.reviewOp(k, Object.assign({ author: meName() }, op));
      if (key() !== k) return null;                  // trocou de book enquanto gravava
      gen++; lastLoad = Date.now();
      doc = H().normReview(d); docKey = k;
      refreshAll();
      return d;
    } catch (e) { BT.ui.toast(e.message, { type: 'err' }); return null; }
    finally { busy = false; }
  }

  /** Atualiza os comentários de tempos em tempos (outra pessoa comentando): a cada 45 s com o painel aberto,
   *  a cada 2 min com ele fechado (só o número no botão 💬), e ao voltar para a aba. Nunca no meio da digitação. */
  function tick(min) {
    if (document.visibilityState !== 'visible' || !active() || busy) return;
    if (open_ && (draft || replyTo || editing)) return;
    if (Date.now() - lastLoad >= (min || (open_ ? 45000 : 120000))) load(true);
  }

  // ── onde está cada comentário ─────────────────────────
  function targetLabel(c) {
    const f = S().findSection(c.sec);
    if (!f) return c.where ? c.where + ' (excluído)' : 'Seção excluída';
    let s = `${f.section.icon || ''} ${f.section.title}`.trim();
    if (c.blk) {
      const b = f.section.blocks.find((x) => x.id === c.blk);
      if (!b) { const any = S().findBlock(c.blk); s = any ? `${any.section.icon || ''} ${any.section.title}`.trim() : s; return s + (any ? ' › ' + blockName(any.block) : ' › bloco excluído'); }
      s += ' › ' + blockName(b);
    }
    return s;
  }
  function blockName(b) {
    const def = BT.blocks.get(b.type);
    const t = b.data && typeof (b.data.title || b.data.text) === 'string' ? BT.bookDiff.plain(b.data.title || b.data.text).slice(0, 40) : '';
    return `${def ? def.icon + ' ' + def.label : b.type}${t ? ' "' + t + '"' : ''}`;
  }
  const items = () => (doc ? doc.items : []);
  const openItems = () => items().filter((c) => !c.resolved);
  /** Seção onde o comentário está agora (o bloco pode ter sido movido para outra seção). */
  const secOf = (c) => { if (c.blk) { const f = S().findBlock(c.blk); if (f) return f.section.id; } return c.sec; };

  // ── barra superior, blocos e seção ────────────────────
  function refreshAll() {
    const btn = $('btn-review'), badge = $('review-count');
    if (btn) {
      btn.hidden = !active();
      const n = openItems().length;
      badge.hidden = !n; badge.textContent = n;
      const st = doc ? doc.status : 'draft';
      btn.classList.toggle('st-review', st === 'review'); btn.classList.toggle('st-approved', st === 'approved');
      btn.title = `Revisão · ${H().STATUS[st]}${n ? ` · ${n} comentário(s) aberto(s)` : ''}`;
    }
    decorate();
    if (open_) drawPanel();
  }
  /** Marca os blocos da seção aberta que têm comentários abertos (chamado também depois de cada render do canvas). */
  function decorate() {
    const per = new Map(); let secN = 0;
    const route = S().state && S().state.ui && S().state.ui.route;
    for (const c of openItems()) { if (c.blk) per.set(c.blk, (per.get(c.blk) || 0) + 1); else if (c.sec === route) secN++; }
    document.querySelectorAll('.blk[data-bid]').forEach((el) => {
      const n = per.get(el.dataset.bid) || 0;
      el.classList.toggle('blk-has-cmt', n > 0);
      const b = el.querySelector('.blk-cmt');
      if (b) { b.textContent = n ? `💬 ${n}` : '💬'; b.classList.toggle('on', n > 0); b.title = n ? `${n} comentário(s) aberto(s) — abrir` : 'Comentar este bloco (selecione um trecho antes para citá-lo)'; }
    });
    const sb = document.querySelector('.sec-cmt');
    if (sb) { sb.textContent = secN ? `💬 ${secN}` : '💬'; sb.classList.toggle('on', secN > 0); }
  }

  /** Botão 💬 do bloco (canvas.js). Guarda o trecho selecionado no mousedown, antes do clique tirar a seleção. */
  function blockButton(section, block) {
    if (!active()) return null;
    let quote = '';
    const b = h('button', { class: 'mini-btn blk-cmt', title: 'Comentar este bloco', onmousedown: () => {
      const sel = window.getSelection && window.getSelection();
      const el = b.closest('.blk');
      quote = sel && !sel.isCollapsed && el && el.contains(sel.anchorNode) ? String(sel).trim().slice(0, 400) : '';
    }, onclick: () => {
      const q = quote; quote = '';
      compose({ sec: section.id, blk: block.id, quote: q });
      if (openItems().some((c) => c.blk === block.id)) focusThreads(block.id); // e destaca os que o bloco já tem
    } }, '💬');
    return b;
  }
  function sectionButton(section) {
    if (!active()) return null;
    return h('button', { class: 'btn-icon sec-cmt', title: 'Comentar esta seção', onclick: () => compose({ sec: section.id, blk: '', quote: '' }) }, '💬');
  }

  // ── painel ────────────────────────────────────────────
  function ensurePanel() {
    if (panel) return panel;
    panel = h('aside', { class: 'rv-panel', id: 'review-panel', hidden: true, 'aria-label': 'Revisão do book' });
    document.body.appendChild(panel);
    panel.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !e.target.closest('textarea')) closePanel(); });
    return panel;
  }
  function openPanel() {
    if (!active()) return;
    ensurePanel();
    open_ = true; panel.hidden = false; document.body.classList.add('rv-open');
    load(true);
    drawPanel();
  }
  function closePanel() {
    open_ = false; draft = null; replyTo = null; editing = null; replyText = '';
    if (panel) panel.hidden = true;
    document.body.classList.remove('rv-open');
  }
  const toggle = () => (open_ ? closePanel() : openPanel());

  async function compose(t) {
    if (!key()) return;
    // trocar o alvo com um texto já digitado leva o texto junto (não se perde o que foi escrito)
    draft = Object.assign({ where: '', text: draft && draft.text ? draft.text : '' }, t);
    const f = S().findSection(t.sec);
    draft.where = f ? targetLabel(draft) : '';
    scope = 'section'; show = 'open';
    focusNext = 'compose';
    if (!open_) openPanel(); else drawPanel();
  }

  function focusThreads(bid) {
    setTimeout(() => {
      const el = panel && panel.querySelector(`.rv-item[data-blk="${CSS.escape(bid)}"]`);
      if (el) { el.scrollIntoView({ block: 'nearest' }); el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 1200); }
    }, 60);
  }

  function goTo(c) {
    const sec = secOf(c);
    if (!S().findSection(sec)) { BT.ui.toast('A seção deste comentário foi excluída.'); return; }
    if (S().state.ui.route !== sec) BT.editor.router.go(sec);
    setTimeout(() => {
      const el = c.blk && document.querySelector(`.blk[data-bid="${CSS.escape(c.blk)}"]`);
      if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); el.classList.add('blk-flash'); setTimeout(() => el.classList.remove('blk-flash'), 1600); }
    }, 80);
  }

  function drawPanel() {
    if (!panel) return;
    // redesenhar não pode tirar o foco de quem está digitando: volta para a mesma caixa (data-k), no mesmo ponto
    const a = document.activeElement;
    const typing = a && a.tagName === 'TEXTAREA' && panel.contains(a) && a.dataset.k ? { k: a.dataset.k, s: a.selectionStart, e: a.selectionEnd } : null;
    const want = focusNext; focusNext = null;
    const scroll = panel.scrollTop;
    panel.innerHTML = '';
    setTimeout(() => {
      panel.scrollTop = scroll;
      const k = want || (typing && typing.k);
      const ta = k && panel.querySelector(`textarea[data-k="${CSS.escape(k)}"]`);
      if (!ta || document.activeElement === ta) return;
      ta.focus();
      if (typing && typing.k === k) ta.setSelectionRange(typing.s, typing.e);
      else ta.setSelectionRange(ta.value.length, ta.value.length);
    }, 0);
    const st = doc ? doc.status : 'draft';
    const route = S().state && S().state.ui ? S().state.ui.route : 'cover';
    const onSection = !!S().findSection(route);
    if (scope === 'section' && !onSection) scope = 'all';
    const seg = (opts, cur, set) => h('div', { class: 'rv-seg', role: 'group' }, opts.map(([k, l]) => h('button', { class: k === cur ? 'on' : '', 'aria-pressed': String(k === cur), disabled: k === 'section' && !onSection, onclick: () => { set(k); drawPanel(); } }, l)));
    const all = items();
    const list = all.filter((c) => (scope === 'all' || secOf(c) === route) && (show === 'all' || (show === 'open' ? !c.resolved : c.resolved)));
    // ordem do book (seção, depois bloco) e, dentro do mesmo lugar, do mais antigo para o mais novo
    const order = new Map(); let i = 0;
    for (const g of S().state.groups) for (const s of g.sections) { order.set(s.id + '|', i++); for (const b of s.blocks) order.set(s.id + '|' + b.id, i++); }
    const pos = (c) => order.get(secOf(c) + '|' + (c.blk || '')) ?? order.get(secOf(c) + '|') ?? 1e9;
    list.sort((a, b) => pos(a) - pos(b) || a.at - b.at);

    panel.append(
      h('div', { class: 'rv-hd' }, [h('b', {}, '💬 Revisão'), h('span', { class: 'spacer' }), h('button', { class: 'btn-icon', title: 'Fechar (Esc)', 'aria-label': 'Fechar', onclick: closePanel }, '✕')]),
      h('div', { class: 'rv-status' }, [
        h('span', { class: 'rv-lbl' }, 'Situação do book'),
        seg(Object.entries(H().STATUS), st, (k) => setStatus(k)),
        doc && doc.statusAt ? h('div', { class: 'rv-sub' }, doc.statusNote ? `${doc.statusNote} · ${ago(doc.statusAt)}` : `${H().STATUS[st]} · por ${doc.statusBy || '—'} · ${ago(doc.statusAt)}`) : null
      ]),
      ...(R().checklist.length ? [checklist()] : []),
      h('div', { class: 'rv-filters' }, [
        seg([['section', 'Esta seção'], ['all', 'Book todo']], scope, (k) => (scope = k)),
        seg([['open', `Abertos (${all.filter((c) => !c.resolved).length})`], ['done', 'Resolvidos'], ['all', 'Todos']], show, (k) => (show = k))
      ])
    );
    if (onSection) panel.append(h('button', { class: 'btn btn-dashed btn-sm rv-add', onclick: () => compose({ sec: route, blk: '', quote: '' }) }, '＋ Comentar esta seção'));
    else panel.append(h('div', { class: 'rv-tip' }, 'Abra uma seção e use 💬 no bloco (ou no título da seção) para comentar.'));
    if (draft) panel.append(composer());
    const box = h('div', { class: 'rv-list' });
    if (!list.length && !draft) box.append(h('div', { class: 'rv-empty' }, show === 'open' ? (scope === 'section' ? 'Nenhum comentário aberto nesta seção.' : 'Nenhum comentário aberto no book. 🎉') : 'Nada aqui.'));
    let lastWhere = null;
    for (const c of list) {
      const w = targetLabel(c);
      if (scope === 'all') { const sw = w.split(' › ')[0]; if (sw !== lastWhere) { box.append(h('div', { class: 'rv-group' }, sw)); lastWhere = sw; } }
      box.append(thread(c, w));
    }
    panel.append(box);
  }

  /** Lista de conferência do cliente: quem marcou e quando. */
  function checklist() {
    const done = (doc && doc.checks) || {}, list = R().checklist, n = list.filter((x) => done[x]).length;
    return h('div', { class: 'rv-check' }, [h('span', { class: 'rv-lbl' }, `Conferência (${n} de ${list.length})`), ...list.map((x) => h('label', { class: 'rv-ck' }, [
      h('input', { type: 'checkbox', checked: !!done[x], onchange: async (e) => { if (!(await act({ op: 'check', item: x, on: e.target.checked }))) drawPanel(); } }),
      h('span', {}, [x, done[x] ? h('small', {}, `${done[x].by} · ${ago(done[x].at)}`) : null])]))]);
  }

  function composer() {
    // o texto fica no rascunho: o painel se redesenha (comentários de outra pessoa chegando) sem apagar o que foi digitado
    const ta = h('textarea', { class: 'inp', rows: 3, maxlength: 4000, 'data-k': 'compose', 'aria-label': 'Comentário', placeholder: 'O que precisa ser revisto? (Ctrl+Enter envia)', oninput: (e) => { if (draft) draft.text = e.target.value; } });
    ta.value = draft.text || '';
    const send = async () => {
      const text = ta.value.trim(); if (!text) { ta.focus(); return; }
      const d = await act({ op: 'add', sec: draft.sec, blk: draft.blk, quote: draft.quote, where: draft.where, text });
      if (d) { draft = null; drawPanel(); if (d.last) setTimeout(() => { const el = panel.querySelector(`.rv-item[data-id="${d.last}"]`); if (el) el.scrollIntoView({ block: 'nearest' }); }, 30); }
    };
    ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send(); } if (e.key === 'Escape') { e.stopPropagation(); draft = null; drawPanel(); } });
    // escolher o bloco aqui também funciona com o book só para leitura (aí os botões 💬 dos blocos ficam travados)
    const f = S().findSection(draft.sec);
    const pick = f ? h('select', { class: 'inp inp-sm', 'aria-label': 'Sobre qual parte', onchange: (e) => { draft.blk = e.target.value; draft.where = targetLabel(draft); } },
      [h('option', { value: '' }, `A seção toda (${f.section.title})`), ...f.section.blocks.map((b, i) => h('option', { value: b.id, selected: b.id === draft.blk }, `${i + 1}. ${blockName(b)}`))]) : null;
    return h('div', { class: 'rv-compose' }, [
      h('div', { class: 'rv-where' }, 'Comentar em:'), pick,
      draft.quote ? h('blockquote', { class: 'rv-quote' }, draft.quote) : null,
      ta,
      h('div', { class: 'rv-row' }, [h('span', { class: 'rv-sub' }, BT.auth && BT.auth.user ? '' : `como ${authorName() || '…'}`), h('span', { class: 'spacer' }),
        h('button', { class: 'btn btn-ghost btn-xs', onclick: () => { draft = null; drawPanel(); } }, 'Cancelar'),
        h('button', { class: 'btn btn-primary btn-xs', onclick: send }, 'Comentar')])
    ]);
  }

  function thread(c, where) {
    const el = h('div', { class: 'rv-item' + (c.resolved ? ' done' : ''), 'data-id': c.id, 'data-blk': c.blk || '' });
    const head = h('div', { class: 'rv-ihd' }, [
      h('button', { class: 'rv-goto', title: 'Ir para o trecho', onclick: () => goTo(c) }, where),
      c.resolved ? h('span', { class: 'rv-pill' }, '✓ resolvido') : null
    ]);
    const msg = (x, isReply) => {
      if (editing && editing.id === c.id && !isReply) {
        const ta = h('textarea', { class: 'inp', rows: 3, maxlength: 4000, 'data-k': 'edit:' + c.id, 'aria-label': 'Editar comentário', oninput: (e) => (editing.text = e.target.value) }); ta.value = editing.text != null ? editing.text : c.text;
        return h('div', { class: 'rv-msg' }, [ta, h('div', { class: 'rv-row' }, [h('span', { class: 'spacer' }),
          h('button', { class: 'btn btn-ghost btn-xs', onclick: () => { editing = null; drawPanel(); } }, 'Cancelar'),
          h('button', { class: 'btn btn-primary btn-xs', onclick: async () => { if (await act({ op: 'edit', id: c.id, text: ta.value })) { editing = null; drawPanel(); } } }, 'Salvar')])]);
      }
      return h('div', { class: 'rv-msg' + (isReply ? ' reply' : '') }, [
        h('div', { class: 'rv-by' }, [h('span', { class: 'rv-av' }, initials(x.by)), h('b', {}, x.by), h('span', { class: 'rv-sub' }, ' · ' + ago(x.at) + (x.editedAt ? ' · editado' : '')),
          h('span', { class: 'spacer' }),
          (mine(x) || isAdmin()) ? h('button', { class: 'rv-x', title: isReply ? 'Excluir resposta' : 'Excluir comentário', 'aria-label': 'Excluir', onclick: () => del(c, isReply ? x : null) }, '🗑') : null,
          !isReply && mine(x) ? h('button', { class: 'rv-x', title: 'Editar', 'aria-label': 'Editar', onclick: () => { editing = { id: c.id }; focusNext = 'edit:' + c.id; drawPanel(); } }, '✎') : null]),
        h('div', { class: 'rv-text' }, x.text)
      ]);
    };
    el.append(head);
    if (c.quote) el.append(h('blockquote', { class: 'rv-quote' }, c.quote));
    el.append(msg(c, false));
    c.replies.forEach((r) => el.append(msg(r, true)));
    if (c.resolved) el.append(h('div', { class: 'rv-sub', style: { margin: '4px 0 0' } }, `Resolvido por ${c.resolvedBy || '—'} · ${ago(c.resolvedAt)}`));
    if (replyTo === c.id) {
      const ta = h('textarea', { class: 'inp', rows: 2, maxlength: 4000, 'data-k': 'reply:' + c.id, 'aria-label': 'Resposta', placeholder: 'Responder… (Ctrl+Enter envia)', oninput: (e) => (replyText = e.target.value) });
      ta.value = replyText;
      const send = async () => { if (!ta.value.trim()) return ta.focus(); if (await act({ op: 'reply', id: c.id, text: ta.value })) { replyTo = null; replyText = ''; drawPanel(); } };
      ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send(); } if (e.key === 'Escape') { e.stopPropagation(); replyTo = null; drawPanel(); } });
      el.append(h('div', { class: 'rv-reply' }, [ta, h('div', { class: 'rv-row' }, [h('span', { class: 'spacer' }), h('button', { class: 'btn btn-ghost btn-xs', onclick: () => { replyTo = null; drawPanel(); } }, 'Cancelar'), h('button', { class: 'btn btn-primary btn-xs', onclick: send }, 'Responder')])]));
    } else {
      el.append(h('div', { class: 'rv-acts' }, [
        h('button', { class: 'btn btn-ghost btn-xs', onclick: () => { replyTo = c.id; replyText = ''; focusNext = 'reply:' + c.id; drawPanel(); } }, '↩ Responder'),
        c.resolved ? h('button', { class: 'btn btn-ghost btn-xs', onclick: () => act({ op: 'reopen', id: c.id }) }, 'Reabrir')
          : h('button', { class: 'btn btn-sec btn-xs', onclick: () => act({ op: 'resolve', id: c.id }) }, '✓ Resolver')
      ]));
    }
    return el;
  }
  const initials = (n) => String(n || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0].toUpperCase()).join('') || '?';

  async function del(c, reply) {
    if (!(await BT.ui.modal.confirm(reply ? 'Excluir esta resposta?' : 'Excluir este comentário e as respostas dele?', { okText: 'Excluir', danger: true }))) return;
    act(reply ? { op: 'delete', id: c.id, rid: reply.id } : { op: 'delete', id: c.id });
  }

  async function setStatus(k) {
    if (doc && doc.status === k) return;
    const n = openItems().length;
    if (k === 'approved') { try { await S().saveNow(); } catch (e) { BT.ui.toast('Salve o book antes de aprovar: ' + e.message, { type: 'err' }); return; } } // aprova o que está na tela, já gravado
    if (k === 'approved' && n && !R().strict && !(await BT.ui.modal.confirm(`Ainda há ${n} comentário(s) aberto(s). Marcar o book como aprovado mesmo assim?`, { okText: 'Aprovar' }))) return;
    act({ op: 'status', status: k });
  }

  /** Aviso no topo da janela de exportação. */
  function exportNote(closeExport) {
    if (!active() || !doc || docKey !== key()) return null;
    const n = openItems().length, st = doc.status;
    if (!n && st !== 'review') return null;
    const txt = n ? `Há ${n} comentário(s) de revisão aberto(s) neste book. Eles não aparecem no arquivo exportado.`
      : 'Este book ainda está "Em revisão" (sem comentários abertos). Se a revisão terminou, marque-o como "Aprovado".';
    return h('div', { class: 'rv-export' }, [h('span', {}, '💬 ' + txt),
      h('button', { class: 'btn btn-ghost btn-xs', onclick: () => { closeExport && closeExport(); scope = 'all'; show = 'open'; openPanel(); } }, n ? 'Ver comentários' : 'Abrir revisão')]);
  }

  /** Regra do cliente para exportar um book ainda não aprovado. Devolve true se pode seguir. */
  async function exportAllowed() {
    await loading;
    if (!active() || R().exporting === 'warn') return true;
    if (docKey !== key() || R().exporting === 'block') await load(true);
    const p = H().pending(doc, R());
    if (doc && doc.status === 'approved') return true;
    const why = `Este book ainda não foi aprovado (${H().STATUS[doc ? doc.status : 'draft']})${p.comments ? `, com ${p.comments} comentário(s) aberto(s)` : ''}${p.checks ? `${p.comments ? ' e' : ', com'} ${p.checks} item(ns) sem conferir` : ''}.`;
    if (R().exporting === 'block') { BT.ui.toast(`${why} Neste cliente, só dá para exportar depois de aprovar em 💬 Revisão.`, { type: 'err', ms: 9000 }); return false; }
    return BT.ui.modal.confirm(`${why} Exportar mesmo assim?`, { okText: 'Exportar mesmo assim', title: 'Book não aprovado' });
  }

  // book aberto/trocado: lê os comentários; mudou a seção: redesenha o painel
  BT.on('session:opened', () => {
    draft = null; replyTo = null; editing = null; replyText = '';
    if (enabledFor !== clientOf(key())) enabled = false; // outro cliente: desligada até ler a opção dele
    load(true); loadEnabled();
    if (!poll) poll = setInterval(tick, 15000);
  });
  // ligou/desligou na janela do cliente: usa o valor que acabou de ser gravado (sem ler de novo)
  BT.on('client:options', (o) => { if (o && o.cliente && o.cliente === clientOf(key())) loadEnabled(o); });
  BT.on('review:reopened', (id) => { if (id !== key()) return; load(true); BT.ui.toast('O book estava aprovado e mudou: a revisão voltou para “Em revisão”.', { ms: 7000 }); });
  // rascunho vazio some ao trocar de seção; com texto escrito, fica (dá para mandar ou trocar o alvo no seletor)
  BT.on('route', () => { if (draft && !String(draft.text || '').trim()) draft = null; if (open_) drawPanel(); setTimeout(decorate, 0); });
  // book fechado (excluído na tela de books): some o painel e o número do book anterior
  BT.on('store:structure', () => { if (!key() && (docKey || open_)) load(true); setTimeout(decorate, 0); });
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') tick(30000); });

  BT.editor.review = { open: openPanel, close: closePanel, toggle, compose, blockButton, sectionButton, decorate, exportNote, exportAllowed, ready: () => loading, authorName, load, get doc() { return doc; } };
})(window.BT);
