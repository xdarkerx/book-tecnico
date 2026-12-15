/* ═══ Histórico de versões e revisão de cada book (servidor) ═══
 * Regras em js/core/book-history.js (as mesmas do modo navegador).
 * Banco (coleções simples, entram no backup e na troca de banco):
 *   book_versions       { _id: "cliente/ano/mes/area", checkedAt, list: [{ vid, at, kind, label, by, fp, sections, blocks, size, blobs }] }
 *   book_version_data   { _id: "cliente/ano/mes/area|vid", key, vid, state }   ← state sem as imagens (só o id delas)
 *   book_version_blobs  { _id: "cliente/ano/mes/area|id", key, id, data }     ← cada imagem uma vez só por book
 *   book_review         { _id: "cliente/ano/mes/area", status, statusBy, statusAt, items: [...] }
 * Uma imagem sai do banco quando nenhuma versão do book usa mais ela.
 */
const storage = require('./storage');
const H = require('../js/core/book-history');
const { keyOf, httpError } = require('./storage/common');

const IDX = 'book_versions', DATA = 'book_version_data', BLOBS = 'book_version_blobs', REVIEW = 'book_review';
const db = () => storage.api;
const who = (me) => (me ? { id: me.user.id, name: me.user.name || me.user.username, admin: me.user.role === 'admin' } : null);

// gravações do mesmo book uma de cada vez (duas abas salvando juntas não perdem uma versão nem um comentário,
// e a limpeza das imagens nunca apaga uma que outra gravação acabou de passar a usar)
const serial = H.serializer();

async function index(key) { return (await db().kvGet(IDX, key)) || { _id: key, list: [] }; }
async function current(params) { try { return await db().getBook(params); } catch (e) { if (e.status === 404) return null; throw e; } }

async function store(key, idx, st, meta) {
  const { v, state, blobs } = H.prepare(st, meta);
  const have = H.blobRefs(idx.list), added = [];
  try {
    for (const [id, data] of blobs) if (!have.has(id)) { await db().kvSet(BLOBS, `${key}|${id}`, { _id: `${key}|${id}`, key, id, data }); added.push(id); }
    await db().kvSet(DATA, `${key}|${v.vid}`, { _id: `${key}|${v.vid}`, key, vid: v.vid, state });
  } catch (e) { // não deixa imagens soltas para trás
    for (const id of added) { try { await db().kvDel(BLOBS, `${key}|${id}`); } catch (x) { /* fica para a limpeza */ } }
    throw e;
  }
  const { keep, drop } = H.prune([v, ...idx.list]);
  idx.list = keep;
  await db().kvSet(IDX, key, idx);
  await discard(key, keep, drop);
  return H.pub(v);
}
/** Apaga as versões de drop e as imagens que só elas usavam. */
async function discard(key, keep, drop) {
  for (const x of drop) await db().kvDel(DATA, `${key}|${x.vid}`);
  const live = H.blobRefs(keep);
  for (const id of H.blobRefs(drop)) if (!live.has(id)) await db().kvDel(BLOBS, `${key}|${id}`);
}

/** Antes de gravar o book: guarda o que está no banco, se a última cópia automática tem mais de 10 minutos. */
function beforeSave(params, me) {
  const k = keyOf(params);
  return serial(k.id, async () => {
    const idx = await index(k.id);
    const now = Date.now();
    if (!H.due(idx.list, now, idx.checkedAt)) return null;
    const prev = await current(params);
    if (!prev) return null; // book novo: nada para guardar
    if (idx.list[0] && idx.list[0].fp === H.fingerprint(prev)) { // igual à cópia mais nova: só anota a conferência para não reler o book a cada gravação
      idx.checkedAt = now; await db().kvSet(IDX, k.id, idx); return null;
    }
    return store(k.id, idx, prev, { kind: 'auto', by: (who(me) || {}).name || '' });
  });
}

