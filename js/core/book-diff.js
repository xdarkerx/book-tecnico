/* ═══ Comparar duas versões de um book ═══
 * BT.bookDiff.diff(antes, depois) → { meta: [...], items: [...], total }
 *  meta:  campos da capa que mudaram  { label, before, after }
 *  items: o que mudou em menus, seções e blocos, na ordem do book mais novo
 *         { where, kind: added|removed|changed|moved, what, details: [texto], words?: [{ t:'='|'-'|'+', s }] }
 * Não depende da tela: usado pela janela 🕘 Histórico de versões e pelos testes.
 */
(function (BT) {
  const TYPES = { heading: 'Título', text: 'Texto', table: 'Planilha', image: 'Imagens', kpi: 'Indicadores', score: 'Security Score', chart: 'Gráfico', topology: 'Topologia',
    compare: 'Comparativo', monitor: 'Monitoramento', callout: 'Destaque', divider: 'Divisor', pagebreak: 'Quebra de página',
    'vm-panel': 'Painel de servidores', 'object-storage': 'Painel de object storage', 'backup-panel': 'Painel de backup', 'storage-health': 'Painel de storage',
    'security-panel': 'Painel de segurança', 'network-panel': 'Painel de redes', 'indicator-panel': 'Painel de indicadores' };
  const META = { cliente: 'Cliente', subtitulo: 'Subtítulo', area: 'Time', mes: 'Mês', ano: 'Ano', responsavel: 'Responsável', time: 'Equipe', ambientes: 'Ambientes', objetivo: 'Objetivo', logoCliente: 'Logo do cliente', mostrarSumario: 'Mostrar sumário' };
  const J = (x) => JSON.stringify(x === undefined ? null : x);
  // versões antigas ou importadas podem ter um campo fora do formato: a comparação não pode quebrar por isso
  const arr = (x) => (Array.isArray(x) ? x : []);
  const obj = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});
  const plain = (html) => String(html || '').replace(/<(br|\/p|\/li|\/div|\/h\d)\b[^>]*>/gi, '\n').replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
    .replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();
  const short = (s, n = 80) => { s = String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
  const shown = (v) => (typeof v === 'boolean' ? (v ? 'sim' : 'não') : /^data:/.test(String(v || '')) ? 'imagem' : short(v) || '(vazio)');

  /** Diferença palavra a palavra (LCS). Texto grande demais: devolve null (a tela mostra antes/depois). */
  function words(a, b) {
    const A = String(a).split(/(\s+)/).filter(Boolean), B = String(b).split(/(\s+)/).filter(Boolean);
    let p = 0; while (p < A.length && p < B.length && A[p] === B[p]) p++;
    let q = 0; while (q < A.length - p && q < B.length - p && A[A.length - 1 - q] === B[B.length - 1 - q]) q++;
    const a2 = A.slice(p, A.length - q), b2 = B.slice(p, B.length - q);
    if (a2.length * b2.length > 400000) return null;
    const n = a2.length, m = b2.length, L = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = a2[i] === b2[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    const out = [];
    const push = (t, s) => { const l = out[out.length - 1]; if (l && l.t === t) l.s += s; else out.push({ t, s }); };
    if (p) push('=', A.slice(0, p).join(''));
    let i = 0, j = 0;
    while (i < n && j < m) {
      if (a2[i] === b2[j]) { push('=', a2[i]); i++; j++; }
      else if (L[i + 1][j] >= L[i][j + 1]) push('-', a2[i++]);
      else push('+', b2[j++]);
    }
    while (i < n) push('-', a2[i++]);
    while (j < m) push('+', b2[j++]);
    if (q) push('=', A.slice(A.length - q).join(''));
    // "3 incidentes" → "1 incidente": junta as trocas separadas só por espaço em um "-" e um "+" (lê melhor)
    const merged = [];
    for (let k = 0; k < out.length;) {
      if (out[k].t === '=') { merged.push(out[k++]); continue; }
      let del = '', ins = '', e = k;
      while (e < out.length && (out[e].t !== '=' || (/^\s+$/.test(out[e].s) && e + 1 < out.length && out[e + 1].t !== '='))) {
        if (out[e].t === '=') { del += out[e].s; ins += out[e].s; } else if (out[e].t === '-') del += out[e].s; else ins += out[e].s;
        e++;
      }
      if (del) merged.push({ t: '-', s: del }); if (ins) merged.push({ t: '+', s: ins });
      k = e;
    }
    // trechos iguais longos viram "…" (a tela mostra só o entorno do que mudou)
    return merged.map((x) => (x.t === '=' && x.s.length > 160 ? { t: '=', s: x.s.slice(0, 60) + ' … ' + x.s.slice(-60) } : x));
  }

  function index(st) {
    const groups = new Map(), sections = new Map(), blocks = new Map();
    arr(st && st.groups).forEach((g, gi) => {
      if (!g || typeof g !== 'object') return;
      groups.set(g.id, { g, gi });
      arr(g.sections).forEach((s, si) => {
        if (!s || typeof s !== 'object') return;
        sections.set(s.id, { g, s, gi, si });
        arr(s.blocks).forEach((b, bi) => { if (b && typeof b === 'object') blocks.set(b.id, { g, s, b, bi }); });
      });
    });
    return { groups, sections, blocks };
  }
  const whereOf = (x) => `${x.g.icon ? x.g.icon + ' ' : ''}${x.g.title || 'Menu'} › ${x.s.icon ? x.s.icon + ' ' : ''}${x.s.title || 'Seção'}`;
  const blockName = (b) => { const t = TYPES[b.type] || b.type; const title = b.data && (b.data.title || b.data.text); return title && typeof title === 'string' ? `${t} "${short(plain(title), 50)}"` : t; };

  /** O que mudou dentro de um bloco do mesmo tipo. */
  function blockChanges(a, b) {
    const da = obj(a.data), db = obj(b.data), details = [];
    let wordsOut;
    if ((a.include !== false) !== (b.include !== false)) details.push(b.include === false ? 'passou a ficar fora do book' : 'voltou a entrar no book');
    if (J(da.title) !== J(db.title) && (da.title || db.title)) details.push(`título: "${shown(da.title)}" → "${shown(db.title)}"`);
    const txtKey = ['html', 'text', 'body'].find((k) => typeof da[k] === 'string' || typeof db[k] === 'string');
    if (txtKey && J(da[txtKey]) !== J(db[txtKey])) {
      const ta = plain(da[txtKey]), tb = plain(db[txtKey]);
      if (ta !== tb) { wordsOut = words(ta, tb); if (!wordsOut) details.push(`texto alterado (${ta.length} → ${tb.length} caracteres)`); }
      else details.push('formatação do texto alterada');
    }
    if (a.type === 'table' || Array.isArray(da.rows) || Array.isArray(db.rows)) {
      const ra = arr(da.rows), rb = arr(db.rows);
      const ca = arr(da.columns).map((c) => c && (c.name || c)), cb = arr(db.columns).map((c) => c && (c.name || c));
      if (J(ca) !== J(cb)) details.push(`colunas: ${ca.length} → ${cb.length}${ca.length === cb.length ? ' (nomes alterados)' : ''}`);
      if (ra.length !== rb.length) details.push(`linhas: ${ra.length} → ${rb.length}`);
      let cells = 0; for (let i = 0; i < Math.min(ra.length, rb.length); i++) if (J(ra[i]) !== J(rb[i])) cells++;
      if (cells) details.push(`${cells} linha(s) com valores alterados`);
    }
    if (Array.isArray(da.items) || Array.isArray(db.items)) {
      const ia = arr(da.items), ib = arr(db.items);
      if (ia.length !== ib.length) details.push(`itens: ${ia.length} → ${ib.length}`);
      for (let i = 0; i < Math.min(ia.length, ib.length) && details.length < 12; i++) {
        const x = obj(ia[i]), y = obj(ib[i]);
        if (J(x) === J(y)) continue;
        const nm = shown(y.label || y.name || x.label || x.name || `item ${i + 1}`);
        if (J(x.value) !== J(y.value)) details.push(`${nm}: ${shown(x.value)} → ${shown(y.value)}`);
        else details.push(`${nm}: alterado`);
      }
    }
    if (Array.isArray(da.images) || Array.isArray(db.images)) {
      const ia = arr(da.images), ib = arr(db.images);
      if (ia.length !== ib.length) details.push(`imagens: ${ia.length} → ${ib.length}`);
      else if (J(ia.map((x) => x && x.src)) !== J(ib.map((x) => x && x.src))) details.push('imagem trocada');
      else if (J(ia) !== J(ib)) details.push('legendas alteradas');
    }
    if (!details.length && !wordsOut) details.push('conteúdo alterado');
    return { details, words: wordsOut };
  }

  function diff(before, after) {
    const A = index(before), B = index(after), items = [], meta = [];
    const ma = obj(before && before.meta), mb = obj(after && after.meta);
    for (const [k, lbl] of Object.entries(META)) if (J(ma[k]) !== J(mb[k]) && (ma[k] || mb[k])) meta.push({ label: lbl, before: shown(ma[k]), after: shown(mb[k]) });
    const ga = obj(ma.governanca), gb = obj(mb.governanca);
    for (const k of new Set([...Object.keys(ga), ...Object.keys(gb)])) if (J(ga[k]) !== J(gb[k]) && (ga[k] || gb[k])) meta.push({ label: 'Governança: ' + k, before: shown(ga[k]), after: shown(gb[k]) });

    // menus
    for (const [id, x] of B.groups) {
      const o = A.groups.get(id), name = `${x.g.icon || ''} ${x.g.title || 'Menu'}`.trim();
      if (!o) items.push({ where: name, kind: 'added', what: 'Menu criado', details: [] });
      else {
        const d = [];
        if ((o.g.title || '') !== (x.g.title || '')) d.push(`nome: "${short(o.g.title)}" → "${short(x.g.title)}"`);
        if ((o.g.include !== false) !== (x.g.include !== false)) d.push(x.g.include === false ? 'passou a ficar fora do book' : 'voltou a entrar no book');
        if (o.gi !== x.gi && d.length === 0 && A.groups.size === B.groups.size) d.push(`posição: ${o.gi + 1}º → ${x.gi + 1}º`);
        if (d.length) items.push({ where: name, kind: 'changed', what: 'Menu', details: d });
      }
    }
    for (const [id, x] of A.groups) if (!B.groups.has(id)) items.push({ where: `${x.g.icon || ''} ${x.g.title || 'Menu'}`.trim(), kind: 'removed', what: `Menu excluído (com ${arr(x.g.sections).length} seção(ões))`, details: [] });

    // seções
    for (const [id, x] of B.sections) {
      const o = A.sections.get(id);
      if (!o) { items.push({ where: whereOf(x), kind: 'added', what: `Seção criada (${arr(x.s.blocks).length} bloco(s))`, details: [] }); continue; }
      const d = [];
      if ((o.s.title || '') !== (x.s.title || '')) d.push(`nome: "${short(o.s.title)}" → "${short(x.s.title)}"`);
      if ((o.s.include !== false) !== (x.s.include !== false)) d.push(x.s.include === false ? 'passou a ficar fora do book' : 'voltou a entrar no book');
      if (o.g.id !== x.g.id) items.push({ where: whereOf(x), kind: 'moved', what: 'Seção movida', details: [`de ${whereOf(o)}`] });
      if (d.length) items.push({ where: whereOf(x), kind: 'changed', what: 'Seção', details: d });
    }
    for (const [id, x] of A.sections) if (!B.sections.has(id)) items.push({ where: whereOf(x), kind: 'removed', what: `Seção excluída (com ${arr(x.s.blocks).length} bloco(s))`, details: [] });

    // blocos
    for (const [id, x] of B.blocks) {
      const o = A.blocks.get(id);
      if (!o) { items.push({ where: whereOf(x), kind: 'added', what: blockName(x.b) + ' adicionado', details: [] }); continue; }
      if (o.s.id !== x.s.id) items.push({ where: whereOf(x), kind: 'moved', what: blockName(x.b) + ' movido', details: [`de ${whereOf(o)}`] });
      if (J(o.b) === J(x.b)) continue;
      if (o.b.type !== x.b.type) { items.push({ where: whereOf(x), kind: 'changed', what: blockName(x.b), details: ['tipo do bloco trocado'] }); continue; }
      const c = blockChanges(o.b, x.b);
      items.push({ where: whereOf(x), kind: 'changed', what: blockName(x.b), details: c.details, words: c.words });
    }
    for (const [id, x] of A.blocks) if (!B.blocks.has(id) && B.sections.has(x.s.id)) items.push({ where: whereOf(x), kind: 'removed', what: blockName(x.b) + ' excluído', details: [] });
    return { meta, items, total: meta.length + items.length };
  }

  BT.bookDiff = { diff, words, plain, blockName, blockChanges };
})(window.BT);
