/* ═══ Conector Microsoft Hyper-V (WinRM / WS-Management, WMI) — menu On-Premises do book ═══
 * Config (por cliente): { hosts: 'hv01.empresa.local, hv02…' (um ou mais hosts Hyper-V), user, password, port?: 5986, http?: false, insecure?: true }
 * Em cada host (PowerShell como administrador), WinRM por HTTPS com autenticação básica e uma conta LOCAL só de leitura
 * nos grupos "Hyper-V Administrators" e "Remote Management Users":
 *   winrm quickconfig -transport:https ;  Set-Item WSMan:\localhost\Service\Auth\Basic $true
 * Só leitura (WQL): VMs (Msvm_ComputerSystem), CPU/memória (configuração atual), IPs informados pelo convidado,
 * switches virtuais e volumes do host.
 */
const crypto = require('crypto');
const U = require('./util');

const NS_V2 = 'http://schemas.microsoft.com/wbem/wsman/1/wmi/root/virtualization/v2/*';
const NS_CIM = 'http://schemas.microsoft.com/wbem/wsman/1/wmi/root/cimv2/*';
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const hostsOf = (cfg) => U.list(cfg.hosts || cfg.url).map((h) => h.replace(/^https?:\/\//, '').replace(/[:/].*$/, ''));

function envelope(to, resource, action, body) {
  return `<s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope" xmlns:a="http://schemas.xmlsoap.org/ws/2004/08/addressing" xmlns:n="http://schemas.xmlsoap.org/ws/2004/09/enumeration" xmlns:w="http://schemas.dmtf.org/wbem/wsman/1/wsman.xsd">`
    + `<s:Header><a:To>${esc(to)}</a:To><w:ResourceURI s:mustUnderstand="true">${resource}</w:ResourceURI><a:ReplyTo><a:Address s:mustUnderstand="true">http://schemas.xmlsoap.org/ws/2004/08/addressing/role/anonymous</a:Address></a:ReplyTo>`
    + `<a:Action s:mustUnderstand="true">http://schemas.xmlsoap.org/ws/2004/09/enumeration/${action}</a:Action><w:MaxEnvelopeSize s:mustUnderstand="true">512000</w:MaxEnvelopeSize><a:MessageID>uuid:${crypto.randomUUID()}</a:MessageID><w:OperationTimeout>PT60S</w:OperationTimeout></s:Header>`
    + `<s:Body>${body}</s:Body></s:Envelope>`;
}
/** Objeto WMI da resposta → { Propriedade: 'valor' | ['v1','v2'] } */
function obj(node) {
  const o = {};
  for (const c of node.children) { const v = U.text(c); if (o[c.name] === undefined) o[c.name] = v; else o[c.name] = [].concat(o[c.name], v); }
  return o;
}
function client(cfg, host) {
  if (!cfg.user || !cfg.password) throw new Error('Informe o usuário e a senha do Hyper-V (conta local com WinRM).');
  const https = !cfg.http; const port = Number(cfg.port) || (https ? 5986 : 5985);
  const url = `${https ? 'https' : 'http'}://${host}:${port}/wsman`;
  const headers = { authorization: 'Basic ' + Buffer.from(cfg.user + ':' + cfg.password).toString('base64'), 'content-type': 'application/soap+xml;charset=UTF-8' };
  const post = async (xml) => {
    let r;
    try { r = await U.request(url, { method: 'POST', headers, body: xml, insecure: !!cfg.insecure, timeout: 90000, anyStatus: true }, 1); }
    catch (e) { throw new Error(`Falha de rede em ${host}:${port} (WinRM): ${e.message.replace(/^Falha de rede em [^:]+: /, '')}`); }
    const text = await r.text();
    if (r.status === 401) throw new Error(`${host} recusou o login do WinRM (401): use uma conta local e ligue a autenticação básica (Set-Item WSMan:\\localhost\\Service\\Auth\\Basic $true).`);
    const root = U.parseXml(text);
    const fault = U.find(root, 'Fault')[0];
    if (fault || r.status >= 400) throw new Error(`${host}: ${U.text(U.find(root, 'Text')[0] || { children: [], text: '' }) || U.text(U.find(root, 'Message')[0] || { children: [], text: '' }) || 'erro ' + r.status}`.slice(0, 300));
    return root;
  };
  /** WQL → lista de objetos (Enumerate + Pull até o fim). */
  const query = async (wql, ns = NS_V2) => {
    const out = [];
    let root = await post(envelope(url, ns, 'Enumerate', `<n:Enumerate><w:OptimizeEnumeration/><w:MaxElements>200</w:MaxElements><w:Filter Dialect="http://schemas.microsoft.com/wbem/wsman/1/WQL">${esc(wql)}</w:Filter></n:Enumerate>`));
    for (let i = 0; i < 100; i++) {
      U.find(root, 'Items').forEach((it) => it.children.forEach((c) => out.push(obj(c))));
      const end = U.find(root, 'EndOfSequence').length;
      const ctx = U.text(U.find(root, 'EnumerationContext')[0] || { children: [], text: '' });
      if (end || !ctx) break;
      root = await post(envelope(url, ns, 'Pull', `<n:Pull><n:EnumerationContext>${esc(ctx)}</n:EnumerationContext><n:MaxElements>200</n:MaxElements></n:Pull>`));
    }
    return out;
  };
  return { query, host };
}
const STATE = { 2: 'running', 3: 'stopped', 6: 'saved', 9: 'paused', 32768: 'paused', 32769: 'saved', 32770: 'starting', 32773: 'saving', 32774: 'stopping', 32776: 'pausing', 32777: 'resuming' };
const vmId = (instanceId) => (String(instanceId || '').match(/Microsoft:([0-9A-F-]{36})/i) || [])[1];

async function inventory(cfg, want) {
  const hosts = hostsOf(cfg);
  if (!hosts.length) throw new Error('Informe os hosts Hyper-V (ex.: hv01.empresa.local).');
  const errs = []; const out = [];
  await U.pool(hosts, 3, async (h) => {
    try {
      const c = client(cfg, h);
      const r = { host: h, vms: await c.query('SELECT ElementName,Name,EnabledState,Description,OnTimeInMilliseconds FROM Msvm_ComputerSystem WHERE Caption="Virtual Machine"') };
      if (want.includes('cfg')) {
        const [cpu, mem, net] = await Promise.all([c.query('SELECT InstanceID,VirtualQuantity FROM Msvm_ProcessorSettingData'), c.query('SELECT InstanceID,VirtualQuantity FROM Msvm_MemorySettingData'),
          c.query('SELECT InstanceID,IPAddresses FROM Msvm_GuestNetworkAdapterConfiguration').catch(() => [])]);
        r.cpu = cpu; r.mem = mem; r.net = net;
      }
      if (want.includes('switch')) r.switches = await c.query('SELECT ElementName,Name FROM Msvm_VirtualEthernetSwitch');
      if (want.includes('volume')) r.volumes = await c.query('SELECT Name,Label,Capacity,FreeSpace,FileSystem FROM Win32_Volume WHERE DriveType=3', NS_CIM);
      out.push(r);
    } catch (e) { errs.push(e.message); }
  });
  if (!out.length) throw new Error(errs[0] || 'Nenhum host Hyper-V respondeu.');
  return { hosts: out, errs };
}
const warnings = (errs) => errs.map((m) => ({ kind: 'warning', message: m }));

async function test(cfg) {
  const { hosts, errs } = await inventory(cfg, []);
  return { message: `Conectado ao Hyper-V — ${hosts.length} host(s), ${hosts.reduce((n, h) => n + h.vms.length, 0)} VM(s)${errs.length ? ` · ${errs.length} host(s) sem resposta: ${errs[0]}` : ''}` };
}

async function pull(cfg, kind) {
  if (kind === 'servers') {
    const { hosts, errs } = await inventory(cfg, ['cfg']);
    const rows = [];
    for (const h of hosts) {
      // só a configuração atual da VM (InstanceID com o GUID da própria VM; snapshots têm outro GUID)
      const by = (list) => { const m = {}; (list || []).forEach((x) => { const id = vmId(x.InstanceID); if (id && m[id] === undefined) m[id] = x; }); return m; };
      const cpu = by(h.cpu), mem = by(h.mem); const ips = {};
      (h.net || []).forEach((n) => { const id = (String(n.InstanceID).match(/GuestNetwork\\([0-9A-F-]{36})/i) || [])[1]; if (id) ips[id.toUpperCase()] = (ips[id.toUpperCase()] || []).concat([].concat(n.IPAddresses || []).filter((a) => a && !a.includes(':'))); });
      for (const v of h.vms) {
        const id = String(v.Name).toUpperCase();
        const c = Object.entries(cpu).find(([k]) => k.toUpperCase() === id); const m = Object.entries(mem).find(([k]) => k.toUpperCase() === id);
        rows.push({ 'Name': v.ElementName, 'IP Address': (ips[id] || []).join(', '), 'Operating System': '', 'Status': STATE[v.EnabledState] || v.EnabledState || '', 'Location': h.host, 'Cluster': cfg.cluster || '', 'Host': h.host,
          'CPUs': c ? c[1].VirtualQuantity : '', 'Memory (MB)': m ? m[1].VirtualQuantity : '', 'Description': '' });
      }
    }
    return [U.sheet('servers', 'VMs do Hyper-V (WinRM)', rows.sort((a, b) => String(a.Name).localeCompare(String(b.Name)))), ...warnings(errs)];
  }
  if (kind === 'storage') {
    const { hosts, errs } = await inventory(cfg, ['volume']);
    const gb = (b) => (b === '' || b == null ? '' : `${Math.round(Number(b) / 1073741824)} GB`);
    const rows = hosts.flatMap((h) => (h.volumes || []).map((v) => ({ 'Name': `${v.Name}${v.Label ? ' (' + v.Label + ')' : ''} — ${h.host}`, 'Type': `Volume ${v.FileSystem || ''}${/ClusterStorage/i.test(v.Name) ? ' · CSV' : ''}`.trim(), 'Capacity': gb(v.Capacity), 'Used': v.Capacity ? gb(Number(v.Capacity) - Number(v.FreeSpace || 0)) : '', 'Status': 'Disponível' })));
    return [U.sheet('storage', 'Volumes dos hosts Hyper-V (WinRM)', rows), ...warnings(errs)];
  }
  if (kind === 'network') {
    const { hosts, errs } = await inventory(cfg, ['switch']);
    const rows = hosts.flatMap((h) => (h.switches || []).map((s) => ({ 'Network Name': s.ElementName, 'Tipo': 'Switch virtual', 'Descrição': `Host ${h.host}` })));
    return [U.sheet('network', 'Switches virtuais do Hyper-V (WinRM)', rows), ...warnings(errs)];
  }
  if (kind === 'baseline') {
    const { hosts, errs } = await inventory(cfg, []);
    const rows = [];
    hosts.forEach((h) => { rows.push({ resource_type: 'Hyper-V Host', resource_name: h.host, compartment_name: cfg.cluster || '' }); h.vms.forEach((v) => rows.push({ resource_type: 'Virtual Machine', resource_name: v.ElementName, compartment_name: h.host })); });
    return [U.sheet('baseline', 'Recursos do Hyper-V (WinRM)', rows), ...warnings(errs)];
  }
  throw new Error('Tipo de dado não disponível para o Hyper-V.');
}

async function tenant(cfg) {
  const { hosts, errs } = await inventory(cfg, []);
  const vms = hosts.flatMap((h) => h.vms);
  return [U.sheet('tenant', 'Hyper-V (WinRM)', [{ 'Hosts Hyper-V': hosts.map((h) => h.host).join(', '), 'Cluster': cfg.cluster || '', 'VMs': `${vms.length} (${vms.filter((v) => String(v.EnabledState) === '2').length} ligadas)`, 'Hosts sem resposta': String(errs.length) }]), ...warnings(errs)];
}

const KINDS = ['servers', 'storage', 'network', 'baseline', 'tenant'];
module.exports = { label: 'Microsoft Hyper-V', test, pull, tenant, KINDS, _envelope: envelope, _obj: obj };
