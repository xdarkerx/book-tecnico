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
  let draft = null;              // { sec, blk, quote, where } comentário sendo escrito
  let replyTo = null, editing = null, replyText = '';
  let poll = null, busy = false;

  const key = () => S().sessionId;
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
    if (!k) { doc = null; docKey = null; refreshAll(); return; }
    if (!force && docKey === k && doc) return;
    try { doc = await BT.api.getReview(k); docKey = k; }
    catch (e) { if (docKey !== k) doc = H().emptyReview(); docKey = k; if (force && open_) BT.ui.toast('Não foi possível ler os comentários: ' + e.message, { type: 'err' }); }
    refreshAll();
  }

  async function act(op) {
    if (busy) return null;
    if (!(await ensureAuthor())) return null;
    busy = true;
    try {
      const d = await BT.api.reviewOp(key(), Object.assign({ author: meName() }, op));
      doc = H().normReview(d); docKey = key();
      refreshAll();
      return d;
    } catch (e) { BT.ui.toast(e.message, { type: 'err' }); return null; }
    finally { busy = false; }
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
      btn.hidden = !key();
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
    let quote = '';
    const b = h('button', { class: 'mini-btn blk-cmt', title: 'Comentar este bloco', onmousedown: () => {
      const sel = window.getSelection && window.getSelection();
      const el = b.closest('.blk');
      quote = sel && !sel.isCollapsed && el && el.contains(sel.anchorNode) ? String(sel).trim().slice(0, 400) : '';
    }, onclick: () => {
      const n = openItems().filter((c) => c.blk === block.id).length;
      if (n && !quote) { scope = 'section'; show = 'open'; openPanel(); focusThreads(block.id); return; }
      compose({ sec: section.id, blk: block.id, quote });
      quote = '';
    } }, '💬');
    return b;
  }
  function sectionButton(section) {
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
    ensurePanel();
    open_ = true; panel.hidden = false; document.body.classList.add('rv-open');
    load(true);
    drawPanel();
    clearInterval(poll); poll = setInterval(() => { if (document.visibilityState === 'visible' && !draft && !replyTo && !editing) load(true); }, 45000);
  }
  function closePanel() {
    open_ = false; draft = null; replyTo = null; editing = null;
    if (panel) panel.hidden = true;
    document.body.classList.remove('rv-open');
    clearInterval(poll); poll = null;
  }
  const toggle = () => (open_ ? closePanel() : openPanel());

  async function compose(t) {
    if (!key()) return;
    draft = Object.assign({ where: '' }, t);
    const f = S().findSection(t.sec);
    draft.where = f ? targetLabel(draft) : '';
    scope = 'section'; show = 'open';
    if (!open_) openPanel(); else drawPanel();
    setTimeout(() => { const ta = panel.querySelector('.rv-compose textarea'); if (ta) ta.focus(); }, 30);
  }

  function focusThreads(bid) {
    setTimeout(() => {
      const el = panel && panel.querySelector(`.rv-item[data-blk="${bid}"]`);
      if (el) { el.scrollIntoView({ block: 'nearest' }); el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 1200); }
    }, 60);
  }

  function goTo(c) {
    const sec = secOf(c);
    if (!S().findSection(sec)) { BT.ui.toast('A seção deste comentário foi excluída.'); return; }
    if (S().state.ui.route !== sec) BT.editor.router.go(sec);
    setTimeout(() => {
      const el = c.blk && document.querySelector(`.blk[data-bid="${c.blk}"]`);
      if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); el.classList.add('blk-flash'); setTimeout(() => el.classList.remove('blk-flash'), 1600); }
    }, 80);
  }

  function drawPanel() {
    if (!panel) return;
    const typing = panel.contains(document.activeElement) && document.activeElement.tagName === 'TEXTAREA';
    const scroll = panel.scrollTop;
    panel.innerHTML = '';
    setTimeout(() => {
      panel.scrollTop = scroll;
      const ta = typing && panel.querySelector('textarea');
      if (ta && document.activeElement !== ta) { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }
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
        doc && doc.statusAt ? h('div', { class: 'rv-sub' }, `${H().STATUS[st]} · por ${doc.statusBy || '—'} · ${ago(doc.statusAt)}`) : null
      ]),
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

  function composer() {
    // o texto fica no rascunho: o painel se redesenha (comentários de outra pessoa chegando) sem apagar o que foi digitado
    const ta = h('textarea', { class: 'inp', rows: 3, maxlength: 4000, placeholder: 'O que precisa ser revisto? (Ctrl+Enter envia)', oninput: (e) => { if (draft) draft.text = e.target.value; } });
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
        const ta = h('textarea', { class: 'inp', rows: 3, maxlength: 4000, oninput: (e) => (editing.text = e.target.value) }); ta.value = editing.text != null ? editing.text : c.text;
        setTimeout(() => ta.focus(), 20);
        return h('div', { class: 'rv-msg' }, [ta, h('div', { class: 'rv-row' }, [h('span', { class: 'spacer' }),
          h('button', { class: 'btn btn-ghost btn-xs', onclick: () => { editing = null; drawPanel(); } }, 'Cancelar'),
          h('button', { class: 'btn btn-primary btn-xs', onclick: async () => { if (await act({ op: 'edit', id: c.id, text: ta.value })) { editing = null; drawPanel(); } } }, 'Salvar')])]);
      }
      return h('div', { class: 'rv-msg' + (isReply ? ' reply' : '') }, [
        h('div', { class: 'rv-by' }, [h('span', { class: 'rv-av' }, initials(x.by)), h('b', {}, x.by), h('span', { class: 'rv-sub' }, ' · ' + ago(x.at) + (x.editedAt ? ' · editado' : '')),
          h('span', { class: 'spacer' }),
          (mine(x) || isAdmin()) ? h('button', { class: 'rv-x', title: isReply ? 'Excluir resposta' : 'Excluir comentário', 'aria-label': 'Excluir', onclick: () => del(c, isReply ? x : null) }, '🗑') : null,
          !isReply && mine(x) ? h('button', { class: 'rv-x', title: 'Editar', 'aria-label': 'Editar', onclick: () => { editing = { id: c.id }; drawPanel(); } }, '✎') : null]),
        h('div', { class: 'rv-text' }, x.text)
      ]);
    };
    el.append(head);
    if (c.quote) el.append(h('blockquote', { class: 'rv-quote' }, c.quote));
    el.append(msg(c, false));
    c.replies.forEach((r) => el.append(msg(r, true)));
    if (c.resolved) el.append(h('div', { class: 'rv-sub', style: { margin: '4px 0 0' } }, `Resolvido por ${c.resolvedBy || '—'} · ${ago(c.resolvedAt)}`));
    if (replyTo === c.id) {
      const ta = h('textarea', { class: 'inp', rows: 2, maxlength: 4000, placeholder: 'Responder… (Ctrl+Enter envia)', oninput: (e) => (replyText = e.target.value) });
      ta.value = replyText;
      const send = async () => { if (!ta.value.trim()) return ta.focus(); if (await act({ op: 'reply', id: c.id, text: ta.value })) { replyTo = null; replyText = ''; drawPanel(); } };
      ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send(); } if (e.key === 'Escape') { e.stopPropagation(); replyTo = null; drawPanel(); } });
      setTimeout(() => ta.focus(), 20);
      el.append(h('div', { class: 'rv-reply' }, [ta, h('div', { class: 'rv-row' }, [h('span', { class: 'spacer' }), h('button', { class: 'btn btn-ghost btn-xs', onclick: () => { replyTo = null; drawPanel(); } }, 'Cancelar'), h('button', { class: 'btn btn-primary btn-xs', onclick: send }, 'Responder')])]));
    } else {
      el.append(h('div', { class: 'rv-acts' }, [
        h('button', { class: 'btn btn-ghost btn-xs', onclick: () => { replyTo = c.id; replyText = ''; drawPanel(); } }, '↩ Responder'),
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
    if (k === 'approved' && n && !(await BT.ui.modal.confirm(`Ainda há ${n} comentário(s) aberto(s). Marcar o book como aprovado mesmo assim?`, { okText: 'Aprovar' }))) return;
    act({ op: 'status', status: k });
  }

  /** Aviso no topo da janela de exportação. */
  function exportNote(closeExport) {
    if (!doc || docKey !== key()) return null;
    const n = openItems().length, st = doc.status;
    if (!n && st !== 'review') return null;
    const txt = n ? `Há ${n} comentário(s) de revisão aberto(s) neste book.` : 'Este book está "Em revisão".';
    return h('div', { class: 'rv-export' }, [h('span', {}, '💬 ' + txt + ' Eles não aparecem no arquivo exportado.'),
      h('button', { class: 'btn btn-ghost btn-xs', onclick: () => { closeExport && closeExport(); scope = 'all'; show = 'open'; openPanel(); } }, 'Ver comentários')]);
  }

  // book aberto/trocado: lê os comentários; mudou a seção: redesenha o painel
  BT.on('session:opened', () => { draft = null; replyTo = null; editing = null; load(true); });
  BT.on('route', () => { draft = null; if (open_) drawPanel(); setTimeout(decorate, 0); });
  BT.on('store:structure', () => setTimeout(decorate, 0));

  BT.editor.review = { open: openPanel, close: closePanel, toggle, compose, blockButton, sectionButton, decorate, exportNote, authorName, load, get doc() { return doc; } };
})(window.BT);
