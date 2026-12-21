/* ═══ Conector FortiGate (FortiOS REST API v2) ═══
 * Config (por cliente):
 *   { url: 'https://fw.empresa.com:443', apiToken, vdom?: 'root', name?, insecure?: true, cpuWarn?, memWarn?, licenseDays? }
 * No FortiGate: System › Administrators › Create New › REST API Admin (perfil somente leitura,
 * "Trusted hosts" com o IP deste servidor). O token aparece uma vez só, na criação.
 * Traz: status do equipamento (modelo, versão, serial, CPU/memória/sessões), interfaces, regras
 * (com contador de acessos), túneis IPsec, licenças/contratos e atualização de firmware disponível.
 */
const U = require('./util');
const FW = require('./firewall-common');

function client(cfg) {
  if (!cfg.url) throw new Error('Informe a URL do FortiGate.');
  if (!cfg.apiToken) throw new Error('Informe o token da API (REST API Admin) do FortiGate.');
  const base = cfg.url.replace(/\/+$/, '').replace(/\/api\/v2.*$/, '');
  const vdom = cfg.vdom ? 'vdom=' + encodeURIComponent(cfg.vdom) : '';
  const headers = { authorization: 'Bearer ' + cfg.apiToken, accept: 'application/json' };
  const get = async (path, optional) => {
    const url = base + '/api/v2/' + path + (vdom ? (path.includes('?') ? '&' : '?') + vdom : '');
    try { return await (await U.request(url, { headers, insecure: !!cfg.insecure, timeout: 60000 })).json(); }
    catch (e) {
      if (e.status === 401) throw new Error('FortiGate recusou o token (401): confira o token e os "Trusted hosts" do REST API Admin.');
      if (optional) return null; // recurso que o modelo/licença não tem (ex.: firmware sem FortiGuard)
      throw e;
    }
  };
  return { get };
}

const names = (list) => (Array.isArray(list) ? list.map((x) => x && (x.name || x.q_origin_key)).filter(Boolean).join(', ') : String(list || ''));
const cur = (arr) => (Array.isArray(arr) && arr[0] ? arr[0].current : null);

async function test(cfg) {
  const st = await client(cfg).get('monitor/system/status');
  const r = st.results || {};
  return { message: `Conectado ao FortiGate ${r.hostname || ''} — ${r.model_name || r.model || ''} ${st.version || ''}`.replace(/\s+/g, ' ').trim() };
}

async function pull(cfg, kind, opts = {}) {
  const c = client(cfg);
  const st = await c.get('monitor/system/status');
  const r = st.results || {};
  const [usage, ifs, pol, polStats, ipsec, lic, fw] = await Promise.all([
    c.get('monitor/system/resource/usage?interval=1-min', true),
    c.get('monitor/system/interface', true),
    c.get('cmdb/firewall/policy', true),
    c.get('monitor/firewall/policy', true),
    c.get('monitor/vpn/ipsec', true),
    c.get('monitor/license/status', true),
    c.get('monitor/system/firmware', true)
  ]);
  const u = (usage && usage.results) || {};
  const hits = {};
  ((polStats && polStats.results) || []).forEach((p) => { hits[p.policyid] = p; });
  const ifList = Object.values((ifs && ifs.results) || {}).map((i) => ({
    name: i.name || i.id, alias: i.alias || '', ip: i.ip && i.ip !== '0.0.0.0' ? `${i.ip}/${maskBits(i.mask)}` : '',
    status: i.link === true ? 'up' : i.link === false ? 'down' : '', speed: i.speed ? i.speed + ' Mbps' : '',
    errors: (Number(i.rx_errors) || 0) + (Number(i.tx_errors) || 0)
  }));
  const rules = ((pol && pol.results) || []).map((p) => {
    const s = hits[p.policyid];
    return { id: p.policyid, name: p.name || '', iface: `${names(p.srcintf)} → ${names(p.dstintf)}`, src: names(p.srcaddr), dst: names(p.dstaddr), service: names(p.service),
      action: p.action === 'accept' ? 'accept' : 'deny', enabled: p.status !== 'disable', log: p.logtraffic ? p.logtraffic !== 'disable' : undefined,
      hits: s ? Number(s.hit_count) || 0 : null, lastUsed: s && Number(s.last_used) ? Number(s.last_used) * 1000 : null };
  });
  const vpns = ((ipsec && ipsec.results) || []).map((t) => {
    const ps = Array.isArray(t.proxyid) ? t.proxyid : [];
    const up = ps.some((p) => p.status === 'up');
    return { name: t.name, type: 'IPsec', peer: t.rgwy || '', status: up ? 'up' : 'down', detail: ps.length ? `${ps.filter((p) => p.status === 'up').length}/${ps.length} fase 2 up` : '' };
  });
  const licenses = Object.entries((lic && lic.results) || {}).filter(([, v]) => v && typeof v === 'object' && (v.expires || v.status))
    .map(([k, v]) => ({ name: LIC[k] || k, status: v.status || '', expires: Number(v.expires) ? Number(v.expires) * 1000 : null }));
  const fr = (fw && fw.results) || {};
  const newer = (fr.available || []).filter((a) => a && a.version && verCmp(a.version, (fr.current || {}).version || st.version) > 0).sort((a, b) => verCmp(b.version, a.version))[0];
  return FW.summarize({
    vendor: 'FortiGate', device: cfg.name || r.hostname || 'FortiGate', model: r.model_name ? `${r.model_name} ${r.model_number || ''}`.trim() : (r.model || ''),
    version: st.version || '', serial: st.serial || '', cpu: cur(u.cpu), mem: cur(u.mem), disk: cur(u.disk), sessions: cur(u.session),
    firmwareUpdate: newer ? newer.version : null, interfaces: ifList, rules, vpns, licenses, gateways: []
  }, Object.assign({}, cfg, opts));
}

const LIC = { forticare: 'FortiCare (suporte)', antivirus: 'Antivírus', ips: 'IPS', web_filtering: 'Filtro web', appctrl: 'Controle de aplicações', antispam: 'Antispam', botnet_ip: 'Botnet IP', industrial_db: 'Base industrial', fortisandbox_cloud: 'FortiSandbox Cloud', security_rating: 'Security Rating', forticloud: 'FortiCloud', fortiguard: 'FortiGuard', vdom: 'VDOMs' };
function maskBits(mask) {
  if (/^\d+$/.test(String(mask || ''))) return mask;
  return String(mask || '255.255.255.255').split('.').reduce((n, o) => n + ((Number(o) >>> 0).toString(2).match(/1/g) || []).length, 0);
}
function verCmp(a, b) {
  const pa = String(a || '').replace(/^v/i, '').split(/[.\-]/).map((x) => parseInt(x, 10) || 0), pb = String(b || '').replace(/^v/i, '').split(/[.\-]/).map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) { const d = (pa[i] || 0) - (pb[i] || 0); if (d) return d; }
  return 0;
}

module.exports = { label: 'FortiGate', test, pull, verCmp, maskBits };
