/* ═══ Conector Proxmox VE (API REST) — menu On-Premises do book ═══
 * Config (por cliente): { url: 'https://pve.empresa.local:8006', tokenId: 'leitura@pve!book', tokenSecret, insecure?: true }
 * No Proxmox: Datacenter › Permissions › API Tokens (usuário com a função PVEAuditor em "/"; desmarque "Privilege Separation"
 * ou dê a função ao token). Traz VMs e contêineres (com IP pelo QEMU guest agent), storages, redes (bridges) e o cluster.
 */
const U = require('./util');

const base = (cfg) => {
  if (!cfg.url) throw new Error('Informe a URL do Proxmox (ex.: https://pve.empresa.local:8006).');
  let s = String(cfg.url).trim().replace(/\/+$/, '').replace(/\/api2\/json$/, '');
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
  const u = new URL(s); if (!u.port) u.port = '8006';
  return `${u.protocol}//${u.host}/api2/json`;
};
function client(cfg) {
  const b = base(cfg);
  if (!cfg.tokenId || !cfg.tokenSecret) throw new Error('Informe o API token do Proxmox (ID no formato usuario@pve!nome e o segredo).');
  const headers = { authorization: `PVEAPIToken=${cfg.tokenId}=${cfg.tokenSecret}`, accept: 'application/json' };
  return async (path) => {
    try { return ((await (await U.request(b + path, { headers, insecure: !!cfg.insecure, timeout: 90000 })).json()) || {}).data; }
    catch (e) { if (e.status === 401) throw new Error('Proxmox recusou o API token (401): confira o ID (usuario@realm!token) e o segredo.'); if (e.status === 403) throw new Error('API token sem permissão no Proxmox (403): dê a função PVEAuditor em "/".'); throw e; }
  };
}
const gb = (b) => (b == null || b === '' ? '' : `${Math.round(Number(b) / 1073741824)} GB`);
const RUN = { running: 'running', stopped: 'stopped', paused: 'suspended' };

async function test(cfg) {
  const get = client(cfg);
  const [ver, res] = await Promise.all([get('/version'), get('/cluster/resources')]);
  const vms = (res || []).filter((r) => r.type === 'qemu' || r.type === 'lxc');
  return { message: `Conectado ao Proxmox VE ${(ver && ver.version) || ''} — ${(res || []).filter((r) => r.type === 'node').length} nó(s), ${vms.length} VM(s)/contêiner(es)` };
}

