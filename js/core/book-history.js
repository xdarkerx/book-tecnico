/* ═══ Histórico de versões e revisão (comentários) de um book — regras comuns ═══
 * Usado pelo servidor (server/book-history.js) e pelo navegador sem servidor (js/core/api.js),
 * para que as duas formas de guardar sigam as mesmas regras.
 *
 * Versões: o servidor guarda sozinho uma cópia do book antes de gravar por cima, no máximo uma a cada
 * 10 minutos (AUTO_EVERY). Assim sempre dá para voltar ao book como estava antes de uma rodada de edição.
 * Também dá para salvar uma versão com nome ("Enviado ao cliente"). Ficam as 30 automáticas mais novas
 * e as 30 com nome mais novas.
 *
 * Revisão: comentários presos a uma seção ou a um bloco, com trecho citado, respostas e "resolvido";
 * e a situação do book (rascunho, em revisão, aprovado). Ficam fora do book: comentar não muda o book,
 * funciona mesmo com o book aberto por outra pessoa e nunca aparece no PDF, Word ou HTML.
 */
(function (root, factory) {
  const H = factory();
  if (typeof module === 'object' && module.exports) module.exports = H;
  else root.BT.bookHistory = H;
})(typeof self !== 'undefined' ? self : this, function () {
  const AUTO_EVERY = 10 * 60 * 1000;
  const KEEP_AUTO = 30, KEEP_NAMED = 30;
  const MAX_TEXT = 4000, MAX_QUOTE = 400, MAX_COMMENTS = 500, MAX_REPLIES = 100;
  const STATUS = { draft: 'Rascunho', review: 'Em revisão', approved: 'Aprovado' };

  /** O que conta como conteúdo do book (sem hora de gravação nem a tela aberta). */
  function content(st) {
    const o = {};
    Object.keys(st || {}).sort().forEach((k) => { if (k !== 'savedAt' && k !== 'ui') o[k] = st[k]; });
    return JSON.stringify(o);
  }
  /** Impressão digital do conteúdo: dois FNV-1a de 32 bits + tamanho (só para saber se mudou). */
  function fingerprint(st) {
    const s = content(st);
    let a = 0x811c9dc5, b = 0x01000193 ^ s.length;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      a = Math.imul(a ^ c, 16777619) >>> 0;
      b = Math.imul(b ^ c, 2246822519) >>> 0;
    }
    return a.toString(36) + b.toString(36) + '-' + s.length.toString(36);
  }
  function summary(st) {
    let sections = 0, blocks = 0;
    for (const g of (st && st.groups) || []) for (const s of g.sections || []) { sections++; blocks += (s.blocks || []).length; }
    return { sections, blocks, size: content(st).length };
  }
  const isAuto = (v) => v.kind === 'auto';
  /** Precisa guardar uma cópia automática antes desta gravação? */
  function due(list, now, checkedAt) {
    const a = (list || []).find(isAuto);
    if (!a && !checkedAt) return true;
    return now - Math.max(a ? a.at : 0, Number(checkedAt) || 0) >= AUTO_EVERY;
  }
  /** Ordena (mais nova primeiro) e separa o que sai: devolve { keep, drop }. */
  function prune(list) {
    const sorted = (list || []).slice().sort((x, y) => y.at - x.at);
    let na = 0, nn = 0;
    const keep = [], drop = [];
    for (const v of sorted) {
      if (isAuto(v)) (na++ < KEEP_AUTO ? keep : drop).push(v);
      else (nn++ < KEEP_NAMED ? keep : drop).push(v);
    }
    return { keep, drop };
  }
  const newId = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const KINDS = { auto: 'Automática', manual: 'Salva com nome', restore: 'Antes de restaurar' };
  /** Entrada nova do índice de versões para o estado st. */
  function entry(st, { kind = 'auto', label = '', by = '' } = {}, now = Date.now()) {
    return Object.assign({ vid: newId('v'), at: now, kind: KINDS[kind] ? kind : 'auto', label: clip(label, 120), by: clip(by, 120), fp: fingerprint(st), savedAt: (st && st.savedAt) || 0 }, summary(st));
  }

  // ── Revisão ───────────────────────────────────────────
  const clip = (s, n) => String(s == null ? '' : s).replace(/\s+$/, '').slice(0, n);
  const one = (s, n) => clip(String(s == null ? '' : s).replace(/[\r\n\t]+/g, ' ').trim(), n);
  const okId = (s) => typeof s === 'string' && /^[\w:.-]{1,80}$/.test(s);
  const err = (status, msg) => Object.assign(new Error(msg), { status });
  function emptyReview() { return { status: 'draft', statusBy: '', statusAt: 0, items: [] }; }
  function normReview(doc) {
    const d = Object.assign(emptyReview(), doc || {});
    if (!STATUS[d.status]) d.status = 'draft';
    d.items = Array.isArray(d.items) ? d.items : [];
    return d;
  }
  /**
   * Aplica uma ação de revisão. who = { id, name, admin }.
   *  add     { sec, blk?, quote?, text, where? }      reply   { id, text }
   *  resolve { id }  reopen { id }   edit { id, text }  delete { id, rid? }
   *  status  { status: draft|review|approved }
   * Devolve o documento alterado (o mesmo objeto). Erro com .status 400/403/404.
   */
  function applyReview(doc, op, who, now = Date.now()) {
    const d = normReview(doc);
    op = op || {};
    const name = one(who && who.name, 80) || 'Anônimo';
    const uid = (who && who.id) || '';
    const mine = (x) => (uid ? x.byId === uid : x.by === name);
    const find = (id) => { const c = d.items.find((x) => x.id === id); if (!c) throw err(404, 'Comentário não encontrado (pode ter sido excluído).'); return c; };
    const text = () => { const t = clip(op.text, MAX_TEXT).trim(); if (!t) throw err(400, 'Escreva o comentário.'); return t; };
    switch (op.op) {
      case 'add': {
        if (!okId(op.sec)) throw err(400, 'Seção inválida.');
        if (op.blk != null && op.blk !== '' && !okId(op.blk)) throw err(400, 'Bloco inválido.');
        if (d.items.length >= MAX_COMMENTS) throw err(400, 'Este book já tem comentários demais: exclua os resolvidos.');
        const c = { id: newId('c'), sec: op.sec, blk: op.blk || '', where: one(op.where, 200), quote: one(op.quote, MAX_QUOTE), text: text(), by: name, byId: uid, at: now, resolved: false, replies: [] };
        d.items.push(c);
        d.last = c.id;
        return d;
      }
      case 'reply': {
        const c = find(op.id);
        if (c.replies.length >= MAX_REPLIES) throw err(400, 'Respostas demais neste comentário.');
        c.replies.push({ id: newId('r'), text: text(), by: name, byId: uid, at: now });
        if (c.resolved) { c.resolved = false; c.resolvedBy = ''; c.resolvedAt = 0; }
        return d;
      }
      case 'resolve': case 'reopen': {
        const c = find(op.id);
        c.resolved = op.op === 'resolve';
        c.resolvedBy = c.resolved ? name : ''; c.resolvedAt = c.resolved ? now : 0;
        return d;
      }
      case 'edit': {
        const c = find(op.id);
        if (!mine(c)) throw err(403, 'Só quem escreveu pode editar o comentário.');
        c.text = text(); c.editedAt = now;
        return d;
      }
      case 'delete': {
        const c = find(op.id);
        if (op.rid) {
          const i = c.replies.findIndex((r) => r.id === op.rid);
          if (i < 0) throw err(404, 'Resposta não encontrada.');
          if (!mine(c.replies[i]) && !(who && who.admin)) throw err(403, 'Só quem escreveu (ou um administrador) pode excluir.');
          c.replies.splice(i, 1);
        } else {
          if (!mine(c) && !(who && who.admin)) throw err(403, 'Só quem escreveu (ou um administrador) pode excluir.');
          d.items.splice(d.items.indexOf(c), 1);
        }
        return d;
      }
      case 'status': {
        if (!STATUS[op.status]) throw err(400, 'Situação inválida.');
        d.status = op.status; d.statusBy = name; d.statusAt = now;
        return d;
      }
      default: throw err(400, 'Ação de revisão desconhecida.');
    }
  }
  const openCount = (doc) => normReview(doc).items.filter((c) => !c.resolved).length;

  return { AUTO_EVERY, KEEP_AUTO, KEEP_NAMED, STATUS, KINDS, content, fingerprint, summary, due, prune, entry, emptyReview, normReview, applyReview, openCount };
});
