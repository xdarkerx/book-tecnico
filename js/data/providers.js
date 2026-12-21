/* ═══ Provedores de cloud suportados ═══ */
(function (BT) {
  BT.data.providers = {
    oci:     { key: 'oci',     label: 'OCI',        display: 'Oracle Cloud Infrastructure', icon: '☁️', group: 'Compartimento', color: '#322490' },
    aws:     { key: 'aws',     label: 'AWS',        display: 'Amazon Web Services',         icon: '🔶', group: 'VPC / Conta',   color: '#86D2EF' },
    azure:   { key: 'azure',   label: 'Azure',      display: 'Microsoft Azure',             icon: '⚡', group: 'Resource Group', color: '#5E3FE1' },
    gcp:     { key: 'gcp',     label: 'GCP',        display: 'Google Cloud Platform',       icon: '🌐', group: 'Projeto',        color: '#B7BCD1' },
    vmware:  { key: 'vmware',  label: 'VMware',     display: 'VMware / On-Premises',        icon: '🖥️', group: 'Cluster / Datacenter', color: '#8D92A7' },
    ovm:     { key: 'ovm',     label: 'Oracle VM',  display: 'Oracle VM / On-Premises',     icon: '🟥', group: 'Server Pool',    color: '#c74634' },
    m365:    { key: 'm365',    label: 'Microsoft 365', display: 'Microsoft 365',           icon: '🟦', group: 'Tenant',         color: '#0078d4', saas: true },
    gws:     { key: 'gws',     label: 'Google Workspace', display: 'Google Workspace',     icon: '🟩', group: 'Domínio',        color: '#34a853', saas: true },
    generic: { key: 'generic', label: 'Genérico',   display: 'On-Premise / Outros',         icon: '🏢', group: 'Grupo',          color: '#5E3FE1' },
    // ferramentas (não são clouds): monitoramento e chamados
    zabbix:  { key: 'zabbix',  label: 'Zabbix',     display: 'Zabbix (monitoramento)',      icon: '📡', group: 'Host group',     color: '#d40000', tool: true },
    glpi:    { key: 'glpi',    label: 'GLPI',       display: 'GLPI (chamados)',             icon: '🎫', group: 'Entidade',       color: '#f0b429', tool: true },
    // storages físicos (on-premises) via SNMP
    snmp:    { key: 'snmp',    label: 'Storage (SNMP)', display: 'Storages físicos via SNMP (Dell, Seagate, Synology, QNAP, TrueNAS)', icon: '🗄️', group: 'Localidade', color: '#0e7a50', tool: true },
    // vulnerabilidades (CVEs) dos servidores
    wazuh:   { key: 'wazuh',   label: 'Wazuh',      display: 'Wazuh (vulnerabilidades)',    icon: '🐺', group: 'Grupo de agentes', color: '#3595f2', tool: true },
    defender: { key: 'defender', label: 'Defender', display: 'Microsoft Defender for Endpoint (vulnerabilidades)', icon: '🛡️', group: 'Grupo de dispositivos', color: '#0078d4', tool: true },
    // firewalls (Network) e ferramentas de backup
    fortigate: { key: 'fortigate', label: 'FortiGate', display: 'Fortinet FortiGate (firewall)', icon: '🧱', group: 'VDOM', color: '#ee3124', tool: true },
    pfsense: { key: 'pfsense', label: 'pfSense', display: 'pfSense (firewall)', icon: '🔥', group: 'Firewall', color: '#212121', tool: true },
    veeam: { key: 'veeam', label: 'Veeam', display: 'Veeam Backup & Replication', icon: '🟢', group: 'Servidor de backup', color: '#00b336', tool: true },
    commvault: { key: 'commvault', label: 'Commvault', display: 'Commvault (backup)', icon: '🟠', group: 'CommServe', color: '#e8590c', tool: true },
    sophos: { key: 'sophos', label: 'Sophos', display: 'Sophos Firewall', icon: '🛡️', group: 'Firewall', color: '#1d4ed8', tool: true },
    meraki: { key: 'meraki', label: 'Meraki', display: 'Cisco Meraki', icon: '📶', group: 'Organização', color: '#1ba0d7', tool: true },
    veeamone: { key: 'veeamone', label: 'Veeam ONE', display: 'Veeam ONE (monitoramento de backup)', icon: '🔔', group: 'Servidor Veeam ONE', color: '#00b336', tool: true },
    asr: { key: 'asr', label: 'Azure Recovery', display: 'Azure Recovery Services (Backup e Site Recovery)', icon: '♻️', group: 'Cofre', color: '#0078d4', tool: true },
    crowdstrike: { key: 'crowdstrike', label: 'CrowdStrike', display: 'CrowdStrike Falcon (vulnerabilidades)', icon: '🦅', group: 'Grupo de hosts', color: '#e5322d', tool: true },
    tenable: { key: 'tenable', label: 'Tenable', display: 'Tenable / Nessus (vulnerabilidades)', icon: '🔎', group: 'Scan', color: '#3a7fd8', tool: true },
    // qualquer API REST (GET/POST, JSON ou CSV) com o mapeamento de campos feito na tela
    restapi: { key: 'restapi', label: 'API genérica', display: 'API genérica (REST / JSON / CSV)', icon: '🔌', group: 'API', color: '#475569', tool: true },
    // on-premises (como o Oracle VM: menu On-Premises do book)
    proxmox: { key: 'proxmox', label: 'Proxmox', display: 'Proxmox VE / On-Premises', icon: '🟧', group: 'Cluster', color: '#e57000', onprem: true },
    hyperv: { key: 'hyperv', label: 'Hyper-V', display: 'Microsoft Hyper-V / On-Premises', icon: '🪟', group: 'Host / Cluster', color: '#0078d4', onprem: true },
    k8s: { key: 'k8s', label: 'Kubernetes', display: 'Kubernetes', icon: '☸️', group: 'Cluster', color: '#326ce5', onprem: true },
    // identidade e segurança Microsoft (vão para o menu Microsoft 365 do book)
    securescore: { key: 'securescore', label: 'Secure Score', display: 'Microsoft Secure Score', icon: '🎯', group: 'Tenant', color: '#0078d4', saas: true },
    entra: { key: 'entra', label: 'Entra ID', display: 'Microsoft Entra ID (identidades)', icon: '🪪', group: 'Tenant', color: '#0078d4', saas: true }
  };
  BT.data.providers.ovm.onprem = true;
  /** vCenter não entra: tem tratamento próprio. Oracle VM, Proxmox, Hyper-V e Kubernetes vão para o menu On-Premises. */
  BT.data.isOnprem = (p) => !!(BT.data.providers[p] && BT.data.providers[p].onprem);
  BT.data.toolList = ['snmp', 'zabbix', 'glpi', 'wazuh', 'defender', 'crowdstrike', 'tenable', 'fortigate', 'pfsense', 'sophos', 'meraki', 'veeam', 'veeamone', 'commvault', 'asr', 'restapi'];
  BT.data.providerList = ['oci', 'aws', 'azure', 'gcp', 'vmware', 'ovm', 'proxmox', 'hyperv', 'k8s', 'm365', 'gws', 'generic'];
  BT.data.ICONS = ['📄','📋','👥','🔧','🌐','🖥️','🔒','💾','📦','🗄️','⚠️','📡','🚀','📌','☁️','🔶','⚡','🏢','📊','📈','🧩','🛡️','🔑','🧪','🗂️','📁','🧭','🕒','✅','❗','💡','🛠️','🔗','🧱','📝','🏷️'];
})(window.BT);
