/* ═══ Conector: storages físicos via SNMP (Dell, Seagate, Synology, QNAP, TrueNAS) ═══
 * Config (por cliente):
 *   { devices: 'um por linha: endereço ; nome ; comunidade ; localidade ; fabricante', layout: '2' (sem layout: linhas antigas),
 *     community: 'public' (padrão de todos), version: '2c' | '1', port: 161, timeout: 2500 }
 * O fabricante é detectado pelo sysObjectID / sysDescr (ou informado na linha: dell, seagate, synology, qnap, truenas).
 * Cada fabricante tem um perfil com as MIBs dele; o que não existir no modelo fica em branco e a
 * capacidade cai para a HOST-RESOURCES-MIB (hrStorage), que quase todos expõem.
 * Resultado: um resumo por equipamento (capacidade, uso, pontos de atenção) — o bloco "Storage On-Premises —
 * Saúde e capacidade" do book — e a planilha "Storage físico (SNMP)".
 */
const snmp = require('./snmp-client');

const VENDORS = { dell: 'Dell', seagate: 'Seagate', synology: 'Synology', qnap: 'QNAP', truenas: 'TrueNAS', other: 'Outro' };
const SYS = { descr: '1.3.6.1.2.1.1.1.0', objectId: '1.3.6.1.2.1.1.2.0', name: '1.3.6.1.2.1.1.5.0', location: '1.3.6.1.2.1.1.6.0' };
const HR = '1.3.6.1.2.1.25.2.3.1'; // hrStorageEntry: 2 tipo, 3 descrição, 4 unidade, 5 tamanho, 6 usado
const FCMGMT = '1.3.6.1.3.94.1'; // FIBRE-CHANNEL-MGMT-MIB: PowerVault ME4/ME5, Seagate Exos/AssuredSAN

/** Campos de cada linha. layout '2' (atual): endereço ; nome ; comunidade ; localidade ; fabricante.
 *  Sem layout (configurações antigas): endereço ; nome ; localidade ; fabricante ; comunidade. */
const FIELDS = { 1: ['host', 'name', 'local', 'vendor', 'community'], 2: ['host', 'name', 'community', 'local', 'vendor'] };
const layoutOf = (l) => (String(l) === '2' ? 2 : 1);
/** Separa uma linha por ";", "|" ou tab; sem eles, por ":" (ex.: "10.0.0.5 : NAS-01 : comunidade : Matriz").
 *  Um endereço IPv6 sozinho na linha fica inteiro (com outros campos, use ";"). */
function splitLine(l) {
  if (/[;|\t]/.test(l)) return l.split(/\s*[;|\t]\s*/);
  if (/^[0-9a-f:.]+$/i.test(l) && (l.match(/:/g) || []).length >= 2) return [l]; // IPv6
  return l.split(/\s*:\s*/);
}
const lines = (text) => String(text || '').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
/** Linhas → [{ host, name, local, vendor, community }]. Linhas com # são comentário. */
function parseDevices(text, layout) {
  const F = FIELDS[layoutOf(layout)];
  return lines(text).map((l) => {
    const p = splitLine(l); const o = {}; F.forEach((k, i) => (o[k] = String(p[i] || '').trim()));
    const v = o.vendor.toLowerCase().replace(/[^a-z]/g, '');
    return { host: o.host, name: o.name, local: o.local, vendor: VENDORS[v] ? v : (/freenas/.test(v) ? 'truenas' : ''), community: o.community };
  }).filter((d) => d.host);
}
/** Troca a comunidade de cada linha por MASK (o navegador não recebe as comunidades, como a padrão). */
function maskDevices(text, layout, MASK) {
  const ci = FIELDS[layoutOf(layout)].indexOf('community');
  return String(text || '').split(/\r?\n/).map((l) => {
    const t = l.trim(); if (!t || t.startsWith('#')) return l;
    const p = splitLine(t); if (!String(p[ci] || '').trim()) return l;
    p[ci] = MASK; return p.join(' ; ');
  }).join('\n');
}
/** Ao salvar: a comunidade que veio mascarada volta a ser a gravada para o mesmo endereço (de qualquer layout). */
function unmaskDevices(text, layout, oldText, oldLayout, MASK) {
  const ci = FIELDS[layoutOf(layout)].indexOf('community');
  // por endereço, na ordem em que aparecem (o mesmo endereço pode estar em mais de uma linha)
  const old = new Map();
  parseDevices(oldText, oldLayout).forEach((d) => { if (!old.has(d.host)) old.set(d.host, []); old.get(d.host).push(d.community); });
  const seen = new Map();
  return String(text || '').split(/\r?\n/).map((l) => {
    const t = l.trim(); if (!t || t.startsWith('#')) return l;
    const p = splitLine(t); const host = String(p[0] || '').trim();
    const n = seen.get(host) || 0; seen.set(host, n + 1);
    if (String(p[ci] || '').trim() !== MASK) return l;
    const list = old.get(host) || [];
    p[ci] = list[Math.min(n, list.length - 1)] || ''; return p.join(' ; ');
  }).join('\n');
}

