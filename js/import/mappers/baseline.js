/* ═══ Mapeador: baseline de recursos (contagem por tipo) ═══
   OCI "resource_type", Azure "All resources" (TYPE), ou qualquer coluna de tipo. */
(function (BT) {
  // Cada cloud mantém o nome que o recurso tem nela (nada de um nome só para todas)
  const OCI = { 'Compute Instance': 'Instances', 'Instance': 'Instances', 'Compute Volume': 'Block Volumes', 'Volume': 'Block Volumes', 'Compute Boot Volume': 'Boot Volumes', 'BootVolume': 'Boot Volumes', 'Object Storage': 'Buckets', 'Bucket': 'Buckets', 'DB System': 'DB Systems', 'DbSystem': 'DB Systems', 'Autonomous Database': 'Autonomous Databases', 'AutonomousDatabase': 'Autonomous Databases', 'Load Balancer': 'Load Balancers', 'LoadBalancer': 'Load Balancers', 'Network Load Balancer': 'Network Load Balancers', 'NetworkLoadBalancer': 'Network Load Balancers', 'File Storage': 'File Systems', 'FileSystem': 'File Systems', 'OKE Container': 'OKE Clusters', 'Cluster': 'OKE Clusters', 'ClustersCluster': 'OKE Clusters', 'Bastion': 'Bastions', 'WAF': 'WAF', 'KMS Vault': 'Vaults', 'Vault': 'Vaults', 'Vcn': 'VCNs', 'Subnet': 'Subnets', 'OAC': 'Analytics (OAC)', 'NetworkSecurityGroup': 'Network Security Groups', 'Network Security Group': 'Network Security Groups', 'SecurityList': 'Security Lists', 'PublicIp': 'Public IPs', 'Drg': 'DRGs', 'VolumeBackup': 'Volume Backups', 'RouteTable': 'Route Tables', 'Vnic': 'VNICs' };
  const AZURE = { 'Virtual machine': 'Virtual Machines', 'microsoft.compute/virtualmachines': 'Virtual Machines', 'Disk': 'Managed Disks', 'microsoft.compute/disks': 'Managed Disks', 'Storage account': 'Storage Accounts', 'microsoft.storage/storageaccounts': 'Storage Accounts', 'SQL database': 'SQL Databases', 'SQL server': 'SQL Servers', 'Load balancer': 'Load Balancers', 'Virtual network': 'VNets', 'microsoft.network/virtualnetworks': 'VNets', 'Network security group': 'NSGs', 'Public IP address': 'Public IP Addresses', 'App Service': 'App Services', 'App Service plan': 'App Service Plans', 'Network Interface': 'Network Interfaces', 'DNS zone': 'DNS Zones', 'Recovery Services vault': 'Recovery Services Vaults', 'Application Insights': 'Application Insights', 'Snapshot': 'Snapshots', 'Key vault': 'Key Vaults',
    'microsoft.network/networksecuritygroups': 'NSGs', 'microsoft.network/publicipaddresses': 'Public IP Addresses', 'microsoft.network/networkinterfaces': 'Network Interfaces', 'microsoft.network/loadbalancers': 'Load Balancers',
    'microsoft.sql/servers': 'SQL Servers', 'microsoft.sql/servers/databases': 'SQL Databases', 'microsoft.web/sites': 'App Services', 'microsoft.web/serverfarms': 'App Service Plans',
    'microsoft.recoveryservices/vaults': 'Recovery Services Vaults', 'microsoft.keyvault/vaults': 'Key Vaults', 'microsoft.compute/snapshots': 'Snapshots', 'microsoft.network/dnszones': 'DNS Zones',
    // "Todos os recursos" exportado do portal em português
    'Máquina virtual': 'Virtual Machines', 'Conjunto de escalas da máquina virtual': 'Scale Sets (VMSS)', 'Virtual machine scale set': 'Scale Sets (VMSS)', 'microsoft.compute/virtualmachinescalesets': 'Scale Sets (VMSS)',
    'Serviço do Kubernetes': 'Kubernetes (AKS)', 'Kubernetes service': 'Kubernetes (AKS)', 'microsoft.containerservice/managedclusters': 'Kubernetes (AKS)',
    'Disco': 'Managed Disks', 'Conta de armazenamento': 'Storage Accounts', 'Banco de dados SQL': 'SQL Databases',
    'Balanceador de carga': 'Load Balancers', 'Rede virtual': 'VNets', 'Grupo de segurança de rede': 'NSGs', 'Endereço do IP público': 'Public IP Addresses', 'Interface de rede': 'Network Interfaces',
    'Tabela de roteamento': 'Route Tables', 'Route table': 'Route Tables', 'Gateway de rede virtual': 'VPN Gateways', 'Virtual network gateway': 'VPN Gateways', 'Firewall': 'Firewalls',
    'Aplicativo de Funções': 'Function Apps', 'Function App': 'Function Apps', 'Serviço de Aplicativo': 'App Services', 'Plano do Serviço de Aplicativo': 'App Service Plans',
    'Zona DNS': 'DNS Zones', 'Cofre dos Serviços de Recuperação': 'Recovery Services Vaults', 'Instantâneo': 'Snapshots', 'Cofre de chaves': 'Key Vaults',
    'Container registry': 'Container Registry', 'Registro de contêiner': 'Container Registry', 'Serviço de Gerenciamento de API': 'API Management', 'API Management service': 'API Management',
    'Workspace do Log Analytics': 'Log Analytics', 'Log Analytics workspace': 'Log Analytics' };
  const AWS = { 'EC2 Instance': 'EC2 Instances', 'EBS Volume': 'EBS Volumes', 'EBS Snapshot': 'EBS Snapshots', 'VPC': 'VPCs', 'Subnet': 'Subnets', 'Security Group': 'Security Groups', 'S3 Bucket': 'S3 Buckets' };
  const GCP = { 'Compute Instance': 'VM Instances', 'Persistent Disk': 'Persistent Disks', 'VPC Network': 'VPC Networks', 'Cloud Storage Bucket': 'Cloud Storage Buckets' };
  // vCenter e Oracle VM (sincronização)
  const ONPREM = { 'Virtual Machine': 'VMs', 'Host ESXi': 'Hosts ESXi', 'Cluster': 'Clusters', 'Datacenter': 'Datacenters', 'Oracle VM Server': 'Oracle VM Servers', 'Server Pool': 'Server Pools' };
  const lower = (m) => Object.fromEntries(Object.entries(m).map(([k, v]) => [k.toLowerCase(), v]));
  const MAPS = { oci: lower(OCI), azure: lower(AZURE), aws: lower(AWS), gcp: lower(GCP), vmware: lower(ONPREM), ovm: lower(ONPREM) };
  const ANY = Object.assign({}, MAPS.vmware, MAPS.gcp, MAPS.aws, MAPS.azure, MAPS.oci);
  const has = (m, k) => (m && Object.prototype.hasOwnProperty.call(m, k) ? m[k] : null);
  const nameOf = (raw, provider) => { const k = raw.toLowerCase(); return MAPS[provider] ? has(MAPS[provider], k) : has(ANY, k); };
  const SERVERS = { oci: 'Instances', azure: 'Virtual Machines', aws: 'EC2 Instances', gcp: 'VM Instances', vmware: 'VMs', ovm: 'VMs' };
  // o mesmo tipo de recurso com o nome de cada cloud: os indicadores somam juntos ("Security Groups/NSGs")
  const FAMILIES = [
    ['Instances', 'EC2 Instances', 'Virtual Machines', 'VM Instances', 'VMs'],
    ['Block Volumes', 'EBS Volumes', 'Managed Disks', 'Persistent Disks'],
    ['Buckets', 'S3 Buckets', 'Storage Accounts', 'Cloud Storage Buckets'],
    ['VPCs', 'VCNs', 'VNets', 'VPC Networks'],
    ['Security Groups', 'NSGs', 'Network Security Groups'],
    ['Public IPs', 'Public IP Addresses'],
    ['EBS Snapshots', 'Snapshots', 'Volume Backups'],
    ['OKE Clusters', 'Kubernetes (AKS)'],
    ['Vaults', 'Key Vaults'],
    ['Load Balancers', 'Network Load Balancers']
  ];
  // nomes usados até dezembro/2026: indicadores antigos passam a somar os nomes novos
  const OLD = { 'Servidores': 'Instances', 'Discos Gerenciados': 'Block Volumes', 'Discos': 'Block Volumes', 'Object Storage': 'Buckets', 'Redes VPC': 'VPCs', 'IPs Públicos': 'Public IPs', 'Kubernetes (OKE)': 'OKE Clusters', 'KMS Vault': 'Vaults' };
  const RENAMED = { 'Autonomous DB': 'Autonomous Databases', 'File Storage': 'File Systems', 'Bastion': 'Bastions', 'Backups de volume': 'Volume Backups', 'Servidores OVS': 'Oracle VM Servers', 'Recovery Vaults': 'Recovery Services Vaults', 'App Insights': 'Application Insights' };
  const familyOf = (cat) => FAMILIES.find((x) => x.includes(cat)) || [cat];
  /** nomes de hoje para um nome antigo (null = não mudou) */
  const renamed = (cat) => (has(OLD, cat) ? familyOf(OLD[cat]) : has(RENAMED, cat) ? [RENAMED[cat]] : cat === 'NSGs' ? ['Network Security Groups'] : null);

  function typeColumn(fields) {
    const pri = ['resource_type', 'Resource Type', 'TYPE', 'Type', 'ResourceType', 'Tipo', 'Kind', 'Service'];
    for (const p of pri) { const f = fields.find((x) => x.toLowerCase() === p.toLowerCase()); if (f) return f; }
    return fields.find((x) => /type|tipo/i.test(x));
  }

  BT.importer.mappers.baseline = {
    key: 'baseline', label: 'Baseline (contagem)', icon: '📦', order: 4,
    desc: 'Agrupa todos os recursos por tipo e conta — ideal para o "Baseline Geral"',
    section: 'Baseline Geral', inSourceGroup: false,
    columns: [{ key: 'ambiente', name: 'Ambiente', on: true }, { key: 'categoria', name: 'Categoria', on: true }, { key: 'qtd', name: 'Quantidade', on: true }],
    map(sheet, provider, file) {
      const label = BT.data.providers[provider]?.label || 'Ambiente';
      // RVTools: conta VMs/hosts/datastores pelas abas
      if (file && file.sheets.some((s) => /^vinfo$/i.test(s.name))) {
        const get = (n) => file.sheets.find((s) => s.name.toLowerCase() === n);
        const vi = get('vinfo'), vh = get('vhost'), vd = get('vdatastore');
        const out = [];
        if (vi) {
          const vms = vi.rows.filter((r) => !/^(true)$/i.test(String(r.Template || '')));
          const on = vms.filter((r) => /on/i.test(r.Powerstate || r['Power State'] || '')).length;
          out.push({ categoria: 'VMs ligadas', qtd: on, _known: true }, { categoria: 'VMs desligadas', qtd: vms.length - on, _known: true });
        }
        if (vh) out.push({ categoria: 'Hosts ESXi', qtd: vh.rows.length, _known: true });
        if (vd) out.push({ categoria: 'Datastores', qtd: vd.rows.length, _known: true });
        return out.map((o) => Object.assign(o, { ambiente: 'VMware', qtd: String(o.qtd) }));
      }
      const tcol = typeColumn(sheet.fields);
      if (!tcol) return [];
      const counts = {};
      sheet.rows.forEach((r) => {
        const raw = String(r[tcol] || '').trim(); if (!raw) return;
        const cat = nameOf(raw, provider);
        const key = cat || raw;
        counts[key] = counts[key] || { categoria: key, qtd: 0, _known: !!cat };
        counts[key].qtd++;
      });
      return Object.values(counts).sort((a, b) => (b._known - a._known) || (b.qtd - a.qtd)).map((o) => Object.assign(o, { ambiente: label, qtd: String(o.qtd) }));
    },
    /** Tipos não reconhecidos começam desmarcados. */
    defaultSelected: (item) => item._known !== false,
    familyOf, renamed, serversName: (p) => SERVERS[p] || 'Servidores',
    summary(items) {
      const total = items.reduce((s, i) => s + (parseInt(i.qtd) || 0), 0);
      return [{ label: 'Recursos', value: String(total) }, ...items.slice(0, 4).map((i) => ({ label: i.categoria, value: i.qtd }))];
    }
  };
})(window.BT);
