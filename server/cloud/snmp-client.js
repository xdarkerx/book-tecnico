/* ═══ Cliente SNMP v1 / v2c mínimo (UDP, sem dependências) ═══
 * get(oids) → { oid: valor }   walk(raiz) → [[oid, valor], …]
 * Valores: número (INTEGER, Counter, Gauge, TimeTicks, Counter64), string (OCTET STRING, OID, IpAddress) ou null
 * (noSuchObject / noSuchInstance / endOfMibView).
 * Exporta também encode/decode (usados pelo teste com um agente SNMP falso).
 */
const dgram = require('dgram');

// ── BER ─────────────────────────────────────────────────────
function len(n) {
  if (n < 0x80) return Buffer.from([n]);
  const b = []; while (n > 0) { b.unshift(n & 0xff); n >>= 8; }
  return Buffer.from([0x80 | b.length, ...b]);
}
const tlv = (tag, body) => Buffer.concat([Buffer.from([tag]), len(body.length), body]);
function int(n) {
  const b = []; let v = BigInt(n);
  do { b.unshift(Number(v & 0xffn)); v >>= 8n; } while (v !== 0n && v !== -1n);
  if (n >= 0 && b[0] & 0x80) b.unshift(0);
  if (n < 0 && !(b[0] & 0x80)) b.unshift(0xff);
  return Buffer.from(b);
}
function oidBytes(oid) {
  const p = String(oid).replace(/^\./, '').split('.').map(Number);
  const out = [40 * p[0] + (p[1] || 0)];
  for (const n of p.slice(2)) {
    const s = []; let v = n; s.unshift(v & 0x7f); v = Math.floor(v / 128);
    while (v > 0) { s.unshift((v & 0x7f) | 0x80); v = Math.floor(v / 128); }
    out.push(...s);
  }
  return Buffer.from(out);
}
/** Valor → TLV. { type: 'int'|'str'|'oid'|'null'|'counter'|'gauge'|'ticks'|'c64'|'nso'|'nsi'|'eom', value } ou valor simples. */
function encodeValue(v) {
  if (v == null) return tlv(0x05, Buffer.alloc(0));
  if (typeof v === 'number') return tlv(0x02, int(v));
  if (typeof v === 'string') return tlv(0x04, Buffer.from(v, 'utf8'));
  const T = { int: 0x02, str: 0x04, oid: 0x06, null: 0x05, ip: 0x40, counter: 0x41, gauge: 0x42, ticks: 0x43, c64: 0x46, nso: 0x80, nsi: 0x81, eom: 0x82 }[v.type];
  if (v.type === 'oid') return tlv(T, oidBytes(v.value));
  if (v.type === 'str') return tlv(T, Buffer.from(String(v.value), 'utf8'));
  if (['null', 'nso', 'nsi', 'eom'].includes(v.type)) return tlv(T, Buffer.alloc(0));
  if (v.type === 'ip') return tlv(T, Buffer.from(String(v.value).split('.').map(Number)));
  // inteiros sem sinal (Counter/Gauge/TimeTicks/Counter64): sem o byte de sinal negativo
  let b = int(v.value); if (v.type !== 'int' && b.length > 1 && b[0] === 0 && !(b[1] & 0x80)) b = b.subarray(1);
  return tlv(T, b);
}
/** Mensagem SNMP completa. pdu: { type: 'get'|'next'|'bulk'|'response', id, a, b, vars: [[oid, valor]] } */
function encode(version, community, pdu) {
  const tag = { get: 0xa0, next: 0xa1, response: 0xa2, bulk: 0xa5 }[pdu.type];
  const vbs = tlv(0x30, Buffer.concat((pdu.vars || []).map(([o, v]) => tlv(0x30, Buffer.concat([tlv(0x06, oidBytes(o)), encodeValue(v)])))));
  const body = Buffer.concat([tlv(0x02, int(pdu.id)), tlv(0x02, int(pdu.a || 0)), tlv(0x02, int(pdu.b || 0)), vbs]);
  return tlv(0x30, Buffer.concat([tlv(0x02, int(version)), tlv(0x04, Buffer.from(community, 'utf8')), tlv(tag, body)]));
}

function readTlv(buf, pos) {
  const tag = buf[pos]; let l = buf[pos + 1]; let p = pos + 2;
  if (l & 0x80) { const n = l & 0x7f; l = 0; for (let i = 0; i < n; i++) l = l * 256 + buf[p + i]; p += n; }
  if (p + l > buf.length) throw new Error('Resposta SNMP truncada.');
  return { tag, start: p, end: p + l, body: buf.subarray(p, p + l) };
}
function children(buf) { const out = []; let p = 0; while (p < buf.length) { const t = readTlv(buf, p); out.push(t); p = t.end; } return out; }
function decInt(b, signed = true) {
  if (!b.length) return 0;
  let v = 0n; for (const x of b) v = (v << 8n) | BigInt(x);
  if (signed && b[0] & 0x80) v -= 1n << BigInt(b.length * 8);
  return Number(v);
}
function decOid(b) {
  if (!b.length) return '';
  const out = [Math.floor(b[0] / 40), b[0] % 40]; let v = 0;
  for (const x of b.subarray(1)) { v = v * 128 + (x & 0x7f); if (!(x & 0x80)) { out.push(v); v = 0; } }
  return out.join('.');
}
function decValue(t) {
  switch (t.tag) {
    case 0x02: return decInt(t.body);
    case 0x04: { const s = t.body.toString('utf8'); return /[\x00-\x08\x0e-\x1f]/.test(s.replace(/\0+$/, '')) ? t.body.toString('hex') : s.replace(/\0+$/, ''); }
    case 0x06: return decOid(t.body);
    case 0x40: return [...t.body].join('.');
    case 0x41: case 0x42: case 0x43: case 0x46: case 0x47: return decInt(t.body, false);
    default: return null; // NULL, noSuchObject, noSuchInstance, endOfMibView, Opaque
  }
}
/** Mensagem → { version, community, type, id, a, b, vars: [[oid, valor, tag]] } */
function decode(buf) {
  const msg = readTlv(buf, 0); const [ver, com, pdu] = children(msg.body);
  const [id, a, b, vbs] = children(pdu.body);
  const type = { 0xa0: 'get', 0xa1: 'next', 0xa2: 'response', 0xa5: 'bulk' }[pdu.tag] || 'other';
  const vars = children(vbs.body).map((vb) => { const [o, v] = children(vb.body); return [decOid(o.body), decValue(v), v.tag]; });
  return { version: decInt(ver.body), community: com.body.toString('utf8'), type, id: decInt(id.body), a: decInt(a.body), b: decInt(b.body), vars };
}

