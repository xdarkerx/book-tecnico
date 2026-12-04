/* ═══ Escala de uma pontuação do Cloud Security Score ═══
 * Cada item pode usar 0–100% (padrão) ou uma faixa própria "de X até Y" (ex.: Microsoft Secure Score em pontos,
 * risk score). Quatro faixas, da melhor para a pior, com nome e "a partir de" editáveis (ex.: Excelente ≥ 90).
 * item.scale = { pct: false, min, max, bands: [{ from, label }] × 4 } — sem scale = 0–100% com as faixas padrão.
 * Escala invertida ("quanto menor, melhor"): coloque o maior valor em "De" e o menor em "Até".
 */
(function (BT) {
  const h = BT.h;
  const COLORS = ['#1a7f5a', '#00a37a', '#d99a00', '#d64545']; // melhor → pior
  const PALE = ['#a6dcc6', '#c9eedf', '#f8e6b8', '#f6d4d4'];
  const DEF = [[90, 'Excellent'], [80, 'Good'], [60, 'Fair'], [0, 'Bad']]; // em % da escala
  const parse = (v) => { const n = parseFloat(String(v ?? '').replace(/\s/g, '').replace(',', '.').replace('%', '')); return isFinite(n) ? n : null; };
  const toN = (v, d) => { const n = parse(v); return n == null ? d : n; };
  const fmtNum = (n) => (Math.round(n * 10) / 10).toLocaleString('pt-BR');

  /** Escala resolvida do item: { pct, min, max, span, bands: [{from, label, color, pale}] } (bands da melhor para a pior). */
  function of(it) {
    const s = (it && it.scale) || {};
    const pct = s.pct !== false;
    const min = pct ? 0 : toN(s.min, 0), max = pct ? 100 : toN(s.max, 100);
    const span = (max - min) || 1;
    const bands = DEF.map(([p, label], k) => {
      const b = (s.bands || [])[k] || {};
      return { from: k === 3 ? min : toN(b.from, min + (p / 100) * span), label: String(b.label || label), color: COLORS[k], pale: PALE[k] };
    });
    return { pct, min, max, span, bands };
  }
  /** Posição 0–100 de um valor na escala (vale também para escala invertida). */
  const posIn = (sc, v) => Math.max(0, Math.min(100, ((v - sc.min) / sc.span) * 100));
  /** Valor do item (ou outro valor na escala dele); em % fica entre 0 e 100. */
  function value(it, raw = it.value) { const n = parse(raw); if (n == null) return null; return of(it).pct ? Math.max(0, Math.min(100, n)) : n; }
  function pos(it, raw) { const v = value(it, raw); return v == null ? null : posIn(of(it), v); }
  function level(it, raw) {
    const p = pos(it, raw); if (p == null) return { c: '#9098b8', t: '—' };
    const sc = of(it); const b = sc.bands.find((x) => p >= posIn(sc, x.from)) || sc.bands[3];
    return { c: b.color, t: b.label };
  }
  function text(it, raw) { const v = value(it, raw); return v == null ? '—' : fmtNum(v) + (of(it).pct ? '%' : ''); }
  /** Régua do book: faixas (da pior para a melhor), marcas e legenda. */
  function ruler(it) {
    const sc = of(it); const p = sc.bands.map((b) => posIn(sc, b.from));
    const zones = [3, 2, 1, 0].map((k) => ({ from: k === 3 ? 0 : p[k], to: k === 0 ? 100 : p[k - 1], b: sc.bands[k] }));
    const asc = sc.max >= sc.min; const intLike = sc.bands.every((b) => Number.isInteger(b.from));
    const upTo = (k) => fmtNum(intLike && asc ? sc.bands[k - 1].from - 1 : sc.bands[k - 1].from);
    const legend = sc.bands.map((b, k) => `${b.label} ${k === 3 ? (asc ? '< ' : '> ') + fmtNum(sc.bands[2].from) : k === 0 ? (asc ? '≥ ' : '≤ ') + fmtNum(b.from) : fmtNum(b.from) + '–' + upTo(k)}`).reverse();
    const marks = [[0, fmtNum(sc.min)], ...[2, 1, 0].map((k) => [p[k], fmtNum(sc.bands[k].from)]), [100, fmtNum(sc.max)]];
    return { zones, legend: legend.map((t, i) => ({ t, c: sc.bands[3 - i].color })), marks };
  }

  /** Editor da escala de um item: 0–100% ou de X até Y, e as quatro faixas (nome e a partir de). */
  function editor(it, onChange) {
    const O = BT.ui.opt;
    const box = h('details', { class: 'score-scale' });
    const sum = h('summary');
    const body = h('div', { class: 'score-scale-body' });
    // só grava o que a pessoa mudou: faixa sem "a partir de" próprio acompanha a escala (proporcional)
    const store = (patch) => { const cur = it.scale || {}; it.scale = Object.assign({ pct: cur.pct !== false, min: of(it).min, max: of(it).max }, cur, patch); };
    const setBand = (k, patch) => { const bands = [0, 1, 2, 3].map((i) => Object.assign({}, ((it.scale || {}).bands || [])[i])); Object.assign(bands[k], patch); store({ bands }); };
    const changed = (redraw) => { onChange(); drawSum(); if (redraw) draw(); };
    const drawSum = () => { const sc = of(it); sum.textContent = `📏 Escala: ${sc.pct ? '0 a 100%' : `de ${fmtNum(sc.min)} até ${fmtNum(sc.max)}`} · ` + sc.bands.slice().reverse().map((b) => b.label).join(' · '); };
    const num = (v, set, attrs) => h('input', Object.assign({ class: 'inp inp-sm', inputmode: 'decimal', value: v, oninput: (e) => { const n = parse(e.target.value); if (n != null) set(n); } }, attrs || {}));
    const fmtIn = (n) => String(Math.round(n * 10) / 10);
    // mudou De/Até: atualiza os limites mostrados das faixas proporcionais sem redesenhar (o foco fica no campo)
    const refreshBands = () => { const sc = of(it); body.querySelectorAll('.score-band').forEach((el, k) => { const inp = el.querySelector('.score-band-from input'); if (inp && document.activeElement !== inp) inp.value = fmtIn(sc.bands[k].from); }); };
    function draw() {
      body.innerHTML = '';
      const sc = of(it);
      body.append(O.group('Tipo de escala', [O.check(sc.pct, '0 a 100%', (on) => {
        // saindo do %: começa de 0 a 100 com as mesmas faixas (a pessoa ajusta)
        store({ pct: on }); changed(true);
      })]));
      if (!sc.pct) body.append(O.group('Valores da escala', [
        O.field('De', num(sc.min, (n) => { store({ min: n }); changed(); refreshBands(); }, { 'aria-label': 'Valor mínimo da escala' })),
        O.field('Até', num(sc.max, (n) => { store({ max: n }); changed(); refreshBands(); }, { 'aria-label': 'Valor máximo da escala' }))
      ], [h('div', { class: 'set-help', style: { marginTop: '6px' } }, 'Quanto menor, melhor (ex.: risk score)? Coloque o maior valor em "De" e o menor em "Até".')]));
      body.append(O.group('Faixas (da melhor para a pior)', sc.bands.map((b, k) => h('div', { class: 'score-band', style: { borderLeftColor: b.color } }, [
        h('input', { class: 'inp inp-sm', value: b.label, 'aria-label': `Nome da faixa ${k + 1}`, oninput: (e) => { setBand(k, { label: e.target.value }); changed(); } }),
        k === 3 ? h('span', { class: 'score-band-from' }, 'o restante')
          : h('label', { class: 'score-band-from' }, ['a partir de ', num(fmtIn(b.from), (n) => { setBand(k, { from: n }); changed(); }, { 'aria-label': `Faixa ${b.label}: a partir de` })])
      ]))), h('div', { class: 'set-foot', style: { marginTop: '4px' } }, h('button', { type: 'button', class: 'btn btn-ghost btn-xs', onclick: () => { delete it.scale; changed(true); } }, '↺ Voltar ao padrão (0 a 100%)')));
    }
    drawSum(); draw();
    box.append(sum, body);
    return box;
  }

  BT.blocks.scoreScale = { of, value, pos, level, text, ruler, editor, parse };
})(window.BT);
