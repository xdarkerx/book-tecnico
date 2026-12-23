/* ═══ Blocos: painéis de storage e backup (visual igual aos books de referência) ═══
 * - storage-health: NAS / SAN — Resumo (Storage on-premises: saúde operacional e pontos de atenção, storages físicos via SNMP)
 *     data = { title, origin, period, devices: [{ name, local, vendor, model, capacity, used, pct, issues:[{sev,text}], firmwareUpdate }], firmwareNote, show }
 * - object-storage: Object Storage — distribuição por compartimento (buckets da cloud)
 *     data = { title, origin, period, provider, providerLabel, buckets: [{ name, group, gb, region }], show }
 * - backup-panel: Backup — visão consolidada das políticas (ou dos backups do mês) por compartimento
 *     data = { title, origin, period, provider, providerLabel, policies: [{ name, group, incr, full, sched }], jobs: [{ name, group, ok }], fetchedAt, regions, show }
 * Os painéis são preenchidos pela sincronização (🔄) ou por uma planilha do book (data.fromTable: os indicadores são
 * recalculados a cada render a partir das linhas atuais) e podem ser ajustados no editor (partes exibidas, observação).
 * BT.blocks.infra.{storageHealth, objectStorage, backup} montam os dados a partir das planilhas da sincronização.
 */
