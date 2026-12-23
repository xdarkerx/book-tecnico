/* ═══ Histórico de versões e revisão de cada book (servidor) ═══
 * Regras em js/core/book-history.js (as mesmas do modo navegador).
 * Banco (coleções simples, entram no backup e na troca de banco):
 *   book_versions       { _id: "cliente/ano/mes/area", checkedAt, list: [{ vid, at, kind, label, by, fp, sections, blocks, size, blobs }] }
 *   book_version_data   { _id: "cliente/ano/mes/area|vid", key, vid, state }   ← state sem as imagens (só o id delas)
 *   book_version_blobs  { _id: "cliente/ano/mes/area|id", key, id, data }     ← cada imagem uma vez só por book
 *   book_review         { _id: "cliente/ano/mes/area", status, statusBy, statusAt, items: [...] }
 *   client_options      { _id: "cliente", versions: true|false, by, at, review: true|false, reviewBy, reviewAt }   ← histórico e revisão ligados por cliente (sem escolha gravada: o padrão da equipe, settings.defaults.clientDefaults)
 * Uma imagem sai do banco quando nenhuma versão do book usa mais ela.
 */
const storage = require('./storage');
const H = require('../js/core/book-history');
const { keyOf, httpError, clientSlug } = require('./storage/common');

const IDX = 'book_versions', DATA = 'book_version_data', BLOBS = 'book_version_blobs', REVIEW = 'book_review', OPTS = 'client_options';
const db = () => storage.api;
const who = (me) => (me ? { id: me.user.id, name: me.user.name || me.user.username, admin: me.user.role === 'admin' } : null);

// gravações do mesmo book uma de cada vez (duas abas salvando juntas não perdem uma versão nem um comentário,
// e a limpeza das imagens nunca apaga uma que outra gravação acabou de passar a usar)
const serial = H.serializer();

// ── ligado/desligado por cliente (sem escolha gravada: o padrão da equipe, que vem desligado) ──
const clientId = (cliente) => clientSlug(String(cliente || ''));
async function options(cliente) {
  const c = clientId(cliente);
  const o = (await db().kvGet(OPTS, c)) || {};
  const team = ((await db().getDefaults()) || {}).clientDefaults; // Configurações › Padrões da equipe › Histórico e revisão
  return Object.assign({ cliente: c, by: o.by || '', at: o.at || 0, reviewBy: o.reviewBy || '', reviewAt: o.reviewAt || 0 }, H.clientOptions(o, team));
}
/** Grava só o que veio: versions (histórico de versões) e/ou review (💬 Revisão), ambos desligados por padrão. */
async function saveOptions(cliente, body = {}, me) {
  const c = clientId(cliente);
  const hasV = typeof body.versions === 'boolean', hasR = typeof body.review === 'boolean';
  const obj = (x) => !!x && typeof x === 'object' && !Array.isArray(x); const hasVC = obj(body.versionsCfg), hasRC = obj(body.reviewCfg);
  if (!hasV && !hasR && !hasVC && !hasRC) throw httpError(400, 'Informe o que ligar ou desligar (versions ou review: true ou false).');
  const cur = (await db().kvGet(OPTS, c)) || {}; const name = (who(me) || {}).name || '';
  // as regras valem para todos: com login, só administrador muda. Com aprovação ou exportação controlada, só ele desliga a revisão
  const user = !!me && me.user.role !== 'admin', eff = await options(c), rules = eff.reviewCfg;
  if (user && (hasVC || hasRC)) throw httpError(403, 'Só um administrador muda as regras do histórico e da revisão.');
  if (user && hasR && !body.review && eff.review && (rules.approve === 'admin' || rules.exporting === 'block')) throw httpError(403, 'A revisão deste cliente controla a aprovação ou a exportação: só um administrador desliga.');
  const next = Object.assign({}, cur, { _id: c });
  if (hasVC) next.versionsCfg = H.histCfg(Object.assign({}, eff.versionsCfg, body.versionsCfg));
  if (hasRC) next.reviewCfg = H.reviewCfg(Object.assign({}, eff.reviewCfg, body.reviewCfg));
  if (hasV) Object.assign(next, { versions: body.versions, by: name, at: Date.now() });
  if (hasR) Object.assign(next, { review: body.review, reviewBy: name, reviewAt: Date.now() });
  await db().kvSet(OPTS, c, next);
  return options(c);
}
const OFF_MSG = 'O histórico de versões está desligado para este cliente. Um administrador liga em 👤 Cliente › 🕘 Histórico.';

async function index(key) { return (await db().kvGet(IDX, key)) || { _id: key, list: [] }; }
async function current(params) { try { return await db().getBook(params); } catch (e) { if (e.status === 404) return null; throw e; } }

