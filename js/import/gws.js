/* ═══ Google Workspace → menu "Google Workspace" do book ═══
 * Planilhas da sincronização (server/cloud/gws.js), no mesmo formato do Microsoft 365 (js/import/m365.js).
 * Seções: Geral, Licenças, Drive, Gmail, Segurança e Saúde dos serviços; as recomendações vão para Operações › Melhorias.
 */
(function (BT) {
  const txt = (v) => String(v ?? '').trim();
  const num = (v) => { let s = txt(v); if (!s) return 0; if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.'); const n = parseFloat(s); return isFinite(n) ? n : 0; };
  const size = (n) => (n >= 1024 ? (n / 1024).toFixed(2).replace('.', ',') + ' TB' : (Math.round(n * 10) / 10).toString().replace('.', ',') + ' GB');
  const sum = (rows, k) => rows.reduce((s, r) => s + num(r[k]), 0);
  const top = (rows, k, label, n = 8) => { const l = rows.map((r) => [label(r), num(r[k])]).filter((x) => x[1] > 0).sort((a, b) => b[1] - a[1]); const rest = l.slice(n).reduce((s, x) => s + x[1], 0); return rest > 0 ? l.slice(0, n).concat([['Outros', rest]]) : l.slice(0, n); };
  const sheet = (kind, name, rows) => ({ kind, name, fields: [...new Set(rows.flatMap((r) => Object.keys(r)))], rows });

  /** Recomendações a partir das planilhas da API. */
  function findings(results) {
    const get = (k) => (results.find((s) => s.kind === k) || { rows: [] }).rows;
    const out = []; const add = (p, a, f, r) => out.push({ 'Prioridade': p, 'Área': a, 'Achado': f, 'Recomendação': r });
    get('gws_domains').forEach((d) => {
      const n = d['Domínio'];
      if (d.SPF === 'Não') add('Alta', 'Autenticação de e-mail', `SPF ausente em ${n}`, 'Publicar um registro SPF com include:_spf.google.com e os outros serviços de envio autorizados.');
      if (d.DMARC === 'Não') add('Alta', 'Autenticação de e-mail', `DMARC ausente em ${n}`, 'Publicar DMARC em monitoramento e evoluir para quarentena e rejeição.');
      else if (/^none$/i.test(d['Política DMARC'])) add('Média', 'Autenticação de e-mail', `DMARC só em monitoramento em ${n}`, 'Depois de validar os envios legítimos, passar para p=quarantine e p=reject.');
      if (d['DKIM (google._domainkey)'] === 'Não') add('Média', 'Autenticação de e-mail', `DKIM do Google não publicado em ${n}`, 'Gerar a chave em Admin Console › Apps › Gmail › Autenticar e-mail, publicar o TXT google._domainkey e iniciar a autenticação.');
    });
    const sv = get('gws_2sv').length; if (sv) add('Alta', 'Identidade', `${sv} conta${sv > 1 ? 's' : ''} ativa${sv > 1 ? 's' : ''} sem verificação em duas etapas`, 'Inscrever essas contas na verificação em duas etapas e torná-la obrigatória (Segurança › Verificação em duas etapas).');
    const sa = get('gws_admins').filter((r) => /^super/i.test(r['Função'])).length; if (sa > 4) add('Média', 'Identidade', `${sa} super administradores`, 'Manter de 2 a 4 super administradores e usar funções de administrador delegado para o dia a dia.');
    const hi = get('gws_alerts').filter((r) => r.Severidade === 'Alta' && r.Status !== 'Encerrado').length; if (hi) add('Alta', 'Alertas', `${hi} alerta${hi > 1 ? 's' : ''} de severidade alta em aberto no Alert Center`, 'Investigar e encerrar os alertas no Admin Console › Segurança › Central de alertas.');
    get('gws_licenses').forEach((l) => { const t = num(l.Compradas), a = num(l['Atribuídas']); if (t > 0 && t - a >= 5 && a / t < 0.8) add('Baixa', 'Licenças', `${t - a} de ${t} licenças ${l['Licença']} livres`, 'Revisar a quantidade contratada na próxima renovação.'); });
    const ord = { 'Alta': 0, 'Média': 1, 'Baixa': 2 };
    return out.sort((a, b) => ord[a.Prioridade] - ord[b.Prioridade]);
  }

  // ── planilhas → itens da revisão ──
  async function items(results, c = {}) {
    const { label = 'Google Workspace', account = '', primary = true, k = 'gws', key = {} } = c;
    const out = [];
    const base = { api: true, provider: 'gws', account, primary, include: true, dest: '', newTitle: '', how: 'new', note: '' };
    const get = (kind) => results.find((s) => s.kind === kind && s.rows.length);
    const data = (sh, dest, title, extra = {}) => { if (sh) out.push(Object.assign({}, base, { id: BT.uid('zi'), kind: 'data', path: `${label} · ${title} (${sh.rows.length})`, tokens: [], entry: { name: title, path: '' }, destTitle: dest[0], newTitleHint: dest[1] || dest[0], forceMapper: 'raw', tableTitle: title,
      parsed: { name: title, sheets: [{ name: title, fields: sh.fields, rows: sh.rows, aoa: [] }] } }, extra)); };
    // a fonte respondeu e não há nenhum item este mês: a planilha do mês anterior não pode continuar com os itens antigos
    const gone = (kind, dest, title, extra = {}) => { if (kind === true || results.some((s) => s.kind === kind && !s.rows.length)) out.push(Object.assign({}, base, { id: BT.uid('zi'), kind: 'clear', path: `${label} · ${title} (nenhum item este mês)`, entry: { name: title }, destTitle: dest[0], newTitleHint: dest[1] || dest[0], tableTitle: title }, extra)); };
    const blocks = (id, dest, title, list) => { if (list.length) out.push(Object.assign({}, base, { id: BT.uid('zi'), kind: 'blocks', path: `${label} · ${title}`, entry: { name: title }, destTitle: dest[0], newTitleHint: dest[1] || dest[0], origin: `gws-${id}-${k}`, blocks: list })); };
    const kpi = (title, list) => ({ type: 'kpi', data: { title, items: list.map(([l, v]) => ({ label: l, value: String(v) })) } });
    const chart = (title, kind, list, unit = '', name = 'Quantidade') => ({ type: 'chart', data: { title, kind, source: 'manual', labels: list.map((x) => x[0]), series: [{ name, values: list.map((x) => Math.round(x[1] * 100) / 100) }], table: {}, showValues: true, legend: kind === 'pie' || kind === 'donut', height: 240, unit } });
    const GERAL = ['Geral'], LIC = ['Licenças'], DRV = ['Drive'], GML = ['Gmail'], SEC = ['Segurança'], HEA = ['Saúde', 'Saúde dos serviços'];

    data(get('tenant'), GERAL, 'Workspace', { first: true });
    const lic = get('gws_licenses');
    if (lic) {
      data(lic, LIC, 'Licenças Google Workspace');
      const t = top(lic.rows, 'Atribuídas', (r) => r['Licença'], 10);
      blocks('lic', LIC, 'Licenças atribuídas (gráfico)', t.length ? [chart('Licenças atribuídas', 'column', t)] : []);
    }
    const dr = get('gws_drive');
    if (dr) {
      blocks('drv', DRV, 'Uso do Drive (indicadores)', [kpi('Uso do Google Drive', [['Contas com Drive', dr.rows.length], ['Uso total', size(sum(dr.rows, 'Uso (GB)'))]]),
        ...(sum(dr.rows, 'Uso (GB)') ? [chart('Maiores usos do Drive', 'bar', top(dr.rows, 'Uso (GB)', (r) => r['Usuário'] || r.Conta, 10).filter((x) => x[0] !== 'Outros'), ' GB', 'GB')] : [])]);
      data(dr, DRV, 'Uso do Google Drive');
    }
    const gm = get('gws_gmail');
    if (gm) {
      const lim = key.ano && key.mes ? new Date(Number(key.ano), Number(key.mes) - 1, 1) : new Date();
      const cut = new Date(lim.getFullYear() - 1, lim.getMonth(), 1).toISOString().slice(0, 10);
      const idle = gm.rows.filter((r) => !r['Última atividade'] || r['Última atividade'] < cut).length;
      blocks('gml', GML, 'Uso do Gmail (indicadores)', [kpi('Uso do Gmail', [['Caixas', gm.rows.length], ['Uso total', size(sum(gm.rows, 'Uso (GB)'))], ['Sem atividade há 1 ano ou mais', idle]]),
        ...(sum(gm.rows, 'Uso (GB)') ? [chart('Maiores caixas do Gmail', 'bar', top(gm.rows, 'Uso (GB)', (r) => r.Nome || r['E-mail'], 10).filter((x) => x[0] !== 'Outros'), ' GB', 'GB')] : [])]);
      data(gm, GML, 'Caixas do Gmail');
    }
    const sv = results.find((s) => s.kind === 'gws_2sv'), ad = results.find((s) => s.kind === 'gws_admins'), al = results.find((s) => s.kind === 'gws_alerts');
    if (sv || ad || al) {
      const sev = {}; ((al && al.rows) || []).forEach((r) => { sev[r.Severidade || '—'] = (sev[r.Severidade || '—'] || 0) + 1; });
      blocks('sec', SEC, 'Segurança (indicadores)', [kpi('Segurança do Workspace', [...(sv ? [['Contas sem 2SV', sv.rows.length]] : []), ...(ad ? [['Super administradores', ad.rows.filter((r) => /^super/i.test(r['Função'])).length]] : []), ...(al ? [['Alertas no mês', al.rows.length]] : [])]),
        ...(Object.keys(sev).length ? [chart('Alertas por severidade', 'donut', Object.entries(sev).sort((a, b) => b[1] - a[1]))] : [])]);
    }
    data(get('gws_2sv'), SEC, 'Contas sem verificação em duas etapas'); gone('gws_2sv', SEC, 'Contas sem verificação em duas etapas');
    data(get('gws_admins'), SEC, 'Administradores do Workspace'); gone('gws_admins', SEC, 'Administradores do Workspace');
    data(get('gws_alerts'), SEC, 'Alertas de segurança (Alert Center)', { badges: ['Severidade', 'Status'] }); gone('gws_alerts', SEC, 'Alertas de segurança (Alert Center)');
    data(get('gws_domains'), SEC, 'Autenticação de e-mail por domínio');
    const he = get('gws_health');
    if (he) {
      const cnt = {}; he.rows.forEach((r) => { cnt[r['Serviço']] = (cnt[r['Serviço']] || 0) + 1; });
      data(he, HEA, 'Incidentes do Workspace no mês', { badges: ['Tipo', 'Resolvido'] });
      blocks('hea', HEA, 'Incidentes por serviço (gráfico)', [chart('Incidentes por serviço', 'donut', Object.entries(cnt).sort((a, b) => b[1] - a[1]))]);
    }
    gone('gws_health', HEA, 'Incidentes do Workspace no mês', { dropOrigin: `gws-hea-${k}` });
    const f = findings(results);
    const impTitle = 'Melhorias de segurança — Google Workspace' + (account ? ' · ' + account : '');
    if (f.length) data(sheet('gws_findings', 'Melhorias', f), ['Melhorias'], impTitle, { global: true, groupHint: 'opera', badges: ['Prioridade'] });
    else if (['gws_2sv', 'gws_domains', 'gws_admins'].every((x) => results.some((s) => s.kind === x))) gone(true, ['Melhorias'], impTitle, { global: true, groupHint: 'opera' });
    return out;
  }

  BT.importer = BT.importer || {};
  BT.importer.gws = { findings, items };
})(window.BT);
