/* ═══ Sessão do book original (GERAR-BOOK-NOVO-INFRA.html → "sessao-<cliente>.json") ═══
 * O arquivo salvo pelo book original (v5) vira itens da mesma tela de revisão do ZIP:
 *   fields       → capa, governança e os textos de cada seção (Observações, descrições, notas de backup)
 *   tables       → planilhas (Equipe, Ferramentas, Melhorias, Próximos Passos, Storage físico…)
 *   images       → imagens com a legenda do original (topologia, Cloud Security, storage…)
 *   sources      → inventário de servidores por cloud (o mês do book vem marcado; os outros, não)
 *   storSources  → storage por cloud · baselineData → Baseline Geral · vcnData → Networking
 *   zbx          → relatório de capacidade do Zabbix (KPIs, top CPU/memória, discos em alerta, gráficos)
 * Também monta o relatório do que falta preencher e do que não pôde ser importado.
 * Token e URL do Zabbix que o arquivo traz NUNCA são importados (ficam nas Conexões do cliente). */
(function (BT) {
  const h = BT.h;
  const PROV = ['oci', 'aws', 'azure', 'gcp', 'vmware'];
  const LABEL = { oci: 'OCI', aws: 'AWS', azure: 'Azure', gcp: 'GCP', vmware: 'VMware', onprem: 'On-Premises' };
  const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
  const txt = (v) => (v == null ? '' : String(v)).trim();

  /** Planilhas do original: destino no book, colunas padrão (quando o arquivo não traz) e título da tabela na seção. */
  const TABLES = {
    'r-eq': { dest: 'Equipe', cols: ['Nome', 'Torre / Equipe', 'Função'] },
    'r-ft': { dest: 'Ferramentas', cols: ['Categoria', 'Ferramenta(s)'] },
    'r-svc': { dest: 'Serviços Críticos', hint: 'Serviços Críticos / Dependências', group: 'visao', cols: ['Serviço', 'Servidor / Host', 'Criticidade', 'Monitorado'] },
    'r-net': { dest: 'Topologia', hint: 'Topologia', group: 'visao', cols: ['Rede', 'CIDR', 'Cloud / Zona', 'Finalidade'] },
    'r-sts': { dest: 'SAN / NAS', table: 'Equipamentos', cols: ['Site', 'Storage', 'Host', 'IP', 'Garantia', 'Serial', 'Capacidade', 'Livre', 'Slots', 'Spare'] },
    'r-st-baseline': { dest: 'SAN / NAS', table: 'Equipamentos', cols: ['Storage', 'Host', 'IP', 'Garantia', 'Serial', 'Hw Issues'] },
    'r-st-pool': { dest: 'SAN / NAS', table: 'Pools', cols: ['Nome do Pool', 'Size (TB)', 'Free (TB)', 'Preallocated (GB)', 'Used (%)'] },
    'r-st-drive': { dest: 'SAN / NAS', table: 'Discos', cols: ['Tipo de Disco', 'Total', 'Em Uso', 'Hot Spare', 'Com Falha', 'Livres'] },
    'r-st-tier': { dest: 'SAN / NAS', table: 'Tiers / RAID', cols: ['Tier', 'Composição', 'RAID', 'Spare'] },
    'r-st-lun': { dest: 'SAN / NAS', table: 'LUNs', cols: ['Nome', 'Tamanho (GB)', 'Usado (GB)', 'Pool / Uso', 'Tipo', 'Thin Prov.'] },
    'r-st-iscsi': { dest: 'SAN / NAS', table: 'iSCSI', cols: ['Controller / SP', 'IP', 'Máscara', 'Gateway', 'VLAN', 'IQN'] },
    'r-st-host': { dest: 'SAN / NAS', table: 'Hosts Conectados', cols: ['Host', 'IP', 'SO', 'Multipath', 'Paths', 'LUNs Mapeadas'] },
    'r-vol': { dest: 'SAN / NAS', table: 'Volumes por Servidor', cols: ['Servidor', 'Volume / Path', 'Tamanho', 'Uso %', 'Status'] },
    'r-stc': { dest: 'SAN / NAS', table: 'Storage em cloud', cols: ['Nome', 'Tipo', 'Capacidade', 'Utilizado', 'Status'] },
    'r-inc': { dest: 'Incidentes', cols: ['Servidor', 'Descrição', 'Severidade', 'Status', 'Ação Tomada'] },
    'r-vul': { dest: 'Vulnerabilidades', cols: ['Sistema', 'Vulnerabilidade', 'CVSS', 'Status', 'Ação'] },
    'r-cap': { dest: 'Capacidade', table: 'Resumo manual', cols: ['Recurso', 'Utilização', 'Tendência', 'Risco', 'Ação Recomendada'] },
    'r-of': { dest: 'Capacidade', table: 'Ofensores', cols: ['Servidor', 'Recurso', 'Valor', 'Observação'] },
    'r-caprec': { dest: 'Servidores — Recomendações', cols: ['Servidor', 'Recurso', 'Situação', 'Ação Sugerida', 'Prioridade'] },
    'r-mel': { dest: 'Melhorias', cols: ['Prioridade', 'Área', 'Descrição', 'Responsável', 'Prazo'] },
    'r-prox': { dest: 'Próximos Passos', cols: ['Prioridade', 'Ação / Compromisso', 'Responsável', 'Prazo', 'Status'] }
  };
  // planilhas por cloud (r-net-oci, r-bk-aws, r-stc-azure…)
  const PER_CLOUD = { 'r-net': ['Networking', ['VCN', 'CIDR', 'Compartimento']], 'r-bk': ['Backup', ['Item', 'Situação', 'Ferramenta', 'Frequência', 'Retenção', 'Teste Restore']], 'r-stc': ['Storage', ['Nome', 'Tipo', 'Capacidade', 'Utilizado', 'Status']] };

  /** Textos: campo do original → [seção de destino, cloud ou ''] (vários campos da mesma seção viram um texto só). */
  function textTargets() {
    const t = [
      [['h-obj', 'obs-header'], 'Objetivo', ''],
      [['obs-equipe'], 'Equipe', ''],
      [['obs-ferramentas'], 'Ferramentas', ''],
      [['obs-ambiente', 'a-obs'], 'Baseline Geral', ''],
      [['obs-topologia', 't-desc'], 'Topologia', ''],
      [['obs-storage'], 'SAN / NAS', ''],
      [['obs-incidentes'], 'Incidentes', ''],
      [['obs-capacidade'], 'Capacidade', ''],
      [['obs-melhorias'], 'Melhorias', ''],
      [['obs-proximos'], 'Próximos Passos', '']
    ];
    PROV.forEach((p) => t.push(
      [['obs-net-' + p, 't-desc-' + p], 'Networking', p],
      [['obs-sec-' + p], 'Segurança', p],
      [['obs-storage-' + p], 'Storage', p],
      [['obs-backup-' + p, 'bk-n-' + p], 'Backup', p]
    ));
    return t;
  }
  // imagens: grupo do original → [seção, cloud]
  function imageTarget(id) {
    const m = id.match(/^ig-(topo|sec|stor|bkp)-(\w+)$/);
    if (m) return [{ topo: 'Networking', sec: 'Segurança', stor: 'Storage', bkp: 'Backup' }[m[1]], m[2]];
    return { 'ig-amb': ['Baseline Geral', ''], 'ig-topo': ['Topologia', ''], 'ig-stor': ['SAN / NAS', ''], 'ig-cap': ['Capacidade', ''], 'ig-inc': ['Incidentes', ''] }[id] || null;
  }
  // campos que não viram conteúdo do book (capa e governança já tratadas; tt-* são títulos de seção do original)
  const SKIP_FIELD = /^(h-|gov-|c-|a-(fis|op|az|oci|aws|gcp)$|tt-|zbx-)/;

  const isSession = (o) => !!(o && typeof o === 'object' && o.fields && typeof o.fields === 'object' && (o.tables || o.sources || o.zbx) && !o.groups && Number(o.v || 0) >= 1);

  /** Converte a sessão em itens da revisão + relatório. fileName só aparece nos rótulos. */
  function convert(S, fileName = 'sessão') {
    const F = S.fields || {};
    const gv = (id) => txt(F[id]);
    const items = []; const missing = []; const errors = []; const notes = [];
    const enabled = new Set(['azure', 'oci', 'aws', 'gcp', 'vmware', 'onprem'].filter((c) => F['c-' + c] === true).map((c) => (c === 'onprem' ? 'vmware' : c)));
    const MONTHS = BT.session.MONTHS;
    const mes = /^\d{1,2}$/.test(gv('h-mes-m')) ? gv('h-mes-m').padStart(2, '0') : '';
    const ano = /^\d{4}$/.test(gv('h-mes-y')) ? gv('h-mes-y') : '';
    const mesNome = mes ? MONTHS[Number(mes) - 1] : '';
    const base = (o) => Object.assign({ id: BT.uid('zi'), include: true, dest: '', newTitle: '', how: 'new', note: '', tokens: [], legacy: true }, o);
    const cloudOf = (p) => (PROV.includes(p) ? p : '');
    // providers que aparecem no arquivo (marcados, com inventário, com rede, storage, baseline…)
    const seen = new Set(enabled);

    // ── Capa e governança ──
    const gov = { codigo: gv('gov-codigo'), area: gv('gov-area'), tipo: gv('gov-tipo'), status: gv('gov-status'), vigencia: gv('gov-vigencia'), classificacao: gv('gov-class'), versao: gv('gov-versao'), paginas: gv('gov-paginas') };
    const ambientes = [...enabled].map((c) => LABEL[c] || c.toUpperCase()).join(', ');
    // governança: só os campos preenchidos (vazio no arquivo não apaga o que o book já tem)
    const govFilled = Object.fromEntries(Object.entries(gov).filter(([, v]) => v));
    const mf = { cliente: gv('h-nome'), mes, ano, responsavel: gv('h-resp'), time: gv('h-team'), ambientes, governanca: Object.keys(govFilled).length ? govFilled : undefined };
    items.push(base({ kind: 'manifest', path: 'Capa: cliente, mês, responsável, time e governança', manifest: mf }));
    if (!mf.cliente) missing.push('Capa: nome do cliente (campo vazio no arquivo).');
    if (!mes || !ano) missing.push('Capa: mês/ano de referência (vazio ou inválido no arquivo).');
    if (!mf.responsavel) missing.push('Capa: responsável.');
    missing.push('Capa: área técnica — o book original não guarda; confira na tela (padrão InfraCloud).');
    const govEmpty = [['codigo', 'código'], ['tipo', 'tipo'], ['status', 'status'], ['vigencia', 'vigência'], ['classificacao', 'classificação'], ['versao', 'versão'], ['paginas', 'nº de páginas']].filter(([k]) => !gov[k]).map(([, l]) => l);
    if (govEmpty.length) missing.push(`Governança: ${govEmpty.join(', ')}.`);
    missing.push('Logo do cliente na capa — o book original não guarda o logo na sessão.');

    // ── Inventário de servidores (sources) ──
    const srcs = (S.sources || []).filter((s) => s && Array.isArray(s.rows));
    const byProv = {};
    srcs.forEach((s) => { const p = cloudOf(s.provider && (s.provider.key || s.provider)) || cloudOf(s.cloud) || 'generic'; (byProv[p] = byProv[p] || []).push(s); });
    const srvMapper = BT.importer.mappers.servers;
    Object.entries(byProv).forEach(([p, list]) => {
      seen.add(p);
      // fonte do mês do book: rótulo com o nome do mês (ex.: "OCI - Setembro 2026"); sem pista, a primeira
      const hit = mesNome ? list.find((s) => norm(s.label).includes(norm(mesNome)) && (!ano || String(s.label).includes(ano))) || list.find((s) => norm(s.label).includes(norm(mesNome))) : null;
      const main = hit || list[0];
      list.forEach((s) => {
        const pre = s.rows.map((r) => {
          const lc = srvMapper.lifecycle(r.os || '');
          return { hostname: txt(r.hostname), ip: txt(r.ip), os: txt(r.os), location: txt(r.location), role: txt(r.role), status: txt(r.status) || 'Ativo', specs: txt(r.specs), env: txt(r.env), group: txt(r.group), eol: lc.eol, eos: lc.eos, suporte: srvMapper.supportOf(lc.eos) };
        }).filter((r) => r.hostname);
        const it = base({ kind: 'data', provider: p, path: `Servidores · ${s.label || LABEL[p] || p} (${pre.length})`, entry: { name: 'Servidores', path: '' }, destTitle: 'Servidores', newTitleHint: 'Servidores', forceMapper: 'servers', preItems: pre,
          parsed: { name: s.label || 'Servidores', sheets: [{ name: s.label || 'Servidores', fields: [], rows: [], aoa: [] }] } });
        if (s !== main) { it.include = false; it.note = `outro mês (o book é de ${mesNome || '—'}/${ano || '—'}) — marque se quiser usar esta fonte`; }
        if (s.loaded === false) { it.include = false; it.note = 'fonte não estava carregada no original'; }
        if (!pre.length) errors.push(`Servidores ${s.label || p}: a fonte não tem linhas com hostname.`);
        items.push(it);
      });
      if (list.length > 1) notes.push(`Servidores ${LABEL[p] || p}: o arquivo tem ${list.length} inventários (${list.map((s) => s.label).join(', ')}). Entrou o de ${main.label}; os outros ficam desmarcados (o original somava todos).`);
    });

    // ── Storage por cloud (storSources) ──
    (S.storSources || []).forEach((s) => {
      const p = cloudOf(s.provider) || 'generic'; seen.add(p);
      const pre = (s.rows || []).map((r) => ({ name: txt(r.name), type: txt(r.type), capacity: txt(r.capacity), used: txt(r.used) === '—' ? '' : txt(r.used), status: txt(r.status), region: txt(r.region), group: txt(r.group) })).filter((r) => r.name);
      items.push(base({ kind: 'data', provider: p, path: `Storage · ${s.name || LABEL[p] || p} (${pre.length})`, entry: { name: 'Storage', path: '' }, destTitle: 'Storage', newTitleHint: 'Storage', forceMapper: 'storage', preItems: pre,
        parsed: { name: 'Storage', sheets: [{ name: 'Storage', fields: [], rows: [], aoa: [] }] } }));
    });

    // ── Baseline (contagem por categoria) ──
    (S.baselineData || []).forEach((b) => {
      const p = cloudOf(b.provider) || 'generic'; seen.add(p);
      const pre = (b.rows || []).map((r) => ({ ambiente: LABEL[p] || b.label || 'Ambiente', categoria: txt(r.categoria), qtd: String(parseInt(r.qtd) || 0), _known: true })).filter((r) => r.categoria);
      items.push(base({ kind: 'data', provider: p, global: true, path: `Baseline · ${b.label || LABEL[p]} (${b.total || pre.reduce((a, r) => a + Number(r.qtd), 0)} recursos)`, entry: { name: 'Baseline', path: '' }, destTitle: 'Baseline Geral', newTitleHint: 'Baseline Geral', forceMapper: 'baseline', preItems: pre,
        parsed: { name: 'Baseline', sheets: [{ name: 'Baseline', fields: [], rows: [], aoa: [] }] } }));
    });
    // sem baseline: os quantitativos manuais (VMs por cloud) viram os indicadores do Baseline Geral
    if (!(S.baselineData || []).length) {
      const kp = [['a-oci', 'OCI'], ['a-aws', 'AWS'], ['a-az', 'Azure'], ['a-gcp', 'GCP'], ['a-op', 'On-Prem'], ['a-fis', 'Físicos']].filter(([k]) => parseInt(F[k]) > 0).map(([k, l]) => ({ label: l, value: String(parseInt(F[k])) }));
      if (kp.length) items.push(base({ kind: 'blocks', global: true, path: 'Baseline Geral · servidores por ambiente (quantitativos manuais)', destTitle: 'Baseline Geral', origin: 'legacy-amb', replaceEmptyType: 'kpi', entry: { name: 'Baseline' }, blocks: [{ type: 'kpi', data: { title: 'Servidores por ambiente', items: kp } }] }));
    }

    // ── Redes (vcnData) ──
    Object.entries(S.vcnData || {}).forEach(([p0, list]) => {
      if (!Array.isArray(list) || !list.length) return;
      const p = cloudOf(p0) || 'generic'; seen.add(p);
      const pre = list.map((v) => ({
        name: txt(v.name), cidr: txt(v.cidr), group: txt(v.compartment_path || v.group), region: txt(v.region),
        subnets: [txt(v.subnets), txt(v.subnets_cidrs)].filter(Boolean).join(' · '),
        gateways: [['igw', 'Internet GW'], ['nat', 'NAT'], ['drg', 'DRG'], ['sgw', 'Service GW']].filter(([k]) => txt(v[k])).map(([, l]) => l).join(', ')
      })).filter((r) => r.name);
      items.push(base({ kind: 'data', provider: p, path: `Redes · ${LABEL[p] || p} (${pre.length})`, entry: { name: 'Networking', path: '' }, destTitle: 'Networking', newTitleHint: 'Networking', forceMapper: 'network', preItems: pre,
        parsed: { name: 'Redes', sheets: [{ name: 'Redes', fields: [], rows: [], aoa: [] }] } }));
    });

    // ── Storage físico (cards) ──
    if ((S.storageData || []).length) {
      const cols = ['Site', 'Storage', 'Host', 'IP', 'Garantia', 'Serial', 'Capacidade', 'Livre', 'Spare', 'Hw Issues', 'Observação'];
      const keys = ['site', 'storage', 'host', 'ip', 'garantia', 'serial', 'capTotal', 'livre', 'spare', 'hwIssue', 'obs'];
      items.push(tableItem(base, 'storage-cards', { dest: 'SAN / NAS', table: 'Equipamentos' }, cols, S.storageData.map((s) => keys.map((k) => txt(s[k]))), `Storage físico · ${S.storageData.length} equipamento(s)`));
    }

    // ── Planilhas (tables) ──
    Object.entries(S.tables || {}).forEach(([id, t]) => {
      const rows = (t.rows || []).map((r) => (r.vals || []).map(txt)).filter((r) => r.some(Boolean));
      let def = TABLES[id], p = '';
      const pc = id.match(/^(r-net|r-bk|r-stc)-(\w+)$/);
      if (pc && PER_CLOUD[pc[1]]) { p = cloudOf(pc[2]); def = { dest: PER_CLOUD[pc[1]][0], cols: PER_CLOUD[pc[1]][1] }; if (p) seen.add(p); }
      if (!def) { if (rows.length) errors.push(`Planilha "${id}" (${rows.length} linha(s)) não é conhecida — não foi importada.`); return; }
      const heads = (t.headers || []).map(txt);
      const width = Math.max(heads.length, ...rows.map((r) => r.length), 0);
      const cols = (heads.length >= width && heads.every(Boolean) ? heads : def.cols.slice(0, Math.max(width, 1)).concat(Array.from({ length: Math.max(0, width - def.cols.length) }, (_, i) => `Coluna ${def.cols.length + i + 1}`)));
      if (!rows.length) return; // vazia no original: entra no relatório lá embaixo (se for uma seção que costuma ter dados)
      const it = tableItem(base, id, def, cols, rows.map((r) => cols.map((_, i) => r[i] || '')), `${def.table || def.dest}${p ? ' · ' + LABEL[p] : ''} (${rows.length} linha${rows.length !== 1 ? 's' : ''})`);
      if (p) { it.provider = p; it.global = false; }
      items.push(it);
    });
    ['r-inc', 'r-vul'].forEach((id) => { if (!((S.tables || {})[id] && S.tables[id].rows.some((r) => (r.vals || []).some((v) => txt(v))))) missing.push(`${TABLES[id].dest}: nenhuma linha no arquivo — preencha se houve ${id === 'r-inc' ? 'incidentes' : 'vulnerabilidades'} no mês.`); });

    // ── Textos ──
    const usedText = new Set();
    textTargets().forEach(([ids, dest, p]) => {
      const parts = ids.map((id) => { usedText.add(id); return gv(id); }).filter(Boolean);
      if (!parts.length) return;
      const html = parts.map((x) => BT.core.textToHtml(x)).join('');
      const it = base({ kind: 'text', provider: p || undefined, path: `Texto · ${dest}${p ? ' · ' + LABEL[p] : ''}`, entry: { name: dest }, destTitle: dest, newTitleHint: dest, html, textFirst: true, preview: parts.join(' ').slice(0, 90) });
      if (p) { seen.add(p); if (!enabled.has(p)) { it.include = false; it.note = `${LABEL[p]} está desmarcado no arquivo original — confira se o texto é deste cliente antes de marcar`; } }
      items.push(it);
    });
    // observações gerais do inventário: vão para Servidores da 1ª cloud com inventário (no original eram uma só para todas)
    usedText.add('obs-servidores'); usedText.add('srv-obs');
    const srvTxt = ['obs-servidores', 'srv-obs'].map(gv).filter(Boolean);
    if (srvTxt.length) {
      const p = Object.keys(byProv)[0] || [...enabled][0] || '';
      items.push(base({ kind: 'text', provider: p || undefined, path: `Texto · Servidores${p ? ' · ' + LABEL[p] : ''}`, entry: { name: 'Servidores' }, destTitle: 'Servidores', newTitleHint: 'Servidores', html: srvTxt.map((x) => BT.core.textToHtml(x)).join(''), textFirst: true }));
    }

    // ── Imagens ──
    Object.entries(S.images || {}).forEach(([gid, list]) => {
      const tg = imageTarget(gid);
      (list || []).forEach((img, i) => {
        const label = `Imagem · ${img.cap || img.name || gid + ' ' + (i + 1)}`;
        if (!tg) { errors.push(`${label}: grupo de imagens "${gid}" não reconhecido — não foi importada.`); return; }
        if (!/^data:image\/(png|jpe?g|gif|webp|bmp|svg\+xml);base64,/i.test(String(img.src || ''))) { items.push(base({ kind: 'error', include: false, path: label, note: 'imagem sem conteúdo válido no arquivo (não é PNG/JPG/WEBP embutido)' })); errors.push(`${label}: imagem inválida no arquivo.`); return; }
        const [dest, p0] = tg; const p = cloudOf(p0);
        if (p) seen.add(p);
        items.push(base({ kind: 'image', provider: p || undefined, path: label, entry: { name: img.name || 'imagem.png' }, destTitle: dest, newTitleHint: dest, src: img.src, caption: txt(img.cap) }));
      });
    });

    // ── Segurança: o original só tinha imagem e texto; a nota do score sai do texto quando ele diz ("Security Score 93") ──
    PROV.forEach((p) => {
      const t = gv('obs-sec-' + p);
      const m = t.match(/score\D{0,20}?(\d{1,3}(?:[.,]\d+)?)\s*(%|\/\s*100|pontos)?/i);
      if (m && Number(m[1].replace(',', '.')) <= 100) {
        const src = { oci: 'OCI Cloud Guard', aws: 'AWS Security Hub', azure: 'Microsoft Defender for Cloud', gcp: 'Security Command Center' }[p] || '';
        items.push(base({ kind: 'blocks', provider: p, path: `Cloud Security Score · ${LABEL[p]}: ${m[1]} (lido do texto de Segurança)`, destTitle: 'Segurança', origin: 'score-legacy-' + p, replaceEmptyType: 'score', entry: { name: 'Security Score' },
          blocks: [{ type: 'score', data: Object.assign({ title: 'Cloud Security Score', provider: p, items: [{ label: LABEL[p], value: m[1].replace(',', '.'), source: src, detail: '' }], note: '' }, BT.blocks.scoreTables(p)) }] }));
        notes.push(`Cloud Security Score ${LABEL[p]}: a nota ${m[1]} foi lida do texto de Segurança — confira. Recomendações e alertas do score não existem no arquivo (só a imagem).`);
      } else if (seen.has(p) && p !== 'vmware' && (enabled.has(p) || (S.images || {})['ig-sec-' + p])) missing.push(`Segurança ${LABEL[p]}: nota do Cloud Security Score (o arquivo só tem ${(S.images || {})['ig-sec-' + p] ? 'a imagem' : 'texto'}). Sincronize ou preencha o bloco.`);
    });

    // ── Zabbix ──
    if (S.zbx && typeof S.zbx === 'object') {
      try {
        const z = zabbix(S.zbx);
        const charts = [];
        if (z.perDay.length) charts.push({ type: 'chart', data: { title: `Alertas por período (${z.periodLabel})`, kind: 'line', source: 'manual', labels: z.perDay.map((d) => d.label), series: [{ name: 'CPU', values: z.perDay.map((d) => d.cpu) }, { name: 'Memória', values: z.perDay.map((d) => d.mem) }, { name: 'Disco', values: z.perDay.map((d) => d.disk) }], table: {}, showValues: true, legend: true, height: 240, unit: '' } });
        const SEV = ['Não class.', 'Info', 'Warning', 'Average', 'High', 'Disaster'];
        const sevIdx = [5, 4, 3, 2, 1, 0].filter((i) => z.bySeverity[i]);
        if (sevIdx.length) charts.push({ type: 'chart', data: { title: 'Alertas por severidade', kind: 'donut', source: 'manual', labels: sevIdx.map((i) => SEV[i]), series: [{ name: 'Alertas', values: sevIdx.map((i) => z.bySeverity[i]) }], table: {}, showValues: true, legend: true, height: 220, unit: '' } });
        items.push(base({ kind: 'blocks', provider: 'zabbix', global: true, groupHint: 'opera', path: `Zabbix · relatório de capacidade (${z.periodLabel || 'período'}) + ${charts.length} gráfico(s)`, destTitle: 'Capacidade', origin: 'zabbix-capacity', entry: { name: 'Capacidade' },
          blocks: [{ type: 'monitor', data: { title: '', z, resumo: txt(S.zbx.customExec), show: {} } }, ...charts] }));
        if (!z.topCpu.length && !z.topMem.length) errors.push('Zabbix: o arquivo não tem top de CPU/memória — o relatório sai só com os indicadores.');
      } catch (e) { errors.push('Zabbix: não deu para ler os dados (' + e.message + ').'); }
      if (gv('zbx-url') || gv('zbx-token')) notes.push('Zabbix: URL e token do arquivo NÃO foram importados. Para sincronizar pelo Book Técnico, cadastre o Zabbix em 🔑 Conexões do cliente.');
    } else if (gv('zbx-group')) missing.push('Capacidade (Zabbix): o arquivo tem o grupo configurado mas não tem dados coletados — sincronize o Zabbix.');

    // ── O que o book costuma ter e o arquivo não traz ──
    [...seen].filter((p) => PROV.includes(p)).forEach((p) => {
      if (!byProv[p] && (enabled.has(p))) missing.push(`Servidores ${LABEL[p]}: nenhum inventário no arquivo.`);
      if (enabled.has(p)) missing.push(`Geral ${LABEL[p]} (Tenant): o book original não tinha essa tabela — sincronize ou preencha.`);
      const bk = Object.keys(S.tables || {}).some((k) => k === 'r-bk-' + p && S.tables[k].rows.length);
      if (enabled.has(p) && !bk) missing.push(`Backup ${LABEL[p]}: só ${gv('obs-backup-' + p) || gv('bk-n-' + p) ? 'texto' : 'nada'} no arquivo — a tabela de backup fica vazia.`);
    });
    // campos com conteúdo que não têm lugar no book
    Object.entries(F).forEach(([id, v]) => {
      if (typeof v !== 'string' || !v.trim() || usedText.has(id) || SKIP_FIELD.test(id)) return;
      errors.push(`Campo "${id}" (${v.trim().slice(0, 40)}${v.trim().length > 40 ? '…' : ''}) não tem lugar no book — não foi importado.`);
    });
    if (Object.keys(F).some((k) => /^tt-/.test(k))) notes.push('Títulos de seção do original (tt-*) não foram usados: o book mantém os títulos do template.');
    return { items, report: { missing, errors, notes }, meta: { cliente: mf.cliente, mes, ano }, fileName };
  }

  function tableItem(base, id, def, cols, rows, label) {
    const fields = cols.map((c, i) => c || `Coluna ${i + 1}`);
    return base({ kind: 'data', path: label, entry: { name: def.table || def.dest, path: '' }, destTitle: def.dest, newTitleHint: def.hint || def.dest, groupHint: def.group, tableTitle: def.table || '', global: true, forceMapper: 'raw',
      parsed: { name: id, sheets: [{ name: id, fields, rows: rows.map((r) => Object.fromEntries(fields.map((f, i) => [f, r[i] || '']))), aoa: [] }] } });
  }

  /** zbx do original → resumo do bloco "Relatório de capacidade" (mesmos números que o book original mostrava). */
  function zabbix(Z) {
    const num = (v) => (v == null || v === '' || isNaN(Number(v)) ? null : Number(v));
    const cur = (list) => { const m = {}; (list || []).forEach((x) => { m[x.host] = num(x.val); }); return m; };
    const cpuNow = cur(Z.currentCpuItems), memNow = cur(Z.currentMemItems);
    const bar = (rows, now) => (rows || []).map((r) => ({ host: r.host, avg: num(r.avg), cur: num(r.curVal) ?? now[r.host] ?? null, count: r.count || 0 }));
    const fsOf = (t) => { const m = String(t || '').match(/^\s*([A-Za-z]:|\/[^\s:]*)/); return m ? m[1] : String(t || ''); };
    const snap = (Z.currentDiskItems || []).map((d) => ({ host: d.host, fs: d.fs, val: num(d.val), trig: d.triggerId }));
    const ids = new Set(snap.map((d) => d.trig).filter(Boolean));
    const active = (Z.diskCritical || []).filter((d) => !d.resolved && !(d.trigId && ids.has(d.trigId))).map((d) => ({ host: d.name, fs: fsOf(d.trigger), val: null }));
    const diskIssues = snap.map(({ host, fs, val }) => ({ host, fs, val })).sort((a, b) => b.val - a.val).concat(active).slice(0, 25); // medidos primeiro (maior uso), depois os alertas ativos
    const topCpu = bar(Z.topCpu, cpuNow), topMem = bar(Z.topMem, memNow);
    const z = {
      group: Z.group || '', periodLabel: Z.periodLabel || '', from: Z.dateFrom, to: Z.dateTo, days: Z.days,
      totalHosts: Z.totalHosts ?? (Z.availability && Z.availability.totalHosts) ?? null,
      totalAlerts: Z.totalAlertsRelevant ?? Z.totalAlerts ?? null,
      bySeverity: Z.bySeverityRelevant || Z.bySeverity || {},
      cpuHigh: (Z.currentCpuItems || []).filter((x) => num(x.val) >= 80).length,
      diskIssues, top5: (Z.top5MemOverview || []).map((t) => ({ host: t.host, cpuAvg: num(t.cpuAvg), memAvg: num(t.memAvg), diskVal: num(t.diskVal), diskBreakdown: t.diskBreakdown || [], alerts: t.alerts || {} })),
      topCpu, topMem,
      perDay: (Z.timeBuckets || []).map((b) => ({ label: b.label, cpu: b.cpu || 0, mem: b.mem || 0, disk: b.disk || 0 })),
      fetchedAt: Z.fetchedAt || ''
    };
    // resumo executivo como o original escrevia (memória → CPU → disco)
    let s = '';
    const memC = topMem.filter((r) => (r.avg ?? 0) >= 80), memW = topMem.filter((r) => (r.avg ?? 0) >= 60);
    if (memC.length) s += `Memória: ${memC.length} host(s) com média acima de 80% — ${memC.slice(0, 3).map((r) => `${r.host} (${r.avg.toFixed(1)}%)`).join(', ')}. `;
    else if (memW.length) s += `Memória: ${memW.length} host(s) em zona de atenção (média ≥60%) — ${memW.slice(0, 3).map((r) => `${r.host} (${r.avg.toFixed(1)}%)`).join(', ')}. `;
    const cpuC = topCpu.filter((r) => (r.avg ?? 0) >= 80), cpuW = topCpu.filter((r) => (r.avg ?? 0) >= 60 && (r.avg ?? 0) < 80);
    if (cpuC.length) s += `CPU: ${cpuC.length} host(s) com média acima de 80% — ${cpuC.slice(0, 3).map((r) => `${r.host} (${r.avg.toFixed(1)}%)`).join(', ')}. `;
    else if (cpuW.length) s += `CPU: ${cpuW.length} host(s) em zona de atenção (60–80%): ${cpuW.slice(0, 3).map((r) => r.host).join(', ')}. `;
    else s += 'CPU: média do período dentro dos limites normais. ';
    if (diskIssues.length) s += `Disco: ${diskIssues.length} filesystem(s)/alerta(s) ativo(s) — ${diskIssues.slice(0, 3).map((d) => (d.val != null ? `${d.host} ${d.fs} (${d.val.toFixed(1)}%)` : `${d.host}: ${d.fs}`)).join(', ')}. Limpeza ou expansão recomendada.`;
    else s += 'Disco: nenhum alerta de filesystem no período.';
    z.summary = s.trim();
    return z;
  }

  /** Quadro do relatório que aparece no topo da revisão. */
  function reportBox(rep) {
    const list = (icon, title, arr, cls) => (arr.length ? h('details', { class: 'lg-rep ' + cls, open: cls !== 'notes' }, [h('summary', {}, `${icon} ${title} (${arr.length})`), h('ul', {}, arr.map((x) => h('li', {}, x)))]) : null);
    return h('div', { class: 'lg-reps' }, [
      h('div', { class: 'wz-hint', style: { margin: '0 0 6px' } }, 'Sessão do book original (GERAR-BOOK). Confira o que falta antes de aplicar — tudo pode ser preenchido depois no editor.'),
      list('⚠️', 'Faltando preencher', rep.missing, 'missing'),
      list('❌', 'Com erro / não importado', rep.errors, 'errors'),
      list('ℹ️', 'Ajustes feitos na conversão', rep.notes, 'notes'),
      !rep.missing.length && !rep.errors.length ? h('div', { class: 'wz-hint' }, '✓ Nada faltando no arquivo.') : null
    ]);
  }

  /** Abre a revisão. ctx (opcional) = criar book novo { meta, base, template }; sem ctx aplica no book aberto. */
  async function open(file, ctx = null, parsed = null, o = {}) {
    let S = parsed;
    const loading = BT.ui.modal.open({ title: '📄 Lendo sessão do book original…', body: h('div', { class: 'muted' }, `Lendo ${file.name}…`), dismissable: false });
    let conv;
    try {
      if (!S) S = JSON.parse(await BT.core.utils.readAsText(file));
      if (!isSession(S)) throw new Error('Este .json não é uma sessão do book original.');
      conv = convert(S, file.name);
    } catch (e) { loading.close(); return BT.ui.toast(e.message || 'Arquivo inválido', { type: 'err', ms: 7000 }); }
    loading.close();
    if (!ctx && (o.newBook || !BT.store.state)) {
      // Abrir projeto, ou nenhum book aberto: cria um novo com cliente/mês/ano do arquivo
      let tpl = 'infracloud';
      try { tpl = (await BT.api.getSettings()).defaults.template || tpl; } catch (e) {}
      const now = new Date();
      // o.cliente: importado na tela de um cliente (o book entra nele, mesmo que o arquivo diga outro nome)
      ctx = { meta: { cliente: o.cliente || conv.meta.cliente, ano: conv.meta.ano || String(now.getFullYear()), mes: conv.meta.mes || String(now.getMonth() + 1).padStart(2, '0'), area: 'InfraCloud' }, base: await BT.data.templates.build(tpl), template: tpl };
    }
    // no book já aberto, cliente/mês/ano continuam os dele (o arquivo só completa responsável, time e governança)
    if (!ctx) { const mi = conv.items.find((i) => i.kind === 'manifest'); if (mi) ['cliente', 'mes', 'ano'].forEach((k) => delete mi.manifest[k]); }
    const T = ctx ? BT.store.migrate(ctx.base || BT.data.defaultTemplate()) : BT.store.state;
    return BT.importer.zip.review(conv.items, ctx, T, `📄 Importar sessão do book original — ${file.name}`, { intro: () => reportBox(conv.report) });
  }

  /** Lê o arquivo e diz se é sessão do original (para o import de .json escolher o caminho). */
  async function sniff(file) {
    if (!/\.json$/i.test(file.name)) return null;
    try { const S = JSON.parse(await BT.core.utils.readAsText(file)); return isSession(S) ? S : null; } catch (e) { return null; }
  }

  BT.importer.legacy = { isSession, convert, open, sniff, _zabbix: zabbix };
})(window.BT);