async function store(key, idx, st, meta, cfg) {
  const { v, state, blobs } = H.prepare(st, meta);
  const have = H.blobRefs(idx.list), added = [];
  try {
    for (const [id, data] of blobs) if (!have.has(id)) { await db().kvSet(BLOBS, `${key}|${id}`, { _id: `${key}|${id}`, key, id, data }); added.push(id); }
    await db().kvSet(DATA, `${key}|${v.vid}`, { _id: `${key}|${v.vid}`, key, vid: v.vid, state });
  } catch (e) { // não deixa imagens soltas para trás
    for (const id of added) { try { await db().kvDel(BLOBS, `${key}|${id}`); } catch (x) { /* fica para a limpeza */ } }
    throw e;
  }
  const { keep, drop } = H.prune([v, ...idx.list], Date.now(), cfg);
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
async function beforeSave(params, me) {
  const o = await options(params.cliente);
  if (!o.versions) return null; // desligado para o cliente: nenhuma cópia automática
  const k = keyOf(params);
  return serial(k.id, async () => {
    const idx = await index(k.id);
    const now = Date.now();
    if (!H.due(idx.list, now, idx.checkedAt, o.versionsCfg)) return null;
    const prev = await current(params);
    if (!prev) return null; // book novo: nada para guardar
    if (idx.list[0] && idx.list[0].fp === H.fingerprint(prev)) { // igual à cópia mais nova: só anota a conferência para não reler o book a cada gravação
      idx.checkedAt = now; await db().kvSet(IDX, k.id, idx); return null;
    }
    return store(k.id, idx, prev, { kind: 'auto', by: (who(me) || {}).name || '' }, o.versionsCfg);
  });
}

/** Salva uma versão com nome (ou "antes de restaurar") do book como está no banco. */
async function snapshot(params, body, me) {
  const k = keyOf(params);
  const kind = body && body.kind === 'restore' ? 'restore' : 'manual';
  const o = await options(params.cliente);
  if (!o.versions) { // desligado: restaurar uma versão antiga ainda funciona, só não guarda o "antes de restaurar"
    if (kind === 'restore') return null;
    throw httpError(409, OFF_MSG);
  }
  return serial(k.id, async () => {
    const st = await current(params);
    if (!st) throw httpError(404, 'Book não encontrado.');
    const idx = await index(k.id);
    const label = String((body && body.label) || '').trim() || (kind === 'restore' ? 'Antes de restaurar' : 'Versão salva');
    return store(k.id, idx, st, { kind, label, by: (who(me) || {}).name || String((body && body.author) || '').slice(0, 80) }, o.versionsCfg);
  });
}

async function list(params) {
  const k = keyOf(params);
  const st = await current(params);
  const o = await options(params.cliente);
  return { enabled: o.versions, cfg: o.versionsCfg, current: st ? Object.assign({ fp: H.fingerprint(st), savedAt: st.savedAt || 0 }, H.summary(st)) : null, versions: (await index(k.id)).list.map(H.pub) };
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
  const cfgs = {}; // opções de cada cliente, lidas uma vez só
  for (const it of await db().kvList(IDX)) {
    const key = it && it._id; if (!key || !Array.isArray(it.list)) continue;
    const c = key.split('/')[0], cfg = cfgs[c] || (cfgs[c] = (await options(c)).versionsCfg);
    if (!H.prune(it.list, now, cfg).drop.length) continue;
    n += await serial(key, async () => {
      const idx = await index(key);
      const { keep, drop } = H.prune(idx.list, now, cfg);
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
    const o = await options(params.cliente);
    const approving = body && body.op === 'status' && body.status === 'approved', st = approving ? await current(params) : null;
    const d = H.applyReview(await db().kvGet(REVIEW, k.id), body, w, Date.now(), o.reviewCfg, st ? H.editFp(st) : '');
    const last = d.last; delete d.last;
    d._id = k.id;
    await db().kvSet(REVIEW, k.id, d);
    return Object.assign({}, d, { last });
  });
}

/** Depois de gravar o book: um book aprovado que mudou volta para "Em revisão" (se o cliente usa essa regra). */
async function afterSave(params) {
  const o = await options(params.cliente);
  if (!o.review || !o.reviewCfg.reopen) return false;
  const k = keyOf(params);
  return serial('r:' + k.id, async () => {
    const doc = await db().kvGet(REVIEW, k.id);
    if (!doc || doc.status !== 'approved') return false;
    const st = await current(params), next = st && H.afterEdit(doc, H.editFp(st));
    if (!next) return false;
    await db().kvSet(REVIEW, k.id, Object.assign(next, { _id: k.id }));
    return true;
  });
}
/** Visão geral do cliente: a situação da revisão e as versões guardadas de cada book. */
async function overview(cliente) {
  const o = await options(cliente), books = await db().listBooks({ cliente: o.cliente });
  const mine = async (col) => new Map((await db().kvList(col)).filter((x) => x && x._id && x._id.startsWith(o.cliente + '/')).map((x) => [x._id, x]));
  const [rv, vs] = [await mine(REVIEW), await mine(IDX)];
  return { options: o, books: books.map((b) => ({ key: b.key, ano: b.ano, mes: b.mes, area: b.area, updatedAt: b.updatedAt, review: H.reviewSummary(rv.get(b.key), o.reviewCfg), versions: H.versionsSummary((vs.get(b.key) || {}).list) })) };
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

module.exports = { options, saveOptions, overview, beforeSave, afterSave, snapshot, list, get, remove, review, reviewOp, forget, sweep, COLLECTIONS: [IDX, DATA, BLOBS, REVIEW] };
