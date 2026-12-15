/* ═══ GLPI: login numa janela dedicada (app local) ═══
 * Para quem entra no GLPI por SSO/MFA e não tem token da API:
 *   1. o servidor abre o Edge (ou Chrome) numa janela própria, com um perfil só do Book Técnico
 *      (pasta glpi-login/ na pasta de dados) e a porta de depuração presa ao 127.0.0.1;
 *   2. a pessoa entra no GLPI normalmente nessa janela;
 *   3. quando aparece a página logada (link de "sair"), o Book Técnico exporta os chamados por ela
 *      (o mesmo CSV do favorito, glpi-browser.js), lê os cookies do domínio do GLPI e fecha a janela;
 *   4. os chamados viram a entrega do GLPI (kv "glpi_drops") e a sessão fica no servidor (kv "glpi_sessions",
 *      fora dos backups): as próximas sincronizações exportam de novo com ela, até a sessão expirar.
 * Sem janela (servidor/Podman), a sessão também pode ser colada, como no glpi2people: o valor do cabeçalho Cookie
 * copiado do F12 › Rede (pastedCookie); vale se exportar os chamados (rota POST /api/cloud/glpi/cookie).
 * O perfil da janela é mantido, então o SSO costuma lembrar a conta e o próximo login é rápido.
 * Só existe onde o servidor roda na máquina da pessoa (app local, BOOK_LOCAL=1, ou BOOK_GLPI_WINDOW=1).
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const U = require('./util');
const GB = require('./glpi-browser');

const WAIT_LOGIN = 10 * 60 * 1000; // tempo para a pessoa entrar
const jobs = new Map();            // `${cliente}/${provider}` → estado do login em andamento ou do último

/** Onde procurar o navegador. BOOK_BROWSER manda (caminho do executável). */
function browserPath() {
  const env = process.env;
  if (env.BOOK_BROWSER) return fs.existsSync(env.BOOK_BROWSER) ? env.BOOK_BROWSER : '';
  const win = [env['ProgramFiles(x86)'], env.ProgramFiles, env.LOCALAPPDATA].filter(Boolean);
  const list = process.platform === 'win32'
    ? [...win.map((d) => path.join(d, 'Microsoft', 'Edge', 'Application', 'msedge.exe')), ...win.map((d) => path.join(d, 'Google', 'Chrome', 'Application', 'chrome.exe'))]
    : process.platform === 'darwin'
      ? ['/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome']
      : ['/usr/bin/microsoft-edge', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'];
  return list.find((p) => { try { return fs.statSync(p).isFile(); } catch (e) { return false; } }) || '';
}
/** A janela só faz sentido quando o servidor roda na máquina de quem usa (app local). */
const enabled = () => process.env.BOOK_LOCAL === '1' || process.env.BOOK_GLPI_WINDOW === '1';
function available() {
  if (!enabled()) return { ok: false, reason: 'A janela de login do GLPI só existe no app local (Book Técnico no Windows). No servidor, use o favorito.' };
  if (!browserPath()) return { ok: false, reason: 'Não achei o Microsoft Edge nem o Google Chrome nesta máquina. Use o favorito.' };
  return { ok: true };
}

const safe = (s) => String(s).replace(/[^a-z0-9_-]+/gi, '_').slice(0, 80);
const profileDir = (cliente, provider) => path.join(process.env.BOOK_DATA_DIR || path.join(os.homedir(), '.book-tecnico'), 'glpi-login', safe(cliente + '_' + provider));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Cliente mínimo do Chrome DevTools Protocol (WebSocket do Node 22). */
function cdp(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let n = 0; const wait = new Map(); let closed = false;
    const fail = (e) => { for (const w of wait.values()) w.reject(e); wait.clear(); };
    ws.onmessage = (ev) => {
      let m; try { m = JSON.parse(ev.data); } catch (e) { return; }
      const w = m.id && wait.get(m.id); if (!w) return;
      wait.delete(m.id);
      if (m.error) w.reject(new Error(m.error.message || 'erro do navegador')); else w.resolve(m.result || {});
    };
    ws.onclose = () => { closed = true; fail(new Error('A janela do GLPI foi fechada.')); };
    ws.onerror = () => { if (!n) reject(new Error('Não consegui falar com a janela do navegador.')); };
    ws.onopen = () => resolve({
      send: (method, params = {}, sessionId, ms = 30000) => new Promise((ok, ko) => {
        if (closed) return ko(new Error('A janela do GLPI foi fechada.'));
        const id = ++n; const t = setTimeout(() => { wait.delete(id); ko(new Error('O navegador não respondeu (' + method + ').')); }, ms);
        wait.set(id, { resolve: (v) => { clearTimeout(t); ok(v); }, reject: (e) => { clearTimeout(t); ko(e); } });
        ws.send(JSON.stringify(Object.assign({ id, method, params }, sessionId ? { sessionId } : {})));
      }),
      closed: () => closed,
      close: () => { try { ws.close(); } catch (e) { /* já fechou */ } }
    });
  });
}

