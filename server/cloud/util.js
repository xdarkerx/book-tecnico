/* ═══ Utilidades dos conectores de cloud ═══ */
const fs = require('fs');
const os = require('os');
const path = require('path');

/** Corpo de erro legível: página HTML (ex.: erro do Tomcat/Jetty) vira só o título; espaços colapsados. */
function errText(body) {
  let t = String(body || '');
  if (/<html|<title|<body/i.test(t)) {
    const title = (t.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1];
    t = title || t.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ');
  }
  return t.replace(/\s+/g, ' ').trim().slice(0, 300);
}

/** Erro técnico → a mesma mensagem + o que provavelmente aconteceu e o que fazer (rede, certificado, HTTP, resposta). */
const NET_HINT = [
  [/ENOTFOUND|EAI_AGAIN|getaddrinfo/i, 'o nome do servidor não foi encontrado (DNS): confira o endereço/URL da conexão e se este servidor do Book Técnico enxerga esse nome.'],
  [/ECONNREFUSED/i, 'o servidor recusou a conexão: a porta está fechada, o serviço está parado ou a porta informada está errada.'],
  [/ETIMEDOUT|UND_ERR_CONNECT_TIMEOUT|tempo esgotado|aborted|AbortError|timeout/i, 'o servidor não respondeu a tempo: firewall, VPN desligada, rota de rede ou endereço errado (o Book Técnico precisa alcançar esse endereço).'],
  [/ECONNRESET|socket hang up|EPIPE|UND_ERR_SOCKET/i, 'a conexão caiu no meio: firewall/proxy cortando a conexão ou serviço instável. Tente de novo.'],
  [/EHOSTUNREACH|ENETUNREACH/i, 'sem rota até o servidor: confira a rede/VPN entre o Book Técnico e o destino.'],
  [/SELF_SIGNED|UNABLE_TO_VERIFY|UNABLE_TO_GET_ISSUER|DEPTH_ZERO|CERT_UNTRUSTED/i, 'o certificado HTTPS do servidor não é confiável (autoassinado ou de CA interna): marque "Ignorar certificado" na conexão, se houver, ou instale a CA no servidor do Book Técnico.'],
  [/CERT_HAS_EXPIRED|certificate has expired/i, 'o certificado HTTPS do servidor venceu: renove o certificado ou marque "Ignorar certificado" na conexão, se houver.'],
  [/ERR_TLS_CERT_ALTNAME_INVALID|altnames|Hostname\/IP does not match/i, 'o certificado HTTPS não vale para esse nome: use o endereço que está no certificado.'],
  [/EPROTO|wrong version number|ssl3_get_record|packet length too long/i, 'protocolo trocado: o endereço é http:// mas foi informado https:// (ou o contrário), ou a porta é de outro serviço.'],
  [/Unexpected token|is not valid JSON|JSON at position|Unexpected end of JSON/i, 'a resposta não veio no formato da API (JSON): o endereço provavelmente aponta para uma página web (login, proxy ou portal) e não para a API.'],
  [/Cannot read propert|undefined is not|is not iterable|is not a function/i, 'a resposta veio num formato diferente do esperado (outra versão da API ou permissão parcial). Os detalhes ficaram em ⚙️ Logs e auditoria › Demais informações.'],
  [/fetch failed/i, 'falha de rede ao chamar o serviço: confira o endereço, a rede/VPN e o firewall entre o Book Técnico e o destino.']
];
const HTTP_HINT = {
  400: 'o serviço recusou a requisição: confira os campos da conexão (IDs, região, filtros).',
  401: 'credenciais recusadas: usuário, senha, token ou chave errados, vencidos ou revogados.',
  403: 'as credenciais foram aceitas, mas sem permissão para ler isso: dê a permissão/role de leitura à conta ou ao aplicativo.',
  404: 'endereço ou recurso não encontrado: confira a URL, a versão da API e os IDs informados (o recurso pode não existir nesta conta/região).',
  405: 'o endereço existe, mas não aceita este tipo de chamada: confira se a URL é a da API.',
  407: 'um proxy no caminho pediu autenticação: configure o proxy de saída do servidor do Book Técnico.',
  408: 'o serviço demorou demais para responder: tente de novo ou reduza o período.',
  409: 'conflito no serviço (recurso em uso ou estado inválido): tente de novo em instantes.',
  413: 'a requisição ficou grande demais para o serviço: reduza o período ou o filtro.',
  429: 'limite de requisições do serviço atingido: aguarde alguns minutos e sincronize de novo.',
  500: 'erro interno no serviço do fornecedor (não no Book Técnico): tente de novo mais tarde.',
  502: 'um gateway/proxy no caminho não conseguiu falar com o serviço: serviço fora do ar ou proxy com problema.',
  503: 'serviço indisponível no momento (manutenção ou sobrecarga): tente de novo mais tarde.',
  504: 'um gateway/proxy no caminho esperou demais pelo serviço: tente de novo ou reduza o período.'
};
function explain(e) {
  const msg = String((e && e.message) || e || 'Erro desconhecido');
  if (/ — o que fazer: /.test(msg)) return msg;
  const code = (e && (e.code || (e.cause && e.cause.code))) || '';
  const st = Number(e && e.status) || Number((msg.match(/^(\d{3}) em /) || [])[1]) || 0;
  const hint = (st && HTTP_HINT[st]) || (NET_HINT.find(([re]) => re.test(msg) || (code && re.test(code))) || [])[1] || (st >= 500 ? HTTP_HINT[500] : st >= 400 ? HTTP_HINT[400] : '');
  return hint ? `${msg} — o que fazer: ${hint}` : msg;
}

