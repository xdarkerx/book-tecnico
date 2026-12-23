/* ═══ Painéis de segurança, redes e genérico (mesmos estilos do backup: js/blocks/panel-styles.js) ═══
 * - security-panel: vulnerabilidades, recomendações e alertas por severidade, situação e origem (planilha ou bloco Security Score)
 * - network-panel: redes, sub-redes, endereços e faixas sobrepostas (planilha ou bloco Topologia)
 * - indicator-panel: qualquer planilha — conta ou soma por grupo, situação e maiores valores
 * Os números são sempre recalculados a partir do bloco escolhido em data.fromTable (ver resolve() no infra-panel.js).
 */
(function (BT) {
  const h = BT.h;
  const K = BT.blocks.infra.kit;
  const { panel, FROM, EMPTY_OF, deck, dKpis, dBars, on, nf, pctTxt, sizeTxt, toGB, numOf, plural, byWord, named, showGroup, norm, tally, periodOf, autoMap, tableRows, regionName, pctOf, C } = K;
  const provOf = (p) => (BT.data.providers[p] ? BT.data.providers[p].label : '');
  const blank = (v) => !String(v ?? '').trim() || /^(—|-|n\/a|nenhum|nenhuma)$/i.test(String(v).trim());
  const group = (list, f) => tally(list, (x) => (blank(f(x)) ? '—' : String(f(x)).trim()));
  const rowsOf = (t) => t.map(([g, n]) => ({ label: showGroup(g), value: n }));
  const s1 = (n, one, many) => `${nf(n)} ${n === 1 ? one : many}`;
  const NOSRC = { fromLabel: '📋 Preencher com os dados de', noneLabel: '— escolha uma planilha —' };

  // ── Segurança ──
  const SEV = [['critica', 'Crítica', '#e11d48'], ['alta', 'Alta', '#f97316'], ['media', 'Média', '#f59e0b'], ['baixa', 'Baixa', '#3b82f6'], ['info', 'Informativa', '#94a3b8'], ['', 'Sem severidade', '#cbd5e1']];
  /** Severidade pelo texto (Crítica, High…), pela nota CVSS ("9.8") ou P1–P4. */
  function sevOf(sev, cvss) {
    const s = norm(sev); const k = /critic|disaster|desastre|^p1$/.test(s) ? 'critica' : /^alt[ao]|high|muito alt|^p2$/.test(s) ? 'alta' : /medi|medium|moderate|average|^p3$/.test(s) ? 'media' : /baix|low|minor|^p4$/.test(s) ? 'baixa' : /info/.test(s) ? 'info' : '';
    if (k) return k;
    const n = /^\s*\d{1,2}([.,]\d+)?\s*$/.test(String(sev || '')) ? numOf(sev) : numOf(cvss);
    return n > 10 || n <= 0 ? '' : n >= 9 ? 'critica' : n >= 7 ? 'alta' : n >= 4 ? 'media' : 'baixa';
  }
  /** 'done' (corrigida) · 'accepted' (risco aceito) · 'open' */
  function doneOf(status) {
    const s = norm(status);
    if (/^(nao|not|un|sem) ?(resolv|corrig|trat|mitig|fix|remed)/.test(s)) return 'open';
    if (/aceit|accept|excec|except|ignor|suppress|dismiss/.test(s)) return 'accepted';
    return /resolv|corrig|mitigad|mitigated|fechad|conclu|closed|fixed|remediad|remediated|tratad|implementad|^ok$|passed/.test(s) ? 'done' : 'open';
  }
  const systemsOf = (v) => (blank(v) || /^\s*\d+([.,]\d+)?\s*$/.test(v) ? [] : String(v).split(/\s*[,;\n]\s*/).filter((x) => !blank(x) && !/^\+ ?\d+/.test(x)));
  const secItem = (r) => ({ name: r.name || '—', sev: sevOf(r.sev, r.cvss), cvss: numOf(r.cvss) || 0, status: r.status || '', group: r.group || '', systems: systemsOf(r.sys) });
  const secData = (items, provider, key) => (items.length ? { title: '', period: periodOf(key), provider, providerLabel: provOf(provider), fetchedAt: '', items } : null);
  FROM['security-panel'] = {
    ...NOSRC, blockLabel: 'Security Score', blockHint: 'As recomendações e os alertas do Security Score entram no painel, com o risco de cada um.',
    fields: [
      { key: 'name', label: 'Item (vulnerabilidade, alerta…)', names: ['Vulnerabilidade', 'Recomendação', 'Alerta', 'Título', 'Item', 'CVE', 'Risco identificado', 'Nome', 'Name', 'Descrição'] },
      { key: 'sev', label: 'Severidade', names: ['Severidade', 'Severity', 'Criticidade', 'Risco', 'Prioridade', 'Nível'] },
      { key: 'status', label: 'Situação', names: ['Situação', 'Status', 'Estado'] },
      { key: 'group', label: 'Agrupar por', names: ['Categoria', 'Fonte', 'Origem', 'Ferramenta', 'Tipo', 'Compartimento', 'Grupo'] },
      { key: 'sys', label: 'Sistemas afetados', names: ['Sistemas afetados', 'Sistema', 'Servidor', 'Hostname', 'Host', 'Recurso', 'Ativo'] },
      { key: 'cvss', label: 'Nota CVSS', names: ['CVSS', 'Score', 'Nota'] }
    ],
    build: (rows, provider, key) => secData(rows.filter((r) => !blank(r.name) || !blank(r.sev)).map(secItem), provider, key),
    fromBlock(block, provider, key) {
      const F = FROM['security-panel'].fields; const items = [];
      [['recs', 'Recomendações'], ['alerts', 'Alertas']].forEach(([k, label]) => {
        const t = block.data[k]; if (!t || !(t.rows || []).length) return;
        const map = autoMap(F, (t.columns || []).map((c) => ({ name: c }))); if (map.name < 0) map.name = 0;
        tableRows({ data: t }, map).forEach((r) => items.push(secItem(Object.assign(r, { group: label }))));
      });
      const x = secData(items, provider || block.data.provider || '', key); if (x) x.groupLabel = 'Origem';
      return x;
    },
    values: (r) => [r.name, r.sev || r.cvss, r.status, r.group].filter(Boolean)
  };
  EMPTY_OF['security-panel'] = { items: [] };
  function secModel(d) {
    const items = d.items || []; const hasStatus = items.some((x) => !blank(x.status));
    const list = items.map((x) => Object.assign({}, x, { st: doneOf(x.status) }));
    const done = hasStatus ? list.filter((x) => x.st === 'done').length : 0, accepted = hasStatus ? list.filter((x) => x.st === 'accepted').length : 0;
    const open = list.filter((x) => x.st === 'open' || !hasStatus);
    const rank = Object.fromEntries(SEV.map(([k], i) => [k, i]));
    return { items: list, hasStatus, done, accepted, open, count: (k) => open.filter((x) => x.sev === k).length, groups: group(list, (x) => x.group),
      bySev: SEV.map(([k, label, color]) => ({ label, color, value: open.filter((x) => x.sev === k).length })).filter((x) => x.value),
      systems: tally(open.flatMap((x) => x.systems), (x) => x), worst: open.filter((x) => x.sev === 'critica' || x.sev === 'alta').sort((a, b) => rank[a.sev] - rank[b.sev] || b.cvss - a.cvss) };
  }
  deck['security-panel'] = (d) => {
    const M = secModel(d), n = M.items.length, cr = M.count('critica'), al = M.count('alta'), op = M.hasStatus ? 'em aberto' : 'encontradas';
    return {
      kpis: dKpis(d, [['total', C.p, nf(n), n === 1 ? 'Item' : 'Itens', 'avaliados'], ['crit', cr ? C.red : C.green, nf(cr), cr === 1 ? 'Crítica' : 'Críticas', op], ['alta', al ? C.orange : C.green, nf(al), al === 1 ? 'Alta' : 'Altas', op],
        M.hasStatus ? ['aberto', M.open.length ? C.orange : C.green, nf(M.open.length), 'Em aberto', M.accepted ? s1(M.accepted, 'com risco aceito', 'com risco aceito') : 'aguardando correção'] : null, M.hasStatus ? ['ok', C.green, nf(M.done), M.done === 1 ? 'Corrigida' : 'Corrigidas', 'no período'] : null],
      { total: 'doc', crit: 'crit', alta: 'warn', aberto: 'info', ok: 'check' }),
      bars: [...(on(d, 'sev') ? dBars(M.hasStatus ? 'Em aberto por severidade' : 'Por severidade', M.bySev) : []),
        ...(on(d, 'grupos') && named(M.groups).length ? dBars(`Por ${byWord(d, 'grupo')}`, rowsOf(M.groups)) : []),
        ...(on(d, 'sistemas') && M.systems.length > 1 ? dBars('Sistemas mais afetados', M.systems.map(([label, value]) => ({ label, value })), (v) => s1(v, 'item', 'itens'), { share: false }) : [])],
      insights: on(d, 'pontos') ? M.worst.map((x) => ({ tone: x.sev === 'critica' ? 'risk' : 'warn', title: x.name, text: [x.sev === 'critica' ? 'Crítica' : 'Alta', x.cvss ? 'CVSS ' + nf(x.cvss, x.cvss % 1 ? 1 : 0) : '', x.systems.slice(0, 3).join(', ') + (x.systems.length > 3 ? ` +${x.systems.length - 3}` : '')].filter(Boolean).join(' · ') })) : [],
      notes: on(d, 'resumo') ? [(d.resumo || '').trim() || (M.open.length ? `${s1(M.open.length, 'item', 'itens')} ${M.hasStatus ? 'em aberto' : (M.open.length === 1 ? 'encontrado' : 'encontrados')}: ${s1(cr, 'crítico', 'críticos')} e ${s1(al, 'alto', 'altos')}.${M.done ? ` ${s1(M.done, 'já foi corrigido', 'já foram corrigidos')}.` : ''}` : `Nenhum item em aberto entre ${n === 1 ? 'o item avaliado' : `os ${nf(n)} avaliados`}.`)] : []
    };
  };
  const resumoField = (d, changed) => h('div', { class: 'fd' }, [h('label', {}, 'Resumo (vazio = automático)'), h('textarea', { class: 'inp', style: { minHeight: '60px', width: '100%' }, oninput: (e) => { d.resumo = e.target.value; changed(); } }, d.resumo || '')]);
  const src = (d) => (d.fromTable ? 'Fonte: planilhas e blocos deste book' : '');
  panel('security-panel', {
    label: 'Segurança — painel', icon: '🔐', desc: 'Vulnerabilidades, recomendações e alertas por severidade, com os mais graves em destaque', order: 66, accent: 'vermelho', newDefault: true,
    empty: () => ({ provider: '', providerLabel: '', period: '', items: [] }), isEmpty: (d) => !(d.items || []).length,
    emptyText: 'Escolha acima a planilha (ex.: Vulnerabilidades) ou o bloco Security Score que preenche este painel.',
    show: [['kpis', 'Indicadores'], ['sev', 'Por severidade'], ['grupos', 'Por categoria ou origem'], ['sistemas', 'Sistemas mais afetados'], ['pontos', 'Pontos de atenção'], ['resumo', 'Resumo'], ['anel', 'Anel: % corrigidas']],
    kpis: (d) => [['total', 'Itens avaliados'], ['crit', 'Críticas'], ['alta', 'Altas'], ...(secModel(d).hasStatus ? [['aberto', 'Em aberto'], ['ok', 'Corrigidas']] : [])],
    extra: (d, changed) => [resumoField(d, changed)],
    head: (d) => { const M = secModel(d); return { icon: 'lock', kicker: d.providerLabel || 'Segurança', title: 'Postura de segurança', sub: 'Vulnerabilidades, recomendações e alertas por severidade', gauge: M.hasStatus ? { pct: pctOf(M.done, M.items.length), label: 'corrigidas' } : null, src: src(d) }; }
  });

  // ── Redes ──
  /** "10.0.0.0/16, 10.1.0.0/16" → [{ from, to, text }] (IPv4) */
  function cidrs(text) {
    return [...String(text || '').matchAll(/(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\/(\d{1,2})(?!\d)/g)].map((m) => {
      const o = m.slice(1, 5).map(Number), bits = Number(m[5]); if (bits > 32 || o.some((x) => x > 255)) return null;
      const size = 2 ** (32 - bits), ip = o.reduce((n, x) => n * 256 + x, 0), from = Math.floor(ip / size) * size;
      return { from, to: from + size - 1, text: m[0] };
    }).filter(Boolean);
  }
  /** Endereços cobertos, sem contar duas vezes a mesma faixa. */
  function addresses(list) {
    let end = -1, n = 0;
    list.slice().sort((a, b) => a.from - b.from).forEach((r) => { if (r.to <= end) return; n += r.to - Math.max(r.from - 1, end); end = r.to; });
    return n;
  }
  const countOf = (v) => (blank(v) ? 0 : /^\s*\d+\s*$/.test(v) ? Number(v) : String(v).split(/\s*[,;\n]\s*/).filter((x) => !blank(x)).length);
  /** Linha que descreve uma sub-rede (coluna Tipo, ou nome no padrão subnet-x / snet-x / sub-x). */
  const isSub = (r) => (blank(r.kind) ? /^(sub-?rede|sub-?net|snet|sub)([-_ .\d]|$)/i.test(String(r.name || '').trim()) : /sub-?(rede|net)|^snet/i.test(norm(r.kind)));
  /** Sub-redes com linha própria entram na rede que contém a faixa delas (contam como sub-rede, não como rede sobreposta). */
  function foldSubs(nets) {
    const tops = nets.filter((n) => !n.sub).map((n) => ({ n, r: cidrs(n.cidr) }));
    return nets.filter((x) => {
      if (!x.sub) return true;
      const rs = cidrs(x.cidr); if (!rs.length) return true;
      const inside = tops.filter((t) => rs.every((c) => t.r.some((o) => o.from <= c.from && o.to >= c.to)));
      const home = inside.find((t) => t.n.group === x.group && t.n.region === x.region) || inside.find((t) => t.n.group === x.group) || inside[0];
      if (!home) return true;
      home.n.subnets += 1; home.n.gateways.push(...x.gateways); return false;
    });
  }
  const netData = (nets, provider, key) => (nets.length ? { title: '', period: periodOf(key), provider, providerLabel: provOf(provider), fetchedAt: '', nets } : null);
  FROM['network-panel'] = {
    ...NOSRC, blockLabel: 'topologia', blockHint: 'As redes do desenho da topologia entram no painel (menos as que foram escondidas no desenho).',
    fields: [
      { key: 'name', label: 'Rede (VCN, VPC, VNet, VLAN)', names: ['VCN/VPC/VNet', 'VCN', 'VPC', 'VNet', 'Rede', 'VLAN', 'Network', 'Nome', 'Name'] },
      { key: 'cidr', label: 'Faixa (CIDR)', names: ['CIDR', 'CIDR Block', 'Faixa', 'Endereço', 'Range', 'IP'] },
      { key: 'group', label: 'Agrupar por', names: ['Compartimento', 'Compartment', 'Resource Group', 'Projeto', 'Conta', 'Grupo', 'Site', 'Localidade'] },
      { key: 'region', label: 'Região', names: ['Região', 'Region', 'Location', 'Localização'] },
      { key: 'subnets', label: 'Sub-redes (número, lista ou uma por linha)', names: ['Sub-redes', 'Subnets', 'Subnet', 'Sub-rede', 'Subredes'] },
      { key: 'gateways', label: 'Gateways', names: ['Gateways', 'Gateway'] },
      { key: 'kind', label: 'Tipo (rede ou sub-rede)', names: ['Tipo', 'Type', 'Tipo de rede', 'Kind'] }
    ],
    build(rows, provider, key) {
      // uma linha por rede, ou várias linhas da mesma rede (uma por sub-rede): junta pelo nome + grupo + região
      const m = new Map();
      rows.filter((r) => !blank(r.name) || !blank(r.cidr)).forEach((r) => {
        const id = blank(r.name) ? 'cidr:' + r.cidr : [r.name, r.group, r.region].join('|');
        const x = m.get(id) || { name: blank(r.name) ? r.cidr : r.name, cidr: '', group: r.group, region: r.region, subnets: 0, gateways: [] };
        if (!blank(r.cidr)) x.cidr += (x.cidr ? ', ' : '') + r.cidr;
        x.subnets += countOf(r.subnets);
        if (!blank(r.gateways) && !/^\s*\d+\s*$/.test(r.gateways)) x.gateways.push(...r.gateways.split(/\s*[,;\n]\s*/).filter((g) => !blank(g)));
        if (isSub(r)) x.sub = true;
        m.set(id, x);
      });
      return netData(foldSubs([...m.values()]), provider, key);
    },
    fromBlock(block, provider, key) {
      const md = block.data.model || {}, hidden = block.data.hidden || [];
      return netData((md.networks || []).filter((n) => !hidden.includes(n.id)).map((n) => ({ name: n.name || n.cidr || '—', cidr: [n.cidr, ...(cidrs(n.cidr).length ? [] : (n.subnets || []).map((x) => x.cidr))].filter(Boolean).join(', '), group: n.group || '', region: n.region || '', subnets: (n.subnets || []).length, gateways: (n.gateways || []).map((g) => g.type).filter(Boolean) })), provider || block.data.provider || '', key);
    },
    values: (r) => [r.name, r.cidr, r.group, r.region].filter(Boolean)
  };
  EMPTY_OF['network-panel'] = { nets: [] };
  function netModel(d) {
    const nets = (d.nets || []).map((n) => Object.assign({}, n, { ranges: cidrs(n.cidr) }));
    const flat = nets.flatMap((n, i) => n.ranges.map((r) => Object.assign({ i }, r))).sort((a, b) => a.from - b.from);
    const pairs = new Map();
    for (let i = 0; i < flat.length; i++) for (let j = i + 1; j < flat.length && flat[j].from <= flat[i].to && pairs.size < 200; j++) {
      const a = flat[i], b = flat[j]; if (a.i === b.i) continue;
      const id = Math.min(a.i, b.i) + '|' + Math.max(a.i, b.i); if (!pairs.has(id)) pairs.set(id, { a: nets[a.i], b: nets[b.i], text: a.text === b.text ? a.text : `${a.text} e ${b.text}` });
    }
    return { nets, subnets: nets.reduce((n, x) => n + (x.subnets || 0), 0), ips: addresses(flat), groups: group(nets, (x) => x.group), regions: group(nets, (x) => (blank(x.region) ? '' : regionName(x.region))),
      gateways: tally(nets.flatMap((x) => x.gateways || []), (x) => x), overlaps: [...pairs.values()] };
  }
  deck['network-panel'] = (d) => {
    const M = netModel(d), n = M.nets.length, g = named(M.groups).length, r = named(M.regions).length, gw = byWord(d, { oci: 'compartimento', azure: 'resource group', gcp: 'projeto', aws: 'conta' }[d.provider] || 'grupo');
    const withSub = M.nets.filter((x) => x.subnets).sort((a, b) => b.subnets - a.subnets);
    return {
      kpis: dKpis(d, [['total', C.p, nf(n), n === 1 ? 'Rede' : 'Redes', d.providerLabel ? 'em ' + d.providerLabel : 'inventariadas'], M.subnets ? ['sub', C.blue, nf(M.subnets), M.subnets === 1 ? 'Sub-rede' : 'Sub-redes', 'em todas as redes'] : null,
        M.ips ? ['ips', C.sky, M.ips >= 1e6 ? nf(M.ips / 1e6, 1) + ' mi' : nf(M.ips), 'Endereços IP', 'nas faixas (CIDR)'] : null, g ? ['grupos', C.p, nf(g), plural(gw).replace(/^./, (c) => c.toUpperCase()), 'com redes'] : null, r ? ['regioes', C.blue, nf(r), r === 1 ? 'Região' : 'Regiões', named(M.regions).slice(0, 3).map((x) => x[0]).join(' + ')] : null,
        M.nets.some((x) => x.ranges.length) ? ['sobre', M.overlaps.length ? C.orange : C.green, nf(M.overlaps.length), M.overlaps.length === 1 ? 'Sobreposição' : 'Sobreposições', 'de faixas de IP'] : null],
      { total: 'net', sub: 'stack', ips: 'pin', grupos: 'folder', regioes: 'globe', sobre: 'warn' }),
      bars: [...(on(d, 'grupos') && g ? dBars(`Redes por ${gw}`, rowsOf(M.groups), (v) => s1(v, 'rede', 'redes')) : []), ...(on(d, 'sub') && withSub.length > 1 ? dBars('Sub-redes por rede', withSub.map((x) => ({ label: x.name, value: x.subnets, detail: x.cidr }))) : []),
        ...(on(d, 'regioes') && r > 1 ? dBars('Redes por região', rowsOf(M.regions)) : []), ...(on(d, 'gateways') && M.gateways.length > 1 ? dBars('Gateways por tipo', rowsOf(M.gateways)) : [])],
      insights: on(d, 'pontos') ? M.overlaps.map((x) => ({ tone: 'warn', title: `${x.a.name} × ${x.b.name}`, text: `Mesma faixa de IP (${x.text}): peering ou VPN entre as duas não funciona sem ajuste` })) : [],
      notes: on(d, 'resumo') ? [(d.resumo || '').trim() || `${s1(n, 'rede', 'redes')}${M.subnets ? ` e ${s1(M.subnets, 'sub-rede', 'sub-redes')}` : ''}${r > 1 ? ` em ${r} regiões` : ''}.${M.overlaps.length ? ` ${s1(M.overlaps.length, 'par de redes usa', 'pares de redes usam')} faixas de IP que se sobrepõem.` : ''}`] : []
    };
  };
  panel('network-panel', {
    label: 'Redes — painel', icon: '🕸️', desc: 'Redes, sub-redes, endereços IP, regiões e faixas que se sobrepõem', order: 67, accent: 'azul', newDefault: true,
    empty: () => ({ provider: '', providerLabel: '', period: '', nets: [] }), isEmpty: (d) => !(d.nets || []).length,
    emptyText: 'Escolha acima a planilha de redes ou a topologia que preenche este painel.',
    show: [['kpis', 'Indicadores'], ['grupos', 'Redes por grupo'], ['sub', 'Sub-redes por rede'], ['regioes', 'Redes por região'], ['gateways', 'Gateways por tipo'], ['pontos', 'Faixas de IP sobrepostas'], ['resumo', 'Resumo']],
    kpis: () => [['total', 'Redes'], ['sub', 'Sub-redes'], ['ips', 'Endereços IP'], ['grupos', 'Grupos'], ['regioes', 'Regiões'], ['sobre', 'Sobreposições']],
    extra: (d, changed) => [resumoField(d, changed)],
    head: (d) => ({ icon: 'net', kicker: d.providerLabel || 'Networking', title: 'Redes', sub: 'Redes, sub-redes e faixas de endereços', src: src(d) })
  });

  // ── Genérico ──
  /** Como ler a coluna de valor: porcentagem, tamanho (GB/TB), dinheiro ou número. */
  function valueKind(values, name) {
    const v = values.filter((x) => !blank(x)); const most = (re) => v.length > 0 && v.filter((x) => re.test(x)).length > v.length / 2;
    if (most(/%/) || /%|percent/i.test(name)) return { kind: 'pct' };
    if (most(/\d\s*[KMGTP]i?B\b/i)) return { kind: 'size' };
    const cur = v.map((x) => (String(x).match(/R\$|US\$|€|\$/) || [])[0]).find(Boolean); if (cur && most(/R\$|US\$|€|\$/)) return { kind: 'money', cur };
    return { kind: 'num' };
  }
  const toneOf = (s) => {
    const t = norm(s); if (!t) return '';
    if (/^(nao|not|un|sem|inativ|inactive|fora) ?|falh|fail|erro|error|critic|venc|expir|indispon|offline|down|atras|reprov|rejeit|bloquead/.test(t)) return /^sem (falha|erro|alerta|pendenc)/.test(t) ? 'ok' : 'bad';
    if (/pend|andamento|progress|aten|warn|alert|parcial|aguard|agendad|planejad|abert|novo|analise/.test(t)) return 'mid';
    return /^(ok|sim|yes|ativ|activ|conclu|sucess|complet|resolv|fechad|closed|done|valid|dispon|availab|online|up|running|ligad|aprov|habilit|enabled|proteg|conforme|normal|entreg|implementad|em dia)/.test(t) ? 'ok' : '';
  };
  const TONE_C = { ok: '#16a34a', mid: '#f59e0b', bad: '#e11d48' };
  FROM['indicator-panel'] = {
    ...NOSRC, noCloud: true, fromLabel: '📋 Planilha que preenche o painel',
    fields: [
      { key: 'name', label: 'Nome do item', names: ['Nome', 'Item', 'Name', 'Título', 'Descrição', 'Serviço', 'Projeto', 'Hostname', 'Chamado', 'Ticket', 'Ativo', 'Equipamento', 'ID', 'Nº', 'Número'] },
      { key: 'group', label: 'Agrupar por', names: ['Categoria', 'Tipo', 'Grupo', 'Área', 'Responsável', 'Compartimento', 'Ambiente', 'Cliente', 'Localidade'] },
      { key: 'status', label: 'Situação', names: ['Situação', 'Status', 'Estado', 'Resultado'] },
      { key: 'value', label: 'Valor (número, %, GB, R$)', names: ['Valor', 'Quantidade', 'Total', 'Qtd', 'Custo', 'Uso', 'Tamanho', 'Horas'] }
    ],
    build(rows, provider, key, names = {}) {
      const use = rows.filter((r) => [r.name, r.group, r.status, r.value].some((x) => !blank(x))); if (!use.length) return null;
      const vk = valueKind(use.map((r) => r.value), names.value || '');
      return { title: '', period: periodOf(key), fetchedAt: '', kind: vk.kind, cur: vk.cur || '', valueLabel: names.value || 'Valor', groupLabel: names.group || '', statusLabel: names.status || '',
        rows: use.map((r) => ({ name: blank(r.name) ? '—' : r.name, group: r.group, status: r.status, value: blank(r.value) ? null : vk.kind === 'size' ? toGB(r.value) : numOf(r.value) })) };
    },
    values: (r) => [r.name, r.group, r.status, r.value].filter(Boolean)
  };
  EMPTY_OF['indicator-panel'] = { rows: [] };
  const fmtOf = (d) => (v) => (d.kind === 'size' ? sizeTxt(v) : d.kind === 'pct' ? pctTxt(Math.round(v * 10) / 10) : d.kind === 'money' ? `${d.cur} ${nf(v, 2)}` : nf(v, v % 1 ? 1 : 0));
  function indModel(d) {
    const rows = d.rows || [], vals = rows.filter((r) => r.value != null), sum = vals.reduce((n, r) => n + r.value, 0);
    const st = rows.filter((r) => !blank(r.status)), tones = st.map((r) => toneOf(r.status));
    const groups = group(rows, (r) => r.group);
    // soma por grupo só faz sentido para o que soma (porcentagem vira média)
    const bySum = named(groups).length ? groups.map(([g]) => { const l = vals.filter((r) => (blank(r.group) ? '—' : r.group.trim()) === g); const t = l.reduce((n, r) => n + r.value, 0); return [g, d.kind === 'pct' ? (l.length ? t / l.length : 0) : t]; }).sort((a, b) => b[1] - a[1]) : [];
    return { rows, vals, sum, avg: vals.length ? sum / vals.length : 0, max: vals.reduce((m, r) => (!m || r.value > m.value ? r : m), null), groups, bySum, st, status: group(st, (r) => r.status), ok: tones.filter((t) => t === 'ok').length, bad: tones.filter((t) => t === 'bad').length };
  }
  const itemWord = (d) => (d.itemLabel || '').trim() || 'Itens';
  deck['indicator-panel'] = (d) => {
    const M = indModel(d), f = fmtOf(d), hasV = M.vals.length > 0, g = named(M.groups).length, bySum = d.measure === 'sum' && hasV;
    const top = M.vals.filter((r) => r.name !== '—' && r.value > 0).sort((a, b) => b.value - a.value).slice(0, 8);
    return {
      kpis: dKpis(d, [['total', C.p, nf(M.rows.length), itemWord(d), 'na planilha'], hasV && d.kind !== 'pct' ? ['soma', C.blue, f(M.sum), d.valueLabel, 'soma'] : null, hasV ? ['media', C.sky, f(M.avg), 'Média', d.valueLabel] : null, hasV && M.max ? ['max', C.blue, f(M.max.value), 'Maior valor', M.max.name === '—' ? '' : M.max.name] : null,
        g ? ['grupos', C.p, nf(g), plural(d.groupLabel || 'Grupo'), 'diferentes'] : null, M.st.length ? ['ruim', M.bad ? C.red : C.green, nf(M.bad), 'Com problema', d.statusLabel] : null],
      { total: 'doc', soma: 'stack', media: 'info', max: 'pin', grupos: 'folder', ruim: 'crit' }),
      bars: [...(on(d, 'grupos') && g ? (bySum ? dBars(`${d.valueLabel} por ${byWord(d, 'grupo')}${d.kind === 'pct' ? ' (média)' : ''}`, rowsOf(M.bySum.filter((x) => x[1] > 0)), f, { share: d.kind !== 'pct', max: d.kind === 'pct' ? 100 : undefined }) : dBars(`${itemWord(d)} por ${byWord(d, 'grupo')}`, rowsOf(M.groups))) : []),
        ...(on(d, 'situacao') && M.st.length ? dBars(d.statusLabel || 'Situação', M.status.map(([label, value]) => ({ label, value, color: TONE_C[toneOf(label)] }))) : []),
        ...(on(d, 'maiores') && top.length > 1 ? dBars(`Maiores: ${d.valueLabel}`, top.map((r) => ({ label: r.name, value: r.value, detail: blank(r.group) ? '' : r.group })), f, { share: false, max: d.kind === 'pct' ? Math.max(100, top[0].value) : undefined }) : [])],
      insights: on(d, 'pontos') ? M.rows.filter((r) => toneOf(r.status) === 'bad').map((r) => ({ tone: 'risk', title: r.name, text: [r.status, blank(r.group) ? '' : r.group].filter(Boolean).join(' · ') })) : [],
      notes: on(d, 'resumo') && (d.resumo || '').trim() ? [d.resumo.trim()] : []
    };
  };
  panel('indicator-panel', {
    label: 'Painel de indicadores (genérico)', icon: '📊', desc: 'Transforma qualquer planilha do book em painel: totais, grupos, situação e maiores valores', order: 68, accent: 'grafite', newDefault: true,
    empty: () => ({ period: '', rows: [], kicker: '', itemLabel: '', measure: 'count' }), isEmpty: (d) => !(d.rows || []).length,
    emptyText: 'Escolha acima a planilha do book que preenche este painel.',
    show: [['kpis', 'Indicadores'], ['grupos', 'Divisão por grupo'], ['situacao', 'Divisão por situação'], ['maiores', 'Maiores valores'], ['pontos', 'Itens com problema'], ['resumo', 'Resumo'], ['anel', 'Anel: % em dia']],
    kpis: () => [['total', 'Total de itens'], ['soma', 'Soma'], ['media', 'Média'], ['max', 'Maior valor'], ['grupos', 'Grupos'], ['ruim', 'Com problema']],
    extra: (d, changed) => {
      const inp = (k, ph) => h('input', { class: 'inp', value: d[k] || '', placeholder: ph, oninput: (e) => { d[k] = e.target.value; changed(); } });
      return [h('div', { class: 'plk-f' }, [BT.ui.opt.field('Texto acima do título', inp('kicker', 'ex.: Projetos')), BT.ui.opt.field('Como chamar os itens', inp('itemLabel', 'ex.: Chamados')),
        BT.ui.opt.field('Medir os grupos por', h('select', { class: 'inp', onchange: (e) => { d.measure = e.target.value; changed(); } }, [['count', 'Quantidade de itens'], ['sum', 'Coluna de valor']].map(([v, l]) => h('option', { value: v, selected: (d.measure || 'count') === v }, l))))]), resumoField(d, changed)];
    },
    head: (d) => { const M = indModel(d); return { icon: 'chart', kicker: (d.kicker || '').trim() || 'Indicadores', title: 'Painel de indicadores', sub: '', gauge: M.st.length && (M.ok || M.bad) ? { pct: pctOf(M.ok, M.st.length), label: 'em dia' } : null, src: src(d) }; }
  });
  Object.assign(BT.blocks.infra, { cidrs, sevOf });
})(window.BT);
