/* ═══ Topologia: biblioteca de ícones por categoria ═══
 *
 * Carregado ANTES de js/blocks/topology.js. Os desenhos daqui entram na mesma tabela dos equipamentos
 * (EQ, em topology.js) e aparecem no seletor de ícones (js/blocks/topology-picker.js) separados por categoria.
 *
 *   BT.topoIcons.LIB   { tipo: [rótulo com emoji, cor, desenhar(x, y, tamanho, cor) → SVG] }
 *   BT.topoIcons.CATS  [{ id, label, kinds: [tipos] }]  ← a ordem do seletor (inclui os tipos de topology.js)
 *
 * Para criar um ícone: acrescente em LIB (de preferência com tile(sigla, glifo)) e coloque o tipo numa categoria.
 * Os ícones de fabricantes são "fichas" genéricas (cor + sigla + glifo), não os logotipos oficiais.
 * Para um logotipo de verdade, o usuário envia a imagem em "Meus ícones" (fica guardada no book).
 */
(function (BT) {
  const W = '#fff';
  const ln = (x1, y1, x2, y2, w = 1.6, c = W) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${c}" stroke-width="${w}" stroke-linecap="round"/>`;
  const shade = (hex, amt) => {
    const n = parseInt(hex.slice(1), 16), f = (v) => Math.max(0, Math.min(255, v + amt));
    return '#' + [f(n >> 16), f((n >> 8) & 255), f(n & 255)].map((v) => v.toString(16).padStart(2, '0')).join('');
  };

  /** Glifos brancos desenhados dentro do quadrado (x, y, s). Um por "tipo de serviço". */
  const G = {
    compute: (x, y, s) => { let p = `<rect x="${x + s * 0.28}" y="${y + s * 0.28}" width="${s * 0.44}" height="${s * 0.44}" rx="2" fill="none" stroke="${W}" stroke-width="1.8"/>`; for (let i = 0; i < 3; i++) { const o = s * (0.36 + i * 0.14); p += ln(x + o, y + s * 0.16, x + o, y + s * 0.26) + ln(x + o, y + s * 0.74, x + o, y + s * 0.84) + ln(x + s * 0.16, y + o, x + s * 0.26, y + o) + ln(x + s * 0.74, y + o, x + s * 0.84, y + o); } return p; },
    storage: (x, y, s) => `<path d="M${x + s * 0.22},${y + s * 0.26} L${x + s * 0.3},${y + s * 0.8} L${x + s * 0.7},${y + s * 0.8} L${x + s * 0.78},${y + s * 0.26} Z" fill="none" stroke="${W}" stroke-width="1.8"/><ellipse cx="${x + s / 2}" cy="${y + s * 0.26}" rx="${s * 0.28}" ry="${s * 0.07}" fill="${W}"/>`,
    db: (x, y, s) => `<ellipse cx="${x + s / 2}" cy="${y + s * 0.26}" rx="${s * 0.26}" ry="${s * 0.09}" fill="none" stroke="${W}" stroke-width="1.8"/><path d="M${x + s * 0.24},${y + s * 0.26} v${s * 0.48} a${s * 0.26},${s * 0.09} 0 0 0 ${s * 0.52},0 v-${s * 0.48}" fill="none" stroke="${W}" stroke-width="1.8"/><path d="M${x + s * 0.24},${y + s * 0.5} a${s * 0.26},${s * 0.09} 0 0 0 ${s * 0.52},0" fill="none" stroke="${W}" stroke-width="1.4"/>`,
    net: (x, y, s) => { const c = [[0.5, 0.24], [0.24, 0.72], [0.76, 0.72]].map(([a, b]) => [x + s * a, y + s * b]); return ln(...c[0], ...c[1]) + ln(...c[0], ...c[2]) + ln(...c[1], ...c[2]) + c.map(([a, b]) => `<circle cx="${a}" cy="${b}" r="${s * 0.09}" fill="${W}"/>`).join(''); },
    lb: (x, y, s) => `<circle cx="${x + s * 0.24}" cy="${y + s / 2}" r="${s * 0.09}" fill="${W}"/>` + [0.24, 0.5, 0.76].map((b) => ln(x + s * 0.3, y + s / 2, x + s * 0.72, y + s * b, 1.8) + `<circle cx="${x + s * 0.76}" cy="${y + s * b}" r="${s * 0.07}" fill="${W}"/>`).join(''),
    k8s: (x, y, s) => { const cx = x + s / 2, cy = y + s / 2, r = s * 0.3; let p = `<polygon points="${[0, 1, 2, 3, 4, 5, 6].map((i) => { const a = (Math.PI * 2 * i) / 7 - Math.PI / 2; return `${cx + r * Math.cos(a)},${cy + r * Math.sin(a)}`; }).join(' ')}" fill="none" stroke="${W}" stroke-width="1.8"/>`; for (let i = 0; i < 7; i++) { const a = (Math.PI * 2 * i) / 7 - Math.PI / 2; p += ln(cx, cy, cx + r * 0.8 * Math.cos(a), cy + r * 0.8 * Math.sin(a), 1.3); } return p + `<circle cx="${cx}" cy="${cy}" r="${s * 0.07}" fill="${W}"/>`; },
    fn: (x, y, s) => `<text x="${x + s / 2}" y="${y + s * 0.72}" font-size="${s * 0.62}" font-weight="700" text-anchor="middle" fill="${W}">λ</text>`,
    id: (x, y, s) => `<circle cx="${x + s / 2}" cy="${y + s * 0.36}" r="${s * 0.13}" fill="${W}"/><path d="M${x + s * 0.26},${y + s * 0.78} a${s * 0.24},${s * 0.22} 0 0 1 ${s * 0.48},0 Z" fill="${W}"/>`,
    link: (x, y, s) => `<path d="M${x + s * 0.56},${y + s * 0.16} L${x + s * 0.3},${y + s * 0.54} L${x + s * 0.48},${y + s * 0.54} L${x + s * 0.42},${y + s * 0.84} L${x + s * 0.7},${y + s * 0.44} L${x + s * 0.52},${y + s * 0.44} Z" fill="${W}"/>`,
    gw: (x, y, s) => `<rect x="${x + s * 0.2}" y="${y + s * 0.22}" width="${s * 0.6}" height="${s * 0.56}" rx="3" fill="none" stroke="${W}" stroke-width="1.8"/>` + ln(x + s * 0.08, y + s / 2, x + s * 0.92, y + s / 2, 2) + `<path d="M${x + s * 0.8},${y + s * 0.4} l${s * 0.12},${s * 0.1} l-${s * 0.12},${s * 0.1}" fill="none" stroke="${W}" stroke-width="2"/>`,
    dns: (x, y, s) => `<circle cx="${x + s / 2}" cy="${y + s / 2}" r="${s * 0.3}" fill="none" stroke="${W}" stroke-width="1.7"/><ellipse cx="${x + s / 2}" cy="${y + s / 2}" rx="${s * 0.13}" ry="${s * 0.3}" fill="none" stroke="${W}" stroke-width="1.4"/>` + ln(x + s * 0.2, y + s / 2, x + s * 0.8, y + s / 2, 1.4),
    key: (x, y, s) => `<circle cx="${x + s * 0.36}" cy="${y + s * 0.4}" r="${s * 0.15}" fill="none" stroke="${W}" stroke-width="2"/>` + ln(x + s * 0.46, y + s * 0.5, x + s * 0.78, y + s * 0.8, 2) + ln(x + s * 0.66, y + s * 0.68, x + s * 0.58, y + s * 0.76, 2),
    mon: (x, y, s) => `<rect x="${x + s * 0.18}" y="${y + s * 0.22}" width="${s * 0.64}" height="${s * 0.5}" rx="2" fill="none" stroke="${W}" stroke-width="1.7"/><polyline points="${x + s * 0.24},${y + s * 0.6} ${x + s * 0.38},${y + s * 0.46} ${x + s * 0.5},${y + s * 0.54} ${x + s * 0.68},${y + s * 0.34}" fill="none" stroke="${W}" stroke-width="1.8"/>` + ln(x + s * 0.4, y + s * 0.82, x + s * 0.6, y + s * 0.82, 1.8),
    shield: (x, y, s) => `<path d="M${x + s / 2},${y + s * 0.14} L${x + s * 0.78},${y + s * 0.26} V${y + s * 0.48} C${x + s * 0.78},${y + s * 0.68} ${x + s * 0.64},${y + s * 0.8} ${x + s / 2},${y + s * 0.88} C${x + s * 0.36},${y + s * 0.8} ${x + s * 0.22},${y + s * 0.68} ${x + s * 0.22},${y + s * 0.48} V${y + s * 0.26} Z" fill="none" stroke="${W}" stroke-width="1.9"/><polyline points="${x + s * 0.38},${y + s * 0.5} ${x + s * 0.47},${y + s * 0.6} ${x + s * 0.64},${y + s * 0.4}" fill="none" stroke="${W}" stroke-width="2"/>`,
    wall: (x, y, s) => { let p = ''; for (let r = 0; r < 4; r++) { const yy = y + s * (0.2 + r * 0.16); p += ln(x + s * 0.16, yy, x + s * 0.84, yy, 1.4); for (let k = 0; k < 3; k++) { const bx = x + s * (0.27 + k * 0.23) + (r % 2 ? s * 0.11 : 0); p += ln(bx, yy, bx, yy + s * 0.16, 1.4); } } return p + ln(x + s * 0.16, y + s * 0.84, x + s * 0.84, y + s * 0.84, 1.4); },
    mail: (x, y, s) => `<rect x="${x + s * 0.18}" y="${y + s * 0.28}" width="${s * 0.64}" height="${s * 0.44}" rx="2" fill="none" stroke="${W}" stroke-width="1.8"/><polyline points="${x + s * 0.18},${y + s * 0.3} ${x + s / 2},${y + s * 0.54} ${x + s * 0.82},${y + s * 0.3}" fill="none" stroke="${W}" stroke-width="1.8"/>`,
    chat: (x, y, s) => `<path d="M${x + s * 0.2},${y + s * 0.24} h${s * 0.6} v${s * 0.4} h-${s * 0.34} l-${s * 0.14},${s * 0.14} v-${s * 0.14} h-${s * 0.12} Z" fill="none" stroke="${W}" stroke-width="1.8" stroke-linejoin="round"/>`,
    doc: (x, y, s) => `<path d="M${x + s * 0.28},${y + s * 0.16} h${s * 0.3} l${s * 0.16},${s * 0.16} v${s * 0.52} h-${s * 0.46} Z" fill="none" stroke="${W}" stroke-width="1.8" stroke-linejoin="round"/>` + ln(x + s * 0.36, y + s * 0.48, x + s * 0.64, y + s * 0.48, 1.4) + ln(x + s * 0.36, y + s * 0.6, x + s * 0.64, y + s * 0.6, 1.4),
    win: (x, y, s) => [[0.2, 0.2], [0.52, 0.2], [0.2, 0.52], [0.52, 0.52]].map(([a, b]) => `<rect x="${x + s * a}" y="${y + s * b}" width="${s * 0.28}" height="${s * 0.28}" fill="${W}"/>`).join(''),
    tux: (x, y, s) => `<ellipse cx="${x + s / 2}" cy="${y + s * 0.56}" rx="${s * 0.22}" ry="${s * 0.28}" fill="${W}"/><circle cx="${x + s / 2}" cy="${y + s * 0.3}" r="${s * 0.15}" fill="${W}"/><circle cx="${x + s * 0.45}" cy="${y + s * 0.28}" r="${s * 0.03}" fill="#222"/><circle cx="${x + s * 0.55}" cy="${y + s * 0.28}" r="${s * 0.03}" fill="#222"/><path d="M${x + s * 0.46},${y + s * 0.34} l${s * 0.04},${s * 0.05} l${s * 0.04},-${s * 0.05} Z" fill="#f0b429"/><ellipse cx="${x + s / 2}" cy="${y + s * 0.6}" rx="${s * 0.12}" ry="${s * 0.18}" fill="#222" opacity=".18"/>`,
    box: (x, y, s) => `<path d="M${x + s / 2},${y + s * 0.18} L${x + s * 0.8},${y + s * 0.34} V${y + s * 0.68} L${x + s / 2},${y + s * 0.84} L${x + s * 0.2},${y + s * 0.68} V${y + s * 0.34} Z M${x + s * 0.2},${y + s * 0.34} L${x + s / 2},${y + s * 0.5} L${x + s * 0.8},${y + s * 0.34} M${x + s / 2},${y + s * 0.5} V${y + s * 0.84}" fill="none" stroke="${W}" stroke-width="1.7" stroke-linejoin="round"/>`,
    phone: (x, y, s) => `<rect x="${x + s * 0.32}" y="${y + s * 0.14}" width="${s * 0.36}" height="${s * 0.72}" rx="4" fill="none" stroke="${W}" stroke-width="1.8"/><circle cx="${x + s / 2}" cy="${y + s * 0.76}" r="${s * 0.035}" fill="${W}"/>`,
    print: (x, y, s) => `<rect x="${x + s * 0.3}" y="${y + s * 0.16}" width="${s * 0.4}" height="${s * 0.2}" fill="none" stroke="${W}" stroke-width="1.6"/><rect x="${x + s * 0.16}" y="${y + s * 0.36}" width="${s * 0.68}" height="${s * 0.3}" rx="3" fill="${W}"/><rect x="${x + s * 0.3}" y="${y + s * 0.58}" width="${s * 0.4}" height="${s * 0.26}" fill="none" stroke="${W}" stroke-width="1.6"/>`,
    cam: (x, y, s) => `<rect x="${x + s * 0.14}" y="${y + s * 0.3}" width="${s * 0.5}" height="${s * 0.34}" rx="4" fill="${W}"/><path d="M${x + s * 0.64},${y + s * 0.42} l${s * 0.22},-${s * 0.1} v${s * 0.34} l-${s * 0.22},-${s * 0.1} Z" fill="${W}"/>`,
    wifi: (x, y, s) => { const cx = x + s / 2, cy = y + s * 0.76; let p = `<circle cx="${cx}" cy="${cy}" r="${s * 0.06}" fill="${W}"/>`; [0.2, 0.36, 0.52].forEach((r) => { p += `<path d="M${cx - s * r * 0.7},${cy - s * r * 0.7} A${s * r},${s * r} 0 0 1 ${cx + s * r * 0.7},${cy - s * r * 0.7}" fill="none" stroke="${W}" stroke-width="${s * 0.06}" stroke-linecap="round"/>`; }); return p; },
    sw: (x, y, s) => { let p = `<rect x="${x + s * 0.14}" y="${y + s * 0.36}" width="${s * 0.72}" height="${s * 0.28}" rx="2" fill="none" stroke="${W}" stroke-width="1.6"/>`; for (let i = 0; i < 5; i++) p += `<rect x="${x + s * (0.2 + i * 0.125)}" y="${y + s * 0.44}" width="${s * 0.08}" height="${s * 0.1}" fill="${W}"/>`; return p; },
    cloud: (x, y, s) => `<path d="M${x + s * 0.28},${y + s * 0.7} a${s * 0.14},${s * 0.14} 0 0 1 0,-${s * 0.28} a${s * 0.2},${s * 0.2} 0 0 1 ${s * 0.38},-${s * 0.06} a${s * 0.15},${s * 0.15} 0 0 1 ${s * 0.06},${s * 0.34} Z" fill="none" stroke="${W}" stroke-width="1.8" stroke-linejoin="round"/>`,
    backup: (x, y, s) => { const cx = x + s / 2, cy = y + s / 2, r = s * 0.27; return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${W}" stroke-width="2" stroke-dasharray="${r * 4.4} ${r * 1.9}" transform="rotate(-40 ${cx} ${cy})"/><path d="M${cx + r * 0.5},${cy - r * 1.15} l${s * 0.12},${s * 0.08} l-${s * 0.13},${s * 0.06} Z" fill="${W}"/>`; },
    vault: (x, y, s) => `<rect x="${x + s * 0.18}" y="${y + s * 0.18}" width="${s * 0.64}" height="${s * 0.64}" rx="4" fill="none" stroke="${W}" stroke-width="1.8"/><circle cx="${x + s / 2}" cy="${y + s / 2}" r="${s * 0.14}" fill="none" stroke="${W}" stroke-width="1.7"/>` + ln(x + s / 2, y + s * 0.36, x + s / 2, y + s * 0.42, 1.7)
  };

  /** Ficha: quadrado na cor do fabricante, glifo branco e a sigla embaixo. */
  const tile = (code, glyph) => (x, y, s, c) => {
    const r = s * 0.16, gs = code ? s * 0.78 : s;
    // faixa da sigla: retângulo com só os cantos de baixo arredondados (sem clipPath: ids repetidos no book quebram)
    const band = code ? `<path d="M${x},${y + s * 0.74} H${x + s} V${y + s - r} A${r},${r} 0 0 1 ${x + s - r},${y + s} H${x + r} A${r},${r} 0 0 1 ${x},${y + s - r} Z" fill="${shade(c, -38)}"/>`
      + `<text x="${x + s / 2}" y="${y + s * 0.94}" font-size="${Math.max(6.5, s * (code.length > 5 ? 0.17 : 0.2))}" font-weight="800" text-anchor="middle" fill="#fff" font-family="Arial, sans-serif">${code}</text>` : '';
    return `<rect x="${x}" y="${y}" width="${s}" height="${s}" rx="${r}" fill="${c}"/>${G[glyph] ? G[glyph](x + (s - gs) / 2, y, gs) : ''}${band}`;
  };

  const OCI = '#c74634', AWS = '#e07b00', AZ = '#0078d4', GCP = '#1a73e8', MS = '#2b579a', FT = '#da291c', VMW = '#607078';
  const LIB = {
    // rede
    lb: ['⚖️ Balanceador de carga', '#0b6fa4', tile('LB', 'lb')],
    vpngw: ['🔒 Gateway VPN', '#c23b6c', tile('VPN', 'gw')],
    dns: ['🧭 DNS', '#3c6e91', tile('DNS', 'dns')],
    proxy: ['🔁 Proxy', '#4b5170', tile('PROXY', 'gw')],
    sdwan: ['🛰️ SD-WAN', '#00845f', tile('SD-WAN', 'cloud')],
    l3switch: ['🔌 Switch core (L3)', '#0b5785', tile('CORE', 'sw')],
    // segurança e Fortinet
    waf: ['🛡️ WAF', '#b8305f', tile('WAF', 'shield')],
    ids: ['🚨 IDS / IPS', '#9a2a4f', tile('IPS', 'shield')],
    vaultkey: ['🔑 Cofre de chaves / segredos', '#6b4fd8', tile('KMS', 'key')],
    siem: ['📈 SIEM / monitoração', '#3d4466', tile('SIEM', 'mon')],
    fortigate: ['🧱 FortiGate', FT, tile('FGT', 'wall')],
    forticlient: ['🛡️ FortiClient', FT, tile('FCT', 'shield')],
    fortiap: ['📶 FortiAP', FT, tile('FAP', 'wifi')],
    fortiswitch: ['🔌 FortiSwitch', FT, tile('FSW', 'sw')],
    fortianalyzer: ['📈 FortiAnalyzer', FT, tile('FAZ', 'mon')],
    fortimanager: ['🗂️ FortiManager', FT, tile('FMG', 'net')],
    // servidores e VMs
    linux: ['🐧 Servidor Linux', '#3a3f4b', tile('LINUX', 'tux')],
    container: ['📦 Container', '#1d63ed', tile('CTR', 'box')],
    k8s: ['☸️ Kubernetes', '#326ce5', tile('K8S', 'k8s')],
    vmware: ['🧊 VMware vSphere', VMW, tile('ESXi', 'compute')],
    hyperv: ['🧊 Hyper-V', MS, tile('HYPER-V', 'compute')],
    // Windows e Microsoft
    windows: ['🪟 Servidor Windows', '#0a64c8', tile('WIN', 'win')],
    winpc: ['💻 Estação Windows', '#2f8ce0', tile('PC', 'win')],
    ad: ['👤 Active Directory', MS, tile('AD', 'net')],
    entra: ['🆔 Microsoft Entra ID', '#0f6cbd', tile('ENTRA', 'id')],
    m365: ['📎 Microsoft 365', '#d83b01', tile('M365', 'doc')],
    exchange: ['✉️ Exchange', '#0f5ea8', tile('EXCH', 'mail')],
    teams: ['💬 Teams', '#4b53bc', tile('TEAMS', 'chat')],
    sharepoint: ['📁 SharePoint', '#038387', tile('SP', 'doc')],
    sqlserver: ['🛢️ SQL Server', '#a91d22', tile('SQL', 'db')],
    // Oracle Cloud (OCI)
    oci_compute: ['🟥 OCI Compute', OCI, tile('COMPUTE', 'compute')],
    oci_adb: ['🟥 OCI Autonomous DB', OCI, tile('ADB', 'db')],
    oci_os: ['🟥 OCI Object Storage', OCI, tile('BUCKET', 'storage')],
    oci_vcn: ['🟥 OCI VCN', OCI, tile('VCN', 'net')],
    oci_drg: ['🟥 OCI DRG', OCI, tile('DRG', 'gw')],
    oci_lb: ['🟥 OCI Load Balancer', OCI, tile('LB', 'lb')],
    oci_fc: ['🟥 OCI FastConnect', OCI, tile('FASTCON', 'link')],
    oci_oke: ['🟥 OCI OKE', OCI, tile('OKE', 'k8s')],
    oci_vault: ['🟥 OCI Vault', OCI, tile('VAULT', 'vault')],
    // AWS
    aws_ec2: ['🟧 AWS EC2', AWS, tile('EC2', 'compute')],
    aws_s3: ['🟧 AWS S3', '#3f8624', tile('S3', 'storage')],
    aws_rds: ['🟧 AWS RDS', '#3b48cc', tile('RDS', 'db')],
    aws_vpc: ['🟧 AWS VPC', '#8c4fff', tile('VPC', 'net')],
    aws_tgw: ['🟧 AWS Transit Gateway', '#8c4fff', tile('TGW', 'gw')],
    aws_elb: ['🟧 AWS ELB', '#8c4fff', tile('ELB', 'lb')],
    aws_dx: ['🟧 AWS Direct Connect', '#8c4fff', tile('DX', 'link')],
    aws_lambda: ['🟧 AWS Lambda', AWS, tile('LAMBDA', 'fn')],
    aws_eks: ['🟧 AWS EKS', AWS, tile('EKS', 'k8s')],
    aws_iam: ['🟧 AWS IAM', '#dd344c', tile('IAM', 'id')],
    // Azure
    az_vm: ['🟦 Azure VM', AZ, tile('VM', 'compute')],
    az_storage: ['🟦 Azure Storage', AZ, tile('STORAGE', 'storage')],
    az_sql: ['🟦 Azure SQL', AZ, tile('SQL', 'db')],
    az_vnet: ['🟦 Azure VNet', AZ, tile('VNET', 'net')],
    az_vpngw: ['🟦 Azure VPN Gateway', AZ, tile('VPN GW', 'gw')],
    az_er: ['🟦 Azure ExpressRoute', AZ, tile('EXPRESS', 'link')],
    az_aks: ['🟦 Azure AKS', AZ, tile('AKS', 'k8s')],
    az_fw: ['🟦 Azure Firewall', AZ, tile('AZ FW', 'wall')],
    az_app: ['🟦 Azure App Service', AZ, tile('APP', 'cloud')],
    // Google Cloud
    gcp_ce: ['🟦 GCP Compute Engine', GCP, tile('GCE', 'compute')],
    gcp_gcs: ['🟦 GCP Cloud Storage', GCP, tile('GCS', 'storage')],
    gcp_sql: ['🟦 GCP Cloud SQL', GCP, tile('CLOUDSQL', 'db')],
    gcp_vpc: ['🟦 GCP VPC', GCP, tile('VPC', 'net')],
    gcp_ic: ['🟦 GCP Interconnect', GCP, tile('INTERCON', 'link')],
    gcp_gke: ['🟦 GCP GKE', GCP, tile('GKE', 'k8s')],
    gcp_fn: ['🟦 GCP Cloud Functions', GCP, tile('FUNC', 'fn')],
    // backup e storage
    veeam: ['💾 Servidor Veeam / backup', '#00b336', tile('VBR', 'backup')],
    nas: ['🗄️ NAS / file server', '#6d8aa6', tile('NAS', 'storage')],
    san: ['🗄️ Storage SAN', '#4f6a85', tile('SAN', 'db')],
    offsite: ['☁️ Cópia fora do site', '#5E3FE1', tile('OFFSITE', 'cloud')],
    // usuários e escritório
    mobile: ['📱 Celular', '#5a6280', tile('', 'phone')],
    printer: ['🖨️ Impressora', '#5a6280', tile('', 'print')],
    camera: ['📹 Câmera / CFTV', '#5a6280', tile('', 'cam')],
    voip: ['☎️ Telefonia / VoIP', '#00845f', tile('VOIP', 'chat')]
  };

  // ordem do seletor; tipos de topology.js (firewall, router…) entram aqui também
  const CATS = [
    { id: 'nets', label: '🌐 Redes (VCN, VPC, VNet)', kinds: ['net_net', 'net_app', 'net_db', 'net_globe', 'net_desktop', 'net_storage', 'net_backup', 'net_mgmt', 'net_lock', 'net_cloud', 'oci_vcn', 'aws_vpc', 'az_vnet', 'gcp_vpc'] },
    { id: 'net', label: '🔀 Rede e switches', kinds: ['router', 'switch', 'l3switch', 'wifi', 'lb', 'vpngw', 'sdwan', 'proxy', 'dns', 'internet'] },
    { id: 'sec', label: '🛡️ Segurança', kinds: ['firewall', 'waf', 'ids', 'vaultkey', 'siem'] },
    { id: 'forti', label: '🧱 Fortinet', kinds: ['fortigate', 'forticlient', 'fortiap', 'fortiswitch', 'fortianalyzer', 'fortimanager'] },
    { id: 'srv', label: '🖥️ Servidores e VMs', kinds: ['server', 'vm', 'host', 'linux', 'vmware', 'hyperv', 'container', 'k8s', 'datacenter', 'database'] },
    { id: 'ms', label: '🪟 Windows e Microsoft', kinds: ['windows', 'winpc', 'ad', 'entra', 'm365', 'exchange', 'teams', 'sharepoint', 'sqlserver'] },
    { id: 'oci', label: '🟥 Oracle Cloud (OCI)', kinds: ['oci_compute', 'oci_adb', 'oci_os', 'oci_vcn', 'oci_drg', 'oci_lb', 'oci_fc', 'oci_oke', 'oci_vault'] },
    { id: 'aws', label: '🟧 AWS', kinds: ['aws_ec2', 'aws_s3', 'aws_rds', 'aws_vpc', 'aws_tgw', 'aws_elb', 'aws_dx', 'aws_lambda', 'aws_eks', 'aws_iam'] },
    { id: 'azure', label: '🟦 Microsoft Azure', kinds: ['az_vm', 'az_storage', 'az_sql', 'az_vnet', 'az_vpngw', 'az_er', 'az_aks', 'az_fw', 'az_app'] },
    { id: 'gcp', label: '🟦 Google Cloud', kinds: ['gcp_ce', 'gcp_gcs', 'gcp_sql', 'gcp_vpc', 'gcp_ic', 'gcp_gke', 'gcp_fn'] },
    { id: 'bkp', label: '💾 Backup e storage', kinds: ['backup', 'veeam', 'repo', 'tape', 'bucket', 'storage', 'nas', 'san', 'offsite'] },
    { id: 'office', label: '👥 Usuários e escritório', kinds: ['users', 'pc', 'branch', 'mobile', 'printer', 'camera', 'voip', 'saas'] }
  ];

  BT.topoIcons = { LIB, CATS, glyphs: G, tile };
})(window.BT);
