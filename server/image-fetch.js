/* ═══ Baixa uma imagem de um link (ícones da topologia) ═══
 * O navegador quase nunca consegue baixar imagens de outro site (CORS), então o servidor baixa e devolve
 * um data: URL. Como o servidor fica dentro da rede do cliente, só aceita endereços públicos: localhost,
 * redes privadas, link-local (metadados da cloud, 169.254.169.254) e afins são recusados, inclusive
 * depois de um redirecionamento e com o IP fixado na conexão (sem trocar o DNS no meio do caminho).
 */
const dns = require('dns').promises;
const net = require('net');

const MAX = 2 * 1024 * 1024;
const TYPES = { png: 'image/png', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml' };

/** IPv4 dentro de um IPv6: ::ffff:7f00:1 (é assim que o navegador e o Node escrevem [::ffff:127.0.0.1]),
 *  ::ffff:0:…, 64:ff9b::… (NAT64) e ::… (antigo). A conexão vai para esse IPv4: é ele que precisa ser conferido. */
function embeddedV4(s) {
  const m = /^(?:::ffff:(?:0:)?|64:ff9b::|::)(?:(\d{1,3}(?:\.\d{1,3}){3})|([0-9a-f]{1,4}):([0-9a-f]{1,4}))$/i.exec(s);
  if (!m) return '';
  if (m[1]) return m[1];
  const hi = parseInt(m[2], 16), lo = parseInt(m[3], 16);
  return `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;
}

function blockedIp(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254)
      || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19));
  }
  const s = String(ip).toLowerCase();
  const v4 = embeddedV4(s);
  if (v4) return blockedIp(v4);
  return s === '::' || s === '::1' || /^f[cd]/.test(s) || /^fe[89a-f]/.test(s) || s.startsWith('ff');
}

/** Tipo da imagem pelos primeiros bytes (não confia no Content-Type do site). */
function sniff(buf) {
  if (buf.length > 8 && buf[0] === 0x89 && buf.toString('latin1', 1, 4) === 'PNG') return 'png';
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpeg';
  if (buf.length > 6 && /^GIF8[79]a/.test(buf.toString('latin1', 0, 6))) return 'gif';
  if (buf.length > 12 && buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  const head = buf.toString('utf8', 0, Math.min(buf.length, 1024)).replace(/^﻿/, '').trimStart();
  if (/^(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE svg[^>]*>\s*)?<svg[\s>]/i.test(head)) return 'svg';
  return '';
}

/** SVG vira imagem estática: sem scripts, eventos, links externos nem foreignObject. */
function cleanSvg(text) {
  return text.replace(/<script[\s\S]*?<\/script\s*>/gi, '').replace(/<script[^>]*\/>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject\s*>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/\s(?:xlink:)?href\s*=\s*("|')(?!#|data:image\/(?:png|jpe?g|gif|webp))[^"']*\1/gi, '');
}

function get(u, ip, timeout) {
  const mod = u.protocol === 'https:' ? require('https') : require('http');
  return new Promise((resolve, reject) => {
    const req = mod.request(u, {
      method: 'GET', timeout, headers: { 'User-Agent': 'BookTecnico/1.0 (icone da topologia)', Accept: 'image/*' },
      lookup: (_h, opts, cb) => (opts && opts.all ? cb(null, [{ address: ip, family: net.isIPv6(ip) ? 6 : 4 }]) : cb(null, ip, net.isIPv6(ip) ? 6 : 4))
    }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) { res.resume(); return resolve({ redirect: res.headers.location }); }
      if (res.statusCode !== 200) { res.resume(); return reject(Object.assign(new Error(`O site respondeu ${res.statusCode}.`), { status: 400 })); }
      if (Number(res.headers['content-length']) > MAX) { res.destroy(); return reject(Object.assign(new Error('Imagem maior que 2 MB.'), { status: 400 })); }
      const parts = []; let n = 0;
      res.on('data', (c) => { n += c.length; if (n > MAX) { res.destroy(); reject(Object.assign(new Error('Imagem maior que 2 MB.'), { status: 400 })); } else parts.push(c); });
      res.on('end', () => resolve({ body: Buffer.concat(parts) }));
      res.on('error', reject);
    });
    req.on('timeout', () => req.destroy(Object.assign(new Error('O site demorou demais para responder.'), { status: 400 })));
    req.on('error', (e) => reject(e.status ? e : Object.assign(new Error('Não foi possível baixar: ' + e.message), { status: 400 })));
    req.end();
  });
}

/** Baixa a imagem do link e devolve { src: data:URL, type }. */
async function fetchImage(link, { timeout = 10000, resolve = (h) => dns.lookup(h, { all: true }), blocked = blockedIp } = {}) {
  let u;
  try { u = new URL(String(link || '').trim()); } catch { throw Object.assign(new Error('Link inválido.'), { status: 400 }); }
  for (let hop = 0; hop < 4; hop++) {
    if (!/^https?:$/.test(u.protocol)) throw Object.assign(new Error('Use um link http:// ou https://.'), { status: 400 });
    if (u.username || u.password) throw Object.assign(new Error('Link com usuário e senha não é aceito.'), { status: 400 });
    const host = u.hostname.replace(/^\[|\]$/g, '');
    const addrs = net.isIP(host) ? [{ address: host }] : await resolve(host).catch(() => []);
    if (!addrs.length) throw Object.assign(new Error('Não encontrei o endereço desse link.'), { status: 400 });
    if (addrs.some((a) => blocked(a.address))) throw Object.assign(new Error('Esse link aponta para um endereço interno — só links públicos.'), { status: 400 });
    const r = await get(u, addrs[0].address, timeout);
    if (r.redirect) { u = new URL(r.redirect, u); continue; }
    const kind = sniff(r.body);
    if (!kind) throw Object.assign(new Error('O link não é uma imagem PNG, JPG, GIF, WEBP ou SVG.'), { status: 400 });
    const body = kind === 'svg' ? Buffer.from(cleanSvg(r.body.toString('utf8'))) : r.body;
    return { src: `data:${TYPES[kind]};base64,${body.toString('base64')}`, type: kind };
  }
  throw Object.assign(new Error('Redirecionamentos demais.'), { status: 400 });
}

module.exports = { fetchImage, blockedIp, sniff, cleanSvg };