/** Salva uma versão com nome (ou "antes de restaurar") do book como está no banco. */
function snapshot(params, body, me) {
  const k = keyOf(params);
  const kind = body && body.kind === 'restore' ? 'restore' : 'manual';
  return serial(k.id, async () => {
    const st = await current(params);
    if (!st) throw httpError(404, 'Book não encontrado.');
    const idx = await index(k.id);
    const label = String((body && body.label) || '').trim() || (kind === 'restore' ? 'Antes de restaurar' : 'Versão salva');
    return store(k.id, idx, st, { kind, label, by: (who(me) || {}).name || String((body && body.author) || '').slice(0, 80) });
  });
}

async function list(params) {
  const k = keyOf(params);
  const st = await current(params);
  return { current: st ? Object.assign({ fp: H.fingerprint(st), savedAt: st.savedAt || 0 }, H.summary(st)) : null, versions: (await index(k.id)).list.map(H.pub) };
}
async function get(params, vid) {
  const k = keyOf(params);
  const d = await db().kvGet(DATA, `${k.id}|${String(vid || '')}`);
  if (!d) throw httpError(404, 'Versão não encontrada (pode ter saído do histórico).');
  const blobs = new Map();
  for (const id of H.blobIds(d.state)) { const b = await db().kvGet(BLOBS, `${k.id}|${id}`); if (b && typeof b.data === 'string') blobs.set(id, b.data); }
  const info = (await index(k.id)).list.find((x) => x.vid === d.vid);
  return { vid: d.vid, state: H.unpack(d.state, blobs), info: info ? H.pub(info) : null };
}
function remove(params, vid) {
  const k = keyOf(params);
  return serial(k.id, async () => {
    const idx = await index(k.id);
    const i = idx.list.findIndex((x) => x.vid === vid);
    if (i < 0) throw httpError(404, 'Versão não encontrada.');
    const gone = idx.list.splice(i, 1);
    await db().kvSet(IDX, k.id, idx);
    await discard(k.id, idx.list, gone);
    return { ok: true };
  });
}

/** Limpeza periódica (junto com a da lixeira): cópias automáticas com mais de 90 dias saem também dos
 *  books que ninguém mais editou. Devolve quantas versões saíram. */
async function sweep(now = Date.now()) {
  let n = 0;
  for (const it of await db().kvList(IDX)) {
    const key = it && it._id;
    if (!key || !Array.isArray(it.list) || !H.prune(it.list, now).drop.length) continue;
    n += await serial(key, async () => {
      const idx = await index(key);
      const { keep, drop } = H.prune(idx.list, now);
      if (!drop.length) return 0;
      idx.list = keep;
      await db().kvSet(IDX, key, idx);
      await discard(key, keep, drop);
      return drop.length;
    });
  }
  return n;
}

// ── revisão ─────────────────────────────────────────────
async function review(params) { return H.normReview(await db().kvGet(REVIEW, keyOf(params).id)); }
function reviewOp(params, body, me) {
  const k = keyOf(params);
  return serial('r:' + k.id, async () => {
    // sem login no app, o nome vem do navegador (quem comenta escolhe como aparecer)
    const w = who(me) || { id: '', name: String((body && body.author) || '').slice(0, 80) || 'Anônimo', admin: true };
    const d = H.applyReview(await db().kvGet(REVIEW, k.id), body, w);
    const last = d.last; delete d.last;
    d._id = k.id;
    await db().kvSet(REVIEW, k.id, d);
    return Object.assign({}, d, { last });
  });
}

/** Book excluído de vez (lixeira esvaziada): o histórico (com as imagens) e os comentários dele vão junto. */
async function forget(key) {
  await serial(key, async () => {
    const idx = await db().kvGet(IDX, key);
    await discard(key, [], (idx && idx.list) || []);
    await db().kvDel(IDX, key);
  });
  await serial('r:' + key, () => db().kvDel(REVIEW, key));
}

module.exports = { beforeSave, snapshot, list, get, remove, review, reviewOp, forget, sweep, COLLECTIONS: [IDX, DATA, BLOBS, REVIEW] };
