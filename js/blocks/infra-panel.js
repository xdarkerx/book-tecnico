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
    const devs = (d.devices || []).map((x) => Object.assign({}, x, { cls: classOf(x), local: x.local || 'Sem localidade' }));
    const count = (c) => devs.filter((x) => x.cls === c).length;
    const locals = [...new Set(devs.map((x) => x.local))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
    const byLocal = locals.map((l) => { const list = devs.filter((x) => x.local === l); return { local: l, n: list.length, c: Object.fromEntries(Object.keys(CLS).map((k) => [k, list.filter((x) => x.cls === k).length])) }; });
    const capList = devs.filter((x) => x.pct >= 80).sort((a, b) => b.pct - a.pct);
    const crit = devs.filter((x) => x.cls === 'crit');
    const fw = devs.filter((x) => x.firmwareUpdate).length;
    return { devs, count, locals, byLocal, capList, crit, fw };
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
    if (show.kpis) out += kpiRow(d, [['eq', kpi('device', C.p, n, 'Equipamentos', 'inventariados')], ['loc', kpi('pin', C.blue, M.locals.length, 'Localidades', 'unidades')], ['ok', kpi('check', C.green, M.count('ok'), 'Sem alerta', 'do parque')], ['att', kpi('warn', C.orange, att, 'Com ponto de atenção', 'do parque')], ['crit', kpi('crit', C.red, M.count('crit'), 'Críticos', 'equipamentos')]]);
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
    let out = wKpis(wOn(d, [['eq', 'Equipamentos', n], ['loc', 'Localidades', M.locals.length], ['ok', 'Sem alerta', M.count('ok')], ['att', 'Com ponto de atenção', n - M.count('ok')], ['crit', 'Críticos', M.count('crit')]]));
    out += wTable(['Localidade', 'Equipamentos', 'Condição (resumo)'], M.byLocal.map((l) => [l.local, String(l.n), resumo(l.c)]));
    if (M.capList.length) out += wTitle('Capacidade crítica') + wTable(['Storage', 'Uso'], M.capList.map((x) => [x.name, pctTxt(x.pct)]));
    if (M.crit.length) out += wTitle('Pontos críticos') + wTable(['Storage', 'Ponto crítico'], M.crit.map((x) => [x.name + (x.local !== 'Sem localidade' ? ` (${x.local})` : ''), critText(x)]));
    return out;
  }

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
    return { b, total, byCount, byVol, regions, used: b.filter((x) => x.gb > 0).length };
  }
  function osHtml(d) {
    const show = Object.assign({ kpis: true, grupos: true, volume: true }, d.show);
    const M = osModel(d); const P = d.providerLabel || 'Cloud';
    let out = head('cube', [P, d.period].filter(Boolean).join(' • '), 'Object Storage — Distribuição por ' + (d.provider === 'oci' ? 'Compartimento' : 'Grupo'), 'Visão consolidada de buckets e volume armazenado');
    if (show.kpis) out += kpiRow(d, [['buckets', kpi('stack', C.p, M.b.length, 'Buckets', 'inventariados')], ['volume', kpi('db', C.blue, sizeTxt(M.total), 'Volume total', 'armazenados')], ['grupos', kpi('folder', C.p, M.byCount.length, groupWord(d.provider), 'com buckets')], ['regioes', kpi('globe', C.green, M.regions.length, 'Regiões ' + P, M.regions.map(regionName).join(' + '))]]);
    const cards = [];
    if (show.grupos && M.byCount.length) {
      cards.push(`<div class="ipn-card"><div class="ipn-h">Buckets por ${d.provider === 'oci' ? 'compartimento' : 'grupo'}</div><div class="ipn-hs">Quantidade e participação no total</div>${bars(M.byCount.slice(0, 10).map(([g, x]) => ({ label: g, value: x.n, pct: (x.n / M.b.length) * 100 })), M.byCount[0][1].n)}
        <div class="ipn-foot"><div>${icon('check', 22, C.p)}<div><b>${M.used}</b><span>Buckets com consumo</span></div></div><div>${icon('crit', 22, C.mt)}<div><b>${M.b.length - M.used}</b><span>Buckets sem consumo registrado</span></div></div></div></div>`);
    }
    if (show.volume && M.byVol.length) {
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
    return wKpis(wOn(d, [['buckets', 'Buckets', M.b.length], ['volume', 'Volume total', sizeTxt(M.total)], ['grupos', groupWord(d.provider), M.byCount.length], ['regioes', 'Regiões', M.regions.map(regionName).join(' + ') || '—']]))
      + wTable([d.provider === 'oci' ? 'Compartimento' : 'Grupo', 'Buckets', '%', 'Volume'], M.byCount.map(([g, x]) => [g, String(x.n), pctTxt(Math.round((x.n / (M.b.length || 1)) * 1000) / 10), sizeTxt(x.gb)]));
  }

  // ── Backup por compartimento ──
  function bkModel(d) {
    const pol = d.policies || []; const jobs = d.jobs || [];
    const mode = pol.length ? 'pol' : 'jobs';
    const list = mode === 'pol' ? pol : jobs;
    const groups = {}; list.forEach((x) => { groups[x.group || '—'] = (groups[x.group || '—'] || 0) + 1; });
    const byGroup = Object.entries(groups).sort((a, b) => b[1] - a[1]);
    const incr = pol.reduce((n, x) => n + (x.incr || 0), 0); const full = pol.reduce((n, x) => n + (x.full || 0), 0); const sched = pol.reduce((n, x) => n + (x.sched || 0), 0);
    return { mode, list, byGroup, incr, full, sched, ok: jobs.filter((x) => x.ok === true).length, fail: jobs.filter((x) => x.ok === false).length };
  }
  /** Resumo do backup em HTML (o texto escrito no editor, ou o automático). */
  function bkResumo(d, M) {
    if ((d.resumo || '').trim()) return esc(d.resumo.trim());
    return M.mode === 'pol'
      ? `<b>${M.list.length} política${M.list.length !== 1 ? 's' : ''} personalizada${M.list.length !== 1 ? 's' : ''}</b> em <b>${groupCount(d.provider, M.byGroup.length)}</b>${M.sched ? `, com <b>${M.sched} agendamento${M.sched !== 1 ? 's' : ''}</b>${M.incr || M.full ? `: <b>${M.incr} incrementa${M.incr !== 1 ? 'is' : 'l'}</b> e <b>${M.full} Full</b>` : ''}` : ''}.${d.provider === 'oci' ? ' As políticas padrão Oracle (Gold, Silver e Bronze) não entram nessa contagem.' : ''}`
      : `<b>${M.list.length} backup${M.list.length !== 1 ? 's' : ''}</b> no período em <b>${groupCount(d.provider, M.byGroup.length)}</b>: <b>${M.ok}</b> concluído${M.ok !== 1 ? 's' : ''}${M.fail ? ` e <b>${M.fail}</b> com falha` : ' e nenhuma falha'}.`;
  }
  function bkHtml(d) {
    const show = Object.assign({ kpis: true, grupos: true, resumo: true }, d.show);
    const M = bkModel(d); const P = d.providerLabel || 'Cloud'; const G = groupWord(d.provider);
    const aside = d.period ? `<div class="ipn-badge">${icon('cal', 18, C.p)}<span>${esc(d.period.toUpperCase().replace(' ', '/'))}</span></div>` : '';
    let out = head('shield', '', `BACKUP — ${P}`, M.mode === 'pol' ? 'Visão consolidada das políticas de backup' : 'Visão consolidada dos backups do período', aside);
    if (show.kpis) {
      out += kpiRow(d, M.mode === 'pol'
        ? [['total', kpi('doc', C.p, M.list.length, 'Políticas configuradas', 'Personalizadas · ' + P)], ['grupos', kpi('cube', C.p, M.byGroup.length, G, 'Com políticas próprias')], ['a', kpi('db', C.blue, M.incr || (M.full ? 0 : M.sched), M.incr || M.full ? 'Incrementais' : 'Agendamentos', 'Agendamentos')], ['b', M.incr || M.full ? kpi('db', C.blue, M.full, 'Full', 'Agendamentos') : '']]
        : [['total', kpi('doc', C.p, M.list.length, 'Backups no período', P)], ['a', kpi('check', C.green, M.ok, 'Concluídos', 'com sucesso')], ['b', kpi('crit', M.fail ? C.red : C.green, M.fail, 'Com falha', 'no período')], ['grupos', kpi('cube', C.p, M.byGroup.length, G, 'com backup')]]);
    }
    if (show.grupos && M.byGroup.length) {
      const GRAD = ['linear-gradient(90deg,#5E3FE1,#8b6cf6)', 'linear-gradient(90deg,#6a3ff0,#8b6cf6)', 'linear-gradient(90deg,#1f6feb,#3b8bf5)', 'linear-gradient(90deg,#0ea5e9,#22c3ee)', 'linear-gradient(90deg,#0ea5e9,#38d0f5)'];
      const max = M.byGroup[0][1]; const w = M.mode === 'pol' ? ['política', 'políticas'] : ['backup', 'backups'];
      out += `<div class="ipn-card"><div class="ipn-h">Distribuição por ${d.provider === 'oci' ? 'compartimento' : 'grupo'}</div><div class="ipn-rule"></div>${M.byGroup.map(([g, n], i) => `<div class="ipn-bkrow"><div class="ipn-bn">${esc(g)}</div><div class="ipn-track big"><span style="width:${Math.max(3, (n / max) * 100)}%;background:${GRAD[Math.min(i, GRAD.length - 1)]}"></span></div><div class="ipn-bkv"><b style="color:${i ? C.blue : C.p}">${n}</b><span>${n === 1 ? w[0] : w[1]}</span></div></div>`).join('')}</div>`;
    }
    if (show.resumo) out += note(bkResumo(d, M));
    out += src(['Fonte: Inventário ' + P, (d.regions || []).length ? 'Região ' + d.regions.map(regionName).join(' + ') : '', d.fetchedAt ? 'Coleta em ' + d.fetchedAt : '', d.period ? d.period.replace(' ', '/') : ''].filter(Boolean).join(' · '), d);
    return `<div class="ipn">${out}</div>`;
  }
  function bkWord(d) {
    const M = bkModel(d); const G = groupWord(d.provider);
    const k = M.mode === 'pol' ? [['total', 'Políticas configuradas', M.list.length], ['grupos', G, M.byGroup.length], ['a', 'Incrementais', M.incr], ['b', 'Full', M.full]] : [['total', 'Backups no período', M.list.length], ['a', 'Concluídos', M.ok], ['b', 'Com falha', M.fail], ['grupos', G, M.byGroup.length]];
    return wKpis(wOn(d, k)) + wTable([d.provider === 'oci' ? 'Compartimento' : 'Grupo', M.mode === 'pol' ? 'Políticas' : 'Backups'], M.byGroup.map(([g, n]) => [g, String(n)]));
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
    const topOs = cnt((x) => x.os).filter(([k]) => k !== '—').slice(0, 6);
    const sup = { semSuporte: v.filter((x) => x.suporte === 'Sem suporte'), atencao: v.filter((x) => x.suporte === 'Atenção') };
    return { v, on, off: v.length - on, cpu, ram, os, groups, envs, topOs, sup };
  }
  // como o mapeador de servidores agrupa as VMs em cada cloud (coluna "Grupo")
  const VM_GROUP = { oci: 'Compartimentos', azure: 'Resource groups', gcp: 'Projetos', aws: 'VPCs', vmware: 'Clusters', ovm: 'Grupos' };
  const vmGroupWord = (p) => ({ oci: 'compartimento', azure: 'resource group', gcp: 'projeto', aws: 'VPC', vmware: 'cluster' }[p] || 'grupo');
  function vmHtml(d) {
    const show = Object.assign({ kpis: true, grupos: true, so: true, ambientes: true, suporte: true }, d.show);
    const M = vmModel(d); const P = d.providerLabel || ''; const n = M.v.length;
    const cpuL = d.provider === 'oci' ? 'OCPUs' : 'vCPUs';
    let out = head('device', [P, d.period].filter(Boolean).join(' • '), 'Servidores / VMs por ' + vmGroupWord(d.provider).replace(/^./, (c) => c.toUpperCase()), 'Inventário de máquinas virtuais: estado, capacidade alocada, sistemas operacionais e distribuição');
    // indicadores: só capacidade e risco (quantas VMs, ligadas e desligadas já estão no resumo e nos quadros)
    // AWS/Azure/GCP pela API não trazem CPU e memória (só o tamanho da instância): esses indicadores só aparecem quando há o dado
    const grpL = VM_GROUP[d.provider] || 'Grupos'; const nGrp = M.groups.filter(([g]) => g !== '—').length;
    if (show.kpis) out += kpiRow(d, [['cpu', M.cpu ? kpi('stack', C.blue, nf(M.cpu, M.cpu % 1 ? 1 : 0), cpuL, 'alocadas') : ''], ['ram', M.ram ? kpi('db', C.sky, sizeTxt(M.ram), 'Memória', 'alocada') : ''],
      ['grupos', nGrp ? kpi('device', C.p, nGrp, grpL, 'com VMs') : ''], ['suporte', kpi('crit', M.sup.semSuporte.length ? C.red : C.green, M.sup.semSuporte.length, 'SO sem suporte', M.sup.atencao.length ? M.sup.atencao.length + ' com fim em até 12 meses' : 'do fabricante')]]);
    const cards = [];
    if (show.grupos && M.groups.length && !(M.groups.length === 1 && M.groups[0][0] === '—')) cards.push(`<div class="ipn-card"><div class="ipn-h">VMs por ${vmGroupWord(d.provider)}</div><div class="ipn-hs">Quantidade e participação no total</div>${bars(M.groups.slice(0, 10).map(([g, x]) => ({ label: g, value: x, pct: (x / n) * 100 })), M.groups[0][1])}</div>`);
    if (show.so && n) {
      const parts = M.os.map(([k, x]) => ({ label: k, value: x, color: OSC[k] || OSC.Outros }));
      cards.push(`<div class="ipn-card"><div class="ipn-h">Sistemas operacionais</div><div class="ipn-hs">${esc(M.os[0][0])} é a maioria do parque</div><div class="ipn-donut">${donut(parts, String(n), 'VMs', 140)}<div class="ipn-vleg">${parts.map((p) => `<div style="border-color:${p.color}"><b>${esc(p.label)}</b><span>${p.value} VM${p.value !== 1 ? 's' : ''}</span><em style="color:${p.color}">${pctTxt(Math.round((p.value / n) * 1000) / 10)}</em></div>`).join('')}</div></div>${M.topOs.length ? `<div class="ipn-chipsrow">${M.topOs.map(([k, x]) => `<span>${esc(k)} <b>${x}</b></span>`).join('')}</div>` : ''}</div>`);
    }
    if (cards.length) out += `<div class="ipn-grid${cards.length === 1 ? ' one' : ''}">${cards.join('')}</div>`;
    const row2 = [];
    if (show.ambientes && M.envs.length) {
      const EC = { 'Produção': C.p, 'Homologação': C.blue, 'Desenvolvimento': C.sky, DR: C.orange };
      row2.push(`<div class="ipn-card"><div class="ipn-h">Ambientes</div><div class="ipn-hs">Classificação pelo nome e pelo compartimento</div>${bars(M.envs.map(([k, x]) => ({ label: k, value: x, pct: (x / n) * 100, color: EC[k] || C.mt })), M.envs[0][1])}</div>`);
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
    return wKpis(wOn(d, [...(M.cpu ? [['cpu', d.provider === 'oci' ? 'OCPUs' : 'vCPUs', nf(M.cpu, M.cpu % 1 ? 1 : 0)]] : []), ...(M.ram ? [['ram', 'Memória', sizeTxt(M.ram)]] : []), ['suporte', 'SO sem suporte', M.sup.semSuporte.length]]))
      + (on(d, 'resumo') ? `<p style="font-family:Arial;font-size:9pt;margin:4pt 0">${M.v.length} VM(s): ${M.on} ligada(s) e ${M.off} desligada(s).</p>` : '')
      + wTable([vmGroupWord(d.provider).replace(/^./, (c) => c.toUpperCase()), 'VMs'], M.groups.map(([g, x]) => [g, String(x)]))
      + wTable(['Sistema operacional', 'VMs'], M.os.map(([g, x]) => [g, String(x)]));
  }

  // ── Apresentação: os mesmos indicadores, distribuições e resumo do painel (sem o desenho) ──
  //   { kpis: [{ label, value, foot, tone }], bars: [{ title, rows: [{ name, value, label, detail }] }], insights, notes }
  const TONE = { [C.p]: 'purple', [C.blue]: 'cyan', [C.sky]: 'cyan', [C.green]: 'cyan', [C.orange]: 'amber', [C.red]: 'red' };
  const plain = (html) => String(html || '').replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').trim();
  /** list = [[chave, cor, valor, rótulo, rodapé]]: só os indicadores ligados no editor (e os que têm dado) */
  const dKpis = (d, list) => (on(d, 'kpis') ? list.filter((x) => x && on(d, 'k_' + x[0])).map(([, color, value, label, foot]) => ({ label, value: String(value), foot: foot || '', tone: TONE[color] || 'purple', prio: 2 })) : []);
  const dBars = (title, rows, unit = (v) => nf(v)) => (rows.length ? [{ title, rows: rows.map((r) => ({ name: r.label, value: r.value, label: unit(r.value), detail: r.detail || '' })), more: rows.length > 6 ? `+ ${rows.length - 6} item(ns)` : '' }] : []);
  const deck = {
    'backup-panel'(d) {
      const M = bkModel(d); const P = d.providerLabel || 'Cloud'; const G = groupWord(d.provider);
      const w = M.mode === 'pol' ? ['política', 'políticas'] : ['backup', 'backups'];
      return {
        kpis: dKpis(d, M.mode === 'pol'
          ? [['total', C.p, M.list.length, 'Políticas configuradas', 'Personalizadas · ' + P], ['grupos', C.p, M.byGroup.length, G, 'Com políticas próprias'], ['a', C.blue, M.incr || (M.full ? 0 : M.sched), M.incr || M.full ? 'Incrementais' : 'Agendamentos', 'Agendamentos'], M.incr || M.full ? ['b', C.blue, M.full, 'Full', 'Agendamentos'] : null]
          : [['total', C.p, M.list.length, 'Backups no período', P], ['a', C.green, M.ok, 'Concluídos', 'com sucesso'], ['b', M.fail ? C.red : C.green, M.fail, 'Com falha', 'no período'], ['grupos', C.p, M.byGroup.length, G, 'com backup']]),
        bars: on(d, 'grupos') ? dBars(`Distribuição por ${d.provider === 'oci' ? 'compartimento' : 'grupo'}`, M.byGroup.map(([g, n]) => ({ label: g, value: n })), (n) => `${n} ${n === 1 ? w[0] : w[1]}`) : [],
        notes: on(d, 'resumo') ? [plain(bkResumo(d, M))] : []
      };
    },
    'object-storage'(d) {
      const M = osModel(d); const P = d.providerLabel || 'Cloud'; const gw = d.provider === 'oci' ? 'compartimento' : 'grupo';
      const lead = M.byVol[0];
      return {
        kpis: dKpis(d, [['buckets', C.p, M.b.length, 'Buckets', 'inventariados'], ['volume', C.blue, sizeTxt(M.total), 'Volume total', 'armazenados'], ['grupos', C.p, M.byCount.length, groupWord(d.provider), 'com buckets'], ['regioes', C.green, M.regions.length, 'Regiões ' + P, M.regions.map(regionName).join(' + ')]]),
        bars: [...(on(d, 'grupos') ? dBars(`Buckets por ${gw}`, M.byCount.map(([g, x]) => ({ label: g, value: x.n, detail: pctTxt(Math.round((x.n / (M.b.length || 1)) * 1000) / 10) + ' do total' }))) : []),
          ...(on(d, 'volume') ? dBars('Distribuição do volume', M.byVol.map(([g, x]) => ({ label: g, value: x.gb })), sizeTxt) : [])],
        notes: on(d, 'nota') && lead ? [`${lead[0]} concentra ${pctTxt(Math.round((lead[1].gb / (M.total || 1)) * 1000) / 10)} do volume armazenado (${sizeTxt(M.total)} em ${M.b.length} bucket${M.b.length !== 1 ? 's' : ''}).`] : []
      };
    },
    'vm-panel'(d) {
      const M = vmModel(d); const n = M.v.length; const cpuL = d.provider === 'oci' ? 'OCPUs' : 'vCPUs';
      const nGrp = M.groups.filter(([g]) => g !== '—').length;
      const sup = M.sup.semSuporte.length;
      return {
        kpis: dKpis(d, [['cpu', C.blue, nf(M.cpu, M.cpu % 1 ? 1 : 0), cpuL, 'alocadas'], ['ram', C.sky, sizeTxt(M.ram), 'Memória', 'alocada'], ['grupos', C.p, nGrp, VM_GROUP[d.provider] || 'Grupos', 'com VMs'], ['suporte', sup ? C.red : C.green, sup, 'SO sem suporte', M.sup.atencao.length ? M.sup.atencao.length + ' com fim em até 12 meses' : 'do fabricante']]
          .filter((x) => (x[0] === 'cpu' ? M.cpu : x[0] === 'ram' ? M.ram : x[0] === 'grupos' ? nGrp : true))),
        bars: [...(on(d, 'grupos') && nGrp ? dBars(`VMs por ${vmGroupWord(d.provider)}`, M.groups.map(([g, x]) => ({ label: g, value: x, detail: pctTxt(Math.round((x / (n || 1)) * 1000) / 10) + ' do total' }))) : []),
          ...(on(d, 'so') && n ? dBars('Sistemas operacionais', M.os.map(([k, x]) => ({ label: k, value: x })), (x) => `${x} VM${x !== 1 ? 's' : ''}`) : []),
          ...(on(d, 'ambientes') && M.envs.length > 1 ? dBars('Ambientes', M.envs.map(([k, x]) => ({ label: k, value: x }))) : [])],
        insights: on(d, 'suporte') ? [...M.sup.semSuporte.map((x) => ({ tone: 'risk', title: x.name, text: `${x.os || 'SO desconhecido'} · sem suporte do fabricante${x.eos ? ' desde ' + x.eos : ''}` })), ...M.sup.atencao.map((x) => ({ tone: 'warn', title: x.name, text: `${x.os || 'SO desconhecido'}${x.eos ? ' · suporte até ' + x.eos : ' · fim de suporte em até 12 meses'}` }))] : [],
        notes: n && on(d, 'resumo') ? [`${n} VM${n !== 1 ? 's' : ''}, ${M.on} ligada${M.on !== 1 ? 's' : ''}${M.off ? ` e ${M.off} desligada${M.off !== 1 ? 's' : ''}` : ''}${M.cpu ? `, com ${nf(M.cpu, M.cpu % 1 ? 1 : 0)} ${cpuL}` : ''}${M.ram ? ` e ${sizeTxt(M.ram)} de memória alocados` : ''}.${sup ? ` ${sup} com SO sem suporte do fabricante.` : ''}`] : []
      };
    },
    'storage-health'(d) {
      const M = healthModel(d); const n = M.devs.length; const att = n - M.count('ok');
      const fw = (d.firmwareNote || '').trim() || (M.fw ? `${M.fw} storage(s) com atualização de firmware disponível.` : '');
      return {
        kpis: dKpis(d, [['eq', C.p, n, 'Equipamentos', 'inventariados'], ['loc', C.blue, M.locals.length, 'Localidades', 'unidades'], ['ok', C.green, M.count('ok'), 'Sem alerta', 'do parque'], ['att', C.orange, att, 'Com ponto de atenção', 'do parque'], ['crit', C.red, M.count('crit'), 'Críticos', 'equipamentos']]),
        bars: [...(on(d, 'capacidade') ? dBars('Capacidade crítica', M.capList.map((x) => ({ label: x.name, value: x.pct, detail: x.local !== 'Sem localidade' ? x.local : '' })), pctTxt) : []),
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
      const buckets = rows.filter((r) => /object|bucket|s3|blob|^storage/i.test(pick(r, ['Volume Type', 'Type', 'Tipo', 'Kind', 'Storage Class'])))
        .map((r) => ({ name: pick(r, ['Display Name', 'Name', 'Bucket Name', 'Nome']), group: pick(r, ['compartment_path', 'Compartment', 'Resource Group', 'Account ID', 'Projeto', 'Project', 'Grupo']) || pick(r, ['Region', 'Região', 'Location', 'Zone']) || '—' /* AWS: sem conta na linha, agrupa pela região */, gb: toGB(pick(r, ['Size in GBs', 'Size', 'Size (GiB)', 'Bucket Size', 'Capacidade', 'Capacity'])), region: pick(r, ['Region', 'Região', 'Location', 'Zone', 'region_name']) }));
      if (!buckets.length) return null;
      const P = BT.data.providers[provider];
      return { title: '', period: periodOf(key), provider, providerLabel: P ? P.label : '', buckets, fetchedAt: today(), show: {} };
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
      const grp = (r) => pick(r, ['Compartimento', 'Compartment', 'compartment_path', 'Resource Group', 'Grupo', 'Projeto', 'Conta', 'Cofre']) || pick(r, ['Região']) || '—';
      const isPol = (r) => /^pol[ií]tica/i.test(pick(r, ['Situação']));
      const policies = rows.filter(isPol).map((r) => { const f = pick(r, ['Frequência']); const incr = (f.match(/incremental/gi) || []).length; const full = (f.match(/completo|full/gi) || []).length; return { name: pick(r, ['Item']), group: grp(r), incr, full, sched: incr + full || (f && f !== '—' ? f.split(';').length : 0) }; });
      // linhas que não são backup de verdade (sem agendamento, desativado, snapshot, "nenhum") não contam
      const noBackup = (r) => !pick(r, ['Item']) || /^(sem |nenhum|nenhuma|desativ|disabled|snapshot|n[aã]o h[aá]|—|-)/i.test(pick(r, ['Situação']).trim());
      const jobs = rows.filter((r) => !isPol(r) && !noBackup(r)).map((r) => { const s = pick(r, ['Situação']); return { name: pick(r, ['Item']), group: grp(r), ok: /^(ok|conclu|sucesso|completed)/i.test(s) ? true : /falha|fail|erro|error/i.test(s) ? false : null }; });
      if (!policies.length && !jobs.length) return null; // nada de backup no período: sem painel
      const P = BT.data.providers[provider];
      return { title: '', period: periodOf(key), provider, providerLabel: P ? P.label : '', policies, jobs: policies.length ? [] : jobs, regions: [...new Set(rows.map((r) => pick(r, ['Região', 'Region'])).filter(Boolean))], fetchedAt: today(), show: {} };
    }
  };

  // ── Registro dos blocos ──
  // ── Preencher pela planilha ──
  // data.fromTable = { block: <id da planilha>, map: { campo: índice da coluna (-1 = não usar) }, provider }
  // O painel acompanha a planilha: a cada render os indicadores são recalculados a partir das linhas atuais.
  const stateOf = (ctx) => (ctx && ctx.state && ctx.state.groups ? ctx.state : (BT.store && BT.store.state && BT.store.state.groups ? BT.store.state : null));
  function tablesOf(state) {
    const out = [];
    if (state) state.groups.forEach((g) => g.sections.forEach((s) => BT.blocks.deep(s.blocks).forEach((b) => { if (b.type === 'table' && b.data) out.push({ block: b, section: s, group: g }); })));
    return out;
  }
  const findTable = (id, state) => tablesOf(state).find((t) => t.block.id === id) || null;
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
  /** dados do painel: da planilha escolhida (recalculados agora) ou os gravados no bloco */
  function resolve(type, d, ctx) {
    const F = FROM[type]; const ft = d && d.fromTable;
    if (!F || !ft || !ft.block) return d;
    const st = stateOf(ctx); const t = findTable(ft.block, st);
    if (!t) return d;
    const meta = (st && st.meta) || {};
    const built = F.build(tableRows(t.block, ft.map || {}), ft.provider || d.provider || '', { mes: meta.mes, ano: meta.ano });
    if (!built) return Object.assign({}, d, EMPTY_OF[type]);
    // o que a pessoa ajustou no bloco (partes exibidas, resumo, aviso de firmware) continua valendo
    return Object.assign(built, { show: d.show || {}, resumo: d.resumo, firmwareNote: d.firmwareNote, title: d.title });
  }
  const EMPTY_OF = { 'backup-panel': { policies: [], jobs: [] }, 'object-storage': { buckets: [] }, 'vm-panel': { vms: [] }, 'storage-health': { devices: [] } };

  /** Editor: "📋 Preencher pela planilha" — escolhe a planilha, confere as colunas e mostra os valores usados. */
  function fromTableEditor(type, block, ctx, changed) {
    const F = FROM[type]; const d = block.data;
    const box = h('div', { class: 'ipn-from' });
    const draw = () => {
      box.innerHTML = '';
      const st = stateOf(ctx); const all = tablesOf(st);
      const here = BT.store.findBlock ? BT.store.findBlock(block.id) : null;
      const secId = here ? here.section.id : '';
      const label = (t) => `${t.group.title} › ${t.section.title}${t.block.data.title ? ' · ' + t.block.data.title : ''} (${(t.block.data.rows || []).filter(hasData).length} linhas)`;
      const sorted = all.slice().sort((a, b) => (b.section.id === secId) - (a.section.id === secId));
      const ft = d.fromTable;
      const t = ft && ft.block ? findTable(ft.block, st) : null;
      const set = (blockId) => {
        if (!blockId) { delete d.fromTable; changed(); return draw(); }
        const tt = findTable(blockId, st);
        d.fromTable = { block: blockId, map: autoMap(F.fields, tt.block.data.columns || []), provider: d.provider || (tt.group.provider || '') };
        changed(); draw();
      };
      const sel = h('select', { class: 'inp inp-sm', onchange: (e) => set(e.target.value) }, [
        h('option', { value: '' }, '— não (dados da sincronização) —'),
        ...sorted.map((x) => h('option', { value: x.block.id, selected: !!(ft && ft.block === x.block.id) }, (x.section.id === secId ? '★ ' : '') + label(x)))
      ]);
      box.append(h('div', { class: 'ipn-from-row' }, [h('b', {}, '📋 Preencher pela planilha'), sel]));
      // sugestão: painel vazio e há planilha nesta seção
      const local = sorted.find((x) => x.section.id === secId && (x.block.data.rows || []).some(hasData));
      if (!ft && local) box.append(h('div', { class: 'ipn-from-hint' }, [h('span', {}, `Esta seção tem a planilha "${local.block.data.title || local.section.title}". Os indicadores podem ser calculados a partir dela.`), h('button', { class: 'btn btn-sec btn-xs', onclick: () => set(local.block.id) }, 'Usar esta planilha')]));
      if (ft && !t) { box.append(h('div', { class: 'ipn-from-hint warn' }, 'A planilha escolhida não existe mais neste book. Escolha outra ou volte para os dados da sincronização.')); return; }
      if (!ft || !t) return;
      const cols = t.block.data.columns || [];
      const provSel = h('select', { class: 'inp inp-sm', onchange: (e) => { ft.provider = e.target.value; changed(); draw(); } }, [h('option', { value: '' }, '—'), ...Object.values(BT.data.providers).filter((p) => !p.tool).map((p) => h('option', { value: p.key, selected: ft.provider === p.key }, p.label))]);
      const grid = h('div', { class: 'ipn-from-map' }, [
        ...(type === 'storage-health' ? [] : [h('label', {}, 'Cloud'), provSel]),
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

  function panel(type, def) {
    BT.blocks.register(type, {
      label: def.label, icon: def.icon, desc: def.desc, order: def.order, kpis: def.kpis,
      create: () => Object.assign({ title: '', show: {} }, def.empty()),
      isEmpty: (b) => def.isEmpty(resolve(type, b.data)),
      editor(block, ctx) {
        const d = block.data; d.show = Object.assign({}, def.show.reduce((o, [k]) => Object.assign(o, { [k]: true }), {}), d.show);
        const prev = h('div', { class: 'mon-prev ipn-prev' });
        const redraw = () => { const x = resolve(type, d, ctx); prev.innerHTML = def.isEmpty(x) ? `<p style="color:#8890b0;text-align:center;padding:20px">${esc(def.emptyText)}</p>` : def.html(x); };
        redraw();
        const extra = def.extra ? def.extra(d, () => { ctx.save(); redraw(); }) : [];
        const box = (k, l) => BT.ui.opt.check(k === 'fonte' ? d.show[k] === true : d.show[k] !== false, l, (on) => { d.show[k] = on; ctx.save(); redraw(); });
        return h('div', {}, [
          BT.blocks.titleInput(block, ctx),
          BT.ui.opt.group('Mostrar no book', [...def.show, ['fonte', 'Fonte no rodapé']].map(([k, l]) => box(k, l))),
          def.kpis ? BT.ui.opt.group('Indicadores mostrados', def.kpis(resolve(type, d, ctx)).map(([k, l]) => box('k_' + k, l))) : null,
          ...extra,
          FROM[type] ? fromTableEditor(type, block, ctx, () => { ctx.save(); redraw(); }) : null,
          h('div', { style: { display: 'flex', gap: '8px', margin: '8px 0' } }, [h('button', { class: 'btn btn-ghost btn-xs', onclick: () => BT.importer.cloud.sync(def.sync(d)) }, '🔄 Atualizar pela sincronização')]),
          prev
        ]);
      },
      render: (b, ctx) => BT.blocks.titleHtml(b, ctx) + def.html(resolve(type, b.data, ctx)),
      word: (b, ctx) => BT.blocks.titleHtml(b, ctx) + def.word(resolve(type, b.data, ctx))
    });
  }
  panel('storage-health', {
    label: 'NAS / SAN — Resumo', icon: '🗄️', desc: 'Storage on-premises (SNMP): indicadores de capacidade, localidades, saúde do parque e pontos críticos', order: 65,
    empty: () => ({ origin: 'snmp-storage', period: '', devices: [], firmwareNote: '' }), isEmpty: (d) => !(d.devices || []).length,
    emptyText: 'Sem dados ainda. Cadastre os storages em 🔑 Conexões › Storage (SNMP) e use 🔄 Sincronizar.',
    show: [['kpis', 'Indicadores'], ['local', 'Condição por localidade'], ['saude', 'Saúde do parque'], ['origem', 'Origem dos pontos de atenção'], ['capacidade', 'Capacidade crítica'], ['pontos', 'Pontos críticos']],
    kpis: () => [['eq', 'Equipamentos'], ['loc', 'Localidades'], ['ok', 'Sem alerta'], ['att', 'Com ponto de atenção'], ['crit', 'Críticos']],
    extra: (d, changed) => [h('div', { class: 'fd' }, [h('label', {}, 'Aviso de firmware (opcional — aparece no canto do painel)'), h('input', { class: 'inp', value: d.firmwareNote || '', placeholder: 'ex.: Todas as storages inventariadas requerem atualização de firmware.', oninput: (e) => { d.firmwareNote = e.target.value; changed(); } })])],
    sync: () => ({ providers: ['snmp'] }), html: healthHtml, word: healthWord
  });
  panel('vm-panel', {
    label: 'Servidores / VMs por compartimento', icon: '🖥️', desc: 'VMs ligadas/desligadas, CPU e memória, SO, ambientes, compartimentos e ciclo de vida do SO', order: 61,
    empty: () => ({ origin: '', provider: '', providerLabel: '', period: '', vms: [] }), isEmpty: (d) => !(d.vms || []).length,
    emptyText: 'Sem dados ainda. Use 🔄 Sincronizar com "🖥️ Servidores" marcado.',
    show: [['kpis', 'Indicadores'], ['grupos', 'VMs por compartimento'], ['so', 'Sistemas operacionais'], ['ambientes', 'Ambientes'], ['suporte', 'Ciclo de vida do SO'], ['resumo', 'Resumo (VMs ligadas/desligadas)']],
    kpis: (d) => [['cpu', d.provider === 'oci' ? 'OCPUs' : 'vCPUs'], ['ram', 'Memória'], ['grupos', VM_GROUP[d.provider] || 'Grupos'], ['suporte', 'SO sem suporte']],
    sync: (d) => ({ providers: d.provider ? [d.provider] : [], kinds: ['servers'] }), html: vmHtml, word: vmWord
  });
  panel('object-storage', {
    label: 'Object Storage por compartimento', icon: '🪣', desc: 'Buckets e volume armazenado por compartimento/grupo', order: 63,
    empty: () => ({ origin: '', provider: '', providerLabel: '', period: '', buckets: [] }), isEmpty: (d) => !(d.buckets || []).length,
    emptyText: 'Sem dados ainda. Use 🔄 Sincronizar com "💾 Storage" marcado.',
    show: [['kpis', 'Indicadores'], ['grupos', 'Buckets por compartimento'], ['volume', 'Distribuição do volume'], ['nota', 'Destaque do volume']],
    kpis: (d) => [['buckets', 'Buckets'], ['volume', 'Volume total'], ['grupos', groupWord(d.provider)], ['regioes', 'Regiões']],
    sync: (d) => ({ providers: d.provider ? [d.provider] : [], kinds: ['storage'] }), html: osHtml, word: osWord
  });
  panel('backup-panel', {
    label: 'Backup por compartimento', icon: '🛡️', desc: 'Políticas de backup (ou backups do mês) por compartimento/grupo', order: 64,
    empty: () => ({ origin: '', provider: '', providerLabel: '', period: '', policies: [], jobs: [], resumo: '' }), isEmpty: (d) => !(d.policies || []).length && !(d.jobs || []).length,
    emptyText: 'Sem dados ainda. Use 🔄 Sincronizar com "🗄️ Backup" marcado.',
    show: [['kpis', 'Indicadores'], ['grupos', 'Distribuição por compartimento'], ['resumo', 'Resumo']],
    kpis: (d) => (d.policies || []).length ? [['total', 'Políticas configuradas'], ['grupos', groupWord(d.provider)], ['a', 'Incrementais / agendamentos'], ['b', 'Full']] : [['total', 'Backups no período'], ['a', 'Concluídos'], ['b', 'Com falha'], ['grupos', groupWord(d.provider)]],
    extra: (d, changed) => [h('div', { class: 'fd' }, [h('label', {}, 'Resumo (vazio = automático)'), h('textarea', { class: 'inp', style: { minHeight: '60px', width: '100%' }, oninput: (e) => { d.resumo = e.target.value; changed(); } }, d.resumo || '')])],
    sync: (d) => ({ providers: d.provider ? [d.provider] : [], kinds: ['backup'] }), html: bkHtml, word: bkWord
  });

  infra.fromTable = { FROM, resolve, autoMap, tableRows };
  infra.deck = deck;
  BT.blocks.infra = infra;
})(window.BT);