/** Porta e caminho da depuração que o navegador escreve ao abrir (--remote-debugging-port=0). */
async function devtoolsUrl(dir, proc) {
  const f = path.join(dir, 'DevToolsActivePort');
  for (let i = 0; i < 100; i++) {
    if (proc.exitCode != null && i > 10) break;
    try { const [port, p] = fs.readFileSync(f, 'utf8').split(/\r?\n/); if (port && p) return `ws://127.0.0.1:${Number(port)}${p}`; } catch (e) { /* ainda não */ }
    await sleep(200);
  }
  throw new Error('O navegador abriu, mas não liberou a conexão com o Book Técnico. Feche as janelas do GLPI abertas pelo Book Técnico e tente de novo.');
}

/** Cookies do domínio do GLPI (inclui os de domínio pai, como .empresa.com.br) em formato de cabeçalho. */
function cookieHeader(cookies, host) {
  const mine = cookies.filter((c) => { const d = String(c.domain || '').replace(/^\./, '').toLowerCase(); return d && (host === d || host.endsWith('.' + d)); });
  return { header: mine.map((c) => c.name + '=' + c.value).join('; '), count: mine.length, expires: Math.max(0, ...mine.map((c) => (c.expires > 0 ? c.expires * 1000 : 0))) };
}

const LOGGED_IN = `(() => ({ in: !!document.querySelector('a[href*="logout.php"],a[href*="front/logout"]'), url: location.href }))()`;
const exportExpr = (since) => `(async () => {
  const cfg = window.CFG_GLPI || {};
  const root = (location.origin + (typeof cfg.root_doc === 'string' ? cfg.root_doc : location.pathname.replace(/\\/(front|ajax|plugins|marketplace|src)\\/.*$/, '').replace(/\\/[^/]*\\.php$/, ''))).replace(/\\/+$/, '');
  const r = await fetch(root + '/front/report.dynamic.php?' + (${GB.exportQuery})(${JSON.stringify(since)}), { credentials: 'same-origin' });
  if (!r.ok) throw new Error('O GLPI respondeu ' + r.status + ' à exportação de chamados.');
  return { root, ua: navigator.userAgent, tickets: (${GB.csvTickets})(await r.text()) };
})()`;

/** Avalia na aba; erros da página viram Error. */
async function evaluate(c, sessionId, expression, ms) {
  const r = await c.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sessionId, ms);
  if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception && r.exceptionDetails.exception.description || r.exceptionDetails.text || 'erro na página').split('\n')[0].replace(/^Error: /, ''));
  return r.result && r.result.value;
}

/**
 * Abre a janela e espera o login. onDone({tickets, since, root, cookie, ua}) grava; o retorno é o estado (status()).
 * Um login por conexão: chamar de novo enquanto a janela está aberta só devolve o estado.
 */
