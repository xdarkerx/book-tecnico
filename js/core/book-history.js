/* ═══ Histórico de versões e revisão (comentários) de um book — regras comuns ═══
 * Usado pelo servidor (server/book-history.js) e pelo navegador sem servidor (js/core/api.js),
 * para que as duas formas de guardar sigam as mesmas regras.
 *
 * Versões: o servidor guarda sozinho uma cópia do book antes de gravar por cima, no máximo uma a cada
 * 10 minutos (AUTO_EVERY). Assim sempre dá para voltar ao book como estava antes de uma rodada de edição.
 * Também dá para salvar uma versão com nome ("Enviado ao cliente"). Ficam as 30 automáticas mais novas
 * (de até 90 dias) e as 30 com nome mais novas.
 * Imagens e textos grandes (pack/unpack) são guardados uma vez só por book, à parte, e cada versão só
 * aponta para eles: 60 versões de um book com fotos não viram 60 cópias das fotos no banco e no backup.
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
  const KEEP_AUTO_DAYS = 90;                         // cópias automáticas mais velhas que isso saem do histórico
  const BLOB_MIN = 8192;                             // a partir deste tamanho o texto (imagem) fica guardado à parte
  const BLOB_TAG = '\u0001bt-blob:';
  const BLOB_RE = /^\u0001bt-blob:([0-9a-z]+-[0-9a-z]+)$/;
  const MAX_TEXT = 4000, MAX_QUOTE = 400, MAX_COMMENTS = 500, MAX_REPLIES = 100;
  const STATUS = { draft: 'Rascunho', review: 'Em revisão', approved: 'Aprovado' };

  /** O que conta como conteúdo do book (sem hora de gravação nem a tela aberta). */
  function content(st) {
    const o = {};
    Object.keys(st || {}).sort().forEach((k) => { if (k !== 'savedAt' && k !== 'ui') o[k] = st[k]; });
    return JSON.stringify(o);
  }
  /** Dois hashes FNV-1a de 32 bits + tamanho: só serve para saber se mudou / achar o igual (não é segurança). */
  function hash(s) {
    let a = 0x811c9dc5, b = 0x01000193 ^ s.length;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      a = Math.imul(a ^ c, 16777619) >>> 0;
      b = Math.imul(b ^ c, 2246822519) >>> 0;
    }
    return a.toString(36) + b.toString(36) + '-' + s.length.toString(36);
  }
  /** Impressão digital do conteúdo do book. */
  const fingerprint = (st) => hash(content(st));
  function summary(st) {
    const arr = (x) => (Array.isArray(x) ? x : []);
    let sections = 0, blocks = 0;
    for (const g of arr(st && st.groups)) for (const s of arr(g && g.sections)) { sections++; blocks += arr(s && s.blocks).length; }
    return { sections, blocks, size: content(st).length };
  }
  const isAuto = (v) => v.kind === 'auto';
  /** Precisa guardar uma cópia automática antes desta gravação? */
  function due(list, now, checkedAt) {
    const a = (list || []).find(isAuto);
    if (!a && !checkedAt) return true;
    return now - Math.max(a ? a.at : 0, Number(checkedAt) || 0) >= AUTO_EVERY;
  }
  /** Ordena (mais nova primeiro) e separa o que sai: devolve { keep, drop }.
   *  Automáticas: as 30 mais novas, desde que tenham menos de 90 dias. Com nome: as 30 mais novas. */
  function prune(list, now = Date.now()) {
    const sorted = (list || []).slice().sort((x, y) => y.at - x.at);
    const old = now - KEEP_AUTO_DAYS * 86400000;
    let na = 0, nn = 0;
    const keep = [], drop = [];
    for (const v of sorted) {
      if (isAuto(v)) (v.at >= old && na++ < KEEP_AUTO ? keep : drop).push(v);
      else (nn++ < KEEP_NAMED ? keep : drop).push(v);
    }
    return { keep, drop };
  }

  // ── Imagens guardadas uma vez só ──────────────────────
  /** Tira do estado os textos grandes (imagens em data:…): devolve { state, blobs: Map(id → texto) }.
   *  No lugar de cada um fica BLOB_TAG + id. Um texto que já comece com BLOB_TAG também vai à parte,
   *  para que unpack devolva exatamente o original. */
  function pack(st) {
    const blobs = new Map();
    const walk = (x) => {
      if (typeof x === 'string') {
        if (x.length < BLOB_MIN && !x.startsWith(BLOB_TAG)) return x;
        const id = hash(x); blobs.set(id, x); return BLOB_TAG + id;
      }
      if (Array.isArray(x)) return x.map(walk);
      if (x && typeof x === 'object') { const o = {}; for (const k of Object.keys(x)) o[k] = walk(x[k]); return o; }
      return x;
    };
    return { state: walk(st), blobs };
  }
  /** Ids das imagens que um estado guardado (pack) usa. */
  function blobIds(packed) {
    const out = new Set();
    const walk = (x) => {
      if (typeof x === 'string') { const m = BLOB_RE.exec(x); if (m) out.add(m[1]); }
      else if (Array.isArray(x)) x.forEach(walk);
      else if (x && typeof x === 'object') for (const k of Object.keys(x)) walk(x[k]);
    };
    walk(packed);
    return out;
  }
  /** Devolve o estado completo. blobs: Map(id → texto); uma imagem que falte vira texto vazio. */
  function unpack(packed, blobs) {
    const walk = (x) => {
      if (typeof x === 'string') { const m = BLOB_RE.exec(x); return m ? (blobs.has(m[1]) ? blobs.get(m[1]) : '') : x; }
      if (Array.isArray(x)) return x.map(walk);
      if (x && typeof x === 'object') { const o = {}; for (const k of Object.keys(x)) o[k] = walk(x[k]); return o; }
      return x;
    };
    return walk(packed);
  }
  /** Imagens usadas pelas versões da lista (cada entrada do índice anota as suas em .blobs). */
  function blobRefs(list) {
    const out = new Set();
    for (const v of list || []) for (const id of v.blobs || []) out.add(id);
    return out;
  }
  /** Entrada do índice + estado para gravar (sem as imagens) + imagens: { v, state, blobs }. */
  function prepare(st, meta, now = Date.now()) {
    const v = entry(st, meta, now);
    const p = pack(st);
    if (p.blobs.size) v.blobs = [...p.blobs.keys()];
    return { v, state: p.state, blobs: p.blobs };
  }
  /** A entrada como o navegador vê (sem a lista interna de imagens). */
  const pub = (v) => { const o = Object.assign({}, v); delete o.blobs; return o; };
  /** Fila por chave: as gravações do mesmo book acontecem uma de cada vez, na ordem. */
  function serializer() {
    const chains = new Map();
    return function serial(key, fn) {
      const prev = chains.get(key) || Promise.resolve();
      const run = prev.then(fn, fn);
      const tail = run.catch(() => {});
      chains.set(key, tail);
      tail.then(() => { if (chains.get(key) === tail) chains.delete(key); });
      return run;
    };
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

  return { AUTO_EVERY, KEEP_AUTO, KEEP_NAMED, KEEP_AUTO_DAYS, BLOB_MIN, STATUS, KINDS, content, hash, fingerprint, summary, due, prune, entry,
    pack, unpack, blobIds, blobRefs, prepare, pub, serializer, emptyReview, normReview, applyReview, openCount };
});
