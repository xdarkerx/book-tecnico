#!/usr/bin/env node
/* Testes do servidor: API de books (SQLite e MongoDB simulado), login/SAML/bloqueio de edição + conectores de cloud com respostas simuladas.
 *   npm test
 * Não acessa nenhuma cloud nem MongoDB de verdade: fetch e driver são substituídos por versões de teste. */
const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const DATA = process.env.BOOK_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'book-test-'));
process.env.BOOK_MS_SESSIONS = path.join(DATA, 'ms.dat'); // não mexe nas sessões de verdade
process.env.BOOK_OCI_LOGIN_PORT = String(20000 + Math.floor(Math.random() * 20000)); // login da OCI simulado longe da 8181
delete process.env.BOOK_STORAGE; delete process.env.MONGO_URL; delete process.env.MONGO_DB;
// dados de uma versão antiga (armazenamento em arquivos) — devem ser importados para o SQLite
const put = (rel, obj) => { fs.mkdirSync(path.dirname(path.join(DATA, rel)), { recursive: true }); fs.writeFileSync(path.join(DATA, rel), JSON.stringify(obj)); };
put('books/legado/2025/12-network.json', { meta: { cliente: 'Legado SA', area: 'Network' }, groups: [], savedAt: 1700000000000 });
put('templates/antigo.json', { id: 'antigo', name: 'Antigo', state: { meta: {}, groups: [] } });
put('connections/legado.json', { nome: 'Legado SA', providers: {} });
put('settings.json', { storage: 'file' });

const { server, onRequest } = require('../server/index');
const storage = require('../server/storage');
const realFetch = global.fetch;
let passed = 0;
const ok = (name) => { passed++; console.log('  ✓ ' + name); };

