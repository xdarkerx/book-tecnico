/* ═══ 🕘 Histórico de versões do book (📁 Arquivo › Histórico de versões) ═══
 * - Lista as cópias guardadas: automáticas (antes de cada rodada de edição, no máximo a cada 10 min),
 *   salvas com nome e "antes de restaurar".
 * - Compara uma versão com o book atual, ou duas versões entre si (marque duas e clique em Comparar).
 * - Restaurar troca o conteúdo do book pela versão: antes guarda o atual como "Antes de restaurar",
 *   e dá para desfazer com Ctrl+Z.
 * - O histórico é ligado por cliente (👤 Cliente › 🕘 Histórico; padrão: desligado). Desligado, nada novo é
 *   guardado, mas as versões que já existiam continuam aqui para comparar e restaurar.
 * Regras em js/core/book-history.js; comparação em js/core/book-diff.js.
 */
(function (BT) {
  const h = BT.h;
  const S = () => BT.store;
  const KIND = { auto: ['Automática', 'vk-auto'], manual: ['Com nome', 'vk-manual'], restore: ['Antes de restaurar', 'vk-restore'] };
  const when = (ts) => new Date(ts).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const size = (n) => (n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');
  const key = () => S().sessionId;
  const nameOf = (v) => (v.label ? `"${v.label}"` : `versão de ${when(v.at)}`);
  const author = () => (BT.auth && BT.auth.user ? '' : BT.editor.review ? BT.editor.review.authorName() : '');
  /** Versão guardada no formato atual do book (uma versão antiga pode ser de antes de uma mudança de formato). */
  const current = (st) => S().migrate(JSON.parse(JSON.stringify(st)));

  const client = () => ({ slug: BT.api.keyOf(key()).cliente, nome: (S().state.meta || {}).cliente || BT.api.keyOf(key()).cliente });

  /** Histórico desligado para o cliente: explica e oferece ligar (ou onde ligar). */
  async function offerEnable() {
    const c = client(), can = BT.editor.client.canToggle();
    const msg = `O histórico de versões está desligado para o cliente ${c.nome}. ` + (can ? 'Ligar agora? Daí em diante as cópias passam a ser guardadas.' : 'Faça login e ligue em 👤 Cliente › 🕘 Histórico.');
    if (!can) { BT.ui.toast(msg, { ms: 7000 }); return false; }
    if (!(await BT.ui.modal.confirm(msg, { okText: '🕘 Ligar o histórico', title: 'Histórico de versões' }))) return false;
    return !!((await BT.editor.client.setVersions(c, true)) || {}).versions;
  }

  function needBook() {
    if (key()) return true;
    BT.ui.toast('Abra um book para ver o histórico de versões.');
    return false;
  }

  async function saveNamed(label) {
    if (!needBook()) return null;
    if (label == null) {
      label = await BT.ui.modal.prompt({ title: '📌 Salvar versão com nome', label: 'Nome da versão (ex.: "Enviado ao cliente", "Antes da revisão")', placeholder: 'Enviado ao cliente', okText: 'Salvar versão' });
      if (label == null) return null;
    }
    const once = async () => { await S().saveNow(); return BT.api.saveVersion(key(), { label: String(label).trim(), author: author() }); };
    try {
      let v;
      try { v = await once(); }
      catch (e) { if (e.status !== 409 || !(await offerEnable())) throw e; v = await once(); } // desligado para o cliente
      BT.ui.toast(`Versão ${nameOf(v)} salva ✓`, { type: 'ok' });
      return v;
    } catch (e) { if (e.status !== 409) BT.ui.toast('Não foi possível salvar a versão: ' + e.message, { type: 'err' }); return null; }
  }

  async function open() {
    if (!needBook()) return;
    await S().saveNow();
    const listEl = h('div', { class: 'vh-list' }, h('div', { class: 'muted' }, 'Carregando…'));
    const picked = new Set();
    const cmpBtn = h('button', { class: 'btn btn-sec btn-sm', disabled: true, onclick: () => compareTwo() }, '⇄ Comparar as 2 marcadas');
    const nameIn = h('input', { class: 'inp inp-sm', placeholder: 'Nome da versão (ex.: Enviado ao cliente)', maxlength: 120, onkeydown: (e) => { if (e.key === 'Enter') saveBtn.click(); } });
    const saveBtn = h('button', { class: 'btn btn-primary btn-sm', onclick: async () => { saveBtn.disabled = true; if (await saveNamed(nameIn.value || 'Versão salva')) { nameIn.value = ''; await load(); } saveBtn.disabled = false; } }, '📌 Salvar versão agora');
    const intro = h('p', { class: 'muted', style: { margin: '0 0 10px', lineHeight: '1.55' } }, '');
    const saveRow = h('div', { class: 'vh-save' }, [nameIn, saveBtn]);
    const offBox = h('div', { class: 'vh-off', hidden: true });
    const m = BT.ui.modal.open({
      title: '🕘 Histórico de versões', size: 'lg',
      body: [offBox, intro, saveRow, listEl],
      footer: [h('span', { class: 'muted', style: { fontSize: '12px' } }, 'Marque duas versões para comparar entre si.'), h('span', { class: 'spacer' }), cmpBtn, h('button', { class: 'btn btn-ghost btn-sm', onclick: () => m.close() }, 'Fechar')]
    });
    let data = { versions: [], current: null, enabled: true };
    function drawOff() {
      const off = data.enabled === false;
      const c0 = data.cfg || BT.bookHistory.HIST_DEF;
      intro.textContent = `Uma cópia do book é guardada sozinha antes de cada rodada de edição (no máximo a cada ${c0.every} minutos). Ficam as ${c0.auto} automáticas mais recentes, de até ${c0.days} dias, e as ${c0.named} com nome mais recentes. Para voltar só uma parte do book, use 🧩 Recuperar itens.`;
      offBox.hidden = !off; intro.hidden = off; saveRow.hidden = off;
      if (!off) return;
      const c = client(), can = BT.editor.client.canToggle();
      offBox.innerHTML = '';
      offBox.append(
        h('div', {}, [h('b', {}, `Histórico de versões desligado para ${c.nome}.`), ' Nenhuma cópia nova é guardada' + (data.versions.length ? '; as versões que já existiam continuam abaixo.' : '.')]),
        can ? h('button', { class: 'btn btn-primary btn-sm', onclick: async (e) => { e.target.disabled = true; if (await BT.editor.client.setVersions(c, true)) await load(); else e.target.disabled = false; } }, '🕘 Ligar para este cliente')
          : h('span', { class: 'muted' }, 'Faça login e ligue em 👤 Cliente › 🕘 Histórico.')
      );
    }

    async function load() {
      try { data = await BT.api.listVersions(key()); }
      catch (e) { listEl.innerHTML = ''; listEl.append(h('div', { class: 'err-box' }, 'Não foi possível ler o histórico: ' + e.message)); return; }
      picked.forEach((vid) => { if (!data.versions.some((v) => v.vid === vid)) picked.delete(vid); });
      drawOff();
      draw();
    }
    function draw() {
      listEl.innerHTML = '';
      cmpBtn.disabled = picked.size !== 2;
      const cur = data.current;
      listEl.append(h('div', { class: 'vh-row vh-cur' }, [
        h('span', { class: 'vh-chk' }),
        h('div', { class: 'vh-main' }, [h('b', {}, 'Book atual'), h('div', { class: 'vh-sub' }, cur ? `${cur.sections} seção(ões) · ${cur.blocks} bloco(s) · ${size(cur.size)} · salvo ${cur.savedAt ? when(cur.savedAt) : '—'}` : 'ainda não salvo')]),
        h('span', { class: 'vk vk-cur' }, 'Aberto agora')
      ]));
      if (!data.versions.length && data.enabled === false) return;
      if (!data.versions.length) { listEl.append(h('div', { class: 'vh-empty' }, 'Nenhuma versão guardada ainda. A primeira cópia automática aparece quando o book for editado de novo. Você também pode salvar uma versão com nome acima.')); return; }
      const ro = S().readOnly;
      for (const v of data.versions) {
        const [kl, kc] = KIND[v.kind] || KIND.auto;
        const chk = h('input', { type: 'checkbox', checked: picked.has(v.vid), 'aria-label': 'Marcar para comparar', onchange: (e) => { if (e.target.checked) { if (picked.size >= 2) { const first = picked.values().next().value; picked.delete(first); } picked.add(v.vid); } else picked.delete(v.vid); draw(); } });
        const same = cur && cur.fp === v.fp;
        listEl.append(h('div', { class: 'vh-row' }, [
          h('label', { class: 'vh-chk' }, chk),
          h('div', { class: 'vh-main' }, [
            h('b', {}, v.label || when(v.at)),
            h('div', { class: 'vh-sub' }, [v.label ? when(v.at) + ' · ' : '', v.by ? `por ${v.by} · ` : '', `${v.sections} seção(ões) · ${v.blocks} bloco(s) · ${size(v.size)}`, same ? ' · igual ao atual' : ''].join(''))
          ]),
          h('span', { class: 'vk ' + kc }, kl),
          h('div', { class: 'vh-act' }, [
            h('button', { class: 'btn btn-ghost btn-xs', disabled: same, title: same ? 'Igual ao book atual' : 'O que mudou desta versão até o book atual', onclick: () => compareWithCurrent(v) }, '⇄ Comparar com o atual'),
            h('button', { class: 'btn btn-ghost btn-xs', disabled: ro || same, title: ro ? 'Book aberto só para leitura' : 'Voltar o book para esta versão', onclick: () => restore(v, m, data.enabled !== false) }, '↺ Restaurar'),
            h('button', { class: 'btn btn-sec btn-xs', disabled: ro || same, title: ro ? 'Book aberto só para leitura' : 'Trazer só alguns itens desta versão, sem mexer no resto', onclick: () => recover(v, m, data.enabled !== false) }, '🧩 Recuperar itens…'),
            h('button', { class: 'mini-btn', title: 'Excluir esta versão do histórico', disabled: ro, onclick: async () => {
              if (!(await BT.ui.modal.confirm(`Excluir a versão ${nameOf(v)} do histórico?`, { okText: 'Excluir', danger: true }))) return;
              try { await BT.api.deleteVersion(key(), v.vid); await load(); } catch (e) { BT.ui.toast(e.message, { type: 'err' }); }
            } }, '🗑')
          ])
        ]));
      }
    }
    async function compareWithCurrent(v) {
      try {
        await S().saveNow();
        const old = await BT.api.getVersion(key(), v.vid);
        showDiff(current(old.state), S().state, `${v.label || when(v.at)}`, 'Book atual');
      } catch (e) { BT.ui.toast(e.message, { type: 'err' }); }
    }
    async function compareTwo() {
      const [a, b] = data.versions.filter((v) => picked.has(v.vid)).sort((x, y) => x.at - y.at);
      try {
        const [va, vb] = await Promise.all([BT.api.getVersion(key(), a.vid), BT.api.getVersion(key(), b.vid)]);
        showDiff(current(va.state), current(vb.state), a.label || when(a.at), b.label || when(b.at));
      } catch (e) { BT.ui.toast(e.message, { type: 'err' }); }
    }
    load();
  }

  /** Janela "o que mudou" de antes → depois. */
  function showDiff(before, after, nameA, nameB) {
    const d = BT.bookDiff.diff(before, after);
    const body = [h('div', { class: 'vd-head' }, [h('span', { class: 'vd-a' }, nameA), ' → ', h('span', { class: 'vd-b' }, nameB), h('span', { class: 'muted' }, ` · ${d.total} mudança(s)`)])];
    if (!d.total) body.push(h('div', { class: 'vh-empty' }, 'Nenhuma diferença de conteúdo entre as duas.'));
    if (d.meta.length) body.push(h('div', { class: 'vd-sec' }, [h('div', { class: 'vd-where' }, '🏷️ Capa & Cliente'),
      ...d.meta.map((x) => h('div', { class: 'vd-item vd-changed' }, [h('b', {}, x.label + ': '), h('del', {}, x.before), ' → ', h('ins', {}, x.after)]))]));
    const byWhere = new Map();
    d.items.forEach((x) => { if (!byWhere.has(x.where)) byWhere.set(x.where, []); byWhere.get(x.where).push(x); });
    const TAG = { added: ['＋', 'Adicionado'], removed: ['－', 'Removido'], changed: ['✎', 'Alterado'], moved: ['↪', 'Movido'] };
    for (const [where, list] of byWhere) {
      body.push(h('div', { class: 'vd-sec' }, [h('div', { class: 'vd-where' }, where), ...list.map((x) => h('div', { class: 'vd-item vd-' + x.kind }, [
        h('div', {}, [h('span', { class: 'vd-tag', title: TAG[x.kind][1] }, TAG[x.kind][0]), ' ', h('b', {}, x.what)]),
        x.details.length ? h('ul', { class: 'vd-det' }, x.details.map((t) => h('li', {}, t))) : null,
        x.words ? h('div', { class: 'vd-words' }, x.words.map((w) => (w.t === '=' ? document.createTextNode(w.s) : h(w.t === '+' ? 'ins' : 'del', {}, w.s)))) : null
      ]))]));
    }
    const m = BT.ui.modal.open({ title: '⇄ O que mudou', size: 'lg', body: h('div', { class: 'vd' }, body), footer: [h('span', { class: 'spacer' }), h('button', { class: 'btn btn-ghost btn-sm', onclick: () => m.close() }, 'Fechar')] });
    return d;
  }

  async function restore(v, listModal, keeps = true) {
    if (S().readOnly) return;
    const how = keeps ? 'O book como está agora fica guardado no histórico ("Antes de restaurar"), e Ctrl+Z também desfaz.' : 'Com o histórico desligado para este cliente, o book como está agora não fica guardado: só o Ctrl+Z desfaz.';
    if (!(await BT.ui.modal.confirm(`Voltar o book para a versão ${nameOf(v)}? ${how}`, { okText: '↺ Restaurar', title: 'Restaurar versão' }))) return;
    try {
      await S().saveNow();
      const got = await BT.api.getVersion(key(), v.vid);
      await BT.api.saveVersion(key(), { kind: 'restore', label: `Antes de restaurar ${nameOf(v)}`, author: author() });
      applyState(got.state);
      await S().saveNow();
      if (listModal) listModal.close();
      BT.ui.toast(`Book restaurado para ${nameOf(v)} ✓ (Ctrl+Z desfaz)`, { type: 'ok', ms: 6000 });
    } catch (e) { BT.ui.toast('Não foi possível restaurar: ' + e.message, { type: 'err' }); }
  }

  /** 🧩 Recuperar itens: escolhe o que volta da versão (excluído ou alterado); o resto do book fica como está. */
  async function recover(v, listModal, keeps = true) {
    if (S().readOnly) return;
    let old;
    try { await S().saveNow(); old = current((await BT.api.getVersion(key(), v.vid)).state); } catch (e) { BT.ui.toast(e.message, { type: 'err' }); return; }
    const book = key(), items = BT.bookRecover.plan(old, S().state), sel = new Set();
    let q = '', only = '', copy = false;
    const norm = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const shown = () => items.filter((x) => (!only || x.state === only) && (!q || norm([x.where, x.what, ...x.details].join(' ')).includes(norm(q))));
    const list = h('div', { class: 'vr-list' });
    const btn = h('button', { class: 'btn btn-primary btn-sm', onclick: () => go() }, 'Recuperar');
    const upd = () => { btn.disabled = !sel.size; btn.textContent = sel.size ? `Recuperar ${sel.size} ${sel.size === 1 ? 'item' : 'itens'}` : 'Recuperar'; allBtn.textContent = shown().length && shown().every((x) => sel.has(x.id)) ? 'Desmarcar todos' : 'Marcar todos'; copyBox.hidden = ![...sel].some((id) => items.some((x) => x.id === id && x.kind === 'block' && x.state === 'changed')); };
    const TAG = { deleted: ['Excluído', 'vr-del'], changed: ['Alterado', 'vr-chg'] };
    const draw = () => {
      const by = new Map(); shown().forEach((x) => { if (!by.has(x.where)) by.set(x.where, []); by.get(x.where).push(x); });
      list.replaceChildren(...(by.size ? [...by].map(([where, l]) => h('div', { class: 'vd-sec' }, [h('div', { class: 'vd-where' }, where), ...l.map((x) => h('label', { class: 'vr-item' }, [
        h('input', { type: 'checkbox', checked: sel.has(x.id), onchange: (e) => { e.target.checked ? sel.add(x.id) : sel.delete(x.id); upd(); } }),
        h('div', { class: 'vd' }, [h('div', {}, [h('span', { class: 'vk ' + TAG[x.state][1] }, TAG[x.state][0]), ' ', h('b', {}, x.what)]),
          x.details.length ? h('ul', { class: 'vd-det' }, x.details.map((t) => h('li', {}, t))) : null,
          x.words ? h('div', { class: 'vd-words' }, x.words.map((w) => (w.t === '=' ? document.createTextNode(w.s) : h(w.t === '+' ? 'ins' : 'del', {}, w.s)))) : null])]))]))
        : [h('div', { class: 'vh-empty' }, items.length ? 'Nenhum item com esse filtro.' : 'O book atual não perdeu nem mudou nada que esteja nesta versão.')]));
      upd();
    };
    const allBtn = h('button', { type: 'button', class: 'btn btn-ghost btn-sm', onclick: () => { const l = shown(), on = !l.every((x) => sel.has(x.id)); l.forEach((x) => (on ? sel.add(x.id) : sel.delete(x.id))); draw(); } }, 'Marcar todos');
    const cnt = (s) => items.filter((x) => x.state === s).length;
    const copyBox = h('div', { class: 'vr-copy', hidden: true }, [h('span', {}, 'Blocos alterados:'), h('div', { class: 'cprow' }, BT.ui.opt.radios([[false, 'Trocar o atual pelo da versão'], [true, 'Manter o atual e trazer o da versão logo abaixo']], copy, (x) => { copy = x; }, 'vr-copy'))]);
    const m = BT.ui.modal.open({ title: `🧩 Recuperar itens: ${v.label || when(v.at)}`, size: 'lg', body: [
      h('p', { class: 'muted', style: { margin: '0 0 10px', lineHeight: '1.55' } }, 'Marque o que volta desta versão. O que você não marcar fica como está hoje. No texto, em verde o que volta e riscado o que sai.'),
      h('div', { class: 'vr-bar' }, [h('input', { class: 'inp', type: 'search', placeholder: '🔎 Buscar por seção, bloco ou texto', 'aria-label': 'Buscar item', oninput: (e) => { q = e.target.value; draw(); } }),
        h('select', { class: 'inp', 'aria-label': 'Mostrar', onchange: (e) => { only = e.target.value; draw(); } }, [['', `Tudo (${items.length})`], ['deleted', `Só excluídos (${cnt('deleted')})`], ['changed', `Só alterados (${cnt('changed')})`]].map(([k, l]) => h('option', { value: k }, l))), allBtn]),
      list, copyBox],
      footer: [h('span', { class: 'spacer' }), h('button', { class: 'btn btn-ghost btn-sm', onclick: () => m.close() }, 'Cancelar'), btn] });
    draw();
    async function go() {
      if (key() !== book || S().readOnly) return BT.ui.toast('O book aberto mudou ou está só para leitura. Abra a versão de novo.', { type: 'err' });
      btn.disabled = true;
      try {
        await BT.api.saveVersion(book, { kind: 'restore', label: `Antes de recuperar ${sel.size} ${sel.size === 1 ? 'item' : 'itens'} de ${nameOf(v)}`.slice(0, 120), author: author() });
        let done = 0;
        S().commit((st) => { done = BT.bookRecover.apply(st, old, sel, { copy }); }, 'version');
        await S().saveNow();
        m.close(); if (listModal) listModal.close();
        BT.ui.toast(`${done} ${done === 1 ? 'item recuperado' : 'itens recuperados'} ✓${keeps ? '' : ' (o histórico está desligado: só o Desfazer volta atrás)'}`, { type: 'ok', ms: 8000, action: () => BT.history.undo() });
      } catch (e) { BT.ui.toast('Não foi possível recuperar: ' + e.message, { type: 'err' }); upd(); }
    }
  }

  /** Troca o conteúdo do book aberto (a tela aberta, o GUID e a data de criação continuam). */
  function applyState(src) {
    const fresh = current(src);
    S().commit((st) => {
      const keep = { ui: st.ui, guid: st.guid, createdAt: st.createdAt, savedAt: st.savedAt };
      Object.keys(st).forEach((k) => delete st[k]);
      Object.assign(st, fresh, keep);
      if (st.guid === undefined) delete st.guid;
    }, 'version');
    const r = S().state.ui && S().state.ui.route;
    if (r && r !== 'cover' && !S().findSection(r)) BT.editor.router.go('cover');
  }

  BT.editor.versions = { open, saveNamed, showDiff, applyState, recover };
})(window.BT);
