/* ═══ Histórico de versões e revisão de cada book (servidor) ═══
 * Regras em js/core/book-history.js (as mesmas do modo navegador).
 * Banco (coleções simples, entram no backup e na troca de banco):
 *   book_versions      { _id: "cliente/ano/mes/area", list: [{ vid, at, kind, label, by, fp, sections, blocks, size }] }
 *   book_version_data  { _id: "cliente/ano/mes/area|vid", key, vid, state }
 *   book_review        { _id: "cliente/ano/mes/area", status, statusBy, statusAt, items: [...] }
 */
const storage = require('./storage');
const H = require('../js/core/book-history');
const { keyOf, httpError } = require('./storage/common');

const IDX = 'book_versions', DATA = 'book_version_data', REVIEW = 'book_review';
const db = () => storage.api;
const who = (me) => (me ? { id: me.user.id, name: me.user.name || me.user.username, admin: me.user.role === 'admin' } : null);

// gravações do mesmo book uma de cada vez (duas abas salvando juntas não perdem uma versão nem um comentário)
const chains = new Map();
function serial(key, fn) {
  const prev = chains.get(key) || Promise.resolve();
  const run = prev.then(fn, fn);
  const tail = run.catch(() => {});
  chains.set(key, tail);
  tail.then(() => { if (chains.get(key) === tail) chains.delete(key); });
  return run;
}

async function index(key) { return (await db().kvGet(IDX, key)) || { _id: key, list: [] }; }
async function current(params) { try { return await db().getBook(params); } catch (e) { if (e.status === 404) return null; throw e; } }

async function store(key, idx, st, meta) {
  const v = H.entry(st, meta);
  await db().kvSet(DATA, `${key}|${v.vid}`, { _id: `${key}|${v.vid}`, key, vid: v.vid, state: st });
  const { keep, drop } = H.prune([v, ...idx.list]);
  idx.list = keep;
  await db().kvSet(IDX, key, idx);
  for (const x of drop) await db().kvDel(DATA, `${key}|${x.vid}`);
  return v;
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
  return { current: st ? Object.assign({ fp: H.fingerprint(st), savedAt: st.savedAt || 0 }, H.summary(st)) : null, versions: (await index(k.id)).list };
}
async function get(params, vid) {
  const k = keyOf(params);
  const d = await db().kvGet(DATA, `${k.id}|${String(vid || '')}`);
  if (!d) throw httpError(404, 'Versão não encontrada (pode ter saído do histórico).');
  return { vid: d.vid, state: d.state, info: (await index(k.id)).list.find((x) => x.vid === d.vid) || null };
}
function remove(params, vid) {
  const k = keyOf(params);
  return serial(k.id, async () => {
    const idx = await index(k.id);
    const i = idx.list.findIndex((x) => x.vid === vid);
    if (i < 0) throw httpError(404, 'Versão não encontrada.');
    idx.list.splice(i, 1);
    await db().kvSet(IDX, k.id, idx);
    await db().kvDel(DATA, `${k.id}|${vid}`);
    return { ok: true };
  });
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

/** Book excluído de vez (lixeira esvaziada): o histórico e os comentários dele vão junto. */
async function forget(key) {
  const idx = await db().kvGet(IDX, key);
  for (const v of (idx && idx.list) || []) await db().kvDel(DATA, `${key}|${v.vid}`);
  await db().kvDel(IDX, key);
  await db().kvDel(REVIEW, key);
}

module.exports = { beforeSave, snapshot, list, get, remove, review, reviewOp, forget, COLLECTIONS: [IDX, DATA, REVIEW] };
