/* ═══ Conector Tenable (Vulnerability Management / Tenable.io) e Nessus — vulnerabilidades ═══
 * Config (por cliente): { url: 'https://cloud.tenable.com' ou 'https://nessus.empresa.local:8834', accessKey, secretKey,
 *                         scan?: 'nome do scan (vazio = o último concluído)', insecure?: true }
 * As chaves ficam em Settings › My Account › API Keys (Tenable) ou em My Account › API Keys (Nessus).
 * Lê o resultado do scan concluído mais recente (ou o escolhido): cada plugin vira uma vulnerabilidade,
 * com os hosts afetados e, nas mais graves, os CVEs e o CVSS do plugin.
 */
const U = require('./util');
const V = require('./vulns');

const SEV = ['Informativa', 'Baixa', 'Média', 'Alta', 'Crítica'];
function client(cfg) {
  if (!cfg.accessKey || !cfg.secretKey) throw new Error('Informe a Access key e a Secret key da API do Tenable/Nessus.');
  const base = String(cfg.url || 'https://cloud.tenable.com').trim().replace(/\/+$/, '');
  const headers = { 'x-apikeys': `accessKey=${cfg.accessKey}; secretKey=${cfg.secretKey}`, accept: 'application/json' };
  return async (path) => {
    try { return await (await U.request(base + path, { headers, insecure: !!cfg.insecure, timeout: 120000 })).json(); }
    catch (e) { if (e.status === 401 || e.status === 403) throw new Error(`Tenable/Nessus recusou as chaves da API (${e.status}).`); throw e; }
  };
}
const done = (s) => /^(completed|imported)$/i.test(String(s.status || ''));
async function pick(get, cfg) {
  const scans = ((await get('/scans')).scans || []).filter((s) => s && s.id != null);
  const want = String(cfg.scan || '').toLowerCase();
  const list = scans.filter((s) => done(s) && (!want || String(s.name || '').toLowerCase().includes(want))).sort((a, b) => (Number(b.last_modification_date) || 0) - (Number(a.last_modification_date) || 0));
  if (!list.length) throw new Error(want ? `Nenhum scan concluído com "${cfg.scan}" no nome.` : 'Nenhum scan concluído no Tenable/Nessus.');
  return { scan: list[0], total: scans.length };
}

async function test(cfg) {
  const get = client(cfg);
  const { scan, total } = await pick(get, cfg);
  return { message: `Conectado — ${total} scan(s); será lido "${scan.name}" (${scan.last_modification_date ? new Date(scan.last_modification_date * 1000).toLocaleDateString('pt-BR') : 'sem data'})` };
}

async function pull(cfg) {
  const get = client(cfg);
  const { scan } = await pick(get, cfg);
  const det = await get(`/scans/${scan.id}`);
  const hosts = det.hosts || [];
  const list = []; const plugins = new Map();
  await U.pool(hosts, 4, async (h) => {
    const hd = await get(`/scans/${scan.id}/hosts/${h.host_id}`).catch(() => null);
    for (const v of (hd && hd.vulnerabilities) || []) {
      if (!(Number(v.severity) > 0)) continue; // informativos (severidade 0) ficam de fora
      plugins.set(v.plugin_id, v);
      list.push({ plugin: v.plugin_id, title: v.plugin_name, severity: SEV[Number(v.severity)] || '', host: h.hostname || (hd.info && hd.info['host-fqdn']) || '' });
    }
  });
  // CVEs, CVSS e solução: detalhes dos plugins mais graves (limitado, para não estourar o limite de chamadas)
  const info = {};
  const top = [...plugins.values()].filter((v) => Number(v.severity) >= 3).slice(0, 60);
  await U.pool(top, 3, async (v) => {
    try {
      const a = ((await get(`/plugins/plugin/${v.plugin_id}`)).attributes || []);
      const at = (n) => a.filter((x) => x.attribute_name === n).map((x) => x.attribute_value);
      info[v.plugin_id] = { cve: at('cve'), cvss: at('cvss3_base_score')[0] || at('cvss_base_score')[0], fix: at('solution')[0] || '' };
    } catch (e) { /* opcional */ }
  });
  const rows = list.map((x) => { const i = info[x.plugin] || {}; return { cve: (i.cve || [])[0] || '', title: x.title + ((i.cve || []).length > 1 ? ` (${i.cve.slice(0, 3).join(', ')}${i.cve.length > 3 ? '…' : ''})` : ''), severity: x.severity, cvss: i.cvss, host: x.host, fix: String(i.fix || '').split('\n')[0] }; })
    .map((r) => (r.cve ? r : Object.assign(r, { cve: '', title: r.title })));
  const sh = V.aggregate(rows, 'Tenable');
  return [{ kind: 'vulns', name: 'Tenable', summary: Object.assign({ periodLabel: `scan "${scan.name}"`, agents: hosts.length }, sh.summary), sheets: { vulns: sh } }];
}

module.exports = { label: 'Tenable / Nessus', test, pull };
