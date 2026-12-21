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
    commvault: { key: 'commvault', label: 'Commvault', display: 'Commvault (backup)', icon: '🟠', group: 'CommServe', color: '#e8590c', tool: true }
  };
  BT.data.toolList = ['snmp', 'zabbix', 'glpi', 'wazuh', 'defender', 'fortigate', 'pfsense', 'veeam', 'commvault'];
  BT.data.providerList = ['oci', 'aws', 'azure', 'gcp', 'vmware', 'ovm', 'm365', 'gws', 'generic'];
  BT.data.ICONS = ['📄','📋','👥','🔧','🌐','🖥️','🔒','💾','📦','🗄️','⚠️','📡','🚀','📌','☁️','🔶','⚡','🏢','📊','📈','🧩','🛡️','🔑','🧪','🗂️','📁','🧭','🕒','✅','❗','💡','🛠️','🔗','🧱','📝','🏷️'];
})(window.BT);
