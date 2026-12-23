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
    ['executivo', 'Executivo', 'Relatório formal: número principal, régua de indicadores e tabelas com posição'],
    ['compacto', 'Compacto', 'Cabeçalho colorido, indicadores com ícone e distribuições em faixas'],
    ['noturno', 'Noturno', 'Fundo escuro com brilho, ícones, rosca e barras acesas'],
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

  /** Valor do indicador: a unidade fica menor e junto do número ("480,0 GB" não quebra em duas linhas); valor comprido encolhe. */
  function val(v) {
    v = String(v == null ? '' : v); const m = /^([\d.,]+)\s?([a-zA-Z%]{1,4})$/.exec(v), n = m ? m[1].length + m[2].length * 0.6 : v.length;
    return `<bdi class="pst-v${n > 9 ? ' xs' : n > 6 ? ' s' : ''}">${m ? `${esc(m[1])}<u>${esc(m[2])}</u>` : esc(v)}</bdi>`;
  }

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
  /** O mesmo para o fundo escuro: do mais claro ao mais apagado. */
  const nightColors = (rows, A) => { const mix = (a, b, t) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t).toString(16).padStart(2, '0')).join(''); return rows.map((r, i) => NIGHT[r.color] || r.color || (r.rest ? '#4a5377' : i === 0 ? A[4] : mix(A[2], '#c9d0ea', Math.min(0.8, (i - 1) * 0.28)))); };
  const colorsOf = (rows, A) => { const s = shades(A, rows.length); return rows.map((r, i) => r.color || (r.rest ? '#cfd4e6' : s[i])); };

  /** Anel de progresso (0–100). */
  function ring(p, size, { track, color, text, label, sw = 11 }) {
    const r = 50 - sw / 2 - 1, L = 2 * Math.PI * r, v = Math.max(0, Math.min(100, p));
    return `<svg class="pst-ring" width="${size}" height="${size}" viewBox="0 0 100 100" role="img" aria-label="${esc(pct(v) + ' ' + label)}"><circle cx="50" cy="50" r="${r}" fill="none" stroke="${track}" stroke-width="${sw}"/>${v > 0 ? `<circle cx="50" cy="50" r="${r}" fill="none" stroke="${color}" stroke-width="${sw}" stroke-linecap="${v >= 100 ? 'butt' : 'round'}" stroke-dasharray="${(v / 100) * L} ${L}" transform="rotate(-90 50 50)"/>` : ''}<text x="50" y="56" text-anchor="middle" font-size="19" font-weight="800" fill="${text}" font-family="Poppins,Segoe UI,Arial">${esc(pct(Math.round(v)))}</text></svg>`;
  }
  function donut(rows, colors, size, fg = '#171C37', sub = '#5f6788') {
    const r = 38, L = 2 * Math.PI * r; let off = 0;
    const arcs = rows.map((x, i) => { const len = (x.share / 100) * L; const s = `<circle cx="50" cy="50" r="${r}" fill="none" stroke="${colors[i]}" stroke-width="16" stroke-dasharray="${Math.max(0.1, len - (rows.length > 1 ? 1 : 0))} ${L}" stroke-dashoffset="${-off}" transform="rotate(-90 50 50)"/>`; off += len; return s; }).join('');
    return `<svg width="${size}" height="${size}" viewBox="0 0 100 100" aria-hidden="true">${arcs}<text x="50" y="50" text-anchor="middle" font-size="15" font-weight="800" fill="${fg}" font-family="Poppins,Segoe UI,Arial">${esc(pct(Math.round(rows[0].share)))}</text><text x="50" y="61" text-anchor="middle" font-size="7" fill="${sub}" font-family="Poppins,Segoe UI,Arial">maior fatia</text></svg>`;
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
        : lead ? `<div class="pst-hero-n"><b>${val(lead.value)}</b><span>${esc(lead.label)}</span></div>` : '';
      return `<div class="pst-hero"><svg class="pst-hero-bg" viewBox="0 0 700 150" preserveAspectRatio="xMaxYMid slice" aria-hidden="true"><circle cx="640" cy="10" r="120" fill="#fff" opacity=".07"/><circle cx="560" cy="150" r="80" fill="#fff" opacity=".06"/><circle cx="60" cy="170" r="90" fill="#fff" opacity=".04"/></svg>
        <div class="pst-hero-i">${icon(s.icon, 28, '#fff')}</div><div class="pst-hero-t"><div class="pst-kick">${esc(s.kicker || '')}${badge(s, icon)}</div><div class="pst-title">${esc(s.title)}</div>${s.sub ? `<div class="pst-sub">${esc(s.sub)}</div>` : ''}</div>${side}</div>
        ${kpis.length ? `<div class="pst-kpis" style="--n:${perRow(kpis.length, 5)}">${kpis.map((k) => `<div class="pst-kpi"${kc(k)}><div class="pst-kpi-i">${icon(k.icon || 'doc', 17)}</div><b>${val(k.value)}</b><span>${esc(k.label)}</span>${k.foot ? `<small>${esc(k.foot)}</small>` : ''}</div>`).join('')}</div>` : ''}
        ${s.body || cols(dists(s), ranking)}${attention(s, icon)}${note(s, icon)}${foot(s)}`;
    },
    mosaico(s, A, icon) {
      const [first, ...rest] = s.kpis;
      const tiles = (first ? `<div class="pst-tile big">${icon(s.icon, 92, '#fff')}<span>${esc(first.label)}</span><b>${val(first.value)}</b><small>${esc(first.foot || '')}</small></div>` : '')
        + (s.gauge ? `<div class="pst-tile gauge">${ring(s.gauge.pct, 74, { track: '#e6e8f2', color: A[2], text: '#171C37', label: s.gauge.label, sw: 12 })}<span>${esc(s.gauge.label)}</span></div>` : '')
        + rest.map((k) => `<div class="pst-tile"${kc(k)}><i>${icon(k.icon || 'doc', 16)}</i><b>${val(k.value)}</b><span>${esc(k.label)}</span>${k.foot ? `<small>${esc(k.foot)}</small>` : ''}</div>`).join('');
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
      const [lead, ...ks] = s.kpis, more = ks.length + (s.gauge ? 1 : 0), w = more ? perRow(more, 5) : 1;
      return `<div class="pst-eh"><div class="pst-e-i">${icon(s.icon, 26, '#fff')}</div><div class="pst-hero-t">${s.kicker ? `<div class="pst-kick">${esc(s.kicker)}</div>` : ''}<div class="pst-title">${esc(s.title)}</div>${s.sub ? `<div class="pst-sub">${esc(s.sub)}</div>` : ''}</div>${s.period ? `<div class="pst-e-p"><span>Período</span><b>${esc(s.period)}</b></div>` : ''}</div>
        ${lead ? `<div class="pst-ek${more ? '' : ' one'}"><div class="pst-e-l"><span>${esc(lead.label)}</span><b>${val(lead.value)}</b>${lead.foot ? `<small>${esc(lead.foot)}</small>` : ''}</div>${more ? `<div class="pst-e-g" style="--n:${w}">${ks.map((k) => `<div${kc(k)}><b>${val(k.value)}</b><span>${esc(k.label)}</span>${k.foot ? `<small>${esc(k.foot)}</small>` : ''}</div>`).join('')}${s.gauge ? `<div><b>${val(pct(Math.round(s.gauge.pct)))}</b><span>${esc(s.gauge.label)}</span><div class="pst-tr"><span style="width:${Math.max(0, Math.min(100, s.gauge.pct))}%"></span></div></div>` : ''}</div>` : ''}</div>` : ''}
        ${s.body || cols(dists(s), ({ b, rows }) => `<div class="pst-et"><div class="pst-h">${esc(b.title)}</div><table><tbody>${rows.map((r, i) => `<tr><td class="i">${r.rest ? '' : i + 1}</td><td>${esc(r.name)}</td><td class="m"><div class="pst-tr"><span style="width:${r.w}%${r.color ? `;background:${r.color}` : ''}"></span></div></td><td class="n">${esc(r.label)}</td>${b.share ? `<td class="p">${pct(r.share)}</td>` : ''}</tr>`).join('')}</tbody></table></div>`)}
        ${attention(s, icon)}${note(s, icon)}${foot(s)}`;
    },
    noturno(s, A, icon) {
      let used = false;
      const card = ({ b, rows }) => {
        const c = nightColors(rows, A), dn = !used && b.share && rows.length > 1 && rows.length <= 6; if (dn) used = true;
        return `<div class="pst-box"><div class="pst-h">${esc(b.title)}</div>${dn ? `<div class="pst-dn">${donut(rows, c, 116, '#ffffff', '#aab2d0')}<div class="pst-lg">${rows.map((r, i) => `<div><i style="background:${c[i]}"></i><b>${esc(r.name)}</b><span>${esc(r.label)}</span></div>`).join('')}</div></div>`
          : rows.map((r) => `<div class="pst-nr"><div><b>${esc(r.name)}</b><span>${esc(r.label)}${b.share ? `<em>${pct(r.share)}</em>` : ''}</span></div><div class="pst-tr"><span style="width:${r.w}%${r.color ? `;background:${NIGHT[r.color] || r.color}` : ''}"></span></div></div>`).join('')}</div>`;
      };
      const gid = 'g' + A[0]; // brilho do cabeçalho (igual em todos os painéis da mesma cor)
      return `<svg class="pst-n-bg" viewBox="0 0 700 170" preserveAspectRatio="xMaxYMin slice" aria-hidden="true"><defs><radialGradient id="pstn-${gid}" cx="82%" cy="0%" r="75%"><stop offset="0" stop-color="${A[2]}" stop-opacity=".55"/><stop offset="1" stop-color="${A[2]}" stop-opacity="0"/></radialGradient></defs><rect width="700" height="170" fill="url(#pstn-${gid})"/>${[28, 56, 84, 112, 140].map((y) => `<path d="M0 ${y}H700" stroke="#fff" stroke-opacity=".035"/>`).join('')}</svg>
        <div class="pst-nh"><div class="pst-n-i">${icon(s.icon, 26, '#fff')}</div><div class="pst-hero-t"><div class="pst-kick">${esc(s.kicker || '')}${badge(s, icon)}</div><div class="pst-title">${esc(s.title)}</div>${s.sub ? `<div class="pst-sub">${esc(s.sub)}</div>` : ''}</div>${s.gauge ? `<div class="pst-hero-g">${ring(s.gauge.pct, 92, { track: '#2b3352', color: A[4], text: '#fff', label: s.gauge.label, sw: 10 })}<span>${esc(s.gauge.label)}</span></div>` : ''}</div>
        ${s.kpis.length ? `<div class="pst-nk" style="--n:${perRow(s.kpis.length, 6)}">${s.kpis.map((k) => `<div${NIGHT[k.color] ? ` style="--c:${NIGHT[k.color]}"` : ''}><i>${icon(k.icon || 'doc', 16)}</i><b>${val(k.value)}</b><span>${esc(k.label)}</span>${k.foot ? `<small>${esc(k.foot)}</small>` : ''}</div>`).join('')}</div>` : ''}
        ${s.body || cols(dists(s), card)}${attention(s, icon)}${note(s, icon)}${foot(s)}`;
    },
    // desenho clássico dos painéis que não têm um próprio (segurança, redes, genérico): mesmas peças visuais do infra-panel.js
    classico(s, A, icon) {
      const kp = s.gauge && s.kpis.length < 5 ? [...s.kpis, { value: pct(Math.round(s.gauge.pct)), label: s.gauge.label, color: '#16a34a', icon: 'check' }] : s.kpis;
      return `<div class="ipn"><div class="ipn-head"><div class="ipn-hl"><div class="ipn-hic">${icon(s.icon, 26, A[2])}</div><div>${s.kicker ? `<div class="ipn-kick">${esc([s.kicker, s.period].filter(Boolean).join(' • '))}</div>` : ''}<div class="ipn-title">${esc(s.title)}</div>${s.sub ? `<div class="ipn-sub">${esc(s.sub)}</div>` : ''}</div></div></div>
        ${kp.length ? `<div class="ipn-kpis${kp.length >= 5 ? ' k5' : ''}" style="--n:${kp.length}">${kp.map((k) => { const c = k.color || A[2]; return `<div class="ipn-kpi" style="--c:${c}"><div class="ipn-ic" style="background:${c}14;color:${c}">${icon(k.icon || 'doc', 22)}</div><div><div class="ipn-l">${esc(k.label)}</div><div class="ipn-v">${esc(k.value)}</div>${k.foot ? `<div class="ipn-s">${esc(k.foot)}</div>` : ''}</div></div>`; }).join('')}</div>` : ''}
        ${s.body || cols(dists(s), ({ b, rows }) => `<div class="ipn-card pst-cc"><div class="ipn-h">${esc(b.title)}</div>${rows.map((r) => `<div class="ipn-bar"><div class="ipn-bn">${esc(r.name)}</div><div class="ipn-track"><span style="width:${r.w}%;background:${r.color || A[2]}"></span></div><div class="ipn-bv">${esc(r.label)}</div></div>`).join('')}</div>`)}${attention(s, icon)}${(s.notesHtml || []).filter(Boolean).map((x) => `<div class="ipn-note">${icon('info', 18, A[2])}<div>${x}</div></div>`).join('')}${foot(s)}</div>`;
    },
    compacto(s, A, icon) {
      const list = dists(s).filter((x) => x.b.share), l = s.insights || [], crit = l.some((x) => x.tone === 'risk');
      const strip = ({ b, rows }) => { const c = colorsOf(rows, A); return `<div class="pst-c-d"><div class="pst-h">${esc(b.title)}</div><div class="pst-st" role="img" aria-label="${esc(b.title)}">${rows.map((r, i) => `<span style="width:${r.share}%;background:${c[i]}"></span>`).join('')}</div><div class="pst-sl">${rows.map((r, i) => `<span><i style="background:${c[i]}"></i>${esc(r.name)} <b>${esc(r.label)}</b></span>`).join('')}</div></div>`; };
      return `<div class="pst-c1"><div class="pst-c-i">${icon(s.icon, 22, '#fff')}</div><div class="pst-c-t"><b>${esc(s.title)}</b><span>${esc([s.kicker, s.period].filter(Boolean).join(' · '))}</span></div>${s.gauge ? `<div class="pst-c-g">${ring(s.gauge.pct, 46, { track: 'rgba(255,255,255,.25)', color: '#fff', text: '#fff', label: s.gauge.label, sw: 12 })}<span>${esc(s.gauge.label)}</span></div>` : ''}</div>
        ${s.kpis.length ? `<div class="pst-c-k" style="--n:${perRow(s.kpis.length, 6)}">${s.kpis.map((k) => `<div${kc(k)}><i>${icon(k.icon || 'doc', 15)}</i><div><b>${val(k.value)}</b><span>${esc(k.label)}</span></div></div>`).join('')}</div>` : ''}
        ${s.body ? `<div class="pst-c-b">${s.body}</div>` : list.length ? `<div class="pst-c-b pst-c-ds${list.length === 1 ? ' one' : ''}">${list.map(strip).join('')}</div>` : ''}
        ${l.length ? `<div class="pst-c-a${crit ? ' risk' : ''}">${icon('warn', 14, crit ? '#c0173a' : '#92510a')}<div><b>${l.length} ${l.length === 1 ? 'ponto de atenção' : 'pontos de atenção'}:</b> ${l.slice(0, 4).map((x) => esc(x.title)).join(' · ')}${l.length > 4 ? ` · e mais ${l.length - 4}` : ''}</div></div>` : ''}${foot(s)}`;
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