function detect(objectId, descr) {
  const o = String(objectId || ''); const d = String(descr || '');
  if (o.startsWith('1.3.6.1.4.1.6574') || /synology|diskstation|rackstation/i.test(d)) return 'synology';
  if (/^1\.3\.6\.1\.4\.1\.(24681|55062)/.test(o) || /qnap|\bqts\b|quts/i.test(d)) return 'qnap';
  if (o.startsWith('1.3.6.1.4.1.50536') || /truenas|freenas|ixsystems/i.test(d)) return 'truenas';
  if (/seagate|exos|assuredsan|dot ?hill/i.test(d)) return 'seagate';
  if (/^1\.3\.6\.1\.4\.1\.(674|12740|1981)\b/.test(o) || /dell|equallogic|compellent|powervault|powerstore|unity|vnx|emc/i.test(d)) return 'dell';
  return 'other';
}

const TB = 1e12;
const fmtBytes = (n) => (n == null ? '' : n >= TB ? (Math.round((n / TB) * 100) / 100).toLocaleString('pt-BR') + ' TB' : (Math.round((n / 1e9) * 10) / 10).toLocaleString('pt-BR') + ' GB');
/** "1.79 TB" / "512 GB" (QNAP) → bytes */
function parseSize(s) {
  const m = String(s || '').replace(',', '.').match(/([\d.]+)\s*([KMGTP])?i?B/i);
  if (!m) return null;
  return parseFloat(m[1]) * ({ K: 1e3, M: 1e6, G: 1e9, T: 1e12, P: 1e15 }[(m[2] || '').toUpperCase()] || 1);
}

/** Capacidade pela HOST-RESOURCES-MIB: discos fixos / de rede, sem memória, swap e pseudo-sistemas de arquivos. */
async function hrCapacity(s, filter) {
  const t = await s.table(HR, [2, 3, 4, 5, 6]);
  const vols = Object.values(t).filter((r) => r[5] > 0 && /\.25\.2\.1\.(4|10)$/.test(String(r[2] || '')) && !/^\/(boot|dev|proc|sys|run|tmp|var\/run|snap)|tmpfs|devfs|swap|memory|^\/$/i.test(String(r[3] || '')))
    .filter((r) => !filter || filter(String(r[3] || '')));
  if (!vols.length) return null;
  const cap = vols.reduce((n, r) => n + r[5] * (r[4] || 1), 0); const used = vols.reduce((n, r) => n + (r[6] || 0) * (r[4] || 1), 0);
  return { capacity: cap, used, volumes: vols.map((r) => String(r[3])) };
}

