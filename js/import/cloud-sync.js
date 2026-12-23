/* ═══ Conexões (clouds + Zabbix + GLPI) e sincronização via API (requer npm run dev) ═══
 * - Conexões por cliente, guardadas SÓ no servidor (data/connections/<cliente>.json);
 *   o navegador recebe os segredos mascarados.
 * - "Importar chaves": lê arquivos de credencial (~/.oci/config, .pem, CSV de access key da AWS,
 *   ~/.aws/credentials, JSON de conta de serviço GCP, JSON do service principal Azure, JSON com
 *   várias conexões) e preenche os formulários.
 * - Sincronizar: o servidor consulta as clouds (inventário), o Zabbix (capacidade, monitoramento,
 *   recomendações de CPU/RAM/disco), o GLPI (chamados), o Wazuh e o Defender for Endpoint (CVEs) e a tela de revisão mostra o destino
 *   de cada item no book antes de aplicar.
 */
(function (BT) {
  const h = BT.h;
  const P = () => BT.data.providers;
  const KINDS = [['servers', '🖥️ Servidores', 'servidores'], ['storage', '💾 Storage', 'storage'], ['network', '🌐 Redes', 'networking'], ['backup', '🗄️ Backup (só do mês)', 'backup'], ['baseline', '📦 Baseline', 'baseline'], ['tenant', '🏷️ Geral (tenant)', 'geral'], ['score', '🛡️ Security Score', 'score'], ['vulns', '🐞 Vulnerabilidades (CVEs)', 'vulnerabilidades']];
  /** Linhas SNMP antigas → ordem nova (mesma separação do servidor: ";", "|" ou tab; sem eles, ":"). */
  function snmpLayout2(text) {
    return String(text).split(/\r?\n/).map((l) => {
      const t = l.trim(); if (!t || t.startsWith('#')) return l;
      const p = /[;|\t]/.test(t) ? t.split(/\s*[;|\t]\s*/) : (/^[0-9a-f:.]+$/i.test(t) && (t.match(/:/g) || []).length >= 2 ? [t] : t.split(/\s*:\s*/));
      const [host, name, local, vendor, community] = p.map((x) => String(x || '').trim());
      return [host, name || '', community || '', local || '', vendor || ''].join(' ; ').replace(/(\s;\s)+$/, '').replace(/\s;$/, '');
    }).join('\n');
  }
  // ── Auto scaling e clusters (colunas "Gerenciado por" / "Grupo gerenciado" que o servidor coloca na planilha de servidores) ──
  const MANAGED_TITLE = 'Auto scaling e clusters';
  const MANAGED_FIELDS = ['Tipo', 'Grupo / cluster', 'VMs', 'Ligadas', 'Tamanhos', 'Sistema operacional', 'Local'];
  const firstOf = (r, keys) => { for (const k of keys) if (r[k] != null && String(r[k]).trim() !== '') return String(r[k]).trim(); return ''; };
  const isOnState = (s) => { s = String(s || '').toLowerCase(); return !/inativ|inactive|stop|deallocat|termin|off|deslig|suspend/.test(s) && /run|ativo|active|available|on\b|ligad|vm running|started/.test(s); };
  /** planilha de servidores → { fixed: planilha só com as VMs fixas, managed: linhas separadas, summary: uma linha por grupo/cluster } */
  function splitManaged(sh) {
    const isM = (r) => String(r['Gerenciado por'] || '').trim() !== '';
    const managed = sh.rows.filter(isM);
    const drop = ['Gerenciado por', 'Grupo gerenciado'];
    const fixed = Object.assign({}, sh, { fields: sh.fields.filter((f) => !drop.includes(f)), rows: sh.rows.filter((r) => !isM(r)).map((r) => { const o = Object.assign({}, r); drop.forEach((f) => delete o[f]); return o; }) });
    const groups = new Map();
    managed.forEach((r) => {
      const k = r['Gerenciado por'] + '|' + (r['Grupo gerenciado'] || '');
      if (!groups.has(k)) groups.set(k, { tipo: r['Gerenciado por'], nome: r['Grupo gerenciado'] || '—', rows: [] });
      groups.get(k).rows.push(r);
    });
    const uniq = (rows, keys) => [...new Set(rows.map((r) => firstOf(r, keys)).filter(Boolean))].join(', ');
    const summary = [...groups.values()]
      .sort((a, b) => (/^cluster/i.test(b.tipo) - /^cluster/i.test(a.tipo)) || a.nome.localeCompare(b.nome, 'pt-BR'))
      .map((g) => ({ 'Tipo': g.tipo, 'Grupo / cluster': g.nome, 'VMs': String(g.rows.length),
        'Ligadas': String(g.rows.filter((r) => isOnState(firstOf(r, ['Lifecycle State', 'Instance State', 'Power State', 'Status', 'State']))).length),
        'Tamanhos': uniq(g.rows, ['Shape', 'Instance Type', 'VM Size', 'Machine Type', 'Size']),
        'Sistema operacional': uniq(g.rows, ['Image', 'Platform Details', 'OS Name', 'Operating System', 'OS']),
        'Local': uniq(g.rows, ['compartment_path', 'Resource Group', 'Project', 'VPC ID', 'Region', 'Location', 'Zone', 'Availability Zone']) }));
    return { fixed, managed, summary };
  }

  const ORDER = ['oci', 'aws', 'azure', 'gcp', 'vmware', 'ovm', 'proxmox', 'hyperv', 'k8s', 'm365', 'gws', 'snmp', 'fortigate', 'pfsense', 'sophos', 'meraki', 'veeam', 'veeamone', 'commvault', 'asr', 'zabbix', 'glpi', 'wazuh', 'defender', 'crowdstrike', 'tenable', 'securescore', 'entra', 'restapi'];
  // categorias das fontes (abas das Conexões e fontes da sincronização)
  // Microsoft 365 e Google Workspace ficam por último e separados: poucos clientes usam
  const CATS = [['Cloud', ['oci', 'aws', 'azure', 'gcp']], ['On-premises', ['vmware', 'ovm', 'proxmox', 'hyperv', 'k8s', 'snmp']],
    ['Network e firewall', ['fortigate', 'pfsense', 'sophos', 'meraki']], ['Backup', ['veeam', 'veeamone', 'commvault', 'asr']],
    ['Monitoramento e chamados', ['zabbix', 'glpi']], ['Infosec', ['wazuh', 'defender', 'crowdstrike', 'tenable', 'securescore', 'entra']], ['Microsoft 365 e Google Workspace', ['m365', 'gws'], 'sep'], ['Integrações genéricas', ['restapi']]];
  // nome curto de cada categoria nos filtros do catálogo de Conexões
  const CAT_CHIP = { 'Cloud': '☁️ Cloud', 'On-premises': '🏢 On-premises', 'Network e firewall': '🧱 Network', 'Backup': '💾 Backup', 'Monitoramento e chamados': '📈 Monitoramento', 'Infosec': '🛡️ Infosec', 'Microsoft 365 e Google Workspace': '📎 M365 / Workspace', 'Integrações genéricas': '🔌 Genérica' };
  // catálogo das Conexões (estilo marketplace): ficha com a cor e a sigla de cada solução + o que ela traz para o book
  // [cor, sigla, ícone genérico, fabricante, o que traz] — o logotipo oficial (js/data/brand-logos.js) é o padrão quando existe
  const BRAND = {
    oci: ['#c74634', 'OCI', 'cloud', 'Oracle', 'Servidores, storage, redes e topologia, backup, Cloud Guard e baseline da tenancy.'],
    aws: ['#e07b00', 'AWS', 'cloud', 'Amazon', 'EC2, EBS/S3, VPCs com rotas e topologia, AWS Backup, Security Hub e baseline.'],
    azure: ['#0078d4', 'AZURE', 'cloud', 'Microsoft', 'VMs, discos e storage, VNets com rotas, Azure Backup, Secure Score e baseline.'],
    gcp: ['#1a73e8', 'GCP', 'cloud', 'Google', 'Compute Engine, discos e buckets, VPCs, snapshots e Security Command Center.'],
    vmware: ['#607078', 'vSphere', 'compute', 'Broadcom', 'VMs, hosts, datastores, port groups e topologia do vCenter.'],
    ovm: ['#c74634', 'OVM', 'compute', 'Oracle', 'VMs, servidores e repositórios do Oracle VM Manager 3.x.'],
    snmp: ['#4f6a85', 'SNMP', 'storage', 'Dell · Synology · QNAP', 'Saúde e uso de storages físicos: discos, RAID e volumes.'],
    fortigate: ['#da291c', 'FGT', 'wall', 'Fortinet', 'Painel do firewall, interfaces, VPN IPsec, regras com acessos e licenças.'],
    pfsense: ['#1d3f72', 'pfSense', 'wall', 'Netgate', 'Interfaces, gateways (perda/latência), IPsec/OpenVPN e regras.'],
    veeam: ['#00b336', 'VEEAM', 'backup', 'Veeam', 'Jobs, sessões do período (sucesso/falha) e repositórios do VBR.'],
    commvault: ['#e35205', 'CV', 'backup', 'Commvault', 'Jobs de backup do período por cliente e storage pools.'],
    zabbix: ['#d40000', 'ZABBIX', 'mon', 'Zabbix', 'Relatório de capacidade: alertas, CPU, memória, disco e recomendações.'],
    glpi: ['#2c5aa0', 'GLPI', 'chat', 'Teclib', 'Chamados do período, SLA, primeira resposta, categorias e status.'],
    wazuh: ['#3595f9', 'WAZUH', 'shield', 'Wazuh', 'Vulnerabilidades (CVEs) dos agentes, por severidade.'],
    defender: ['#0f6cbd', 'MDE', 'shield', 'Microsoft', 'Vulnerabilidades do Microsoft Defender for Endpoint.'],
    m365: ['#d83b01', 'M365', 'doc', 'Microsoft', 'Licenças, usuários, caixas, OneDrive/SharePoint e Secure Score.'],
    gws: ['#1a73e8', 'GWS', 'mail', 'Google', 'Licenças, usuários, armazenamento e alertas do Workspace.'],
    proxmox: ['#e57000', 'PVE', 'compute', 'Proxmox', 'VMs e contêineres, nós, storages e bridges do Proxmox VE.'],
    hyperv: ['#0078d4', 'HYPER-V', 'compute', 'Microsoft', 'VMs, switches virtuais e volumes dos hosts Hyper-V (WinRM).'],
    k8s: ['#326ce5', 'K8S', 'compute', 'CNCF', 'Nós, PersistentVolumes, Services, workloads e pods com problema.'],
    sophos: ['#1d4ed8', 'SOPHOS', 'wall', 'Sophos', 'Interfaces, regras de firewall e túneis IPsec do Sophos Firewall.'],
    meraki: ['#1ba0d7', 'MERAKI', 'wall', 'Cisco', 'Equipamentos online/offline, uplinks, AutoVPN, regras L3 e licenças.'],
    veeamone: ['#00b336', 'V-ONE', 'backup', 'Veeam', 'Alarmes do Veeam ONE e status dos jobs monitorados.'],
    asr: ['#0078d4', 'ASR', 'backup', 'Microsoft', 'Azure Backup (itens e jobs do período) e saúde do Site Recovery.'],
    crowdstrike: ['#e5322d', 'FALCON', 'shield', 'CrowdStrike', 'Vulnerabilidades abertas do Falcon Spotlight, por severidade.'],
    tenable: ['#3a7fd8', 'TENABLE', 'shield', 'Tenable', 'Vulnerabilidades do último scan do Tenable ou do Nessus.'],
    securescore: ['#0078d4', 'SCORE', 'shield', 'Microsoft', 'Microsoft Secure Score e as ações recomendadas.'],
    restapi: ['#475569', 'API', 'code', 'Qualquer sistema', 'Qualquer API REST (GET/POST, JSON ou CSV): você diz qual campo vira qual coluna do book.'],
    entra: ['#0078d4', 'ENTRA', 'shield', 'Microsoft', 'Contas sem MFA, inativas, convidados, admins e usuários em risco.']
  };
  /** Ícone da solução (fixo, igual para todos): o logotipo oficial (js/data/brand-logos.js); sem ele, o ícone desenhado
   *  na cor do fabricante (js/data/brand-icons.js); senão a ficha genérica. */
  const logoSvg = (p, s = 44) => {
    const el = h('span', { class: 'cx-card-logo', 'aria-hidden': 'true', style: { width: s + 'px', height: s + 'px' } });
    if (BT.brandLogos && BT.brandLogos.has(p)) { el.classList.add('official'); el.innerHTML = BT.brandLogos.svg(p, Math.round(s * 0.7)); return el; }
    if (BT.brandIcons && BT.brandIcons.has(p)) { el.innerHTML = BT.brandIcons.svg(p, s); return el; }
    const b = BRAND[p]; const T = BT.topoIcons;
    if (!b || !T) return h('span', { class: 'cx-card-emoji', 'aria-hidden': 'true' }, (P()[p] || {}).icon || '🔌');
    el.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 ${s} ${s}">${T.tile(b[1], b[2])(0, 0, s, b[0])}</svg>`;
    return el;
  };
  // Topologia: os mesmos logotipos como ícones de equipamento (categoria "🏷️ Fabricantes" da janela de ícones)
  const brandArt = (k) => (x, y, S) => {
    const at = (svg) => svg.replace('<svg ', `<svg x="${x}" y="${y}" `);
    if (BT.brandLogos && BT.brandLogos.has(k)) { const s = Math.round(S * 0.86), o = (S - s) / 2; return `<rect x="${x}" y="${y}" width="${S}" height="${S}" rx="${Math.round(S / 5)}" fill="#fff" stroke="#e3e6f0"/>` + BT.brandLogos.svg(k, s).replace('<svg ', `<svg x="${x + o}" y="${y + o}" `); }
    if (BT.brandIcons && BT.brandIcons.has(k)) return at(BT.brandIcons.svg(k, S));
    const b = BRAND[k]; return BT.topoIcons && b ? BT.topoIcons.tile(b[1], b[2])(x, y, S, b[0]) : '';
  };
  if (BT.blocks && BT.blocks.topo && BT.topoIcons) {
    const EQ = BT.blocks.topo.EQ, order = [...new Set(CATS.flatMap(([, ps]) => ps).concat(Object.keys(BRAND)))].filter((k) => BRAND[k]);
    order.forEach((k) => { EQ['brand:' + k] = ['🏷️ ' + ((P()[k] || {}).display || BRAND[k][3]), BRAND[k][0], brandArt(k)]; });
    if (!BT.topoIcons.CATS.some((c) => c.id === 'brands')) BT.topoIcons.CATS.splice(0, 0, { id: 'brands', label: '🏷️ Fabricantes', kinds: order.map((k) => 'brand:' + k) });
  }
  /** Agrupa itens (ou chaves "aws~hml") pelas categorias, na ordem de CATS; grupos vazios saem. */
  const byCat = (keys) => CATS.map(([label, ps, sep]) => [label, keys.filter((k) => ps.includes(typeOf(k))), sep]).filter(([, l]) => l.length);

  // API genérica: colunas que o book entende em cada destino (iguais a server/cloud/restapi.js › TEMPLATES)
  const API_TEMPLATES = { servers: ['Name', 'IP Address', 'Operating System', 'Status', 'CPUs', 'Memory (MB)', 'Location', 'Description'], storage: ['Name', 'Type', 'Capacity', 'Used', 'Status'],
    network: ['Network Name', 'Tipo', 'Faixa de IP', 'Descrição'], vulns: ['CVE', 'Vulnerabilidade', 'Severidade', 'CVSS', 'Host', 'Ação sugerida', 'Pacote'] };
  // ao escolher o destino com o mapeamento vazio, já vem o modelo com as colunas (falta só o campo da API de cada uma)
  const onSelect = { restapi: (k, cfg) => { if (k === 'dest' && API_TEMPLATES[cfg.dest] && String(cfg.mapping || '').split(/\r?\n/).every((l) => !l.trim() || /^[^=]*=\s*$/.test(l))) { cfg.mapping = API_TEMPLATES[cfg.dest].map((c) => c + ' = ').join('\n'); drawFormAgain(); } } };
  let drawFormAgain = () => {};
  // Google Workspace: escopos da delegação em todo o domínio (iguais a server/cloud/gws.js › SCOPES)
  const GWS_SCOPES = ['admin.directory.user.readonly', 'admin.directory.domain.readonly', 'admin.directory.customer.readonly', 'admin.reports.usage.readonly', 'apps.licensing', 'apps.alerts'].map((x) => 'https://www.googleapis.com/auth/' + x).join(',');
  const ADV = ['userClientId', 'userApproved']; // ficam depois do botão Entrar
  const USER_TENANT = ['tenantId', 'Tenant do cliente (ID ou domínio)', 'vazio = o da sua conta'];
  const USER_CLIENT = ['userClientId', 'Client ID próprio (opcional)', 'só se a empresa bloquear o padrão'];
  const FORMS = {
    oci: {
      help: 'Use o arquivo <code>~/.oci/config</code> do servidor (recomendado) <b>ou</b> preencha os dados da API key. Permissão mínima: <code>inspect all-resources</code> + <code>read instances, volumes, virtual-network-family, buckets</code>.',
      fields: [['configFile', 'Arquivo de config (no servidor)', '~/.oci/config'], ['profile', 'Profile', 'DEFAULT'], ['tenancy', 'Tenancy OCID', 'ocid1.tenancy.oc1..'], ['user', 'User OCID', 'ocid1.user.oc1..'], ['fingerprint', 'Fingerprint', 'aa:bb:cc:…'],
        ['region', 'Região principal', 'sa-saopaulo-1'], ['regions', 'Regiões (separadas por vírgula)', 'sa-saopaulo-1, sa-vinhedo-1'], ['keyFile', 'Chave privada — caminho no servidor', '~/.oci/oci_api_key.pem'], ['keyPem', 'ou cole a chave privada (PEM)', '-----BEGIN PRIVATE KEY-----', 'area'], ['passphrase', 'Passphrase da chave (se houver)', '', 'secret'], ['compartmentId', 'Compartimento raiz (opcional)', 'ocid1.compartment.oc1..']],
      modes: [['', '🔑 Chave de API'], ['user', '👤 Minha conta (login Oracle)']],
      userHelp: 'Entre com a <b>sua conta da Oracle Cloud</b>, como no <code>oci session authenticate</code>: sem chave de API. O book recebe o que a sua conta pode ver. <b>Só no app local</b> (Book Técnico aberto no mesmo computador do navegador): a Oracle devolve a sessão para <code>http://localhost:8181</code>. A sessão vale até 24 horas.',
      userFields: [['region', 'Região principal', 'sa-saopaulo-1'], ['regions', 'Regiões (separadas por vírgula; vazio = todas assinadas)', 'sa-saopaulo-1, sa-vinhedo-1']]
    },
    aws: {
      help: 'Use um <b>profile</b> de <code>~/.aws/credentials</code> do servidor ou uma Access Key de um usuário/role somente leitura (<code>ReadOnlyAccess</code>).',
      fields: [['profile', 'Profile (no servidor)', 'default'], ['accessKeyId', 'Access Key ID', 'AKIA…'], ['secretAccessKey', 'Secret Access Key', '', 'secret'], ['sessionToken', 'Session token (opcional)', '', 'secret'], ['regions', 'Regiões (separadas por vírgula)', 'sa-east-1, us-east-1']],
      modes: [['', '🔑 Access key'], ['user', '👤 Minha conta (Identity Center)']],
      userHelp: 'Entre com a <b>sua conta do IAM Identity Center</b> (AWS SSO), como no <code>aws sso login</code>: sem access key e sem cadastrar nada. Informe a URL do portal de acesso e a região do Identity Center; o book usa credenciais temporárias do papel escolhido (prefira um de leitura, como <code>ReadOnlyAccess</code>). Com uma conta e um papel só, os dois campos podem ficar vazios. A sessão vale até ~8 horas.',
      userFields: [['ssoStartUrl', 'URL do portal de acesso', 'https://empresa.awsapps.com/start'], ['ssoRegion', 'Região do Identity Center', 'us-east-1'], ['accountId', 'ID da conta AWS (vazio = a única)', '123456789012'], ['roleName', 'Papel / permission set (vazio = o único)', 'ReadOnlyAccess'], ['regions', 'Regiões (separadas por vírgula)', 'sa-east-1, us-east-1']]
    },
    azure: {
      help: 'Crie um <b>App Registration</b> (service principal) com a role <code>Reader</code> nas assinaturas. O JSON do <code>az ad sp create-for-rbac</code> pode ser importado direto.',
      fields: [['tenantId', 'Tenant ID', ''], ['clientId', 'Client (application) ID', ''], ['clientSecret', 'Client secret', '', 'secret'], ['subscriptionIds', 'Subscription IDs (vazio = todas visíveis)', '']],
      userHelp: 'Entre com a <b>sua conta Microsoft</b>. O book recebe só o que ela pode ver: a role <code>Reader</code> nas assinaturas basta.',
      userFields: [USER_TENANT, ['subscriptionIds', 'Subscription IDs (vazio = todas visíveis)', ''], USER_CLIENT]
    },
    gcp: {
      help: 'Use uma <b>conta de serviço</b> com <code>roles/viewer</code>: importe o JSON da chave ou informe o caminho do arquivo no servidor.',
      fields: [['projectIds', 'Project IDs (separados por vírgula)', 'meu-projeto'], ['keyFile', 'JSON da conta de serviço — caminho no servidor', '~/gcp-sa.json'], ['serviceAccountJson', 'ou cole o JSON da conta de serviço', '{ "type": "service_account", … }', 'area']]
    },
    vmware: {
      help: 'Preenche o menu <b>On-Premises</b> (VMware) do book: <b>Servidores</b> (VMs com IP, SO, CPU, memória, cluster e host), <b>Storage</b> (datastores), <b>Networking</b> (port groups), <b>Baseline</b> e <b>Geral</b> (vCenter, versão, clusters e hosts). Um usuário com a função <b>Somente leitura</b> no vCenter basta. IP e SO vêm do VMware Tools.',
      fields: [['url', 'URL do vCenter', 'https://vcenter.empresa.local'], ['user', 'Usuário', 'leitura@vsphere.local'], ['password', 'Senha', '', 'secret'],
        ['clusters', 'Clusters (separados por vírgula; vazio = todos)', 'Cluster-PRD, Cluster-HML'], ['insecure', 'Aceitar certificado autoassinado', '', 'check']]
    },
    ovm: {
      help: 'Oracle VM 3.x (OVM Manager): preenche o menu <b>On-Premises</b> do book — <b>Servidores</b> (VMs com SO, estado, CPU, memória, server pool e servidor OVS), <b>Storage</b> (repositórios), <b>Networking</b>, <b>Baseline</b> e <b>Geral</b> (versão, server pools e servidores). Use um usuário do OVM Manager (a API fica na porta 7002). O IP das VMs só aparece quando o guest reporta ao OVM.',
      fields: [['url', 'URL do OVM Manager', 'https://ovmm.empresa.local:7002'], ['user', 'Usuário', 'admin'], ['password', 'Senha', '', 'secret'],
        ['pools', 'Server pools (separados por vírgula; vazio = todos)', 'Pool-PRD, Pool-HML'], ['insecure', 'Aceitar certificado autoassinado', '', 'check']]
    },
    m365: {
      help: 'Preenche o menu <b>Microsoft 365</b> do book (tenant, licenças, SharePoint e OneDrive, Exchange, segurança e saúde dos serviços) e as <b>Melhorias</b>. Crie um <b>App Registration</b> no tenant do cliente com estas permissões de <b>aplicativo</b> do Microsoft Graph e o consentimento de administrador: <code>Directory.Read.All</code>, <code>Organization.Read.All</code>, <code>Reports.Read.All</code>, <code>Sites.Read.All</code>, <code>SecurityEvents.Read.All</code>, <code>ServiceHealth.Read.All</code>, <code>AuditLog.Read.All</code> e <code>UserAuthenticationMethod.Read.All</code>. Todas são só de leitura. <b>Sem o app?</b> Rode o script de assessment e envie a planilha .xlsx em <b>Importar arquivo</b> (as regras do Exchange só vêm por ela; a saúde dos serviços, só por esta conexão).',
      fields: [['tenantId', 'Tenant ID', ''], ['clientId', 'Client (application) ID', ''], ['clientSecret', 'Client secret', '', 'secret']],
      userHelp: 'Entre com a <b>sua conta Microsoft</b>. Para trazer tudo, ela precisa da função <b>Leitor Global</b> no tenant do cliente. Na primeira vez, o tenant pode pedir a aprovação de um administrador para as permissões de leitura.',
      userFields: [USER_TENANT, USER_CLIENT, ['userApproved', 'Usar só as permissões já aprovadas (se aparecer "Precisa de aprovação do administrador")', '', 'check']]
    },
    gws: {
      help: 'Preenche o menu <b>Google Workspace</b> do book (geral, licenças, Drive, Gmail, segurança e saúde dos serviços) e as <b>Melhorias</b> — as mesmas seções do Microsoft 365. No Google Cloud, crie uma <b>conta de serviço</b> com uma chave JSON. No <b>Admin Console › Segurança › Acesso e controle de dados › Controles de API › Delegação em todo o domínio</b>, adicione o <b>Client ID</b> dela com estes escopos (todos de leitura):<code style="display:block;white-space:normal;overflow-wrap:anywhere;margin:6px 0;user-select:all">' + GWS_SCOPES + '</code>Ative no projeto as APIs <i>Admin SDK</i>, <i>Enterprise License Manager</i> e <i>Alert Center</i>. O e-mail abaixo é o de um <b>super administrador</b>: a conta de serviço lê em nome dele, sem alterar nada.',
      fields: [['adminEmail', 'E-mail de um super administrador', 'admin@empresa.com.br'], ['serviceAccountJson', 'JSON da conta de serviço (chave)', '{ "type": "service_account", … }', 'secret'], ['customerId', 'Customer ID (vazio = o do administrador)', 'my_customer']]
    },
    snmp: {
      help: 'Preenche o <b>Storage</b> do menu <b>On-Premises</b> com o painel <b>Saúde operacional e pontos de atenção</b> (localidades, saúde do parque, capacidade crítica e pontos críticos) e a planilha dos storages físicos. Fabricantes: <b>Dell</b> (PowerVault ME, EqualLogic, Compellent), <b>Seagate</b> (Exos/AssuredSAN), <b>Synology</b>, <b>QNAP</b> e <b>TrueNAS</b> — detectados sozinhos; o que o modelo não expõe por SNMP fica em branco. Habilite o <b>SNMP v2c</b> (somente leitura) em cada storage e libere a porta <b>UDP 161</b> a partir deste servidor.',
      fields: [['devices', 'Storages — um por linha: endereço ; nome ; comunidade ; localidade ; fabricante (comunidade vazia = a padrão abaixo; ";" ou ":" separam)', '10.0.0.20 ; NAS-01 ; comunidade-nas ; Matriz ; synology\n10.0.0.30 ; SAN-01 ; ; Matriz ; dell\n10.0.0.40 : NAS-FILIAL : outra-comunidade : Filial', 'area'],
        ['community', 'Comunidade SNMP padrão (storages sem comunidade na linha)', 'public', 'secret'], ['version', 'Versão (2c ou 1)', '2c'], ['port', 'Porta UDP', '161'], ['timeout', 'Tempo de espera (ms)', '2500']]
    },
    zabbix: {
      help: 'Preenche <b>Capacidade</b> (relatório com resumo executivo, top hosts CPU/memória/disco e gráficos), <b>Monitoramento</b> (hosts) e <b>Servidores — Recomendações</b> (onde aumentar RAM, CPU ou disco). Use um <b>API token</b> (Usuários › Tokens de API) com acesso de leitura aos host groups.',
      fields: [['url', 'URL do Zabbix', 'https://zabbix.empresa.com'], ['hostGroups', 'Host groups (separados por vírgula)', 'CLIENTE, CLIENTE/SQL'], ['apiToken', 'API token', '', 'secret'], ['user', 'ou usuário', ''], ['password', 'senha', '', 'secret'],
        ['cpuWarn', 'Limite CPU (%) para recomendar', '80'], ['memWarn', 'Limite memória (%)', '80'], ['diskWarn', 'Limite disco (%)', '85'], ['insecure', 'Aceitar certificado autoassinado', '', 'check']]
    },
    glpi: {
      help: 'Preenche <b>Incidentes</b> com os chamados do período (indicadores, gráficos por status/categoria e a planilha). Habilite a API REST em <i>Configurar › Geral › API</i>; o token pessoal fica em <i>Preferências › Chaves de acesso remoto</i>.',
      fields: [['url', 'URL do GLPI', 'https://glpi.empresa.com'], ['appToken', 'App-Token (cliente da API)', '', 'secret'], ['userToken', 'Token de usuário (API token)', '', 'secret'], ['user', 'ou usuário', ''], ['password', 'senha', '', 'secret'],
        ['entity', 'Entidade (filtra pelo nome, opcional)', 'Nome da entidade'], ['insecure', 'Aceitar certificado autoassinado', '', 'check']],
      // sem token: o login é feito no próprio GLPI, em outra aba (SSO, MFA…), e um favorito traz os chamados de lá (server/cloud/glpi-browser.js)
      modes: [['', '🔑 Token da API'], ['browser', '🌐 Login no navegador (SSO/MFA)']],
      userMode: 'browser',
      userHelp: 'Para quando o GLPI não tem a API liberada ou o login é por SSO/MFA. <b>Como no glpi2people:</b> entre no GLPI no seu navegador, copie o <b>Cookie</b> da sessão (F12 › Rede) e cole abaixo: o Book Técnico testa, traz os chamados dos últimos 13 meses (e os ainda abertos) e guarda a sessão no servidor para as próximas sincronizações. <b>No app local</b> também dá para clicar em <b>Entrar no GLPI</b>, que abre uma janela e pega a sessão sozinho. A senha do GLPI nunca passa pelo Book Técnico.',
      userFields: [['url', 'URL do GLPI', 'https://glpi.empresa.com (como aparece na barra de endereço)'], ['entity', 'Entidade (filtra pelo nome, opcional)', 'Nome da entidade']]
    },
    wazuh: {
      help: 'Preenche <b>Vulnerabilidades</b> com os CVEs dos agentes (um por linha, com os servidores afetados), indicadores e gráfico por severidade. Use um usuário da API do manager (porta 55000) com leitura de agentes. <b>Wazuh 4.8 ou mais novo:</b> os CVEs ficam no indexer (porta 9200): informe o endereço e um usuário com leitura do índice <code>wazuh-states-vulnerabilities-*</code>.',
      fields: [['url', 'URL da API do manager', 'https://wazuh.empresa.com:55000'], ['user', 'Usuário da API', 'wazuh-wui'], ['password', 'Senha', '', 'secret'], ['group', 'Grupo de agentes (opcional)', 'default'],
        ['indexerUrl', 'URL do indexer (Wazuh 4.8+)', 'https://wazuh.empresa.com:9200'], ['indexerUser', 'Usuário do indexer (vazio = o da API)', 'admin'], ['indexerPassword', 'Senha do indexer', '', 'secret'], ['insecure', 'Aceitar certificado autoassinado', '', 'check']]
    },
    fortigate: {
      help: 'Preenche o <b>Network</b>: painel do firewall (modelo, versão, CPU/memória, sessões, regras, VPNs e licenças), <b>Endereçamento IP</b> (interfaces), <b>VPN Site-to-Site</b> (túneis IPsec), as <b>regras de firewall</b> com o contador de acessos e os <b>pontos de atenção</b> (regras "qualquer → qualquer", sem uso ou sem log, VPN fora do ar, licença vencendo, firmware desatualizado). No FortiGate: <i>System › Administrators › Create New › REST API Admin</i> com um perfil <b>somente leitura</b> e o IP deste servidor em <i>Trusted hosts</i>.',
      fields: [['url', 'URL do FortiGate', 'https://fw.empresa.com:443'], ['apiToken', 'Token da API (REST API Admin)', '', 'secret'], ['vdom', 'VDOM (opcional)', 'root'],
        ['licenseDays', 'Avisar licença que vence em até (dias)', '30'], ['insecure', 'Aceitar certificado autoassinado', '', 'check']]
    },
    pfsense: {
      help: 'Preenche o <b>Network</b> igual ao FortiGate: painel do firewall, interfaces, <b>gateways</b> (links e perda de pacotes), túneis IPsec/OpenVPN, regras e pontos de atenção. O pfSense não tem API nativa: instale o pacote <b>REST API</b> (<i>System › Package Manager</i>) e crie uma chave em <i>System › REST API › Keys</i> — ou informe um usuário com o privilégio da API. A versão 1 do pacote também funciona.',
      fields: [['url', 'URL do pfSense', 'https://pfsense.empresa.com'], ['apiKey', 'Chave da API (REST API › Keys)', '', 'secret'], ['user', 'ou usuário', ''], ['password', 'senha', '', 'secret'],
        ['insecure', 'Aceitar certificado autoassinado', '', 'check']]
    },
    veeam: {
      help: 'Preenche o <b>Backup</b>: indicadores (taxa de sucesso, jobs, repositórios), gráfico das execuções por dia, <b>Status dos backups</b> (cada job com a última execução, resultado e duração), <b>Consumo</b> dos repositórios, <b>Falhas de backup</b> do período e os <b>pontos de atenção</b>. A API REST fica no servidor do Veeam Backup &amp; Replication (v12 ou mais novo), porta <b>9419</b>. Um usuário com a função <b>Backup Viewer</b> basta.',
      fields: [['url', 'URL da API do Veeam', 'https://vbr.empresa.local:9419'], ['user', 'Usuário', 'DOMINIO\\leitura'], ['password', 'Senha', '', 'secret'],
        ['repoWarn', 'Avisar repositório acima de (% usado)', '85'], ['apiVersion', 'Versão da API (avançado)', '1.1-rev0'], ['insecure', 'Aceitar certificado autoassinado', '', 'check']]
    },
    commvault: {
      help: 'Preenche o <b>Backup</b> igual ao Veeam: indicadores, execuções por dia, status de cada cliente/subclient, storage pools, falhas e pontos de atenção. Use a URL da API do Web Server (<code>…/webconsole/api</code> ou <code>…/commandcenter/api</code>) e um usuário com permissão de <b>visualização</b> nos clientes e jobs.',
      fields: [['url', 'URL da API do Commvault', 'https://commserve.empresa.com/webconsole/api'], ['user', 'Usuário', ''], ['password', 'Senha', '', 'secret'],
        ['repoWarn', 'Avisar storage pool acima de (% usado)', '85'], ['insecure', 'Aceitar certificado autoassinado', '', 'check']]
    },
    proxmox: {
      help: 'Preenche o menu <b>On-Premises</b> do book como o Oracle VM: <b>Servidores</b> (VMs e contêineres com IP pelo guest agent, SO, CPU, memória e nó), <b>Storage</b>, <b>Networking</b> (bridges), <b>Baseline</b> e <b>Geral</b>. Crie um <b>API token</b> em <i>Datacenter › Permissions › API Tokens</i> para um usuário com a função <code>PVEAuditor</code> em <code>/</code>.',
      fields: [['url', 'URL do Proxmox', 'https://pve.empresa.local:8006'], ['tokenId', 'Token ID', 'leitura@pve!book'], ['tokenSecret', 'Segredo do token', '', 'secret'], ['insecure', 'Aceitar certificado autoassinado', '', 'check']]
    },
    hyperv: {
      help: 'Preenche o menu <b>On-Premises</b>: <b>Servidores</b> (VMs com estado, CPU, memória, IP e host), <b>Storage</b> (volumes dos hosts), <b>Networking</b> (switches virtuais), <b>Baseline</b> e <b>Geral</b>. Usa o <b>WinRM por HTTPS</b> (porta 5986) com autenticação básica e uma conta <b>local</b> dos grupos <i>Hyper-V Administrators</i> e <i>Remote Management Users</i>: <code>winrm quickconfig -transport:https</code> e <code>Set-Item WSMan:\\localhost\\Service\\Auth\\Basic $true</code>.',
      fields: [['hosts', 'Hosts Hyper-V (separados por vírgula)', 'hv01.empresa.local, hv02.empresa.local'], ['user', 'Usuário (conta local)', 'leitura'], ['password', 'Senha', '', 'secret'], ['cluster', 'Nome do cluster (opcional)', 'CL-HYPERV'], ['port', 'Porta WinRM', '5986'], ['insecure', 'Aceitar certificado autoassinado', '', 'check']]
    },
    k8s: {
      help: 'Preenche o menu <b>On-Premises</b> com o cluster: <b>Servidores</b> (nós com IP, SO, CPU, memória e pods), <b>Storage</b> (PersistentVolumes), <b>Networking</b> (Services), <b>Baseline</b> (namespaces e workloads) e <b>Geral</b> (versão, pods com problema, deployments incompletos). Use o token de uma <b>ServiceAccount</b> com o ClusterRole <code>view</code> (<code>kubectl create token …</code>).',
      fields: [['url', 'URL da API', 'https://k8s.empresa.local:6443'], ['token', 'Token da ServiceAccount', '', 'secret'], ['name', 'Nome do cluster', 'cluster-prd'], ['namespaces', 'Namespaces (vazio = todos)', 'app, banco'], ['insecure', 'Aceitar certificado autoassinado', '', 'check']]
    },
    sophos: {
      help: 'Preenche o <b>Network</b> igual ao FortiGate: painel do firewall, interfaces, <b>VPN</b> (túneis IPsec), regras e pontos de atenção. Ligue a API em <i>Backup &amp; firmware › API</i> e libere o IP deste servidor em <i>Allowed IP address</i>; use um administrador com perfil somente leitura.',
      fields: [['url', 'URL do Sophos Firewall', 'https://fw.empresa.com:4444'], ['user', 'Usuário da API', 'api-leitura'], ['password', 'Senha', '', 'secret'], ['insecure', 'Aceitar certificado autoassinado', '', 'check']]
    },
    meraki: {
      help: 'Preenche o <b>Network</b>: painel com os equipamentos (online/offline), <b>links</b> (uplinks WAN dos MX), <b>VPN</b> (AutoVPN e terceiros), regras L3 e o vencimento do licenciamento. A chave fica em <i>Dashboard › My profile › API access</i> (a organização precisa ter o acesso à API ligado).',
      fields: [['apiKey', 'Chave da API', '', 'secret'], ['orgId', 'ID da organização (vazio = a primeira)', ''], ['networks', 'Redes (filtra pelo nome, opcional)', 'Matriz'], ['licenseDays', 'Avisar licença que vence em até (dias)', '30']]
    },
    veeamone: {
      help: 'Preenche o <b>Backup</b> com os <b>alarmes</b> do Veeam ONE (ativos e do período, nos pontos de atenção) e, quando a versão expõe, os jobs e repositórios dos VBR monitorados. A API REST fica no servidor do Veeam ONE, porta <code>1239</code>; use um usuário do grupo <i>Veeam ONE Read-Only Users</i>.',
      fields: [['url', 'URL do Veeam ONE', 'https://veeamone.empresa.local:1239'], ['user', 'Usuário', 'DOMINIO\\leitura'], ['password', 'Senha', '', 'secret'], ['repoWarn', 'Avisar repositório acima de (% usado)', '85'], ['insecure', 'Aceitar certificado autoassinado', '', 'check']]
    },
    asr: {
      help: 'Preenche o <b>Backup</b> com os cofres do <b>Recovery Services</b>: itens protegidos (último backup e saúde), jobs de backup do período, replicação do <b>Site Recovery</b> e o uso dos cofres. Use um <b>App Registration</b> com a role <code>Backup Reader</code> (ou <code>Reader</code>) nas assinaturas.',
      fields: [['tenantId', 'Tenant ID', ''], ['clientId', 'Client (application) ID', ''], ['clientSecret', 'Client secret', '', 'secret'], ['subscriptionIds', 'Subscription IDs (vazio = todas visíveis)', ''], ['vaults', 'Cofres (filtra pelo nome, opcional)', 'rsv-prd']],
      userHelp: 'Entre com a <b>sua conta Microsoft</b>. O book recebe só os cofres que ela pode ver: a role <code>Backup Reader</code> (ou <code>Reader</code>) nas assinaturas basta.',
      userFields: [USER_TENANT, ['subscriptionIds', 'Subscription IDs (vazio = todas visíveis)', ''], ['vaults', 'Cofres (filtra pelo nome, opcional)', 'rsv-prd'], USER_CLIENT]
    },
    crowdstrike: {
      help: 'Preenche <b>Vulnerabilidades</b> com os CVEs abertos do <b>Falcon Spotlight</b> (um por linha, com os hosts afetados). Crie um API client em <i>Support and resources › API clients and keys</i> com o escopo <code>Vulnerabilities: Read</code> (e <code>Hosts: Read</code>).',
      fields: [['cloud', 'Nuvem do Falcon (us-1, us-2, eu-1, gov-1)', 'us-1'], ['clientId', 'Client ID', ''], ['clientSecret', 'Client secret', '', 'secret'], ['hostGroup', 'Hosts / grupo (filtra pelo nome, opcional)', '']]
    },
    tenable: {
      help: 'Preenche <b>Vulnerabilidades</b> com o último scan concluído (ou o escolhido) do <b>Tenable Vulnerability Management</b> (<code>https://cloud.tenable.com</code>) ou de um <b>Nessus</b> (<code>https://nessus:8834</code>). As chaves ficam em <i>My Account › API Keys</i>.',
      fields: [['url', 'URL', 'https://cloud.tenable.com'], ['accessKey', 'Access key', '', 'secret'], ['secretKey', 'Secret key', '', 'secret'], ['scan', 'Scan (parte do nome; vazio = o último)', ''], ['insecure', 'Aceitar certificado autoassinado', '', 'check']]
    },
    securescore: {
      help: 'Preenche a <b>Segurança</b> do menu <b>Microsoft 365</b> com o bloco <b>Microsoft Secure Score</b> (pontuação, histórico e ações recomendadas) — só isso, sem acesso a licenças ou caixas. App Registration com a permissão de <b>aplicativo</b> <code>SecurityEvents.Read.All</code> e consentimento de administrador.',
      fields: [['tenantId', 'Tenant ID', ''], ['clientId', 'Client (application) ID', ''], ['clientSecret', 'Client secret', '', 'secret']],
      userHelp: 'Entre com a <b>sua conta Microsoft</b>. Ela precisa de uma função que veja o Secure Score no tenant do cliente (ex.: <b>Leitor de Segurança</b> ou <b>Leitor Global</b>). Na primeira vez, o tenant pode pedir a aprovação de um administrador.',
      userFields: [USER_TENANT, USER_CLIENT, ['userApproved', 'Usar só as permissões já aprovadas (se aparecer "Precisa de aprovação do administrador")', '', 'check']]
    },
    entra: {
      help: 'Preenche a <b>Segurança</b> do menu <b>Microsoft 365</b> com as identidades do <b>Entra ID</b>: contas sem MFA, contas sem login há N dias, convidados, administradores e usuários em risco. Permissões de <b>aplicativo</b>: <code>User.Read.All</code>, <code>Directory.Read.All</code>, <code>AuditLog.Read.All</code> e <code>UserAuthenticationMethod.Read.All</code> (+ <code>IdentityRiskyUser.Read.All</code> com Entra ID P2).',
      fields: [['tenantId', 'Tenant ID', ''], ['clientId', 'Client (application) ID', ''], ['clientSecret', 'Client secret', '', 'secret'], ['inactiveDays', 'Conta inativa: sem login há (dias)', '90']],
      userHelp: 'Entre com a <b>sua conta Microsoft</b>. Para trazer tudo (MFA, último login e usuários em risco), ela precisa da função <b>Leitor Global</b> ou <b>Leitor de Segurança</b> no tenant do cliente. Na primeira vez, o tenant pode pedir a aprovação de um administrador.',
      userFields: [USER_TENANT, ['inactiveDays', 'Conta inativa: sem login há (dias)', '90'], USER_CLIENT, ['userApproved', 'Usar só as permissões já aprovadas (se aparecer "Precisa de aprovação do administrador")', '', 'check']]
    },
    restapi: {
      help: 'Busca dados de <b>qualquer API REST</b> (ou de um arquivo JSON/CSV publicado por HTTP) e leva para o book. Na URL e no corpo dá para usar <code>{from}</code> e <code>{to}</code> (datas do período, AAAA-MM-DD), <code>{ano}</code> e <code>{mes}</code>. Use <b>⚡ Testar conexão</b> para ver os campos que a API devolve e depois diga, no <b>mapeamento</b>, qual campo vira qual coluna do book — uma linha por coluna: <code>Coluna do book = caminho.no.json</code>. Caminhos: <code>os.name</code>, <code>ips[0]</code>, <code>tags[*].nome</code> (todos da lista), um modelo <code>{nome} {sobrenome}</code> ou um texto fixo entre aspas. Mapeamento vazio = todos os campos.',
      fields: [['method', 'Método', '', 'select', [['GET', 'GET'], ['POST', 'POST']]], ['url', 'URL', 'https://api.empresa.com/v1/hosts?desde={from}'],
        ['auth', 'Autenticação', '', 'select', [['none', 'Nenhuma'], ['basic', 'Usuário e senha (Basic)'], ['bearer', 'Token (Bearer)'], ['header', 'Chave num cabeçalho (ex.: X-Api-Key)']]],
        ['user', 'Usuário (Basic)', ''], ['password', 'Senha (Basic)', '', 'secret'], ['headerName', 'Nome do cabeçalho da chave', 'X-Api-Key'], ['token', 'Token / chave', '', 'secret'],
        ['headers', 'Outros cabeçalhos (um por linha: Nome: valor)', 'Accept: application/json', 'area'], ['body', 'Corpo (só no POST)', '{ "de": "{from}", "ate": "{to}" }', 'area'],
        ['listPath', 'Onde está a lista na resposta (vazio = detecta)', 'data.items'], ['nextPath', 'Link da próxima página (opcional)', 'links.next'],
        ['dest', 'Para onde vai no book', '', 'select', [['raw', 'Tabela livre (menu e seção que você escolher)'], ['servers', 'Servidores (On-Premises)'], ['storage', 'Storage (On-Premises)'], ['network', 'Redes (On-Premises)'], ['vulns', 'Vulnerabilidades (Operações)']]],
        ['menu', 'Menu do book (vazio = o padrão do destino)', 'Integrações'], ['section', 'Seção (vazio = o padrão do destino)', 'Inventário'],
        ['mapping', 'Mapeamento — Coluna do book = campo da API (um por linha)', 'Name = hostname\nIP Address = network.ip\nOperating System = os.name', 'area'],
        ['insecure', 'Aceitar certificado autoassinado', '', 'check']]
    },
    defender: {
      help: 'Preenche <b>Vulnerabilidades</b> com os CVEs dos dispositivos do <b>Microsoft Defender for Endpoint</b> (gerenciamento de vulnerabilidades). Crie um <b>App Registration</b> com a permissão de <b>aplicativo</b> <code>Vulnerability.Read.All</code> da API <i>WindowsDefenderATP</i> e dê o consentimento de administrador. Para os CVEs das VMs pelo <b>Defender for Cloud</b>, use a conexão Azure com a opção Vulnerabilidades.',
      fields: [['tenantId', 'Tenant ID', ''], ['clientId', 'Client (application) ID', ''], ['clientSecret', 'Client secret', '', 'secret'], ['deviceGroup', 'Grupo de dispositivos (filtra pelo nome, opcional)', '']],
      userHelp: 'Entre com a <b>sua conta Microsoft</b>. Ela precisa ver os dispositivos e as vulnerabilidades no portal do Defender (ex.: <b>Leitor de Segurança</b>). Se o tenant recusar o aplicativo padrão, use o App Registration ou um "Client ID próprio" com a permissão delegada <code>Vulnerability.Read</code>.',
      userFields: [USER_TENANT, ['deviceGroup', 'Grupo de dispositivos (filtra pelo nome, opcional)', ''], USER_CLIENT]
    }
  };

  // várias contas por provedor: "aws" é a primeira, "aws~xyz" as demais (ex.: PRD e HML)
  const typeOf = (k) => String(k).split('~')[0];
  const accountsOf = (providers, p) => Object.keys(providers).filter((k) => k === p || k.startsWith(p + '~')).sort((a, b) => (a === p ? -1 : b === p ? 1 : 0));
  const accName = (providers, k) => {
    const cfg = providers[k] || {};
    if (cfg.name) return cfg.name;
    const list = accountsOf(providers, typeOf(k));
    return list.length > 1 ? 'Conta ' + (list.indexOf(k) + 1) : 'Principal';
  };
  const isOn = (cfg) => cfg && cfg.enabled !== false && Object.keys(cfg).filter((k) => k !== 'enabled' && k !== 'name' && k !== '_from' && cfg[k] !== '' && cfg[k] !== false).length > 0;

  // ── Importar arquivos de chave / credencial ─────────────────
  function parseKeyFile(name, text) {
    const out = {}; const t = text.replace(/^﻿/, '').trim();
    try {
      const j = JSON.parse(t);
      if (j.providers && typeof j.providers === 'object') return j.providers; // JSON com várias conexões
      if (j.type === 'service_account') out.gcp = { serviceAccountJson: t, projectIds: j.project_id || '' };
      else if (j.appId && j.password && j.tenant) out.azure = { clientId: j.appId, clientSecret: j.password, tenantId: j.tenant };
      else if (j.clientId && (j.clientSecret || j.secret) && (j.tenantId || j.tenant)) out.azure = { clientId: j.clientId, clientSecret: j.clientSecret || j.secret, tenantId: j.tenantId || j.tenant, subscriptionIds: j.subscriptionId || '' };
      else if (j.zabbix || /zabbix/i.test(j.url || '')) out.zabbix = Object.assign({ url: j.url, apiToken: j.apiToken || j.token }, j.zabbix || {});
      else if (j.wazuh) out.wazuh = j.wazuh;
      else if (j.defender) out.defender = j.defender;
      else if (j.m365) out.m365 = j.m365;
      else if (j.glpi || j.app_token || j.appToken && j.userToken) out.glpi = Object.assign({ url: j.url, appToken: j.app_token || j.appToken, userToken: j.user_token || j.userToken }, j.glpi || {});
      else if (j.AccessKeyId || j.accessKeyId) out.aws = { accessKeyId: j.AccessKeyId || j.accessKeyId, secretAccessKey: j.SecretAccessKey || j.secretAccessKey, sessionToken: j.SessionToken || j.sessionToken || '' };
      return out;
    } catch (e) { /* não é JSON */ }
    if (/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(t)) { out.oci = { keyPem: t }; return out; }
    const lines = t.split(/\r?\n/);
    if (/access key id/i.test(lines[0] || '')) {
      const head = BT.core.utils.parseCSV(lines[0])[0].map((x) => x.toLowerCase().trim());
      const row = BT.core.utils.parseCSV(lines.slice(1).join('\n'))[0] || [];
      out.aws = { accessKeyId: row[head.findIndex((x) => x.includes('access key id'))] || '', secretAccessKey: row[head.findIndex((x) => x.includes('secret'))] || '' };
      return out;
    }
    // INI (~/.aws/credentials ou ~/.oci/config): usa o primeiro profile
    const ini = {}; let sec = null;
    lines.forEach((l) => { l = l.trim(); const m = l.match(/^\[(.+)\]$/); if (m) { sec = ini[m[1]] = {}; return; } const kv = l.match(/^([^=#;]+?)\s*=\s*(.*)$/); if (kv && sec) sec[kv[1].trim()] = kv[2].trim(); });
    const first = Object.values(ini)[0] || {};
    if (first.aws_access_key_id) out.aws = { accessKeyId: first.aws_access_key_id, secretAccessKey: first.aws_secret_access_key || '', sessionToken: first.aws_session_token || '', regions: first.region || '' };
    if (first.tenancy && first.fingerprint) out.oci = { tenancy: first.tenancy, user: first.user, fingerprint: first.fingerprint, region: first.region, keyFile: first.key_file || '', configFile: '' };
    return out;
  }

  async function connections(clienteSlug, nome, startTab) {
    if (BT.api.mode !== 'server') return BT.ui.toast('Conexões exigem o servidor: rode "npm run dev".', { type: 'err', ms: 6000 });
    const data = await BT.api.getConnections(clienteSlug);
    data.nome = nome || data.nome || clienteSlug; data.providers = data.providers || {};
    let cur = typeOf(startTab || 'oci');
    let curKey = cur; // conta aberta dentro da aba
    // duas telas: a lista de conexões (com pesquisa) e o formulário da conexão clicada — evita mostrar tudo de uma vez
    let view = startTab ? 'form' : 'list';
    let q = ''; let catSel = ''; // filtro de categoria do catálogo ('' = todas)
    const tabs = h('div', { class: 'cx-list' });
    const form = h('div', { class: 'cx-form' });
    const result = h('div');
    const listView = h('div', { class: 'cx-list-view' });
    const countEl = h('span', { class: 'cx-list-count muted', 'aria-live': 'polite' });
    const formView = h('div', { class: 'cx-form-view' });
    const formHead = h('div', { class: 'cx-form-head' });
    const fold = (x) => String(x || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const summaryOf = (p) => {
      const keys = accountsOf(data.providers, p); const on = keys.filter((k) => isOn(data.providers[k]));
      return { on: on.length };
    };
    const openForm = (p) => { cur = p; curKey = p; view = 'form'; drawTabs(); drawForm(); showView(); };
    // conexões já configuradas, no topo (lista e formulário): um clique abre, sem rolar o catálogo procurando o ✓
    const cfgBar = h('div', { class: 'cx-configured' }); // uma só (fora das duas telas): logos SVG com gradiente não podem repetir id em parte escondida
    const drawConfigured = () => {
      const on = ORDER.filter((p) => summaryOf(p).on);
      [cfgBar].forEach((bar) => bar.replaceChildren(
        h('span', { class: 'cx-configured-lbl' }, on.length ? `✓ Configuradas (${on.length}):` : 'Nenhuma conexão configurada neste cliente ainda — escolha uma abaixo.'),
        ...on.map((p) => { const n = summaryOf(p).on; const ic = logoSvg(p, 16); return h('button', { type: 'button', class: 'cx-configured-i' + (view === 'form' && p === cur ? ' on' : ''), title: 'Abrir ' + P()[p].display, onclick: () => openForm(p) }, [ic, P()[p].label, n > 1 ? h('small', {}, ' ×' + n) : null]); })));
    };
    const drawTabs = () => {
      tabs.innerHTML = '';
      const words = fold(q).split(/\s+/).filter(Boolean);
      const hit = (p) => { const hay = fold([P()[p].label, P()[p].display, (CATS.find(([, ps]) => ps.includes(p)) || [''])[0], ...(BRAND[p] || []).slice(3)].join(' ')); return words.every((w) => hay.includes(w)); };
      let shown = 0;
      chips.querySelectorAll('[data-cat]').forEach((b) => { const on = b.dataset.cat === catSel; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
      // "Todas": uma grade só, em ordem de nome; com uma categoria escolhida, só as conexões dela (também em ordem de nome)
      const byName = (a, b) => P()[a].label.localeCompare(P()[b].label, 'pt-BR', { sensitivity: 'base' });
      const inCat = (p) => !catSel || (catSel === '__on' ? summaryOf(p).on > 0 : ((CATS.find(([label]) => label === catSel) || [, []])[1]).includes(p));
      const grid = h('div', { class: 'cx-grid', role: 'list' });
      ORDER.filter((p) => hit(p) && inCat(p)).sort(byName).forEach((p) => {
        shown++;
        const st = summaryOf(p); const b = BRAND[p] || [];
        grid.appendChild(h('button', { type: 'button', role: 'listitem', class: 'cx-card' + (st.on ? ' on' : ''), onclick: () => openForm(p), title: 'Configurar ' + P()[p].display }, [
          h('span', { class: 'cx-card-top' }, [logoSvg(p), h('span', { class: 'cx-card-name' }, [h('b', {}, P()[p].label), h('small', {}, b[3] || P()[p].display)])]),
          h('span', { class: 'cx-card-desc' }, b[4] || P()[p].display),
          h('span', { class: 'cx-card-foot' }, [
            h('span', { class: 'cx-row-st' + (st.on ? ' ok' : '') }, st.on ? `✓ ${st.on > 1 ? st.on + ' contas' : 'Conectado'}` : 'Não configurado'),
            h('span', { class: 'cx-card-go' }, st.on ? 'Editar ›' : 'Configurar ›')])]));
      });
      if (shown) tabs.appendChild(grid);
      countEl.textContent = `${ORDER.filter((p) => summaryOf(p).on).length} de ${ORDER.length} conectadas`;
      if (!shown) tabs.appendChild(h('div', { class: 'cx-help', style: { margin: '10px 4px' } }, q ? `Nenhuma conexão encontrada para "${q}"${catSel ? ' em ' + (catSel === '__on' ? 'Configuradas' : catSel) : ''}.` : catSel === '__on' ? 'Nenhuma conexão configurada ainda.' : 'Nenhuma conexão nesta categoria.'));
      drawConfigured();
      // formulário aberto: cabeçalho com o provedor e o estado
      const st = summaryOf(cur);
      formHead.replaceChildren(
        h('button', { type: 'button', class: 'btn btn-ghost btn-xs', onclick: () => { view = 'list'; drawTabs(); showView(); } }, '← Todas as conexões'),
        h('span', { class: 'cx-form-title' }, [logoSvg(cur, 30), h('span', {}, [h('b', {}, P()[cur].display), BRAND[cur] ? h('small', {}, BRAND[cur][4]) : null])]),
        h('span', { class: 'cx-row-st' + (st.on ? ' ok' : '') }, st.on ? '✓ Conectado' : 'Não configurado'));
    };
    const search = h('input', { class: 'inp cx-search', type: 'search', placeholder: '🔎 Pesquisar conexão (ex.: firewall, backup, aws, zabbix)', 'aria-label': 'Pesquisar conexão', oninput: (e) => { q = e.target.value; drawTabs(); } });
    // filtros por categoria ao lado da pesquisa (Todas, Cloud, On-premises, Network, Backup, Monitoramento, Infosec…)
    const chips = h('div', { class: 'cx-chips', role: 'group', 'aria-label': 'Filtrar por categoria' },
      [['', '✦ Todas'], ['__on', '✓ Configuradas'], ...CATS.map(([label]) => [label, CAT_CHIP[label] || label])].map(([k, t]) => h('button', { type: 'button', class: 'cx-chip' + (k === catSel ? ' on' : ''), 'data-cat': k, 'aria-pressed': String(k === catSel), onclick: () => { catSel = k; drawTabs(); } }, t)));
    let testBtn = null;
    const showView = () => {
      listView.hidden = view !== 'list'; formView.hidden = view !== 'form';
      if (testBtn) testBtn.hidden = view !== 'form';
      if (view === 'list') setTimeout(() => search.focus(), 0);
    };
    const drawForm = () => {
      drawFormAgain = drawForm;
      if (!data.providers[curKey]) curKey = cur;
      const cfg = data.providers[curKey] = data.providers[curKey] || { enabled: false };
      // SNMP: linhas antigas (endereço ; nome ; localidade ; fabricante ; comunidade) passam para a ordem nova
      // (endereço ; nome ; comunidade ; localidade ; fabricante) — vale ao Salvar
      if (cur === 'snmp' && cfg.layout !== '2') { if (cfg.devices) cfg.devices = snmpLayout2(cfg.devices); cfg.layout = '2'; }
      result.innerHTML = ''; form.innerHTML = '';
      // contas deste provedor: escolher, adicionar, renomear, remover
      const keys = accountsOf(data.providers, cur);
      const addAccount = () => {
        const k = cur + '~' + Math.random().toString(36).slice(2, 8);
        data.providers[k] = { enabled: true, name: 'Conta ' + (keys.length + 1) };
        curKey = k; drawTabs(); drawForm();
      };
      const removeAccount = async () => {
        const name = accName(data.providers, curKey);
        if (!(await BT.ui.modal.confirm(`Remover a conta "${name}" de ${P()[cur].label}? As credenciais dela são apagadas ao salvar.`, { okText: 'Remover', danger: true, title: 'Remover conta' }))) return;
        const rest = keys.filter((k) => k !== curKey);
        if (curKey === cur && rest.length) {
          // a primeira conta saiu: a próxima assume a chave principal e leva os segredos junto
          const next = rest[0];
          data.providers[cur] = Object.assign({}, data.providers[next], { _from: data.providers[next]._from || next });
          delete data.providers[next];
        } else if (curKey === cur) data.providers[cur] = { enabled: false };
        else delete data.providers[curKey];
        curKey = cur; drawTabs(); drawForm();
      };
      const onLabel = () => `Ativar ${P()[cur].label}${keys.length > 1 ? ' · ' + accName(data.providers, curKey) : ''} para este cliente`;
      form.appendChild(h('div', { class: 'cx-accounts' }, [
        h('span', { class: 'lbl' }, 'Contas'),
        ...keys.map((k) => h('button', { class: 'btn btn-xs ' + (k === curKey ? 'btn-primary' : 'btn-sec'), onclick: () => { curKey = k; drawForm(); } }, [h('span', { class: 'dot' + (isOn(data.providers[k]) ? ' ok' : '') }), h('span', { class: 'acc-name' }, accName(data.providers, k))])),
        h('button', { class: 'btn btn-ghost btn-xs', title: 'Adicionar outra conta deste provedor (ex.: PRD e HML)', onclick: addAccount }, '＋ Adicionar conta')
      ]));
      form.appendChild(h('div', { class: 'cx-account-row' }, [
        h('div', { class: 'fd' }, [h('label', {}, 'Nome da conta (aparece no book)'), h('input', { class: 'inp', value: cfg.name || '', placeholder: 'ex.: PRD, HML', oninput: (e) => { cfg.name = e.target.value.trim(); const b = form.querySelector('.cx-accounts .btn-primary .acc-name'); if (b) b.textContent = accName(data.providers, curKey); const t = form.querySelector('.acc-on'); if (t) t.textContent = onLabel(); } })]),
        h('button', { class: 'btn btn-ghost btn-xs btn-del', title: 'Remover esta conta', onclick: removeAccount }, '🗑 Remover conta')
      ]));
      const F = FORMS[cur]; const userMode = F.userMode || 'user'; const asUser = !!F.userFields && cfg.authMode === userMode;
      const modes = F.modes || [['', '🔑 App Registration'], ['user', '👤 Minha conta Microsoft']];
      const on = h('input', { type: 'checkbox', checked: isOn(cfg), onchange: (e) => { cfg.enabled = e.target.checked; drawTabs(); } });
      const touch = () => { if (cfg.enabled === false || !on.checked) { cfg.enabled = true; on.checked = true; drawTabs(); } };
      const fieldsBox = (list) => h('div', { class: 'fg fg2' }, list.map(([k, label, ph, type, opts]) => {
        if (type === 'select') return h('div', { class: 'fd' }, [h('label', {}, label), h('select', { class: 'inp', onchange: (e) => { cfg[k] = e.target.value; touch(); if (onSelect[typeOf(cur)]) onSelect[typeOf(cur)](k, cfg); } },
          opts.map(([v, l]) => h('option', { value: v, selected: (cfg[k] || opts[0][0]) === v }, l)))]);
        if (type === 'check') return h('label', { class: 'switch span-all' }, [h('input', { type: 'checkbox', checked: !!cfg[k], onchange: (e) => { cfg[k] = e.target.checked; touch(); } }), label]);
        return h('div', { class: 'fd' + (type === 'area' ? ' span-all' : '') }, [
          h('label', {}, label),
          type === 'area' ? h('textarea', { class: 'inp', placeholder: ph, oninput: (e) => { cfg[k] = e.target.value; touch(); } }, cfg[k] || '')
            : h('input', { class: 'inp', type: type === 'secret' ? 'password' : 'text', value: cfg[k] || '', placeholder: ph, autocomplete: 'off', oninput: (e) => { cfg[k] = e.target.value; touch(); } })
        ]);
      }));
      form.append(
        F.userFields ? h('div', { class: 'cx-mode', role: 'group', 'aria-label': 'Como conectar' }, modes.map(([v, l]) =>
          h('button', { class: 'btn btn-xs ' + (asUser === (v === userMode) ? 'btn-primary' : 'btn-sec'), 'aria-pressed': String(asUser === (v === userMode)), onclick: () => { if (v) cfg.authMode = v; else delete cfg.authMode; drawForm(); } }, l))) : '',
        h('div', { class: 'cx-help', html: asUser ? F.userHelp : F.help }),
        h('label', { class: 'switch', style: { marginBottom: '12px' } }, [on, h('span', { class: 'acc-on' }, onLabel())]),
        fieldsBox((asUser ? F.userFields : F.fields).filter(([k]) => !ADV.includes(k))),
        asUser ? (userMode === 'browser' ? glpiBox(cfg, curKey, touch) : msBox(cfg, curKey, touch)) : '',
        asUser ? fieldsBox(F.userFields.filter(([k]) => ADV.includes(k))) : ''
      );
    };
    /**
     * GLPI pela sessão do navegador. Duas formas:
     *  · app local: "Entrar no GLPI" abre uma janela dedicada; o Book Técnico pega os chamados e guarda a sessão (server/cloud/glpi-login.js);
     *  · qualquer lugar: o favorito "Book Técnico ← GLPI" clicado numa aba do GLPI já logada (server/cloud/glpi-browser.js).
     */
    let glpiPoll = 0;
    function glpiBox(cfg, key, touch) {
      clearTimeout(glpiPoll);
      const box = h('div', { class: 'cx-ms cx-glpi', 'aria-live': 'polite' });
      const when = (t) => new Date(t).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
      let lastAt = null, loginAt = null;
      const status = h('div'), loginLine = h('div'), sessLine = h('div');
      const drawLast = (last) => {
        lastAt = last ? last.at : null;
        status.replaceChildren(last ? h('div', { class: 'cx-ms-on' }, ['✓ ', h('b', {}, `${last.count} chamado(s)`), ` recebidos em ${when(last.at)}`])
          : h('div', {}, 'Ainda não chegou nada do GLPI.'));
      };
      const ICON = { waiting: '⏳', ok: '✓', error: '✕', cancelled: '✕' };
      const drawLogin = (st) => {
        loginAt = st ? st.at : null;
        loginLine.replaceChildren(st && st.state && st.state !== 'idle' ? h('div', { class: 'cx-result ' + (st.state === 'ok' ? 'ok' : st.state === 'waiting' ? '' : 'err') }, `${ICON[st.state] || ''} ${st.message || ''}`) : '');
      };
      const drawSess = (sess, info) => sessLine.replaceChildren(sess
        ? h('div', { class: 'cx-ms-row' }, [h('span', { class: 'cx-ms-on' }, ['🔐 Sessão do GLPI guardada em ', when(sess.at), h('span', { class: 'muted' }, ' · cada sincronização busca os chamados de novo com ela')]),
          h('button', { class: 'btn btn-ghost btn-xs', title: 'Apaga a sessão guardada (e, no app local, o perfil da janela de login)', onclick: async () => {
            try { await BT.api.glpiLogout(clienteSlug, key); drawSess(null, info); BT.ui.toast('Sessão do GLPI apagada.', { type: 'ok' }); } catch (e) { BT.ui.toast(e.message, { type: 'err' }); }
          } }, 'Esquecer sessão')])
        : info && info.ok ? h('div', { class: 'muted' }, 'Nenhuma sessão guardada. Depois do login, as sincronizações usam a sessão até ela expirar; aí é só entrar de novo.') : h('div', { class: 'muted' }, 'Nenhuma sessão guardada.'));
      const bookmarkletPart = (r) => {
        const link = h('a', { class: 'btn btn-sec btn-sm cx-bookmarklet', href: r.code, title: 'Arraste para a barra de favoritos', onclick: (e) => { e.preventDefault(); BT.ui.toast('Arraste este botão para a barra de favoritos e clique nele na aba do GLPI.', { ms: 5000 }); } }, `📥 Book Técnico ← GLPI (${data.nome})`);
        return [
          h('ol', { class: 'cx-steps' }, [
            h('li', {}, ['Arraste o botão para a barra de favoritos (', h('kbd', {}, 'Ctrl+Shift+B'), ' mostra a barra): ', link]),
            h('li', {}, ['Abra o GLPI e entre normalmente: ', h('a', { class: 'cx-link', href: /^https?:\/\//i.test(cfg.url || '') ? cfg.url : r.glpi, target: '_blank', rel: 'noopener noreferrer' }, cfg.url || r.glpi)]),
            h('li', {}, 'Na aba do GLPI, clique no favorito. Uma janelinha do Book Técnico mostra quantos chamados chegaram.'),
            h('li', {}, 'Volte aqui e sincronize (📥 Importar › 🔄 Sincronizar).')]),
          h('div', { class: 'cx-ms-row' }, [h('button', { class: 'btn btn-ghost btn-xs', onclick: () => navigator.clipboard.writeText(r.code).then(() => BT.ui.toast('Código do favorito copiado ✓ — crie um favorito e cole no endereço (URL).', { type: 'ok', ms: 6000 }), () => {}) }, '📋 Copiar código do favorito')]),
          h('div', { class: 'cx-help', style: { margin: '4px 0 0' } }, '🔒 O favorito só funciona para este cliente e esta conexão. A janelinha só aceita dados vindos do endereço do GLPI acima. Se o GLPI abrir por outro endereço, corrija a URL e arraste o favorito de novo.')];
      };
      /** Como no glpi2people: o valor do cabeçalho Cookie copiado do F12 (inclui os cookies HttpOnly), validado exportando os chamados. */
      const cookiePart = (r) => {
        const ta = h('textarea', { class: 'inp cx-cookie', rows: 3, placeholder: 'cole aqui o valor de Cookie (ex.: glpi_8ac3…=abc123; …)', autocomplete: 'off', spellcheck: 'false' });
        const msg = h('div');
        const go = h('button', { class: 'btn btn-primary btn-sm', onclick: async () => {
          go.disabled = true; msg.replaceChildren(h('div', { class: 'cx-result' }, '⏳ Testando a sessão e exportando os chamados…'));
          try {
            if (!cfg.url) throw new Error('Informe a URL do GLPI acima.');
            touch(); await save();
            const x = await BT.api.glpiCookie(clienteSlug, key, ta.value);
            ta.value = '';
            msg.replaceChildren(h('div', { class: 'cx-result ok' }, `✓ Sessão aceita: ${x.count} chamado(s) recebidos.`));
            const y = await BT.api.glpiBookmarklet(clienteSlug, key); drawLast(y.last); drawSess(y.session, y.window);
          } catch (e) { msg.replaceChildren(h('div', { class: 'cx-result err' }, '✕ ' + e.message)); }
          finally { go.disabled = false; }
        } }, '🍪 Usar esta sessão');
        const glpi = /^https?:\/\//i.test(cfg.url || '') ? cfg.url : r.glpi;
        return [
          h('ol', { class: 'cx-steps' }, [
            h('li', {}, ['Abra o GLPI logado: ', h('a', { class: 'cx-link', href: glpi, target: '_blank', rel: 'noopener noreferrer' }, glpi), ' e aperte ', h('kbd', {}, 'F12'), ' › aba ', h('b', {}, 'Rede'), ' (Network).']),
            h('li', {}, ['Recarregue a página (', h('kbd', {}, 'F5'), ') e clique na primeira requisição do endereço do GLPI.']),
            h('li', {}, ['Em ', h('b', {}, 'Cabeçalhos de solicitação'), ' (Request Headers), copie o valor inteiro de ', h('b', {}, 'Cookie'), ' e cole aqui:'])]),
          ta, h('div', { class: 'cx-ms-row' }, [go]), msg,
          h('div', { class: 'cx-help', style: { margin: '4px 0 0' } }, '🔒 A sessão fica só no servidor (fora dos backups) e nunca volta para o navegador. Ela vale até o GLPI encerrar a sessão; aí a sincronização avisa e é só colar de novo.')];
      };
      const login = async (btn) => {
        btn.disabled = true;
        try {
          if (!cfg.url) throw new Error('Informe a URL do GLPI acima.');
          touch(); await save();
          drawLogin(await BT.api.glpiLogin(clienteSlug, key));
          clearTimeout(glpiPoll); glpiPoll = setTimeout(tick, 1500);
        } catch (e) { drawLogin({ state: 'error', message: e.message, at: Date.now() }); }
        finally { btn.disabled = false; }
      };
      // já salva neste modo: mostra direto; senão, o botão salva e gera
      const draw = async (saveFirst) => {
        let r;
        try {
          if (saveFirst) { if (!cfg.url) throw new Error('Informe a URL do GLPI acima.'); touch(); await save(); }
          r = await BT.api.glpiBookmarklet(clienteSlug, key);
        } catch (e) {
          box.replaceChildren(h('div', { class: 'cx-ms-row' }, [h('button', { class: 'btn btn-primary btn-sm', onclick: () => draw(true) }, '💾 Salvar e continuar')]),
            saveFirst ? h('div', { class: 'cx-result err' }, '✕ ' + e.message) : h('div', { class: 'muted' }, 'Informe a URL do GLPI e clique no botão: ele salva a conexão e mostra como trazer os chamados.'));
          return;
        }
        drawLast(r.last); drawLogin(r.login); drawSess(r.session, r.window);
        const more = (label, parts) => h('details', { class: 'cx-more' }, [h('summary', {}, label), ...parts]);
        if (r.window && r.window.ok) { // app local: a janela dedicada; colar o cookie e o favorito como alternativas
          const btn = h('button', { class: 'btn btn-primary btn-sm', onclick: () => login(btn) }, r.session ? '🔐 Entrar no GLPI de novo' : '🔐 Entrar no GLPI');
          box.replaceChildren(
            h('div', { class: 'cx-ms-row' }, [btn, h('span', { class: 'muted' }, 'Abre uma janela só do GLPI. Entre normalmente (SSO, MFA…): ela fecha sozinha e os chamados chegam aqui.')]),
            loginLine, sessLine, status,
            more('Outra forma: colar o cookie da sessão', cookiePart(r)),
            more('Outra forma: favorito numa aba do navegador', bookmarkletPart(r)));
        } else { // servidor: colar o cookie (como no glpi2people); o favorito fica como alternativa
          box.replaceChildren(h('div', { class: 'cx-glpi-hd' }, '🍪 Sessão do GLPI (cookie)'), ...cookiePart(r), sessLine, status,
            more('Outra forma: favorito numa aba do navegador', bookmarkletPart(r)));
        }
        glpiPoll = setTimeout(tick, 4000);
      };
      // atualiza sozinho: login em andamento (mais rápido) e entregas do favorito
      const tick = async () => {
        if (!box.isConnected) return;
        let x = null;
        try {
          x = await BT.api.glpiBookmarklet(clienteSlug, key);
          if (x.login && x.login.at !== loginAt) { drawLogin(x.login); if (x.login.state === 'ok') drawSess(x.session, x.window); }
          if (x.last && x.last.at !== lastAt) { drawLast(x.last); BT.ui.toast(`GLPI: ${x.last.count} chamado(s) recebidos ✓`, { type: 'ok' }); }
        } catch (e) { /* tenta de novo */ }
        glpiPoll = setTimeout(tick, x && x.login && x.login.state === 'waiting' ? 1500 : 4000);
      };
      draw(false);
      return box;
    }
    /** "Minha conta Microsoft": entrar, quem está conectado e sair. A senha só é digitada na página da Microsoft. */
    let msRun = null; // login em andamento
    const stopMs = (cancel) => { if (!msRun) return; clearTimeout(msRun.timer); if (cancel) BT.api.msCancel(msRun.id).catch(() => {}); msRun = null; };
    // fornecedor do login da pessoa: Microsoft (Azure, M365, Entra…), AWS (Identity Center) ou Oracle (OCI)
    const SIGNIN = {
      ms: { who: 'Microsoft', btn: 'Entrar com a Microsoft', swap: 'Trocar de conta Microsoft', logo: '<svg width="16" height="16" viewBox="0 0 21 21"><rect x="1" y="1" width="9" height="9" fill="#f25022"/><rect x="11" y="1" width="9" height="9" fill="#7fba00"/><rect x="1" y="11" width="9" height="9" fill="#00a4ef"/><rect x="11" y="11" width="9" height="9" fill="#ffb900"/></svg>' },
      aws: { who: 'AWS', btn: 'Entrar com a AWS', swap: 'Trocar de conta AWS', code: true, logo: '<svg width="22" height="14" viewBox="0 0 44 26"><text x="1" y="14" font-family="Arial,Helvetica,sans-serif" font-weight="700" font-size="15" fill="#232f3e">aws</text><path d="M3 19c11 6 25 6 36 0" stroke="#ff9900" stroke-width="2.6" fill="none" stroke-linecap="round"/><path d="M35 16.5l4.5 2.4-3.2 3.8" stroke="#ff9900" stroke-width="2.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>' },
      oci: { who: 'Oracle', btn: 'Entrar com a Oracle', swap: 'Trocar de conta Oracle', local: true, logo: '<svg width="22" height="14" viewBox="0 0 44 28"><rect x="3" y="4" width="38" height="20" rx="10" fill="none" stroke="#c74634" stroke-width="5"/></svg>' }
    };
    function msBox(cfg, key, touch) {
      stopMs(true);
      const V = SIGNIN[typeOf(key)] || SIGNIN.ms;
      const box = h('div', { class: 'cx-ms', 'aria-live': 'polite' });
      const alive = () => box.isConnected;
      const show = (...kids) => { box.innerHTML = ''; box.append(...kids.filter(Boolean)); };
      const fail = (msg) => { draw().then(() => alive() && box.append(h('div', { class: 'cx-result err' }, '✕ ' + msg))); };
      const login = async (mode) => {
        stopMs(true); touch();
        cfg.msSession = cfg.msSession || Math.random().toString(36).slice(2, 12);
        // a aba abre já no clique (depois da resposta o navegador bloquearia); com código, abre na página do código
        const tab = window.open('', '_blank');
        show(h('div', {}, `Abrindo o login da ${V.who}…`));
        try {
          await save();
          const r = await BT.api.msLogin(clienteSlug, key, mode);
          if (!alive()) { if (tab) tab.close(); BT.api.msCancel(r.id).catch(() => {}); return; }
          if (tab) { try { tab.opener = null; } catch (e) { /* já separada */ } tab.location.href = r.url; }
          if (r.code && navigator.clipboard) navigator.clipboard.writeText(r.code).then(() => BT.ui.toast(`Código copiado ✓ — confira na página da ${V.who}`, { type: 'ok', ms: 5000 }), () => {});
          const run = msRun = { id: r.id, timer: 0 };
          show(
            r.code ? h('div', {}, ['1. Código (já copiado): ', h('b', { class: 'cx-code' }, r.code), ' ', h('button', { class: 'btn btn-sec btn-xs', onclick: () => navigator.clipboard.writeText(r.code).then(() => BT.ui.toast('Código copiado ✓', { type: 'ok' }), () => {}) }, '📋 Copiar')]) : h('div', {}, 'Conclua o login na aba da Microsoft que abriu.'),
            h('div', {}, [r.code ? (V.code ? `2. Na aba da ${V.who} que abriu, confira se o código é o mesmo, entre com a sua conta e permita o acesso. ` : `2. Na aba da ${V.who} que abriu, cole o código e entre com a sua conta. `) : 'Não abriu? ', h('a', { class: 'cx-link', href: r.url, target: '_blank', rel: 'noopener noreferrer' }, r.code ? 'A aba não abriu? Clique aqui' : 'Abrir a página de login')]),
            h('div', { class: 'cx-ms-row' }, [h('span', { class: 'muted' }, '⏳ Esperando o login…'), h('button', { class: 'btn btn-ghost btn-xs', onclick: () => { stopMs(true); draw(); } }, 'Cancelar')]));
          const tick = async () => {
            if (msRun !== run) return;
            if (!alive()) return stopMs(true);
            let s; try { s = await BT.api.msStatus(r.id); } catch (e) { s = { status: 'pending' }; }
            if (msRun !== run) return;
            if (s.status === 'pending') { run.timer = setTimeout(tick, 2000); return; }
            msRun = null;
            if (s.status === 'ok') { draw(); BT.ui.toast(`Conectado como ${s.user} ✓`, { type: 'ok' }); } else fail(s.error);
          };
          run.timer = setTimeout(tick, 2000);
        } catch (e) { if (tab) tab.close(); fail(e.message); }
      };
      const draw = async () => {
        let s; try { s = await BT.api.msSession(clienteSlug, key); } catch (e) { s = { session: null, allowed: true, browser: false }; }
        if (!s.allowed) return show(h('div', {}, `Entre no Book Técnico (login do app) para usar a sua conta ${V.who}.`));
        if (V.local && !s.browser) return show(h('div', { class: 'cx-help', style: { margin: 0 } }, '🖥️ O login da Oracle pelo navegador só funciona no Book Técnico aberto neste mesmo computador (app local): a Oracle devolve a sessão para http://localhost:8181. Aqui no site, use a 🔑 Chave de API.'));
        // botão no padrão "Entrar com a Microsoft": na mesma máquina, a página de login direto; no site, com o código
        // (a aba da Microsoft abre e o código já vai copiado). Nenhum cadastro no Entra ID é preciso.
        const msLogo = () => { const sp = h('span', { class: 'ms-logo', 'aria-hidden': 'true' }); sp.innerHTML = V.logo; return sp; };
        const btns = [h('button', { class: 'btn btn-sm ms-signin', onclick: () => login(V.code ? 'code' : V.local || s.browser ? 'browser' : 'code') }, [msLogo(), s.session ? V.swap : V.btn]),
          s.browser && !V.code && !V.local ? h('button', { class: 'btn btn-sm btn-ghost', title: 'Para quando a aba de login não abre', onclick: () => login('code') }, 'Entrar com código') : null,
          s.session ? h('button', { class: 'btn btn-danger btn-sm', onclick: async () => { try { await BT.api.msLogout(clienteSlug, key); } catch (e) { BT.ui.toast(e.message, { type: 'err' }); } draw(); } }, 'Sair') : null].filter(Boolean);
        show(
          s.session ? h('div', { class: 'cx-ms-on' }, ['✓ Conectado como ', h('b', {}, s.session.user), s.session.tenant ? h('span', { class: 'muted', title: s.session.tenant }, ' · ' + (V.local ? 'tenancy …' + String(s.session.tenant).slice(-10) : 'tenant ' + s.session.tenant)) : null]) : h('div', {}, 'Você ainda não entrou nesta conexão.'),
          h('div', { class: 'cx-ms-row' }, btns),
          h('div', { class: 'cx-help', style: { margin: '8px 0 0' } }, s.keeps
            ? `🔒 A senha só é digitada na página da ${V.who}. A sessão fica neste computador, protegida pelo Windows, e não vai para o banco de books.`
            : s.perBrowser ? `🔒 A senha só é digitada na página da ${V.who}. A sessão fica só neste navegador (outra pessoa ou outro navegador precisa entrar de novo) e vale até ela vencer ou o servidor reiniciar. Os books automáticos não usam essa sessão.`
            : `🔒 A senha só é digitada na página da ${V.who}. A sessão é só sua e vale até ela vencer ou o servidor reiniciar. Os books automáticos não usam essa sessão.`));
      };
      draw();
      return box;
    }
    const fileIn = h('input', { type: 'file', multiple: true, hidden: true, accept: '.json,.csv,.pem,.txt,.ini,.config,*', onchange: async (e) => {
      const got = [];
      for (const f of e.target.files) {
        try {
          const parsed = parseKeyFile(f.name, await BT.core.utils.readAsText(f));
          // conta de serviço do Google com a aba do Google Workspace aberta: é dela, não do GCP
          if (cur === 'gws' && parsed.gcp && parsed.gcp.serviceAccountJson) { parsed.gws = { serviceAccountJson: parsed.gcp.serviceAccountJson }; delete parsed.gcp; }
          Object.entries(parsed).forEach(([p, cfg]) => { if (!FORMS[typeOf(p)]) return; const k = p.includes('~') ? p : (p === cur ? curKey : p); data.providers[k] = Object.assign({}, data.providers[k] || {}, cfg, { enabled: true }); got.push(P()[typeOf(p)].label); });
        } catch (err) { console.warn(err); }
      }
      e.target.value = '';
      if (!got.length) return BT.ui.toast('Nenhuma credencial reconhecida nos arquivos.', { type: 'err' });
      const nc = ORDER.find((p) => got.includes(P()[p].label)) || cur; if (nc !== cur) { cur = nc; curKey = nc; }
      view = 'form'; drawTabs(); drawForm(); showView();
      BT.ui.toast(`Chaves importadas: ${[...new Set(got)].join(', ')} — confira e clique em Salvar.`, { type: 'ok', ms: 6000 });
    } });
    const save = async () => { await BT.api.saveConnections(clienteSlug, data); drawTabs(); };
    const test = async () => {
      result.innerHTML = '<div class="cx-result">Testando…</div>';
      try { await save(); const r = await BT.api.cloudTest(clienteSlug, curKey); result.innerHTML = ''; result.appendChild(h('div', { class: 'cx-result ' + (r.ok ? 'ok' : 'err') }, (r.ok ? '✓ ' : '✕ ') + r.message));
        // API genérica: os campos que vieram viram linhas do mapeamento num clique
        if (r.ok && typeOf(curKey) === 'restapi' && r.fields && r.fields.length) {
          const cfg = data.providers[curKey];
          result.appendChild(h('button', { type: 'button', class: 'btn btn-ghost btn-xs', style: { marginTop: '6px' }, onclick: () => {
            const lines = String(cfg.mapping || '').split(/\r?\n/).filter((l) => l.trim());
            const used = new Set();
            lines.forEach((l) => { const v = (l.match(/=|->/) ? l.split(/=|->/).slice(1).join('=') : l.split(':').slice(1).join(':')).trim(); if (!v) return; used.add(v); (v.match(/\{([^}]+)\}/g) || []).forEach((x) => used.add(x.slice(1, -1).trim())); });
            // linhas do modelo ainda sem campo ("Name = ") ficam; os campos novos entram com o próprio nome como coluna
            cfg.mapping = [...lines, ...r.fields.filter((f) => !used.has(f)).map((f) => `${f} = ${f}`)].join('\n'); drawForm();
          } }, '↓ Pôr esses campos no mapeamento'));
        } }
      catch (e) { result.innerHTML = ''; result.appendChild(h('div', { class: 'cx-result err' }, '✕ ' + e.message)); }
    };
    drawTabs(); drawForm();
    listView.append(
      h('div', { class: 'cx-list-top' }, [search, countEl]),
      chips,
      tabs,
      h('div', { class: 'cx-import' }, [
        h('button', { class: 'btn btn-sec btn-xs', onclick: () => fileIn.click() }, '📥 Importar chaves (arquivos)'),
        h('span', { class: 'cx-help', style: { margin: 0 } }, '~/.oci/config, .pem, CSV de access key da AWS, ~/.aws/credentials, JSON da conta de serviço GCP, JSON do service principal Azure'), fileIn]));
    formView.append(formHead, form, result);
    testBtn = h('button', { class: 'btn btn-ghost btn-sm', onclick: test }, '⚡ Testar conexão');
    showView();
    const m = BT.ui.modal.open({
      title: BT.editor.client.title({ slug: clienteSlug, nome: data.nome }), size: 'lg cl-win',
      body: [BT.editor.client.bar({ slug: clienteSlug, nome: data.nome }, 'conn'), cfgBar, listView, formView,
        h('div', { class: 'cx-help', style: { marginTop: '12px' } }, '🔒 As credenciais ficam apenas no servidor (pasta data/connections). O navegador recebe os segredos mascarados.')],
      footer: [testBtn, h('span', { class: 'spacer' }),
        h('button', { class: 'btn btn-ghost btn-sm', onclick: () => m.close() }, 'Fechar'),
        h('button', { class: 'btn btn-primary btn-sm', onclick: async () => { await save(); m.close(); BT.ui.toast('Conexões salvas ✓', { type: 'ok' }); } }, 'Salvar')]
    });
  }

  // ── Vulnerabilidades (CVEs): mesmo formato para clouds, Wazuh e Defender ──
  const VSEV = BT.data.levels.labeled('vulns'); // lista única: js/data/levels.js
  /** sh: sheet "vulns" (uma linha por CVE) → indicadores + gráfico por severidade e a planilha, em Operações › Vulnerabilidades. */
  function vulnItems(sh, { provider, account = '', primary, label, key, severities }) {
    const sevs = severities && severities.length ? severities : ['Crítica', 'Alta'];
    const rows = sh.rows.filter((r) => sevs.includes(r['Severidade']) || (!r['Severidade'] && sevs.includes('Informativa')));
    const count = (s) => rows.filter((r) => r['Severidade'] === s).length;
    const hosts = new Set(rows.flatMap((r) => String(r['Sistemas afetados'] || '').replace(/^\d+ — /, '').replace(/ \+\d+$/, '').split(', ').filter(Boolean)));
    const shown = VSEV.filter(([s]) => sevs.includes(s));
    const source = (sh.summary && sh.summary.source) || label;
    const base = { api: true, include: true, provider, account, primary, global: true, groupHint: 'opera', dest: '', newTitle: '', how: 'new', note: '', destTitle: 'Vulnerabilidades', newTitleHint: 'Vulnerabilidades' };
    const items = [Object.assign({}, base, {
      id: BT.uid('zi'), kind: 'blocks', path: `${label} · Vulnerabilidades: indicadores e gráfico`, origin: 'vulns-' + key, entry: { name: 'Vulnerabilidades' },
      blocks: [
        { type: 'kpi', data: { title: `Vulnerabilidades — ${source}`, items: [{ label: 'CVEs', value: String(rows.length) }, ...shown.map(([s]) => ({ label: s, value: String(count(s)) })), { label: 'Sistemas afetados', value: String(hosts.size) }] } },
        { type: 'chart', data: { title: `CVEs por severidade — ${source}`, kind: 'donut', source: 'manual', labels: shown.map(([s]) => s), series: [{ name: 'CVEs', values: shown.map(([s]) => count(s)) }], table: {}, showValues: true, legend: true, height: 220, unit: '' } }
      ]
    })];
    if (rows.length) items.push(Object.assign({}, base, {
      id: BT.uid('zi'), kind: 'data', path: `${label} · ${sh.name} (${rows.length} CVE${rows.length !== 1 ? 's' : ''})`, tokens: [], entry: { name: 'Vulnerabilidades', path: '' }, forceMapper: 'raw',
      parsed: { name: sh.name, sheets: [{ name: sh.name, fields: sh.fields, rows, aoa: [] }] }
    }));
    return items;
  }

  // ── Itens de revisão a partir das ferramentas ───────────────
  function toolItems(p, res, opts = {}) {
    const items = [];
    const base = { api: true, include: true, provider: p, dest: '', newTitle: '', how: 'new', note: '', groupHint: 'opera' };
    const dataItem = (sheet, destTitle, newTitleHint, label) => Object.assign({}, base, {
      id: BT.uid('zi'), kind: 'data', path: `${P()[p].label} · ${label}`, tokens: [], entry: { name: label, path: '' }, destTitle, newTitleHint, forceMapper: 'raw', periodLabel: res.summary.periodLabel,
      parsed: { name: sheet.name, sheets: [{ name: sheet.name, fields: sheet.fields, rows: sheet.rows, aoa: [] }] }
    });
    const chart = (title, kind, labels, series, extra = {}) => ({ type: 'chart', data: Object.assign({ title, kind, source: 'manual', labels, series, table: {}, showValues: true, legend: true, height: 240, unit: '' }, extra) });
    if (p === 'zabbix') {
      const z = res.summary;
      const SEV = ['Não class.', 'Info', 'Warning', 'Average', 'High', 'Disaster'];
      const sevIdx = [5, 4, 3, 2, 1, 0].filter((i) => z.bySeverity[i]);
      items.push(Object.assign({}, base, {
        id: BT.uid('zi'), kind: 'blocks', path: 'Zabbix · Relatório de capacidade + gráficos', destTitle: 'Capacidade', origin: 'zabbix-capacity', entry: { name: 'Capacidade' },
        blocks: [
          { type: 'monitor', data: { title: '', z, resumo: '', show: {} } },
          chart(`Alertas por dia (${z.periodLabel})`, 'line', z.perDay.map((d) => d.label), [{ name: 'CPU', values: z.perDay.map((d) => d.cpu) }, { name: 'Memória', values: z.perDay.map((d) => d.mem) }, { name: 'Disco', values: z.perDay.map((d) => d.disk) }]),
          chart('Alertas por severidade', 'donut', sevIdx.map((i) => SEV[i]), [{ name: 'Alertas', values: sevIdx.map((i) => z.bySeverity[i]) }], { height: 220 })
        ]
      }));
      items.push(dataItem(res.sheets.hosts, 'Monitoramento', 'Monitoramento', 'Hosts monitorados'));
      items.push(dataItem(res.sheets.recommendations, 'Recomendações', 'Servidores — Recomendações', 'Recomendações de CPU / memória / disco'));
    }
    if (p === 'glpi') {
      const g = res.summary;
      const ent = (o) => Object.entries(o || {}).sort((a, b) => b[1] - a[1]);
      items.push(Object.assign({}, base, {
        id: BT.uid('zi'), kind: 'blocks', path: 'GLPI · Indicadores e gráficos de chamados', destTitle: 'Incidentes', origin: 'glpi-tickets', entry: { name: 'Incidentes' },
        blocks: [
          { type: 'kpi', data: { title: `Chamados (${g.periodLabel})`, items: [{ label: 'Chamados', value: String(g.total) }, { label: 'Incidentes', value: String(g.incidentes) }, { label: 'Requisições', value: String(g.requisicoes) }, { label: 'Resolvidos', value: String(g.resolvidos) }, { label: 'Em aberto', value: String(g.abertos) }, { label: 'Backlog anterior', value: String(g.backlog) }, ...(g.mttrHoras != null ? [{ label: 'Tempo médio (h)', value: String(g.mttrHoras) }] : []),
            ...(g.sla ? [{ label: 'No prazo (SLA)', value: fmtPct(g.sla.pct), sub: `${g.sla.late} de ${g.sla.total} estourado(s)` }] : []),
            ...(g.firstResponseHours != null ? [{ label: '1ª resposta (h)', value: String(g.firstResponseHours).replace('.', ',') }] : [])] } },
          chart('Chamados por status', 'donut', ent(g.byStatus).map((e) => e[0]), [{ name: 'Chamados', values: ent(g.byStatus).map((e) => e[1]) }], { height: 220 }),
          chart('Chamados por categoria', 'bar', ent(g.byCategory).slice(0, 10).map((e) => e[0]), [{ name: 'Chamados', values: ent(g.byCategory).slice(0, 10).map((e) => e[1]) }]),
          chart('Abertos × resolvidos por dia', 'line', g.perDay.map((d) => d.label), [{ name: 'Abertos', values: g.perDay.map((d) => d.abertos) }, { name: 'Resolvidos', values: g.perDay.map((d) => d.resolvidos) }])
        ]
      }));
      items.push(dataItem(res.sheets.tickets, 'Incidentes', 'Incidentes', 'Chamados do período'));
    }
    // API genérica: uma tabela no menu/seção escolhidos (servidores, storage e redes usam os mapeadores do book)
    if (res.kind === 'generic' && res.sheets && res.sheets.data) {
      const g = res.summary; const sh = res.sheets.data;
      const menu = g.menu || 'Integrações';
      items.push(Object.assign(dataItem(sh, g.section, g.section, `${res.name} · ${g.section} (${sh.rows.length})`), {
        forceMapper: g.dest === 'raw' ? 'raw' : g.dest, tableTitle: sh.name, adoptEmpty: true, shareSection: true,
        groupHint: /^on-?prem/i.test(menu) ? 'on-prem' : '', scopeGroup: /^on-?prem/i.test(menu) ? 'on-prem' : menu, groupNew: { title: menu, icon: /^on-?prem/i.test(menu) ? '🏢' : '🔌' } }));
    }
    if (res.kind === 'firewall') items.push(...firewallItems(p, res, opts, base, dataItem, chart));
    if (res.kind === 'backupjobs') items.push(...backupItems(p, res, opts, base, dataItem, chart));
    // período sem nada (0 chamados, nenhum alerta, nenhuma execução): não cria gráfico vazio;
    // no lugar entra um aviso "Nenhum … no período" (dá para desligar em Padrões da equipe / Importação padrão)
    const hasData = (b) => b.type !== 'chart' || (b.data.labels.length && b.data.series.some((s) => s.values.some((v) => Number(v))));
    const EMPTY = { zabbix: ['nenhum alerta', (r) => !r.summary.totalAlerts], glpi: ['nenhum chamado', (r) => !r.summary.total && !r.summary.backlog],
      veeam: ['nenhuma execução de backup', (r) => !r.summary.sessions.total], commvault: ['nenhuma execução de backup', (r) => !r.summary.sessions.total] };
    const notice = (BT.auth && BT.auth.importDefaults ? BT.auth.importDefaults() : {}).emptyNotice !== false;
    items.forEach((it) => {
      if (it.kind !== 'blocks' || !EMPTY[p]) return;
      it.blocks = it.blocks.filter(hasData);
      if (notice && EMPTY[p][1](res)) it.blocks.push({ type: 'callout', data: { tone: 'ok', title: '', html: `<p>${P()[p].label}: ${EMPTY[p][0]} no período (${BT.esc(res.summary.periodLabel || '')}). A coleta foi feita normalmente em ${BT.esc(res.summary.fetchedAt || '')}.</p>` } });
    });
    if (p === 'snmp' && res.summary && (res.summary.devices || []).length) {
      // storages físicos: menu Storage Físico › SAN / NAS / On-Premises (cria o menu se o book não tiver)
      const onprem = { groupHint: 'storage fisico', groupNew: { title: 'Storage Físico', icon: '🗄️' }, sourceLabel: 'SNMP dos storages' };
      const n = res.summary.devices.length;
      // painel de indicadores do Storage On-Premises (capacidade, saúde, localidades, pontos de atenção) na seção SAN / NAS
      items.push(Object.assign({}, base, onprem, { include: true, id: BT.uid('zi'), kind: 'blocks', path: `Storage (SNMP) · NAS / SAN — Resumo: capacidade, saúde e pontos de atenção (${n} equipamento${n !== 1 ? 's' : ''})`, destTitle: 'SAN / NAS', newTitleHint: 'SAN / NAS / On-Premises', origin: 'snmp-storage', entry: { name: 'Storage' },
        blocks: [{ type: 'storage-health', data: BT.blocks.infra.storageHealth(res.summary, opts.book) }] }));
      items.push(Object.assign(dataItem(res.sheets.storage, 'SAN / NAS', 'SAN / NAS / On-Premises', `Storages físicos (${n})`), onprem, { tableTitle: 'Storage físico (SNMP)' }));
    }
    if (res.kind === 'vulns' && res.sheets && res.sheets.vulns) items.push(...vulnItems(res.sheets.vulns, { provider: p, label: P()[p].label, key: opts.key || p, severities: opts.severities }));
    return items;
  }

  // nome do que está sendo importado, como aparece no console de cada cloud
  const SERVICE = { servers: { aws: 'EC2', oci: 'Compute (instâncias)', azure: 'Máquinas virtuais', gcp: 'Compute Engine', vmware: 'VMs', ovm: 'VMs', proxmox: 'VMs e contêineres', hyperv: 'VMs', k8s: 'Nós' },
    network: { aws: 'VPCs', oci: 'VCNs', azure: 'VNets', gcp: 'VPCs', vmware: 'Port groups e switches', ovm: 'Redes', proxmox: 'Bridges', hyperv: 'Switches virtuais', k8s: 'Services' },
    storage: { vmware: 'Datastores', ovm: 'Repositórios', proxmox: 'Storages', hyperv: 'Volumes', k8s: 'PersistentVolumes' } };
  const ONPREM = ['vmware', 'ovm', 'proxmox', 'hyperv', 'k8s'];
  const isOnprem = (p) => BT.data.isOnprem ? BT.data.isOnprem(p) : p === 'ovm';
  // Microsoft Secure Score e Entra ID: as planilhas têm o formato do Microsoft 365 (vão para o mesmo menu)
  const M365_LIKE = ['m365', 'securescore', 'entra'];
  // conectores com tipos próprios (não usam os tipos das clouds): tudo é buscado
  const OWN_KINDS = { gws: [['tenant', 'Geral'], ['licenses', 'Licenças'], ['drive', 'Drive'], ['gmail', 'Gmail'], ['security', 'Segurança'], ['health', 'Saúde dos serviços']], m365: [['tenant', 'Geral'], ['licenses', 'Licenças'], ['storage', 'SharePoint e OneDrive'], ['exchange', 'Exchange'], ['security', 'Segurança (pode levar alguns minutos)'], ['health', 'Saúde dos serviços']],
    securescore: [['score', 'Secure Score']], entra: [['identity', 'Identidades (pode levar alguns minutos)']] };
  const kindLabel = (p, kind) => (OWN_KINDS[p] && (OWN_KINDS[p].find((x) => x[0] === kind) || [])[1]) || (SERVICE[kind] && SERVICE[kind][p]) || ((KINDS.find((x) => x[0] === kind) || [kind, kind])[1].replace(/^\S+\s/, '').replace(/ \(.*\)$/, ''));
  const ONPREM_DEST = { servers: ['Servidores', 'servers'], storage: ['Storage', 'storage'], network: ['Networking', 'network'] };
  const ALL_KINDS = ['servers', 'storage', 'network', 'backup', 'baseline', 'tenant', 'score'];
  /** Planilhas de uma cloud (do servidor ou do ZIP do baseline) → itens da revisão, iguais aos da sincronização:
   *  Geral › Tenant, topologia, painéis (backup, VMs, Object Storage), auto scaling separado, Cloud Security Score…
   *  c = { label, account, primary, k (chave da conexão), key (book), pf (escolhas), vsev (severidades de CVE) } */
  // book sem os menus do template Network / Backup (ex.: Infra Cloud): os dados entram num menu próprio
  const NET_GROUP = { title: 'Network', icon: '🧱' }, BK_GROUP = { title: 'Backup', icon: '💾' };
  const fmtPct = (v) => (v == null ? '—' : String(v).replace('.', ',') + '%');
  /** Firewall (FortiGate, pfSense) → Network: painel (indicadores + pontos de atenção + gráficos), interfaces, VPNs, regras, licenças e recomendações. */
  function firewallItems(p, res, opts, base, dataItem, chart) {
    const f = res.summary; const many = String(opts.key || '').includes('~');
    const sfx = many ? ` (${f.device})` : '';
    // tableTitle: cada firewall tem a sua planilha (dois firewalls na mesma seção não se sobrescrevem na próxima sincronização)
    const one = (sheet, destTitle, hint, label, extra = {}) => (sheet && sheet.rows.length ? [Object.assign(dataItem(sheet, destTitle + sfx, hint + sfx, label), { groupHint: extra.group || 'equipamentos', groupNew: NET_GROUP, tableTitle: sheet.name, adoptEmpty: true, shareSection: true }, extra.more || {})] : []);
    const att = (res.sheets.recommendations || { rows: [] }).rows;
    const kpis = [
      { label: 'Versão', value: f.version || '—', sub: f.model || f.vendor },
      ...(f.cpu != null ? [{ label: 'CPU', value: fmtPct(f.cpu) }] : []), ...(f.mem != null ? [{ label: 'Memória', value: fmtPct(f.mem) }] : []),
      ...(f.sessions != null ? [{ label: 'Sessões', value: String(f.sessions) }] : []),
      { label: 'Regras ativas', value: String(f.rules.enabled), sub: f.rules.disabled ? `${f.rules.disabled} desativada(s)` : '' },
      ...(f.vpn.total ? [{ label: 'VPNs no ar', value: `${f.vpn.up}/${f.vpn.total}` }] : []),
      ...(f.gateways.total ? [{ label: 'Links com falha', value: String(f.gateways.down) }] : []),
      { label: 'Pontos de atenção', value: String(f.attention) }];
    const blocks = [
      { type: 'kpi', data: { title: `${f.vendor} · ${f.device}`, items: kpis } },
      att.length ? { type: 'callout', data: { tone: att.some((r) => r.Prioridade === 'Alta') ? 'risk' : 'warn', title: 'Pontos de atenção', html: '<ul>' + att.slice(0, 8).map((r) => `<li><b>${BT.esc(r.Item)}:</b> ${BT.esc(r['Situação'])}</li>`).join('') + '</ul>' } }
        : { type: 'callout', data: { tone: 'ok', title: '', html: `<p>${BT.esc(f.vendor)} ${BT.esc(f.device)}: nenhum ponto de atenção encontrado (regras, VPNs, links, licenças e firmware).</p>` } },
      chart('Regras ativas por ação', 'donut', ['Permitir', 'Bloquear'], [{ name: 'Regras', values: [f.rules.byAction.Permitir, f.rules.byAction.Bloquear] }], { height: 200 }),
      f.rules.total ? chart('Saúde das regras', 'bar', ['Qualquer → qualquer', 'Sem uso', 'Sem log', 'Desativadas'], [{ name: 'Regras', values: [f.rules.anyAny, f.rules.unused || 0, f.rules.noLog, f.rules.disabled] }], { height: 200 }) : null
    ].filter(Boolean);
    return [
      Object.assign({}, base, { id: BT.uid('zi'), kind: 'blocks', path: `${P()[p].label} · Painel do firewall (${f.device})`, destTitle: 'Firewall' + sfx, newTitleHint: 'Firewall' + sfx, groupHint: 'equipamentos', groupNew: NET_GROUP, shareSection: true, origin: 'fw-' + (opts.key || p), entry: { name: 'Firewall' }, blocks }),
      ...one(res.sheets.interfaces, 'Endereçamento IP', 'Endereçamento IP', 'Interfaces', { group: 'conectividade' }),
      ...one(res.sheets.vpn, 'VPN Site-to-Site', 'VPN Site-to-Site', 'VPNs', { group: 'conectividade' }),
      ...one(res.sheets.gateways, 'Links de Internet', 'Links de Internet', 'Links / gateways', { group: 'conectividade' }),
      ...one(res.sheets.rules, 'Regras de firewall', 'Regras de firewall', 'Regras de firewall', { more: { include: (BT.auth && BT.auth.importDefaults ? BT.auth.importDefaults() : {}).firewallRules !== false } }),
      ...one(res.sheets.licenses, 'Licenças e contratos', 'Licenças e contratos', 'Licenças / contratos'),
      ...one(res.sheets.recommendations, 'Firewall — pontos de atenção', 'Firewall — pontos de atenção', 'Pontos de atenção', { group: 'opera' })
    ];
  }
  /** Backup (Veeam, Commvault) → Backup: indicadores + execuções por dia, status dos jobs, repositórios, falhas e pontos de atenção. */
  function backupItems(p, res, opts, base, dataItem, chart) {
    const b = res.summary; const many = String(opts.key || '').includes('~');
    const sfx = many ? ` (${b.server})` : '';
    const one = (sheet, destTitle, label, group) => (sheet && sheet.rows.length ? [Object.assign(dataItem(sheet, destTitle + sfx, destTitle + sfx, label), { groupHint: group, groupNew: group === 'opera' ? null : BK_GROUP, tableTitle: sheet.name, adoptEmpty: true, shareSection: true })] : []);
    const att = (res.sheets.recommendations || { rows: [] }).rows;
    const blocks = [
      { type: 'kpi', data: { title: `${b.vendor} · ${b.server} (${b.periodLabel})`, items: [
        { label: 'Taxa de sucesso', value: fmtPct(b.successRate), sub: `${b.sessions.total} execução(ões)` },
        { label: 'Falhas', value: String(b.sessions.fail), sub: b.sessions.warn ? `${b.sessions.warn} com aviso` : '' },
        { label: 'Jobs ativos', value: String(b.jobs.enabled), sub: b.jobs.disabled ? `${b.jobs.disabled} desativado(s)` : '' },
        ...(b.repos.total ? [{ label: 'Repositórios', value: String(b.repos.total), sub: b.repos.capacity ? `${b.repos.used || '0'} de ${b.repos.capacity}` : '' }] : []),
        ...(b.protectedSize ? [{ label: 'Volume copiado', value: b.protectedSize }] : []),
        ...(b.alarms ? [{ label: 'Alarmes ativos', value: String(b.alarms.active), sub: b.alarms.errors ? `${b.alarms.errors} com erro` : '' }] : []),
        { label: 'Pontos de atenção', value: String(b.attention) }] } },
      chart(`Execuções por dia (${b.periodLabel})`, 'stacked', b.perDay.map((d) => d.label), [{ name: 'Sucesso', values: b.perDay.map((d) => d.ok) }, { name: 'Aviso', values: b.perDay.map((d) => d.warn) }, { name: 'Falha', values: b.perDay.map((d) => d.fail) }], { showValues: false }),
      chart('Resultado das execuções', 'donut', ['Sucesso', 'Aviso', 'Falha'], [{ name: 'Execuções', values: [b.sessions.ok, b.sessions.warn, b.sessions.fail] }], { height: 200 }),
      att.length ? { type: 'callout', data: { tone: att.some((r) => r.Prioridade === 'Alta') ? 'risk' : 'warn', title: 'Pontos de atenção', html: '<ul>' + att.slice(0, 8).map((r) => `<li><b>${BT.esc(r.Item)}:</b> ${BT.esc(r['Situação'])}</li>`).join('') + '</ul>' } } : null
    ].filter(Boolean);
    return [
      Object.assign({}, base, { id: BT.uid('zi'), kind: 'blocks', path: `${P()[p].label} · Indicadores e execuções (${b.server})`, destTitle: 'Status dos backups' + sfx, newTitleHint: 'Status dos backups' + sfx, groupHint: 'execu', groupNew: BK_GROUP, shareSection: true, origin: 'bk-' + (opts.key || p), entry: { name: 'Backup' }, blocks }),
      ...one(res.sheets.jobs, 'Status dos backups', 'Status dos jobs', 'execu'),
      ...one(res.sheets.repos, 'Consumo dos buckets', 'Repositórios', 'execu'),
      ...one(res.sheets.failures, 'Falhas de backup', 'Falhas de backup do período', 'opera'),
      ...one(res.sheets.alarms, 'Alarmes de backup', 'Alarmes do Veeam ONE', 'opera'),
      ...one(res.sheets.recommendations, 'Backup — pontos de atenção', 'Pontos de atenção', 'opera')
    ];
  }

  async function cloudItems(p, results, c) {
    const { label, account = '', primary = true, k = p, key = {}, pf = {}, vsev = ['Crítica', 'Alta'] } = c;
    const items = [];
    // score + recomendações + alertas da mesma conta viram UM bloco Cloud Security Score
    const scoreSheets = results.filter((sh) => /^score/.test(sh.kind));
    if (scoreSheets.length) {
      const data = BT.blocks.scoreFromSheets(p, scoreSheets, label);
      await BT.blocks.loadScoreHistory(data, key); // comparativo com o mês passado (books anteriores)
      items.push({ id: BT.uid('zi'), api: true, kind: 'blocks', include: true, provider: p, account, primary, path: `${label} · Cloud Security Score`, destTitle: 'Segurança', origin: 'score-' + k, replaceEmptyType: 'score', entry: { name: 'Security Score' },
        blocks: [{ type: 'score', data }], dest: '', newTitle: '', how: 'new', note: '' });
    }
    results.filter((sh) => !/^score/.test(sh.kind)).forEach((sh) => {
      if (sh.kind === 'tenant') {
        // Geral › Tenant da própria cloud/conta (primeira seção do menu)
        items.push({ id: BT.uid('zi'), api: true, kind: 'data', include: true, provider: p, account, primary, path: `${label} · ${sh.name}`, tokens: [p, 'geral'], entry: { name: 'Geral', path: '' },
          destTitle: 'Geral', newTitleHint: 'Geral', forceMapper: 'raw', first: true,
          parsed: { name: sh.name, sheets: [{ name: sh.name, fields: sh.fields, rows: sh.rows, aoa: [] }] }, dest: '', newTitle: '', how: 'new', note: '' });
        return;
      }
      if (sh.kind === 'topology') {
        // desenho da rede (VCNs/VPCs/VNets, subnets, gateways, peerings, DRG/Transit Gateway, VPN) no Networking da cloud/conta
        const t = sh.topology || {};
        if ((t.networks || []).length) items.push({ id: BT.uid('zi'), api: true, kind: 'blocks', include: true, provider: p, account, primary, path: `${label} · Topologia de rede (${t.networks.length} rede${t.networks.length !== 1 ? 's' : ''})`,
          destTitle: 'Networking', newTitleHint: 'Networking', origin: 'topology-' + k, replaceEmptyType: 'image', entry: { name: 'Topologia' },
          blocks: [{ type: 'topology', data: { title: 'Topologia de rede', provider: p, account, origin: 'topology-' + k, style: (BT.data.defaults && BT.data.defaults.blocks().topologyStyle) || 'free', hidden: [], model: t } }], dest: '', newTitle: '', how: 'new', note: '' });
        return;
      }
      if (sh.kind === 'security') {
        // vCenter: checagens de segurança (versões, alarmes, Tools, snapshots…) na seção Segurança do menu On-Premises
        items.push({ id: BT.uid('zi'), api: true, kind: 'data', include: true, provider: p, account, primary, path: `${label} · ${sh.name}`, tokens: [p, 'seguranca'], entry: { name: 'Segurança', path: '' },
          destTitle: 'Segurança', newTitleHint: 'Segurança', forceMapper: 'raw', parsed: { name: sh.name, sheets: [{ name: sh.name, fields: sh.fields, rows: sh.rows, aoa: [] }] }, dest: '', newTitle: '', how: 'new', note: '' });
        return;
      }
      if (sh.kind === 'vulns') {
        // CVEs da cloud (VSS, Inspector, Defender for Cloud, SCC) em Operações › Vulnerabilidades
        items.push(...vulnItems(sh, { provider: p, account, primary, label, key: k, severities: vsev }));
        return;
      }
      if (sh.kind === 'backup') {
        // painel "Backup — visão consolidada" (políticas ou backups do mês por compartimento) acima da planilha
        const bk = BT.blocks.infra.backup(sh.rows, p, key);
        if (bk) items.push({ id: BT.uid('zi'), api: true, kind: 'blocks', include: true, provider: p, account, primary, path: `${label} · Backup — painel por compartimento`, destTitle: 'Backup', newTitleHint: 'Backup', origin: 'backup-panel-' + k, entry: { name: 'Backup' },
          blocks: [{ type: 'backup-panel', data: bk }], dest: '', newTitle: '', how: 'new', note: '' });
        // Backup do mês na seção Backup da própria cloud/conta
        items.push({ id: BT.uid('zi'), api: true, kind: 'data', include: true, provider: p, account, primary, path: `${label} · ${sh.name}`, tokens: [p, 'backup'], entry: { name: 'Backup', path: '' },
          destTitle: 'Backup', newTitleHint: 'Backup', forceMapper: 'raw',
          parsed: { name: sh.name, sheets: [{ name: sh.name, fields: sh.fields, rows: sh.rows, aoa: [] }] }, dest: '', newTitle: '', how: 'new', note: '' });
        return;
      }
      let after = null; // item que entra depois da planilha principal desta fonte
      if (sh.kind === 'servers' && pf.managed !== 'list') {
        // VMs de auto scaling e nós de cluster (EKS, OKE, AKS, GKE): a configuração muda o tempo todo, então
        // saem da lista de servidores e do painel e viram um resumo por grupo/cluster na mesma seção
        const sp = splitManaged(sh);
        if (sp.managed.length) {
          sh = sp.fixed;
          after = ({ id: BT.uid('zi'), api: true, kind: 'data', include: true, provider: p, account, primary, path: `${label} · Auto scaling e clusters (${sp.summary.length} grupo${sp.summary.length !== 1 ? 's' : ''}, ${sp.managed.length} VM${sp.managed.length !== 1 ? 's' : ''} fora da lista de servidores)`,
            tokens: [p, 'servidores'], entry: { name: 'Servidores', path: '' }, destTitle: 'Servidores', newTitleHint: 'Servidores', forceMapper: 'raw', tableTitle: MANAGED_TITLE,
            parsed: { name: MANAGED_TITLE, sheets: [{ name: MANAGED_TITLE, fields: MANAGED_FIELDS, rows: sp.summary, aoa: [] }] }, dest: '', newTitle: '', how: 'new', note: '' });
        }
      }
      if (sh.kind === 'servers') {
        // painel "Servidores / VMs por compartimento" (ligadas, CPU/memória, SO, ambientes, compartimentos) acima da planilha
        let vm = null; try { vm = BT.blocks.infra.vms(BT.importer.mappers.servers.map(sh, p), p, key); } catch (e) { /* sem painel */ }
        if (vm) items.push({ id: BT.uid('zi'), api: true, kind: 'blocks', include: false, // painel em imagem: desmarcado por padrão (dá para marcar na revisão)
          provider: p, account, primary, path: `${label} · Servidores / VMs por compartimento (${vm.vms.length} VM${vm.vms.length !== 1 ? 's' : ''})`,
          destTitle: 'Servidores', newTitleHint: 'Servidores', origin: 'vm-panel-' + k, entry: { name: 'Servidores' }, ...(isOnprem(p) ? { provider: 'vmware' } : {}),
          blocks: [{ type: 'vm-panel', data: vm }], dest: '', newTitle: '', how: 'new', note: '' });
      }
      if (sh.kind === 'storage') {
        // painel "Object Storage — distribuição por compartimento" (só quando há buckets) acima da planilha
        const os = BT.blocks.infra.objectStorage(sh.rows, p, key);
        if (os) items.push({ id: BT.uid('zi'), api: true, kind: 'blocks', include: false, // painel em imagem: desmarcado por padrão (dá para marcar na revisão)
          provider: p, account, primary, path: `${label} · Object Storage por compartimento (${os.buckets.length} bucket${os.buckets.length !== 1 ? 's' : ''})`,
          destTitle: 'Storage', newTitleHint: 'Storage', origin: 'object-storage-' + k, entry: { name: 'Storage' }, ...(isOnprem(p) ? { provider: 'vmware' } : {}),
          blocks: [{ type: 'object-storage', data: os }], dest: '', newTitle: '', how: 'new', note: '' });
      }
      const kind = KINDS.find((x) => x[0] === sh.kind) || [sh.kind, sh.name, sh.kind];
      // Oracle VM: vai para o menu On-Premises do book (que pode ser o do VMware), na seção de mesmo nome
      const onprem = isOnprem(p) && ONPREM_DEST[sh.kind] ? { destTitle: ONPREM_DEST[sh.kind][0], newTitleHint: ONPREM_DEST[sh.kind][0], forceMapper: ONPREM_DEST[sh.kind][1] } : {};
      items.push({ id: BT.uid('zi'), api: true, kind: 'data', include: true, provider: p, account, primary, path: `${label} · ${sh.name}`, tokens: [p, kind[2]], entry: { name: kind[1].replace(/^\S+\s/, ''), path: '' }, ...onprem,
        parsed: { name: sh.name, sheets: [{ name: sh.name, fields: sh.fields, rows: sh.rows, aoa: [] }] }, dest: '', newTitle: '', how: 'new', note: '' });
      if (after) items.push(after);
    });
    return items;
  }

  /** Busca os dados das conexões do cliente e monta os itens da revisão (sem tela). Usada pela janela de sincronização
   *  e pela geração automática no servidor. pf (perfil): { sources: ['oci','aws~hml'…] (vazio = todas), kinds, newOnly,
   *  backupMode, zabbix: { severities, onlyWithAlerts }, vulns: { severities: ['Crítica','Alta'…] }, period: { from, to } (padrão = mês do book) } → { items, errors } */
  async function collect(key, pf = {}, onStatus = () => {}) {
    const conns = await BT.api.getConnections(key.cliente);
    const provs = conns.providers || {};
    const configured = ORDER.flatMap((p) => accountsOf(provs, p)).filter((k) => isOn(provs[k]));
    const multiOf = (p) => configured.filter((k) => typeOf(k) === p).length > 1;
    const labelOf = (k) => P()[typeOf(k)].label + (multiOf(typeOf(k)) ? ' · ' + accName(provs, k) : '');
    const y = Number(key.ano), mo = Number(key.mes);
    const pad = (n) => String(n).padStart(2, '0');
    const per = pf.period || { from: `${y}-${pad(mo)}-01`, to: `${y}-${pad(mo)}-${pad(new Date(y, mo, 0).getDate())}` };
      const items = []; const errors = [];
      // book automático: conexão criada depois da última sincronização manual também entra (não estava na lista daquela vez)
      const isNew = (x) => (Array.isArray(pf.known) && !pf.known.includes(x)) || (pf.savedAt && Number(provs[x]._added) > Number(pf.savedAt));
      const sources = configured.filter((x) => !pf.sources || !pf.sources.length || pf.sources.includes(x) || pf.sources.includes(typeOf(x)) || isNew(x));
      const cloudKinds = pf.kinds && pf.kinds.length ? pf.kinds : ALL_KINDS;
      // Oracle VM, Proxmox, Hyper-V e Kubernetes não têm backup nem Security Score pela API (o vCenter tem)
      const kindsOf = (p) => (OWN_KINDS[p] ? OWN_KINDS[p].map((x) => x[0]) : isOnprem(p) ? cloudKinds.filter((x) => x !== 'backup' && x !== 'score') : cloudKinds);
      // progresso: cada tipo de dado de cada cloud é um passo (ferramentas como Zabbix e GLPI: um passo só)
      const total = sources.reduce((n, k) => n + (P()[typeOf(k)].tool ? 1 : kindsOf(typeOf(k)).length), 0) || 1;
      let done = 0;
      const stats = []; // por conexão: quanto tempo levou, quantos itens/linhas vieram e se falhou algo
      for (const k of sources) {
        const p = typeOf(k); const label = labelOf(k); const kinds = kindsOf(p);
        const t0 = Date.now(), before = items.length, errBefore = errors.length;
        const account = multiOf(p) ? accName(provs, k) : '';
        const primary = k === p; // a 1ª conta assume o menu da cloud que já existe no book
        const who = `${P()[p].display}${account ? ' · ' + account : ''}`;
        try {
          const extra = p === 'zabbix' ? Object.assign({}, per, { severities: (pf.zabbix && pf.zabbix.severities) || [0, 1, 2, 3, 4, 5], onlyWithAlerts: !!(pf.zabbix && pf.zabbix.onlyWithAlerts) }) : Object.assign({}, per, { newOnly: !!pf.newOnly, backupMode: pf.backupMode || 'both' }, p === 'glpi' && pf.glpi && pf.glpi.slaHours ? { slaHours: pf.glpi.slaHours } : {});
          let r;
          if (P()[p].tool) {
            onStatus(`Importando ${who}…`, done, total);
            try { r = await BT.api.cloudPull(key.cliente, k, kinds, extra); } finally { done++; }
          } else {
            // um tipo por vez, para a tela mostrar o que está importando (ex.: "Amazon Web Services › EC2")
            r = { results: [], errors: [] };
            for (let i = 0; i < kinds.length; i++) {
              onStatus(`Importando ${who} › ${kindLabel(p, kinds[i])}…`, done, total);
              let one;
              try { one = await BT.api.cloudPull(key.cliente, k, [kinds[i]], extra); }
              catch (e) { one = { results: [], errors: [{ kind: kinds[i], message: e.message }] }; } // um tipo falhou: os outros seguem
              finally { done++; }
              r.results.push(...one.results); r.errors.push(...one.errors);
              // vCenter / Oracle VM: falha de acesso (rede, login, sessão) faria os outros tipos falharem igual —
              // para aqui (cada tentativa seria mais um login errado no vCenter)
              const cut = !one.results.length && one.errors.find((e) => /^Falha de rede|\/session|recusou|inválido|Informe|\((401|403)\)/i.test(e.message));
              if (ONPREM.includes(p) && cut) { const rest = kinds.slice(i + 1); if (rest.length) cut.kind += ', ' + rest.join(', '); done += rest.length; break; }
            }
            // a mesma mensagem em vários tipos vira uma linha só ("servers, storage: …")
            const merged = [];
            for (const er of r.errors) { const m = merged.find((x) => x.message === er.message); if (m) m.kind += ', ' + er.kind; else merged.push(Object.assign({}, er)); }
            r.errors = merged;
          }
          r.errors.forEach((e) => errors.push(`${label}${e.kind !== p ? '/' + e.kind : ''}: ${e.message}`));
          const vsev = (pf.vulns && pf.vulns.severities) || ['Crítica', 'Alta'];
          if (P()[p].tool) r.results.forEach((res) => items.push(...toolItems(p, res, { key: k, severities: vsev, book: key }).map((it) => (account ? Object.assign(it, { path: it.path.replace(P()[p].label, label) }) : it))));
          else if (M365_LIKE.includes(p)) items.push(...await BT.importer.m365.items(r.results, { label, account, primary, k, key }));
          else if (p === 'gws') items.push(...await BT.importer.gws.items(r.results, { label, account, primary, k, key }));
          else items.push(...await cloudItems(p, r.results, { label, account, primary, k, key, pf, vsev }));
        } catch (e) { errors.push(`${label}: ${e.message}`); }
        const got = items.slice(before);
        stats.push({ key: k, label, icon: P()[p].icon, ms: Date.now() - t0, items: got.length,
          rows: got.reduce((n, it) => n + (it.kind === 'data' ? ((it.parsed && it.parsed.sheets[0] && it.parsed.sheets[0].rows) || []).length : 0), 0), errors: errors.length - errBefore });
      }
    return { items, errors, configured, stats };
  }

  /** Puxa dados das conexões configuradas e abre a revisão (mesma do ZIP). */
  async function sync(opts = {}) {
    if (BT.api.mode !== 'server') return BT.ui.toast('Sincronizar exige o servidor: rode "npm run dev".', { type: 'err', ms: 6000 });
    const id = BT.store.sessionId; if (!id) return BT.ui.toast('Abra um book primeiro.');
    const key = BT.api.keyOf(id);
    const conns = await BT.api.getConnections(key.cliente);
    const provs = conns.providers || {};
    const configured = ORDER.flatMap((p) => accountsOf(provs, p)).filter((k) => isOn(provs[k]));
    const multiOf = (p) => configured.filter((k) => typeOf(k) === p).length > 1;
    const labelOf = (k) => P()[typeOf(k)].label + (multiOf(typeOf(k)) ? ' · ' + accName(provs, k) : '');
    if (!configured.length) {
      BT.ui.toast('Nenhuma conexão configurada para este cliente.', { type: 'err' });
      return connections(key.cliente, BT.store.state.meta.cliente);
    }
    const selP = new Set(opts.providers && opts.providers.length ? configured.filter((k) => opts.providers.includes(k) || opts.providers.includes(typeOf(k))) : configured);
    const byTpl = { network: ['network'], backup: ['storage', 'backup'] };
    const selK = new Set(opts.kinds || byTpl[BT.store.state.template] || ['servers', 'storage', 'network', 'backup', 'baseline', 'tenant', 'score']);
    const defs = BT.auth.importDefaults(); // Configurações › Usuário › Importação padrão
    // período padrão = mês do book
    const y = Number(key.ano), mo = Number(key.mes);
    const pad = (n) => String(n).padStart(2, '0');
    const per = { from: `${y}-${pad(mo)}-01`, to: `${y}-${pad(mo)}-${pad(new Date(y, mo, 0).getDate())}` };
    // progresso da importação: barra + o que está importando agora
    const statusTxt = h('div', { class: 'cx-help', 'aria-live': 'polite' });
    const barFill = h('div', { class: 'sync-bar-fill' });
    const bar = h('div', { class: 'sync-bar', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100', hidden: true }, [barFill]);
    const status = h('div', { class: 'sync-status' }, [bar, statusTxt]); // no rodapé da janela: sempre à vista
    const onStatus = (t, done, total) => {
      statusTxt.textContent = t;
      if (total) { const pct = Math.round((done / total) * 100); bar.hidden = false; barFill.style.width = Math.max(3, pct) + '%'; bar.setAttribute('aria-valuenow', String(pct)); statusTxt.textContent = `${t} (${done + 1} de ${total})`; }
    };
    const chk = (set, v, label, cb) => BT.ui.opt.check(set.has(v), label, (on) => { on ? set.add(v) : set.delete(v); cb && cb(); });
    const radioGrid = (label, opts, cur, fn) => h('div', { class: 'src-grid', role: 'radiogroup', 'aria-label': label }, BT.ui.opt.radios(opts, cur, fn));
    const kindsBox = h('div'); const periodBox = h('div'); const zbxBox = h('div'); const vulnBox = h('div');
    // vulnerabilidades: quais severidades entram no book (clouds com a opção marcada, Wazuh e Defender)
    const vulnSev = new Set(defs.vulnSeverities || ['Crítica', 'Alta']);
    // Zabbix: severidades a importar e se entram os servidores sem nenhum alerta no período
    const zbxSev = new Set(defs.zabbixSeverities.map(String));
    const zbxAll = h('input', { type: 'checkbox', checked: defs.zabbixAllHosts !== false });
    // servidores, storage e redes: todos ou só os criados no mês do book
    let newOnly = !!defs.newOnly;
    const scope = radioGrid('Quais recursos', [[false, 'Todos os recursos'], [true, 'Só os criados no mês']], newOnly, (v) => (newOnly = v));
    // VMs de auto scaling e nós de cluster (EKS, OKE, AKS, GKE): resumo por grupo à parte (padrão) ou junto com as VMs
    let managedMode = defs.managed === 'list' ? 'list' : 'split';
    const mgScope = radioGrid('Auto scaling e clusters', [['split', 'Separar (resumo por grupo / cluster)'], ['list', 'Listar junto com as VMs']], managedMode, (v) => (managedMode = v));
    // backup: o que foi feito no mês, as políticas de agendamento ou os dois
    let backupMode = defs.backupMode || 'policies';
    const bkScope = radioGrid('O que trazer de backup', [['policies', 'Só as políticas / agendamentos'], ['jobs', 'Só os backups feitos no mês'], ['both', 'Backups feitos e políticas']], backupMode, (v) => (backupMode = v));
    // layout em linhas: nome à esquerda, grade de botões à direita (aproveita a largura e corta a rolagem)
    const sec = (t) => h('div', { class: 'lbl src-sec' }, t);
    const row = (label, kids, sep) => h('div', { class: 'src-row' + (sep ? ' src-cat-sep' : '') }, [h('div', { class: 'src-row-lbl' }, label), h('div', { class: 'src-row-body' }, kids)]);
    const help = (t) => h('div', { class: 'cx-help src-help' }, t);
    // severidade por controle deslizante: escolhe o nível mínimo, entram ele e os mais graves
    const slider = (levels, set) => BT.ui.levelSlider({ levels, selected: [...set], onChange: (vals) => { set.clear(); vals.forEach((v) => set.add(String(v))); } });
    zbxBox.append(sec('Zabbix'), h('div', { class: 'src-rows' }, [
      row('Severidade dos alertas', [slider(BT.data.levels.LEVELS.zabbix, zbxSev),
        h('label', { class: 'switch', style: { marginTop: '10px' } }, [zbxAll, 'Incluir servidores sem nenhum alerta no período (Monitoramento)'])])]));
    vulnBox.append(sec('Vulnerabilidades (CVEs)'), h('div', { class: 'src-rows' }, [
      row('Severidade', [slider(BT.data.levels.LEVELS.vulns, vulnSev),
        help('Entram em Operações › Vulnerabilidades, uma linha por CVE com os servidores afetados. Nas clouds, marque "🐞 Vulnerabilidades (CVEs)" acima para usar o serviço de segurança da cloud (OCI Vulnerability Scanning, Amazon Inspector, Defender for Cloud, Security Command Center).')])]));
    const refresh = () => {
      kindsBox.hidden = ![...selP].some((k) => !P()[typeOf(k)].tool && !P()[typeOf(k)].saas);
      vulnBox.hidden = !([...selP].some((k) => ['wazuh', 'defender'].includes(typeOf(k))) || (selK.has('vulns') && !kindsBox.hidden));
      periodBox.hidden = ![...selP].some((k) => ['zabbix', 'glpi', 'veeam', 'commvault'].includes(typeOf(k)));
      zbxBox.hidden = ![...selP].some((k) => typeOf(k) === 'zabbix');
    };
    // durante a busca as escolhas ficam travadas (mudar no meio não teria efeito e confundia)
    const lock = (on) => m.body.querySelectorAll('input').forEach((i) => (i.disabled = on));
    const go = async () => {
      // nenhuma fonte marcada: antes a lista vazia virava "todas" (sincronizava OCI e Zabbix mesmo desmarcados)
      if (!selP.size) return BT.ui.toast('Marque ao menos uma fonte para sincronizar.', { type: 'err' });
      if (!kindsBox.hidden && !selK.size) return BT.ui.toast('Marque ao menos um tipo de dado para buscar nas clouds.', { type: 'err' });
      if (!zbxBox.hidden && !zbxSev.size) return BT.ui.toast('Escolha ao menos uma severidade do Zabbix.', { type: 'err' });
      if (!vulnBox.hidden && !vulnSev.size) return BT.ui.toast('Escolha ao menos uma severidade das vulnerabilidades.', { type: 'err' });
      btn.disabled = true; lock(true);
      const pf = { sources: [...selP], kinds: [...selK], newOnly, backupMode, managed: managedMode, zabbix: { severities: [...zbxSev].map(Number), onlyWithAlerts: !zbxAll.checked }, vulns: { severities: [...vulnSev] }, glpi: { slaHours: Number(defs.glpiSlaHours) || 0 }, period: per };
      let res;
      try { res = await collect(key, pf, onStatus); }
      catch (e) { btn.disabled = false; lock(false); bar.hidden = true; statusTxt.textContent = ''; return BT.ui.toast('Não foi possível sincronizar: ' + e.message, { type: 'err', ms: 10000 }); }
      onStatus('Pronto — abrindo a revisão…', 1, 1);
      const { items, errors, stats } = res;
      m.close();
      // sem itens: o aviso vai num toast; com itens, fica dentro da revisão (o toast cobria o botão Aplicar)
      if (!items.length) { if (errors.length) BT.ui.toast('Alguns itens falharam: ' + errors.join(' | '), { type: 'err', ms: 14000 }); return; }
      // guarda as escolhas desta sincronização: a geração automática do book do próximo mês usa as mesmas
      const saveProfile = ({ risks }) => { const prof = Object.assign({}, pf, { risks, area: key.area, known: res.configured || [] }); delete prof.period; BT.api.saveSyncProfile && BT.api.saveSyncProfile(key.cliente, prof).catch(() => {}); };
      BT.importer.zip.review(items, null, null, '🔄 Sincronizar — revisar e escolher itens', { onApplied: saveProfile, warnings: errors, stats });
    };
    const btn = h('button', { class: 'btn btn-primary btn-sm', onclick: go }, '🔄 Buscar dados');
    const KCATS = [['Infraestrutura', ['servers', 'storage', 'network', 'backup']], ['Inventário', ['baseline', 'tenant']], ['Segurança', ['score', 'vulns']]];
    const kRow = ([label, ks]) => { const l = KINDS.filter(([k]) => ks.includes(k)); return l.length ? row(label, h('div', { class: 'src-grid' }, l.map(([k, t]) => chk(selK, k, t, refresh)))) : null; };
    const kOther = KINDS.filter(([k]) => !KCATS.some(([, ks]) => ks.includes(k)));
    kindsBox.append(sec('O que buscar nas clouds'),
      h('div', { class: 'src-rows' }, [...KCATS.map(kRow), kOther.length ? kRow(['Outros', kOther.map(([k]) => k)]) : null]),
      sec('Opções da busca nas clouds'),
      h('div', { class: 'src-rows' }, [
        row('Servidores, storage e redes', scope),
        row('Auto scaling e clusters', [mgScope, help('VMs de Auto Scaling, instance pool, scale set e nós de Kubernetes (EKS, OKE, AKS, GKE) mudam o tempo todo: por padrão saem da lista de servidores e entram numa tabela "Auto scaling e clusters" com um resumo por grupo.')]),
        row('Backup', [bkScope, help('Busca em todos os compartimentos/grupos/projetos. Os backups feitos são só os do mês do book.')])]));
    periodBox.append(sec('Período (Zabbix, GLPI e backup)'), h('div', { class: 'src-rows' }, [row('Datas', h('div', { class: 'src-dates' }, [
      h('div', { class: 'fd' }, [h('label', {}, 'De'), h('input', { type: 'date', value: per.from, onchange: (e) => (per.from = e.target.value) })]),
      h('div', { class: 'fd' }, [h('label', {}, 'Até'), h('input', { type: 'date', value: per.to, onchange: (e) => (per.to = e.target.value) })])]))]));
    refresh();
    // pesquisa nas fontes (útil com muitas contas): esconde as que não batem; marcar/desmarcar vale para as encontradas
    const fold = (x) => String(x || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const srcRows = h('div', { class: 'src-rows' }, byCat(configured).map(([label, l, sep]) => row(label, h('div', { class: 'src-grid' }, l.map((k) => { const ic = logoSvg(typeOf(k), 18); ic.classList.add('src-logo'); const el = chk(selP, k, [ic, labelOf(k)], refresh); el.dataset.q = fold([labelOf(k), P()[typeOf(k)].display, label].join(' ')); el.dataset.k = k; return el; })), sep)));
    const found = () => [...srcRows.querySelectorAll('[data-k]')].filter((el) => !el.hidden);
    const setAll = (on) => found().forEach((el) => { const i = el.querySelector('input'); if (i && i.checked !== on) i.click(); });
    const srcSearch = configured.length > 5 ? h('div', { class: 'src-search' }, [
      h('input', { class: 'inp inp-sm', type: 'search', placeholder: '🔎 Pesquisar fonte (ex.: aws, firewall, backup)', 'aria-label': 'Pesquisar fonte', oninput: (e) => {
        const words = fold(e.target.value).split(/\s+/).filter(Boolean);
        srcRows.querySelectorAll('[data-k]').forEach((el) => { el.hidden = !words.every((w) => el.dataset.q.includes(w)); });
        srcRows.querySelectorAll('.src-row').forEach((r) => { r.hidden = !r.querySelector('[data-k]:not([hidden])'); });
      } }),
      h('button', { class: 'btn btn-ghost btn-xs', onclick: () => setAll(true) }, '☑ Marcar encontradas'),
      h('button', { class: 'btn btn-ghost btn-xs', onclick: () => setAll(false) }, '☐ Desmarcar')]) : null;
    const m = BT.ui.modal.open({
      title: '🔄 Sincronizar dados', size: 'md sync-modal',
      body: [sec('Fontes configuradas'), srcSearch, srcRows,
        kindsBox, vulnBox, periodBox, zbxBox,
        help('Na próxima tela você confere o destino de cada item no book e escolhe as linhas antes de aplicar.')],
      footer: [h('button', { class: 'btn btn-ghost btn-sm', onclick: () => connections(key.cliente, BT.store.state.meta.cliente) }, '🔑 Conexões'), status, h('button', { class: 'btn btn-ghost btn-sm', onclick: () => m.close() }, 'Cancelar'), btn]
    });
  }

  BT.importer.cloud = { KINDS, connections, sync, collect, cloudItems, parseKeyFile, toolItems, vulnItems, splitManaged };
})(window.BT);
