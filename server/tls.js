/* ═══ HTTPS opcional (sem proxy reverso) ═══
 * Liga com BOOK_HTTPS_PORT (a imagem Docker já vem com 8443). Certificado:
 *  - BOOK_TLS_CERT / BOOK_TLS_KEY (PEM). Na imagem o padrão é /certs/tls.crt e /certs/tls.key: basta montar uma pasta
 *    com esses dois arquivos em /certs (o mesmo nome de um Secret TLS do Kubernetes). Cadeia completa no .crt.
 *  - Sem esses arquivos: gera um certificado autoassinado em BOOK_DATA_DIR/tls (o navegador avisa; serve para testar).
 *    Nomes do certificado: localhost, 127.0.0.1 e os de BOOK_TLS_HOSTNAMES (ex.: book.empresa.com,10.0.0.5).
 * Trocar os arquivos do certificado (renovação) não exige reiniciar: o servidor relê em até 1 minuto.
 * BOOK_HTTPS_REDIRECT=1: quem abrir pelo HTTP vai para o HTTPS (porta BOOK_HTTPS_PUBLIC_PORT, padrão a do HTTPS).
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const names = (list) => ['localhost', '127.0.0.1', ...String(list || '').split(',').map((x) => x.trim()).filter(Boolean)]
  .filter((x, i, a) => /^[a-z0-9.*:-]+$/i.test(x) && a.indexOf(x) === i);
const isIp = (x) => /^\d{1,3}(\.\d{1,3}){3}$/.test(x) || x.includes(':');

/** Certificado autoassinado (gerado com o openssl; refeito se os nomes mudarem ou faltarem menos de 30 dias). */
function selfSigned(dir, hostnames) {
  const crt = path.join(dir, 'self-signed.crt'), key = path.join(dir, 'self-signed.key'), meta = path.join(dir, 'self-signed.names');
  const want = names(hostnames);
  try {
    const okNames = fs.readFileSync(meta, 'utf8') === want.join(',');
    const left = new Date(new crypto.X509Certificate(fs.readFileSync(crt)).validTo) - Date.now();
    if (okNames && left > 30 * 86400000 && fs.existsSync(key)) return { cert: crt, key, self: true };
  } catch { /* não existe ainda (ou inválido): gera */ }
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const san = want.map((n) => (isIp(n) ? 'IP:' : 'DNS:') + n).join(',');
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-sha256', '-days', '825',
    '-subj', '/CN=' + (want.find((n) => n !== 'localhost' && !isIp(n)) || 'localhost') + '/O=Book Tecnico (autoassinado)',
    '-addext', 'subjectAltName=' + san, '-keyout', key, '-out', crt], { stdio: 'ignore', timeout: 30000 });
  fs.chmodSync(key, 0o600);
  fs.writeFileSync(meta, want.join(','));
  return { cert: crt, key, self: true };
}

/** Arquivos do certificado em uso: os informados (se existirem) ou o autoassinado. */
function resolve(env = process.env) {
  const cert = env.BOOK_TLS_CERT, key = env.BOOK_TLS_KEY;
  if (cert && key && fs.existsSync(cert) && fs.existsSync(key)) return { cert, key, self: false };
  const dir = path.join(env.BOOK_DATA_DIR || path.join(__dirname, '..', 'data'), 'tls');
  return Object.assign(selfSigned(dir, env.BOOK_TLS_HOSTNAMES), { missing: cert && key ? [cert, key] : null });
}

/** Sobe o servidor HTTPS com o mesmo tratamento de requisições do HTTP. Devolve null se não estiver configurado. */
function start(onRequest, { host, port, env = process.env, log = () => {} } = {}) {
  if (!port) return null;
  let files;
  try { files = resolve(env); } catch (e) { log('warn', `HTTPS desligado: não foi possível gerar o certificado autoassinado (${e.message}). Monte o certificado em BOOK_TLS_CERT/BOOK_TLS_KEY.`); return null; }
  const read = () => ({ cert: fs.readFileSync(files.cert), key: fs.readFileSync(files.key) });
  let srv;
  try { srv = require('https').createServer(read(), onRequest); } catch (e) { log('warn', `HTTPS desligado: certificado inválido (${e.message}).`); return null; }
  srv.tlsFiles = files;
  // renovação: relê o certificado quando o arquivo muda (sem derrubar quem está conectado)
  const reload = () => { try { srv.setSecureContext(read()); log('info', 'HTTPS: certificado recarregado'); } catch (e) { log('warn', `HTTPS: certificado novo inválido, mantendo o anterior (${e.message})`); } };
  [files.cert, files.key].forEach((f) => fs.watchFile(f, { interval: 60000 }, (a, b) => { if (a.mtimeMs !== b.mtimeMs) reload(); }));
  srv.on('close', () => [files.cert, files.key].forEach((f) => fs.unwatchFile(f)));
  srv.on('error', (e) => log('warn', `HTTPS na porta ${port} indisponível: ${e.message}`));
  srv.listen(port, host);
  if (files.missing) log('warn', `HTTPS: certificado não encontrado em ${files.missing.join(' e ')}; usando um autoassinado`);
  return srv;
}

/** Endereço HTTPS para onde mandar quem chegou pelo HTTP (ou null: já é HTTPS, health check ou sem Host). */
function redirectUrl(req, publicPort) {
  if (req.socket && req.socket.encrypted) return null;
  if (String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https') return null; // proxy já fez o TLS
  if ((req.url || '').startsWith('/api/health')) return null;
  const m = /^(\[[0-9a-f:.]+\]|[a-z0-9.-]+)(?::\d+)?$/i.exec(String(req.headers.host || ''));
  if (!m) return null;
  const port = Number(publicPort) === 443 ? '' : ':' + Number(publicPort);
  return `https://${m[1]}${port}${req.url || '/'}`;
}

module.exports = { start, resolve, selfSigned, redirectUrl, names };
