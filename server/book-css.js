/* ═══ CSS do book: global (substitui css/book/book.css) e por cliente (somado por cima) ═══
 * Guardado no banco (kv "book_css"): id "_global" e um id por cliente (slug). Entra no backup e na migração.
 * Vazio = padrão: o global volta ao arquivo css/book/book.css e o cliente fica sem CSS próprio.
 * Leitura: qualquer usuário (o book precisa do CSS para a prévia e as exportações). Gravação: só administradores.
 */
const storage = require('./storage');
const logs = require('./logs');
const { httpError, slug } = require('./storage/common');

const COL = 'book_css';
const GLOBAL = '_global';
const MAX = 300 * 1024;
const db = () => storage.api;

function clean(css) {
  if (typeof css !== 'string') throw httpError(400, 'O CSS precisa ser texto.');
  if (css.length > MAX) throw httpError(413, 'CSS grande demais (máximo de 300 KB).');
  return css.replace(/\r\n/g, '\n');
}
const idOf = (cliente) => {
  if (!cliente) return GLOBAL;
  const c = slug(cliente);
  if (!c) throw httpError(400, 'Cliente inválido.');
  return c;
};
const read = async (id) => ((await db().kvGet(COL, id)) || {}).css || '';

/** CSS que vale para um book: { global, client } (texto vazio = padrão). */
async function get(cliente) {
  return { global: await read(GLOBAL), client: cliente ? await read(idOf(cliente)) : '' };
}

/** Tela do administrador: o global e os clientes que têm CSS próprio. */
async function list() {
  const all = (await db().kvList(COL)) || [];
  const g = all.find((x) => x && x._id === GLOBAL);
  return {
    global: (g && g.css) || '', globalUpdatedAt: (g && g.updatedAt) || 0,
    clients: all.filter((x) => x && x._id !== GLOBAL && x.css).map((x) => ({ cliente: x._id, nome: x.nome || x._id, size: x.css.length, updatedAt: x.updatedAt || 0 }))
  };
}

/** Grava (ou apaga, com texto vazio) o CSS global ou o de um cliente. */
async function save(cliente, body = {}, me) {
  const id = idOf(cliente);
  const css = clean(body.css == null ? '' : body.css);
  const who = me && me.user ? me.user.name || me.user.username : '';
  const label = id === GLOBAL ? 'CSS global do book' : `CSS do book do cliente ${id}`;
  if (!css.trim()) {
    await db().kvDel(COL, id);
    logs.audit('config.book-css', `${label} redefinido para o padrão`);
    return { ok: true, css: '', reset: true };
  }
  await db().kvSet(COL, id, { _id: id, css, nome: String(body.nome || '').slice(0, 200) || undefined, updatedAt: Date.now(), by: who || undefined });
  logs.audit('config.book-css', `${label} alterado (${css.length} caracteres)`);
  return { ok: true, css };
}

module.exports = { get, list, save, COL };
