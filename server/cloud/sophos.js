/* ═══ Conector Sophos Firewall (SFOS, API XML) ═══
 * Config (por cliente): { url: 'https://fw.empresa.com:4444', user, password, name?, insecure?: true }
 * No Sophos Firewall: Backup & firmware › API › "API configuration" ligado e o IP deste servidor em "Allowed IP address".
 * Use um administrador com perfil somente leitura. Traz interfaces, regras de firewall, túneis IPsec e a versão da API.
 */
const U = require('./util');
const FW = require('./firewall-common');

const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function client(cfg) {
  if (!cfg.url) throw new Error('Informe a URL do Sophos Firewall (ex.: https://fw.empresa.com:4444).');
  if (!cfg.user || !cfg.password) throw new Error('Informe o usuário e a senha da API do Sophos Firewall.');
  let base = String(cfg.url).trim().replace(/\/+$/, '').replace(/\/webconsole.*$/, '');
  if (!/^https?:\/\//i.test(base)) base = 'https://' + base;
  if (!/:\d+$/.test(new URL(base).host)) base += ':4444';
  /** Uma requisição com o login + os <Get> pedidos; devolve a árvore XML da resposta. */
  return async (entities) => {
    const xml = `<Request><Login><Username>${esc(cfg.user)}</Username><Password>${esc(cfg.password)}</Password></Login>${entities.map((e) => `<Get><${e}/></Get>`).join('')}</Request>`;
    const r = await U.request(base + '/webconsole/APIController', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'reqxml=' + encodeURIComponent(xml), insecure: !!cfg.insecure, timeout: 90000 });
    const raw = await r.text();
    const root = U.parseXml(raw);
    const resp = U.child(root, 'Response');
    if (!resp) throw new Error('O Sophos Firewall não respondeu no formato da API XML: confira a URL e a porta (4444).');
    const login = U.text(resp, 'Login/status');
    if (/fail/i.test(login) || /authentication failure/i.test(login)) throw new Error('Sophos Firewall recusou o login da API: confira usuário, senha e "Allowed IP address" em Backup & firmware › API.');
    const st = U.find(resp, 'Status')[0];
    if (st && /not allowed|disabled/i.test(U.text(st))) throw new Error('A API XML do Sophos Firewall está desligada ou este IP não está liberado (Backup & firmware › API).');
    resp.apiVersion = (raw.match(/APIVersion="([^"]+)"/) || [])[1] || '';
    return resp;
  };
}
const list = (n, name) => U.all(n, name).map((x) => U.text(x)).filter(Boolean).join(', ');

async function test(cfg) {
  const r = await client(cfg)(['Interface']);
  return { message: `Conectado ao Sophos Firewall${r.apiVersion ? ' (API ' + r.apiVersion + ')' : ''} — ${U.all(r, 'Interface').length} interface(s)` };
}

async function pull(cfg, kind, opts = {}) {
  const r = await client(cfg)(['Interface', 'VLAN', 'FirewallRule', 'IPSecConnection']);
  const interfaces = [...U.all(r, 'Interface'), ...U.all(r, 'VLAN')].map((i) => {
    const ip = U.text(i, 'IPAddress'); const mask = U.text(i, 'Netmask');
    const st = U.text(i, 'InterfaceStatus') || U.text(i, 'Status');
    return { name: U.text(i, 'Name'), alias: U.text(i, 'Hardware') || U.text(i, 'Zone'), ip: ip ? `${ip}${mask ? '/' + maskBits(mask) : ''}` : '', status: /^(on|up|connected|enable)/i.test(st) ? 'up' : /^(off|down|disconnected|disable)/i.test(st) ? 'down' : '', speed: U.text(i, 'InterfaceSpeed') };
  });
  const rules = U.all(r, 'FirewallRule').map((f, n) => {
    const pol = U.child(f, 'NetworkPolicy') || U.child(f, 'UserPolicy') || f;
    const any = (x) => x || 'Any';
    return { id: n + 1, name: U.text(f, 'Name'), iface: `${any(list(U.child(pol, 'SourceZones') || pol, 'Zone'))} → ${any(list(U.child(pol, 'DestinationZones') || pol, 'Zone'))}`,
      src: any(list(U.child(pol, 'SourceNetworks') || { children: [] }, 'Network')), dst: any(list(U.child(pol, 'DestinationNetworks') || { children: [] }, 'Network')), service: any(list(U.child(pol, 'Services') || { children: [] }, 'Service')),
      action: /accept|allow/i.test(U.text(pol, 'Action')) ? 'accept' : 'deny', enabled: !/disable/i.test(U.text(f, 'Status')), log: U.text(pol, 'LogTraffic') ? /enable/i.test(U.text(pol, 'LogTraffic')) : undefined, hits: null };
  });
  const vpns = U.all(r, 'IPSecConnection').map((v) => {
    const st = U.text(v, 'Status');
    return { name: U.text(v, 'Name'), type: 'IPsec', peer: U.text(v, 'RemoteHost') || U.text(v, 'RemoteGateway') || '', status: /^(active|connected|up|1)$/i.test(String(st).trim()) ? 'up' : 'down', detail: U.text(v, 'ConnectionType') || '' };
  });
  return FW.summarize({ vendor: 'Sophos Firewall', device: cfg.name || new URL(/^https?:/.test(cfg.url) ? cfg.url : 'https://' + cfg.url).hostname, model: 'Sophos Firewall (SFOS)',
    version: r.apiVersion ? 'API ' + r.apiVersion : '', interfaces, rules, vpns, licenses: [], gateways: [] }, Object.assign({}, cfg, opts));
}
function maskBits(mask) {
  if (/^\d+$/.test(String(mask || ''))) return mask;
  return String(mask).split('.').reduce((n, o) => n + ((Number(o) >>> 0).toString(2).match(/1/g) || []).length, 0);
}

module.exports = { label: 'Sophos Firewall', test, pull };
