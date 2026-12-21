/* ═══ Conector pfSense (pacote "REST API" do pfSense — pfrest.org) ═══
 * Config (por cliente):
 *   { url: 'https://pfsense.empresa.com', apiKey? | user + password, name?, insecure?: true, cpuWarn?, memWarn? }
 * O pfSense não tem API nativa: instale o pacote REST API (v2; a v1 também funciona) e crie uma chave em
 * System › REST API › Keys (ou use um usuário com o privilégio da API). Leitura basta.
 * Traz: versão, CPU/memória/disco, interfaces, regras, gateways (links) e túneis IPsec/OpenVPN.
 */
const U = require('./util');
const FW = require('./firewall-common');

// caminho v2 → v1 (a v1 é a versão antiga do pacote)
const PATHS = {
  system: ['status/system', 'status/system'],
  version: ['system/version', 'system/version'],
  interfaces: ['status/interfaces', 'status/interface'],
  rules: ['firewall/rules', 'firewall/rule'],
  gateways: ['status/gateways', 'status/gateway'],
  ipsec: ['status/ipsec/sas', 'status/ipsec'],
  openvpn: ['status/openvpn/servers', 'status/openvpn']
};

function client(cfg) {
  if (!cfg.url) throw new Error('Informe a URL do pfSense.');
  const base = cfg.url.replace(/\/+$/, '').replace(/\/api\/v[12].*$/, '');
  const headers = { accept: 'application/json' };
  if (cfg.apiKey) headers['x-api-key'] = cfg.apiKey;
  else if (cfg.user && cfg.password) headers.authorization = 'Basic ' + Buffer.from(cfg.user + ':' + cfg.password).toString('base64');
  else throw new Error('Informe a chave da API (System › REST API › Keys) ou usuário/senha do pfSense.');
  let ver = null; // 'v2' | 'v1', descoberto no primeiro pedido
  async function call(v, path) {
    const r = await U.request(`${base}/api/${v}/${path}`, { headers, insecure: !!cfg.insecure, timeout: 60000 });
    const j = await r.json();
    return j && Object.prototype.hasOwnProperty.call(j, 'data') ? j.data : j;
  }
  async function get(key, optional) {
    const [p2, p1] = PATHS[key];
    try {
      if (ver !== 'v1') { const d = await call('v2', p2); ver = 'v2'; return d; }
      return await call('v1', p1);
    } catch (e) {
      if (e.status === 401 || e.status === 403) throw new Error(`pfSense recusou o acesso (${e.status}): confira a chave da API ou usuário/senha e o privilégio da API.`);
      if (!ver && e.status === 404) { try { const d = await call('v1', p1); ver = 'v1'; return d; } catch (e2) { if (optional) return null; throw new Error('API REST não encontrada no pfSense: instale o pacote "REST API" (System › Package Manager).'); } }
      if (optional) return null;
      throw e;
    }
  }
  return { get, version: () => ver };
}

const arr = (x) => (Array.isArray(x) ? x : x && typeof x === 'object' ? Object.values(x) : []);
const yes = (v) => v === true || v === 'true' || v === '1' || v === 1 || v === '';
const addr = (v) => (v && typeof v === 'object' ? (v.any !== undefined ? 'any' : v.network || v.address || 'any') : String(v ?? 'any') || 'any');

async function test(cfg) {
  const c = client(cfg);
  const v = await c.get('version', true); const s = await c.get('system');
  return { message: `Conectado ao pfSense ${(v && (v.version || v.installed_version)) || ''} (API ${c.version()})${s && s.platform ? ' — ' + s.platform : ''}`.replace(/\s+/g, ' ') };
}

async function pull(cfg, kind, opts = {}) {
  const c = client(cfg);
  const sys = (await c.get('system')) || {};
  const [ver, ifs, rules, gws, ipsec, ovpn] = await Promise.all(['version', 'interfaces', 'rules', 'gateways', 'ipsec', 'openvpn'].map((k) => c.get(k, true)));
  const v = ver || {};
  const iface = arr(ifs).map((i) => ({
    name: i.descr || i.name || i.hwif, alias: i.hwif || i.if || '', ip: i.ipaddr ? `${i.ipaddr}${i.subnet ? '/' + i.subnet : ''}` : '',
    status: /^(up|associated)$/i.test(i.status || '') ? 'up' : /down|no carrier/i.test(i.status || '') ? 'down' : '',
    speed: i.media || '', errors: (Number(i.inerrs) || 0) + (Number(i.outerrs) || 0)
  }));
  const rl = arr(rules).map((r, n) => ({
    id: r.tracker || r.id || n + 1, name: r.descr || '', iface: arr(r.interface).length ? arr(r.interface).join(', ') : String(r.interface || ''),
    src: addr(r.source), dst: addr(r.destination) + (r.destination_port || (r.destination && r.destination.port) ? ':' + (r.destination_port || r.destination.port) : ''),
    service: r.protocol ? String(r.protocol).toUpperCase() : 'any', action: r.type === 'pass' ? 'accept' : 'deny',
    enabled: !(r.disabled === true || r.disabled === '' || r.disabled === 'true'), log: r.log === undefined ? undefined : yes(r.log), hits: null
  }));
  const gw = arr(gws).map((g) => ({ name: g.name, ip: g.monitorip || g.srcip || '', status: g.status || '', loss: g.loss || '', delay: g.delay || '' }));
  const vpns = [
    ...arr(ipsec).map((s) => ({ name: s['con-name'] || s.con_id || s.name || 'IPsec', type: 'IPsec', peer: s['remote-host'] || s.remote_host || '', status: /ESTABLISHED|INSTALLED|up/i.test(s.state || s.status || '') ? 'up' : 'down', detail: s.state || '' })),
    ...arr(ovpn).map((s) => ({ name: s.name || s.description || 'OpenVPN', type: 'OpenVPN', peer: '', status: /up|connected/i.test(s.status || '') || arr(s.conns).length ? 'up' : 'down', detail: `${arr(s.conns).length} cliente(s) conectado(s)` }))
  ];
  const latest = v.latest_version || v.latest || null, installed = v.version || v.installed_version || '';
  return FW.summarize({
    vendor: 'pfSense', device: cfg.name || sys.hostname || 'pfSense', model: sys.platform || '', version: installed, serial: sys.serial || sys.netgate_id || '',
    uptime: sys.uptime || '', cpu: sys.cpu_usage, mem: sys.mem_usage, disk: sys.disk_usage, sessions: null,
    firmwareUpdate: latest && latest !== installed ? latest : null, interfaces: iface, rules: rl, vpns, gateways: gw, licenses: []
  }, Object.assign({}, cfg, opts));
}

module.exports = { label: 'pfSense', test, pull };