async function pull(cfg, kind) {
  const get = client(cfg);
  const res = (await get('/cluster/resources')) || [];
  const nodes = res.filter((r) => r.type === 'node');
  const cluster = ((await get('/cluster/status').catch(() => [])) || []).find((x) => x.type === 'cluster');
  const clName = (cluster && cluster.name) || '';
  if (kind === 'servers') {
    const vms = res.filter((r) => (r.type === 'qemu' || r.type === 'lxc') && !r.template);
    const ips = {}; const os = {};
    await U.pool(vms.slice(0, 300), 4, async (v) => {
      const path = `/nodes/${v.node}/${v.type}/${v.vmid}`;
      try { const c = await get(path + '/config'); os[v.id] = (c && (c.ostype || '')) || ''; } catch (e) { /* opcional */ }
      if (v.status !== 'running') return;
      try {
        if (v.type === 'qemu') {
          const r = await get(path + '/agent/network-get-interfaces');
          ips[v.id] = ((r && r.result) || []).filter((i) => !/^lo/.test(i.name)).flatMap((i) => (i['ip-addresses'] || []).filter((a) => a['ip-address-type'] === 'ipv4').map((a) => a['ip-address']));
        } else {
          const r = await get(path + '/interfaces');
          ips[v.id] = (r || []).filter((i) => i.name !== 'lo').map((i) => String(i.inet || '').split('/')[0]).filter(Boolean);
        }
      } catch (e) { /* sem guest agent */ }
    });
    const OS = { l26: 'Linux', l24: 'Linux 2.4', win11: 'Windows 11/2022', win10: 'Windows 10/2016/2019', win8: 'Windows 8/2012', win7: 'Windows 7/2008 R2', wxp: 'Windows XP/2003', other: 'Outro', solaris: 'Solaris' };
    const rows = vms.map((v) => ({ 'Name': v.name || String(v.vmid), 'IP Address': (ips[v.id] || []).join(', '), 'Operating System': v.type === 'lxc' ? `Contêiner LXC${os[v.id] ? ' (' + os[v.id] + ')' : ''}` : OS[os[v.id]] || os[v.id] || '',
      'Status': RUN[v.status] || v.status || '', 'Location': clName || v.node, 'Cluster': clName, 'Host': v.node, 'CPUs': v.maxcpu ?? '', 'Memory (MB)': v.maxmem ? Math.round(v.maxmem / 1048576) : '', 'Description': `VMID ${v.vmid}${v.pool ? ' · pool ' + v.pool : ''}` }))
      .sort((a, b) => String(a.Name).localeCompare(String(b.Name)));
    return [U.sheet('servers', 'VMs do Proxmox (API)', rows)];
  }
  if (kind === 'storage') {
    const seen = new Set();
    const rows = res.filter((r) => r.type === 'storage').filter((s) => { const k = s.shared ? s.storage : s.id; if (seen.has(k)) return false; seen.add(k); return true; })
      .map((s) => ({ 'Name': s.shared ? s.storage : `${s.storage} (${s.node})`, 'Type': `Proxmox ${s.plugintype || 'storage'}${s.shared ? ' (compartilhado)' : ''}`, 'Capacity': gb(s.maxdisk), 'Used': gb(s.disk), 'Status': s.status === 'available' ? 'Disponível' : s.status || '' }));
    return [U.sheet('storage', 'Storages do Proxmox (API)', rows)];
  }
  if (kind === 'network') {
    const rows = [];
    await U.pool(nodes, 3, async (n) => {
      for (const i of (await get(`/nodes/${n.node}/network`).catch(() => [])) || []) if (/bridge|vlan|bond/.test(i.type)) rows.push({ 'Network Name': i.iface, 'Tipo': i.type + (i.bridge_ports ? ` (${i.bridge_ports})` : ''), 'Faixa de IP': i.cidr || i.address || '', 'Descrição': `Nó ${n.node}${i.comments ? ' · ' + String(i.comments).trim() : ''}` });
    });
    return [U.sheet('network', 'Redes do Proxmox (API)', rows.sort((a, b) => a['Network Name'].localeCompare(b['Network Name'])))];
  }
  if (kind === 'baseline') {
    const rows = [];
    nodes.forEach((n) => rows.push({ resource_type: 'Proxmox Node', resource_name: n.node, compartment_name: clName }));
    res.filter((r) => r.type === 'qemu' || r.type === 'lxc').forEach((v) => rows.push({ resource_type: v.type === 'lxc' ? 'Container (LXC)' : 'Virtual Machine', resource_name: v.name || String(v.vmid), compartment_name: v.node }));
    return [U.sheet('baseline', 'Recursos do Proxmox (API)', rows)];
  }
  throw new Error('Tipo de dado não disponível para o Proxmox.');
}

async function tenant(cfg) {
  const get = client(cfg);
  const [ver, res, st] = await Promise.all([get('/version'), get('/cluster/resources'), get('/cluster/status').catch(() => [])]);
  const nodes = (res || []).filter((r) => r.type === 'node'); const vms = (res || []).filter((r) => (r.type === 'qemu' || r.type === 'lxc') && !r.template);
  const cl = (st || []).find((x) => x.type === 'cluster');
  return [U.sheet('tenant', 'Proxmox VE (API)', [{ 'Proxmox': base(cfg).replace(/^https?:\/\//, '').replace(/\/api2.*$/, ''), 'Versão': (ver && ver.version) || '', 'Cluster': cl ? `${cl.name} (${cl.quorate ? 'com quórum' : 'SEM quórum'})` : 'Nó único',
    'Nós': `${nodes.length} (${nodes.filter((n) => n.status === 'online').length} online)`, 'VMs': `${vms.length} (${vms.filter((v) => v.status === 'running').length} ligadas)` }])];
}

const KINDS = ['servers', 'storage', 'network', 'baseline', 'tenant'];
module.exports = { label: 'Proxmox VE', test, pull, tenant, KINDS, _base: base };
