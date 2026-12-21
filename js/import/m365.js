/* ═══ Microsoft 365 → menu "Microsoft 365" do book ═══
 * Duas origens com as MESMAS planilhas (server/cloud/m365.js):
 *  - sincronização (conexão Microsoft 365, Graph);
 *  - planilha .xlsx do script de assessment (abas Summary, Licenses, Mailboxes, SharePoint, OneDrive, MFA, SecureScore…).
 * Seções: Geral, Licenças, Uso SharePoint & OneDrive, Exchange, Segurança e Saúde dos serviços;
 * as recomendações vão para Operações › Melhorias.
 */
(function (BT) {
  const txt = (v) => String(v ?? '').trim();
  /** "2389.83", "2,389.83", "65,56" → número */
  const num = (v) => { let s = txt(v); if (!s) return 0; if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, ''); else if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.'); const n = parseFloat(s); return isFinite(n) ? n : 0; };
  const gb = (v) => (txt(v) === '' ? '' : num(v).toFixed(2).replace('.', ','));
  const yes = (v) => /^(true|sim|yes|1|verdadeiro)$/i.test(txt(v));
  /** datas do Excel ("11/30/26", "2026-11-30 10:00") → AAAA-MM-DD */
  const day = (v) => { const s = txt(v); let m = s.match(/^\d{4}-\d{2}-\d{2}/); if (m) return m[0]; m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/); if (!m) return s; const [mm, dd] = Number(m[1]) > 12 ? [m[2], m[1]] : [m[1], m[2]]; return `${m[3].length === 2 ? '20' + m[3] : m[3]}-${mm.padStart(2, '0')}-${dd.padStart(2, '0')}`; };
  const size = (n) => (n >= 1024 ? (n / 1024).toFixed(2).replace('.', ',') + ' TB' : (Math.round(n * 10) / 10).toString().replace('.', ',') + ' GB');
  const sum = (rows, k) => rows.reduce((s, r) => s + num(r[k]), 0);
  const top = (rows, k, label, n = 8) => { const l = rows.map((r) => [label(r), num(r[k])]).filter((x) => x[1] > 0).sort((a, b) => b[1] - a[1]); const rest = l.slice(n).reduce((s, x) => s + x[1], 0); return rest > 0 ? l.slice(0, n).concat([['Outros', rest]]) : l.slice(0, n); };
  const sheet = (kind, name, rows) => ({ kind, name, fields: [...new Set(rows.flatMap((r) => Object.keys(r)))], rows });
  const SEV = { critical: 'Crítica', high: 'Alta', medium: 'Média', low: 'Baixa', informational: 'Informativa' };

  // ── planilha do assessment ──
  const names = (f) => new Set((f && f.sheets || []).map((s) => s.name));
  const isAssessment = (f) => { const n = names(f); return n.has('CollectionInfo') && ['Licenses', 'Mailboxes', 'SharePoint', 'OneDrive', 'SecureScore', 'MFA', 'Users'].filter((x) => n.has(x)).length >= 2; };
  function fromAssessment(f) {
    const S = (n) => (f.sheets.find((s) => s.name === n) || { rows: [] }).rows;
    const has = (n) => names(f).has(n);
    const out = [];
    const users = S('Users');
    const info = Object.fromEntries(S('CollectionInfo').map((r) => [r.Key, r.Value]));
    const doms = S('Domains');
    const u = (fn) => String(users.filter(fn).length);
    out.push(sheet('tenant', 'Tenant Microsoft 365', [Object.assign({ 'Tenant': info.TenantName || '', 'Tenant ID': info.TenantId || '', 'Domínio padrão': info.DefaultDomain || (doms.find((d) => yes(d.IsDefault)) || {}).DomainName || '' },
      doms.length ? { 'Domínios': String(doms.filter((d) => yes(d.IsVerified)).length) } : {},
      users.length ? { 'Usuários': String(users.length), 'Ativos': u((x) => yes(x.AccountEnabled)), 'Bloqueados': u((x) => !yes(x.AccountEnabled)), 'Licenciados': u((x) => yes(x.Licensed)), 'Convidados': u((x) => /guest/i.test(x.UserType)) } : {})]));
    if (has('Licenses')) out.push(sheet('m365_licenses', 'Licenças Microsoft 365', S('Licenses').map((r) => ({ 'Licença': r.SkuPartNumber, 'Compradas': String(num(r.EnabledUnits)), 'Atribuídas': String(num(r.ConsumedUnits)), 'Livres': String(num(r.EnabledUnits) - num(r.ConsumedUnits)) }))));
    const by = (a, b) => num(b['Uso (GB)']) - num(a['Uso (GB)']);
    if (has('SharePoint')) out.push(sheet('m365_sharepoint', 'Sites SharePoint', S('SharePoint').map((r) => ({ 'Site': r.SiteName, 'URL': r.SiteUrl, 'Responsável': r.Owner, 'Uso (GB)': gb(r.StorageUsedGB), 'Última atividade': day(r.LastContentModifiedDate) })).sort(by)));
    if (has('OneDrive')) out.push(sheet('m365_onedrive', 'Contas OneDrive', S('OneDrive').map((r) => ({ 'Usuário': r.OwnerDisplayName, 'Conta': r.OwnerPrincipalName, 'Uso (GB)': gb(r.StorageUsedGB), 'Última atividade': day(r.LastContentModifiedDate) })).sort(by)));
    if (has('Mailboxes')) out.push(sheet('m365_mailboxes', 'Caixas de e-mail', S('Mailboxes').filter((r) => !yes(r.IsDeleted)).map((r) => ({ 'Nome': r.DisplayName, 'E-mail': r.PrimarySmtpAddress || r.UserPrincipalName, 'Uso (GB)': gb(r.TotalItemSizeGB), 'Itens': r.ItemCount, 'Última atividade': day(r.LastLogonTime), 'Criada em': day(r.CreatedDate) })).sort(by)));
    const rules = S('ExchangePolicies').filter((r) => /transport rule/i.test(r.PolicyType));
    if (has('ExchangePolicies')) out.push(sheet('m365_rules', 'Regras do Exchange', rules.map((r) => ({ 'Regra': r.Name, 'Estado': /^enabled$|^true$/i.test(txt(r.Enabled)) ? 'Ativa' : 'Desativada', 'O que faz': txt(r.Settings).replace(/^.*?Description=/s, '').replace(/\s+/g, ' ').slice(0, 400) }))));
    const ss = S('SecureScore')[0];
    if (ss) {
      out.push(sheet('score', 'Microsoft Secure Score', [{ 'Fonte': 'Microsoft Secure Score', 'Pontuação': String(Math.round(num(ss.ScorePercent) * 10) / 10), 'Máximo': '100', 'Classificação': `${String(num(ss.CurrentScore)).replace('.', ',')} de ${String(num(ss.MaxScore)).replace('.', ',')} pontos` }]));
      const recs = S('SecureScoreControls').filter((r) => !txt(r.MaxScore) ? num(r.CurrentScore) === 0 : num(r.CurrentScore) < num(r.MaxScore));
      if (recs.length) out.push(sheet('score_recs', 'Ações recomendadas (Secure Score)', recs.map((r) => ({ 'Recomendação': r.Title || r.ControlName, 'Categoria': r.Category, 'Pontos atuais': r.CurrentScore, 'Pontos possíveis': r.MaxScore }))));
    }
    if (has('AdminRoles')) out.push(sheet('m365_admins', 'Administradores globais', S('AdminRoles').filter((r) => txt(r.UserPrincipalName) && /^(global administrator|company administrator|global reader|privileged role administrator)$/i.test(txt(r.RoleName))).map((r) => ({ 'Função': r.RoleName, 'Nome': r.MemberDisplayName, 'Usuário': r.UserPrincipalName })).sort((a, b) => a['Função'].localeCompare(b['Função']))));
    if (has('MFA')) {
      // só contas ativas (e quem não deu erro na coleta)
      const on = new Map(users.map((x) => [txt(x.UserPrincipalName).toLowerCase(), x]));
      out.push(sheet('m365_mfa', 'Contas sem MFA', S('MFA').filter((r) => { const x = on.get(txt(r.UserPrincipalName).toLowerCase()); return !yes(r.IsMfaRegistered) && txt(r.IsMfaRegistered) !== '' && (!x || (yes(x.AccountEnabled) && !/guest/i.test(x.UserType))); })
        .map((r) => ({ 'Nome': r.UserDisplayName, 'Usuário': r.UserPrincipalName, 'Licenciado': on.has(txt(r.UserPrincipalName).toLowerCase()) ? (yes(on.get(txt(r.UserPrincipalName).toLowerCase()).Licensed) ? 'Sim' : 'Não') : '', 'Métodos': txt(r.MethodsRegistered).replace(/\bPassword\b/g, 'Senha').replace(/\bPhone\b/g, 'Telefone') }))));
    }
    if (has('DomainAuth')) out.push(sheet('m365_domains', 'Autenticação de e-mail por domínio', S('DomainAuth').map((r) => ({ 'Domínio': r.Domain, 'SPF': yes(r.SPFPresent) ? 'Sim' : 'Não', 'DMARC': yes(r.DMARCPresent) ? 'Sim' : 'Não', 'Política DMARC': r.DMARCPolicy, 'DKIM': yes(r.DKIMEnabled) ? 'Sim' : 'Não' }))));
    if (has('Findings')) {
      const AREA = { 'Email Authentication': 'Autenticação de e-mail', Identity: 'Identidade', Licensing: 'Licenças', 'Secure Score': 'Secure Score' };
      out.push(sheet('m365_findings', 'Melhorias', S('Findings').map((r) => ({ 'Prioridade': SEV[txt(r.Severity).toLowerCase()] || r.Severity, 'Área': AREA[txt(r.Area)] || r.Area, 'Achado': r.Finding, 'Recomendação': r.Recommendation }))));
    }
    return out;
  }

  /** Recomendações a partir das planilhas da API (a planilha do assessment já traz as dela). */
  function findings(results) {
    const get = (k) => (results.find((s) => s.kind === k) || { rows: [] }).rows;
    const out = []; const add = (p, a, f, r) => out.push({ 'Prioridade': p, 'Área': a, 'Achado': f, 'Recomendação': r });
    get('m365_domains').forEach((d) => {
      const n = d['Domínio'];
      if (d.SPF === 'Não') add('Alta', 'Autenticação de e-mail', `SPF ausente em ${n}`, 'Publicar um único registro SPF com os serviços de envio autorizados.');
      if (d.DMARC === 'Não') add('Alta', 'Autenticação de e-mail', `DMARC ausente em ${n}`, 'Publicar DMARC em monitoramento e evoluir para quarentena e rejeição.');
      else if (/^none$/i.test(d['Política DMARC'])) add('Média', 'Autenticação de e-mail', `DMARC só em monitoramento em ${n}`, 'Depois de validar os envios legítimos, passar para p=quarantine e p=reject.');
      if (d['DKIM (registros)'] === 'Não') add('Média', 'Autenticação de e-mail', `Registros de DKIM ausentes em ${n}`, 'Publicar os CNAMEs dos seletores e habilitar o DKIM no Exchange Online.');
    });
    const sc = get('score')[0]; if (sc && num(sc['Pontuação']) < 50) add('Alta', 'Secure Score', `Microsoft Secure Score em ${String(sc['Pontuação']).replace('.', ',')}%`, 'Priorizar os controles de maior impacto e menor custo.');
    const mfa = get('m365_mfa').length; if (mfa) add('Alta', 'Identidade', `${mfa} conta${mfa > 1 ? 's' : ''} ativa${mfa > 1 ? 's' : ''} sem MFA`, 'Registrar o MFA dessas contas; sem licença P1, avaliar os Padrões de Segurança (Security Defaults).');
    const ga = get('m365_admins').filter((r) => /^(global|company) administrator$/i.test(r['Função'])).length; if (ga > 5) add('Média', 'Identidade', `${ga} administradores globais`, 'Reduzir para até 5 e usar funções com menos privilégio.');
    const ina = get('entra_inactive').length; if (ina) add('Média', 'Identidade', `${ina} conta${ina > 1 ? 's' : ''} ativa${ina > 1 ? 's' : ''} sem login recente`, 'Confirmar com as áreas e bloquear ou remover as contas sem uso (e liberar as licenças).');
    const rk = get('entra_risky').length; if (rk) add('Alta', 'Identidade', `${rk} usuário${rk > 1 ? 's' : ''} em risco no Identity Protection`, 'Investigar os eventos de risco, redefinir a senha e exigir MFA dessas contas.');
    get('m365_licenses').forEach((l) => { const t = num(l.Compradas), a = num(l['Atribuídas']); if (t > 0 && t < 10000 && !/STORAGE/i.test(l['Licença']) && t - a >= 5 && a / t < 0.8) add('Baixa', 'Licenças', `${t - a} de ${t} licenças ${l['Licença']} livres`, 'Validar as licenças sem uso antes da renovação.'); });
    const ord = { 'Alta': 0, 'Média': 1, 'Baixa': 2 };
    return out.sort((a, b) => ord[a.Prioridade] - ord[b.Prioridade]);
  }

  // ── planilhas → itens da revisão ──
  async function items(results, c = {}) {
    const { label = 'Microsoft 365', account = '', primary = true, k = 'm365', key = {}, api = true, source = '' } = c;
    const out = [];
    const base = { api, provider: 'm365', account, primary, include: true, dest: '', newTitle: '', how: 'new', note: '' };
    const get = (kind) => results.find((s) => s.kind === kind && s.rows.length);
    const data = (sh, dest, title, extra = {}) => { if (sh) out.push(Object.assign({}, base, { id: BT.uid('zi'), kind: 'data', path: `${label} · ${title} (${sh.rows.length})`, tokens: [], entry: { name: title, path: source }, destTitle: dest[0], newTitleHint: dest[1] || dest[0], destAlt: dest[2], forceMapper: 'raw', tableTitle: title,
      parsed: { name: title, sheets: [{ name: title, fields: sh.fields, rows: sh.rows, aoa: [] }] } }, extra)); };
    // a fonte respondeu e não há nenhum item este mês: a planilha do mês anterior não pode continuar com os itens antigos
    const gone = (kind, dest, title, extra = {}) => { if (kind === true || results.some((s) => s.kind === kind && !s.rows.length)) out.push(Object.assign({}, base, { id: BT.uid('zi'), kind: 'clear', path: `${label} · ${title} (nenhum item este mês)`, entry: { name: title }, destTitle: dest[0], newTitleHint: dest[1] || dest[0], destAlt: dest[2], tableTitle: title }, extra)); };
    const blocks = (id, dest, title, list) => { if (list.length) out.push(Object.assign({}, base, { id: BT.uid('zi'), kind: 'blocks', path: `${label} · ${title}`, entry: { name: title }, destTitle: dest[0], newTitleHint: dest[1] || dest[0], destAlt: dest[2], origin: `m365-${id}-${k}`, blocks: list })); };
    const kpi = (title, list) => ({ type: 'kpi', data: { title, items: list.map(([l, v]) => ({ label: l, value: String(v) })) } });
    const chart = (title, kind, list, unit = '', name = 'Quantidade') => ({ type: 'chart', data: { title, kind, source: 'manual', labels: list.map((x) => x[0]), series: [{ name, values: list.map((x) => Math.round(x[1] * 100) / 100) }], table: {}, showValues: true, legend: true, height: 240, unit } });
    const GERAL = ['Geral'], LIC = ['Licenças'], SPO = ['SharePoint', 'Uso SharePoint & OneDrive'], EXO = ['Exchange'], SEC = ['Segurança', 'Segurança', 'Security'], HEA = ['Saúde', 'Saúde dos serviços'];

    data(get('tenant'), GERAL, 'Tenant', { first: true });
    const lic = get('m365_licenses');
    if (lic) {
      // licenças gratuitas sem ninguém usando (ex.: WINDOWS_STORE com 1.000.000) só poluem a planilha
      const rows = lic.rows.filter((r) => !(num(r.Compradas) >= 10000 && !num(r['Atribuídas'])));
      data(sheet('m365_licenses', lic.name, rows), LIC, 'Licenças MS 365');
      blocks('lic', LIC, 'Licenças atribuídas (gráfico)', top(rows, 'Atribuídas', (r) => r['Licença'], 10).length ? [chart('Licenças atribuídas', 'column', top(rows, 'Atribuídas', (r) => r['Licença'], 10))] : []);
    }
    const sp = get('m365_sharepoint'), od = get('m365_onedrive');
    if (sp || od) {
      const spName = (r) => r.Site || String(r.URL || '').replace(/^https?:\/\/[^/]+\/?/, '') || r.URL || '—';
      blocks('spo', SPO, 'Uso SharePoint & OneDrive (indicadores)', [
        kpi('', [...(sp ? [['Sites SharePoint', sp.rows.length], ['Uso SharePoint', size(sum(sp.rows, 'Uso (GB)'))]] : []), ...(od ? [['Contas OneDrive', od.rows.length], ['Uso OneDrive', size(sum(od.rows, 'Uso (GB)'))]] : [])]),
        ...(sp && sum(sp.rows, 'Uso (GB)') ? [chart('Consumo de sites SharePoint', 'donut', top(sp.rows, 'Uso (GB)', spName), ' GB', 'GB')] : []),
        ...(od && sum(od.rows, 'Uso (GB)') ? [chart('Maiores contas OneDrive', 'bar', top(od.rows, 'Uso (GB)', (r) => r['Usuário'] || r.Conta, 10).filter((x) => x[0] !== 'Outros'), ' GB', 'GB')] : [])]);
      data(od, SPO, 'OneDrive'); data(sp, SPO, 'SharePoint');
    }
    const mb = get('m365_mailboxes');
    if (mb) {
      const lim = key.ano && key.mes ? new Date(Number(key.ano), Number(key.mes) - 1, 1) : new Date();
      const cut = new Date(lim.getFullYear() - 1, lim.getMonth(), 1).toISOString().slice(0, 10);
      const idle = mb.rows.filter((r) => !r['Última atividade'] || r['Última atividade'] < cut).length;
      blocks('exo', EXO, 'Uso do Exchange (indicadores)', [kpi('Uso do Exchange', [['Caixas postais', mb.rows.length], ['Uso total', size(sum(mb.rows, 'Uso (GB)'))], ['Sem atividade há 1 ano ou mais', idle]]),
        ...(sum(mb.rows, 'Uso (GB)') ? [chart('Maiores caixas postais', 'bar', top(mb.rows, 'Uso (GB)', (r) => r.Nome || r['E-mail'], 10).filter((x) => x[0] !== 'Outros'), ' GB', 'GB')] : [])]);
      data(mb, EXO, 'Caixas de e-mail');
    }
    data(get('m365_rules'), EXO, 'Regras do Exchange', { badges: ['Estado'] }); gone('m365_rules', EXO, 'Regras do Exchange');
    const sc = results.filter((s) => /^score/.test(s.kind) && s.rows.length);
    if (sc.length) {
      const d = BT.blocks.scoreFromSheets('m365', sc, label); d.title = 'Microsoft Secure Score';
      if (BT.blocks.loadScoreHistory && key.ano) await BT.blocks.loadScoreHistory(d, key);
      out.push(Object.assign({}, base, { id: BT.uid('zi'), kind: 'blocks', path: `${label} · Microsoft Secure Score`, destTitle: SEC[0], newTitleHint: SEC[1], destAlt: SEC[2], origin: 'score-' + k, replaceEmptyType: 'score', entry: { name: 'Secure Score' }, blocks: [{ type: 'score', data: d }] }));
    }
    // Entra ID (conector próprio): indicadores + contas inativas, convidados e usuários em risco
    const es = get('entra_summary');
    if (es) {
      const r = es.rows[0] || {}; const n = (kind) => (get(kind) ? get(kind).rows.length : results.some((s) => s.kind === kind) ? 0 : null);
      blocks('entra', SEC, 'Entra ID (indicadores)', [kpi('Microsoft Entra ID', [['Usuários', r['Usuários'] || '0'], ['Ativos', r['Ativos'] || '0'], ['Convidados', r['Convidados'] || '0'],
        ...[['Sem MFA', n('m365_mfa')], ['Inativas', n('entra_inactive')], ['Em risco', n('entra_risky')]].filter((x) => x[1] != null)])]);
    }
    const ina = results.find((s) => s.kind === 'entra_inactive');
    data(get('entra_inactive'), SEC, ina ? ina.name : 'Contas inativas'); if (ina) gone('entra_inactive', SEC, ina.name);
    data(get('entra_guests'), SEC, 'Convidados (B2B)', { badges: ['Situação'] }); gone('entra_guests', SEC, 'Convidados (B2B)');
    data(get('entra_risky'), SEC, 'Usuários em risco', { badges: ['Risco'] }); gone('entra_risky', SEC, 'Usuários em risco');
    data(get('m365_admins'), SEC, 'Administradores globais'); gone('m365_admins', SEC, 'Administradores globais');
    data(get('m365_mfa'), SEC, 'Contas sem MFA'); gone('m365_mfa', SEC, 'Contas sem MFA');
    data(get('m365_domains'), SEC, 'Autenticação de e-mail por domínio');
    const he = get('m365_health');
    if (he) {
      const cnt = {}; he.rows.forEach((r) => { cnt[r['Serviço']] = (cnt[r['Serviço']] || 0) + 1; });
      data(he, HEA, 'Alertas do 365 no mês', { badges: ['Tipo', 'Resolvido'] });
      blocks('hea', HEA, 'Alertas por serviço (gráfico)', [chart('Alertas por serviço', 'donut', Object.entries(cnt).sort((a, b) => b[1] - a[1]))]);
    }
    gone('m365_health', HEA, 'Alertas do 365 no mês', { dropOrigin: `m365-hea-${k}` });
    const own = get('m365_findings'); // licença gratuita ou espaço extra (não é por pessoa) não é economia a revisar
    const noCost = get('m365_licenses') ? get('m365_licenses').rows.filter((l) => num(l.Compradas) >= 10000 || /STORAGE/i.test(l['Licença'])).map((l) => String(l['Licença'])) : [];
    const isNoCost = (x) => /licen/i.test(x['Área'] || '') && [...noCost, 'WINDOWS_STORE'].some((n) => String(x.Achado || '').endsWith(n));
    const f = own ? own.rows.filter((x) => !isNoCost(x)) : findings(results);
    // Secure Score / Entra ID (conectores próprios) têm a sua tabela: não sobrescrevem a do Microsoft 365 na mesma sincronização
    const impTitle = 'Melhorias de segurança — ' + (String(k).split('~')[0] === 'm365' ? 'Microsoft 365' : label.split(' · ')[0]) + (account ? ' · ' + account : '');
    if (f.length) data(sheet('m365_findings', 'Melhorias', f), ['Melhorias'], impTitle, { global: true, groupHint: 'opera', badges: ['Prioridade'] });
    // sem achados: só vale se a segurança foi mesmo lida (senão é só falta de dados)
    else if (results.some((s) => s.kind === 'm365_findings') || ['m365_mfa', 'm365_domains', 'm365_admins'].every((x) => results.some((s) => s.kind === x))) gone(true, ['Melhorias'], impTitle, { global: true, groupHint: 'opera' });
    return out;
  }

  async function itemsFromFile(file, T) {
    const meta = (T && T.meta) || {};
    return items(fromAssessment(file), { api: false, source: file.name, key: { cliente: BT.api && BT.api.slug ? BT.api.slug(meta.cliente || '') : meta.cliente, ano: meta.ano, mes: meta.mes, area: BT.api && BT.api.slug ? BT.api.slug(meta.area || '') : meta.area } });
  }
  /** ZIP: troca a planilha do assessment pelos itens dela. */
  async function convert(list, T) {
    const out = [];
    for (const it of list) if (it.kind === 'data' && isAssessment(it.parsed)) out.push(...await itemsFromFile(it.parsed, T)); else out.push(it);
    return out;
  }

  BT.importer = BT.importer || {};
  BT.importer.m365 = { isAssessment, fromAssessment, findings, items, itemsFromFile, convert };
})(window.BT);