/** Requisição HTTPS aceitando certificado autoassinado (Zabbix/GLPI internos). */
function requestInsecure(url, opts = {}) {
  const https = require('https');
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const req = (u.protocol === 'http:' ? require('http') : https).request(u, { method: opts.method || 'GET', headers: opts.headers || {}, rejectUnauthorized: false, timeout: opts.timeout || 60000 }, (res) => {
      const chunks = []; res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const body = Buffer.concat(chunks).toString('utf8');
        const r = { ok: res.statusCode < 400, status: res.statusCode, headers: { get: (k) => res.headers[k.toLowerCase()] }, text: async () => body, json: async () => JSON.parse(body) };
        if (!r.ok && !opts.anyStatus) { const e = new Error(`${res.statusCode} em ${u.host}${u.pathname}: ${errText(body)}`); e.status = res.statusCode; return reject(e); }
        resolve(r);
      });
    });
    req.on('timeout', () => req.destroy(new Error('tempo esgotado')));
    req.on('error', (e) => reject(new Error(`Falha de rede em ${u.host}: ${e.code || e.message}`)));
    if (opts.body) req.write(opts.body);
    req.end();
  });
}

/** fetch com timeout e nova tentativa em 429/5xx. Lança erro com status e trecho da resposta. */
async function request(url, opts = {}, tries = 3) {
  if (opts.insecure) return requestInsecure(url, opts);
  for (let i = 0; ; i++) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), opts.timeout || 30000);
    let res;
    try { res = await fetch(url, Object.assign({}, opts, { signal: ctrl.signal })); }
    catch (e) { clearTimeout(t); if (i + 1 < tries) { await sleep(500 * (i + 1)); continue; } throw new Error(`Falha de rede em ${new URL(url).host}: ${e.cause?.code || e.message}`); }
    clearTimeout(t);
    // anyStatus: quem chama lê o erro no corpo (ex.: SOAP manda a falha com 500) — sem repetir, sem lançar
    if (opts.anyStatus) return res;
    if ((res.status === 429 || res.status >= 500) && i + 1 < tries) { await sleep(800 * (i + 1)); continue; }
    if (!res.ok && !(opts.redirect === 'manual' && res.status >= 300 && res.status < 400)) { // manual: quem chama segue o redirecionamento
      const body = errText(await res.text());
      const e = new Error(`${res.status} em ${new URL(url).host}${new URL(url).pathname}: ${body}`); e.status = res.status; throw e;
    }
    return res;
  }
}
/** Login com a conta da pessoa (server/cloud/ms-user.js): o token vem da sessão dela, não da conexão. */
async function userToken(cfg) {
  if (typeof cfg.userToken !== 'function') throw Object.assign(new Error('Esta conexão usa o login de uma pessoa: entre em 🔑 Conexões (botão "Entrar").'), { status: 401 });
  return cfg.userToken();
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Executa fn em paralelo limitado (evita estourar rate limit das clouds). */
async function pool(items, limit, fn) {
  const out = new Array(items.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); } }));
  return out;
}

