/* ═══ Bloco: Topologia de rede (desenhada a partir da sincronização) ═══
 * data = {
 *   title, provider, account, origin, style: 'tree' (detalhado: árvore com ícones, padrão) | 'compact', styleByUser (escolhido no editor), showSubnets, showGateways, hidden: [ids de redes ocultas], note,
 *   model: {
 *     networks: [{ id, name, cidr, group, region, subnets: [{ name, cidr, public }], gateways: [{ type, name }] }],
 *     hubs:     [{ id, type: 'DRG' | 'Transit Gateway' | …, name, region }],
 *     links:    [{ a, b, type: 'attach' | 'peering' | 'internet' | 'vpn' | 'dedicated', label }]   (a/b = id, 'internet' ou 'onprem')
 *   }
 * }
 *   extra: { items, links, icons }  ← itens, ligações e ícones adicionados à mão (ver "Itens e ligações manuais")
 *   layout, areas                   ← posições e áreas do estilo Livre
 *   views: { tree: { layout, areas }, compact: { layout, areas } }  ← o mesmo para o Detalhado e o Compacto, quando o
 *                                      usuário arrasta ou acrescenta algo neles (sem isso, o desenho é o automático)
 *   nodeIcons: { idDoNó: 'tipo' | 'icon:<id>' }  ← ícone trocado (botão direito → Trocar ícone) de rede, hub ou cloud; o cartão continua
 *   nodeColors: { idDoNó: '#rrggbb' }  ← cor escolhida para o nó (na 'root', vale para todas as redes sem cor própria)
 *   hide: { items, nets, auto, links, labels, areas, legend }  ← camadas escondidas (👁 Camadas); valem no book também
 *   hiddenNodes: [ids]  ← nós ocultados um a um (botão direito → Ocultar): hub, cloud, item… (redes usam "hidden")
 *   syncKeep: true      ← na sincronização, manter o que foi ocultado (sem isso, sincronizar mostra tudo)
 *   linkLook: { 'a~b~tipo': { type, label, nolabel, line, color, arrow, off, on } } ← o que foi mudado nas ligações automáticas
 *                          (off: fora do desenho; on: peering mostrado como linha mesmo com showPeering desligado)
 *   showPeering         ← desenhar o peering entre redes como linha (padrão: não; a rede já mostra a etiqueta ↔)
 * kind: 'diagram' = bloco "Topologia livre" (sem redes da cloud: equipamentos, VMs, backup… desenhados à mão).
 * O desenho é SVG: aparece igual no editor, no HTML, no PDF e (como imagem) no Word.
 */