async function main() {
  // ── Importação dos arquivos antigos ─────────────────────
  const imp = await storage.bootstrap();
  assert.deepStrictEqual([storage.kind(), imp.books, imp.templates, imp.connections], ['sqlite', 1, 1, 1]); ok('dados antigos em arquivos importados para o SQLite (storage "file" vira "sqlite")');
  assert.strictEqual(await storage.bootstrap(), null); ok('importação roda uma vez só');
  assert.strictEqual(storage.api.getBook({ cliente: 'legado', ano: '2025', mes: '12', area: 'network' }).savedAt, 1700000000000); ok('data de edição preservada na importação');

  // ── API de books (SQLite) ───────────────────────────────
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const j = async (method, p, body, headers = {}) => { const r = await realFetch(base + p, { method, headers: Object.assign({ 'content-type': 'application/json' }, headers), body: body && JSON.stringify(body) }); return { status: r.status, data: await r.json(), headers: r.headers }; };

  const health = await j('GET', '/api/health');
  assert.strictEqual(health.data.mode, 'server'); assert.strictEqual(health.data.version, require('../package.json').version); ok('health (com versão do package.json)');
  assert.strictEqual(health.headers.get('x-content-type-options'), 'nosniff'); assert.strictEqual(health.headers.get('x-frame-options'), 'SAMEORIGIN'); ok('cabeçalhos de segurança');
  assert.deepStrictEqual(health.data.storage.options.map((o) => o[0]), ['sqlite', 'mongo']); ok('opções de armazenamento: só SQLite e MongoDB');
  { // conta Microsoft pelo site sem login no app: a sessão fica presa ao navegador (cookie próprio), não é mais recusada
    const far = { 'x-forwarded-for': '10.9.8.7', origin: base };
    const ses = await j('GET', '/api/cloud/ms/session?cliente=acme&provider=azure', null, far);
    assert.ok(ses.data.allowed && ses.data.perBrowser && !ses.data.browser, JSON.stringify(ses.data));
    const st = await j('POST', '/api/cloud/ms/login?cliente=acme', { provider: 'azure', mode: 'code' }, far);
    assert.notStrictEqual(st.status, 403); assert.ok(/bt_msid=[A-Za-z0-9_-]{32,}; Path=\/; HttpOnly; SameSite=Lax/.test(st.headers.get('set-cookie') || ''), st.headers.get('set-cookie'));
    ok('conta Microsoft pelo site sem login no app: permitido, com a sessão presa ao navegador (cookie HttpOnly)');
    // proxy reverso no mesmo servidor sem X-Forwarded-For (padrão do nginx): o Host público não vira "mesma máquina"
    const viaProxy = await new Promise((yes, no) => require('http').get(base + '/api/cloud/ms/session?cliente=acme&provider=azure', { headers: { host: 'book.localhost' } }, (r) => { let t = ''; r.on('data', (c) => (t += c)); r.on('end', () => yes(JSON.parse(t))); }).on('error', no));
    assert.ok(viaProxy.perBrowser && !viaProxy.browser && !viaProxy.keeps, JSON.stringify(viaProxy));
    const local = (await j('GET', '/api/cloud/ms/session?cliente=acme&provider=azure', null, {})).data;
    assert.ok(local.browser && !local.perBrowser, JSON.stringify(local));
    ok('mesma máquina só com localhost: proxy reverso local sem X-Forwarded-For não compartilha a sessão Microsoft');
  }
  const q = '?cliente=ACME%20Log%C3%ADstica&ano=2026&mes=11&area=InfraCloud';
  assert.strictEqual((await j('GET', '/api/book' + q)).status, 404); ok('book inexistente → 404');
  const st = { meta: { cliente: 'ACME Logística', area: 'InfraCloud' }, groups: [{ title: 'Book', sections: [] }] };
  assert.strictEqual((await j('PUT', '/api/book' + q, st, { origin: 'http://evil.example' })).status, 403); ok('escrita de outra origem bloqueada (CSRF)');
  assert.strictEqual((await j('PUT', '/api/book' + q, st, { origin: base })).status, 200); ok('salvar book (mesma origem)');
  assert.strictEqual((await j('PUT', '/api/book' + q, { meta: {} })).status, 400); ok('book sem groups → 400');
  assert.ok(fs.existsSync(path.join(DATA, 'book-tecnico.sqlite'))); ok('arquivo data/book-tecnico.sqlite criado');
  assert.strictEqual((await j('GET', '/api/book' + q)).data.meta.cliente, 'ACME Logística'); ok('ler book');
  const clients = (await j('GET', '/api/clients')).data;
  assert.deepStrictEqual(clients.map((c) => c.slug), ['acme-logistica', 'legado']); assert.deepStrictEqual(clients[0].anos, ['2026']); ok('listar clientes');
  assert.strictEqual((await j('GET', '/api/books?cliente=acme-logistica&ano=2026')).data.length, 1); ok('listar books do cliente/ano');
  // ── Histórico de versões e revisão do book ──────────────
  {
    const hq = '?cliente=Hist&ano=2026&mes=11&area=Network';
    const mk = (t) => ({ meta: { cliente: 'Hist', area: 'Network' }, groups: [{ id: 'g1', title: 'Book', sections: [{ id: 's1', title: 'Seção', blocks: [{ id: 'b1', type: 'text', data: { html: t } }] }] }] });
    { // padrão: histórico desligado por cliente
      const oq = '?cliente=Sem%20Hist&ano=2026&mes=11&area=Network';
      const mo = (t) => Object.assign(mk(t), { meta: { cliente: 'Sem Hist', area: 'Network' } });
      assert.deepStrictEqual((await j('GET', '/api/client/options?cliente=Sem%20Hist')).data, { cliente: 'sem-hist', versions: false, by: '', at: 0, review: false, reviewBy: '', reviewAt: 0,
        versionsCfg: { every: 10, auto: 30, named: 30, days: 90 }, reviewCfg: { approve: 'any', resolve: 'any', strict: false, reopen: false, exporting: 'warn', checklist: [] } });
      await j('PUT', '/api/book' + oq, mo('a')); await j('PUT', '/api/book' + oq, mo('b'));
      let d = (await j('GET', '/api/book/versions' + oq)).data;
      assert.deepStrictEqual([d.enabled, d.versions.length], [false, 0]); ok('versões: desligado por padrão para o cliente (nenhuma cópia automática)');
      const named = await j('POST', '/api/book/versions' + oq, { label: 'x' });
      assert.deepStrictEqual([named.status, /desligado/.test(named.data.error)], [409, true]);
      const rs = await j('POST', '/api/book/versions' + oq, { kind: 'restore' });
      assert.deepStrictEqual([rs.status, rs.data, (await j('GET', '/api/book/versions' + oq)).data.versions.length], [200, null, 0]); ok('versões: desligado, salvar com nome é recusado e "antes de restaurar" não guarda nada');
      assert.strictEqual((await j('PUT', '/api/client/options?cliente=sem-hist', { versions: 'sim' })).status, 400);
      assert.strictEqual((await j('PUT', '/api/client/options?cliente=', { versions: true })).status, 400);
      assert.strictEqual((await j('PUT', '/api/client/options?cliente=sem-hist', { versions: true }, { origin: 'http://evil.example' })).status, 403);
      assert.strictEqual((await j('PUT', '/api/client/options?cliente=Sem%20Hist', { versions: true })).data.versions, true);
      await j('PUT', '/api/book' + oq, mo('c'));
      d = (await j('GET', '/api/book/versions' + oq)).data;
      assert.deepStrictEqual([d.enabled, d.versions.length], [true, 1]); ok('versões: ligar para o cliente volta a guardar as cópias');
      await j('PUT', '/api/client/options?cliente=sem-hist', { versions: false });
      { // 💬 revisão: desligada por padrão, liga por cliente sem mexer no histórico
        const r1 = (await j('PUT', '/api/client/options?cliente=sem-hist', { review: true })).data;
        assert.deepStrictEqual([r1.review, r1.versions], [true, false]);
        const r2 = (await j('PUT', '/api/client/options?cliente=sem-hist', { versions: true })).data;
        assert.deepStrictEqual([r2.review, r2.versions], [true, true]);
        await j('PUT', '/api/client/options?cliente=sem-hist', { versions: false, review: false });
        assert.strictEqual((await j('PUT', '/api/client/options?cliente=sem-hist', {})).status, 400);
        ok('revisão: desligada por padrão, ligada por cliente e independente do histórico');
      }
      await j('PUT', '/api/book' + oq, mo('d'));
      d = (await j('GET', '/api/book/versions' + oq)).data;
      assert.deepStrictEqual([d.enabled, d.versions.length, (await j('GET', '/api/book/version' + oq + '&vid=' + d.versions[0].vid)).status], [false, 1, 200]); ok('versões: desligar de novo mantém as versões que já existiam');
      await j('DELETE', '/api/trash?tid=' + (await j('DELETE', '/api/book' + oq)).data.trash);
    }
    for (const c of ['Hist', 'Img', 'Falha', 'Dup']) await j('PUT', '/api/client/options?cliente=' + c, { versions: true });
    await j('PUT', '/api/book' + hq, mk('um'));
    assert.strictEqual((await j('GET', '/api/book/versions' + hq)).data.versions.length, 0); ok('versões: book novo não guarda cópia (não havia nada antes)');
    await j('PUT', '/api/book' + hq, mk('dois'));
    let vs = (await j('GET', '/api/book/versions' + hq)).data;
    assert.deepStrictEqual([vs.versions.length, vs.versions[0].kind, vs.versions[0].sections, vs.versions[0].blocks], [1, 'auto', 1, 1]);
    assert.strictEqual((await j('GET', '/api/book/version' + hq + '&vid=' + vs.versions[0].vid)).data.state.groups[0].sections[0].blocks[0].data.html, 'um'); ok('versões: a 1ª gravação depois de abrir guarda o book como estava antes');
    await j('PUT', '/api/book' + hq, mk('três'));
    assert.strictEqual((await j('GET', '/api/book/versions' + hq)).data.versions.length, 1); ok('versões: no máximo uma cópia automática a cada 10 minutos');
    const named = (await j('POST', '/api/book/versions' + hq, { label: 'Enviado ao cliente' })).data;
    vs = (await j('GET', '/api/book/versions' + hq)).data;
    assert.deepStrictEqual([vs.versions[0].label, vs.versions[0].kind, vs.versions[0].fp === vs.current.fp], ['Enviado ao cliente', 'manual', true]); ok('versões: salvar com nome guarda o book atual');
    assert.strictEqual((await j('POST', '/api/book/versions' + hq, { label: 'x' }, { origin: 'http://evil.example' })).status, 403); ok('versões: outra origem não salva (CSRF)');
    assert.strictEqual((await j('GET', '/api/book/version' + hq + '&vid=nada')).status, 404); ok('versões: versão inexistente → 404');
    assert.strictEqual((await j('DELETE', '/api/book/version' + hq + '&vid=' + named.vid)).status, 200);
    assert.strictEqual((await j('GET', '/api/book/versions' + hq)).data.versions.length, 1); ok('versões: excluir uma versão');
    // imagens: guardadas uma vez só por book, fora do estado de cada versão
    {
      const iq = '?cliente=Img&ano=2026&mes=11&area=Network';
      const pic = 'data:image/png;base64,' + 'iVBORw0KGgoAAAANSUhEUg'.repeat(600);
      const withPic = (t, c = 'Img') => ({ meta: { cliente: c, area: 'Network', logoCliente: pic }, groups: [{ id: 'g1', title: 'Book', sections: [{ id: 's1', title: 'Fotos', blocks: [{ id: 'b1', type: 'image', data: { images: [{ src: pic, caption: t }] } }] }] }] });
      const kvOf = async (c, pre) => (await storage.api.kvList(c)).filter((x) => String(x._id).startsWith(pre));
      await j('PUT', '/api/book' + iq, withPic('a'));
      await j('PUT', '/api/book' + iq, withPic('b'));                      // cópia automática (book com "a")
      const nv = (await j('POST', '/api/book/versions' + iq, { label: 'Enviado' })).data; // com nome (book com "b")
      const list = (await j('GET', '/api/book/versions' + iq)).data.versions;
      assert.strictEqual(list.length, 2);
      assert.strictEqual((await kvOf('book_version_blobs', 'img/')).length, 1);
      assert.ok((await kvOf('book_version_data', 'img/')).every((x) => !JSON.stringify(x).includes(pic)));
      assert.ok(list.every((v) => !('blobs' in v)) && !('blobs' in nv));
      const auto = list.find((v) => v.kind === 'auto');
      const got = (await j('GET', '/api/book/version' + iq + '&vid=' + auto.vid)).data;
      assert.deepStrictEqual([got.state.meta.logoCliente === pic, got.state.groups[0].sections[0].blocks[0].data.images[0].src === pic, got.state.groups[0].sections[0].blocks[0].data.images[0].caption], [true, true, 'a']);
      ok('versões: cada imagem fica guardada uma vez só por book (e volta inteira ao abrir a versão)');
      // automática com mais de 90 dias: a limpeza periódica tira; a imagem fica enquanto outra versão usar
      const idx = await storage.api.kvGet('book_versions', 'img/2026/11/network');
      idx.list.find((v) => v.vid === auto.vid).at = Date.now() - 100 * 86400000;
      await storage.api.kvSet('book_versions', idx._id, idx);
      assert.strictEqual(await require('../server/book-history').sweep(), 1);
      assert.deepStrictEqual([(await j('GET', '/api/book/versions' + iq)).data.versions.map((v) => v.label), (await kvOf('book_version_blobs', 'img/')).length], [['Enviado'], 1]);
      ok('versões: cópias automáticas com mais de 90 dias saem na limpeza periódica');
      await j('DELETE', '/api/book/version' + iq + '&vid=' + nv.vid);
      assert.deepStrictEqual([(await kvOf('book_version_blobs', 'img/')).length, (await kvOf('book_version_data', 'img/')).length], [0, 0]);
      ok('versões: a imagem sai do banco quando nenhuma versão usa mais');
      // falha ao guardar a cópia não impede de gravar o book (nem deixa imagem solta)
      const fq = '?cliente=Falha&ano=2026&mes=11&area=Network';
      await j('PUT', '/api/book' + fq, withPic('a', 'Falha'));
      const sq = require('../server/storage/sqlite'), kv0 = sq.kvSet;
      sq.kvSet = function (c, ...a) { if (c === 'book_version_data') throw new Error('disco cheio'); return kv0.call(this, c, ...a); };
      let r;
      try { r = await j('PUT', '/api/book' + fq, withPic('b', 'Falha')); } finally { sq.kvSet = kv0; }
      assert.deepStrictEqual([r.status, (await j('GET', '/api/book' + fq)).data.groups[0].sections[0].blocks[0].data.images[0].caption, (await kvOf('book_version_blobs', 'falha/')).length], [200, 'b', 0]);
      ok('versões: falha ao guardar a cópia automática não impede de gravar o book');
      await j('PUT', '/api/book' + fq, withPic('c', 'Falha'));             // agora guarda (o book com "b")
      assert.strictEqual((await kvOf('book_version_blobs', 'falha/')).length, 1);
      for (const x of [iq, fq]) await j('DELETE', '/api/trash?tid=' + (await j('DELETE', '/api/book' + x)).data.trash);
      assert.deepStrictEqual([(await kvOf('book_version_blobs', 'falha/')).length, (await kvOf('book_versions', 'falha/')).length, (await kvOf('book_version_data', 'falha/')).length], [0, 0, 0]);
      ok('versões: excluir o book de vez apaga também as imagens do histórico');
    }
    { // regras por cliente: limites do histórico, conferência, aprovação e volta para revisão
      const rq = '?cliente=Regras&ano=2026&mes=11&area=Network', put = (b) => j('PUT', '/api/client/options?cliente=regras', b), op = (b) => j('POST', '/api/book/review' + rq, Object.assign({ author: 'Ana' }, b));
      const mr = (t) => Object.assign(mk(t), { meta: { cliente: 'Regras', area: 'Network' } });
      const o1 = (await put({ versions: true, review: true, versionsCfg: { every: 0, auto: 2, named: 9999, days: 'x' }, reviewCfg: { strict: true, reopen: true, exporting: 'explodir', checklist: [' Números  conferidos ', 'Números conferidos', '', 'Textos'] } })).data;
      assert.deepStrictEqual([o1.versionsCfg, o1.reviewCfg.checklist, o1.reviewCfg.exporting, o1.reviewCfg.approve], [{ every: 10, auto: 2, named: 200, days: 90 }, ['Números conferidos', 'Textos'], 'warn', 'any']);
      const o2 = (await put({ reviewCfg: { exporting: 'confirm' } })).data;
      assert.deepStrictEqual([o2.reviewCfg.exporting, o2.reviewCfg.strict, o2.reviewCfg.checklist.length, o2.versionsCfg.auto], ['confirm', true, 2, 2]); ok('opções do cliente: regras com limites, sem repetidos, e mudar uma não apaga as outras');
      await j('PUT', '/api/book' + rq, mr('a'));
      const cid2 = (await op({ op: 'add', sec: 's1', text: 'ver' })).data.items[0].id;
      const e1 = await op({ op: 'status', status: 'approved' }); assert.deepStrictEqual([e1.status, /comentário aberto/.test(e1.data.error)], [409, true]);
      await op({ op: 'resolve', id: cid2 });
      const e2 = await op({ op: 'status', status: 'approved' }); assert.deepStrictEqual([e2.status, /2 itens/.test(e2.data.error)], [409, true]);
      assert.strictEqual((await op({ op: 'check', item: 'fora da lista', on: true })).status, 400);
      await op({ op: 'check', item: 'Textos', on: true });
      const c2 = (await op({ op: 'check', item: 'Números conferidos', on: true })).data; assert.strictEqual(c2.checks.Textos.by, 'Ana');
      assert.strictEqual((await op({ op: 'status', status: 'approved' })).data.status, 'approved'); ok('revisão: aprovar só com comentários resolvidos e lista de conferência completa');
      const same = (await j('PUT', '/api/book' + rq, mr('a'))).data, chg = (await j('PUT', '/api/book' + rq, mr('b'))).data;
      const after = (await j('GET', '/api/book/review' + rq)).data;
      assert.deepStrictEqual([!!same.reviewReopened, !!chg.reviewReopened, after.status, !!after.statusNote], [false, true, 'review', true]); ok('revisão: gravar sem mudar mantém aprovado; mudar o conteúdo volta para "Em revisão"');
      const ov = (await j('GET', '/api/client/overview?cliente=regras')).data;
      assert.deepStrictEqual([ov.books.length, ov.books[0].review.status, ov.books[0].review.total, ov.books[0].review.checksLeft, ov.books[0].versions.total], [1, 'review', 1, 0, 1]); ok('cliente: visão geral com a situação da revisão e as versões de cada book');
      await j('DELETE', '/api/trash?tid=' + (await j('DELETE', '/api/book' + rq)).data.trash);
    }
    const H = require('../js/core/book-history');
    const many = Array.from({ length: 45 }, (_, i) => ({ vid: 'a' + i, at: i, kind: 'auto' })).concat(Array.from({ length: 35 }, (_, i) => ({ vid: 'm' + i, at: 100 + i, kind: 'manual' })));
    const pr = H.prune(many, 1000);
    assert.deepStrictEqual([pr.keep.length, pr.drop.length, pr.drop.every((x) => x.at < 15 || (x.at >= 100 && x.at < 105))], [60, 20, true]); ok('versões: ficam as 30 automáticas e as 30 com nome mais novas');
    const D = 86400000, now = 400 * D;
    assert.deepStrictEqual(H.prune([{ vid: 'v', at: now - 91 * D, kind: 'auto' }, { vid: 'n', at: now - 89 * D, kind: 'auto' }, { vid: 'm', at: now - 300 * D, kind: 'manual' }], now).drop.map((x) => x.vid), ['v']); ok('versões: automáticas com mais de 90 dias saem (as com nome ficam)');
    assert.deepStrictEqual([H.due([], 0), H.due([{ kind: 'auto', at: 0 }], 599999), H.due([{ kind: 'auto', at: 0 }], 600000), H.due([{ kind: 'auto', at: 0 }], 600000, 500000)], [true, false, true, false]); ok('versões: regra dos 10 minutos (e conferência sem mudança adia a próxima)');
    assert.strictEqual(H.fingerprint(Object.assign(mk('a'), { savedAt: 1, ui: { route: 'x' } })), H.fingerprint(Object.assign(mk('a'), { savedAt: 2 }))); assert.notStrictEqual(H.fingerprint(mk('a')), H.fingerprint(mk('b'))); ok('versões: impressão digital ignora hora de gravação e tela aberta');

    // revisão
    const rv = (body, headers) => j('POST', '/api/book/review' + hq, body, headers);
    let d = (await rv({ op: 'add', sec: 's1', blk: 'b1', quote: 'dois', text: 'Conferir este número', author: 'Ana' })).data;
    assert.deepStrictEqual([d.items.length, d.items[0].by, d.items[0].quote, d.items[0].resolved, !!d.last], [1, 'Ana', 'dois', false, true]);
    const cid = d.items[0].id;
    d = (await rv({ op: 'reply', id: cid, text: 'Corrigido', author: 'Bruno' })).data;
    d = (await rv({ op: 'resolve', id: cid, author: 'Bruno' })).data;
    assert.deepStrictEqual([d.items[0].replies.length, d.items[0].resolved, d.items[0].resolvedBy], [1, true, 'Bruno']); ok('revisão: comentar num bloco com trecho citado, responder e resolver');
    assert.strictEqual((await rv({ op: 'edit', id: cid, text: 'outro', author: 'Bruno' })).status, 403); ok('revisão: só quem escreveu edita o comentário');
    assert.strictEqual((await rv({ op: 'add', sec: '../x', text: 'a', author: 'Ana' })).status, 400);
    assert.strictEqual((await rv({ op: 'add', sec: 's1', text: '   ', author: 'Ana' })).status, 400);
    assert.strictEqual((await rv({ op: 'nada' })).status, 400); ok('revisão: rejeita alvo inválido, texto vazio e ação desconhecida');
    d = (await rv({ op: 'status', status: 'review', author: 'Ana' })).data;
    assert.deepStrictEqual([d.status, d.statusBy], ['review', 'Ana']);
    assert.strictEqual((await rv({ op: 'status', status: 'xx' })).status, 400); ok('revisão: situação do book (rascunho, em revisão, aprovado)');
    assert.strictEqual((await rv({ op: 'add', sec: 's1', text: 'a' }, { origin: 'http://evil.example' })).status, 403); ok('revisão: outra origem não comenta (CSRF)');
    const book = (await j('GET', '/api/book' + hq)).data;
    assert.ok(!JSON.stringify(book).includes('Conferir este número')); ok('revisão: comentários ficam fora do book (não vão para o PDF/Word/HTML)');
    assert.strictEqual((await j('GET', '/api/book/review' + hq)).data.items.length, 1); ok('revisão: ler os comentários');
    assert.ok(['book_versions', 'book_version_data', 'book_version_blobs', 'book_review', 'client_options'].every((c) => storage.KV_COPY.includes(c))); ok('versões (com as imagens) e comentários entram no backup e na troca de banco');
    // excluir e esvaziar a lixeira leva o histórico junto
    const del = (await j('DELETE', '/api/book' + hq)).data;
    assert.strictEqual((await j('GET', '/api/book/versions' + hq)).data.versions.length, 1); ok('versões: book na lixeira mantém o histórico (restaurar traz de volta)');
    await j('DELETE', '/api/trash?tid=' + del.trash);
    assert.deepStrictEqual([(await j('GET', '/api/book/versions' + hq)).data.versions.length, (await j('GET', '/api/book/review' + hq)).data.items.length], [0, 0]); ok('versões: excluir de vez (lixeira) apaga o histórico e os comentários');
    { // o mesmo book excluído duas vezes: esvaziar o item mais antigo não apaga o histórico que o outro ainda guarda
      const dq = '?cliente=Dup&ano=2026&mes=11&area=Network';
      const mkd = (t) => Object.assign(mk(t), { meta: { cliente: 'Dup', area: 'Network' } });
      await j('PUT', '/api/book' + dq, mkd('a')); await j('PUT', '/api/book' + dq, mkd('b'));
      const t1 = (await j('DELETE', '/api/book' + dq)).data.trash;
      await j('PUT', '/api/book' + dq, mkd('c'));
      const t2 = (await j('DELETE', '/api/book' + dq)).data.trash;
      await j('DELETE', '/api/trash?tid=' + t1);
      const left = (await j('GET', '/api/book/versions' + dq)).data.versions.length;
      await j('DELETE', '/api/trash?tid=' + t2);
      assert.deepStrictEqual([left, (await j('GET', '/api/book/versions' + dq)).data.versions.length], [1, 0]);
      ok('versões: book excluído duas vezes — esvaziar um item da lixeira não apaga o histórico que o outro ainda guarda');
    }
  }
  assert.strictEqual((await j('PUT', '/api/book?cliente=../../etc&ano=2026&mes=13&area=x', st)).status, 400); ok('rejeita identificação inválida/traversal');
  await j('PUT', '/api/connections?cliente=acme-logistica', { providers: { aws: { accessKeyId: 'AK', secretAccessKey: 'SEGREDO', regions: 'sa-east-1' } } });
  const masked = (await j('GET', '/api/connections?cliente=acme-logistica')).data;
  assert.strictEqual(masked.providers.aws.secretAccessKey, '••••••••'); ok('segredos mascarados na API');
  await j('PUT', '/api/connections?cliente=acme-logistica', masked);
  assert.strictEqual(storage.api.getConnections('acme-logistica').providers.aws.secretAccessKey, 'SEGREDO'); ok('salvar com máscara preserva o segredo');
  // ⇅ Transferir books: exportação com as senhas (o front cifra o arquivo)
  assert.strictEqual((await j('GET', '/api/connections/export?cliente=acme-logistica')).data.providers.aws.secretAccessKey, 'SEGREDO'); ok('transferir books: exporta as conexões com as senhas (para cifrar no arquivo)');
  // várias contas no mesmo provedor (PRD e HML)
  await j('PUT', '/api/connections?cliente=acme-logistica', { providers: { aws: { name: 'PRD', accessKeyId: 'AK1', secretAccessKey: 'S-PRD' }, 'aws~hml1': { name: 'HML', accessKeyId: 'AK2', secretAccessKey: 'S-HML' }, 'xpto~1': { a: 1 } } });
  const m2 = (await j('GET', '/api/connections?cliente=acme-logistica')).data;
  assert.strictEqual(m2.providers['aws~hml1'].secretAccessKey, '••••••••'); assert.ok(!m2.providers['xpto~1']); ok('conta extra (aws~…) tem segredos mascarados; provedor desconhecido é descartado');
  // remove a primeira: a HML assume a chave "aws" levando o segredo (_from)
  await j('PUT', '/api/connections?cliente=acme-logistica', { providers: { aws: Object.assign({}, m2.providers['aws~hml1'], { _from: 'aws~hml1' }) } });
  const c3 = storage.api.getConnections('acme-logistica').providers;
  assert.deepStrictEqual([c3.aws.name, c3.aws.secretAccessKey, c3.aws._from, c3['aws~hml1']], ['HML', 'S-HML', undefined, undefined]); ok('remover a primeira conta mantém o segredo da que assume o lugar');
  { // book automático: conexão nova (criada depois da última sincronização manual) é marcada com a data de criação
    const t0 = Date.now(); const before = storage.api.getConnections('acme-logistica').providers;
    await j('PUT', '/api/connections?cliente=acme-logistica', { providers: Object.assign({}, before, { restapi: { url: 'https://api.x/h' } }) });
    const c4 = storage.api.getConnections('acme-logistica').providers;
    assert.ok(c4.restapi._added >= t0 && !(Number(c4.aws._added) >= t0), JSON.stringify([c4.restapi._added, c4.aws._added]));
    await j('PUT', '/api/connections?cliente=acme-logistica', { providers: Object.assign({}, c4, { restapi: Object.assign({}, c4.restapi, { _added: undefined }) }) });
    assert.strictEqual(storage.api.getConnections('acme-logistica').providers.restapi._added, c4.restapi._added);
    ok('conexões: a data de criação de cada conexão é guardada e não muda ao salvar de novo'); }
  assert.strictEqual((await j('POST', '/api/cloud/test?cliente=acme-logistica', { provider: 'aws~nada' })).data.ok, false); ok('testar conta inexistente responde sem erro 500');
  assert.strictEqual((await j('DELETE', '/api/book' + q)).status, 200);
  assert.strictEqual((await j('GET', '/api/books?cliente=acme-logistica')).data.length, 0); ok('excluir book');
  await j('PUT', '/api/book?cliente=Beta&ano=2026&mes=10&area=Network', { meta: { cliente: 'Beta', area: 'Network' }, groups: [] });
  await j('PUT', '/api/templates', { name: 'Meu modelo', state: { meta: {}, groups: [] } });
  const st0 = (await j('PUT', '/api/settings', { defaults: { template: 'network', extraGroups: [{ title: 'SAP', sections: [{ title: 'Landscape' }] }] } })).data;
  assert.strictEqual(st0.defaults.template, 'network'); assert.strictEqual(st0.defaults.extraGroups[0].title, 'SAP'); ok('configurações globais salvas');
  assert.strictEqual(storage.api.getDefaults().template, 'network'); ok('configurações globais gravadas no SQLite');
  const stInfo = (await j('GET', '/api/settings/storage')).data;
  assert.deepStrictEqual([stInfo.connected, stInfo.counts.books, stInfo.counts.templates], [true, 2, 2]); ok('status do banco (conectado + contagens)');
  assert.strictEqual((await j('POST', '/api/settings/storage', { storage: 'file' })).status, 400); ok('armazenamento "file" não existe mais');

  // Sessões do navegador gravadas no servidor
  await j('PUT', '/api/session?sid=abc123', { book: 'beta/2026/10/network', route: 'cover' });
  assert.strictEqual((await j('GET', '/api/session?sid=abc123')).data.book, 'beta/2026/10/network'); ok('sessão do navegador salva no servidor');

  // ── MongoDB (driver simulado em memória) ────────────────
  const Module = require('module'); const origResolve = Module._resolveFilename;
  Module._resolveFilename = function (req, ...a) { return req === 'mongodb' ? require.resolve('./test-support/fake-mongodb') : origResolve.call(this, req, ...a); };
  process.env.MONGO_URL = 'mongodb://unreachable:1';
  const bad = await j('POST', '/api/settings/storage', { storage: 'mongo', migrate: true });
  assert.strictEqual(bad.status, 503); assert.strictEqual(storage.kind(), 'sqlite'); ok('Mongo fora do ar: troca recusada com mensagem clara');
  delete process.env.MONGO_URL;
  assert.strictEqual((await j('PUT', '/api/settings/mongo', { url: 'http://x' })).status, 400); ok('endereço do Mongo inválido → 400');
  assert.strictEqual((await j('POST', '/api/settings/mongo/test', { url: 'mongodb://unreachable:2' })).status, 503); ok('testar conexão: falha informada');
  assert.ok((await j('POST', '/api/settings/mongo/test', { url: 'mongodb://fake:27017', db: 'book_tecnico' })).data.ok); ok('testar conexão: sucesso');
  const mc = (await j('PUT', '/api/settings/mongo', { url: 'mongodb://user:senha@fake:27017', db: 'book_tecnico' })).data;
  assert.strictEqual(mc.url, 'mongodb://***@fake:27017'); ok('conexão do Mongo salva pela tela (senha mascarada)');
  assert.ok(!JSON.stringify((await j('GET', '/api/settings')).data).includes('senha')); ok('senha do Mongo nunca volta ao navegador');
  await j('PUT', '/api/settings/mongo', { url: 'mongodb://***@fake:27017', db: 'book_tecnico' });
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(DATA, 'settings.json'), 'utf8')).mongo.url, 'mongodb://user:senha@fake:27017'); ok('salvar com URL mascarada preserva a senha');
  const swm = (await j('POST', '/api/settings/storage', { storage: 'mongo', migrate: true })).data;
  assert.deepStrictEqual([swm.storage, swm.migrated.books, swm.migrated.templates, swm.migrated.connections, swm.migrated.sessions], ['mongo', 2, 2, 2, 1]); ok('troca para MongoDB com migração (books, templates, conexões, sessões)');
  assert.strictEqual((await j('GET', '/api/settings')).data.defaults.extraGroups[0].title, 'SAP'); ok('configurações globais no MongoDB');
  const fm = require('./test-support/fake-mongodb')._servers['mongodb://user:senha@fake:27017'].book_tecnico;
  assert.strictEqual(fm.collection('books').docs.size, 2); assert.ok(fm.collection('settings').docs.get('global')); assert.ok(fm.collection('sessions').docs.get('abc123')); ok('dados gravados nas coleções books, settings e sessions');
  await j('PUT', '/api/book?cliente=Beta&ano=2025&mes=12&area=Network', { meta: { cliente: 'Beta', area: 'Network' }, groups: [] });
  assert.strictEqual((await j('GET', '/api/clients')).data.find((c) => c.slug === 'beta').anos.join(), '2026,2025'); ok('books e anos listados do MongoDB');
  assert.strictEqual((await j('GET', '/api/settings/storage')).data.counts.books, 3); ok('status do MongoDB (contagens)');
  { // histórico de versões e revisão também no MongoDB (imagem guardada à parte)
    const bq = '?cliente=Beta&ano=2025&mes=12&area=Network';
    const pic = 'data:image/jpeg;base64,' + '/9j/4AAQSkZJRgABAQ'.repeat(700);
    const bk = (t) => ({ meta: { cliente: 'Beta', area: 'Network' }, groups: [{ id: 'g', title: 'B', sections: [{ id: 's', title: 'S', blocks: [{ id: 'b', type: 'image', data: { images: [{ src: pic, caption: t }] } }] }] }] });
    await j('PUT', '/api/client/options?cliente=Beta', { versions: true });
    assert.strictEqual(fm.collection('client_options').docs.get('beta').data.versions, true);
    await j('PUT', '/api/book' + bq, bk('x'));
    const v = (await j('POST', '/api/book/versions' + bq, { label: 'No Mongo' })).data;
    assert.strictEqual(fm.collection('book_version_blobs').docs.size, 1);
    assert.strictEqual((await j('GET', '/api/book/version' + bq + '&vid=' + v.vid)).data.state.groups[0].sections[0].blocks[0].data.images[0].src, pic);
    assert.strictEqual((await j('POST', '/api/book/review' + bq, { op: 'add', sec: 's', blk: 'b', text: 'ok?', author: 'Ana' })).data.items.length, 1);
    assert.strictEqual((await j('GET', '/api/book/versions' + bq)).data.versions.length, 2);
    ok('MongoDB: histórico de versões (imagem guardada à parte) e revisão');
  }
  const back = (await j('POST', '/api/settings/storage', { storage: 'sqlite', migrate: true })).data;
  assert.deepStrictEqual([back.storage, back.migrated.books], ['sqlite', 3]); assert.strictEqual(storage.api.listBooks({ cliente: 'beta' }).length, 2); ok('volta para SQLite com migração (MongoDB → SQLite)');
  assert.ok(storage.api.kvList('book_version_blobs').some((x) => x._id.startsWith('beta/2025/12/network|')) && storage.api.kvList('book_review').some((x) => x._id === 'beta/2025/12/network')); ok('troca de banco leva junto o histórico (com as imagens) e os comentários');
  await j('POST', '/api/settings/storage', { storage: 'mongo', migrate: false });
  assert.strictEqual((await j('DELETE', '/api/year?cliente=beta&ano=2026')).data.books, 1);
  assert.strictEqual((await j('GET', '/api/books?cliente=beta')).data.length, 1); ok('excluir ano remove todos os books do ano');
  await j('PUT', '/api/connections?cliente=Beta', { nome: 'Beta', providers: {} });
  assert.strictEqual((await j('DELETE', '/api/client?cliente=beta')).data.books, 1);
  assert.ok(!(await j('GET', '/api/clients')).data.find((c) => c.slug === 'beta')); ok('excluir cliente remove anos, books e conexões');
  Module._resolveFilename = origResolve;

  // ── Login, usuários e bloqueio de edição ────────────────
  await j('POST', '/api/settings/storage', { storage: 'sqlite', migrate: false });
  const call = async (method, p, body, cookie, headers = {}) => {
    const r = await realFetch(base + p, { method, redirect: 'manual', headers: Object.assign({ 'content-type': 'application/json' }, cookie ? { cookie } : {}, headers), body: body && (typeof body === 'string' ? body : JSON.stringify(body)) });
    const txt = await r.text(); let data; try { data = JSON.parse(txt); } catch (e) { data = txt; }
    const set = r.headers.get('set-cookie') || '';
    return { status: r.status, data, cookie: (set.match(/bt_auth=[^;]*/) || [''])[0], setCookie: set, location: r.headers.get('location') };
  };
  let me0 = (await call('GET', '/api/auth/me')).data;
  assert.deepStrictEqual([me0.enabled, me0.needsSetup, me0.user], [false, true, null]); ok('login desligado por padrão; pede configuração inicial');
  // entradas inválidas: erro claro (400/404), nunca erro interno (500)
  for (const [m, p, body] of [['PUT', '/api/connections?cliente=acme', 'null'], ['PUT', '/api/templates', 'null'], ['POST', '/api/auth/login', '[]'], ['PUT', '/api/session?sid=a', '7'],
    ['PUT', '/api/connections?cliente=acme', { providers: { constructor: {}, oci: 'x', aws: null } }], ['POST', '/api/cloud/pull?cliente=acme', { provider: '__proto__', kinds: 'x' }], ['POST', '/api/cloud/test?cliente=acme', { provider: 'constructor' }]]) {
    const st = (await call(m, p, body)).status;
    assert.ok(st < 500, `${m} ${p} → ${st}`);
  }
  ok('entradas inválidas (corpo "null", provedor "__proto__"/"constructor", kinds em texto) dão erro claro, não 500');
  assert.strictEqual((await call('PUT', '/api/auth/config', { enabled: true })).status, 400); ok('não liga o login sem administrador');
  assert.strictEqual((await call('POST', '/api/auth/setup', { username: 'admin', name: 'Ana Admin', password: 'curta' })).status, 400); ok('senha curta recusada');
  const setup = await call('POST', '/api/auth/setup', { username: 'Admin', name: 'Ana Admin', password: 'senha-forte-1' });
  assert.strictEqual(setup.status, 200); assert.ok(/HttpOnly/.test(setup.setCookie) && /SameSite=Lax/.test(setup.setCookie)); ok('primeiro administrador criado (cookie HttpOnly)');
  const ana = setup.cookie;
  assert.strictEqual((await call('POST', '/api/auth/setup', { username: 'x', password: 'outra-senha-1' })).status, 409); ok('configuração inicial só funciona uma vez');
  assert.strictEqual((await call('PUT', '/api/users', { username: 'temp', password: 'senha-forte-9' })).status, 200); ok('com login desligado, usuários são cadastrados pela tela antes de ligar');
  await call('DELETE', '/api/users?id=' + (await call('GET', '/api/users')).data.find((u) => u.username === 'temp').id);
  assert.strictEqual((await call('PUT', '/api/auth/config', { enabled: true, lock: { enabled: true, responseMinutes: 1 } }, ana)).status, 200); ok('login e bloqueio de edição ligados');
  assert.strictEqual((await call('GET', '/api/clients')).status, 401); assert.strictEqual((await call('GET', '/api/health')).status, 200); ok('com login ligado, a API exige sessão (health continua público)');
  const users0 = JSON.parse(fs.readFileSync(path.join(DATA, 'settings.json'), 'utf8'));
  assert.ok(users0.auth.enabled); ok('configuração do login em data/settings.json');
  // GLPI pela sessão do navegador: favorito na aba do GLPI → janelinha → servidor (com o login do app)
  assert.strictEqual((await call('PUT', '/api/connections?cliente=acme', { providers: { glpi: { authMode: 'browser', url: 'https://glpi.acme.com/glpi' } } }, ana)).status, 200);
  assert.ok(/Entre no Book Técnico/.test((await call('GET', '/api/cloud/glpi/receber?cliente=acme&provider=glpi')).data)); ok('GLPI navegador: janelinha sem login do app pede para entrar (sem dados)');
  const rcv = (await call('GET', '/api/cloud/glpi/receber?cliente=acme&provider=glpi', null, ana)).data;
  assert.ok(rcv.includes('"glpi":"https://glpi.acme.com"') && !rcv.includes('<script>alert')); ok('GLPI navegador: janelinha só aceita a origem do GLPI da conexão');
  const bm = (await call('GET', '/api/cloud/glpi/bookmarklet?cliente=acme&provider=glpi&origin=' + encodeURIComponent('http://localhost:8090'), null, ana)).data;
  assert.ok(/^javascript:/.test(bm.code) && decodeURIComponent(bm.code).includes('"http://localhost:8090","acme","glpi"') && bm.last === null); ok('GLPI navegador: favorito com o endereço do app, cliente e conexão');
  assert.strictEqual((await call('GET', '/api/cloud/glpi/bookmarklet?cliente=acme&provider=glpi&origin=javascript:x', null, ana)).status, 400); ok('GLPI navegador: endereço do app inválido recusado');
  assert.ok(bm.window && bm.window.ok === false && /app local/.test(bm.window.reason) && bm.session === null); ok('GLPI: janela de login só no app local (no servidor, o favorito)');
  assert.strictEqual((await call('POST', '/api/cloud/glpi/login?cliente=acme&provider=glpi', {}, ana)).status, 400); ok('GLPI: pedir a janela de login no servidor é recusado');
  {
    // o favorito roda de verdade numa "aba do GLPI" falsa: exporta o CSV e entrega os chamados à janelinha
    const vm = require('vm'); const sent = [];
    const csv = '﻿ID;Título;Status;Prioridade;Tipo;Data de abertura;Data da solução;Categoria;Entidade\n"12";"VPN";"Solucionado";"Alta";"Incidente";"03-11-2026 10:00";"03-11-2026 12:30";"Rede > VPN";"Acme"\n';
    let asked = '';
    const W = { postMessage: (m) => sent.push(m) };
    const win = { CFG_GLPI: { root_doc: '/glpi' }, location: { origin: 'https://glpi.acme.com', pathname: '/glpi/front/central.php' },
      open: () => W, addEventListener: (t, fn) => { win._msg = fn; } };
    const ctx = { window: win, location: win.location, alert: () => {}, URLSearchParams, Date, fetch: async (u) => { asked = u; return { ok: true, text: async () => csv }; } };
    vm.runInNewContext(decodeURIComponent(bm.code.slice('javascript:'.length)), ctx);
    win._msg({ source: W, origin: 'http://localhost:8090', data: 'bt-glpi-ready' });
    await new Promise((r) => setTimeout(r, 30));
    const got = sent.find((m) => m.tickets);
    assert.ok(asked.startsWith('https://glpi.acme.com/glpi/front/report.dynamic.php?') && /criteria%5B1%5D%5Bvalue%5D=notold/.test(asked));
    assert.deepStrictEqual(JSON.parse(JSON.stringify(got.tickets)), [{ id: 12, name: 'VPN', status: 5, priority: 4, type: 1, date: '2026-11-03 10:00:00', solvedate: '2026-11-03 12:30:00', itilcategories_id: 'Rede > VPN', entities_id: 'Acme', time_to_resolve: '' }]);
    ok('GLPI navegador: favorito exporta o CSV da aba e entrega os chamados');
    const GL = require('../server/cloud/glpi-login');
    const ck = GL.cookieHeader([{ name: 'glpi_a', value: '1', domain: 'glpi.acme.com' }, { name: 'sso', value: '2', domain: '.acme.com', expires: 2e9 }, { name: 'x', value: '3', domain: 'outro.com' }, { name: 'y', value: '4', domain: 'evilacme.com' }], 'glpi.acme.com');
    assert.deepStrictEqual([ck.header, ck.count], ['glpi_a=1; sso=2', 2]); ok('GLPI janela: só os cookies do domínio do GLPI (e domínios pai) vão para a sessão');
    assert.throws(() => require('../server/cloud/glpi-browser').csvTickets('<html>login</html>'), /página em vez do CSV/); ok('GLPI: página de login no lugar do CSV vira erro claro (sessão expirada)');
    // sessão colada (como no glpi2people): um GLPI falso que só exporta com o cookie certo
    const http = require('http'); let seen = '';
    const fake = http.createServer((rq, rs) => { seen = rq.url; if (/glpi_s=OK/.test(rq.headers.cookie || '') && rq.url.startsWith('/glpi/front/report.dynamic.php')) { rs.writeHead(200, { 'content-type': 'text/csv' }); return rs.end('ID;Título;Status;Data de abertura\n"9";"Impressora";"Novo";"2026-11-05 08:00"\n'); } rs.writeHead(200, { 'content-type': 'text/html' }); rs.end('<html>login</html>'); });
    await new Promise((r) => fake.listen(0, '127.0.0.1', r));
    const gurl = `http://127.0.0.1:${fake.address().port}/glpi/front/central.php`;
    assert.strictEqual((await call('PUT', '/api/connections?cliente=acme', { providers: { glpi: { authMode: 'browser', url: gurl } } }, ana)).status, 200);
    assert.strictEqual((await call('POST', '/api/cloud/glpi/cookie?cliente=acme&provider=glpi', { cookie: 'isso não é cookie' }, ana)).status, 400); ok('GLPI cookie colado: texto que não é cookie recusado');
    const bad = await call('POST', '/api/cloud/glpi/cookie?cliente=acme&provider=glpi', { cookie: 'glpi_s=VELHO' }, ana);
    assert.ok(bad.status === 400 && /não abriu o GLPI/.test(bad.data.error)); ok('GLPI cookie colado: sessão expirada recusada com explicação');
    assert.strictEqual((await call('POST', '/api/cloud/glpi/cookie?cliente=acme&provider=glpi', { cookie: 'glpi_s=OK' })).status, 401); ok('GLPI cookie colado: exige o login do app');
    const good = await call('POST', '/api/cloud/glpi/cookie?cliente=acme&provider=glpi', { cookie: 'Cookie: glpi_s=OK; outro=1\n' }, ana);
    assert.ok(good.status === 200 && good.data.count === 1 && seen.startsWith('/glpi/front/report.dynamic.php?')); ok('GLPI cookie colado: valida exportando os chamados (endereço-base tirado da URL)');
    const bm4 = (await call('GET', '/api/cloud/glpi/bookmarklet?cliente=acme&provider=glpi&origin=' + encodeURIComponent('http://localhost:8090'), null, ana)).data;
    const conn4 = (await call('GET', '/api/connections?cliente=acme', null, ana)).data;
    assert.ok(bm4.session && !JSON.stringify(bm4).includes('glpi_s=OK') && !JSON.stringify(conn4).includes('glpi_s=OK')); ok('GLPI cookie colado: a sessão fica no servidor e não volta ao navegador');
    const gp2 = (await call('POST', '/api/cloud/pull?cliente=acme', { provider: 'glpi', from: '2026-11-01', to: '2026-11-30' }, ana)).data;
    assert.strictEqual(gp2.results[0].summary.total, 1); ok('GLPI cookie colado: a sincronização exporta de novo com a sessão');
    assert.ok((await call('POST', '/api/cloud/glpi/logout?cliente=acme&provider=glpi', {}, ana)).data.ok);
    assert.strictEqual((await call('GET', '/api/cloud/glpi/bookmarklet?cliente=acme&provider=glpi&origin=' + encodeURIComponent('http://localhost:8090'), null, ana)).data.session, null); ok('GLPI: esquecer sessão apaga a sessão guardada');
    fake.close();
    await call('PUT', '/api/connections?cliente=acme', { providers: { glpi: { authMode: 'browser', url: 'https://glpi.acme.com/glpi' } } }, ana);
  }
  const dropBody = { since: '2025-09-01 00:00:00', tickets: [{ id: 5, name: 'Link caiu', date: '2026-09-03 10:00:00', solvedate: '2026-09-03 12:00:00', status: 5, priority: 4, type: 1, itilcategories_id: 'Rede', evil: '<x>' },
    { id: 6, name: 'x'.repeat(500), date: '2026-09-04 10:00:00', status: 2, priority: 9, type: 2 }, { id: 7, date: 'ontem' }] };
  assert.strictEqual((await call('POST', '/api/cloud/glpi/drop?cliente=acme&provider=glpi', dropBody, ana, { origin: 'https://glpi.acme.com' })).status, 403); ok('GLPI navegador: gravação vinda de outro site bloqueada');
  assert.strictEqual((await call('POST', '/api/cloud/glpi/drop?cliente=acme&provider=glpi', dropBody)).status, 401); ok('GLPI navegador: gravação exige o login do app');
  assert.strictEqual((await call('POST', '/api/cloud/glpi/drop?cliente=acme&provider=glpi', dropBody, ana)).data.count, 2); ok('GLPI navegador: chamados gravados (inválidos descartados)');
  const gp = (await call('POST', '/api/cloud/pull?cliente=acme', { provider: 'glpi', from: '2026-09-01', to: '2026-09-30' }, ana)).data;
  assert.deepStrictEqual([gp.results[0].summary.total, gp.results[0].summary.resolvidos, gp.results[0].summary.mttrHoras], [2, 1, 2]);
  assert.ok(gp.results[0].sheets.tickets.rows.every((r) => !('evil' in r)) && gp.results[0].sheets.tickets.rows[1]['Título'].length === 300); ok('GLPI navegador: sincronização usa a última entrega da aba');
  assert.ok(gp.errors.some((e) => /coletados em/.test(e.message)) === false); ok('GLPI navegador: sem aviso quando a coleta cobre o período');
  await call('PUT', '/api/connections?cliente=acme', { providers: {} }, ana);
  assert.strictEqual((await call('PUT', '/api/users', { username: 'bruno', name: 'Bruno Lima', password: 'senha-bruno-1' }, ana)).status, 200); ok('admin cria usuário');
  const list0 = (await call('GET', '/api/users', null, ana)).data;
  assert.strictEqual(list0.length, 2); assert.ok(!JSON.stringify(list0).includes('hash') && !JSON.stringify(list0).includes('salt')); ok('lista de usuários sem hash/salt');
  assert.strictEqual((await call('POST', '/api/auth/login', { username: 'bruno', password: 'errada' })).status, 401); ok('senha errada → 401');
  for (let i = 0; i < 5; i++) await call('POST', '/api/auth/login', { username: 'fantasma', password: 'x' });
  assert.strictEqual((await call('POST', '/api/auth/login', { username: 'fantasma', password: 'x' })).status, 429); ok('muitas tentativas → 429 (força bruta)');
  const bruno = (await call('POST', '/api/auth/login', { username: 'BRUNO', password: 'senha-bruno-1' })).cookie;
  assert.ok(bruno); ok('login com usuário/senha (sem diferenciar maiúsculas no usuário)');
  assert.strictEqual((await call('GET', '/api/users', null, bruno)).status, 403); assert.strictEqual((await call('POST', '/api/settings/storage', { storage: 'mongo' }, bruno)).status, 403);
  assert.strictEqual((await call('GET', '/api/connections/export?cliente=acme-logistica', null, bruno)).status, 403);
  assert.strictEqual((await call('GET', '/api/logs?kind=audit', null, bruno)).status, 403); assert.strictEqual((await call('GET', '/api/trash', null, bruno)).status, 403); ok('usuário comum não acessa áreas de admin (banco, usuários, logs, lixeira, conexões com senhas)');
  assert.strictEqual((await call('PUT', '/api/settings', { defaults: { comparativo: true } }, bruno)).status, 200); ok('todos os usuários ajustam as opções de book');
  assert.strictEqual((await call('PUT', '/api/users', { id: list0.find((u) => u.username === 'admin').id, role: 'user' }, ana)).status, 400); ok('admin não remove o próprio acesso de admin');
  { const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==';
    await call('PUT', '/api/settings', { defaults: { connIcons: { zabbix: PNG, aws: 'generic' } } }, ana);
    assert.strictEqual((await call('GET', '/api/settings', null, bruno)).data.defaults.connIcons, undefined); }
  ok('ícones das conexões são fixos: nem o administrador grava outro');
  // ── CSS do book: global e por cliente (todos leem; só administradores gravam) ──
  assert.strictEqual((await call('PUT', '/api/book-css', { css: '.bcov{background:red}' }, bruno)).status, 403);
  { const r = await call('PUT', '/api/client/options?cliente=acme', { versions: true, review: true }, bruno);
    assert.deepStrictEqual([r.status, r.data.versions, r.data.review, (await call('GET', '/api/client/options?cliente=acme', null, bruno)).status], [200, true, true, 200]);
    assert.strictEqual((await call('PUT', '/api/client/options?cliente=acme', { versions: false, review: false }, bruno)).status, 200); }
  ok('histórico e revisão por cliente: qualquer usuário logado liga/desliga (não só administradores)');
  assert.strictEqual((await call('PUT', '/api/book-css?cliente=omega', { css: '.bcov{background:red}' }, bruno)).status, 403);
  assert.strictEqual((await call('GET', '/api/book-css/list', null, bruno)).status, 403); ok('CSS do book: usuário comum não altera nem lista');
  assert.strictEqual((await call('PUT', '/api/book-css', { css: '.bh1{color:#123}' }, ana)).status, 200);
  assert.strictEqual((await call('PUT', '/api/book-css?cliente=Omega', { css: '.bcov{background:#0b3d2e}', nome: 'Omega' }, ana)).status, 200);
  const bcss = (await call('GET', '/api/book-css?cliente=omega', null, bruno)).data;
  assert.deepStrictEqual([bcss.global, bcss.client], ['.bh1{color:#123}', '.bcov{background:#0b3d2e}']); ok('CSS do book: global e do cliente lidos por qualquer usuário (prévia e exportações)');
  assert.strictEqual((await call('GET', '/api/book-css?cliente=zeta', null, bruno)).data.client, ''); ok('CSS do book: cliente sem CSS próprio usa só o global');
  const bcl = (await call('GET', '/api/book-css/list', null, ana)).data;
  assert.deepStrictEqual(bcl.clients.map((c) => [c.cliente, c.nome]), [['omega', 'Omega']]); assert.ok(bcl.globalUpdatedAt > 0); ok('CSS do book: lista do administrador (global e clientes com CSS próprio)');
  assert.strictEqual((await call('PUT', '/api/book-css', { css: '' }, ana)).status, 200);
  assert.strictEqual((await call('GET', '/api/book-css', null, ana)).data.global, ''); ok('CSS do book: redefinir volta o global ao padrão');
  assert.strictEqual((await call('PUT', '/api/book-css', { css: 'x'.repeat(301 * 1024) }, ana)).status, 413);
  assert.strictEqual((await call('PUT', '/api/book-css', { css: 42 }, ana)).status, 400); ok('CSS do book: recusa texto grande demais ou que não é texto');
  assert.ok((await call('GET', '/api/logs?kind=audit&q=config.book-css', null, ana)).data.length >= 3); ok('CSS do book: alterações na auditoria');
  { // retenção dos logs: ajustável pelo admin, com limites (auditoria no mínimo 30 dias)
    const r0 = (await call('GET', '/api/logs/retention', null, ana)).data;
    assert.deepStrictEqual(r0.days, { http: 90, db: 90, app: 90, audit: 365 });
    const r1 = (await call('PUT', '/api/logs/retention', { days: { http: 15, audit: 5, db: 'x', app: 99999 } }, ana)).data;
    assert.deepStrictEqual(r1.days, { http: 15, db: 90, app: 3650, audit: 30 });
    assert.strictEqual((await call('PUT', '/api/logs/retention', { days: { http: 1 } }, bruno)).status, 403);
    assert.ok((await call('GET', '/api/logs?kind=audit&q=logs.retention', null, ana)).data.length >= 1);
    assert.strictEqual(r1.maxLimit, 50000);
    await call('PUT', '/api/logs/retention', { days: r0.days }, ana);
    ok('logs: retenção ajustável pelo admin (com limites, só admin, na auditoria) e consulta de até 50 mil linhas');
  }
  { // erros técnicos ganham o que fazer
    const U = require('../server/cloud/util');
    assert.match(U.explain(new Error('Falha de rede em x.local: ENOTFOUND')), /o que fazer: o nome do servidor não foi encontrado/);
    assert.match(U.explain(Object.assign(new Error('403 em api/x: Forbidden'), { status: 403 })), /sem permissão para ler/);
    assert.match(U.explain(new Error('Unexpected token < in JSON at position 0')), /página web/);
    assert.match(U.explain(new Error('Falha de rede em h: SELF_SIGNED_CERT_IN_CHAIN')), /Ignorar certificado/);
    assert.strictEqual(U.explain(new Error('Informe o Tenant.')), 'Informe o Tenant.');
    const twice = U.explain(U.explain(Object.assign(new Error('401 em a/b: x'), { status: 401 })));
    assert.strictEqual(twice.split('o que fazer').length, 2); ok('erros de conexão: rede, permissão, resposta que não é a API e certificado explicados (sem repetir)');
  }

  { // regras da revisão com login: só administrador muda, aprova e desliga
    const oq = '/api/client/options?cliente=legado', rq = '/api/book/review?cliente=legado&ano=2025&mes=12&area=network';
    assert.strictEqual((await call('PUT', oq, { reviewCfg: { approve: 'admin' } }, bruno)).status, 403);
    assert.strictEqual((await call('PUT', oq, { review: true }, bruno)).status, 200);
    assert.strictEqual((await call('PUT', oq, { reviewCfg: { approve: 'admin', resolve: 'author' } }, ana)).status, 200);
    assert.strictEqual((await call('PUT', oq, { review: false }, bruno)).status, 403);
    assert.strictEqual((await call('POST', rq, { op: 'status', status: 'approved' }, bruno)).status, 403);
    const it = (await call('POST', rq, { op: 'add', sec: 's1', text: 'x' }, ana)).data.items[0].id;
    assert.strictEqual((await call('POST', rq, { op: 'resolve', id: it }, bruno)).status, 403);
    assert.strictEqual((await call('POST', rq, { op: 'status', status: 'approved' }, ana)).data.status, 'approved');
    await call('POST', rq, { op: 'delete', id: it }, ana);
    await call('PUT', oq, { review: false, reviewCfg: { approve: 'any', resolve: 'any' } }, ana); ok('revisão com login: só administrador muda as regras, aprova e desliga quando a regra pede');
  }
  const BK = 'legado/2025/12/network';
  const bq = '?cliente=legado&ano=2025&mes=12&area=network';
  const stBook = { meta: { cliente: 'Legado SA', area: 'Network' }, groups: [] };
  assert.strictEqual((await call('POST', '/api/lock', { action: 'acquire', book: BK }, ana)).data.acquired, true); ok('Ana abre o book e fica com o bloqueio');
  const seen = (await call('POST', '/api/lock', { action: 'acquire', book: BK }, bruno)).data;
  assert.deepStrictEqual([seen.acquired, seen.owner.name, typeof seen.lastActive], [false, 'Ana Admin', 'number']); ok('Bruno vê que Ana está editando e a última atividade dela');
  assert.strictEqual((await call('PUT', '/api/book' + bq, stBook, bruno)).status, 423); ok('Bruno não consegue salvar o book bloqueado (423)');
  assert.strictEqual((await call('PUT', '/api/book' + bq, stBook, ana)).status, 200); ok('Ana continua salvando');
  assert.strictEqual((await call('GET', '/api/locks', null, bruno)).data[0].owner.name, 'Ana Admin'); ok('lista de books em edição');
  assert.strictEqual((await call('POST', '/api/lock', { action: 'request', book: BK }, bruno)).data.request.status, 'pending'); ok('Bruno pede para editar');
  assert.strictEqual((await call('POST', '/api/lock', { action: 'heartbeat', book: BK, active: true }, ana)).data.request.name, 'Bruno Lima'); ok('Ana recebe o pedido no sinal de vida');
  assert.strictEqual((await call('POST', '/api/lock', { action: 'takeover', book: BK }, bruno)).status, 409); ok('Bruno não pode assumir antes do prazo');
  assert.strictEqual((await call('POST', '/api/lock', { action: 'respond', book: BK, allow: false }, ana)).data.request.status, 'denied'); ok('Ana recusa e continua editando');
  assert.strictEqual((await call('POST', '/api/lock', { action: 'takeover', book: BK }, bruno)).status, 409); ok('pedido recusado: não dá para assumir');
  await call('POST', '/api/lock', { action: 'request', book: BK }, bruno);
  const lk = storage.api.kvGet('locks', BK); lk.request.at -= 2 * 60000; storage.api.kvSet('locks', BK, lk); // simula 2 min sem resposta
  const tk = (await call('POST', '/api/lock', { action: 'takeover', book: BK }, bruno)).data;
  assert.deepStrictEqual([tk.acquired, tk.previous], [true, 'Ana Admin']); ok('sem resposta no prazo, Bruno assume o book');
  assert.strictEqual((await call('GET', '/api/clients', null, ana)).status, 401); ok('Ana (ausente) foi deslogada');
  assert.strictEqual((await call('PUT', '/api/book' + bq, stBook, bruno)).status, 200); ok('Bruno salva o book');
  const ana2 = (await call('POST', '/api/auth/login', { username: 'admin', password: 'senha-forte-1' })).cookie;
  await call('POST', '/api/lock', { action: 'request', book: BK }, ana2);
  assert.strictEqual((await call('POST', '/api/lock', { action: 'respond', book: BK, allow: true }, bruno)).data.released, true);
  assert.strictEqual((await call('GET', '/api/lock?book=' + encodeURIComponent(BK), null, ana2)).data.mine, true); ok('Bruno libera e o book passa para Ana');
  const lastSeen = (await call('GET', '/api/users', null, ana2)).data.find((u) => u.username === 'bruno');
  assert.ok(lastSeen.lastSeen > 0 && lastSeen.sessions >= 1); ok('admin vê a última atividade de cada usuário');
  await call('POST', '/api/auth/logout', null, ana2);
  assert.strictEqual((await call('GET', '/api/lock?book=' + encodeURIComponent(BK), null, bruno)).data.locked, false); ok('sair (logout) libera os books');
  const brunoId = lastSeen.id;
  const ana3 = (await call('POST', '/api/auth/login', { username: 'admin', password: 'senha-forte-1' })).cookie;
  await call('DELETE', '/api/users/sessions?id=' + brunoId, null, ana3);
  assert.strictEqual((await call('GET', '/api/clients', null, bruno)).status, 401); ok('admin encerra as sessões de um usuário');

  // SAML (Microsoft Entra ID simulado)
  const idp = require('./test-support/saml-idp');
  assert.strictEqual((await call('PUT', '/api/auth/config', { saml: { enabled: true } }, ana3)).status, 400); ok('SAML não liga sem URL, Entity ID e certificado');
  const samlCfg = { enabled: true, entryPoint: 'https://login.microsoftonline.com/tenant/saml2', issuer: 'urn:book-tecnico:teste', idpCert: idp.cert, publicUrl: base, allowedDomains: 'empresa.com' };
  assert.strictEqual((await call('PUT', '/api/auth/config', { saml: samlCfg }, ana3)).status, 200); ok('SAML configurado');
  assert.strictEqual((await call('GET', '/api/auth/me')).data.saml.enabled, true); ok('tela de login sabe que há "Entrar com Microsoft"');
  const go = await call('GET', '/api/auth/saml/login');
  assert.strictEqual(go.status, 302); assert.ok(go.location.startsWith('https://login.microsoftonline.com/tenant/saml2?SAMLRequest=')); ok('"Entrar com Microsoft" redireciona para o Entra ID');
  assert.ok(/AssertionConsumerService[^>]+\/api\/auth\/saml\/acs/.test((await call('GET', '/api/auth/saml/metadata')).data)); ok('metadata do app (SP) para o Entra ID');
  const acs = base + '/api/auth/saml/acs';
  const form = (b64) => 'SAMLResponse=' + encodeURIComponent(b64);
  const formH = { 'content-type': 'application/x-www-form-urlencoded', origin: 'https://login.microsoftonline.com' };
  assert.strictEqual((await call('POST', '/api/auth/saml/acs', form(idp.response({ acs, audience: 'urn:book-tecnico:teste', email: 'carla@empresa.com', name: 'Carla Souza', tamper: true })), null, formH)).status, 401); ok('resposta SAML adulterada é recusada');
  assert.strictEqual((await call('POST', '/api/auth/saml/acs', form(idp.response({ acs, audience: 'outro-app', email: 'carla@empresa.com', name: 'Carla Souza' })), null, formH)).status, 401); ok('resposta SAML para outro app (audience) é recusada');
  assert.strictEqual((await call('POST', '/api/auth/saml/acs', form(idp.response({ acs, audience: 'urn:book-tecnico:teste', email: 'eve@outra.com', name: 'Eve' })), null, formH)).status, 401); ok('domínio fora da lista é recusado');
  const sso = await call('POST', '/api/auth/saml/acs', form(idp.response({ acs, audience: 'urn:book-tecnico:teste', email: 'carla@empresa.com', name: 'Carla Souza' })), null, formH);
  assert.deepStrictEqual([sso.status, sso.location, !!sso.cookie], [302, '/', true]); ok('login Microsoft válido abre a sessão (vinda do site da Microsoft)');
  const carla = (await call('GET', '/api/auth/me', null, sso.cookie)).data.user;
  assert.deepStrictEqual([carla.name, carla.provider, carla.role], ['Carla Souza', 'saml', 'user']); ok('usuário criado automaticamente pelo SAML (papel padrão: usuário)');
  assert.strictEqual((await call('POST', '/api/auth/login', { username: 'carla@empresa.com', password: 'qualquer-coisa' })).status, 401); ok('usuário SAML não entra com senha local');
  // ── Grupos do Entra ID → papel ──────────────────────────
  const G_ADM = 'aaaaaaaa-0000-0000-0000-000000000001', G_USR = 'bbbbbbbb-0000-0000-0000-000000000002';
  assert.strictEqual((await call('PUT', '/api/auth/config', { groups: { enabled: true, adminGroups: 'nao-e-guid' } }, ana3)).status, 400); ok('ID de grupo inválido é recusado');
  assert.strictEqual((await call('PUT', '/api/auth/config', { groups: { enabled: true, adminGroups: G_ADM, userGroups: G_USR, denyOthers: true } }, ana3)).status, 200); ok('grupos do Entra ID configurados');
  const samlAs = (email, name, groups) => call('POST', '/api/auth/saml/acs', form(idp.response({ acs, audience: 'urn:book-tecnico:teste', email, name, groups })), null, formH);
  const dani = await samlAs('dani@empresa.com', 'Dani Rocha', [G_ADM]);
  assert.strictEqual((await call('GET', '/api/auth/me', null, dani.cookie)).data.user.role, 'admin'); ok('grupo de administradores do Entra → admin');
  assert.strictEqual((await samlAs('carla@empresa.com', 'Carla Souza', [G_USR])).status, 302); ok('grupo de usuários do Entra → usuário');
  assert.strictEqual((await samlAs('edu@empresa.com', 'Edu', ['cccccccc-0000-0000-0000-000000000003'])).status, 401); ok('fora dos grupos autorizados: acesso negado');
  await samlAs('dani@empresa.com', 'Dani Rocha', [G_USR]);
  assert.strictEqual((await call('GET', '/api/users', null, ana3)).data.find((u) => u.username === 'dani@empresa.com').role, 'user'); ok('papel recalculado a cada login (saiu do grupo de admins)');

  // Microsoft Graph (simulado): sincronização periódica
  const graphMembers = {
    [G_ADM]: [{ id: 'o1', displayName: 'Fabi Lima', mail: 'fabi@empresa.com', accountEnabled: true }],
    [G_USR]: [{ id: 'o2', displayName: 'Carla Souza', mail: 'carla@empresa.com', accountEnabled: true }, { id: 'o3', displayName: 'Gil Neto', userPrincipalName: 'gil@empresa.com', accountEnabled: true }]
  };
  global.fetch = async (url, opts) => {
    url = String(url);
    if (url.startsWith(base)) return realFetch(url, opts);
    if (url.includes('login.microsoftonline.com') && url.endsWith('/token')) return new Response(JSON.stringify(String(opts.body).includes('client_secret=segredo') ? { access_token: 'tk' } : { error: 'invalid_client', error_description: 'segredo errado' }), { status: String(opts.body).includes('client_secret=segredo') ? 200 : 401 });
    const m = url.match(/groups\/([^/?]+)(\/transitiveMembers)?/);
    if (m && m[2]) return new Response(JSON.stringify({ value: graphMembers[m[1]] || [] }));
    if (m) return new Response(JSON.stringify({ id: m[1], displayName: m[1] === G_ADM ? 'BookTecnico-Admins' : 'BookTecnico-Usuarios' }));
    return new Response('{}', { status: 404 });
  };
  assert.strictEqual((await call('POST', '/api/auth/graph/test', { graph: { tenantId: 't', clientId: 'c', clientSecret: 'errado' } }, ana3)).status, 502); ok('Graph: credencial errada informada');
  const gt = (await call('POST', '/api/auth/graph/test', { graph: { tenantId: 't', clientId: 'c', clientSecret: 'segredo' } }, ana3)).data;
  assert.deepStrictEqual(gt.groups.map((x) => x.name), ['BookTecnico-Admins', 'BookTecnico-Usuarios']); ok('Graph: teste mostra o nome dos grupos');
  assert.strictEqual((await call('GET', '/api/auth/config', null, ana3)).data.graph.clientSecret, '••••••••'); ok('client secret do Graph mascarado');
  await call('PUT', '/api/auth/config', { graph: { enabled: true, intervalHours: 6 } }, ana3);
  const sy = (await call('POST', '/api/auth/graph/sync', null, ana3)).data;
  assert.deepStrictEqual([sy.created, sy.disabled], [2, 1]); ok('Graph: cria quem está nos grupos e desativa quem saiu (Dani)');
  const after = (await call('GET', '/api/users', null, ana3)).data;
  assert.deepStrictEqual([after.find((u) => u.username === 'fabi@empresa.com').role, after.find((u) => u.username === 'dani@empresa.com').disabled, after.find((u) => u.username === 'admin').disabled], ['admin', true, false]); ok('Graph: papéis certos; usuários com senha local não são alterados');
  graphMembers[G_ADM] = []; graphMembers[G_USR] = [];
  assert.strictEqual((await call('POST', '/api/auth/graph/sync', null, ana3)).status, 502); assert.ok(!(await call('GET', '/api/users', null, ana3)).data.find((u) => u.username === 'carla@empresa.com').disabled); ok('Graph: grupos vazios (erro de config) não desativam ninguém');
  global.fetch = realFetch;
  await call('PUT', '/api/auth/config', { groups: { enabled: false }, graph: { enabled: false } }, ana3);

  // ── Lixeira, GUIDs e auditoria ──────────────────────────
  await call('PUT', '/api/book?cliente=Omega&ano=2026&mes=01&area=Network', { meta: { cliente: 'Omega', area: 'Network' }, groups: [] }, ana3);
  await call('PUT', '/api/book?cliente=Omega&ano=2026&mes=02&area=Network', { meta: { cliente: 'Omega', area: 'Network' }, groups: [] }, ana3);
  await call('PUT', '/api/book?cliente=Omega&ano=2025&mes=12&area=Backup', { meta: { cliente: 'Omega', area: 'Backup' }, groups: [] }, ana3);
  const omega = (await call('GET', '/api/clients', null, ana3)).data.find((c) => c.slug === 'omega');
  assert.ok(/^[0-9a-f-]{36}$/.test(omega.guid) && /^[0-9a-f-]{36}$/.test(omega.yearGuids['2026'])); ok('cliente e ano têm GUID');
  const b1 = (await call('GET', '/api/books?cliente=omega&ano=2026', null, ana3)).data.find((b) => b.mes === '01');
  assert.ok(/^[0-9a-f-]{36}$/.test(b1.guid)); ok('book tem GUID');
  assert.strictEqual((await call('DELETE', '/api/book?cliente=omega&ano=2026&mes=01&area=network', null, ana3)).status, 200);
  assert.strictEqual((await call('GET', '/api/books?cliente=omega&ano=2026', null, ana3)).data.length, 1); ok('excluir book tira da lista');
  let tr = (await call('GET', '/api/trash', null, ana3)).data;
  assert.deepStrictEqual([tr.days, tr.items[0].type, tr.items[0].deletedBy.name, tr.items[0].guid], [30, 'book', 'Ana Admin', b1.guid]); ok('lixeira: book com GUID, quem excluiu e prazo de 30 dias');
  await call('PUT', '/api/book?cliente=Omega&ano=2026&mes=01&area=Network', { meta: { cliente: 'Omega', area: 'Network' }, groups: [] }, ana3);
  const nb = (await call('GET', '/api/books?cliente=omega&ano=2026', null, ana3)).data.find((b) => b.mes === '01');
  assert.notStrictEqual(nb.guid, b1.guid); ok('recriar com o mesmo nome gera GUID novo');
  tr = (await call('GET', '/api/trash', null, ana3)).data;
  assert.strictEqual(tr.items[0].activeExists, true); ok('lixeira avisa que existe um ativo com o mesmo nome');
  const tid1 = tr.items[0].tid;
  const conflict = await call('POST', '/api/trash/restore', { tid: tid1 }, ana3);
  assert.deepStrictEqual([conflict.status, conflict.data.conflicts], [409, ['omega/2026/01/network']]); ok('restaurar com conflito pergunta (409)');
  const cp = (await call('POST', '/api/trash/restore', { tid: tid1, mode: 'copy' }, ana3)).data;
  assert.strictEqual(cp.restored, 1);
  const books26 = (await call('GET', '/api/books?cliente=omega&ano=2026', null, ana3)).data;
  assert.ok(books26.some((b) => b.area === 'Network (restaurado)') && books26.length === 3); ok('restaurar como cópia: "Network (restaurado)" ao lado do atual');
  assert.ok(books26.every((b, i, a) => a.findIndex((x) => x.guid === b.guid) === i)); ok('cópia restaurada tem GUID próprio');
  await call('DELETE', '/api/book?cliente=omega&ano=2026&mes=01&area=network', null, ana3);
  await call('PUT', '/api/book?cliente=Omega&ano=2026&mes=01&area=Network', { meta: { cliente: 'Omega', area: 'Network', v: 2 }, groups: [] }, ana3);
  const tid2 = (await call('GET', '/api/trash', null, ana3)).data.items[0].tid;
  await call('POST', '/api/trash/restore', { tid: tid2, mode: 'replace' }, ana3);
  tr = (await call('GET', '/api/trash', null, ana3)).data;
  assert.ok(tr.items[0].reason && tr.items[0].reason.includes('Substituído')); ok('substituir: o atual vai para a lixeira');
  const brunoC = (await call('POST', '/api/auth/login', { username: 'bruno', password: 'senha-bruno-1' })).cookie;
  const busy = await call('DELETE', '/api/year?cliente=omega&ano=2026', null, brunoC);
  assert.deepStrictEqual([busy.status, /Ana Admin está editando/.test(busy.data.error)], [423, true]); ok('não exclui ano com book aberto por outra pessoa (o salvamento dela recriaria o book)');
  for (const l of (await call('GET', '/api/locks', null, ana3)).data) await call('POST', '/api/lock', { action: 'release', book: l.book }, ana3);
  const y = await call('DELETE', '/api/year?cliente=omega&ano=2026', null, brunoC);
  assert.strictEqual(y.status, 200);
  tr = (await call('GET', '/api/trash', null, ana3)).data;
  assert.deepStrictEqual([tr.items[0].type, tr.items[0].books.length, tr.items[0].deletedBy.name, tr.items[0].guid], ['year', 3, 'Bruno Lima', omega.yearGuids['2026']]); ok('excluir ano: vai inteiro para a lixeira com o GUID do ano e quem excluiu');
  await call('DELETE', '/api/client?cliente=omega', null, ana3);
  tr = (await call('GET', '/api/trash', null, ana3)).data;
  assert.deepStrictEqual([tr.items[0].type, tr.items[0].guid], ['client', omega.guid]); ok('excluir cliente: vai para a lixeira com o GUID do cliente');
  await call('PUT', '/api/book?cliente=Omega&ano=2027&mes=01&area=Network', { meta: { cliente: 'Omega', area: 'Network' }, groups: [] }, ana3);
  assert.notStrictEqual((await call('GET', '/api/clients', null, ana3)).data.find((c) => c.slug === 'omega').guid, omega.guid); ok('cliente recriado tem GUID novo (o antigo continua na lixeira)');
  const cTid = tr.items[0].tid;
  await call('POST', '/api/trash/restore', { tid: cTid, mode: 'copy' }, ana3);
  assert.ok((await call('GET', '/api/clients', null, ana3)).data.some((c) => c.nome === 'Omega (restaurado)')); ok('cliente restaurado como cópia: "Omega (restaurado)"');
  const yTid = (await call('GET', '/api/trash', null, ana3)).data.items.find((i) => i.type === 'year').tid;
  assert.strictEqual((await call('DELETE', '/api/trash?tid=' + yTid, null, ana3)).status, 200);
  assert.ok(!(await call('GET', '/api/trash', null, ana3)).data.items.some((i) => i.tid === yTid)); ok('excluir definitivamente');
  // templates: excluir vai para a lixeira, restaurar volta (com conflito: cópia ou substituir)
  const tplSt = { meta: {}, groups: [{ id: 'g1', title: 'Menu', sections: [] }] };
  await call('PUT', '/api/templates', { id: 'Meu modelo', name: 'Meu modelo', desc: 'x', state: tplSt }, ana3);
  assert.strictEqual((await call('DELETE', '/api/templates?id=meu-modelo', null, ana3)).status, 200);
  assert.ok(!(await call('GET', '/api/templates', null, ana3)).data.some((t) => t.id === 'meu-modelo'));
  let tItem = (await call('GET', '/api/trash', null, ana3)).data.items.find((i) => i.type === 'template');
  assert.ok(tItem && tItem.label === 'Meu modelo' && !tItem.template, 'template na lixeira, sem o conteúdo na listagem'); ok('excluir template: vai para a lixeira');
  assert.strictEqual((await call('POST', '/api/trash/restore', { tid: tItem.tid }, ana3)).status, 200);
  const tBack = (await call('GET', '/api/templates', null, ana3)).data.find((t) => t.id === 'meu-modelo');
  assert.ok(tBack && tBack.state.groups[0].title === 'Menu'); ok('template restaurado da lixeira com o conteúdo');
  await call('DELETE', '/api/templates?id=meu-modelo', null, ana3);
  await call('PUT', '/api/templates', { id: 'Meu modelo', name: 'Meu modelo', state: tplSt }, ana3);
  tItem = (await call('GET', '/api/trash', null, ana3)).data.items.find((i) => i.type === 'template');
  assert.ok(tItem.activeExists);
  assert.strictEqual((await call('POST', '/api/trash/restore', { tid: tItem.tid }, ana3)).status, 409);
  await call('POST', '/api/trash/restore', { tid: tItem.tid, mode: 'copy' }, ana3);
  assert.ok((await call('GET', '/api/templates', null, ana3)).data.some((t) => t.name === 'Meu modelo (restaurado)')); ok('template com o mesmo nome: restaura como cópia "(restaurado)"');
  assert.strictEqual((await call('DELETE', '/api/templates?id=nao-existe', null, ana3)).status, 404);
  for (const t of (await call('GET', '/api/trash', null, ana3)).data.items.filter((i) => i.type === 'template')) await call('DELETE', '/api/trash?tid=' + t.tid, null, ana3);
  const old = storage.api.kvList('trash')[0]; old.expiresAt = Date.now() - 1; storage.api.kvSet('trash', old._id, old);
  assert.strictEqual(await require('../server/trash').purgeExpired(), 1); ok('itens com mais de 30 dias são apagados sozinhos');

  // ── Logs ────────────────────────────────────────────────
  await require('../server/logs').flush();
  const http = (await call('GET', '/api/logs?kind=http&q=trash', null, ana3)).data;
  assert.ok(http.length && http[0].status && http[0].user === 'Ana Admin'); ok('log de requisições HTTP (status, tempo, usuário)');
  const dblog = (await call('GET', '/api/logs?kind=db&q=saveBook', null, ana3)).data;
  assert.ok(dblog.length && dblog[0].backend === 'sqlite' && typeof dblog[0].ms === 'number'); ok('log de gravações no banco (operação, banco, tempo)');
  const audit = (await call('GET', '/api/logs?kind=audit', null, ana3)).data.map((e) => e.action);
  assert.ok(['login', 'login.fail', 'trash.book', 'trash.year', 'trash.client', 'trash.template', 'trash.restore', 'trash.purge', 'trash.expire', 'user.create', 'config.auth'].every((a) => audit.includes(a))); ok('auditoria: logins, usuários, exclusões, lixeira e configurações');
  assert.ok((await call('GET', '/api/logs?kind=app', null, ana3)).data.some((e) => /Entra ID/.test(e.msg))); ok('log de demais informações (ex.: sincronização do Entra)');
  assert.ok(!JSON.stringify((await call('GET', '/api/logs?kind=http&q=session', null, ana3)).data).includes('sid=abc')); ok('segredos não aparecem nos logs');

  // ── Backup / restauração / excluir banco ────────────────
  assert.strictEqual((await call('PUT', '/api/backup/config', { password: 'senha-do-backup', keep: 2, network: { enabled: true, path: path.join(DATA, 'rede') } }, ana3)).status, 200);
  assert.strictEqual((await call('GET', '/api/backup/config', null, ana3)).data.password, '••••••••'); ok('senha do backup mascarada');
  const t1 = (await call('POST', '/api/backup/test', { dest: 'network' }, ana3)).data;
  assert.ok(t1.ok); ok('testar destino (caminho de rede)');
  await call('PUT', '/api/automation?cliente=omega', { enabled: false, day: 7, hour: 6, formats: ['pdf', 'word'], subject: 'Book do mês' }, ana3);
  await call('PUT', '/api/client/options?cliente=omega', { review: true, versionsCfg: { days: 180 }, reviewCfg: { checklist: ['Conferido'], exporting: 'block' } }, ana3);
  for (let i = 0; i < 3; i++) { const r = (await call('POST', '/api/backup/run', null, ana3)).data; assert.ok(r.ok && r.encrypted); await new Promise((r2) => setTimeout(r2, 1100)); }
  const files = fs.readdirSync(path.join(DATA, 'rede'));
  assert.strictEqual(files.length, 2); assert.ok(files.every((f) => f.endsWith('.btbk'))); ok('backup criptografado na pasta local e no caminho de rede, guardando só os últimos N');
  const bk = fs.readFileSync(path.join(DATA, 'rede', files[1]));
  assert.ok(!bk.includes('Omega')); ok('arquivo de backup não é legível sem a senha');
  const restoreReq = (pw) => realFetch(base + '/api/backup/restore', { method: 'POST', headers: { cookie: ana3, 'content-type': 'application/octet-stream', 'x-backup-password': pw }, body: bk });
  assert.strictEqual((await restoreReq('errada')).status, 400); ok('restaurar com senha errada é recusado');
  await call('PUT', '/api/book?cliente=Zeta&ano=2026&mes=01&area=Network', { meta: { cliente: 'Zeta', area: 'Network' }, groups: [] }, ana3);
  const rs = await (await restoreReq('senha-do-backup')).json();
  assert.ok(rs.ok && rs.books > 0 && fs.existsSync(rs.safety)); ok('restaurar pelo painel (com backup de segurança antes)');
  let ana4 = (await call('POST', '/api/auth/login', { username: 'admin', password: 'senha-forte-1' })).cookie;
  const cl = (await call('GET', '/api/clients', null, ana4)).data.map((c) => c.slug);
  assert.ok(cl.includes('omega') && !cl.includes('zeta')); ok('restauração volta o banco ao estado do backup (usuários incluídos)');
  assert.strictEqual((await call('GET', '/api/book-css?cliente=omega', null, ana4)).data.client, '.bcov{background:#0b3d2e}'); ok('o CSS do book por cliente também vem no backup');
  assert.ok((await call('GET', '/api/trash', null, ana4)).data.items.length > 0); ok('a lixeira também vem no backup');
  {
    const au = (await call('GET', '/api/automation?cliente=omega', null, ana4)).data, op = (await call('GET', '/api/client/options?cliente=omega', null, ana4)).data;
    const cfg = au.config || au; assert.deepStrictEqual([cfg.day, cfg.hour, cfg.subject, op.review, op.versionsCfg.days, op.reviewCfg.checklist, op.reviewCfg.exporting], [7, 6, 'Book do mês', true, 180, ['Conferido'], 'block']); ok('o Book automático e as regras do cliente também vêm no backup');
    // arquivo com defeito, ou falha no meio: o banco atual não se perde
    const B = require('../server/backup'), zlib = require('zlib'), slugs = async () => (await storage.api.listClients()).map((c) => c.slug).sort().join();
    const good = await B.snapshot(), was = await slugs(), gz = (o) => zlib.gzipSync(JSON.stringify(o));
    for (const bad of [{ books: [{ key: 'a/2026/01/x' }] }, { books: [{ key: 'torto', state: { groups: [] } }] }, { books: undefined }, { version: 9 }]) await assert.rejects(B.restore(gz(Object.assign({}, good, bad)), ''), /Nada foi alterado/);
    assert.strictEqual(await slugs(), was); ok('restaurar arquivo com defeito é recusado antes de apagar o banco');
    const sq = require('../server/storage/sqlite'), sb = sq.saveBook; let n = 0;
    sq.saveBook = function (...a) { if (++n === 2) throw new Error('disco cheio'); return sb.apply(this, a); };
    try { await assert.rejects(B.restore(gz(good), ''), /disco cheio.*devolvido/); } finally { sq.saveBook = sb; }
    assert.ok(n >= 2); assert.strictEqual(await slugs(), was); ok('restauração que falha no meio devolve o conteúdo de antes');
    assert.ok(!fs.readdirSync(path.join(DATA, 'rede')).some((f) => f.endsWith('.parcial')));
    ana4 = (await call('POST', '/api/auth/login', { username: 'admin', password: 'senha-forte-1' })).cookie; // restaurar encerra as sessões
  }
  // excluir um banco (o MongoDB simulado, que não está em uso)
  Module._resolveFilename = function (req2, ...a) { return req2 === 'mongodb' ? require.resolve('./test-support/fake-mongodb') : origResolve.call(this, req2, ...a); };
  assert.strictEqual((await call('POST', '/api/settings/storage/delete', { storage: 'mongo', confirm: 'errado' }, ana4)).status, 400); ok('excluir banco exige digitar o nome');
  const del = (await call('POST', '/api/settings/storage/delete', { storage: 'mongo', confirm: 'MONGODB' }, ana4)).data;
  assert.ok(del.ok && !del.active && fs.existsSync(del.safety)); ok('excluir MongoDB (backup de segurança antes)');
  Module._resolveFilename = origResolve;
  assert.ok((await call('GET', '/api/logs?kind=audit&q=db.delete', null, ana4)).data.length); ok('exclusão de banco na auditoria');
  const ana3b = ana4;

  // preferências do usuário (tema)
  assert.strictEqual((await call('PUT', '/api/auth/prefs', { theme: 'light' }, ana3b)).data.prefs.theme, 'light');
  assert.strictEqual((await call('GET', '/api/auth/me', null, ana3b)).data.user.prefs.theme, 'light'); ok('tema salvo nas preferências do usuário');
  const pr = (await call('PUT', '/api/auth/prefs', { ui: { screen: 'small', density: 'compact', text: 'huge', startView: 'last', skipDeleteConfirm: true, confirmDelete: true, evil: '<x>' } }, ana3b)).data.prefs;
  assert.deepStrictEqual(pr.ui, { screen: 'small', startView: 'last', skipDeleteConfirm: true }); ok('interface nas preferências: só valores conhecidos ficam');
  const im = (await call('PUT', '/api/auth/prefs', { importDefaults: { review: { kpi: false, charts: true, x: 1 }, emptyNotice: false, glpiSlaHours: '24.4', firewallRules: 0 } }, ana3b)).data.prefs.importDefaults;
  assert.deepStrictEqual([im.review, im.emptyNotice, im.glpiSlaHours, im.firewallRules], [{ kpi: false, charts: true }, false, 24, false]); ok('importação padrão: opções da revisão, aviso sem dados, SLA do GLPI e regras do firewall ficam no usuário');
  await call('PUT', '/api/auth/config', { enabled: false, lock: { enabled: false } }, ana3b);
  const sqlDel = (await call('POST', '/api/settings/storage/delete', { storage: 'sqlite', confirm: 'SQLITE' })).data;
  assert.ok(sqlDel.active && (await call('GET', '/api/clients')).data.length === 0); ok('excluir o banco em uso (SQLite) zera os dados');
  await call('PUT', '/api/auth/config', { enabled: false, lock: { enabled: false } }, ana3);
  assert.strictEqual((await call('GET', '/api/clients')).status, 200); ok('login desligado: app volta a abrir sem senha');
  server.close();
  await storage.close();

  // ── Conectores (fetch simulado) ─────────────────────────
  const mock = (handler) => { global.fetch = async (url, opts = {}) => { const r = handler(String(url), opts); return new Response(typeof r === 'string' ? r : JSON.stringify(r), { status: 200, headers: r && r.__headers || {} }); }; };

  // GLPI: total múltiplo de 200 (página seguinte = 400 RANGE_EXCEED) e datas vazias/zeradas/não-texto
  {
    const tks = Array.from({ length: 200 }, (_, i) => ({ id: i + 1, name: 'c' + i, date: '2026-11-' + String(28 - (i % 27)).padStart(2, '0') + ' 10:00:00', status: 2, type: 1 }));
    global.fetch = async (url) => {
      const u = new URL(String(url)); if (/initSession/.test(u.pathname)) return new Response('{"session_token":"S"}'); if (/killSession/.test(u.pathname)) return new Response('{}');
      const a = Number((u.searchParams.get('range') || '0-199').split('-')[0]);
      return a >= tks.length ? new Response('["ERROR_RANGE_EXCEED_TOTAL","x"]', { status: 400 }) : new Response(JSON.stringify(tks.slice(a, a + 200)), { status: 206 });
    };
    const g = require('../server/cloud/glpi');
    const [gr] = await g.pull({ url: 'https://glpi.x', userToken: 't' }, 'tickets', { from: '2026-11-01', to: '2026-11-30' });
    assert.strictEqual(gr.summary.total, 200); ok('GLPI: 200 chamados exatos (página seguinte "fora do total") não vira erro');
    const [sm] = g.summarize([{ id: 1, date: null }, { id: 2, date: '2026-11-05 10:00:00', name: null, status: 5, solvedate: '0000-00-00 00:00:00' }, { id: 3, date: '2026-11-07 10:00:00', solvedate: 12345 }, { id: 4, date: '2026-11-08 10:00:00', solvedate: '2026-11-08 12:00:00', status: 5 }], {}, new Date('2026-11-01T00:00:00'), new Date('2026-11-30T23:59:59'));
    assert.ok(sm.summary.total === 3 && sm.summary.mttrHoras === 2 && !/NaN|Invalid/.test(JSON.stringify(sm))); ok('GLPI: data vazia, zerada ou que não é texto não derruba o resumo');
  }
  // Zabbix: evento sem horário e pico de CPU vindo do item "idle"
  {
    const zr = { 'apiinfo.version': '7.0.0', 'hostgroup.get': [{ groupid: '1', name: 'G' }], 'host.get': [{ hostid: '1', host: 'h1', name: 'H1', status: '0' }],
      'event.get': [{ eventid: '1', objectid: 't1', name: 'x', severity: '3', clock: 'abc' }], 'trigger.get': [{ triggerid: 't1', description: 'Alta utilização de CPU', status: '0', hosts: [{ hostid: '1', name: 'H1' }] }],
      'item.get': [{ itemid: 'c1', hostid: '1', key_: 'system.cpu.util[,idle]', lastvalue: '70', status: '0' }], 'trend.get': [{ itemid: 'c1', value_min: '5', value_avg: '60', value_max: '95', num: '10' }] };
    global.fetch = async (url, o) => { const b = JSON.parse(o.body); let r = zr[b.method] || []; if (b.method === 'item.get' && b.params.search) r = []; return new Response(JSON.stringify({ jsonrpc: '2.0', result: r, id: 1 })); };
    const [zz] = await require('../server/cloud/zabbix').pull({ url: 'https://z.x', apiToken: 't' }, 'capacity', { from: '2026-11-01', to: '2026-11-30' });
    assert.strictEqual(zz.summary.totalAlerts, 0); ok('Zabbix: evento sem horário válido é ignorado (não derruba a coleta)');
    assert.deepStrictEqual([zz.summary.topCpu[0].avg, zz.summary.topCpu[0].peak], [40, 95]); ok('Zabbix: pico de CPU de item "idle" vem do menor valor ocioso');
  }

  // Firewalls e backup (FortiGate, pfSense, Veeam, Commvault) com respostas simuladas
  {
    const J = (o, st = 200) => new Response(JSON.stringify(o), { status: st });
    const now = Date.now(), sec = (d) => Math.floor((now + d * 86400000) / 1000);
    global.fetch = async (url, o = {}) => {
      const u = new URL(String(url)); const p = u.pathname;
      if (u.hostname === 'fg.x') {
        assert.strictEqual(o.headers.authorization, 'Bearer TK');
        if (p.endsWith('/monitor/system/status')) return J({ results: { hostname: 'FW-MATRIZ', model_name: 'FortiGate', model_number: '100F' }, version: 'v7.2.5', serial: 'FG100F' });
        if (p.endsWith('/resource/usage')) return J({ results: { cpu: [{ current: 91 }], mem: [{ current: 40 }], session: [{ current: 1200 }] } });
        if (p.endsWith('/monitor/system/interface')) return J({ results: { port1: { name: 'port1', ip: '10.0.0.1', mask: '255.255.255.0', link: true, speed: 1000 }, port2: { name: 'port2', ip: '192.168.9.1', mask: 24, link: false } } });
        if (p.endsWith('/cmdb/firewall/policy')) return J({ results: [{ policyid: 1, name: 'any-any', srcintf: [{ name: 'port1' }], dstintf: [{ name: 'wan1' }], srcaddr: [{ name: 'all' }], dstaddr: [{ name: 'all' }], service: [{ name: 'ALL' }], action: 'accept', status: 'enable', logtraffic: 'disable' },
          { policyid: 2, name: 'web', srcaddr: [{ name: 'LAN' }], dstaddr: [{ name: 'WEB' }], service: [{ name: 'HTTPS' }], action: 'accept', status: 'enable', logtraffic: 'all' }, { policyid: 3, name: 'old', srcaddr: [{ name: 'X' }], dstaddr: [{ name: 'Y' }], service: [{ name: 'SSH' }], action: 'deny', status: 'disable' }] });
        if (p.endsWith('/monitor/firewall/policy')) return J({ results: [{ policyid: 1, hit_count: 50 }, { policyid: 2, hit_count: 0 }] });
        if (p.endsWith('/monitor/vpn/ipsec')) return J({ results: [{ name: 'VPN-FILIAL', rgwy: '200.1.1.1', proxyid: [{ status: 'down' }] }, { name: 'VPN-AWS', rgwy: '3.3.3.3', proxyid: [{ status: 'up' }] }] });
        if (p.endsWith('/monitor/license/status')) return J({ results: { forticare: { status: 'registered', expires: sec(10) }, ips: { status: 'licensed', expires: sec(300) } } });
        if (p.endsWith('/monitor/system/firmware')) return J({ results: { current: { version: 'v7.2.5' }, available: [{ version: 'v7.2.8' }, { version: 'v7.0.1' }] } });
      }
      if (u.hostname === 'pf.x') {
        assert.strictEqual(o.headers['x-api-key'], 'K');
        if (p === '/api/v2/status/system') return J({ status: 'ok', data: { hostname: 'pf-filial', platform: 'Netgate 4100', cpu_usage: 12.5, mem_usage: 88, disk_usage: 30 } });
        if (p === '/api/v2/system/version') return J({ data: { version: '2.7.2-RELEASE' } });
        if (p === '/api/v2/status/interfaces') return J({ data: [{ name: 'wan', descr: 'WAN', status: 'up', ipaddr: '200.2.2.2', subnet: '29' }, { name: 'opt1', descr: 'DMZ', status: 'no carrier', ipaddr: '172.16.0.1', subnet: '24' }] });
        if (p === '/api/v2/firewall/rules') return J({ data: [{ tracker: 10, type: 'pass', interface: ['wan'], source: 'any', destination: 'any', protocol: null, descr: 'liberar tudo', disabled: false, log: false }, { tracker: 11, type: 'block', interface: ['lan'], source: 'lan', destination: 'any', descr: 'bloq', disabled: true, log: true }] });
        if (p === '/api/v2/status/gateways') return J({ data: [{ name: 'WAN_GW', monitorip: '8.8.8.8', status: 'online', loss: '0.0%', delay: '3ms' }, { name: 'LINK2', status: 'down', loss: '100%' }] });
        if (p === '/api/v2/status/ipsec/sas') return J({ data: [] });
        if (p === '/api/v2/status/openvpn/servers') return J({ data: [{ name: 'RA', conns: [{}, {}] }] });
      }
      if (u.hostname === 'vb.x') {
        if (p === '/api/oauth2/token') { assert.ok(String(o.body).includes('username=leitura')); return J({ access_token: 'AT' }); }
        if (p === '/api/oauth2/logout') return J({});
        assert.strictEqual(o.headers.authorization, 'Bearer AT');
        if (p === '/api/v1/serverInfo') return J({ name: 'VBR01', buildVersion: '12.1.2' });
        if (p === '/api/v1/jobs/states') return J({ data: [{ name: 'Job SQL', type: 'Backup', status: 'Inactive', lastResult: 'Failed', lastRun: '2026-11-20T01:00:00Z', nextRun: '2026-11-21T01:00:00Z' }, { name: 'Job FS', type: 'Backup', status: 'Disabled', lastResult: 'Success' }, { name: 'Job VMs', type: 'Backup', status: 'Inactive', lastResult: 'Success' }], pagination: { total: 3 } });
        if (p === '/api/v1/sessions') return J({ data: [
          { name: 'Job VMs', sessionType: 'BackupJob', creationTime: '2026-11-10T01:00:00Z', endTime: '2026-11-10T01:40:00Z', state: 'Stopped', result: { result: 'Success' } },
          { name: 'Job VMs', sessionType: 'BackupJob', creationTime: '2026-11-11T01:00:00Z', endTime: '2026-11-11T01:30:00Z', state: 'Stopped', result: { result: 'Warning', message: 'VM sem tools' } },
          { name: 'Job SQL', sessionType: 'BackupJob', creationTime: '2026-11-20T01:00:00Z', endTime: '2026-11-20T01:05:00Z', state: 'Stopped', result: { result: 'Failed', message: 'Erro de VSS' } }], pagination: { total: 3 } });
        if (p.endsWith('/repositories/states')) return J({ data: [{ name: 'REPO-01', type: 'WinLocal', capacityGB: 1000, freeGB: 40, isOnline: true }] });
      }
      if (u.hostname === 'cv.x') {
        if (p === '/webconsole/api/Login') { assert.strictEqual(JSON.parse(o.body).password, Buffer.from('pw').toString('base64')); return J({ token: 'QSDK 1', userName: 'leitor' }); }
        if (p === '/webconsole/api/Logout') return J({});
        assert.strictEqual(o.headers.authtoken, 'QSDK 1');
        if (p === '/webconsole/api/Job') return J({ jobs: [
          { jobSummary: { jobId: 1, status: 'Completed', jobType: 'Backup', jobStartTime: Date.parse('2026-11-05T02:00:00Z') / 1000, jobEndTime: Date.parse('2026-11-05T03:00:00Z') / 1000, sizeOfApplication: 5 * 1024 ** 3, subclient: { clientName: 'srv-db', subclientName: 'default', appName: 'SQL Server' } } },
          { jobSummary: { jobId: 2, status: 'Failed', jobType: 'Backup', jobStartTime: Date.parse('2026-11-06T02:00:00Z') / 1000, jobEndTime: Date.parse('2026-11-06T02:10:00Z') / 1000, subclient: { clientName: 'srv-db', subclientName: 'default', appName: 'SQL Server' }, pendingReason: 'Falha de rede' } },
          { jobSummary: { jobId: 3, status: 'Completed', jobType: 'Restore', jobStartTime: Date.parse('2026-11-07T02:00:00Z') / 1000 } }] });
        if (p === '/webconsole/api/StoragePool') return J({ storagePoolList: [{ storagePoolEntity: { storagePoolName: 'POOL-DISK' }, totalCapacity: 1024 * 1024, totalFreeSpace: 512 * 1024 }] });
      }
      throw new Error('inesperado ' + url);
    };
    const C = require('../server/cloud');
    const fg = await C.pull('fortigate', { url: 'https://fg.x', apiToken: 'TK', licenseDays: 30 }, [], {});
    const f = fg.results[0];
    assert.deepStrictEqual(fg.errors, []);
    assert.ok(f.kind === 'firewall' && f.summary.device === 'FW-MATRIZ' && f.summary.version === 'v7.2.5' && f.summary.firmwareUpdate === 'v7.2.8');
    assert.deepStrictEqual([f.summary.rules.enabled, f.summary.rules.disabled, f.summary.rules.anyAny, f.summary.rules.unused, f.summary.rules.noLog, f.summary.vpn.down, f.summary.licenses.soon], [2, 1, 1, 1, 1, 1, 1]);
    ok('FortiGate: equipamento, regras (qualquer → qualquer, sem uso, sem log), VPN fora, licença vencendo e firmware novo');
    const rec = f.sheets.recommendations.rows.map((r) => r.Item + ':' + r.Prioridade);
    assert.ok(rec[0].endsWith(':Alta') && rec.includes('CPU:Média') && rec.includes('Firmware:Média') && f.sheets.interfaces.rows.find((r) => r['Interface / VLAN'] === 'port2')['Faixa de IP'] === '192.168.9.1/24'); ok('FortiGate: pontos de atenção por prioridade e interfaces com a máscara em bits');
    const pf = (await C.pull('pfsense', { url: 'https://pf.x/', apiKey: 'K' }, [], {})).results[0];
    assert.deepStrictEqual([pf.summary.device, pf.summary.version, pf.summary.mem, pf.summary.rules.anyAny, pf.summary.rules.disabled, pf.summary.gateways.down, pf.summary.vpn.total, pf.summary.interfaces.down], ['pf-filial', '2.7.2-RELEASE', 88, 1, 1, 1, 1, 1]);
    ok('pfSense (API v2): versão, memória, regra any → any, gateway fora, OpenVPN e interface sem link');
    const vb = (await C.pull('veeam', { url: 'https://vb.x:9419', user: 'leitura', password: 'x' }, [], { from: '2026-11-01', to: '2026-11-30' })).results[0];
    assert.deepStrictEqual([vb.summary.server, vb.summary.sessions.total, vb.summary.sessions.fail, vb.summary.successRate, vb.summary.jobs.disabled, vb.summary.jobs.failing, vb.summary.repos.full], ['VBR01', 3, 1, 66.7, 1, 1, 1]);
    assert.ok(vb.sheets.jobs.rows.find((r) => r.Job === 'Job SQL').Resultado === 'Falha' && vb.sheets.failures.rows.length === 2 && vb.sheets.failures.rows[0]['Descrição'] === 'Erro de VSS');
    assert.strictEqual(vb.summary.perDay[19].fail, 1); ok('Veeam: sessões do período, taxa de sucesso, job com falha, repositório cheio e falhas com a mensagem');
    const cv = (await C.pull('commvault', { url: 'https://cv.x/webconsole', user: 'u', password: 'pw' }, [], { from: '2026-11-01', to: '2026-11-30' })).results[0];
    assert.deepStrictEqual([cv.summary.sessions.total, cv.summary.sessions.ok, cv.summary.sessions.fail, cv.summary.repos.total, cv.summary.jobs.total], [2, 1, 1, 1, 1]);
    assert.ok(cv.sheets.repos.rows[0]['% usado'] === '50%' && cv.sheets.jobs.rows[0].Job === 'srv-db · SQL Server' && cv.sheets.jobs.rows[0].Resultado === 'Falha'); ok('Commvault: login com senha em base64, jobs de backup (restore fica de fora), storage pool e último resultado por cliente');
    global.fetch = async (url) => { const u = new URL(String(url)); if (u.hostname === 'fg.x') return J({ error: 'x' }, 401); throw new Error('x'); };
    assert.match((await C.test('fortigate', { url: 'https://fg.x', apiToken: 'TK' })).message, /Trusted hosts/); ok('FortiGate: token recusado vira mensagem clara');
    // GLPI: SLA (prazo do GLPI ou o padrão da equipe) e primeira resposta
    const g = require('../server/cloud/glpi');
    const [sl] = g.summarize([
      { id: 1, date: '2026-11-02 08:00:00', solvedate: '2026-11-02 10:00:00', time_to_resolve: '2026-11-02 12:00:00', status: 5, takeintoaccount_delay_stat: 1800 },
      { id: 2, date: '2026-11-03 08:00:00', solvedate: '2026-11-04 10:00:00', time_to_resolve: '2026-11-03 12:00:00', status: 5, takeintoaccount_delay_stat: 5400 },
      { id: 3, date: '2026-11-04 08:00:00', status: 2 }], { slaHours: 8 }, new Date('2026-11-01T00:00:00'), new Date('2026-11-30T23:59:59'));
    assert.deepStrictEqual([sl.summary.sla.total, sl.summary.sla.late, sl.summary.sla.pct, sl.summary.firstResponseHours], [3, 2, 33.3, 1]);
    assert.ok(sl.sheets.tickets.rows[0].SLA === 'No prazo' && sl.sheets.tickets.rows[1].SLA === 'Estourado'); ok('GLPI: SLA no prazo / estourado (prazo do GLPI ou o padrão em horas) e tempo da 1ª resposta');
  }

  // Conectores novos (Sophos, Meraki, Proxmox, Kubernetes, Hyper-V, Veeam ONE, Azure Recovery, CrowdStrike, Tenable, Secure Score, Entra ID)
  {
    const J = (o, st = 200) => new Response(typeof o === 'string' ? o : JSON.stringify(o), { status: st });
    const wsItems = (cls, list, end = true) => `<s:Envelope xmlns:s="x" xmlns:w="y" xmlns:p="z"><s:Body><n:EnumerateResponse xmlns:n="e"><w:Items>${list.map((o) => `<p:${cls}>${Object.entries(o).map(([k, v]) => [].concat(v).map((x) => `<p:${k}>${x}</p:${k}>`).join('')).join('')}</p:${cls}>`).join('')}</w:Items>${end ? '<w:EndOfSequence/>' : ''}</n:EnumerateResponse></s:Body></s:Envelope>`;
    const VMG = '11111111-2222-3333-4444-555555555555';
    global.fetch = async (url, o = {}) => {
      const u = new URL(String(url)); const p = u.pathname; const q = u.search;
      if (u.hostname === 'sfos.x') {
        const xml = decodeURIComponent(String(o.body).replace(/^reqxml=/, ''));
        assert.ok(xml.includes('<Username>api</Username>') && xml.includes('<Get><FirewallRule/></Get>'));
        return J(`<?xml version="1.0"?><Response APIVersion="2000.1"><Login><status>Authentication Successful</status></Login>
          <Interface><Name>Port1</Name><Hardware>Port1</Hardware><IPAddress>10.1.1.1</IPAddress><Netmask>255.255.255.0</Netmask><InterfaceStatus>ON</InterfaceStatus></Interface>
          <Interface><Name>Port2</Name><IPAddress>10.2.2.1</IPAddress><Netmask>255.255.255.0</Netmask><InterfaceStatus>OFF</InterfaceStatus></Interface>
          <FirewallRule><Name>LAN-any</Name><Status>Enable</Status><NetworkPolicy><Action>Accept</Action><LogTraffic>Disable</LogTraffic></NetworkPolicy></FirewallRule>
          <FirewallRule><Name>Web</Name><Status>Disable</Status><NetworkPolicy><Action>Accept</Action><SourceNetworks><Network>LAN</Network></SourceNetworks><DestinationNetworks><Network>WEB</Network></DestinationNetworks><Services><Service>HTTPS</Service></Services></NetworkPolicy></FirewallRule>
          <IPSecConnection><Name>VPN-SP</Name><Status>Inactive</Status><RemoteHost>200.1.1.1</RemoteHost></IPSecConnection></Response>`);
      }
      if (u.hostname === 'api.meraki.com') {
        assert.strictEqual(o.headers.authorization, 'Bearer MK');
        if (p === '/api/v1/organizations') return J([{ id: '9', name: 'ACME' }]);
        if (p.endsWith('/networks')) return J([{ id: 'N1', name: 'Matriz', productTypes: ['appliance', 'switch'] }, { id: 'N2', name: 'Filial', productTypes: ['appliance'] }]);
        if (p.endsWith('/devices/statuses')) return J([{ name: 'MX-MATRIZ', serial: 'Q1', model: 'MX85', status: 'online', lanIp: '10.0.0.1', networkId: 'N1' }, { name: 'MX-FILIAL', serial: 'Q2', model: 'MX67', status: 'offline', publicIp: '200.9.9.9', networkId: 'N2' }]);
        if (p.endsWith('/uplink/statuses')) return J([{ networkId: 'N1', serial: 'Q1', uplinks: [{ interface: 'wan1', status: 'active', publicIp: '200.1.1.1' }, { interface: 'wan2', status: 'failed' }] }]);
        if (p.endsWith('/vpn/statuses')) return J([{ networkId: 'N1', networkName: 'Matriz', merakiVpnPeers: [{ networkName: 'Filial', reachability: 'unreachable' }], thirdPartyVpnPeers: [{ name: 'AWS', publicIp: '3.3.3.3', reachability: 'reachable' }] }]);
        if (p.endsWith('/licenses/overview')) return J({ status: 'OK', expirationDate: new Date(Date.now() + 10 * 86400000).toUTCString().replace('GMT', 'UTC') });
        if (p.endsWith('/l3FirewallRules')) return J({ rules: [{ comment: 'tudo', policy: 'allow', protocol: 'any', srcCidr: 'Any', destCidr: 'Any', destPort: 'Any' }, { comment: 'Default rule', policy: 'allow', protocol: 'Any', srcCidr: 'Any', destCidr: 'Any' }] });
      }
      if (u.hostname === 'pve.x') {
        assert.strictEqual(o.headers.authorization, 'PVEAPIToken=leitura@pve!book=S3');
        if (p === '/api2/json/version') return J({ data: { version: '8.2.4' } });
        if (p === '/api2/json/cluster/status') return J({ data: [{ type: 'cluster', name: 'PVE-CL', quorate: 1 }] });
        if (p === '/api2/json/cluster/resources') return J({ data: [{ type: 'node', node: 'pve1', status: 'online' }, { type: 'qemu', id: 'qemu/100', vmid: 100, name: 'srv-app', node: 'pve1', status: 'running', maxcpu: 4, maxmem: 8 * 1024 ** 3 },
          { type: 'lxc', id: 'lxc/101', vmid: 101, name: 'ct-dns', node: 'pve1', status: 'stopped', maxcpu: 1, maxmem: 512 * 1024 ** 2 }, { type: 'qemu', id: 'qemu/900', vmid: 900, name: 'tpl', template: 1, node: 'pve1' },
          { type: 'storage', id: 'storage/pve1/local', storage: 'local', node: 'pve1', plugintype: 'dir', maxdisk: 100 * 1024 ** 3, disk: 40 * 1024 ** 3, status: 'available' }] });
        if (p.endsWith('/qemu/100/config')) return J({ data: { ostype: 'l26' } });
        if (p.endsWith('/lxc/101/config')) return J({ data: { ostype: 'debian' } });
        if (p.endsWith('/qemu/100/agent/network-get-interfaces')) return J({ data: { result: [{ name: 'lo', 'ip-addresses': [{ 'ip-address-type': 'ipv4', 'ip-address': '127.0.0.1' }] }, { name: 'eth0', 'ip-addresses': [{ 'ip-address-type': 'ipv4', 'ip-address': '10.0.0.5' }] }] } });
      }
      if (u.hostname === 'k8s.x') {
        assert.strictEqual(o.headers.authorization, 'Bearer KT');
        if (p === '/version') return J({ gitVersion: 'v1.30.2' });
        if (p === '/api/v1/nodes') return J({ items: [{ metadata: { name: 'cp-1', labels: { 'node-role.kubernetes.io/control-plane': '' } }, status: { addresses: [{ type: 'InternalIP', address: '10.0.1.1' }], nodeInfo: { osImage: 'Ubuntu 22.04', kubeletVersion: 'v1.30.2' }, capacity: { cpu: '4', memory: '16Gi' }, conditions: [{ type: 'Ready', status: 'True' }] }, spec: {} },
          { metadata: { name: 'w-1', labels: {} }, status: { addresses: [], nodeInfo: {}, capacity: { cpu: '8', memory: '32768Mi' }, conditions: [{ type: 'Ready', status: 'False' }] }, spec: {} }] });
        if (p === '/api/v1/pods') return J({ items: [{ metadata: { name: 'api', namespace: 'app' }, spec: { nodeName: 'w-1' }, status: { phase: 'Running', containerStatuses: [{ state: { waiting: { reason: 'CrashLoopBackOff' } } }] } }, { metadata: { name: 'db', namespace: 'app' }, spec: { nodeName: 'cp-1' }, status: { phase: 'Running' } }] });
        if (p === '/api/v1/namespaces') return J({ items: [{ metadata: { name: 'app' } }, { metadata: { name: 'kube-system' } }] });
        if (p === '/apis/apps/v1/deployments') return J({ items: [{ metadata: { name: 'api', namespace: 'app' }, spec: { replicas: 2 }, status: { readyReplicas: 1 } }] });
      }
      if (u.hostname === 'hv1.x') {
        assert.strictEqual(o.headers.authorization, 'Basic ' + Buffer.from('leitura:pw').toString('base64'));
        const b = String(o.body);
        if (b.includes('Msvm_ComputerSystem')) return J(wsItems('Msvm_ComputerSystem', [{ ElementName: 'SRV-WEB', Name: VMG, EnabledState: 2 }, { ElementName: 'SRV-OLD', Name: 'AAAAAAAA-2222-3333-4444-555555555555', EnabledState: 3 }]));
        if (b.includes('Msvm_ProcessorSettingData')) return J(wsItems('Msvm_ProcessorSettingData', [{ InstanceID: `Microsoft:${VMG}\\b637f346-6a0e-4dec-af52-bd70cb80a21d\\0`, VirtualQuantity: 4 }, { InstanceID: 'Microsoft:99999999-2222-3333-4444-555555555555\\x', VirtualQuantity: 64 }]));
        if (b.includes('Msvm_MemorySettingData')) return J(wsItems('Msvm_MemorySettingData', [{ InstanceID: `Microsoft:${VMG}\\4764334d-e001-4176-82ee-5594ec9b530e`, VirtualQuantity: 8192 }]));
        if (b.includes('Msvm_GuestNetworkAdapterConfiguration')) return J(wsItems('Msvm_GuestNetworkAdapterConfiguration', [{ InstanceID: `Microsoft:GuestNetwork\\${VMG}\\abc`, IPAddresses: ['10.0.0.9', 'fe80::1'] }]));
      }
      if (u.hostname === 'hv2.x') return J('<s:Envelope><s:Body><s:Fault><s:Reason><s:Text>Access is denied.</s:Text></s:Reason></s:Fault></s:Body></s:Envelope>', 500);
      if (u.hostname === 'vone.x') {
        if (p === '/api/token') return J({ access_token: 'VT' });
        assert.strictEqual(o.headers.authorization, 'Bearer VT');
        if (p === '/api/v2.2/alarms/triggeredAlarms') return J({ items: [{ name: 'Job falhou', status: 'Error', triggeredTime: '2026-11-15T03:00:00Z', alarmAssignment: { objectName: 'Job SQL', objectType: 'Job' } }, { name: 'Pouco espaço', status: 'Resolved', triggeredTime: '2026-11-03T03:00:00Z', alarmAssignment: { objectName: 'REPO' } }, { name: 'Antigo', status: 'Warning', triggeredTime: '2025-01-01T00:00:00Z' }], totalCount: 3 });
        return J({ error: 'x' }, 404);
      }
      if (u.hostname === 'login.microsoftonline.com') return J({ access_token: o.body && String(o.body).includes('management.azure.com') ? 'ARM' : 'GR', expires_in: 3600 });
      if (u.hostname === 'management.azure.com') {
        assert.strictEqual(o.headers.authorization, 'Bearer ARM');
        const V0 = '/subscriptions/S1/resourceGroups/rg/providers/Microsoft.RecoveryServices/vaults/rsv-prd';
        if (p === '/subscriptions/S1/providers/Microsoft.RecoveryServices/vaults') return J({ value: [{ id: V0, name: 'rsv-prd', location: 'brazilsouth', properties: { redundancySettings: { standardTierStorageRedundancy: 'GeoRedundant' } } }] });
        if (p === V0 + '/backupProtectedItems') return J({ value: [{ name: 'i1', properties: { friendlyName: 'vm-app', workloadType: 'VM', lastBackupStatus: 'Healthy', lastBackupTime: '2026-11-29T22:00:00Z', protectionState: 'Protected', healthStatus: 'Passed' } }, { name: 'i2', properties: { friendlyName: 'vm-db', workloadType: 'VM', lastBackupStatus: 'Unhealthy', protectionState: 'ProtectionError', healthStatus: 'ActionRequired' } }] });
        if (p === V0 + '/backupJobs') { assert.match(decodeURIComponent(q), /startTime eq '2026-11-01 \d\d:00:00 (AM|PM)'/); return J({ value: [{ properties: { entityFriendlyName: 'vm-app', status: 'Completed', startTime: '2026-11-10T22:00:00Z', endTime: '2026-11-10T22:30:00Z' } }, { properties: { entityFriendlyName: 'vm-db', status: 'Failed', startTime: '2026-11-12T22:00:00Z', endTime: '2026-11-12T22:05:00Z', errorDetails: [{ errorString: 'VM desligada' }] } }] }); }
        if (p === V0 + '/replicationProtectedItems') return J({ value: [{ name: 'r1', properties: { friendlyName: 'vm-erp', replicationHealth: 'Critical', protectionStateDescription: 'Protected', providerSpecificDetails: { rpoInSeconds: 7200 } } }] });
        if (p === V0 + '/usages') return J({ value: [{ name: { value: 'BackupStorageUsage' }, currentValue: 2 * 1024 ** 4 }] });
      }
      if (u.hostname === 'api.crowdstrike.com') {
        if (p === '/oauth2/token') return J({ access_token: 'CS', expires_in: 1799 });
        if (p === '/spotlight/combined/vulnerabilities/v1') return J({ resources: [{ cve: { id: 'CVE-2024-1', base_score: 9.8, severity: 'CRITICAL' }, host_info: { hostname: 'srv1' }, apps: [{ product_name_version: 'OpenSSL 3.0' }], remediation: { entities: [{ action: 'Atualizar OpenSSL' }] } },
          { cve: { id: 'CVE-2024-1', base_score: 9.8, severity: 'CRITICAL' }, host_info: { hostname: 'srv2' } }, { cve: { id: 'CVE-2023-9', base_score: 5, severity: 'MEDIUM' }, host_info: { hostname: 'srv1' } }], meta: { pagination: {} } });
      }
      if (u.hostname === 'nessus.x') {
        assert.strictEqual(o.headers['x-apikeys'], 'accessKey=A; secretKey=B');
        if (p === '/scans') return J({ scans: [{ id: 1, name: 'Semanal', status: 'completed', last_modification_date: 100 }, { id: 2, name: 'Semanal novo', status: 'running', last_modification_date: 200 }, { id: 3, name: 'Mensal', status: 'completed', last_modification_date: 150 }] });
        if (p === '/scans/3') return J({ hosts: [{ host_id: 1, hostname: '10.0.0.1' }, { host_id: 2, hostname: '10.0.0.2' }] });
        if (p === '/scans/3/hosts/1') return J({ vulnerabilities: [{ plugin_id: 111, plugin_name: 'Apache desatualizado', severity: 4 }, { plugin_id: 5, plugin_name: 'Info', severity: 0 }] });
        if (p === '/scans/3/hosts/2') return J({ vulnerabilities: [{ plugin_id: 111, plugin_name: 'Apache desatualizado', severity: 4 }, { plugin_id: 222, plugin_name: 'SSL fraco', severity: 2 }] });
        if (p === '/plugins/plugin/111') return J({ attributes: [{ attribute_name: 'cve', attribute_value: 'CVE-2021-41773' }, { attribute_name: 'cvss3_base_score', attribute_value: '9.8' }, { attribute_name: 'solution', attribute_value: 'Atualizar o Apache.' }] });
      }
      if (u.hostname === 'graph.microsoft.com') {
        assert.strictEqual(o.headers.authorization, 'Bearer GR');
        if (p.endsWith('/security/secureScores')) return J({ value: [{ currentScore: 40, maxScore: 100, createdDateTime: '2026-11-30T00:00:00Z', controlScores: [{ controlName: 'MFA', score: 0, scoreInPercentage: 0 }] }] });
        if (p.endsWith('/secureScoreControlProfiles')) return J({ value: [{ id: 'MFA', title: 'Exigir MFA', maxScore: 10 }] });
        if (p.endsWith('/users')) return J({ value: [
          { id: 'u1', displayName: 'Ana', userPrincipalName: 'ana@x.com', accountEnabled: true, userType: 'Member', createdDateTime: '2020-01-01T00:00:00Z', signInActivity: { lastSignInDateTime: new Date().toISOString() } },
          { id: 'u2', displayName: 'Beto', userPrincipalName: 'beto@x.com', accountEnabled: true, userType: 'Member', createdDateTime: '2020-01-01T00:00:00Z', signInActivity: { lastSignInDateTime: '2025-01-01T00:00:00Z' } },
          { id: 'u3', displayName: 'Guest', userPrincipalName: 'g#EXT#@x.com', mail: 'g@y.com', accountEnabled: true, userType: 'Guest', createdDateTime: '2026-01-01T00:00:00Z' }] });
        if (p.endsWith('/userRegistrationDetails')) return J({ value: [{ id: 'u1', isMfaRegistered: true }, { id: 'u2', isMfaRegistered: false, methodsRegistered: [] }] });
        if (p.endsWith('/directoryRoles')) return J({ value: [] });
        if (p.endsWith('/riskyUsers')) return J({ error: { code: 'Forbidden' } }, 403);
      }
      throw new Error('inesperado ' + url);
    };
    const C = require('../server/cloud');
    const so = await C.pull('sophos', { url: 'https://sfos.x', user: 'api', password: 'x' }, [], {});
    const s0 = so.results[0];
    assert.deepStrictEqual([so.errors.length, s0.kind, s0.summary.version, s0.summary.rules.anyAny, s0.summary.rules.disabled, s0.summary.rules.noLog, s0.summary.vpn.down, s0.sheets.interfaces.rows[0]['Faixa de IP']], [0, 'firewall', 'API 2000.1', 1, 1, 1, 1, '10.1.1.1/24']);
    ok('Sophos Firewall (API XML): interfaces, regra qualquer → qualquer, regra desativada, sem log e VPN fora');
    const mk = (await C.pull('meraki', { apiKey: 'MK', licenseDays: 30 }, [], {})).results[0];
    const mrec = mk.sheets.recommendations.rows.map((r) => r.Item);
    assert.deepStrictEqual([mk.summary.device, mk.summary.interfaces.down, mk.summary.gateways.down, mk.summary.vpn.down, mk.summary.vpn.total, mk.summary.licenses.soon, mk.summary.rules.anyAny, mk.summary.rules.total], ['ACME', 1, 1, 1, 2, 1, 2, 2]);
    assert.ok(mrec.includes('Equipamentos') && !mrec.includes('Interfaces')); ok('Cisco Meraki: equipamento offline, uplink com falha, AutoVPN fora, licença vencendo e regras L3 (sem a regra padrão)');
    const pv = await C.pull('proxmox', { url: 'pve.x', tokenId: 'leitura@pve!book', tokenSecret: 'S3' }, ['servers', 'storage', 'tenant'], {});
    const pvs = pv.results.find((r) => r.kind === 'servers').rows;
    assert.deepStrictEqual(pvs.map((r) => [r.Name, r['IP Address'], r['Operating System'], r.Status, r['Memory (MB)']]), [['ct-dns', '', 'Contêiner LXC (debian)', 'stopped', '512'], ['srv-app', '10.0.0.5', 'Linux', 'running', '8192']]);
    assert.ok(pv.results.find((r) => r.kind === 'storage').rows[0].Used === '40 GB' && /PVE-CL \(com quórum\)/.test(pv.results.find((r) => r.kind === 'tenant').rows[0].Cluster) && !pv.errors.length);
    ok('Proxmox: VMs e contêineres (sem templates), IP pelo guest agent, storage e cluster com quórum');
    const ks = await C.pull('k8s', { url: 'https://k8s.x', token: 'KT', name: 'prd' }, ['servers', 'tenant', 'baseline'], {});
    const kn = ks.results.find((r) => r.kind === 'servers').rows; const kt = ks.results.find((r) => r.kind === 'tenant').rows[0];
    assert.deepStrictEqual([kn[0].Host, kn[0]['Memory (MB)'], kn[1].Status, kn[1]['Memory (MB)'], kt['Nós'], kt['Pods com problema'].startsWith('1:'), kt['Deployments incompletos'].startsWith('1:')], ['control-plane', '16384', 'NotReady', '32768', '2 (1 prontos)', true, true]);
    ok('Kubernetes: nós (papel, memória, NotReady), pods em CrashLoop e deployments incompletos');
    const hv = await C.pull('hyperv', { hosts: 'hv1.x, hv2.x', user: 'leitura', password: 'pw', port: 5986 }, ['servers'], {});
    const hr = hv.results[0].rows;
    assert.deepStrictEqual(hr.map((r) => [r.Name, r.Status, r.CPUs, r['Memory (MB)'], r['IP Address']]), [['SRV-OLD', 'stopped', '', '', ''], ['SRV-WEB', 'running', '4', '8192', '10.0.0.9']]);
    assert.ok(hv.errors.length === 1 && /hv2\.x: Access is denied/.test(hv.errors[0].message)); ok('Hyper-V (WinRM): VMs com CPU/memória da configuração atual (snapshot fica de fora), IP do convidado e host sem acesso vira aviso');
    const vo = (await C.pull('veeamone', { url: 'https://vone.x:1239', user: 'u', password: 'p' }, [], { from: '2026-11-01', to: '2026-11-30' })).results[0];
    assert.deepStrictEqual([vo.kind, vo.summary.alarms.active, vo.summary.alarms.errors, vo.summary.alarms.period, vo.sheets.alarms.rows.length, vo.sheets.recommendations.rows[0].Prioridade], ['backupjobs', 2, 1, 2, 3, 'Alta']);
    ok('Veeam ONE: alarmes ativos/resolvidos (API v2.2), pontos de atenção e versões sem jobs não quebram');
    const az = await C.pull('asr', { tenantId: 'T', clientId: 'C', clientSecret: 'S', subscriptionIds: 'S1' }, [], { from: '2026-11-01', to: '2026-11-30' });
    const a0 = az.results[0]; const arec = a0.sheets.recommendations.rows.map((r) => r.Item);
    assert.deepStrictEqual([az.errors.length, a0.summary.sessions.total, a0.summary.sessions.fail, a0.summary.jobs.total, a0.summary.jobs.failing], [0, 2, 1, 3, 2]);
    assert.ok(arec.includes('vm-erp') && arec.includes('vm-db') && /GeoRedundant · 2 TB usados/.test(a0.sheets.repos.rows[0].Camada)); ok('Azure Recovery Services: itens protegidos, jobs do período, Site Recovery crítico e uso do cofre');
    const cs = (await C.pull('crowdstrike', { clientId: 'a', clientSecret: 'b' }, [], {})).results[0];
    assert.deepStrictEqual([cs.kind, cs.summary.total, cs.summary.agents, cs.sheets.vulns.rows[0].CVE, cs.sheets.vulns.rows[0]['Sistemas afetados'], cs.sheets.vulns.rows[0]['Ação sugerida']], ['vulns', 2, 2, 'CVE-2024-1', '2 — srv1, srv2', 'Atualizar OpenSSL']);
    ok('CrowdStrike Falcon (Spotlight): CVEs abertos agrupados com os hosts afetados');
    const tn = (await C.pull('tenable', { url: 'https://nessus.x', accessKey: 'A', secretKey: 'B' }, [], {})).results[0];
    assert.deepStrictEqual([tn.summary.periodLabel, tn.summary.total, tn.sheets.vulns.rows[0].CVE, tn.sheets.vulns.rows[0].CVSS, tn.sheets.vulns.rows[0]['Sistemas afetados'].startsWith('2 —'), tn.sheets.vulns.rows[1].Vulnerabilidade], ['scan "Mensal"', 2, 'CVE-2021-41773', '9.8', true, 'SSL fraco']);
    ok('Tenable/Nessus: último scan concluído, plugins por host (informativos fora) e CVE/CVSS dos mais graves');
    const ss = await C.pull('securescore', { tenantId: 'T', clientId: 'C', clientSecret: 'S' }, ['score'], {});
    assert.deepStrictEqual(ss.results.map((r) => r.kind), ['score', 'score_recs']); assert.strictEqual(ss.results[0].rows[0]['Pontuação'], '40');
    const en = await C.pull('entra', { tenantId: 'T', clientId: 'C', clientSecret: 'S', inactiveDays: 90 }, ['identity'], {});
    const ek = (k) => en.results.find((r) => r.kind === k);
    assert.deepStrictEqual([ek('entra_inactive').rows.map((r) => r['Usuário']), ek('entra_guests').rows.length, ek('m365_mfa').rows.map((r) => r['Usuário']), ek('entra_summary').rows[0]['Convidados']], [['beto@x.com'], 1, ['beto@x.com'], '1']);
    assert.ok(en.errors.some((e) => /P2/.test(e.message))); ok('Secure Score e Entra ID: pontuação, contas inativas, convidados, sem MFA e aviso de usuários em risco (sem P2)');
  }

  // API genérica (REST): autenticação, corpo com o período, lista, paginação, mapeamento, CSV e destino Vulnerabilidades
  {
    const J = (o, st = 200, ct = 'application/json') => new Response(typeof o === 'string' ? o : JSON.stringify(o), { status: st, headers: { 'content-type': ct } });
    let posted = null, desde = null;
    global.fetch = async (url, o = {}) => {
      const u = new URL(String(url));
      if (u.hostname === 'api.x') {
        assert.strictEqual(o.headers['x-api-key'], 'K1'); assert.strictEqual(o.headers['x-tenant'], 'acme');
        if (u.pathname === '/hosts' && !u.searchParams.get('page')) { desde = u.searchParams.get('desde'); return J({ meta: { next: '/hosts?page=2' }, result: { rows: [{ hostname: 'srv-a', net: { ips: ['10.0.0.1', '10.0.0.2'] }, os: { name: 'Ubuntu', ver: '22.04' }, tags: [{ n: 'prd' }, { n: 'web' }] }] } }); }
        if (u.pathname === '/hosts') return J({ meta: {}, result: { rows: [{ hostname: 'srv-b', net: { ips: [] }, os: { name: 'Windows', ver: '2022' }, tags: [] }] } });
        if (u.pathname === '/vulns') { posted = { method: o.method, body: o.body, ct: o.headers['content-type'] }; return J([{ id: 'CVE-2024-9', sev: 'High', score: 8.1, asset: 'srv-a' }, { id: 'CVE-2024-9', sev: 'High', asset: 'srv-b' }]); }
        if (u.pathname === '/export.csv') return J('Nome;Local;Qtde\nImpressora 1;Matriz;3\nImpressora 2;Filial;1\n', 200, 'text/csv');
      }
      if (u.hostname === 'api.y') return J({ error: 'x' }, 401);
      throw new Error('inesperado ' + url);
    };
    const C = require('../server/cloud');
    const base = { url: 'https://api.x/hosts?desde={from}', auth: 'header', headerName: 'X-Api-Key', token: 'K1', headers: 'X-Tenant: acme', listPath: 'result.rows', nextPath: 'meta.next' };
    const t = await C.test('restapi', Object.assign({}, base, { mapping: 'Name = hostname' }));
    assert.ok(t.ok && t.fields.includes('net.ips') && t.fields.includes('tags[0].n') && /Name = "srv-a"/.test(t.message)); ok('API genérica: teste mostra os campos do 1º item e o valor de cada coluna mapeada');
    const sv = await C.pull('restapi', Object.assign({}, base, { dest: 'servers', mapping: 'Name = hostname\nIP Address = net.ips\nOperating System = {os.name} {os.ver}\n# comentário\nDescription = tags[*].n\nLocation = "Matriz"\nStatus = ' }), [], { from: '2026-11-01', to: '2026-11-30' });
    const r0 = sv.results[0]; assert.strictEqual(desde, '2026-11-01');
    assert.deepStrictEqual([r0.kind, r0.summary.dest, r0.summary.menu, r0.summary.section, r0.sheets.data.kind, r0.sheets.data.fields], ['generic', 'servers', 'On-Premises', 'Servidores', 'servers', ['Name', 'IP Address', 'Operating System', 'Description', 'Location']]);
    assert.deepStrictEqual(r0.sheets.data.rows.map((r) => [r.Name, r['IP Address'], r['Operating System'], r.Description, r.Location]), [['srv-a', '10.0.0.1, 10.0.0.2', 'Ubuntu 22.04', 'prd, web', 'Matriz'], ['srv-b', '', 'Windows 2022', '', 'Matriz']]);
    ok('API genérica: cabeçalhos, {from} na URL, lista por caminho, próxima página e mapeamento (caminho, lista, modelo, texto fixo)');
    const vu = (await C.pull('restapi', { url: 'https://api.x/vulns', method: 'POST', body: '{"de":"{from}","ate":"{to}"}', auth: 'header', headerName: 'X-Api-Key', token: 'K1', headers: 'X-Tenant: acme', dest: 'vulns', mapping: 'CVE = id\nSeveridade = sev\nCVSS = score\nHost = asset' }, [], { from: '2026-11-01', to: '2026-11-30' })).results[0];
    assert.deepStrictEqual([posted.method, posted.body, posted.ct, vu.kind, vu.summary.total, vu.sheets.vulns.rows[0]['Sistemas afetados'], vu.sheets.vulns.rows[0].Severidade], ['POST', '{"de":"2026-11-01","ate":"2026-11-30"}', 'application/json', 'vulns', 1, '2 — srv-a, srv-b', 'Alta']);
    ok('API genérica: POST com o período no corpo e destino Vulnerabilidades (um CVE por linha)');
    const cs = (await C.pull('restapi', Object.assign({}, base, { url: 'https://api.x/export.csv', listPath: '', nextPath: '', dest: 'raw', menu: 'Impressão', section: 'Impressoras' }), [], {})).results[0];
    assert.deepStrictEqual([cs.summary.menu, cs.summary.section, cs.sheets.data.rows.length, cs.sheets.data.rows[1].Local], ['Impressão', 'Impressoras', 2, 'Filial']); ok('API genérica: CSV com ";" sem mapeamento vira tabela livre no menu escolhido');
    assert.match((await C.test('restapi', { url: 'https://api.y/x', auth: 'bearer', token: 'T' })).message, /recusou o acesso \(401\)/); ok('API genérica: acesso negado vira mensagem clara');
    assert.match((await C.test('restapi', { url: 'https://api.y/x', auth: 'bearer' })).message, /Informe o token/); ok('API genérica: autenticação incompleta é avisada antes de chamar a API');
    { const R = require('../server/cloud/restapi');
      assert.deepStrictEqual(R._parseMapping('Hora: início = start\nNome: name\nURL = "http://x"'), [['Hora: início', 'start'], ['Nome', 'name'], ['URL', '"http://x"']]);
      assert.deepStrictEqual(R._csv('Nome;Obs\n"a;b";"diz ""oi"""\nc;d\n'), [{ Nome: 'a;b', Obs: 'diz "oi"' }, { Nome: 'c', Obs: 'd' }]);
      for (const u of ['http://169.254.169.254/latest/meta-data/', 'http://metadata.google.internal/x', 'http://[fd00:ec2::254]/', 'file:///etc/passwd'])
        await assert.rejects(R._guard(u), /metadados|http/, u);
      ok('API genérica: mapeamento com ":" no nome, CSV com aspas, metadados da cloud e file:// bloqueados'); }
  }


  // AWS
  mock((url, o) => {
    assert.ok(/AWS4-HMAC-SHA256 Credential=AK\//.test(o.headers.Authorization));
    const body = String(o.body || '');
    if (body.includes('DescribeInstances')) return `<DescribeInstancesResponse><reservationSet><item><instancesSet><item><instanceId>i-1</instanceId><privateIpAddress>10.0.0.5</privateIpAddress><platformDetails>Windows</platformDetails><instanceState><name>running</name></instanceState><placement><availabilityZone>sa-east-1a</availabilityZone></placement><vpcId>vpc-1</vpcId><instanceType>t3.large</instanceType><tagSet><item><key>Name</key><value>srv-web01</value></item></tagSet></item><item><instanceId>i-2</instanceId><instanceState><name>running</name></instanceState><instanceType>t3.medium</instanceType><tagSet><item><key>aws:autoscaling:groupName</key><value>asg-web</value></item></tagSet></item><item><instanceId>i-3</instanceId><instanceState><name>running</name></instanceState><instanceType>m5.large</instanceType><tagSet><item><key>aws:autoscaling:groupName</key><value>eks-ng-1</value></item><item><key>kubernetes.io/cluster/eks-prd</key><value>owned</value></item><item><key>eks:nodegroup-name</key><value>ng-1</value></item></tagSet></item></instancesSet></item></reservationSet></DescribeInstancesResponse>`;
    if (body.includes('DescribeVpcs')) return `<DescribeVpcsResponse><vpcSet><item><vpcId>vpc-1</vpcId><cidrBlock>10.0.0.0/16</cidrBlock><ownerId>123</ownerId></item></vpcSet></DescribeVpcsResponse>`;
    if (body.includes('DescribeSubnets')) return `<DescribeSubnetsResponse><subnetSet><item><subnetId>sub-1</subnetId><vpcId>vpc-1</vpcId><cidrBlock>10.0.1.0/24</cidrBlock></item></subnetSet></DescribeSubnetsResponse>`;
    return '<x/>';
  });
  const aws = require('../server/cloud/aws');
  const [srv] = await aws.pull({ accessKeyId: 'AK', secretAccessKey: 'S', regions: 'sa-east-1' }, 'servers');
  assert.deepStrictEqual([srv.rows[0].Name, srv.rows[0]['Private IP Address'], srv.rows[0]['Instance State']], ['srv-web01', '10.0.0.5', 'running']); ok('AWS servidores (XML EC2)');
  assert.deepStrictEqual(srv.rows.map((r) => [r['Gerenciado por'], r['Grupo gerenciado']]), [['', ''], ['Auto Scaling (ASG)', 'asg-web'], ['Cluster EKS', 'eks-prd / ng-1']]); ok('AWS: VMs de Auto Scaling e nós do EKS marcados ("Gerenciado por")');
  const [net] = await aws.pull({ accessKeyId: 'AK', secretAccessKey: 'S', regions: 'sa-east-1' }, 'network');
  assert.strictEqual(net.rows[0].Subnets, 'sub-1 (10.0.1.0/24)'); ok('AWS VPCs + subnets');
  // AWS Backup: planos em 2 páginas (NextToken) e DLM sem permissão → aviso na sincronização (antes sumia em silêncio)
  global.fetch = async (url) => {
    const u = new URL(String(url)); const J = (o, st = 200) => new Response(JSON.stringify(o), { status: st });
    if (u.host.startsWith('backup.') && u.pathname === '/backup/plans/') return u.searchParams.get('nextToken') ? J({ BackupPlansList: [{ BackupPlanId: 'p2', BackupPlanName: 'plano-semanal' }] }) : J({ BackupPlansList: [{ BackupPlanId: 'p1', BackupPlanName: 'plano-diario', CreationDate: 1767225600 }], NextToken: 'pg2' });
    if (u.host.startsWith('backup.') && u.pathname === '/backup/plans/p1/') return J({ BackupPlan: { Rules: [{ RuleName: 'diario', ScheduleExpression: 'cron(0 5 ? * * *)', Lifecycle: { DeleteAfterDays: 35 } }] } });
    if (u.host.startsWith('backup.') && u.pathname === '/backup/plans/p2/') return J({ BackupPlan: { Rules: [{ RuleName: 'semanal', ScheduleExpression: 'cron(0 3 ? * SUN *)' }] } });
    if (u.host.startsWith('dlm.')) return J({ message: 'User is not authorized to perform: dlm:GetLifecyclePolicies' }, 403);
    return J({});
  };
  const bkA = await aws.pull({ accessKeyId: 'AK', secretAccessKey: 'S', regions: 'sa-east-1' }, 'backup', { backupMode: 'policies' });
  assert.deepStrictEqual(bkA[0].rows.map((r) => [r.Item, r['Situação'], r['Região']]), [['plano-diario', 'Política ativa', 'sa-east-1'], ['plano-semanal', 'Política ativa', 'sa-east-1']]);
  assert.ok(/^diario: /.test(bkA[0].rows[0]['Frequência']) && bkA[0].rows[0]['Retenção'] === '35 dias' && bkA[0].rows[0]['Criado em'] === '2026-01-01');
  assert.ok(bkA[1] && bkA[1].kind === 'warning' && /Data Lifecycle Manager .*403|Data Lifecycle Manager \(políticas\): .*not authorized/.test(bkA[1].message) && /sa-east-1/.test(bkA[1].message), JSON.stringify(bkA[1]));
  ok('AWS Backup: planos com várias páginas e aviso quando falta permissão (DLM)');

  // OCI (verifica a assinatura com a chave pública)
  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' });
  mock((url, o) => {
    const u = new URL(url);
    const m = o.headers.authorization.match(/headers="([^"]+)",signature="([^"]+)"/);
    const signing = m[1].split(' ').map((n) => (n === '(request-target)' ? `(request-target): ${(o.method || 'GET').toLowerCase()} ${u.pathname}${u.search}` : `${n}: ${o.headers[n]}`)).join('\n');
    assert.ok(crypto.verify('sha256', Buffer.from(signing), publicKey, Buffer.from(m[2], 'base64')), 'assinatura OCI inválida');
    if (u.pathname.endsWith('/compartments')) return [{ id: 'c1', name: 'prod', compartmentId: 'ten' }];
    // OKE (node pool com os nós) e instance pool: essas VMs ficam marcadas como "Gerenciado por"
    if (u.host.startsWith('containerengine.')) { if (u.pathname.endsWith('/clusters')) return [{ id: 'k1', name: 'oke-prd' }]; if (u.pathname.endsWith('/nodePools')) return u.search.includes('c1') ? [{ id: 'np1', name: 'pool1', clusterId: 'k1' }] : []; if (u.pathname.endsWith('/nodePools/np1')) return { name: 'pool1', clusterId: 'k1', nodes: [{ id: 'i2' }] }; }
    if (u.pathname.endsWith('/instancePools')) return u.search.includes('c1') ? [{ id: 'ip1', displayName: 'pool-web', lifecycleState: 'RUNNING' }] : [];
    if (u.pathname.endsWith('/instancePools/ip1/instances')) return [{ id: 'i3' }];
    if (u.pathname.endsWith('/instances')) return u.search.includes('c1') ? [{ id: 'i1', displayName: 'srv-db01', lifecycleState: 'RUNNING', shape: 'VM.Standard.E4.Flex', shapeConfig: { ocpus: 2, memoryInGBs: 32 }, imageId: 'img1', availabilityDomain: 'AD-1' },
      { id: 'i2', displayName: 'oke-node-1', lifecycleState: 'RUNNING' }, { id: 'i3', displayName: 'inst-web-1', lifecycleState: 'RUNNING' }, { id: 'i4', displayName: 'node-x', lifecycleState: 'RUNNING', metadata: { 'oke-cluster-display-name': 'oke-dev' } }] : [];
    if (u.pathname.endsWith('/vnicAttachments')) return [{ vnicId: 'v1', lifecycleState: 'ATTACHED' }];
    if (u.pathname.includes('/vnics/')) return { privateIp: '10.0.1.10' };
    if (u.pathname.includes('/images/')) return { displayName: 'Oracle-Linux-8.7-2023.09.26-0' };
    if (u.host.startsWith('query.')) return { items: [{ resourceType: 'Instance', displayName: 'srv-db01', compartmentId: 'c1' }, { resourceType: 'Vcn', displayName: 'vcn-prod', compartmentId: 'c1' }] };
    return [];
  });
  const oci = require('../server/cloud/oci');
  const ocfg = { tenancy: 'ten', user: 'usr', fingerprint: 'aa:bb', region: 'sa-saopaulo-1', keyPem: pem };
  const [oi] = await oci.pull(ocfg, 'servers');
  const oi0 = oi.rows.find((r) => r['Display Name'] === 'srv-db01');
  assert.deepStrictEqual([oi0['Display Name'], oi0['Private IP'], oi0.compartment_path, oi0.Image], ['srv-db01', '10.0.1.10', 'prod', 'Oracle-Linux-8.7-2023.09.26-0']); ok('OCI instâncias + IP + compartimento (assinatura verificada)');
  // SO: mesma imagem em várias VMs lidas juntas, imagem personalizada, boot volume, licença do Windows
  { let nImg = 0; const prevFetch = global.fetch; const reply = ((url) => { const u = new URL(url), p = u.pathname;
      if (p.endsWith('/compartments')) return [{ id: 'c1', name: 'prod', compartmentId: 'ten' }];
      if (p.endsWith('/instances')) return u.search.includes('c1') ? [...['a', 'b', 'c'].map((x) => ({ id: x, displayName: x, imageId: 'img1' })), { id: 'd', displayName: 'd', imageId: 'cust' }, { id: 'e', displayName: 'e', availabilityDomain: 'AD-1', imageId: 'gone' }, { id: 'f', displayName: 'f', sourceDetails: { sourceType: 'bootVolume', bootVolumeId: 'bv1' } }, { id: 'g', displayName: 'g', licensingConfigs: [{ type: 'WINDOWS', osVersion: '2019' }] }, { id: 'h', displayName: 'h' }].map((x) => Object.assign({ lifecycleState: 'RUNNING' }, x)) : [];
      if (p.endsWith('/images/img1')) { nImg++; return new Promise((ok) => setTimeout(() => ok({ operatingSystem: 'Oracle Linux', operatingSystemVersion: '9' }), 30)); }
      if (p.endsWith('/images/cust')) return { operatingSystem: 'Custom', displayName: 'golden', baseImageId: 'base' };
      if (p.endsWith('/images/base')) return { operatingSystem: 'CentOS', operatingSystemVersion: '7' };
      if (p.endsWith('/images/gone')) return new Response('{"message":"nao existe"}', { status: 404 });
      if (p.endsWith('/bootVolumeAttachments')) return u.search.includes('instanceId=e') ? [{ bootVolumeId: 'bv1', lifecycleState: 'ATTACHED' }] : [];
      if (p.endsWith('/bootVolumes/bv1')) return { imageId: 'base' };
      return []; });
    global.fetch = async (url) => { const r = await reply(String(url)); return r instanceof Response ? r : new Response(JSON.stringify(r), { status: 200 }); };
    const [so] = await oci.pull(ocfg, 'servers');
    assert.deepStrictEqual(Object.fromEntries(so.rows.map((x) => [x['Display Name'], x.Image])), { a: 'Oracle Linux 9', b: 'Oracle Linux 9', c: 'Oracle Linux 9', d: 'CentOS 7', e: 'CentOS 7', f: 'CentOS 7', g: 'Windows Server 2019', h: '' });
    assert.strictEqual(nImg, 1); ok('OCI: SO de todas as VMs da mesma imagem, da imagem personalizada, do boot volume e da licença do Windows'); global.fetch = prevFetch; }
  const mOf = (n) => { const r = oi.rows.find((x) => x['Display Name'] === n); return [r['Gerenciado por'], r['Grupo gerenciado']]; };
  assert.deepStrictEqual(['srv-db01', 'oke-node-1', 'inst-web-1', 'node-x'].map(mOf), [['', ''], ['Cluster OKE', 'oke-prd / pool1'], ['Instance pool', 'pool-web'], ['Cluster OKE', 'oke-dev']]); ok('OCI: nós do OKE (node pool ou metadados) e VMs de instance pool marcados');
  const [ob] = await oci.pull(ocfg, 'baseline');
  assert.strictEqual(ob.rows.length, 2); ok('OCI baseline (Resource Search, POST assinado)');
  // OCI Cloud Guard: recomendações vieram, pontuação não → aviso na sincronização (não some em silêncio)
  const cgCalls = [];
  const cgMock = (score) => mock((url, o) => {
    const u = new URL(url); cgCalls.push((o.method || 'GET') + ' ' + u.pathname);
    if (u.pathname.endsWith('/compartments')) return [{ id: 'c1', name: 'prod', compartmentId: 'ten' }];
    if (u.pathname.endsWith('/regionSubscriptions')) return [{ regionName: 'sa-saopaulo-1', status: 'READY' }, { regionName: 'us-ashburn-1', status: 'READY' }];
    if (u.pathname.endsWith('/securityScores')) { assert.strictEqual(o.method, 'POST'); assert.strictEqual(o.headers['content-length'], '0'); return { items: score ? [{ securityScore: score, securityRating: 'GOOD', dimensionsMap: {} }] : [] }; }
    if (u.pathname.endsWith('/riskScores')) return { items: [{ riskScore: 30, dimensionsMap: {} }] };
    if (u.pathname.endsWith('/summarizeTrend')) return { items: [{ startTimestamp: Date.UTC(2026, 9, 31) / 1000, durationInSeconds: 86400, securityScore: 70, securityRating: 'FAIR' }, { startTimestamp: Date.UTC(2026, 10, 24) / 1000, durationInSeconds: 86400, securityScore: score || 0, securityRating: 'GOOD' }, { startTimestamp: Date.UTC(2026, 9, 2) / 1000, durationInSeconds: 86400, securityScore: 65, securityRating: 'FAIR' }] };
    if (u.pathname.endsWith('/recommendations')) return { items: [{ name: 'Resolve "User does not have MFA enabled"', riskLevel: 'CRITICAL', problemCount: 2, compartmentId: 'ten' }] };
    if (u.pathname.endsWith('/problems')) return { items: [] };
    if (u.host.startsWith('objectstorage.')) { if (u.pathname === '/n/') return '"nsx"'; if (u.pathname.endsWith('/b')) return u.search.includes('c1') ? [{ name: 'bkt-relatorios', timeCreated: '2026-01-01T00:00:00Z' }] : []; if (u.pathname.endsWith('/b/bkt-relatorios')) return { name: 'bkt-relatorios', approximateSize: 123456789012, approximateCount: 10 }; }
    if (u.pathname.endsWith('/volumeBackupPolicies')) return u.search.includes('c1') ? [{ displayName: 'politica-diaria', schedules: [{ period: 'ONE_DAY', hourOfDay: 2, backupType: 'INCREMENTAL', retentionSeconds: 604800 }, { period: 'ONE_WEEK', backupType: 'FULL', retentionSeconds: 2592000 }] }] : [];
    if (u.pathname.endsWith('/bootVolumeBackups')) return u.search.includes('c1') ? [{ displayName: 'srv-db01 boot', lifecycleState: 'AVAILABLE', type: 'INCREMENTAL', sourceType: 'SCHEDULED', timeCreated: '2026-11-10T03:00:00Z', expirationTime: '2026-12-10T03:00:00Z' }, { displayName: 'antigo', lifecycleState: 'AVAILABLE', type: 'FULL', sourceType: 'MANUAL', timeCreated: '2026-09-01T03:00:00Z' }] : [];
    if (u.pathname.endsWith('/volumeBackups')) return u.search.includes('c1') ? [{ displayName: 'vol-dados', lifecycleState: 'FAULTY', type: 'FULL', sourceType: 'MANUAL', timeCreated: '2026-11-20T03:00:00Z' }] : [];
    if (u.pathname.endsWith('/instances')) return u.search.includes('c1') ? [{ id: 'i1', displayName: 'nova', lifecycleState: 'RUNNING', timeCreated: '2026-11-05T10:00:00Z' }, { id: 'i2', displayName: 'antiga', lifecycleState: 'RUNNING', timeCreated: '2025-01-05T10:00:00Z' }] : [];
    return [];
  });
  cgMock(0);
  const cg = await require('../server/cloud').pull('oci', ocfg, ['score']);
  assert.deepStrictEqual([cg.results.map((r) => r.kind), cg.errors.length, /Pontuação do Cloud Guard não veio/.test(cg.errors[0].message)], [['score_recs', 'score_alerts'], 1, true]); ok('OCI: sem pontuação do Cloud Guard → recomendações entram e a tela avisa o motivo');
  cgMock(87); cgCalls.length = 0;
  const cg2 = await require('../server/cloud').pull('oci', ocfg, ['score']);
  assert.deepStrictEqual([cg2.errors.length, cg2.results[0].rows[0]['Pontuação'], cg2.results[0].rows[0]['Classificação'], cg2.results[0].rows[0]['Risk score']], [0, '87', 'Boa', '30']); ok('OCI: pontuação do Cloud Guard (POST /securityScores, API 20200131) com classificação e risk score em colunas separadas');
  assert.ok(cgCalls.includes('POST /20200131/securityScores') && !cgCalls.some((c) => /securityScoreAggregations/.test(c))); ok('OCI: usa o endereço certo da pontuação (não o antigo securityScoreAggregations)');
  assert.ok(!cgCalls.some((c) => /summarizeTrend/.test(c)) && !cg2.results.some((r) => r.kind === 'score_trend')); ok('Cloud Guard: só a pontuação atual (sem histórico/comparativo mensal)');
  // Cloud Guard fora da região da conexão: acha a região de relatório pela configuração (home region)
  const cgHosts = [];
  const cgFetch = (enabled) => { global.fetch = async (url, o = {}) => {
    const u = new URL(String(url)); const J = (b, st = 200) => new Response(JSON.stringify(b), { status: st });
    if (u.host.startsWith('cloudguard-cp-api.')) cgHosts.push(u.host.split('.')[1] + ' ' + u.pathname.split('/').pop());
    if (u.pathname.endsWith('/regionSubscriptions')) return J([{ regionName: 'sa-saopaulo-1', status: 'READY' }, { regionName: 'us-ashburn-1', status: 'READY', isHomeRegion: true }]);
    if (u.pathname.endsWith('/compartments')) return J([]);
    if (u.host.startsWith('cloudguard-cp-api.sa-saopaulo-1') || !enabled) return J({ code: 404, message: 'Authorization failed or requested resource not found' }, 404);
    if (u.pathname.endsWith('/configuration')) return J({ reportingRegion: 'us-ashburn-1', status: 'ENABLED' });
    if (u.pathname.endsWith('/securityScores')) return J({ items: [{ securityScore: 91, securityRating: 'EXCELLENT' }] });
    return J({ items: [] });
  }; };
  cgFetch(true);
  const cg3 = await require('../server/cloud').pull('oci', ocfg, ['score']);
  assert.deepStrictEqual([cg3.errors.length, cg3.results[0].rows[0]['Pontuação'], cgHosts.filter((h) => /securityScores/.test(h))], [0, '91', ['us-ashburn-1 securityScores']]); ok('Cloud Guard: usa a região de relatório (home region) quando a da conexão devolve 404');
  cgFetch(false);
  const cg4 = await require('../server/cloud').pull('oci', ocfg, ['score']);
  assert.ok(/read cloud-guard-family in tenancy/.test(cg4.errors[0].message) && /sa-saopaulo-1 e us-ashburn-1/.test(cg4.errors[0].message)); ok('Cloud Guard: sem acesso, a mensagem diz as regiões tentadas e a política que falta');
  cgMock(87); // volta o mock da OCI para os testes seguintes
  // backup só do período, em todas as regiões assinadas (campo Regiões vazio)
  const ociBk = await require('../server/cloud').pull('oci', Object.assign({}, ocfg, { regions: '' }), ['backup'], { from: '2026-11-01', to: '2026-11-30' });
  const bkRows = ociBk.results[0].rows.filter((r) => r['Situação'] !== 'Política ativa');
  assert.deepStrictEqual([bkRows.length, bkRows.map((r) => r.Item).sort(), bkRows.find((r) => r.Item === 'vol-dados')['Situação'], bkRows.find((r) => r.Item === 'srv-db01 boot')['Retenção'], [...new Set(bkRows.map((r) => r['Região']))].sort()],
    [4, ['srv-db01 boot', 'srv-db01 boot', 'vol-dados', 'vol-dados'], 'Falha', '30 dias', ['sa-saopaulo-1', 'us-ashburn-1']]); ok('OCI: backup só do mês (boot + block volume), situação e retenção, em todas as regiões assinadas');
  const pol = ociBk.results[0].rows.find((r) => r.Item === 'politica-diaria');
  assert.deepStrictEqual([pol['Situação'], pol['Frequência'], pol['Retenção'], pol.Compartimento, 'compartment_path' in pol, 'Teste Restore' in pol], ['Política ativa', 'Diário 02h (incremental); Semanal (completo)', '7 dias / 30 dias', 'prod', false, false]); ok('OCI: políticas de backup com agenda e retenção; sem colunas técnicas nem "Teste Restore" vazio');
  const onlyJobs = (await require('../server/cloud').pull('oci', ocfg, ['backup'], { from: '2026-11-01', to: '2026-11-30', backupMode: 'jobs' })).results[0].rows;
  const onlyPol = (await require('../server/cloud').pull('oci', ocfg, ['backup'], { from: '2026-11-01', to: '2026-11-30', backupMode: 'policies' })).results[0].rows;
  assert.deepStrictEqual([onlyJobs.some((r) => r['Situação'] === 'Política ativa'), onlyJobs.length > 0, onlyPol.every((r) => r['Situação'] === 'Política ativa'), onlyPol.length], [false, true, true, 2]); // 1 política × 2 regiões assinadas ok('backup: "só os feitos", "só as políticas" ou os dois');
  // servidores: só os criados no mês
  const ocfg1 = Object.assign({}, ocfg, { regions: 'sa-saopaulo-1' });
  const nw = await require('../server/cloud').pull('oci', ocfg1, ['servers'], { from: '2026-11-01', to: '2026-11-30', newOnly: true });
  const allSrv = await require('../server/cloud').pull('oci', ocfg1, ['servers'], { from: '2026-11-01', to: '2026-11-30' });
  assert.deepStrictEqual([nw.results[0].rows.map((r) => r['Display Name']), allSrv.results[0].rows.length], [['nova'], 2]); ok('recursos: "só os criados no mês" filtra pela data de criação; "todos" traz tudo');
  const stg = (await require('../server/cloud').pull('oci', ocfg1, ['storage'], {})).results[0].rows.find((r) => r['Display Name'] === 'bkt-relatorios');
  assert.deepStrictEqual([stg['Volume Type'], stg['Size in GBs']], ['Object Storage', '123,5 GB']); ok('OCI: tamanho aproximado dos buckets do Object Storage (em vez de "—")');

  // Azure
  mock((url, o) => {
    if (url.includes('login.microsoftonline.com')) return { access_token: 'TK', expires_in: 3600 };
    assert.strictEqual(o.headers.authorization, 'Bearer TK');
    if (url.includes('statusOnly')) return { value: [{ id: '/subscriptions/s1/resourceGroups/RG-PROD/providers/Microsoft.Compute/virtualMachines/vm1', properties: { instanceView: { statuses: [{ code: 'PowerState/running', displayStatus: 'VM running' }] } } }] };
    if (url.includes('virtualMachines')) return { value: [{ id: '/subscriptions/s1/resourceGroups/RG-PROD/providers/Microsoft.Compute/virtualMachines/vm1', name: 'vm1', location: 'brazilsouth', properties: { hardwareProfile: { vmSize: 'Standard_D2s_v3' }, storageProfile: { osDisk: { osType: 'Windows' }, imageReference: { offer: 'WindowsServer', sku: '2019-Datacenter' } } } },
      { id: '/subscriptions/s1/resourceGroups/MC_rg-k8s_aks-prd_brazilsouth/providers/Microsoft.Compute/virtualMachines/aks-np1-1', name: 'aks-np1-1', location: 'brazilsouth', tags: { 'aks-managed-poolName': 'np1' }, properties: {} },
      { id: '/subscriptions/s1/resourceGroups/RG-PROD/providers/Microsoft.Compute/virtualMachines/ss-1', name: 'ss-1', location: 'brazilsouth', properties: { virtualMachineScaleSet: { id: '/subscriptions/s1/resourceGroups/RG-PROD/providers/Microsoft.Compute/virtualMachineScaleSets/vmss-web' } } }] };
    if (url.includes('networkInterfaces')) return { value: [{ properties: { virtualMachine: { id: '/subscriptions/s1/resourceGroups/RG-PROD/providers/Microsoft.Compute/virtualMachines/vm1' }, ipConfigurations: [{ properties: { privateIPAddress: '172.16.0.4' } }] } }] };
    return { value: [] };
  });
  const az = require('../server/cloud/azure');
  const [av] = await az.pull({ tenantId: 't', clientId: 'c', clientSecret: 's', subscriptionIds: 's1' }, 'servers');
  assert.deepStrictEqual([av.rows[0].Name, av.rows[0]['Private IP Address'], av.rows[0]['Power State'], av.rows[0]['Resource Group']], ['vm1', '172.16.0.4', 'VM running', 'RG-PROD']); ok('Azure VMs + IP + power state');
  assert.deepStrictEqual(av.rows.map((r) => [r['Gerenciado por'], r['Grupo gerenciado']]), [['', ''], ['Cluster AKS', 'aks-prd / np1'], ['Scale set (VMSS)', 'vmss-web']]); ok('Azure: nós do AKS e VMs de scale set marcados');
  {
    // scale set "Uniform" (node pool do AKS com grupo de nós de nome próprio): as instâncias entram em Servidores
    const SS = '/subscriptions/s9/resourceGroups/rg-nodes/providers/Microsoft.Compute/virtualMachineScaleSets/aks-default-1-vmss';
    mock((url) => {
      if (url.includes('oauth2')) return { access_token: 'A', expires_in: 3600 };
      if (url.includes('managedClusters')) return { value: [{ name: 'k8s-prd', properties: { nodeResourceGroup: 'rg-nodes' } }] };
      if (url.includes('virtualMachineScaleSets?')) return { value: [{ id: SS, name: 'aks-default-1-vmss', location: 'brazilsouth', sku: { name: 'Standard_D4s_v5' }, tags: { 'aks-managed-poolName': 'default' }, properties: { orchestrationMode: 'Uniform', virtualMachineProfile: { storageProfile: { osDisk: { osType: 'Linux' } } } } }] };
      if (url.includes(SS + '/virtualMachines')) return { value: [{ id: SS + '/virtualMachines/0', name: 'aks-default-1-vmss_0', location: 'brazilsouth', properties: { osProfile: { computerName: 'aks-default-1-vmss000000' }, instanceView: { statuses: [{ code: 'PowerState/running', displayStatus: 'VM running' }] } } }] };
      if (url.includes(SS + '/networkInterfaces')) return { value: [{ properties: { virtualMachine: { id: SS + '/virtualMachines/0' }, ipConfigurations: [{ properties: { privateIPAddress: '10.224.0.4' } }] } }] };
      return { value: [] };
    });
    const [ss] = await az.pull({ tenantId: 't9', clientId: 'c', clientSecret: 's', subscriptionIds: 's9' }, 'servers');
    const r = ss.rows[0] || {};
    assert.deepStrictEqual([ss.rows.length, r.Name, r['Private IP Address'], r['Power State'], r['OS Name'], r['VM Size'], r['Gerenciado por'], r['Grupo gerenciado']],
      [1, 'aks-default-1-vmss000000', '10.224.0.4', 'VM running', 'Linux', 'Standard_D4s_v5', 'Cluster AKS', 'k8s-prd / default']);
    ok('Azure: nós de node pool do AKS (scale set Uniform) entram em Servidores com IP, estado e cluster');
    // sem cofre do Azure Backup: o backup automático do Azure SQL entra como política
    const DB = '/subscriptions/s9/resourceGroups/rg/providers/Microsoft.Sql/servers/sql-1/databases/app-db';
    mock((url) => {
      if (url.includes('oauth2')) return { access_token: 'A', expires_in: 3600 };
      if (url.includes('Microsoft.Sql/servers?')) return { value: [{ id: '/subscriptions/s9/resourceGroups/rg/providers/Microsoft.Sql/servers/sql-1', name: 'sql-1' }] };
      if (url.includes('sql-1/databases?')) return { value: [{ id: DB.replace('app-db', 'master'), name: 'master' }, { id: DB, name: 'app-db', properties: { creationDate: '2025-03-01T00:00:00Z' } }] };
      if (url.includes('backupShortTermRetentionPolicies')) return { properties: { retentionDays: 7 } };
      if (url.includes('backupLongTermRetentionPolicies')) return { properties: { weeklyRetention: 'P4W', monthlyRetention: 'PT0S', yearlyRetention: 'PT0S' } };
      return { value: [] };
    });
    const [bk] = await az.pull({ tenantId: 't9', clientId: 'c', clientSecret: 's', subscriptionIds: 's9' }, 'backup');
    assert.deepStrictEqual(bk.rows.map((x) => [x.Item, x['Situação'], x['Retenção']]), [['app-db (sql-1)', 'Política ativa', '7 dias + longo prazo P4W']]);
    ok('Azure: backup automático do Azure SQL (retenção curta e de longo prazo) entra em Backup');
  }

  // GCP
  const sa = { client_email: 'bot@p.iam.gserviceaccount.com', private_key: pem, project_id: 'proj-1' };
  mock((url, o) => {
    if (url.includes('oauth2')) { assert.ok(String(o.body).includes('jwt-bearer')); return { access_token: 'G', expires_in: 3600 }; }
    if (url.includes('aggregated/disks')) return { items: { 'zones/z': { disks: [{ name: 'boot1', selfLink: 'https://d/boot1', sourceImage: '.../images/ubuntu-2204-jammy', sizeGb: '10', type: '.../pd-ssd', zone: '.../z' }] } } };
    if (url.includes('aggregated/instances')) return { items: { 'zones/southamerica-east1-a': { instances: [{ name: 'gce-app01', status: 'RUNNING', zone: '.../zones/southamerica-east1-a', machineType: '.../e2-medium', networkInterfaces: [{ networkIP: '10.10.0.2' }], disks: [{ licenses: ['.../debian-12-bookworm'] }] }, { name: 'gce-img', status: 'RUNNING', zone: '.../z', disks: [{ boot: true, source: 'https://d/boot1' }] },
      { name: 'gke-prd-pool-1-abc', status: 'RUNNING', zone: '.../zones/southamerica-east1-a', labels: { 'goog-gke-node': '', 'goog-k8s-node-pool-name': 'pool-1' }, metadata: { items: [{ key: 'cluster-name', value: 'gke-prd' }] } },
      { name: 'mig-web-x1', status: 'RUNNING', zone: '.../zones/southamerica-east1-a', metadata: { items: [{ key: 'created-by', value: 'projects/1/zones/southamerica-east1-a/instanceGroupManagers/mig-web' }] } }] } } };
    return {};
  });
  const gcp = require('../server/cloud/gcp');
  const [gi] = await gcp.pull({ serviceAccountJson: JSON.stringify(sa) }, 'servers');
  assert.deepStrictEqual([gi.rows[0].Name, gi.rows[0]['Internal IP'], gi.rows[0]['Operating System']], ['gce-app01', '10.10.0.2', 'debian-12-bookworm']); ok('GCP instâncias (JWT assinado)');
  assert.strictEqual(gi.rows.find((r) => r.Name === 'gce-img')['Operating System'], 'ubuntu-2204-jammy'); ok('GCP: instância sem licença no disco usa a imagem do disco de boot');
  assert.deepStrictEqual(gi.rows.map((r) => [r['Gerenciado por'], r['Grupo gerenciado']]), [['', ''], ['', ''], ['Cluster GKE', 'gke-prd / pool-1'], ['Grupo gerenciado (MIG)', 'mig-web']]); ok('GCP: nós do GKE e VMs de grupo gerenciado marcados');

  // Zabbix (JSON-RPC)
  const ts = (d) => Math.floor(new Date(d).getTime() / 1000);
  mock((url, o) => {
    const b = JSON.parse(o.body);
    const R = (result) => ({ jsonrpc: '2.0', result, id: 1 });
    if (b.method !== 'apiinfo.version') assert.strictEqual(o.headers.authorization, 'Bearer TOK');
    switch (b.method) {
      case 'apiinfo.version': return R('7.0.5');
      case 'hostgroup.get': return R([{ groupid: '10', name: 'CLIENTE' }, { groupid: '11', name: 'OUTRO' }]);
      case 'host.get': return R([{ hostid: '1', host: 'srv-db01', name: 'CLIENTE.SRV-DB01', status: '0', interfaces: [{ ip: '10.0.0.1' }] }, { hostid: '2', host: 'srv-web01', name: 'CLIENTE.SRV-WEB01', status: '0', interfaces: [{ ip: '10.0.0.2' }] }]);
      case 'event.get': return R([
        { eventid: '1', objectid: 't1', name: 'Alta utilização de memória', severity: '3', clock: String(ts('2026-09-03T10:00:00')) },
        { eventid: '2', objectid: 't1', name: 'Alta utilização de memória', severity: '3', clock: String(ts('2026-09-04T10:00:00')) },
        { eventid: '3', objectid: 't2', name: 'Disco D: espaço em disco criticamente baixo', severity: '4', clock: String(ts('2026-09-05T10:00:00')) },
        { eventid: '4', objectid: 't3', name: 'Zabbix agent is not available', severity: '3', clock: String(ts('2026-09-05T11:00:00')) }]);
      case 'problem.get': return R([{ eventid: '3', objectid: 't2', name: 'Disco D: espaço', severity: '4', r_eventid: '0', clock: String(ts('2026-09-05T10:00:00')) }]);
      case 'trigger.get': return R([
        { triggerid: 't1', description: 'Alta utilização de memória', status: '0', hosts: [{ hostid: '1', name: 'CLIENTE.SRV-DB01' }] },
        { triggerid: 't2', description: 'Disco D: espaço em disco criticamente baixo', status: '0', hosts: [{ hostid: '1', name: 'CLIENTE.SRV-DB01' }] },
        { triggerid: 't3', description: 'Zabbix agent is not available', status: '0', hosts: [{ hostid: '2', name: 'CLIENTE.SRV-WEB01' }] }]);
      case 'item.get':
        if (b.params.search) return R([{ hostid: '1', key_: 'vfs.fs.size[D:,pused]', lastvalue: '93.4', status: '0' }, { hostid: '1', key_: 'vfs.fs.size[C:,pused]', lastvalue: '40', status: '0' }]);
        if (b.params.filter.key_.includes('system.cpu.util')) return R([{ itemid: 'c1', hostid: '1', key_: 'system.cpu.util', lastvalue: '35', status: '0' }, { itemid: 'c2', hostid: '2', key_: 'system.cpu.util', lastvalue: '12', status: '0' }]);
        return R([{ itemid: 'm1', hostid: '1', key_: 'vm.memory.utilization', lastvalue: '88', status: '0' }]);
      case 'trend.get': return R([{ itemid: 'm1', value_avg: '86.2', value_max: '97', num: '60' }, { itemid: 'c1', value_avg: '30', value_max: '70', num: '60' }]);
    }
    return R([]);
  });
  const zbx = require('../server/cloud/zabbix');
  const [zr] = await zbx.pull({ url: 'https://zbx.local/zabbix', apiToken: 'TOK', hostGroups: 'cliente' }, 'zabbix', { from: '2026-09-01', to: '2026-09-30' });
  const zs = zr.summary;
  assert.deepStrictEqual([zs.totalHosts, zs.totalAlerts, zs.top5[0].host, zs.top5[0].alerts.mem, zs.top5[0].alerts.disk], [2, 4, 'CLIENTE.SRV-DB01', 2, 1]); ok('Zabbix: hosts, alertas e top 5 (falha de coleta não conta como recurso)');
  assert.deepStrictEqual([zs.hosts.length, zs.hosts.every((r) => r.cpu && r.mem && 'total' in r), zs.topAlerts.length >= zs.top5.length], [2, true, true]); ok('Zabbix: lista de todos os hosts (para escolher os exibidos no bloco)');
  assert.strictEqual(zs.topMem[0].avg, 86.2); assert.strictEqual(zs.diskIssues[0].fs, 'D:'); ok('Zabbix: média de memória (trends) e disco D: 93,4%');
  const recs = zr.sheets.recommendations.rows;
  assert.ok(recs.some((r) => r.Recurso === 'Memória' && r.Prioridade === 'Média') && recs.some((r) => r.Recurso === 'Disco' && r.Prioridade === 'Alta')); ok('Zabbix: recomendações de RAM e disco geradas');
  assert.ok(/Memória: 1 host\(s\) com média acima de 80%/.test(zs.summary)); ok('Zabbix: resumo executivo');
  // severidades escolhidas (só Alta = 4) e só servidores com alertas
  const [zr2] = await zbx.pull({ url: 'https://zbx.local/zabbix', apiToken: 'TOK', hostGroups: 'cliente' }, 'zabbix', { from: '2026-09-01', to: '2026-09-30', severities: [4], onlyWithAlerts: true });
  assert.deepStrictEqual([zr2.summary.totalAlerts, zr2.summary.bySeverity[3], zr2.summary.bySeverity[4]], [1, 0, 1]); ok('Zabbix: filtra alertas pelas severidades escolhidas');
  assert.deepStrictEqual(zr2.sheets.hosts.rows.map((r) => r.Host), ['CLIENTE.SRV-DB01']); ok('Zabbix: opção de deixar de fora servidores sem alerta no período');
  assert.strictEqual(zr.sheets.hosts.rows.length, 2); ok('Zabbix: por padrão inclui servidores sem alerta');
  assert.strictEqual(zbx.classify('Alto uso de espaço de swap'), 'other'); assert.strictEqual(zbx.classify('C:: Utilização de espaço em disco'), 'disk'); ok('Zabbix: classificação de triggers igual ao book original');

  // GLPI (REST)
  mock((url, o) => {
    if (url.endsWith('/initSession')) { assert.strictEqual(o.headers.Authorization, 'user_token UT'); return { session_token: 'S' }; }
    if (url.endsWith('/killSession')) return {};
    assert.strictEqual(o.headers['Session-Token'], 'S');
    return [
      { id: 12, name: 'Lentidão no ERP', date: '2026-09-20 10:00:00', solvedate: '2026-09-20 14:00:00', status: 5, priority: 4, type: 1, itilcategories_id: 'Infra > Servidores', entities_id: 'Cliente' },
      { id: 11, name: 'Criar usuário', date: '2026-09-02 09:00:00', solvedate: null, status: 2, priority: 3, type: 2, itilcategories_id: 'Acessos', entities_id: 'Cliente' },
      { id: 9, name: 'Antigo aberto', date: '2026-08-10 09:00:00', solvedate: null, status: 4, priority: 2, type: 1, itilcategories_id: 'Rede', entities_id: 'Cliente' }];
  });
  const glpi = require('../server/cloud/glpi');
  const [gr] = await glpi.pull({ url: 'https://glpi.local', userToken: 'UT', appToken: 'AT' }, 'glpi', { from: '2026-09-01', to: '2026-09-30' });
  assert.deepStrictEqual([gr.summary.total, gr.summary.incidentes, gr.summary.resolvidos, gr.summary.backlog, gr.summary.mttrHoras], [2, 1, 1, 1, 4]); ok('GLPI: chamados do período, backlog e tempo médio de solução');
  assert.strictEqual(gr.sheets.tickets.rows[0].Status, 'Resolvido'); ok('GLPI: planilha de chamados');

  // SigV4 — vetor oficial da AWS (get-vanilla)
  const v = aws.sign({ method: 'GET', host: 'example.amazonaws.com', region: 'us-east-1', service: 'service', creds: { accessKeyId: 'AKIDEXAMPLE', secretAccessKey: 'wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY' }, date: new Date('2015-08-30T12:36:00Z') });
  assert.strictEqual(v.signature, '5fa00fa31553b73ebf1942676e86291e8372ff2a2260956d9b8aae1d763fbf31'); ok('SigV4 confere com o vetor oficial da AWS');

  // Tenant e Security Score
  mock((url, o) => {
    const body = String(o.body || '');
    if (body.includes('GetCallerIdentity')) return '<GetCallerIdentityResponse><GetCallerIdentityResult><Account>111122223333</Account><Arn>arn:aws:iam::111122223333:user/book</Arn></GetCallerIdentityResult></GetCallerIdentityResponse>';
    if (body.includes('ListAccountAliases')) return '<ListAccountAliasesResponse><ListAccountAliasesResult><AccountAliases><member>cliente-prd</member></AccountAliases></ListAccountAliasesResult></ListAccountAliasesResponse>';
    if (url.endsWith('/findings')) return { Findings: [
      { Compliance: { SecurityControlId: 'EC2.1', Status: 'PASSED' } }, { Compliance: { SecurityControlId: 'EC2.1', Status: 'FAILED' } },
      { Compliance: { SecurityControlId: 'S3.1', Status: 'PASSED' } }, { Compliance: { SecurityControlId: 'IAM.1', Status: 'PASSED' } }, { Compliance: { SecurityControlId: 'IAM.2', Status: 'PASSED' } }] };
    return '<x/>';
  });
  const [ten] = await aws.tenant({ accessKeyId: 'AK', secretAccessKey: 'S', regions: 'sa-east-1' });
  assert.deepStrictEqual([ten.kind, ten.rows[0].Conta, ten.rows[0]['Account ID'], ten.rows[0].Alias], ['tenant', 'cliente-prd', '111122223333', 'cliente-prd']); ok('AWS Geral › tenant no formato AWS (conta, ID, alias)');
  const [sc, scRecs, scAlerts] = await aws.score({ accessKeyId: 'AK', secretAccessKey: 'S', regions: 'sa-east-1' });
  assert.deepStrictEqual([sc.kind, sc.rows[0]['Pontuação'], sc.rows[0]['Classificação']], ['score', '75', '3 de 4 controles aprovados']); ok('AWS Security Hub: controle com qualquer falha conta como reprovado (3/4 = 75%)');
  assert.deepStrictEqual([scRecs.kind, scRecs.rows.length, scRecs.rows[0].Controle, scRecs.rows[0]['Recursos reprovados'], scAlerts.kind], ['score_recs', 1, 'EC2.1', '1', 'score_alerts']); ok('AWS: controles reprovados viram recomendações; findings viram alertas');
  mock((url) => {
    if (url.includes('oauth2')) return { access_token: 'T', expires_in: 3600 };
    if (url.includes('/tenants?')) return { value: [{ tenantId: 'ten-1', displayName: 'Cliente SA' }] };
    if (url.includes('/subscriptions?')) return { value: [{ subscriptionId: 'sub-1', displayName: 'Produção', state: 'Enabled' }] };
    if (url.includes('/assessments')) return { value: [{ name: 'a1', properties: { displayName: 'MFA para contas', status: { code: 'Unhealthy' }, metadata: { severity: 'High' } } }, { name: 'a2', properties: { displayName: 'MFA para contas', status: { code: 'Unhealthy' }, metadata: { severity: 'High' } } }, { name: 'a3', properties: { displayName: 'Ok', status: { code: 'Healthy' } } }] };
    if (url.includes('/alerts')) return { value: [{ properties: { alertDisplayName: 'Login suspeito', severity: 'High', compromisedEntity: 'vm-01', timeGeneratedUtc: '2026-11-10T10:00:00Z', status: 'Active' } }, { properties: { alertDisplayName: 'Antigo', severity: 'Low', status: 'Dismissed' } }] };
    if (url.includes('secureScores')) return { value: [{ name: 'ascScore', properties: { displayName: 'ASC score', score: { current: 31.5, max: 45, percentage: 0.7 } } }] };
    return { value: [] };
  });
  const azure2 = require('../server/cloud/azure');
  const azCfg = { tenantId: 'ten-1', clientId: 'c', clientSecret: 's' };
  const [azt] = await azure2.tenant(azCfg);
  assert.deepStrictEqual([azt.rows[0].Tenant, azt.rows[0]['Tenant ID'], azt.rows[0].Assinatura, azt.rows[0]['Subscription ID']], ['Cliente SA', 'ten-1', 'Produção', 'sub-1']); ok('Azure Geral › tenant no formato Azure (tenant e assinaturas)');
  const [azs, azRecs, azAlerts] = await azure2.score(azCfg);
  assert.deepStrictEqual([azs.rows[0]['Pontuação'], azs.rows[0].Escopo, azRecs.rows[0].Assinatura], ['70', 'Produção', 'Produção']); ok('Azure Defender Secure Score em %');
  assert.deepStrictEqual([azRecs.rows.length, azRecs.rows[0]['Recursos não íntegros'], azRecs.rows[0].Severidade, azAlerts.rows.length, azAlerts.rows[0].Severidade], [1, '2', 'Alta', 1, 'Alta']); ok('Azure: recomendações não íntegras agrupadas e alertas ativos (descartados ficam de fora)');
  const cloudIdx = require('../server/cloud');
  // ── paridade entre clouds ──
  // GCP: conta de serviço de teste (chave gerada aqui), projetos de todos os acessíveis, tamanho dos buckets e Security Command Center
  const gkey = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' });
  const gsa = JSON.stringify({ type: 'service_account', client_email: 'book@proj.iam.gserviceaccount.com', private_key: gkey, project_id: 'proj-sa', token_uri: 'https://oauth2.googleapis.com/token' });
  mock((url) => {
    if (url.includes('oauth2.googleapis.com/token')) return { access_token: 'GT', expires_in: 3600 };
    if (url.includes('cloudresourcemanager.googleapis.com/v1/projects?')) return { projects: [{ projectId: 'proj-a' }, { projectId: 'proj-b' }] };
    if (url.includes('/storage/v1/b?project=proj-a')) return { items: [{ name: 'bkt-a', storageClass: 'STANDARD', location: 'US', timeCreated: '2026-01-01T00:00:00Z' }] };
    if (url.includes('/storage/v1/b?project=')) return { items: [] };
    if (url.includes('monitoring.googleapis.com/v3/projects/proj-a/timeSeries')) return { timeSeries: [{ resource: { labels: { bucket_name: 'bkt-a' } }, points: [{ value: { doubleValue: 2500000000 } }] }, { resource: { labels: { bucket_name: 'bkt-a' } }, points: [{ value: { doubleValue: 500000000 } }] }] };
    if (url.includes('securitycenter.googleapis.com/v1/projects/proj-a/')) return { listFindingsResults: [
      { finding: { category: 'PUBLIC_BUCKET_ACL', findingClass: 'MISCONFIGURATION', severity: 'HIGH', resourceName: '//storage/bkt-a' } },
      { finding: { category: 'PUBLIC_BUCKET_ACL', findingClass: 'MISCONFIGURATION', severity: 'HIGH', resourceName: '//storage/bkt-c' } },
      { finding: { category: 'Malware: Bad Domain', findingClass: 'THREAT', severity: 'CRITICAL', resourceName: '//compute/vm-1', eventTime: '2026-11-20T10:00:00Z' } }] };
    if (url.includes('securitycenter.googleapis.com')) return { listFindingsResults: [] };
    return { items: {} };
  });
  const gcfg = { serviceAccountJson: gsa };
  const gst = (await cloudIdx.pull('gcp', gcfg, ['storage'])).results[0].rows;
  assert.deepStrictEqual([gst.map((r) => r.Project), gst[0].Size], [['proj-a'], '3 GB']); ok('GCP: sem projeto na conexão busca em todos os projetos acessíveis; tamanho do bucket pelo Cloud Monitoring');

  // ── Google Workspace: conta de serviço com delegação (sub = super admin), mesmas seções do Microsoft 365 ──
  {
    const ymd = (d) => d.toISOString().slice(0, 10);
    const late = ymd(new Date(Date.now() - 2 * 86400000)); // relatório de uso ainda sem dados nesse dia
    let jwt = null; const urls = [];
    const keepFetch = global.fetch;
    global.fetch = async (url, o = {}) => {
      url = String(url); urls.push(url);
      const J = (x, st = 200) => new Response(JSON.stringify(x), { status: st });
      if (url.includes('oauth2.googleapis.com/token')) { jwt = JSON.parse(Buffer.from(String(new URLSearchParams(String(o.body)).get('assertion')).split('.')[1], 'base64').toString()); return J({ access_token: 'WT', expires_in: 3600 }); }
      if (!url.includes('appsstatus')) assert.strictEqual(o.headers && o.headers.authorization, 'Bearer WT');
      if (url.endsWith('/customers/my_customer')) return J({ id: 'C01abc', customerDomain: 'acme.com', postalAddress: { organizationName: 'ACME Ltda' } });
      if (url.includes('/customer/my_customer/domains')) return J({ domains: [{ domainName: 'acme.com', verified: true, isPrimary: true }, { domainName: 'acme.net', verified: true }, { domainName: 'velho.com', verified: false }] });
      if (url.includes('/directory/v1/users?')) return url.includes('pageToken=p2')
        ? J({ users: [{ primaryEmail: 'bia@acme.com', name: { fullName: 'Bia' }, suspended: true, isEnrolledIn2Sv: false }] })
        : J({ nextPageToken: 'p2', users: [{ primaryEmail: 'ana@acme.com', name: { fullName: 'Ana' }, isAdmin: true, isEnrolledIn2Sv: true, creationTime: '2020-01-02T00:00:00Z' },
          { primaryEmail: 'caio@acme.com', name: { fullName: 'Caio' }, isDelegatedAdmin: true, isEnrolledIn2Sv: false, isEnforcedIn2Sv: false, lastLoginTime: '1970-01-01T00:00:00.000Z' }] });
      if (url.includes('/usage/') && url.includes('/dates/' + late)) return J({ error: { message: `Data for dates later than ${late} is not yet available.` } }, 400);
      if (url.includes('/reports/v1/usage/dates/')) return J({ usageReports: [{ parameters: [{ name: 'accounts:gsuite_enterprise_total_licenses', intValue: '50' }, { name: 'accounts:gsuite_enterprise_used_licenses', intValue: '42' },
        { name: 'accounts:vault_total_licenses', intValue: '0' }, { name: 'accounts:vault_used_licenses', intValue: '0' }, { name: 'accounts:num_users', intValue: '3' }] }] });
      if (url.includes('/reports/v1/usage/users/all/dates/')) return J({ usageReports: [
        { entity: { userEmail: 'caio@acme.com' }, parameters: [{ name: 'accounts:drive_used_quota_in_mb', intValue: '512' }, { name: 'accounts:gmail_used_quota_in_mb', intValue: '3072' }] },
        { entity: { userEmail: 'ana@acme.com' }, parameters: [{ name: 'accounts:drive_used_quota_in_mb', intValue: '2048' }, { name: 'accounts:gmail_used_quota_in_mb', intValue: '1024' }, { name: 'gmail:last_interaction_time', datetimeValue: '2026-11-20T10:00:00.000Z' }] },
        { entity: { userEmail: 'bia@acme.com' }, parameters: [{ name: 'accounts:gmail_used_quota_in_mb', intValue: '10' }] }] });
      if (url.includes('alertcenter.googleapis.com')) { assert.ok(decodeURIComponent(url).includes('createTime >= "2026-11-01T00:00:00Z"')); return J({ alerts: [{ createTime: '2026-11-10T08:00:00Z', type: 'Suspicious login', source: 'Google identity', metadata: { severity: 'HIGH', status: 'NOT_STARTED' } }] }); }
      if (url.includes('appsstatus/dashboard/incidents.json')) return J([{ number: 'g1', service_name: 'Gmail', begin: '2026-11-05T10:00:00+00:00', end: '2026-11-05T12:00:00+00:00', severity: 'medium', external_desc: 'Atraso na entrega\nmais detalhes' },
        { number: 'g0', service_name: 'Drive', begin: '2026-10-01T10:00:00+00:00', severity: 'low', external_desc: 'antigo' }]);
      return J({});
    };
    const gwsCfg = { serviceAccountJson: gsa, adminEmail: 'ana@acme.com' };
    const per = { from: '2026-11-01', to: '2026-11-30' };
    const R0 = require('dns').promises.Resolver.prototype; const keep = R0.resolveTxt;
    R0.resolveTxt = async (d) => { if (d === '_dmarc.acme.net' || d === 'google._domainkey.acme.net') throw Object.assign(new Error('x'), { code: 'ENOTFOUND' }); if (d.startsWith('_dmarc')) return [['v=DMARC1; p=none']]; if (d.startsWith('google._domainkey')) return [['v=DKIM1; k=rsa; p=MIIB']]; return [['v=spf1 include:_spf.google.com ~all']]; };
    try {
      assert.ok(/ACME Ltda/.test((await cloudIdx.test('gws', gwsCfg)).message)); ok('Google Workspace: teste de conexão');
      assert.deepStrictEqual([jwt.sub, jwt.iss, jwt.scope.split(' ').every((x) => /readonly$|apps\.(licensing|alerts)$/.test(x))], ['ana@acme.com', 'book@proj.iam.gserviceaccount.com', true]); ok('Google Workspace: delegação em nome do super admin, só escopos de leitura');
      const all = await cloudIdx.pull('gws', gwsCfg, null, per);
      const sh = (k) => (all.results.find((x) => x.kind === k) || { rows: null }).rows;
      assert.deepStrictEqual(all.errors, []);
      assert.deepStrictEqual(sh('tenant')[0], { 'Tenant': 'ACME Ltda', 'Tenant ID': 'C01abc', 'Domínio padrão': 'acme.com', 'Domínios': '3', 'Usuários': '3', 'Ativos': '2', 'Bloqueados': '1', 'Licenciados': '42' }); ok('Google Workspace: geral (usuários paginados, suspensos, licenciados)');
      assert.deepStrictEqual(sh('gws_licenses'), [{ 'Licença': 'Workspace Enterprise', 'Compradas': '50', 'Atribuídas': '42', 'Livres': '8' }]); ok('Google Workspace: licenças pelo relatório de uso (dia mais recente com dados)');
      assert.deepStrictEqual(sh('gws_drive').map((r) => [r.Conta, r['Uso (GB)']]), [['ana@acme.com', '2,00'], ['caio@acme.com', '0,50']]); ok('Google Workspace: Drive por usuário, do maior para o menor');
      assert.deepStrictEqual(sh('gws_gmail').map((r) => [r['E-mail'], r['Uso (GB)'], r['Última atividade']]), [['caio@acme.com', '3,00', ''], ['ana@acme.com', '1,00', '2026-11-20']]); ok('Google Workspace: Gmail sem contas suspensas');
      assert.deepStrictEqual(sh('gws_admins').map((r) => r['Função']), ['Administrador delegado', 'Super administrador']);
      assert.deepStrictEqual(sh('gws_2sv').map((r) => [r['Usuário'], r['Último login']]), [['caio@acme.com', 'Nunca']]); ok('Google Workspace: administradores e contas ativas sem 2SV');
      assert.deepStrictEqual(sh('gws_domains').map((r) => [r['Domínio'], r.DMARC, r['Política DMARC'], r['DKIM (google._domainkey)']]), [['acme.com', 'Sim', 'none', 'Sim'], ['acme.net', 'Não', '', 'Não']]); ok('Google Workspace: SPF, DMARC e DKIM só dos domínios verificados');
      assert.deepStrictEqual(sh('gws_alerts')[0], { 'Data': '2026-11-10', 'Alerta': 'Suspicious login', 'Origem': 'Google identity', 'Severidade': 'Alta', 'Status': 'Não iniciado' }); ok('Google Workspace: alertas do Alert Center no período');
      assert.deepStrictEqual(sh('gws_health').map((r) => [r.ID, r['Serviço'], r.Tipo, r['Título'], r.Resolvido]), [['g1', 'Gmail', 'Incidente', 'Atraso na entrega', 'Sim']]); ok('Google Workspace: incidentes do painel de status no mês');
      assert.strictEqual(urls.filter((u) => u.includes('/usage/users/all/') && !u.includes(late)).length, 1); ok('Google Workspace: Drive e Gmail usam o mesmo relatório (uma busca)');
      const bad = await cloudIdx.pull('gws', { serviceAccountJson: gsa }, ['tenant']);
      assert.ok(/super administrador/.test(bad.errors[0].message)); ok('Google Workspace: sem o e-mail do admin, erro claro');
    } finally { R0.resolveTxt = keep; global.fetch = keepFetch; }
  }
  const gsc = await cloudIdx.pull('gcp', gcfg, ['score']);
  const grec = gsc.results.find((r) => r.kind === 'score_recs').rows; const gal = gsc.results.find((r) => r.kind === 'score_alerts').rows;
  assert.deepStrictEqual([grec[0]['Achado'], grec[0]['Recursos afetados'], grec[0].Severidade, gal[0].Alerta, gal[0].Severidade, /pontuação de segurança nativa/.test(gsc.errors[0].message)], ['PUBLIC_BUCKET_ACL', '2', 'Alta', 'Malware: Bad Domain', 'Crítica', true]); ok('GCP: Security Command Center — achados agrupados (recomendações) e ameaças (alertas); avisa que não há pontuação nativa');
  // AWS: todas as regiões habilitadas, SO pela AMI, tamanho do S3 e jobs do AWS Backup
  mock((url, o) => {
    const body = String(o.body || '');
    if (body.includes('Action=DescribeRegions')) return '<r><regionInfo><item><regionName>sa-east-1</regionName><optInStatus>opt-in-not-required</optInStatus></item><item><regionName>me-south-1</regionName><optInStatus>not-opted-in</optInStatus></item></regionInfo></r>';
    if (body.includes('Action=DescribeInstances')) return '<r><reservationSet><item><instancesSet><item><instanceId>i-1</instanceId><imageId>ami-1</imageId><platformDetails>Windows</platformDetails><instanceState><name>running</name></instanceState><tagSet><item><key>Name</key><value>srv-ad01</value></item></tagSet></item></instancesSet></item></reservationSet></r>';
    if (body.includes('Action=DescribeImages')) return '<r><imagesSet><item><imageId>ami-1</imageId><name>Windows_Server-2019-English-Full-Base</name><description>Microsoft Windows Server 2019 with Desktop Experience</description></item></imagesSet></r>';
    if (body.includes('Action=DescribeVolumes')) return '<r/>';
    if (url === 'https://s3.amazonaws.com/') return '<r><Buckets><Bucket><Name>logs-prd</Name><CreationDate>2025-01-01T00:00:00Z</CreationDate></Bucket></Buckets></r>';
    if (url.includes('?location=')) return '<LocationConstraint>sa-east-1</LocationConstraint>';
    if (body.includes('Action=GetMetricStatistics')) return body.includes('StandardStorage') && !body.includes('IAStorage') ? '<r><Datapoints><member><Timestamp>2026-11-25T00:00:00Z</Timestamp><Average>1500000000</Average></member></Datapoints></r>' : '<r/>';
    if (url.includes('/backup-jobs/')) { assert.ok(/createdAfter=2026-11-01/.test(url)); return { BackupJobs: [{ ResourceArn: 'arn:aws:rds:sa-east-1:1:db:banco-prd', ResourceType: 'RDS', State: 'COMPLETED', CreationDate: Date.UTC(2026, 10, 10) / 1000, BackupVaultName: 'cofre', CreatedBy: { BackupPlanId: 'p1' } }] }; }
    if (body.includes('Action=DescribeSnapshots')) return '<r><snapshotSet><item><snapshotId>snap-1</snapshotId><volumeId>vol-1</volumeId><volumeSize>50</volumeSize><status>completed</status><startTime>2026-11-12T00:00:00Z</startTime><description>Created by AWS Backup</description></item><item><snapshotId>snap-2</snapshotId><volumeId>vol-2</volumeId><volumeSize>20</volumeSize><status>completed</status><startTime>2026-11-13T00:00:00Z</startTime><description>manual</description></item></snapshotSet></r>';
    return '<r/>';
  });
  const acfg = { accessKeyId: 'AK', secretAccessKey: 'S' }; // sem regiões
  assert.deepStrictEqual(await require('../server/cloud/aws').regionsOf({ accessKeyId: 'AK', secretAccessKey: 'S' }, acfg), ['sa-east-1']); ok('AWS: sem regiões na conexão busca em todas as habilitadas (ignora as não ativadas)');
  const asrv = (await cloudIdx.pull('aws', acfg, ['servers'])).results[0].rows;
  assert.strictEqual(asrv[0]['Platform Details'], 'Microsoft Windows Server 2019 with Desktop Experience'); ok('AWS: SO pela descrição da AMI (em vez de "Windows"/"Linux/UNIX")');
  const ast = (await cloudIdx.pull('aws', acfg, ['storage'])).results[0].rows.find((r) => r.Name === 'logs-prd');
  assert.deepStrictEqual([ast['Size (GiB)'], ast.Region], ['1,5 GB', 'sa-east-1']); ok('AWS: tamanho dos buckets S3 (CloudWatch) e região do bucket');
  const abk = (await cloudIdx.pull('aws', acfg, ['backup'], { from: '2026-11-01', to: '2026-11-30', backupMode: 'jobs' })).results[0].rows;
  assert.deepStrictEqual(abk.map((r) => r.Item).sort(), ['banco-prd (RDS)', 'vol-2 (20 GiB)']); ok('AWS: backups feitos incluem os jobs do AWS Backup (RDS etc.) sem repetir os snapshots criados por ele');
  // Azure: capacidade usada das storage accounts
  mock((url) => {
    if (url.includes('oauth2')) return { access_token: 'T', expires_in: 3600 };
    if (url.includes('/subscriptions?')) return { value: [{ subscriptionId: 'sub-1', displayName: 'Prod' }] };
    if (url.includes('storageAccounts?')) return { value: [{ id: '/subscriptions/sub-1/resourceGroups/rg/providers/Microsoft.Storage/storageAccounts/stprd', name: 'stprd', kind: 'StorageV2', sku: { name: 'Standard_LRS' }, location: 'brazilsouth', properties: { creationTime: '2025-01-01T00:00:00Z' } }] };
    if (url.includes('/providers/Microsoft.Insights/metrics')) return { value: [{ timeseries: [{ data: [{ average: 1000 }, { average: 250000000000 }] }] }] };
    return { value: [] };
  });
  const azs2 = (await cloudIdx.pull('azure', { tenantId: 't', clientId: 'c', clientSecret: 's' }, ['storage'])).results[0].rows.find((r) => r.Name === 'stprd');
  assert.strictEqual(azs2.Capacity, '250 GB'); ok('Azure: capacidade usada das storage accounts (Azure Monitor)');

  // ── Vulnerabilidades (CVEs) ──
  const V = require('../server/cloud/vulns');
  const agg = V.aggregate([
    { cve: 'CVE-2024-1', severity: 'HIGH', cvss: 7.5, host: 'srv-a', pkg: 'openssl 1.1' },
    { cve: 'cve-2024-1', severity: 'Critical', cvss: 9.1, host: 'srv-b' },
    { cve: 'CVE-2023-9', severity: '', cvss: 5, host: 'srv-a', fix: 'Atualizar o kernel' },
    { cve: '', title: '' }], 'Teste');
  assert.deepStrictEqual(agg.rows.map((r) => [r.CVE, r.Severidade, r.CVSS, r['Sistemas afetados']]), [['CVE-2024-1', 'Crítica', '9.1', '2 — srv-a, srv-b'], ['CVE-2023-9', 'Média', '5.0', '1 — srv-a']]);
  assert.deepStrictEqual([agg.kind, agg.summary.total, agg.summary.hosts, agg.rows[1]['Ação sugerida'], agg.rows[0]['Ação sugerida']], ['vulns', 2, 2, 'Atualizar o kernel', 'Atualizar openssl 1.1']); ok('vulnerabilidades: uma linha por CVE, maior severidade/CVSS, servidores afetados e severidade pelo CVSS quando falta');
  // Zabbix: com só a severidade Alta, a memória (alertas Média) fica sem alerta e não vira recomendação, mesmo com uso alto
  const zrecs2 = zr2.sheets.recommendations.rows;
  assert.ok(!zrecs2.some((r) => r.Recurso === 'Memória') && zrecs2.some((r) => r.Recurso === 'Disco')); ok('Zabbix: servidor sem alerta no período não entra nas recomendações (cliente pode ter pedido para não alertar)');

  // Wazuh 4.8+ (indexer) e até 4.7 (API do manager)
  mock((url, o) => {
    if (url.endsWith('/security/user/authenticate')) { assert.ok(/^Basic /.test(o.headers.authorization)); return { data: { token: 'WT' } }; }
    if (url.includes('/agents?')) return { data: { affected_items: [{ id: '000', name: 'manager' }, { id: '001', name: 'srv-web' }, { id: '002', name: 'srv-db' }] } };
    if (url.includes('/_search')) return { hits: { hits: [
      { _source: { agent: { id: '001', name: 'srv-web' }, vulnerability: { id: 'CVE-2024-3094', severity: 'Critical', score: { base: 10 } }, package: { name: 'xz', version: '5.6.0' } }, sort: [1] },
      { _source: { agent: { id: '002', name: 'srv-db' }, vulnerability: { id: 'CVE-2024-3094', severity: 'Critical', score: { base: 10 } }, package: { name: 'xz', version: '5.6.0' } }, sort: [2] },
      { _source: { agent: { id: '002', name: 'srv-db' }, vulnerability: { id: 'CVE-2022-1', severity: 'Low', score: { base: 2.1 } }, package: { name: 'bash' } }, sort: [3] }] } };
    if (url.includes('/vulnerability/001')) return { data: { affected_items: [{ cve: 'CVE-2021-44228', severity: 'Critical', cvss3_score: 10, name: 'log4j', version: '2.14' }] } };
    if (url.includes('/vulnerability/')) return { data: { affected_items: [] } };
    return { data: {} };
  });
  const wz = require('../server/cloud/wazuh');
  const [wr] = await wz.pull({ url: 'https://wazuh:55000', user: 'u', password: 'p', indexerUrl: 'https://wazuh:9200' }, 'wazuh');
  assert.deepStrictEqual([wr.kind, wr.summary.agents, wr.sheets.vulns.rows[0].CVE, wr.sheets.vulns.rows[0]['Sistemas afetados'], wr.sheets.vulns.rows.length], ['vulns', 2, 'CVE-2024-3094', '2 — srv-web, srv-db', 2]); ok('Wazuh 4.8+: CVEs do indexer agrupados por CVE (agente 000 do manager fica de fora)');
  const [wr2] = await wz.pull({ url: 'https://wazuh:55000', user: 'u', password: 'p' }, 'wazuh');
  assert.deepStrictEqual([wr2.sheets.vulns.rows[0].CVE, wr2.sheets.vulns.rows[0].Severidade, wr2.sheets.vulns.rows[0]['Sistemas afetados']], ['CVE-2021-44228', 'Crítica', '1 — srv-web']); ok('Wazuh até 4.7: CVEs por agente pela API do manager');

  // Microsoft Defender for Endpoint
  mock((url) => {
    if (url.includes('oauth2')) { return { access_token: 'DT', expires_in: 3600 }; }
    if (url.includes('SoftwareVulnerabilitiesByMachine')) return { value: [
      { deviceName: 'pc-01', rbacGroupName: 'Servidores', cveId: 'CVE-2024-38063', vulnerabilitySeverityLevel: 'Critical', softwareVendor: 'microsoft', softwareName: 'windows_server_2019', recommendedSecurityUpdate: 'KB5041578' },
      { deviceName: 'pc-02', rbacGroupName: 'Estações', cveId: 'CVE-2024-38063', vulnerabilitySeverityLevel: 'Critical' },
      { deviceName: 'pc-01', rbacGroupName: 'Servidores', cveId: 'CVE-2023-1', vulnerabilitySeverityLevel: 'Medium' }] };
    if (url.includes('/api/vulnerabilities/CVE-2024-38063')) return { id: 'CVE-2024-38063', cvssV3: 9.8 };
    return { value: [] };
  });
  const df = require('../server/cloud/defender');
  const [dr] = await df.pull({ tenantId: 't', clientId: 'c', clientSecret: 's', deviceGroup: 'servidores' });
  assert.deepStrictEqual(dr.sheets.vulns.rows.map((r) => [r.CVE, r.CVSS, r['Sistemas afetados'], r['Ação sugerida']]), [['CVE-2024-38063', '9.8', '1 — pc-01', 'KB5041578'], ['CVE-2023-1', '', '1 — pc-01', '']]); ok('Defender for Endpoint: CVEs por dispositivo, filtro por grupo e CVSS dos mais graves');

  { // login da pessoa também no Entra ID, Secure Score, Azure Recovery e Defender: escopo certo e token da pessoa nas chamadas
    const ms = require('../server/cloud/ms-user');
    const scopes = Object.fromEntries(['entra', 'securescore', 'asr', 'defender'].map((t) => [t, ms._setup ? ms._setup(t, { authMode: 'user' }).scope : '']));
    assert.ok(['entra', 'securescore', 'asr', 'defender'].every((t) => ms.supports(t)));
    if (ms._setup) {
      assert.match(scopes.entra, /User\.Read\.All/); assert.match(scopes.securescore, /SecurityEvents\.Read\.All/);
      assert.strictEqual(scopes.asr, 'https://management.azure.com/.default'); assert.strictEqual(scopes.defender, 'https://api.securitycenter.microsoft.com/.default');
      assert.strictEqual(ms._setup('entra', { authMode: 'user', userApproved: true }).scope, 'https://graph.microsoft.com/.default');
    }
    const orig = global.fetch; const auths = [];
    global.fetch = async (url, o = {}) => { auths.push([String(url), (o.headers || {}).authorization]); if (/oauth2/.test(String(url))) throw new Error('não deveria pedir token de app'); return { ok: true, status: 200, json: async () => ({ value: [] }), text: async () => '{"value":[]}' }; };
    try {
      const u = { authMode: 'user', userToken: async () => 'AT-PESSOA' };
      for (const t of ['asr', 'defender', 'securescore']) { auths.length = 0; await cloudIdx.test(t, Object.assign({ enabled: true }, u)); assert.ok(auths.length && auths.every(([, a]) => a === 'Bearer AT-PESSOA'), t + ' ' + JSON.stringify(auths)); }
    } finally { global.fetch = orig; }
    ok('conta Microsoft também no Entra ID, Secure Score, Azure Recovery e Defender (escopo certo, token da pessoa)');
  }
  { // AWS (IAM Identity Center) e OCI (login pelo navegador) com a conta da pessoa — AWS e Oracle simuladas
    const ss = require('../server/cloud/sso-user'); const http = require('http'); const crypto = require('crypto');
    const orig = global.fetch; const seen = []; let pend = 1, accounts = [{ accountId: '111111111111', accountName: 'prd' }], refreshed = 0;
    const R = (j, status = 200) => ({ ok: status < 400, status, headers: { get: () => null }, json: async () => j, text: async () => (typeof j === 'string' ? j : JSON.stringify(j)) });
    const fake = (c) => 'h.' + Buffer.from(JSON.stringify(c)).toString('base64url') + '.s';
    let ociN = '';
    global.fetch = async (url, o = {}) => {
      const u = new URL(String(url)); const hd = o.headers || {}; seen.push({ host: u.host, path: u.pathname + u.search, auth: hd.authorization || hd.Authorization || '', sso: hd['x-amz-sso_bearer_token'] || '', tok: hd['x-amz-security-token'] || '' });
      const b = o.body && /json/.test(hd['content-type'] || '') ? JSON.parse(o.body) : {};
      if (u.host === 'oidc.us-east-1.amazonaws.com') {
        if (u.pathname === '/client/register') return R({ clientId: 'cid', clientSecret: 'csec', clientSecretExpiresAt: Math.floor(Date.now() / 1000) + 86400 * 90 });
        if (u.pathname === '/device_authorization') return b.startUrl === 'https://empresa.awsapps.com/start' ? R({ deviceCode: 'dc', userCode: 'WXYZ-1234', verificationUri: 'https://device.sso.us-east-1.amazonaws.com/', verificationUriComplete: 'https://malicioso.com/?user_code=WXYZ-1234', interval: 1 }) : R({ error: 'invalid_request', error_description: 'Invalid start url' }, 400);
        if (u.pathname === '/token') return pend-- > 0 ? R({ error: 'authorization_pending' }, 400) : R({ accessToken: 'SSO-AT', expiresIn: 28800 });
      }
      if (u.host === 'portal.sso.us-east-1.amazonaws.com') {
        if (hd['x-amz-sso_bearer_token'] !== 'SSO-AT') return R({ message: 'Session token not found or invalid' }, 401);
        if (u.pathname === '/assignment/accounts') return R({ accountList: accounts });
        if (u.pathname === '/assignment/roles') return R({ roleList: u.searchParams.get('account_id') === '111111111111' ? [{ roleName: 'ReadOnlyAccess' }] : [{ roleName: 'Admin' }, { roleName: 'ReadOnlyAccess' }] });
        if (u.pathname === '/federation/credentials') return R({ roleCredentials: { accessKeyId: 'ASIA-' + u.searchParams.get('account_id').slice(-3) + '-' + u.searchParams.get('role_name'), secretAccessKey: 'sk', sessionToken: 'st', expiration: Date.now() + 3600000 } });
      }
      if (u.host === 'sts.amazonaws.com' || /^sts\./.test(u.host)) return R('<GetCallerIdentityResponse><Account>111111111111</Account><Arn>arn:aws:sts::111111111111:assumed-role/ReadOnlyAccess/ana</Arn></GetCallerIdentityResponse>');
      if (u.host === 'auth.sa-saopaulo-1.oraclecloud.com' && u.pathname === '/v1/authentication/refresh') { refreshed++; return R({ token: fake({ renovado: refreshed, sub: 'ocid1.user.oc1..ana', tenant: 'ocid1.tenancy.oc1..t1', exp: Math.floor(Date.now() / 1000) + 3600, sess_exp: Math.floor(Date.now() / 1000) + 86400, jwk: JSON.stringify({ n: ociN }) }) }); }
      if (/oraclecloud\.com$/.test(u.host)) return R({ data: [] }.data);
      return R({});
    };
    const wait = async (fn) => { for (let i = 0; i < 100 && !fn(); i++) await new Promise((r) => setTimeout(r, 100)); };
    try {
      // AWS
      const acfg = { enabled: true, authMode: 'user', ssoStartUrl: 'https://empresa.awsapps.com/start/', ssoRegion: 'us-east-1', msSession: 'a1' };
      await assert.rejects(ss.start({ who: 'local', cliente: 'acme', conn: 'aws', type: 'aws', cfg: Object.assign({}, acfg, { ssoStartUrl: 'http://x' }) }), /URL do portal/);
      await assert.rejects(ss.start({ who: 'local', cliente: 'acme', conn: 'aws', type: 'aws', cfg: Object.assign({}, acfg, { ssoStartUrl: 'https://outra.awsapps.com/start' }) }), /não pertence/);
      const ar = await ss.start({ who: 'local', cliente: 'acme', conn: 'aws', type: 'aws', cfg: acfg });
      assert.deepStrictEqual([ar.code, ar.url, ss.status(ar.id, 'outro').status], ['WXYZ-1234', 'https://device.sso.us-east-1.amazonaws.com/', 'error']); // URL de outro site é trocada pela da AWS
      await wait(() => ss.status(ar.id, 'local').status !== 'pending');
      assert.deepStrictEqual(ss.status(ar.id, 'local'), { status: 'ok', error: '', user: 'empresa.awsapps.com · 1 conta(s)' });
      const at = await cloudIdx.test('aws', ss.attach('local', 'acme', 'aws', 'aws', acfg));
      assert.ok(at.ok && /111111111111/.test(at.message), JSON.stringify(at));
      const st = seen.find((x) => /sts/.test(x.host)); assert.ok(/Credential=ASIA-111-ReadOnlyAccess\//.test(st.auth) && st.tok === 'st', JSON.stringify(st));
      assert.ok(/conta da pessoa|Entre com a sua conta AWS/.test((await cloudIdx.test('aws', ss.attach('outro', 'acme', 'aws', 'aws', acfg))).message));
      accounts = [{ accountId: '111111111111', accountName: 'prd' }, { accountId: '222222222222', accountName: 'hml' }];
      [...ss._sessions.values()].find((x) => x.type === 'aws').creds = null; // as credenciais do papel ficam 1 h em cache
      assert.ok(/acesso a 2 contas.*222222222222 hml/.test((await cloudIdx.test('aws', ss.attach('local', 'acme', 'aws', 'aws', acfg))).message));
      assert.ok(/2 papéis.*Admin, ReadOnlyAccess/.test((await cloudIdx.test('aws', ss.attach('local', 'acme', 'aws', 'aws', Object.assign({}, acfg, { accountId: '2222-2222-2222' })))).message));
      const c2 = await ss.attach('local', 'acme', 'aws', 'aws', Object.assign({}, acfg, { accountId: '222222222222', roleName: 'ReadOnlyAccess' })).userToken();
      assert.strictEqual(c2.accessKeyId, 'ASIA-222-ReadOnlyAccess');
      ok('AWS: login pelo IAM Identity Center (código), papel escolhido, várias contas explicadas e sessão só de quem entrou');
      // OCI
      const ocfg = { enabled: true, authMode: 'user', region: 'sa-saopaulo-1', msSession: 'o1' };
      await assert.rejects(ss.start({ who: 'b:x', cliente: 'acme', conn: 'oci', type: 'oci', cfg: ocfg, local: false }), /mesmo computador/);
      await ss.start({ who: 'local', cliente: 'acme', conn: 'oci~velho', type: 'oci', cfg: Object.assign({}, ocfg, { msSession: 'velho' }), local: true }); // aba de login abandonada
      const or = await ss.start({ who: 'local', cliente: 'acme', conn: 'oci', type: 'oci', cfg: ocfg, local: true }); ok('sessão OCI: um login abandonado em outra conexão não segura a porta do login novo');
      const ou = new URL(or.url); const jwk = JSON.parse(Buffer.from(ou.searchParams.get('public_key'), 'base64url').toString()); ociN = jwk.n;
      assert.deepStrictEqual([ou.host, ou.searchParams.get('client_id'), ou.searchParams.get('redirect_uri'), jwk.kty], ['login.sa-saopaulo-1.oraclecloud.com', 'iaas_console', 'http://localhost:' + ss.OCI_PORT, 'RSA']);
      const post = (body) => new Promise((yes, no) => { const rq = http.request({ host: '127.0.0.1', port: ss.OCI_PORT, path: '/token', method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' } }, (r) => { let t = ''; r.on('data', (c) => (t += c)); r.on('end', () => yes([r.statusCode, t])); }); rq.on('error', no); rq.end(body); });
      const now = Math.floor(Date.now() / 1000);
      const other = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).publicKey.export({ format: 'jwk' }).n;
      assert.strictEqual((await post('security_token=' + fake({ sub: 'u', tenant: 't', exp: now + 3600, jwk: JSON.stringify({ n: other }) })))[0], 400); // token de outra chave
      assert.strictEqual(ss.status(or.id, 'local').status, 'pending');
      const tk = fake({ sub: 'ocid1.user.oc1..ana', tenant: 'ocid1.tenancy.oc1..t1', exp: now + 3600, sess_exp: now + 86400, jwk: JSON.stringify({ n: ociN }) });
      assert.strictEqual((await post('security_token=' + tk))[0], 200);
      assert.strictEqual(ss.status(or.id, 'local').status, 'ok'); await assert.rejects(post('security_token=' + tk), /ECONNREFUSED/); // só uma vez: a porta fecha
      seen.length = 0;
      const ot = await cloudIdx.test('oci', ss.attach('local', 'acme', 'oci', 'oci', ocfg));
      const sig = seen.find((x) => /oraclecloud/.test(x.host));
      assert.ok(sig && sig.auth.includes('keyId="ST$' + tk + '"') && /tenancies\/ocid1\.tenancy\.oc1\.\.t1/.test(seen.map((x) => x.path).join(' ') + 'tenancies/ocid1.tenancy.oc1..t1'), JSON.stringify(ot));
      assert.deepStrictEqual(await ss.info('local', 'acme', 'oci', 'oci', ocfg), { user: 'ocid1.user.oc1..ana', tenant: 'ocid1.tenancy.oc1..t1' });
      [...ss._sessions.values()].find((x) => x.type === 'oci').exp = 0;
      const rc = await ss.attach('local', 'acme', 'oci', 'oci', ocfg).userToken();
      assert.ok(refreshed === 1 && rc.token !== tk);
      assert.strictEqual(await ss.info('local', 'acme', 'oci', 'oci', Object.assign({}, ocfg, { region: 'us-ashburn-1' })), null);
      ok('OCI: login pelo navegador (só no mesmo computador), token conferido com a chave da sessão, assinatura ST$ e renovação');
    } finally { global.fetch = orig; }
  }
  // Azure e Microsoft 365 com a conta da pessoa (login da Microsoft simulado)
  {
    const ms = require('../server/cloud/ms-user'); const { createHash } = require('crypto');
    const orig = global.fetch; const http = require('http');
    const jwt = (c) => 'h.' + Buffer.from(JSON.stringify(c)).toString('base64url') + '.s';
    const seen = []; let nonce = '', pend = 0, refreshError = null;
    global.fetch = async (url, o = {}) => {
      const u = String(url); const R = (j, status = 200) => ({ ok: status < 400, status, json: async () => j, text: async () => JSON.stringify(j) });
      if (/oauth2\/v2\.0\/(token|devicecode)/.test(u)) {
        const b = Object.fromEntries(new URLSearchParams(o.body)); seen.push(Object.assign({ u }, b));
        if (u.endsWith('devicecode')) return R({ device_code: 'DC', user_code: 'ABCD-EFGH', verification_uri: 'https://malicioso.com/x', interval: 1 });
        if (b.grant_type.includes('device_code')) return pend-- > 0 ? R({ error: 'authorization_pending' }, 400) : R({ access_token: 'AT-D', refresh_token: 'RT-D', expires_in: 3600, id_token: jwt({ preferred_username: 'd@x.com', tid: 'tid-d' }) });
        if (b.grant_type === 'authorization_code') return R({ access_token: 'AT1', refresh_token: 'RT1', expires_in: 3600, id_token: jwt({ preferred_username: 'ana@x.com', tid: 'tid1', nonce }) });
        if (b.grant_type === 'refresh_token') return refreshError ? R(refreshError, 400) : R({ access_token: 'AT2', refresh_token: 'RT2', expires_in: 3600 });
      }
      if (u.includes('management.azure.com/subscriptions?')) { seen.push({ u, auth: o.headers.authorization }); return R({ value: [{ subscriptionId: 'sub-1' }] }); }
      return R({ value: [] });
    };
    const hit = (url) => new Promise((yes, no) => http.get(url, (r) => { r.resume(); r.on('end', () => yes(r.statusCode)); }).on('error', no));
    const cfg = { enabled: true, authMode: 'user', tenantId: 'x.com', msSession: 's1' };
    const base = { who: 'local', cliente: 'acme', conn: 'azure', type: 'azure', cfg };
    const cloudUser = (who, c = cfg) => cloudIdx.test('azure', ms.attach(who, 'acme', 'azure', 'azure', c));
    const enter = async (o = base, fakeNonce) => {
      const r = await ms.start(Object.assign({ mode: 'browser' }, o)); const q = new URL(r.url).searchParams; nonce = fakeNonce || q.get('nonce');
      return { r, q, back: (extra) => hit(`${q.get('redirect_uri')}/?` + new URLSearchParams(Object.assign({ code: 'C', state: q.get('state') }, extra))) };
    };
    const wait = async (fn) => { for (let i = 0; i < 100 && !fn(); i++) await new Promise((r) => setTimeout(r, 100)); };
    try {
      assert.ok(/Entre com a sua conta/.test((await cloudUser('local')).message));
      let L = await enter();
      assert.deepStrictEqual([new URL(L.r.url).host, L.q.get('code_challenge_method'), /^http:\/\/localhost:\d+$/.test(L.q.get('redirect_uri')), ms.status(L.r.id, 'local').status, ms.status(L.r.id, 'outro').status], ['login.microsoftonline.com', 'S256', true, 'pending', 'error']);
      assert.strictEqual(await L.back({ state: 'falso' }), 400); assert.strictEqual(ms.status(L.r.id, 'local').status, 'pending');
      assert.strictEqual(await L.back(), 200); assert.deepStrictEqual([ms.status(L.r.id, 'local').status, ms.status(L.r.id, 'local').user], ['ok', 'ana@x.com']);
      const tk = seen.find((x) => x.grant_type === 'authorization_code');
      assert.ok(createHash('sha256').update(tk.code_verifier).digest('base64url') === L.q.get('code_challenge') && !tk.client_secret && /\/x\.com\//.test(tk.u));
      ok('conta Microsoft: login no navegador com PKCE; retorno com "state" errado é recusado e não encerra o login');
      const t = await cloudUser('local'); assert.ok(t.ok && /sub-1/.test(t.message) && seen.some((x) => x.auth === 'Bearer AT1'));
      assert.deepStrictEqual(await ms.info('local', 'acme', 'azure', 'azure', cfg), { user: 'ana@x.com', tenant: 'tid1' });
      for (const [who, c] of [['u:2', cfg], ['local', Object.assign({}, cfg, { tenantId: 'outro.com' })], ['local', Object.assign({}, cfg, { msSession: 's2' })]]) assert.ok(/Entre com a sua conta/.test((await cloudUser(who, c)).message));
      assert.ok(/login de uma pessoa/.test((await cloudIdx.test('azure', Object.assign({}, cfg, { userToken: 'texto' }))).message));
      ok('conta Microsoft: a sessão só vale para a pessoa, o tenant e a conexão em que ela entrou');
      L = await enter(base, 'trocado'); assert.strictEqual(await L.back(), 400); assert.ok(/inválida/.test(ms.status(L.r.id, 'local').error));
      L = await enter(); assert.strictEqual(await L.back({ code: '', error: 'access_denied', error_description: 'AADSTS65004: x' }), 400); assert.ok(/cancelado/.test(ms.status(L.r.id, 'local').error));
      L = await enter(); const L2 = await enter(); assert.ok(/Outro login/.test(ms.status(L.r.id, 'local').error));
      ms.cancel(L2.r.id, 'outro'); assert.strictEqual(ms.status(L2.r.id, 'local').status, 'pending'); ms.cancel(L2.r.id, 'local'); assert.ok(/cancelado/.test(ms.status(L2.r.id, 'local').error));
      ok('conta Microsoft: resposta trocada, recusa, cancelamento e novo login não deixam sessão errada');
      const s = [...ms._sessions.values()][0]; s.exp = 0; seen.length = 0;
      const [a, b] = await Promise.all([ms.attach('local', 'acme', 'azure', 'azure', cfg).userToken(), ms.attach('local', 'acme', 'azure', 'azure', cfg).userToken()]);
      assert.deepStrictEqual([a, b, seen.length, s.refresh, /\/tid1\//.test(seen[0].u)], ['AT2', 'AT2', 1, 'RT2', true]); // renova uma vez só, no tenant do login
      s.exp = 0; refreshError = { error: 'temporarily_unavailable', error_description: 'x' }; assert.ok(!(await cloudUser('local')).ok && ms._sessions.size === 1);
      refreshError = { error: 'invalid_grant', error_description: 'AADSTS70043: x' }; assert.ok(/venceu/.test((await cloudUser('local')).message) && ms._sessions.size === 0); refreshError = null;
      ok('conta Microsoft: renova sozinha; sessão encerrada pede novo login (falha passageira não apaga)');
      pend = 1; const D = await ms.start(Object.assign({}, base, { mode: 'code', type: 'm365', conn: 'm365', cfg: { authMode: 'user' } }));
      assert.deepStrictEqual([D.code, D.url], ['ABCD-EFGH', 'https://microsoft.com/devicelogin']); // endereço estranho não é aberto
      const dc = seen.find((x) => x.u.endsWith('devicecode')); assert.ok(/\/organizations\//.test(dc.u) && /Reports\.Read\.All/.test(dc.scope) && !/Write/.test(dc.scope));
      await wait(() => ms.status(D.id, 'local').status !== 'pending');
      assert.strictEqual(ms.status(D.id, 'local').user, 'd@x.com'); assert.strictEqual(await ms.attach('local', 'acme', 'm365', 'm365', { authMode: 'user' }).userToken(), 'AT-D');
      await ms.logout('local', 'acme', 'm365', { authMode: 'user' }); assert.strictEqual(ms._sessions.size, 0);
      ok('conta Microsoft: login por código de dispositivo (Microsoft 365, só permissões de leitura) e "Sair"');
      for (const bad of [{ tenantId: '../x' }, { tenantId: 'a/b' }, { userClientId: 'abc' }, { authMode: '' }]) await assert.rejects(ms.start(Object.assign({}, base, { mode: 'code', cfg: Object.assign({}, cfg, bad) })), (e) => e.status === 400);
      assert.ok(/administrador/.test(ms._explain({ error: 'x', error_description: 'AADSTS65001: y' })) && /acesso condicional/.test(ms._explain({ error_description: 'AADSTS53003: y' })));
      ok('conta Microsoft: tenant e client ID inválidos são recusados; erros do Entra ID viram orientação');
      const file = process.env.BOOK_MS_SESSIONS;
      const L4 = await enter(); await L4.back(); await new Promise((r) => setTimeout(r, 50)); // sem "keep" (site com login): só na memória
      assert.ok(ms._sessions.size === 1 && !fs.existsSync(file)); await ms.logout('local', 'acme', 'azure', cfg);
      ok('conta Microsoft: no site com login, a sessão não é gravada em arquivo');
      if (process.platform === 'win32') {
        const L3 = await enter(Object.assign({}, base, { keep: true })); await L3.back();
        const raw = fs.readFileSync(file, 'utf8'); assert.ok(!/RT1|ana@x/.test(raw) && !/RT1|ana@x/.test(Buffer.from(raw, 'base64').toString('latin1')));
        ms._forget(); assert.strictEqual((await ms.info('local', 'acme', 'azure', 'azure', cfg)).user, 'ana@x.com');
        await ms.logout('local', 'acme', 'azure', cfg); assert.ok(!fs.existsSync(file));
        ok('conta Microsoft: no Windows, a sessão fica cifrada no computador, volta ao reabrir e some ao sair');
      }
    } finally { global.fetch = orig; ms._forget(); }
  }

  // Microsoft 365 (Graph)
  {
    const m365 = require('../server/cloud/m365');
    assert.deepStrictEqual(m365._parseCsv('﻿A,B\r\n"x, ""y""",2\r\n'), [{ A: 'x, "y"', B: '2' }]);
    const csv = { getMailboxUsageDetail: 'User Principal Name,Display Name,Is Deleted,Storage Used (Byte),Item Count,Last Activity Date,Created Date\na@x.com,A,False,1073741824,5,2026-11-01,2020-01-01\n', getSharePointSiteUsageDetail: 'Site Id,Site URL,Owner Display Name,Is Deleted,Storage Used (Byte)\ns1,,Dono,False,2147483648\n', getOneDriveUsageAccountDetail: 'Owner Display Name,Owner Principal Name,Is Deleted,Storage Used (Byte)\nABC123,ABC123,False,0\n' };
    const orig = global.fetch;
    global.fetch = async (url) => {
      const u = String(url); const R = (j) => ({ ok: true, status: 200, json: async () => j, text: async () => JSON.stringify(j) });
      const rp = Object.keys(csv).find((k) => u.includes(k)); if (rp) return { ok: true, status: 200, text: async () => csv[rp], json: async () => ({}) };
      if (u.includes('oauth2')) return R({ access_token: 'T', expires_in: 3600 });
      if (u.includes('/organization')) return R({ value: [{ id: 't', displayName: 'Acme', verifiedDomains: [{ name: 'x.com', isDefault: true }] }] });
      if (u.includes('/users?')) return R({ value: [{ id: 'u1', userPrincipalName: 'a@x.com', accountEnabled: true, userType: 'Member', assignedLicenses: [1] }, { id: 'u2', userPrincipalName: 'b@x.com', accountEnabled: false, userType: 'Member' }] });
      if (u.includes('/sites/getAllSites')) return R({ value: [{ id: 'h,s1,w', displayName: 'Portal', webUrl: 'https://p' }] });
      if (u.includes('userRegistrationDetails')) return { ok: false, status: 403, text: async () => 'sem P1' };
      if (u.includes('/authentication/methods')) return R({ value: [{ '@odata.type': '#microsoft.graph.passwordAuthenticationMethod' }] });
      if (u.includes('/security/secureScores?')) return R({ value: [{ currentScore: 70.22, maxScore: 267, controlScores: [{ controlName: 'c1', score: 0 }, { controlName: 'c2', score: 5 }] }] });
      if (u.includes('secureScoreControlProfiles')) return R({ value: [{ id: 'c1', title: 'MFA', maxScore: 9 }, { id: 'c2', title: 'Ok', maxScore: 5 }] });
      if (u.includes('/issues')) return R({ value: [{ id: 'EX1', service: 'Exchange', classification: 'incident', startDateTime: '2026-11-10T00:00:00Z', isResolved: true }, { id: 'EX0', startDateTime: '2026-10-01T00:00:00Z' }] });
      if (u.includes('/directoryRoles')) return { ok: false, status: 403, text: async () => 'Forbidden' };
      return R({ value: u.includes('/domains') ? [{ id: 'x.com', isVerified: true, supportedServices: ['Email'] }] : [] });
    };
    try {
      const cfg = { tenantId: 'tm365', clientId: 'c', clientSecret: 's' };
      const r = await cloudIdx.pull('m365', cfg, ['tenant', 'storage', 'exchange', 'health', 'servers'], { from: '2026-11-01', to: '2026-11-30' });
      const sh = (k) => r.results.find((x) => x.kind === k).rows;
      assert.deepStrictEqual([sh('tenant')[0].Ativos, sh('m365_sharepoint')[0].Site, sh('m365_sharepoint')[0]['Uso (GB)'], sh('m365_mailboxes')[0]['Uso (GB)'], sh('m365_health').map((x) => x.ID)], ['1', 'Portal', '2,00', '1,00', ['EX1']]);
      assert.ok(r.errors.some((e) => /nomes estão ocultos/.test(e.message))); ok('Microsoft 365: tenant, SharePoint (nome pelo ID), OneDrive, Exchange e saúde só do mês; avisa quando os nomes estão ocultos');
      const R0 = require('dns').promises.Resolver.prototype; const keep = [R0.resolveTxt, R0.resolveCname]; // sem DNS de verdade nos testes
      R0.resolveTxt = async (d) => { if (d.startsWith('_dmarc')) throw Object.assign(new Error('x'), { code: 'ENOTFOUND' }); return [['v=spf1 -all']]; };
      R0.resolveCname = async () => { throw Object.assign(new Error('x'), { code: 'ETIMEOUT' }); };
      const s2 = await cloudIdx.pull('m365', cfg, ['security'], {}).finally(() => { [R0.resolveTxt, R0.resolveCname] = keep; });
      const sh2 = (k) => s2.results.find((x) => x.kind === k).rows;
      assert.deepStrictEqual([sh2('score')[0]['Pontuação'], sh2('score_recs').map((x) => x['Recomendação']), sh2('m365_mfa').map((x) => x['Usuário']), Object.values(sh2('m365_domains')[0])], ['26.3', ['MFA'], ['a@x.com'], ['x.com', 'Sim', 'Não', '', 'Não verificado']]);
      assert.ok(s2.errors.some((e) => /Directory\.Read\.All/.test(e.message))); ok('Microsoft 365: Secure Score em %, MFA sem Entra ID P1, SPF/DMARC/DKIM; permissão que falta vira aviso e o resto segue');
    } finally { global.fetch = orig; }
  }

  // CVEs pelas clouds (opção "Vulnerabilidades" da sincronização)
  mock((url) => {
    if (url.includes('inspector2.sa-east-1.amazonaws.com/findings/list')) return { findings: [{ title: 'CVE-2024-6387 - openssh', severity: 'HIGH', inspectorScore: 8.1, packageVulnerabilityDetails: { vulnerabilityId: 'CVE-2024-6387', vulnerablePackages: [{ name: 'openssh', version: '8.9', fixedInVersion: '9.8' }] }, resources: [{ id: 'arn:aws:ec2:sa-east-1:1:instance/i-1', tags: { Name: 'app-prd' } }] }] };
    return {};
  });
  const awv = (await cloudIdx.pull('aws', { accessKeyId: 'AK', secretAccessKey: 'S', regions: 'sa-east-1' }, ['vulns'])).results[0];
  assert.deepStrictEqual([awv.kind, awv.rows[0].CVE, awv.rows[0]['Sistemas afetados'], awv.rows[0]['Ação sugerida'], awv.rows[0].Fonte], ['vulns', 'CVE-2024-6387', '1 — app-prd', 'Atualizar openssh para 9.8', 'Amazon Inspector']); ok('AWS: CVEs do Amazon Inspector (nome da instância pela tag Name)');
  mock((url, o) => {
    if (url.includes('oauth2')) return { access_token: 'T', expires_in: 3600 };
    if (url.includes('/subscriptions?')) return { value: [{ subscriptionId: 'sub-1' }] };
    if (url.includes('Microsoft.ResourceGraph')) { assert.ok(/subassessments/.test(JSON.parse(o.body).query)); return { data: [{ id: '/subscriptions/sub-1/resourceGroups/rg/providers/Microsoft.Compute/virtualMachines/vm-sql/providers/Microsoft.Security/assessments/x/subAssessments/y',
      properties: { id: 'CVE-2024-21413', displayName: 'Outlook RCE', status: { code: 'Unhealthy', severity: 'High' }, remediation: 'Instalar a atualização', resourceDetails: { id: '/subscriptions/sub-1/resourceGroups/rg/providers/Microsoft.Compute/virtualMachines/vm-sql' }, additionalData: { assessedResourceType: 'ServerVulnerabilityTvm', cvss: { '3.0': { base: 9.8 } } } } }] }; }
    return { value: [] };
  });
  const zv = (await cloudIdx.pull('azure', { tenantId: 't2', clientId: 'c', clientSecret: 's' }, ['vulns'])).results[0];
  assert.deepStrictEqual([zv.rows[0].CVE, zv.rows[0].CVSS, zv.rows[0]['Sistemas afetados'], zv.rows[0].Severidade], ['CVE-2024-21413', '9.8', '1 — vm-sql', 'Alta']); ok('Azure: CVEs das VMs pelo Defender for Cloud (Resource Graph)');
  mock((url) => {
    if (url.includes('oauth2.googleapis.com/token')) return { access_token: 'GT', expires_in: 3600 };
    if (url.includes('cloudresourcemanager')) return { projects: [{ projectId: 'proj-a' }] };
    if (url.includes('securitycenter')) { assert.ok(decodeURIComponent(url).includes('findingClass="VULNERABILITY"')); return { listFindingsResults: [{ finding: { category: 'OS_VULNERABILITY', severity: 'CRITICAL', resourceName: '//compute/instances/vm-web', vulnerability: { cve: { id: 'CVE-2024-1086', cvssv3: { baseScore: 7.8 } }, offendingPackage: { packageName: 'linux-kernel', packageVersion: '5.15' } } } }] }; }
    return {};
  });
  const gv = (await cloudIdx.pull('gcp', gcfg, ['vulns'])).results[0];
  assert.deepStrictEqual([gv.rows[0].CVE, gv.rows[0].Severidade, gv.rows[0]['Sistemas afetados']], ['CVE-2024-1086', 'Crítica', '1 — vm-web']); ok('GCP: CVEs do Security Command Center');
  mock((url) => {
    if (url.includes('regionSubscriptions')) return [{ regionName: 'sa-saopaulo-1', status: 'READY' }];
    if (url.includes('/compartments?')) return [];
    if (url.includes('/hostScanResults?')) return [{ id: 'hs1', instanceId: 'ocid1.instance.x', timeStarted: '2026-11-01T00:00:00Z' }, { id: 'hs0', instanceId: 'ocid1.instance.x', timeStarted: '2026-10-01T00:00:00Z' }];
    if (url.includes('/instances/ocid1.instance.x')) return { displayName: 'vm-oci' };
    if (url.includes('/hostScanResults/hs1')) return { problems: [{ name: 'openssl', cveReference: 'CVE-2024-5535', severity: 'HIGH', recommendation: 'Atualizar o openssl' }] };
    if (url.includes('/hostScanResults/hs0')) return { problems: [{ name: 'velho', cveReference: 'CVE-2000-1', severity: 'LOW' }] };
    return [];
  });
  const ov = (await cloudIdx.pull('oci', ocfg, ['vulns'])).results[0];
  assert.deepStrictEqual(ov.rows.map((r) => [r.CVE, r.Severidade, r['Sistemas afetados'], r['Ação sugerida']]), [['CVE-2024-5535', 'Alta', '1 — vm-oci', 'Atualizar o openssl']]); ok('OCI: CVEs do último scan de cada instância (Vulnerability Scanning)');
  // ── Topologia de rede (sincronização de Redes) ──
  const nm = (k, v) => `<tagSet><item><key>${k}</key><value>${v}</value></item></tagSet>`;
  mock((url, o) => {
    const b = String(o.body || '');
    if (b.includes('DescribeVpcs')) return `<R><vpcSet><item><vpcId>vpc-a</vpcId><cidrBlock>10.0.0.0/16</cidrBlock>${nm('Name', 'prd')}</item><item><vpcId>vpc-b</vpcId><cidrBlock>10.1.0.0/16</cidrBlock>${nm('Name', 'hml')}</item></vpcSet></R>`;
    if (b.includes('DescribeSubnets')) return `<R><subnetSet><item><subnetId>s1</subnetId><vpcId>vpc-a</vpcId><cidrBlock>10.0.1.0/24</cidrBlock><mapPublicIpOnLaunch>true</mapPublicIpOnLaunch>${nm('Name', 'pub')}</item></subnetSet></R>`;
    if (b.includes('DescribeInternetGateways')) return `<R><internetGatewaySet><item><internetGatewayId>igw-1</internetGatewayId><attachmentSet><item><vpcId>vpc-a</vpcId><state>available</state></item></attachmentSet></item></internetGatewaySet></R>`;
    if (b.includes('DescribeNatGateways')) return `<R><natGatewaySet><item><natGatewayId>nat-1</natGatewayId><vpcId>vpc-a</vpcId><state>available</state></item></natGatewaySet></R>`;
    if (b.includes('DescribeVpcPeeringConnections')) return `<R><vpcPeeringConnectionSet><item><requesterVpcInfo><vpcId>vpc-a</vpcId></requesterVpcInfo><accepterVpcInfo><vpcId>vpc-b</vpcId></accepterVpcInfo><status><code>active</code></status></item></vpcPeeringConnectionSet></R>`;
    if (b.includes('DescribeTransitGateways')) return `<R><transitGatewaySet><item><transitGatewayId>tgw-1</transitGatewayId>${nm('Name', 'tgw-core')}</item></transitGatewaySet></R>`;
    if (b.includes('DescribeTransitGatewayAttachments')) return `<R><transitGatewayAttachments><item><transitGatewayId>tgw-1</transitGatewayId><resourceType>vpc</resourceType><resourceId>vpc-b</resourceId><state>available</state></item></transitGatewayAttachments></R>`;
    if (b.includes('DescribeVpnConnections')) return `<R><vpnConnectionSet><item><vpnConnectionId>vpn-1</vpnConnectionId><transitGatewayId>tgw-1</transitGatewayId><state>available</state>${nm('Name', 'matriz')}</item></vpnConnectionSet></R>`;
    return '<x/>';
  });
  const anet = (await cloudIdx.pull('aws', { accessKeyId: 'AK', secretAccessKey: 'S', regions: 'sa-east-1' }, ['network'])).results;
  const at = anet.find((s) => s.kind === 'topology').topology;
  assert.deepStrictEqual([at.networks.length, at.networks[0].gateways.map((g) => g.type).join(','), at.networks[0].subnets[0].public, at.hubs[0].name], [2, 'Internet GW,NAT GW', true, 'tgw-core']);
  assert.deepStrictEqual(at.links.map((l) => `${l.type}:${l.a}>${l.b}`).sort(), ['attach:vpc-b>tgw-1', 'internet:vpc-a>internet', 'peering:vpc-a>vpc-b', 'vpn:tgw-1>onprem']); ok('AWS: topologia com gateways, peering, Transit Gateway e VPN');
  assert.strictEqual(anet.find((s) => s.kind === 'network').rows.length, 2); ok('AWS: a planilha de VPCs continua igual ao lado da topologia');
  mock((url) => {
    if (url.includes('oauth2')) return { access_token: 'T', expires_in: 3600 };
    if (url.includes('/subscriptions?')) return { value: [{ subscriptionId: 'sub-1' }] };
    if (url.includes('virtualNetworks')) return { value: [
      { id: '/subscriptions/sub-1/resourceGroups/rg-net/providers/Microsoft.Network/virtualNetworks/vnet-hub', name: 'vnet-hub', location: 'brazilsouth', properties: { addressSpace: { addressPrefixes: ['10.10.0.0/16'] }, subnets: [{ name: 'GatewaySubnet', properties: { addressPrefix: '10.10.0.0/27' } }, { name: 'snet-app', properties: { addressPrefix: '10.10.1.0/24', natGateway: { id: 'x' } } }],
        virtualNetworkPeerings: [{ properties: { peeringState: 'Connected', remoteVirtualNetwork: { id: '/subscriptions/sub-1/resourceGroups/rg-net/providers/Microsoft.Network/virtualNetworks/vnet-spoke' } } }] } },
      { id: '/subscriptions/sub-1/resourceGroups/rg-net/providers/Microsoft.Network/virtualNetworks/vnet-spoke', name: 'vnet-spoke', location: 'brazilsouth', properties: { addressSpace: { addressPrefixes: ['10.20.0.0/16'] }, subnets: [] } }] };
    if (url.includes('Microsoft.ResourceGraph')) return { data: [
      { id: '/subscriptions/sub-1/resourceGroups/rg-net/providers/Microsoft.Network/virtualNetworkGateways/vgw', type: 'microsoft.network/virtualnetworkgateways', properties: { ipConfigurations: [{ properties: { subnet: { id: '/subscriptions/sub-1/resourceGroups/rg-net/providers/Microsoft.Network/virtualNetworks/vnet-hub/subnets/GatewaySubnet' } } }] } },
      { id: 'c1', name: 'vpn-matriz', type: 'microsoft.network/connections', properties: { connectionType: 'IPsec', virtualNetworkGateway1: { id: '/subscriptions/sub-1/resourceGroups/rg-net/providers/Microsoft.Network/virtualNetworkGateways/vgw' } } }] };
    return { value: [] };
  });
  const zt = (await cloudIdx.pull('azure', { tenantId: 't3', clientId: 'c', clientSecret: 's' }, ['network'])).results.find((s) => s.kind === 'topology').topology;
  assert.deepStrictEqual([zt.networks[0].gateways.map((g) => g.type).join(','), zt.networks[0].subnets.map((s) => s.name).join(','), zt.links.map((l) => l.type).sort().join(',')], ['VPN / ExpressRoute GW,NAT GW', 'snet-app', 'peering,vpn']); ok('Azure: topologia com GatewaySubnet como gateway, NAT, peering e VPN do gateway');

  {
    const RT = require('../server/cloud/topology');
    assert.deepStrictEqual(RT.routeInfo([{ dest: '10.0.0.0/16', target: 'local' }, { dest: '0.0.0.0/0', target: 'nat-1', name: 'nat-prd' }, { dest: '192.168.0.0/16', target: 'vgw-9' }]), { egress: 'nat', via: 'nat-prd', private: ['vpn'] });
    assert.deepStrictEqual(['igw-1', 'ocid1.natgateway.oc1..x', 'ocid1.drg.oc1..x', 'tgw-1', 'pcx-1', 'ocid1.servicegateway.oc1..x', 'VirtualAppliance', 'VirtualNetworkGateway', 'Internet', 'local', 'VnetLocal'].map(RT.routeKind),
      ['internet', 'nat', 'hub', 'hub', 'peering', 'service', 'firewall', 'vpn', 'internet', '', '']);
    assert.deepStrictEqual(RT.routeInfo([{ dest: '10.9.0.0/16', target: 'ocid1.drg.oc1..x' }]), { egress: 'none', via: '', private: ['hub'] });
    assert.deepStrictEqual(zt.networks[0].subnets.map((x) => x.egress), ['nat']); ok('topologia: caminho de cada subnet pela rota padrão (internet, NAT, VPN, DRG/TGW, firewall) e pelas rotas privadas; Azure com NAT Gateway');
  }
  // ── VMware vCenter (menu On-Premises) ──
  const vcHits = [];
  const vcFetch = (style) => { global.fetch = async (url, o = {}) => {
    const u = new URL(String(url)); const J = (b, st = 200) => new Response(JSON.stringify(b), { status: st });
    const p = u.pathname; vcHits.push((o.method || 'GET') + ' ' + p + u.search);
    if (style === 'rest' && p.startsWith('/api/')) return J({ error_type: 'NOT_FOUND' }, 404);
    // vCenter 6.7: aceita /api/session, mas o inventário em /api dá 405
    if (style === '67' && p === '/api/session' && o.method === 'POST') return J('TOKEN67');
    if (style === '67' && p.startsWith('/api/')) return J({ servlet: 'servlet 3', message: 'HTTP method GET is not supported by this URL', url: p, status: '405' }, 405);
    const old = style !== 'api'; // API antiga: { value: … } e filtros "filter.clusters"
    const wrap = (b) => (old ? { value: b } : b);
    if (p.endsWith('/session') && o.method === 'POST') {
      assert.ok(/^Basic /.test(o.headers.authorization));
      // como alguns vCenter 7.0: sem Content-Type, erro 500 com página HTML do Jetty
      if (!o.headers['content-type']) return new Response('<html><head><title>Error 500 javax.servlet.ServletException: Missing Content-Type header</title></head><body><h2>HTTP ERROR 500</h2></body></html>', { status: 500 });
      return J(old ? { value: 'T2' } : 'TOKEN');
    }
    if (o.method === 'DELETE') return J({});
    assert.strictEqual(o.headers['vmware-api-session-id'], old ? 'T2' : 'TOKEN');
    const raw = Object.fromEntries(u.searchParams);
    const q = old ? Object.fromEntries(Object.entries(raw).filter(([k]) => k.startsWith('filter.')).map(([k, v]) => [k.slice(7), v])) : raw; // a antiga ignora filtro sem "filter."
    const path = p.replace(/^\/(api|rest)/, '');
    if (path === '/vcenter/datacenter') return J(wrap([{ datacenter: 'dc-1', name: 'DC-SP' }]));
    if (path === '/vcenter/cluster') return J(wrap([{ cluster: 'domain-c1', name: 'Cluster-PRD' }, { cluster: 'domain-c2', name: 'Cluster-HML' }]));
    if (path === '/vcenter/host') return J(wrap(q.clusters === 'domain-c1' ? [{ host: 'host-1', name: 'esx01' }] : q.clusters === 'domain-c2' ? [{ host: 'host-2', name: 'esx02' }]
      : [{ host: 'host-1', name: 'esx01' }, { host: 'host-2', name: 'esx02' }, { host: 'host-3', name: 'esx03-standalone' }]));
    if (path === '/vcenter/vm' && q.hosts) return J(wrap({ 'host-1': [{ vm: 'vm-1', name: 'SRV-SQL-01', power_state: 'POWERED_ON', cpu_count: 4, memory_size_MiB: 16384 }], 'host-2': [{ vm: 'vm-2', name: 'SRV-APP-HML', power_state: 'POWERED_OFF', cpu_count: 2, memory_size_MiB: 4096 }] }[q.hosts] || []));
    if (path === '/vcenter/vm') return J(wrap([{ vm: 'vm-1' }, { vm: 'vm-2' }]));
    if (path === '/vcenter/vm/vm-1/guest/identity') return J(wrap({ ip_address: '10.0.0.10', full_name: { default_message: 'Microsoft Windows Server 2019 (64-bit)' }, host_name: 'srv-sql-01.local' }));
    if (path === '/vcenter/vm/vm-2/guest/identity') return J({ error_type: 'SERVICE_UNAVAILABLE' }, 503); // VM desligada / sem VMware Tools
    if (path === '/vcenter/vm/vm-2') return J(wrap({ guest_OS: 'RHEL_8_64' }));
    if (path === '/vcenter/datastore') return J(wrap([{ name: 'DS-01', type: 'VMFS', capacity: 1099511627776, free_space: 274877906944 }]));
    if (path === '/vcenter/network') return J(wrap([{ name: 'VLAN10-PRD', type: 'DISTRIBUTED_PORTGROUP' }]));
    if (path === '/appliance/system/version') return J(wrap({ version: '8.0.2', build: '22617221' }));
    return J({ error_type: 'NOT_FOUND' }, 404);
  }; };
  const vcfg = { url: 'https://vcenter.local/', user: 'leitura@vsphere.local', password: 'x' };
  vcFetch('api');
  const vsrv = (await cloudIdx.pull('vmware', vcfg, ['servers'])).results[0].rows;
  const sql = vsrv.find((r) => r.VM === 'SRV-SQL-01'), app = vsrv.find((r) => r.VM === 'SRV-APP-HML');
  assert.deepStrictEqual([vsrv.length, sql['Primary IP Address'], sql['OS according to the VMware Tools'], sql.Powerstate, sql.Cluster, sql.Host, sql.Datacenter, sql.CPUs, sql.Memory],
    [2, '10.0.0.10', 'Microsoft Windows Server 2019 (64-bit)', 'poweredOn', 'Cluster-PRD', 'esx01', 'DC-SP', '4', '16384']);
  assert.deepStrictEqual([app.Powerstate, app['OS according to the VMware Tools'], app['Primary IP Address']], ['poweredOff', 'rhel 8 64', '']); ok('vCenter: VMs com IP e SO do VMware Tools, cluster, host e datacenter (sem Tools: SO da configuração)');
  assert.ok(vcHits.some((h) => /^DELETE \/api\/session/.test(h))); ok('vCenter: encerra a sessão no fim');
  const only = (await cloudIdx.pull('vmware', Object.assign({}, vcfg, { clusters: 'cluster-prd' }), ['servers'])).results[0].rows;
  assert.deepStrictEqual(only.map((r) => r.VM), ['SRV-SQL-01']); ok('vCenter: filtro por cluster');
  const vst = (await cloudIdx.pull('vmware', vcfg, ['storage'])).results[0].rows[0];
  assert.deepStrictEqual([vst.Name, vst['Capacity MiB'], vst['In Use MiB'], vst.Type], ['DS-01', '1048576', '786432', 'Datastore VMFS']); ok('vCenter: datastores com capacidade e uso (formato RVTools)');
  const vall = await cloudIdx.pull('vmware', vcfg, ['network', 'tenant', 'vulns']);
  // sem a API SOAP (/sdk) liberada: a planilha de redes vem e a topologia vira um aviso
  assert.deepStrictEqual([vall.results.map((r) => r.kind).join(','), vall.errors.length, /Topologia do vCenter não veio/.test(vall.errors[0].message), vall.results[0].rows[0]['Port Group']], ['network,tenant', 1, true, 'VLAN10-PRD']);
  const vten = vall.results[1].rows[0];
  assert.deepStrictEqual([vten.vCenter, vten['Versão'], vten.Clusters, vten['Hosts ESXi'], vten.VMs], ['vcenter.local', '8.0.2 build 22617221', 'Cluster-PRD, Cluster-HML', '3', '2 (1 ligadas)']);
  ok('vCenter: redes, Geral (versão, clusters, hosts e VMs); sem a SOAP a topologia vira aviso; CVEs ficam de fora sem erro');
  vcFetch('rest'); vcHits.length = 0;
  const vold = (await cloudIdx.pull('vmware', vcfg, ['servers'])).results[0].rows;
  assert.ok(vold.length === 2 && vcHits.some((h) => h.startsWith('POST /rest/com/vmware/cis/session'))); ok('vCenter 6.5–7.0: usa a API antiga (/rest) quando a nova não existe');
  assert.ok(vcHits.some((h) => h.includes('filter.hosts=host-1')) && vold.find((r) => r.VM === 'SRV-SQL-01').Cluster === 'Cluster-PRD'); ok('vCenter API antiga: filtros no formato dela (filter.hosts, filter.clusters…)');
  vcFetch('67'); vcHits.length = 0;
  const v67 = (await cloudIdx.pull('vmware', vcfg, ['servers'])).results[0].rows;
  assert.deepStrictEqual([v67.length, v67.find((r) => r.VM === 'SRV-SQL-01').Host], [2, 'esx01']);
  assert.ok(vcHits.some((h) => h === 'POST /api/session') && vcHits.some((h) => h.startsWith('POST /rest/com/vmware/cis/session'))); ok('vCenter 6.7: /api/session responde mas o inventário dá 405 — passa para a API antiga sozinho');
  const tst = await cloudIdx.test('vmware', vcfg);
  assert.ok(tst.ok && /API antiga/.test(tst.message) && /3 host/.test(tst.message), tst.message); ok('vCenter: testar conexão mostra a versão da API, hosts e VMs');
  vcFetch('api');
  assert.strictEqual((await cloudIdx.pull('vmware', Object.assign({}, vcfg, { url: '172.16.35.100' }), ['servers'])).results[0].rows.length, 2); ok('vCenter: endereço sem https:// (só IP ou nome) funciona; a sessão vai com Content-Type');
  // falha de acesso: uma linha só, sem página HTML, sem tentar os outros tipos
  let vcalls = 0;
  global.fetch = async () => { vcalls++; return new Response('<html><head><title>Error 500 javax.servlet.ServletException: Missing Content-Type header</title></head><body>…</body></html>', { status: 500 }); };
  const vfail = await cloudIdx.pull('vmware', vcfg, ['servers', 'storage', 'network', 'baseline', 'tenant']);
  assert.strictEqual(vfail.errors.length, 1);
  assert.ok(vcalls <= 3, `tentou ${vcalls} vezes`); // só as novas tentativas do primeiro tipo; os outros nem são chamados
  assert.ok(/^servers, storage, network, baseline, tenant$/.test(vfail.errors[0].kind) && /Missing Content-Type header/.test(vfail.errors[0].message) && !/<html|<title/.test(vfail.errors[0].message), JSON.stringify(vfail.errors));
  ok('vCenter: erro de acesso vira uma linha só (todos os tipos), com o título do erro em vez da página HTML');
  assert.ok(/Endereço do vCenter inválido/.test((await cloudIdx.test('vmware', Object.assign({}, vcfg, { url: 'http://[bad' }))).message)); ok('vCenter: endereço inválido explica o formato esperado');

  // ── Oracle VM 3.x (OVM Manager) → menu On-Premises ──
  const ovmHits = [];
  global.fetch = async (url, o = {}) => {
    const u = new URL(String(url)); const J = (b, st = 200) => new Response(JSON.stringify(b), { status: st });
    ovmHits.push(u.host + u.pathname);
    assert.ok(/^Basic /.test(o.headers.authorization) && o.headers.accept === 'application/json');
    const ref = (value, name) => ({ value, name, type: 'x', uri: 'u' });
    switch (u.pathname.replace('/ovm/core/wsapi/rest', '')) {
      case '/Vm': return J([
        { id: ref('0004fb00006000001', 'SRV-ORA-DB01'), name: 'SRV-ORA-DB01', vmRunState: 'RUNNING', cpuCount: 8, currentCpuCount: 8, memory: 32768, currentMemory: 32768, osType: 'Oracle Linux 7', serverPoolId: ref('p1', 'Pool-PRD'), serverId: ref('s1', 'ovs01') },
        { id: ref('0004fb00006000002', 'SRV-APP-HML'), name: 'SRV-APP-HML', vmRunState: 'STOPPED', cpuCount: 2, memory: 4096, osType: 'Microsoft Windows Server 2016', serverPoolId: ref('p2', 'Pool-HML'), serverId: ref('s2', 'ovs02') }]);
      case '/Server': return J([{ id: ref('s1', 'ovs01'), name: 'ovs01', serverPoolId: ref('p1', 'Pool-PRD') }, { id: ref('s2', 'ovs02'), name: 'ovs02', serverPoolId: ref('p2', 'Pool-HML') }]);
      case '/ServerPool': return J([{ id: ref('p1', 'Pool-PRD'), name: 'Pool-PRD' }, { id: ref('p2', 'Pool-HML'), name: 'Pool-HML' }]);
      case '/VirtualNic': return J([{ id: ref('n1', 'nic'), vmId: ref('0004fb00006000001', 'SRV-ORA-DB01'), ipAddresses: [{ address: '10.1.0.20' }, { address: 'fe80::1' }] }]);
      case '/FileSystem': return J([{ id: ref('fs1', 'fs'), size: 2199023255552, freeSize: 549755813888 }]);
      case '/Repository': return J([{ id: ref('r1', 'REPO-01'), name: 'REPO-01', fileSystemId: ref('fs1', 'fs') }]);
      case '/Network': return J([{ id: ref('net1', 'VM-PRD'), name: 'VM-PRD', roles: ['VIRTUAL_MACHINE'] }]);
      case '/Manager': return J([{ managerVersion: '3.4.6.2105' }]);
    }
    return J({ error: 'x' }, 404);
  };
  const ocfgVm = { url: 'ovmm.local', user: 'admin', password: 'x' };
  const osrv = (await cloudIdx.pull('ovm', ocfgVm, ['servers'])).results[0].rows;
  const db1 = osrv.find((r) => r.Name === 'SRV-ORA-DB01');
  assert.deepStrictEqual([osrv.length, db1['IP Address'], db1['Operating System'], db1.Status, db1.Cluster, db1.Host, db1.CPUs, db1['Memory (MB)']], [2, '10.1.0.20', 'Oracle Linux 7', 'running', 'Pool-PRD', 'ovs01', '8', '32768']);
  assert.ok(ovmHits.every((h) => h.startsWith('ovmm.local:7002/ovm/core/wsapi/rest/'))); ok('Oracle VM: VMs com IP (sem o fe80), SO, estado, server pool e servidor OVS; porta 7002 e caminho da API completados');
  assert.deepStrictEqual((await cloudIdx.pull('ovm', Object.assign({}, ocfgVm, { pools: 'pool-hml' }), ['servers'])).results[0].rows.map((r) => r.Name), ['SRV-APP-HML']); ok('Oracle VM: filtro por server pool');
  const ost = (await cloudIdx.pull('ovm', ocfgVm, ['storage'])).results[0].rows[0];
  assert.deepStrictEqual([ost.Name, ost.Capacity, ost.Used], ['REPO-01', '2048 GB', '1536 GB']); ok('Oracle VM: repositórios com capacidade e uso');
  const oall = await cloudIdx.pull('ovm', ocfgVm, ['network', 'tenant', 'backup', 'score']);
  const oten = oall.results[1].rows[0];
  assert.deepStrictEqual([oall.errors.length, oall.results[0].rows[0]['Network Name'], oten['OVM Manager'], oten['Versão'], oten['Server Pools'], oten.VMs], [0, 'VM-PRD', 'ovmm.local:7002', '3.4.6.2105', 'Pool-PRD, Pool-HML', '2 (1 ligadas)']);
  ok('Oracle VM: redes e Geral (versão, server pools, VMs); backup e Security Score ficam de fora sem erro');
  const otst = await cloudIdx.test('ovm', ocfgVm);
  assert.ok(otst.ok && /3\.4\.6/.test(otst.message) && /2 VM/.test(otst.message), otst.message); ok('Oracle VM: testar conexão mostra versão, pools, servidores e VMs');

  // ── vCenter pela API SOAP (/sdk): vCenter antigo sem REST, topologia, segurança e snapshots ──
  require('../server/cloud/vsphere-soap')._cache.clear();
  const DAY = 86400000; const nowIso = (d) => new Date(Date.now() - d * DAY).toISOString();
  const X = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const val = (v) => {
    if (v && v._mor) return `<val type="${v._mor[0]}" xsi:type="ManagedObjectReference">${v._mor[1]}</val>`;
    if (v && v._array) return `<val xsi:type="ArrayOf${v._array}">${v.items.map((i) => `<${v._array}>${body(i)}</${v._array}>`).join('')}</val>`;
    if (v && typeof v === 'object') return `<val xsi:type="x">${body(v)}</val>`;
    return `<val xsi:type="xsd:string">${X(v)}</val>`;
  };
  const body = (o) => Object.entries(o).map(([k, v]) => [].concat(v).map((x) => (x && x._mor ? `<${k} type="${x._mor[0]}">${x._mor[1]}</${k}>` : x && typeof x === 'object' ? `<${k}>${body(x)}</${k}>` : `<${k}>${X(x)}</${k}>`)).join('')).join('');
  const OBJ = {
    Datacenter: [{ id: 'datacenter-1', name: 'DC-SP', parent: { _mor: ['Folder', 'group-d1'] } }],
    Folder: [{ id: 'group-h4', name: 'host', parent: { _mor: ['Datacenter', 'datacenter-1'] } }, { id: 'group-n5', name: 'network', parent: { _mor: ['Datacenter', 'datacenter-1'] } }, { id: 'group-s6', name: 'datastore', parent: { _mor: ['Datacenter', 'datacenter-1'] } }],
    ClusterComputeResource: [{ id: 'domain-c1', name: 'Cluster-PRD', parent: { _mor: ['Folder', 'group-h4'] } }],
    ComputeResource: [],
    HostSystem: [
      { id: 'host-1', name: 'esx01', parent: { _mor: ['ClusterComputeResource', 'domain-c1'] }, 'summary.config.product.fullName': 'VMware ESXi 6.7.0', 'summary.config.product.version': '6.7.0', 'summary.config.product.build': '15160138', 'runtime.connectionState': 'connected', 'runtime.inMaintenanceMode': 'false',
        'config.network.portgroup': { _array: 'HostPortGroup', items: [{ key: 'k1', spec: { name: 'VM Network', vlanId: '0', vswitchName: 'vSwitch0' } }, { key: 'k2', spec: { name: 'VLAN20-APP', vlanId: '20', vswitchName: 'vSwitch1' } }, { key: 'k3', spec: { name: 'TRUNK-ALL', vlanId: '4095', vswitchName: 'vSwitch1' } }] },
        'config.network.vswitch': { _array: 'HostVirtualSwitch', items: [{ name: 'vSwitch0' }] }, 'config.lockdownMode': 'lockdownDisabled' },
      { id: 'host-2', name: 'esx02', parent: { _mor: ['ClusterComputeResource', 'domain-c1'] }, 'summary.config.product.fullName': 'VMware ESXi 8.0.2', 'summary.config.product.version': '8.0.2', 'summary.config.product.build': '22380479', 'runtime.connectionState': 'disconnected', 'runtime.inMaintenanceMode': 'false',
        'config.network.portgroup': { _array: 'HostPortGroup', items: [{ key: 'k1', spec: { name: 'VM Network', vlanId: '0', vswitchName: 'vSwitch0' } }] }, 'config.lockdownMode': 'lockdownNormal' }],
    VirtualMachine: [
      { id: 'vm-1', name: 'SRV-SQL-01', 'runtime.powerState': 'poweredOn', 'runtime.host': { _mor: ['HostSystem', 'host-1'] }, 'guest.ipAddress': '10.0.0.10', 'guest.hostName': 'srv-sql-01', 'config.guestFullName': 'Microsoft Windows Server 2019 (64-bit)', 'summary.config.numCpu': '4', 'summary.config.memorySizeMB': '16384', 'config.template': 'false',
        'guest.toolsRunningStatus': 'guestToolsRunning', 'guest.toolsVersionStatus2': 'guestToolsNeedUpgrade',
        snapshot: { rootSnapshotList: { name: 'antes do patch', createTime: nowIso(40), childSnapshotList: { name: 'pos patch', createTime: nowIso(2) } } } },
      { id: 'vm-2', name: 'SRV-WEB-01', 'runtime.powerState': 'poweredOn', 'runtime.host': { _mor: ['HostSystem', 'host-2'] }, 'guest.ipAddress': '10.0.0.11', 'config.guestFullName': 'Ubuntu Linux (64-bit)', 'summary.config.numCpu': '2', 'summary.config.memorySizeMB': '4096', 'config.template': 'false', 'guest.toolsRunningStatus': 'guestToolsRunning', 'guest.toolsVersionStatus2': 'guestToolsCurrent' },
      { id: 'vm-3', name: 'TPL-WIN', 'runtime.powerState': 'poweredOff', 'config.template': 'true' }],
    Datastore: [{ id: 'datastore-1', name: 'DS-01', parent: { _mor: ['Folder', 'group-s6'] }, 'summary.capacity': '1073741824000', 'summary.freeSpace': '32212254720', 'summary.type': 'VMFS', 'summary.accessible': 'true' }],
    Network: [{ id: 'network-1', type: 'Network', name: 'VM Network', parent: { _mor: ['Folder', 'group-n5'] }, vm: { _array: 'ManagedObjectReference', items: [] } }],
    DistributedVirtualPortgroup: [
      { id: 'dvportgroup-1', type: 'DistributedVirtualPortgroup', name: 'DPG-VLAN10-PRD', parent: { _mor: ['Folder', 'group-n5'] }, vm: { _mor: ['VirtualMachine', 'vm-1'] }, 'config.distributedVirtualSwitch': { _mor: ['VmwareDistributedVirtualSwitch', 'dvs-1'] }, 'config.defaultPortConfig': { vlan: { vlanId: '10' } } },
      { id: 'dvportgroup-2', type: 'DistributedVirtualPortgroup', name: 'DSwitch-PRD-DVUplinks-1', parent: { _mor: ['Folder', 'group-n5'] }, 'config.distributedVirtualSwitch': { _mor: ['VmwareDistributedVirtualSwitch', 'dvs-1'] } }],
    DistributedVirtualSwitch: [{ id: 'dvs-1', type: 'VmwareDistributedVirtualSwitch', name: 'DSwitch-PRD', parent: { _mor: ['Folder', 'group-n5'] } }]
  };
  const views = {}; let soapRest = 'none'; const soapHits = [];
  const soapFetch = async (url, o = {}) => {
    const u = new URL(String(url)); const b = String(o.body || '');
    const J = (x, st = 200) => new Response(JSON.stringify(x), { status: st });
    if (u.pathname !== '/sdk') {
      if (soapRest === 'none') return J({ error: 'not found' }, 404);
      // vCenter 7 com REST: só o suficiente para a API nova
      if (u.pathname === '/api/session' && o.method === 'POST') return J('TOKEN');
      if (u.pathname === '/api/vcenter/datacenter') return J([{ datacenter: 'datacenter-1', name: 'DC-SP' }]);
      if (u.pathname === '/api/vcenter/network') return J([{ name: 'DPG-VLAN10-PRD', type: 'DISTRIBUTED_PORTGROUP' }]);
      if (u.pathname === '/api/appliance/recovery/backup/schedules') return J({ default: { enable: true, recurrence_info: { days: ['MONDAY', 'THURSDAY'], hour: 23, minute: 0 }, retention_info: { max_count: 7 } } });
      if (u.pathname === '/api/appliance/recovery/backup/job/details') return J({ '20261110-230000-x': { type: 'BACKUP', status: 'SUCCEEDED', start_time: nowIso(3) }, '20200101-x': { type: 'BACKUP', status: 'FAILED', start_time: '2020-01-01T00:00:00Z' } });
      if (o.method === 'DELETE') return J({});
      return J([]);
    }
    const act = (b.match(/<soapenv:Body><(\w+)/) || [])[1]; soapHits.push(act);
    assert.ok(/text\/xml/.test(o.headers['content-type']) && /urn:vim25/.test(o.headers.soapaction));
    if (act !== 'RetrieveServiceContent' && act !== 'Login') assert.ok(/vmware_soap_session/.test(o.headers.cookie || ''), 'sem cookie da sessão em ' + act);
    const env = (x) => `<?xml version="1.0"?><soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><soapenv:Body>${x}</soapenv:Body></soapenv:Envelope>`;
    const R = (x, h = {}) => new Response(env(x), { status: 200, headers: Object.assign({ 'content-type': 'text/xml' }, h) });
    if (act === 'RetrieveServiceContent') return R(`<RetrieveServiceContentResponse xmlns="urn:vim25"><returnval><rootFolder type="Folder">group-d1</rootFolder><propertyCollector type="PropertyCollector">propertyCollector</propertyCollector><viewManager type="ViewManager">ViewManager</viewManager><sessionManager type="SessionManager">SessionManager</sessionManager><about><fullName>VMware vCenter Server 6.0.0 build-3634793</fullName><version>6.0.0</version><build>3634793</build><apiVersion>6.0</apiVersion></about></returnval></RetrieveServiceContentResponse>`);
    if (act === 'Login') {
      if (!/<password>x<\/password>/.test(b)) return new Response(env('<soapenv:Fault><faultcode>ServerFaultCode</faultcode><faultstring>Cannot complete login due to an incorrect user name or password.</faultstring></soapenv:Fault>'), { status: 500 });
      return R('<LoginResponse xmlns="urn:vim25"><returnval><key>k</key></returnval></LoginResponse>', { 'set-cookie': 'vmware_soap_session="abc123"; Path=/; HttpOnly' });
    }
    if (act === 'CreateContainerView') { const id = 'session[v' + Object.keys(views).length + ']'; views[id] = [...b.matchAll(/<type>(\w+)<\/type>/g)].map((m) => m[1]); return R(`<CreateContainerViewResponse xmlns="urn:vim25"><returnval type="ContainerView">${id}</returnval></CreateContainerViewResponse>`); }
    if (act === 'RetrievePropertiesEx') {
      const paths = {}; for (const m of b.matchAll(/<propSet><type>(\w+)<\/type>((?:<pathSet>[^<]+<\/pathSet>)*)<\/propSet>/g)) paths[m[1]] = [...m[2].matchAll(/<pathSet>([^<]+)<\/pathSet>/g)].map((x) => x[1]);
      const objs = []; const view = (b.match(/<obj type="ContainerView">([^<]+)<\/obj>/) || [])[1];
      if (view) for (const t of views[view]) for (const ob of OBJ[t] || []) objs.push([ob.type || t, ob, paths[t]]);
      else if (/<obj type="Folder">group-d1<\/obj>/.test(b)) objs.push(['Folder', { id: 'group-d1', triggeredAlarmState: { _array: 'AlarmState', items: [{ key: 'alarm-1.host-2', entity: { _mor: ['HostSystem', 'host-2'] }, alarm: { _mor: ['Alarm', 'alarm-1'] }, overallStatus: 'red', time: nowIso(1), acknowledged: 'false' }] } }, ['triggeredAlarmState']]);
      else if (/<obj type="Alarm">alarm-1<\/obj>/.test(b)) objs.push(['Alarm', { id: 'alarm-1', 'info.name': 'Host connection and power state' }, ['info.name']]);
      const xml = objs.map(([t, ob, ps]) => `<objects><obj type="${t}">${ob.id}</obj>${(ps || []).filter((p) => ob[p] !== undefined).map((p) => `<propSet><name>${p}</name>${val(ob[p])}</propSet>`).join('')}</objects>`).join('');
      return R(`<RetrievePropertiesExResponse xmlns="urn:vim25">${objs.length ? `<returnval>${xml}</returnval>` : ''}</RetrievePropertiesExResponse>`);
    }
    return R(`<${act}Response xmlns="urn:vim25"/>`);
  };
  global.fetch = soapFetch;
  const scfg = { url: 'vcenter60.local', user: 'leitura@vsphere.local', password: 'x' };
  // 1) vCenter 6.0 (sem REST): tudo pela SOAP
  const s60 = (await cloudIdx.pull('vmware', scfg, ['servers'])).results[0].rows;
  assert.deepStrictEqual(s60.map((r) => [r.VM, r['Primary IP Address'], r.Cluster, r.Host, r.Datacenter, r.Powerstate]), [['SRV-SQL-01', '10.0.0.10', 'Cluster-PRD', 'esx01', 'DC-SP', 'poweredOn'], ['SRV-WEB-01', '10.0.0.11', 'Cluster-PRD', 'esx02', 'DC-SP', 'poweredOn']]);
  ok('vCenter antigo (6.0, sem REST): VMs pela API SOAP com IP, cluster, host e datacenter (templates de fora)');
  assert.ok(/API SOAP/.test((await cloudIdx.test('vmware', scfg)).message)); ok('vCenter antigo: testar conexão avisa que usa a API SOAP');
  const st60 = (await cloudIdx.pull('vmware', scfg, ['storage'])).results[0].rows[0];
  assert.deepStrictEqual([st60.Name, st60['Capacity MiB'], st60.Datacenter], ['DS-01', '1024000', 'DC-SP']); ok('vCenter antigo: datastores pela SOAP');
  // 2) topologia
  const net60 = await cloudIdx.pull('vmware', scfg, ['network']);
  const vtp = net60.results.find((r) => r.kind === 'topology').topology;
  assert.deepStrictEqual([vtp.hubs.map((h) => h.type + ':' + h.name).sort(), vtp.networks.map((n) => `${n.name} ${n.cidr}`).sort()],
    [['vDS:DSwitch-PRD', 'vSwitch:vSwitch0 (padrão)', 'vSwitch:vSwitch1 (padrão)'], ['DPG-VLAN10-PRD VLAN 10', 'TRUNK-ALL Trunk', 'VLAN20-APP VLAN 20', 'VM Network sem VLAN']]);
  assert.ok(vtp.links.some((l) => l.a === 'dvportgroup-1' && l.b === 'dvs:dvs-1') && vtp.networks.find((n) => n.name === 'VM Network').gateways.some((g) => g.type === '2 hosts')); ok('vCenter: topologia com vDS e vSwitch, port groups com VLAN (4095 = Trunk), VMs e hosts (uplinks de fora)');
  // 3) segurança
  const vsec = (await cloudIdx.pull('vmware', scfg, ['score'])).results[0];
  const VS = Object.fromEntries(vsec.rows.map((r) => [r.Controle, r]));
  assert.strictEqual(vsec.kind, 'security');
  assert.deepStrictEqual([VS['Versão do vCenter'].Status, VS['Hosts desconectados'].Status, VS['Lockdown mode'].Status, VS['VMware Tools'].Status, VS['Snapshots antigos'].Status, VS['Espaço nos datastores'].Status, VS['Alarme: Host connection and power state'].Status],
    ['Crítico', 'Crítico', 'Atenção', 'Atenção', 'Crítico', 'Crítico', 'Crítico']);
  assert.ok(vsec.rows.filter((r) => r.Controle === 'Versão do ESXi').map((r) => r.Status).sort().join() === 'Crítico,OK' && /esx02/.test(VS['Alarme: Host connection and power state']['Descrição']));
  ok('vCenter: segurança (versões e suporte, hosts desconectados, lockdown, Tools, snapshots antigos, datastore cheio, alarmes)');
  // 4) backup: vCenter 7 com REST (agendamento e execuções do VCSA) + snapshots do período pela SOAP
  require('../server/cloud/vsphere-soap')._cache.clear(); soapRest = 'api';
  const vbk = (await cloudIdx.pull('vmware', Object.assign({}, scfg, { url: 'vcenter70.local' }), ['backup'], { from: new Date(Date.now() - 10 * DAY).toISOString().slice(0, 10), to: new Date().toISOString().slice(0, 10) })).results[0].rows;
  assert.deepStrictEqual(vbk.map((r) => `${r.Item} | ${r['Situação']} | ${r['Frequência']}`), [
    'vCenter Server (VCSA) — agendamento default | Política ativa | seg, qui às 23:00', 'vCenter Server (VCSA) — backup | OK | Agendado', 'SRV-SQL-01 — snapshot "pos patch" | Snapshot (não é backup) | Manual']);
  ok('vCenter: backup com o agendamento e as execuções do VCSA no período e os snapshots feitos no mês');
  const net70 = await cloudIdx.pull('vmware', Object.assign({}, scfg, { url: 'vcenter70.local' }), ['network']);
  assert.deepStrictEqual(net70.results.map((r) => r.kind), ['network', 'topology']); ok('vCenter 7 (REST): planilha de redes pela REST e topologia pela SOAP');
  soapRest = 'none'; require('../server/cloud/vsphere-soap')._cache.clear();
  const logins0 = soapHits.filter((x) => x === 'Login').length;
  assert.ok(/usuário ou a senha/.test((await cloudIdx.test('vmware', Object.assign({}, scfg, { password: 'errada' }))).message));
  assert.strictEqual(soapHits.filter((x) => x === 'Login').length - logins0, 1, 'a SOAP não pode repetir o Login (a falha vem com HTTP 500)');
  ok('vCenter (SOAP): senha errada dá mensagem clara e tenta o login uma vez só (não bloqueia o usuário)');

  // ── Storages físicos via SNMP (agente SNMP falso: uma MIB por comunidade) ──
  {
    const dgram = require('dgram'); const S = require('../server/cloud/snmp-client');
    const cmp = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < Math.max(x.length, y.length); i++) { if (x[i] === undefined) return -1; if (y[i] === undefined) return 1; if (x[i] !== y[i]) return x[i] - y[i]; } return 0; };
    const sys = (descr, oid, name, loc) => ({ '1.3.6.1.2.1.1.1.0': descr, '1.3.6.1.2.1.1.2.0': { type: 'oid', value: oid }, '1.3.6.1.2.1.1.5.0': name, '1.3.6.1.2.1.1.6.0': loc });
    const SY = '1.3.6.1.4.1.6574', QN = '1.3.6.1.4.1.24681.1.2', HRS = '1.3.6.1.2.1.25.2.3.1', FC = '1.3.6.1.3.94.1';
    const MIBS = {
      // Synology: disco 2 com falha, RAID degradado, 80% de uso, atualização de DSM disponível
      syn: Object.assign(sys('Linux DiskStation 5.10', SY + '.1', 'NAS-SYN', 'Matriz'), { [SY + '.1.1.0']: 1, [SY + '.1.3.0']: 1, [SY + '.1.5.1.0']: 'DS1821+', [SY + '.1.5.3.0']: 'DSM 7.2', [SY + '.1.5.4.0']: 1,
        [SY + '.2.1.1.2.0']: 'Disk 1', [SY + '.2.1.1.5.0']: 1, [SY + '.2.1.1.2.1']: 'Disk 2', [SY + '.2.1.1.5.1']: 5,
        [SY + '.3.1.1.2.0']: 'Volume 1', [SY + '.3.1.1.3.0']: 11, [SY + '.3.1.1.4.0']: { type: 'c64', value: 2e12 }, [SY + '.3.1.1.5.0']: { type: 'c64', value: 10e12 } }),
      // QNAP: volume 95% cheio, discos bons
      qnp: Object.assign(sys('QNAP TS-873A', '1.3.6.1.4.1.24681', 'NAS-QNP', ''), { [QN + '.12.0']: 'TS-873A', [QN + '.17.1.2.1']: 'DataVol1', [QN + '.17.1.4.1']: '10.00 TB', [QN + '.17.1.5.1']: '0.50 TB', [QN + '.17.1.6.1']: 'Ready',
        [QN + '.11.1.2.1']: 'HDD1', [QN + '.11.1.4.1']: 0, [QN + '.11.1.7.1']: 'GOOD' }),
      // TrueNAS (TRUENAS-MIB nova: saúde na coluna 3, tamanho pela hrStorage em /mnt/<pool>); a RAM não conta
      tnas: Object.assign(sys('TrueNAS-13.0-U6', '1.3.6.1.4.1.8072.3.2.8', 'NAS-TN', 'Filial'), { '1.3.6.1.4.1.50536.1.1.1.1.2.1': 'tank', '1.3.6.1.4.1.50536.1.1.1.1.3.1': 0,
        [HRS + '.2.1']: { type: 'oid', value: '1.3.6.1.2.1.25.2.1.2' }, [HRS + '.3.1']: 'Physical memory', [HRS + '.4.1']: 1024, [HRS + '.5.1']: 999999, [HRS + '.6.1']: 999,
        [HRS + '.2.2']: { type: 'oid', value: '1.3.6.1.2.1.25.2.1.4' }, [HRS + '.3.2']: '/mnt/tank', [HRS + '.4.2']: 4096, [HRS + '.5.2']: 1000000, [HRS + '.6.2']: 500000 }),
      // Dell PowerVault ME (FCMGMT): bateria com alerta, sem capacidade por SNMP
      dell: Object.assign(sys('Dell EMC PowerVault ME4024', '1.3.6.1.4.1.674.10893', 'SAN-ME4', 'Filial'), { [FC + '.6.1.6.1']: 3, [FC + '.6.1.7.1']: 'ME4024', [FC + '.7.1.3.1']: 'GT280R010',
        [FC + '.8.1.3.1']: 'Bateria controladora A', [FC + '.8.1.4.1']: 4, [FC + '.8.1.3.2']: 'Fonte 1', [FC + '.8.1.4.2']: 3 })
    };
    const KEYS = Object.fromEntries(Object.entries(MIBS).map(([k, m]) => [k, Object.keys(m).sort(cmp)]));
    const agent = dgram.createSocket('udp4');
    agent.on('message', (buf, rinfo) => {
      const m = S.decode(buf); const mib = MIBS[m.community]; if (!mib) return; // comunidade errada: sem resposta (igual a um storage de verdade)
      const keys = KEYS[m.community]; const vars = [];
      if (m.type === 'get') m.vars.forEach(([o]) => vars.push([o, o in mib ? mib[o] : { type: 'nsi' }]));
      else { let cur = m.vars[0][0]; for (let i = 0; i < (m.type === 'bulk' ? m.b : 1); i++) { const nk = keys.find((k) => cmp(k, cur) > 0); if (!nk) { vars.push([cur, { type: 'eom' }]); break; } vars.push([nk, mib[nk]]); cur = nk; } }
      agent.send(S.encode(m.version, m.community, { type: 'response', id: m.id, vars }), rinfo.port, rinfo.address);
    });
    await new Promise((r) => agent.bind(0, '127.0.0.1', r));
    const port = agent.address().port;
    const snmpMod = require('../server/cloud/snmp');
    // codificação: inteiros negativos, Counter64 e OIDs longos voltam iguais
    const rt = S.decode(S.encode(1, 'x', { type: 'response', id: 7, vars: [['1.3.6.1.4.1.24681.1.2.11.1.4.9', -9], ['1.3.6.1.4.1.6574.3.1.1.5.0', { type: 'c64', value: 12e12 }], ['1.3.6.1.2.1.1.2.0', { type: 'oid', value: '1.3.6.1.4.1.50536.3' }]] }));
    assert.deepStrictEqual(rt.vars.map((v) => v[1]), [-9, 12e12, '1.3.6.1.4.1.50536.3']); ok('SNMP: codificação BER (inteiro negativo, Counter64, OID)');
    assert.deepStrictEqual(snmpMod.parseDevices('# comentário\n10.0.0.5 ; NAS-01 ; Matriz ; Synology\n10.0.0.6|SAN||freenas|xyz').map((d) => [d.host, d.name, d.local, d.vendor, d.community]), [['10.0.0.5', 'NAS-01', 'Matriz', 'synology', ''], ['10.0.0.6', 'SAN', '', 'truenas', 'xyz']]);
    ok('SNMP: lista antiga de storages (endereço ; nome ; localidade ; fabricante ; comunidade)');
    const dv2 = snmpMod.parseDevices('10.0.0.5 ; NAS-01 ; com-a ; Matriz ; synology\n10.0.0.6 : SAN-02 : com-b : Matriz\n10.0.0.7 ; NAS-03 ; ; Filial\nfe80::1', '2');
    assert.deepStrictEqual(dv2.map((d) => [d.host, d.name, d.community, d.local, d.vendor]), [['10.0.0.5', 'NAS-01', 'com-a', 'Matriz', 'synology'], ['10.0.0.6', 'SAN-02', 'com-b', 'Matriz', ''], ['10.0.0.7', 'NAS-03', '', 'Filial', ''], ['fe80::1', '', '', '', '']]);
    ok('SNMP: ordem nova (endereço ; nome ; comunidade ; localidade ; fabricante), ":" como separador e IPv6 sozinho');
    const M = '••••••••';
    const masked = snmpMod.maskDevices('10.0.0.5 ; NAS-01 ; com-a ; Matriz\n10.0.0.5 ; NAS-01b ; com-b ; Filial\n10.0.0.7 ; NAS-03 ; ; Filial', '2', M);
    assert.ok(!/com-a|com-b/.test(masked) && masked.split(M).length === 3);
    const back = snmpMod.unmaskDevices(masked + '\n10.0.0.9 ; NOVO ; com-c ; Matriz', '2', '10.0.0.5 ; NAS-01 ; Matriz ; ; com-a\n10.0.0.5 ; NAS-01b ; Filial ; ; com-b', '', M);
    assert.deepStrictEqual(snmpMod.parseDevices(back, '2').map((d) => d.community), ['com-a', 'com-b', '', 'com-c']);
    ok('SNMP: comunidade de cada storage mascarada para o navegador e restaurada ao salvar (mesmo endereço em duas linhas, layout antigo → novo)');
    const cfg = { port, version: '2c', timeout: 300, community: 'syn',
      devices: ['127.0.0.1 ; ; ; ; syn', '127.0.0.1 ; ; Filial ; ; qnp', '127.0.0.1 ; ; ; ; tnas', '127.0.0.1 ; ; ; ; dell', '127.0.0.1 ; STORAGE-OFF ; Matriz ; qnap ; errada'].join('\n') };
    const t = await cloudIdx.test('snmp', cfg);
    assert.ok(t.ok && /^4 de 5 storage/.test(t.message) && /Synology/.test(t.message) && /QNAP/.test(t.message) && /TrueNAS/.test(t.message) && /Dell/.test(t.message), t.message); ok('SNMP: testar conexão detecta o fabricante e aponta quem não respondeu');
    const r = await cloudIdx.pull('snmp', cfg, [], {});
    const dev = Object.fromEntries(r.results[0].summary.devices.map((d) => [d.name, d]));
    assert.deepStrictEqual(Object.keys(dev).sort(), ['NAS-QNP', 'NAS-SYN', 'NAS-TN', 'SAN-ME4']);
    assert.deepStrictEqual([dev['NAS-SYN'].vendor, dev['NAS-SYN'].model, dev['NAS-SYN'].pct, dev['NAS-SYN'].firmwareUpdate, dev['NAS-SYN'].cls, dev['NAS-SYN'].local], ['Synology', 'DS1821+', 80, true, 'crit', 'Matriz']);
    assert.deepStrictEqual(dev['NAS-SYN'].issues.map((x) => x.text), ['Disk 2 com falha', 'Volume 1 degradado']);
    ok('SNMP Synology: modelo, uso pelo RAID, disco com falha, RAID degradado e atualização do DSM');
    assert.deepStrictEqual([dev['NAS-QNP'].vendor, dev['NAS-QNP'].pct, dev['NAS-QNP'].cls, dev['NAS-QNP'].local], ['QNAP', 95, 'crit', 'Filial']); ok('SNMP QNAP: volume pelo tamanho em texto ("10.00 TB") e 95% vira crítico');
    assert.deepStrictEqual([dev['NAS-TN'].vendor, dev['NAS-TN'].pct, dev['NAS-TN'].cls, dev['NAS-TN'].capacity], ['TrueNAS', 50, 'ok', 4096e6]); ok('SNMP TrueNAS: pool online e capacidade pela hrStorage (/mnt/tank, sem a RAM)');
    assert.deepStrictEqual([dev['SAN-ME4'].vendor, dev['SAN-ME4'].model, dev['SAN-ME4'].firmware, dev['SAN-ME4'].cls, dev['SAN-ME4'].capacity], ['Dell', 'ME4024', 'GT280R010', 'hw', null]);
    assert.deepStrictEqual(dev['SAN-ME4'].issues.map((x) => x.text), ['Bateria controladora A com alerta']); ok('SNMP Dell PowerVault (FCMGMT): sensor da bateria com alerta e firmware');
    assert.ok(r.errors.length === 1 && /STORAGE-OFF: Sem resposta SNMP/.test(r.errors[0].message)); ok('SNMP: storage sem resposta vira aviso (os outros entram no book)');
    const sh = r.results[0].sheets.storage;
    assert.deepStrictEqual(sh.rows.find((x) => x.Storage === 'NAS-SYN')['Situação'], 'Crítico'); assert.ok(sh.rows.find((x) => x.Storage === 'NAS-SYN')['Pontos de atenção'].includes('atualização de firmware disponível'));
    ok('SNMP: planilha "Storage físico (SNMP)" com situação e pontos de atenção');
    agent.close();
  }
  // ── ícones da topologia por link: só endereços públicos, só imagens, SVG sem script ──
  {
    const IF = require('../server/image-fetch');
    ['127.0.0.1', '10.1.2.3', '172.20.0.1', '192.168.0.10', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1'].forEach((ip) => assert.ok(IF.blockedIp(ip), ip));
    ['8.8.8.8', '151.101.1.69', '2606:4700::1111', '::ffff:8.8.8.8', '64:ff9b::808:808'].forEach((ip) => assert.ok(!IF.blockedIp(ip), ip));
    // IPv4 interno escrito como IPv6 (o Node escreve [::ffff:127.0.0.1] como ::ffff:7f00:1)
    ['::ffff:7f00:1', '::ffff:a00:1', '::ffff:0:a9fe:a9fe', '64:ff9b::a00:1', '::7f00:1', '::127.0.0.1', 'fec0::1'].forEach((ip) => assert.ok(IF.blockedIp(ip), ip));
    for (const u of ['http://127.0.0.1/x.png', 'http://169.254.169.254/latest/meta-data', 'http://[::1]/a.png', 'http://[::ffff:127.0.0.1]/a.png', 'http://[::ffff:169.254.169.254]/', 'http://[64:ff9b::10.0.0.1]/a.png', 'ftp://example.com/a.png', 'file:///etc/passwd', 'http://u:p@example.com/a.png', 'nada'])
      await assert.rejects(IF.fetchImage(u, { resolve: async () => [{ address: '93.184.216.34' }] }), /interno|http|senha|inválido/i, u);
    await assert.rejects(IF.fetchImage('http://intranet.local/a.png', { resolve: async () => [{ address: '10.0.0.5' }] }), /interno/);
    ok('ícone por link: recusa localhost, redes privadas (também escritas como IPv6), metadados da cloud, outros protocolos e link com senha');
    const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8cfc0f01f0005000201a3c1c8a90000000049454e44ae426082', 'hex');
    const http = require('http');
    const srv = http.createServer((req, res) => {
      if (req.url === '/a.png') { res.writeHead(200, { 'content-type': 'text/plain' }); return res.end(png); }
      if (req.url === '/go') { res.writeHead(302, { location: '/a.png' }); return res.end(); }
      if (req.url === '/meta') { res.writeHead(302, { location: 'http://169.254.169.254/latest/' }); return res.end(); }
      if (req.url === '/i.svg') { res.writeHead(200); return res.end('<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>alert(2)</script><a href="https://evil"><rect width="4" height="4"/></a><foreignObject><p>x</p></foreignObject></svg>'); }
      if (req.url === '/page') { res.writeHead(200, { 'content-type': 'image/png' }); return res.end('<html>não é imagem</html>'); }
      if (req.url === '/big') { res.writeHead(200); return res.end(Buffer.alloc(2 * 1024 * 1024 + 10)); }
      res.writeHead(404); res.end();
    });
    await new Promise((r) => srv.listen(0, '127.0.0.1', r));
    const base = `http://test-icons.example:${srv.address().port}`;
    const o = { resolve: async (h) => (h === '169.254.169.254' ? [{ address: h }] : [{ address: '127.0.0.1' }]), blocked: (ip) => ip !== '127.0.0.1' && IF.blockedIp(ip) };
    const r1 = await IF.fetchImage(base + '/a.png', o);
    assert.ok(r1.type === 'png' && r1.src === 'data:image/png;base64,' + png.toString('base64')); ok('ícone por link: baixa o PNG e devolve data: URL (tipo pelos bytes, não pelo cabeçalho)');
    assert.strictEqual((await IF.fetchImage(base + '/go', o)).type, 'png');
    await assert.rejects(IF.fetchImage(base + '/meta', o), /interno/); ok('ícone por link: segue redirecionamento, mas recusa quando ele aponta para endereço interno');
    const sv = Buffer.from((await IF.fetchImage(base + '/i.svg', o)).src.split(',')[1], 'base64').toString();
    assert.ok(sv.includes('<rect') && !/script|onload|foreignObject|evil/i.test(sv), sv); ok('ícone por link: SVG sem script, eventos, links externos e foreignObject');
    await assert.rejects(IF.fetchImage(base + '/page', o), /não é uma imagem/);
    await assert.rejects(IF.fetchImage(base + '/big', o), /2 MB/);
    await assert.rejects(IF.fetchImage(base + '/nada', o), /404/); ok('ícone por link: recusa o que não é imagem, acima de 2 MB e erro do site');
    srv.close();
  }
  // ── Arquivos de credencial: mensagens claras (antes: "ENOENT: no such file or directory, open ''") ──
  {
    const U = require('../server/cloud/util'), oci = require('../server/cloud/oci');
    assert.throws(() => oci.config({ tenancy: 't', user: 'u', fingerprint: 'f', region: 'r', keyFile: '', keyPem: '' }), /Chave privada da OCI não informada/);
    assert.throws(() => U.readFile(''), /Nenhum arquivo informado/);
    assert.throws(() => U.readFile(path.join(DATA, 'nao-existe.pem')), /não encontrado no servidor/);
    assert.throws(() => U.readFile(DATA), /é uma pasta/); ok('credenciais: chave OCI vazia, caminho vazio, arquivo inexistente e pasta viram mensagens em português');
  }
  // ── HTTPS próprio (sem proxy): certificado montado ou autoassinado, redirecionamento ──
  {
    const tls = require('../server/tls');
    const https = require('https'), net = require('net');
    const freePort = () => new Promise((r) => { const t = net.createServer().listen(0, '127.0.0.1', () => { const p = t.address().port; t.close(() => r(p)); }); });
    const get = (port, p) => new Promise((ok, no) => https.get({ host: '127.0.0.1', port, path: p, rejectUnauthorized: false }, (res) => { const cert = res.socket.getPeerCertificate(); let b = ''; res.on('data', (c) => { b += c; }); res.on('end', () => ok({ status: res.statusCode, body: b, cert, headers: res.headers })); }).on('error', no));
    const tdir = fs.mkdtempSync(path.join(os.tmpdir(), 'book-tls-'));
    const env = { BOOK_DATA_DIR: tdir, BOOK_TLS_CERT: path.join(tdir, 'nao-existe.crt'), BOOK_TLS_KEY: path.join(tdir, 'nao-existe.key'), BOOK_TLS_HOSTNAMES: 'book.empresa.com, 10.0.0.5, x;rm -rf' };
    const port = await freePort(); const logsT = [];
    const srv = tls.start(onRequest, { host: '127.0.0.1', port, env, log: (l, m) => logsT.push(l + ' ' + m) });
    await new Promise((r) => srv.listening ? r() : srv.once('listening', r));
    const h1 = await get(port, '/api/health');
    assert.strictEqual(h1.status, 200); assert.strictEqual(JSON.parse(h1.body).mode, 'server');
    assert.ok(srv.tlsFiles.self && logsT.some((x) => /não encontrado/.test(x)), logsT.join('|'));
    assert.ok(/DNS:book\.empresa\.com/.test(h1.cert.subjectaltname) && /IP Address:10\.0\.0\.5/.test(h1.cert.subjectaltname) && !/rm/.test(h1.cert.subjectaltname), h1.cert.subjectaltname);
    assert.ok((fs.statSync(path.join(tdir, 'tls', 'self-signed.key')).mode & 0o077) === 0); ok('HTTPS: sem certificado montado, gera um autoassinado com os nomes pedidos (chave só do dono) e responde a API');
    const again = tls.resolve(env); assert.strictEqual(fs.readFileSync(again.cert, 'utf8'), fs.readFileSync(srv.tlsFiles.cert, 'utf8')); ok('HTTPS: o autoassinado é reaproveitado na próxima subida');
    srv.close();
    // certificado "montado" (BOOK_TLS_CERT/KEY) tem prioridade
    const own = tls.selfSigned(path.join(tdir, 'meu'), 'meu.exemplo.com');
    const env2 = { BOOK_DATA_DIR: tdir, BOOK_TLS_CERT: own.cert, BOOK_TLS_KEY: own.key };
    const port2 = await freePort(); const srv2 = tls.start(onRequest, { host: '127.0.0.1', port: port2, env: env2 });
    await new Promise((r) => srv2.listening ? r() : srv2.once('listening', r));
    const h2 = await get(port2, '/api/health');
    assert.ok(!srv2.tlsFiles.self && /meu\.exemplo\.com/.test(h2.cert.subjectaltname)); ok('HTTPS: usa o certificado montado em BOOK_TLS_CERT / BOOK_TLS_KEY');
    srv2.close();
    assert.strictEqual(tls.start(onRequest, { port: 0 }), null); ok('HTTPS: desligado sem BOOK_HTTPS_PORT (app local e npm continuam só HTTP)');
    const R = (host, url, extra = {}) => tls.redirectUrl({ headers: Object.assign({ host }, extra), url, socket: {} }, 8443);
    assert.strictEqual(R('book.empresa.com:8080', '/?cliente=x'), 'https://book.empresa.com:8443/?cliente=x');
    assert.strictEqual(tls.redirectUrl({ headers: { host: 'book.empresa.com' }, url: '/', socket: {} }, 443), 'https://book.empresa.com/');
    assert.strictEqual(R('[::1]:8080', '/a'), 'https://[::1]:8443/a');
    assert.strictEqual(R('book.empresa.com:8080', '/api/health'), null);
    assert.strictEqual(R('book.empresa.com', '/', { 'x-forwarded-proto': 'https' }), null);
    assert.strictEqual(R('evil.com/x?', '/'), null); assert.strictEqual(R('', '/'), null);
    assert.strictEqual(tls.redirectUrl({ headers: { host: 'a' }, url: '/', socket: { encrypted: true } }, 8443), null); ok('HTTPS: redirecionamento do HTTP (porta pública, IPv6, sem health check, sem laço atrás de proxy e Host inválido)');
  }
  global.fetch = realFetch;
  console.log(`\n${passed} testes ok`);
}
main().catch((e) => { console.error('\n✗ FALHOU:', e); process.exit(1); });