/** Lê arquivos INI (~/.aws/credentials, ~/.oci/config). */
function readIni(file) {
  const out = {}; let sec = null;
  const txt = readFile(file);
  for (const line of txt.split(/\r?\n/)) {
    const l = line.trim(); if (!l || l.startsWith('#') || l.startsWith(';')) continue;
    const m = l.match(/^\[(.+)\]$/); if (m) { sec = out[m[1].replace(/^profile\s+/, '')] = {}; continue; }
    const kv = l.match(/^([^=]+?)\s*=\s*(.*)$/); if (kv && sec) sec[kv[1].trim()] = kv[2].trim();
  }
  return out;
}
const expand = (p) => String(p || '').replace(/^~(?=$|[\/\\])/, os.homedir());
/** Lê um arquivo do servidor (chave, JSON, config). Erros em português: caminho vazio, não encontrado ou sem permissão. */
function readFile(p) {
  const f = expand(p).trim();
  if (!f) throw new Error('Nenhum arquivo informado: cole o conteúdo (chave ou JSON) no campo da conexão ou informe o caminho do arquivo no servidor.');
  try { return fs.readFileSync(f, 'utf8'); } catch (e) {
    const where = `"${p}"`;
    if (e.code === 'ENOENT') throw new Error(`Arquivo ${where} não encontrado no servidor. No Docker, o caminho é o de dentro do container: cole o conteúdo no campo da conexão ou monte a pasta (ex.: -v ~/.oci:/home/node/.oci:ro).`);
    if (e.code === 'EACCES' || e.code === 'EPERM') throw new Error(`Sem permissão para ler o arquivo ${where} no servidor (o app roda como o usuário "node" no Docker).`);
    if (e.code === 'EISDIR') throw new Error(`${where} é uma pasta: informe o caminho do arquivo.`);
    throw e;
  }
}
const list = (v) => (Array.isArray(v) ? v : String(v || '').split(/[,;\s]+/)).map((x) => String(x).trim()).filter(Boolean);
const last = (s) => String(s || '').split('/').pop();

/** Parser XML mínimo (respostas da AWS). Retorna árvore {name, children, text}. */
function parseXml(xml) {
  const root = { name: '#root', children: [], text: '' };
  const stack = [root];
  const re = /<(\/?)([\w:.-]+)[^>]*?(\/?)>|([^<]+)/g; let m;
  xml = xml.replace(/<\?[\s\S]*?\?>/g, '').replace(/<!--[\s\S]*?-->/g, '');
  while ((m = re.exec(xml))) {
    if (m[4] !== undefined) { stack[stack.length - 1].text += m[4]; continue; }
    if (m[1]) { stack.pop(); continue; }
    const node = { name: m[2].replace(/^.*:/, ''), children: [], text: '' };
    stack[stack.length - 1].children.push(node);
    if (!m[3]) stack.push(node);
  }
  return root;
}
const unesc = (s) => String(s || '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&').trim();
/** Navegação: child(node,'a'), all(node,'a') ; path como 'instancesSet/item' */
function child(node, p) { return p.split('/').reduce((n, name) => n && n.children.find((c) => c.name === name), node); }
function all(node, p) { const parts = p.split('/'); const parent = parts.length > 1 ? child(node, parts.slice(0, -1).join('/')) : node; return parent ? parent.children.filter((c) => c.name === parts[parts.length - 1]) : []; }
const text = (node, p) => unesc((p ? child(node, p) : node)?.text);
/** Busca recursiva por nome. */
function find(node, name, out = []) { for (const c of node.children) { if (c.name === name) out.push(c); find(c, name, out); } return out; }

/** Monta um resultado no formato que o front-end entende (igual a uma aba de planilha). */
function sheet(kind, name, rows) {
  const fields = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  return { kind, name, fields, rows: rows.map((r) => Object.fromEntries(fields.map((f) => [f, r[f] === undefined || r[f] === null ? '' : String(r[f])]))) };
}

/** VM de auto scaling ou nó de cluster (Kubernetes): colunas "Gerenciado por" e "Grupo gerenciado" na planilha de servidores.
 *  m = [tipo, nome] ou null. O book separa essas VMs da lista (a configuração delas muda o tempo todo). */
const managedCols = (m) => (m ? { 'Gerenciado por': m[0], 'Grupo gerenciado': m[1] || '' } : {});

module.exports = { userToken, errText, explain, request, sleep, pool, readIni, expand, readFile, list, last, parseXml, child, all, text, find, sheet, managedCols };