(function (BT) {
  const h = BT.h;
  const esc = BT.esc;
  const nf = (n, d = 0) => Number(n || 0).toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d });
  const pctTxt = (n) => nf(n, n % 1 ? 1 : 0) + '%';
  const sizeTxt = (gb) => (gb >= 1000 ? nf(gb / 1000, 2) + ' TB' : nf(gb, gb < 10 ? 1 : 1) + ' GB');

  // ícones (traço, herdam a cor)
  const I = {
    stack: '<rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7.5h.01M7 16.5h.01"/>',
    db: '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5"/><path d="M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>',
    folder: '<path d="M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9c-2.5-2.7-3.8-5.7-3.8-9S9.5 5.7 12 3z"/>',
    cube: '<path d="M12 2 3 7v10l9 5 9-5V7z"/><path d="m3 7 9 5 9-5M12 12v10"/>',
    shield: '<path d="M7 18a5 5 0 1 1 1-9.9A6 6 0 0 1 19.5 10 4 4 0 0 1 18 18z"/><path d="m9.5 13 2 2 3.5-3.5"/>',
    doc: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h4"/><path d="M14 3v5h5M14 3l5 5v3"/><circle cx="17" cy="17" r="4"/><path d="m15.5 17 1 1 2-2"/>',
    device: '<rect x="6" y="2" width="12" height="20" rx="2"/><path d="M9 6h6M9 9h6M9 18h.01M12 18h.01M15 18h.01"/>',
    pin: '<path d="M12 22s7-6.3 7-12a7 7 0 0 0-14 0c0 5.7 7 12 7 12z"/><circle cx="12" cy="10" r="2.5"/>',
    check: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
    warn: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/>',
    crit: '<circle cx="12" cy="12" r="9"/><path d="M12 7v6M12 16.5h.01"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5h.01"/>',
    lock: '<path d="M12 2 4 5v6c0 5 3.4 9 8 11 4.6-2 8-6 8-11V5z"/><rect x="9" y="11" width="6" height="5" rx="1"/><path d="M10 11V9.5a2 2 0 0 1 4 0V11"/>',
    net: '<rect x="9" y="2" width="6" height="6" rx="1.5"/><rect x="2" y="16" width="6" height="6" rx="1.5"/><rect x="16" y="16" width="6" height="6" rx="1.5"/><path d="M12 8v4M5 16v-4h14v4"/>',
    chart: '<path d="M4 4v16h16"/><path d="M8 16v-4M12 16V8M16 16v-6"/>',
    up: '<path d="M12 19V5M6 11l6-6 6 6"/>', down: '<path d="M12 5v14M6 13l6 6 6-6"/>',
    cal: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>'
  };
  const icon = (k, size = 20, color = 'currentColor') => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${I[k]}</svg>`;
  const C = { p: '#5E3FE1', blue: '#1f6feb', green: '#16a34a', orange: '#f59e0b', red: '#e11d48', pink: '#DC5282', sky: '#0ea5e9', mt: '#8890b0' };
  const kpi = (ic, color, value, label, sub) => `<div class="ipn-kpi" style="--c:${color}"><div class="ipn-ic" style="background:${color}14;color:${color}">${icon(ic, 22)}</div><div><div class="ipn-l">${esc(label)}</div><div class="ipn-v">${esc(value)}</div>${sub ? `<div class="ipn-s">${esc(sub)}</div>` : ''}</div></div>`;
  const head = (ic, kicker, title, sub, aside = '') => `<div class="ipn-head"><div class="ipn-hl"><div class="ipn-hic">${icon(ic, 26, C.p)}</div><div>${kicker ? `<div class="ipn-kick">${esc(kicker)}</div>` : ''}<div class="ipn-title">${esc(title)}</div>${sub ? `<div class="ipn-sub">${sub}</div>` : ''}</div></div>${aside}</div>`;
  const bars = (rows, max, unit) => rows.map((r) => `<div class="ipn-bar"><div class="ipn-bn">${esc(r.label)}</div><div class="ipn-track"><span style="width:${Math.max(2, (r.value / (max || 1)) * 100)}%;background:${r.color || `linear-gradient(90deg,${C.p},#8b6cf6)`}"></span></div><div class="ipn-bv">${nf(r.value)}${unit ? `<small>${esc(unit(r.value))}</small>` : ''}</div>${r.pct != null ? `<div class="ipn-bp">${pctTxt(r.pct)}</div>` : ''}</div>`).join('');
  /** Rosca em SVG: parts = [{ value, color }] */
  function donut(parts, center, sub, size = 150) {
    const total = parts.reduce((n, p) => n + p.value, 0) || 1; const r = 42; const L = 2 * Math.PI * r; let off = 0;
    const arcs = parts.filter((p) => p.value > 0).map((p) => { const len = (p.value / total) * L; const s = `<circle cx="60" cy="60" r="${r}" fill="none" stroke="${p.color}" stroke-width="14" stroke-dasharray="${len} ${L - len}" stroke-dashoffset="${-off}" transform="rotate(-90 60 60)"/>`; off += len; return s; }).join('');
    return `<svg width="${size}" height="${size}" viewBox="0 0 120 120" role="img" aria-label="${esc(center + ' ' + sub)}"><circle cx="60" cy="60" r="${r}" fill="none" stroke="#eeedf7" stroke-width="14"/>${arcs}<text x="60" y="60" text-anchor="middle" font-size="${String(center).length > 6 ? 13 : 17}" font-weight="800" fill="#171C37" font-family="Poppins,Segoe UI,Arial">${esc(center)}</text><text x="60" y="75" text-anchor="middle" font-size="7" fill="#5f6788" font-family="Poppins,Segoe UI,Arial">${esc(sub)}</text></svg>`;
  }
  const note = (html) => `<div class="ipn-note">${icon('info', 18, C.p)}<div>${html}</div></div>`;
  /** parte do painel ligada? (d.show[k] === false esconde) */
  const on = (d, k) => !(d.show && d.show[k] === false);
  /** fonte no rodapé do painel (desligada por padrão; liga no editor) */
  const src = (t, d) => (t && d && d.show && d.show.fonte === true ? `<div class="ipn-src">${esc(t)}</div>` : '');
  /** linha de indicadores: list = [[chave, html]]; cada um pode ser desligado no editor (show['k_' + chave]) */
  const kpiRow = (d, list) => { const ks = list.filter(([k, x]) => x && on(d, 'k_' + k)).map(([, x]) => x); return ks.length ? `<div class="ipn-kpis${ks.length >= 5 ? ' k5' : ''}" style="--n:${ks.length}">${ks.join('')}</div>` : ''; };
  const wOn = (d, list) => list.filter(([k]) => on(d, 'k_' + k)).map(([, l, v]) => [l, v]);

  // ── Storage On-Premises: saúde operacional ──
  const CLS = { ok: ['OK', C.green], cap: ['Capacidade', C.orange], hw: ['Hardware', C.blue], crit: ['Crítico', C.red] };
  function classOf(d) {
    if ((d.issues || []).some((x) => x.sev === 'crit') || d.pct >= 90) return 'crit';
    if ((d.issues || []).some((x) => x.sev === 'warn')) return 'hw';
    if (d.pct >= 80) return 'cap';
    return 'ok';
  }
  function healthModel(d) {
    const devs = (d.devices || []).map((x) => Object.assign({}, x, { cls: classOf(x), local: x.local && x.local !== '—' ? x.local : 'Sem localidade' }));
    const count = (c) => devs.filter((x) => x.cls === c).length;
    const locals = [...new Set(devs.map((x) => x.local))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
    const byLocal = locals.map((l) => { const list = devs.filter((x) => x.local === l); return { local: l, n: list.length, c: Object.fromEntries(Object.keys(CLS).map((k) => [k, list.filter((x) => x.cls === k).length])) }; });
    const capList = devs.filter((x) => x.pct >= 80).sort((a, b) => b.pct - a.pct);
    const crit = devs.filter((x) => x.cls === 'crit');
    const fw = devs.filter((x) => x.firmwareUpdate).length;
    return { devs, count, locals, byLocal, capList, crit, fw, nLocals: locals.filter((l) => l !== 'Sem localidade').length };
  }
  const resumo = (c) => [['ok', 'OK'], ['cap', 'capacidade'], ['hw', 'hardware'], ['crit', 'crítico']].filter(([k]) => c[k]).map(([k, l]) => `${c[k]} ${k === 'crit' && c[k] > 1 ? 'críticos' : l}`).join(' – ') + (c.ok && !c.cap && !c.hw && !c.crit ? ' — sem alerta' : '');
  const critText = (x) => {
    const parts = []; if (x.pct >= 80) parts.push(`${pctTxt(x.pct)} de utilização`);
    (x.issues || []).forEach((i) => parts.push(i.text));
    return parts.join(' e ') || 'ponto crítico';
  };
  function healthHtml(d) {
    const show = Object.assign({ kpis: true, local: true, saude: true, origem: true, capacidade: true, pontos: true }, d.show);
    const M = healthModel(d); const n = M.devs.length; const att = n - M.count('ok');
    const fwNote = (d.firmwareNote || '').trim() || (M.fw ? `${M.fw} storage(s) com atualização de firmware disponível.` : '');
    const aside = fwNote ? `<div class="ipn-fw">${icon('crit', 26, C.p)}<div><b>Atualização de firmware</b><div>${esc(fwNote)}</div></div></div>` : '';
    let out = head('db', '', 'NAS / SAN — Resumo', `Storage on-premises: condição dos equipamentos por localidade, capacidade, saúde do parque e destaques críticos${d.period ? ` — <b style="color:${C.p}">${esc(d.period)}</b>` : ''}`, aside);
    if (show.kpis) out += kpiRow(d, [['eq', kpi('device', C.p, n, 'Equipamentos', 'inventariados')], ['loc', M.nLocals ? kpi('pin', C.blue, M.nLocals, 'Localidades', 'unidades') : ''], ['ok', kpi('check', C.green, M.count('ok'), 'Sem alerta', 'do parque')], ['att', kpi('warn', C.orange, att, 'Com ponto de atenção', 'do parque')], ['crit', kpi('crit', C.red, M.count('crit'), 'Críticos', 'equipamentos')]]);
    const right = [];
    if (show.saude) right.push(`<div class="ipn-card"><div class="ipn-h">Saúde do parque</div><div class="ipn-donut">${donut([{ value: M.count('ok'), color: C.green }, { value: att, color: C.p }], String(n), 'equipamentos', 130)}<div class="ipn-leg"><div><span class="ipn-dot" style="background:${C.p}"></span><b>${att}</b> com atenção (${n ? Math.round((att / n) * 100) : 0}%)</div><div><span class="ipn-dot" style="background:${C.green}"></span><b>${M.count('ok')}</b> sem alerta (${n ? Math.round((M.count('ok') / n) * 100) : 0}%)</div></div></div></div>`);
    if (show.origem) {
      const o = [{ label: 'Hardware / degradação', value: M.count('hw'), color: C.p }, { label: 'Capacidade crítica', value: M.count('cap'), color: C.orange }, { label: 'Crítico / indisponibilidade', value: M.count('crit'), color: C.red }];
      right.push(`<div class="ipn-card"><div class="ipn-h">Origem principal dos pontos de atenção</div><div class="ipn-bars-o">${bars(o, Math.max(...o.map((x) => x.value), 1))}</div></div>`);
    }
    if (show.local || right.length) {
      out += `<div class="ipn-grid${show.local && right.length ? '' : ' one'}">`;
      if (show.local) {
        const legend = Object.values(CLS).map(([l, c]) => `<span><span class="ipn-dot" style="background:${c}"></span>${l}</span>`).join('');
        out += `<div class="ipn-card"><div class="ipn-h">Condição por localidade</div><div class="ipn-legend">${legend}</div><table class="ipn-tbl"><thead><tr><th>Localidade</th><th>Equipamentos</th><th></th><th>Condição (resumo)</th></tr></thead><tbody>${M.byLocal.map((l) => `<tr><td><b>${esc(l.local)}</b></td><td>${l.n} equipamento${l.n !== 1 ? 's' : ''}</td><td class="ipn-chips">${Object.entries(CLS).filter(([k]) => l.c[k]).map(([k, [, c]]) => `<span class="ipn-chip" style="background:${c}">${l.c[k]}</span>`).join('')}</td><td>${esc(resumo(l.c))}</td></tr>`).join('')}</tbody></table></div>`;
      }
      if (right.length) out += `<div class="ipn-col">${right.join('')}</div>`;
      out += '</div>';
    }
    if (show.capacidade && M.capList.length) {
      const half = Math.ceil(M.capList.length / 2);
      const col = (list) => `<div>${list.map((x) => `<div class="ipn-cap">${icon('info', 16, C.p)}<span>${esc(x.name)}</span><b>${pctTxt(x.pct)}</b></div>`).join('')}</div>`;
      out += `<div class="ipn-card ipn-mt"><div class="ipn-h">Capacidade crítica</div><div class="ipn-2col">${col(M.capList.slice(0, half))}${col(M.capList.slice(half))}</div></div>`;
    }
    if (show.pontos && M.crit.length) {
      const half = Math.ceil(M.crit.length / 2);
      const col = (list) => `<div>${list.map((x) => `<div class="ipn-pt"><span class="ipn-dot big" style="background:${C.red}"></span><div><b>${esc(x.name)}${x.local && x.local !== 'Sem localidade' ? ` (${esc(x.local)})` : ''}</b> — ${esc(critText(x))}.</div></div>`).join('')}</div>`;
      out += `<div class="ipn-card ipn-mt"><div class="ipn-h">Pontos críticos</div><div class="ipn-2col">${col(M.crit.slice(0, half))}${col(M.crit.slice(half))}</div></div>`;
    }
    out += src(d.fetchedAt ? `Fonte: SNMP dos storages · coletado em ${d.fetchedAt}` : '', d);
    return `<div class="ipn">${out}</div>`;
  }
  function healthWord(d) {
    const M = healthModel(d); const n = M.devs.length;
    let out = wKpis(wOn(d, [['eq', 'Equipamentos', n], ...(M.nLocals ? [['loc', 'Localidades', M.nLocals]] : []), ['ok', 'Sem alerta', M.count('ok')], ['att', 'Com ponto de atenção', n - M.count('ok')], ['crit', 'Críticos', M.count('crit')]]));
    out += wTable(['Localidade', 'Equipamentos', 'Condição (resumo)'], M.byLocal.map((l) => [l.local, String(l.n), resumo(l.c)]));
    if (M.capList.length) out += wTitle('Capacidade crítica') + wTable(['Storage', 'Uso'], M.capList.map((x) => [x.name, pctTxt(x.pct)]));
    if (M.crit.length) out += wTitle('Pontos críticos') + wTable(['Storage', 'Ponto crítico'], M.crit.map((x) => [x.name + (x.local !== 'Sem localidade' ? ` (${x.local})` : ''), critText(x)]));
    return out;
  }

  /** Nome da coluna usada para agrupar quando não é compartimento/conta… (ex.: planilha agrupada por "Ferramenta"). */
  const byWord = (d, dflt) => (d.groupLabel ? String(d.groupLabel).toLowerCase() : dflt);
  const plural = (w) => { w = String(w || ''); return /ão$/i.test(w) ? w.slice(0, -2) + 'ões' : /[aeiouáéíóúê]$/i.test(w) ? w + 's' : w; };
  const NOGROUP = 'Não informado';
  const named = (list) => list.filter(([g]) => g !== '—');
  const showGroup = (g) => (g === '—' ? NOGROUP : g);

  // ── Object Storage por compartimento ──
  const REGION = { 'sa-saopaulo-1': 'São Paulo', 'sa-vinhedo-1': 'Vinhedo', 'sa-east-1': 'São Paulo', brazilsouth: 'São Paulo', brazilsoutheast: 'Rio de Janeiro', 'southamerica-east1': 'São Paulo', 'us-east-1': 'N. Virginia', 'us-ashburn-1': 'Ashburn', 'us-phoenix-1': 'Phoenix' };
  const regionName = (r) => REGION[String(r || '').toLowerCase()] || r;
  const groupWord = (p) => ({ oci: 'Compartimentos', azure: 'Resource groups', aws: 'Contas', gcp: 'Projetos' }[p] || 'Grupos');
  const groupCount = (p, n) => `${n} ${(n === 1 ? { oci: 'compartimento', azure: 'resource group', aws: 'conta', gcp: 'projeto' }[p] || 'grupo' : groupWord(p).toLowerCase())}`;
  function osModel(d) {
    const b = d.buckets || [];
    const total = b.reduce((n, x) => n + (x.gb || 0), 0);
    const groups = {}; b.forEach((x) => { const g = groups[x.group || '—'] = groups[x.group || '—'] || { n: 0, gb: 0 }; g.n++; g.gb += x.gb || 0; });
    const byCount = Object.entries(groups).sort((a, c) => c[1].n - a[1].n || c[1].gb - a[1].gb);
    const byVol = Object.entries(groups).filter(([, g]) => g.gb > 0).sort((a, c) => c[1].gb - a[1].gb);
    const regions = [...new Set(b.map((x) => x.region).filter(Boolean))];
    return { b, total, byCount, byVol, regions, used: b.filter((x) => x.gb > 0).length, nGroups: named(byCount).length };
  }
  function osHtml(d) {
    const show = Object.assign({ kpis: true, grupos: true, volume: true }, d.show);
    const M = osModel(d); const P = d.providerLabel || 'Cloud';
    let out = head('cube', [P, d.period].filter(Boolean).join(' • '), 'Object Storage — Distribuição por ' + (d.groupLabel || (d.provider === 'oci' ? 'Compartimento' : 'Grupo')), 'Visão consolidada de buckets e volume armazenado');
    if (show.kpis) out += kpiRow(d, [['buckets', kpi('stack', C.p, M.b.length, 'Buckets', 'inventariados')], ['volume', M.total ? kpi('db', C.blue, sizeTxt(M.total), 'Volume total', 'armazenados') : ''], ['grupos', M.nGroups ? kpi('folder', C.p, M.nGroups, plural(d.groupLabel) || groupWord(d.provider), 'com buckets') : ''], ['regioes', M.regions.length ? kpi('globe', C.green, M.regions.length, 'Regiões ' + P, M.regions.map(regionName).join(' + ')) : '']]);
    const cards = [];
    if (show.grupos && M.nGroups) {
      cards.push(`<div class="ipn-card"><div class="ipn-h">Buckets por ${byWord(d, d.provider === 'oci' ? 'compartimento' : 'grupo')}</div><div class="ipn-hs">Quantidade e participação no total</div>${bars(M.byCount.slice(0, 10).map(([g, x]) => ({ label: showGroup(g), value: x.n, pct: (x.n / M.b.length) * 100 })), M.byCount[0][1].n)}
        <div class="ipn-foot"><div>${icon('check', 22, C.p)}<div><b>${M.used}</b><span>Buckets com consumo</span></div></div><div>${icon('crit', 22, C.mt)}<div><b>${M.b.length - M.used}</b><span>Buckets sem consumo registrado</span></div></div></div></div>`);
    }
    if (show.volume && M.byVol.length && !(M.byVol.length === 1 && M.byVol[0][0] === '—')) {
      const COLORS = [C.p, C.blue, C.pink, C.orange, C.green];
      const top = M.byVol.slice(0, 3); const rest = M.byVol.slice(3).reduce((n, [, g]) => n + g.gb, 0);
      const parts = [...top.map(([g, x], i) => ({ label: g, gb: x.gb, color: COLORS[i] })), ...(rest > 0 ? [{ label: 'Outros', gb: rest, color: '#b7bcd1' }] : [])];
      const lead = top[0];
      cards.push(`<div class="ipn-card"><div class="ipn-h">Distribuição do volume</div><div class="ipn-hs">${esc(lead[0])} concentra a maior parte do armazenamento</div><div class="ipn-donut">${donut(parts.map((p) => ({ value: p.gb, color: p.color })), sizeTxt(M.total), 'VOLUME TOTAL', 160)}<div class="ipn-vleg">${parts.map((p) => `<div style="border-color:${p.color}"><b>${esc(p.label)}</b><span>${sizeTxt(p.gb)}</span><em style="color:${p.color}">${pctTxt(Math.round((p.gb / (M.total || 1)) * 1000) / 10)}</em></div>`).join('')}</div></div>${!on(d, 'nota') ? '' : note(`${esc(lead[0])} concentra ${pctTxt(Math.round((lead[1].gb / (M.total || 1)) * 1000) / 10)} do volume armazenado`)}</div>`);
    }
    if (cards.length) out += `<div class="ipn-grid${cards.length === 1 ? ' one' : ''}">${cards.join('')}</div>`;
    out += src(`Fonte: Inventário ${P}${d.fetchedAt ? ' · coletado em ' + d.fetchedAt : ''}`, d);
    return `<div class="ipn">${out}</div>`;
  }
  function osWord(d) {
    const M = osModel(d);
    return wKpis(wOn(d, [['buckets', 'Buckets', M.b.length], ...(M.total ? [['volume', 'Volume total', sizeTxt(M.total)]] : []), ...(M.nGroups ? [['grupos', plural(d.groupLabel) || groupWord(d.provider), M.nGroups]] : []), ...(M.regions.length ? [['regioes', 'Regiões', M.regions.map(regionName).join(' + ')]] : [])]))
      + wTable([d.groupLabel || (d.provider === 'oci' ? 'Compartimento' : 'Grupo'), 'Buckets', '%', 'Volume'], M.byCount.map(([g, x]) => [showGroup(g), String(x.n), pctTxt(Math.round((x.n / (M.b.length || 1)) * 1000) / 10), sizeTxt(x.gb)]));
  }

  // ── Backup por compartimento ──
  function bkModel(d) {
    const pol = d.policies || []; const jobs = d.jobs || [];
    const mode = pol.length ? 'pol' : 'jobs';
    const list = mode === 'pol' ? pol : jobs;
    const groups = {}; list.forEach((x) => { groups[x.group || '—'] = (groups[x.group || '—'] || 0) + 1; });
    const byGroup = Object.entries(groups).sort((a, b) => b[1] - a[1]);
    const incr = pol.reduce((n, x) => n + (x.incr || 0), 0); const full = pol.reduce((n, x) => n + (x.full || 0), 0); const sched = pol.reduce((n, x) => n + (x.sched || 0), 0);
    const ok = jobs.filter((x) => x.ok === true).length, fail = jobs.filter((x) => x.ok === false).length, act = jobs.filter((x) => x.ok == null && x.act).length;
    // "protegidos": a planilha lista os itens com backup (Ativo, Protegido…) e não o resultado de cada execução
    return { mode, list, byGroup, nGroups: named(byGroup).length, incr, full, sched, ok, fail, act, other: mode === 'jobs' ? jobs.length - ok - fail - act : 0, items: act > 0 && !ok && !fail };
  }
  const bkIn = (d, M) => (M.nGroups && !d.groupLabel ? ` em <b>${groupCount(d.provider, M.nGroups)}</b>` : '');
  /** Indicadores do backup: [[chave, cor, ícone, valor, rótulo, rodapé]] — os mesmos em todos os estilos, no Word e na apresentação. */
  function bkKpis(d, M) {
    const P = d.providerLabel || '', G = plural(d.groupLabel) || groupWord(d.provider);
    const grp = M.nGroups ? [['grupos', C.p, 'cube', M.nGroups, G, M.mode === 'pol' ? 'Com políticas próprias' : 'com backup']] : [];
    if (M.mode === 'pol') return [['total', C.p, 'doc', M.list.length, 'Políticas configuradas', 'Personalizadas' + (P ? ' · ' + P : '')], ...grp,
      ['a', C.blue, 'db', M.incr || (M.full ? 0 : M.sched), M.incr || M.full ? 'Incrementais' : 'Agendamentos', 'Agendamentos'], ...(M.incr || M.full ? [['b', C.blue, 'db', M.full, 'Full', 'Agendamentos']] : [])];
    if (M.items) return [['total', C.p, 'doc', M.list.length, 'Itens com backup', P], ['c', C.green, 'check', M.act, 'Ativos', 'em funcionamento'], ...(M.other ? [['o', C.orange, 'info', M.other, 'Outra situação', 'conferir']] : []), ...grp];
    return [['total', C.p, 'doc', M.list.length, 'Backups no período', P], ['a', C.green, 'check', M.ok, 'Concluídos', 'com sucesso'], ...(M.act ? [['c', C.blue, 'shield', M.act, 'Ativos', 'em funcionamento']] : []),
      ['b', M.fail ? C.red : C.green, 'crit', M.fail, 'Com falha', 'no período'], ...(M.other ? [['o', C.orange, 'info', M.other, 'Sem resultado', 'em andamento ou outro']] : []), ...grp];
  }
  /** Resumo do backup em HTML (o texto escrito no editor, ou o automático). */
  function bkResumo(d, M) {
    if ((d.resumo || '').trim()) return esc(d.resumo.trim());
    return M.mode === 'pol'
      ? `<b>${M.list.length} política${M.list.length !== 1 ? 's' : ''} personalizada${M.list.length !== 1 ? 's' : ''}</b>${bkIn(d, M)}${M.sched ? `, com <b>${M.sched} agendamento${M.sched !== 1 ? 's' : ''}</b>${M.incr || M.full ? `: <b>${M.incr} incrementa${M.incr !== 1 ? 'is' : 'l'}</b> e <b>${M.full} Full</b>` : ''}` : ''}.${d.provider === 'oci' ? ' As políticas padrão Oracle (Gold, Silver e Bronze) não entram nessa contagem.' : ''}`
      : M.items ? `<b>${M.list.length} ${M.list.length !== 1 ? 'itens' : 'item'}</b> com backup${bkIn(d, M)}: <b>${M.act}</b> ativo${M.act !== 1 ? 's' : ''}${M.other ? ` e <b>${M.other}</b> em outra situação` : ''}.`
        : `<b>${M.list.length} backup${M.list.length !== 1 ? 's' : ''}</b> no período${bkIn(d, M)}: <b>${M.ok}</b> concluído${M.ok !== 1 ? 's' : ''}${M.act ? `, <b>${M.act}</b> ativo${M.act !== 1 ? 's' : ''}` : ''}${M.other ? `, <b>${M.other}</b> sem resultado final` : ''}${M.fail ? ` e <b>${M.fail}</b> com falha` : ' e nenhuma falha'}.`;
  }
  const bkUnit = (M) => (M.mode === 'pol' ? ['política', 'políticas'] : M.items ? ['item', 'itens'] : ['backup', 'backups']);
  const bkSub = (M) => (M.mode === 'pol' ? 'Visão consolidada das políticas de backup' : M.items ? 'Itens protegidos e situação do backup' : 'Visão consolidada dos backups do período');
  function bkHtml(d) {
    const show = Object.assign({ kpis: true, grupos: true, resumo: true }, d.show);
    const M = bkModel(d); const P = d.providerLabel || 'Cloud';
    const aside = d.period ? `<div class="ipn-badge">${icon('cal', 18, C.p)}<span>${esc(d.period.toUpperCase().replace(' ', '/'))}</span></div>` : '';
    let out = head('shield', '', `BACKUP — ${P}`, bkSub(M), aside);
    if (show.kpis) {
      out += kpiRow(d, bkKpis(d, M).map(([k, color, ic, v, l, f]) => [k, kpi(ic, color, v, l, f)]));
    }
    if (show.grupos && M.nGroups) {
      const GRAD = ['linear-gradient(90deg,#5E3FE1,#8b6cf6)', 'linear-gradient(90deg,#6a3ff0,#8b6cf6)', 'linear-gradient(90deg,#1f6feb,#3b8bf5)', 'linear-gradient(90deg,#0ea5e9,#22c3ee)', 'linear-gradient(90deg,#0ea5e9,#38d0f5)'];
      const max = M.byGroup[0][1]; const w = bkUnit(M);
      out += `<div class="ipn-card"><div class="ipn-h">Distribuição por ${byWord(d, d.provider === 'oci' ? 'compartimento' : 'grupo')}</div><div class="ipn-rule"></div>${M.byGroup.map(([g, n], i) => `<div class="ipn-bkrow"><div class="ipn-bn">${esc(showGroup(g))}</div><div class="ipn-track big"><span style="width:${Math.max(3, (n / max) * 100)}%;background:${GRAD[Math.min(i, GRAD.length - 1)]}"></span></div><div class="ipn-bkv"><b style="color:${i ? C.blue : C.p}">${n}</b><span>${n === 1 ? w[0] : w[1]}</span></div></div>`).join('')}</div>`;
    }
    if (show.resumo) out += note(bkResumo(d, M));
    out += src(['Fonte: Inventário ' + P, (d.regions || []).length ? 'Região ' + d.regions.map(regionName).join(' + ') : '', d.fetchedAt ? 'Coleta em ' + d.fetchedAt : '', d.period ? d.period.replace(' ', '/') : ''].filter(Boolean).join(' · '), d);
    return `<div class="ipn">${out}</div>`;
  }
  function bkWord(d) {
    const M = bkModel(d);
    return wKpis(wOn(d, bkKpis(d, M).map(([k, , , v, l]) => [k, l, v])))
      + (M.nGroups ? wTable([d.groupLabel || (d.provider === 'oci' ? 'Compartimento' : 'Grupo'), M.mode === 'pol' ? 'Políticas' : M.items ? 'Itens' : 'Backups'], M.byGroup.map(([g, n]) => [showGroup(g), String(n)])) : '')
      + (on(d, 'resumo') ? `<p style="font-family:Arial;font-size:9pt;margin:4pt 0">${bkResumo(d, M)}</p>` : '');
  }

  // ── Servidores / VMs: visão geral ──
  const OSC = { Windows: C.blue, Linux: C.p, Outros: '#b7bcd1' };
  const osFam = (s) => (/windows/i.test(s) ? 'Windows' : /linux|oracle|red ?hat|rhel|ubuntu|debian|cent ?os|suse|alma|rocky|amazon/i.test(s) ? 'Linux' : 'Outros');
  function vmModel(d) {
    const v = d.vms || [];
    const on = v.filter((x) => x.status === 'Ativo').length;
    const cpu = v.reduce((n, x) => n + (x.cpu || 0), 0); const ram = v.reduce((n, x) => n + (x.ram || 0), 0);
    const cnt = (f) => { const o = {}; v.forEach((x) => { const k = f(x) || '—'; o[k] = (o[k] || 0) + 1; }); return Object.entries(o).sort((a, b) => b[1] - a[1]); };
    const os = cnt((x) => osFam(x.os || '')); const groups = cnt((x) => x.group); const envs = cnt((x) => x.env);
    const topOs = cnt((x) => x.os).filter(([k]) => k !== '—').slice(0, 6); const hasOs = topOs.length > 0; // planilha sem a coluna de SO: não inventa "Outros"
    const sup = { semSuporte: v.filter((x) => x.suporte === 'Sem suporte'), atencao: v.filter((x) => x.suporte === 'Atenção') };
    return { v, on, off: v.length - on, cpu, ram, os, groups, envs, topOs, sup, hasOs, hasEnv: named(envs).length > 0 };
  }
  // como o mapeador de servidores agrupa as VMs em cada cloud (coluna "Grupo")
  const VM_GROUP = { oci: 'Compartimentos', azure: 'Resource groups', gcp: 'Projetos', aws: 'VPCs', vmware: 'Clusters', ovm: 'Grupos' };
  const vmGroupWord = (p) => ({ oci: 'compartimento', azure: 'resource group', gcp: 'projeto', aws: 'VPC', vmware: 'cluster' }[p] || 'grupo');
  function vmHtml(d) {
    const show = Object.assign({ kpis: true, grupos: true, so: true, ambientes: true, suporte: true }, d.show);
    const M = vmModel(d); const P = d.providerLabel || ''; const n = M.v.length;
    const cpuL = d.provider === 'oci' ? 'OCPUs' : 'vCPUs';
    let out = head('device', [P, d.period].filter(Boolean).join(' • '), 'Servidores / VMs por ' + byWord(d, vmGroupWord(d.provider)).replace(/^./, (c) => c.toUpperCase()), 'Inventário de máquinas virtuais: estado, capacidade alocada, sistemas operacionais e distribuição');
    // indicadores: só capacidade e risco (quantas VMs, ligadas e desligadas já estão no resumo e nos quadros)
    // AWS/Azure/GCP pela API não trazem CPU e memória (só o tamanho da instância): esses indicadores só aparecem quando há o dado
    const grpL = plural(d.groupLabel) || VM_GROUP[d.provider] || 'Grupos'; const nGrp = M.groups.filter(([g]) => g !== '—').length;
    if (show.kpis) out += kpiRow(d, [['cpu', M.cpu ? kpi('stack', C.blue, nf(M.cpu, M.cpu % 1 ? 1 : 0), cpuL, 'alocadas') : ''], ['ram', M.ram ? kpi('db', C.sky, sizeTxt(M.ram), 'Memória', 'alocada') : ''],
      ['grupos', nGrp ? kpi('device', C.p, nGrp, grpL, 'com VMs') : ''], ['suporte', !M.hasOs ? '' : kpi('crit', M.sup.semSuporte.length ? C.red : C.green, M.sup.semSuporte.length, 'SO sem suporte', M.sup.atencao.length ? M.sup.atencao.length + ' com fim em até 12 meses' : 'do fabricante')]]);
    const cards = [];
    if (show.grupos && M.groups.length && !(M.groups.length === 1 && M.groups[0][0] === '—')) cards.push(`<div class="ipn-card"><div class="ipn-h">VMs por ${byWord(d, vmGroupWord(d.provider))}</div><div class="ipn-hs">Quantidade e participação no total</div>${bars(M.groups.slice(0, 10).map(([g, x]) => ({ label: showGroup(g), value: x, pct: (x / n) * 100 })), M.groups[0][1])}</div>`);
    if (show.so && n && M.hasOs) {
      const parts = M.os.map(([k, x]) => ({ label: k, value: x, color: OSC[k] || OSC.Outros }));
      cards.push(`<div class="ipn-card"><div class="ipn-h">Sistemas operacionais</div><div class="ipn-hs">${esc(M.os[0][0])} é a maioria do parque</div><div class="ipn-donut">${donut(parts, String(n), 'VMs', 140)}<div class="ipn-vleg">${parts.map((p) => `<div style="border-color:${p.color}"><b>${esc(p.label)}</b><span>${p.value} VM${p.value !== 1 ? 's' : ''}</span><em style="color:${p.color}">${pctTxt(Math.round((p.value / n) * 1000) / 10)}</em></div>`).join('')}</div></div>${M.topOs.length ? `<div class="ipn-chipsrow">${M.topOs.map(([k, x]) => `<span>${esc(k)} <b>${x}</b></span>`).join('')}</div>` : ''}</div>`);
    }
    if (cards.length) out += `<div class="ipn-grid${cards.length === 1 ? ' one' : ''}">${cards.join('')}</div>`;
    const row2 = [];
    if (show.ambientes && M.hasEnv) {
      const EC = { 'Produção': C.p, 'Homologação': C.blue, 'Desenvolvimento': C.sky, DR: C.orange };
      row2.push(`<div class="ipn-card"><div class="ipn-h">Ambientes</div><div class="ipn-hs">Classificação pelo nome e pelo compartimento</div>${bars(M.envs.map(([k, x]) => ({ label: showGroup(k), value: x, pct: (x / n) * 100, color: EC[k] || C.mt })), M.envs[0][1])}</div>`);
    }
    if (show.suporte && (M.sup.semSuporte.length || M.sup.atencao.length)) {
      const list = (arr, color) => arr.slice(0, 6).map((x) => `<div class="ipn-pt"><span class="ipn-dot big" style="background:${color}"></span><div><b>${esc(x.name)}</b> — ${esc(x.os || 'SO desconhecido')}${x.eos ? ` (suporte até ${esc(x.eos)})` : ''}</div></div>`).join('') + (arr.length > 6 ? `<div class="ipn-hs">+ ${arr.length - 6} VM(s)</div>` : '');
      row2.push(`<div class="ipn-card"><div class="ipn-h">Ciclo de vida do SO</div><div class="ipn-hs"><b style="color:${C.red}">${M.sup.semSuporte.length}</b> sem suporte · <b style="color:${C.orange}">${M.sup.atencao.length}</b> com fim de suporte em até 12 meses</div>${list(M.sup.semSuporte, C.red)}${list(M.sup.atencao, C.orange)}</div>`);
    }
    if (row2.length) out += `<div class="ipn-grid ipn-mt${row2.length === 1 ? ' one' : ''}">${row2.join('')}</div>`;
    if (n && on(d, 'resumo')) out += note(`<b>${n} VM${n !== 1 ? 's' : ''}</b>, <b>${M.on}</b> ligada${M.on !== 1 ? 's' : ''}${M.off ? ` e <b>${M.off}</b> desligada${M.off !== 1 ? 's' : ''}` : ''}${M.cpu ? `, com <b>${nf(M.cpu, M.cpu % 1 ? 1 : 0)} ${cpuL}</b>` : ''}${M.ram ? ` e <b>${sizeTxt(M.ram)}</b> de memória alocados` : ''}.${M.sup.semSuporte.length ? ` <b>${M.sup.semSuporte.length}</b> com SO sem suporte do fabricante.` : ''}`);
    out += src(`Fonte: Inventário ${P}${d.fetchedAt ? ' · coletado em ' + d.fetchedAt : ''}`, d);
    return `<div class="ipn">${out}</div>`;
  }
  function vmWord(d) {
    const M = vmModel(d);
    return wKpis(wOn(d, [...(M.cpu ? [['cpu', d.provider === 'oci' ? 'OCPUs' : 'vCPUs', nf(M.cpu, M.cpu % 1 ? 1 : 0)]] : []), ...(M.ram ? [['ram', 'Memória', sizeTxt(M.ram)]] : []), ...(M.hasOs ? [['suporte', 'SO sem suporte', M.sup.semSuporte.length]] : [])]))
      + (on(d, 'resumo') ? `<p style="font-family:Arial;font-size:9pt;margin:4pt 0">${M.v.length} VM(s): ${M.on} ligada(s) e ${M.off} desligada(s).</p>` : '')
      + (named(M.groups).length ? wTable([byWord(d, vmGroupWord(d.provider)).replace(/^./, (c) => c.toUpperCase()), 'VMs'], M.groups.map(([g, x]) => [showGroup(g), String(x)])) : '')
      + (M.hasOs ? wTable(['Sistema operacional', 'VMs'], M.os.map(([g, x]) => [g, String(x)])) : '');
  }

  // ── Apresentação: os mesmos indicadores, distribuições e resumo do painel (sem o desenho) ──
  //   { kpis: [{ label, value, foot, tone }], bars: [{ title, rows: [{ name, value, label, detail }] }], insights, notes }
  const TONE = { [C.p]: 'purple', [C.blue]: 'cyan', [C.sky]: 'cyan', [C.green]: 'cyan', [C.orange]: 'amber', [C.red]: 'red' };
  const plain = (html) => String(html || '').replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').trim();
  /** list = [[chave, cor, valor, rótulo, rodapé]]: só os indicadores ligados no editor (e os que têm dado) */
  const dKpis = (d, list, icons = {}) => (on(d, 'kpis') ? list.filter((x) => x && on(d, 'k_' + x[0])).map(([k, color, value, label, foot]) => ({ label, value: String(value), foot: foot || '', tone: TONE[color] || 'purple', prio: 2, color, icon: icons[k] })) : []);
  /** share: as linhas somam um total (mostra a participação de cada uma) · max: valor que enche a barra */
  const dBars = (title, rows, unit = (v) => nf(v), { share = true, max } = {}) => (rows.length ? [{ title, unit, share, max, rows: rows.map((r) => ({ name: r.label, value: r.value, label: unit(r.value), detail: r.detail || '', color: r.color })), more: rows.length > 6 ? `+ ${rows.length - 6} item(ns)` : '' }] : []);
  /** Ambiente pelo nome do recurso (crm-prod, erp_hml…). */
  const envOf = (s) => { s = ' ' + String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ') + ' '; return / (prod|prd|producao|production)\d* /.test(s) ? 'Produção' : / (hml|homol|homologacao|qa|qas|stg|staging)\d* /.test(s) ? 'Homologação' : / (dev|des|desenv|desenvolvimento|test|teste|tst)\d* /.test(s) ? 'Desenvolvimento' : / (dr|disaster|contingencia)\d* /.test(s) ? 'DR' : ''; };
  const tally = (list, f) => { const o = {}; list.forEach((x) => { const k = f(x); if (k) o[k] = (o[k] || 0) + 1; }); return Object.entries(o).sort((a, b) => b[1] - a[1]); };
  /** Backup sem compartimento na planilha: divide pelo que houver (frequência, região ou ambiente no nome). */
  function bkOther(M, unit) {
    if (M.mode === 'pol') return [];
    const n = M.list.length, out = [];
    [['Por frequência', (x) => (x.freq === '—' ? '' : x.freq)], ['Por região', (x) => (x.region ? regionName(x.region) : '')], ['Por ambiente (pelo nome)', (x) => envOf(x.name)]].forEach(([title, f]) => {
      const t = tally(M.list, f), have = t.reduce((s, x) => s + x[1], 0);
      if (t.length < 2 || t.length > 12 || have < n / 2) return; // uma fatia só, ou texto livre: não diz nada
      if (have < n) t.push([NOGROUP, n - have]);
      out.push(...dBars(title, t.map(([label, value]) => ({ label, value })), unit));
    });
    return out.slice(0, 2);
  }
  const deck = {
    'backup-panel'(d) {
      const M = bkModel(d);
      const w = bkUnit(M);
      const unit = (n) => `${n} ${n === 1 ? w[0] : w[1]}`;
      const K = bkKpis(d, M);
      const sit = M.mode === 'jobs' ? [['Concluídos', M.ok, C.green], ['Ativos', M.act, M.items ? C.green : C.blue], ['Sem resultado', M.other, C.orange], ['Com falha', M.fail, C.red]].filter((x) => x[1]) : [];
      return {
        kpis: dKpis(d, K.map(([k, color, , v, l, f]) => [k, color, v, l, f]), Object.fromEntries(K.map((x) => [x[0], x[2]]))),
        bars: [...(on(d, 'grupos') && M.nGroups ? dBars(`Distribuição por ${byWord(d, d.provider === 'oci' ? 'compartimento' : 'grupo')}`, M.byGroup.map(([g, n]) => ({ label: showGroup(g), value: n })), unit) : []),
          ...(on(d, 'detalhe') && !M.nGroups ? bkOther(M, unit) : []),
          ...(on(d, 'situacao') && sit.length > 1 ? dBars('Situação', sit.map(([label, value, color]) => ({ label, value, color })), unit) : [])],
        notes: on(d, 'resumo') ? [plain(bkResumo(d, M))] : []
      };
    },
    'object-storage'(d) {
      const M = osModel(d); const P = d.providerLabel || 'Cloud'; const gw = byWord(d, d.provider === 'oci' ? 'compartimento' : 'grupo');
      const lead = M.byVol[0] && M.byVol[0][0] !== '—' ? M.byVol[0] : null;
      return {
        kpis: dKpis(d, [['buckets', C.p, M.b.length, 'Buckets', 'inventariados'], M.total ? ['volume', C.blue, sizeTxt(M.total), 'Volume total', 'armazenados'] : null, M.nGroups ? ['grupos', C.p, M.nGroups, plural(d.groupLabel) || groupWord(d.provider), 'com buckets'] : null, M.regions.length ? ['regioes', C.sky, M.regions.length, 'Regiões ' + P, M.regions.map(regionName).join(' + ')] : null], { buckets: 'stack', volume: 'db', grupos: 'folder', regioes: 'globe' }),
        bars: [...(on(d, 'grupos') && M.nGroups ? dBars(`Buckets por ${gw}`, M.byCount.map(([g, x]) => ({ label: showGroup(g), value: x.n, detail: pctTxt(Math.round((x.n / (M.b.length || 1)) * 1000) / 10) + ' do total' }))) : []),
          ...(on(d, 'volume') && M.nGroups ? dBars('Distribuição do volume', M.byVol.map(([g, x]) => ({ label: showGroup(g), value: x.gb })), sizeTxt) : [])],
        notes: on(d, 'nota') && lead ? [`${lead[0]} concentra ${pctTxt(Math.round((lead[1].gb / (M.total || 1)) * 1000) / 10)} do volume armazenado (${sizeTxt(M.total)} em ${M.b.length} bucket${M.b.length !== 1 ? 's' : ''}).`] : []
      };
    },
    'vm-panel'(d) {
      const M = vmModel(d); const n = M.v.length; const cpuL = d.provider === 'oci' ? 'OCPUs' : 'vCPUs';
      const nGrp = M.groups.filter(([g]) => g !== '—').length;
      const sup = M.sup.semSuporte.length;
      return {
        kpis: dKpis(d, [['cpu', C.blue, nf(M.cpu, M.cpu % 1 ? 1 : 0), cpuL, 'alocadas'], ['ram', C.sky, sizeTxt(M.ram), 'Memória', 'alocada'], ['grupos', C.p, nGrp, plural(d.groupLabel) || VM_GROUP[d.provider] || 'Grupos', 'com VMs'], ['suporte', sup ? C.red : C.green, sup, 'SO sem suporte', M.sup.atencao.length ? M.sup.atencao.length + ' com fim em até 12 meses' : 'do fabricante']]
          .filter((x) => (x[0] === 'cpu' ? M.cpu : x[0] === 'ram' ? M.ram : x[0] === 'grupos' ? nGrp : M.hasOs)), { cpu: 'stack', ram: 'db', grupos: 'cube', suporte: 'crit' }),
        bars: [...(on(d, 'grupos') && nGrp ? dBars(`VMs por ${byWord(d, vmGroupWord(d.provider))}`, M.groups.map(([g, x]) => ({ label: showGroup(g), value: x, detail: pctTxt(Math.round((x / (n || 1)) * 1000) / 10) + ' do total' }))) : []),
          ...(on(d, 'so') && M.hasOs ? dBars('Sistemas operacionais', M.os.map(([k, x]) => ({ label: k, value: x })), (x) => `${x} VM${x !== 1 ? 's' : ''}`) : []),
          ...(on(d, 'ambientes') && M.hasEnv && M.envs.length > 1 ? dBars('Ambientes', M.envs.map(([k, x]) => ({ label: showGroup(k), value: x }))) : [])],
        insights: on(d, 'suporte') ? [...M.sup.semSuporte.map((x) => ({ tone: 'risk', title: x.name, text: `${x.os || 'SO desconhecido'} · sem suporte do fabricante${x.eos ? ' desde ' + x.eos : ''}` })), ...M.sup.atencao.map((x) => ({ tone: 'warn', title: x.name, text: `${x.os || 'SO desconhecido'}${x.eos ? ' · suporte até ' + x.eos : ' · fim de suporte em até 12 meses'}` }))] : [],
        notes: n && on(d, 'resumo') ? [`${n} VM${n !== 1 ? 's' : ''}, ${M.on} ligada${M.on !== 1 ? 's' : ''}${M.off ? ` e ${M.off} desligada${M.off !== 1 ? 's' : ''}` : ''}${M.cpu ? `, com ${nf(M.cpu, M.cpu % 1 ? 1 : 0)} ${cpuL}` : ''}${M.ram ? ` e ${sizeTxt(M.ram)} de memória alocados` : ''}.${sup ? ` ${sup} com SO sem suporte do fabricante.` : ''}`] : []
      };
    },
    'storage-health'(d) {
      const M = healthModel(d); const n = M.devs.length; const att = n - M.count('ok');
      const fw = (d.firmwareNote || '').trim() || (M.fw ? `${M.fw} storage(s) com atualização de firmware disponível.` : '');
      return {
        kpis: dKpis(d, [['eq', C.p, n, 'Equipamentos', 'inventariados'], M.nLocals ? ['loc', C.blue, M.nLocals, 'Localidades', 'unidades'] : null, ['ok', C.green, M.count('ok'), 'Sem alerta', 'do parque'], ['att', C.orange, att, 'Com ponto de atenção', 'do parque'], ['crit', C.red, M.count('crit'), 'Críticos', 'equipamentos']], { eq: 'device', loc: 'pin', ok: 'check', att: 'warn', crit: 'crit' }),
        bars: [...(on(d, 'capacidade') ? dBars('Capacidade crítica', M.capList.map((x) => ({ label: x.name, value: x.pct, detail: x.local !== 'Sem localidade' ? x.local : '' })), pctTxt, { share: false, max: 100 }) : []),
          ...(on(d, 'origem') && att ? dBars('Origem dos pontos de atenção', [{ label: 'Hardware / degradação', value: M.count('hw') }, { label: 'Capacidade crítica', value: M.count('cap') }, { label: 'Crítico / indisponibilidade', value: M.count('crit') }].filter((x) => x.value)) : []),
          ...(on(d, 'local') && M.locals.length > 1 ? dBars('Equipamentos por localidade', M.byLocal.map((l) => ({ label: l.local, value: l.n, detail: resumo(l.c) }))) : [])],
        insights: on(d, 'pontos') ? M.crit.map((x) => ({ tone: 'risk', title: x.name + (x.local !== 'Sem localidade' ? ` (${x.local})` : ''), text: critText(x) })) : [],
        notes: fw ? [fw] : []
      };
    }
  };

  // ── Word: cards e barras viram tabelas ──
  const wTitle = (t) => `<p style="font-family:Consolas,monospace;font-size:9pt;font-weight:bold;color:#5E3FE1;text-transform:uppercase;margin:12pt 0 5pt">${esc(t)}</p>`;
  const wKpis = (k) => !k.length ? '' : `<table width="100%" cellspacing="6"><tr>${k.map(([l, v]) => `<td style="border:1px solid #e0dcf8;background:#f7f6ff;padding:8pt;text-align:center"><p style="margin:0;font-size:16pt;font-weight:bold;color:#5E3FE1;font-family:Arial">${esc(v)}</p><p style="margin:2pt 0 0;font-size:7.5pt;color:#3a3a5c;text-transform:uppercase">${esc(l)}</p></td>`).join('')}</tr></table>`;
  const wTable = (cols, rows) => BT.blocks.get('table').word({ data: { columns: cols.map((name) => ({ name })), rows } }, { target: 'word' });

  // ── Montagem a partir das planilhas da sincronização ──
  const pick = (row, keys) => { for (const k of keys) if (row[k] != null && String(row[k]).trim() !== '') return String(row[k]).trim(); return ''; };
  /** "1.234,5 GB" / "24,2 TB" / "512 MB" → GB */
  /** "1.234,5" (pt-BR), "1,234.5" (en), "1.234.567", "24,2", "12.5" → número. Com "." e ",", o último é o decimal. */
  function parseNum(num) {
    num = String(num || '').replace(/[.,]+$/, '');
    const c = num.lastIndexOf(','); const d = num.lastIndexOf('.');
    if (c >= 0 && d >= 0) num = c > d ? num.replace(/\./g, '').replace(',', '.') : num.replace(/,/g, '');
    else if (c >= 0) num = /,\d{1,2}$/.test(num) || (num.match(/,/g) || []).length === 1 && !/,\d{3}$/.test(num) ? num.replace(',', '.') : num.replace(/,/g, '');
    else if ((num.match(/\./g) || []).length > 1) num = num.replace(/\./g, '');
    return parseFloat(num);
  }
  function toGB(v) {
    const s = String(v || '').trim(); if (!s) return 0;
    const m = s.match(/([\d.,]+)\s*([KMGTP]i?B)?/i); if (!m) return 0;
    const n = parseNum(m[1]); if (isNaN(n)) return 0;
    const u = (m[2] || 'GB').toUpperCase()[0];
    return n * ({ K: 1e-6, M: 1e-3, G: 1, T: 1000, P: 1e6 }[u] || 1);
  }
  const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
  const periodOf = (key) => (key && key.mes ? `${MESES[Number(key.mes) - 1]} ${key.ano}` : '');
  const today = () => new Date().toLocaleDateString('pt-BR');
  const infra = {
    toGB, periodOf,
    /** resumo do conector SNMP → dados do bloco storage-health */
    storageHealth: (summary, key) => ({ title: '', period: periodOf(key), devices: (summary.devices || []).map((x) => ({ name: x.name, local: x.local, vendor: x.vendor, model: x.model, capacity: x.capacity, used: x.used, pct: x.pct, issues: x.issues || [], firmwareUpdate: !!x.firmwareUpdate })), fetchedAt: summary.fetchedAt || '', firmwareNote: '', show: {} }),
    /** linhas da planilha de storage de uma cloud → dados do bloco object-storage (null sem buckets) */
    objectStorage(rows, provider, key) {
      const own = (r) => pick(r, ['compartment_path', 'Compartment', 'Resource Group', 'Account ID', 'Projeto', 'Project', 'Grupo']);
      const buckets = rows.filter((r) => /object|bucket|s3|blob|^storage/i.test(pick(r, ['Volume Type', 'Type', 'Tipo', 'Kind', 'Storage Class'])))
        .map((r) => ({ name: pick(r, ['Display Name', 'Name', 'Bucket Name', 'Nome']), group: own(r) || pick(r, ['Region', 'Região', 'Location', 'Zone']) || '—' /* AWS: sem conta na linha, agrupa pela região */, gb: toGB(pick(r, ['Size in GBs', 'Size', 'Size (GiB)', 'Bucket Size', 'Capacidade', 'Capacity'])), region: pick(r, ['Region', 'Região', 'Location', 'Zone', 'region_name']) }));
      if (!buckets.length) return null;
      const P = BT.data.providers[provider];
      const byRegion = !buckets.some((x) => x.group !== '—' && x.group !== x.region) && buckets.some((x) => x.region);
      return { title: '', period: periodOf(key), provider, providerLabel: P ? P.label : '', groupLabel: byRegion ? 'Região' : '', buckets, fetchedAt: today(), show: {} };
    },
    /** linhas mapeadas de servidores (mapeador servers) → dados do bloco vm-panel (null sem VMs) */
    vms(items, provider, key) {
      if (!items.length) return null;
      const num = (re, s) => { const m = String(s || '').match(re); return m ? parseFloat(m[1].replace(',', '.')) : 0; };
      const P = BT.data.providers[provider];
      return { title: '', period: periodOf(key), provider, providerLabel: P ? P.label : '', fetchedAt: today(), show: {},
        vms: items.map((x) => ({ name: x.hostname, os: x.os, status: x.status, env: x.env, group: x.group, suporte: x.suporte, eos: x.eos,
          cpu: num(/([\d.,]+)\s*(?:OCPU|vCPU)/i, x.specs), ram: num(/([\d.,]+)\s*GB RAM/i, x.specs) })) };
    },
    /** linhas da planilha de backup de uma cloud → dados do bloco backup-panel (null sem linhas) */
    backup(rows, provider, key) {
      if (!rows.length) return null;
      const own = (r) => pick(r, ['Compartimento', 'Compartment', 'compartment_path', 'Resource Group', 'Grupo', 'Projeto', 'Conta', 'Cofre']); const byRegion = !rows.some((r) => own(r)); // sem compartimento/conta em nenhuma linha: agrupa pela região (e o painel diz "Região")
      const grp = (r) => own(r) || (byRegion ? pick(r, ['Região']) : '') || '—';
      const isPol = (r) => /^pol[ií]tica/i.test(pick(r, ['Situação'])) && !/^pol[ií]tica (disabled|desativ|desabil|inativ|error)/i.test(pick(r, ['Situação'])); // política desligada não protege nada
      const policies = rows.filter(isPol).map((r) => { const f = pick(r, ['Frequência']); const incr = (f.match(/incremental/gi) || []).length; const full = (f.match(/completo|full/gi) || []).length; return { name: pick(r, ['Item']), group: grp(r), incr, full, sched: incr + full || (f && f !== '—' ? f.split(';').length : 0) }; });
      // linhas que não são backup de verdade (sem agendamento, desativado, snapshot, "nenhum") não contam
      const noBackup = (r) => !pick(r, ['Item']) || /^(pol[ií]tica |sem (?!falha|erro)|nenhum|nenhuma|desativ|disabled|snapshot|n[aã]o h[aá]|—|-)/i.test(pick(r, ['Situação']).trim());
      const jobs = rows.filter((r) => !isPol(r) && !noBackup(r)).map((r) => { const s = pick(r, ['Situação']); return { name: pick(r, ['Item']), group: grp(r), freq: pick(r, ['Frequência']), region: pick(r, ['Região', 'Region']), ok: /^(ok|conclu|(com )?sucesso|sem (falha|erro)|completed|success|succeeded)/i.test(s) ? true : /falha|fail|erro|error/i.test(s) ? false : null, act: /^(ativ|activ|habilit|enabled|proteg|protected|dispon|available|em dia|running)/i.test(s) }; });
      if (!policies.length && !jobs.length) return null; // nada de backup no período: sem painel
      const P = BT.data.providers[provider];
      return { title: '', period: periodOf(key), provider, providerLabel: P ? P.label : '', groupLabel: byRegion ? 'Região' : '', policies, jobs: policies.length ? [] : jobs, regions: [...new Set(rows.map((r) => pick(r, ['Região', 'Region'])).filter(Boolean))], fetchedAt: today(), show: {} };
    }
  };

  // ── Registro dos blocos ──
  // ── Preencher pela planilha ──
  // data.fromTable = { block: <id da planilha>, map: { campo: índice da coluna (-1 = não usar) }, provider }
  // O painel acompanha a planilha: a cada render os indicadores são recalculados a partir das linhas atuais.
  const stateOf = (ctx) => (ctx && ctx.state && ctx.state.groups ? ctx.state : (BT.store && BT.store.state && BT.store.state.groups ? BT.store.state : null));
  // painéis que também leem outro tipo de bloco: redes ← topologia · segurança ← Security Score
  const SOURCE = { 'network-panel': 'topology', 'security-panel': 'score' };
  function tablesOf(state, type) {
    const out = [];
    if (state) state.groups.forEach((g) => g.sections.forEach((s) => BT.blocks.deep(s.blocks).forEach((b) => { if (b.data && (b.type === 'table' || (type && b.type === SOURCE[type]))) out.push({ block: b, section: s, group: g }); })));
    return out;
  }
  const findTable = (id, state, type) => tablesOf(state, type).find((t) => t.block.id === id) || null;
  const hasData = (r) => r.some((c) => String(c ?? '').trim() !== '');
  const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  /** coluna da planilha que melhor combina com o campo (nome igual, depois "contém") */
  function guessCol(columns, names) {
    const cols = columns.map((c) => norm(c.name || c));
    for (const n of names.map(norm)) { const i = cols.indexOf(n); if (i >= 0) return i; }
    for (const n of names.map(norm)) { const i = cols.findIndex((c) => c && (c.includes(n) || (n.length > 3 && n.includes(c)))); if (i >= 0) return i; }
    return -1;
  }
  const autoMap = (fields, columns) => fields.reduce((o, f) => Object.assign(o, { [f.key]: guessCol(columns, f.names) }), {});
  /** linhas da planilha → [{ campo: valor }] (só linhas com algum dado) */
  function tableRows(t, map) {
    return (t.data.rows || []).filter((r) => Array.isArray(r) && hasData(r)).map((r) => {
      const o = {}; Object.keys(map).forEach((k) => { const i = map[k]; o[k] = i >= 0 ? String(r[i] ?? '').trim() : ''; }); return o;
    });
  }
  const numOf = (v) => { const m = String(v || '').match(/-?[\d.,]*\d/); if (!m) return 0; const n = parseNum(m[0]); return isNaN(n) ? 0 : n; };
  const statusOf = (s) => { s = String(s || '').toLowerCase(); if (!s) return 'Ativo'; if (/inativ|inactive|termin|delet|exclu/.test(s)) return 'Inativo'; if (/stop|deslig|off|parad|dealloc|shut/.test(s)) return 'Desligado'; return 'Ativo'; };

  // campos de cada painel: key, rótulo, nomes de coluna que o reconhecem
  const FROM = {
    'backup-panel': {
      fields: [
        { key: 'item', label: 'Item / política', names: ['Item', 'Política', 'Policy', 'Backup', 'Nome', 'Name', 'Job'] },
        { key: 'group', label: 'Agrupar por', names: ['Compartimento', 'Compartment', 'Resource Group', 'Grupo', 'Projeto', 'Conta', 'Cofre', 'Ferramenta', 'Região'] },
        { key: 'status', label: 'Situação', names: ['Situação', 'Status', 'Estado', 'Resultado'] },
        { key: 'freq', label: 'Frequência', names: ['Frequência', 'Agendamento', 'Schedule', 'Periodicidade'] },
        { key: 'region', label: 'Região', names: ['Região', 'Region', 'Localização'] }
      ],
      build(rows, provider, key) {
        return infra.backup(rows.map((r) => ({ Item: r.item, Compartimento: r.group, 'Situação': r.status, 'Frequência': r.freq, 'Região': r.region })), provider, key);
      },
      values: (x) => [x.item, x.group, x.status, x.freq].filter(Boolean)
    },
    'object-storage': {
      fields: [
        { key: 'name', label: 'Nome do bucket', names: ['Display Name', 'Name', 'Bucket', 'Bucket Name', 'Nome'] },
        { key: 'group', label: 'Agrupar por', names: ['Compartimento', 'compartment_path', 'Compartment', 'Resource Group', 'Projeto', 'Project', 'Grupo', 'Conta'] },
        { key: 'size', label: 'Tamanho', names: ['Size in GBs', 'Tamanho', 'Utilizado', 'Size', 'Capacidade', 'Capacity', 'Volume'] },
        { key: 'region', label: 'Região', names: ['Region', 'Região', 'Location', 'Localização', 'Zone'] },
        { key: 'type', label: 'Tipo (filtra buckets)', names: ['Volume Type', 'Tipo', 'Type', 'Kind'] }
      ],
      build(rows, provider, key) {
        // com a coluna de tipo, só entram as linhas de bucket/object (se nenhuma for, entram todas)
        const isB = (r) => /object|bucket|s3|blob|^storage/i.test(r.type);
        const use = rows.some(isB) ? rows.filter(isB) : rows;
        if (!use.length) return null;
        const P = BT.data.providers[provider];
        return { title: '', period: periodOf(key), provider, providerLabel: P ? P.label : '', fetchedAt: '', show: {},
          buckets: use.map((r) => ({ name: r.name || '—', group: r.group || r.region || '—', gb: toGB(r.size), region: r.region })) };
      },
      values: (x) => [x.name, x.group, x.size].filter(Boolean)
    },
    'vm-panel': {
      fields: [
        { key: 'name', label: 'Hostname', names: ['Hostname', 'Nome', 'Name', 'Servidor', 'VM'] },
        { key: 'os', label: 'Sistema operacional', names: ['SO', 'Sistema Operacional', 'OS', 'Operating System'] },
        { key: 'status', label: 'Status', names: ['Status', 'Estado', 'State', 'Power State', 'Powerstate'] },
        { key: 'group', label: 'Agrupar por', names: ['Compartimento', 'Grupo', 'Resource Group', 'Projeto', 'Cluster', 'Localização', 'Função'] },
        { key: 'env', label: 'Ambiente', names: ['Ambiente', 'Environment', 'Env'] },
        { key: 'cpu', label: 'CPU (OCPU/vCPU)', names: ['OCPUs', 'vCPUs', 'CPU', 'CPUs', 'Specs'] },
        { key: 'ram', label: 'Memória (GB)', names: ['Memória', 'Memory', 'RAM', 'Memória (GB)', 'Specs'] }
      ],
      build(rows, provider, key) {
        if (!rows.length) return null;
        const S = BT.importer && BT.importer.mappers && BT.importer.mappers.servers;
        const life = (os) => { if (!S) return { eos: '', suporte: '' }; const lc = S.lifecycle(os); return { eos: lc.eos, suporte: S.supportOf(lc.eos) }; };
        const envOf = (s) => (/prod|prd/i.test(s) ? 'Produção' : /hml|homol|qa|stag/i.test(s) ? 'Homologação' : /dev|desenv|test/i.test(s) ? 'Desenvolvimento' : /dr\b|disaster|conting/i.test(s) ? 'DR' : '');
        const P = BT.data.providers[provider];
        return { title: '', period: periodOf(key), provider, providerLabel: P ? P.label : '', fetchedAt: '', show: {},
          vms: rows.map((r) => {
            // "2 OCPU / 16 GB RAM" (coluna Specs) ou números soltos nas colunas de CPU e memória
            const cpu = /cpu/i.test(r.cpu) ? numOf((r.cpu.match(/([\d.,]+)\s*(?:o|v)?cpu/i) || [])[1]) : numOf(r.cpu);
            const ram = /ram|gb|mb|tb/i.test(r.ram) ? (() => { const m = r.ram.match(/([\d.,]+)\s*(TB|GB|MB)/i); return m ? toGB(m[0]) : numOf(r.ram); })() : numOf(r.ram);
            return Object.assign({ name: r.name || '—', os: r.os, status: statusOf(r.status), env: r.env || envOf(`${r.name} ${r.group}`), group: r.group, cpu, ram }, life(r.os));
          }) };
      },
      values: (x) => [x.name, x.os, x.status].filter(Boolean)
    },
    'storage-health': {
      fields: [
        { key: 'name', label: 'Equipamento', names: ['Storage', 'Equipamento', 'Nome', 'Name', 'Host'] },
        { key: 'local', label: 'Localidade', names: ['Localidade', 'Local', 'Site', 'Localização', 'Datacenter'] },
        { key: 'pct', label: 'Uso (%)', names: ['Uso', 'Uso (%)', 'Utilização', '% Uso', 'Utilizado (%)', 'Percentual'] },
        { key: 'issues', label: 'Pontos de atenção', names: ['Hw Issues', 'Pontos de atenção', 'Alertas', 'Problemas', 'Observação', 'Issues'] },
        { key: 'vendor', label: 'Fabricante / modelo', names: ['Fabricante', 'Modelo', 'Vendor', 'Model'] }
      ],
      build(rows, provider, key) {
        if (!rows.length) return null;
        const none = /^(—|-|ok|nenhum|nenhuma|sem|n\/a|na|não|nao)$/i;
        return { title: '', period: periodOf(key), fetchedAt: '', firmwareNote: '', show: {},
          devices: rows.map((r) => ({ name: r.name || '—', local: r.local || '—', vendor: r.vendor, model: '', pct: r.pct ? numOf(r.pct) : null, firmwareUpdate: /firmware/i.test(r.issues),
            issues: r.issues && !none.test(r.issues) ? r.issues.split(/\s*[;\n]\s*/).filter(Boolean).map((text) => ({ sev: /crit|falha|defeito|fail|degrad|offline/i.test(text) ? 'crit' : 'warn', text })) : [] })) };
      },
      values: (x) => [x.name, x.local, x.pct ? x.pct + '%' : '', x.issues].filter(Boolean)
    }
  };
  // nomes de coluna que já são "o grupo" da cloud: o painel usa a palavra dela (compartimento, conta…)
  const GROUP_WORDS = /compart|resource group|^grupo|^group|projet|project|^conta|account|^cluster|^cofre/;
  // o que a pessoa ajustou no bloco (partes exibidas, estilo, textos) continua valendo quando os números são recalculados
  const KEEP = ['show', 'resumo', 'firmwareNote', 'title', 'look', 'accent', 'kicker', 'itemLabel', 'measure', 'fromTable'];
  /** dados do painel: da planilha (ou do bloco) escolhida, recalculados agora, ou os gravados no próprio painel */
  function resolve(type, d, ctx) {
    const F = FROM[type]; const ft = d && d.fromTable;
    if (!F || !ft || !ft.block) return d;
    const st = stateOf(ctx); const t = findTable(ft.block, st, type);
    if (!t) return d;
    const meta = (st && st.meta) || {}; const key = { mes: meta.mes, ano: meta.ano }; const prov = ft.provider || d.provider || t.group.provider || '';
    const cols = t.block.data.columns || []; const nameOf = (k) => { const c = cols[(ft.map || {})[k]]; return c ? String(c.name || c) : ''; };
    const names = t.block.type === 'table' ? F.fields.reduce((o, f) => Object.assign(o, { [f.key]: nameOf(f.key) }), {}) : {};
    const built = t.block.type === 'table' ? F.build(tableRows(t.block, ft.map || {}), prov, key, names, d) : F.fromBlock(t.block, prov, key, d);
    if (!built) return Object.assign({}, d, EMPTY_OF[type]);
    if (names.group && !built.groupLabel && !GROUP_WORDS.test(norm(names.group))) built.groupLabel = names.group;
    KEEP.forEach((k) => { if (d[k] !== undefined) built[k] = d[k]; });
    return Object.assign(built, { show: d.show || {} });
  }
  const EMPTY_OF = { 'backup-panel': { policies: [], jobs: [] }, 'object-storage': { buckets: [] }, 'vm-panel': { vms: [] }, 'storage-health': { devices: [] } };

  /** Editor: "📋 Preencher pela planilha" — escolhe a planilha, confere as colunas e mostra os valores usados. */
  function fromTableEditor(type, block, ctx, changed) {
    const F = FROM[type]; const d = block.data;
    const box = h('div', { class: 'ipn-from' });
    const draw = () => {
      box.innerHTML = '';
      const st = stateOf(ctx); const all = tablesOf(st, type);
      const here = BT.store.findBlock ? BT.store.findBlock(block.id) : null;
      const secId = here ? here.section.id : '';
      const label = (t) => `${t.group.title} › ${t.section.title}${t.block.data.title ? ' · ' + t.block.data.title : ''} (${t.block.type === 'table' ? (t.block.data.rows || []).filter(hasData).length + ' linhas' : F.blockLabel})`;
      const sorted = all.slice().sort((a, b) => (b.section.id === secId) - (a.section.id === secId));
      const ft = d.fromTable;
      const t = ft && ft.block ? findTable(ft.block, st, type) : null;
      const set = (blockId) => {
        if (!blockId) { delete d.fromTable; changed(); return draw(); }
        const tt = findTable(blockId, st, type);
        d.fromTable = { block: blockId, map: tt.block.type === 'table' ? autoMap(F.fields, tt.block.data.columns || []) : {}, provider: d.provider || (tt.group.provider || '') };
        changed(); draw();
      };
      const sel = h('select', { class: 'inp inp-sm', onchange: (e) => set(e.target.value) }, [
        h('option', { value: '' }, F.noneLabel || '— não (dados da sincronização) —'),
        ...sorted.map((x) => h('option', { value: x.block.id, selected: !!(ft && ft.block === x.block.id) }, (x.section.id === secId ? '★ ' : '') + label(x)))
      ]);
      box.append(h('div', { class: 'ipn-from-row' }, [h('b', {}, F.fromLabel || '📋 Preencher pela planilha'), sel]));
      // sugestão: painel vazio e há planilha nesta seção
      const local = sorted.find((x) => x.section.id === secId && x.block.type === 'table' && (x.block.data.rows || []).some(hasData));
      if (!ft && local) box.append(h('div', { class: 'ipn-from-hint' }, [h('span', {}, `Esta seção tem a planilha "${local.block.data.title || local.section.title}". Os indicadores podem ser calculados a partir dela.`), h('button', { class: 'btn btn-sec btn-xs', onclick: () => set(local.block.id) }, 'Usar esta planilha')]));
      if (ft && !t) { box.append(h('div', { class: 'ipn-from-hint warn' }, 'A planilha escolhida não existe mais neste book. Escolha outra ou volte para os dados da sincronização.')); return; }
      if (!ft || !t) return;
      if (t.block.type !== 'table') { box.append(h('div', { class: 'ipn-from-hint' }, h('span', {}, F.blockHint))); return; }
      const cols = t.block.data.columns || [];
      const provSel = h('select', { class: 'inp inp-sm', onchange: (e) => { ft.provider = e.target.value; changed(); draw(); } }, [h('option', { value: '' }, '—'), ...Object.values(BT.data.providers).filter((p) => !p.tool).map((p) => h('option', { value: p.key, selected: ft.provider === p.key }, p.label))]);
      const grid = h('div', { class: 'ipn-from-map' }, [
        ...(type === 'storage-health' || F.noCloud ? [] : [h('label', {}, 'Cloud'), provSel]),
        ...F.fields.flatMap((f) => [h('label', {}, f.label), h('select', { class: 'inp inp-sm', onchange: (e) => { ft.map[f.key] = Number(e.target.value); changed(); draw(); } },
          [h('option', { value: '-1' }, '— não usar —'), ...cols.map((c, i) => h('option', { value: String(i), selected: (ft.map[f.key] ?? -1) === i }, c.name || 'Coluna ' + (i + 1)))])])
      ]);
      const rows = tableRows(t.block, ft.map);
      const used = rows.slice(0, 6).map((r) => F.values(r).join(' · ') || '—');
      box.append(grid, h('div', { class: 'ipn-from-vals' }, [
        h('div', { class: 'lbl' }, `Valores usados — ${rows.length} linha(s) da planilha`),
        ...(rows.length ? used.map((v) => h('div', {}, v)) : [h('div', { class: 'muted' }, 'A planilha ainda não tem linhas preenchidas.')]),
        rows.length > 6 ? h('div', { class: 'muted' }, `+ ${rows.length - 6} linha(s)`) : null,
        h('div', { class: 'muted', style: { marginTop: '6px' } }, 'O painel acompanha a planilha: ao editar as linhas, os indicadores do book são recalculados.')
      ].filter(Boolean)));
    };
    draw();
    return box;
  }

  // ── Estilos (js/blocks/panel-styles.js) ──
  const PS = BT.blocks.panelStyles;
  /** Estilo do painel. Blocos antigos sem estilo: backup usa o novo; os demais seguem no clássico (o book não muda sozinho). */
  const lookOf = (def, d) => { const v = d.look; return v && PS.LOOKS.some(([k]) => k === v) ? v : def.html && !def.newDefault ? 'classico' : 'destaque'; };
  /** Resumo do painel para os estilos: os mesmos números da apresentação + o cabeçalho de cada painel (def.head). */
  function specOf(type, def, d) {
    const k = deck[type](d), hd = def.head(d);
    const first = hd.first && on(d, 'kpis') && on(d, 'k_total') ? [hd.first] : [];
    return { icon: hd.icon, kicker: hd.kicker, title: (d.title || '').trim() || hd.title, sub: on(d, 'sub') ? hd.sub : '', period: d.period || '', gauge: hd.gauge && on(d, 'anel') ? hd.gauge : null,
      kpis: [...first, ...k.kpis], bars: k.bars, insights: k.insights || [], notesHtml: hd.note !== undefined ? (on(d, 'resumo') ? [hd.note] : []) : (k.notes || []).map(esc), src: d.show && d.show.fonte === true ? hd.src || '' : '' };
  }
  const paint = (type, def, d, ctx) => { const look = lookOf(def, d); return look === 'classico' && def.html ? BT.blocks.titleHtml({ data: d }, ctx) + def.html(d) : PS.render(specOf(type, def, d), look, d.accent || def.accent, icon); };
  /** Word a partir do resumo (painéis sem tabela própria). */
  function specWord(type, def, d, ctx) {
    const s = specOf(type, def, d);
    return BT.blocks.titleHtml({ data: Object.assign({}, d, { title: s.title }) }, ctx) + wKpis(s.kpis.map((x) => [x.label, x.value]))
      + s.bars.map((b) => { const more = b.rows.length > 20; return wTitle(b.title) + wTable(['Item', 'Valor'], [...b.rows.slice(0, 20).map((r) => [r.name, r.label]), ...(more ? [[`+ ${b.rows.length - 20} item(ns)`, '']] : [])]); }).join('')
      + (s.insights.length ? wTitle('Pontos de atenção') + wTable(['Item', 'Detalhe'], s.insights.slice(0, 20).map((x) => [x.title, x.text])) : '')
      + s.notesHtml.filter(Boolean).map((x) => `<p style="font-family:Arial;font-size:9pt;margin:4pt 0">${x}</p>`).join('');
  }

  /** Miniatura de cada estilo (botões do editor). */
  function thumb(look, A) {
    const [, , a, dk, l] = A; const r = (x, y, w, h2, f, rx = 2, o = 1) => `<rect x="${x}" y="${y}" width="${w}" height="${h2}" rx="${rx}" fill="${f}" opacity="${o}"/>`;
    const bar = (x, y, w, k, h2 = 3) => r(x, y, w, h2, '#e4e7f2') + r(x, y, w * k, h2, a);
    const body = {
      destaque: r(6, 6, 108, 26, dk, 5) + r(40, 6, 74, 26, a, 5) + r(13, 13, 9, 9, '#fff', 3, 0.35) + r(27, 14, 34, 4, '#fff', 2) + r(27, 21, 22, 2.5, '#fff', 1, 0.6) + `<circle cx="101" cy="19" r="7" fill="none" stroke="#fff" stroke-width="3" stroke-dasharray="34 44"/>` + [10, 45, 80].map((x) => r(x, 28, 30, 13, '#fff', 3) + r(x + 4, 32, 12, 5, a)).join('') + bar(10, 49, 46, 0.8) + bar(10, 56, 46, 0.5) + bar(64, 49, 46, 0.7) + bar(64, 56, 46, 0.35),
      mosaico: r(6, 6, 42, 24, a, 4) + r(11, 12, 18, 9, '#fff', 2) + r(52, 6, 29, 24, l, 4, 0.35) + r(56, 12, 12, 6, a) + r(85, 6, 29, 24, l, 4, 0.35) + r(89, 12, 12, 6, a) + `<circle cx="24" cy="48" r="10" fill="none" stroke="${l}" stroke-width="6"/><circle cx="24" cy="48" r="10" fill="none" stroke="${a}" stroke-width="6" stroke-dasharray="38 63"/>` + bar(50, 40, 62, 0.85, 5) + bar(50, 48, 62, 0.55, 5) + bar(50, 56, 62, 0.3, 5),
      executivo: r(4, 3, 112, 2.5, dk, 0) + r(8, 10, 11, 11, dk, 2) + r(23, 11, 40, 4, '#171C37') + r(23, 17.5, 26, 2, '#c5cadd') + r(94, 11, 18, 2, '#c5cadd') + r(90, 15, 22, 3.5, dk) + r(8, 26, 28, 15, dk, 0) + r(12, 30, 14, 6, '#fff') + [40, 65, 90].map((x) => r(x, 28, 13, 5, a) + r(x, 35.5, 18, 2, '#c5cadd') + r(x - 2.5, 26, 0.7, 15, '#dfe2ee', 0)).join('') + [8, 63].map((x, k) => r(x, 45, 49, 5, '#f0f1f8', 0) + r(x, 45, 1.5, 5, a, 0) + r(x + 4, 46.7, 20, 1.8, '#5f6788') + [53.5, 59].map((y, i) => r(x + 1, y, 2, 2, a) + r(x + 6, y, 13, 2, '#8a92b0') + r(x + 23, y, 26, 2.2, '#e4e7f2', 0) + r(x + 23, y, 24 - i * 9 - k * 4, 2.2, a, 0)).join('')).join(''),
      noturno: r(0, 0, 120, 66, '#0f1426', 6) + `<ellipse cx="98" cy="2" rx="50" ry="28" fill="${a}" opacity=".28"/>` + r(7, 7, 12, 12, a, 3.5) + r(10, 10, 6, 6, '#fff', 1.5, 0.85) + r(23, 8, 42, 4, '#fff') + r(23, 14.5, 26, 2, '#8f99c0') + `<circle cx="104" cy="13" r="6.5" fill="none" stroke="#2b3352" stroke-width="3"/><circle cx="104" cy="13" r="6.5" fill="none" stroke="${l}" stroke-width="3" stroke-dasharray="31 41" transform="rotate(-90 104 13)"/>` + [7, 34, 61, 88].map((x) => r(x, 23, 25, 14, '#1f2849', 3) + r(x + 3, 25.5, 5, 4, l, 1.2, 0.55) + r(x + 3, 31.5, 11, 3.5, l)).join('') + r(7, 41, 50, 20, '#182040', 3) + r(61, 41, 52, 20, '#182040', 3) + `<circle cx="18" cy="51" r="5.5" fill="none" stroke="${a}" stroke-width="3.5"/><circle cx="18" cy="51" r="5.5" fill="none" stroke="${l}" stroke-width="3.5" stroke-dasharray="19 35"/>` + [46, 50, 54].map((y, i) => r(29, y, 2, 2, i ? a : l) + r(33, y, 18 - i * 4, 2, '#8f99c0')).join('') + [46, 50.5, 55].map((y, i) => r(65, y, 44, 2.4, '#2b3352') + r(65, y, 40 - i * 12, 2.4, l)).join(''),
      compacto: r(5, 6, 110, 54, '#fff', 5) + `<rect x="5.5" y="6.5" width="109" height="53" rx="5" fill="none" stroke="#dfe2ee"/>` + r(5, 6, 110, 17, dk, 5) + r(50, 6, 65, 17, a, 5) + r(5, 18, 110, 5, dk, 0) + r(50, 18, 65, 5, a, 0) + r(10, 9.5, 10, 10, '#fff', 3, 0.3) + r(24, 10, 34, 4, '#fff') + r(24, 16, 22, 2, '#fff', 1, 0.65) + `<circle cx="105" cy="14.5" r="4.8" fill="none" stroke="#fff" stroke-width="2.4" stroke-dasharray="22 31"/>` + [10, 37, 64, 91].map((x) => r(x, 27.5, 7, 7, l, 2, 0.45) + r(x + 9, 27.5, 10, 4, a) + r(x + 9, 33, 12, 1.8, '#c5cadd')).join('') + r(5, 38.5, 110, 0.7, '#e4e7f2', 0) + [10, 62].map((x, k) => r(x, 42, 20, 2, '#5f6788') + r(x, 46.5, 24 - k * 6, 5, dk, 2) + r(x + 24.7 - k * 6, 46.5, 14, 5, a, 0) + r(x + 39.4 - k * 6, 46.5, 8.6 + k * 6, 5, l, 2) + [0, 14, 28].map((q, i) => r(x + q, 54, 2, 2, [dk, a, l][i]) + r(x + q + 3.5, 54, 8, 2, '#c5cadd')).join('')).join(''),
      classico: `<rect x="3.5" y="3.5" width="113" height="59" rx="5" fill="none" stroke="#e4e7f2"/>` + r(6, 7, 12, 12, '#eceafb', 3) + r(23, 9, 48, 4, '#171C37') + r(23, 15, 30, 2, '#c5cadd') + [6, 43, 80].map((x) => `<rect x="${x + 0.5}" y="24.5" width="33" height="14" rx="3" fill="#fff" stroke="#dfe2ee"/>` + r(x + 4, 28, 7, 7, l, 2, 0.5) + r(x + 14, 28, 12, 5, a)).join('') + [45, 50, 55].map((y, i) => r(8, y, 12, 2, '#8a92b0') + r(23, y, 38, 2.6, '#e4e7f2') + r(23, y, 34 - i * 10, 2.6, a)).join('') + `<circle cx="78" cy="51" r="6" fill="none" stroke="${l}" stroke-width="4"/><circle cx="78" cy="51" r="6" fill="none" stroke="${a}" stroke-width="4" stroke-dasharray="24 38"/>` + [47, 53].map((y, i) => r(89, y, 2, 4, i ? l : a) + r(93, y + 0.5, 18 - i * 5, 2.4, '#8a92b0')).join('')
    }[look];
    return `<svg viewBox="0 0 120 66" aria-hidden="true"><rect width="120" height="66" rx="6" fill="#fff"/>${body}</svg>`;
  }
  /** Miniaturas dos estilos. A: cor (item de PS.ACCENTS). */
  const lookPicker = (cur, A, onPick) => h('div', { class: 'plk-w' }, h('div', { class: 'plk', role: 'group', 'aria-label': 'Estilo do painel' }, PS.LOOKS.map(([k, l, desc]) => h('button', { type: 'button', class: 'plk-i' + (k === cur ? ' on' : ''), 'aria-pressed': String(k === cur), 'data-look': k, title: desc, onclick: () => onPick(k) }, [h('span', { class: 'plk-t', html: thumb(k, A) }), h('b', {}, l), h('small', {}, desc)]))));
  /** Bolinhas de cor. auto: com a opção "a cor de cada painel" (valor ''). */
  const accentPicker = (cur, onPick, auto) => h('div', { class: 'plk-c', role: 'group', 'aria-label': 'Cor do painel' }, [h('span', {}, 'Cor'),
    auto ? h('button', { type: 'button', class: 'plk-auto' + (cur ? '' : ' on'), 'aria-pressed': String(!cur), onclick: () => onPick('') }, 'A de cada painel') : null,
    ...PS.ACCENTS.map(([k, l, c]) => h('button', { type: 'button', class: cur === k ? 'on' : '', style: { background: c }, title: l, 'aria-label': l, 'aria-pressed': String(cur === k), onclick: () => onPick(k) }))]);
  /** Editor: estilo (miniaturas), cor e "usar em todos os painéis". */
  function lookEditor(def, d, changed) {
    const cur = lookOf(def, d), A = PS.ACCENTS.find((x) => x[0] === (d.accent || def.accent)) || PS.ACCENTS[0];
    const own = cur === 'classico' && !!def.html; // o clássico de backup, VMs e storage tem as cores próprias
    const all = () => {
      let n = 0;
      BT.store.commit((st) => st.groups.forEach((g) => g.sections.forEach((s) => BT.blocks.deep(s.blocks).forEach((b) => {
        const x = STYLED[b.type]; if (!x || !b.data) return;
        b.data.look = cur; if (!own && d.accent) b.data.accent = d.accent; n++;
      }))), 'panel-look');
      BT.ui.toast(`Estilo “${PS.LOOKS.find(([k]) => k === cur)[1]}” aplicado em ${n} ${n === 1 ? 'painel' : 'painéis'} do book`, { type: 'ok', ms: 6000, action: BT.history ? () => BT.history.undo() : undefined });
    };
    return BT.ui.opt.section('Estilo do painel', [
      lookPicker(cur, A, (k) => { d.look = k; changed(); }),
      h('div', { class: 'plk-bar' }, [
        own ? null : accentPicker(A[0], (k) => { d.accent = k; changed(); }),
        h('button', { type: 'button', class: 'btn btn-ghost btn-xs', onclick: all }, 'Usar este estilo em todos os painéis do book')
      ].filter(Boolean))
    ]);
  }

  const PANEL_DEFS = {}, STYLED = {}; // STYLED: tudo o que aceita os estilos (painéis e comparativo mensal)
  function panel(type, def) {
    PANEL_DEFS[type] = STYLED[type] = def;
    BT.blocks.register(type, {
      label: def.label, icon: def.icon, desc: def.desc, order: def.order, kpis: def.kpis,
      create: () => Object.assign({ title: '', show: {} }, BT.data.defaults ? BT.data.defaults.lookFor(type) : { look: 'destaque' }, def.empty()),
      isEmpty: (b) => def.isEmpty(resolve(type, b.data)),
      editor(block, ctx) {
        const d = block.data; d.show = d.show || {};
        const root = h('div', {});
        const prev = h('div', { class: 'mon-prev ipn-prev' });
        const redraw = () => { const x = resolve(type, d, ctx); prev.innerHTML = def.isEmpty(x) ? `<p style="color:#5f6788;text-align:center;padding:20px">${esc(def.emptyText)}</p>` : paint(type, def, x, { target: 'preview' }); };
        const save = () => { ctx.save(); redraw(); };
        const box = (k, l) => BT.ui.opt.check(k === 'fonte' ? d.show[k] === true : d.show[k] !== false, l, (v) => { d.show[k] = v; save(); });
        const title = BT.blocks.titleInput(block, { save }, 'Título do painel (vazio = título automático)');
        // trocar o estilo ou a planilha muda as opções que existem: as opções são refeitas (o resto do bloco fica como está)
        const opts = h('div', {});
        const drawOpts = () => {
          const x = resolve(type, d, ctx), classic = lookOf(def, d) === 'classico' && !!def.html;
          const kp = def.kpis ? def.kpis(x) : [];
          opts.replaceChildren(
            lookEditor(def, d, () => { save(); drawOpts(); }),
            BT.ui.opt.group('Mostrar no book', [...def.show, ...(classic ? [] : [...(def.more || []), ['sub', 'Frase abaixo do título']]), ['fonte', 'Fonte no rodapé']].map(([k, l]) => box(k, l))),
            ...(kp.length ? [BT.ui.opt.group('Indicadores mostrados', kp.map(([k, l]) => box('k_' + k, l)))] : []));
        };
        drawOpts(); redraw();
        root.append(...[title, opts, ...(def.extra ? def.extra(d, save) : []),
          FROM[type] ? fromTableEditor(type, block, ctx, () => { save(); drawOpts(); }) : null,
          def.sync ? h('div', { style: { display: 'flex', gap: '8px', margin: '8px 0' } }, [h('button', { class: 'btn btn-ghost btn-xs', onclick: () => BT.importer.cloud.sync(def.sync(d)) }, '🔄 Atualizar pela sincronização')]) : null,
          prev].filter(Boolean));
        return root;
      },
      render: (b, ctx) => paint(type, def, resolve(type, b.data, ctx), ctx),
      word: (b, ctx) => { const x = resolve(type, b.data, ctx); return def.word ? BT.blocks.titleHtml(b, ctx) + def.word(x) : specWord(type, def, x, ctx); }
    });
  }
  const pctOf = (a, b) => (b ? (a / b) * 100 : 0);
  const cloudSrc = (d) => `Fonte: ${d.fromTable ? 'planilha do book' : 'Inventário ' + (d.providerLabel || '')}${d.fetchedAt ? ' · coletado em ' + d.fetchedAt : ''}`;
  panel('storage-health', {
    label: 'NAS / SAN — painel', icon: '🗄️', desc: 'Storage on-premises (SNMP): indicadores de capacidade, localidades, saúde do parque e pontos críticos', order: 65,
    empty: () => ({ origin: 'snmp-storage', period: '', devices: [], firmwareNote: '' }), isEmpty: (d) => !(d.devices || []).length,
    emptyText: 'Sem dados ainda. Cadastre os storages em 🔑 Conexões › Storage (SNMP) e use 🔄 Sincronizar.',
    show: [['kpis', 'Indicadores'], ['local', 'Condição por localidade'], ['saude', 'Saúde do parque'], ['origem', 'Origem dos pontos de atenção'], ['capacidade', 'Capacidade crítica'], ['pontos', 'Pontos críticos']],
    kpis: () => [['eq', 'Equipamentos'], ['loc', 'Localidades'], ['ok', 'Sem alerta'], ['att', 'Com ponto de atenção'], ['crit', 'Críticos']],
    extra: (d, changed) => [h('div', { class: 'fd' }, [h('label', {}, 'Aviso de firmware (opcional — aparece no canto do painel)'), h('input', { class: 'inp', value: d.firmwareNote || '', placeholder: 'ex.: Todas as storages inventariadas requerem atualização de firmware.', oninput: (e) => { d.firmwareNote = e.target.value; changed(); } })])],
    more: [['anel', 'Anel: % sem alerta']], accent: 'petroleo',
    head: (d) => { const M = healthModel(d); return { icon: 'db', kicker: 'Storage on-premises', title: 'NAS / SAN — Resumo', sub: 'Condição dos equipamentos, capacidade e pontos críticos', gauge: { pct: pctOf(M.count('ok'), M.devs.length), label: 'sem alerta' }, src: d.fetchedAt ? `Fonte: SNMP dos storages · coletado em ${d.fetchedAt}` : 'Fonte: planilha do book' }; },
    sync: () => ({ providers: ['snmp'] }), html: healthHtml, word: healthWord
  });
  panel('vm-panel', {
    label: 'Servidores / VMs — painel', icon: '🖥️', desc: 'VMs ligadas/desligadas, CPU e memória, SO, ambientes, compartimentos e ciclo de vida do SO', order: 61,
    empty: () => ({ origin: '', provider: '', providerLabel: '', period: '', vms: [] }), isEmpty: (d) => !(d.vms || []).length,
    emptyText: 'Sem dados ainda. Use 🔄 Sincronizar com "🖥️ Servidores" marcado.',
    show: [['kpis', 'Indicadores'], ['grupos', 'VMs por compartimento'], ['so', 'Sistemas operacionais'], ['ambientes', 'Ambientes'], ['suporte', 'Ciclo de vida do SO'], ['resumo', 'Resumo (VMs ligadas/desligadas)']],
    kpis: (d) => [['cpu', d.provider === 'oci' ? 'OCPUs' : 'vCPUs'], ['ram', 'Memória'], ['grupos', VM_GROUP[d.provider] || 'Grupos'], ['suporte', 'SO sem suporte']],
    more: [['anel', 'Anel: % ligadas'], ['k_total', 'Total de VMs']], accent: 'azul',
    head: (d) => { const M = vmModel(d), n = M.v.length; return { icon: 'device', kicker: d.providerLabel || 'Servidores', title: 'Servidores / VMs', sub: 'Estado, capacidade alocada, sistemas operacionais e distribuição', gauge: { pct: pctOf(M.on, n), label: 'ligadas' },
      first: { label: n === 1 ? 'VM' : 'VMs', value: nf(n), foot: `${M.on} ligada${M.on !== 1 ? 's' : ''}${M.off ? ` · ${M.off} desligada${M.off !== 1 ? 's' : ''}` : ''}`, color: C.p, icon: 'device' }, src: cloudSrc(d) }; },
    sync: (d) => ({ providers: d.provider ? [d.provider] : [], kinds: ['servers'] }), html: vmHtml, word: vmWord
  });
  panel('object-storage', {
    label: 'Object Storage — painel', icon: '🪣', desc: 'Buckets e volume armazenado por compartimento/grupo', order: 63,
    empty: () => ({ origin: '', provider: '', providerLabel: '', period: '', buckets: [] }), isEmpty: (d) => !(d.buckets || []).length,
    emptyText: 'Sem dados ainda. Use 🔄 Sincronizar com "💾 Storage" marcado.',
    show: [['kpis', 'Indicadores'], ['grupos', 'Buckets por compartimento'], ['volume', 'Distribuição do volume'], ['nota', 'Destaque do volume']],
    kpis: (d) => [['buckets', 'Buckets'], ['volume', 'Volume total'], ['grupos', groupWord(d.provider)], ['regioes', 'Regiões']],
    accent: 'petroleo',
    head: (d) => ({ icon: 'cube', kicker: d.providerLabel || 'Storage', title: 'Object Storage', sub: 'Buckets e volume armazenado', src: cloudSrc(d) }),
    sync: (d) => ({ providers: d.provider ? [d.provider] : [], kinds: ['storage'] }), html: osHtml, word: osWord
  });
  panel('backup-panel', {
    label: 'Backup — painel', icon: '🛡️', desc: 'Políticas de backup (ou backups do mês) por compartimento/grupo', order: 64,
    empty: () => ({ origin: '', provider: '', providerLabel: '', period: '', policies: [], jobs: [], resumo: '' }), isEmpty: (d) => !(d.policies || []).length && !(d.jobs || []).length,
    emptyText: 'Sem dados ainda. Use 🔄 Sincronizar com "🗄️ Backup" marcado.',
    show: [['kpis', 'Indicadores'], ['grupos', 'Distribuição por compartimento'], ['resumo', 'Resumo']],
    kpis: (d) => { const M = bkModel(d); const has = new Set(bkKpis(d, M).map((x) => x[0])); return M.mode === 'pol' ? [['total', 'Políticas configuradas'], ['grupos', groupWord(d.provider)], ['a', 'Incrementais / agendamentos'], ['b', 'Full']]
      : M.items ? [['total', 'Itens com backup'], ['c', 'Ativos'], ['o', 'Outra situação'], ['grupos', plural(d.groupLabel) || groupWord(d.provider)]].filter(([k]) => has.has(k))
        : [['total', 'Backups no período'], ['a', 'Concluídos'], ['c', 'Ativos'], ['b', 'Com falha'], ['o', 'Sem resultado'], ['grupos', groupWord(d.provider)]].filter(([k]) => has.has(k) || ['a', 'b', 'grupos', 'total'].includes(k)); },
    extra: (d, changed) => [h('div', { class: 'fd' }, [h('label', {}, 'Resumo (vazio = automático)'), h('textarea', { class: 'inp', style: { minHeight: '60px', width: '100%' }, oninput: (e) => { d.resumo = e.target.value; changed(); } }, d.resumo || '')])],
    more: [['situacao', 'Divisão por situação'], ['detalhe', 'Frequência, região e ambiente (sem compartimento)'], ['anel', 'Anel: % com sucesso ou ativos']], accent: 'roxo', newDefault: true,
    head: (d) => { const M = bkModel(d), done = M.ok + M.fail; return { icon: 'shield', kicker: d.providerLabel || 'Proteção de dados', title: 'Backup', sub: bkSub(M), note: bkResumo(d, M), src: cloudSrc(d),
      gauge: M.mode === 'pol' ? null : done ? { pct: pctOf(M.ok, done), label: 'com sucesso' } : M.items ? { pct: pctOf(M.act, M.list.length), label: 'ativos' } : null }; },
    sync: (d) => ({ providers: d.provider ? [d.provider] : [], kinds: ['backup'] }), html: bkHtml, word: bkWord
  });

  infra.fromTable = { FROM, resolve, autoMap, tableRows };
  infra.keep = KEEP.filter((k) => k !== 'fromTable');
  infra.types = PANEL_DEFS; // { tipo: definição } — quem precisa saber "quais blocos são painéis" lê daqui
  // peças para os painéis de js/blocks/panels-extra.js
  if (BT.blocks.compareStyle) STYLED.compare = BT.blocks.compareStyle;
  infra.kit = { lookEditor, lookPicker, accentPicker, lookOf, icon, panel, FROM, EMPTY_OF, deck, dKpis, dBars, on, nf, pctTxt, sizeTxt, toGB, numOf, plural, byWord, named, showGroup, norm, pick, tally, envOf, periodOf, autoMap, tableRows, regionName, pctOf, C };
  infra.deck = deck;
  BT.blocks.infra = infra;
})(window.BT);