// ── Sessão ──────────────────────────────────────────────────
/** opts: { host, port=161, community='public', version='2c'|'1', timeout=2500 (ms), retries=1 } */
function session(opts) {
  const host = opts.host; const port = Number(opts.port) || 161;
  const version = String(opts.version || '2c') === '1' ? 0 : 1;
  const community = opts.community || 'public';
  const timeout = Number(opts.timeout) || 2500; const retries = opts.retries ?? 1;
  const sock = dgram.createSocket(/:/.test(host) ? 'udp6' : 'udp4');
  sock.unref();
  let reqId = Math.floor(Math.random() * 0x3fffffff);
  const waiting = new Map();
  sock.on('message', (buf) => { try { const m = decode(buf); const w = waiting.get(m.id); if (w) { waiting.delete(m.id); w.resolve(m); } } catch (e) { /* pacote estranho: ignora */ } });
  sock.on('error', (e) => { for (const w of waiting.values()) w.reject(e); waiting.clear(); });

  function request(pdu) {
    return new Promise((resolve, reject) => {
      let tries = 0;
      const send = () => {
        const id = (reqId = (reqId + 1) & 0x3fffffff);
        const timer = setTimeout(() => { waiting.delete(id); if (++tries > retries) reject(Object.assign(new Error(`Sem resposta SNMP de ${host}:${port} (verifique a rede, a porta UDP 161 e a comunidade).`), { code: 'TIMEOUT' })); else send(); }, timeout);
        waiting.set(id, { resolve: (m) => { clearTimeout(timer); if (m.a) reject(new Error(`Erro SNMP ${m.a} em ${host}`)); else resolve(m); }, reject: (e) => { clearTimeout(timer); reject(e); } });
        sock.send(encode(version, community, Object.assign({ id }, pdu)), port, host, (e) => { if (e) { clearTimeout(timer); waiting.delete(id); reject(e); } });
      };
      send();
    });
  }
  const NOVALUE = new Set([0x80, 0x81, 0x82, 0x05]);
  /** { oid: valor } — OIDs inexistentes ficam null */
  async function get(oids) {
    const out = {};
    for (let i = 0; i < oids.length; i += 20) { // pacotes pequenos: alguns storages recusam muitas variáveis
      const part = oids.slice(i, i + 20);
      try {
        const m = await request({ type: 'get', vars: part.map((o) => [o, null]) });
        m.vars.forEach(([o, v, tag]) => (out[o] = NOVALUE.has(tag) ? null : v));
      } catch (e) {
        if (e.code === 'TIMEOUT' || !/Erro SNMP/.test(e.message)) throw e;
        // v1 (noSuchName) derruba o pacote inteiro: pede um por um
        for (const o of part) { try { const m = await request({ type: 'get', vars: [[o, null]] }); out[o] = NOVALUE.has(m.vars[0][2]) ? null : m.vars[0][1]; } catch (e2) { if (e2.code === 'TIMEOUT') throw e2; out[o] = null; } }
      }
    }
    return out;
  }
  const under = (oid, root) => oid.startsWith(root + '.');
  /** Todos os [oid, valor] abaixo da raiz (GETBULK no v2c, GETNEXT no v1). max: limite de variáveis. */
  async function walk(root, max = 5000) {
    root = String(root).replace(/^\./, '');
    const out = []; let cur = root;
    while (out.length < max) {
      let m;
      try { m = await request(version ? { type: 'bulk', a: 0, b: 25, vars: [[cur, null]] } : { type: 'next', vars: [[cur, null]] }); }
      catch (e) { if (e.code === 'TIMEOUT') throw e; break; } // v1: noSuchName no fim da MIB
      let done = !m.vars.length;
      for (const [o, v, tag] of m.vars) {
        if (tag === 0x82 || !under(o, root)) { done = true; break; }
        out.push([o, v]); cur = o;
      }
      if (done) break;
    }
    return out;
  }
  /** Tabela: { índice: { coluna: valor } } a partir de um walk em <entry> (ex.: …hrStorageEntry). */
  async function table(entry, cols) {
    const rows = {};
    for (const col of cols) {
      for (const [o, v] of await walk(`${entry}.${col}`)) {
        const idx = o.slice(entry.length + String(col).length + 2);
        (rows[idx] = rows[idx] || {})[col] = v;
      }
    }
    return rows;
  }
  return { get, walk, table, close: () => { try { sock.close(); } catch (e) { /* já fechado */ } } };
}

module.exports = { session, encode, decode };
