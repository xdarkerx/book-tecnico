/* ═══ Camada de dados: servidor (npm run dev) ou navegador ═══
 *
 *  - Servidor: books, templates e conexões de cloud num banco — SQLite (padrão) ou MongoDB,
 *              escolhido em ⚙️ Configurações — e sincronização com OCI/AWS/Azure/GCP.
 *  - Navegador (index.html aberto direto, sem servidor): IndexedDB, mesma interface,
 *              sem conexões de cloud.
 *
 * Identificação de um book: { cliente, ano, mes, area } → id "cliente/ano/mes/area" (slugs).
 */
(function (BT) {
  const P = BT.core.persistence;
  const slug = (s) => BT.core.utils.slug(s);

  function keyOf(o) {
    if (typeof o === 'string') { const [cliente, ano, mes, area] = o.split('/'); return { cliente, ano, mes, area, id: o }; }
    const k = { cliente: slug(o.cliente), ano: String(o.ano || ''), mes: String(o.mes || '').padStart(2, '0'), area: slug(o.area) };
    k.id = `${k.cliente}/${k.ano}/${k.mes}/${k.area}`;
    return k;
  }
  const qs = (k) => `cliente=${encodeURIComponent(k.cliente)}&ano=${k.ano}&mes=${k.mes}&area=${encodeURIComponent(k.area)}`;

  // resposta de erro sem mensagem do app (proxy, servidor fora, limite de upload…): o que provavelmente houve
  const STATUS_HINT = {
    400: 'O servidor recusou o pedido (dados inválidos). Recarregue a página e tente de novo.',
    401: 'Sua sessão terminou: entre de novo.',
    403: 'Sem permissão para fazer isso (peça a um administrador) ou o pedido veio de outro endereço.',
    404: 'Não encontrado: o item pode ter sido apagado ou o endereço do servidor mudou.',
    408: 'O servidor demorou demais para responder. Tente de novo.',
    413: 'O conteúdo ficou grande demais para o servidor ou para o proxy na frente dele (limite de upload — ex.: client_max_body_size do nginx). Reduza as imagens ou aumente o limite do proxy.',
    429: 'Pedidos demais em pouco tempo. Aguarde um pouco e tente de novo.',
    500: 'Erro interno no servidor do Book Técnico. Os detalhes ficaram em ⚙️ Configurações › Logs e auditoria › Demais informações.',
    502: 'O proxy na frente do Book Técnico não conseguiu falar com ele: o servidor pode estar parado ou reiniciando.',
    503: 'O servidor do Book Técnico está indisponível no momento (reiniciando ou sobrecarregado). Tente em instantes.',
    504: 'O proxy na frente do Book Técnico esperou demais pela resposta (operação longa ou servidor travado). Tente de novo; se repetir, aumente o tempo limite do proxy.'
  };
  async function http(method, url, body) {
    let res;
    try { res = await fetch(url, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined }); }
    catch (err) { const e = new Error('Sem resposta do servidor do Book Técnico: ele pode estar parado ou reiniciando, ou a rede/VPN caiu. Tente de novo em instantes.'); e.status = 0; e.cause = err; throw e; }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const e = new Error(data.error || STATUS_HINT[res.status] || `Erro ${res.status} do servidor${res.status >= 500 ? ' — ' + STATUS_HINT[500] : ''}`); e.status = res.status; e.data = data;
      // sessão de login terminou (expirou, foi encerrada por um admin ou por outro usuário que assumiu o book)
      if (res.status === 401 && !url.startsWith('/api/auth/') && BT.auth) BT.auth.expired(e.message);
      throw e;
    }
    return data;
  }

  // ── Servidor ───────────────────────────────────────────
  const server = {
    listClients: () => http('GET', '/api/clients'),
    listBooks: (f = {}) => http('GET', `/api/books?cliente=${encodeURIComponent(f.cliente || '')}&ano=${f.ano || ''}`),
    async getBook(k) { try { return await http('GET', '/api/book?' + qs(keyOf(k))); } catch (e) { if (e.status === 404) return null; throw e; } },
    saveBook: (k, st) => http('PUT', '/api/book?' + qs(keyOf(k)), st),
    deleteBook: (k) => http('DELETE', '/api/book?' + qs(keyOf(k))),
    // histórico de versões e revisão (comentários) do book; o histórico é ligado por cliente (padrão: desligado)
    getClientOptions: (c) => http('GET', '/api/client/options?cliente=' + encodeURIComponent(slug(c))),
    clientOverview: (c) => http('GET', '/api/client/overview?cliente=' + encodeURIComponent(slug(c))),
    saveClientOptions: (c, o) => http('PUT', '/api/client/options?cliente=' + encodeURIComponent(slug(c)), o),
    listVersions: (k) => http('GET', '/api/book/versions?' + qs(keyOf(k))),
    getVersion: (k, vid) => http('GET', '/api/book/version?' + qs(keyOf(k)) + '&vid=' + encodeURIComponent(vid)),
    saveVersion: (k, body) => http('POST', '/api/book/versions?' + qs(keyOf(k)), body || {}),
    deleteVersion: (k, vid) => http('DELETE', '/api/book/version?' + qs(keyOf(k)) + '&vid=' + encodeURIComponent(vid)),
    getReview: (k) => http('GET', '/api/book/review?' + qs(keyOf(k))),
    reviewOp: (k, op) => http('POST', '/api/book/review?' + qs(keyOf(k)), op),
    listTemplates: () => http('GET', '/api/templates'),
    saveTemplate: (t) => http('PUT', '/api/templates', t),
    deleteTemplate: (id) => http('DELETE', '/api/templates?id=' + encodeURIComponent(id)),
    getConnections: (c) => http('GET', '/api/connections?cliente=' + encodeURIComponent(slug(c))),
    saveConnections: (c, data) => http('PUT', '/api/connections?cliente=' + encodeURIComponent(slug(c)), data),
    exportConnections: (c) => http('GET', '/api/connections/export?cliente=' + encodeURIComponent(slug(c))), // com senhas (⇅ Transferir)
    cloudTest: (c, provider) => http('POST', '/api/cloud/test?cliente=' + encodeURIComponent(slug(c)), { provider }),
    getSettings: () => http('GET', '/api/settings'),
    // app local (branch app-local): arquivo do banco e histórico de edições
    localInfo: () => http('GET', '/api/local'),
    localPickFolder: (start) => http('POST', '/api/local/pick-folder', { start }),
    localSetDb: (path, mode) => http('POST', '/api/local/db', { path, mode }),
    edits: (q = {}) => http('GET', '/api/edits?' + new URLSearchParams(q)),
    saveSettings: (s) => http('PUT', '/api/settings', s),
    switchStorage: (storage, migrate) => http('POST', '/api/settings/storage', { storage, migrate }),
    storageStatus: () => http('GET', '/api/settings/storage'),
    // login
    authMe: () => http('GET', '/api/auth/me'),
    login: (username, password) => http('POST', '/api/auth/login', { username, password }),
    logout: () => http('POST', '/api/auth/logout', {}),
    setupAdmin: (u) => http('POST', '/api/auth/setup', u),
    getAuthConfig: () => http('GET', '/api/auth/config'),
    saveAuthConfig: (c) => http('PUT', '/api/auth/config', c),
    listUsers: () => http('GET', '/api/users'),
    saveUser: (u) => http('PUT', '/api/users', u),
    deleteUser: (id) => http('DELETE', '/api/users?id=' + encodeURIComponent(id)),
    endUserSessions: (id) => http('DELETE', '/api/users/sessions?id=' + encodeURIComponent(id)),
    savePrefs: (p) => http('PUT', '/api/auth/prefs', p),
    graphSync: () => http('POST', '/api/auth/graph/sync', {}),
    graphTest: (config) => http('POST', '/api/auth/graph/test', config || {}),
    // lixeira, logs, backup, excluir banco (admin)
    trash: () => http('GET', '/api/trash'),
    trashRestore: (tid, mode) => http('POST', '/api/trash/restore', { tid, mode }),
    trashPurge: (tid) => http('DELETE', '/api/trash?tid=' + encodeURIComponent(tid)),
    trashSettings: (days) => http('PUT', '/api/trash/settings', { days }),
    logs: (kind, f = {}) => http('GET', '/api/logs?' + new URLSearchParams(Object.assign({ kind }, f))),
    logRetention: () => http('GET', '/api/logs/retention'),
    saveLogRetention: (days) => http('PUT', '/api/logs/retention', { days }),
    backupConfig: () => http('GET', '/api/backup/config'),
    saveBackupConfig: (c) => http('PUT', '/api/backup/config', c),
    backupRun: () => http('POST', '/api/backup/run', {}),
    backupTest: (dest, config) => http('POST', '/api/backup/test', { dest, config }),
    async backupRestore(file, password) {
      const res = await fetch('/api/backup/restore', { method: 'POST', headers: { 'content-type': 'application/octet-stream', 'x-backup-password': password || '' }, body: file });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { const e = new Error(data.error || `Erro ${res.status}`); e.status = res.status; throw e; }
      return data;
    },
    deleteDatabase: (storage, confirm) => http('POST', '/api/settings/storage/delete', { storage, confirm }),
    // bloqueio de edição
    lock: (action, book, extra = {}) => http('POST', '/api/lock', Object.assign({ action, book }, extra)),
    lockStatus: (book) => http('GET', '/api/lock?book=' + encodeURIComponent(book)),
    locks: () => http('GET', '/api/locks'),
    saveMongoConfig: (cfg) => http('PUT', '/api/settings/mongo', cfg),
    testMongo: (cfg) => http('POST', '/api/settings/mongo/test', cfg),
    deleteClient: (c) => http('DELETE', '/api/client?cliente=' + encodeURIComponent(slug(c))),
    deleteYear: (c, ano) => http('DELETE', `/api/year?cliente=${encodeURIComponent(slug(c))}&ano=${encodeURIComponent(ano)}`),
    getSession: (sid) => http('GET', '/api/session?sid=' + encodeURIComponent(sid)),
    saveSession: (sid, data) => http('PUT', '/api/session?sid=' + encodeURIComponent(sid), data),
    // CSS do book: global (cliente vazio) e por cliente
    bookCss: (c) => http('GET', '/api/book-css?cliente=' + encodeURIComponent(c ? slug(c) : '')),
    bookCssList: () => http('GET', '/api/book-css/list'),
    saveBookCss: (c, css, nome) => http('PUT', '/api/book-css?cliente=' + encodeURIComponent(c ? slug(c) : ''), { css, nome }),
    // e-mail e geração automática do book
    mailConfig: () => http('GET', '/api/mail/config'),
    saveMailConfig: (c) => http('PUT', '/api/mail/config', c),
    mailTest: (to) => http('POST', '/api/mail/test', { to }),
    automationBase: () => http('GET', '/api/automation/base'),
    saveAutomationBase: (b) => http('PUT', '/api/automation/base', b),
    automation: (c, draft) => http('GET', '/api/automation?' + new URLSearchParams(Object.assign({ cliente: slug(c) }, draft ? Object.assign({ draft: '1' }, draft) : {}))),
    saveAutomation: (c, b) => http('PUT', '/api/automation?cliente=' + encodeURIComponent(slug(c)), b),
    runAutomation: (c, month) => http('POST', '/api/automation/run?cliente=' + encodeURIComponent(slug(c)), month || {}),
    saveSyncProfile: (c, p) => http('PUT', '/api/automation/profile?cliente=' + encodeURIComponent(slug(c)), p),
    fetchImage: (url) => http('POST', '/api/image/fetch', { url }),
    glpiLogin: (c, p) => http('POST', `/api/cloud/glpi/login?cliente=${encodeURIComponent(slug(c))}&provider=${encodeURIComponent(p)}`, {}),
    glpiLoginStatus: (c, p) => http('GET', `/api/cloud/glpi/login?cliente=${encodeURIComponent(slug(c))}&provider=${encodeURIComponent(p)}`),
    glpiCookie: (c, p, cookie) => http('POST', `/api/cloud/glpi/cookie?cliente=${encodeURIComponent(slug(c))}&provider=${encodeURIComponent(p)}`, { cookie }),
    glpiLogout: (c, p) => http('POST', `/api/cloud/glpi/logout?cliente=${encodeURIComponent(slug(c))}&provider=${encodeURIComponent(p)}`, {}),
    glpiBookmarklet: (c, p) => http('GET', `/api/cloud/glpi/bookmarklet?cliente=${encodeURIComponent(slug(c))}&provider=${encodeURIComponent(p)}&origin=${encodeURIComponent(location.origin)}`),
    msSession: (c, p) => http('GET', `/api/cloud/ms/session?cliente=${encodeURIComponent(slug(c))}&provider=${encodeURIComponent(p)}`),
    msLogin: (c, provider, mode) => http('POST', '/api/cloud/ms/login?cliente=' + encodeURIComponent(slug(c)), { provider, mode }),
    msStatus: (id) => http('GET', '/api/cloud/ms/login?id=' + encodeURIComponent(id)),
    msCancel: (id) => http('DELETE', '/api/cloud/ms/login?id=' + encodeURIComponent(id)),
    msLogout: (c, p) => http('DELETE', `/api/cloud/ms/session?cliente=${encodeURIComponent(slug(c))}&provider=${encodeURIComponent(p)}`),
    cloudPull: (c, provider, kinds, extra = {}) => http('POST', '/api/cloud/pull?cliente=' + encodeURIComponent(slug(c)), Object.assign({ provider, kinds }, extra))
  };

  // ── Navegador (IndexedDB) ──────────────────────────────
  const IDX = 'books-index';
  const entry = (k, st) => ({ key: k.id, clienteSlug: k.cliente, ano: k.ano, mes: k.mes, areaSlug: k.area, cliente: st.meta.cliente || k.cliente, area: st.meta.area || k.area, template: st.template || '', updatedAt: st.savedAt || Date.now(), createdAt: st.createdAt || Date.now() });
  /** Histórico de versões sem servidor (IndexedDB): mesmas regras do servidor (js/core/book-history.js).
   *  Chaves: versions:<book> (índice), version:<book>|<vid> (estado sem as imagens), vblob:<book>|<id> (cada
   *  imagem uma vez só), review:<book>. Tudo do mesmo book passa por uma fila (uma gravação de cada vez). */
  let lserial = null;
  const queue = (id, fn) => (lserial || (lserial = BT.bookHistory.serializer()))(id, fn);
  const OFF_MSG = 'O histórico de versões está desligado para este cliente. Ligue em 👤 Cliente › 🕘 Histórico.';
  const localOptions = async (c) => { const o = ((await P.get('client-options')) || {})[slug(c)] || {}; const team = (((await P.get('settings')) || {}).defaults || {}).clientDefaults;
    return Object.assign({ cliente: slug(c), at: o.at || 0, reviewAt: o.reviewAt || 0 }, BT.bookHistory.clientOptions(o, team)); };
  const cfgOf = async (id) => (await localOptions(String(id).split('/')[0])).versionsCfg;
  const localHistory = {
    idx: async (id) => (await P.get('versions:' + id)) || { list: [] },
    async store(id, idx, st, meta) {
      const H = BT.bookHistory, { v, state, blobs } = H.prepare(st, meta);
      const have = H.blobRefs(idx.list), added = [];
      try {
        for (const [b, data] of blobs) if (!have.has(b)) { await P.set(`vblob:${id}|${b}`, data); added.push(b); }
        await P.set(`version:${id}|${v.vid}`, state);
      } catch (e) { for (const b of added) { try { await P.del(`vblob:${id}|${b}`); } catch (x) { /* sem espaço */ } } throw e; }
      const { keep, drop } = H.prune([v, ...idx.list], Date.now(), await cfgOf(id));
      idx.list = keep; await P.set('versions:' + id, idx);
      await localHistory.discard(id, keep, drop);
      return H.pub(v);
    },
    /** Apaga as versões de drop e as imagens que só elas usavam. */
    async discard(id, keep, drop) {
      const H = BT.bookHistory, live = H.blobRefs(keep);
      for (const x of drop) await P.del(`version:${id}|${x.vid}`);
      for (const b of H.blobRefs(drop)) if (!live.has(b)) await P.del(`vblob:${id}|${b}`);
    },
    async beforeSave(k) {
      if (!(await localOptions(k.cliente)).versions) return; // desligado para o cliente
      return queue(k.id, async () => {
        const H = BT.bookHistory, idx = await localHistory.idx(k.id), now = Date.now();
        if (!H.due(idx.list, now, idx.checkedAt, await cfgOf(k.id))) return;
        const prev = await P.get('book:' + k.id); if (!prev) return;
        if (idx.list[0] && idx.list[0].fp === H.fingerprint(prev)) { idx.checkedAt = now; await P.set('versions:' + k.id, idx); return; }
        await localHistory.store(k.id, idx, prev, { kind: 'auto' });
      });
    },
    async snapshot(k, body) {
      if (!(await localOptions(k.cliente)).versions) { // desligado: restaurar funciona, só não guarda o "antes de restaurar"
        if (body.kind === 'restore') return null;
        const e = new Error(OFF_MSG); e.status = 409; throw e;
      }
      return queue(k.id, async () => {
        const st = await P.get('book:' + k.id); if (!st) throw new Error('Book não encontrado.');
        const kind = body.kind === 'restore' ? 'restore' : 'manual';
        return localHistory.store(k.id, await localHistory.idx(k.id), st, { kind, label: String(body.label || '').trim() || (kind === 'restore' ? 'Antes de restaurar' : 'Versão salva'), by: body.author || '' });
      });
    },
    list(k) {
      // sem servidor não há limpeza periódica: as automáticas com mais de 90 dias saem quando o histórico é aberto
      return queue(k.id, async () => {
        const H = BT.bookHistory, st = await P.get('book:' + k.id), idx = await localHistory.idx(k.id);
        const { keep, drop } = H.prune(idx.list, Date.now(), await cfgOf(k.id));
        if (drop.length) { idx.list = keep; await P.set('versions:' + k.id, idx); await localHistory.discard(k.id, keep, drop); }
        const o = await localOptions(k.cliente);
        return { enabled: o.versions, cfg: o.versionsCfg, current: st ? Object.assign({ fp: H.fingerprint(st), savedAt: st.savedAt || 0 }, H.summary(st)) : null, versions: idx.list.map(H.pub) };
      });
    },
    async get(k, vid) {
      const H = BT.bookHistory, st = await P.get(`version:${k.id}|${vid}`); if (!st) throw new Error('Versão não encontrada (pode ter saído do histórico).');
      const blobs = new Map();
      for (const b of H.blobIds(st)) { const data = await P.get(`vblob:${k.id}|${b}`); if (typeof data === 'string') blobs.set(b, data); }
      const info = (await localHistory.idx(k.id)).list.find((x) => x.vid === vid);
      return { vid, state: H.unpack(st, blobs), info: info ? H.pub(info) : null };
    },
    remove(k, vid) {
      return queue(k.id, async () => {
        const idx = await localHistory.idx(k.id), gone = idx.list.filter((x) => x.vid === vid);
        idx.list = idx.list.filter((x) => x.vid !== vid);
        await P.set('versions:' + k.id, idx); await localHistory.discard(k.id, idx.list, gone);
        return { ok: true };
      });
    },
    forget(id) {
      return queue(id, async () => {
        await localHistory.discard(id, [], (await localHistory.idx(id)).list);
        await P.del('versions:' + id); await P.del('review:' + id);
      });
    }
  };
  const noCloud = () => { throw new Error('Conexões de cloud exigem o servidor: rode "npm run dev" e acesse http://localhost:5173'); };
  const local = {
    async listClients() {
      const map = {};
      for (const e of (await P.get(IDX)) || []) {
        const c = map[e.clienteSlug] = map[e.clienteSlug] || { slug: e.clienteSlug, nome: e.cliente, books: 0, anos: new Set(), areas: new Set(), updatedAt: 0 };
        c.books++; c.anos.add(e.ano); c.areas.add(e.area); if (e.updatedAt > c.updatedAt) { c.updatedAt = e.updatedAt; c.nome = e.cliente; }
      }
      for (const c of (await P.get('clients-extra')) || []) if (!map[c.slug]) map[c.slug] = { slug: c.slug, nome: c.nome, books: 0, anos: new Set(), areas: new Set(), updatedAt: 0 };
      return Object.values(map).map((c) => Object.assign(c, { anos: [...c.anos].sort().reverse(), areas: [...c.areas] })).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
    },
    async listBooks(f = {}) { return ((await P.get(IDX)) || []).filter((e) => (!f.cliente || e.clienteSlug === slug(f.cliente)) && (!f.ano || e.ano === String(f.ano))).sort((a, b) => b.updatedAt - a.updatedAt); },
    async getBook(k) { return (await P.get('book:' + keyOf(k).id)) || null; },
    async saveBook(k, st) {
      k = keyOf(k); st.savedAt = Date.now(); st.createdAt = st.createdAt || st.savedAt;
      try { await localHistory.beforeSave(k); } catch (e) { console.warn('Histórico de versões: não foi possível guardar a cópia automática', e); } // nunca impede de gravar o book
      await P.set('book:' + k.id, st);
      const idx = ((await P.get(IDX)) || []).filter((e) => e.key !== k.id); idx.push(entry(k, st)); await P.set(IDX, idx);
      let reopened = false; // aprovado e editado depois: volta para "Em revisão"
      try {
        const o = await localOptions(k.cliente);
        if (o.review && o.reviewCfg.reopen) await queue('r:' + k.id, async () => { const next = BT.bookHistory.afterEdit(await P.get('review:' + k.id), BT.bookHistory.editFp(st)); if (next) { await P.set('review:' + k.id, next); reopened = true; } });
      } catch (e) { console.warn('Revisão: não foi possível atualizar a situação do book', e); }
      return Object.assign({ savedAt: st.savedAt }, reopened ? { reviewReopened: true } : {});
    },
    async deleteBook(k) { k = keyOf(k); await P.del('book:' + k.id); await localHistory.forget(k.id); await P.set(IDX, ((await P.get(IDX)) || []).filter((e) => e.key !== k.id)); },
    async deleteYear(c, ano) {
      const all = (await P.get(IDX)) || [], gone = all.filter((e) => e.clienteSlug === slug(c) && e.ano === String(ano));
      for (const e of gone) { await P.del('book:' + e.key); await localHistory.forget(e.key); }
      await P.set(IDX, all.filter((e) => !gone.includes(e)));
      return { books: gone.length };
    },
    async deleteClient(c) {
      const all = (await P.get(IDX)) || [], gone = all.filter((e) => e.clienteSlug === slug(c));
      for (const e of gone) { await P.del('book:' + e.key); await localHistory.forget(e.key); }
      await P.set(IDX, all.filter((e) => !gone.includes(e)));
      await P.set('clients-extra', ((await P.get('clients-extra')) || []).filter((x) => x.slug !== slug(c)));
      return { books: gone.length };
    },
    getClientOptions: (c) => localOptions(c),
    async saveClientOptions(c, o) {
      const hasV = typeof (o || {}).versions === 'boolean', hasR = typeof (o || {}).review === 'boolean';
      const vc = (o || {}).versionsCfg, rc = (o || {}).reviewCfg, H = BT.bookHistory;
      if (!hasV && !hasR && !vc && !rc) throw new Error('Informe o que ligar ou desligar (histórico ou revisão).');
      const all = (await P.get('client-options')) || {}; const cur = all[slug(c)] || {}, eff = await localOptions(c);
      all[slug(c)] = Object.assign({}, cur, hasV ? { versions: o.versions, at: Date.now() } : {}, hasR ? { review: o.review, reviewAt: Date.now() } : {}, vc ? { versionsCfg: H.histCfg(Object.assign({}, eff.versionsCfg, vc)) } : {}, rc ? { reviewCfg: H.reviewCfg(Object.assign({}, eff.reviewCfg, rc)) } : {}); await P.set('client-options', all);
      return localOptions(c);
    },
    async clientOverview(c) {
      const o = await localOptions(c), H = BT.bookHistory, books = [];
      for (const b of await local.listBooks({ cliente: c })) books.push({ key: b.key, ano: b.ano, mes: b.mes, area: b.area, updatedAt: b.updatedAt, review: H.reviewSummary(await P.get('review:' + b.key), o.reviewCfg), versions: H.versionsSummary((await localHistory.idx(b.key)).list) });
      return { options: o, books };
    },
    listVersions: (k) => localHistory.list(keyOf(k)),
    getVersion: (k, vid) => localHistory.get(keyOf(k), vid),
    saveVersion: (k, body) => localHistory.snapshot(keyOf(k), body || {}),
    deleteVersion: (k, vid) => localHistory.remove(keyOf(k), vid),
    async getReview(k) { return BT.bookHistory.normReview(await P.get('review:' + keyOf(k).id)); },
    reviewOp(k, op) {
      const id = keyOf(k).id;
      return queue('r:' + id, async () => {
        const d = BT.bookHistory.applyReview(await P.get('review:' + id), op, { id: '', name: op.author || 'Anônimo', admin: true }, Date.now(), (await localOptions(id.split('/')[0])).reviewCfg, op.op === 'status' && op.status === 'approved' ? BT.bookHistory.editFp((await P.get('book:' + id)) || {}) : '');
        const last = d.last; delete d.last;
        await P.set('review:' + id, d);
        return Object.assign({}, d, { last });
      });
    },
    async getSession() { return null; },
    async saveSession() {},
    async listTemplates() { return (await P.get('templates')) || []; },
    async saveTemplate(t) { const id = slug(t.id || t.name); const l = ((await P.get('templates')) || []).filter((x) => x.id !== id); l.push(Object.assign({}, t, { id, createdAt: Date.now() })); await P.set('templates', l); return { id }; },
    async deleteTemplate(id) { await P.set('templates', ((await P.get('templates')) || []).filter((x) => x.id !== id)); },
    async getConnections(c) { return { nome: c, providers: {} }; },
    async exportConnections(c) { return { nome: c, providers: {} }; },
    async saveConnections(c, data) { const l = ((await P.get('clients-extra')) || []).filter((x) => x.slug !== slug(c)); l.push({ slug: slug(c), nome: data.nome || c }); await P.set('clients-extra', l); },
    bookCss: async () => ({ global: '', client: '' }), // sem servidor: sempre o CSS padrão
    async getSettings() {
      const s = (await P.get('settings')) || {};
      return { storage: 'browser', defaults: Object.assign({ template: 'infracloud', disabled: {}, extraGroups: [], comparativo: true }, s.defaults || {}),
        storageInfo: { storage: 'browser', label: 'Navegador (IndexedDB)', lockedByEnv: true, options: [] } };
    },
    async saveSettings(body) { const s = (await P.get('settings')) || {}; s.defaults = Object.assign({}, s.defaults || {}, body.defaults || {}); await P.set('settings', s); return local.getSettings(); },
    switchStorage: () => { throw new Error('SQLite e MongoDB exigem o servidor: rode "npm run dev" ou o container.'); },
    storageStatus: async () => (await local.getSettings()).storageInfo,
    authMe: async () => ({ enabled: false, needsSetup: false, user: null, saml: { enabled: false }, lock: { enabled: false } }),
    locks: async () => [],
    saveMongoConfig: () => { throw new Error('MongoDB exige o servidor.'); },
    testMongo: () => { throw new Error('MongoDB exige o servidor.'); },
    cloudTest: noCloud, cloudPull: noCloud
  };

  const A = {
    mode: 'local',
    keyOf, slug,
    async init() {
      if (/^https?:$/.test(location.protocol)) {
        try { const h = await (await fetch('/api/health', { cache: 'no-store' })).json(); if (h && h.mode === 'server') { A.mode = 'server'; A.providers = h.providers || []; A.storage = h.storage || null; A.version = h.version || ''; A.local = h.local || null; } } catch (e) { /* sem servidor */ }
      }
      Object.assign(A, A.mode === 'server' ? server : local);
      if (A.mode === 'local') await migrateOldSessions();
      return A.mode;
    }
  };

  /** Versão anterior guardava "sessões" no IndexedDB: converte em books. */
  async function migrateOldSessions() {
    const old = (await P.get('sessions')) || [];
    const single = await P.get('state');
    if (single) old.push({ id: '__state__', _st: single });
    for (const s of old) {
      const st = s._st || (await P.get('session:' + s.id)); if (!st || !st.meta) continue;
      const m = st.meta;
      const k = keyOf({ cliente: m.cliente || 'sem-cliente', ano: m.ano || new Date().getFullYear(), mes: m.mes || '01', area: m.area || 'infracloud' });
      if (!(await local.getBook(k))) await local.saveBook(k, st);
      if (s.id !== '__state__') await P.del('session:' + s.id);
    }
    if (old.length) { await P.del('sessions'); await P.del('state'); }
  }

  BT.api = A;
})(window.BT);
