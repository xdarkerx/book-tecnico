/* ═══ Conector Cisco Meraki (Dashboard API v1) ═══
 * Config (por cliente): { apiKey, orgId?: 'ID da organização (vazio = a primeira da chave)', networks?: 'filtra redes pelo nome', name? }
 * A chave da API fica em Dashboard › My profile › API access (a organização precisa ter o acesso à API ligado).
 * Traz os equipamentos (online/offline), os links (uplinks WAN dos MX), a VPN site-to-site (AutoVPN e terceiros),
 * as regras L3 dos MX e o vencimento do licenciamento — no mesmo painel de firewall do FortiGate.
 */
const U = require('./util');
const FW = require('./firewall-common');
const API = 'https://api.meraki.com/api/v1';

function client(cfg) {
  if (!cfg.apiKey) throw new Error('Informe a chave da API do Meraki Dashboard.');
  const headers = { authorization: 'Bearer ' + cfg.apiKey, accept: 'application/json' };
  const get = async (path, optional) => {
    try { return await (await U.request(API + path, { headers, timeout: 60000 }, 4)).json(); }
    catch (e) {
      if (e.status === 401) throw new Error('Meraki recusou a chave da API (401).');
      if (optional) return null;
      throw e;
    }
  };
  return { get };
}
async function org(c, cfg) {
  const orgs = await c.get('/organizations');
  const o = cfg.orgId ? (orgs || []).find((x) => String(x.id) === String(cfg.orgId)) : (orgs || [])[0];
  if (!o) throw new Error(cfg.orgId ? `A chave não tem acesso à organização ${cfg.orgId}.` : 'A chave não tem acesso a nenhuma organização.');
  return o;
}

async function test(cfg) {
  const c = client(cfg); const o = await org(c, cfg);
  const dev = await c.get(`/organizations/${o.id}/devices/statuses?perPage=1000`, true);
  return { message: `Conectado ao Meraki — organização ${o.name}${dev ? `, ${dev.length} equipamento(s)` : ''}` };
}

const UPLINK = { active: 'online', ready: 'online', failed: 'offline', 'not connected': 'none' };
async function pull(cfg, kind, opts = {}) {
  const c = client(cfg); const o = await org(c, cfg);
  const flt = String(cfg.networks || '').toLowerCase();
  const [nets, devs, ups, vpn, lic] = await Promise.all([
    c.get(`/organizations/${o.id}/networks?perPage=1000`, true),
    c.get(`/organizations/${o.id}/devices/statuses?perPage=1000`),
    c.get(`/organizations/${o.id}/appliance/uplink/statuses?perPage=1000`, true),
    c.get(`/organizations/${o.id}/appliance/vpn/statuses?perPage=300`, true),
    c.get(`/organizations/${o.id}/licenses/overview`, true)
  ]);
  const netName = {}; (nets || []).forEach((n) => { netName[n.id] = n.name; });
  const keep = (id, name) => !flt || String(name || netName[id] || '').toLowerCase().includes(flt);
  const devices = (devs || []).filter((d) => keep(d.networkId));
  const interfaces = devices.map((d) => ({ name: d.name || d.serial, alias: `${d.model || ''} · ${netName[d.networkId] || ''}`.replace(/^ · | · $/g, ''), ip: d.lanIp || d.publicIp || '', status: d.status === 'online' ? 'up' : d.status === 'dormant' ? '' : 'down', speed: '' }));
  const gateways = [];
  (ups || []).filter((u) => keep(u.networkId)).forEach((u) => (u.uplinks || []).forEach((l) => gateways.push({ name: `${netName[u.networkId] || u.serial} · ${l.interface}`, ip: l.publicIp || l.ip || '', status: UPLINK[l.status] || l.status || '', loss: '', delay: '' })));
  const vpns = [];
  (vpn || []).filter((v) => keep(v.networkId, v.networkName)).forEach((v) => {
    (v.merakiVpnPeers || []).forEach((p) => vpns.push({ name: `${v.networkName} ↔ ${p.networkName}`, type: 'AutoVPN', peer: p.networkName, status: /reachable/i.test(p.reachability) && !/unreachable/i.test(p.reachability) ? 'up' : 'down', detail: '' }));
    (v.thirdPartyVpnPeers || []).forEach((p) => vpns.push({ name: `${v.networkName} ↔ ${p.name}`, type: 'IPsec (terceiros)', peer: p.publicIp || '', status: /reachable/i.test(p.reachability) && !/unreachable/i.test(p.reachability) ? 'up' : 'down', detail: '' }));
  });
  // regras L3 dos MX (uma chamada por rede com appliance; limitado)
  const rules = [];
  const mx = (nets || []).filter((n) => (n.productTypes || []).includes('appliance') && keep(n.id, n.name)).slice(0, 25);
  await U.pool(mx, 3, async (n) => {
    const r = await c.get(`/networks/${n.id}/appliance/firewall/l3FirewallRules`, true);
    ((r && r.rules) || []).filter((x) => !/default rule/i.test(x.comment || '')).forEach((x, i) => rules.push({ id: `${n.name}#${i + 1}`, name: x.comment || '', iface: n.name, src: x.srcCidr, dst: x.destCidr, service: `${x.protocol || 'any'}${x.destPort && x.destPort !== 'Any' ? '/' + x.destPort : ''}`.replace(/^any$/i, 'Any'),
      action: /allow/i.test(x.policy) ? 'accept' : 'deny', enabled: true, log: x.syslogEnabled === undefined ? undefined : !!x.syslogEnabled, hits: null }));
  });
  const licenses = [];
  if (lic && lic.expirationDate) { const t = Date.parse(String(lic.expirationDate).replace(' UTC', '')); licenses.push({ name: 'Licenciamento Meraki (co-termo)', status: lic.status || '', expires: Number.isFinite(t) ? t : null }); }
  const off = devices.filter((d) => d.status === 'offline'), alert = devices.filter((d) => d.status === 'alerting');
  const extraRecs = [];
  if (off.length) extraRecs.push(['Equipamentos', `${off.length} equipamento(s) offline: ${off.slice(0, 4).map((d) => d.name || d.serial).join(', ')}`, 'Verificar energia, cabeamento e o link do local.', 'Alta']);
  if (alert.length) extraRecs.push(['Equipamentos', `${alert.length} equipamento(s) com alerta no Dashboard: ${alert.slice(0, 4).map((d) => d.name || d.serial).join(', ')}`, 'Ver os alertas do equipamento no Meraki Dashboard.', 'Média']);
  return FW.summarize({ vendor: 'Cisco Meraki', device: cfg.name || o.name, model: `${devices.length} equipamento(s) · ${devices.filter((d) => d.status === 'online').length} online`, version: '',
    interfaces, rules, vpns, gateways, licenses, extraRecs }, Object.assign({}, cfg, opts));
}

module.exports = { label: 'Cisco Meraki', test, pull };