(function (BT) {
  const h = BT.h;
  const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const FONT = "Inter, 'Segoe UI', Arial, sans-serif";
  const W = 960, PAD = 20;
  const COLOR = { oci: '#c74634', aws: '#ff9900', azure: '#0078d4', gcp: '#4285f4', vmware: '#6d8aa6', ovm: '#c74634' };
  const cut = (s, n) => { s = String(s || ''); return s.length > n ? s.slice(0, n - 1) + '…' : s; };

  /** Sem redes para desenhar: aviso no lugar do desenho. */
  const emptySvg = (width, d) => `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="60" viewBox="0 0 ${W} 60"><text x="${W / 2}" y="34" font-size="12" text-anchor="middle" fill="#9098b8" font-family="${FONT}">${d && d.kind === 'diagram' ? 'Desenho vazio — use “＋ Equipamento…” para começar' : d && d.model && (d.model.networks || []).length && (d.hidden || []).length ? `As ${d.model.networks.length} redes desta cloud estão ocultas — use “Reiniciar exibição” para mostrar tudo` : 'Sem redes para desenhar — sincronize "🌐 Redes" desta cloud'}</text></svg>`;

  // etiquetas curtas e cores usadas pela árvore do vCenter/Oracle VM
  const SHORT = { 'Internet GW': 'IGW', 'NAT GW': 'NAT', 'Service GW': 'SGW', 'VPN GW': 'VGW', 'VPN / ExpressRoute GW': 'VPN GW', 'Azure Firewall': 'Firewall', 'Cloud NAT': 'NAT', 'Cloud VPN': 'VPN', 'Route Server': 'Route Server', 'Bastion': 'Bastion' };
  const TAG = { internet: ['#eef0f6', '#4b5170'], hub: ['#f0ecff', '#5E3FE1'], peering: ['#e6f7f2', '#00845f'], vpn: ['#fdf0f4', '#c23b6c'], dedicated: ['#fff6e0', '#8a6408'], gw: ['#f4f5fa', '#6b7194'] };
  // ── Compacto: um cartão por tipo de caminho (Internet, NAT, VPN, cada hub, firewall, serviços, peering, isoladas),
  //    com as redes que usam cada um; no vCenter/Oracle VM, um cartão por switch com as VLANs. Sem linhas. ──
  function byType(d, pos, frag = { edges: [] }) {
    const m = d.model || {};
    const hidden = new Set(d.hidden || []);
    const nets = (m.networks || []).filter((n) => !hidden.has(n.id)).slice(0, 200);
    if (!nets.length) return null;
    const off = pathOffOf(d);
    const accent = nodeColorOf(d, 'root') || COLOR[d.provider] || '#5E3FE1';
    const onprem = d.provider === 'vmware' || !!(BT.data.providers[d.provider] || {}).onprem;
    const hubById = Object.fromEntries((m.hubs || []).map((x) => [x.id, x]));
    const cards = []; // { id, title, kicker, color, bg, rows: [[nome, detalhe]], foot }
    const row = (n) => [n.name, n.cidr || ''];
    if (onprem) {
      const groups = {};
      nets.forEach((n) => { const g = n.group || 'Sem switch'; (groups[g] = groups[g] || []).push(n); });
      Object.entries(groups).forEach(([g, list]) => cards.push({ id: 'c:sw:' + g, kicker: 'SWITCH', title: g, color: '#0b6fa4', bg: '#e7f3fa', rows: list.map(row), foot: `${list.length} rede${list.length > 1 ? 's' : ''}` }));
    } else {
      const by = {}; const add = (k, n) => { (by[k] = by[k] || new Set()).add(n); };
      const hubNets = {}, hubVpn = {};
      (m.links || []).forEach((l) => {
        const [hb, o] = hubById[l.a] ? [l.a, l.b] : hubById[l.b] ? [l.b, l.a] : [null, null];
        if (!hb) return;
        const n = nets.find((x) => x.id === o); if (n) (hubNets[hb] = hubNets[hb] || new Set()).add(n);
        if (o === 'onprem') (hubVpn[hb] = hubVpn[hb] || []).push(l);
      });
      nets.forEach((n) => {
        const p = netPaths(n, m);
        ['internet', 'nat', 'firewall', 'service'].forEach((k) => { if (p.has(k)) add(k, n); });
        const viaHubVpn = Object.keys(hubVpn).some((hb) => hubNets[hb] && hubNets[hb].has(n));
        if (p.has('vpn') || viaHubVpn) add('vpn', n);
        if ((m.links || []).some((l) => l.type === 'peering' && (l.a === n.id || l.b === n.id))) add('peering', n);
        if (!p.size && !Object.values(hubNets).some((set) => set.has(n))) add('none', n);
      });
      const kick = { internet: 'INTERNET', nat: 'NAT', vpn: 'VPN · ON-PREMISES', firewall: 'FIREWALL', service: 'SERVIÇOS', peering: 'PEERING', none: 'ISOLADAS' };
      const title = { internet: 'Saem direto para a internet', nat: 'Saem pelo NAT', vpn: 'Chegam ao on-premises', firewall: 'Passam pelo firewall', service: 'Usam serviços da cloud', peering: 'Peering entre redes', none: 'Sem saída' };
      const push = (k) => { if (!by[k] || off.has(k)) return; const [, fg, bg] = PATH[k]; const list = [...by[k]]; cards.push({ id: 'c:' + k, kicker: kick[k], title: title[k], color: fg, bg, rows: list.map(row), foot: `${list.length} rede${list.length > 1 ? 's' : ''}` }); };
      ['internet', 'nat', 'vpn', 'firewall'].forEach(push);
      if (!off.has('hub')) (m.hubs || []).forEach((hb) => {
        const list = [...(hubNets[hb.id] || [])]; if (!list.length) return;
        const v = (hubVpn[hb.id] || []).length;
        cards.push({ id: hb.id, kicker: String(hb.type || 'HUB').toUpperCase(), title: hb.name, color: '#5E3FE1', bg: '#f0ecff', rows: list.map(row), foot: `${list.length} rede${list.length > 1 ? 's' : ''} anexada${list.length > 1 ? 's' : ''}${v && !off.has('vpn') ? ` · VPN ×${v}` : ''}` });
      });
      ['service', 'peering', 'none'].forEach(push);
    }
    // grade de cartões (colunas com a mesma largura; a linha tem a altura do maior cartão)
    const MAXR = 10, CW = 220, G = 16, cols = Math.max(1, Math.min(4, cards.length));
    const Wt = Math.max(640, cols * CW + (cols - 1) * G + 2 * PAD);
    const cw = (Wt - 2 * PAD - (cols - 1) * G) / cols;
    const hOf = (c) => 54 + Math.min(c.rows.length, MAXR) * 15 + (c.rows.length > MAXR ? 14 : 0) + 8;
    const parts = []; let y = PAD;
    // cabeçalho: logotipo e nome da cloud (é a "cloud" das ligações manuais)
    const title0 = (PROV_NAME[d.provider] || 'Rede') + (d.account ? ' · ' + d.account : '');
    pos.root = { x: PAD, y, w: Math.min(360, 50 + title0.length * 7.4), h: 34 };
    frag.root = ownIcon(d, 'root', PAD, y + 2, 30, () => logoAt(d.provider, PAD, y + 2, 30, () => ICON.cloud(PAD, y, 32, accent))) + `<text x="${PAD + 40}" y="${y + 22}" font-size="13" font-weight="800" fill="#1f2547">${esc(cut(title0, 44))}</text>`;
    parts.push(frag.root); y += 48;
    for (let r = 0; r * cols < cards.length; r++) {
      const line = cards.slice(r * cols, r * cols + cols);
      line.forEach((c, i) => {
        const x = PAD + i * (cw + G), H = hOf(c);
        pos[c.id] = { x, y, w: cw, h: H };
        const own = nodeColorOf(d, c.id); if (own) { c.color = own; c.bg = mix(own, 0.88); }
        const ic = nodeIconsOf(d)[c.id] ? ownIcon(d, c.id, x + 8, y + 4, 22) : '', tx = ic ? 26 : 0;
        let t = `<rect x="${x}" y="${y}" width="${cw}" height="${H}" rx="10" fill="#fff" stroke="#d8dbe8"/><rect x="${x}" y="${y}" width="${cw}" height="30" rx="10" fill="${c.bg}"/><rect x="${x}" y="${y + 20}" width="${cw}" height="10" fill="${c.bg}"/>`
          + ic + `<text x="${x + 12 + tx}" y="${y + 13}" font-size="8.5" font-weight="800" letter-spacing=".05em" fill="${c.color}">${esc(cut(c.kicker, 30))}</text>`
          + `<text x="${x + 12 + tx}" y="${y + 26}" font-size="11" font-weight="700" fill="#1f2547">${esc(cut(c.title, Math.floor((cw - tx) / 6.6)))}</text>`;
        c.rows.slice(0, MAXR).forEach(([a, b], j) => { const yy = y + 46 + j * 15; t += `<circle cx="${x + 15}" cy="${yy - 3}" r="2.4" fill="${c.color}"/><text x="${x + 22}" y="${yy}" font-size="9.5" fill="#1f2547">${esc(cut(a, Math.floor(cw / 11)))}</text><text x="${x + cw - 10}" y="${yy}" font-size="8.8" text-anchor="end" fill="#8a91ad">${esc(cut(b, 18))}</text>`; });
        if (c.rows.length > MAXR) t += `<text x="${x + 22}" y="${y + 46 + MAXR * 15}" font-size="9" fill="#8a91ad">+ ${c.rows.length - MAXR} rede(s)</text>`;
        t += `<text x="${x + cw - 10}" y="${y + 13}" font-size="8.5" text-anchor="end" fill="${c.color}">${esc(c.foot)}</text>`;
        parts.push(t); frag[c.id] = t;
      });
      y += Math.max(...line.map(hOf)) + G;
    }
    // ligação manual até uma rede: chega ao 1º cartão em que ela aparece
    frag.alias = frag.alias || {};
    nets.forEach((n) => { const c = cards.find((k) => k.rows.some(([a, b]) => a === n.name && b === (n.cidr || ''))); if (c && pos[c.id]) { pos[n.id] = Object.assign({}, pos[c.id]); frag.alias[n.id] = c.id; } });
    const more = (m.networks || []).filter((n) => !hidden.has(n.id)).length - nets.length;
    const ly = y + 4;
    const legend = `<text x="${PAD}" y="${ly + 1}" font-size="10" fill="#6b7194">Cada cartão reúne as redes ${onprem ? 'de um switch (com a VLAN)' : 'por caminho: a mesma rede aparece em todos os que usa'}.</text>` + (more > 0 ? `<text x="${Wt - PAD}" y="${ly + 1}" font-size="10" text-anchor="end" fill="#9098b8">+ ${more} rede(s) fora do desenho</text>` : '');
    return { W: Wt, H: ly + 14, body: parts.join(''), legY: ly - 6, legend };
  }
  // ── Estilo detalhado (padrão, hierárquico): árvore de cima para baixo, com ícones de equipamento e linhas em ângulo reto ──
  //   raiz (vCenter / a cloud) → hubs (vDS, vSwitch, DRG, Transit Gateway…) → redes (port groups, VCNs, VPCs, VNets)
  const PROV_NAME = { oci: 'Oracle Cloud', aws: 'AWS', azure: 'Microsoft Azure', gcp: 'Google Cloud', vmware: 'vCenter', ovm: 'Oracle VM' };
  // ícones desenhados em SVG (sem imagens externas: saem iguais no PDF e no Word)
  const ICON = {
    // switch em 3D, como nos diagramas de rede (frente, topo e lateral, com as portas)
    switch: (x, y, w, c) => {
      const h = w * 0.26, d = w * 0.16, dark = shade(c, -28), light = shade(c, 30);
      let p = `<path d="M${x},${y + d} L${x + d},${y} L${x + w + d},${y} L${x + w},${y + d} Z" fill="${light}"/>`
        + `<path d="M${x + w},${y + d} L${x + w + d},${y} L${x + w + d},${y + h} L${x + w},${y + h + d} Z" fill="${dark}"/>`
        + `<rect x="${x}" y="${y + d}" width="${w}" height="${h}" fill="${c}"/>`;
      for (let i = 0; i < 8; i++) p += `<rect x="${x + 6 + i * ((w - 12) / 8)}" y="${y + d + h * 0.35}" width="${(w - 12) / 8 - 3}" height="${h * 0.32}" rx="1" fill="${shade(c, -45)}"/>`;
      return p;
    },
    // servidor (vCenter): duas unidades empilhadas
    server: (x, y, w, c) => {
      let p = '';
      for (let i = 0; i < 2; i++) { const yy = y + i * (w * 0.3); p += `<rect x="${x}" y="${yy}" width="${w}" height="${w * 0.26}" rx="4" fill="${c}"/><circle cx="${x + w - 10}" cy="${yy + w * 0.13}" r="3" fill="#7CFFB2"/><rect x="${x + 8}" y="${yy + w * 0.1}" width="${w * 0.45}" height="4" rx="2" fill="${shade(c, 40)}"/>`; }
      return p;
    },
    // nuvem
    cloud: (x, y, w, c) => `<path d="M${x + w * 0.25},${y + w * 0.55} a${w * 0.17},${w * 0.17} 0 0 1 ${w * 0.05},-${w * 0.33} a${w * 0.22},${w * 0.22} 0 0 1 ${w * 0.4},-${w * 0.06} a${w * 0.16},${w * 0.16} 0 0 1 ${w * 0.27},${w * 0.17} a${w * 0.12},${w * 0.12} 0 0 1 -${w * 0.02},${w * 0.24} Z" fill="${c}"/>`,
    // ícones de TI das redes (pelo nome): banco, web/DMZ, aplicação, backup, gerência, VPN, storage e estações
    db: (x, y, s, c) => `<g fill="none" stroke="${c}" stroke-width="1.7"><ellipse cx="${x + s / 2}" cy="${y + 4}" rx="${s / 2 - 1}" ry="3.5"/><path d="M${x + 1},${y + 4} v${s - 8} a${s / 2 - 1},3.5 0 0 0 ${s - 2},0 v-${s - 8}"/><path d="M${x + 1},${y + s / 2} a${s / 2 - 1},3.5 0 0 0 ${s - 2},0"/></g>`,
    globe: (x, y, s, c) => `<g fill="none" stroke="${c}" stroke-width="1.6"><circle cx="${x + s / 2}" cy="${y + s / 2}" r="${s / 2 - 1}"/><ellipse cx="${x + s / 2}" cy="${y + s / 2}" rx="${s / 4}" ry="${s / 2 - 1}"/><line x1="${x + 1}" y1="${y + s / 2}" x2="${x + s - 1}" y2="${y + s / 2}"/></g>`,
    app: (x, y, s, c) => `<g fill="none" stroke="${c}" stroke-width="1.6"><rect x="${x + 1}" y="${y + 2}" width="${s - 2}" height="${s - 4}" rx="2"/><line x1="${x + 1}" y1="${y + 7}" x2="${x + s - 1}" y2="${y + 7}"/></g><g fill="${c}"><circle cx="${x + 4}" cy="${y + 4.5}" r="1"/><circle cx="${x + 7}" cy="${y + 4.5}" r="1"/><rect x="${x + 5}" y="${y + 10}" width="${s - 10}" height="2" rx="1"/><rect x="${x + 5}" y="${y + 14}" width="${s - 14}" height="2" rx="1"/></g>`,
    backup: (x, y, s, c) => `<g fill="none" stroke="${c}" stroke-width="1.6"><rect x="${x + 1}" y="${y + 3}" width="${s - 2}" height="${s - 6}" rx="2"/><circle cx="${x + s * 0.33}" cy="${y + s / 2}" r="${s * 0.15}"/><circle cx="${x + s * 0.67}" cy="${y + s / 2}" r="${s * 0.15}"/><line x1="${x + s * 0.33}" y1="${y + s / 2 + s * 0.15}" x2="${x + s * 0.67}" y2="${y + s / 2 + s * 0.15}"/></g>`,
    mgmt: (x, y, s, c) => `<g fill="none" stroke="${c}" stroke-width="1.6"><circle cx="${x + s / 2}" cy="${y + s / 2}" r="${s * 0.18}"/>${[0, 45, 90, 135, 180, 225, 270, 315].map((a) => { const r1 = s * 0.3, r2 = s * 0.46, t = a * Math.PI / 180; return `<line x1="${x + s / 2 + r1 * Math.cos(t)}" y1="${y + s / 2 + r1 * Math.sin(t)}" x2="${x + s / 2 + r2 * Math.cos(t)}" y2="${y + s / 2 + r2 * Math.sin(t)}"/>`; }).join('')}</g>`,
    lock: (x, y, s, c) => `<g fill="none" stroke="${c}" stroke-width="1.7"><rect x="${x + 2}" y="${y + s * 0.45}" width="${s - 4}" height="${s * 0.5}" rx="2"/><path d="M${x + s * 0.3},${y + s * 0.45} v-${s * 0.12} a${s * 0.2},${s * 0.2} 0 0 1 ${s * 0.4},0 v${s * 0.12}"/></g>`,
    storage: (x, y, s, c) => `<g fill="none" stroke="${c}" stroke-width="1.6">${[0, 1, 2].map((i) => `<rect x="${x + 1}" y="${y + 1 + i * (s / 3)}" width="${s - 2}" height="${s / 3 - 2}" rx="1.5"/>`).join('')}</g><g fill="${c}">${[0, 1, 2].map((i) => `<circle cx="${x + s - 5}" cy="${y + s / 6 + i * (s / 3)}" r="1.2"/>`).join('')}</g>`,
    desktop: (x, y, s, c) => `<g fill="none" stroke="${c}" stroke-width="1.6"><rect x="${x + 1}" y="${y + 2}" width="${s - 2}" height="${s * 0.6}" rx="1.5"/><line x1="${x + s / 2}" y1="${y + 2 + s * 0.6}" x2="${x + s / 2}" y2="${y + s - 3}"/><line x1="${x + s * 0.3}" y1="${y + s - 2}" x2="${x + s * 0.7}" y2="${y + s - 2}"/></g>`,
    // rede (três nós ligados)
    net: (x, y, s, c) => `<g stroke="${c}" stroke-width="1.6" fill="none"><line x1="${x + s / 2}" y1="${y + 3}" x2="${x + 3}" y2="${y + s - 3}"/><line x1="${x + s / 2}" y1="${y + 3}" x2="${x + s - 3}" y2="${y + s - 3}"/><line x1="${x + 3}" y1="${y + s - 3}" x2="${x + s - 3}" y2="${y + s - 3}"/></g><g fill="${c}"><circle cx="${x + s / 2}" cy="${y + 3}" r="3"/><circle cx="${x + 3}" cy="${y + s - 3}" r="3"/><circle cx="${x + s - 3}" cy="${y + s - 3}" r="3"/></g>`
  };
  /** Ícone de TI da rede pelo nome (sem pista: o ícone de rede). */
  function roleOf(n) {
    const t = String(n.name || '').toLowerCase();
    if (/(^|[^a-z])(db|bd|sql|banco|database|data|oracle|ora|mysql|postgres|mongo|redis)([^a-z]|$)/.test(t)) return 'db';
    if (/dmz|web|www|front|public|publ|internet|wan|edge|proxy/.test(t)) return 'globe';
    if (/backup|bkp|vault|veeam|commvault/.test(t)) return 'backup';
    if (/mgmt|manage|gerenc|admin|oob|ilo|idrac|ipmi|vmotion|esxi|management|monitor/.test(t)) return 'mgmt';
    if (/vpn|ipsec|tunnel|tunel/.test(t)) return 'lock';
    if (/stor|iscsi|nfs|san|nas|vsan|smb/.test(t)) return 'storage';
    if (/vdi|desktop|user|usuar|wifi|wi-fi|corp|office|escrit|estac|lan/.test(t)) return 'desktop';
    if (/app|aplic|api|srv|server|prd|prod|hml|dev|test|qa/.test(t)) return 'app';
    return 'net';
  }
  /** Computadores pequenos (até 5) para as VMs da rede, como no diagrama de rede. */
  function devices(x, y, nVm, c) {
    const k = Math.min(nVm, 5); let s = '';
    for (let i = 0; i < k; i++) s += ICON.desktop(x + i * 13, y, 11, c);
    if (nVm > 5) s += `<text x="${x + k * 13 + 1}" y="${y + 9}" font-size="8.5" fill="${c}">+${nVm - 5}</text>`;
    return s;
  }
  function shade(hex, amt) {
    const n = parseInt(String(hex).replace('#', ''), 16); if (isNaN(n)) return hex;
    const ch = (v) => Math.max(0, Math.min(255, v + amt));
    return '#' + [ch(n >> 16), ch((n >> 8) & 255), ch(n & 255)].map((v) => v.toString(16).padStart(2, '0')).join('');
  }

  // ── Detalhado das clouds: tudo dentro da zona da cloud; cada subnet mostra o caminho (rota padrão) e cada rede
  //    liga às saídas que usa (Internet Gateway, NAT, VPN, DRG/Transit Gateway, firewall) — e só elas saem da zona ──
  const PATH = {
    internet: ['Internet', '#4b5170', '#eef0f6'], nat: ['NAT', '#b86e00', '#fff3df'], vpn: ['VPN', '#c23b6c', '#fdf0f4'],
    hub: ['Hub', '#5E3FE1', '#f0ecff'], peering: ['Peering', '#00845f', '#e6f7f2'], firewall: ['Firewall', '#b3261e', '#fdecea'],
    service: ['Serviços', '#0b6fa4', '#e7f3fa'], none: ['Isolada', '#8a91ad', '#f2f3f8']
  };
  const EXIT = {
    'x:internet': ['INTERNET GATEWAY', 'internet'], 'x:nat': ['NAT GATEWAY', 'nat'], 'x:fw': ['FIREWALL / NVA', 'firewall'],
    'x:svc': ['SERVICE GATEWAY', 'service'], 'x:vpn': ['VPN GATEWAY', 'vpn']
  };
  const exitName = (v) => v[0].charAt(0) + v[0].slice(1).toLowerCase().replace(/^at /, 'AT ').replace(/^pn /, 'PN ').replace(/ nva$/, ' NVA');
  /** Caminhos de uma rede: pela rota de cada subnet (sincronização nova) ou, sem rotas, pelos gateways e ligações. */
  function netPaths(n, m) {
    const subs = n.subnets || []; const ls = (m.links || []).filter((l) => l.a === n.id || l.b === n.id); const other = (l) => (l.a === n.id ? l.b : l.a);
    const out = new Set(); const routed = subs.some((s) => s.egress);
    if (routed) subs.forEach((s) => { if (s.egress && s.egress !== 'none') out.add(s.egress); (s.private || []).forEach((k) => out.add(k)); });
    else {
      if (ls.some((l) => l.type === 'internet')) out.add('internet');
      if ((n.gateways || []).some((g) => /NAT/i.test(g.type))) out.add('nat');
      if ((n.gateways || []).some((g) => /Firewall/i.test(g.type))) out.add('firewall');
    }
    if (ls.some((l) => other(l) === 'onprem')) out.add('vpn');
    out.delete('peering');
    return out;
  }
  /** Tipos de caminho escondidos (ex.: peering e hub de testes ou só internos): somem as etiquetas, as linhas e a saída. */
  const pathOffOf = (d) => new Set(Array.isArray(d.pathOff) ? d.pathOff.filter((k) => PATH[k]) : []);
  /** Linhas das redes até as saídas: 'all' (todas), 'hubs' (só hubs, firewall e VPN; internet/NAT/serviços ficam nas etiquetas), 'none'. */
  const LINES = [['all', 'Todas'], ['hubs', 'Só hubs, firewall e VPN'], ['none', 'Nenhuma (só as etiquetas)']];
  /** Visão da zona: resumida (padrão: só as linhas de hubs/firewall/VPN, túneis repetidos numa linha com "+N", redes
   *  agrupadas pelo hub) ou completa (como antes: todas as linhas, cada túnel com o seu rótulo, redes na ordem da sync). */
  const fullOf = (d) => d.zoneView === 'full';
  const linesOf = (d) => (fullOf(d) ? 'all' : LINES.some(([k]) => k === d.pathLines) ? d.pathLines : 'hubs');
  function zone(d, pos, frag) {
    const m = d.model || {};
    const hidden = new Set(d.hidden || []);
    // Livre: tudo (com "Resumir linhas"); Detalhado: linhas retas e só os caminhos principais (internet, NAT, VPN, hubs,
    // firewall) — serviços da cloud e peering saem
    const zst = frag.style || styleOf(d), det = zst === 'tree';
    const off = pathOffOf(d); if (det) ['service', 'peering'].forEach((k) => off.add(k));
    const lines = det ? 'all' : linesOf(d);
    const lineOk = (k) => lines === 'all' || (lines === 'hubs' && (k === 'hub' || k === 'firewall' || k === 'vpn'));
    let nets = (m.networks || []).filter((n) => !hidden.has(n.id)).slice(0, 80);
    if (!nets.length) return null;
    const ids = new Set(nets.map((n) => n.id));
    const hubById = Object.fromEntries((m.hubs || []).map((x) => [x.id, x]));
    const name = Object.fromEntries((m.networks || []).map((n) => [n.id, n.name]));
    const accent = nodeColorOf(d, 'root') || COLOR[d.provider] || '#5E3FE1';
    const edges = []; const outer = [];
    // saídas usadas por cada rede
    const exits = {}; const useExit = (k, n) => { (exits[k] = exits[k] || new Set()).add(n.id); };
    const hubKids = {};
    frag.kin = []; // quem usa o quê, mesmo quando a linha não é desenhada (duplo clique seleciona os conectados)
    const edge = (k, e) => { frag.kin.push([e.a, e.b, e.type]); if (lineOk(k)) edges.push(e); };
    nets.forEach((n) => {
      const p = netPaths(n, m); off.forEach((k) => p.delete(k));
      if (p.has('internet')) { useExit('x:internet', n); edge('internet', { a: n.id, b: 'x:internet', type: 'internet', nolabel: true }); }
      if (p.has('nat')) { useExit('x:nat', n); edge('nat', { a: n.id, b: 'x:nat', type: 'nat', nolabel: true }); }
      if (p.has('firewall')) { useExit('x:fw', n); edge('firewall', { a: n.id, b: 'x:fw', type: 'auto' }); }
      if (p.has('service')) { useExit('x:svc', n); edge('service', { a: n.id, b: 'x:svc', type: 'auto' }); }
      const direct = off.has('vpn') ? [] : (m.links || []).filter((l) => (l.a === n.id || l.b === n.id) && (l.a === 'onprem' || l.b === 'onprem'));
      if (direct.length) { useExit('x:vpn', n); edge('vpn', { a: n.id, b: 'x:vpn', type: 'vpn', nolabel: true }); direct.forEach((l) => outer.push({ a: 'x:vpn', b: 'onprem', type: l.type === 'dedicated' ? 'dedicated' : 'vpn', label: l.label })); }
    });
    (m.links || []).forEach((l) => {
      const [hb, o] = hubById[l.a] ? [l.a, l.b] : hubById[l.b] ? [l.b, l.a] : [null, null];
      if (!hb) return;
      if (ids.has(o) && !off.has('hub')) { (hubKids[hb] = hubKids[hb] || new Set()).add(o); edge('hub', { a: o, b: hb, type: 'auto' }); }
      if (o === 'onprem' && !off.has('vpn')) outer.push({ a: hb, b: 'onprem', type: l.type === 'dedicated' ? 'dedicated' : 'vpn', label: l.label });
    });
    // menos cruzamentos: as redes de um mesmo hub ficam juntas, na ordem dos hubs (da esquerda para a direita)
    const hubIdx = Object.fromEntries((m.hubs || []).map((x, i) => [x.id, i]));
    const firstHub = (n) => Math.min(99, ...Object.keys(hubKids).filter((hb) => hubKids[hb].has(n.id)).map((hb) => hubIdx[hb]));
    const order = new Map(nets.map((n, i) => [n.id, i]));
    if (!fullOf(d)) nets = nets.slice().sort((a, b) => firstHub(a) - firstHub(b) || order.get(a.id) - order.get(b.id));
    const hubs = (m.hubs || []).filter((x) => hubKids[x.id] || outer.some((l) => l.a === x.id));
    if (exits['x:internet']) outer.push({ a: 'x:internet', b: 'internet', type: 'internet', label: 'Internet' });
    if (exits['x:nat']) outer.push({ a: 'x:nat', b: 'internet', type: 'internet', label: 'Saída NAT' });
    if (exits['x:fw']) outer.push({ a: 'x:fw', b: 'internet', type: 'internet', label: 'Saída filtrada' });
    const exitIds = ['x:internet', 'x:nat', 'x:fw', 'x:svc'].filter((k) => exits[k]);
    const rightIds = [...(exits['x:vpn'] ? ['x:vpn'] : []), ...hubs.map((x) => x.id)];
    const hasNet = outer.some((l) => l.b === 'internet'), hasOn = outer.some((l) => l.b === 'onprem');
    // medidas
    const CW = 244, G = 18, ZP = 22, XW = 128, XH = 74, EW = 132, EH = 78;
    const cols = Math.max(1, Math.min(4, nets.length));
    const exitN = exitIds.length + rightIds.length;
    const title0 = (PROV_NAME[d.provider] || 'Cloud') + (d.account ? ' · ' + d.account : '');
    const HW = Math.min(300, Math.max(150, 50 + title0.length * 7.4)); // cabeçalho à esquerda das saídas (as linhas da internet não passam por cima)
    const innerW = Math.max(cols * CW + (cols - 1) * G, HW + 24 + exitN * XW + (exitN - 1) * 26, 560);
    const Wt = innerW + 2 * ZP + 2 * PAD;
    const out = [];
    const zx = PAD, zw = Wt - 2 * PAD;
    let y = PAD;
    // fora da zona: Internet (esquerda) e on-premises (direita)
    const extY = y;
    if (hasNet || hasOn) y += EH + 46;
    const zy = y;
    // cabeçalho da zona (a "raiz"): nuvem + nome da cloud + regiões
    const dcs = [...new Set((m.hubs || []).map((x) => x.region).concat(nets.map((n) => n.region)).filter(Boolean))];
    const title = (PROV_NAME[d.provider] || 'Cloud') + (d.account ? ' · ' + d.account : '');
    const hw = Math.max(150, 46 + title.length * 7.4, 46 + Math.min(dcs.join(' · ').length, 60) * 5.4);
    const hy = zy + 30 + 74 / 2 - 22;
    pos.root = { x: zx + 14, y: hy + 2, w: hw, h: 38 };
    frag.root = ownIcon(d, 'root', zx + 16, hy, 34, () => logoAt(d.provider, zx + 16, hy, 34, () => ICON.cloud(zx + 16, hy, 34, accent)))
      + `<text x="${zx + 58}" y="${hy + 18}" font-size="13" font-weight="800" fill="#1f2547">${esc(cut(title, 40))}</text>`
      + (dcs.length ? `<text x="${zx + 58}" y="${hy + 33}" font-size="9.5" fill="#6b7194">${esc(cut(dcs.slice(0, 4).join(' · ') + (dcs.length > 4 ? ` +${dcs.length - 4}` : ''), 60))}</text>` : '');
    out.push(frag.root);
    // linha das saídas (dentro da zona, no alto): internet/NAT/firewall à esquerda, VPN e hubs à direita
    const xy = zy + 30;
    const all = [...exitIds, ...rightIds];
    const rowW = all.length * XW + (all.length - 1) * 26;
    let xx = Math.max(zx + ZP + HW + 24, zx + zw / 2 - rowW / 2);
    const exitArt = (id, x0) => {
      let label, sub, col, icon;
      if (EXIT[id]) {
        const [t, k] = EXIT[id]; col = nodeColorOf(d, id) || PATH[k][1]; label = t;
        const nn = exits[id].size; sub = `${nn} rede${nn > 1 ? 's' : ''}`;
        const gwNames = [...new Set(nets.filter((n) => exits[id].has(n.id)).flatMap((n) => (n.subnets || []).filter((s) => s.egress === k && s.via).map((s) => s.via)))];
        if (gwNames.length === 1) sub = cut(gwNames[0], 20) + ' · ' + sub;
        icon = k === 'internet' ? ICON.globe(x0 + XW / 2 - 14, xy + 6, 28, col) : k === 'vpn' ? ICON.lock(x0 + XW / 2 - 12, xy + 6, 26, col)
          : k === 'firewall' && EQ.firewall ? EQ.firewall[2](x0 + XW / 2 - 15, xy + 4, 30, col) : k === 'service' ? ICON.cloud(x0 + XW / 2 - 16, xy + 2, 32, col)
            : `<rect x="${x0 + XW / 2 - 18}" y="${xy + 8}" width="36" height="24" rx="5" fill="${col}"/><text x="${x0 + XW / 2}" y="${xy + 24}" font-size="10" font-weight="800" text-anchor="middle" fill="#fff">NAT</text>`;
      } else {
        const hb = hubById[id]; col = nodeColorOf(d, id) || '#0b6fa4'; label = String(hb.type || 'HUB').toUpperCase(); sub = hb.name;
        icon = ICON.switch(x0 + 34, xy + 12, XW - 76, col);
      }
      icon = ownIcon(d, id, x0 + XW / 2 - 15, xy + 5, 30, () => icon);
      return `<rect x="${x0}" y="${xy}" width="${XW}" height="${XH}" rx="10" fill="#fff" stroke="${col}" stroke-opacity=".45"/>` + icon
        + `<text x="${x0 + XW / 2}" y="${xy + 50}" font-size="8.8" font-weight="800" text-anchor="middle" letter-spacing=".04em" fill="${col}">${esc(cut(label, 22))}</text>`
        + `<text x="${x0 + XW / 2}" y="${xy + 64}" font-size="9.5" text-anchor="middle" fill="#4b5170">${esc(cut(sub, 24))}</text>`;
    };
    all.forEach((id) => { pos[id] = { x: xx, y: xy, w: XW, h: XH }; frag[id] = exitArt(id, xx); out.push(frag[id]); xx += XW + 26; });
    // externos, acima do centro das saídas de cada lado
    const midOf = (list) => { const ps = list.map((k) => pos[k]).filter(Boolean); return ps.length ? (Math.min(...ps.map((p) => p.x)) + Math.max(...ps.map((p) => p.x + p.w))) / 2 : zx + zw / 2; };
    const ext = (id, cx, label, sub, art) => { const x0 = cx - EW / 2; pos[id] = { x: x0, y: extY, w: EW, h: EH }; frag[id] = art(x0) + `<text x="${cx}" y="${extY + 58}" font-size="11.5" font-weight="700" text-anchor="middle" fill="#1f2547">${esc(label)}</text>` + (sub ? `<text x="${cx}" y="${extY + 72}" font-size="9.5" text-anchor="middle" fill="#6b7194">${esc(cut(sub, 26))}</text>` : ''); out.push(frag[id]); };
    let ix = hasNet ? midOf(exitIds.length ? exitIds : all) : 0, ox = hasOn ? midOf(rightIds.length ? rightIds : all) : 0;
    if (hasNet && hasOn && Math.abs(ix - ox) < EW + 30) { const c = (ix + ox) / 2; ix = c - EW / 2 - 20; ox = c + EW / 2 + 20; }
    if (hasNet) ext('internet', ix, 'Internet', '', (x0) => ownIcon(d, 'internet', x0 + EW / 2 - 20, extY + 4, 40, (c) => ICON.globe(x0 + EW / 2 - 20, extY + 4, 40, c || '#4b5170')));
    if (hasOn) { const kinds = [...new Set(outer.filter((l) => l.b === 'onprem').map((l) => (l.type === 'dedicated' ? String(l.label || 'Dedicado').split(' · ')[0] : 'VPN')))]; ext('onprem', ox, 'On-premises', kinds.join(', '), (x0) => ownIcon(d, 'onprem', x0 + EW / 2 - 20, extY + 4, 40, (c) => (EQ.datacenter ? EQ.datacenter[2](x0 + EW / 2 - 20, extY + 4, 40, c || EQ.datacenter[1]) : ICON.server(x0 + EW / 2 - 18, extY + 6, 36, c || '#3d4466')))); }
    // redes: cartões com a lista de subnets e o caminho de cada uma
    const MAXS = 6;
    const cardH = (n) => { const s = (n.subnets || []).length; const peer = !off.has('peering') && (m.links || []).some((l) => l.type === 'peering' && (l.a === n.id || l.b === n.id)); return 46 + Math.max(1, Math.min(s, MAXS)) * 17 + (s > MAXS ? 14 : 0) + (peer ? 18 : 0) + 6; }; // sem subnets: a linha do aviso
    const card = (n, nx, ry) => {
      const subs = n.subnets || []; const H = cardH(n);
      pos[n.id] = { x: nx, y: ry, w: CW, h: H };
      let c = `<rect x="${nx}" y="${ry}" width="${CW}" height="${H}" rx="9" fill="#fff" stroke="#cfd5e6"/><rect x="${nx}" y="${ry}" width="${CW}" height="4" rx="2" fill="${nodeColorOf(d, n.id) || accent}"/>`
        + ownIcon(d, n.id, nx + 9, ry + 11, 22, (c1) => ICON[roleOf(n)](nx + 10, ry + 12, 20, c1 || accent), accent)
        + `<text x="${nx + 38}" y="${ry + 23}" font-size="11.5" font-weight="700" fill="#1f2547">${esc(cut(n.name, 24))}</text>`
        + `<text x="${nx + 38}" y="${ry + 37}" font-size="9.5" fill="#6b7194">${esc(cut([n.cidr, n.group].filter(Boolean).join(' · '), 34))}</text>`;
      subs.slice(0, MAXS).forEach((s, i) => {
        const yy = ry + 52 + i * 17;
        const hubT = hubs[0] ? String(hubs[0].type).replace(/Transit Gateway/i, 'TGW') : 'Hub';
        const short = (x) => (x === 'hub' ? hubT : x === 'service' ? 'SGW' : x === 'firewall' ? 'FW' : PATH[x][0]);
        const eg = s.egress || (s.public === true ? 'internet' : '');
        // caminhos da subnet sem os tipos escondidos; sem rota padrão mas com rotas privadas (ex.: só on-premises pelo
        // DRG), a etiqueta mostra esse caminho; sem nada, "Isolada"
        const ks = [eg && eg !== 'none' ? eg : '', ...(s.private || [])].filter((x, i, a) => x && PATH[x] && x !== 'none' && !off.has(x) && a.indexOf(x) === i);
        const k = ks[0] || (eg === 'none' && !off.has('none') && !(s.private || []).length ? 'none' : '');
        const rest = ks.slice(1);
        const [, fg, bg] = k ? PATH[k] : ['', '#8a91ad', '#f2f3f8'];
        const pill = k ? [short(k), ...rest.map(short)].join(' · ') : '';
        c += `<text x="${nx + 12}" y="${yy + 3}" font-size="9.5" fill="#1f2547">${esc(cut(s.name, 15))}</text><text x="${nx + 92}" y="${yy + 3}" font-size="8.8" fill="#8a91ad">${esc(cut(s.cidr, 15))}</text>`;
        if (pill) { const w = Math.min(78, 12 + pill.length * 4.5); c += `<rect x="${nx + CW - 8 - w}" y="${yy - 7}" width="${w}" height="13" rx="6.5" fill="${bg}"/><text x="${nx + CW - 8 - w / 2}" y="${yy + 2.4}" font-size="8" font-weight="700" text-anchor="middle" fill="${fg}">${esc(cut(pill, 16))}</text>`; }
      });
      let fy = ry + 52 + Math.max(1, Math.min(subs.length, MAXS)) * 17;
      if (subs.length > MAXS) { c += `<text x="${nx + 12}" y="${fy + 2}" font-size="9" fill="#8a91ad">+ ${subs.length - MAXS} subnet(s)</text>`; fy += 14; }
      const peers = off.has('peering') ? [] : (m.links || []).filter((l) => l.type === 'peering' && (l.a === n.id || l.b === n.id)).map((l) => name[l.a === n.id ? l.b : l.a]).filter(Boolean);
      if (peers.length) c += `<text x="${nx + 12}" y="${fy + 4}" font-size="9" font-weight="600" fill="#00845f">↔ ${esc(cut(peers.join(', '), 34))}</text>`;
      if (!subs.length) c += `<text x="${nx + 12}" y="${ry + 56}" font-size="9" fill="#8a91ad">sem subnets</text>`;
      out.push(c); frag[n.id] = c;
    };
    let ry = xy + XH + 54;
    const gx = zx + zw / 2 - (cols * CW + (cols - 1) * G) / 2;
    for (let r = 0; r * cols < nets.length; r++) {
      const row = nets.slice(r * cols, r * cols + cols);
      row.forEach((n, i) => card(n, gx + i * (CW + G), ry));
      ry += Math.max(...row.map(cardH)) + 30;
    }
    const zh = ry - zy - 8;
    frag.zone = { ids: ['root', ...all, ...nets.map((n) => n.id)], color: accent };
    const zoneBox = `<rect x="${zx}" y="${zy}" width="${zw}" height="${zh}" rx="16" fill="${accent}" fill-opacity=".035" stroke="${accent}" stroke-opacity=".55" stroke-width="1.6" stroke-dasharray="7 5"/>`;
    // ligações: rede → saída (sem rótulo; a cor diz o caminho) e saída → internet / on-premises (com rótulo)
    // vários túneis entre o mesmo hub e o on-premises: uma linha só, com o 1º rótulo e "+N" (os rótulos não se amontoam)
    const merged = []; const byPair = {};
    dedupe(outer).forEach((l) => { const k = [l.a, l.b, l.type].join('|'); if (byPair[k]) { byPair[k].n++; return; } byPair[k] = Object.assign({}, l, { n: 1 }); merged.push(byPair[k]); });
    if (fullOf(d)) { merged.length = 0; dedupe(outer).forEach((l) => merged.push(Object.assign({}, l))); }
    merged.forEach((l) => { if (l.n > 1) l.label = `${cut(l.label || (l.type === 'dedicated' ? 'Dedicado' : 'VPN'), 18)} +${l.n - 1}`; });
    edges.concat(merged).forEach((l) => { frag.edges.push([l.a, l.b, l.type, l.label, l.nolabel]); });
    if (!off.has('peering')) (m.links || []).forEach((l) => { if (l.type === 'peering' && ids.has(l.a) && ids.has(l.b)) frag.edges.push([l.a, l.b, 'peering']); });
    const bends = viewRead(d, det ? 'tree' : 'free').bends;
    const mine = (ls) => ls.map((l) => autoLink(d, [l.a, l.b, l.type, l.label, l.nolabel])).filter((l) => linkOn(d, l)); // com o que o usuário mudou
    const L1 = linksSvg(mine(edges), pos, true, !!frag.hit, null, det ? 'all' : false, false, bends, true);
    const L2 = linksSvg(mine(merged), pos, true, !!frag.hit, null, det ? 'all' : false, false, bends, true);
    // legenda: caminhos
    const ly = ry + 8; let lx = PAD; let legend = `<text x="${lx}" y="${ly + 1}" font-size="10" font-weight="700" fill="#6b7194">Caminho da subnet:</text>`; lx += 104;
    const usedK = new Set(nets.flatMap((n) => (n.subnets || []).flatMap((s) => [s.egress === 'none' && (s.private || []).length ? '' : s.egress || (s.public === true ? 'internet' : ''), ...(s.private || [])]).filter(Boolean)));
    Object.entries(PATH).filter(([k]) => !off.has(k) && (usedK.has(k) || k === 'internet' || k === 'nat' || k === 'vpn')).forEach(([k, [t, fg, bg]]) => { const w = 14 + t.length * 5.6; legend += `<rect x="${lx}" y="${ly - 9}" width="${w}" height="14" rx="7" fill="${bg}"/><text x="${lx + w / 2}" y="${ly + 1}" font-size="9" font-weight="700" text-anchor="middle" fill="${fg}">${t}</text>`; lx += w + 8; });
    const more = (m.networks || []).filter((n) => !hidden.has(n.id)).length - nets.length;
    return { W: Wt, H: ly + 16, body: zoneBox + L1.body + L2.body + out.join(''), legY: ly - 10, zone: true,
      legend: `${legend}${more > 0 ? `<text x="${Wt - PAD}" y="${ly + 1}" font-size="10" text-anchor="end" fill="#9098b8">+ ${more} rede(s) fora do desenho</text>` : ''}` };
  }
  const dedupe = (ls) => { const s = new Set(); return ls.filter((l) => { const k = [l.a, l.b, l.type, l.label].join('|'); if (s.has(k)) return false; s.add(k); return true; }); };
  function tree(d, pos, frag = { edges: [] }) {
    if (isZone(d)) return zone(d, pos, frag);
    const m = d.model || {};
    const hidden = new Set(d.hidden || []);
    const nets = (m.networks || []).filter((n) => !hidden.has(n.id)).slice(0, 80);
    if (!nets.length) return null;
    const ids = new Set(nets.map((n) => n.id));
    const hubById = Object.fromEntries((m.hubs || []).map((x) => [x.id, x]));
    const name = Object.fromEntries((m.networks || []).map((n) => [n.id, n.name]));
    const accent = nodeColorOf(d, 'root') || COLOR[d.provider] || '#5E3FE1';
    const SW = '#0b6fa4'; // azul dos switches, como nos diagramas de rede
    // cada rede vai para baixo do 1º hub a que está ligada; sem hub, direto na raiz
    const parentOf = {}; const onprem = {};
    (m.links || []).forEach((l) => {
      const [hb, o] = hubById[l.a] ? [l.a, l.b] : hubById[l.b] ? [l.b, l.a] : [null, null];
      if (!hb) return;
      if (ids.has(o) && !parentOf[o]) parentOf[o] = hb;
      if (o === 'onprem') (onprem[hb] = onprem[hb] || []).push(l);
    });
    (m.links || []).forEach((l) => { if (l.type === 'peering' && ids.has(l.a) && ids.has(l.b)) frag.edges.push([l.a, l.b, 'peering']); });
    const groups = [];
    for (const hb of m.hubs || []) { const kids = nets.filter((n) => parentOf[n.id] === hb.id); if (kids.length) groups.push({ hub: hb, kids }); }
    const loose = nets.filter((n) => !parentOf[n.id]);
    if (loose.length) groups.push({ hub: null, kids: loose });
    // tags de cada rede (internet, peering, VPN, gateways, VMs…)
    const tagsOf = (n) => {
      const t = []; const ls = (m.links || []).filter((l) => l.a === n.id || l.b === n.id); const other = (l) => (l.a === n.id ? l.b : l.a);
      if (ls.some((l) => l.type === 'internet')) t.push(['internet', 'Internet']);
      ls.filter((l) => l.type === 'peering' && name[other(l)]).forEach((l) => t.push(['peering', '↔ ' + cut(name[other(l)], 14)]));
      ls.filter((l) => other(l) === 'onprem').forEach((l) => t.push([l.type === 'dedicated' ? 'dedicated' : 'vpn', String(l.label || 'VPN').split(' · ')[0]]));
      if (d.showGateways !== false) [...new Set((n.gateways || []).map((g) => SHORT[g.type] || g.type).filter((g) => g !== 'IGW' && g !== 'LPG' && g !== 'VGW'))].forEach((g) => t.push(['gw', g]));
      return t.slice(0, 4);
    };
    // medidas: no máximo 2 hubs por faixa (o desenho cresce para baixo, não para os lados — o texto continua legível no PDF)
    const CW = 176, CH = 74, G = 16, HUBW = 120, BG = 48;
    const bands = []; for (let i = 0; i < groups.length; i += 2) bands.push(groups.slice(i, i + 2));
    bands.forEach((b) => b.forEach((gr) => { gr.cols = Math.max(1, Math.min(gr.kids.length, b.length === 1 ? 4 : 2)); gr.w = Math.max(HUBW + 40, gr.cols * CW + (gr.cols - 1) * G); }));
    const bandW = bands.map((b) => b.reduce((s, g) => s + g.w, 0) + (b.length - 1) * BG);
    const SPINE = 10; // tronco à esquerda que liga a raiz às faixas de baixo (longe dos blocos, sem linhas paralelas coladas)
    const Wt = Math.max(640, ...bandW) + 2 * PAD + 60;
    const out = []; const lines = [];
    // raiz
    const rootW = 96, rootX = Wt / 2 - rootW / 2, rootY = PAD;
    const dcs = [...new Set((m.hubs || []).map((x) => x.region).concat(nets.map((n) => n.region)).filter(Boolean))].slice(0, 3);
    const isVM = d.provider === 'vmware' || !!(BT.data.providers[d.provider] || {}).onprem;
    pos.root = { x: rootX, y: rootY - 4, w: rootW, h: 86 };
    frag.root = ownIcon(d, 'root', rootX + 24, rootY, rootW - 48, (c1) => logoAt(d.provider, rootX + 22, rootY, rootW - 44, () => (isVM ? ICON.server(rootX + 14, rootY, rootW - 28, c1 || '#3d4466') : ICON.cloud(rootX + 6, rootY - 4, rootW - 12, accent))))
      + `<text x="${Wt / 2}" y="${rootY + 62}" font-size="13" font-weight="700" text-anchor="middle" fill="#1f2547">${esc(PROV_NAME[d.provider] || 'Rede')}${d.account ? ' · ' + esc(d.account) : ''}</text>`
      + (dcs.length ? `<text x="${Wt / 2}" y="${rootY + 77}" font-size="10" text-anchor="middle" fill="#6b7194">${esc(dcs.join(' · '))}</text>` : '');
    out.push(frag.root);
    const line = (pts, color = '#9aa3c7') => lines.push(`<path d="M${pts.map((p) => p.map((v) => Math.round(v * 10) / 10).join(',')).join(' L')}" fill="none" stroke="${color}" stroke-width="1.8" stroke-linejoin="round"/>`);
    const card = (n, nx, ry) => {
      pos[n.id] = { x: nx, y: ry, w: CW, h: CH };
      const subs = n.subnets || []; const pub = subs.filter((s) => s.public === true).length;
      const l2 = [n.cidr, subs.length ? `${subs.length} subnet${subs.length !== 1 ? 's' : ''}${pub ? ` (${pub} púb.)` : ''}` : ''].filter(Boolean).join(' · ');
      let c = `<rect x="${nx}" y="${ry}" width="${CW}" height="${CH}" rx="9" fill="#fff" stroke="#cfd5e6"/><rect x="${nx}" y="${ry}" width="${CW}" height="4" rx="2" fill="${nodeColorOf(d, n.id) || accent}"/>`
        + ownIcon(d, n.id, nx + 9, ry + 12, 22, (c1) => ICON[roleOf(n)](nx + 10, ry + 13, 20, c1 || accent), accent)
        + `<text x="${nx + 38}" y="${ry + 24}" font-size="11.5" font-weight="700" fill="#1f2547">${esc(cut(n.name, 19))}</text>`
        + `<text x="${nx + 38}" y="${ry + 38}" font-size="9.5" fill="#6b7194">${esc(cut(l2, 27))}</text>`;
      let tx = nx + 8;
      // VMs (vCenter): computadores à direita; as etiquetas ficam no espaço que sobra
      const vm = (n.gateways || []).map((g) => (String(g.type).match(/^(\d+) VMs?$/) || [])[1]).find(Boolean);
      const nVm = vm ? Number(vm) : 0;
      const devW = nVm ? Math.min(nVm, 5) * 13 + (nVm > 5 ? 16 : 0) : 0;
      if (nVm) c += devices(nx + CW - 8 - devW, ry + 52, nVm, '#8a93b5');
      tagsOf(n).filter(([k, t]) => !/^\d+ VMs?$/.test(t)).forEach(([k, t]) => { const [bg, fg] = TAG[k]; const w = 10 + t.length * 5.1; if (tx + w > nx + CW - 10 - devW) return; c += `<rect x="${tx}" y="${ry + 50}" width="${w}" height="15" rx="7.5" fill="${bg}"/><text x="${tx + w / 2}" y="${ry + 60.8}" font-size="8.8" font-weight="600" text-anchor="middle" fill="${fg}">${esc(t)}</text>`; tx += w + 4; });
      out.push(c); frag[n.id] = c;
    };
    let y = rootY + 100;
    let firstBus = null;
    bands.forEach((band, bi) => {
      let x = (Wt - bandW[bi]) / 2;
      const busY = y; const hubTop = y + 22; let bandH = 0; const tops = [];
      band.forEach((gr) => {
        const cx = x + gr.w / 2; const col = gr.hub ? SW : '#9aa3c7';
        let childTop;
        if (gr.hub) {
          const hs0 = out.length;
          const hc = nodeColorOf(d, gr.hub.id) || SW;
          out.push(ownIcon(d, gr.hub.id, cx - 20, hubTop + 2, 40, () => ICON.switch(cx - HUBW / 2, hubTop, HUBW - 16, hc)));
          pos[gr.hub.id] = { x: cx - HUBW / 2, y: hubTop, w: HUBW, h: (onprem[gr.hub.id] || []).length ? 92 : 76 };
          frag.edges.push(['root', gr.hub.id]); gr.kids.forEach((n) => frag.edges.push([gr.hub.id, n.id]));
          out.push(`<text x="${cx}" y="${hubTop + 58}" font-size="10" font-weight="700" text-anchor="middle" fill="${hc}" letter-spacing=".05em">${esc(String(gr.hub.type).toUpperCase())}</text><text x="${cx}" y="${hubTop + 72}" font-size="12" font-weight="600" text-anchor="middle" fill="#1f2547">${esc(cut(gr.hub.name, 26))}</text>`);
          const op = onprem[gr.hub.id] || [];
          if (op.length) { const types = [...new Set(op.map((l) => (l.type === 'dedicated' ? String(l.label || 'Dedicado').split(' · ')[0] : 'VPN')))]; out.push(`<text x="${cx}" y="${hubTop + 86}" font-size="9.5" text-anchor="middle" fill="#c23b6c">⇄ on-premises: ${esc(types.join(', '))}${op.length > 1 ? ` (${op.length})` : ''}</text>`); }
          frag[gr.hub.id] = out.slice(hs0).join('');
          tops.push(cx);
          childTop = hubTop + 108;
          line([[cx, hubTop + 76 + (op.length ? 14 : 0)], [cx, childTop - 16]], col);
        } else { gr.kids.forEach((n) => frag.edges.push(['root', n.id])); tops.push(cx); childTop = hubTop + 20; line([[cx, hubTop - 22], [cx, childTop - 16]], col); }
        // redes: linhas de até "cols"; a 1ª ligada ao hub por cima, as de baixo por um tronco à esquerda do bloco
        const rowW = gr.cols * CW + (gr.cols - 1) * G; const x0 = cx - rowW / 2; const sx = x0 - 9;
        const rows = Math.ceil(gr.kids.length / gr.cols);
        for (let r = 0; r < rows; r++) {
          const ry = childTop + r * (CH + 34); const bus = ry - 16;
          const row = gr.kids.slice(r * gr.cols, r * gr.cols + gr.cols);
          const centers = row.map((_, i) => x0 + i * (CW + G) + CW / 2);
          const left = r === 0 ? Math.min(cx, centers[0], rows > 1 ? sx : Infinity) : sx;
          const right = r === 0 ? Math.max(cx, centers[centers.length - 1]) : centers[centers.length - 1];
          line([[left, bus], [right, bus]], col);
          if (r > 0) line([[sx, bus - CH - 34], [sx, bus]], col);
          row.forEach((n, i) => { line([[centers[i], bus], [centers[i], ry]], col); card(n, x0 + i * (CW + G), ry); });
        }
        bandH = Math.max(bandH, childTop - hubTop + rows * (CH + 34));
        x += gr.w + BG;
      });
      // raiz → hubs da faixa: barramento; faixas de baixo descem pelo tronco da esquerda
      const lft = Math.min(...tops, bi === 0 ? Wt / 2 : Infinity), rgt = Math.max(...tops, bi === 0 ? Wt / 2 : -Infinity);
      if (bi === 0) { line([[Wt / 2, rootY + 84], [Wt / 2, busY]]); firstBus = busY; }
      if (bands.length > 1) { line([[SPINE, busY], [lft, busY]]); if (bi > 0) line([[SPINE, firstBus], [SPINE, busY]]); }
      line([[bi === 0 ? lft : Math.min(lft, SPINE), busY], [rgt, busY]]);
      tops.forEach((tx2) => line([[tx2, busY], [tx2, hubTop]], '#9aa3c7'));
      y = hubTop + bandH + 26;
    });
    // legenda
    const ly = y + 4; let lx = PAD;
    const leg = [[SW, 'Switch / hub (vDS, vSwitch, DRG, Transit Gateway…)', 'sw'], [accent, 'Rede (port group, VCN, VPC, VNet)', 'net']];
    let legend = '';
    leg.forEach(([c, t, k]) => { legend += k === 'sw' ? `<rect x="${lx}" y="${ly - 8}" width="16" height="10" rx="2" fill="${c}"/>` : ICON.net(lx, ly - 10, 14, c); legend += `<text x="${lx + 22}" y="${ly + 1}" font-size="10" fill="#6b7194">${esc(t)}</text>`; lx += 34 + t.length * 5.3; });
    const more = (m.networks || []).filter((n) => !hidden.has(n.id)).length - nets.length;
    const H = ly + 16;
    return { W: Wt, H, body: lines.join('') + out.join(''), legY: ly - 10, legend: `${legend}${more > 0 ? `<text x="${Wt - PAD}" y="${ly + 1}" font-size="10" text-anchor="end" fill="#9098b8">+ ${more} rede(s) fora do desenho</text>` : ''}` };
  }
  // ── Itens e ligações manuais (v7.7): equipamentos prontos ou ícones próprios, sempre do mesmo tamanho ──
  //   data.extra = { items: [{ id, kind, icon?, name, sub, place: 'top'|'bottom' }],
  //                  links: [{ id, a, b, type: 'vpn'|'mpls'|'dedicated'|'internet'|'lan'|…|'line', label,
  //                            line?: 'solid'|'dash'|'dot', color?: '#rrggbb', arrow?: 'to'|'from'|'both' }],   ('to' = aponta para b)
  //                  icons: [{ id, name, src (data: URL guardado no book) }] }
  //   a/b de uma ligação: id de um item, de uma rede, de um hub ou 'root' (a cloud).
  const EQ = {
    firewall: ['🧱 Firewall', '#DC5282', (x, y, s, c) => {
      let p = `<rect x="${x}" y="${y + s * 0.12}" width="${s}" height="${s * 0.76}" rx="3" fill="${c}"/>`;
      for (let r = 1; r < 4; r++) p += `<line x1="${x}" x2="${x + s}" y1="${y + s * 0.12 + r * s * 0.19}" y2="${y + s * 0.12 + r * s * 0.19}" stroke="#fff" stroke-width="1.4"/>`;
      for (let r = 0; r < 4; r++) for (let k = 1; k < 3; k++) { const bx = x + (k * s) / 3 + (r % 2 ? -s / 6 : 0); p += `<line x1="${bx}" x2="${bx}" y1="${y + s * 0.12 + r * s * 0.19}" y2="${y + s * 0.12 + (r + 1) * s * 0.19}" stroke="#fff" stroke-width="1.4"/>`; }
      return p;
    }],
    router: ['🔀 Roteador', '#0b6fa4', (x, y, s, c) => {
      const cx = x + s / 2, ry = s * 0.18, top = y + s * 0.3, hh = s * 0.4;
      const a = (x1, y1, x2, y2) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#fff" stroke-width="1.6" stroke-linecap="round"/>`;
      return `<path d="M${x},${top} v${hh} a${s / 2},${ry} 0 0 0 ${s},0 v-${hh} Z" fill="${shade(c, -25)}"/><ellipse cx="${cx}" cy="${top}" rx="${s / 2}" ry="${ry}" fill="${c}"/>`
        + a(cx - s * 0.3, top, cx - s * 0.08, top) + a(cx + s * 0.08, top, cx + s * 0.3, top) + a(cx, top - ry * 0.75, cx, top - ry * 0.2) + a(cx, top + ry * 0.2, cx, top + ry * 0.75);
    }],
    switch: ['🔌 Switch', '#0b6fa4', (x, y, s, c) => ICON.switch(x, y + s * 0.28, s * 0.86, c)],
    server: ['🖥️ Servidor', '#3d4466', (x, y, s, c) => ICON.server(x + s * 0.06, y + s * 0.1, s * 0.88, c)],
    datacenter: ['🏢 Datacenter', '#322490', (x, y, s, c) => {
      let p = '';
      for (let i = 0; i < 3; i++) {
        const rx = x + i * (s / 3) + 1, rw = s / 3 - 3;
        p += `<rect x="${rx}" y="${y + 2}" width="${rw}" height="${s - 4}" rx="2" fill="${c}"/>`;
        for (let k = 0; k < 5; k++) p += `<rect x="${rx + 2}" y="${y + 6 + k * ((s - 12) / 5)}" width="${rw - 4}" height="${(s - 12) / 5 - 2.5}" rx="1" fill="${shade(c, 45)}"/><circle cx="${rx + rw - 4}" cy="${y + 6 + k * ((s - 12) / 5) + ((s - 12) / 5 - 2.5) / 2}" r="1.1" fill="#7CFFB2"/>`;
      }
      return p;
    }],
    branch: ['🏬 Filial / escritório', '#00845f', (x, y, s, c) => {
      let p = `<rect x="${x + s * 0.1}" y="${y + s * 0.18}" width="${s * 0.8}" height="${s * 0.8}" rx="2" fill="${c}"/><rect x="${x + s * 0.04}" y="${y + s * 0.1}" width="${s * 0.92}" height="${s * 0.1}" rx="2" fill="${shade(c, -25)}"/>`;
      for (let r = 0; r < 3; r++) for (let k = 0; k < 3; k++) if (!(r === 2 && k === 1)) p += `<rect x="${x + s * (0.2 + k * 0.23)}" y="${y + s * (0.28 + r * 0.2)}" width="${s * 0.13}" height="${s * 0.11}" fill="#fff" opacity=".85"/>`;
      return p + `<rect x="${x + s * 0.42}" y="${y + s * 0.72}" width="${s * 0.16}" height="${s * 0.26}" fill="${shade(c, -35)}"/>`;
    }],
    users: ['👥 Usuários', '#5E3FE1', (x, y, s, c) => {
      const person = (cx, sc, col) => `<circle cx="${cx}" cy="${y + s * 0.3 * sc + s * (1 - sc) * 0.6}" r="${s * 0.15 * sc}" fill="${col}"/><path d="M${cx - s * 0.26 * sc},${y + s * 0.96} a${s * 0.26 * sc},${s * 0.3 * sc} 0 0 1 ${s * 0.52 * sc},0 Z" fill="${col}"/>`;
      return person(x + s * 0.32, 0.8, shade(c, 50)) + person(x + s * 0.68, 0.8, shade(c, 50)) + person(x + s / 2, 1, c);
    }],
    wifi: ['📶 Wi-Fi / AP', '#3c9cc4', (x, y, s, c) => {
      const cx = x + s / 2, cy = y + s * 0.82;
      let p = `<circle cx="${cx}" cy="${cy}" r="${s * 0.07}" fill="${c}"/>`;
      [0.28, 0.5, 0.72].forEach((r) => { p += `<path d="M${cx - s * r * 0.7},${cy - s * r * 0.7} A${s * r},${s * r} 0 0 1 ${cx + s * r * 0.7},${cy - s * r * 0.7}" fill="none" stroke="${c}" stroke-width="${s * 0.08}" stroke-linecap="round"/>`; });
      return p;
    }],
    storage: ['🗄️ Storage / NAS', '#6d8aa6', (x, y, s, c) => ICON.storage(x + 2, y + 2, s - 4, c).replace(/stroke-width="1.6"/g, 'stroke-width="2.2"')],
    internet: ['🌐 Internet', '#4b5170', (x, y, s, c) => ICON.globe(x + 2, y + 2, s - 4, c).replace(/stroke-width="1.6"/g, 'stroke-width="2.2"')],
    saas: ['☁️ SaaS / outra cloud', '#86a9ef', (x, y, s, c) => ICON.cloud(x - s * 0.02, y + s * 0.18, s * 1.04, c)],
    pc: ['💻 Estação', '#5a6280', (x, y, s, c) => ICON.desktop(x + 2, y + 2, s - 4, c).replace(/stroke-width="1.6"/g, 'stroke-width="2.4"')],
    // backup e virtualização (bloco "Topologia livre": desenho de backup, de VMs…)
    vm: ['🧊 VM', '#5E3FE1', (x, y, s, c) => {
      const f = s * 0.08;
      return `<rect x="${x + f}" y="${y + s * 0.14}" width="${s - 2 * f}" height="${s * 0.62}" rx="4" fill="none" stroke="${c}" stroke-width="2.4"/>`
        + `<rect x="${x + s * 0.26}" y="${y + s * 0.28}" width="${s * 0.48}" height="${s * 0.34}" rx="2" fill="${c}" opacity=".85"/>`
        + `<text x="${x + s / 2}" y="${y + s * 0.51}" font-size="${s * 0.2}" font-weight="800" text-anchor="middle" fill="#fff">VM</text>`
        + `<line x1="${x + s * 0.3}" y1="${y + s * 0.9}" x2="${x + s * 0.7}" y2="${y + s * 0.9}" stroke="${c}" stroke-width="2.4" stroke-linecap="round"/><line x1="${x + s / 2}" y1="${y + s * 0.76}" x2="${x + s / 2}" y2="${y + s * 0.9}" stroke="${c}" stroke-width="2.4"/>`;
    }],
    host: ['🧩 Host / hypervisor', '#0b6fa4', (x, y, s, c) => {
      let p = `<rect x="${x + 2}" y="${y + s * 0.08}" width="${s - 4}" height="${s * 0.84}" rx="4" fill="${c}"/>`;
      for (let i = 0; i < 3; i++) p += `<rect x="${x + s * 0.16}" y="${y + s * (0.18 + i * 0.24)}" width="${s * 0.68}" height="${s * 0.16}" rx="2" fill="${shade(c, 55)}"/><circle cx="${x + s * 0.74}" cy="${y + s * (0.26 + i * 0.24)}" r="${s * 0.035}" fill="#7CFFB2"/>`;
      return p;
    }],
    backup: ['💾 Servidor de backup', '#00845f', (x, y, s, c) => {
      const cx = x + s / 2, cy = y + s / 2, r = s * 0.4;
      return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${c}" stroke-width="${s * 0.09}" stroke-dasharray="${r * 4.6} ${r * 1.7}" transform="rotate(-40 ${cx} ${cy})"/>`
        + `<path d="M${cx + r * 0.62},${cy - r * 1.08} l${s * 0.16},${s * 0.1} l-${s * 0.17},${s * 0.08} Z" fill="${c}"/>`
        + `<rect x="${cx - s * 0.17}" y="${cy - s * 0.14}" width="${s * 0.34}" height="${s * 0.28}" rx="2" fill="${c}"/><rect x="${cx - s * 0.1}" y="${cy - s * 0.14}" width="${s * 0.2}" height="${s * 0.1}" fill="#fff"/>`;
    }],
    repo: ['🗃️ Repositório de backup', '#6d8aa6', (x, y, s, c) => ICON.db(x + 3, y + 2, s - 6, c).replace(/stroke-width="1.7"/g, 'stroke-width="2.6"')],
    tape: ['📼 Fita / LTO', '#8a6408', (x, y, s, c) => `<rect x="${x + 1}" y="${y + s * 0.2}" width="${s - 2}" height="${s * 0.6}" rx="4" fill="${c}"/><circle cx="${x + s * 0.3}" cy="${y + s / 2}" r="${s * 0.13}" fill="#fff"/><circle cx="${x + s * 0.7}" cy="${y + s / 2}" r="${s * 0.13}" fill="#fff"/><rect x="${x + s * 0.3}" y="${y + s * 0.62}" width="${s * 0.4}" height="${s * 0.1}" fill="${shade(c, 50)}"/>`],
    bucket: ['🪣 Bucket / storage em cloud', '#c74634', (x, y, s, c) => `<path d="M${x + s * 0.12},${y + s * 0.22} L${x + s * 0.24},${y + s * 0.9} L${x + s * 0.76},${y + s * 0.9} L${x + s * 0.88},${y + s * 0.22} Z" fill="${c}"/><ellipse cx="${x + s / 2}" cy="${y + s * 0.22}" rx="${s * 0.38}" ry="${s * 0.1}" fill="${shade(c, 40)}"/>`],
    database: ['🛢️ Banco de dados', '#322490', (x, y, s, c) => ICON.db(x + 3, y + 2, s - 6, c).replace(/stroke-width="1.7"/g, 'stroke-width="2.6"')]
  };
  // ícones das redes (os que o desenho escolhe pelo nome) também no seletor: 'net_' + o nome em ICON
  [['net', 'Rede (VCN, VPC, VNet)'], ['app', 'Aplicação'], ['db', 'Banco de dados (rede)'], ['globe', 'Internet / DMZ'], ['desktop', 'Estações / usuários'], ['storage', 'Storage (rede)'], ['backup', 'Backup (rede)'], ['mgmt', 'Gerência'], ['lock', 'VPN / rede segura'], ['cloud', 'Nuvem']]
    .forEach(([k, t]) => { EQ['net_' + k] = ['🌐 ' + t, '#5E3FE1', (x, y, s, c) => { const p = s > 28 ? 4 : 1; return ICON[k](x + p, y + p, s - 2 * p, c).replace(/stroke-width="1\.[67]"/g, `stroke-width="${s > 28 ? 2.4 : 1.7}"`); }]; });
  // biblioteca por categoria (js/blocks/topology-icons.js): Fortinet, Microsoft, OCI, AWS, Azure, GCP, backup…
  if (BT.topoIcons) Object.keys(BT.topoIcons.LIB).forEach((k) => { if (!EQ[k]) EQ[k] = BT.topoIcons.LIB[k]; });
  const LINK = {
    auto: ['Ligação', '#9aa3c7', '', 1.8], // árvore da topologia (cloud → hub → rede) no modo livre
    peering: ['↔ Peering', '#00a383', '5 3', 1.8],
    vpn: ['🔒 VPN', '#c23b6c', '6 4', 2],
    mpls: ['🛰️ MPLS', '#8a6408', '', 2.6],
    dedicated: ['⚡ Link dedicado', '#00845f', '', 2.6],
    internet: ['🌐 Internet', '#4b5170', '2 4', 2],
    nat: ['↗ Saída NAT', '#b86e00', '4 3', 2],
    lan: ['🔗 LAN / cabo', '#7d86ab', '', 1.8],
    backup: ['💾 Backup', '#00845f', '7 3', 2.2],
    replica: ['🔁 Replicação / cópia', '#5E3FE1', '10 4', 2.2],
    peerlink: ['⇌ Peer link', '#0b6fa4', '', 3],
    ethernet: ['🔌 Ethernet', '#3d4466', '', 2],
    fiber: ['💡 Fibra óptica', '#b86e00', '', 2.2],
    sdwan: ['🌍 SD-WAN', '#0b6fa4', '8 4', 2.2],
    wifi: ['📶 Wi-Fi', '#5f6788', '2 4', 2],
    line: ['➖ Só a linha (sem nome)', '#5f6788', '', 2],
    custom: ['✏️ Customizado…', '#5E3FE1', '', 2] // o nome é o que o usuário escrever (label)
  };
  // aparência de cada ligação: linha, cor e seta (sem escolha, vale a do tipo; sem seta, como sempre foi)
  const DASHES = { __proto__: null, solid: ['━ Direta', ''], dash: ['╍ Tracejada', '7 5'], dot: ['┈ Pontilhada', '1.5 5'] };
  const ARROWS = [['', '—', 'Sem fluxo'], ['to', '→', 'Aponta para o destino'], ['from', '←', 'Aponta para a origem'], ['both', '↔', 'Nos dois sentidos']];
  const LINK_COLORS = ['#5f6788', '#5E3FE1', '#0b6fa4', '#00845f', '#b86e00', '#c23b6c', '#b3261e', '#1f2547'];
  const HEX = /^#[0-9a-f]{6}$/i;
  const PLAIN = ['auto', 'line', 'custom']; // tipos sem nome próprio
  const autoName = (l) => (PLAIN.includes(l.type) ? '' : (LINK[l.type] || LINK.lan)[0].replace(/^\S+\s/, ''));
  const lookOf = (l) => { const [, c, dash, sw] = LINK[l.type] || LINK.lan; return { c: HEX.test(l.color || '') ? l.color : c, dash: DASHES[l.line] ? DASHES[l.line][1] : dash, sw, arrow: ['to', 'from', 'both'].includes(l.arrow) ? l.arrow : '' }; };
  /** Inverte o fluxo: a seta passa a apontar para a outra ponta (os dois lados e "sem fluxo" não mudam). */
  const flipArrow = (l) => { if (l.arrow === 'to') l.arrow = 'from'; else if (l.arrow === 'from') l.arrow = 'to'; return l; };
  const lineOf = (l) => (DASHES[l.line] ? l.line : !lookOf(l).dash ? 'solid' : l.type === 'internet' || l.type === 'wifi' ? 'dot' : 'dash');
  /** Texto do rótulo: cor clara escolhida pelo usuário escurece para continuar legível no fundo branco. */
  const ink = (c) => { const v = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)); return v[0] * 0.3 + v[1] * 0.59 + v[2] * 0.11 < 150 ? c : '#' + v.map((x) => Math.round(x * 0.5).toString(16).padStart(2, '0')).join(''); };
  /** Opções do campo Tipo: os prontos e, no fim, "Customizado". Nas automáticas, a 1ª volta ao da sincronização. */
  const typeOpts = (l) => [...(l.bk && l.base.type === 'auto' ? [['', '🔄 Automática (sem tipo)']] : []), ...Object.entries(LINK).filter(([k]) => k !== 'auto').map(([k, v]) => [k, v[0]])];
  const typeOf = (l) => (l.type === 'auto' ? '' : Object.hasOwn(LINK, l.type) ? l.type : 'lan');
  /** Troca o tipo: a linha e a cor passam a ser as dele ("só a linha" e "customizado" mantêm as atuais). */
  function setType(l, t) {
    if (['line', 'custom'].includes(t)) { const k = lookOf(l), ln = lineOf(l); l.line = ln; l.color = k.c; } else { delete l.line; delete l.color; }
    delete l.nolabel;
    if (!l.bk) { l.type = t; return; }
    const own = l.label && l.label !== l.base.label; // nome escrito pelo usuário fica; o da sincronização ("VPN …") não serve para outro tipo
    l.type = t || l.base.type; if (l.type === l.base.type) { l.nolabel = t ? false : l.base.nolabel; if (!own) l.label = l.base.label; } else if (!own) l.label = '';
  }
  // ── ligações automáticas: vêm da sincronização; d.linkLook guarda só o que o usuário mudou ──
  const LOOK = ['type', 'label', 'nolabel', 'line', 'color', 'arrow', 'off', 'on'];
  /** Só o que é válido em d.linkLook[bk]. */
  function lookFor(d, bk) {
    const k = (d.linkLook || {})[bk], o = {}; if (!k || typeof k !== 'object') return o;
    if (Object.hasOwn(LINK, k.type) && k.type !== 'auto') o.type = k.type;
    if (typeof k.label === 'string') o.label = k.label;
    if (typeof k.nolabel === 'boolean') o.nolabel = k.nolabel;
    ['line', 'color', 'arrow'].forEach((x) => { if (k[x]) o[x] = k[x]; });
    if (k.off === true) o.off = true; if (k.on === true) o.on = true;
    return o;
  }
  /** Ligação automática pronta para desenhar e editar. e = [a, b, tipo, rótulo, semRótulo] (frag.edges). */
  function autoLink(d, [a, b, t, label, nolabel]) {
    const bk = [a, b, t].join('~'), type = t === 'peering' ? 'peering' : LINK[t] && t !== 'lan' ? t : 'auto';
    const base = { type, label: label || '', nolabel: !!nolabel };
    return Object.assign({ a, b, bk, base, auto: type === 'auto', peer: t === 'peering' }, base, lookFor(d, bk));
  }
  /** Grava em d.linkLook só a diferença para o que veio da sincronização. */
  function keepLook(d, l) {
    const o = {}; LOOK.forEach((k) => { const v = l[k], v0 = l.base[k]; if (k === 'nolabel' ? !!v !== v0 : (v || '') !== (v0 || '')) o[k] = k === 'nolabel' ? !!v : v || ''; });
    const all = Object.assign({}, d.linkLook); if (Object.keys(o).length) all[l.bk] = o; else delete all[l.bk];
    if (Object.keys(all).length) d.linkLook = all; else delete d.linkLook;
  }
  /** A ligação está no desenho? O peering entre redes só vira linha se pedir (nas camadas ou uma a uma). */
  const linkOn = (d, l) => !l.off && (!l.peer || !!d.showPeering || !!l.on);
  function showLink(d, l, on) { delete l.off; delete l.on; if (!on) { if (!l.peer || d.showPeering) l.off = true; } else if (l.peer && !d.showPeering) l.on = true; if (l.bk) keepLook(d, l); }
  /** Todas as ligações automáticas possíveis no estilo em uso. */
  const autoLinks = (d) => { if (d.kind === 'diagram') return []; const L = layoutFor(d, styleOf(d)); const seen = new Set(); return ((L && L.frag.edges) || []).map((e) => autoLink(d, e)).filter((l) => !seen.has(l.bk) && seen.add(l.bk)); };
  /** Nós ligados a este no desenho (um passo): pelas ligações à vista, da sincronização e feitas à mão. Na cloud da zona, tudo o que está dentro dela. */
  function connected(d, id) {
    const L = d.kind === 'diagram' ? null : layoutFor(d, styleOf(d)), frag = (L && L.frag) || {}, P = positions(d), hide = hideOf(d), off = hiddenNodesOf(d), items = new Set(extraOf(d).items.map((i) => i.id));
    const at = (k) => (frag.alias && frag.alias[k]) || k; // compacto: a rede é o cartão
    const out = new Set(), add = (a, b) => { a = at(a); b = at(b); if (a === id) out.add(b); else if (b === id) out.add(a); };
    const auto = autoLinks(d), known = new Set(auto.map((l) => l.bk));
    if (!hide.auto) { auto.filter((l) => linkOn(d, l)).forEach((l) => add(l.a, l.b)); (frag.kin || []).forEach((e) => { if (!known.has(e.join('~'))) add(e[0], e[1]); }); }
    if (!hide.links) extraOf(d).links.filter((l) => !l.off).forEach((l) => add(l.a, l.b));
    if (id === 'root' && frag.zone) frag.zone.ids.forEach((k) => out.add(k));
    out.delete(id);
    return [...out].filter((k) => P[k] && P[k].h > 0 && !off.has(k) && (items.has(k) ? !hide.items : !hide.nets));
  }
  /** Nome para agrupar por tipo (camadas e legenda). */
  const kindName = (l) => (l.type === 'custom' ? l.label || 'Customizado' : autoName(l) || (l.type === 'auto' ? 'Rede → hub e saídas' : 'Só a linha'));
  // ligações tiradas do desenho uma a uma (automáticas e manuais)
  const cutLinks = (d) => Object.values(d.linkLook || {}).filter((k) => k && k.off).length + extraOf(d).links.filter((l) => l.off).length;
  /** Controle de linha, cor e seta de uma ligação (balão do desenho). change(typing) depois de cada escolha. */
  function lookCtl(l, change, del, delTitle) {
    const box = h('div', { class: 'topo-look' });
    const pv = (dash) => { const s = h('span', { class: 'tl-pv' }); s.innerHTML = `<svg width="34" height="8" aria-hidden="true"><line x1="3" x2="31" y1="4" y2="4" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"${dash ? ` stroke-dasharray="${dash}"` : ''}/></svg>`; return s; };
    const btn = (on, title, kids, act, cls = '') => h('button', { type: 'button', class: 'tl-b ' + cls + (on ? ' on' : ''), title, 'aria-label': title, 'aria-pressed': String(!!on), onclick: () => { act(); draw(); change(); } }, kids);
    const row = (t, kids) => h('div', { class: 'topo-pop-f', role: 'group', 'aria-label': t }, [h('span', {}, t), h('div', { class: 'tl-row' }, kids)]);
    function draw() {
      const k = lookOf(l), cur = lineOf(l); box.innerHTML = '';
      box.append(
        row('Linha', Object.entries(DASHES).map(([v, [t, dash]]) => btn(v === cur, t.replace(/^\S+\s/, ''), [pv(dash)], () => { l.line = v; }))),
        row('Cor', [...LINK_COLORS.map((c) => { const b = btn(c.toLowerCase() === k.c.toLowerCase(), 'Cor ' + c, '', () => { l.color = c; }, 'tl-c'); b.style.background = c; return b; }),
          h('input', { type: 'color', class: 'tl-any', value: k.c, title: 'Outra cor', 'aria-label': 'Outra cor', oninput: (e) => { l.color = e.target.value; change(true); }, onchange: () => { draw(); change(); } })]),
        row('Fluxo', ARROWS.filter(([v]) => v).map(([v, s, t]) => btn(v === k.arrow, t, s, () => { l.arrow = v; }))),
        h('div', { class: 'topo-pop-act tl-act' }, [
          btn(!k.arrow, 'Tira a seta e deixa só a linha', '— Sem fluxo', () => { delete l.arrow; }, 'tl-t'),
          (() => { const one = k.arrow === 'to' || k.arrow === 'from', b = btn(false, one ? 'A seta passa a apontar para o outro lado' : k.arrow ? 'A seta já aponta para os dois lados' : 'Escolha primeiro o lado da seta em Fluxo', '⇄ Inverter', () => flipArrow(l), 'tl-t'); b.disabled = !one; return b; })(),
          h('button', { type: 'button', class: 'tl-b tl-t tl-del', title: delTitle || 'Apaga a ligação (Ctrl+Z desfaz)', onclick: del }, '🗑️ Excluir')]));
    }
    draw(); return box;
  }
  /** Opções de fluxo no menu do botão direito: inverter e sem fluxo quando há seta; os sentidos que faltam. */
  const flowMenu = (l, set) => { const cur = lookOf(l).arrow; return [
    cur === 'to' || cur === 'from' ? { label: '⇄ Inverter o fluxo', onClick: () => set(cur === 'to' ? 'from' : 'to') } : null,
    cur ? { label: '— Sem fluxo (tirar a seta)', onClick: () => set('') } : null,
    ...ARROWS.filter(([k]) => k && k !== cur && !(cur && cur !== 'both' && k !== 'both')).map(([k, sy, t]) => ({ label: sy + ' ' + t, onClick: () => set(k) }))].filter(Boolean); };
  const IW = 132, IH = 88, IS = 40, ARC = 30; // ARC: quanto o arco entre dois itens da mesma linha desce // tamanho fixo de cada item (o ícone sempre em 40×40)
  const ICON_SRC = /^data:image\/(png|jpe?g|gif|webp|svg\+xml)[;,][^"'<>\s]*$/i; // só imagens guardadas no book
  /** d.extra pronto para gravar. É sempre o mesmo objeto: trocar por uma cópia faria quem guardou o anterior gravar no lugar errado. */
  const ensureExtra = (d) => { const e = d.extra && typeof d.extra === 'object' ? d.extra : (d.extra = {}); ['items', 'links', 'icons'].forEach((k) => { if (!Array.isArray(e[k])) e[k] = []; }); return e; };
  const extraOf = (d) => {
    const e = d.extra || {};
    return { items: Array.isArray(e.items) ? e.items : [], links: Array.isArray(e.links) ? e.links : [], icons: Array.isArray(e.icons) ? e.icons : [] };
  };
  /** Desenha o ícone de um item no quadrado (x, y, IS). Ícone próprio: <image> encaixado sem distorcer. */
  function itemIcon(it, icons, x, y, S = IS) {
    if (it.kind === 'custom') {
      const ic = icons.find((i) => i.id === it.icon); const src = ic && String(ic.src || '');
      if (src && ICON_SRC.test(src)) return `<image x="${x}" y="${y}" width="${S}" height="${S}" href="${esc(src)}" xlink:href="${esc(src)}" preserveAspectRatio="xMidYMid meet"/>`;
      return `<rect x="${x}" y="${y}" width="${S}" height="${S}" rx="6" fill="#eceef6"/><text x="${x + S / 2}" y="${y + S / 2 + 4}" font-size="11" text-anchor="middle" fill="#9098b8">?</text>`;
    }
    // equipamento de um fabricante com conexão (FortiGate, Veeam, VMware…): o logotipo dele por padrão
    if (Object.hasOwn(BRAND_KIND, it.kind) && EQ['brand:' + BRAND_KIND[it.kind]]) return EQ['brand:' + BRAND_KIND[it.kind]][2](x, y, S);
    const e = Object.hasOwn(EQ, it.kind) ? EQ[it.kind] : EQ.server;
    return e[2](x, y, S, HEX.test(it.color || '') ? it.color : e[1]);
  }
  /** Logotipo do fabricante (registrado em js/import/cloud-sync.js como 'brand:<chave>'); sem ele, o desenho de antes.
   *  É o padrão da cloud (raiz) e de equipamentos como o FortiGate; "🎨 Trocar ícone" troca, "↩ Voltar" devolve. */
  function logoAt(k, x, y, S, fallback) { const e = k && EQ['brand:' + k]; return e ? e[2](x, y, S) : fallback(); }
  const BRAND_KIND = { fortigate: 'fortigate', veeam: 'veeam', vmware: 'vmware', hyperv: 'hyperv', k8s: 'k8s', entra: 'entra', m365: 'm365' };
  /** 'tipo' ou 'icon:<id>' → o item equivalente (para desenhar). */
  const asItem = (v) => (String(v).startsWith('icon:') ? { kind: 'custom', icon: String(v).slice(5) } : { kind: v });
  const valueOf = (it) => (it.kind === 'custom' ? 'icon:' + it.icon : it.kind);
  /** Desenho de um tipo ou ícone próprio em (0,0) — para o seletor de ícones. */
  const iconSvg = (v, icons, S = IS, color = '') => itemIcon(Object.assign(asItem(v), { color }), icons || [], 0, 0, S);
  const PER = 6; // itens por linha
  const rowW = (n) => Math.min(n, PER) * (IW + 18) - 18 + 2 * PAD;
  const itemName = (it) => it.name || (Object.hasOwn(EQ, it.kind) ? EQ[it.kind][0].replace(/^\S+\s/, '') : 'Item');
  /** Cartão de um item (tamanho fixo IW×IH). */
  const itemSvg = (it, icons, x, y) => `<rect x="${x}" y="${y}" width="${IW}" height="${IH}" rx="10" fill="#fff" stroke="#d8dbe8"/>`
    + itemIcon(it, icons, x + (IW - IS) / 2, y + 8)
    + `<text x="${x + IW / 2}" y="${y + 64}" font-size="11" font-weight="700" text-anchor="middle" fill="#1f2547">${esc(cut(itemName(it), 20))}</text>`
    + (it.sub ? `<text x="${x + IW / 2}" y="${y + 78}" font-size="9" text-anchor="middle" fill="#6b7194">${esc(cut(it.sub, 25))}</text>` : '');
  function itemsRow(list, icons, Wt, y0, pos, gap = 22, frag) {
    if (!list.length) return { h: 0, body: '' };
    const per = Math.max(1, Math.min(PER, Math.floor((Wt - 2 * PAD + 18) / (IW + 18))));
    let body = '';
    for (let r = 0; r * per < list.length; r++) {
      const row = list.slice(r * per, r * per + per);
      const rw = row.length * IW + (row.length - 1) * 18, x0 = (Wt - rw) / 2, y = y0 + r * (IH + gap);
      row.forEach((it, i) => {
        const x = x0 + i * (IW + 18);
        pos[it.id] = { x, y, w: IW, h: IH };
        const s = itemSvg(it, icons, x, y);
        if (frag) frag[it.id] = s;
        body += s;
      });
    }
    const rows = Math.ceil(list.length / per);
    return { h: rows * IH + (rows - 1) * gap, body };
  }
  /** Ligações. Uma acima da outra: de baixo de uma para cima da outra. Lado a lado (modo livre): pela lateral.
   *  Na mesma altura (faixa de itens): arco por baixo. Os rótulos não ficam um em cima do outro. */
  const cb = (a, b, c, e, t) => (1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * b + 3 * (1 - t) * t * t * c + t ** 3 * e; // ponto da curva de Bézier
  function linksSvg(links, pos, free, hit, selLink, elbow, noLabels, bends, avoid) {
    bends = bends || {};
    const ok = links.filter((l) => !l.off && pos[l.a] && pos[l.b] && l.a !== l.b);
    if (!ok.length) return { body: '', lines: '', labels: '', used: [] };
    const slots = {}; const slot = (id, side) => { const k = id + side; slots[k] = (slots[k] || 0) + 1; return slots[k] - 1; };
    const plan = ok.map((l) => {
      const A = pos[l.a], B = pos[l.b];
      const vgap = Math.max(B.y - (A.y + A.h), A.y - (B.y + B.h)), hgap = Math.max(B.x - (A.x + A.w), A.x - (B.x + B.w));
      let mode = vgap >= 16 ? 'v' : free && hgap >= 16 ? 'h' : 'arc';
      if (!free && Math.abs((A.y + A.h / 2) - (B.y + B.h / 2)) < 20) mode = 'arc';
      if (mode === 'v') { const [up, dn] = A.y <= B.y ? [l.a, l.b] : [l.b, l.a]; return { l, mode, p: up, q: dn, sp: slot(up, 'b'), sq: slot(dn, 't') }; }
      if (mode === 'h') { const [lf, rt] = A.x <= B.x ? [l.a, l.b] : [l.b, l.a]; return { l, mode, p: lf, q: rt, sp: slot(lf, 'r'), sq: slot(rt, 'l') }; }
      return { l, mode, p: l.a, q: l.b, sp: slot(l.a, 'b'), sq: slot(l.b, 'b') };
    });
    const along = (id, side, k) => { const P = pos[id]; const n = slots[id + side] || 1; return side === 'l' || side === 'r' ? P.y + (P.h * (k + 1)) / (n + 1) : P.x + (P.w * (k + 1)) / (n + 1); };
    const r = (v) => Math.round(v * 10) / 10;
    const placed = [];
    let lines = '', labels = '', hits = '', arcs = 0;
    plan.forEach(({ l, mode, p, q, sp, sq }) => {
      const { c, dash, sw, arrow } = lookOf(l);
      const P = pos[p], Q = pos[q];
      let d, mx, my, x1, y1, x2, y2, at = null; // at(t): ponto da linha (0 = começo, 1 = fim), para achar lugar ao rótulo
      const B = bends[l.bk || l.id]; const bent = !!(B && isFinite(B.dx) && isFinite(B.dy)); // dobra: deslocamento a partir do meio da ligação
      if (mode === 'v' && elbow && (l.type === 'auto' || l.auto || elbow === 'all')) {
        // detalhado editado: linhas em ângulo reto, como na árvore (as redes da mesma linha dividem a barra de cima)
        x1 = P.x + P.w / 2; y1 = P.y + P.h; x2 = Q.x + Q.w / 2; y2 = Q.y; const ym = bent ? (y1 + y2) / 2 + B.dy : y2 - y1 > 40 ? y2 - 16 : (y1 + y2) / 2;
        d = `M${x1},${y1} L${x1},${ym} L${x2},${ym} L${x2},${y2}`; mx = (x1 + x2) / 2 + (bent ? B.dx : 0); my = ym; at = (t) => [x1 + (x2 - x1) * t, ym];
      } else if (mode === 'v') {
        x1 = along(p, 'b', sp); y1 = P.y + P.h; x2 = along(q, 't', sq); y2 = Q.y; const k = Math.max(24, (y2 - y1) / 2);
        d = `M${x1},${y1} C${x1},${y1 + k} ${x2},${y2 - k} ${x2},${y2}`; mx = (x1 + x2) / 2; my = (y1 + y2) / 2; at = (t) => [cb(x1, x1, x2, x2, t), cb(y1, y1 + k, y2 - k, y2, t)];
      } else if (mode === 'h') {
        x1 = P.x + P.w; y1 = along(p, 'r', sp); x2 = Q.x; y2 = along(q, 'l', sq); const k = Math.max(24, (x2 - x1) / 2);
        d = `M${x1},${y1} C${x1 + k},${y1} ${x2 - k},${y2} ${x2},${y2}`; mx = (x1 + x2) / 2; my = (y1 + y2) / 2; at = (t) => [cb(x1, x1 + k, x2 - k, x2, t), cb(y1, y1, y2, y2, t)];
      } else {
        x1 = along(p, 'b', sp); x2 = along(q, 'b', sq); y1 = P.y + P.h; y2 = Q.y + Q.h; const dip = Math.max(y1, y2) + ARC + 16 * (arcs++ % 3);
        d = `M${x1},${y1} C${x1},${dip} ${x2},${dip} ${x2},${y2}`; mx = (x1 + x2) / 2; my = (y1 + 6 * dip + y2) / 8; at = (t) => [cb(x1, x1, x2, x2, t), cb(y1, dip, dip, y2, t)];
      }
      // ligação arrastada pelo meio (como no draw.io): a curva passa pelo ponto escolhido
      if (bent && !(mode === 'v' && elbow && (l.type === 'auto' || l.auto || elbow === 'all'))) {
        const bx = (x1 + x2) / 2 + B.dx, by = (y1 + y2) / 2 + B.dy, cx = 2 * bx - (x1 + x2) / 2, cy = 2 * by - (y1 + y2) / 2;
        d = `M${x1},${y1} Q${cx},${cy} ${x2},${y2}`; mx = bx; my = by;
      }
      d = d.replace(/-?\d+(\.\d+)?/g, (v) => r(Number(v)));
      // setas: triângulo na ponta, na direção em que a linha chega; a linha para um pouco antes para não passar da ponta
      let dl = d, heads = '';
      if (arrow) {
        const pt = d.match(/-?\d+(\.\d+)?,-?\d+(\.\d+)?/g).map((s) => s.split(',').map(Number)), n = pt.length - 1, L = 8 + sw * 1.4, H = 3.4 + sw * 0.9;
        const head = (tip, from, start) => {
          const dx = tip[0] - from[0], dy = tip[1] - from[1], len = Math.hypot(dx, dy) || 1, ux = dx / len, uy = dy / len, bx = tip[0] - ux * L, by = tip[1] - uy * L;
          heads += `<path class="topo-arrow" d="M${r(tip[0])},${r(tip[1])} L${r(bx - uy * H)},${r(by + ux * H)} L${r(bx + uy * H)},${r(by - ux * H)} Z" fill="${c}"/>`;
          const cut0 = `${r(tip[0] - ux * (L - 1))},${r(tip[1] - uy * (L - 1))}`;
          dl = start ? dl.replace(/^M[^ ]+/, 'M' + cut0) : dl.replace(/[^ L]+$/, cut0);
        };
        const atEnd = arrow === 'both' || (arrow === 'to') === (q === l.b), atStart = arrow === 'both' || !atEnd;
        if (atEnd) head(pt[n], pt[n - 1], false);
        if (atStart) head(pt[0], pt[1], true);
      }
      const on = selLink && l.id === selLink;
      lines += `<path d="${dl}" fill="none" stroke="${on ? '#d9d1ff' : '#fff'}" stroke-width="${sw + (on ? 8 : 4)}" stroke-linecap="round" stroke-linejoin="round" opacity=".9"/><path d="${dl}" fill="none" stroke="${c}" stroke-width="${sw}"${dash ? ` stroke-dasharray="${dash}"` : ''} stroke-linecap="round" stroke-linejoin="round"/>${heads}`;
      // no editor: faixa invisível mais larga para clicar na ligação (abre a edição de tipo e rótulo)
      const bk = l.bk || l.id;
      if (hit && bk) hits += `<path d="${d}" fill="none" stroke="transparent" stroke-width="14"${l.id ? ` data-link="${esc(l.id)}"` : ''} data-bend="${esc(bk)}" data-mid="${r((x1 + x2) / 2)},${r((y1 + y2) / 2)}" style="cursor:${l.id ? 'pointer' : 'grab'}"><title>Arraste para mover a ligação${bent ? ' · duplo clique endireita' : ''}</title></path>`;
      const t = noLabels || l.nolabel ? '' : String(l.label || autoName(l));
      if (t) {
        const w = 12 + cut(t, 26).length * 5.4;
        // rótulo em cima de outro: tenta um pouco acima/abaixo
        // rótulo em cima de outro rótulo ou de um cartão: procura um lugar livre perto (acima/abaixo, depois ao lado)
        const boxes = avoid ? Object.values(pos) : [];
        const free1 = (x, y) => !placed.some((b) => Math.abs(b.x - x) < (b.w + w) / 2 + 4 && Math.abs(b.y - y) < 17)
          && !boxes.some((b) => x + w / 2 > b.x - 2 && x - w / 2 < b.x + b.w + 2 && y + 8 > b.y - 2 && y - 8 < b.y + b.h + 2);
        let spot = null;
        // 1º perto do meio; depois ao longo da própria linha (muitos túneis para o mesmo lugar se separam perto de cada
        // ponta); por fim, mais longe. Assim os rótulos não se empilham, nem depois de arrastar
        if (!bent) {
          const centers = [[mx, my], ...(at ? [0.65, 0.35, 0.8, 0.2, 0.9, 0.1].map(at) : [])];
          const tries = [];
          centers.forEach(([cx, cy], i) => { for (const dx of i ? [0] : [0, -0.6, 0.6, -1.2, 1.2]) for (const off of i ? [0, -12, 12] : [0, -18, 18, -36, 36, -54, 54]) tries.push([cx + dx * w, cy + off]); });
          for (let k = 4; k <= 12; k++) for (const sgn of [-1, 1]) for (const dx of [0, -0.7, 0.7, -1.4, 1.4]) tries.push([mx + dx * w, my + sgn * k * 18]);
          spot = tries.find(([x, y]) => free1(x, y)) || null;
        }
        if (spot) [mx, my] = spot;
        placed.push({ x: mx, y: my, w });
        labels += `<g${hit && bk ? `${l.id ? ` data-link="${esc(l.id)}"` : ''} data-bend="${esc(bk)}" data-mid="${r((x1 + x2) / 2)},${r((y1 + y2) / 2)}" style="cursor:${l.id ? 'pointer' : 'grab'}"` : ''}><rect x="${r(mx - w / 2)}" y="${r(my - 8)}" width="${r(w)}" height="16" rx="8" fill="#fff" stroke="${c}"/><text x="${r(mx)}" y="${r(my + 3.6)}" font-size="9" font-weight="600" text-anchor="middle" fill="${ink(c)}">${esc(cut(t, 26))}</text></g>`;
      }
    });
    return { body: lines + hits + labels, lines: lines + hits, labels, used: [...new Map(ok.filter((l) => (l.bk ? l.type !== l.base.type : true) && (autoName(l) || (l.type === 'custom' && l.label && noLabels && !l.nolabel))).map((l) => { const k = lookOf(l), t = autoName(l) || cut(l.label, 26); return [[t, k.c, k.dash].join('|'), { t, c: k.c, dash: k.dash, sw: k.sw }]; })).values()] };
  }
  const linkLegend = (used, y) => {
    let lx = PAD, leg = '';
    used.forEach(({ t: name, c, dash, sw }) => { leg += `<line x1="${lx}" x2="${lx + 22}" y1="${y}" y2="${y}" stroke="${c}" stroke-width="${sw}"${dash ? ` stroke-dasharray="${dash}"` : ''}/><text x="${lx + 28}" y="${y + 3.5}" font-size="10" fill="#6b7194">${esc(name)}</text>`; lx += 44 + name.length * 5.6; });
    return leg;
  };

  /** Posições automáticas de tudo (topologia em árvore + faixas de itens), usadas pelo modo livre como ponto de partida. */
  function autoLayout(d) {
    const ex = extraOf(d), pos = {}, frag = { edges: [], style: 'free' };
    // Livre arrumado antes da zona da cloud: continua na árvore antiga (as posições salvas são dela)
    const old = d.layout && Object.keys(d.layout).length && !d.zoneFree;
    const base = tree(old ? Object.assign({}, d, { zone: false }) : d, pos, frag);
    const top = base ? ex.items.filter((i) => i.place !== 'bottom') : ex.items, bot = base ? ex.items.filter((i) => i.place === 'bottom') : [];
    const Wt = Math.max(base ? base.W : 640, rowW(top.length), rowW(bot.length));
    const T = itemsRow(top, ex.icons, Wt, PAD, pos, 60, frag);
    const shift = T.h ? PAD + T.h + 60 : 0;
    if (base) {
      const dx = (Wt - base.W) / 2, ids = new Set(ex.items.map((i) => i.id));
      Object.keys(pos).forEach((k) => { if (!ids.has(k)) pos[k] = { x: pos[k].x + dx, y: pos[k].y + shift, w: pos[k].w, h: pos[k].h, dx, dy: shift }; });
      itemsRow(bot, ex.icons, Wt, shift + base.legY + 40, pos, 60, frag);
    }
    return { ex, pos, frag, base };
  }
  const SNAP = 10;
  /** Modo livre (arrastar): cada equipamento, rede, hub e a cloud no lugar escolhido; as ligações acompanham.
   *  opt.viewBox congela a área durante o arraste; opt.selected realça um item; opt.editor marca os nós para o editor. */
  // áreas do modo livre (retângulos com título que agrupam elementos: "Matriz SP", "DMZ", "Região sa-saopaulo-1"…)
  const AREA_COLOR = { roxo: '#5E3FE1', azul: '#0b6fa4', verde: '#00845f', laranja: '#b86e00', vermelho: '#c23b6c', cinza: '#6b7194' };
  const areasOf = (d) => (Array.isArray(d.areas) ? d.areas : []).filter((a) => a && a.id && [a.x, a.y, a.w, a.h].every((v) => isFinite(v)) && a.w > 0 && a.h > 0);
  function areaSvg(a, editor, selected) {
    const c = AREA_COLOR[a.color] || AREA_COLOR.roxo, x = Math.round(a.x), y = Math.round(a.y), w = Math.round(a.w), hh = Math.round(a.h);
    const t = String(a.title || '');
    let s = `<rect x="${x}" y="${y}" width="${w}" height="${hh}" rx="14" fill="${c}" fill-opacity=".05" stroke="${c}" stroke-opacity=".55" stroke-width="1.4" stroke-dasharray="7 4"/>`;
    if (t) { const tw = 16 + cut(t, 40).length * 6.4; s += `<rect x="${x + 12}" y="${y - 10}" width="${tw}" height="20" rx="10" fill="#fff" stroke="${c}" stroke-opacity=".6"/><text x="${x + 12 + tw / 2}" y="${y + 4}" font-size="11" font-weight="700" text-anchor="middle" fill="${c}">${esc(cut(t, 40))}</text>`; }
    if (!editor) return s;
    if (selected) s += `<rect x="${x - 4}" y="${y - 4}" width="${w + 8}" height="${hh + 8}" rx="16" fill="none" stroke="#5E3FE1" stroke-width="2" stroke-dasharray="5 4"/><rect data-resize="${esc(a.id)}" x="${x + w - 7}" y="${y + hh - 7}" width="14" height="14" rx="3" fill="#fff" stroke="#5E3FE1" stroke-width="2" style="cursor:nwse-resize"/>`;
    return `<g data-area="${esc(a.id)}" style="cursor:move">${s}</g>`;
  }
  /** Modo livre (arrastar): cada equipamento, rede, hub e a cloud no lugar escolhido; as ligações acompanham.
   *  opt: viewBox (congela a área no arraste), selected (ids; áreas como "area:<id>"), selLink, editor (marca os nós),
   *  zoom (multiplica a largura). */
  // ── posições e áreas de cada estilo: Livre guarda em d.layout/d.areas; Detalhado e Compacto em d.views[estilo] ──
  // o Detalhado das clouds (zona com caminhos) guarda as posições à parte: as do desenho antigo (árvore) continuam lá
  const isZone = (d) => d.provider !== 'vmware' && !(BT.data.providers[d.provider] || {}).onprem && d.zone !== false;
  const vkey = (d, style) => (style === 'tree' && isZone(d) ? 'zone' : style);
  const viewRead = (d, style) => (style === 'free' ? d : (d.views && d.views[vkey(d, style)]) || {});
  const viewOf = (d, style) => {
    if (style === 'free') return d;
    if (!d.views || typeof d.views !== 'object') d.views = {};
    const k = vkey(d, style);
    return d.views[k] || (d.views[k] = {});
  };
  /** O usuário mexeu no desenho deste estilo (arrastou, criou área…)? Sem isso, sai o desenho automático. */
  const edited = (d, style) => { const v = viewRead(d, style); return !!((v.layout && Object.keys(v.layout).length) || areasOf(v).length); };
  /** Onde cada nó está no desenho automático do estilo. Livre: árvore + faixas de itens; Detalhado/Compacto: as mesmas
   *  posições do desenho final (assim, ao começar a editar, nada pula de lugar). */
  const layoutFor = (d, style) => (style === 'free' ? autoLayout(d) : composeLayout(d, style));

  /** Moldura de edição de um nó: área de toque, contorno de seleção e as alças para puxar ligação. */
  function nodeDecor(id, lx, ly, a, sel, editor) {
    if (!editor) return ['', '', ''];
    const on = sel.has(id);
    const ring = on ? `<rect x="${lx - 5}" y="${ly - 5}" width="${a.w + 10}" height="${a.h + 10}" rx="12" fill="none" stroke="#5E3FE1" stroke-width="2" stroke-dasharray="5 4"/>` : '';
    // alças de ligação (como no draw.io): aparecem no item selecionado, quando só ele está selecionado
    const handles = on && sel.size === 1 ? [[a.w / 2, -5], [a.w + 5, a.h / 2], [a.w / 2, a.h + 5], [-5, a.h / 2]].map(([hx, hy]) => `<circle data-handle="${esc(id)}" cx="${lx + hx}" cy="${ly + hy}" r="6" fill="#5E3FE1" stroke="#fff" stroke-width="2" style="cursor:crosshair"/>`).join('') : '';
    // área de toque transparente do tamanho do nó (o arraste pega em qualquer ponto, não só no desenho)
    return [`<rect x="${lx}" y="${ly}" width="${a.w}" height="${a.h}" fill="transparent"/>`, ring, handles];
  }

  // ── camadas (👁 Camadas) e ícones trocados de redes/hubs/cloud ──
  const LAYERS = [
    ['items', '🧱 Equipamentos e itens'], ['nets', '🌐 Redes, hubs e cloud'], ['auto', '〰️ Ligações automáticas'],
    ['links', '🔗 Ligações manuais'], ['labels', '🏷️ Rótulos das ligações'], ['areas', '▭ Áreas'], ['legend', '📖 Legendas']
  ];
  const hideOf = (d) => (d.hide && typeof d.hide === 'object' ? d.hide : {});
  const anyHidden = (d) => LAYERS.some(([k]) => hideOf(d)[k]);
  const hiddenNodesOf = (d) => new Set(Array.isArray(d.hiddenNodes) ? d.hiddenNodes : []);
  /** Redes que voltam ao desenho sem posição guardada (ex.: depois de "Limpar"): o desenho volta às posições automáticas,
   *  senão elas cairiam em cima do que já estava lá. */
  function relayout(d, ids) {
    const nets = new Set(((d.model && d.model.networks) || []).map((n) => n.id));
    [d, ...Object.values(d.views && typeof d.views === 'object' ? d.views : {})].forEach((v) => {
      if (v && v.layout && Object.keys(v.layout).length && ids.some((id) => nets.has(id) && !v.layout[id])) { v.layout = {}; if (v.bends) v.bends = {}; }
    });
  }
  /** Quantos itens, camadas e tipos de caminho estão fora do desenho. */
  const offCount = (d) => (d.hidden || []).length + hiddenNodesOf(d).size + cutLinks(d) + LAYERS.filter(([k]) => hideOf(d)[k]).length + (Array.isArray(d.pathOff) ? d.pathOff.length : 0) + (d.showGateways === false ? 1 : 0);
  /** Tudo à vista de novo: redes, hubs, camadas, caminhos e gateways. O que foi feito à mão (itens, áreas, ícones) continua. */
  function showAll(d) {
    const ids = d.hidden || [];
    d.hidden = []; ['hiddenNodes', 'hide', 'pathOff', 'showGateways'].forEach((k) => delete d[k]);
    extraOf(d).links.forEach((l) => delete l.off);
    if (cutLinks(d)) { const all = {}; Object.entries(d.linkLook).forEach(([bk, k]) => { const { off, ...rest } = k || {}; if (Object.keys(rest).length) all[bk] = rest; }); if (Object.keys(all).length) d.linkLook = all; else delete d.linkLook; }
    relayout(d, ids);
    return d;
  }
  const nodeIconsOf = (d) => (d.nodeIcons && typeof d.nodeIcons === 'object' ? d.nodeIcons : {});
  const nodeColorOf = (d, id) => { const c = d.nodeColors && typeof d.nodeColors === 'object' ? d.nodeColors[id] : ''; return HEX.test(c || '') ? c : ''; };
  /** Ícone de um nó da sincronização dentro do cartão dele: o trocado pelo usuário ou draw(cor escolhida | ''). O resto do cartão não muda. */
  function ownIcon(d, id, x, y, S, draw, accent) {
    const v = nodeIconsOf(d)[id], c = nodeColorOf(d, id);
    if (!v) return draw(c);
    return itemIcon(Object.assign(asItem(v), { color: c || (accent && /^net_/.test(v) ? accent : '') }), extraOf(d).icons, x, y, S);
  }
  /** Ícone original de uma rede (o que o desenho escolhe pelo nome), para o seletor. */
  function origIcon(d, id, S = 40) {
    const n = ((d.model && d.model.networks) || []).find((x) => x.id === id); if (!n) return '';
    return EQ['net_' + roleOf(n)] ? EQ['net_' + roleOf(n)][2](0, 0, S, nodeColorOf(d, id) || accentOf(d)) : '';
  }
  const accentOf = (d) => nodeColorOf(d, 'root') || COLOR[d.provider] || '#5E3FE1';
  const mix = (hex, t) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * (1 - t) + 255 * t).toString(16).padStart(2, '0')).join('');

  /** Desenho com posições livres (estilo Livre, ou Detalhado/Compacto depois de editados): cada equipamento, rede,
   *  hub e a cloud no lugar escolhido; as ligações acompanham.
   *  opt: style, viewBox (congela a área no arraste), selected (ids; áreas como "area:<id>"), selLink, editor (marca os nós),
   *  zoom (multiplica a largura). */
  function free(d, width, opt = {}) {
    const style = opt.style || styleOf(d);
    const L0 = layoutFor(d, style) || { ex: extraOf(d), pos: {}, frag: { edges: [] }, base: null };
    const { ex, pos, frag } = L0;
    const V = viewRead(d, style);
    const nodes = Object.keys(pos);
    const hide = hideOf(d), itemIds = new Set(ex.items.map((i) => i.id));
    const off = hiddenNodesOf(d);
    const layerOn = (id) => !off.has(id) && (itemIds.has(id) ? !hide.items : !hide.nets);
    const shown = nodes.filter((id) => pos[id].h > 0 && layerOn(id) && !(frag.alias && frag.alias[id])); // o compacto não desenha a "cloud" (só serve de ponta de ligação)
    const areas = hide.areas ? [] : areasOf(V);
    if (!shown.length && !areas.length) return emptySvg(width, d);
    const lay = V.layout || {};
    const sel = new Set([].concat(opt.selected || []));
    const P = {};
    nodes.forEach((id) => { const a = pos[id], L = lay[id]; P[id] = L && isFinite(L.x) && isFinite(L.y) ? { x: Number(L.x), y: Number(L.y), w: a.w, h: a.h } : { x: a.x, y: a.y, w: a.w, h: a.h }; });
    const alias = frag.alias || {}; Object.entries(alias).forEach(([id, to]) => { if (P[to]) P[id] = P[to]; }); // compacto: a rede é o cartão
    let body = '';
    shown.forEach((id) => {
      const a = pos[id], dx = P[id].x - a.x + (a.dx || 0), dy = P[id].y - a.y + (a.dy || 0);
      const lx = a.x - (a.dx || 0), ly = a.y - (a.dy || 0);
      const [hitR, ring, handles] = nodeDecor(id, lx, ly, a, sel, opt.editor);
      const art = frag[id] || '';
      body += `<g${opt.editor ? ` data-node="${esc(id)}" style="cursor:move"` : ''} transform="translate(${Math.round(dx * 10) / 10},${Math.round(dy * 10) / 10})">${hitR}${art}${ring}${handles}</g>`;
    });
    // ligação só aparece com as duas pontas na tela (a "cloud" do compacto não é desenhada, mas é ponta válida)
    const endOk = (id) => P[id] && layerOn(id);
    // peering entre redes: a rede já mostra a etiqueta "↔ outra-rede"; como linha só se pedir (👁 Camadas)
    const auto = hide.auto ? [] : frag.edges.filter(([a, b]) => endOk(a) && endOk(b)).map((e) => autoLink(d, e)).filter((l) => linkOn(d, l));
    const manual = hide.links ? [] : ex.links.filter((l) => endOk(l.a) && endOk(l.b));
    // linhas: curvas no Livre; ângulo reto no Detalhado (todas) e no Compacto/árvore do vCenter (as automáticas)
    const elbow = style === 'compact' || (style === 'tree' && !isZone(d)) ? true : style === 'tree' ? 'all' : false; // Detalhado da zona: tudo em ângulo reto; Livre: curvas
    const Lb = linksSvg(auto, P, true, opt.editor, null, elbow, !!hide.labels, V.bends, true), Lm = linksSvg(manual, P, true, opt.editor, opt.selLink, false, !!hide.labels, V.bends, true);
    const used = [...new Map([...Lm.used, ...Lb.used].map((u) => [[u.t, u.c, u.dash].join('|'), u])).values()];
    const areaBody = areas.map((a) => areaSvg(a, opt.editor, sel.has('area:' + a.id))).join('');
    // zona da cloud: a moldura acompanha o que está dentro dela (cabeçalho, saídas e redes) depois de arrastar
    let zoneBody = '', zoneBox = null;
    if (frag.zone && !hide.nets) {
      const zs = frag.zone.ids.filter((id) => P[id] && layerOn(id) && pos[id].h > 0).map((id) => P[id]);
      if (zs.length) {
        const zx0 = Math.min(...zs.map((b) => b.x)) - 16, zy0 = Math.min(...zs.map((b) => b.y)) - 12, zx1 = Math.max(...zs.map((b) => b.x + b.w)) + 16, zy1 = Math.max(...zs.map((b) => b.y + b.h)) + 18;
        zoneBox = { x: zx0, y: zy0, w: zx1 - zx0, h: zy1 - zy0 };
        zoneBody = `<rect x="${Math.round(zx0)}" y="${Math.round(zy0)}" width="${Math.round(zx1 - zx0)}" height="${Math.round(zy1 - zy0)}" rx="16" fill="${frag.zone.color}" fill-opacity=".035" stroke="${frag.zone.color}" stroke-opacity=".55" stroke-width="1.6" stroke-dasharray="7 5"/>`;
      }
    }
    // a cloud tem o nome mais largo que o ícone: entra na área do desenho
    const boxes = shown.map((id) => (id === 'root' && !frag.zone ? { x: P[id].x - 70, y: P[id].y, w: P[id].w + 140, h: P[id].h } : P[id])).concat(areas.map((a) => ({ x: a.x, y: a.y - 12, w: a.w, h: a.h + 12 })), zoneBox ? [zoneBox] : []);
    // detalhado/compacto editados: a legenda do estilo (switch/rede, etiquetas) vai embaixo
    const bl = style !== 'free' && L0.base && !hide.legend && !hide.nets ? L0.base : null;
    const x0 = Math.min(...boxes.map((b) => b.x)) - PAD, y0 = Math.min(...boxes.map((b) => b.y)) - PAD;
    const x1 = Math.max(...boxes.map((b) => b.x + b.w)) + PAD, y1 = Math.max(...boxes.map((b) => b.y + b.h)) + PAD + (used.length && !hide.legend ? 34 : 0) + (bl ? 26 : 0);
    let vb = opt.viewBox || [x0, y0, Math.max(640, x1 - x0), y1 - y0];
    vb = vb.map((v) => Math.round(v));
    const leg = used.length && !hide.legend ? linkLegend(used, vb[1] + vb[3] - 14).replace(/x(\d?)="(\d+(\.\d+)?)"/g, (m0, k, v) => `x${k}="${Number(v) + vb[0]}"`) : '';
    const baseLeg = bl ? `<g transform="translate(${vb[0]},${vb[1] + vb[3] - (leg ? 34 : 0) - 22 - bl.legY})">${bl.legend}</g>` : '';
    const wpx = Math.round(width * (opt.zoom || 1));
    return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${wpx}" height="${Math.round(vb[3] * wpx / vb[2])}" viewBox="${vb.join(' ')}" font-family="${FONT}">${zoneBody}${areaBody}${Lb.lines}${body}${Lm.lines}${Lb.labels}${Lm.labels}${baseLeg}${leg}</svg>`;
  }

  /** Posição atual de cada nó (a gravada pelo arraste ou a automática) no estilo. */
  function positions(d, style = styleOf(d)) {
    const L0 = layoutFor(d, style); if (!L0) return {};
    const { pos, frag } = L0; const lay = viewRead(d, style).layout || {}; const out = {}; const alias = (frag && frag.alias) || {};
    Object.keys(pos).filter((id) => !alias[id]).forEach((id) => { const L = lay[id]; out[id] = L && isFinite(L.x) && isFinite(L.y) ? { x: Number(L.x), y: Number(L.y), w: pos[id].w, h: pos[id].h } : { x: pos[id].x, y: pos[id].y, w: pos[id].w, h: pos[id].h }; });
    return out;
  }
  /** Congela as posições atuais (ao começar a editar e depois de "Reorganizar"). */
  const freeze = (d, style = styleOf(d)) => { if (style === 'free' && isZone(d) && !(d.layout && Object.keys(d.layout).length)) d.zoneFree = true; const P = positions(d, style); viewOf(d, style).layout = Object.fromEntries(Object.entries(P).map(([k, v]) => [k, { x: Math.round(v.x), y: Math.round(v.y) }])); };

  /** Desenho final (Detalhado/Compacto): itens de cima → topologia sincronizada → itens de baixo → legendas.
   *  Devolve as posições de tudo (pos) e o desenho de cada nó (frag), usados também para editar o estilo. */
  function composeLayout(d, style, editor) {
    const ex = extraOf(d);
    const pos = {}, frag = { edges: [], hit: !!editor, style };
    const base = style === 'compact' ? byType(d, pos, frag) : tree(d, pos, frag);
    if (!base && !ex.items.length) return null;
    const ids = new Set(ex.items.map((i) => i.id));
    const top = base ? ex.items.filter((i) => i.place !== 'bottom') : ex.items, bot = base ? ex.items.filter((i) => i.place === 'bottom') : [];
    const Wt = Math.max(base ? base.W : 640, rowW(top.length), rowW(bot.length));
    // ligações entre itens da mesma faixa descem em arco: reserva espaço abaixo de cada linha
    const sameBand = (set) => ex.links.some((l) => set.some((i) => i.id === l.a) && set.some((i) => i.id === l.b));
    const gapT = sameBand(top) ? 22 + ARC + 40 : 22, gapB = sameBand(bot) ? 22 + ARC + 40 : 22;
    const T = itemsRow(top, ex.icons, Wt, PAD, pos, gapT, frag);
    let y = T.h ? PAD + T.h + (gapT > 22 ? gapT : 26) : 0;
    let baseBody = '', legend = '';
    if (base) {
      const dx = (Wt - base.W) / 2, dy = y;
      Object.keys(pos).forEach((k) => { if (!ids.has(k)) pos[k] = { x: pos[k].x + dx, y: pos[k].y + dy, w: pos[k].w, h: pos[k].h, dx, dy }; });
      baseBody = `<g transform="translate(${dx},${dy})">${base.body}</g>`;
      legend = `<g transform="translate(${dx},${dy})">${base.legend}</g>`;
      y += base.legY;
      const legY = base.legY + dy;
      if (bot.length) { y += 34; }
      const B = itemsRow(bot, ex.icons, Wt, y, pos, gapB, frag);
      baseBody += B.body;
      if (B.h) y += B.h + (gapB > 22 ? gapB : 12);
      legend = `<g transform="translate(0,${y - legY})">${legend}</g>`;
      y += base.H - base.legY;
    } else y += 8;
    return { ex, pos, frag, base, Wt, y, top: T.body, baseBody, legend };
  }
  function compose(d, width, opt = {}) {
    const C = composeLayout(d, styleOf(d), opt.editor);
    if (!C) return emptySvg(width, d);
    let y = C.y;
    const L = linksSvg(C.ex.links, C.pos, false, opt.editor, opt.selLink, false, false, viewRead(d, styleOf(d)).bends, true); // ligações manuais também com a dobra arrastada
    let leg = '';
    if (L.used.length) { leg = linkLegend(L.used, y + 8); y += 22; }
    const H = Math.ceil(y);
    // no editor, ainda sem nada mexido: o desenho automático com áreas de toque por cima (o 1º arraste passa a guardar posições)
    let over = '';
    if (opt.editor) {
      const sel = new Set([].concat(opt.selected || []));
      Object.entries(C.pos).forEach(([id, a]) => { if (a.h > 0 && !(C.frag.alias && C.frag.alias[id])) { const [hitR, ring, handles] = nodeDecor(id, a.x, a.y, a, sel, true); over += `<g data-node="${esc(id)}" style="cursor:move">${hitR}${ring}${handles}</g>`; } });
    }
    const wpx = Math.round(width * (opt.zoom || 1));
    return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${wpx}" height="${Math.round(H * wpx / C.Wt)}" viewBox="0 0 ${C.Wt} ${H}" font-family="${FONT}">${C.top}${C.baseBody}${L.body}${C.legend}${leg}${over}</svg>`;
  }

  /** Editor dos itens e ligações manuais (lista abaixo do desenho). Ícones: pela janela de ícones (topology-picker.js). */
  function extraEditor(d, save) {
    const box = h('div', { class: 'topo-extra' });
    const ensure = () => ensureExtra(d);
    const inp = (v, ph, on, w) => h('input', { class: 'inp inp-sm', value: v || '', placeholder: ph, style: w ? { width: w } : {}, oninput: (e) => { on(e.target.value); save(true); } });
    const sel = (opts, cur, on, label) => h('select', { class: 'inp inp-sm', 'aria-label': label, onchange: (e) => { on(e.target.value); draw(); save(); } }, opts.map(([v, t]) => h('option', { value: v, selected: v === cur }, t)));
    const P = () => BT.blocks.topoPicker;
    const diagram = d.kind === 'diagram';
    function draw() {
      const e = ensure(); box.innerHTML = '';
      // itens
      box.appendChild(h('div', { class: 'topo-sub' }, [h('b', {}, `Equipamentos e itens (${e.items.length})`), h('span', { class: 'grow' }),
        h('button', { class: 'btn btn-ghost btn-xs', title: 'Biblioteca de ícones: enviar imagem ou importar de um link', onclick: () => P().open({ d, title: 'Meus ícones', tab: 'mine', onChange: () => { draw(); save(); } }) }, `🖼️ Meus ícones (${e.icons.length})`)]));
      if (!e.items.length) box.appendChild(h('div', { class: 'muted', style: { fontSize: '12px', margin: '0 0 6px' } }, 'Adicione firewalls, roteadores, VMs, serviços de cloud, filiais, usuários… pelo “＋ Equipamento” acima do desenho ou com o botão direito nele.'));
      e.items.forEach((it, i) => {
        box.appendChild(h('div', { class: 'topo-row' }, [
          h('button', { class: 'topo-icbtn', title: 'Trocar o ícone (' + itemName(it) + ')', 'aria-label': 'Trocar o ícone', onclick: () => P().open({ d, title: 'Ícone de ' + itemName(it), current: valueOf(it), color: it.color || '', onColor: (c) => { if (c) it.color = c; else delete it.color; draw(); save(); }, onPick: (v) => { const n = asItem(v); it.kind = n.kind; if (n.icon) it.icon = n.icon; else delete it.icon; draw(); save(); }, onChange: () => save() }) }, P().preview(d, valueOf(it), 28, it.color)),
          inp(it.name, 'Nome (ex.: FortiGate 100F)', (v) => { it.name = v; }),
          inp(it.sub, 'Detalhe (ex.: Matriz · 10.0.0.1)', (v) => { it.sub = v; }),
          d.kind === 'diagram' ? null : sel([['top', '⬆️ Acima'], ['bottom', '⬇️ Abaixo']], it.place === 'bottom' ? 'bottom' : 'top', (v) => { it.place = v; }, 'Posição'), // no desenho livre a posição é a do arraste
          h('button', { class: 'mini-btn', title: 'Remover item (e as ligações dele)', onclick: () => { e.items.splice(i, 1); e.links = e.links.filter((l) => l.a !== it.id && l.b !== it.id); draw(); save(); } }, '✕')
        ]));
      });
      drawLinks(e);
    }
    // ── ligações: as da sincronização e as feitas à mão na mesma lista ──
    let q = '', max = 8, sig = '', openK = '', showAllRows = false; // openK: a ligação aberta para editar (uma por vez)
    const nameById = () => { const m = d.model || {}, o = { root: PROV_NAME[d.provider] || 'Cloud', internet: 'Internet', onprem: 'On-premises' }; Object.entries(EXIT).forEach(([k, v]) => { o[k] = exitName(v); }); (m.networks || []).concat(m.hubs || []).forEach((n) => { o[n.id] = n.name; }); extraOf(d).items.forEach((it) => { o[it.id] = itemName(it); }); return o; };
    const autos = () => { const off = hiddenNodesOf(d); return autoLinks(d).filter((l) => !off.has(l.a) && !off.has(l.b)); };
    const sigOf = (ls) => styleOf(d) + ls.map((l) => l.bk).join('|');
    const linksBox = h('div', { class: 'topo-links' });
    function drawLinks(e) {
      const m = d.model || {}, hidden = new Set(d.hidden || []), nm = nameById();
      const ends = [
        ...e.items.map((it) => [it.id, '🔹 ' + itemName(it)]),
        ...((m.networks || []).length ? [['root', '☁️ ' + (PROV_NAME[d.provider] || 'Cloud') + ' (raiz)']] : []),
        ...(m.hubs || []).map((x) => [x.id, '🔀 ' + x.type + ' · ' + x.name]),
        ...(m.networks || []).filter((n) => !hidden.has(n.id)).map((n) => [n.id, '🌐 ' + n.name])
      ];
      const au = autos(); sig = sigOf(au);
      const all = [...e.links, ...au], on = (l) => linkOn(d, l);
      const again = () => { // redesenha sem perder o foco do teclado
        const a = document.activeElement, i = linksBox.contains(a) ? [...linksBox.querySelectorAll('button,input,select')].indexOf(a) : -1, cls = a && a.className;
        draw(); save();
        const n = i >= 0 ? linksBox.querySelectorAll('button,input,select')[i] : null; if (n && n.className === cls && !linksBox.contains(document.activeElement)) n.focus();
      };
      const keep = (l) => { if (l.bk) keepLook(d, l); };
      linksBox.innerHTML = ''; box.appendChild(linksBox);
      const keyOf = (l) => l.bk || l.id, hid = all.filter((l) => !on(l)).length;
      const kinds = new Map(); all.forEach((l) => { const k = kindName(l); if (!kinds.has(k)) kinds.set(k, []); kinds.get(k).push(l); });
      const add = () => { const l = { id: BT.uid('lnk'), a: ends[0][0], b: (ends.find((x, i) => i && x[0] === 'root') || ends[1])[0], type: d.kind === 'diagram' ? 'line' : 'vpn', label: '', arrow: 'to' }; e.links.unshift(l); q = ''; openK = l.id; again(); };
      // por tipo: um clique mostra ou tira do desenho todas as daquele tipo
      const byKind = (ev) => { const b = ev.currentTarget.getBoundingClientRect(); BT.ui.contextMenu(b.left, b.bottom + 4, [{ head: 'Mostrar no desenho' }, ...[...kinds].map(([k, ls]) => { const n = ls.filter(on).length, full = n === ls.length; return { label: `${full ? '✅' : n ? '➖' : '◻️'} ${cut(k, 30)} (${n && !full ? n + ' de ' : ''}${ls.length})`, onClick: () => { ls.forEach((l) => showLink(d, l, !full)); again(); } }; })]); };
      linksBox.appendChild(h('div', { class: 'topo-sub topo-lk-hd' }, [h('b', {}, `Ligações (${all.length})`), hid ? h('span', { class: 'muted' }, `${hid} fora do desenho`) : null, h('span', { class: 'grow' }),
        all.length > max ? h('input', { class: 'inp inp-sm', type: 'search', value: q, placeholder: '🔎 Buscar…', 'aria-label': 'Buscar ligação', oninput: (ev) => { q = ev.target.value; rows(); } }) : null,
        kinds.size > 1 ? h('button', { type: 'button', class: 'btn btn-ghost btn-xs', title: 'Mostrar ou esconder todas as de um tipo', onclick: byKind }, '👁 Por tipo ▾') : null,
        ends.length > 1 ? h('button', { type: 'button', class: 'btn btn-sec btn-xs topo-lk-add', onclick: add }, '＋ Ligação') : null]));
      const note = (t) => linksBox.appendChild(h('div', { class: 'muted topo-lk-note' }, t));
      if (!all.length && ends.length < 2) { note('Adicione ao menos um equipamento (ou sincronize as redes) para ligar.'); return; }
      const lay = hideOf(d), offL = [lay.auto && au.length ? 'as automáticas' : '', lay.links && e.links.length ? 'as feitas à mão' : '', lay.labels ? 'os nomes' : ''].filter(Boolean);
      if (offL.length) linksBox.appendChild(h('div', { class: 'topo-warn' }, [h('span', {}, `👁 Camadas está escondendo ${offL.join(' e ')}.`),
        h('button', { type: 'button', class: 'btn btn-ghost btn-xs', onclick: () => { const n = Object.assign({}, lay); ['auto', 'links', 'labels'].forEach((k) => delete n[k]); if (Object.keys(n).length) d.hide = n; else delete d.hide; again(); } }, 'Mostrar')]));
      const listBox = h('div', { class: 'topo-lks' }); linksBox.appendChild(listBox);
      const norm = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
      function rows() {
        const nq = all.length > max ? norm(q).trim() : '';
        const hit = all.filter((l) => !nq || norm([nm[l.a], nm[l.b], kindName(l), l.label].join(' ')).includes(nq));
        const cutAt = showAllRows ? hit.length : max, seen = hit.filter((l, i) => i < cutAt || keyOf(l) === openK);
        listBox.replaceChildren(...seen.map(row), ...(hit.length || !nq ? [] : [h('div', { class: 'muted topo-lk-note' }, 'Nenhuma ligação com essa busca.')]),
          ...(hit.length > seen.length ? [h('button', { type: 'button', class: 'topo-lk-more', onclick: () => { showAllRows = true; rows(); } }, `Mostrar todas (${hit.length})`)] : []));
      }
      const sampleSvg = (k) => `<svg width="38" height="12" aria-hidden="true"><line x1="${k.arrow === 'from' || k.arrow === 'both' ? 8 : 2}" x2="${k.arrow === 'to' || k.arrow === 'both' ? 30 : 36}" y1="6" y2="6" stroke="${k.c}" stroke-width="2.4"${k.dash ? ` stroke-dasharray="${k.dash}"` : ''}/>${k.arrow === 'to' || k.arrow === 'both' ? `<path d="M37,6 L29,2 V10 Z" fill="${k.c}"/>` : ''}${k.arrow === 'from' || k.arrow === 'both' ? `<path d="M1,6 L9,2 V10 Z" fill="${k.c}"/>` : ''}</svg>`;
      /** Uma linha por ligação: 👁, amostra da linha, quem liga em quem e o nome. Clicar abre a edição embaixo. */
      function row(l) {
        const k = lookOf(l), vis = on(l), open = keyOf(l) === openK, name = l.label || autoName(l);
        const sample = h('span', { class: 'topo-lk-line' }); sample.innerHTML = sampleSvg(k);
        const who = `${nm[l.a] || '?'} ${(ARROWS.find((x) => x[0] === k.arrow) || ARROWS[0])[1]} ${nm[l.b] || '?'}`;
        return h('div', { class: 'topo-lk' + (vis ? '' : ' off') + (open ? ' open' : ''), 'data-lk': keyOf(l) }, [
          h('div', { class: 'topo-lk-row' }, [
            h('button', { type: 'button', class: 'mini-btn topo-eye', 'aria-pressed': String(vis), title: vis ? 'No desenho: clique para tirar' : 'Fora do desenho: clique para mostrar', 'aria-label': 'Mostrar no desenho: ' + who, onclick: () => { showLink(d, l, !vis); again(); } }, vis ? '👁' : '🚫'),
            h('button', { type: 'button', class: 'topo-lk-main', 'aria-expanded': String(open), title: open ? 'Fechar' : 'Editar a ligação', onclick: () => { openK = open ? '' : keyOf(l); rows(); const b = linksBox.querySelector(`[data-lk="${CSS.escape(keyOf(l))}"] .topo-lk-main`); if (b) b.focus(); } },
              [sample, h('span', { class: 'topo-lk-who' }, who), h('span', { class: 'topo-lk-name' + (l.nolabel ? ' mute' : '') }, name), h('span', { class: 'topo-lk-ar', 'aria-hidden': 'true' }, open ? '▴' : '▾')])]),
          open ? edit(l) : null]);
      }
      function edit(l) {
        const f = (t, el, cls = '') => h('label', { class: 'topo-lk-f ' + cls }, [h('span', {}, t), el]);
        const pick = (opts, cur, fn) => h('select', { class: 'inp inp-sm', onchange: (ev) => { fn(ev.target.value); keep(l); again(); } }, opts.map(([v, t]) => h('option', { value: v, selected: v === cur }, t)));
        const endSel = (key) => pick(ends.some((x) => x[0] === l[key]) ? ends : [[l[key], (nm[l[key]] || '?') + ' (fora do desenho)'], ...ends], l[key], (v) => { l[key] = v; });
        // digitando o nome ou escolhendo a cor: atualiza a linha sem refazer a lista (refazer perderia o clique seguinte)
        const nmChk = h('input', { type: 'checkbox', onchange: (ev) => { l.nolabel = !ev.target.checked; keep(l); again(); } });
        const reset = l.bk ? h('button', { type: 'button', class: 'btn btn-ghost btn-xs', title: 'Volta ao que veio da sincronização', onclick: () => { LOOK.forEach((k) => delete l[k]); Object.assign(l, l.base); keep(l); again(); } }, '↺ Padrão') : null;
        const state = () => { const name = l.label || autoName(l); nmChk.checked = !l.nolabel && !!name; nmChk.disabled = !name; if (reset) reset.style.display = (d.linkLook || {})[l.bk] ? '' : 'none'; };
        const typed = () => { const o = linksBox.querySelector('.topo-lk.open'); if (o) { const t = o.querySelector('.topo-lk-name'); t.textContent = l.label || autoName(l); t.classList.toggle('mute', !!l.nolabel); o.querySelector('.topo-lk-line').innerHTML = sampleSvg(lookOf(l)); } state(); save(true); };
        state();
        return h('div', { class: 'topo-lk-ed' }, [
          l.bk ? null : f('De', endSel('a'), 'w2'), l.bk ? null : f('Para', endSel('b'), 'w2'),
          f('Tipo', pick(typeOpts(l), typeOf(l), (v) => { setType(l, v); if (v === 'custom') setTimeout(() => { const i = linksBox.querySelector('.topo-lk.open .topo-name'); if (i) i.focus(); }, 0); }), 'w2'),
          f('Nome', h('input', { class: 'inp inp-sm topo-name', value: l.label || '', placeholder: l.type === 'custom' ? 'escreva o nome' : autoName(l) || 'opcional', oninput: (ev) => { l.label = ev.target.value; delete l.nolabel; keep(l); typed(); } }), 'w2'),
          f('Linha', pick(Object.entries(DASHES).map(([k, v]) => [k, v[0]]), lineOf(l), (v) => { l.line = v; })),
          f('Fluxo', pick([['', '— Sem fluxo'], ['to', '→ Destino'], ['from', '← Origem'], ['both', '↔ Ambos']], lookOf(l).arrow, (v) => { if (v) l.arrow = v; else delete l.arrow; })),
          f('Cor', h('input', { type: 'color', class: 'tl-any', value: lookOf(l).c, oninput: (ev) => { l.color = ev.target.value; keep(l); typed(); } }), 'cor'),
          h('div', { class: 'topo-lk-act' }, [
            h('label', {}, [nmChk, 'Nome no desenho']),
            l.bk ? reset
              : h('button', { type: 'button', class: 'btn btn-ghost btn-xs', title: 'Apaga a ligação (Ctrl+Z desfaz)', onclick: () => { e.links = e.links.filter((x) => x !== l); openK = ''; again(); } }, '🗑️ Excluir')])]);
      }
      rows();
      if (!au.length && (m.networks || []).length) note(styleOf(d) === 'compact' ? 'O Compacto não tem linhas da sincronização; elas aparecem no Detalhado e no Livre.' : 'Nenhuma linha da sincronização nas opções atuais do desenho.');
    }
    draw();
    box.refresh = draw;
    /** Redesenha só se a lista de ligações automáticas mudou (estilo, caminhos, redes ocultas…). */
    box.sync = () => { if (sigOf(autos()) !== sig) draw(); };
    return box;
  }

  /** Estilo em uso: o escolhido no editor; sem escolha, o padrão da equipe. Dois estilos: detalhado (árvore) e compacto.
   *  "detailed" e "tree" gravados por versões anteriores são o detalhado de hoje. */
  const styleOf = (d) => { if (d.kind === 'diagram') return 'free'; const s = (d.styleByUser && d.style) || (BT.data && BT.data.defaults && BT.data.defaults.team.blocks.topologyStyle) || d.style; return s === 'compact' || s === 'free' ? s : 'tree'; };
  /** Livre, ou Detalhado/Compacto já editados: posições livres. Senão, o desenho automático do estilo. */
  const custom = (d, st) => st === 'free' || edited(d, st) || anyHidden(d) || Object.values(d.linkLook || {}).some((k) => k && (k.on || !isZone(d))) || hiddenNodesOf(d).size > 0 || !!d.showPeering;
  const svg = (d, width = W, opt = {}) => { const st = styleOf(d); return custom(d, st) ? free(d, width, Object.assign({}, opt, { style: st })) : compose(d, width, opt); };

  const count = (d) => (d.kind === 'diagram' ? 0 : ((d.model && d.model.networks) || []).filter((n) => !(d.hidden || []).includes(n.id)).length);

  const TOPO = {
    label: 'Topologia de rede', icon: '🗺️', desc: 'Desenho das redes da cloud (pela sincronização), com equipamentos, ícones próprios e ligações manuais', order: 47,
    create: () => Object.assign({ title: 'Topologia de rede', provider: '', style: 'free', hidden: [], model: { networks: [], hubs: [], links: [] } }, BT.data.defaults ? BT.data.defaults.topologyFor() : {}),
    isEmpty: (b) => !count(b.data) && !extraOf(b.data).items.length && !areasOf(viewRead(b.data, styleOf(b.data))).length,
    svg,
    editor(block, ctx) {
      const d = block.data;
      const diagram = d.kind === 'diagram';
      // posições e áreas do estilo aberto (Livre: d.layout/d.areas; Detalhado/Compacto: d.views[estilo])
      const V = () => viewOf(d, styleOf(d));
      const preview = h('div', { class: 'chart-preview topo-canvas', tabindex: '0', 'aria-label': 'Desenho da topologia' });
      const list = h('div', { class: 'topo-nets' });
      // ── modo livre (como no draw.io): arrastar, seleção múltipla, áreas, ligar puxando, zoom e desfazer ──
      const sel = new Set(); // ids dos nós; áreas como "area:<id>"
      let lastType = diagram ? 'line' : 'vpn', selLink = null, linking = false, dragVB = null, raf = 0, zoom = 1, lastDown = { key: null, t: 0 }, recent = [];
      const isFree = () => styleOf(d) === 'free';
      const wrap = h('div', { class: 'topo-wrap' });
      wrap.appendChild(preview);
      const pop = h('div', { class: 'topo-pop', style: { display: 'none' } });
      wrap.appendChild(pop);
      const redraw = () => {
        preview.classList.add('free'); preview.classList.toggle('linking', linking); preview.classList.toggle('zoomed', zoom !== 1);
        preview.innerHTML = svg(d, 760, { editor: true, selected: [...sel], selLink, viewBox: dragVB, zoom });
      };
      // desfazer / refazer: fotografia do que o desenho guarda (posições, itens, ligações, áreas, redes ocultas)
      const snapState = () => JSON.stringify({ layout: d.layout || {}, bends: d.bends || null, views: d.views || {}, extra: d.extra || null, areas: d.areas || [], hidden: d.hidden || [], style: d.style, styleByUser: !!d.styleByUser, hide: d.hide || null, nodeIcons: d.nodeIcons || null, nodeColors: d.nodeColors || null, hiddenNodes: d.hiddenNodes || null, showPeering: !!d.showPeering, pathOff: d.pathOff || null, linkLook: d.linkLook || null, showGateways: d.showGateways === false ? 'off' : null });
      let undoS = [], redoS = [], lastSnap = snapState(), lastPush = 0, lastGroup = false;
      function track(group) {
        const now = snapState(); if (now === lastSnap) return;
        const t = Date.now();
        // digitação seguida (nome, rótulo) vira um passo só
        if (!(group && lastGroup && t - lastPush < 900)) { undoS.push(lastSnap); if (undoS.length > 80) undoS.shift(); redoS = []; }
        lastPush = t; lastGroup = !!group; lastSnap = now;
      }
      const save = (group) => { ctx.save(); track(group); redraw(); drawTools(); if (!group && extraBox) extraBox.sync(); };
      function restore(js) {
        const o = JSON.parse(js);
        d.layout = o.layout; d.views = o.views; if (o.extra) d.extra = o.extra; else delete d.extra; d.areas = o.areas; d.hidden = o.hidden;
        ['hide', 'nodeIcons', 'nodeColors', 'hiddenNodes', 'showPeering', 'bends', 'pathOff', 'linkLook'].forEach((k) => { if (o[k]) d[k] = o[k]; else delete d[k]; });
        if (o.showGateways) d.showGateways = false; else delete d.showGateways;
        if (!diagram && (o.style !== d.style || o.styleByUser !== !!d.styleByUser)) { d.style = o.style; d.styleByUser = o.styleByUser; if (styleRadio) styleRadio.sync(); }
        lastSnap = snapState(); lastGroup = false; sel.clear(); selLink = null; closePop();
        extraBox && extraBox.refresh(); drawList(); syncChecks(); ctx.save(); redraw(); drawTools();
      }
      const undo = () => { if (!undoS.length) return; redoS.push(snapState()); restore(undoS.pop()); };
      const redo = () => { if (!redoS.length) return; undoS.push(snapState()); restore(redoS.pop()); };
      let extraBox = null, styleRadio = null, syncChecks = () => {};
      const svgEl = () => preview.querySelector('svg');
      const toSvg = (ev) => { const m = svgEl().getScreenCTM(); return new DOMPoint(ev.clientX, ev.clientY).matrixTransform(m.inverse()); };
      const snap = (v) => Math.round(v / SNAP) * SNAP;
      const ensureEx = () => ensureExtra(d);
      const isItem = (id) => extraOf(d).items.some((i) => i.id === id);
      const isNet = (id) => ((d.model && d.model.networks) || []).some((n) => n.id === id);
      const areaById = (id) => (V().areas || []).find((a) => a.id === id);
      const nameOf = (id) => { if (id.startsWith('area:')) { const a = areaById(id.slice(5)); return a ? 'Área ' + (a.title || '') : 'Área'; } if (id === 'root') return PROV_NAME[d.provider] || 'Cloud'; const it = extraOf(d).items.find((i) => i.id === id); if (it) return itemName(it); const m = d.model || {}; const x = (m.networks || []).concat(m.hubs || []).find((n) => n.id === id); if (x) return x.name; if (EXIT[id]) return exitName(EXIT[id]); return id === 'internet' ? 'Internet' : id === 'onprem' ? 'On-premises' : id; };
      const ensureLayout = () => {
        const v = V(); if (v.layout && Object.keys(v.layout).length) return;
        if (!isFree()) { d.style = styleOf(d); d.styleByUser = true; } // editou o detalhado/compacto: o estilo fica fixo neste bloco
        freeze(d);
      };
      // ── balão de edição (ligação ou área), aberto no ponto do clique ──
      function closePop() { pop.style.display = 'none'; pop.innerHTML = ''; }
      function openPop(ev, title, kids) {
        const r = wrap.getBoundingClientRect();
        pop.innerHTML = '';
        pop.append(h('div', { class: 'topo-pop-hd' }, [h('b', {}, title), h('button', { class: 'mini-btn', title: 'Fechar (Esc)', onclick: () => { closePop(); selLink = null; redraw(); } }, '✕')]), ...kids.filter(Boolean));
        pop.style.display = '';
        const x = Math.min(Math.max(8, ev.clientX - r.left + 10), Math.max(8, r.width - 320)), y = Math.max(8, ev.clientY - r.top + 10);
        pop.style.left = x + 'px'; pop.style.top = y + 'px';
        const f = pop.querySelector('input:not([type=color]),select'); if (f) setTimeout(() => f.focus(), 0);
      }
      /** Balão de uma ligação (manual ou da sincronização): tipo, nome, linha, cor, fluxo e o que aparece no desenho. */
      function editLink(ev, l, { gone, reset }) {
        const nm = (k) => cut(nameOf(k), 18);
        const title = () => `${nm(l.a)} ${(ARROWS.find((x) => x[0] === lookOf(l).arrow) || ARROWS[0])[1]} ${nm(l.b)}`;
        const after = (typing) => { if (l.bk) keepLook(d, l); const b = pop.querySelector('.topo-pop-hd b'); if (b) b.textContent = title(); if (extraBox) extraBox.refresh(); save(typing); };
        const out = (msg) => { closePop(); selLink = null; extraBox && extraBox.refresh(); save(); BT.ui.toast(msg, { action: undo, ms: 6000 }); };
        const look = () => lookCtl(l, after, gone, l.bk ? 'Tira esta ligação do desenho. Volta pela lista “Ligações” ou com “Reiniciar exibição”' : '');
        const name = h('input', { class: 'inp inp-sm', value: l.label || '', 'aria-label': 'Nome da ligação', oninput: (e) => { l.label = e.target.value; delete l.nolabel; showNm(); after(true); },
          onkeydown: (e) => { if (e.key === 'Enter') { closePop(); selLink = null; extraBox && extraBox.refresh(); redraw(); } } });
        const chk = h('input', { type: 'checkbox', onchange: (e) => { l.nolabel = !e.target.checked; if (e.target.checked && !l.label && !autoName(l)) name.focus(); after(); } });
        const showNm = () => { name.placeholder = l.type === 'custom' ? 'escreva o nome da ligação' : autoName(l) || 'opcional, ex.: backup diário'; chk.checked = !l.nolabel && !!(l.label || autoName(l)); };
        const type = h('select', { class: 'inp inp-sm', 'aria-label': 'Tipo da ligação', onchange: (e) => { setType(l, e.target.value); name.value = l.label || ''; showNm(); pop.querySelector('.topo-look').replaceWith(look()); if (l.type !== 'custom' && LINK[l.type] && !l.bk) lastType = l.type; after(); if (l.type === 'custom') { name.focus(); name.select(); } } }, typeOpts(l).map(([k, v]) => h('option', { value: k, selected: k === typeOf(l) }, v)));
        showNm();
        openPop(ev, title(), [
          h('label', { class: 'topo-pop-f' }, [h('span', {}, 'Tipo'), type]),
          h('label', { class: 'topo-pop-f' }, [h('span', {}, 'Nome'), name]),
          look(),
          h('div', { class: 'topo-pop-f', role: 'group', 'aria-label': 'Mostrar no desenho' }, [h('span', {}, 'Mostrar'), h('div', { class: 'tl-row topo-show' }, [
            h('label', { title: 'Desmarque para tirar a linha do desenho sem perder o que foi configurado' }, [h('input', { type: 'checkbox', checked: true, onchange: () => { showLink(d, l, false); out('Ligação fora do desenho. Volta pela lista “Ligações” ou com “Reiniciar exibição”.'); } }), 'Ligação']),
            h('label', { title: 'Mostra o nome (ou o tipo) em cima da linha' }, [chk, 'Nome'])])]),
          reset ? h('div', { class: 'topo-pop-act' }, [h('button', { class: 'btn btn-ghost btn-xs', title: 'Volta ao que veio da sincronização', onclick: reset }, '↺ Padrão')]) : null
        ]);
      }
      function linkPop(ev, id) {
        const l = extraOf(d).links.find((x) => x.id === id); if (!l) return;
        editLink(ev, l, { gone: () => { const ex = ensureEx(); ex.links = ex.links.filter((x) => x.id !== id); selLink = null; closePop(); extraBox && extraBox.refresh(); save(); } });
      }
      /** A ligação da sincronização com essa chave (com o que já foi mudado nela). */
      const autoOf = (bk) => autoLinks(d).find((l) => l.bk === bk) || autoLink(d, bk.split('~'));
      function setAuto(bk, o) { const l = Object.assign(autoOf(bk), o); keepLook(d, l); closePop(); extraBox && extraBox.refresh(); save(); }
      function dropAuto(bk) { showLink(d, autoOf(bk), false); closePop(); extraBox && extraBox.refresh(); save(); BT.ui.toast('Ligação fora do desenho. Volta pela lista “Ligações” ou com “Reiniciar exibição”.', { action: undo, ms: 6000 }); }
      function autoPop(ev, bk) {
        editLink(ev, autoOf(bk), { gone: () => dropAuto(bk), reset: () => { const all = Object.assign({}, d.linkLook); delete all[bk]; if (Object.keys(all).length) d.linkLook = all; else delete d.linkLook; closePop(); extraBox && extraBox.refresh(); save(); } });
      }
      function areaPop(ev, id) {
        const a = areaById(id); if (!a) return;
        openPop(ev, 'Área', [
          h('label', { class: 'topo-pop-f' }, [h('span', {}, 'Título'), h('input', { class: 'inp inp-sm', value: a.title || '', placeholder: 'ex.: Matriz SP, DMZ, Região sa-saopaulo-1', oninput: (e) => { a.title = e.target.value; save(true); }, onkeydown: (e) => { if (e.key === 'Enter') closePop(); } })]),
          h('label', { class: 'topo-pop-f' }, [h('span', {}, 'Cor'), h('select', { class: 'inp inp-sm', onchange: (e) => { a.color = e.target.value; save(); } }, Object.keys(AREA_COLOR).map((k) => h('option', { value: k, selected: k === (a.color || 'roxo') }, k[0].toUpperCase() + k.slice(1))))]),
          h('div', { class: 'topo-pop-act' }, [h('button', { class: 'btn btn-ghost btn-xs', title: 'Os itens de dentro continuam no desenho', onclick: () => { V().areas = (V().areas || []).filter((x) => x.id !== id); sel.delete('area:' + id); closePop(); save(); } }, '🗑️ Excluir área')])
        ]);
      }
      // ── o que move junto: nós selecionados + o conteúdo das áreas selecionadas ──
      function moveSet(ids) {
        const P = positions(d); const nodes = new Set(), areas = new Set();
        ids.forEach((k) => { if (k.startsWith('area:')) areas.add(k.slice(5)); else if (P[k]) nodes.add(k); });
        [...areas].forEach((aid) => {
          const a = areaById(aid); if (!a) return;
          Object.entries(P).forEach(([k, p]) => { const cx = p.x + p.w / 2, cy = p.y + p.h / 2; if (cx > a.x && cx < a.x + a.w && cy > a.y && cy < a.y + a.h) nodes.add(k); });
          (V().areas || []).forEach((b) => { if (b !== a && b.x >= a.x && b.y >= a.y && b.x + b.w <= a.x + a.w && b.y + b.h <= a.y + a.h) areas.add(b.id); });
        });
        return { nodes: [...nodes].map((k) => [k, { x: P[k].x, y: P[k].y }]), areas: [...areas].map((k) => [k, Object.assign({}, areaById(k))]) };
      }
      function applyMove(ms, dx, dy) {
        const lay = V().layout; ms.nodes.forEach(([k, p]) => { lay[k] = { x: Math.round(p.x + dx), y: Math.round(p.y + dy) }; });
        ms.areas.forEach(([k, a]) => { const t = areaById(k); if (t) { t.x = Math.round(a.x + dx); t.y = Math.round(a.y + dy); } });
      }
      function addArea() {
        const P = positions(d); const ids = [...sel].filter((k) => P[k]);
        let a;
        if (ids.length) {
          const bx = ids.map((k) => P[k]);
          const x0 = Math.min(...bx.map((b) => b.x)) - 24, y0 = Math.min(...bx.map((b) => b.y)) - 34, x1 = Math.max(...bx.map((b) => b.x + b.w)) + 24, y1 = Math.max(...bx.map((b) => b.y + b.h)) + 24;
          a = { x: snap(x0), y: snap(y0), w: snap(x1 - x0), h: snap(y1 - y0) };
        } else {
          const vb = (svgEl().getAttribute('viewBox') || '0 0 760 400').split(' ').map(Number);
          a = { x: snap(vb[0] + vb[2] / 2 - 180), y: snap(vb[1] + 30), w: 360, h: 220 };
        }
        ensureLayout();
        a = Object.assign({ id: BT.uid('area'), title: 'Nova área', color: 'roxo' }, a);
        V().areas = (V().areas || []).concat(a);
        sel.clear(); sel.add('area:' + a.id); save();
        return a;
      }
      function removeSel() {
        if (selLink) { const ex = ensureEx(); ex.links = ex.links.filter((x) => x.id !== selLink); selLink = null; closePop(); extraBox && extraBox.refresh(); save(); return; }
        if (!sel.size) return;
        const ids = [...sel]; let hid = 0;
        const ex = ensureEx();
        ids.forEach((k) => {
          if (k.startsWith('area:')) V().areas = (V().areas || []).filter((a) => a.id !== k.slice(5));
          else if (isNet(k)) { d.hidden = [...new Set([...(d.hidden || []), k])]; hid++; }
          else if (!isItem(k)) { hideNodes([k]); hid++; } // hub ou cloud: só some do desenho
          else if (isItem(k)) { ex.items = ex.items.filter((i) => i.id !== k); ex.links = ex.links.filter((l) => l.a !== k && l.b !== k); [d.layout, ...Object.values(d.views || {}).map((v) => v && v.layout)].forEach((L) => { if (L) delete L[k]; }); }
        });
        sel.clear(); linking = false; closePop(); extraBox && extraBox.refresh(); drawList(); save();
        if (hid) BT.ui.toast(`${hid > 1 ? hid + ' itens ocultados' : 'Ocultado'} do desenho — volte a mostrar pelo botão direito no vazio › “Mostrar ocultos”, em “Redes no desenho” ou com Ctrl+Z.`);
      }
      function setZoom(z) { zoom = Math.min(3, Math.max(0.5, Math.round(z * 100) / 100)); redraw(); drawTools(); }
      // ── ocultar sem apagar: redes vão para d.hidden (a lista "Redes no desenho"); hub, cloud e itens para d.hiddenNodes ──
      function hideNodes(ids) {
        const nets = ids.filter(isNet), rest = ids.filter((k) => !isNet(k) && !k.startsWith('area:'));
        if (nets.length) d.hidden = [...new Set([...(d.hidden || []), ...nets])];
        if (rest.length) d.hiddenNodes = [...new Set([...(d.hiddenNodes || []), ...rest])];
      }
      const hiddenCount = () => hiddenNodesOf(d).size + (d.hidden || []).length;
      function showHidden() { const ids = d.hidden || []; delete d.hiddenNodes; d.hidden = []; relayout(d, ids); sel.clear(); drawList(); extraBox && extraBox.refresh(); save(); }
      /** "Reiniciar exibição": tudo à vista e zoom em 100% (Ctrl+Z desfaz). */
      function resetView() {
        const n = offCount(d); zoom = 1;
        if (!n) { redraw(); drawTools(); return BT.ui.toast('Tudo já está visível no desenho.'); }
        showAll(d); sel.clear(); selLink = null; linking = false; closePop(); drawList(); syncChecks(); extraBox && extraBox.refresh(); save();
        BT.ui.toast('Exibição reiniciada: redes, hubs, saídas e camadas à vista.', { type: 'ok', action: undo, ms: 6000 });
      }
      function hideSel(ids) { hideNodes(ids); ids.forEach((k) => sel.delete(k)); linking = false; closePop(); drawList(); extraBox && extraBox.refresh(); save(); BT.ui.toast(`${ids.length > 1 ? ids.length + ' itens ocultados' : 'Ocultado'} do desenho (não foi apagado). Para voltar: botão direito no vazio › Mostrar ocultos.`); }
      // ── adicionar em cascata: cada item novo desce 30 px na diagonal até achar um lugar livre ──
      function freeSpot(x, y) {
        const boxes = Object.values(positions(d));
        const busy = (cx, cy) => boxes.some((b) => cx < b.x + b.w + 8 && cx + IW + 8 > b.x && cy < b.y + b.h + 8 && cy + IH + 8 > b.y);
        for (let i = 0; i < 120; i++) {
          const cx = snap(x + (i % 10) * 30 + Math.floor(i / 10) * (IW + 30)), cy = snap(y + (i % 10) * 30);
          if (!busy(cx, cy)) return { x: cx, y: cy };
        }
        return { x: snap(x), y: snap(y) };
      }
      const viewBox = () => (svgEl() ? (svgEl().getAttribute('viewBox') || '0 0 760 400') : '0 0 760 400').split(' ').map(Number);
      /** Cria um item ('tipo' ou 'icon:<id>') no ponto pedido (ou no alto do desenho), sem cobrir o que já existe. */
      function addItem(v, at) {
        const vb = viewBox();
        ensureLayout();
        const p = freeSpot(at ? at.x - IW / 2 : vb[0] + vb[2] / 2 - IW / 2, at ? at.y - IH / 2 : vb[1] + 20);
        const it = Object.assign({ id: BT.uid('itm'), name: '', sub: '' }, asItem(v));
        ensureEx().items.push(it);
        V().layout[it.id] = p;
        recent = [v, ...recent.filter((x) => x !== v)].slice(0, 5);
        sel.clear(); sel.add(it.id); selLink = null; extraBox && extraBox.refresh(); save();
        return it;
      }
      const picker = () => BT.blocks.topoPicker;
      const pickAndAdd = (at) => picker().open({ d, title: 'Adicionar equipamento', onPick: (v) => addItem(v, at), onChange: () => { extraBox && extraBox.refresh(); ctx.save(); } });
      /** Troca o ícone e a cor: de um item (it.kind, it.color) ou de rede/hub/cloud (d.nodeIcons, d.nodeColors). O cartão da rede continua o mesmo. */
      function swapIcon(ids) {
        const items = extraOf(d).items, itemOf = (id) => items.find((i) => i.id === id);
        ids = ids.filter((id) => !id.startsWith('area:')); const first = ids[0], it = itemOf(first); if (!first) return;
        const cur = it ? valueOf(it) : nodeIconsOf(d)[first] || '', synced = ids.filter((id) => !itemOf(id));
        const map = (key, id, v) => { const o = Object.assign({}, d[key]); if (v) o[id] = v; else delete o[id]; if (Object.keys(o).length) d[key] = o; else delete d[key]; };
        const done = () => { extraBox && extraBox.refresh(); save(); };
        picker().open({ d, title: ids.length > 1 ? `Ícone e cor de ${ids.length} selecionados` : 'Ícone e cor de ' + nameOf(first), current: cur, tab: !cur && isNet(first) ? 'nets' : '', onChange: () => { extraBox && extraBox.refresh(); ctx.save(); },
          color: (it ? it.color : nodeColorOf(d, first)) || '', base: it ? '' : accentOf(d),
          onColor: (c) => { ids.forEach((id) => { const x = itemOf(id); if (x) { if (c) x.color = c; else delete x.color; } else map('nodeColors', id, c); }); done(); },
          original: synced.length ? { svg: origIcon(d, first), onPick: () => { synced.forEach((id) => { map('nodeIcons', id, ''); map('nodeColors', id, ''); }); done(); } } : null,
          onPick: (v) => {
            ids.forEach((id) => { const x = itemOf(id); if (x) { const n = asItem(v); x.kind = n.kind; if (n.icon) x.icon = n.icon; else delete x.icon; } else map('nodeIcons', id, v); });
            done();
          } });
      }
      function layersMenu(btn) {
        const r = btn.getBoundingClientRect(), hide = hideOf(d);
        const toggle = (k) => { const n = Object.assign({}, hideOf(d)); if (n[k]) delete n[k]; else n[k] = true; if (Object.keys(n).length) d.hide = n; else delete d.hide; sel.clear(); selLink = null; save(); };
        BT.ui.contextMenu(r.left, r.bottom + 4, [
          { head: 'Mostrar no desenho (vale no book)' },
          ...LAYERS.filter(([k]) => !diagram || !['nets', 'auto'].includes(k)).map(([k, l]) => ({ label: (hide[k] ? '◻️ ' : '✅ ') + l, onClick: () => toggle(k) })),
          { label: '🔗 Escolher as ligações uma a uma…', onClick: () => { const s0 = extraBox.closest('details'); if (s0) s0.open = true; const t = extraBox.querySelector('.topo-links'); if (t) t.scrollIntoView({ block: 'start', behavior: 'smooth' }); } },
          diagram ? null : { label: (d.showPeering ? '✅ ' : '◻️ ') + '↔ Peering entre redes como linha', title: 'Sem isso, o peering aparece só como etiqueta na rede (↔ nome)', onClick: () => { if (d.showPeering) delete d.showPeering; else d.showPeering = true; save(); } },
          'hr',
          { label: '👁 Mostrar todas as camadas', disabled: !anyHidden(d), onClick: () => { delete d.hide; save(); } },
          hiddenCount() ? { label: `🙈 Mostrar os ocultados um a um (${hiddenCount()})`, onClick: () => showHidden() } : null
        ]);
      }
      function namePop(ev, id) {
        const it = extraOf(d).items.find((i) => i.id === id); if (!it) return;
        const done = () => { closePop(); extraBox && extraBox.refresh(); redraw(); };
        openPop(ev, itemName(it), [
          h('label', { class: 'topo-pop-f' }, [h('span', {}, 'Nome'), h('input', { class: 'inp inp-sm', value: it.name || '', placeholder: 'ex.: FortiGate 100F', oninput: (e) => { it.name = e.target.value; save(true); }, onkeydown: (e) => { if (e.key === 'Enter') done(); } })]),
          h('label', { class: 'topo-pop-f' }, [h('span', {}, 'Detalhe'), h('input', { class: 'inp inp-sm', value: it.sub || '', placeholder: 'ex.: Matriz · 10.0.0.1', oninput: (e) => { it.sub = e.target.value; save(true); }, onkeydown: (e) => { if (e.key === 'Enter') done(); } })])
        ]);
      }
      /** Vários itens selecionados: o mesmo nome e/ou detalhe para todos (campo vazio = cada um mantém o seu). */
      function bulkPop(ev, ids) {
        const its = extraOf(d).items.filter((i) => ids.includes(i.id)); if (!its.length) return;
        const done = () => { closePop(); extraBox && extraBox.refresh(); redraw(); };
        const f = (label, key, ph) => h('label', { class: 'topo-pop-f' }, [h('span', {}, label), h('input', { class: 'inp inp-sm', placeholder: ph,
          value: its.every((i) => (i[key] || '') === (its[0][key] || '')) ? its[0][key] || '' : '',
          oninput: (e) => { its.forEach((i) => { i[key] = e.target.value; }); save(true); }, onkeydown: (e) => { if (e.key === 'Enter') done(); } })]);
        openPop(ev, `${its.length} itens`, [f('Nome de todos', 'name', '(diferentes: escreva para trocar em todos)'), f('Detalhe de todos', 'sub', 'ex.: Matriz')]);
      }
      const editSel = (ev) => { const its = [...sel].filter(isItem); if (its.length === 1) namePop(ev, its[0]); else if (its.length) bulkPop(ev, its); };
      /** Quadro do zero: oculta redes, hubs e a cloud (voltam por "Mostrar ocultos") e apaga equipamentos, ligações e áreas. Ctrl+Z desfaz. */
      function clearBoard() {
        const keys = Object.keys(positions(d)).filter((k) => !isItem(k));
        hideNodes(keys);
        const ex = ensureEx(); ex.items = []; ex.links = [];
        V().areas = []; V().layout = {};
        if (!isFree()) { d.style = styleOf(d); d.styleByUser = true; }
        sel.clear(); selLink = null; linking = false; closePop(); drawList(); extraBox && extraBox.refresh(); save();
        preview.focus({ preventScroll: true }); // Ctrl+Z em seguida desfaz a limpeza (e não outra coisa do book)
        BT.ui.toast('Quadro limpo: monte do zero com ＋ Equipamento. As redes da cloud só foram ocultadas e voltam com “Reiniciar exibição” ou na próxima sincronização. Ctrl+Z desfaz.', { ms: 8000 });
      }
      /** Desfaz a dobra de uma ligação (volta ao traçado automático). */
      function straighten(bk) { const b = Object.assign({}, V().bends); if (!(bk in b)) return; delete b[bk]; V().bends = b; save(); }
      function duplicate(ids) {
        const ex = ensureEx(), P = positions(d); ensureLayout(); const made = [];
        ids.filter(isItem).forEach((id) => {
          const src = ex.items.find((i) => i.id === id); const c = Object.assign(JSON.parse(JSON.stringify(src)), { id: BT.uid('itm') });
          ex.items.push(c); V().layout[c.id] = freeSpot((P[id] || { x: 0 }).x + 30, (P[id] || { y: 0 }).y + 30); made.push(c.id);
        });
        if (made.length) { sel.clear(); made.forEach((k) => sel.add(k)); extraBox && extraBox.refresh(); save(); }
      }
      /** Menu do botão direito: no vazio (adicionar), num nó (ícone, nome, ligar…), numa área ou numa ligação. */
      function contextMenu(e) {
        const t = e.target;
        const lk = t.closest('[data-link]'), node = t.closest('[data-node]'), area = t.closest('[data-area]');
        const at = toSvg(e), X = e.clientX, Y = e.clientY;
        closePop(); linking = false;
        const bendEl = t.closest('[data-bend]'), bkey = bendEl && bendEl.getAttribute('data-bend'), bent = bkey && (V().bends || {})[bkey];
        if (bendEl && !lk) {
          return BT.ui.contextMenu(X, Y, [{ head: 'Ligação automática' },
            { label: '✏️ Tipo, nome, linha, cor e fluxo…', onClick: () => autoPop(e, bkey) },
            ...flowMenu(lookFor(d, bkey), (a) => setAuto(bkey, { arrow: a })),
            { label: '🚫 Tirar do desenho', onClick: () => dropAuto(bkey) },
            { label: bent ? '↺ Endireitar ligação' : 'Arraste a linha para mover', onClick: () => bent && straighten(bkey), disabled: !bent },
            Object.keys(V().bends || {}).length ? { label: '↺ Endireitar todas as ligações', onClick: () => { V().bends = {}; save(); } } : null]);
        }
        if (lk) {
          const id = lk.getAttribute('data-link'), l = extraOf(d).links.find((x) => x.id === id); if (!l) return;
          selLink = id; sel.clear(); redraw(); drawTools();
          return BT.ui.contextMenu(X, Y, [{ head: 'Ligação' },
            bent ? { label: '↺ Endireitar ligação', onClick: () => straighten(bkey) } : null,
            { label: '✏️ Tipo, nome, linha, cor e fluxo…', onClick: () => linkPop(e, id) },
            ...flowMenu(l, (a) => { if (a) l.arrow = a; else delete l.arrow; extraBox && extraBox.refresh(); save(); }),
            { label: '🚫 Tirar do desenho (sem excluir)', onClick: () => { showLink(d, l, false); selLink = null; extraBox && extraBox.refresh(); save(); BT.ui.toast('Ligação fora do desenho. Volta pela lista “Ligações”.', { action: undo, ms: 6000 }); } },
            'hr', { label: '🗑️ Excluir ligação', onClick: () => removeSel() }]);
        }
        if (node || area) {
          const key = node ? node.getAttribute('data-node') : 'area:' + area.getAttribute('data-area');
          if (!sel.has(key)) { sel.clear(); sel.add(key); }
          selLink = null; redraw(); drawTools();
          const ids = [...sel], nodes = ids.filter((k) => !k.startsWith('area:'));
          if (ids.length > 1) {
            return BT.ui.contextMenu(X, Y, [{ head: `${ids.length} selecionados` },
              nodes.some(isItem) ? { label: '✏️ Nome e detalhe de todos…', onClick: () => bulkPop(e, nodes.filter(isItem)) } : null,
              nodes.length ? { label: '🎨 Ícone e cor de todos…', onClick: () => swapIcon(nodes) } : null,
              { label: '▭ Criar área em volta', onClick: () => addArea() },
              nodes.some(isItem) ? { label: '⧉ Duplicar itens', onClick: () => duplicate(nodes) } : null,
              'hr',
              nodes.length ? { label: '🙈 Ocultar do desenho', onClick: () => hideSel(nodes) } : null,
              { label: '🗑️ Remover (itens e áreas; redes, hubs e cloud só ocultam)', onClick: () => removeSel() }]);
          }
          if (area) {
            const aid = key.slice(5);
            return BT.ui.contextMenu(X, Y, [{ head: nameOf(key) },
              { label: '✏️ Título e cor…', onClick: () => areaPop(e, aid) },
              { label: '☑ Selecionar o que está dentro', onClick: () => { const ms = moveSet([key]); sel.clear(); ms.nodes.forEach(([k]) => sel.add(k)); redraw(); drawTools(); } },
              { label: '＋ Equipamento dentro da área…', onClick: () => pickAndAdd(at) },
              'hr', { label: '🗑️ Excluir área (os itens ficam)', onClick: () => removeSel() }]);
          }
          const item = isItem(key), net = isNet(key), swapped = !item && (nodeIconsOf(d)[key] || nodeColorOf(d, key));
          return BT.ui.contextMenu(X, Y, [{ head: cut(nameOf(key), 34) },
            { label: '🎨 Ícone e cor…', onClick: () => swapIcon([key]) },
            swapped ? { label: '↩ Voltar ao ícone e à cor originais', onClick: () => { ['nodeIcons', 'nodeColors'].forEach((k) => { const n = Object.assign({}, d[k]); delete n[key]; if (Object.keys(n).length) d[k] = n; else delete d[k]; }); save(); } } : null,
            item ? { label: '✏️ Nome e detalhe…', onClick: () => namePop(e, key) } : null,
            { label: '🔗 Ligar a…', onClick: () => { linking = true; drawTools(); redraw(); } },
            item ? { label: '⧉ Duplicar', onClick: () => duplicate([key]) } : null,
            { label: '▭ Criar área em volta', onClick: () => addArea() },
            'hr',
            { label: net ? '🙈 Ocultar esta rede' : key === 'root' ? '🙈 Ocultar a cloud (as linhas dela somem)' : '🙈 Ocultar do desenho', onClick: () => hideSel([key]) },
            item ? { label: '🗑️ Remover (apaga o item e as ligações)', onClick: () => removeSel() } : null
          ]);
        }
        // no vazio: adicionar no ponto do clique
        sel.clear(); selLink = null; redraw(); drawTools();
        const quick = recent.filter((v) => (String(v).startsWith('icon:') ? extraOf(d).icons.some((i) => 'icon:' + i.id === v) : EQ[v]));
        BT.ui.contextMenu(X, Y, [{ head: 'Adicionar aqui' },
          { label: '＋ Equipamento (todos os ícones)…', onClick: () => pickAndAdd(at) },
          ...quick.map((v) => ({ label: '＋ ' + (String(v).startsWith('icon:') ? '🖼️ ' + (extraOf(d).icons.find((i) => 'icon:' + i.id === v) || {}).name : EQ[v][0]), onClick: () => addItem(v, at) })),
          { label: '▭ Área aqui', onClick: () => { const a = addArea(); a.x = snap(at.x - 60); a.y = snap(at.y - 20); save(); } },
          'hr',
          { label: '☑ Selecionar tudo', onClick: () => { Object.keys(positions(d)).forEach((k) => sel.add(k)); redraw(); drawTools(); } },
          { label: '👁 Camadas…', onClick: () => layersMenu(tools.querySelector('.topo-layers') || preview) },
          hiddenCount() ? { label: `👁 Mostrar ocultos (${hiddenCount()})`, onClick: () => showHidden() } : null,
          offCount(d) ? { label: '👀 Reiniciar exibição (mostrar tudo)', onClick: () => resetView() } : null,
          { label: '↺ Reorganizar', onClick: () => { if (isFree()) { d.layout = {}; freeze(d); } else V().layout = {}; V().bends = {}; sel.clear(); save(); } },
          diagram ? null : { label: '🧹 Limpar quadro (montar do zero)', onClick: () => clearBoard() }
        ]);
      }
      const tools = h('div', { class: 'topo-tools topo-tb', role: 'toolbar', 'aria-label': 'Ferramentas do desenho' });
      function drawTools() {
        tools.innerHTML = '';
        const T = (ic, lb, title, on, attrs = {}) => h('button', Object.assign({ type: 'button', class: 'ttb-btn', title, 'aria-label': lb, onclick: on }, attrs), [h('span', { class: 'ttb-ic', 'aria-hidden': 'true' }, ic), h('span', { class: 'ttb-lb' }, lb)]);
        const G = (cap, kids) => h('div', { class: 'ttb-grp', role: 'group', 'aria-label': cap }, [h('div', { class: 'ttb-btns' }, kids.filter(Boolean)), h('div', { class: 'ttb-cap' }, cap)]);
        const nHidden = LAYERS.filter(([k]) => hideOf(d)[k]).length;
        const one = sel.size === 1 ? [...sel][0] : null;
        const reorg = () => { if (isFree()) { d.layout = {}; freeze(d); } else V().layout = {}; V().bends = {}; sel.clear(); save(); };
        tools.append(
          G('Inserir', [
            T('＋', 'Equipamento', 'Escolher um ícone por categoria (rede, Fortinet, Microsoft, OCI, AWS, Azure, GCP, backup…). Também pelo botão direito no desenho', () => pickAndAdd()),
            T('▭', 'Área', 'Cria uma área (ex.: Matriz, DMZ). Com itens selecionados, a área já nasce em volta deles', () => addArea())]),
          G('Editar', [
            T(linking ? '✖' : '🔗', linking ? 'Cancelar' : 'Ligar a…', 'Também dá para puxar a ligação pelas bolinhas do item selecionado', () => { linking = !linking; drawTools(); redraw(); }, { disabled: !(one && !one.startsWith('area:')), class: 'ttb-btn' + (linking ? ' on' : '') }),
            T('✏️', 'Editar', 'Nome e detalhe do item; com vários selecionados (Ctrl+clique), de todos de uma vez', (ev) => editSel(ev), { disabled: ![...sel].some(isItem) }),
            T('🗑️', 'Remover', 'Remove equipamentos, ligações e áreas; esconde redes (Delete)', () => { removeSel(); preview.focus({ preventScroll: true }); }, { disabled: !sel.size && !selLink }),
            diagram ? null : T('🧹', 'Limpar', 'Limpar o quadro para montar do zero: oculta as redes da cloud e apaga equipamentos, ligações e áreas (Ctrl+Z desfaz)', () => clearBoard())]),
          G('Histórico', [
            T('↶', 'Desfazer', 'Desfazer (Ctrl+Z)', undo, { disabled: !undoS.length }),
            T('↷', 'Refazer', 'Refazer (Ctrl+Shift+Z / Ctrl+Y)', redo, { disabled: !redoS.length })]),
          G('Zoom', [
            T('−', 'Menos', 'Diminuir zoom (Ctrl + roda do mouse)', () => setZoom(zoom / 1.25)),
            T('🔍', Math.round(zoom * 100) + '%', 'Voltar para 100%', () => setZoom(1), { class: 'ttb-btn ttb-zoom' }),
            T('+', 'Mais', 'Aumentar zoom (Ctrl + roda do mouse)', () => setZoom(zoom * 1.25))]),
          G('Exibir', [
            T('👁', nHidden ? `Camadas (${nHidden})` : 'Camadas', 'Esconder ou mostrar tipos de itens: ligações, equipamentos, áreas, rótulos, legendas…', (ev) => layersMenu(ev.currentTarget), { class: 'ttb-btn topo-layers' + (nHidden ? ' on' : '') }),
            T('↺', 'Reorganizar', isFree() ? 'Volta todos para a posição automática (dá para desfazer)' : 'Volta ao desenho automático do estilo (as áreas continuam; dá para desfazer)', reorg),
            T('👀', offCount(d) ? `Reiniciar exibição (${offCount(d)})` : 'Reiniciar exibição', 'Mostra de novo tudo o que está fora do desenho: redes, hubs, saídas, camadas e caminhos. As posições e o que você acrescentou continuam (dá para desfazer)', resetView, { class: 'ttb-btn topo-reset' + (offCount(d) ? ' on' : '') })]),
          h('div', { class: 'ttb-status' }, [h('span', { class: 'ttb-dot' + (linking ? ' on' : sel.size ? ' sel' : '') }),
            h('span', { class: 'topo-hint' }, linking ? `Clique no destino da ligação de “${cut(nameOf(one || ''), 24)}”.`
              : sel.size > 1 ? `${sel.size} selecionados · arraste para mover todos · Editar ou Remover vale para todos`
                : one ? `${cut(nameOf(one), 26)} · puxe as bolinhas para ligar · duplo clique ${one.startsWith('area:') ? 'edita' : 'seleciona os conectados'}`
                  : hiddenCount() ? `${hiddenCount()} ${hiddenCount() === 1 ? 'item oculto' : 'itens ocultos'} (redes, hubs e saídas) · “Reiniciar exibição” mostra tudo`
                  : 'Arraste para mover · arraste no vazio ou Ctrl+clique para selecionar vários · botão direito para mais opções')]));
      }
      const newLink = (a, b) => { const l = { id: BT.uid('lnk'), a, b, type: lastType, label: '', arrow: 'to' }; ensureEx().links.push(l); return l; };
      preview.addEventListener('pointerdown', (e) => {
        if (e.button) return;
        if (!svgEl()) return;
        preview.focus({ preventScroll: true });
        const t = e.target;
        // a bolinha vale mesmo com uma ligação passando por cima dela (as ligações são desenhadas por último)
        const under = document.elementsFromPoint(e.clientX, e.clientY).find((x) => x.hasAttribute('data-handle'));
        const handle = t.closest('[data-handle]') || under, resize = t.closest('[data-resize]'), lk = t.closest('[data-link]'), node = t.closest('[data-node]'), area = t.closest('[data-area]');
        const add = e.shiftKey || e.ctrlKey || e.metaKey;
        closePop();
        // 1) puxar uma ligação pela alça do item
        if (handle) {
          e.preventDefault();
          const from = handle.getAttribute('data-handle');
          const ln = document.createElementNS('http://www.w3.org/2000/svg', 'line');
          Object.entries({ x1: handle.getAttribute('cx'), y1: handle.getAttribute('cy'), x2: handle.getAttribute('cx'), y2: handle.getAttribute('cy'), stroke: '#5E3FE1', 'stroke-width': 2, 'stroke-dasharray': '6 4', 'pointer-events': 'none' }).forEach(([k, v]) => ln.setAttribute(k, v));
          // a alça está dentro do grupo do nó (deslocado): a linha vai no mesmo grupo, em coordenadas do grupo
          const g = handle.parentNode; g.appendChild(ln);
          preview.setPointerCapture(e.pointerId);
          const local = (ev) => { const pt = toSvg(ev); const tr = (g.transform && g.transform.baseVal.consolidate()) ? g.transform.baseVal.consolidate().matrix : { e: 0, f: 0 }; return { x: pt.x - tr.e, y: pt.y - tr.f }; };
          const mv = (ev) => { const q = local(ev); ln.setAttribute('x2', q.x); ln.setAttribute('y2', q.y); };
          const upH = (ev) => {
            preview.removeEventListener('pointermove', mv); preview.removeEventListener('pointerup', upH); preview.removeEventListener('pointercancel', upH);
            ln.remove();
            const hitEl = document.elementFromPoint(ev.clientX, ev.clientY); const to = hitEl && hitEl.closest && hitEl.closest('[data-node]');
            const id2 = to && to.getAttribute('data-node');
            if (id2 && id2 !== from) { const l = newLink(from, id2); selLink = l.id; sel.clear(); extraBox && extraBox.refresh(); save(); linkPop(ev, l.id); }
          };
          preview.addEventListener('pointermove', mv); preview.addEventListener('pointerup', upH); preview.addEventListener('pointercancel', upH);
          return;
        }
        // 2) redimensionar uma área pelo canto
        if (resize) {
          e.preventDefault();
          const a = areaById(resize.getAttribute('data-resize')); if (!a) return;
          const p0 = toSvg(e), w0 = a.w, h0 = a.h; dragVB = svgEl().getAttribute('viewBox').split(' ').map(Number);
          preview.setPointerCapture(e.pointerId);
          const mv = (ev) => { const p = toSvg(ev); a.w = Math.max(120, snap(w0 + p.x - p0.x)); a.h = Math.max(80, snap(h0 + p.y - p0.y)); if (!raf) raf = requestAnimationFrame(() => { raf = 0; redraw(); }); };
          const upR = () => { preview.removeEventListener('pointermove', mv); preview.removeEventListener('pointerup', upR); preview.removeEventListener('pointercancel', upR); dragVB = null; save(); };
          preview.addEventListener('pointermove', mv); preview.addEventListener('pointerup', upR); preview.addEventListener('pointercancel', upR);
          return;
        }
        // 3) ligação: arrastar move o meio dela (dobra, como no draw.io); duplo clique endireita; clique numa ligação
        //    manual (sem arrastar) abre tipo e rótulo
        const bendEl = t.closest('[data-bend]');
        if (bendEl && !linking) {
          e.preventDefault();
          const bk = bendEl.getAttribute('data-bend'), mid = String(bendEl.getAttribute('data-mid') || '0,0').split(',').map(Number);
          const now = Date.now(), dbl = 'bend:' + bk === lastDown.key && now - lastDown.t < 450; lastDown = { key: 'bend:' + bk, t: dbl ? 0 : now };
          if (dbl) { straighten(bk); return; }
          const M = bendEl.getScreenCTM().inverse(); const loc = (ev) => new DOMPoint(ev.clientX, ev.clientY).matrixTransform(M);
          const p0 = loc(e), b0 = Object.assign({}, (V().bends || {})[bk]); let movedB = false;
          dragVB = svgEl().getAttribute('viewBox').split(' ').map(Number);
          preview.setPointerCapture(e.pointerId);
          const mvB = (ev) => {
            const p = loc(ev); if (!movedB && Math.hypot(p.x - p0.x, p.y - p0.y) < 4) return; movedB = true;
            // o meio da ligação vai para onde o ponteiro está (partindo da dobra atual, se já tinha)
            const dx = isFinite(b0.dx) ? b0.dx + p.x - p0.x : p.x - mid[0], dy = isFinite(b0.dy) ? b0.dy + p.y - p0.y : p.y - mid[1];
            V().bends = Object.assign({}, V().bends, { [bk]: { dx: Math.round(dx / 5) * 5, dy: Math.round(dy / 5) * 5 } });
            if (!raf) raf = requestAnimationFrame(() => { raf = 0; redraw(); });
          };
          const upB = (ev) => {
            preview.removeEventListener('pointermove', mvB); preview.removeEventListener('pointerup', upB); preview.removeEventListener('pointercancel', upB);
            dragVB = null;
            if (movedB) { if (!isFree() && !d.styleByUser) { d.style = styleOf(d); d.styleByUser = true; } save(); return; }
            if (lk) { selLink = lk.getAttribute('data-link'); sel.clear(); redraw(); drawTools(); linkPop(ev, selLink); }
            else if (!add) { sel.clear(); selLink = null; redraw(); drawTools(); autoPop(ev, bk); } // clique (sem arrastar) numa linha automática: linha, cor e seta
          };
          preview.addEventListener('pointermove', mvB); preview.addEventListener('pointerup', upB); preview.addEventListener('pointercancel', upB);
          return;
        }
        // clique numa ligação manual: edição de tipo e rótulo
        if (lk) { e.preventDefault(); selLink = lk.getAttribute('data-link'); sel.clear(); linking = false; redraw(); drawTools(); linkPop(e, selLink); return; }
        // 4) nó ou área: seleção e arraste (do grupo inteiro)
        const key = node ? node.getAttribute('data-node') : area ? 'area:' + area.getAttribute('data-area') : null;
        if (key) {
          e.preventDefault();
          // duplo clique (o 1º clique redesenha o SVG, então o "dblclick" do navegador se perde): detecta aqui.
          // Num equipamento, rede, hub ou saída seleciona também o que está ligado nele (para mover o grupo); na área, abre a edição.
          const now = Date.now(), dbl = key === lastDown.key && now - lastDown.t < 450; lastDown = { key, t: dbl ? 0 : now };
          if (dbl && !add && !linking) {
            if (node) { const ks = connected(d, key); sel.clear(); selLink = null; sel.add(key); ks.forEach((k) => sel.add(k)); redraw(); drawTools(); if (!ks.length) BT.ui.toast(`Nada ligado a ${cut(nameOf(key), 30)} no desenho.`); }
            else areaPop(e, key.slice(5));
            return;
          }
          if (linking && node && sel.size === 1 && !sel.has(key)) {
            const from = [...sel][0]; const l = newLink(from, key); linking = false; selLink = l.id; sel.clear(); extraBox && extraBox.refresh(); save(); linkPop(e, l.id);
            return;
          }
          selLink = null;
          if (add) { if (sel.has(key)) sel.delete(key); else sel.add(key); redraw(); drawTools(); return; }
          if (!sel.has(key)) { sel.clear(); sel.add(key); }
          ensureLayout();
          const ms = moveSet([...sel]); const start = toSvg(e); let moved = false;
          dragVB = svgEl().getAttribute('viewBox').split(' ').map(Number);
          preview.setPointerCapture(e.pointerId);
          const mv = (ev) => {
            const p = toSvg(ev); const dx = p.x - start.x, dy = p.y - start.y;
            if (!moved && Math.abs(dx) < 3 && Math.abs(dy) < 3) return;
            moved = true; applyMove(ms, snap(dx), snap(dy));
            if (!raf) raf = requestAnimationFrame(() => { raf = 0; redraw(); });
          };
          const up = (ev) => {
            preview.removeEventListener('pointermove', mv); preview.removeEventListener('pointerup', up); preview.removeEventListener('pointercancel', up);
            dragVB = null;
            if (moved) save(); else { if (sel.size > 1 && !linking) { sel.clear(); sel.add(key); } redraw(); drawTools(); if (!node && area) areaPop(ev, key.slice(5)); } // clique sem arrastar num de vários: fica só ele (como no draw.io)
          };
          preview.addEventListener('pointermove', mv); preview.addEventListener('pointerup', up); preview.addEventListener('pointercancel', up);
          redraw(); drawTools();
          return;
        }
        // 5) no vazio: laço de seleção (arraste) ou limpar a seleção (clique)
        e.preventDefault();
        if (!add) sel.clear();
        selLink = null; linking = false;
        const s0 = toSvg(e);
        const band = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
        Object.entries({ x: s0.x, y: s0.y, width: 0, height: 0, fill: 'rgba(94,63,225,.08)', stroke: '#5E3FE1', 'stroke-dasharray': '4 3', 'pointer-events': 'none' }).forEach(([k, v]) => band.setAttribute(k, v));
        svgEl().appendChild(band);
        preview.setPointerCapture(e.pointerId);
        const rect = (p) => ({ x: Math.min(s0.x, p.x), y: Math.min(s0.y, p.y), w: Math.abs(p.x - s0.x), h: Math.abs(p.y - s0.y) });
        let last = null;
        const mv = (ev) => { const r = (last = rect(toSvg(ev))); band.setAttribute('x', r.x); band.setAttribute('y', r.y); band.setAttribute('width', r.w); band.setAttribute('height', r.h); };
        const upB = () => {
          preview.removeEventListener('pointermove', mv); preview.removeEventListener('pointerup', upB); preview.removeEventListener('pointercancel', upB);
          band.remove();
          if (last && (last.w > 4 || last.h > 4)) {
            Object.entries(positions(d)).forEach(([k, p]) => { if (p.x < last.x + last.w && p.x + p.w > last.x && p.y < last.y + last.h && p.y + p.h > last.y) sel.add(k); });
            (V().areas || []).forEach((a) => { if (a.x >= last.x && a.y >= last.y && a.x + a.w <= last.x + last.w && a.y + a.h <= last.y + last.h) sel.add('area:' + a.id); });
          }
          redraw(); drawTools();
        };
        preview.addEventListener('pointermove', mv); preview.addEventListener('pointerup', upB); preview.addEventListener('pointercancel', upB);
      });
      preview.addEventListener('contextmenu', (e) => { if (!svgEl()) return; e.preventDefault(); contextMenu(e); });
      preview.addEventListener('wheel', (e) => { if (!(e.ctrlKey || e.metaKey)) return; e.preventDefault(); setZoom(zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1)); }, { passive: false });
      const onKey = (e) => {
        if (/^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) || e.target.isContentEditable) return; // Ctrl+Z dentro de um campo é do campo
        const mod = e.ctrlKey || e.metaKey;
        // sem nada para desfazer no desenho, a tecla segue para o desfazer do editor inteiro (js/core/history.js)
        if (mod && e.key.toLowerCase() === 'z') { if (e.shiftKey ? !redoS.length : !undoS.length) return; e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
        if (mod && e.key.toLowerCase() === 'y') { if (!redoS.length) return; e.preventDefault(); redo(); return; }
        if (e.currentTarget !== preview) return;
        if (mod && e.key.toLowerCase() === 'a') { e.preventDefault(); sel.clear(); Object.keys(positions(d)).forEach((k) => sel.add(k)); redraw(); drawTools(); return; }
        const step = e.shiftKey ? 50 : SNAP; const k = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
        if (k && sel.size) { e.preventDefault(); ensureLayout(); applyMove(moveSet([...sel]), k[0], k[1]); save(); }
        else if (e.key === 'Delete' || e.key === 'Backspace') { if (sel.size || selLink) { e.preventDefault(); removeSel(); } }
        else if (e.key === 'Escape') { linking = false; sel.clear(); selLink = null; closePop(); redraw(); drawTools(); }
      };
      preview.addEventListener('keydown', onKey);
      pop.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closePop(); selLink = null; redraw(); preview.focus(); } });
      const nets = (d.model && d.model.networks) || [];
      d.hidden = d.hidden || [];
      // redes da sincronização: lista com busca, "Todas / Nenhuma" e contagem (as escondidas ficam em d.hidden)
      const drawList = () => {
        if (!nets.length) { list.replaceChildren(); return; }
        const hid = new Set(d.hidden);
        list.replaceChildren(BT.blocks.topoPicker.checklist({
          title: '🌐 Redes no desenho',
          items: nets.map((n) => ({ id: n.id, label: n.name, sub: [n.cidr, n.region, (n.gateways || []).length ? (n.gateways || []).length + ' gateway(s)' : ''].filter(Boolean).join(' · '), on: !hid.has(n.id) })),
          onToggle: (id, on) => { d.hidden = on ? d.hidden.filter((x) => x !== id) : [...new Set([...d.hidden, id])]; extraBox && extraBox.refresh(); save(); },
          // "Todas" traz também os hubs e as saídas ocultados (senão as redes voltavam sem as ligações)
          onAll: (on) => { const ids = d.hidden; d.hidden = on ? [] : nets.map((n) => n.id); if (on) { delete d.hiddenNodes; relayout(d, ids); } extraBox && extraBox.refresh(); save(); }
        }));
      };
      drawList();
      // detalhado (padrão): árvore com ícones · compacto: cartões com etiquetas, subnets só se pedir
      const subOn = () => d.showSubnets === true && !!d.styleByUser;
      // a lista de subnets só existe no compacto: no detalhado a opção some (não faria nada)
      const subLbl = BT.ui.opt.check(subOn(), '🔀 Mostrar subnets', (on) => { d.style = styleOf(d); d.styleByUser = true; d.showSubnets = on; save(); });
      // Detalhado das clouds: com ou sem a zona da cloud (caminho de cada rede: NAT, internet, VPN); cada um guarda as suas posições
      const zoneable = () => d.provider !== 'vmware' && !((BT.data.providers || {})[d.provider] || {}).onprem;
      const zoneLbl = BT.ui.opt.check(d.zone !== false, '☁️ Zona da cloud (caminhos NAT, internet, VPN)', (on) => { if (on) delete d.zone; else d.zone = false; d.style = styleOf(d); d.styleByUser = true; sel.clear(); closePop(); showSub(); save(); });
      // zona da cloud: esconder tipos de caminho (testes, só internos: hub, peering…) e escolher quais linhas desenhar
      const PDESC = { internet: 'Saída direta (Internet Gateway / IP público)', nat: 'Saída pela NAT Gateway', vpn: 'Rotas para o on-premises (VPN / FastConnect / Direct Connect)', hub: 'Passam por DRG / Transit Gateway / vWAN', peering: 'Ligadas a outra rede por peering', firewall: 'Tráfego inspecionado pelo firewall', service: 'Service Gateway e endpoints dos serviços da cloud', none: 'Sem rota de saída' };
      const pathChecks = Object.entries(PATH).map(([k, [t, fg, bg]]) => { const el = BT.ui.opt.check(!pathOffOf(d).has(k), h('span', { class: 'tp-chip-tx' }, [h('span', { class: 'tp-dot', style: { background: fg, boxShadow: `0 0 0 3px ${bg}55` } }), h('b', {}, k === 'none' ? 'Isolada' : t), h('small', {}, PDESC[k] || '')]), (on) => {
        const o = pathOffOf(d); if (on) o.delete(k); else o.add(k);
        if (o.size) d.pathOff = [...o]; else delete d.pathOff; save();
      }); el.classList.add('tp-chip'); el.title = (k === 'none' ? 'Isolada' : t) + ': ' + (PDESC[k] || ''); return el; });
      const card = (ic, title, desc, body, extra) => h('div', { class: 'tp-card' + (extra ? ' ' + extra : '') }, [h('div', { class: 'tp-card-hd' }, [h('span', { class: 'tp-card-ic', 'aria-hidden': 'true' }, ic), h('div', {}, [h('b', {}, title), h('small', {}, desc)])]), h('div', { class: 'tp-card-bd' }, body)]);
      const allPaths = (on) => { if (on) delete d.pathOff; else d.pathOff = Object.keys(PATH); pathChecks.forEach((c) => { c.input.checked = on; }); save(); };
      const pathRow = card('🧭', 'Caminhos da subnet', 'Quais tipos de saída aparecem: desmarcar esconde as etiquetas, as linhas e a saída daquele tipo', [h('div', { class: 'tp-chips' }, pathChecks),
        h('div', { class: 'tp-card-ft' }, [h('button', { type: 'button', class: 'btn btn-ghost btn-xs', onclick: () => allPaths(true) }, 'Todos'), h('button', { type: 'button', class: 'btn btn-ghost btn-xs', onclick: () => allPaths(false) }, 'Nenhum')])], 'wide');
      const LDESC = { all: ['〰️', 'Cada rede liga a todas as saídas: o mais completo, e o mais carregado'], hubs: ['🔀', 'Linhas só até hubs, firewall e VPN; internet, NAT e serviços ficam nas etiquetas (recomendado)'], none: ['🏷️', 'Sem linhas: o caminho de cada rede aparece só nas etiquetas'] };
      const lineOpts = BT.ui.opt.radios(LINES.map(([k, t]) => [k, h('span', { class: 'tp-opt-tx' }, [h('span', { class: 'tp-opt-ic', 'aria-hidden': 'true' }, LDESC[k][0]), h('span', {}, [h('b', {}, t), h('small', {}, LDESC[k][1])])])]), linesOf(d), (k) => { if (k === 'hubs') delete d.pathLines; else d.pathLines = k; save(); });
      lineOpts.forEach((el) => el.classList.add('tp-opt'));
      const gwSwitch = BT.ui.opt.toggle(d.showGateways !== false, h('span', { class: 'tp-opt-tx' }, [h('span', {}, [h('b', {}, 'Gateways'), h('small', {}, 'Internet, NAT, Service Gateway, DRG/TGW e VPN de cada rede')])]), (on) => { d.showGateways = on; save(); }); gwSwitch.classList.add('tp-switch');
      // depois de desfazer ou de reiniciar a exibição, as opções acompanham o desenho
      syncChecks = () => { const o = pathOffOf(d); Object.keys(PATH).forEach((k, i) => { pathChecks[i].input.checked = !o.has(k); }); gwSwitch.querySelector('input').checked = d.showGateways !== false; };
      const linesRow = card('📈', 'Linhas das redes até as saídas', 'Quanto do caminho vira linha no desenho', h('div', { class: 'tp-opts' }, lineOpts));
      // marcado (padrão): resumido · desmarcado: tudo como antes (todas as linhas, cada túnel com o seu rótulo)
      const sumLbl = BT.ui.opt.check(!fullOf(d), '📋 Resumir linhas (túneis repetidos com +N)', (on) => { if (on) delete d.zoneView; else d.zoneView = 'full'; showSub(); save(); });
      const showSub = () => {
        const st = styleOf(d), zoneOk = (st === 'tree' || st === 'free') && zoneable(), z = zoneOk && d.zone !== false, fr = z && st === 'free';
        zoneLbl.style.display = zoneOk ? '' : 'none'; zoneLbl.input.checked = d.zone !== false;
        pathRow.style.display = z || st === 'compact' ? '' : 'none';
        sumLbl.style.display = fr ? '' : 'none'; sumLbl.input.checked = !fullOf(d);
        sumNote.style.display = fr && !fullOf(d) ? '' : 'none'; linesRow.style.display = fr && !fullOf(d) ? '' : 'none';
        detNote.style.display = z && st === 'tree' ? '' : 'none'; cmpNote.style.display = st === 'compact' ? '' : 'none';
        subLbl.style.display = 'none';
      };
      // só Detalhado e Compacto (os dois já se editam arrastando); "Livre" só aparece no bloco que já estava nele, até trocar
      // Livre (padrão): tudo, com curvas e arrastar · Detalhado: linhas retas e só os caminhos principais · Compacto: cartões por tipo
      const STYLES = [['free', '✋ Livre'], ['tree', '🗺️ Detalhado'], ['compact', '▦ Compacto']];
      const radios = BT.ui.opt.radios(STYLES, styleOf(d), (k) => { d.style = k; d.styleByUser = true; let redone = false; if (k !== 'free') { const v = viewOf(d, k); redone = !!(Object.keys(v.layout || {}).length || Object.keys(v.bends || {}).length); v.layout = {}; v.bends = {}; } if (k === 'free' && (!d.layout || !Object.keys(d.layout).length)) freeze(d); sel.clear(); selLink = null; linking = false; closePop(); showSub(); save(); if (redone) BT.ui.toast('Desenho reorganizado: as posições que você tinha mudado neste estilo voltaram ao automático.', { action: undo, ms: 7000 }); });
      // com "Resumir linhas" marcada: em que ela se baseia e que é uma simplificação (menos precisa)
      const sumNote = h('div', { class: 'muted topo-sum-note' }, [h('b', {}, 'Como o resumo funciona: '),
        'túneis do mesmo tipo entre o mesmo hub (DRG/TGW) e o on-premises viram uma linha só, com o nome do 1º e "+N"; ',
        'as linhas até Internet, NAT e Service Gateway saem do desenho (o caminho continua nas etiquetas de cada subnet); ',
        'as redes ficam agrupadas pelo hub. ', h('b', {}, 'É uma simplificação, menos precisa: '),
        'nomes de túneis e algumas ligações não aparecem. Para ver tudo, desmarque.']);
      const detNote = h('div', { class: 'muted topo-sum-note' }, [h('b', {}, 'Detalhado: '), 'linhas retas e só os caminhos principais (internet, NAT, VPN, hubs e firewall); serviços da cloud e peering ficam de fora. Para ver tudo, use o Livre.']);
      const cmpNote = h('div', { class: 'muted topo-sum-note' }, [h('b', {}, 'Compacto: '), 'um cartão por tipo de caminho (Internet, NAT, VPN, cada hub, firewall, serviços, peering, isoladas) com as redes de cada um; no vCenter/Oracle VM, um cartão por switch com as VLANs.']);
      const styleRow = BT.ui.opt.group('Estilo do desenho', radios, [h('div', { class: 'src-grid' }, [zoneLbl, sumLbl]), sumNote, detNote, cmpNote]); // as duas opções da zona lado a lado
      styleRadio = { sync: () => { const at = STYLES.map((x) => x[0]).indexOf(styleOf(d)); radios.forEach((r, j) => { const i = r.input || r.querySelector('input'); if (i) i.checked = j === at; }); showSub(); } };
      showSub();
      drawTools();
      redraw();
      // de qual cloud vem o desenho + "🔄 Atualizar pela sincronização" (só Redes dessa cloud; preenche este bloco)
      const clouds = Object.values((BT.data && BT.data.providers) || {}).filter((p) => !p.tool && !p.saas && p.key !== 'generic');
      const provSel = h('select', { class: 'inp inp-sm', 'aria-label': 'Cloud do desenho', onchange: (e) => { d.provider = e.target.value; ctx.save(); } },
        [h('option', { value: '' }, '— qualquer cloud —'), ...clouds.map((p) => h('option', { value: p.key, selected: d.provider === p.key }, p.label))]);
      const syncRow = BT.ui.opt.group('Cloud do desenho', [provSel,
        h('button', { class: 'btn btn-ghost btn-xs', title: 'Busca só as Redes dessa cloud e atualiza este desenho (mostra tudo de novo; na revisão dá para manter o que você ocultou)', onclick: () => BT.importer.cloud.sync({ providers: d.provider ? [d.provider] : [], kinds: ['network'] }) }, '🔄 Atualizar pela sincronização')]);
      const root = h('div', {}, diagram ? [
        BT.blocks.titleInput(block, ctx),
        h('div', { class: 'muted', style: { margin: '0 0 8px', fontSize: '12px' } }, 'Desenho livre (backup, VMs, aplicações…): adicione pelo “＋ Equipamento…”, arraste, ligue puxando as bolinhas e agrupe em áreas. Vem igual quando o book é copiado para o mês seguinte.'),
        tools, wrap,
        BT.ui.opt.section('Itens, ligações e ícones', [(extraBox = extraEditor(d, (typing) => { closePop(); save(typing); }))])
      ] : [
        BT.blocks.titleInput(block, ctx),
        syncRow,
        nets.length ? null : h('div', { class: 'muted', style: { margin: '6px 0' } }, 'Preenchido ao sincronizar "🌐 Redes" desta cloud (Sincronizar dados).'),
        styleRow,
        tools, wrap,
        h('div', { class: 'tp-panel' }, [h('div', { class: 'tp-panel-hd' }, [h('b', {}, '🎛️ Opções do desenho'), h('small', {}, 'valem no book, na apresentação e no Word')]),
          h('div', { class: 'tp-cards' }, [
            card('🚪', 'Mostrar no desenho', 'Peças extras junto de cada rede', [subLbl, gwSwitch], 'tp-gw'),
            linesRow, pathRow])]),
        nets.length ? list : null,
        BT.ui.opt.section('Itens e ligações', [(extraBox = extraEditor(d, (typing) => { closePop(); save(typing); }))])
      ]);
      // Ctrl+Z / Ctrl+Y em qualquer lugar do bloco (fora dos campos de texto)
      root.addEventListener('keydown', (e) => { if (e.target !== preview) onKey(e); });
      return root;
    },
    render: (b, ctx) => BT.blocks.titleHtml(b, ctx) + `<div class="bchart btopo">${svg(b.data, 680)}</div>`,
    word: (b, ctx) => BT.blocks.titleHtml(b, ctx) + `<p style="margin:4pt 0 8pt"><img src="${BT.charts.dataUri(svg(b.data, 640))}" width="620"></p>`
  };
  BT.blocks.register('topology', TOPO);
  // Topologia livre: o mesmo editor de arrastar, sem redes da cloud (desenho de backup, de VMs, de aplicações…)
  BT.blocks.register('diagram', Object.assign({}, TOPO, {
    label: 'Topologia livre (backup, VMs…)', icon: '🧩', order: 48,
    desc: 'Desenho de arrastar sem depender da sincronização: VMs, hosts, servidor e repositório de backup, fita, bucket, áreas e ligações',
    create: () => ({ title: 'Topologia de backup', kind: 'diagram', style: 'free', styleByUser: true, extra: { items: [], links: [], icons: [] }, areas: [], layout: {} }),
    isEmpty: (b) => !extraOf(b.data).items.length && !areasOf(b.data).length,
    editor(block, ctx) { block.data.kind = 'diagram'; return TOPO.editor(block, ctx); }
  }));
  BT.blocks.topologySvg = svg;
  // para a janela de ícones (topology-picker.js), testes e depuração no console: BT.blocks.topo.EQ, .LAYERS…
  BT.blocks.topo = { connected, ensureExtra, EQ, LINK, DASHES, flipArrow, LAYERS, autoLinks, autoLink, keepLook, showLink, setType, origIcon, accentOf, nodeColorOf, hiddenNodesOf, showAll, offCount, iconSvg, asItem, valueOf, hideOf, nodeIconsOf, svg, positions };
})(window.BT);
