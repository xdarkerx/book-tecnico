/* ═══ Conector genérico: qualquer API REST (GET/POST) ou arquivo JSON/CSV por HTTP ═══
 * Config (por cliente):
 *   { url: 'https://api.exemplo.com/v1/hosts?desde={from}', method: 'GET'|'POST', body?: '{"de":"{from}"}',
 *     auth: 'none'|'basic'|'bearer'|'header', user?, password?, token?, headerName?: 'X-Api-Key',
 *     headers?: 'Nome: valor' (um por linha), listPath?: 'data.items' (vazio = detecta), nextPath?: 'links.next',
 *     dest: 'servers'|'storage'|'network'|'vulns'|'raw', mapping: 'Campo do book = caminho' (um por linha),
 *     menu?, section?, insecure? }
 * Na URL e no corpo: {from} {to} (AAAA-MM-DD do período), {ano}, {mes}.
 * Caminho: nomes separados por ponto, posição de lista entre colchetes (ex.: "os.name", "ips[0]", "tags[*].name")
 * ou um modelo com chaves ("{first} {last}"). Listas viram texto separado por vírgula.
 */
const U = require('./util');
const V = require('./vulns');

// modelos de mapeamento por destino (colunas que os mapeadores do book entendem)
const TEMPLATES = {
  servers: ['Name', 'IP Address', 'Operating System', 'Status', 'CPUs', 'Memory (MB)', 'Location', 'Description'],
  storage: ['Name', 'Type', 'Capacity', 'Used', 'Status'],
  network: ['Network Name', 'Tipo', 'Faixa de IP', 'Descrição'],
  vulns: ['CVE', 'Vulnerabilidade', 'Severidade', 'CVSS', 'Host', 'Ação sugerida', 'Pacote'],
  raw: []
};
const DEST = { servers: ['On-Premises', 'Servidores'], storage: ['On-Premises', 'Storage'], network: ['On-Premises', 'Networking'], vulns: ['Operações', 'Vulnerabilidades'], raw: ['Integrações', 'Dados da API'] };