// ── Perfis por fabricante: devolvem { model, firmware, firmwareUpdate, capacity, used, issues: [{ sev:'warn'|'crit', text }] } ──
const PROFILES = {
  async synology(s) {
    const B = '1.3.6.1.4.1.6574';
    const g = await s.get([`${B}.1.1.0`, `${B}.1.3.0`, `${B}.1.4.1.0`, `${B}.1.4.2.0`, `${B}.1.5.1.0`, `${B}.1.5.3.0`, `${B}.1.5.4.0`]);
    const out = { model: g[`${B}.1.5.1.0`] || '', firmware: g[`${B}.1.5.3.0`] || '', firmwareUpdate: g[`${B}.1.5.4.0`] === 1, issues: [] };
    if (g[`${B}.1.1.0`] === 2) out.issues.push({ sev: 'crit', text: 'status do sistema com falha' });
    if (g[`${B}.1.3.0`] === 2) out.issues.push({ sev: 'crit', text: 'fonte de alimentação com falha' });
    if (g[`${B}.1.4.1.0`] === 2 || g[`${B}.1.4.2.0`] === 2) out.issues.push({ sev: 'warn', text: 'ventilador com falha' });
    const DISK = { 4: 'partição do sistema com falha', 5: 'com falha' };
    for (const d of Object.values(await s.table(`${B}.2.1.1`, [2, 5]))) if (DISK[d[5]]) out.issues.push({ sev: 'crit', text: `${d[2] || 'disco'} ${DISK[d[5]]}` });
    const raids = Object.values(await s.table(`${B}.3.1.1`, [2, 3, 4, 5]));
    for (const r of raids) {
      if (r[3] === 11) out.issues.push({ sev: 'crit', text: `${r[2] || 'RAID'} degradado` });
      else if (r[3] === 12) out.issues.push({ sev: 'crit', text: `${r[2] || 'RAID'} com falha (crashed)` });
      else if (r[3] > 1 && r[3] < 11) out.issues.push({ sev: 'warn', text: `${r[2] || 'RAID'} em manutenção (reparo/expansão)` });
    }
    const withSize = raids.filter((r) => r[5] > 0);
    if (withSize.length) { out.capacity = withSize.reduce((n, r) => n + r[5], 0); out.used = out.capacity - withSize.reduce((n, r) => n + (r[4] || 0), 0); }
    else Object.assign(out, await hrCapacity(s, (d) => /^\/volume/i.test(d)));
    return out;
  },
  async qnap(s) {
    const B = '1.3.6.1.4.1.24681.1.2';
    const g = await s.get([`${B}.12.0`]);
    const out = { model: g[`${B}.12.0`] || '', issues: [] };
    const vols = Object.values(await s.table(`${B}.17.1`, [2, 4, 5, 6]));
    for (const v of vols) {
      const st = String(v[6] || '');
      if (st && !/ready|normal|good|ok/i.test(st)) out.issues.push({ sev: /degrad|fail|error|crash|abnormal/i.test(st) ? 'crit' : 'warn', text: `${v[2] || 'volume'}: ${st}` });
    }
    const sized = vols.map((v) => ({ cap: parseSize(v[4]), free: parseSize(v[5]) })).filter((v) => v.cap);
    if (sized.length) { out.capacity = sized.reduce((n, v) => n + v.cap, 0); out.used = out.capacity - sized.reduce((n, v) => n + (v.free || 0), 0); }
    for (const d of Object.values(await s.table(`${B}.11.1`, [2, 4, 7]))) {
      const smart = String(d[7] || '');
      if (d[4] === -9 || /abnormal|bad|error|fail/i.test(smart)) out.issues.push({ sev: 'crit', text: `${d[2] || 'disco'} com defeito${smart ? ` (SMART ${smart})` : ''}` });
      else if (d[4] === -6 || /warn/i.test(smart)) out.issues.push({ sev: 'warn', text: `${d[2] || 'disco'} com alerta${smart ? ` (SMART ${smart})` : ''}` });
    }
    if (!out.capacity) Object.assign(out, await hrCapacity(s));
    return out;
  },
  async truenas(s) {
    const E = '1.3.6.1.4.1.50536.1.1.1.1'; // zpoolEntry
    const HEALTH = ['online', 'degradado', 'com falha (faulted)', 'offline', 'indisponível', 'removido'];
    const t = await s.table(E, [2, 3, 4, 5, 7]);
    const pools = Object.values(t).filter((p) => p[2]);
    const out = { model: 'TrueNAS', issues: [] };
    // FREENAS-MIB antiga: 3 unidade, 4 tamanho, 5 usado, 7 saúde · TRUENAS-MIB: 3 saúde (sem tamanho)
    const old = pools.some((p) => p[7] != null);
    for (const p of pools) {
      const h = old ? p[7] : p[3];
      const txt = typeof h === 'number' ? HEALTH[h] : String(h || '').toLowerCase();
      if (txt && !/^online$/.test(txt)) out.issues.push({ sev: /degrad|fault|falha|unavail|indispon|removed|removido/.test(txt) ? 'crit' : 'warn', text: `pool ${p[2]} ${txt}` });
    }
    if (old && pools.some((p) => p[4])) { out.capacity = pools.reduce((n, p) => n + (p[4] || 0) * (p[3] || 1), 0); out.used = pools.reduce((n, p) => n + (p[5] || 0) * (p[3] || 1), 0); }
    else Object.assign(out, await hrCapacity(s, (d) => !pools.length || pools.some((p) => d === `/mnt/${p[2]}`)));
    return out;
  }
};
// os perfis de Dell/Seagate somam pontos de atenção de várias MIBs (o que o modelo não tiver vem vazio)
const merge = (a, b) => ({ model: a.model || b.model || '', firmware: a.firmware || b.firmware || '', capacity: a.capacity ?? b.capacity, used: a.used ?? b.used, issues: [...(a.issues || []), ...(b.issues || [])] });
PROFILES.dell = async (s, sys) => [await fcmgmt(s), await equallogic(s), await compellent(s), await capacityOnly(s, sys)].reduce(merge, {});
PROFILES.seagate = async (s, sys) => [await fcmgmt(s), await capacityOnly(s, sys)].reduce(merge, {});
PROFILES.other = PROFILES.seagate;

