/* ═══ Topologia de rede: modelo comum às clouds (desenhado pelo bloco "topology" do front) ═══
 * networks: [{ id, name, cidr, group, region, subnets: [{ name, cidr, public, egress, via, private }], gateways: [{ type, name }] }]
 *           egress: caminho da rota padrão (0.0.0.0/0) da subnet — internet | nat | vpn | hub | peering | firewall | service | none
 *           via: nome do gateway da rota padrão;  private: caminhos das outras rotas (ex.: ['vpn'] = redes on-premises pela VPN)
 * hubs:     [{ id, type, name, region }]           (DRG, Transit Gateway…)
 * links:    [{ a, b, type, label }]                 type: attach | peering | internet | vpn | dedicated;  a/b = id, 'internet' ou 'onprem'
 */
function model() {
  const m = { networks: [], hubs: [], links: [] };
  const seen = new Set();
  m.link = (a, b, type, label = '') => {
    if (!a || !b || a === b) return;
    const k = type + '|' + [a, b].sort().join('|') + '|' + label;
    if (seen.has(k)) return; seen.add(k);
    m.links.push({ a, b, type, label });
  };
  m.net = (id) => m.networks.find((n) => n.id === id);
  m.hub = (id, type, name, region) => { if (!m.hubs.some((x) => x.id === id)) m.hubs.push({ id, type, name: name || id, region: region || '' }); };
  return m;
}
/** Resultado no formato das planilhas (sem linhas), com o modelo no campo "topology". */
function sheet(name, m) {
  const out = { networks: m.networks, hubs: m.hubs, links: m.links };
  return { kind: 'topology', name, fields: [], rows: [], topology: out };
}
/** Caminho de uma rota pelo destino (id/ocid do alvo ou o "next hop" da Azure). */
function routeKind(target) {
  const t = String(target || '').toLowerCase();
  if (!t || t === 'local' || t === 'vnetlocal') return '';
  if (/^igw-|internetgateway|^internet$/.test(t)) return 'internet';
  if (/^nat-|natgateway/.test(t)) return 'nat';
  if (/^vgw-|virtualnetworkgateway|^vpn/.test(t)) return 'vpn';
  if (/^tgw-|\.drg\.|ocid1\.drg|drgattachment/.test(t)) return 'hub';
  if (/^pcx-|localpeeringgateway/.test(t)) return 'peering';
  if (/^vpce-|servicegateway/.test(t)) return 'service';
  if (/^eni-|^i-|privateip|virtualappliance/.test(t)) return 'firewall';
  if (t === 'none' || /^blackhole/.test(t)) return 'none';
  return '';
}
const isDefault = (dest) => /^(0\.0\.0\.0\/0|::\/0|default)$/i.test(String(dest || '').trim());
/** Resume as rotas [{ dest, target, name }] de uma subnet: { egress, via, private }. Sem rota padrão: egress 'none'. */
function routeInfo(routes) {
  const out = { egress: 'none', via: '', private: [] };
  for (const r of routes || []) {
    const k = routeKind(r.target); if (!k) continue;
    if (isDefault(r.dest)) { if (out.egress === 'none' || out.egress === '') { out.egress = k; out.via = r.name || ''; } }
    else if (!out.private.includes(k)) out.private.push(k);
  }
  return out;
}
module.exports = { model, sheet, routeKind, routeInfo };
