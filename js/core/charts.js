/* ═══ Gráficos em SVG (sem bibliotecas) ═══
 * BT.charts.svg({ kind, labels, series:[{name, values}], width, height, showValues, legend, unit, max, rowH })
 *   rowH (opcional): altura de cada linha nas barras horizontais (padrão 22). A apresentação usa para o gráfico
 *   ocupar o espaço do slide em vez de virar uma faixa fina.
 *   kind: 'column' | 'bar' | 'line' | 'pie' | 'donut' | 'area' | 'stacked' | 'stacked100'
 *       | 'combo' (última série em linha, eixo da direita) | 'gauge' (max = topo do medidor)
 *       | 'treemap' | 'radar'
 * O SVG é autocontido (estilos inline), então funciona no preview, no PDF, no HTML e,
 * convertido em PNG, no Word.
 */
(function (BT) {
  const PALETTE = ['#5E3FE1', '#86D2EF', '#322490', '#DC5282', '#00a383', '#f0b429', '#8D92A7', '#7c5ef7', '#3c9cc4', '#B7BCD1'];
  const FONT = "Poppins,'Segoe UI',Arial,sans-serif";
  const MONO = "Consolas,'Courier New',monospace";
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const fmt = (n) => (Math.abs(n) >= 1000 ? n.toLocaleString('pt-BR', { maximumFractionDigits: 0 }) : (Math.round(n * 10) / 10).toLocaleString('pt-BR'));
  /** "1.234,5" → 1234.5 · "37.6%" → 37.6 · "500 GB" → 500 */
  const num = (v) => {
    let s = String(v ?? '').trim();
    if (/,\d+\s*\D*$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
    const n = parseFloat(s.replace(/[^\d.-]/g, ''));
    return isNaN(n) ? 0 : n;
  };
  const trunc = (s, n) => (String(s).length > n ? String(s).slice(0, n - 1) + '…' : String(s));
  const color = (i, s) => (s && s.color) || PALETTE[i % PALETTE.length];

  /** Escala "bonita" para o eixo Y. */
  function niceMax(v) {
    if (v <= 0) return 1;
    const p = Math.pow(10, Math.floor(Math.log10(v)));
    const m = v / p;
    return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p;
  }

  function legendHtml(series, x, y) {
    return series.map((s, i) => `<g transform="translate(${x + i * 130},${y})"><rect width="10" height="10" rx="2" fill="${color(i, s)}"/><text x="15" y="9" font-size="10" fill="#5a6280" font-family="${FONT}">${esc(trunc(s.name, 18))}</text></g>`).join('');
  }

  function column(o) {
    const { labels, series, width: W, height: H } = o;
    const multi = series.length > 1;
    const top = multi && o.legend ? 30 : 16, right = 12;
    const rotate = labels.length > 6 || labels.some((l) => String(l).length > 10);
    // rótulos inclinados (-35°) crescem para a esquerda e para baixo: reserva espaço para o
    // primeiro rótulo não sair do SVG (antes "Backups de volume" aparecia cortado no export)
    const textW = (l) => trunc(l, 22).length * 5.6; // ~largura em px da fonte 9
    const C35 = Math.cos((35 * Math.PI) / 180), S35 = Math.sin((35 * Math.PI) / 180);
    let left = 40;
    if (rotate && labels.length) {
      const gw0 = (W - left - right) / labels.length;
      labels.forEach((l, i) => { left = Math.max(left, Math.ceil(textW(l) * C35 - gw0 * (i + 0.5) + 6)); });
      left = Math.min(left, Math.round(W * 0.3));
    }
    const bottom = rotate ? Math.min(Math.round(H * 0.45), Math.max(40, Math.ceil(Math.max(...labels.map(textW)) * S35 + 22))) : 30;
    const ch = H - top - bottom, cw = W - left - right;
    const max = niceMax(Math.max(0, ...series.flatMap((s) => s.values.map(num))));
    const gw = cw / Math.max(1, labels.length);
    const bw = Math.max(4, Math.min(42, (gw * 0.7) / series.length));
    let g = '';
    for (let i = 0; i <= 4; i++) {
      const y = top + ch - (ch * i) / 4;
      g += `<line x1="${left}" x2="${W - right}" y1="${y}" y2="${y}" stroke="#eceef6"/><text x="${left - 6}" y="${y + 3}" font-size="9" text-anchor="end" fill="#9098b8" font-family="${MONO}">${fmt((max * i) / 4)}</text>`;
    }
    labels.forEach((l, li) => {
      const gx = left + gw * li + (gw - bw * series.length) / 2;
      series.forEach((s, si) => {
        const v = num(s.values[li]); const h = (v / max) * ch;
        const x = gx + si * bw, y = top + ch - h;
        g += `<rect x="${x}" y="${y}" width="${bw - 2}" height="${Math.max(0, h)}" rx="2" fill="${color(si, s)}"/>`;
        if (o.showValues && v) g += `<text x="${x + (bw - 2) / 2}" y="${y - 3}" font-size="9" text-anchor="middle" fill="#3d4466" font-family="${MONO}">${fmt(v)}${esc(o.unit)}</text>`;
      });
      const lx = left + gw * li + gw / 2, ly = top + ch + 12;
      g += rotate
        ? `<text transform="translate(${lx},${ly}) rotate(-35)" font-size="9" text-anchor="end" fill="#5a6280" font-family="${FONT}">${esc(trunc(l, 22))}</text>`
        : `<text x="${lx}" y="${ly + 2}" font-size="9" text-anchor="middle" fill="#5a6280" font-family="${FONT}">${esc(trunc(l, 16))}</text>`;
    });
    if (multi && o.legend) g += legendHtml(series, left, 6);
    return g;
  }

  function line(o) {
    const { labels, series, width: W, height: H } = o;
    const top = series.length > 1 && o.legend ? 30 : 16, left = 40, right = 30, bottom = 30; // right: o último rótulo é centralizado no ponto
    const ch = H - top - bottom, cw = W - left - right;
    const max = niceMax(Math.max(0, ...series.flatMap((s) => s.values.map(num))));
    const step = labels.length > 1 ? cw / (labels.length - 1) : 0;
    let g = '';
    for (let i = 0; i <= 4; i++) {
      const y = top + ch - (ch * i) / 4;
      g += `<line x1="${left}" x2="${W - right}" y1="${y}" y2="${y}" stroke="#eceef6"/><text x="${left - 6}" y="${y + 3}" font-size="9" text-anchor="end" fill="#9098b8" font-family="${MONO}">${fmt((max * i) / 4)}</text>`;
    }
    const every = Math.ceil(labels.length / maxTicks(cw));
    labels.forEach((l, i) => { if (i % every === 0) g += `<text x="${left + step * i}" y="${top + ch + 16}" font-size="9" text-anchor="middle" fill="#5a6280" font-family="${FONT}">${esc(trunc(l, 10))}</text>`; });
    series.forEach((s, si) => {
      const pts = s.values.map((v, i) => [left + step * i, top + ch - (num(v) / max) * ch]);
      const c = color(si, s);
      if (series.length === 1) g += `<path d="M${pts.map((p) => p.join(',')).join(' L')} L${pts[pts.length - 1][0]},${top + ch} L${left},${top + ch} Z" fill="${c}" opacity=".08"/>`;
      g += `<polyline points="${pts.map((p) => p.join(',')).join(' ')}" fill="none" stroke="${c}" stroke-width="2" stroke-linejoin="round"/>`;
      pts.forEach((p, i) => {
        g += `<circle cx="${p[0]}" cy="${p[1]}" r="2.6" fill="#fff" stroke="${c}" stroke-width="1.6"/>`;
        if (o.showValues && labels.length <= 14 && num(s.values[i])) g += `<text x="${p[0]}" y="${p[1] - 6}" font-size="8.5" text-anchor="middle" fill="#3d4466" font-family="${MONO}">${fmt(num(s.values[i]))}</text>`;
      });
    });
    if (series.length > 1 && o.legend) g += legendHtml(series, left, 6);
    return g;
  }

  /** Barras horizontais com trilho (estilo "distribuição" do book). */
  /** Barras horizontais com várias séries (ex.: mês anterior × mês atual): uma barra fina por série em cada rótulo. */
  function barMulti(o) {
    const W = o.width, n = o.series.length, barH = 7, gap = 3, rowH = Math.max(22, n * (barH + gap) + 8, o.rowH || 0);
    const labelW = Math.min(220, W * 0.36), tw = W - labelW - 60, top = o.legend ? 26 : 6;
    const max = Math.max(1, ...o.series.flatMap((s) => s.values.map(num)));
    let g = o.legend ? legendHtml(o.series, 0, 4) : '';
    o.labels.forEach((l, i) => {
      const y = top + i * rowH;
      g += `<text x="0" y="${y + rowH / 2 + 3}" font-size="10" fill="#3d4466" font-family="${FONT}">${esc(trunc(l, fitChars(labelW, 34)))}</text>`;
      o.series.forEach((s, si) => {
        const v = num(s.values[i]), by = y + (rowH - n * (barH + gap) - 8) / 2 + 4 + si * (barH + gap);
        g += `<rect x="${labelW}" y="${by}" width="${tw}" height="${barH}" rx="3.5" fill="#eeeef8"/>`;
        g += `<rect x="${labelW}" y="${by}" width="${v > 0 ? Math.max(3, (v / max) * tw) : 0}" height="${barH}" rx="3.5" fill="${color(si, s)}"/>`;
        if (o.showValues) g += `<text x="${W}" y="${by + 7}" font-size="9.5" text-anchor="end" fill="#8890b0" font-family="${MONO}">${fmt(v)}${esc(o.unit)}</text>`;
      });
    });
    o.height = top + o.labels.length * rowH + 4;
    return g;
  }

  /** Quantos rótulos no eixo X cabem sem encostar (~44px cada); até 12, como sempre foi no book. */
  const maxTicks = (w) => Math.max(2, Math.min(12, Math.floor(w / 44)));
  /** Quantos caracteres (fonte 10) cabem na coluna de rótulos; no book (largura cheia) vale o limite de sempre. */
  const fitChars = (w, cap) => Math.max(8, Math.min(cap, Math.floor((w - 8) / 5.8)));

  function bar(o) {
    if (o.series.length > 1) return barMulti(o);
    const s = o.series[0] || { values: [] };
    const total = s.values.reduce((a, v) => a + num(v), 0) || 1;
    const max = Math.max(...s.values.map(num), 1);
    const W = o.width, rowH = Math.max(22, o.rowH || 0), labelW = Math.min(220, W * 0.36);
    // linhas mais altas (apresentação): a barra engrossa até 16 e o texto fica no meio da linha
    const bh = Math.min(16, 7 + (rowH - 22) * 0.3), pad = (rowH - 22) / 2;
    let g = '';
    o.labels.forEach((l, i) => {
      const v = num(s.values[i]); const y = 8 + i * rowH + pad;
      const tw = W - labelW - 90, by = y + 6.5 - bh / 2;
      g += `<text x="0" y="${y + 10}" font-size="10" fill="#3d4466" font-family="${FONT}">${esc(trunc(l, fitChars(labelW, 34)))}</text>`;
      g += `<rect x="${labelW}" y="${by}" width="${tw}" height="${bh}" rx="${bh / 2}" fill="#eeeef8"/>`;
      g += `<rect x="${labelW}" y="${by}" width="${Math.max(3, (v / max) * tw)}" height="${bh}" rx="${bh / 2}" fill="${color(o.series.length > 1 ? 0 : i, o.series.length > 1 ? s : null)}"/>`;
      g += `<text x="${W}" y="${y + 10}" font-size="9.5" text-anchor="end" fill="#8890b0" font-family="${MONO}">${fmt(v)}${esc(o.unit)} (${Math.round((v / total) * 100)}%)</text>`;
    });
    o.height = 16 + o.labels.length * rowH;
    return g;
  }

  function pie(o, donut) {
    const s = o.series[0] || { values: [] };
    // valores alinhados aos rótulos (série mais curta/longa vira 0/é ignorada) e sem fatias negativas
    const vals = o.labels.map((_, i) => Math.max(0, num((s.values || [])[i])));
    const total = vals.reduce((a, b) => a + b, 0) || 1;
    // estreito (gráfico dividindo o slide): a legenda vai para baixo da pizza em vez de ficar espremida ao lado
    const H = o.height, W = o.width, n = Math.min(o.labels.length, 8);
    const stack = W - (Math.min(H / 2 - 10, 110) * 2 + 44) < 170;
    const R = stack ? Math.max(30, Math.min((W - 28) / 2, (H - n * 18 - 30) / 2, 110)) : Math.min(H / 2 - 10, 110);
    const cx = stack ? W / 2 : R + 14, cy = stack ? Math.max(R + 10, (H - (R * 2 + 16 + n * 18)) / 2 + R) : H / 2;
    let a0 = -Math.PI / 2, g = '';
    vals.forEach((v, i) => {
      if (!v) return;
      const a1 = a0 + (v / total) * Math.PI * 2;
      const large = a1 - a0 > Math.PI ? 1 : 0;
      const p = (a, r) => [cx + r * Math.cos(a), cy + r * Math.sin(a)];
      const [x0, y0] = p(a0, R), [x1, y1] = p(a1, R);
      const d = v === total ? `M${cx - R},${cy} a${R},${R} 0 1,0 ${R * 2},0 a${R},${R} 0 1,0 ${-R * 2},0` : `M${cx},${cy} L${x0},${y0} A${R},${R} 0 ${large} 1 ${x1},${y1} Z`;
      g += `<path d="${d}" fill="${color(i)}" stroke="#fff" stroke-width="1.5"/>`;
      if (o.showValues && v / total >= 0.06 && !donut) { const [tx, ty] = p((a0 + a1) / 2, R * 0.62); g += `<text x="${tx}" y="${ty + 3}" font-size="9.5" font-weight="700" text-anchor="middle" fill="#fff" font-family="${MONO}">${Math.round((v / total) * 100)}%</text>`; }
      a0 = a1;
    });
    if (donut) g += `<circle cx="${cx}" cy="${cy}" r="${R * 0.58}" fill="#fff"/><text x="${cx}" y="${cy + 2}" font-size="20" font-weight="800" text-anchor="middle" fill="#171C37" font-family="${FONT}">${fmt(total)}</text><text x="${cx}" y="${cy + 16}" font-size="8" text-anchor="middle" fill="#9098b8" font-family="${MONO}" letter-spacing="1">TOTAL</text>`;
    const lx = stack ? 8 : cx + R + 30;
    const rows = stack ? n : Math.min(o.labels.length, Math.floor((H - 10) / 18));
    const chars = fitChars(W - lx - 16 - 70, 30);
    o.labels.slice(0, rows).forEach((l, i) => {
      const y = stack ? cy + R + 16 + i * 18 : cy - (rows * 18) / 2 + i * 18 + 4;
      g += `<rect x="${lx}" y="${y}" width="10" height="10" rx="2" fill="${color(i)}"/><text x="${lx + 16}" y="${y + 9}" font-size="10" fill="#3d4466" font-family="${FONT}">${esc(trunc(l, chars))}</text><text x="${o.width}" y="${y + 9}" font-size="9.5" text-anchor="end" fill="#8890b0" font-family="${MONO}">${fmt(vals[i])}${esc(o.unit)} · ${Math.round((vals[i] / total) * 100)}%</text>`;
    });
    return g;
  }

  /* ── Novos tipos (v7.7): área, empilhado, 100%, combinado, medidor, treemap e radar ── */
  const LBL = (x, y, t, o = {}) => `<text x="${x}" y="${y}" font-size="${o.size || 9}" text-anchor="${o.anchor || 'middle'}" fill="${o.fill || '#5a6280'}" font-family="${o.mono ? MONO : FONT}"${o.weight ? ` font-weight="${o.weight}"` : ''}>${esc(t)}</text>`;
  function gridY(left, right, W, top, ch, max, side = 'left', unit = '') {
    let g = '';
    for (let i = 0; i <= 4; i++) {
      const y = top + ch - (ch * i) / 4;
      if (side === 'left') g += `<line x1="${left}" x2="${W - right}" y1="${y}" y2="${y}" stroke="#eceef6"/>`;
      g += side === 'left'
        ? LBL(left - 6, y + 3, fmt((max * i) / 4) + unit, { anchor: 'end', fill: '#9098b8', mono: true })
        : LBL(W - right + 6, y + 3, fmt((max * i) / 4) + unit, { anchor: 'start', fill: '#9098b8', mono: true });
    }
    return g;
  }
  function catLabels(labels, left, gw, y) {
    const every = Math.ceil(labels.length / maxTicks(gw * labels.length));
    return labels.map((l, i) => (i % every ? '' : LBL(left + gw * i + gw / 2, y, trunc(l, labels.length > 8 ? 9 : 14)))).join('');
  }

  /** Área: como a linha, com o espaço sob cada série preenchido (sem empilhar). */
  function area(o) {
    const { labels, series, width: W, height: H } = o;
    const top = series.length > 1 && o.legend ? 30 : 16, left = 40, right = 30, bottom = 30;
    const ch = H - top - bottom, cw = W - left - right;
    const max = niceMax(Math.max(0, ...series.flatMap((s) => s.values.map(num))));
    const step = labels.length > 1 ? cw / (labels.length - 1) : 0;
    let g = gridY(left, right, W, top, ch, max);
    const every = Math.ceil(labels.length / maxTicks(cw));
    labels.forEach((l, i) => { if (i % every === 0) g += LBL(left + step * i, top + ch + 16, trunc(l, 10)); });
    series.forEach((s, si) => {
      const pts = labels.map((_, i) => [left + step * i, top + ch - (num(s.values[i]) / max) * ch]);
      const c = color(si, s);
      g += `<path d="M${left},${top + ch} L${pts.map((p) => p.join(',')).join(' L')} L${pts[pts.length - 1][0]},${top + ch} Z" fill="${c}" opacity="${series.length > 1 ? 0.22 : 0.28}"/>`;
      g += `<polyline points="${pts.map((p) => p.join(',')).join(' ')}" fill="none" stroke="${c}" stroke-width="2" stroke-linejoin="round"/>`;
      if (o.showValues && series.length === 1 && labels.length <= 14) pts.forEach((p, i) => { const v = num(s.values[i]); if (v) g += LBL(p[0], p[1] - 6, fmt(v), { size: 8.5, fill: '#3d4466', mono: true }); });
    });
    if (series.length > 1 && o.legend) g += legendHtml(series, left, 6);
    return g;
  }

  /** Colunas empilhadas: uma coluna por rótulo, cada série é um pedaço; o total vai no topo. */
  function stacked(o) {
    const { labels, series, width: W, height: H } = o;
    const top = o.legend ? 30 : 16, left = 44, right = 12, bottom = 30;
    const ch = H - top - bottom, cw = W - left - right;
    const totals = labels.map((_, i) => series.reduce((a, s) => a + Math.max(0, num(s.values[i])), 0));
    const max = niceMax(Math.max(0, ...totals));
    const gw = cw / Math.max(1, labels.length), bw = Math.max(6, Math.min(56, gw * 0.62));
    let g = gridY(left, right, W, top, ch, max);
    labels.forEach((_, i) => {
      let y = top + ch; const x = left + gw * i + (gw - bw) / 2;
      series.forEach((s, si) => {
        const v = Math.max(0, num(s.values[i])), h = (v / max) * ch;
        if (!h) return;
        y -= h;
        g += `<rect x="${x}" y="${y}" width="${bw}" height="${h}" fill="${color(si, s)}" stroke="#fff" stroke-width=".8"/>`;
        if (o.showValues && h >= 13 && series.length > 1) g += LBL(x + bw / 2, y + h / 2 + 3, fmt(v), { size: 8.5, fill: '#fff', mono: true, weight: 700 });
      });
      if (o.showValues && totals[i]) g += LBL(x + bw / 2, y - 4, fmt(totals[i]) + o.unit, { fill: '#3d4466', mono: true });
    });
    g += catLabels(labels, left, gw, top + ch + 14);
    if (o.legend) g += legendHtml(series, left, 6);
    return g;
  }

  /** Barras 100%: cada rótulo é uma barra horizontal cheia, dividida pela participação de cada série. */
  function stacked100(o) {
    const { labels, series, width: W } = o;
    const top = o.legend ? 26 : 6, rowH = Math.max(24, o.rowH || 0), labelW = Math.min(200, W * 0.3), tw = W - labelW - 8;
    let g = o.legend ? legendHtml(series, 0, 4) : '';
    labels.forEach((l, i) => {
      const y = top + i * rowH + (rowH - 24) / 2, tot = series.reduce((a, s) => a + Math.max(0, num(s.values[i])), 0);
      g += LBL(0, y + 15, trunc(l, fitChars(labelW, 30)), { anchor: 'start', size: 10, fill: '#3d4466' });
      if (!tot) { g += `<rect x="${labelW}" y="${y + 4}" width="${tw}" height="15" rx="3" fill="#eeeef8"/>`; return; }
      let x = labelW;
      series.forEach((s, si) => {
        const v = Math.max(0, num(s.values[i])), w = (v / tot) * tw;
        if (!w) return;
        g += `<rect x="${x}" y="${y + 4}" width="${w}" height="15" fill="${color(si, s)}" stroke="#fff" stroke-width=".8"/>`;
        if (o.showValues && w >= 30) g += LBL(x + w / 2, y + 15, Math.round((v / tot) * 100) + '%', { size: 8.5, fill: '#fff', mono: true, weight: 700 });
        x += w;
      });
    });
    o.height = top + labels.length * rowH + 4;
    return g;
  }

  /** Combinado: as primeiras séries em colunas (eixo da esquerda) e a última em linha (eixo da direita). */
  function combo(o) {
    const { labels, series, width: W, height: H } = o;
    if (series.length < 2) return column(o);
    const bars = series.slice(0, -1), ln = series[series.length - 1], li = series.length - 1;
    const top = o.legend ? 30 : 16, left = 44, right = 44, bottom = 30;
    const ch = H - top - bottom, cw = W - left - right;
    const maxL = niceMax(Math.max(0, ...bars.flatMap((s) => s.values.map(num))));
    const maxR = niceMax(Math.max(0, ...ln.values.map(num)));
    const gw = cw / Math.max(1, labels.length), bw = Math.max(4, Math.min(40, (gw * 0.7) / bars.length));
    let g = gridY(left, right, W, top, ch, maxL) + gridY(left, right, W, top, ch, maxR, 'right');
    labels.forEach((_, i) => {
      const gx = left + gw * i + (gw - bw * bars.length) / 2;
      bars.forEach((s, si) => {
        const v = num(s.values[i]), h = (Math.max(0, v) / maxL) * ch;
        g += `<rect x="${gx + si * bw}" y="${top + ch - h}" width="${bw - 2}" height="${h}" rx="2" fill="${color(si, s)}"/>`;
        if (o.showValues && v && labels.length <= 12) g += LBL(gx + si * bw + (bw - 2) / 2, top + ch - h - 3, fmt(v), { fill: '#3d4466', mono: true, size: 8.5 });
      });
    });
    const c = color(li, ln);
    const pts = labels.map((_, i) => [left + gw * i + gw / 2, top + ch - (Math.max(0, num(ln.values[i])) / maxR) * ch]);
    g += `<polyline points="${pts.map((p) => p.join(',')).join(' ')}" fill="none" stroke="${c}" stroke-width="2.4" stroke-linejoin="round"/>`;
    pts.forEach((p, i) => {
      g += `<circle cx="${p[0]}" cy="${p[1]}" r="3" fill="#fff" stroke="${c}" stroke-width="1.8"/>`;
      if (o.showValues && labels.length <= 12 && num(ln.values[i])) g += `<text x="${p[0]}" y="${p[1] - 7}" font-size="8.5" font-weight="700" text-anchor="middle" fill="${c}" font-family="${MONO}" paint-order="stroke" stroke="#fff" stroke-width="3">${fmt(num(ln.values[i]))}</text>`;
    });
    g += catLabels(labels, left, gw, top + ch + 14);
    if (o.legend) g += legendHtml(series, left, 6);
    g += LBL(W - right + 6, top - 6, '↗ ' + trunc(ln.name || 'linha', 12), { anchor: 'end', size: 8.5, fill: c, weight: 700 });
    return g;
  }

  /** Medidor: um semicírculo por rótulo (até 4), valor da 1ª série sobre o máximo (padrão 100). */
  function gauge(o) {
    const s = o.series[0] || { values: [] };
    const n = Math.min(4, o.labels.length), W = o.width;
    const cell = W / n, R = Math.max(30, Math.min(cell / 2 - 16, o.height - 60, 120)), th = Math.max(10, R * 0.26);
    const H = Math.round(R + th / 2 + 70); o.height = H;
    const vals = o.labels.slice(0, n).map((_, i) => num(s.values[i]));
    const max = num(o.max) > 0 ? num(o.max) : /%/.test(o.unit) ? 100 : niceMax(Math.max(...vals));
    const arc = (cx, cy, r, f0, f1) => {
      const a0 = Math.PI * (1 + f0), a1 = Math.PI * (1 + f1);
      const p = (a) => `${cx + r * Math.cos(a)},${cy + r * Math.sin(a)}`;
      return `M${p(a0)} A${r},${r} 0 ${f1 - f0 > 1 ? 1 : 0} 1 ${p(a1)}`;
    };
    let g = '';
    vals.forEach((v, i) => {
      const cx = cell * i + cell / 2, cy = R + 14, r = R - th / 2, f = Math.max(0, Math.min(1, v / max));
      const c = n === 1 ? color(0, s) : color(i);
      g += `<path d="${arc(cx, cy, r, 0, 1)}" fill="none" stroke="#eceef6" stroke-width="${th}" stroke-linecap="round"/>`;
      if (f > 0) g += `<path d="${arc(cx, cy, r, 0, Math.max(f, 0.002))}" fill="none" stroke="${c}" stroke-width="${th}" stroke-linecap="round"/>`;
      g += LBL(cx, cy - 4, fmt(v) + o.unit, { size: Math.max(14, R * 0.3), weight: 800, fill: '#171C37' });
      const b = cy + th / 2;
      g += LBL(cx - r, b + 12, fmt(0), { size: 8.5, fill: '#9098b8', mono: true }) + LBL(cx + r, b + 12, fmt(max), { size: 8.5, fill: '#9098b8', mono: true });
      g += LBL(cx, b + 30, trunc(o.labels[i], Math.max(12, Math.floor(cell / 6.5))), { size: 10.5, fill: '#3d4466', weight: 600 });
      if (o.showValues) g += LBL(cx, b + 44, Math.round(f * 100) + '% do máximo', { size: 8.5, fill: '#9098b8', mono: true });
    });
    return g;
  }

  /** Treemap (squarified): retângulos proporcionais aos valores da 1ª série. */
  function treemap(o) {
    const s = o.series[0] || { values: [] };
    const W = o.width, H = o.height;
    const items = o.labels.map((l, i) => ({ l, v: num(s.values[i]), i })).filter((x) => x.v > 0).sort((a, b) => b.v - a.v);
    const total = items.reduce((a, x) => a + x.v, 0);
    if (!total) return LBL(W / 2, H / 2, 'Sem valores positivos', { fill: '#9098b8', size: 11 });
    const scale = (W * H) / total;
    const out = [];
    let rect = { x: 0, y: 0, w: W, h: H };
    const worst = (row, side) => { const sum = row.reduce((a, x) => a + x.a, 0); return Math.max(...row.map((x) => Math.max((side * side * x.a) / (sum * sum), (sum * sum) / (side * side * x.a)))); };
    const lay = (row) => {
      const sum = row.reduce((a, x) => a + x.a, 0);
      if (rect.w >= rect.h) { const w = sum / rect.h; let y = rect.y; row.forEach((x) => { const h = x.a / w; out.push(Object.assign(x, { x: rect.x, y, w, h })); y += h; }); rect = { x: rect.x + w, y: rect.y, w: rect.w - w, h: rect.h }; }
      else { const h = sum / rect.w; let x0 = rect.x; row.forEach((x) => { const w = x.a / h; out.push(Object.assign(x, { x: x0, y: rect.y, w, h })); x0 += w; }); rect = { x: rect.x, y: rect.y + h, w: rect.w, h: rect.h - h }; }
    };
    let row = [];
    items.map((x) => Object.assign(x, { a: x.v * scale })).forEach((x) => {
      const side = Math.min(rect.w, rect.h);
      if (!row.length || worst(row.concat(x), side) <= worst(row, side)) row.push(x);
      else { lay(row); row = [x]; }
    });
    if (row.length) lay(row);
    let g = '';
    out.forEach((r, k) => {
      g += `<rect x="${r.x + 1}" y="${r.y + 1}" width="${Math.max(0, r.w - 2)}" height="${Math.max(0, r.h - 2)}" rx="3" fill="${color(k)}"/>`;
      if (r.w > 46 && r.h > 22) {
        const chars = Math.floor((r.w - 10) / 6);
        g += LBL(r.x + 7, r.y + 15, trunc(r.l, chars), { anchor: 'start', size: 10, weight: 600, fill: '#fff' });
        if (o.showValues && r.h > 36) g += LBL(r.x + 7, r.y + 29, `${fmt(r.v)}${o.unit} · ${Math.round((r.v / total) * 100)}%`, { anchor: 'start', size: 8.5, fill: '#fff', mono: true });
      }
    });
    return g;
  }

  /** Radar: um eixo por rótulo (mín. 3), um polígono por série. */
  function radar(o) {
    const { labels, series, width: W, height: H } = o;
    if (labels.length < 3) return column(o);
    const top = series.length > 1 && o.legend ? 24 : 0;
    const R = Math.min((H - top) / 2 - 26, W / 2 - 110), cx = W / 2, cy = top + (H - top) / 2;
    const max = niceMax(Math.max(0, ...series.flatMap((s) => s.values.map(num))));
    const n = labels.length, ang = (i) => -Math.PI / 2 + (i * 2 * Math.PI) / n;
    const pt = (i, f) => [cx + R * f * Math.cos(ang(i)), cy + R * f * Math.sin(ang(i))];
    let g = '';
    for (let k = 1; k <= 4; k++) {
      g += `<polygon points="${labels.map((_, i) => pt(i, k / 4).join(',')).join(' ')}" fill="none" stroke="#e3e6f1"/>`;
      g += LBL(cx + 3, cy - (R * k) / 4 + 3, fmt((max * k) / 4), { anchor: 'start', size: 8, fill: '#a3a9c4', mono: true });
    }
    labels.forEach((l, i) => {
      const [x, y] = pt(i, 1), [tx, ty] = pt(i, 1.1), c = Math.cos(ang(i));
      g += `<line x1="${cx}" y1="${cy}" x2="${x}" y2="${y}" stroke="#e3e6f1"/>`;
      g += LBL(tx, ty + 3, trunc(l, 18), { anchor: Math.abs(c) < 0.2 ? 'middle' : c > 0 ? 'start' : 'end', size: 9.5, fill: '#3d4466' });
    });
    series.forEach((s, si) => {
      const c = color(si, s), pts = labels.map((_, i) => pt(i, Math.max(0, num(s.values[i])) / max));
      g += `<polygon points="${pts.map((p) => p.join(',')).join(' ')}" fill="${c}" fill-opacity=".18" stroke="${c}" stroke-width="2" stroke-linejoin="round"/>`;
      pts.forEach((p) => { g += `<circle cx="${p[0]}" cy="${p[1]}" r="2.6" fill="#fff" stroke="${c}" stroke-width="1.6"/>`; });
      if (o.showValues && series.length === 1) pts.forEach((p, i) => { const v = num(s.values[i]); if (v) g += LBL(p[0], p[1] - 6, fmt(v), { size: 8.5, fill: '#3d4466', mono: true }); });
    });
    if (series.length > 1 && o.legend) g += legendHtml(series, 10, 6);
    return g;
  }

  const KIND_FN = { area, stacked, stacked100, combo, gauge, treemap, radar };
  function svg(spec) {
    const o = Object.assign({ kind: 'column', labels: [], series: [], width: 640, height: 260, showValues: true, legend: true, unit: '' }, spec);
    o.series = (o.series || []).filter((s) => s && Array.isArray(s.values));
    if (!o.labels.length || !o.series.length) return `<svg xmlns="http://www.w3.org/2000/svg" width="${o.width}" height="60" viewBox="0 0 ${o.width} 60"><text x="${o.width / 2}" y="34" font-size="11" text-anchor="middle" fill="#9098b8" font-family="${FONT}">Sem dados para o gráfico</text></svg>`;
    let body;
    if (o.kind === 'bar') body = bar(o);
    else if (o.kind === 'line') body = line(o);
    else if (o.kind === 'pie') body = pie(o, false);
    else if (o.kind === 'donut') body = pie(o, true);
    else if (KIND_FN[o.kind]) body = KIND_FN[o.kind](o);
    else body = column(o);
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${o.width}" height="${o.height}" viewBox="0 0 ${o.width} ${o.height}" style="max-width:100%;height:auto;display:block">${body}</svg>`;
  }

  const dataUri = (s) => 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(s)));
  BT.charts = { svg, dataUri, num, PALETTE, KINDS: [['column', '📊 Colunas'], ['bar', '📶 Barras'], ['line', '📈 Linha'], ['pie', '🥧 Pizza'], ['donut', '🍩 Rosca'],
    ['area', '🏔️ Área'], ['stacked', '🧱 Colunas empilhadas'], ['stacked100', '💯 Barras 100%'], ['combo', '📊📈 Colunas + linha'],
    ['gauge', '⏱️ Medidor'], ['treemap', '🔲 Treemap'], ['radar', '🕸️ Radar']] };
})(window.BT);