async function capacityOnly(s) { return (await hrCapacity(s)) || {}; }
/** PowerVault ME4/ME5 e Seagate Exos/AssuredSAN: status da unidade, sensores (bateria, fontes, temperatura, discos) e firmware. */
async function fcmgmt(s) {
  const out = { issues: [] };
  const units = Object.values(await s.table(`${FCMGMT}.6.1`, [6, 7]));
  if (!units.length) return out;
  out.model = String(units[0][7] || '');
  if (units.some((u) => u[6] === 5)) out.issues.push({ sev: 'crit', text: 'controladora/unidade com falha' });
  else if (units.some((u) => u[6] === 4)) out.issues.push({ sev: 'warn', text: 'unidade com alerta' });
  for (const x of Object.values(await s.table(`${FCMGMT}.8.1`, [3, 4]))) {
    if (x[4] === 5) out.issues.push({ sev: 'crit', text: `${x[3] || 'sensor'} com falha` });
    else if (x[4] === 4) out.issues.push({ sev: 'warn', text: `${x[3] || 'sensor'} com alerta` });
  }
  const revs = Object.values(await s.table(`${FCMGMT}.7.1`, [3])).map((r) => r[3]).filter(Boolean);
  if (revs.length) out.firmware = String(revs[0]);
  return out;
}
/** Dell EqualLogic (PS Series): saúde do membro, capacidade (MB) e discos. */
async function equallogic(s) {
  const B = '1.3.6.1.4.1.12740';
  const out = { issues: [] };
  const st = Object.values(await s.table(`${B}.2.1.10.1`, [1, 2]));
  if (!st.length) return out;
  out.model = 'EqualLogic';
  out.capacity = st.reduce((n, r) => n + (r[1] || 0) * 1e6 * 1.048576, 0); out.used = st.reduce((n, r) => n + (r[2] || 0) * 1e6 * 1.048576, 0);
  for (const h of Object.values(await s.table(`${B}.2.1.5.1`, [1]))) {
    if (h[1] === 3) out.issues.push({ sev: 'crit', text: 'saúde do membro crítica' }); else if (h[1] === 2) out.issues.push({ sev: 'warn', text: 'saúde do membro com alerta' });
  }
  const disks = await s.walk(`${B}.3.1.1.1.8`);
  disks.forEach(([o, v]) => {
    const slot = o.split('.').pop();
    if (v === 3) out.issues.push({ sev: 'crit', text: `disco ${slot} com falha` });
    else if (v === 7 || v === 9) out.issues.push({ sev: 'warn', text: `disco ${slot} com histórico de falhas` });
  });
  return out;
}
/** Dell Compellent (SC Series): status global do Storage Center. */
async function compellent(s) {
  const g = await s.get(['1.3.6.1.4.1.674.11000.2000.500.1.2.6.0']);
  const v = g['1.3.6.1.4.1.674.11000.2000.500.1.2.6.0'];
  if (v == null) return { issues: [] };
  return { model: 'Compellent', issues: v >= 5 ? [{ sev: 'crit', text: 'status global crítico' }] : v === 4 ? [{ sev: 'warn', text: 'status global com alerta' }] : [] };
}

