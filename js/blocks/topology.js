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
  const emptySvg = (width) => `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="60" viewBox="0 0 ${W} 60"><text x="${W / 2}" y="34" font-size="12" text-anchor="middle" fill="#9098b8" font-family="${FONT}">Sem redes para desenhar — sincronize "🌐 Redes" desta cloud</text></svg>`;

  // ── Estilo compacto: cartões pequenos com a conectividade em etiquetas; linhas só entre hub e externos ──
  const SHORT = { 'Internet GW': 'IGW', 'NAT GW': 'NAT', 'Service GW': 'SGW', 'VPN GW': 'VGW', 'VPN / ExpressRoute GW': 'VPN GW', 'Azure Firewall': 'Firewall', 'Cloud NAT': 'NAT', 'Cloud VPN': 'VPN', 'Route Server': 'Route Server', 'Bastion': 'Bastion' };
  const TAG = { internet: ['#eef0f6', '#4b5170'], hub: ['#f0ecff', '#5E3FE1'], peering: ['#e6f7f2', '#00845f'], vpn: ['#fdf0f4', '#c23b6c'], dedicated: ['#fff6e0', '#8a6408'], gw: ['#f4f5fa', '#6b7194'] };
  function compact(d, pos) {
    const m = d.model || {};
    const hidden = new Set(d.hidden || []);
    const all = (m.networks || []).filter((n) => !hidden.has(n.id));
    const nets = all.slice().sort((a, b) => String(a.region).localeCompare(String(b.region)) || String(a.name).localeCompare(String(b.name))).slice(0, 60);
    const ids = new Set(nets.map((n) => n.id));
    const name = Object.fromEntries((m.networks || []).map((n) => [n.id, n.name]));
    const hubById = Object.fromEntries((m.hubs || []).map((x) => [x.id, x]));
    if (!nets.length) return null;
    const accent = COLOR[d.provider] || '#5E3FE1';
    const CW = 4, gap = 14;
    const cols = Math.min(CW, nets.length);
    const cw = (W - 2 * PAD - (cols - 1) * gap) / cols;
    const parts = [];
    let y = PAD;

    // hubs: quantas redes cada um tem anexadas e as ligações com o on-premises
    const attachedTo = {}; const hubOnprem = {};
    (m.links || []).forEach((l) => {
      const [x, o] = hubById[l.a] ? [l.a, l.b] : hubById[l.b] ? [l.b, l.a] : [null, null];
      if (!x) return;
      if (ids.has(o)) (attachedTo[x] = attachedTo[x] || []).push(o);
      if (o === 'onprem') (hubOnprem[x] = hubOnprem[x] || []).push(l);
    });
    const hubs = (m.hubs || []).filter((x) => (attachedTo[x.id] || []).length);
    if (hubs.length) {
      // hubs (DRG, Transit Gateway) em grade, do mesmo tamanho dos cartões das redes: nome, redes anexadas e
      // a ligação com o on-premises em etiquetas (VPN ×n, FastConnect…) — sem linhas cruzando o desenho
      const hcols = Math.min(cols, hubs.length) || 1;
      const hw = (W - 2 * PAD - (hcols - 1) * gap) / hcols, hh = 58;
      for (let i = 0; i < hubs.length; i += hcols) {
        hubs.slice(i, i + hcols).forEach((hb, j) => {
          const x = PAD + j * (hw + gap);
          pos[hb.id] = { x, y, w: hw, h: hh };
          const n = attachedTo[hb.id].length;
          const ls = hubOnprem[hb.id] || [];
          const tags = [...new Set(ls.map((l) => l.type))].map((tp) => {
            const k = ls.filter((l) => l.type === tp).length;
            const base = tp === 'vpn' ? 'VPN' : String(ls.find((l) => l.type === tp).label || 'Link dedicado').split(' · ')[0];
            return [tp === 'dedicated' ? 'dedicated' : 'vpn', base + (k > 1 ? ` ×${k}` : '')];
          });
          let s = `<rect x="${x}" y="${y}" width="${hw}" height="${hh}" rx="8" fill="#f8f6ff" stroke="#cfc6f7"/><rect x="${x}" y="${y}" width="4" height="${hh}" rx="2" fill="#5E3FE1"/>
            <text x="${x + 12}" y="${y + 16}" font-size="11.5" font-weight="700" fill="#1f2547"><tspan fill="#5E3FE1" font-size="9" letter-spacing=".05em">${esc(String(hb.type).toUpperCase())}</tspan>  ${esc(cut(hb.name, Math.floor((hw - 50) / 6.6)))}</text>
            <text x="${x + 12}" y="${y + 31}" font-size="9.5" fill="#6b7194">${n} rede${n !== 1 ? 's' : ''} anexada${n !== 1 ? 's' : ''}${tags.length ? ' · on-premises:' : ''}</text>`;
          let tx = 12;
          tags.forEach(([k, t]) => { const [bg, fg] = TAG[k]; const w = 12 + t.length * 5.4; if (tx + w > hw - 8) return; s += `<rect x="${x + tx}" y="${y + 38}" width="${w}" height="15" rx="7.5" fill="${bg}"/><text x="${x + tx + w / 2}" y="${y + 48.8}" font-size="9" font-weight="600" text-anchor="middle" fill="${fg}">${esc(t)}</text>`; tx += w + 4; });
          parts.push(s);
        });
        y += hh + gap;
      }
      y += 6;
    }

    // cartões das redes: nome, CIDR · subnets, e etiquetas de conectividade
    const tagsOf = (n) => {
      const t = [];
      const ls = (m.links || []).filter((l) => l.a === n.id || l.b === n.id);
      const other = (l) => (l.a === n.id ? l.b : l.a);
      if (ls.some((l) => l.type === 'internet')) t.push(['internet', 'Internet']);
      // com vários hubs, a etiqueta diz qual (ex.: "DRG · D_GW_PROD")
      ls.filter((l) => hubById[other(l)]).forEach((l) => { const hb = hubById[other(l)]; const tp = hb.type === 'Transit Gateway' ? 'TGW' : hb.type; t.push(['hub', (m.hubs || []).length > 1 ? `${tp} · ${cut(hb.name, 16)}` : tp]); });
      ls.filter((l) => l.type === 'peering' && name[other(l)]).forEach((l) => t.push(['peering', '↔ ' + cut(name[other(l)], 16)]));
      ls.filter((l) => other(l) === 'onprem').forEach((l) => t.push([l.type === 'dedicated' ? 'dedicated' : 'vpn', String(l.label || 'VPN').split(' · ')[0]]));
      const gw = [...new Set((n.gateways || []).map((g) => SHORT[g.type] || g.type).filter((g) => g !== 'IGW' && g !== 'LPG' && g !== 'VGW'))];
      if (d.showGateways !== false) gw.forEach((g) => t.push(['gw', g]));
      const seen = new Set(); return t.filter(([k, s]) => (seen.has(k + s) ? false : seen.add(k + s)));
    };
    const layout = (n) => { const rows = [[]]; let x = 10; tagsOf(n).forEach(([k, s]) => { const w = 12 + s.length * 5.4; if (x + w > cw - 8 && rows[rows.length - 1].length) { rows.push([]); x = 10; } rows[rows.length - 1].push({ k, s, x, w }); x += w + 4; }); return rows[0].length ? rows : []; };
    // books sincronizados antes do estilo compacto (sem "style") saem sem a lista de subnets
    const showSub = d.showSubnets === true && d.styleByUser; // lista de subnets no compacto: só se o usuário ligou
    const subH = (n) => (showSub ? Math.min((n.subnets || []).length, 6) * 14 + ((n.subnets || []).length > 6 ? 14 : 0) + ((n.subnets || []).length ? 4 : 0) : 0);
    for (let i = 0; i < nets.length; i += cols) {
      const row = nets.slice(i, i + cols);
      const rh = Math.max(...row.map((n) => 40 + subH(n) + layout(n).length * 18 + 6));
      row.forEach((n, j) => {
        const x = PAD + j * (cw + gap);
        pos[n.id] = { x, y, w: cw, h: rh };
        const subs = n.subnets || []; const pub = subs.filter((s) => s.public === true).length;
        const line2 = [n.cidr, subs.length ? `${subs.length} subnet${subs.length !== 1 ? 's' : ''}${pub ? ` (${pub} púb.)` : ''}` : ''].filter(Boolean).join(' · ');
        let s = `<rect x="${x}" y="${y}" width="${cw}" height="${rh}" rx="8" fill="#fff" stroke="#d8dbe8"/><rect x="${x}" y="${y}" width="4" height="${rh}" rx="2" fill="${accent}"/>
          <text x="${x + 12}" y="${y + 17}" font-size="11.5" font-weight="700" fill="#1f2547">${esc(cut(n.name, Math.floor(cw / 6.8)))}</text>
          <text x="${x + 12}" y="${y + 32}" font-size="9.5" fill="#6b7194">${esc(cut(line2, Math.floor(cw / 5.2)))}</text>`;
        let yy = y + 40;
        if (showSub && subs.length) {
          subs.slice(0, 6).forEach((sb) => { s += `<circle cx="${x + 15}" cy="${yy + 4}" r="2.8" fill="${sb.public === true ? '#00a383' : '#8D92A7'}"/><text x="${x + 22}" y="${yy + 8}" font-size="9" fill="#3d4466">${esc(cut(sb.name, Math.floor((cw - 100) / 4.8)))}</text><text x="${x + cw - 8}" y="${yy + 8}" font-size="9" text-anchor="end" fill="#6b7194" font-family="Consolas, monospace">${esc(sb.cidr || '')}</text>`; yy += 14; });
          if (subs.length > 6) { s += `<text x="${x + 22}" y="${yy + 8}" font-size="9" fill="#9098b8">+ ${subs.length - 6}</text>`; yy += 14; }
          yy += 4;
        }
        layout(n).forEach((r) => { r.forEach(({ k, s: t, x: tx, w }) => { const [bg, fg] = TAG[k]; s += `<rect x="${x + tx}" y="${yy}" width="${w}" height="15" rx="7.5" fill="${bg}"/><text x="${x + tx + w / 2}" y="${yy + 10.8}" font-size="9" font-weight="600" text-anchor="middle" fill="${fg}">${esc(t)}</text>`; }); yy += 18; });
        parts.push(s);
      });
      y += rh + gap;
    }
    // legenda das etiquetas e redes fora do desenho
    let lx = PAD; const ly = y + 6;
    const leg = [['internet', 'Internet'], ['hub', 'Anexada ao hub'], ['peering', 'Peering'], ['vpn', 'VPN'], ['dedicated', 'Link dedicado'], ['gw', 'Gateway']].map(([k, t]) => { const [bg, fg] = TAG[k]; const w = 14 + t.length * 5.6; const o = `<rect x="${lx}" y="${ly - 9}" width="${w}" height="14" rx="7" fill="${bg}"/><text x="${lx + w / 2}" y="${ly + 1}" font-size="9" text-anchor="middle" fill="${fg}">${t}</text>`; lx += w + 8; return o; }).join('');
    const more = all.length - nets.length;
    const H = ly + 14;
    pos.root = { x: W / 2 - 40, y: PAD, w: 80, h: 0 }; // sem raiz no compacto: ligações com a "cloud" chegam ao topo
    return { W, H, body: parts.join(''), legY: ly - 6, legend: `${leg}${more > 0 ? `<text x="${W - PAD}" y="${ly + 1}" font-size="9.5" text-anchor="end" fill="#9098b8">+ ${more} rede(s) fora do desenho</text>` : ''}` };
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

  function tree(d, pos, frag = { edges: [] }) {
    const m = d.model || {};
    const hidden = new Set(d.hidden || []);
    const nets = (m.networks || []).filter((n) => !hidden.has(n.id)).slice(0, 80);
    if (!nets.length) return null;
    const ids = new Set(nets.map((n) => n.id));
    const hubById = Object.fromEntries((m.hubs || []).map((x) => [x.id, x]));
    const name = Object.fromEntries((m.networks || []).map((n) => [n.id, n.name]));
    const accent = COLOR[d.provider] || '#5E3FE1';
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
    const isVM = d.provider === 'vmware' || d.provider === 'ovm';
    pos.root = { x: rootX, y: rootY - 4, w: rootW, h: 86 };
    frag.root = (isVM ? ICON.server(rootX + 14, rootY, rootW - 28, '#3d4466') : ICON.cloud(rootX + 6, rootY - 4, rootW - 12, accent))
      + `<text x="${Wt / 2}" y="${rootY + 62}" font-size="13" font-weight="700" text-anchor="middle" fill="#1f2547">${esc(PROV_NAME[d.provider] || 'Rede')}${d.account ? ' · ' + esc(d.account) : ''}</text>`
      + (dcs.length ? `<text x="${Wt / 2}" y="${rootY + 77}" font-size="10" text-anchor="middle" fill="#6b7194">${esc(dcs.join(' · '))}</text>` : '');
    out.push(frag.root);
    const line = (pts, color = '#9aa3c7') => lines.push(`<path d="M${pts.map((p) => p.map((v) => Math.round(v * 10) / 10).join(',')).join(' L')}" fill="none" stroke="${color}" stroke-width="1.8" stroke-linejoin="round"/>`);
    const card = (n, nx, ry) => {
      pos[n.id] = { x: nx, y: ry, w: CW, h: CH };
      const subs = n.subnets || []; const pub = subs.filter((s) => s.public === true).length;
      const l2 = [n.cidr, subs.length ? `${subs.length} subnet${subs.length !== 1 ? 's' : ''}${pub ? ` (${pub} púb.)` : ''}` : ''].filter(Boolean).join(' · ');
      let c = `<rect x="${nx}" y="${ry}" width="${CW}" height="${CH}" rx="9" fill="#fff" stroke="#cfd5e6"/><rect x="${nx}" y="${ry}" width="${CW}" height="4" rx="2" fill="${accent}"/>`
        + ICON[roleOf(n)](nx + 10, ry + 13, 20, accent)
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
          out.push(ICON.switch(cx - HUBW / 2, hubTop, HUBW - 16, SW));
          pos[gr.hub.id] = { x: cx - HUBW / 2, y: hubTop, w: HUBW, h: (onprem[gr.hub.id] || []).length ? 92 : 76 };
          frag.edges.push(['root', gr.hub.id]); gr.kids.forEach((n) => frag.edges.push([gr.hub.id, n.id]));
          out.push(`<text x="${cx}" y="${hubTop + 58}" font-size="10" font-weight="700" text-anchor="middle" fill="${SW}" letter-spacing=".05em">${esc(String(gr.hub.type).toUpperCase())}</text><text x="${cx}" y="${hubTop + 72}" font-size="12" font-weight="600" text-anchor="middle" fill="#1f2547">${esc(cut(gr.hub.name, 26))}</text>`);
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
  //                  links: [{ id, a, b, type: 'vpn'|'mpls'|'dedicated'|'internet'|'lan', label }],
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
    pc: ['💻 Estação', '#5a6280', (x, y, s, c) => ICON.desktop(x + 2, y + 2, s - 4, c).replace(/stroke-width="1.6"/g, 'stroke-width="2.4"')]
  };
  const LINK = {
    auto: ['Ligação', '#9aa3c7', '', 1.8], // árvore da topologia (cloud → hub → rede) no modo livre
    peering: ['↔ Peering', '#00a383', '5 3', 1.8],
    vpn: ['🔒 VPN', '#c23b6c', '6 4', 2],
    mpls: ['🛰️ MPLS', '#8a6408', '', 2.6],
    dedicated: ['⚡ Link dedicado', '#00845f', '', 2.6],
    internet: ['🌐 Internet', '#4b5170', '2 4', 2],
    lan: ['🔗 LAN / cabo', '#7d86ab', '', 1.8]
  };
  const IW = 132, IH = 88, IS = 40, ARC = 30; // ARC: quanto o arco entre dois itens da mesma linha desce // tamanho fixo de cada item (o ícone sempre em 40×40)
  const ICON_SRC = /^data:image\/(png|jpe?g|gif|webp|svg\+xml)[;,][^"'<>\s]*$/i; // só imagens guardadas no book
  const extraOf = (d) => {
    const e = d.extra || {};
    return { items: Array.isArray(e.items) ? e.items : [], links: Array.isArray(e.links) ? e.links : [], icons: Array.isArray(e.icons) ? e.icons : [] };
  };
  /** Desenha o ícone de um item no quadrado (x, y, IS). Ícone próprio: <image> encaixado sem distorcer. */
  function itemIcon(it, icons, x, y) {
    if (it.kind === 'custom') {
      const ic = icons.find((i) => i.id === it.icon); const src = ic && String(ic.src || '');
      if (src && ICON_SRC.test(src)) return `<image x="${x}" y="${y}" width="${IS}" height="${IS}" href="${esc(src)}" xlink:href="${esc(src)}" preserveAspectRatio="xMidYMid meet"/>`;
      return `<rect x="${x}" y="${y}" width="${IS}" height="${IS}" rx="6" fill="#eceef6"/><text x="${x + IS / 2}" y="${y + IS / 2 + 4}" font-size="11" text-anchor="middle" fill="#9098b8">?</text>`;
    }
    const e = EQ[it.kind] || EQ.server;
    return e[2](x, y, IS, e[1]);
  }
  const PER = 6; // itens por linha
  const rowW = (n) => Math.min(n, PER) * (IW + 18) - 18 + 2 * PAD;
  const itemName = (it) => it.name || (EQ[it.kind] ? EQ[it.kind][0].replace(/^\S+\s/, '') : 'Item');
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
  function linksSvg(links, pos, free) {
    const ok = links.filter((l) => pos[l.a] && pos[l.b] && l.a !== l.b);
    if (!ok.length) return { body: '', used: [] };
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
    let lines = '', labels = '', arcs = 0;
    plan.forEach(({ l, mode, p, q, sp, sq }) => {
      const [, c, dash, sw] = LINK[l.type] || LINK.lan;
      const P = pos[p], Q = pos[q];
      let d, mx, my;
      if (mode === 'v') {
        const x1 = along(p, 'b', sp), y1 = P.y + P.h, x2 = along(q, 't', sq), y2 = Q.y, k = Math.max(24, (y2 - y1) / 2);
        d = `M${x1},${y1} C${x1},${y1 + k} ${x2},${y2 - k} ${x2},${y2}`; mx = (x1 + x2) / 2; my = (y1 + y2) / 2;
      } else if (mode === 'h') {
        const x1 = P.x + P.w, y1 = along(p, 'r', sp), x2 = Q.x, y2 = along(q, 'l', sq), k = Math.max(24, (x2 - x1) / 2);
        d = `M${x1},${y1} C${x1 + k},${y1} ${x2 - k},${y2} ${x2},${y2}`; mx = (x1 + x2) / 2; my = (y1 + y2) / 2;
      } else {
        const x1 = along(p, 'b', sp), x2 = along(q, 'b', sq), y1 = P.y + P.h, y2 = Q.y + Q.h, dip = Math.max(y1, y2) + ARC + 16 * (arcs++ % 3);
        d = `M${x1},${y1} C${x1},${dip} ${x2},${dip} ${x2},${y2}`; mx = (x1 + x2) / 2; my = (y1 + 6 * dip + y2) / 8;
      }
      d = d.replace(/-?\d+(\.\d+)?/g, (v) => r(Number(v)));
      lines += `<path d="${d}" fill="none" stroke="#fff" stroke-width="${sw + 4}" stroke-linecap="round" opacity=".9"/><path d="${d}" fill="none" stroke="${c}" stroke-width="${sw}"${dash ? ` stroke-dasharray="${dash}"` : ''} stroke-linecap="round"/>`;
      const t = l.type === 'auto' ? '' : String(l.label || (LINK[l.type] || LINK.lan)[0].replace(/^\S+\s/, ''));
      if (t) {
        const w = 12 + cut(t, 26).length * 5.4;
        // rótulo em cima de outro: tenta um pouco acima/abaixo
        for (const off of [0, -18, 18, -36, 36]) { const y = my + off; if (!placed.some((b) => Math.abs(b.x - mx) < (b.w + w) / 2 + 4 && Math.abs(b.y - y) < 17)) { my = y; break; } }
        placed.push({ x: mx, y: my, w });
        labels += `<rect x="${r(mx - w / 2)}" y="${r(my - 8)}" width="${r(w)}" height="16" rx="8" fill="#fff" stroke="${c}"/><text x="${r(mx)}" y="${r(my + 3.6)}" font-size="9" font-weight="600" text-anchor="middle" fill="${c}">${esc(cut(t, 26))}</text>`;
      }
    });
    return { body: lines + labels, used: [...new Set(ok.filter((l) => LINK[l.type] || l.type !== 'auto').map((l) => (LINK[l.type] ? l.type : 'lan')))] };
  }
  const linkLegend = (used, y) => {
    let lx = PAD, leg = '';
    used.forEach((k) => { const [t, c, dash, sw] = LINK[k]; const name = t.replace(/^\S+\s/, ''); leg += `<line x1="${lx}" x2="${lx + 22}" y1="${y}" y2="${y}" stroke="${c}" stroke-width="${sw}"${dash ? ` stroke-dasharray="${dash}"` : ''}/><text x="${lx + 28}" y="${y + 3.5}" font-size="10" fill="#6b7194">${esc(name)}</text>`; lx += 44 + name.length * 5.6; });
    return leg;
  };

  /** Posições automáticas de tudo (topologia em árvore + faixas de itens), usadas pelo modo livre como ponto de partida. */
  function autoLayout(d) {
    const ex = extraOf(d), pos = {}, frag = { edges: [] };
    const base = tree(d, pos, frag);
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
  function free(d, width, opt = {}) {
    const { ex, pos, frag, base } = autoLayout(d);
    const nodes = Object.keys(pos);
    if (!nodes.length) return emptySvg(width);
    const lay = d.layout || {};
    const P = {};
    nodes.forEach((id) => { const a = pos[id], L = lay[id]; P[id] = L && isFinite(L.x) && isFinite(L.y) ? { x: Number(L.x), y: Number(L.y), w: a.w, h: a.h } : { x: a.x, y: a.y, w: a.w, h: a.h }; });
    let body = '';
    nodes.forEach((id) => {
      const a = pos[id], dx = P[id].x - a.x + (a.dx || 0), dy = P[id].y - a.y + (a.dy || 0);
      const inner = frag[id] || '';
      const sel = opt.selected === id ? `<rect x="${a.x - (a.dx || 0) - 5}" y="${a.y - (a.dy || 0) - 5}" width="${a.w + 10}" height="${a.h + 10}" rx="12" fill="none" stroke="#5E3FE1" stroke-width="2" stroke-dasharray="5 4"/>` : '';
      // área de toque transparente do tamanho do nó (o arraste pega em qualquer ponto, não só no desenho)
      const hit = opt.editor ? `<rect x="${a.x - (a.dx || 0)}" y="${a.y - (a.dy || 0)}" width="${a.w}" height="${a.h}" fill="transparent"/>` : '';
      body += `<g${opt.editor ? ` data-node="${esc(id)}" style="cursor:move"` : ''} transform="translate(${Math.round(dx * 10) / 10},${Math.round(dy * 10) / 10})">${hit}${inner}${sel}</g>`;
    });
    const auto = frag.edges.map(([a, b, t]) => ({ a, b, type: t === 'peering' ? 'peering' : 'auto' }));
    const Lb = linksSvg(auto, P, true), Lm = linksSvg(ex.links, P, true);
    // a cloud tem o nome mais largo que o ícone: entra na área do desenho
    const boxes = nodes.map((id) => (id === 'root' ? { x: P[id].x - 70, y: P[id].y, w: P[id].w + 140, h: P[id].h } : P[id]));
    const x0 = Math.min(...boxes.map((b) => b.x)) - PAD, y0 = Math.min(...boxes.map((b) => b.y)) - PAD;
    const x1 = Math.max(...boxes.map((b) => b.x + b.w)) + PAD, y1 = Math.max(...boxes.map((b) => b.y + b.h)) + PAD + (Lm.used.length ? 34 : 0);
    let vb = opt.viewBox || [x0, y0, Math.max(640, x1 - x0), y1 - y0];
    vb = vb.map((v) => Math.round(v));
    const leg = Lm.used.length ? linkLegend(Lm.used, vb[1] + vb[3] - 14).replace(/x(\d?)="(\d+(\.\d+)?)"/g, (m0, k, v) => `x${k}="${Number(v) + vb[0]}"`) : '';
    return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${Math.round(vb[3] * width / vb[2])}" viewBox="${vb.join(' ')}" font-family="${FONT}">${Lb.body}${body}${Lm.body}${leg}</svg>`;
  }

  /** Posição atual de cada nó no modo livre (a gravada pelo arraste ou a automática). */
  function positions(d) {
    const { pos } = autoLayout(d); const lay = d.layout || {}; const out = {};
    Object.keys(pos).forEach((id) => { const L = lay[id]; out[id] = L && isFinite(L.x) && isFinite(L.y) ? { x: Number(L.x), y: Number(L.y), w: pos[id].w, h: pos[id].h } : { x: pos[id].x, y: pos[id].y, w: pos[id].w, h: pos[id].h }; });
    return out;
  }
  /** Congela as posições atuais (ao entrar no modo livre e depois de "Reorganizar"). */
  const freeze = (d) => { const P = positions(d); d.layout = Object.fromEntries(Object.entries(P).map(([k, v]) => [k, { x: Math.round(v.x), y: Math.round(v.y) }])); };

  /** Desenho final: itens de cima → topologia sincronizada → itens de baixo → legendas; as ligações por cima de tudo. */
  function compose(d, width) {
    const ex = extraOf(d);
    const pos = {};
    const base = styleOf(d) === 'compact' ? compact(d, pos) : tree(d, pos);
    if (!base && !ex.items.length) return emptySvg(width);
    const ids = new Set(ex.items.map((i) => i.id));
    const top = base ? ex.items.filter((i) => i.place !== 'bottom') : ex.items, bot = base ? ex.items.filter((i) => i.place === 'bottom') : [];
    const Wt = Math.max(base ? base.W : 640, rowW(top.length), rowW(bot.length));
    // ligações entre itens da mesma faixa descem em arco: reserva espaço abaixo de cada linha
    const sameBand = (set) => ex.links.some((l) => set.some((i) => i.id === l.a) && set.some((i) => i.id === l.b));
    const gapT = sameBand(top) ? 22 + ARC + 40 : 22, gapB = sameBand(bot) ? 22 + ARC + 40 : 22;
    const T = itemsRow(top, ex.icons, Wt, PAD, pos, gapT);
    let y = T.h ? PAD + T.h + (gapT > 22 ? gapT : 26) : 0;
    let baseBody = '', legend = '';
    if (base) {
      const dx = (Wt - base.W) / 2, dy = y;
      Object.keys(pos).forEach((k) => { if (!ids.has(k)) pos[k] = { x: pos[k].x + dx, y: pos[k].y + dy, w: pos[k].w, h: pos[k].h }; });
      baseBody = `<g transform="translate(${dx},${dy})">${base.body}</g>`;
      legend = `<g transform="translate(${dx},${dy})">${base.legend}</g>`;
      y += base.legY;
      const legY = base.legY + dy;
      if (bot.length) { y += 34; }
      const B = itemsRow(bot, ex.icons, Wt, y, pos, gapB);
      baseBody += B.body;
      if (B.h) y += B.h + (gapB > 22 ? gapB : 12);
      legend = `<g transform="translate(0,${y - legY})">${legend}</g>`;
      y += base.H - base.legY;
    } else y += 8;
    const L = linksSvg(ex.links, pos);
    let leg = '';
    if (L.used.length) { leg = linkLegend(L.used, y + 8); y += 22; }
    const H = Math.ceil(y);
    return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${Math.round(H * width / Wt)}" viewBox="0 0 ${Wt} ${H}" font-family="${FONT}">${T.body}${baseBody}${L.body}${legend}${leg}</svg>`;
  }

  /** Editor dos itens e ligações manuais e dos ícones próprios. */
  function extraEditor(d, save) {
    const box = h('div', { class: 'topo-extra' });
    const ensure = () => { d.extra = Object.assign({ items: [], links: [], icons: [] }, d.extra || {}); return d.extra; };
    const inp = (v, ph, on, w) => h('input', { class: 'inp inp-sm', value: v || '', placeholder: ph, style: w ? { width: w } : {}, oninput: (e) => { on(e.target.value); save(); } });
    const sel = (opts, cur, on, label) => h('select', { class: 'inp inp-sm', 'aria-label': label, onchange: (e) => { on(e.target.value); draw(); save(); } }, opts.map(([v, t]) => h('option', { value: v, selected: v === cur }, t)));
    const thumb = (src) => h('img', { src: ICON_SRC.test(src) ? src : '', alt: '', style: { width: '28px', height: '28px', objectFit: 'contain', background: '#fff', borderRadius: '5px', border: '1px solid var(--bd)', flexShrink: 0 } });
    async function addIcon(src, name) {
      if (!/^data:image\/(png|jpe?g|gif|webp|svg\+xml)[;,]/i.test(src)) return BT.ui.toast('Use uma imagem PNG, JPG, GIF, WEBP ou SVG.');
      // ícone pequeno: até 160 px de largura (o desenho usa 40×40; o resto é margem para o PDF ficar nítido)
      if (!/^data:image\/(svg|gif)/i.test(src)) src = await BT.core.utils.compressImage(src, 160);
      if (src.length > 400000) return BT.ui.toast('Ícone grande demais (máx. ~300 KB). Use uma imagem menor.');
      const e = ensure(); const ic = { id: BT.uid('ico'), name: String(name || 'Ícone').replace(/\.[^.]+$/, '').slice(0, 40), src };
      e.icons.push(ic); draw(); save(); return ic;
    }
    async function fromLink(url) {
      url = String(url || '').trim(); if (!url) return;
      try {
        let src;
        if (BT.api && BT.api.fetchImage) src = (await BT.api.fetchImage(url)).src;
        else { // sem servidor: o navegador tenta baixar (só funciona se o site permitir — CORS)
          const r = await fetch(url); if (!r.ok) throw new Error('O site respondeu ' + r.status);
          const blob = await r.blob(); src = await BT.core.utils.readAsDataURL(blob);
        }
        const name = decodeURIComponent(url.split(/[?#]/)[0].split('/').pop() || 'Ícone');
        if (await addIcon(src, name)) BT.ui.toast('Ícone importado e guardado no book.');
      } catch (err) { BT.ui.toast('Não consegui baixar a imagem: ' + (err.message || err) + (BT.api && BT.api.fetchImage ? '' : ' — baixe o arquivo e use "Enviar imagem".')); }
    }
    function draw() {
      const e = ensure(); box.innerHTML = '';
      const kindOpts = [...Object.entries(EQ).map(([k, v]) => [k, v[0]]), ...e.icons.map((i) => ['icon:' + i.id, '🖼️ ' + i.name])];
      // itens
      box.appendChild(h('div', { class: 'src-row-lbl' }, 'Equipamentos e itens'));
      if (!e.items.length) box.appendChild(h('div', { class: 'muted', style: { fontSize: '12px', margin: '0 0 6px' } }, 'Adicione firewalls, roteadores, datacenter, filiais, usuários, SaaS… ou um ícone seu. Todos saem do mesmo tamanho.'));
      e.items.forEach((it, i) => {
        const cur = it.kind === 'custom' ? 'icon:' + it.icon : it.kind;
        const ic = it.kind === 'custom' && e.icons.find((x) => x.id === it.icon);
        box.appendChild(h('div', { class: 'topo-row' }, [
          ic ? thumb(ic.src) : h('span', { class: 'topo-emo' }, (EQ[it.kind] || EQ.server)[0].split(' ')[0]),
          sel(kindOpts, cur, (v) => { if (v.startsWith('icon:')) { it.kind = 'custom'; it.icon = v.slice(5); } else { it.kind = v; delete it.icon; } }, 'Tipo do item'),
          inp(it.name, 'Nome (ex.: FortiGate 100F)', (v) => { it.name = v; }),
          inp(it.sub, 'Detalhe (ex.: Matriz · 10.0.0.1)', (v) => { it.sub = v; }),
          sel([['top', '⬆️ Acima'], ['bottom', '⬇️ Abaixo']], it.place === 'bottom' ? 'bottom' : 'top', (v) => { it.place = v; }, 'Posição'),
          h('button', { class: 'mini-btn', title: 'Remover item (e as ligações dele)', onclick: () => { e.items.splice(i, 1); e.links = e.links.filter((l) => l.a !== it.id && l.b !== it.id); draw(); save(); } }, '✕')
        ]));
      });
      box.appendChild(h('button', { class: 'btn-dashed', onclick: () => { e.items.push({ id: BT.uid('itm'), kind: 'firewall', name: '', sub: '', place: 'top' }); draw(); save(); } }, '＋ Adicionar equipamento'));
      // ligações
      const m = d.model || {}; const hidden = new Set(d.hidden || []);
      const ends = [
        ...e.items.map((it) => [it.id, '🔹 ' + (it.name || (EQ[it.kind] ? EQ[it.kind][0].replace(/^\S+\s/, '') : 'Item'))]),
        ...((m.networks || []).length ? [['root', '☁️ ' + (PROV_NAME[d.provider] || 'Cloud') + ' (raiz)']] : []),
        ...(m.hubs || []).map((x) => [x.id, '🔀 ' + x.type + ' · ' + x.name]),
        ...(m.networks || []).filter((n) => !hidden.has(n.id)).map((n) => [n.id, '🌐 ' + n.name])
      ];
      box.appendChild(h('div', { class: 'src-row-lbl', style: { marginTop: '12px' } }, 'Ligações'));
      if (ends.length < 2) box.appendChild(h('div', { class: 'muted', style: { fontSize: '12px' } }, 'Adicione ao menos um equipamento (ou sincronize as redes) para ligar.'));
      else {
        e.links.forEach((l, i) => box.appendChild(h('div', { class: 'topo-row' }, [
          sel(ends, l.a, (v) => { l.a = v; }, 'De'),
          sel(Object.entries(LINK).filter(([k]) => k !== 'auto').map(([k, v]) => [k, v[0]]), l.type, (v) => { l.type = v; }, 'Tipo da ligação'),
          sel(ends, l.b, (v) => { l.b = v; }, 'Para'),
          inp(l.label, 'Rótulo (ex.: VPN IPsec 200 Mb)', (v) => { l.label = v; }),
          h('button', { class: 'mini-btn', title: 'Remover ligação', onclick: () => { e.links.splice(i, 1); draw(); save(); } }, '✕')
        ])));
        box.appendChild(h('button', { class: 'btn-dashed', onclick: () => { e.links.push({ id: BT.uid('lnk'), a: ends[0][0], b: (ends.find((x) => x[0] === 'root') || ends[1])[0], type: 'vpn', label: '' }); draw(); save(); } }, '＋ Adicionar ligação'));
      }
      // ícones próprios
      box.appendChild(h('div', { class: 'src-row-lbl', style: { marginTop: '12px' } }, 'Meus ícones (guardados no book)'));
      const file = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/gif,image/webp,image/svg+xml', multiple: true, style: { display: 'none' }, onchange: async (ev) => {
        for (const f of ev.target.files) { if (f.size > 2 * 1024 * 1024) { BT.ui.toast(f.name + ': maior que 2 MB.'); continue; } await addIcon(await BT.core.utils.readAsDataURL(f), f.name); }
        ev.target.value = '';
      } });
      const link = h('input', { class: 'inp inp-sm', placeholder: 'https://…/icone.png', style: { flex: 1, minWidth: '180px' }, onkeydown: (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); fromLink(link.value); } } });
      box.appendChild(h('div', { class: 'topo-row' }, [
        file, h('button', { class: 'btn btn-ghost btn-xs', onclick: () => file.click() }, '📁 Enviar imagem'), link,
        h('button', { class: 'btn btn-ghost btn-xs', onclick: () => fromLink(link.value) }, '🔗 Importar do link')
      ]));
      if (e.icons.length) box.appendChild(h('div', { class: 'topo-icons' }, e.icons.map((ic) => h('div', { class: 'topo-ic', title: ic.name }, [
        thumb(ic.src), h('span', {}, ic.name),
        h('button', { class: 'mini-btn', title: 'Apagar ícone (itens que o usam ficam com "?")', onclick: () => { e.icons = e.icons.filter((x) => x !== ic); draw(); save(); } }, '✕')
      ]))));
      box.appendChild(h('div', { class: 'muted', style: { fontSize: '11.5px', marginTop: '4px' } }, 'PNG, JPG, GIF, WEBP ou SVG. A imagem é copiada para dentro do book e desenhada sempre em 40×40, sem distorcer. Itens e ligações continuam quando a topologia é sincronizada de novo.'));
    }
    draw();
    box.refresh = draw;
    return box;
  }

  /** Estilo em uso: o escolhido no editor; sem escolha, o padrão da equipe. Dois estilos: detalhado (árvore) e compacto.
   *  "detailed" e "tree" gravados por versões anteriores são o detalhado de hoje. */
  const styleOf = (d) => { const s = (d.styleByUser && d.style) || (BT.data && BT.data.defaults && BT.data.defaults.blocks().topologyStyle) || d.style; return s === 'compact' || s === 'free' ? s : 'tree'; };
  const svg = (d, width = W, opt) => (styleOf(d) === 'free' ? free(d, width, opt) : compose(d, width));

  const count = (d) => ((d.model && d.model.networks) || []).filter((n) => !(d.hidden || []).includes(n.id)).length;

  BT.blocks.register('topology', {
    label: 'Topologia de rede', icon: '🗺️', desc: 'Desenho das redes da cloud (pela sincronização), com equipamentos, ícones próprios e ligações manuais', order: 47,
    create: () => ({ title: 'Topologia de rede', provider: '', style: 'tree', hidden: [], model: { networks: [], hubs: [], links: [] } }),
    isEmpty: (b) => !count(b.data) && !extraOf(b.data).items.length,
    svg,
    editor(block, ctx) {
      const d = block.data;
      const preview = h('div', { class: 'chart-preview topo-canvas', tabindex: '0', 'aria-label': 'Desenho da topologia' });
      const list = h('div', { class: 'cprow', style: { maxHeight: '160px', overflowY: 'auto' } });
      // ── modo livre: arrastar, selecionar, ligar e remover direto no desenho ──
      let selId = null, linking = false, dragVB = null, raf = 0;
      const isFree = () => styleOf(d) === 'free';
      const redraw = () => {
        preview.classList.toggle('free', isFree()); preview.classList.toggle('linking', linking);
        preview.innerHTML = isFree() ? svg(d, 760, { editor: true, selected: selId, viewBox: dragVB }) : svg(d, 760);
      };
      const save = () => { ctx.save(); redraw(); };
      let extraBox = null;
      const toSvg = (ev) => { const el = preview.querySelector('svg'); const m = el.getScreenCTM(); return new DOMPoint(ev.clientX, ev.clientY).matrixTransform(m.inverse()); };
      const snap = (v) => Math.round(v / SNAP) * SNAP;
      const isItem = (id) => extraOf(d).items.some((i) => i.id === id);
      const isNet = (id) => ((d.model && d.model.networks) || []).some((n) => n.id === id);
      const nameOf = (id) => { if (id === 'root') return PROV_NAME[d.provider] || 'Cloud'; const it = extraOf(d).items.find((i) => i.id === id); if (it) return itemName(it); const m = d.model || {}; const x = (m.networks || []).concat(m.hubs || []).find((n) => n.id === id); return x ? x.name : id; };
      const tools = h('div', { class: 'topo-tools' });
      function drawTools() {
        tools.innerHTML = '';
        tools.style.display = isFree() ? '' : 'none';
        if (!isFree()) return;
        const addSel = h('select', { class: 'inp inp-sm', 'aria-label': 'Adicionar equipamento', onchange: (e) => {
          const v = e.target.value; e.target.value = ''; if (!v) return;
          const ex = (d.extra = Object.assign({ items: [], links: [], icons: [] }, d.extra || {}));
          const it = v.startsWith('icon:') ? { id: BT.uid('itm'), kind: 'custom', icon: v.slice(5), name: '', sub: '' } : { id: BT.uid('itm'), kind: v, name: '', sub: '' };
          ex.items.push(it);
          const vb = (preview.querySelector('svg').getAttribute('viewBox') || '0 0 760 400').split(' ').map(Number);
          d.layout = d.layout || {}; d.layout[it.id] = { x: snap(vb[0] + vb[2] / 2 - IW / 2), y: snap(vb[1] + 20) };
          selId = it.id; extraBox && extraBox.refresh(); drawTools(); save();
        } }, [h('option', { value: '' }, '＋ Equipamento…'), ...Object.entries(EQ).map(([k, v]) => h('option', { value: k }, v[0])), ...extraOf(d).icons.map((i) => h('option', { value: 'icon:' + i.id }, '🖼️ ' + i.name))]);
        tools.append(addSel,
          h('button', { class: 'btn btn-ghost btn-xs' + (linking ? ' on' : ''), disabled: !selId, title: 'Selecione um item e depois clique no destino', onclick: () => { linking = !linking; drawTools(); redraw(); } }, linking ? '✖ Cancelar ligação' : '🔗 Ligar a…'),
          h('button', { class: 'btn btn-ghost btn-xs', disabled: !selId || !(isItem(selId) || isNet(selId)), title: 'Equipamento: remove (com as ligações). Rede: esconde do desenho (volta em “Redes no desenho”). Atalho: Delete', onclick: () => removeSel() }, '🗑️ Remover'),
          h('button', { class: 'btn btn-ghost btn-xs', title: 'Volta todos para a posição automática', onclick: () => { if (!confirm('Reorganizar o desenho? As posições arrastadas serão perdidas.')) return; d.layout = {}; freeze(d); selId = null; drawTools(); save(); } }, '↺ Reorganizar'),
          h('span', { class: 'topo-hint' }, linking ? `Clique no destino da ligação de “${cut(nameOf(selId), 24)}”.` : selId ? `Selecionado: ${cut(nameOf(selId), 28)} · setas movem · Delete remove` : 'Arraste para mover · clique para selecionar'));
      }
      function removeSel() {
        if (selId && isNet(selId)) { d.hidden = [...new Set([...(d.hidden || []), selId])]; selId = null; drawList(); drawTools(); save(); BT.ui.toast('Rede escondida do desenho — volte a mostrar em “Redes no desenho”.'); return; }
        if (!selId || !isItem(selId)) return;
        const ex = d.extra; ex.items = ex.items.filter((i) => i.id !== selId); ex.links = ex.links.filter((l) => l.a !== selId && l.b !== selId);
        if (d.layout) delete d.layout[selId];
        selId = null; linking = false; extraBox && extraBox.refresh(); drawTools(); save();
      }
      preview.addEventListener('pointerdown', (e) => {
        if (!isFree() || e.button) return;
        const g = e.target.closest('[data-node]');
        if (!g) { selId = null; linking = false; drawTools(); redraw(); return; }
        const id = g.getAttribute('data-node');
        e.preventDefault(); preview.focus({ preventScroll: true });
        if (linking && selId && id !== selId) {
          const ex = (d.extra = Object.assign({ items: [], links: [], icons: [] }, d.extra || {}));
          ex.links.push({ id: BT.uid('lnk'), a: selId, b: id, type: 'vpn', label: '' });
          linking = false; selId = id; extraBox && extraBox.refresh(); drawTools(); save();
          BT.ui.toast('Ligação criada (VPN). Troque o tipo e o rótulo em “Ligações”, abaixo.');
          return;
        }
        const P0 = positions(d)[id]; if (!P0) return;
        const start = toSvg(e); let moved = false;
        dragVB = preview.querySelector('svg').getAttribute('viewBox').split(' ').map(Number);
        if (!d.layout || !Object.keys(d.layout).length) freeze(d);
        selId = id;
        preview.setPointerCapture(e.pointerId);
        const move = (ev) => {
          const p = toSvg(ev); const nx = snap(P0.x + p.x - start.x), ny = snap(P0.y + p.y - start.y);
          if (!moved && Math.abs(p.x - start.x) < 3 && Math.abs(p.y - start.y) < 3) return;
          moved = true; d.layout[id] = { x: nx, y: ny };
          if (!raf) raf = requestAnimationFrame(() => { raf = 0; redraw(); });
        };
        const up = () => {
          preview.removeEventListener('pointermove', move); preview.removeEventListener('pointerup', up); preview.removeEventListener('pointercancel', up);
          dragVB = null; drawTools();
          if (moved) save(); else redraw();
        };
        preview.addEventListener('pointermove', move); preview.addEventListener('pointerup', up); preview.addEventListener('pointercancel', up);
        redraw();
      });
      preview.addEventListener('keydown', (e) => {
        if (!isFree() || !selId) return;
        const step = e.shiftKey ? 50 : SNAP; const k = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
        if (k) { e.preventDefault(); if (!d.layout || !Object.keys(d.layout).length) freeze(d); const p = positions(d)[selId]; d.layout[selId] = { x: p.x + k[0], y: p.y + k[1] }; save(); }
        else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); removeSel(); }
        else if (e.key === 'Escape') { linking = false; selId = null; drawTools(); redraw(); }
      });
      const nets = (d.model && d.model.networks) || [];
      d.hidden = d.hidden || [];
      const drawList = () => { list.innerHTML = ''; nets.forEach((n) => list.appendChild(BT.ui.opt.check(!d.hidden.includes(n.id), `${n.name}${n.cidr ? ' (' + n.cidr + ')' : ''}`, (on) => { d.hidden = on ? d.hidden.filter((x) => x !== n.id) : [...d.hidden, n.id]; save(); }))); };
      drawList();
      // detalhado (padrão): árvore com ícones · compacto: cartões com etiquetas, subnets só se pedir
      const subOn = () => d.showSubnets === true && !!d.styleByUser;
      // a lista de subnets só existe no compacto: no detalhado a opção some (não faria nada)
      const subLbl = BT.ui.opt.check(subOn(), '🔀 Mostrar subnets', (on) => { d.style = styleOf(d); d.styleByUser = true; d.showSubnets = on; save(); });
      const showSub = () => { subLbl.style.display = styleOf(d) === 'compact' ? '' : 'none'; subLbl.input.checked = subOn(); };
      const styleRow = BT.ui.opt.group('Estilo do desenho', BT.ui.opt.radios([['tree', '🗺️ Detalhado'], ['compact', '▦ Compacto'], ['free', '✋ Livre (arrastar)']], styleOf(d), (k) => { d.style = k; d.styleByUser = true; if (k === 'free' && (!d.layout || !Object.keys(d.layout).length)) freeze(d); selId = null; linking = false; drawTools(); showSub(); save(); }));
      showSub();
      drawTools();
      redraw();
      // de qual cloud vem o desenho + "🔄 Atualizar pela sincronização" (só Redes dessa cloud; preenche este bloco)
      const clouds = Object.values((BT.data && BT.data.providers) || {}).filter((p) => !p.tool && !p.saas && p.key !== 'generic');
      const provSel = h('select', { class: 'inp inp-sm', 'aria-label': 'Cloud do desenho', onchange: (e) => { d.provider = e.target.value; ctx.save(); } },
        [h('option', { value: '' }, '— qualquer cloud —'), ...clouds.map((p) => h('option', { value: p.key, selected: d.provider === p.key }, p.label))]);
      const syncRow = BT.ui.opt.group('Cloud do desenho', [provSel,
        h('button', { class: 'btn btn-ghost btn-xs', title: 'Busca só as Redes dessa cloud e atualiza este desenho (as redes ocultas e o estilo continuam)', onclick: () => BT.importer.cloud.sync({ providers: d.provider ? [d.provider] : [], kinds: ['network'] }) }, '🔄 Atualizar pela sincronização')]);
      return h('div', {}, [
        BT.blocks.titleInput(block, ctx),
        syncRow,
        nets.length ? null : h('div', { class: 'muted', style: { margin: '6px 0' } }, 'Preenchido ao sincronizar "🌐 Redes" desta cloud (Sincronizar dados).'),
        styleRow,
        tools, preview,
        BT.ui.opt.group('Mostrar no desenho', [subLbl, BT.ui.opt.check(d.showGateways !== false, '🚪 Mostrar gateways', (on) => { d.showGateways = on; save(); })]),
        nets.length ? h('div', { class: 'src-row-lbl' }, 'Redes no desenho') : null, nets.length ? list : null,
        BT.ui.opt.section('Itens e ligações manuais', [(extraBox = extraEditor(d, () => { save(); drawTools(); }))])
      ]);
    },
    render: (b, ctx) => BT.blocks.titleHtml(b, ctx) + `<div class="bchart btopo">${svg(b.data, 680)}</div>`,
    word: (b, ctx) => BT.blocks.titleHtml(b, ctx) + `<p style="margin:4pt 0 8pt"><img src="${BT.charts.dataUri(svg(b.data, 640))}" width="620"></p>`
  });
  BT.blocks.topologySvg = svg;
})(window.BT);
