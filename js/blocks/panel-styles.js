/* ═══ Estilos dos painéis de indicadores (backup, VMs, storage, segurança, redes, genérico) ═══
 * Um só desenho para todos os painéis: cada painel entrega um resumo ("spec") e o estilo escolhido desenha.
 *   spec = { icon, kicker, title, sub, period, gauge: { pct, label }, src,
 *            kpis: [{ label, value, foot, color, icon }], bars: [{ title, rows: [{ name, value, label, detail, color }], share, max }],
 *            insights: [{ tone: risk|warn, title, text }], notesHtml: [html já escapado] }
 *   spec.body = HTML próprio no lugar das distribuições (comparativo mensal).
 *   data.look = estilo (LOOKS) · data.accent = cor (ACCENTS). "classico" é o desenho original de cada painel (infra-panel.js).
 * CSS: css/book/book.css, a partir da marca "Estilos de painel" (sem filtros nem transparência de fundo: o PDF sai igual à tela).
 */
(function (BT) {
  const esc = BT.esc;
  const LOOKS = [
    ['destaque', 'Destaque', 'Faixa colorida com o indicador principal e ranking'],
    ['mosaico', 'Mosaico', 'Blocos coloridos com rosca e barras'],
    ['executivo', 'Executivo', 'Números grandes, linhas finas, pouco enfeite'],
    ['compacto', 'Compacto', 'Uma faixa baixa, para seções cheias'],
    ['noturno', 'Noturno', 'Fundo escuro com números em destaque e barras acesas'],
    ['classico', 'Clássico', 'O desenho original']
  ];
  // [chave, nome, cor, escura, clara]
  const ACCENTS = [
    ['roxo', 'Roxo', '#5E3FE1', '#2a1a78', '#9b83ff'], ['azul', 'Azul', '#1f6feb', '#0b2f78', '#5aa2ff'], ['petroleo', 'Petróleo', '#0e7490', '#083b4c', '#2bbcd6'],
    ['verde', 'Verde', '#0b8a5f', '#054a33', '#3ccf98'], ['laranja', 'Laranja', '#d9620b', '#7a2f05', '#ffa659'], ['vermelho', 'Vermelho', '#c23a2b', '#66160e', '#f28a7c'], ['grafite', 'Grafite', '#3d4966', '#131a2c', '#8492b4']
  ];
  const accentOf = (k) => ACCENTS.find((a) => a[0] === k) || ACCENTS[0];
  const MAX_ROWS = 8;
  const SEM = { '#16a34a': 1, '#f59e0b': 1, '#e11d48': 1 }; // cores com significado (ok, atenção, crítico) não mudam com a cor do painel
  const nf = (n) => Number(n || 0).toLocaleString('pt-BR', { maximumFractionDigits: 1 });
  const pct = (n) => nf(n) + '%';

  /** Linhas de uma distribuição: no máximo MAX_ROWS; o resto vira "Outros". */
  function rowsOf(b) {
    const rows = (b.rows || []).filter((r) => r.value > 0);
    const total = rows.reduce((n, r) => n + r.value, 0) || 1;
    const top = rows.length > MAX_ROWS ? rows.slice(0, b.share ? MAX_ROWS - 1 : MAX_ROWS) : rows, rest = rows.slice(top.length);
    const out = top.map((r) => Object.assign({}, r, { share: (r.value / total) * 100 }));
    if (rest.length && b.share) { const v = rest.reduce((n, r) => n + r.value, 0); out.push({ name: `Outros (${rest.length})`, value: v, label: b.unit ? b.unit(v) : nf(v), share: (v / total) * 100, rest: true }); }
    const max = b.max || Math.max(...out.map((r) => r.value), 1);
    return out.map((r) => Object.assign(r, { w: Math.max(2, Math.min(100, (r.value / max) * 100)) }));
  }
  /** Tons da cor do painel, do mais forte ao mais claro (rosca e faixa empilhada). */
  function shades(A, n) {
    const mix = (a, b, t) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t).toString(16).padStart(2, '0')).join('');
    return Array.from({ length: n }, (_, i) => { const t = n < 2 ? 0 : i / (n - 1); return t < 0.5 ? mix(A[3], A[2], t * 2) : mix(A[2], '#d9def0', (t - 0.5) * 1.7); });
  }
  const colorsOf = (rows, A) => { const s = shades(A, rows.length); return rows.map((r, i) => r.color || (r.rest ? '#cfd4e6' : s[i])); };

  /** Anel de progresso (0–100). */
  function ring(p, size, { track, color, text, label, sw = 11 }) {
    const r = 50 - sw / 2 - 1, L = 2 * Math.PI * r, v = Math.max(0, Math.min(100, p));
    return `<svg class="pst-ring" width="${size}" height="${size}" viewBox="0 0 100 100" role="img" aria-label="${esc(pct(v) + ' ' + label)}"><circle cx="50" cy="50" r="${r}" fill="none" stroke="${track}" stroke-width="${sw}"/>${v > 0 ? `<circle cx="50" cy="50" r="${r}" fill="none" stroke="${color}" stroke-width="${sw}" stroke-linecap="${v >= 100 ? 'butt' : 'round'}" stroke-dasharray="${(v / 100) * L} ${L}" transform="rotate(-90 50 50)"/>` : ''}<text x="50" y="56" text-anchor="middle" font-size="19" font-weight="800" fill="${text}" font-family="Poppins,Segoe UI,Arial">${esc(pct(Math.round(v)))}</text></svg>`;
  }
  function donut(rows, colors, size) {
    const r = 38, L = 2 * Math.PI * r; let off = 0;
    const arcs = rows.map((x, i) => { const len = (x.share / 100) * L; const s = `<circle cx="50" cy="50" r="${r}" fill="none" stroke="${colors[i]}" stroke-width="16" stroke-dasharray="${Math.max(0.1, len - (rows.length > 1 ? 1 : 0))} ${L}" stroke-dashoffset="${-off}" transform="rotate(-90 50 50)"/>`; off += len; return s; }).join('');
    return `<svg width="${size}" height="${size}" viewBox="0 0 100 100" aria-hidden="true">${arcs}<text x="50" y="50" text-anchor="middle" font-size="15" font-weight="800" fill="#171C37" font-family="Poppins,Segoe UI,Arial">${esc(pct(Math.round(rows[0].share)))}</text><text x="50" y="61" text-anchor="middle" font-size="7" fill="#5f6788" font-family="Poppins,Segoe UI,Arial">maior fatia</text></svg>`;
  }
  const attention = (s, icon) => {
    const l = s.insights || []; if (!l.length) return '';
    const crit = l.filter((x) => x.tone === 'risk').length;
    return `<div class="pst-box pst-att"><div class="pst-h">${icon('warn', 16, crit ? '#e11d48' : '#b45309')}Pontos de atenção <em>${l.length}</em></div><div class="pst-att-g">${l.slice(0, 6).map((x) => `<div class="${x.tone === 'risk' ? 'risk' : 'warn'}"><b>${esc(x.title)}</b><span>${esc(x.text)}</span></div>`).join('')}</div>${l.length > 6 ? `<div class="pst-more">+ ${l.length - 6} item(ns)</div>` : ''}</div>`;
  };
  const note = (s, icon) => (s.notesHtml || []).filter(Boolean).map((x) => `<div class="pst-note">${icon('info', 16)}<div>${x}</div></div>`).join('');
  const foot = (s) => (s.src ? `<div class="pst-src">${esc(s.src)}</div>` : '');
  /** Colunas do mosaico (o destaque ocupa 2): uma linha só até 6; acima disso, duas linhas cheias (o destaque ocupa 3 quando sobraria um buraco). */
  const tileCols = (n) => (n <= 6 ? `--n:${Math.max(n, 2)}` : `--n:${Math.ceil(n / 2)};--b:${n % 2 ? 3 : 2}`);
  /** Indicadores por linha: uma linha até o máximo; acima disso, duas linhas do mesmo tamanho (e não um sozinho embaixo). */
  const perRow = (n, max) => (n <= max ? n : Math.ceil(n / Math.ceil(n / max)));
  const kc = (k) => (SEM[k.color] ? ` style="--c:${k.color}"` : '');
  const badge = (s, icon) => (s.period ? `<span class="pst-per">${icon('cal', 13)}${esc(s.period)}</span>` : '');
  /** distribuições que dizem algo (uma linha só não compara nada) */
  const dists = (s) => (s.bars || []).map((b) => ({ b, rows: rowsOf(b) })).filter((x) => x.rows.length > 1 || (x.rows.length && !x.b.share));
  const ranking = ({ b, rows }) => `<div class="pst-box"><div class="pst-h">${esc(b.title)}</div>${rows.map((r, i) => `<div class="pst-rk"><i>${r.rest ? '…' : i + 1}</i><div class="pst-rk-m"><div class="pst-rk-t"><b>${esc(r.name)}</b><span>${esc(r.label)}${b.share ? `<em>${pct(r.share)}</em>` : ''}</span></div><div class="pst-tr"><span style="width:${r.w}%${r.color ? `;background:${r.color}` : ''}"></span></div>${r.detail && !b.share ? `<small>${esc(r.detail)}</small>` : ''}</div></div>`).join('')}</div>`;
  const cols = (list, html) => (list.length ? `<div class="pst-cols${list.length === 1 ? ' one' : ''}">${list.map(html).join('')}</div>` : '');

  const NIGHT = { '#16a34a': '#4ade80', '#f59e0b': '#fbbf24', '#e11d48': '#fb7185' }; // as cores com significado, claras o bastante para o fundo escuro
  const DRAW = {
    destaque(s, A, icon) {
      const lead = !s.gauge && s.kpis[0];
      const kpis = lead ? s.kpis.slice(1) : s.kpis;
      const side = s.gauge ? `<div class="pst-hero-g">${ring(s.gauge.pct, 104, { track: 'rgba(255,255,255,.22)', color: '#fff', text: '#fff', label: s.gauge.label })}<span>${esc(s.gauge.label)}</span></div>`
        : lead ? `<div class="pst-hero-n"><b>${esc(lead.value)}</b><span>${esc(lead.label)}</span></div>` : '';
      return `<div class="pst-hero"><svg class="pst-hero-bg" viewBox="0 0 700 150" preserveAspectRatio="xMaxYMid slice" aria-hidden="true"><circle cx="640" cy="10" r="120" fill="#fff" opacity=".07"/><circle cx="560" cy="150" r="80" fill="#fff" opacity=".06"/><circle cx="60" cy="170" r="90" fill="#fff" opacity=".04"/></svg>
        <div class="pst-hero-i">${icon(s.icon, 28, '#fff')}</div><div class="pst-hero-t"><div class="pst-kick">${esc(s.kicker || '')}${badge(s, icon)}</div><div class="pst-title">${esc(s.title)}</div>${s.sub ? `<div class="pst-sub">${esc(s.sub)}</div>` : ''}</div>${side}</div>
        ${kpis.length ? `<div class="pst-kpis" style="--n:${perRow(kpis.length, 5)}">${kpis.map((k) => `<div class="pst-kpi"${kc(k)}><div class="pst-kpi-i">${icon(k.icon || 'doc', 17)}</div><b>${esc(k.value)}</b><span>${esc(k.label)}</span>${k.foot ? `<small>${esc(k.foot)}</small>` : ''}</div>`).join('')}</div>` : ''}
        ${s.body || cols(dists(s), ranking)}${attention(s, icon)}${note(s, icon)}${foot(s)}`;
    },
    mosaico(s, A, icon) {
      const [first, ...rest] = s.kpis;
      const tiles = (first ? `<div class="pst-tile big">${icon(s.icon, 92, '#fff')}<span>${esc(first.label)}</span><b>${esc(first.value)}</b><small>${esc(first.foot || '')}</small></div>` : '')
        + (s.gauge ? `<div class="pst-tile gauge">${ring(s.gauge.pct, 74, { track: '#e6e8f2', color: A[2], text: '#171C37', label: s.gauge.label, sw: 12 })}<span>${esc(s.gauge.label)}</span></div>` : '')
        + rest.map((k) => `<div class="pst-tile"${kc(k)}><i>${icon(k.icon || 'doc', 16)}</i><b>${esc(k.value)}</b><span>${esc(k.label)}</span>${k.foot ? `<small>${esc(k.foot)}</small>` : ''}</div>`).join('');
      let used = false;
      const card = (x) => {
        if (!used && x.b.share && x.rows.length <= 6) {
          used = true; const c = colorsOf(x.rows, A);
          return `<div class="pst-box"><div class="pst-h">${esc(x.b.title)}</div><div class="pst-dn">${donut(x.rows, c, 116)}<div class="pst-lg">${x.rows.map((r, i) => `<div><i style="background:${c[i]}"></i><b>${esc(r.name)}</b><span>${esc(r.label)}</span></div>`).join('')}</div></div></div>`;
        }
        return `<div class="pst-box"><div class="pst-h">${esc(x.b.title)}</div>${x.rows.map((r) => `<div class="pst-mb"><b>${esc(r.name)}</b><div class="pst-tr big"><span style="width:${r.w}%${r.color ? `;background:${r.color}` : ''}"></span></div><span>${esc(r.label)}</span></div>`).join('')}</div>`;
      };
      return `<div class="pst-mh"><div>${s.kicker ? `<div class="pst-kick">${esc(s.kicker)}</div>` : ''}<div class="pst-title">${esc(s.title)}</div></div>${badge(s, icon)}</div>${tiles ? `<div class="pst-tiles" style="${tileCols((first ? 2 : 0) + (s.gauge ? 1 : 0) + rest.length)}">${tiles}</div>` : ''}${s.body || cols(dists(s), card)}${attention(s, icon)}${note(s, icon)}${foot(s)}`;
    },
    executivo(s, A, icon) {
      const ks = s.gauge ? [...s.kpis, { value: pct(Math.round(s.gauge.pct)), label: s.gauge.label }] : s.kpis;
      return `<div class="pst-eh"><div class="pst-kick">${esc([s.kicker, s.period].filter(Boolean).join('  ·  '))}</div><div class="pst-title">${esc(s.title)}</div>${s.sub ? `<div class="pst-sub">${esc(s.sub)}</div>` : ''}</div>
        ${ks.length ? `<div class="pst-ek" style="--n:${perRow(ks.length, 6)}">${ks.map((k) => `<div${kc(k)}><b>${esc(k.value)}</b><span>${esc(k.label)}</span></div>`).join('')}</div>` : ''}
        ${s.body || cols(dists(s), ({ b, rows }) => `<div class="pst-et"><div class="pst-h">${esc(b.title)}</div><table><tbody>${rows.map((r) => `<tr><td>${esc(r.name)}</td><td class="m"><div class="pst-tr thin"><span style="width:${r.w}%${r.color ? `;background:${r.color}` : ''}"></span></div></td><td class="n">${esc(r.label)}</td>${b.share ? `<td class="p">${pct(r.share)}</td>` : ''}</tr>`).join('')}</tbody></table></div>`)}
        ${attention(s, icon)}${note(s, icon)}${foot(s)}`;
    },
    noturno(s, A, icon) {
      return `<div class="pst-nh"><div class="pst-n-i">${icon(s.icon, 24)}</div><div class="pst-hero-t"><div class="pst-kick">${esc(s.kicker || '')}${badge(s, icon)}</div><div class="pst-title">${esc(s.title)}</div>${s.sub ? `<div class="pst-sub">${esc(s.sub)}</div>` : ''}</div>${s.gauge ? `<div class="pst-hero-g">${ring(s.gauge.pct, 88, { track: '#2b3352', color: A[4], text: '#fff', label: s.gauge.label, sw: 9 })}<span>${esc(s.gauge.label)}</span></div>` : ''}</div>
        ${s.kpis.length ? `<div class="pst-nk" style="--n:${perRow(s.kpis.length, 5)}">${s.kpis.map((k) => `<div${NIGHT[k.color] ? ` style="--c:${NIGHT[k.color]}"` : ''}><b>${esc(k.value)}</b><span>${esc(k.label)}</span>${k.foot ? `<small>${esc(k.foot)}</small>` : ''}</div>`).join('')}</div>` : ''}
        ${s.body || cols(dists(s), ({ b, rows }) => `<div class="pst-box"><div class="pst-h">${esc(b.title)}</div>${rows.map((r) => `<div class="pst-nr"><div><b>${esc(r.name)}</b><span>${esc(r.label)}${b.share ? `<em>${pct(r.share)}</em>` : ''}</span></div><div class="pst-tr"><span style="width:${r.w}%${r.color ? `;background:${r.color}` : ''}"></span></div></div>`).join('')}</div>`)}${attention(s, icon)}${note(s, icon)}${foot(s)}`;
    },
    // desenho clássico dos painéis que não têm um próprio (segurança, redes, genérico): mesmas peças visuais do infra-panel.js
    classico(s, A, icon) {
      const kp = s.gauge && s.kpis.length < 5 ? [...s.kpis, { value: pct(Math.round(s.gauge.pct)), label: s.gauge.label, color: '#16a34a', icon: 'check' }] : s.kpis;
      return `<div class="ipn"><div class="ipn-head"><div class="ipn-hl"><div class="ipn-hic">${icon(s.icon, 26, A[2])}</div><div>${s.kicker ? `<div class="ipn-kick">${esc([s.kicker, s.period].filter(Boolean).join(' • '))}</div>` : ''}<div class="ipn-title">${esc(s.title)}</div>${s.sub ? `<div class="ipn-sub">${esc(s.sub)}</div>` : ''}</div></div></div>
        ${kp.length ? `<div class="ipn-kpis${kp.length >= 5 ? ' k5' : ''}" style="--n:${kp.length}">${kp.map((k) => { const c = k.color || A[2]; return `<div class="ipn-kpi" style="--c:${c}"><div class="ipn-ic" style="background:${c}14;color:${c}">${icon(k.icon || 'doc', 22)}</div><div><div class="ipn-l">${esc(k.label)}</div><div class="ipn-v">${esc(k.value)}</div>${k.foot ? `<div class="ipn-s">${esc(k.foot)}</div>` : ''}</div></div>`; }).join('')}</div>` : ''}
        ${s.body || cols(dists(s), ({ b, rows }) => `<div class="ipn-card pst-cc"><div class="ipn-h">${esc(b.title)}</div>${rows.map((r) => `<div class="ipn-bar"><div class="ipn-bn">${esc(r.name)}</div><div class="ipn-track"><span style="width:${r.w}%;background:${r.color || A[2]}"></span></div><div class="ipn-bv">${esc(r.label)}</div></div>`).join('')}</div>`)}${attention(s, icon)}${(s.notesHtml || []).filter(Boolean).map((x) => `<div class="ipn-note">${icon('info', 18, A[2])}<div>${x}</div></div>`).join('')}${foot(s)}</div>`;
    },
    compacto(s, A, icon) {
      const d = dists(s).find((x) => x.b.share) || null; const c = d ? colorsOf(d.rows, A) : [];
      return `<div class="pst-c1"><div class="pst-c-i">${icon(s.icon, 20, '#fff')}</div><div class="pst-c-t"><b>${esc(s.title)}</b><span>${esc([s.kicker, s.period].filter(Boolean).join(' · '))}</span></div>
        <div class="pst-c-k">${s.kpis.map((k) => `<div${kc(k)}><b>${esc(k.value)}</b><span>${esc(k.label)}</span></div>`).join('')}${s.gauge ? `<div><b>${pct(Math.round(s.gauge.pct))}</b><span>${esc(s.gauge.label)}</span></div>` : ''}</div></div>
        ${s.body || (d ? `<div class="pst-st" role="img" aria-label="${esc(d.b.title)}">${d.rows.map((r, i) => `<span style="width:${r.share}%;background:${c[i]}"></span>`).join('')}</div><div class="pst-sl"><em>${esc(d.b.title)}:</em>${d.rows.map((r, i) => `<span><i style="background:${c[i]}"></i>${esc(r.name)} <b>${esc(r.label)}</b></span>`).join('')}</div>` : '')}${foot(s)}`;
    }
  };

  BT.blocks.panelStyles = {
    LOOKS, ACCENTS, MAX_ROWS, NIGHT,
    /** HTML do painel no estilo pedido. icon(nome, tamanho, cor) vem do infra-panel.js. */
    render(spec, look, accent, icon) {
      const A = accentOf(accent);
      const s = Object.assign({ kpis: [], bars: [], insights: [], notesHtml: [] }, spec);
      return `<div class="pst pst-${DRAW[look] ? look : 'destaque'}" style="--a:${A[2]};--d:${A[3]};--l:${A[4]}">${(DRAW[look] || DRAW.destaque)(s, A, icon)}</div>`;
    }
  };
})(window.BT);
