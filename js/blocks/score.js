/* ═══ Bloco: Cloud Security Score (pontuação, recomendações e alertas de segurança por cloud) ═══
 * Preenchido à mão, pela sincronização (OCI Cloud Guard, AWS Security Hub, Azure Defender for Cloud)
 * ou pelo ZIP: <cloud>/security-score.csv, security-recomendacoes.csv, security-alertas.csv.
 * data: { title, provider, items: [{ label, value, scale?, source, detail, desc, risk }],
 *   value: 0–100% por padrão; scale = faixa própria "de X até Y" e nomes/limites das faixas (score-scale.js)
 *         recs: { columns, rows }, alerts: { columns, rows }, note }
 * As colunas de recomendações/alertas seguem o formato de cada cloud (FORMATS).
 */
(function (BT) {
  const h = BT.h;
  const num = (v) => { const n = parseFloat(String(v).replace(',', '.').replace('%', '')); return isFinite(n) ? Math.max(0, Math.min(100, n)) : null; };
  // escala, faixas (Excellent ≥ 90 · Good · Fair · Bad por padrão) e formato do valor de cada item: score-scale.js
  const S = BT.blocks.scoreScale;
  const filled = (b) => (b.data.items || []).filter((i) => S.value(i) != null);
  /** Descrição e risk score do item. Books antigos tinham tudo no detalhe ("Excelente · risk score 2186"): separa aqui. */
  function parts(i) {
    let desc = String(i.desc || '').trim(), risk = String(i.risk || '').trim(), detail = String(i.detail || '').trim();
    const RX = /^(.*?)\s*·?\s*risk score\s*([\d.,]+)\s*$/i;
    let m = desc.match(RX); if (m) { if (!risk) risk = m[2]; desc = m[1].trim(); }
    m = detail.match(RX); if (m) { if (!risk) risk = m[2]; detail = m[1].trim(); }
    if (!desc && detail && /^(excelente|excellent|boa|bom|good|regular|fair|ruim|poor|bad)$/i.test(detail)) { desc = detail; detail = ''; }
    return { desc, risk, detail };
  }
  const rowsOf = (t) => ((t && t.rows) || []).filter((r) => r.some((c) => String(c).trim()));

  // formato de recomendações e alertas de cada cloud (mesmas colunas que a API devolve)
  const FORMATS = {
    oci: { recsTitle: 'Recomendações (Cloud Guard)', recs: ['Recomendação', 'Risco', 'Problemas', 'Compartimento'], alertsTitle: 'Problemas abertos (Cloud Guard)', alerts: ['Problema', 'Risco', 'Recurso', 'Tipo', 'Compartimento', 'Detectado em'] },
    aws: { recsTitle: 'Controles reprovados (Security Hub)', recs: ['Controle', 'Título', 'Severidade', 'Recursos reprovados', 'Região'], alertsTitle: 'Findings críticos e altos (GuardDuty, Inspector…)', alerts: ['Título', 'Produto', 'Severidade', 'Recurso', 'Última ocorrência'] },
    azure: { recsTitle: 'Recomendações (Defender for Cloud)', recs: ['Recomendação', 'Severidade', 'Recursos não íntegros', 'Assinatura'], alertsTitle: 'Alertas de segurança (Defender for Cloud)', alerts: ['Alerta', 'Severidade', 'Recurso', 'Data', 'Status', 'Assinatura'] },
    gcp: { recsTitle: 'Achados (Security Command Center)', recs: ['Achado', 'Categoria', 'Severidade', 'Recursos afetados', 'Projeto'], alertsTitle: 'Ameaças (Security Command Center)', alerts: ['Alerta', 'Severidade', 'Recurso', 'Data', 'Status', 'Projeto'] },
    vmware: { recsTitle: 'Recomendações de segurança (vSphere / Skyline)', recs: ['Recomendação', 'Severidade', 'Objeto', 'Cluster / Host'], alertsTitle: 'Alarmes de segurança (vCenter)', alerts: ['Alarme', 'Severidade', 'Objeto', 'Data', 'Status'] },
    ovm: { recsTitle: 'Recomendações de segurança (Oracle VM)', recs: ['Recomendação', 'Severidade', 'Servidor', 'Server Pool'], alertsTitle: 'Eventos e alertas (Oracle VM Manager)', alerts: ['Evento', 'Severidade', 'Objeto', 'Data', 'Status'] },
    m365: { recsTitle: 'Ações recomendadas (Microsoft Secure Score)', recs: ['Recomendação', 'Categoria', 'Pontos atuais', 'Pontos possíveis'], alertsTitle: 'Alertas de segurança', alerts: ['Alerta', 'Severidade', 'Recurso', 'Data', 'Status'] },
    generic: { recsTitle: 'Recomendações', recs: ['Recomendação', 'Severidade', 'Recurso', 'Status'], alertsTitle: 'Alertas', alerts: ['Alerta', 'Severidade', 'Recurso', 'Data', 'Status'] }
  };
  const fmtOf = (p) => FORMATS[p] || FORMATS.generic;
  /** Tabelas vazias no formato da cloud. */
  const scoreTables = (p) => ({ provider: FORMATS[p] ? p : 'generic', recs: { columns: fmtOf(p).recs.slice(), rows: [] }, alerts: { columns: fmtOf(p).alerts.slice(), rows: [] } });

  // severidade → badge do book
  const SEVCLS = (v) => { const s = String(v).toLowerCase(); return /cr[ií]tic|critical|disaster|desastre/.test(s) ? 'br' : /alta|high/.test(s) ? 'br' : /m[ée]dia|medium|moderate/.test(s) ? 'by' : /baixa|low|minor/.test(s) ? 'bg_' : /info/.test(s) ? 'bx' : ''; };
  const isSevCol = (c) => /severidade|risco|severity|risk/i.test(c);
  // níveis de risco que dá para escolher na importação (tela de revisão da sincronização e do ZIP)
  const LEVELS = BT.data.levels.LEVELS.risks.map(([k, l]) => [k, l]); // lista única: js/data/levels.js
  const levelOf = (v) => {
    const s = String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    return /critic|disaster|desastre/.test(s) ? 'critica' : /alta|high/.test(s) ? 'alta' : /media|medium|moderate/.test(s) ? 'media' : /baixa|low|minor/.test(s) ? 'baixa' : /info/.test(s) ? 'info' : '';
  };
  /** Importação: deixa só as recomendações/alertas dos riscos escolhidos. Linha sem risco reconhecido sempre fica. */
  function filterRisks(data, want) {
    const out = Object.assign({}, data);
    ['recs', 'alerts'].forEach((k) => {
      const t = data[k]; if (!t) return;
      const si = t.columns.findIndex(isSevCol);
      out[k] = Object.assign({}, t, { rows: si < 0 ? t.rows.slice() : t.rows.filter((r) => { const l = levelOf(r[si]); return !l || want.includes(l); }) });
    });
    return out;
  }
  /** Quantas recomendações/alertas há de cada risco (para a tela de revisão). */
  function riskCounts(data) {
    const c = {};
    ['recs', 'alerts'].forEach((k) => {
      const t = data && data[k]; if (!t) return;
      const si = t.columns.findIndex(isSevCol); if (si < 0) return;
      rowsOf(t).forEach((r) => { const l = levelOf(r[si]); if (l) c[l] = (c[l] || 0) + 1; });
    });
    return c;
  }

  // ── o que mostrar no book (data.show) ──
  const SHOW_DEF = { recs: true, alerts: true, compare: true, evolution: false };
  const show = (d) => Object.assign({}, SHOW_DEF, d.show || {});

  // ── comparativo: pontuação dos books dos meses anteriores (data.history = [{ label, mes: 'AAAA-MM', value }], data.month = mês do book) ──
  const MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const mesLabel = (m) => { const [y, mo] = String(m).split('-'); return `${MES[Number(mo) - 1] || mo}/${String(y).slice(2)}`; };
  const hist = (d, label) => (d.history || []).filter((x) => x.label === label && d.month && x.mes < d.month && S.parse(x.value) != null);
  /** Meses anteriores com pontuação guardada (do mais antigo ao mais recente). */
  const prevMonths = (d) => [...new Set((d.history || []).filter((x) => d.month && x.mes < d.month && S.parse(x.value) != null).map((x) => x.mes))].sort();
  /** Mês usado no comparativo: o escolhido no editor ou, por padrão, o mais recente que tiver pontuação. */
  const compareMonth = (d) => { const ms = prevMonths(d); return ms.includes(d.compareWith) ? d.compareWith : ms[ms.length - 1] || ''; };
  /** Pontuação do mês de comparação e a variação ("▲ +7 pts"). Sem mês anterior, não mostra nada. */
  function compare(d, i) {
    if (!show(d).compare || !d.month) return null;
    const cm = compareMonth(d); if (!cm) return null;
    const prev = hist(d, i.label).find((x) => x.mes === cm); const n = S.value(i);
    if (!prev || n == null) return null;
    const p = S.value(i, prev.value); const diff = Math.round((n - p) * 10) / 10;
    const unit = S.of(i).pct ? ' pts' : '';
    const arrow = diff > 0 ? `▲ +${fmtN(diff)}${unit}` : diff < 0 ? `▼ ${fmtN(diff)}${unit}` : '= sem variação';
    const better = S.pos(i) - S.pos(i, prev.value); // escala invertida: subir o número pode ser piorar
    return { text: `${mesLabel(prev.mes)}: ${S.text(i, prev.value)} · ${arrow}`, color: better > 0 ? '#00a37a' : better < 0 ? '#d64545' : '#9098b8' };
  }
  const fmtN = (n) => String(n).replace('.', ',');
  const chart = (data, ctx) => BT.blocks.renderBook({ type: 'chart', include: true, data: Object.assign({ source: 'manual', table: {}, showValues: true, legend: true, height: 220, unit: '' }, data) }, ctx);
  /** Gráfico de evolução (opcional). Os gráficos de risco saíram: o cartão e as tabelas já trazem os números por risco. */
  function extras(b, ctx) {
    const d = b.data; const sh = show(d); let out = '';
    if (sh.evolution && d.month) {
      const items = filled(b).filter((i) => hist(d, i.label).length);
      if (items.length) {
        const months = [...new Set(items.flatMap((i) => hist(d, i.label).map((x) => x.mes)))].sort().slice(-5).concat(d.month);
        const series = items.map((i) => ({ name: i.label || 'Score', values: months.map((m) => { const v = m === d.month ? i.value : (hist(d, i.label).find((x) => x.mes === m) || {}).value; return v == null ? '' : S.value(i, v) ?? ''; }) }));
        out += chart({ title: 'Evolução da pontuação', kind: 'line', labels: months.map(mesLabel), series, unit: items.every((i) => S.of(i).pct) ? '%' : '', legend: series.length > 1, height: 200 }, ctx);
      }
    }
    return out;
  }

  /** Cartão largo de uma pontuação: medidor em anel, nível, régua da escala e o resumo de riscos (recomendações / problemas). */
  function hero(d, i, risk, sh) {
    const n = S.pos(i); const lv = S.level(i); const p = parts(i); const sc = S.of(i); const vt = S.text(i);
    const r = 46; const L = 2 * Math.PI * r; const len = ((n || 0) / 100) * L;
    const fs = vt.length > 7 ? 15 : vt.length > 5 ? 19 : 24; // número grande (escala em pontos) cabe no anel
    const rl = S.ruler(i);
    const ring = `<svg width="132" height="132" viewBox="0 0 120 120" role="img" aria-label="${BT.esc(vt)}"><circle cx="60" cy="60" r="${r}" fill="none" stroke="#eeedf7" stroke-width="11"/><circle cx="60" cy="60" r="${r}" fill="none" stroke="${lv.c}" stroke-width="11" stroke-linecap="round" stroke-dasharray="${len} ${L - len}" transform="rotate(-90 60 60)"/><text x="60" y="64" text-anchor="middle" font-size="${fs}" font-weight="800" fill="${lv.c}" font-family="Poppins,Segoe UI,Arial">${BT.esc(vt)}</text><text x="60" y="80" text-anchor="middle" font-size="8" fill="#5f6788" font-family="Poppins,Segoe UI,Arial">${BT.esc(sc.pct ? 'de 100' : `${S.text(i, sc.min)}–${S.text(i, sc.max)}`)}</text></svg>`;
    const c = compare(d, i);
    const tiles = [];
    if (sh.recs && risk.recs) tiles.push(['Recomendações', risk.recs, '#5E3FE1']);
    if (sh.alerts && risk.alerts) tiles.push(['Problemas abertos', risk.alerts, '#DC5282']);
    [['critica', 'Críticos', '#b5192a'], ['alta', 'Altos', '#e05020'], ['media', 'Médios', '#d99a00'], ['baixa', 'Baixos', '#3c9cc4']].forEach(([k, l, col]) => { if (risk.by[k]) tiles.push([l, risk.by[k], col]); });
    return `<div class="bsh" style="--lv:${lv.c}">
      <div class="bsh-ring">${ring}<span class="bsh-lv" style="background:${lv.c}">${BT.esc(lv.t)}</span></div>
      <div class="bsh-info"><div class="bsh-kick">Cloud Security Score</div><div class="bsh-name">${BT.esc(i.label || 'Score')}</div>
        ${i.source || p.detail ? `<div class="bsh-src">${BT.esc([i.source, p.detail].filter(Boolean).join(' · '))}</div>` : ''}
        ${p.desc || p.risk ? `<div class="bsh-meta">${p.desc ? `<span><small>Descrição</small><b>${BT.esc(p.desc)}</b></span>` : ''}${p.risk ? `<span><small>Risk score</small><b>${BT.esc(p.risk)}</b></span>` : ''}</div>` : ''}
        <div class="bsh-scale"><div class="bsh-track">${rl.zones.map((z, k) => `<span style="width:${z.to - z.from}%;background:${z.b.pale}${k === 0 ? ';border-radius:4px 0 0 4px' : k === 3 ? ';border-radius:0 4px 4px 0' : ''}"></span>`).join('')}<i style="left:${n || 0}%"></i></div><div class="bsh-marks">${rl.marks.map(([pp, t], k) => `<span${k ? ` style="left:${pp}%"` : ''}>${BT.esc(t)}</span>`).join('')}</div><div class="bsh-legend">${rl.legend.map((x) => `<span><b style="background:${x.c}"></b>${BT.esc(x.t)}</span>`).join('')}</div></div>
        ${c ? `<div class="bsh-cmp" style="color:${c.color};border-color:${c.color}33;background:${c.color}0f">${BT.esc(c.text)}</div>` : ''}</div>
      ${tiles.length ? `<div class="bsh-risk">${tiles.map(([l, v, col]) => `<div style="--c:${col}"><b>${v}</b><span>${BT.esc(l)}</span></div>`).join('')}</div>` : ''}
    </div>`;
  }
  /** Quantos itens há nas recomendações, nos problemas e por risco (o que aparece no book). */
  function riskSummary(d, sh) {
    const by = {}; const out = { recs: sh.recs ? rowsOf(d.recs).length : 0, alerts: sh.alerts ? rowsOf(d.alerts).length : 0, by };
    ['recs', 'alerts'].forEach((k) => { if (!sh[k] || !d[k]) return; const si = (d[k].columns || []).findIndex(isSevCol); if (si >= 0) rowsOf(d[k]).forEach((r) => { const l = levelOf(r[si]); if (l) by[l] = (by[l] || 0) + 1; }); });
    return out;
  }

  /** Editor simples de planilha (colunas fixas pelo formato, linhas livres). */
  function gridEditor(t, ctx, title) {
    const wrap = h('details', { class: 'score-grid', open: rowsOf(t).length > 0 });
    const body = h('div');
    const draw = () => {
      body.innerHTML = '';
      const tb = h('table', { class: 'score-tbl' });
      tb.appendChild(h('tr', {}, [...t.columns.map((c) => h('th', {}, c)), h('th', {}, '')]));
      t.rows.forEach((r, ri) => tb.appendChild(h('tr', {}, [...t.columns.map((_, ci) => h('td', {}, h('input', { class: 'inp inp-sm', value: r[ci] || '', oninput: (e) => { r[ci] = e.target.value; ctx.save(); } }))),
        h('td', {}, h('button', { class: 'btn-icon', title: 'Remover linha', onclick: () => { t.rows.splice(ri, 1); ctx.save(); draw(); } }, '✕'))])));
      body.append(h('div', { class: 'score-tbl-wrap' }, tb),
        h('button', { class: 'btn btn-ghost btn-xs', onclick: () => { t.rows.push(t.columns.map(() => '')); ctx.save(); draw(); wrap.open = true; } }, '＋ Linha'));
    };
    draw();
    wrap.append(h('summary', {}, `${title} (${rowsOf(t).length})`), body);
    return wrap;
  }

  function tableHtml(t, title, ctx) {
    const rows = rowsOf(t); if (!rows.length) return '';
    const sevIdx = t.columns.findIndex(isSevCol);
    const cols = BT.blocks.filledColumns(rows, t.columns.length); // colunas sem nenhum dado não aparecem
    if (ctx && ctx.target === 'word') {
      const th = cols.map((i) => t.columns[i]).map((c) => `<td style="background:#171C37;color:#fff;padding:5pt;font-family:Arial;font-size:7.5pt;font-weight:bold">${BT.esc(c)}</td>`).join('');
      const tr = rows.map((r, ri) => '<tr>' + cols.map((i) => `<td style="background:${ri % 2 ? BT.blocks.ZEBRA : '#ffffff'};border-bottom:1px solid #d3d6e6;padding:5pt;font-family:Arial;font-size:8.5pt;vertical-align:top">${BT.blocks.wordText(r[i] || '')}</td>`).join('') + '</tr>').join('');
      return `<p style="font-family:Arial;font-size:9pt;font-weight:bold;color:#5E3FE1;margin:10pt 0 4pt">${BT.esc(title)}</p><table width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse"><tr>${th}</tr>${tr}</table>`;
    }
    return `<div class="btbl-title">${BT.esc(title)}</div><table class="btbl compact"><thead><tr>${cols.map((i) => `<th>${BT.esc(t.columns[i])}</th>`).join('')}</tr></thead><tbody>${
      rows.map((r) => '<tr>' + cols.map((i) => { const v = r[i] || ''; return `<td>${i === sevIdx && v && SEVCLS(v) ? `<span class="bk ${SEVCLS(v)}">${BT.esc(v)}</span>` : BT.blocks.cellText(v)}</td>`; }).join('') + '</tr>').join('')}</tbody></table>`;
  }

  BT.blocks.register('score', {
    label: 'Cloud Security Score', icon: '🛡️', desc: 'Pontuação de segurança, recomendações e alertas por cloud', order: 55,
    create: () => Object.assign({ title: 'Cloud Security Score', items: [{ label: '', value: '', source: '', detail: '', desc: '', risk: '' }], note: '' }, scoreTables('generic')),
    isEmpty: (b) => { const sh = show(b.data); return !filled(b).length && !(sh.recs && rowsOf(b.data.recs).length) && !(sh.alerts && rowsOf(b.data.alerts).length); },
    editor(block, ctx) {
      const d = block.data;
      if (!d.recs || !d.alerts) Object.assign(d, scoreTables(d.provider || 'generic'), { provider: d.provider || 'generic' });
      const list = h('div', { class: 'score-edit' });
      const draw = () => {
        list.innerHTML = '';
        d.items.forEach((it, i) => {
          if (!it.desc && !it.risk) { const p = parts(it); if (p.desc || p.risk) Object.assign(it, p); } // detalhe antigo "Excelente · risk score N" vira os dois campos
          const set = (k) => (e) => { it[k] = e.target.value; ctx.save(); if (k === 'value') badge.replaceWith(badge = mk()); };
          const mk = () => { const lv = S.level(it); return h('span', { class: 'score-badge', style: { background: S.value(it) == null ? '#5f6788' : lv.c } }, lv.t); };
          let badge = mk();
          const sc = S.of(it);
          const valIn = h('input', { class: 'inp score-val', value: it.value, placeholder: sc.pct ? '0–100' : `${sc.min}–${sc.max}`, inputmode: 'decimal', oninput: set('value') });
          // escala do item (0–100% ou de X até Y) e as faixas: muda o selo e o placeholder na hora
          const scaleEd = S.editor(it, () => { ctx.save(); badge.replaceWith(badge = mk()); const s2 = S.of(it); valIn.placeholder = s2.pct ? '0–100' : `${s2.min}–${s2.max}`; });
          list.appendChild(h('div', { class: 'score-row' }, [
            h('input', { class: 'inp', value: it.label, placeholder: 'Cloud / conta (ex.: AWS · PRD)', oninput: set('label') }),
            valIn,
            badge,
            h('input', { class: 'inp', value: it.source || '', placeholder: 'Fonte (ex.: Security Hub)', oninput: set('source') }),
            h('input', { class: 'inp', value: it.desc || '', placeholder: 'Descrição (ex.: Excelente)', oninput: set('desc') }),
            h('input', { class: 'inp score-risk', value: it.risk || '', placeholder: 'Risk score (ex.: 2186)', inputmode: 'decimal', oninput: set('risk') }),
            h('input', { class: 'inp', value: it.detail || '', placeholder: 'Detalhe (ex.: 120 de 150 controles)', oninput: set('detail') }),
            h('button', { class: 'btn-icon', title: 'Remover', onclick: () => { d.items.splice(i, 1); ctx.save(); draw(); } }, '✕'),
            scaleEd
          ]));
        });
        list.appendChild(h('button', { class: 'btn btn-ghost btn-xs', onclick: () => { d.items.push({ label: '', value: '', source: '', detail: '', desc: '', risk: '' }); ctx.save(); draw(); } }, '＋ Pontuação'));
      };
      draw();
      const grids = h('div');
      const drawGrids = () => { grids.innerHTML = ''; grids.append(gridEditor(d.recs, ctx, '💡 ' + fmtOf(d.provider).recsTitle), gridEditor(d.alerts, ctx, '🚨 ' + fmtOf(d.provider).alertsTitle)); };
      drawGrids();
      const format = h('select', { class: 'inp inp-sm', onchange: async (e) => {
        const p = e.target.value;
        if ((rowsOf(d.recs).length || rowsOf(d.alerts).length) && !(await BT.ui.modal.confirm('Trocar o formato muda as colunas de recomendações e alertas e apaga as linhas atuais. Continuar?', { okText: 'Trocar', danger: true }))) { e.target.value = d.provider; return; }
        Object.assign(d, scoreTables(p)); ctx.save(); drawGrids();
      } }, BT.data.providerList.filter((v) => FORMATS[v]).map((v) => h('option', { value: v, selected: v === (d.provider || 'generic') }, BT.data.providers[v].label)));
      const sh = show(d);
      // comparativo e evolução só ficam disponíveis quando há mês anterior com pontuação
      const needsHist = { compare: true, evolution: true };
      const boxes = {};
      const toggle = (k, label) => { const el = BT.ui.opt.check(sh[k], label, (on) => { d.show = Object.assign(show(d), { [k]: on }); ctx.save(); drawHist(); }); boxes[k] = el.input; return el; };
      const showRow = BT.ui.opt.group('Mostrar no book', [
        toggle('recs', '💡 Recomendações'), toggle('alerts', '🚨 Problemas / alertas'),
        toggle('compare', '↔️ Comparativo com o mês passado'), toggle('evolution', '📈 Gráfico de evolução')]);
      const histInfo = h('div', { class: 'set-help', style: { margin: '4px 0 0', display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' } });
      const drawHist = () => {
        const ms = prevMonths(d);
        Object.keys(needsHist).forEach((k) => { if (!boxes[k]) return; boxes[k].disabled = !ms.length; boxes[k].checked = !!ms.length && show(d)[k]; boxes[k].parentNode.title = ms.length ? '' : 'Sem pontuação em meses anteriores deste cliente'; });
        histInfo.innerHTML = '';
        if (!ms.length) { histInfo.append('Sem pontuação em meses anteriores deste cliente: o comparativo e o gráfico de evolução ficam desligados.'); return; }
        // mês do comparativo: o mais recente por padrão, ou o escolhido aqui
        const sel = h('select', { class: 'inp inp-sm', style: { width: 'auto' }, disabled: !show(d).compare, onchange: (e) => { d.compareWith = e.target.value; ctx.save(); } },
          [h('option', { value: '', selected: !ms.includes(d.compareWith) }, `Mais recente (${mesLabel(ms[ms.length - 1])})`), ...ms.slice().reverse().map((m) => h('option', { value: m, selected: d.compareWith === m }, mesLabel(m)))]);
        histInfo.append(h('span', {}, 'Comparar com:'), sel, h('span', { class: 'muted' }, `Meses com pontuação: ${ms.map(mesLabel).join(', ')}`));
      };
      drawHist();
      // busca sozinha a pontuação dos meses anteriores ao abrir o bloco (sem precisar clicar)
      (async () => {
        const key = BT.store.sessionId && BT.api.keyOf(BT.store.sessionId); if (!key) return;
        const before = JSON.stringify([d.history, d.month]);
        try { await loadHistory(d, key); } catch (e) { return; }
        if (JSON.stringify([d.history, d.month]) !== before) ctx.save();
        if (document.body.contains(histInfo)) drawHist();
      })();
      return h('div', {}, [BT.blocks.titleInput(block, ctx), list, showRow, histInfo,
        h('div', { class: 'score-fmt' }, [h('span', { class: 'lbl' }, 'Formato de recomendações e alertas'), format]), grids,
        h('input', { class: 'inp', style: { marginTop: '8px' }, value: d.note || '', placeholder: 'Observação (opcional)', oninput: (e) => { d.note = e.target.value; ctx.save(); } })]);
    },
    render(b, ctx) {
      const d = b.data; const f = fmtOf(d.provider); const sh = show(d);
      const risk = riskSummary(d, sh);
      // um cartão largo por pontuação (ocupa a largura toda); o resumo de riscos vai só no primeiro
      const cards = filled(b).map((i, k) => hero(d, i, k ? { recs: 0, alerts: 0, by: {} } : risk, sh)).join('');
      return BT.blocks.titleHtml(b, ctx) + (cards ? `<div class="bsh-list">${cards}</div>` : '') + extras(b, ctx)
        + (sh.recs ? tableHtml(d.recs, f.recsTitle, ctx) : '') + (sh.alerts ? tableHtml(d.alerts, f.alertsTitle, ctx) : '')
        + (d.note ? `<p class="bscore-note">${BT.esc(d.note)}</p>` : '');
    },
    word(b, ctx) {
      const d = b.data; const f = fmtOf(d.provider); const sh = show(d);
      const rows = filled(b).map((i) => {
        const lv = S.level(i); const p = parts(i);
        return `<tr><td style="border:1px solid #e8e6f8;padding:6pt;font-family:Arial;font-size:9pt">${BT.esc(i.label || 'Score')}</td>
          <td style="border:1px solid #e8e6f8;padding:6pt;font-family:Arial;font-size:14pt;font-weight:bold;color:${lv.c};text-align:center">${BT.esc(S.text(i))}</td>
          <td style="border:1px solid #e8e6f8;padding:6pt;font-family:Arial;font-size:9pt;color:${lv.c}">${lv.t}${(() => { const c = compare(d, i); return c ? `<br><span style="font-size:7.5pt;color:${c.color}">${BT.esc(c.text)}</span>` : ''; })()}</td>
          <td style="border:1px solid #e8e6f8;padding:6pt;font-family:Arial;font-size:8pt;color:#666">${BT.esc([i.source, p.detail].filter(Boolean).join(' · '))}${[p.desc && 'Descrição: <b>' + BT.esc(p.desc) + '</b>', p.risk && 'Risk score: <b>' + BT.esc(p.risk) + '</b>'].filter(Boolean).map((x) => '<br>' + x).join('')}</td></tr>`;
      }).join('');
      return BT.blocks.titleHtml(b, ctx) + (rows ? `<table width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;margin:6pt 0">${rows}</table>` : '') + extras(b, ctx)
        + (sh.recs ? tableHtml(d.recs, f.recsTitle, ctx) : '') + (sh.alerts ? tableHtml(d.alerts, f.alertsTitle, ctx) : '')
        + (d.note ? `<p style="font-family:Arial;font-size:8pt;color:#666">${BT.esc(d.note)}</p>` : '');
    }
  });

  /** Converte uma planilha de pontuação (API ou ZIP) em itens do bloco. Colunas reconhecidas por nome. */
  function scoreItemsFromSheet(sheet, prefix = '') {
    const f = sheet.fields || [];
    const col = (re) => f.find((x) => re.test(String(x).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()));
    const cVal = col(/^(pontuacao|score|secure ?score|security ?score|nota|percentual|%|valor)$/) || col(/score|pontua|percent|nota/);
    const cMax = col(/^(maximo|max|max ?score)$/);
    const cLab = col(/^(cloud|conta|escopo|account|subscription|assinatura|tenant|tenancy|projeto|project|nome|name|regiao|region)$/);
    const cSrc = col(/^(fonte|source|ferramenta|tool)$/);
    const cDesc = col(/^(descricao|description|classificacao|rating|classificacao do score)$/);
    const cRisk = col(/^(risk ?score|pontuacao de risco|indice de risco)$/);
    const cDet = col(/^(detalhe|detalhes|status|observacao)$/);
    return (sheet.rows || []).map((r) => {
      let v = num(r[cVal]); const mx = parseFloat(r[cMax]);
      if (v != null && isFinite(mx) && mx > 0 && mx !== 100) v = Math.round((parseFloat(String(r[cVal]).replace(',', '.')) / mx) * 1000) / 10;
      const it = { label: [prefix, cLab ? r[cLab] : ''].filter(Boolean).join(' · '), value: v == null ? '' : String(v), source: cSrc ? r[cSrc] : '', detail: cDet ? r[cDet] : '',
        desc: cDesc ? String(r[cDesc] ?? '') : '', risk: cRisk ? String(r[cRisk] ?? '') : '' };
      return Object.assign(it, parts(it));
    }).filter((i) => i.value !== '');
  }
  /** Bloco completo a partir das planilhas da API: score, score_recs, score_alerts. */
  function scoreFromSheets(p, sheets, label) {
    const d = Object.assign({ title: 'Cloud Security Score', items: [], note: '' }, scoreTables(p));
    sheets.forEach((sh) => {
      if (sh.kind === 'score') d.items.push(...scoreItemsFromSheet(sh, label));
      const t = sh.kind === 'score_recs' ? 'recs' : sh.kind === 'score_alerts' ? 'alerts' : null;
      if (t && sh.rows.length) d[t] = { columns: sh.fields.slice(), rows: sh.rows.map((r) => sh.fields.map((f) => String(r[f] ?? ''))) };
    });
    return d;
  }
  /** Busca a pontuação dos books dos 5 meses anteriores (mesmo cliente e área) e guarda em data.history. */
  async function loadHistory(d, key) {
    const out = [];
    const labels = (d.items || []).map((i) => i.label);
    for (let back = 1; back <= 5; back++) {
      const dt = new Date(Number(key.ano), Number(key.mes) - 1 - back, 1);
      const mes = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
      let st = null;
      try { st = await BT.api.getBook({ cliente: key.cliente, ano: String(dt.getFullYear()), mes: mes.slice(5), area: key.area }); } catch (e) { /* sem book naquele mês */ }
      for (const g of (st && st.groups) || []) for (const s2 of g.sections || []) for (const b of s2.blocks || []) {
        if (b.type !== 'score') continue;
        for (const it of (b.data && b.data.items) || []) if (labels.includes(it.label) && S.parse(it.value) != null && !out.some((x) => x.label === it.label && x.mes === mes)) out.push({ label: it.label, mes, value: String(it.value) });
      }
    }
    d.history = out.sort((a2, b2) => a2.mes.localeCompare(b2.mes));
    d.month = `${key.ano}-${String(key.mes).padStart(2, '0')}`;
    return d;
  }
  Object.assign(BT.blocks, { scoreItemsFromSheet, scoreFromSheets, scoreTables, SCORE_FORMATS: FORMATS, RISK_LEVELS: LEVELS, riskLevelOf: levelOf, filterRisks, riskCounts, loadScoreHistory: loadHistory });
})(window.BT);