/** Consulta um equipamento. */
async function device(dev, cfg) {
  const s = snmp.session({ host: dev.host, port: cfg.port, community: dev.community || cfg.community, version: cfg.version, timeout: cfg.timeout });
  try {
    const sys = await s.get(Object.values(SYS));
    if (Object.values(sys).every((v) => v == null)) throw new Error(`${dev.host} respondeu sem dados do sistema (comunidade sem acesso?).`);
    const vendor = dev.vendor || detect(sys[SYS.objectId], sys[SYS.descr]);
    const p = await PROFILES[vendor](s, sys);
    const descr = String(sys[SYS.descr] || '').split(/\r?\n/)[0].slice(0, 80);
    const capacity = p.capacity > 0 ? p.capacity : null; const used = capacity != null && p.used != null ? Math.max(0, p.used) : null;
    return {
      host: dev.host, name: dev.name || String(sys[SYS.name] || '') || dev.host, local: dev.local || String(sys[SYS.location] || ''),
      vendor: VENDORS[vendor], model: p.model || descr, firmware: p.firmware || '', firmwareUpdate: !!p.firmwareUpdate,
      capacity, used, pct: capacity ? Math.round((used / capacity) * 1000) / 10 : null,
      issues: (p.issues || []).filter((x, i, a) => a.findIndex((y) => y.text === x.text) === i)
    };
  } finally { s.close(); }
}

async function pool(list, n, fn) { const out = []; let i = 0; await Promise.all(Array.from({ length: Math.min(n, list.length) }, async () => { while (i < list.length) { const k = i++; out[k] = await fn(list[k]); } })); return out; }

/** Mesma regra do bloco do book: crítico (falha ou uso ≥ 90%), hardware (alerta), capacidade (uso ≥ 80%) ou OK. */
function classOf(d) {
  if ((d.issues || []).some((x) => x.sev === 'crit') || d.pct >= 90) return 'crit';
  if ((d.issues || []).some((x) => x.sev === 'warn')) return 'hw';
  if (d.pct >= 80) return 'cap';
  return 'ok';
}
const SITUACAO = { ok: 'OK', cap: 'Atenção', hw: 'Atenção', crit: 'Crítico' };

async function test(cfg) {
  const devs = parseDevices(cfg.devices, cfg.layout);
  if (!devs.length) throw new Error('Informe ao menos um storage (um por linha: endereço ; nome ; comunidade ; localidade ; fabricante).');
  const res = await pool(devs, 6, async (d) => {
    const s = snmp.session({ host: d.host, port: cfg.port, community: d.community || cfg.community, version: cfg.version, timeout: cfg.timeout, retries: 0 });
    try { const g = await s.get([SYS.descr, SYS.objectId]); return { ok: true, txt: `${d.name || d.host}: ${VENDORS[d.vendor || detect(g[SYS.objectId], g[SYS.descr])]}` }; }
    catch (e) { return { ok: false, txt: `${d.name || d.host}: ${e.message}` }; } finally { s.close(); }
  });
  const ok = res.filter((r) => r.ok);
  if (!ok.length) throw new Error(res.map((r) => r.txt).join(' · '));
  return { message: `${ok.length} de ${res.length} storage(s) respondendo — ${res.map((r) => (r.ok ? '✓ ' : '✕ ') + r.txt).join(' · ')}` };
}

async function pull(cfg, kind, opts = {}) {
  const devs = parseDevices(cfg.devices, cfg.layout);
  if (!devs.length) throw new Error('Nenhum storage configurado na conexão SNMP.');
  const warnings = [];
  const got = (await pool(devs, 4, async (d) => { try { return await device(d, cfg); } catch (e) { warnings.push({ kind: 'warning', message: `${d.name || d.host}: ${e.message}` }); return null; } })).filter(Boolean);
  if (!got.length) throw new Error(warnings.map((w) => w.message).join(' · '));
  got.forEach((d) => (d.cls = classOf(d)));
  const rows = got.map((d) => ({
    'Storage': d.name, 'Localidade': d.local, 'Fabricante': d.vendor, 'Modelo': d.model, 'Endereço': d.host,
    'Capacidade': fmtBytes(d.capacity), 'Utilizado': fmtBytes(d.used), 'Uso (%)': d.pct == null ? '' : String(d.pct).replace('.', ',') + '%',
    'Situação': SITUACAO[d.cls], 'Pontos de atenção': d.issues.map((x) => x.text).join('; ') + (d.firmwareUpdate ? (d.issues.length ? '; ' : '') + 'atualização de firmware disponível' : ''), 'Firmware': d.firmware
  }));
  const fetchedAt = new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });
  return [{ kind: 'storage-health', name: 'Storage físico (SNMP)', summary: { devices: got, fetchedAt, periodLabel: '' },
    sheets: { storage: { kind: 'raw', name: 'Storage físico (SNMP)', fields: Object.keys(rows[0]), rows } } }, ...warnings];
}

module.exports = { label: 'Storage físico (SNMP)', test, pull, parseDevices, maskDevices, unmaskDevices, splitLine, detect, classOf, parseSize, _device: device };