function start({ cliente, provider, url, onDone }) {
  const key = cliente + '/' + provider;
  const cur = jobs.get(key);
  if (cur && cur.state === 'waiting') return cur;
  const av = available(); if (!av.ok) throw Object.assign(new Error(av.reason), { status: 400 });
  const origin = GB.originOf(url); if (!origin) throw Object.assign(new Error('Informe a URL do GLPI na conexão e salve.'), { status: 400 });
  const host = new URL(origin).hostname.toLowerCase();
  const job = { state: 'waiting', message: 'Janela do GLPI aberta: entre normalmente. Ela fecha sozinha quando o login terminar.', at: Date.now() };
  jobs.set(key, job);
  const set = (state, message, extra) => Object.assign(job, { state, message, at: Date.now() }, extra || {});

  (async () => {
    const dir = profileDir(cliente, provider);
    fs.mkdirSync(dir, { recursive: true });
    try { fs.unlinkSync(path.join(dir, 'DevToolsActivePort')); } catch (e) { /* não tinha */ }
    const target = /^https?:\/\//i.test(url) ? url : origin;
    const proc = spawn(browserPath(), [`--user-data-dir=${dir}`, '--remote-debugging-port=0', '--remote-debugging-address=127.0.0.1', '--no-first-run', '--no-default-browser-check',
      '--disable-features=Translate', '--window-size=1100,820', `--app=${target}`].concat(process.env.BOOK_BROWSER_ARGS ? process.env.BOOK_BROWSER_ARGS.split(' ') : []), { stdio: 'ignore', windowsHide: false });
    proc.on('error', (e) => set('error', 'Não consegui abrir o navegador: ' + e.message));
    let c;
    try {
      c = await cdp(await devtoolsUrl(dir, proc));
      const sessions = new Map(); const t0 = Date.now();
      for (;;) {
        if (job.state !== 'waiting') return;
        if (c.closed()) return set('cancelled', 'A janela do GLPI foi fechada antes do login terminar.');
        if (Date.now() - t0 > WAIT_LOGIN) return set('error', 'O login não terminou em 10 minutos. Clique em "Entrar no GLPI" de novo.');
        const { targetInfos = [] } = await c.send('Target.getTargets');
        for (const t of targetInfos.filter((x) => x.type === 'page' && GB.originOf(x.url) === origin)) {
          let sid = sessions.get(t.targetId);
          if (!sid) { sid = (await c.send('Target.attachToTarget', { targetId: t.targetId, flatten: true })).sessionId; sessions.set(t.targetId, sid); }
          let st; try { st = await evaluate(c, sid, LOGGED_IN, 8000); } catch (e) { continue; } // página carregando
          if (!st || !st.in) continue;
          set('waiting', 'Login feito. Exportando os chamados do GLPI…');
          const since = GB.sinceOf(Date.now());
          const got = await evaluate(c, sid, exportExpr(since), 180000);
          const { cookies = [] } = await c.send('Storage.getCookies');
          const ck = cookieHeader(cookies, host);
          const saved = await onDone({ tickets: got.tickets, since, root: got.root, method: 'janela', cookie: ck.header, ua: got.ua });
          set('ok', `${saved.count} chamado(s) recebidos e sessão do GLPI guardada.`, { count: saved.count });
          try { await c.send('Browser.close', {}, null, 5000); } catch (e) { /* já fechou */ }
          return;
        }
        await sleep(1500);
      }
    } catch (e) {
      if (job.state === 'waiting') set(/fechada/.test(e.message) ? 'cancelled' : 'error', e.message);
    } finally {
      if (c) c.close();
      setTimeout(() => { if (proc.exitCode == null) try { proc.kill(); } catch (e) { /* já saiu */ } }, job.state === 'ok' ? 3000 : 0).unref();
    }
  })();
  return job;
}

const status = (cliente, provider) => jobs.get(cliente + '/' + provider) || null;

/** Sincronização com a sessão guardada: a mesma exportação, feita pelo servidor com os cookies da janela. */
async function exportWithSession(sess, cfg) {
  const since = GB.sinceOf(Date.now());
  const r = await U.request(sess.root + '/front/report.dynamic.php?' + GB.exportQuery(since), { headers: { Cookie: sess.cookie, 'User-Agent': sess.ua || 'Mozilla/5.0' }, insecure: !!cfg.insecure, timeout: 180000 });
  const txt = await r.text();
  if (/^\s*</.test(txt)) throw Object.assign(new Error('A sessão do GLPI expirou. Clique em "Entrar no GLPI" (🔑 Conexões › GLPI) para entrar de novo.'), { expired: true });
  return { tickets: GB.csvTickets(txt), since, root: sess.root, method: 'sessão' };
}

/** Endereço-base do GLPI a partir da URL da conexão (tira /front/..., /index.php e a barra do fim). */
function rootFromUrl(url) {
  const o = GB.originOf(url); if (!o) return '';
  let p = ''; try { p = new URL(/^https?:\/\//i.test(url) ? url : 'https://' + url).pathname; } catch (e) { /* só a origem */ }
  return o + p.replace(/\/(front|ajax|plugins|marketplace|src)\/.*$/, '').replace(/\/[^/]*\.php$/, '').replace(/\/+$/, '');
}
/** Cookie colado (como no glpi2people: F12 › Rede › Cookie): uma linha, sem "Cookie:", só pares nome=valor. */
function pastedCookie(txt) {
  let c = String(txt || '').trim().replace(/^cookie\s*:\s*/i, '').replace(/[\r\n]+/g, ' ').trim();
  if (!c) throw Object.assign(new Error('Cole o valor do cabeçalho Cookie.'), { status: 400 });
  if (c.length > 16000) throw Object.assign(new Error('Cookie grande demais.'), { status: 400 });
  const pairs = c.split(';').map((x) => x.trim()).filter(Boolean);
  if (!pairs.length || pairs.some((x) => !/^[^=\s;,]+=[^;]*$/.test(x))) throw Object.assign(new Error('Isso não parece um cabeçalho Cookie (nome=valor; nome2=valor2).'), { status: 400 });
  return pairs.join('; ');
}

/** Apaga o perfil da janela (sai de vez do GLPI e do SSO nela). */
function forget(cliente, provider) {
  jobs.delete(cliente + '/' + provider);
  try { fs.rmSync(profileDir(cliente, provider), { recursive: true, force: true }); } catch (e) { /* arquivo em uso: fica */ }
}

module.exports = { available, start, status, exportWithSession, forget, cookieHeader, browserPath, profileDir, rootFromUrl, pastedCookie };
