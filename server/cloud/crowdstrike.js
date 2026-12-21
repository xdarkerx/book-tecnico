/* ═══ Conector CrowdStrike Falcon — vulnerabilidades (Falcon Spotlight) ═══
 * Config (por cliente): { cloud: 'us-1'|'us-2'|'eu-1'|'gov-1' (ou a URL da API), clientId, clientSecret, hostGroup?: 'filtra pelo nome do host' }
 * No Falcon: Support and resources › API clients and keys › Add new API client, escopo "Vulnerabilities: Read"
 * (e "Hosts: Read" para contar os sensores). Traz os CVEs abertos, um por linha, com os hosts afetados.
 */
const U = require('./util');
const V = require('./vulns');

const CLOUDS = { 'us-1': 'https://api.crowdstrike.com', 'us-2': 'https://api.us-2.crowdstrike.com', 'eu-1': 'https://api.eu-1.crowdstrike.com', 'gov-1': 'https://api.laggar.gcw.crowdstrike.com' };
const tokens = new Map();
const baseOf = (cfg) => { const c = String(cfg.cloud || 'us-1').trim().toLowerCase(); return (CLOUDS[c] || (/^https?:\/\//.test(c) ? c : 'https://' + c)).replace(/\/+$/, ''); };

async function token(cfg) {
  if (!cfg.clientId || !cfg.clientSecret) throw new Error('Informe o Client ID e o Client secret da API do CrowdStrike.');
  const key = baseOf(cfg) + cfg.clientId; const t = tokens.get(key);
  if (t && t.secret === cfg.clientSecret && t.exp > Date.now() + 60000) return t.token;
  let j;
  try { j = await (await U.request(baseOf(cfg) + '/oauth2/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' }, body: new URLSearchParams({ client_id: cfg.clientId, client_secret: cfg.clientSecret }).toString() })).json(); }
  catch (e) { if (e.status === 401 || e.status === 403) throw new Error(`CrowdStrike recusou a chave da API (${e.status}): confira o Client ID, o secret e a nuvem (us-1, us-2, eu-1…).`); throw e; }
  tokens.set(key, { token: j.access_token, secret: cfg.clientSecret, exp: Date.now() + (Number(j.expires_in) || 1799) * 1000 });
  return j.access_token;
}
const get = async (cfg, path) => (await U.request(baseOf(cfg) + path, { headers: { authorization: 'Bearer ' + (await token(cfg)), accept: 'application/json' }, timeout: 120000 })).json();

async function test(cfg) {
  const v = await get(cfg, "/spotlight/queries/vulnerabilities/v1?limit=1&filter=" + encodeURIComponent("status:['open','reopen']"));
  const hosts = await get(cfg, '/devices/queries/devices/v1?limit=1').catch(() => null);
  const n = v.meta && v.meta.pagination && v.meta.pagination.total;
  const h = hosts && hosts.meta && hosts.meta.pagination ? hosts.meta.pagination.total : null;
  return { message: `Conectado ao CrowdStrike Falcon — ${n ?? '?'} vulnerabilidade(s) aberta(s)${h != null ? ` em ${h} sensor(es)` : ''}` };
}

async function pull(cfg) {
  const grp = String(cfg.hostGroup || '').toLowerCase();
  const list = []; let after = ''; const hosts = new Set();
  for (let n = 0; n < 40; n++) {
    const j = await get(cfg, '/spotlight/combined/vulnerabilities/v1?limit=5000&facet=cve&facet=host_info&facet=remediation&filter=' + encodeURIComponent("status:['open','reopen']") + (after ? '&after=' + encodeURIComponent(after) : ''));
    for (const r of j.resources || []) {
      const c = r.cve || {}; const hi = r.host_info || {}; const host = hi.hostname || r.aid || '';
      if (grp && !String(host).toLowerCase().includes(grp) && !(hi.groups || []).some((g) => String(g.name || g).toLowerCase().includes(grp))) continue;
      hosts.add(host);
      const rem = ((r.remediation && r.remediation.entities) || []).map((x) => x.action || x.title).filter(Boolean)[0] || '';
      list.push({ cve: c.id, title: c.description ? String(c.description).slice(0, 160) : '', severity: c.severity, cvss: c.base_score, host,
        pkg: (r.apps || []).map((a) => a.product_name_version).filter(Boolean).slice(0, 2).join(', '), fix: rem });
    }
    after = j.meta && j.meta.pagination && j.meta.pagination.after;
    if (!after || !(j.resources || []).length) break;
  }
  const sh = V.aggregate(list, 'CrowdStrike Falcon');
  return [{ kind: 'vulns', name: 'CrowdStrike', summary: Object.assign({ periodLabel: 'estado atual', agents: hosts.size }, sh.summary), sheets: { vulns: sh } }];
}

module.exports = { label: 'CrowdStrike Falcon', test, pull, baseOf };
