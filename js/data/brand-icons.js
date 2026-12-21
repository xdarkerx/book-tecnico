/* ═══ Ícones das soluções (catálogo de Conexões e fontes da sincronização) ═══
 * Desenhos próprios no estilo "ícone de app": fundo em gradiente na cor do fabricante, um desenho do que a solução
 * faz e o nome curto embaixo. Não são os logotipos oficiais (marcas registradas dos fabricantes): para usar o logotipo
 * de verdade, um administrador envia a imagem no cartão da conexão (fica em Configurações, para todos).
 *   BT.brandIcons.svg(chave, tamanho) → '<svg …>'   |   BT.brandIcons.has(chave)
 */
(function (BT) {
  const W = '#fff';
  // nuvem genérica (área útil 64×64, desenho entre y 10 e 42)
  const CLOUD = 'M19.5 41h25.5a8.3 8.3 0 0 0 1-16.5 12.4 12.4 0 0 0-23.6-3.4 9.9 9.9 0 0 0-2.9 19.9z';
  const G = {
    cloud: (c = W) => `<path d="${CLOUD}" fill="${c}"/>`,
    cloudRing: () => `<path d="${CLOUD}" fill="none" stroke="url(#bi-gcp-ring)" stroke-width="4.2" stroke-linejoin="round"/>`,
    stack: () => [0, 1, 2].map((i) => `<rect x="${17 + i * 4}" y="${13 + i * 6}" width="22" height="16" rx="3.5" fill="none" stroke="${W}" stroke-width="2.6"/>`).join(''),
    server: () => [0, 1, 2].map((i) => `<rect x="16" y="${11 + i * 10.5}" width="32" height="8" rx="2.5" fill="${W}" opacity="${1 - i * 0.12}"/><circle cx="21.5" cy="${15 + i * 10.5}" r="1.6" fill="#c74634"/><rect x="34" y="${14 + i * 10.5}" width="10" height="2" rx="1" fill="#e9b0a8"/>`).join(''),
    disks: () => `<ellipse cx="32" cy="15" rx="14" ry="4.5" fill="${W}"/><path d="M18 15v22c0 2.5 6.3 4.5 14 4.5s14-2 14-4.5V15" fill="none" stroke="${W}" stroke-width="2.6"/><path d="M18 22.5c0 2.5 6.3 4.5 14 4.5s14-2 14-4.5M18 30c0 2.5 6.3 4.5 14 4.5s14-2 14-4.5" fill="none" stroke="${W}" stroke-width="2.2" opacity=".85"/>`,
    wall: () => { let p = ''; for (let r = 0; r < 4; r++) { const y = 11 + r * 8; const off = r % 2 ? 0 : 6; for (let x = 14 - off; x < 50; x += 12) { const x0 = Math.max(14, x), x1 = Math.min(50, x + 11); if (x1 - x0 > 3) p += `<rect x="${x0}" y="${y}" width="${x1 - x0}" height="6.5" rx="1.2" fill="${W}"/>`; } } return p; },
    shieldWall: () => `<path d="M32 9l15 5.5v10.5c0 9.5-6.4 15.6-15 18.5-8.6-2.9-15-9-15-18.5V14.5z" fill="none" stroke="${W}" stroke-width="2.8" stroke-linejoin="round"/><path d="M24 21h16M24 27h16M28 21v6M36 27v6M24 33h16" stroke="${W}" stroke-width="2.2" stroke-linecap="round"/>`,
    cycle: () => `<path d="M43.5 21.5A13 13 0 1 0 45 32" fill="none" stroke="${W}" stroke-width="3.6" stroke-linecap="round"/><path d="M47 13.5l-1.2 10.2-9.8-3z" fill="${W}"/><path d="M26.5 27l4 8.5 4-8.5" fill="none" stroke="${W}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`,
    vault: () => `<rect x="14" y="10" width="36" height="32" rx="5" fill="none" stroke="${W}" stroke-width="2.8"/><circle cx="32" cy="26" r="8.5" fill="none" stroke="${W}" stroke-width="2.6"/>${[0, 60, 120, 180, 240, 300].map((a) => { const r = (a * Math.PI) / 180; return `<line x1="${32 + 3 * Math.cos(r)}" y1="${26 + 3 * Math.sin(r)}" x2="${32 + 8.5 * Math.cos(r)}" y2="${26 + 8.5 * Math.sin(r)}" stroke="${W}" stroke-width="2"/>`; }).join('')}<circle cx="32" cy="26" r="2.4" fill="${W}"/><rect x="17" y="41" width="5" height="3" rx="1" fill="${W}"/><rect x="42" y="41" width="5" height="3" rx="1" fill="${W}"/>`,
    pulse: () => `<rect x="12" y="11" width="40" height="27" rx="4" fill="none" stroke="${W}" stroke-width="2.6"/><polyline points="16,27 23,27 27,18 32,33 36,22 39,27 48,27" fill="none" stroke="${W}" stroke-width="2.8" stroke-linejoin="round" stroke-linecap="round"/><path d="M26 42h12" stroke="${W}" stroke-width="2.8" stroke-linecap="round"/>`,
    ticket: () => `<path d="M13 15h38v7a4.5 4.5 0 0 0 0 9v7H13v-7a4.5 4.5 0 0 0 0-9z" fill="${W}"/><path d="M38 17v19" stroke="#2c5aa0" stroke-width="1.8" stroke-dasharray="2.6 2.4"/><path d="M19 22h13M19 27h13M19 32h8" stroke="#2c5aa0" stroke-width="2.2" stroke-linecap="round"/>`,
    radar: () => `<circle cx="32" cy="26" r="15" fill="none" stroke="${W}" stroke-width="2.4" opacity=".55"/><circle cx="32" cy="26" r="9.5" fill="none" stroke="${W}" stroke-width="2.4" opacity=".8"/><path d="M32 26L44 15.5A15 15 0 0 1 47 26z" fill="${W}" opacity=".9"/><circle cx="32" cy="26" r="3.2" fill="${W}"/>`,
    shieldCheck: () => `<path d="M32 9l15 5.5v10.5c0 9.5-6.4 15.6-15 18.5-8.6-2.9-15-9-15-18.5V14.5z" fill="${W}"/><path d="M25 26l5 5 9-10" fill="none" stroke="#0f6cbd" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>`,
    tiles: () => [[16, 11], [33, 11], [16, 27], [33, 27]].map(([x, y], i) => `<rect x="${x}" y="${y}" width="15" height="14" rx="3.5" fill="${W}" opacity="${[1, 0.85, 0.85, 0.7][i]}"/>`).join(''),
    mail: () => `<rect x="13" y="13" width="38" height="27" rx="4" fill="#fff" stroke="#dadce0" stroke-width="1.4"/><path d="M13.8 15l18.2 13.5L50.2 15" fill="none" stroke="#ea4335" stroke-width="3.2" stroke-linejoin="round"/><path d="M13.6 17v21" stroke="#4285f4" stroke-width="3.4"/><path d="M50.4 17v21" stroke="#34a853" stroke-width="3.4"/><path d="M16 39.4h32" stroke="#fbbc04" stroke-width="3"/>`
  };
  // chave: [cor de cima, cor de baixo, desenho, nome curto, cor do nome]
  const ICONS = {
    oci: ['#d65a48', '#a8301f', G.cloud(), 'OCI'],
    aws: ['#2f3d50', '#151d27', G.cloud('#ff9900'), 'AWS'],
    azure: ['#1d9bf0', '#0058a8', G.cloud(), 'AZURE'],
    gcp: ['#ffffff', '#eef2fb', G.cloudRing(), 'GCP', '#3c4043'],
    vmware: ['#7d8f9d', '#4b5a66', G.stack(), 'vSphere'],
    ovm: ['#d65a48', '#a8301f', G.server(), 'OVM'],
    snmp: ['#5d7f9f', '#2f4760', G.disks(), 'SNMP'],
    fortigate: ['#f2493d', '#b81d13', G.wall(), 'FortiGate'],
    pfsense: ['#2f5b9a', '#132849', G.shieldWall(), 'pfSense'],
    veeam: ['#1fc455', '#00852a', G.cycle(), 'Veeam'],
    commvault: ['#f7813f', '#cc4d0c', G.vault(), 'Commvault'],
    zabbix: ['#e52b2b', '#9a0000', G.pulse(), 'Zabbix'],
    glpi: ['#4a83d6', '#1f4a8c', G.ticket(), 'GLPI'],
    wazuh: ['#4fa6ff', '#1a64c7', G.radar(), 'Wazuh'],
    defender: ['#2f86db', '#0b4a8f', G.shieldCheck(), 'Defender'],
    m365: ['#f26b2e', '#c43e0c', G.tiles(), 'M365'],
    gws: ['#ffffff', '#f1f3f4', G.mail(), 'Workspace', '#3c4043']
  };
  const defs = (k, c1, c2) => `<defs><linearGradient id="bi-${k}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient>`
    + (k === 'gcp' ? '<linearGradient id="bi-gcp-ring" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#4285f4"/><stop offset=".38" stop-color="#4285f4"/><stop offset=".38" stop-color="#ea4335"/><stop offset=".62" stop-color="#ea4335"/><stop offset=".62" stop-color="#fbbc04"/><stop offset=".8" stop-color="#fbbc04"/><stop offset=".8" stop-color="#34a853"/></linearGradient>' : '')
    + '</defs>';
  /** SVG do ícone (64×64 desenhado, mostrado no tamanho s). Chave desconhecida: ''. */
  function svg(k, s = 44) {
    const it = ICONS[k]; if (!it) return '';
    const [c1, c2, art, name, tc] = it;
    const light = c1 === '#ffffff';
    const fs = name.length > 7 ? 8.6 : name.length > 5 ? 9.6 : 10.5;
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 64 64" role="img" aria-label="${name}">${defs(k, c1, c2)}`
      + `<rect x="0.5" y="0.5" width="63" height="63" rx="15" fill="url(#bi-${k})"${light ? ' stroke="#dfe3ec"' : ''}/>`
      + `<rect x="0.5" y="0.5" width="63" height="30" rx="15" fill="#fff" opacity="${light ? 0 : 0.08}"/>`
      + art
      + `<text x="32" y="56.5" font-size="${fs}" font-weight="800" text-anchor="middle" fill="${tc || W}" font-family="Inter, 'Segoe UI', Arial, sans-serif" letter-spacing=".02em">${name}</text></svg>`;
  }
  BT.brandIcons = { svg, has: (k) => !!ICONS[k], keys: Object.keys(ICONS) };
})(window.BT);
