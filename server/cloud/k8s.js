/* ═══ Conector Kubernetes (API do cluster) — menu On-Premises do book ═══
 * Config (por cliente): { url: 'https://k8s-api.empresa.local:6443', token (de uma ServiceAccount), name?: 'nome do cluster',
 *                         namespaces?: 'filtra (vazio = todos)', insecure?: true }
 * Crie uma ServiceAccount com o ClusterRole "view" (+ leitura de nodes e persistentvolumes) e um token:
 *   kubectl create sa book -n kube-system && kubectl create clusterrolebinding book --clusterrole=view --serviceaccount=kube-system:book
 *   kubectl create token book -n kube-system --duration=8760h
 * Traz: nós (como servidores), PersistentVolumes (storage), Services (rede), workloads (baseline) e o resumo do cluster.
 */
const U = require('./util');

function client(cfg) {
  if (!cfg.url) throw new Error('Informe a URL da API do Kubernetes (ex.: https://k8s.empresa.local:6443).');
  if (!cfg.token) throw new Error('Informe o token da ServiceAccount do Kubernetes.');
  let b = String(cfg.url).trim().replace(/\/+$/, ''); if (!/^https?:\/\//i.test(b)) b = 'https://' + b;
  const headers = { authorization: 'Bearer ' + cfg.token, accept: 'application/json' };
  return async (path, optional) => {
    try { return await (await U.request(b + path, { headers, insecure: !!cfg.insecure, timeout: 90000 })).json(); }
    catch (e) {
      if (e.status === 401) throw new Error('Kubernetes recusou o token (401).');
      if (optional) return null;
      if (e.status === 403) throw new Error(`A ServiceAccount não tem permissão para ler ${path} (403): dê o ClusterRole "view" e a leitura de nodes/persistentvolumes.`);
      throw e;
    }
  };
}
const items = (j) => (j && j.items) || [];
const nsOk = (cfg) => { const l = U.list(cfg.namespaces).map((x) => x.toLowerCase()); return (ns) => !l.length || l.includes(String(ns || '').toLowerCase()); };
/** "16Gi", "16384Mi", "16000000Ki" → MB */
function mb(q) { const m = String(q || '').match(/^([\d.]+)\s*([KMGTE]i?|[kmgte])?$/); if (!m) return ''; const f = { Ki: 1 / 1024, Mi: 1, Gi: 1024, Ti: 1048576, k: 1 / 1048.576, M: 1 / 1.048576, G: 953.674, T: 953674 }[m[2] || ''] ?? 1 / 1048576; return Math.round(Number(m[1]) * f); }
const ready = (n) => ((n.status && n.status.conditions) || []).some((c) => c.type === 'Ready' && c.status === 'True');
const podBad = (p) => p.status && (p.status.phase === 'Failed' || p.status.phase === 'Pending' || ((p.status.containerStatuses || []).some((c) => c.state && c.state.waiting && /CrashLoop|ImagePull|Err/i.test(c.state.waiting.reason || ''))));

async function test(cfg) {
  const get = client(cfg);
  const [v, n] = await Promise.all([get('/version'), get('/api/v1/nodes')]);
  return { message: `Conectado ao Kubernetes ${v.gitVersion || ''} — ${items(n).length} nó(s)` };
}

async function pull(cfg, kind) {
  const get = client(cfg); const keep = nsOk(cfg); const cl = cfg.name || new URL(/^https?:/.test(cfg.url) ? cfg.url : 'https://' + cfg.url).hostname;
  if (kind === 'servers') {
    const [nodes, pods] = await Promise.all([get('/api/v1/nodes'), get('/api/v1/pods', true)]);
    const per = {}; items(pods).forEach((p) => { const n = p.spec && p.spec.nodeName; if (n) per[n] = (per[n] || 0) + 1; });
    const rows = items(nodes).map((n) => {
      const a = (n.status && n.status.addresses) || []; const info = (n.status && n.status.nodeInfo) || {}; const cap = (n.status && n.status.capacity) || {};
      const roles = Object.keys((n.metadata && n.metadata.labels) || {}).filter((k) => k.startsWith('node-role.kubernetes.io/')).map((k) => k.split('/')[1]).join(', ');
      return { 'Name': n.metadata.name, 'IP Address': a.filter((x) => x.type === 'InternalIP').map((x) => x.address).join(', '), 'Operating System': info.osImage || info.operatingSystem || '', 'Status': ready(n) ? 'running' : 'NotReady',
        'Location': cl, 'Cluster': cl, 'Host': roles || 'worker', 'CPUs': cap.cpu || '', 'Memory (MB)': mb(cap.memory), 'Description': `Kubelet ${info.kubeletVersion || ''} · ${per[n.metadata.name] || 0} pod(s)${n.spec && n.spec.unschedulable ? ' · cordon' : ''}` };
    }).sort((x, y) => x.Name.localeCompare(y.Name));
    return [U.sheet('servers', 'Nós do Kubernetes (API)', rows)];
  }
  if (kind === 'storage') {
    const pv = await get('/api/v1/persistentvolumes');
    const rows = items(pv).map((v) => ({ 'Name': v.metadata.name, 'Type': `PersistentVolume ${v.spec.storageClassName || ''}`.trim(), 'Capacity': (v.spec.capacity && v.spec.capacity.storage) || '', 'Used': '', 'Status': (v.status && v.status.phase) || '',
      'Descrição': v.spec.claimRef ? `${v.spec.claimRef.namespace}/${v.spec.claimRef.name}` : '' })).filter((r) => !r['Descrição'] || keep(r['Descrição'].split('/')[0]));
    return [U.sheet('storage', 'PersistentVolumes do Kubernetes (API)', rows)];
  }
  if (kind === 'network') {
    const sv = await get('/api/v1/services');
    const rows = items(sv).filter((s) => keep(s.metadata.namespace)).map((s) => ({ 'Network Name': `${s.metadata.namespace}/${s.metadata.name}`, 'Tipo': s.spec.type || '', 'Faixa de IP': s.spec.clusterIP && s.spec.clusterIP !== 'None' ? s.spec.clusterIP : '',
      'Descrição': [(s.status && s.status.loadBalancer && (s.status.loadBalancer.ingress || []).map((i) => i.ip || i.hostname).join(', ')) || '', (s.spec.ports || []).map((p) => `${p.port}/${p.protocol}`).join(' ')].filter(Boolean).join(' · ') }));
    return [U.sheet('network', 'Services do Kubernetes (API)', rows)];
  }
  if (kind === 'baseline') {
    const [ns, dep, sts, ds] = await Promise.all([get('/api/v1/namespaces'), get('/apis/apps/v1/deployments', true), get('/apis/apps/v1/statefulsets', true), get('/apis/apps/v1/daemonsets', true)]);
    const rows = [];
    items(ns).filter((n) => keep(n.metadata.name)).forEach((n) => rows.push({ resource_type: 'Namespace', resource_name: n.metadata.name, compartment_name: cl }));
    [[dep, 'Deployment'], [sts, 'StatefulSet'], [ds, 'DaemonSet']].forEach(([l, t]) => items(l).filter((x) => keep(x.metadata.namespace)).forEach((x) => rows.push({ resource_type: t, resource_name: x.metadata.name, compartment_name: x.metadata.namespace })));
    return [U.sheet('baseline', 'Recursos do Kubernetes (API)', rows)];
  }
  throw new Error('Tipo de dado não disponível para o Kubernetes.');
}

async function tenant(cfg) {
  const get = client(cfg); const keep = nsOk(cfg);
  const [v, nodes, pods, ns, dep] = await Promise.all([get('/version'), get('/api/v1/nodes'), get('/api/v1/pods', true), get('/api/v1/namespaces', true), get('/apis/apps/v1/deployments', true)]);
  const ps = items(pods).filter((p) => keep(p.metadata.namespace));
  const bad = ps.filter(podBad);
  const depBad = items(dep).filter((d) => keep(d.metadata.namespace) && (d.status && (d.status.readyReplicas || 0) < (d.spec.replicas ?? 1)));
  const nd = items(nodes);
  return [U.sheet('tenant', 'Cluster Kubernetes (API)', [{ 'Cluster': cfg.name || String(cfg.url).replace(/^https?:\/\//, ''), 'Versão': v.gitVersion || '', 'Nós': `${nd.length} (${nd.filter(ready).length} prontos)`, 'Namespaces': String(items(ns).filter((n) => keep(n.metadata.name)).length),
    'Pods': `${ps.length} (${ps.filter((p) => p.status && p.status.phase === 'Running').length} em execução)`, 'Pods com problema': bad.length ? `${bad.length}: ${bad.slice(0, 5).map((p) => p.metadata.namespace + '/' + p.metadata.name).join(', ')}` : '0',
    'Deployments incompletos': depBad.length ? `${depBad.length}: ${depBad.slice(0, 5).map((d) => d.metadata.namespace + '/' + d.metadata.name).join(', ')}` : '0' }])];
}

const KINDS = ['servers', 'storage', 'network', 'baseline', 'tenant'];
module.exports = { label: 'Kubernetes', test, pull, tenant, KINDS, mb };