/** Lê "a.b[0].c" / "itens[*].nome" de um objeto. */
function at(obj, path) {
  const parts = String(path || '').trim().replace(/\[(\d+|\*)\]/g, '.$1').split('.').filter(Boolean);
  let cur = [obj]; let many = false;
  for (const k of parts) {
    const next = [];
    for (const c of cur) {
      if (c == null) continue;
      if (k === '*') { if (Array.isArray(c)) { next.push(...c); many = true; } continue; }
      const v = Array.isArray(c) && /^\d+$/.test(k) ? c[Number(k)] : c[k];
      if (v !== undefined) next.push(v);
    }
    cur = next;
  }
  return many ? cur : cur[0];
}
const str = (v) => (v == null ? '' : Array.isArray(v) ? v.map(str).filter(Boolean).join(', ') : typeof v === 'object' ? JSON.stringify(v) : String(v));
/** Valor de uma linha do mapeamento: caminho, modelo com {caminho} ou texto fixo entre aspas. */
function value(item, expr) {
  const e = String(expr || '').trim();
  if (/^".*"$|^'.*'$/.test(e)) return e.slice(1, -1);
  if (e.includes('{')) return e.replace(/\{([^}]+)\}/g, (_, p) => str(at(item, p))).trim();
  return str(at(item, e));
}
/** "Campo = caminho" por linha (também aceita ":" ou "->"); linhas com # são comentários. */
function parseMapping(text) {
  return String(text || '').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))
    .map((l) => { const m = l.match(/=|->/) ? l.match(/^(.+?)\s*(?:=|->)\s*(.*)$/) : l.match(/^(.+?)\s*:\s*(.*)$/); return m ? [m[1].trim(), m[2].trim()] : null; }).filter((x) => x && x[0] && x[1]);
}
/** Todos os campos simples de um objeto, com o caminho (para mostrar no teste e para o mapeamento automático). */
function flatten(o, pre = '', out = {}, depth = 0) {
  if (o == null || depth > 4) return out;
  if (Array.isArray(o)) { if (o.length && typeof o[0] !== 'object') out[pre] = o.map(str).join(', '); else if (o.length) flatten(o[0], pre + '[0]', out, depth + 1); return out; }
  if (typeof o !== 'object') { out[pre] = str(o); return out; }
  for (const [k, v] of Object.entries(o)) flatten(v, pre ? `${pre}.${k}` : k, out, depth + 1);
  return out;
}
/** A lista de itens da resposta: o caminho informado ou a primeira lista que aparecer (data, items, value, results…). */
function listOf(body, listPath) {
  if (listPath) { const v = at(body, listPath); if (!Array.isArray(v)) throw new Error(`"${listPath}" não é uma lista na resposta da API.`); return v; }
  if (Array.isArray(body)) return body;
  if (body && typeof body === 'object') {
    for (const k of ['data', 'items', 'value', 'results', 'records', 'rows', 'hosts', 'list']) if (Array.isArray(body[k])) return body[k];
    for (const v of Object.values(body)) { if (Array.isArray(v)) return v; if (v && typeof v === 'object') for (const w of Object.values(v)) if (Array.isArray(w)) return w; }
    return [body];
  }
  return [];
}
function fill(s, opts) {
  const now = new Date(); const p = (n) => String(n).padStart(2, '0');
  const from = opts.from || `${now.getFullYear()}-${p(now.getMonth() + 1)}-01`, to = opts.to || `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
  return String(s || '').replace(/\{from\}/g, from).replace(/\{to\}/g, to).replace(/\{ano\}/g, from.slice(0, 4)).replace(/\{mes\}/g, from.slice(5, 7));
}
// endereços de metadados das clouds (169.254.169.254 etc.): dão as credenciais da máquina — nunca são chamados
const META_HOSTS = /^(metadata\.google\.internal|metadata|instance-data(\.ec2\.internal)?)$/i;
const metaIp = (ip) => /^169\.254\./.test(ip) || /^::ffff:169\.254\./i.test(ip) || /^fe[89ab][0-9a-f]:/i.test(ip) || /^fd00:ec2::254$/i.test(ip) || ip === '100.100.100.200';
async function guard(url) {
  let u; try { u = new URL(url); } catch (e) { throw new Error(`URL inválida: ${url}`); }
  if (!/^https?:$/.test(u.protocol)) throw new Error('A URL da API precisa começar com http:// ou https://.');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  const blocked = () => new Error(`O endereço ${u.hostname} (metadados da cloud) não pode ser chamado pela API genérica.`);
  if (META_HOSTS.test(host) || metaIp(host)) throw blocked();
  try { const all = await require('dns').promises.lookup(host, { all: true }); if (all.some((a) => metaIp(a.address))) throw blocked(); }
  catch (e) { if (/metadados/.test(e.message)) throw e; /* sem DNS: o erro de rede aparece na chamada */ }
  return u;
}
function request(cfg) {
  if (!cfg.url) throw new Error('Informe a URL da API.');
  const headers = { accept: 'application/json, text/csv;q=0.9, */*;q=0.5' };
  const auth = cfg.auth || 'none';
  if (auth === 'basic') { if (!cfg.user) throw new Error('Informe o usuário (autenticação básica).'); headers.authorization = 'Basic ' + Buffer.from(`${cfg.user}:${cfg.password || ''}`).toString('base64'); }
  if (auth === 'bearer') { if (!cfg.token) throw new Error('Informe o token (Bearer).'); headers.authorization = 'Bearer ' + cfg.token; }
  if (auth === 'header') { if (!cfg.headerName || !cfg.token) throw new Error('Informe o nome do cabeçalho e a chave.'); headers[String(cfg.headerName).trim().toLowerCase()] = cfg.token; }
  for (const l of String(cfg.headers || '').split(/\r?\n/)) { const m = l.match(/^\s*([\w-]+)\s*:\s*(.+?)\s*$/); if (m) headers[m[1].toLowerCase()] = m[2]; }
  const method = String(cfg.method || 'GET').toUpperCase() === 'POST' ? 'POST' : 'GET';
  return async (url, opts) => {
    const o = { method, headers: Object.assign({}, headers), insecure: !!cfg.insecure, timeout: 120000 };
    if (method === 'POST') { o.body = fill(cfg.body || '', opts); if (!o.headers['content-type']) o.headers['content-type'] = /^\s*[[{]/.test(o.body) ? 'application/json' : 'application/x-www-form-urlencoded'; }
    let r;
    // redirecionamentos seguidos aqui: cada destino passa pelo guard, e a autenticação não vai para outro servidor
    let cur = fill(url, opts);
    for (let hop = 0; ; hop++) {
      const u = await guard(cur);
      try { r = await U.request(cur, Object.assign({}, o, { redirect: 'manual' })); }
      catch (e) { if (e.status === 401 || e.status === 403) throw new Error(`A API recusou o acesso (${e.status}): confira a autenticação.`); throw e; }
      const loc = r.status >= 300 && r.status < 400 && r.headers.get('location');
      if (!loc) break;
      if (hop >= 5) throw new Error('A API redirecionou vezes demais.');
      const nu = new URL(loc, u);
      if (nu.origin !== u.origin) { o.headers = Object.assign({}, o.headers); delete o.headers.authorization; if (cfg.auth === 'header' && cfg.headerName) delete o.headers[String(cfg.headerName).trim().toLowerCase()]; }
      if (r.status === 303 || ((r.status === 301 || r.status === 302) && o.method === 'POST')) { o.method = 'GET'; delete o.body; }
      cur = nu.toString();
    }
    if (r.status >= 300 && r.status < 400) throw new Error(`A API respondeu ${r.status} sem o endereço de destino.`);
    const text = (await r.text()).replace(/^\uFEFF/, '');
    if (!text.trim()) return []; // 204 / resposta vazia = nenhum item
    try { return JSON.parse(text); }
    catch (e) {
      if (/^[^\n]*[,;\t][^\n]*\n/.test(text)) return csv(text); // CSV com cabeçalho
      throw new Error('A resposta da API não é JSON nem CSV.');
    }
  };
}
/** CSV com cabeçalho (separador , ; ou tab, detectado na 1ª linha; aspas com o separador dentro são respeitadas) → objetos. */
function csv(text) {
  const first = text.split(/\r?\n/)[0]; const sep = [';', '\t', ','].sort((a, b) => first.split(b).length - first.split(a).length)[0];
  const rows = []; let row = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; continue; }
    if (c === '"' && cur === '') q = true;
    else if (c === sep) { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cur); cur = ''; if (row.some((x) => x !== '')) rows.push(row); row = []; }
    else cur += c;
  }
  row.push(cur); if (row.some((x) => x !== '')) rows.push(row);
  const [head = [], ...body] = rows; const cols = head.map((x) => x.trim());
  return body.map((r) => Object.fromEntries(cols.map((k, i) => [k, (r[i] || '').trim()])));
}
async function fetchAll(cfg, opts = {}) {
  const get = request(cfg);
  let body = await get(cfg.url, opts); const items = [...listOf(body, cfg.listPath)];
  // paginação: caminho do link da próxima página (URL inteira ou relativa)
  // só no mesmo servidor da URL (a chave não vai para outro endereço) e sem repetir página
  const base = new URL(fill(cfg.url, opts)); const seen = new Set([base.toString()]);
  for (let n = 0; cfg.nextPath && n < 50 && items.length < 50000; n++) {
    const next = at(body, cfg.nextPath); if (!next || typeof next !== 'string') break;
    let nu; try { nu = new URL(next, base); } catch (e) { break; }
    if (nu.origin !== base.origin || seen.has(nu.toString())) break;
    seen.add(nu.toString());
    body = await get(nu.toString().replace(/%7B(from|to|ano|mes)%7D/g, '{$1}'), opts);
    const more = listOf(body, cfg.listPath); if (!more.length) break; items.push(...more);
  }
  return items;
}
function rowsOf(cfg, items) {
  const map = parseMapping(cfg.mapping);
  if (!map.length) return items.map((it) => flatten(it)); // sem mapeamento: todos os campos simples
  return items.map((it) => Object.fromEntries(map.map(([k, e]) => [k, value(it, e)])));
}

async function test(cfg) {
  const items = await fetchAll(Object.assign({}, cfg, { nextPath: '' }));
  const fields = items.length ? Object.keys(flatten(items[0])).slice(0, 40) : [];
  const map = parseMapping(cfg.mapping);
  const sample = items.length && map.length ? ' · 1º item: ' + map.slice(0, 4).map(([k, e]) => `${k} = "${value(items[0], e).slice(0, 40)}"`).join(', ') : '';
  return { message: `Conectado — ${items.length} item(ns) na 1ª página. Campos do 1º item: ${fields.join(', ') || '(nenhum)'}${sample}`, fields };
}

async function pull(cfg, kind, opts = {}) {
  const dest = TEMPLATES[cfg.dest] ? cfg.dest : 'raw';
  const items = await fetchAll(cfg, opts);
  const rows = rowsOf(cfg, items);
  const name = cfg.name || new URL(fill(cfg.url, opts)).hostname;
  if (dest === 'vulns') {
    const g = (r, ...ks) => { for (const k of ks) if (r[k]) return r[k]; return ''; };
    const sh = V.aggregate(rows.map((r) => ({ cve: g(r, 'CVE', 'cve'), title: g(r, 'Vulnerabilidade', 'Título', 'title'), severity: g(r, 'Severidade', 'severity'), cvss: g(r, 'CVSS', 'cvss'), host: g(r, 'Host', 'Servidor', 'host'), fix: g(r, 'Ação sugerida', 'Correção', 'fix'), pkg: g(r, 'Pacote', 'package') })), name);
    return [{ kind: 'vulns', name, summary: Object.assign({ periodLabel: 'estado atual' }, sh.summary), sheets: { vulns: sh } }];
  }
  const [menu, section] = DEST[dest];
  const sheet = U.sheet(dest === 'raw' ? 'raw' : dest, `${cfg.section || section} (${name})`, rows);
  return [{ kind: 'generic', name, summary: { dest, menu: cfg.menu || menu, section: cfg.section || section, count: rows.length, fetchedAt: new Date().toLocaleString('pt-BR') }, sheets: { data: sheet } }];
}

module.exports = { label: 'API genérica (REST)', test, pull, TEMPLATES, _csv: csv, _guard: guard, _at: at, _value: value, _parseMapping: parseMapping, _listOf: listOf, _flatten: flatten };
