/* ═══ Exportar Apresentação (slides 16:9 no template de apresentação inventCloud, tema claro) ═══
 * Não copia as planilhas: cada seção vira um slide com o resumo dela —
 *   indicadores (KPIs) · barras (distribuição ou maiores itens) · destaques · leitura (texto da seção).
 * Gráficos, topologias (de rede e livre) e imagens entram como são no book: logo depois do resumo da seção, um slide
 * por gráfico/topologia e as imagens em grade (até 4 por slide). Ver VISUAL e visualSlides abaixo.
 * Saídas:
 *   - HTML: arquivo único com os slides (setas, tela cheia, visão geral, Gerar PDF e Gerar PPTX do próprio template);
 *   - PowerPoint: o mesmo HTML é aberto num quadro invisível e o gerador do template (assets/deck/js/deck-pptx.js)
 *     recria cada slide como formas e textos editáveis no .pptx.
 * Arquivos do template: assets/deck/ (CSS, scripts e a marca). O resumo usa os mesmos números do book
 * (gráficos ligados a planilhas, comparativo mensal, Zabbix, Security Score e painéis de storage/backup).
 */
(function (BT) {
  const esc = BT.esc;
  const U = BT.core.utils;
  const num = (v) => BT.charts.num(v);
  const strip = (html) => BT.blocks.stripTags(String(html || '').replace(/<\/(p|div|li|h\d)>|<br\s*\/?>/gi, ' ')).replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();
  const clip = (s, n) => { s = String(s || '').trim(); return s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, '') + '…' : s; };
  /** Texto corrido: inteiro quando cabe; se for longo demais, termina numa frase completa (sem cortar no meio). */
  const prose = (s, n) => {
    s = String(s || '').trim(); if (s.length <= n) return s;
    const cut = s.slice(0, n); const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('; '), cut.lastIndexOf('! '), cut.lastIndexOf('? '));
    return end > n * 0.45 ? cut.slice(0, end + 1) : clip(s, n);
  };
  const fmt = (n) => (Number.isFinite(n) ? n.toLocaleString('pt-BR', { maximumFractionDigits: n >= 100 ? 0 : 1 }) : '—');
  const filledRows = (t) => ((t && t.rows) || []).filter((r) => Array.isArray(r) && r.some((c) => String(c ?? '').trim()));
  const MAX_KPIS = 4, MAX_BARS = 6, MAX_INSIGHTS = 3;

  // ── peças do template (mesmas classes do catálogo) ──
  const TILE = { purple: 'kpi-purple', cyan: 'kpi-cyan', amber: 'kpi-amber', red: 'kpi-red' };
  const tile = (k, i) => {
    const v = String(k.value ?? '—');
    return `<div class="kpi-tile ${TILE[k.tone] || (i % 2 ? TILE.cyan : TILE.purple)}"><div class="kpi-label">${esc(clip(k.label, 70))}</div><div class="kpi-value${v.length > 7 ? ' text' : ''}">${esc(clip(v, 24))}</div>${k.foot ? `<div class="kpi-foot">${esc(clip(k.foot, 48))}</div>` : ''}</div>`;
  };
  // até 5 indicadores numa linha (os painéis do book têm até 5)
  const kpiRow = (kpis, max = MAX_KPIS) => { const k = kpis.slice(0, max); return k.length ? `<div class="chart-kpis"${k.length > 1 && k.length !== 4 ? ` style="grid-template-columns:repeat(${k.length},1fr)"` : ''}>${k.map(tile).join('')}</div>` : ''; };
  function barsCard(b) {
    const rows = b.rows.slice(0, MAX_BARS); const max = Math.max(...rows.map((r) => r.value), 0) || 1;
    return `<article class="info-card chart-card"><h3 class="info-card-title">${esc(clip(b.title, 90))}</h3><div class="hbar-list">${rows.map((r) =>
      `<div class="hbar-row"><div class="hbar-name">${esc(clip(r.name, 64))}${r.detail ? `<span>${esc(clip(r.detail, 70))}</span>` : ''}</div><div class="hbar-track"><div class="hbar-fill" style="--w:${Math.max(2, Math.round((r.value / max) * 100))}%;"></div></div><div class="hbar-val">${esc(r.label ?? fmt(r.value))}</div></div>`).join('')}</div>${b.more ? `<div class="img-caption">${esc(b.more)}</div>` : ''}</article>`;
  }
  const INS = { risk: 'insight-down', warn: 'insight-warn', info: 'insight-flat', ok: 'insight-up' };
  const insightsCard = (title, list) => `<article class="info-card chart-card"><h3 class="info-card-title">${esc(title)}</h3><div class="insight-list compact">${list.slice(0, MAX_INSIGHTS).map((x) =>
    `<div class="insight ${INS[x.tone] || INS.info}"><header>${esc(clip(x.title, 90))}</header>${x.text ? `<p>${esc(prose(x.text, 320))}</p>` : ''}</div>`).join('')}</div></article>`;
  const CHIP = { up: 'stat-chip-good', down: 'stat-chip-bad', flat: 'stat-chip-warn' };
  const detailCard = (title, rows) => `<article class="info-card chart-card"><h3 class="info-card-title">${esc(title)}</h3><div class="hero-detail">${rows.map((r) =>
    `<div class="hero-detail-row"><span class="hero-detail-label">${esc(clip(r.label, 80))}</span>${r.chip ? `<span class="stat-chip ${CHIP[r.chip] || ''}">${esc(r.value)}</span>` : `<span class="hero-detail-value">${esc(clip(r.value, 100))}</span>`}</div>`).join('')}</div></article>`;
  const imageCard = (im) => `<article class="info-card image-card"><h3 class="info-card-title">${esc(clip(im.title || 'Imagem', 90))}</h3><div class="img-frame"><img src="${im.src}" alt=""></div>${im.caption ? `<div class="img-caption">${esc(clip(im.caption, 140))}</div>` : ''}</article>`;
  const note = (text, tone) => (text ? `<div class="note-band${tone === 'risk' ? ' danger' : tone === 'warn' ? ' warn' : ''}"><p><strong class="lbl">Leitura</strong> ${esc(prose(text, 700))}</p></div>` : '');
  // rodapé do book: confidencial · cliente e mês · data de geração
  let FOOT = '';
  const footer = () => `<footer class="slide-footer">${FOOT}</footer>`;
  const icon = (ic) => (ic ? `<span class="slide-ic">${esc(String(ic).slice(0, 4))}</span>` : '');
  const slide = (id, eyebrow, title, subtitle, body, ic) => `<section class="slide" data-slide="${esc(id)}"><header class="slide-header">${eyebrow ? `<div class="slide-eyebrow">${esc(eyebrow)}</div>` : ''}<h2 class="slide-title">${icon(ic)}<span>${esc(clip(title, 70))}</span></h2>${subtitle ? `<div class="slide-subtitle">${esc(clip(subtitle, 120))}</div>` : ''}</header>${body}${footer()}</section>`;

  // ── resumo de cada tipo de bloco → { kpis, bars, insights, details, notes, image } ──
  const STATUS_COL = /status|estado|state|situa[cç]|power|tipo|type|shape|regi[aã]o|region|location|localiza|sistema|^so$|os\b|ambiente|environment|severidade|severity|risco|risk|categoria|category|vers[aã]o|engine|edi[cç][aã]o|tier|sku|classe|plano/i;
  const NUM_COL = /\b(gb|tb|gib|tib)\b|tamanho|size|capacidade|capacity|volume|\buso\b|used|ocpu|vcpu|\bcpus?\b|mem[oó]ria|\bram\b|custo|cost|valor|pre[cç]o|qtd|quantidade|alertas|\bcount\b/i;
  const ID_COL = /\bid\b|ocid|account|conta|subscription|assinatura|tenant|\bip\b|cidr|endere[cç]o|address|hostname|dns|url|serial|n[uú]mero|number|telefone|e-?mail|descri[cç]|description|observa/i;
  // ── seções de operações (Incidentes, Melhorias, Próximos passos…): os itens da planilha são listados nos slides ──
  const LIST_SEC = /incidente|melhoria|pr[oó]xim[oa]s?\s+passos|plano\s+de\s+a[cç][aã]o|pend[eê]ncia|recomenda[cç]|a[cç][oõ]es\s+(?:tomadas|previstas|corretivas)/i;
  const BADGE_COL = /status|situa[cç]|severidade|severity|prioridade|priority|risco|risk|criticidade|urg[eê]ncia|impacto/i;
  const LIST_ROWS = 10, LIST_PAGES = 3;
  /** Cor do selo: vermelho (crítico, alta, atrasado, falha), amarelo (média, em andamento, pendente), verde (baixa, concluído, resolvido). */
  function badgeTone(v) {
    const t = String(v || '').toLowerCase();
    if (/n[aã]o\s+(conclu|resolv|realiz|execut|inici)/.test(t)) return 'yellow';
    if (/cr[ií]tic|muito alta|\balt[ao]\b|high|urgent|atrasad|vencid|falh|bloquead|indispon|grave/.test(t)) return 'red';
    if (/conclu|resolvid|fechad|finaliz|implementad|solucionad|executad|realizad|entregue|\bok\b|done|baix[ao]|low|normalizad|aprovad/.test(t)) return 'green';
    if (/m[eé]di[ao]|medium|moderad|andamento|progress|pendente|aguard|planejad|an[aá]lise|novo|abert|agendad|em\s+execu/.test(t)) return 'yellow';
    return '';
  }
  /** Planilha → { title, cols, badge, rows, total }: só as colunas com conteúdo (até 6), cada célula curta. */
  function listOf(t, name) {
    const rows = filledRows(t); const all = (t.columns || []).map((c, i) => ({ i, name: String((c && c.name) || ''), badge: !!(c && c.badge) }));
    const used = all.filter((c) => rows.some((r) => String(r[c.i] ?? '').trim() && !/^[—-]$/.test(String(r[c.i]).trim())));
    const cols = used.length > 6 ? used.filter((c) => !ID_COL.test(c.name) || /descri/i.test(c.name)).slice(0, 6) : used;
    return { title: name, cols: cols.map((c) => c.name), badge: cols.map((c) => c.badge || BADGE_COL.test(c.name)),
      rows: rows.map((r) => cols.map((c) => clip(String(r[c.i] ?? '').trim(), 140))), total: rows.length };
  }

  /** Planilha → indicador (quantidade de itens) e uma distribuição: por uma coluna de categoria ou os maiores por um número. */
  function tableSummary(b, section) {
    const t = b.data; const rows = filledRows(t); const cols = (t.columns || []).map((c) => String((c && c.name) || ''));
    if (!rows.length) return {};
    const name = t.title || section.title;
    if (LIST_SEC.test(section.title || '')) {
      // operações: os itens viram uma lista no slide (o status/prioridade aparece como selo em cada linha) e o número de itens no topo
      const out = { kpis: [{ label: name, value: fmt(rows.length), foot: rows.length === 1 ? 'item' : 'itens', prio: 2 }], lists: [listOf(t, name)] };
      return out;
    }
    const out = { kpis: rows.length > 1 ? [{ label: name, value: fmt(rows.length), foot: 'itens', prio: 1 }] : [], bars: [], details: [] };
    if (rows.length === 1) {
      out.details.push({ title: name, rows: cols.map((c, i) => ({ label: c, value: String(rows[0][i] ?? '').trim() })).filter((x) => x.label && x.value && !/^[—-]$/.test(x.value) && x.value.length <= 60).slice(0, 7) });
      return out;
    }
    if (rows.length <= 6) {
      const si = cols.findIndex((c, i) => i > 0 && STATUS_COL.test(c) && !ID_COL.test(c));
      const vi = si > 0 ? si : cols.findIndex((c, i) => i > 0 && !ID_COL.test(c));
      if (vi > 0) out.details.push({ title: `${name} · ${cols[vi].toLowerCase()}`, rows: rows.map((r) => ({ label: String(r[0] ?? '—'), value: String(r[vi] ?? '—') })) });
    }
    // coluna de categoria: poucos valores diferentes (2 a 8), de preferência status/tipo/região (ou com selo)
    const cands = cols.map((c, i) => {
      const vals = rows.map((r) => String(r[i] ?? '').trim()).filter((v) => v && !/^[—-]$/.test(v));
      const distinct = new Set(vals).size;
      const score = (STATUS_COL.test(c) ? 3 : 0) + ((t.columns[i] || {}).badge ? 2 : 0) + (i === 0 ? -3 : 0);
      return { i, c, vals, distinct, score };
    }).filter((x) => !ID_COL.test(x.c) && x.vals.length >= rows.length * 0.5 && x.distinct >= 2 && x.distinct <= 8 && x.distinct < rows.length);
    cands.sort((a, b2) => b2.score - a.score || a.distinct - b2.distinct);
    const cat = cands[0];
    if (cat && rows.length > 6) {
      const agg = {}; cat.vals.forEach((v) => (agg[v] = (agg[v] || 0) + 1));
      out.bars.push({ auto: true, title: `${name} por ${cat.c.toLowerCase()}`, rows: Object.entries(agg).sort((a, b2) => b2[1] - a[1]).map(([n, v]) => ({ name: n, value: v, label: fmt(v) })) });
    }
    // coluna numérica (GB, vCPU, custo…): total no indicador e os maiores nas barras
    const numIdx = cols.findIndex((c, i) => i > 0 && NUM_COL.test(c) && !ID_COL.test(c) && rows.filter((r) => num(r[i])).length >= rows.length * 0.5);
    if (numIdx > 0) {
      const total = rows.reduce((s, r) => s + num(r[numIdx]), 0);
      out.kpis.push({ label: `Total · ${cols[numIdx]}`, value: fmt(total), foot: name, prio: 1 });
      if (rows.length > 6) {
        // nome de cada barra: a primeira coluna com valores diferentes entre si (não "AWS, AWS, AWS…")
        const distinct = (i) => new Set(rows.map((r) => String(r[i] ?? '').trim()).filter(Boolean)).size / rows.length;
        const ni = cols.findIndex((c, i) => i !== numIdx && !num(rows[0][i]) && distinct(i) >= 0.8);
        const top = ni < 0 ? [] : rows.map((r) => ({ name: String(r[ni] ?? '—'), value: num(r[numIdx]) })).filter((r) => r.value > 0).sort((a, b2) => b2.value - a.value);
        if (top.length >= 2) out.bars.push({ auto: true, title: `Maiores por ${cols[numIdx].toLowerCase()}`, rows: top.map((r) => Object.assign(r, { label: fmt(r.value) })), more: top.length > MAX_BARS ? `+ ${top.length - MAX_BARS} item(ns) · total ${fmt(total)}` : '' });
      }
    }
    return out;
  }

  const SUMMARY = {
    kpi: (b) => ({ kpiBlock: true, kpis: (b.data.items || []).filter((i) => String(i.value ?? '').trim()).map((i) => ({ label: i.label || b.data.title || 'Indicador', value: i.value, foot: b.data.title || '', prio: 3 })) }),
    table: tableSummary,
    // gráfico e imagem: não entram no resumo; viram slides próprios com o desenho do book (VISUAL)
    callout: (b) => ({ insights: [{ tone: b.data.tone, title: b.data.title || { info: 'Nota', ok: 'Ponto positivo', warn: 'Atenção', risk: 'Risco' }[b.data.tone] || 'Destaque', text: strip(b.data.html) }] }),
    text: (b) => ({ notes: [strip(b.data.html)] }),
    score(b) {
      const S = BT.blocks.scoreScale; const d = b.data;
      const items = (d.items || []).filter((i) => S.value(i) != null);
      const tone = (i) => { const sc = S.of(i); const lv = S.level(i); const k = sc.bands.findIndex((x) => x.label === lv.t); return k <= 0 ? 'cyan' : k === 1 ? 'purple' : k === 2 ? 'amber' : 'red'; };
      const out = { kpis: items.map((i) => ({ label: i.label || d.title || 'Security Score', value: S.text(i), foot: [S.level(i).t, i.source].filter(Boolean).join(' · '), tone: tone(i), prio: 3 })), insights: [], bars: [] };
      const counts = BT.blocks.riskCounts(d); const L = BT.data.levels.LEVELS.risks;
      const rows = L.map(([k, l]) => ({ name: l, value: counts[k] || 0 })).filter((r) => r.value);
      if (rows.length) out.bars.push({ title: 'Recomendações e alertas por risco', rows: rows.map((r) => Object.assign(r, { label: fmt(r.value) })) });
      // os alertas mais graves viram destaques (só o nome e o risco: sem a tabela)
      const al = d.alerts || {}; const si = (al.columns || []).findIndex((c) => /severidade|risco|severity|risk/i.test(c));
      filledRows(al).filter((r) => si < 0 || ['critica', 'alta'].includes(BT.blocks.riskLevelOf(r[si]))).slice(0, MAX_INSIGHTS)
        .forEach((r) => out.insights.push({ tone: 'risk', title: String(r[0] || 'Alerta'), text: [si >= 0 ? r[si] : '', r[2]].filter(Boolean).join(' · ') }));
      if (d.note) out.notes = [strip(d.note)];
      return out;
    },
    monitor(b) {
      const d = b.data; if (!d.z) return {};
      const z = BT.blocks.monitorView(d); const disk = (z.diskIssues || []).length;
      const out = { kpis: [{ label: 'Hosts ativos', value: fmt(z.totalHosts ?? 0), foot: z.periodLabel || 'Zabbix', prio: 2 }, { label: 'Alertas no período', value: fmt(z.totalAlerts ?? 0), foot: 'CPU, memória e disco', prio: 3 },
        { label: 'CPU ≥ 80%', value: z.cpuHigh ? fmt(z.cpuHigh) : '✓', foot: z.cpuHigh ? 'hosts' : 'nenhum host', tone: z.cpuHigh ? 'amber' : 'cyan' }, { label: 'Disco com alerta', value: disk ? fmt(disk) : '✓', foot: disk ? 'filesystems' : 'nenhum', tone: disk ? 'red' : 'cyan' }], bars: [] };
      const top = (z.top5 || []).map((t) => { const a = t.alerts || {}; return { name: t.host, value: (a.cpu || 0) + (a.mem || 0) + (a.disk || 0), detail: [a.cpu && `CPU ${a.cpu}`, a.mem && `MEM ${a.mem}`, a.disk && `Disco ${a.disk}`].filter(Boolean).join(' · ') }; }).filter((x) => x.value);
      if (top.length) out.bars.push({ title: 'Hosts com mais alertas', rows: top.map((x) => Object.assign(x, { label: fmt(x.value) })) });
      const cpu = (z.topCpu || []).map((r) => ({ name: r.host, value: num(r.avg ?? r.cur) })).filter((x) => x.value);
      if (cpu.length) out.bars.push({ title: 'Maior uso de CPU (média)', rows: cpu.map((x) => Object.assign(x, { label: fmt(x.value) + '%' })) });
      if (d.resumo || z.summary) out.notes = [String(d.resumo || z.summary)];
      return out;
    },
    compare(b, section, ctx) {
      const c = BT.blocks.compareRows(b.data, ctx.state); const rows = c.rows.filter((r) => r.prev || r.cur);
      if (!rows.length) return {};
      const arrow = (r) => (r.prevMissing ? '' : r.diff > 0 ? ` ▲ +${fmt(r.diff)}` : r.diff < 0 ? ` ▼ ${fmt(r.diff)}` : ' =');
      // primeiro o que mudou; até 7 linhas
      // nome repetido em mais de uma seção: diz de onde é
      const times = rows.reduce((m, r) => m.set(r.short, (m.get(r.short) || 0) + 1), new Map());
      const labelOf = (r) => (times.get(r.short) > 1 && r.where ? `${r.short} · ${r.where.split(' › ').slice(-2).join(' › ')}` : r.short);
      const pick = rows.slice().sort((a, b2) => c.weight(b2) - c.weight(a)).slice(0, 7);
      const ch = c.all.filter((r) => r.diff), up = ch.filter((r) => r.diff > 0).length;
      return { kpis: [{ label: 'Indicadores mudaram', value: `${ch.length} de ${c.all.length}`, foot: 'entre os dois meses' }, { label: 'Aumentaram', value: fmt(up) }, { label: 'Diminuíram', value: fmt(ch.length - up) }, { label: 'Sem mudança', value: fmt(c.all.length - ch.length) }], details: [{ title: `${c.prevLabel} → ${c.curLabel}`, rows: pick.map((r) => ({ label: labelOf(r), value: `${r.prevMissing ? '—' : fmt(num(r.prev))} → ${fmt(num(r.cur))}${arrow(r)}`, chip: r.prevMissing || r.tone === 'flat' ? '' : r.tone === 'good' ? 'up' : r.tone === 'bad' ? 'down' : 'flat' })) }], notes: [c.summary(c.all)] };
    },
    topology(b) {
      const m = (b.data && b.data.model) || {}; const nets = (m.networks || []).filter((n) => !(b.data.hidden || []).includes(n.id));
      // itens e ligações manuais (firewall, datacenter, filiais…): lista "A ⇄ B" com o tipo do link
      const ex = (b.data && b.data.extra) || {}; const items = ex.items || [];
      const nm = Object.fromEntries([...items.map((i) => [i.id, i.name || i.kind]), ...(m.networks || []).map((n) => [n.id, n.name]), ...(m.hubs || []).map((x) => [x.id, x.name]), ['root', 'Cloud']]);
      const TYPE = { vpn: 'VPN', mpls: 'MPLS', dedicated: 'Link dedicado', internet: 'Internet', lan: 'LAN', nat: 'Saída NAT', peering: 'Peering', backup: 'Backup', replica: 'Replicação', peerlink: 'Peer link', ethernet: 'Ethernet', fiber: 'Fibra óptica', sdwan: 'SD-WAN', wifi: 'Wi-Fi' }, DIR = { to: '→', from: '←', both: '↔' };
      const manual = (ex.links || []).filter((l) => !l.off && nm[l.a] && nm[l.b]).map((l) => ({ label: `${nm[l.a]} ${DIR[l.arrow] || '⇄'} ${nm[l.b]}`, value: l.label || TYPE[l.type] || 'Ligação' }));
      const extra = manual.length ? { details: [{ title: 'Ligações', rows: manual.slice(0, 12) }] } : {};
      if (!nets.length) return items.length ? Object.assign({ kpis: [{ label: 'Equipamentos', value: fmt(items.length), foot: 'no desenho da topologia' }] }, extra) : {};
      return Object.assign(extra, { kpis: [{ label: 'Redes', value: fmt(nets.length), foot: 'VCNs / VPCs / VNets' }, { label: 'Sub-redes', value: fmt(nets.reduce((s, n) => s + (n.subnets || []).length, 0)), foot: 'em todas as redes' },
        { label: 'Gateways', value: fmt(nets.reduce((s, n) => s + (n.gateways || []).length, 0)), foot: 'internet, NAT, serviço…' }, { label: 'Conexões', value: fmt((m.links || []).length + (m.hubs || []).length), foot: 'hubs, peerings e VPNs' }],
      bars: [{ title: 'Sub-redes por rede', rows: nets.map((n) => ({ name: n.name || n.cidr, detail: n.cidr, value: (n.subnets || []).length })).filter((x) => x.value).sort((a, c) => c.value - a.value).map((x) => Object.assign(x, { label: fmt(x.value) })) }] });
    }
  };
  // painéis de storage, servidores e backup: os mesmos indicadores, distribuições e resumo que o painel mostra no book
  //   (os dados vêm do bloco ou da planilha ligada a ele); têm prioridade sobre as contagens calculadas das planilhas
  const panelData = (type, b, ctx) => (BT.blocks.infra && BT.blocks.infra.fromTable ? BT.blocks.infra.fromTable.resolve(type, b.data, ctx) : b.data) || {};
  ['backup-panel', 'object-storage', 'vm-panel', 'storage-health', 'security-panel', 'network-panel', 'indicator-panel'].forEach((type) => {
    SUMMARY[type] = (b, section, ctx) => {
      const fn = BT.blocks.infra && BT.blocks.infra.deck && BT.blocks.infra.deck[type];
      if (!fn || BT.blocks.isEmpty(b)) return {}; // painel ainda sem dados: nada de indicadores zerados
      return Object.assign({ rank: 2, panel: (b.data.title || '').trim() || String((BT.blocks.get(type) || {}).label || type).replace(/ — painel$/, '') }, fn(panelData(type, b, ctx)));
    };
  });

  // ── gráficos, topologias e imagens como aparecem no book ──
  // Cada função devolve [{ kind: 'figure', title, src }] ou [{ kind: 'images', title, images: [{ src, caption }] }].
  // O desenho vai como imagem SVG (data URI): no HTML aparece nítido; no PPTX o gerador do template vira PNG.
  const svgSrc = (svg) => (svg && /^<svg/.test(svg) ? BT.charts.dataUri(svg) : '');
  const drawn = (svg) => svg && !/Sem redes para desenhar|Desenho vazio/.test(svg);
  const VISUAL = {
    // o gráfico é desenhado depois, já no formato do espaço que ganhar no slide (chartFit)
    chart(b, section, ctx) {
      const r = BT.blocks.chartData ? BT.blocks.chartData(b.data, ctx.state) : null;
      return r && r.labels.length && r.series.length ? [{ kind: 'chart', group: 'charts', title: b.data.title || section.title, data: b.data, res: r }] : [];
    },
    topology(b, section) {
      const s = BT.blocks.topologySvg ? BT.blocks.topologySvg(b.data, 1400) : '';
      return drawn(s) ? [{ kind: 'figure', group: 'topology', title: b.data.title || section.title, src: svgSrc(s) }] : [];
    },
    image(b, section) {
      const images = (b.data.images || []).map((im) => ({ src: BT.safeSrc(im.src), caption: im.caption || '' })).filter((x) => x.src);
      return images.length ? [{ kind: 'images', group: 'images', title: b.data.title || section.title, images }] : [];
    }
  };
  VISUAL.diagram = VISUAL.topology;
  /** Que tipo de desenho cada bloco vira (para o filtro "Gráficos / Topologias / Imagens" da exportação). */
  const VGROUP = { chart: 'charts', topology: 'topology', diagram: 'topology', image: 'images' };

  // ── opções da apresentação (diálogo de exportação) ──
  //   summary: slides de resumo das seções · executive: resumo executivo · agenda
  //   charts / topology / images: slides dos desenhos · skip: ids de blocos que o usuário desmarcou um a um
  const DEFAULTS = { summary: true, executive: true, agenda: true, charts: true, topology: true, images: true, skip: [] };
  const optsOf = (o) => { const r = Object.assign({}, DEFAULTS, o || {}); r.skip = new Set(r.skip || []); return r; };

  /** Gráficos, topologias e imagens dos blocos da seção (também os que estão dentro de uma grade).
   *  Cada desenho traz o id do bloco (id) — é o que o diálogo usa para "escolher um a um". */
  function visualsOf(section, blocks, ctx, opts) {
    const o = optsOf(opts);
    const out = [];
    const walk = (list) => list.forEach((b) => {
      if (!b || b.include === false || BT.blocks.isEmpty(b)) return;
      if (b.type === 'grid') return walk(BT.blocks.gridChildren ? BT.blocks.gridChildren(b) : []);
      const fn = VISUAL[b.type]; if (!fn || !o[VGROUP[b.type]] || o.skip.has(b.id)) return;
      try { out.push(...fn(b, section, ctx).map((v) => Object.assign(v, { id: b.id }))); } catch (e) { console.warn('apresentação: desenho do bloco', b.type, e); }
    });
    walk(blocks);
    return out;
  }
  /** Lista dos desenhos das seções escolhidas, sem montar as imagens: [{ id, group, title, where }] (para o diálogo). */
  function visualList(state, selection) {
    const out = [];
    BT.book.collect(state, selection).forEach(({ group, sections }) => sections.forEach(({ section, blocks }) => {
      const walk = (list) => list.forEach((b) => {
        if (!b || b.include === false || BT.blocks.isEmpty(b)) return;
        if (b.type === 'grid') return walk(BT.blocks.gridChildren ? BT.blocks.gridChildren(b) : []);
        if (!VGROUP[b.type]) return;
        const n = b.type === 'image' ? (b.data.images || []).filter((im) => BT.safeSrc(im.src)).length : 0;
        out.push({ id: b.id, group: VGROUP[b.type], title: (b.data.title || '').trim() || (BT.blocks.get(b.type) || {}).label || b.type, extra: n > 1 ? `${n} imagens` : '',
          where: group.title === section.title ? section.title : `${group.title} › ${section.title}` });
      });
      walk(blocks);
    }));
    return out;
  }

  /** Junta o resumo dos blocos de uma seção (blocos dentro de uma grade contam como blocos da seção). */
  function summarize(section, blocks, ctx) {
    const blank = () => ({ kpis: [], bars: [], insights: [], details: [], notes: [], lists: [], image: null, rank: 0, extra: [] });
    const m = blank(); let panels = 0;
    const flat = [];
    const walk = (list) => list.forEach((b) => { if (b && b.type === 'grid') walk((BT.blocks.gridChildren ? BT.blocks.gridChildren(b) : []).filter((c) => c.include !== false && !BT.blocks.isEmpty(c))); else flat.push(b); });
    walk(blocks);
    flat.forEach((b) => {
      const fn = SUMMARY[b.type]; if (!fn) return;
      let r = {}; try { r = fn(b, section, ctx) || {}; } catch (e) { console.warn('apresentação: bloco', b.type, e); }
      // o 2º painel em diante da mesma seção ganha um slide próprio (os números de painéis diferentes não se misturam)
      if (r.panel && panels++) { m.extra.push(Object.assign(blank(), r, { rank: 2, title: r.panel })); return; }
      // indicadores escritos no book (3) e os dos painéis (2) têm prioridade sobre os calculados das planilhas (1)
      const rank = r.kpiBlock ? 3 : r.rank || 1;
      if (r.kpis && r.kpis.length) { if (rank > m.rank) { m.kpis = []; m.rank = rank; } if (rank === m.rank) m.kpis.push(...r.kpis); }
      if (r.lists) m.lists.push(...r.lists.filter((l) => l.rows.length && l.cols.length));
      ['bars', 'insights', 'details', 'notes'].forEach((k) => r[k] && m[k].push(...r[k].filter((x) => (typeof x === 'string' ? x.trim() : x && (x.rows ? x.rows.length : true)))));
      if (r.image && !m.image) m.image = r.image;
    });
    return m;
  }
  const hasContent = (m) => m.extra.length || m.kpis.length || m.bars.length || m.insights.length || m.details.length || m.notes.length || m.lists.length || m.image;
  /** Seção só com lista (e o número de itens): o slide de resumo não é preciso; os números vão no topo da lista. */
  const listOnly = (m) => m.lists.length && !m.bars.length && !m.insights.length && !m.details.length && !m.image;

  /** Slide de uma seção: KPIs no topo, até dois cartões no meio, a leitura embaixo. */
  function sectionSlide(group, section, m, M, idx) {
    const cards = [];
    if (m.image) cards.push(imageCard(m.image));
    m.details.forEach((d) => cards.push(detailCard(d.title, d.rows)));
    // gráficos feitos no book antes das distribuições calculadas das planilhas
    m.bars.slice().sort((a, b) => !!a.auto - !!b.auto).forEach((b) => cards.push(barsCard(b)));
    // destaques: sempre cabem (no lugar do 3º cartão, se precisar)
    if (m.insights.length) { if (cards.length >= 3) cards.length = 2; cards.push(insightsCard('Destaques', m.insights)); }
    const notes = m.notes.filter(Boolean); const lead = notes[0] || '';
    // sem cartão nenhum e com mais de um texto: os demais textos viram destaques neutros
    if (!cards.length && notes.length > 1) cards.push(insightsCard('Pontos da seção', notes.slice(1).map((t) => ({ tone: 'info', title: clip(t, 60), text: t.length > 60 ? t : '' }))));
    const mid = cards.slice(0, 3);
    const midHtml = mid.length === 3 ? `<div class="three-cols grow" style="height:auto;">${mid.join('')}</div>` : mid.length === 2 ? `<div class="two-cols${m.image ? ' w-16-1' : ''} grow" style="height:auto;">${mid.join('')}</div>` : mid.length ? `<div class="grow" style="display:flex;min-height:0">${mid[0].replace('class="info-card', 'style="flex:1" class="info-card')}</div>` : '';
    const tone = m.insights.some((x) => x.tone === 'risk') ? 'risk' : m.insights.some((x) => x.tone === 'warn') ? 'warn' : '';
    const body = `<div class="slide-body body-stack">${kpiRow(m.kpis, 5)}${midHtml}${note(lead, tone)}</div>`;
    const title = group.provider && BT.data.providers[group.provider] ? BT.data.providers[group.provider].label : group.title;
    return slide('s' + idx, `${title}${group.account ? ' · ' + group.account : ''} · ${M.nome}`, section.title, M.mesRef, body, section.icon || group.icon);
  }

  // ── gráficos no slide: desenhados no formato do espaço (não a faixa fina do book) e agrupados por seção ──
  // Área útil do slide ≈ 1400 × 590 px. Proporção (largura/altura) de cada espaço conforme quantos dividem o slide:
  // espaço de cada gráfico no slide (px, por quantos dividem o slide)
  const CHART_CELL = { 1: [1400, 590], 2: [690, 560], 3: [450, 560], 4: [690, 270] };
  const H_BARS = { bar: 16, stacked100: 30 };
  /** Gráfico no formato do espaço do slide; desenhado com metade da largura dele para o texto ficar ~2x maior. */
  function chartFit(v, cell) {
    const d = v.data, r = v.res, W = Math.max(280, Math.round(cell[0] / 2)), H = Math.max(160, Math.round(W * cell[1] / cell[0]));
    const spec = { kind: d.kind, labels: r.labels, series: r.series, width: W, height: H, showValues: d.showValues !== false, legend: d.legend !== false, unit: d.unit || '', max: d.max };
    if (H_BARS[d.kind] != null) {
      const top = d.kind === 'bar' && r.series.length > 1 && spec.legend ? 30 : H_BARS[d.kind];
      spec.rowH = Math.min(60, Math.max(22, (H - top) / Math.max(1, r.labels.length)));
    }
    return svgSrc(BT.charts.svg(spec));
  }
  /** Quantos gráficos por slide: até 4; com mais, divide em slides com quantidades parecidas (5 → 3 + 2). */
  function chartPages(list) {
    const pages = Math.ceil(list.length / 4), per = Math.ceil(list.length / pages), out = [];
    for (let i = 0; i < list.length; i += per) out.push(list.slice(i, i + per));
    return out;
  }
  /** Gráficos seguidos da mesma seção viram um grupo (dividem o slide); o resto continua como está. */
  function groupCharts(vis) {
    const out = [];
    vis.forEach((v) => { const last = out[out.length - 1]; if (v.kind === 'chart' && last && last.kind === 'charts') last.items.push(v); else out.push(v.kind === 'chart' ? { kind: 'charts', group: 'charts', items: [v] } : v); });
    return out;
  }

  /** Slides dos desenhos: topologia ocupa o slide inteiro; gráficos da seção dividem o slide (até 4); imagens em grade de até 4. */
  // head: o nome vai em cima (gráficos lado a lado); senão, legenda embaixo (imagens)
  const figureCard = (src, alt, caption, head) => {
    const cap = caption ? `<div class="${head ? 'deck-fig-title' : 'img-caption'}">${esc(clip(caption, 140))}</div>` : '';
    return `<article class="info-card image-card deck-fig">${head ? cap : ''}<div class="img-frame"><img src="${src}" alt="${esc(clip(alt || '', 80))}"></div>${head ? '' : cap}</article>`;
  };
  function visualSlides(group, section, v, M, n) {
    const gname = group.provider && BT.data.providers[group.provider] ? BT.data.providers[group.provider].label : group.title;
    const eyebrow = `${gname}${group.account ? ' · ' + group.account : ''} · ${M.nome}`;
    const sub = v.title !== section.title ? `${section.title} · ${M.mesRef}` : M.mesRef;
    const ic = section.icon || group.icon;
    if (v.kind === 'charts') {
      const pages = chartPages(v.items);
      return pages.map((page, pi) => {
        const one = page.length === 1;
        const title = one ? page[0].title : section.title;
        const more = pages.length > 1 ? ` (${pi + 1}/${pages.length})` : '';
        const cards = page.map((c) => figureCard(chartFit(c, CHART_CELL[page.length]), c.title, one ? '' : c.title, true)).join('');
        return slide('v' + n(), eyebrow, title + more, one && title !== section.title ? `${section.title} · ${M.mesRef}` : M.mesRef, `<div class="slide-body body-stack"><div class="grow deck-figs deck-charts n${page.length}">${cards}</div></div>`, ic);
      });
    }
    if (v.kind === 'figure') return [slide('v' + n(), eyebrow, v.title, sub, `<div class="slide-body body-stack"><div class="grow deck-figs n1">${figureCard(v.src, v.title)}</div></div>`, ic)];
    const out = [];
    for (let i = 0; i < v.images.length; i += 4) {
      const page = v.images.slice(i, i + 4);
      const more = v.images.length > 4 ? ` (${i / 4 + 1}/${Math.ceil(v.images.length / 4)})` : '';
      out.push(slide('v' + n(), eyebrow, v.title + more, sub, `<div class="slide-body body-stack"><div class="grow deck-figs n${page.length}">${page.map((im) => figureCard(im.src, im.caption || v.title, im.caption)).join('')}</div></div>`, ic));
    }
    return out;
  }

  /** Divide as linhas em slides pela altura: texto longo quebra em mais linhas, então cabem menos itens.
   *  Cada item vale 1 + 0,6 por linha a mais (~80 letras por linha na coluna mais larga); o 1º slide com os
   *  indicadores no topo tem menos espaço. Páginas com quantidades parecidas (11 → 6 + 5). */
  function listPages(rows, head) {
    const cost = (r) => 1 + 0.6 * (Math.max(1, ...r.map((v) => Math.ceil(String(v || '').length / 80))) - 1);
    const cap = (p) => (p === 0 && head ? 9 : 13); // espaço do slide em "linhas simples" (com ou sem os indicadores no topo)
    const pages = []; let cur = [], used = 0;
    rows.forEach((r) => { const c = cost(r); if (cur.length && (used + c > cap(pages.length) || cur.length >= LIST_ROWS)) { pages.push(cur); cur = []; used = 0; } cur.push(r); used += c; });
    if (cur.length) pages.push(cur);
    // linhas curtas e páginas que só diferem pela sobra: equilibra (11 → 6 + 5 em vez de 10 + 1)
    if (pages.length > 1 && rows.every((r) => cost(r) === 1) && !head) {
      const per = Math.ceil(rows.length / pages.length); const out = [];
      for (let i = 0; i < rows.length; i += per) out.push(rows.slice(i, i + per));
      return out;
    }
    return pages;
  }
  /** Slides com os itens de uma planilha de operações: até 10 linhas por slide, no máximo 3 slides (o resto fica no book). */
  function listSlides(group, section, m, M, n, head) {
    const gname = group.provider && BT.data.providers[group.provider] ? BT.data.providers[group.provider].label : group.title;
    const eyebrow = `${gname}${group.account ? ' · ' + group.account : ''} · ${M.nome}`;
    const ic = section.icon || group.icon;
    const out = [];
    m.lists.forEach((l, li) => {
      const all = listPages(l.rows, head && li === 0);
      const pagesRows = all.slice(0, LIST_PAGES); const shownN = pagesRows.reduce((n, x) => n + x.length, 0);
      const shown = l.rows.slice(0, shownN); const pages = pagesRows.length;
      for (let p = 0; p < pages; p++) {
        const rows = pagesRows[p];
        const last = p === pages - 1;
        const cell = (v, i) => (l.badge[i] && v && v.length <= 24 && badgeTone(v) ? `<td><span class="badge badge-${badgeTone(v)}">${esc(v)}</span></td>` : `<td${v && v.length <= 14 && !/\s/.test(v) ? ' class="nw"' : ''}>${esc(v || '—')}</td>`);
        const table = `<table class="data-table sm deck-list-table"><thead><tr>${l.cols.map((c) => `<th>${esc(clip(c, 40))}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map(cell).join('')}</tr>`).join('')}</tbody></table>`;
        const more = last && l.total > shown.length ? `<div class="img-caption">+ ${l.total - shown.length} item(ns) no book</div>` : '';
        const top = head && li === 0 && p === 0 ? kpiRow(m.kpis, 5) : '';
        const lead = head && li === m.lists.length - 1 && last ? note(m.notes.filter(Boolean)[0] || '', '') : '';
        const title = (l.title !== section.title ? l.title : section.title) + (pages > 1 ? ` (${p + 1}/${pages})` : '');
        out.push(slide('l' + n(), eyebrow, title, l.title !== section.title ? `${section.title} · ${M.mesRef}` : `${l.total} ${l.total === 1 ? 'item' : 'itens'} · ${M.mesRef}`,
          `<div class="slide-body body-stack">${top}<div class="grow deck-list"><article class="info-card chart-card">${table}${more}</article></div>${lead}</div>`, ic));
      }
    });
    return out;
  }

  /** Seção "leve": só alguns números, uma ficha curta e o texto — várias do mesmo menu cabem num slide só. */
  const isLight = (m) => !m.lists.length && !m.extra.length && !m.bars.length && !m.insights.length && !m.image && m.kpis.length <= 3 && m.details.length <= 1 && (!m.details[0] || m.details[0].rows.length <= 7);
  function lightCard(section, m) {
    const rows = [...m.kpis.map((k) => ({ label: k.label, value: String(k.value) })), ...((m.details[0] || {}).rows || [])].slice(0, 8);
    const text = m.notes.filter(Boolean)[0] || '';
    return `<article class="info-card chart-card${rows.length ? '' : ' deck-text-only'}"><h3 class="info-card-title">${esc(clip(section.title, 80))}</h3>${rows.length ? `<div class="hero-detail">${rows.map((r) =>
      `<div class="hero-detail-row"><span class="hero-detail-label">${esc(clip(r.label, 70))}</span>${r.chip ? `<span class="stat-chip ${CHIP[r.chip] || ''}">${esc(r.value)}</span>` : `<span class="hero-detail-value">${esc(clip(r.value, 90))}</span>`}</div>`).join('')}</div>` : ''}${text ? `<p class="deck-card-note">${esc(prose(text, rows.length ? 420 : 900))}</p>` : ''}</article>`;
  }
  function lightSlide(group, list, M, idx) {
    const cols = list.length === 3 ? 'three-cols' : list.length === 2 ? 'two-cols' : '';
    const cards = list.map((x) => lightCard(x.section, x.m)).join('');
    const body = `<div class="slide-body body-stack">${cols ? `<div class="${cols} grow" style="height:auto;">${cards}</div>` : `<div class="grow" style="display:flex;min-height:0">${cards.replace('class="info-card', 'style="flex:1" class="info-card')}</div>`}</div>`;
    const gname = group.provider && BT.data.providers[group.provider] ? BT.data.providers[group.provider].label : group.title;
    const title = list.length === 1 ? list[0].section.title : `${gname} · visão geral`;
    return slide('s' + idx, `${gname}${group.account ? ' · ' + group.account : ''} · ${M.nome}`, title, `${list.map((x) => x.section.title).join(' · ')} · ${M.mesRef}`, body, list.length === 1 ? list[0].section.icon : group.icon);
  }

  // ── capa, agenda, resumo executivo e encerramento ──
  // capa do book: fundo escuro, logos, "Book Técnico", cliente, subtítulo e a linha de dados (referência, ambientes…)
  const cover = (M, img) => {
    const items = [['Referência', M.mesRef], ['Ambientes', M.ambientes], ['Responsável', M.responsavel], ...BT.book.coverTeam(M)].filter(([, v]) => v && v !== '—');
    return `<section class="slide cover" data-slide="capa"><div class="cover-bg"></div><div class="cover-edge"></div><div class="cover-line"></div><div class="cover-content">
    <div class="cover-logos"><img src="${img.logo}" alt="inventCloud" class="brand-logo">${img.client ? `<img src="${img.client}" alt="${esc(M.nome)}" class="cover-logo-cliente">` : ''}</div>
    <div class="cover-eyebrow">Book Técnico</div>
    <h1 class="cover-title">${esc(clip(M.nome, 40))}</h1>
    <div class="cover-sub">${esc(M.subtitulo || 'Relatório Mensal de Infraestrutura e Operações')}</div>
    <div class="cover-row">${items.map(([l, v]) => `<div class="cover-item"><div class="l">${esc(l)}</div><div class="v">${esc(clip(v, 40))}</div></div>`).join('')}</div></div>
    <footer class="cover-footer">inventCloud — Confidencial · Copyright © ${new Date().getFullYear()} inventCloud</footer></section>`;
  };
  let AG = '';
  function agenda(parts) {
    const out = [];
    // até 6 menus por slide (2×2 ou 3×2); mais que isso, divididos por igual
    const pages = Math.ceil(parts.length / 6); const per = Math.ceil(parts.length / pages);
    for (let i = 0; i < parts.length; i += per) {
      const chunk = parts.slice(i, i + per);
      const cards = chunk.map((p, k) => {
        const secs = p.sections.map((s) => s.section.title);
        return `<article class="agenda-card"><div class="agenda-num">${String(i + k + 1).padStart(2, '0')}</div><h3>${esc(clip(p.group.title, 40))}</h3><ul>${secs.slice(0, 5).map((s) => `<li>${esc(clip(s, 40))}</li>`).join('')}${secs.length > 5 ? `<li>+ ${secs.length - 5} seção(ões)</li>` : ''}</ul></article>`;
      }).join('');
      out.push(`<section class="slide" data-slide="agenda${i ? '-' + (i / per + 1) : ''}"><header class="slide-header"><div class="slide-eyebrow">Book Técnico · ${esc(AG)}</div><h2 class="slide-title"><span class="slide-ic">🧭</span><span>Agenda</span></h2></header><div class="slide-body agenda-grid${chunk.length > 4 ? ' cols-3' : ''}">${cards}</div>${footer()}</section>`);
    }
    return out.join('');
  }
  function executive(M, all) {
    // os números que mais dizem: indicadores do book, pontuações e alertas antes das contagens de planilha
    const kpis = all.flatMap((x, n) => x.m.kpis.map((k, j) => Object.assign({}, k, { n: n * 100 + j, foot: k.foot && k.foot !== x.section.title ? k.foot : x.section.title })))
      .sort((a, b) => (b.prio || 2) - (a.prio || 2) || a.n - b.n).slice(0, MAX_KPIS);
    const ins = all.flatMap((x) => x.m.insights.map((i) => Object.assign({}, i, { title: i.title }))).sort((a, b) => ({ risk: 0, warn: 1 }[a.tone] ?? 2) - ({ risk: 0, warn: 1 }[b.tone] ?? 2));
    const reading = ins.length ? ins : all.flatMap((x) => x.m.notes.slice(0, 1).map((t) => ({ tone: 'info', title: x.section.title, text: t })));
    const ficha = [['Cliente', M.nome], ['Referência', M.mesRef], ['Ambientes', M.ambientes], ['Responsável', M.responsavel], ...BT.book.coverTeam(M), ['Seções', String(all.length)]]
      .filter(([, v]) => v && v !== '—').map(([label, value]) => ({ label, value }));
    const cards = [reading.length ? insightsCard('Leitura do período', reading) : '', detailCard('Ficha', ficha)].filter(Boolean);
    return slide('resumo', `Resumo executivo · ${M.nome}`, 'Resumo executivo', `Os números principais de ${M.mesRef}`,
      `<div class="slide-body chart-body">${kpiRow(kpis)}<div class="chart-content">${cards.join('')}</div></div>`, '📊');
  }
  const thanks = (img) => `<section class="slide thanks" data-slide="obrigado"><div class="thanks-bg"></div><div class="cover-edge"></div><div class="thanks-content"><img src="${img.logo}" alt="inventCloud" class="brand-logo"><h1 class="thanks-title">Obrigado</h1><p class="thanks-sub">inventCloud · Book Técnico</p></div>
    <footer class="cover-footer">inventCloud — Confidencial · Copyright © ${new Date().getFullYear()} inventCloud</footer></section>`;

  /** Slides (HTML das <section>) a partir do book. img = { mark, client } em data URI. */
  function slides(state, selection, img, opts) {
    const o = optsOf(opts);
    const parts = BT.book.collect(state, selection);
    const M = BT.book.meta(state, parts);
    const ctx = { target: 'web', state };
    FOOT = `<span>inventCloud — Confidencial</span><span>${esc(M.nome)} · ${esc(M.mesRef)}</span><span class="foot-gerado">Gerado em ${esc(U.today())}</span>`;
    AG = `${M.nome} · ${M.mesRef}`;
    const all = [];
    parts.forEach(({ group, sections }) => sections.forEach(({ section, blocks }) => {
      const m = summarize(section, blocks, ctx); // o resumo executivo usa os números mesmo sem os slides de resumo
      const vis = visualsOf(section, blocks, ctx, o);
      const sum = hasContent(m) && (o.summary || o.executive);
      if (sum || vis.length) all.push({ group, section, m, vis, sum });
    }));
    const usedParts = parts.map((p) => Object.assign({}, p, { sections: p.sections.filter((s) => all.some((x) => x.section === s.section)) })).filter((p) => p.sections.length);
    // seções leves seguidas do mesmo menu: até 3 por slide; as demais, um slide cada
    const body = []; let pend = [];
    let seq = 0; const n = () => ++seq; // número de cada slide (ids únicos: s1, v2, s3…)
    const flush = () => { if (pend.length) body.push(lightSlide(pend[0].group, pend, M, n())); pend = []; };
    all.forEach((x) => {
      if (o.summary && hasContent(x.m)) {
        if (isLight(x.m) && !x.vis.length) { if (pend.length && (pend[0].group !== x.group || pend.length === 3)) flush(); pend.push(x); return; }
        flush();
        const only = listOnly(x.m);
        if (!only) body.push(sectionSlide(x.group, x.section, x.m, M, n()));
        x.m.extra.forEach((e) => body.push(sectionSlide(x.group, { title: e.title, icon: x.section.icon }, e, M, n())));
        listSlides(x.group, x.section, x.m, M, n, only).forEach((sl) => body.push(sl));
      }
      flush();
      groupCharts(x.vis).forEach((v) => visualSlides(x.group, x.section, v, M, n).forEach((sl) => body.push(sl)));
    });
    flush();
    const withSummary = all.filter((x) => x.sum);
    return { M, count: all.length, html: [cover(M, img), o.agenda && usedParts.length ? agenda(usedParts) : '', o.executive && withSummary.length ? executive(M, withSummary) : '', ...body, thanks(img)].join('\n') };
  }

  // ── arquivo único: CSS, scripts e imagens embutidos ──
  const ASSETS = 'assets/deck/';
  const CSS = ['css/styles.css', 'css/componentes.css', 'css/tema-claro.css', 'css/tipografia.css', 'css/tema-book.css'];
  const JS = ['js/vendor/pptxgen.bundle.js', 'js/deck-pptx.js', 'js/deck.js', 'js/escala.js', 'js/ajuste.js', 'js/opcoes.js'];
  let cache = null;
  async function assets() {
    if (cache) return cache;
    const get = async (f) => {
      const r = await fetch(ASSETS + f, { cache: 'no-cache' });
      if (!r.ok) throw new Error(`Arquivo do template de apresentação não encontrado: ${ASSETS}${f}`);
      return r;
    };
    const dataUrl = (blob) => new Promise((ok, fail) => { const fr = new FileReader(); fr.onload = () => ok(fr.result); fr.onerror = fail; fr.readAsDataURL(blob); });
    try {
      const mark = await dataUrl(await (await get('img/inventcloud-mark.png')).blob());
      const text = (f) => get(f).then((r) => r.text());
      cache = { css: (await Promise.all(CSS.map(text))).join('\n'), js: await Promise.all(JS.map(text)), mark };
    } catch (e) {
      throw new Error(location.protocol === 'file:' ? 'A apresentação precisa do Book Técnico aberto pelo servidor (npm run dev, container ou app local).' : e.message);
    }
    return cache;
  }
  const safeScript = (s) => String(s).replace(/<\/script/gi, '<\\/script');
  const safeStyle = (s) => String(s).replace(/<\/style/gi, '<\\/style');

  /** HTML completo da apresentação (texto) e o nome do arquivo. */
  async function build(state, selection, opts) {
    const A = await assets();
    const client = BT.safeSrc(state.meta.logoCliente) || '';
    const S = slides(state, selection, { mark: A.mark, logo: BT.data.LOGO_WHITE, client }, opts);
    const title = `Book Técnico — ${S.M.nome} — ${S.M.mesRef}`;
    const html = `<!DOCTYPE html>
<html lang="pt-BR"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${esc(title)}</title>
<meta name="generator" content="Book Técnico${BT.api && BT.api.version ? ' v' + esc(BT.api.version) : ''} · apresentação">
<style>${safeStyle(A.css)}
.hbar-row{grid-template-columns:minmax(0,300px) minmax(80px,1fr) minmax(44px,auto)}
.hbar-name{min-width:0;overflow-wrap:anywhere;white-space:normal;line-height:1.25}
.insight-list.compact .insight{flex:0 0 auto;justify-content:flex-start}
.hero-detail-value{text-align:right}
.deck-card-note{margin:14px 0 0}
.deck-figs{display:grid;gap:16px;min-height:0;grid-template-columns:1fr}
.deck-figs.n2,.deck-figs.n4{grid-template-columns:1fr 1fr}.deck-figs.n3{grid-template-columns:1fr 1fr 1fr}.deck-figs.n4{grid-template-rows:1fr 1fr}
.deck-fig{display:flex;flex-direction:column;min-height:0;height:100%}
.deck-fig .img-frame{flex:1;min-height:0}
.deck-fig img{max-width:100%;max-height:100%;object-fit:contain}
.deck-charts .img-frame{padding:6px}
.deck-charts img{width:100%;height:100%}
.deck-fig-title{font-weight:700;font-size:15px;margin:0 0 8px;color:var(--ink,#1f2547)}
.deck-list{display:flex;min-height:0}.deck-list>.info-card{flex:1;overflow:hidden}
.deck-list-table{width:100%;font-size:15px;table-layout:auto}.deck-list-table td{vertical-align:top;line-height:1.3;overflow-wrap:anywhere}
.deck-list-table th,.deck-list-table td.nw{white-space:nowrap;overflow-wrap:normal}.deck-list-table .badge{white-space:nowrap}
</style></head><body class="book-skin">
<main class="deck" id="deck"${client ? ` data-logo-cliente="${esc(client)}"` : ''}>
${S.html}
</main>
<nav class="controls" aria-label="Navegação"><button id="prevBtn" aria-label="Slide anterior">◀</button><div class="counter"><span id="curSlide">1</span> / <span id="totalSlides">1</span></div><button id="nextBtn" aria-label="Próximo slide">▶</button></nav>
<div class="progress-bar" id="progressBar" style="width: 0%;"></div>
<button id="overviewBtn" class="overview-btn" aria-label="Visão geral">▦</button>
<div id="overview" class="overview hidden" aria-hidden="true"><div class="overview-grid" id="overviewGrid"></div></div>
<script>window.DECK_MARK=${JSON.stringify(A.mark)};</script>
${A.js.map((j) => `<script>${safeScript(j)}</script>`).join('\n')}
</body></html>`;
    return { html, M: S.M, count: S.count, total: (S.html.match(/<section class="slide/g) || []).length, name: `apresentacao-${U.slug(S.M.nome)}-${U.slug(S.M.mesRef)}` };
  }

  /** Baixa a apresentação em HTML (abre no navegador; dentro dela: Gerar PDF e Gerar PPTX). */
  BT.exporters.deckHtml = async function (state, selection, opts) {
    const r = await build(state, selection, opts);
    U.download(r.html, r.name + '.html', 'text/html;charset=utf-8');
    return r;
  };

  /** Baixa a apresentação em PowerPoint: monta o HTML num quadro invisível de 1600×900 e usa o gerador do template. */
  BT.exporters.deckPptx = async function (state, selection, opts) {
    const r = await build(state, selection, opts);
    const frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true'); frame.tabIndex = -1;
    Object.assign(frame.style, { position: 'fixed', left: '-20000px', top: '0', width: '1600px', height: '900px', border: '0', visibility: 'visible' });
    document.body.appendChild(frame);
    try {
      await new Promise((ok, fail) => { frame.onload = ok; frame.onerror = () => fail(new Error('Não foi possível montar a apresentação.')); frame.srcdoc = r.html; });
      const w = frame.contentWindow;
      for (let i = 0; i < 100 && !(w.DECK_PPTX && w.PptxGenJS); i++) await new Promise((ok) => setTimeout(ok, 100));
      if (!w.DECK_PPTX) throw new Error('O gerador de PowerPoint do template não carregou.');
      for (let i = 0; i < 100 && !w.DECK_FIT_DONE; i++) await new Promise((ok) => setTimeout(ok, 100)); // texto já ajustado ao espaço
      await Promise.all([...frame.contentDocument.images].map((im) => (im.complete ? null : new Promise((ok) => { im.onload = im.onerror = ok; }))));
      const out = await w.DECK_PPTX.base64();
      const bin = atob(out.base64); const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      U.download(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' }), r.name + '.pptx');
      return Object.assign(r, { slides: out.n });
    } finally { frame.remove(); }
  };

  BT.exporters.deck = { build, slides, summarize, badgeTone, listPages, visualsOf, visualList, DEFAULTS, chartFit, chartPages, groupCharts, CHART_CELL };
})(window.BT);
