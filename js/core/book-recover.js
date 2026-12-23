/* ═══ Recuperar itens escolhidos de uma versão guardada ═══
 * BT.bookRecover.plan(versão, atual) → [{ id, kind: meta|group|section|block, state: deleted|changed, where, what, details, words? }]
 *   só o que a versão tem e o book atual perdeu (excluído) ou mudou (alterado).
 * BT.bookRecover.apply(atual, versão, ids, { copy }) → quantos itens entraram. Muda o estado recebido.
 *   Excluído volta para o lugar de antes (depois do vizinho que ainda existe). Alterado troca o atual,
 *   ou, com copy, entra como bloco novo logo abaixo dele. O resto do book não muda.
 */
(function (BT) {
  const arr = (x) => (Array.isArray(x) ? x : []);
  const J = (x) => JSON.stringify(x === undefined ? null : x);
  const clone = (x) => JSON.parse(JSON.stringify(x));
  // cliente, mês, ano e área dizem qual book é este: não voltam por aqui
  const META = { subtitulo: 'Subtítulo', responsavel: 'Responsável', time: 'Equipe', ambientes: 'Ambientes', objetivo: 'Objetivo', logoCliente: 'Logo do cliente', mostrarSumario: 'Mostrar sumário', governanca: 'Governança' };

  /** Todos os blocos de uma lista, também os que estão dentro de grades: fn(bloco, lista, posição). */
  function walk(blocks, fn) { arr(blocks).forEach((b, i, l) => { if (!b) return; fn(b, l, i); if (b.type === 'grid' && b.data) arr(b.data.cells).forEach((c) => walk(c, fn)); }); }
  function index(st) {
    const groups = new Map(), sections = new Map(), blocks = new Map();
    arr(st && st.groups).forEach((g) => { if (!g) return; groups.set(g.id, g); arr(g.sections).forEach((s) => { if (!s) return; sections.set(s.id, { g, s }); walk(s.blocks, (b, list) => blocks.set(b.id, { g, s, b, list, top: list === s.blocks })); }); });
    return { groups, sections, blocks };
  }
  const nameOf = (x, d) => `${x.icon ? x.icon + ' ' : ''}${x.title || d}`;
  const n = (c, one, many) => `${c} ${c === 1 ? one : many}`;

  function plan(old, cur) {
    const A = index(old), B = index(cur), out = [], ma = (old && old.meta) || {}, mb = (cur && cur.meta) || {};
    Object.keys(META).forEach((k) => { if (J(ma[k]) !== J(mb[k]) && ma[k] != null && ma[k] !== '') out.push({ id: 'meta:' + k, kind: 'meta', state: 'changed', where: '🏷️ Capa & Cliente', what: META[k], details: typeof ma[k] === 'string' && !/^data:/.test(ma[k]) ? [`volta para: "${ma[k].slice(0, 120)}"`] : [] }); });
    arr(old && old.groups).forEach((g) => {
      if (!g) return;
      if (!B.groups.has(g.id)) {
        const secs = arr(g.sections).filter((s) => s && !B.sections.has(s.id));
        out.push({ id: 'group:' + g.id, kind: 'group', state: 'deleted', where: nameOf(g, 'Menu'), what: `Menu inteiro, com ${n(secs.length, 'seção', 'seções')}`, details: secs.slice(0, 8).map((s) => nameOf(s, 'Seção')) });
        return;
      }
      arr(g.sections).forEach((s) => {
        if (!s) return;
        const where = `${nameOf(g, 'Menu')} › ${nameOf(s, 'Seção')}`;
        if (!B.sections.has(s.id)) { out.push({ id: 'section:' + s.id, kind: 'section', state: 'deleted', where, what: `Seção inteira, com ${n(arr(s.blocks).length, 'bloco', 'blocos')}`, details: arr(s.blocks).filter(Boolean).slice(0, 8).map((b) => BT.bookDiff.blockName(b)) }); }
      });
    });
    // blocos: excluídos (de seções que ainda existem) e alterados
    arr(old && old.groups).forEach((g) => arr(g && g.sections).forEach((s) => {
      if (!s) return;
      const where = `${nameOf(g, 'Menu')} › ${nameOf(s, 'Seção')}`;
      arr(s.blocks).forEach((b) => {
        if (!b) return;
        const now = B.blocks.get(b.id);
        if (!now) { if (B.sections.has(s.id)) out.push({ id: 'block:' + b.id, kind: 'block', state: 'deleted', where, what: BT.bookDiff.blockName(b), details: [] }); return; }
        if (J(now.b) === J(b)) return;
        const c = now.b.type === b.type ? BT.bookDiff.blockChanges(now.b, b) : { details: ['tipo do bloco trocado'] };
        out.push({ id: 'block:' + b.id, kind: 'block', state: 'changed', where: now.s.id === s.id ? where : `${nameOf(now.g, 'Menu')} › ${nameOf(now.s, 'Seção')}`, what: BT.bookDiff.blockName(b), details: c.details, words: c.words });
      });
    }));
    return out;
  }

  /** Posição na lista atual logo depois do vizinho anterior que ainda existe (ou no começo). */
  function spot(oldList, i, curList) {
    for (let k = i - 1; k >= 0; k--) { const at = curList.findIndex((x) => x && oldList[k] && x.id === oldList[k].id); if (at >= 0) return at + 1; }
    return 0;
  }
  /** Cópia sem os blocos (e seções) que já existem em outro lugar do book: um id nunca aparece duas vezes. */
  function without(blocks, has) { return arr(blocks).filter((b) => b && !has(b.id)).map((b) => { if (b.type === 'grid' && b.data) b.data.cells = arr(b.data.cells).map((c) => without(c, has)); return b; }); }

  function apply(cur, old, ids, { copy = false, uid } = {}) {
    const want = new Set(ids); let count = 0;
    const id = uid || BT.uid;
    const hasBlock = (x) => index(cur).blocks.has(x);
    for (const k of Object.keys(META)) if (want.has('meta:' + k) && old.meta) { cur.meta[k] = clone(old.meta[k]); count++; }
    arr(old.groups).forEach((g, gi) => {
      if (!g) return;
      if (want.has('group:' + g.id) && !index(cur).groups.has(g.id)) {
        const I = index(cur), ng = clone(g);
        ng.sections = arr(ng.sections).filter((s) => s && !I.sections.has(s.id)); ng.sections.forEach((s) => (s.blocks = without(s.blocks, (x) => I.blocks.has(x))));
        cur.groups.splice(spot(old.groups, gi, cur.groups), 0, ng); count++;
      }
      arr(g.sections).forEach((s, si) => {
        if (!s) return;
        if (want.has('section:' + s.id)) {
          const I = index(cur), into = I.groups.get(g.id);
          if (into && !I.sections.has(s.id)) { const ns = clone(s); ns.blocks = without(ns.blocks, (x) => I.blocks.has(x)); into.sections.splice(spot(g.sections, si, into.sections), 0, ns); count++; }
        }
        arr(s.blocks).forEach((b, bi) => {
          if (!b || !want.has('block:' + b.id)) return;
          const I = index(cur), now = I.blocks.get(b.id);
          if (now) {
            const at = now.list.findIndex((x) => x && x.id === b.id), nb = clone(b);
            if (copy) { walk([nb], (x) => (x.id = id('blk'))); now.list.splice(at + 1, 0, nb); }
            else {
              // uma grade da versão pode trazer blocos que hoje estão em outro lugar do book
              const inside = new Set(); walk([now.b], (x) => inside.add(x.id));
              if (nb.type === 'grid' && nb.data) nb.data.cells = arr(nb.data.cells).map((c) => without(c, (x) => I.blocks.has(x) && !inside.has(x)));
              now.list[at] = nb;
            }
            count++;
          } else {
            const sec = I.sections.get(s.id); if (!sec) return;
            const nb = without([clone(b)], hasBlock)[0];
            sec.s.blocks.splice(spot(s.blocks, bi, sec.s.blocks), 0, nb); count++;
          }
        });
      });
    });
    return count;
  }

  BT.bookRecover = { plan, apply };
})(window.BT);
