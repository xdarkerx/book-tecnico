/* ═══ Testes de regras do front que não dependem do navegador (bloco Cloud Security Score) ═══
 * Carrega js/blocks/score.js num contexto com um BT mínimo e confere as conversões
 * usadas pela sincronização (API) e pelo ZIP.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

let passed = 0;
const ok = (msg) => { passed++; console.log('  ✓ ' + msg); };

const defs = {};
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const BT = { h: () => ({}), esc };
const load = (f, dir = 'blocks') => vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'js', dir, f), 'utf8'), { window: { BT }, btoa, unescape, encodeURIComponent });
load('registry.js'); // registro real (titleHtml, wordText…)
const B = BT.blocks;
const register = B.register; B.register = (t, d) => { defs[t] = d; register(t, d); };
load('charts.js', 'core'); BT.core = { utils: { debounce: (f) => f } }; BT.on = () => () => {};
load('chart.js'); // gráficos do comparativo e dos riscos
BT.data = BT.data || {}; load('levels.js', 'data'); // severidades: lista única
load('score-scale.js'); // escala do Security Score (0–100% ou de X até Y)
load('score.js');
load('topology-icons.js'); load('topology.js');
BT.editor = {}; BT.data = BT.data || {};
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'editor', 'transfer.js'), 'utf8'), { window: Object.assign({ BT }, { crypto: globalThis.crypto }), crypto: globalThis.crypto, btoa, atob, TextEncoder, TextDecoder, Uint8Array });

// ── Comparativo mensal: onde está cada métrica, o que compara e o que entrou/saiu ──
{
  const J = (x) => JSON.parse(JSON.stringify(x));
  load('compare.js');
  const C = defs.compare;
  const book = (hosts) => ({ groups: [{ title: 'OCI', sections: [{ title: 'Servidores', blocks: [
    { type: 'kpi', data: { items: [{ label: 'Servidores', value: String(hosts.length), sub: 'instâncias' }] } },
    { type: 'table', data: { title: '', columns: [{ name: 'Hostname' }, { name: 'IP' }], rows: hosts.map((x) => [x, '10.0.0.1']) } }] }] }] });
  const prev = C.metricsOf(book(['srv-a', 'srv-b', 'srv-c']));
  const rows = C.rowsOf({ prev: { metrics: prev } }, book(['srv-a', 'srv-c', 'srv-d', 'srv-e']));
  const t = rows.find((r) => r.id.startsWith('tbl:'));
  assert.deepStrictEqual(J([t.where, /Linhas da planilha \(por Hostname\)/.test(t.what), t.added, t.removed, t.diff]), ['OCI › Servidores', true, ['srv-d', 'srv-e'], ['srv-b'], 1]);
  const k = rows.find((r) => r.id.startsWith('kpi:'));
  assert.deepStrictEqual(J([k.where, k.what]), ['OCI › Servidores', 'Indicador "Servidores" — instâncias']); ok('comparativo mensal: cada linha diz onde está, o que compara e quais itens entraram e saíram');
  {
    const vazio = { groups: [{ title: 'AWS', sections: [{ title: 'Storage', blocks: [{ type: 'table', data: { title: '', columns: [{ name: 'Nome' }], rows: [['', ''], []] } }] }] }] };
    assert.deepStrictEqual(Object.keys(C.metricsOf(vazio)), []);
    const sumiu = C.rowsOf({ prev: { metrics: C.metricsOf(book(['a', 'b'])) } }, vazio).find((r) => r.id.startsWith('tbl:'));
    assert.deepStrictEqual(J([sumiu.prev, sumiu.cur]), [2, 0]); ok('comparativo mensal: planilha vazia nos dois meses não aparece para escolher (a que ficou vazia ainda compara)');
  }
  const html = C.render({ data: { prev: { label: '10/2026', metrics: prev }, showChart: false } }, { state: book(['srv-a', 'srv-c', 'srv-d', 'srv-e']) });
  assert.ok(/Onde \/ o que compara/.test(html) && /Entraram \(2\): srv-d, srv-e/.test(html) && /Saíram \(1\): srv-b/.test(html)); ok('comparativo mensal: tabela do book com "Onde / o que compara" e a lista do que entrou e saiu');

  { // verde/vermelho: aumentar alerta, falha ou custo é ruim; aumentar o que foi corrigido é bom
    const row = (label, a, b) => ({ label, prev: a, cur: b }), rowsM = [row('Alertas', 5, 9), row('Servidores', 5, 9), row('Falhas de backup', 9, 5), row('Vulnerabilidades corrigidas', 1, 2), row('Custo', 1, 2), row('Zero', 0, 4), row('Igual', 3, 3)];
    const cr = BT.blocks.compareRows({ prev: { label: '10/2026', metrics: {} }, manual: rowsM }, { groups: [], meta: {} });
    assert.deepStrictEqual(J(cr.rows.map((r) => r.tone)), ['bad', 'good', 'good', 'good', 'bad', 'good', 'flat']);
    const by = BT.blocks.compareRows({ order: 'change', tones: 'flat', prev: { label: 'x', metrics: {} }, manual: rowsM }, { groups: [], meta: {} }).rows;
    assert.deepStrictEqual(J([by[0].label, by[by.length - 1].label, by.every((r) => r.tone === 'flat')]), ['Zero', 'Igual', true]);
    const pk = { tone: { 'tbl:x': 'down' }, tones: 'flat', prev: { label: 'x', metrics: {} }, manual: [Object.assign(row('Alertas', 5, 9), { tone: 'up' }), Object.assign(row('Servidores', 5, 9), { tone: 'down' }), Object.assign(row('Hosts', 5, 9), { tone: 'flat' }), row('Links', 5, 9)] };
    assert.deepStrictEqual(J(BT.blocks.compareRows(pk, { groups: [], meta: {} }).rows.map((r) => r.tone)), ['good', 'bad', 'flat', 'flat']); ok('comparativo mensal: a cor escolhida na linha vem antes do automático e de "uma cor só"');
    const tb = (n) => ({ meta: { mes: '11', ano: '2026' }, groups: [{ title: 'OCI', sections: [{ title: 'Srv', blocks: [{ type: 'table', data: { title: 'VMs', columns: ['Host'], rows: Array.from({ length: n }, (_, i) => ['h' + i]) } }] }] }] });
    const sy = { tone: { 'tbl:OCI/Srv/VMs': 'down' }, prev: { label: '10/2026', metrics: J(C.metricsOf(tb(2))) } };
    assert.deepStrictEqual([3, 9, 1].map((n) => BT.blocks.compareRows(sy, tb(n)).rows[0].tone), ['bad', 'bad', 'good']); ok('comparativo mensal: a cor escolhida na métrica continua valendo quando a sincronização troca os dados');
    assert.ok(/1\.464/.test(C.render({ data: { prev: { label: 'x', metrics: {} }, showChart: false, manual: [row('Hosts', 1420, 1464)] } }, { state: { groups: [], meta: {} } }))); ok('comparativo mensal: cor pelo sentido da mudança, maior mudança primeiro e milhar com ponto');
  }

  // campos adicionais: contas sobre as planilhas, calculadas nos dois books
  assert.deepStrictEqual(J(['100 GB', '2 TB', '1,5 TB', '512 MB', '42', '', 'abc'].map((x) => C.numOf(x))), [100, 2000, 1500, 0.512, 42, null, null]);
  const vms = (list) => ({ groups: [{ title: 'OCI', sections: [{ title: 'Servidores', blocks: [{ type: 'table', data: { title: 'VMs', columns: [{ name: 'Hostname' }, { name: 'Status' }, { name: 'SO' }, { name: 'Disco' }, { name: 'Compartimento' }],
    rows: list } }] }] }] });
  const nov = vms([['a', 'Ligado', 'Windows Server 2019', '100 GB', 'PRD'], ['b', 'Desligado', 'Oracle Linux 9', '1 TB', 'DEV']]);
  const dez = vms([['a', 'Ligado', 'Windows Server 2022', '100 GB', 'PRD'], ['b', 'Desligado', 'Oracle Linux 9', '1 TB', 'DEV'], ['c', 'Desligado', 'Windows Server 2022', '50 GB', 'HML']]);
  const tk = C.tablesOf(dez)[0].key;
  const custom = [
    { id: 'f1', label: '', table: tk, op: 'countIf', col: 'Status', match: 'eq', value: 'desligado' },
    { id: 'f2', label: 'VMs Windows', table: tk, op: 'countIf', col: 'SO', match: 'contains', value: 'windows' },
    { id: 'f3', label: '', table: tk, op: 'sum', col: 'Disco' },
    { id: 'f4', label: '', table: tk, op: 'distinct', col: 'Compartimento' },
    { id: 'f5', label: '', table: 'nao/existe/x', op: 'count' }];
  const d = { prev: { label: '11/2026', metrics: C.metricsOf(nov, custom) }, custom, selected: [] };
  const cr = C.rowsOf(d, dez).filter((r) => r.custom);
  assert.deepStrictEqual(J(cr.map((r) => [r.label, r.prev, r.cur, r.diff])), [['Status = desligado', 1, 2, 1], ['VMs Windows', 1, 2, 1], ['Total de Disco', 1100, 1150, 50], ['Compartimento (diferentes)', 2, 3, 1]]);
  assert.deepStrictEqual(J([cr[2].where, cr[2].what]), ['OCI › Servidores', 'Campo adicional: soma de Disco (em GB) na planilha "VMs"']);
  // removido do bloco: some também do mês anterior
  assert.deepStrictEqual(J(C.rowsOf(Object.assign({}, d, { custom: custom.slice(1) }), dez).filter((r) => r.custom).map((r) => r.id)), ['cus:f2', 'cus:f3', 'cus:f4']);
  // o mês anterior não tinha a planilha/coluna do campo: "—" e sem contar como mudança (não "0 → 3")
  const pm = Object.assign({}, d.prev.metrics); delete pm['cus:f4'];
  const d2 = Object.assign({}, d, { prev: { label: '11/2026', metrics: pm } });
  const f4 = C.rowsOf(d2, dez).find((r) => r.id === 'cus:f4');
  assert.deepStrictEqual(J([f4.prevMissing, f4.diff]), [true, 0]);
  assert.ok(/sem dado no mês anterior/.test(C.render({ data: Object.assign({ showChart: false }, d2) }, { state: dez })));
  // resumo no singular quando muda 1 indicador
  const one = C.render({ data: { showChart: false, showTable: false, prev: { label: '11/2026', metrics: C.metricsOf(nov) } } }, { state: vms([['a', 'Ligado', 'x', '1 GB', 'P'], ['b', 'Ligado', 'x', '1 GB', 'P'], ['c', 'Ligado', 'x', '1 GB', 'P']]) });
  assert.ok(/1 de 1 indicador mudou: 1 aumentou\./.test(one), one);
  const sum = C.render({ data: { showChart: false, showTable: false, prev: { label: '11/2026', metrics: C.metricsOf(nov, custom) }, custom } }, { state: dez });
  assert.ok(/5 de 5 indicadores mudaram: 5 aumentaram\./.test(sum), sum);
  // no editor o ctx pode vir sem state: usa o book aberto
  const keep = BT.store; BT.store = Object.assign({}, keep, { state: dez });
  try { assert.deepStrictEqual(J(C.tablesOf(undefined).map((t) => [t.key, t.rows.length])), [[tk, 3]]); } finally { BT.store = keep; }
  ok('comparativo mensal: campos adicionais (contar com condição, somar com GB/TB, valores diferentes) nos dois meses, mesmo com as métricas automáticas desmarcadas');
}

// ── ZIP do baseline da OCI (CSVs do export) → mesmas planilhas da sincronização ──
{
  const J = (x) => JSON.parse(JSON.stringify(x));
  BT.importer = BT.importer || {}; load('oci-export.js', 'import');
  const X = BT.importer.ociExport;
  assert.deepStrictEqual(J([X.partOf('TEN_compute.csv'), X.partOf('TEN_network_drgs.csv'), X.partOf('pasta/TEN_X_block_volumes_backups.csv'), X.partOf('servidores.csv')]), [['TEN', 'compute'], ['TEN', 'network_drgs'], ['TEN_X', 'block_volumes_backups'], null]);
  const T0 = { tenant_name: 'ten', tenant_id: 'ocid1.tenancy.x', region_name: 'r1' };
  const csv = {
    compute: [Object.assign({ server_name: 'vm1', status: 'RUNNING', image: 'Oracle Linux 9', shape: 'VM.E4', ocpus: '2.0', memory_gb: '16.0', private_ips: '10.0.0.5, 10.0.1.5', compartment_path: 'PRD', time_created: '2026-01-02 10:00', boot_volume_b_policy: 'gold ' }, T0),
      Object.assign({ server_name: 'oke-node-1', status: 'RUNNING', compartment_path: 'K8S' }, T0)],
    block_volumes: [Object.assign({ display_name: 'dados (Block Volume)', size: '100', backup_policy: 'silver ', compartment_path: 'PRD' }, T0), Object.assign({ display_name: 'vm1 (Boot Volume)', size: '47', backup_policy: 'gold ', instance_name: 'vm1', compartment_path: 'PRD' }, T0)],
    object_storage_buckets: [Object.assign({ bucket_name: 'b1', size_gb: '2048', compartment_path: 'PRD' }, T0)],
    network_vcn: [Object.assign({ name: 'vcn1', cidrs: '10.0.0.0/16', vcn_id: 'v1', compartment_path: 'NET', internet_gateway: 'igw1', drg: 'DRG-1 + IPSEC (1)' }, T0)],
    network_subnet: [Object.assign({ vcn_id: 'v1', subnet_name: 'pub', subnet_cidr: '10.0.1.0/24', public_private: 'Public' }, T0)],
    network_drgs: [Object.assign({ name: 'DRG-1', id: 'd1' }, T0)],
    network_drg_ipsec_tunnels: [Object.assign({ ipsec_name: 'vpn1', drg_id: 'd1' }, T0), Object.assign({ ipsec_name: 'vpn1', drg_id: 'd1' }, T0)],
    block_volumes_backups: [Object.assign({ source_name: 'dados (Block Volume)', backup_type: 'INCREMENTAL', schedule_type: 'SCHEDULED', time_created: '2026-11-05 03:00', expiration_time: '2026-12-05 03:00', compartment_path: 'PRD' }, T0),
      Object.assign({ source_name: 'velho', time_created: '2026-09-05 03:00' }, T0)],
    security_cloud_guards: [Object.assign({ name: 'alvo-root', target_resource_type: 'COMPARTMENT', target_resource_name: 'root', target_detector_recipes: 'OCI Configuration Detector Recipe', lifecycle_state: 'ACTIVE', compartment_path: '/', time_created: '2025-03-01 10:00' }, T0)],
    all_resources: [Object.assign({ resource_type: 'Instance', resource_name: 'vm1', compartment_path: 'PRD' }, T0)]
  };
  const res = X.toResults(csv, { from: '2026-11-01', to: '2026-11-30', backupMode: 'both' });
  const by = (k) => res.find((r) => r.kind === k);
  assert.deepStrictEqual(J(res.map((r) => r.kind)), ['tenant', 'servers', 'storage', 'network', 'topology', 'backup', 'security', 'baseline']);
  assert.deepStrictEqual(J([by('security').rows[0]['Alvo'], by('security').rows[0]['Tipo do alvo'], by('security').rows[0]['Estado'], by('security').rows[0]['Criado em']]), ['alvo-root', 'COMPARTMENT', 'ACTIVE', '2025-03-01']); ok('ZIP do baseline da OCI: Cloud Guard (alvos) vira planilha da seção Segurança');
  assert.deepStrictEqual(J([by('tenant').rows[0].Tenancy, by('servers').rows[0]['Private IP'], by('servers').rows[0].OCPUs, by('servers').rows[1]['Gerenciado por']]), ['ten', '10.0.0.5', '2', 'Cluster OKE']);
  assert.deepStrictEqual(J(by('storage').rows.map((r) => [r['Display Name'], r['Volume Type'], r['Size in GBs']])), [['dados', 'Block Volume', '100 GB'], ['vm1', 'Boot Volume', '47 GB'], ['b1', 'Object Storage', '2 TB']]);
  const tp = by('topology').topology;
  assert.deepStrictEqual(J([tp.networks[0].subnets[0].public, tp.hubs[0].name, tp.links.map((l) => l.type).sort()]), [true, 'DRG-1', ['attach', 'internet', 'vpn']]);
  const bk = by('backup').rows;
  assert.deepStrictEqual(J(bk.map((r) => r.Item)), ['Silver (padrão Oracle)', 'Gold (padrão Oracle)', 'dados (Block Volume)']); ok('ZIP do baseline da OCI: CSVs viram as planilhas da sincronização (tenant, servidores, storage, redes + topologia, backup do mês, baseline)');
  assert.deepStrictEqual(J(X.toResults(csv, { backupMode: 'policies' }).find((r) => r.kind === 'backup').rows.length), 2); ok('ZIP do baseline da OCI: backup segue a escolha de "só políticas" (padrão da sincronização)');
}

// ── Importação de ZIP: "não criar seção nova" deixa desmarcado o que não tem seção no book ──
{
  const J = (x) => JSON.parse(JSON.stringify(x));
  BT.importer = BT.importer || {}; load('zip-import.js', 'import');
  const Z = BT.importer.zip;
  const mk = () => [{ kind: 'data', include: true, dest: '__new__' }, { kind: 'data', include: true, dest: 'sec_1' }, { kind: 'manifest', include: true, dest: '__new__' }, { kind: 'image', include: false, dest: '__new__' }];
  assert.deepStrictEqual(J(Z.noNewSections(mk(), { zipNewSections: true }).map((i) => i.include)), [true, true, true, false]);
  const off = Z.noNewSections(mk(), { zipNewSections: false });
  assert.deepStrictEqual(J([off.map((i) => i.include), /não cria seção nova/.test(off[0].note)]), [[false, true, true, false], true]);
  assert.deepStrictEqual(J(Z.noNewSections(mk(), {}).map((i) => i.include)), [true, true, true, false]); // padrão: cria
  ok('importação de ZIP: "não criar seção nova" deixa desmarcado só o que não tem seção no book (padrão: cria)');
}

// ── ZIP do baseline da OCI: o que vem marcado segue as opções do usuário ──
(async () => {
  const J = (x) => JSON.parse(JSON.stringify(x));
  const X = BT.importer.ociExport;
  const T0 = { tenant_name: 'ten', tenant_id: 'ocid1.tenancy.x', region_name: 'r1' };
  const item = (part, rows) => ({ kind: 'data', include: true, entry: { name: `TEN_${part}.csv` }, parsed: { sheets: [{ fields: Object.keys(rows[0]), rows }] } });
  const mk = () => [item('compute', [Object.assign({ server_name: 'vm1', status: 'RUNNING' }, T0)]), item('block_volumes_backups', [Object.assign({ source_name: 'v', time_created: '2026-11-05 03:00' }, T0)]),
    item('security_cloud_guards', [Object.assign({ name: 'alvo' }, T0)]), item('limits', [Object.assign({ name: 'x' }, T0)])];
  const old = { auth: BT.auth, cloud: BT.importer.cloud, providers: BT.data.providers };
  const got = [];
  // as duas conversões começam já (as opções e o cloudItems são lidos antes do primeiro await); o resto dos testes segue em paralelo
  BT.importer.cloud = { cloudItems: async (p, results) => { got.push(results); return results.map((r) => ({ path: `OCI · ${r.name} (API)`, include: true })); } };
  BT.data.providers = Object.assign({}, BT.data.providers, { oci: { label: 'OCI' } });
  const T = { meta: { mes: '11', ano: '2026' } };
  let p1, p2;
  try {
    // padrão de fábrica: compute, backups e Cloud Guard convertidos; limits fica desmarcado
    BT.auth = { importDefaults: () => ({ backupMode: 'policies' }) };
    p1 = X.convert(mk(), T);
    // usuário desmarcou Cloud Guard e backups, e marcou "outros CSVs"
    BT.auth = { importDefaults: () => ({ backupMode: 'policies', ociExportParts: ['compute'], ociExportOthers: true }) };
    p2 = X.convert(mk(), T);
  } finally { BT.auth = old.auth; BT.importer.cloud = old.cloud; BT.data.providers = old.providers; }
  const [o1, o2] = await Promise.all([p1, p2]);
  assert.deepStrictEqual(J([got[0].map((r) => r.kind).sort(), got[0].find((r) => r.kind === 'backup').rows.length, o1.filter((i) => i.entry).map((i) => [i.entry.name, i.include])]),
    [['backup', 'security', 'servers', 'tenant'], 1, [['TEN_limits.csv', false]]]);
  // desmarcados nas opções: convertidos do mesmo jeito (planilha certa), mas desmarcados; o CSV cru sai da lista
  assert.deepStrictEqual(J([got[1].map((r) => r.kind).sort(), o2.filter((i) => i.entry).map((i) => [i.entry.name, i.include]),
    o2.filter((i) => !i.entry).map((i) => [i.path, i.include])]),
  [['servers', 'tenant'], [['TEN_limits.csv', true]],
    [['OCI · TEN · Tenancy OCI (export) (export)', true], ['OCI · TEN · Instâncias OCI (export) (export)', true], ['OCI · TEN · Backups OCI (export) (export)', false], ['OCI · TEN · Cloud Guard — alvos (export) (export)', false]]]);
  ok('ZIP do baseline da OCI: o que vem marcado segue ⚙️ Usuário › Importação padrão (padrão: VCN, recursos, compute, volumes, buckets, backups e Cloud Guard)');
})().catch((e) => { console.error(e); process.exitCode = 1; });

// ── Capacidade (Zabbix): hosts escolhidos e hosts sem média no período ──
{
  load('providers.js', 'data'); load('badges.js', 'data'); load('table.js'); load('monitor.js');
  const st = (avg, cur) => ({ avg, peak: avg, cur });
  const z = { totalHosts: 3, totalAlerts: 10, cpuHigh: 0, periodLabel: 'Out/2026', top5: [], diskIssues: [{ host: 'b', fs: 'C:', val: 95 }], topCpu: [], topMem: [],
    hosts: [{ host: 'a', cpu: st(50, 55), mem: st(70, 72), disk: null, alerts: { cpu: 1, mem: 0, disk: 0 }, total: 1 },
      { host: 'b', cpu: st(30, 30), mem: st(40, 41), disk: 95, alerts: { cpu: 0, mem: 0, disk: 6 }, total: 6 },
      { host: 'parou', cpu: st(null, 90), mem: st(null, 60), disk: null, alerts: { cpu: 3, mem: 0, disk: 0 }, total: 3 }] };
  const V = B.monitorView;
  let v = V({ z });
  assert.deepStrictEqual(v.topCpu.map((r) => r.host), ['a', 'b']); ok('capacidade: por padrão oculta das listas de CPU/memória o host sem média no período');
  v = V({ z, showNoAvg: true });
  assert.deepStrictEqual(v.topCpu.map((r) => r.host), ['parou', 'a', 'b']); ok('capacidade: opção de listar também os hosts sem média (só com a última coleta)');
  v = V({ z, hidden: ['b'] });
  assert.deepStrictEqual([v.topMem.map((r) => r.host), v.diskIssues.length, v.totalHosts, v.totalAlerts], [['a'], 0, 2, 4]); ok('capacidade: hosts desmarcados saem das listas, do disco e dos indicadores');
  const old = V({ z: { topCpu: [{ host: 'x', avg: null, cur: 5 }, { host: 'y', avg: 3, cur: 4 }], top5: [{ host: 'x' }], diskIssues: [] }, hidden: ['y'] });
  assert.deepStrictEqual([old.topCpu.length, old.top5.length], [0, 1]); ok('capacidade: relatório antigo (sem a lista de hosts) também filtra');
  assert.ok(!/parou/.test(defs.monitor.render({ data: { z } }, {}))); ok('capacidade: book não mostra o host sem média por padrão');
}

// ── Painéis de storage e backup (js/blocks/infra-panel.js) ──
{
  load('providers.js', 'data'); load('badges.js', 'data'); load('table.js'); load('panel-styles.js'); load('infra-panel.js'); load('panels-extra.js');
  { const M = (label, prev, cur, tone) => ({ label, prev: String(prev), cur: String(cur), tone }), rows = [M('Hosts', 10, 11, 'up'), M('Igual', 5, 5), M('Falhas', 2, 3, 'down'), M('Neutro', 1, 9, 'flat'), M('Alertas', 1, 9, 'down'), M('Bons', 1, 5, 'up')];
    const names = (order, tones) => BT.blocks.compareRows({ order, tones, prev: { label: 'x', metrics: {} }, manual: rows }, { groups: [], meta: {} }).rows.map((r) => r.label).join();
    assert.strictEqual(names('priority'), 'Alertas,Falhas,Neutro,Bons,Hosts,Igual'); assert.strictEqual(names('priority', 'flat'), names('priority')); assert.strictEqual(names('book'), names('priority'));
    assert.strictEqual(names('menu'), rows.map((r) => r.label).join()); assert.strictEqual(names(undefined), names('menu'));
    const html = BT.blocks.get('compare').render({ data: { look: 'destaque', order: 'priority', prev: { label: 'x', metrics: {} }, manual: rows, showChart: false } }, { state: { groups: [], meta: {} } });
    const at = ['Precisa de atenção', 'Alertas', 'Mudou', 'Neutro', 'Melhorou', 'Sem mudança', 'Igual'].map((t) => html.lastIndexOf(t)); assert.ok(at.every((x) => x > 0)); ok('comparativo mensal: ordem por prioridade (piorou, mudou, melhorou, igual)'); }
  const I = B.infra;
  assert.deepStrictEqual([I.toGB('24,16 TB'), I.toGB('797,8 GB'), I.toGB('1.234,5 GB'), I.toGB('512 MB'), I.toGB('120 GB'), I.toGB('')], [24160, 797.8, 1234.5, 0.512, 120, 0]); ok('painéis: tamanhos "24,16 TB" / "1.234,5 GB" / "512 MB" em GB');
  // Object Storage: só os buckets entram (volumes não), agrupados por compartimento
  const os = I.objectStorage([
    { 'Display Name': 'b1', 'Volume Type': 'Object Storage', 'Size in GBs': '20 TB', Region: 'sa-saopaulo-1', compartment_path: 'PRD' },
    { 'Display Name': 'b2', 'Volume Type': 'Object Storage', 'Size in GBs': '', Region: 'sa-saopaulo-1', compartment_path: 'PRD' },
    { 'Display Name': 'b3', 'Volume Type': 'Object Storage', 'Size in GBs': '500 GB', Region: 'sa-vinhedo-1', compartment_path: 'HML' },
    { 'Display Name': 'vol', 'Volume Type': 'Block Volume', 'Size in GBs': '100 GB', Region: 'sa-saopaulo-1', compartment_path: 'PRD' }], 'oci', { mes: '10', ano: '2026' });
  assert.deepStrictEqual([os.buckets.length, os.period, os.providerLabel], [3, 'Outubro 2026', 'OCI']);
  const osHtml = defs['object-storage'].render({ data: os }, { target: 'preview' });
  assert.ok(/Object Storage — Distribuição por Compartimento/.test(osHtml) && /20,50 TB/.test(osHtml) && /São Paulo \+ Vinhedo/.test(osHtml) && /PRD concentra 97,6% do volume armazenado/.test(osHtml), 'object storage');
  assert.ok(/<b>2<\/b><span>Buckets com consumo/.test(osHtml) && /<b>1<\/b><span>Buckets sem consumo/.test(osHtml)); ok('painéis: Object Storage por compartimento (buckets, volume, regiões, rosca e destaque do maior)');
  assert.strictEqual(I.objectStorage([{ 'Display Name': 'v', 'Volume Type': 'Block Volume' }], 'oci', {}), null); ok('painéis: sem buckets não cria o painel de Object Storage');
  // Backup: políticas por compartimento com agendamentos incrementais e full
  const bk = I.backup([
    { Item: 'pol-a', 'Situação': 'Política ativa', 'Frequência': 'Diário 22h (incremental); Mensal 01h (completo)', 'Região': 'sa-saopaulo-1', Compartimento: 'PRD' },
    { Item: 'pol-b', 'Situação': 'Política ativa', 'Frequência': 'Diário 23h (incremental)', 'Região': 'sa-saopaulo-1', Compartimento: 'PRD' },
    { Item: 'pol-c', 'Situação': 'Política ativa', 'Frequência': 'Semanal 02h (incremental)', 'Região': 'sa-saopaulo-1', Compartimento: 'HML' }], 'oci', { mes: '10', ano: '2026' });
  bk.look = 'classico';
  const bkHtml = defs['backup-panel'].render({ data: bk }, { target: 'preview' });
  assert.ok(/BACKUP — OCI/.test(bkHtml) && /OUTUBRO\/2026/.test(bkHtml) && /<b>3 políticas personalizadas<\/b> em <b>2 compartimentos<\/b>, com <b>4 agendamentos<\/b>: <b>3 incrementais<\/b> e <b>1 Full<\/b>/.test(bkHtml) && /Gold, Silver e Bronze/.test(bkHtml), 'backup');
  ok('painéis: Backup por compartimento (políticas, incrementais, full e resumo)');
  const bkJobs = I.backup([{ Item: 'j1', 'Situação': 'OK', Compartimento: 'PRD' }, { Item: 'j2', 'Situação': 'Falha', Compartimento: 'PRD' }], 'aws', {});
  assert.ok(/<b>2 backups<\/b> no período em <b>1 conta<\/b>: <b>1<\/b> concluído e <b>1<\/b> com falha/.test(defs['backup-panel'].render({ data: bkJobs }, {}))); ok('painéis: sem políticas, o painel de backup mostra os backups do período (concluídos e falhas)');
  // tamanhos em pt-BR e em inglês (antes "1,234.5 GB" virava 1,2 GB)
  assert.deepStrictEqual(['1,234.5 GB', '1.234,5 GB', '2.048.000 MB', '24,2 TB', '12.5 GB', '1,5 TB', '900 GiB'].map((s) => Math.round(I.toGB(s) * 10) / 10), [1234.5, 1234.5, 2048, 24200, 12.5, 1500, 900]);
  const vmFT = B.infra.fromTable.FROM['vm-panel'].build([{ name: 'a', cpu: '1,234.5', ram: '1.024,0 GB', status: 'running' }], 'aws', {});
  assert.strictEqual(vmFT.vms[0].cpu, 1234.5); assert.strictEqual(vmFT.vms[0].ram, 1024); ok('painéis: números com "." e "," nos dois formatos (pt-BR e inglês)');
  assert.strictEqual(defs['storage-health'].label, 'NAS / SAN — painel'); assert.ok(defs['storage-health'].order > defs['backup-panel'].order && defs['storage-health'].order < 80); // logo abaixo do Backup por compartimento
  assert.deepStrictEqual(['vm-panel', 'object-storage', 'backup-panel'].map((k) => defs[k].label), ['Servidores / VMs — painel', 'Object Storage — painel', 'Backup — painel']);
  assert.ok(/Servidores \/ VMs por Compartimento/.test(defs['vm-panel'].render({ data: I.vms([{ hostname: 'x', group: 'PRD' }], 'oci', {}) }, {})) && /Servidores \/ VMs por Cluster/.test(defs['vm-panel'].render({ data: I.vms([{ hostname: 'x', group: 'c1' }], 'vmware', {}) }, {})));
  ok('painéis: nomes no menu de blocos (“— painel”) e NAS / SAN logo abaixo do Backup');
  // vCenter sem nada no período: só "Sem agendamento" e snapshot → sem painel de backup
  assert.strictEqual(I.backup([{ Item: 'vCenter Server (VCSA)', 'Situação': 'Sem agendamento', 'Frequência': '—' }, { Item: 'vm1 — snapshot "x"', 'Situação': 'Snapshot (não é backup)' }, { Item: 'vCenter — agendamento 1', 'Situação': 'Desativado' }], 'vmware', {}), null);
  assert.ok(I.backup([{ Item: 'vCenter Server (VCSA)', 'Situação': 'Sem agendamento' }, { Item: 'vCenter — backup', 'Situação': 'OK' }], 'vmware', {})); ok('painéis: sem política nem backup no período não cria o painel de backup');
  // Storage On-Premises: classificação, localidades, capacidade crítica e pontos críticos
  const sh = I.storageHealth({ fetchedAt: '01/11/2026', devices: [
    { name: 'NAS-1', local: 'CENTRO', pct: 50, issues: [] },
    { name: 'NAS-2', local: 'CENTRO', pct: 85, issues: [] },
    { name: 'SAN-1', local: 'NORTE', pct: 40, issues: [{ sev: 'warn', text: 'bateria com alerta' }] },
    { name: 'SAN-<2>', local: 'NORTE', pct: 92, issues: [{ sev: 'crit', text: 'disco 13 com defeito' }], firmwareUpdate: true }] }, { mes: '10', ano: '2026' });
  const shHtml = defs['storage-health'].render({ data: sh }, { target: 'preview' });
  assert.ok(/NAS \/ SAN — Resumo/.test(shHtml) && /Outubro 2026/.test(shHtml));
  assert.ok(/Equipamentos<\/div><div class="ipn-v">4</.test(shHtml) && /Sem alerta<\/div><div class="ipn-v">1</.test(shHtml) && /Com ponto de atenção<\/div><div class="ipn-v">3</.test(shHtml) && /Críticos<\/div><div class="ipn-v">1</.test(shHtml), 'kpis');
  assert.ok(/1 OK – 1 capacidade/.test(shHtml) && /1 hardware – 1 crítico/.test(shHtml), 'localidades');
  assert.ok(/SAN-&lt;2&gt; \(NORTE\)<\/b> — 92% de utilização e disco 13 com defeito\./.test(shHtml) && !shHtml.includes('SAN-<2>'), 'pontos críticos escapados');
  assert.ok(/1 storage\(s\) com atualização de firmware disponível/.test(shHtml)); ok('painéis: Storage On-Premises (indicadores, condição por localidade, pontos críticos, firmware) com texto escapado');
  const w = defs['storage-health'].word({ data: sh }, { target: 'word' });
  assert.ok(/<table/.test(w) && /Capacidade crítica/i.test(w) && !/ipn-grid/.test(w)); ok('painéis: versão Word em tabelas');
  assert.strictEqual(defs['storage-health'].isEmpty({ data: defs['storage-health'].create() }), true); ok('painéis: bloco novo fica vazio até a sincronização');
  {
    // cada indicador e a fonte do rodapé podem ser tirados
    const bkOff = Object.assign({}, bk, { fetchedAt: '01/11/2026', show: { k_grupos: false, k_b: false } });
    const hOff = defs['backup-panel'].render({ data: bkOff }, {});
    assert.ok(/Políticas configuradas/.test(hOff) && !/Com políticas próprias/.test(hOff) && !/Full<\/div>/.test(hOff) && !/ipn-src/.test(hOff) && /--n:2/.test(hOff));
    assert.ok(/ipn-src/.test(defs['backup-panel'].render({ data: Object.assign({}, bk, { show: { fonte: true } }) }, {}))); ok('painéis: indicadores saem um a um e a fonte no rodapé só aparece se ligada (backup)');
    const shOff = defs['storage-health'].render({ data: Object.assign({}, sh, { show: { k_loc: false, k_ok: false } }) }, {});
    assert.ok(!/Localidades<\/div>/.test(shOff) && !/Sem alerta<\/div><div class="ipn-v">/.test(shOff) && /--n:3/.test(shOff));
    assert.ok(!/Localidades/.test(defs['storage-health'].word({ data: Object.assign({}, sh, { show: { k_loc: false } }) }, { target: 'word' }).split('<table')[1])); ok('painéis: indicador desligado sai também do Word');
    assert.deepStrictEqual(JSON.parse(JSON.stringify(defs['vm-panel'].kpis({ provider: 'oci' }).map((x) => x[0]))), ['cpu', 'ram', 'grupos', 'suporte']); assert.strictEqual(defs['backup-panel'].kpis(bk).length, 4);
    ok('painéis: editor lista os indicadores de cada painel');
  }
  // Servidores / VMs: ligadas/desligadas, CPU e memória a partir de "specs", SO e ciclo de vida
  const vd = I.vms([
    { hostname: 'app-1', os: 'Oracle Linux 8', status: 'Ativo', env: 'Produção', group: 'prd', suporte: 'OK', specs: '2 OCPU · 16 GB RAM' },
    { hostname: 'db-<1>', os: 'Windows Server 2012 R2', status: 'Ativo', env: 'Produção', group: 'prd', suporte: 'Sem suporte', eos: '10/2023', specs: '4 OCPU · 64 GB RAM' },
    { hostname: 'hml-1', os: 'Ubuntu 22.04', status: 'Parado', env: 'Homologação', group: 'hml', suporte: 'OK', specs: '1,5 OCPU · 8 GB RAM' }], 'oci', '2026-11');
  const vh = defs['vm-panel'].render({ data: vd }, { target: 'preview' });
  assert.ok(/Servidores \/ VMs por Compartimento/.test(vh) && !/Ligadas<\/div>/.test(vh) && !/Desligadas<\/div>/.test(vh) && /Compartimentos<\/div><div class="ipn-v">2</.test(vh) && /SO sem suporte<\/div><div class="ipn-v">1</.test(vh), 'kpis vm');
  assert.ok(/<b>3 VMs<\/b>, <b>2<\/b> ligadas e <b>1<\/b> desligada/.test(vh), 'resumo vm');
  assert.ok(/OCPUs<\/div><div class="ipn-v">7,5</.test(vh) && /VMs por compartimento/.test(vh) && /db-&lt;1&gt;/.test(vh) && !vh.includes('db-<1>'), 'cpu/compartimento/escape');
  assert.ok(/>1<\/b> sem suporte/.test(vh)); ok('painéis: Servidores / VMs (indicadores sem VMs/ligadas/desligadas, que ficam no resumo; OCPUs somadas de "specs", compartimentos, SO sem suporte, texto escapado)');
  assert.strictEqual(I.vms([], 'oci', '2026-11'), null); ok('painéis: sem VMs, o painel de servidores não é criado');
  // outras clouds: colunas da API de cada uma (AWS S3, Azure storage accounts, GCP buckets) e VMs sem CPU/memória na API
  const aws = I.objectStorage([{ Name: 's3a', 'Volume Type': 'S3 Bucket', 'Size (GiB)': '12 GB', Region: 'us-east-1' }, { Name: 'vol', 'Volume Type': 'EBS gp3', 'Size (GiB)': '100 GiB', Region: 'us-east-1a' }], 'aws', {});
  assert.deepStrictEqual([aws.buckets.length, aws.buckets[0].gb, aws.buckets[0].group], [1, 12, 'us-east-1']); ok('painéis AWS: buckets S3 com tamanho "Size (GiB)", agrupados pela região (EBS fica de fora)');
  const az = I.objectStorage([{ Name: 'stprd', Kind: 'StorageV2 · Standard_LRS', Capacity: '2 TB', Location: 'brazilsouth', 'Resource Group': 'rg-prd' }, { Name: 'disk1', Kind: 'Disco Premium_LRS', Capacity: '128 GiB', Location: 'brazilsouth', 'Resource Group': 'rg-prd' }], 'azure', {});
  assert.deepStrictEqual([az.buckets.length, az.buckets[0].gb, az.buckets[0].group], [1, 2000, 'rg-prd']); ok('painéis Azure: storage accounts entram (discos não), por resource group');
  const gc = I.objectStorage([{ Name: 'bk', Type: 'Bucket · STANDARD', Size: '5 GB', Zone: 'US', Project: 'p1' }], 'gcp', {});
  assert.deepStrictEqual([gc.buckets[0].region, gc.buckets[0].group], ['US', 'p1']); ok('painéis GCP: buckets com região (Zone) e projeto');
  const azv = defs['vm-panel'].render({ data: I.vms([{ hostname: 'vm1', os: 'Windows Server 2022', status: 'Ativo', group: 'rg-prd', specs: 'Standard_D2s_v5' }], 'azure', '2026-11') }, {});
  assert.ok(!/vCPUs<\/div>/.test(azv) && !/Memória<\/div>/.test(azv) && /Resource groups<\/div><div class="ipn-v">1</.test(azv) && /VMs por resource group/.test(azv)); ok('painel de VMs Azure: sem CPU/memória na API, esses indicadores não aparecem; agrupa por resource group');
  // painéis preenchidos pela planilha do book (recalculados a cada render)
  {
    const FT = I.fromTable;
    BT.importer = { mappers: {} };
    for (const m of ['common.js', 'servers.js']) vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'import', 'mappers', m), 'utf8'), { window: { BT } });
    const bkT = { id: 'tb1', type: 'table', data: { title: '', columns: ['Item', 'Situação', 'Ferramenta', 'Frequência', 'Retenção', 'Teste Restore'].map((name) => ({ name })), rows: [['VM-A', 'OK', 'Veeam', 'Diário', '30d', 'Sim'], ['VM-B', 'Falha', 'Veeam', 'Diário', '30d', ''], ['DB-1', 'OK', 'RMAN', 'Semanal', '', ''], ['', '', '', '', '', '']] } };
    const svT = { id: 'tb2', type: 'table', data: { title: '', columns: ['Hostname', 'IP', 'SO', 'Localização', 'Função', 'Status', 'Specs'].map((name) => ({ name })), rows: [['app-prd-1', '10.0.0.1', 'Windows Server 2012 R2', 'SP', 'App', 'Ativo', '2 OCPU / 16 GB RAM'], ['db-hml-1', '10.0.0.2', 'Oracle Linux 8', 'SP', 'DB', 'Desligado', '4 OCPU / 64 GB RAM']] } };
    const sfT = { id: 'tb3', type: 'table', data: { title: '', columns: ['Storage', 'Host', 'IP', 'Garantia', 'Serial', 'Hw Issues'].map((name) => ({ name })), rows: [['NAS-1', 'h', '1.1.1.1', '', '', 'Disco 3 com defeito'], ['NAS-2', 'h', '1.1.1.2', '', '', 'Nenhum']] } };
    const state = { meta: { mes: '10', ano: '2026' }, groups: [{ title: 'Serviços', sections: [{ id: 's1', title: 'Backup', blocks: [bkT] }, { id: 's2', title: 'Servidores', blocks: [svT] }, { id: 's3', title: 'SAN', blocks: [sfT] }] }] };
    const ctx = { target: 'web', state };
    BT.store = { state }; // isEmpty (book) não recebe ctx: usa o book aberto
    const mapB = FT.autoMap(FT.FROM['backup-panel'].fields, bkT.data.columns);
    assert.deepStrictEqual([mapB.item, mapB.group, mapB.status, mapB.freq], [0, 2, 1, 3]); ok('painel pela planilha: reconhece as colunas (Item, Ferramenta como grupo, Situação, Frequência)');
    const bkB = { type: 'backup-panel', data: { look: 'classico', show: {}, policies: [], jobs: [], fromTable: { block: 'tb1', map: mapB, provider: '' } } };
    const txt = (x) => x.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    const bh = defs['backup-panel'].render(bkB, ctx);
    assert.ok(/Backups no período 3 /.test(txt(bh)) && /Veeam/.test(bh) && /outubro.2026/i.test(bh) && !B.isEmpty(bkB), 'backup da planilha: ' + txt(bh).slice(0, 200));
    bkT.data.rows.push(['VM-C', 'OK', 'Veeam', 'Diário', '', '']);
    assert.ok(/Backups no período 4 /.test(txt(defs['backup-panel'].render(bkB, ctx)))); ok('painel pela planilha: backup (linha vazia ignorada) e recalcula quando a planilha muda');
    const vmB = { type: 'vm-panel', data: { show: {}, vms: [], fromTable: { block: 'tb2', map: FT.autoMap(FT.FROM['vm-panel'].fields, svT.data.columns), provider: 'oci' } } };
    const vh2 = defs['vm-panel'].render(vmB, ctx);
    assert.ok(/OCPUs<\/div><div class="ipn-v">6</.test(vh2) && /80,0 GB/.test(vh2) && /<b>1<\/b> ligada e <b>1<\/b> desligada/.test(vh2) && /SO sem suporte<\/div><div class="ipn-v">1</.test(vh2), 'vm da planilha: ' + vh2.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 300));
    ok('painel pela planilha: VMs com OCPUs e memória da coluna Specs, status e SO sem suporte');
    const sfB = { type: 'storage-health', data: { show: {}, devices: [], fromTable: { block: 'tb3', map: FT.autoMap(FT.FROM['storage-health'].fields, sfT.data.columns) } } };
    const sh2 = defs['storage-health'].render(sfB, ctx);
    assert.ok(/Equipamentos<\/div><div class="ipn-v">2</.test(sh2) && /Disco 3 com defeito/.test(sh2) && /Críticos<\/div><div class="ipn-v">1</.test(sh2), 'storage da planilha'); ok('painel pela planilha: storage físico (Hw Issues "Nenhum" não conta como problema)');
    assert.strictEqual(B.isEmpty({ type: 'vm-panel', data: { vms: [], fromTable: { block: 'nao-existe', map: {} } } }), true); ok('painel pela planilha: planilha apagada → painel vazio (não quebra)');
  }
  // servidores: "Inativo"/"inactive" não podem virar "Ativo" (contêm "ativo"/"active")
  BT.importer = { mappers: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'import', 'mappers', 'common.js'), 'utf8'), { window: { BT } });
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'import', 'mappers', 'servers.js'), 'utf8'), { window: { BT } });
  const st = BT.importer.mappers.servers.map({ fields: ['Hostname', 'Status'], rows: ['Inativo', 'INACTIVE', 'RUNNING', 'STOPPING', 'poweredOff', 'Ativo'].map((s, i) => ({ Hostname: 'h' + i, Status: s })) }, 'oci').map((x) => x.status);
  assert.deepStrictEqual(st, ['Inativo', 'Inativo', 'Ativo', 'Desligado', 'Desligado', 'Ativo']); ok('servidores: status Inativo/INACTIVE/STOPPING não viram "Ativo"');
  // gráfico de colunas: rótulos inclinados não saem pela esquerda (ex.: "Backups de volume" cortado no export)
  for (const W of [640, 360]) {
    const sv = BT.charts.svg({ kind: 'column', labels: ['Backups de volume', 'NSGs', 'Block Volumes', 'Instâncias', 'Boot Volumes', 'Security Lists', 'Autonomous DB', 'IPs Públicos'], series: [{ name: 'a', values: [3, 1, 2, 4, 4, 2, 1, 3] }, { name: 'b', values: [4, 1, 2, 4, 4, 2, 1, 3] }], width: W, height: 260 });
    const m = sv.match(/translate\(([\d.]+),[\d.]+\) rotate\(-35\)[^>]*>([^<]+)</);
    assert.ok(m && Number(m[1]) - m[2].length * 5.2 * Math.cos((35 * Math.PI) / 180) >= 0, 'rótulo cortado em ' + W + 'px: ' + (m && m[1]));
  }
  ok('gráfico de colunas: rótulo inclinado mais longo cabe à esquerda (640px e 360px)');
  // novos tipos de gráfico (v7.7): todos geram SVG válido, sem NaN, com o que se espera de cada um
  {
    const L = ['Jan', 'Fev', 'Mar', 'Abr'], S2 = [{ name: 'A', values: [3, 5, '2,5', 7] }, { name: 'B', values: [1, 2, 4, 0] }];
    const kinds = BT.charts.KINDS.map((k) => k[0]);
    ['area', 'stacked', 'stacked100', 'combo', 'gauge', 'treemap', 'radar'].forEach((k) => assert.ok(kinds.includes(k), 'falta ' + k));
    kinds.forEach((k) => {
      const sv = BT.charts.svg({ kind: k, labels: L, series: S2, width: 640, height: 260 });
      assert.ok(/^<svg [^>]*viewBox="0 0 640 \d+(\.\d+)?"/.test(sv) && !/NaN|undefined|Infinity/.test(sv), k + ': ' + sv.slice(0, 160));
    });
    const st = BT.charts.svg({ kind: 'stacked', labels: L, series: S2 }); assert.ok(st.includes('>4<') && st.includes('>6,5<'), 'total no topo da coluna empilhada');
    const p100 = BT.charts.svg({ kind: 'stacked100', labels: ['X'], series: [{ name: 'a', values: [3] }, { name: 'b', values: [1] }] }); assert.ok(p100.includes('>75%<') && p100.includes('>25%<'));
    const cb = BT.charts.svg({ kind: 'combo', labels: L, series: S2 }); assert.ok(cb.includes('<polyline') && (cb.match(/<rect /g) || []).length >= 4 && cb.includes('text-anchor="start"'), 'combo: colunas + linha com eixo da direita');
    const ga = BT.charts.svg({ kind: 'gauge', labels: ['Uptime'], series: [{ name: 'x', values: [50] }], max: 200 }); assert.ok(ga.includes('>200<') && ga.includes('25% do máximo'));
    const tm = BT.charts.svg({ kind: 'treemap', labels: ['a', 'b', 'c', 'zero'], series: [{ name: 'v', values: [6, 3, 1, 0] }], width: 600, height: 200 });
    const areaOf = (sv) => [...sv.matchAll(/<rect x="[\d.]+" y="[\d.]+" width="([\d.]+)" height="([\d.]+)"/g)].map((m) => (Number(m[1]) + 2) * (Number(m[2]) + 2));
    const ar = areaOf(tm); assert.strictEqual(ar.length, 3); assert.ok(Math.abs(ar.reduce((a, b) => a + b, 0) - 600 * 200) < 1 && Math.abs(ar[0] / ar[1] - 2) < 0.01, 'treemap proporcional: ' + ar);
    assert.ok((BT.charts.svg({ kind: 'radar', labels: L, series: S2 }).match(/<polygon /g) || []).length === 6, 'radar: 4 anéis + 2 séries');
    for (const k of ['pie', 'donut']) { const rg = BT.charts.svg({ kind: k, labels: ['a', 'b', 'c'], series: [{ name: 'v', values: [5, -2] }] }); assert.ok(!rg.includes('NaN') && rg.includes('100%'), k + ': série mais curta que os rótulos e negativos'); }
    assert.ok(BT.charts.svg({ kind: 'radar', labels: ['a', 'b'], series: S2 }).includes('<rect '), 'radar com menos de 3 eixos cai para colunas');
    ok('gráficos novos: área, empilhado, 100%, combinado (eixo duplo), medidor (máximo), treemap proporcional e radar');
    const cdef = defs.chart;
    const tbl = { id: 't1', type: 'table', data: { columns: [{ name: 'Mês' }], rows: [['Fev'], ['Jan'], ['Jan']] } };
    const state = { groups: [{ sections: [{ blocks: [tbl] }] }] };
    const rs = (kind) => cdef.resolve({ kind, source: 'table', table: { blockId: 't1', labelCol: 0, valueCol: -1 } }, state).labels.join();
    assert.strictEqual(rs('area'), 'Fev,Jan'); assert.strictEqual(rs('radar'), 'Fev,Jan'); assert.strictEqual(rs('treemap'), 'Jan,Fev');
    ok('gráfico ligado a planilha: área/combinado/radar mantêm a ordem; os demais ordenam por valor');
    // várias séries a partir da planilha: "Separar em séries por" uma coluna
    const t2 = { id: 't2', type: 'table', data: { columns: [{ name: 'Ambiente' }, { name: 'Severidade' }, { name: 'Qtd' }], rows: [['Prod', 'Alta', '3'], ['Prod', 'Baixa', '1'], ['Hml', 'Alta', '2'], ['Dev', 'Média', '4'], ['Prod', 'Alta', '2']] } };
    const st2 = { groups: [{ sections: [{ blocks: [t2] }] }] };
    const pv = cdef.resolve({ kind: 'stacked', source: 'table', table: { blockId: 't2', labelCol: 0, valueCol: 2, seriesCol: 1 } }, st2);
    assert.strictEqual(JSON.stringify(pv.labels), JSON.stringify(['Prod', 'Dev', 'Hml']));
    assert.strictEqual(JSON.stringify(pv.series.map((x) => [x.name, x.values])), JSON.stringify([['Alta', [5, 0, 2]], ['Média', [0, 4, 0]], ['Baixa', [1, 0, 0]]]));
    const cnt = cdef.resolve({ kind: 'stacked', source: 'table', table: { blockId: 't2', labelCol: 0, valueCol: -1, seriesCol: 1, top: 1 } }, st2);
    assert.strictEqual(JSON.stringify(cnt.labels), '["Prod","Outros"]'); assert.strictEqual(JSON.stringify(cnt.series.find((x) => x.name === 'Alta').values), '[2,1]');
    assert.strictEqual(cdef.resolve({ kind: 'bar', source: 'table', table: { blockId: 't2', labelCol: 0, valueCol: 2, seriesCol: '' } }, st2).series.length, 1);
    assert.strictEqual(cdef.resolve({ kind: 'bar', source: 'table', table: { blockId: 't2', labelCol: 0, valueCol: 2, seriesCol: 0 } }, st2).series.length, 1, 'série = rótulo é ignorada');
    { const R = BT.blocks.get('chart').resolve, stB = { groups: [{ title: 'G', sections: [{ title: 'S', blocks: [{ id: 'tb', type: 'table', data: { columns: [{ name: 'SO' }, { name: 'Amb' }], rows: [['A', 'x'], ['A', ''], ['B', 'x'], ['', 'x'], ['—', 'x'], ['—', 'y'], ['C', 'y']] } }] }] }] };
      const mk = (top, seriesCol) => JSON.parse(JSON.stringify(R({ kind: 'pie', source: 'table', table: { blockId: 'tb', labelCol: 0, valueCol: -1, top, seriesCol } }, stB)));
      assert.deepStrictEqual([mk(8).labels, mk(8).series[0].values], [['A', 'B', 'C', 'Outros'], [2, 1, 1, 3]]);
      assert.deepStrictEqual([mk(1).labels, mk(1).series[0].values], [['A', 'Outros'], [2, 5]]);
      assert.deepStrictEqual(mk(1, 1).series, [{ name: 'x', values: [1, 3] }, { name: 'y', values: [0, 2] }, { name: 'Outros', values: [1, 0] }]); ok('gráfico de planilha: em branco ou "—" entra em "Outros", por último e sem fatia repetida'); }
    ok('gráfico de planilha com várias séries: soma/conta por rótulo × série, "Outros" nos rótulos e coluna de série igual ao rótulo ignorada');
  }
  // planilha: compacta é o padrão; só desliga se a pessoa desligar
  const tdef = defs.table;
  assert.ok(tdef.normalize({ columns: ['a'], rows: [['1']], compact: false }).compact === true && tdef.create().compact === true);
  assert.ok(tdef.normalize({ columns: ['a'], rows: [['1']], compactOff: true }).compact === false); ok('planilha: compacta ligada por padrão (inclusive em books antigos), respeitando quem desligou');
}

// pontuação: aceita %, vírgula e coluna Máximo
const items = B.scoreItemsFromSheet({ fields: ['Conta', 'Pontuação', 'Máximo', 'Fonte'], rows: [{ Conta: 'Produção', 'Pontuação': '28', 'Máximo': '45', Fonte: 'Defender' }, { Conta: 'HML', 'Pontuação': '72,5%', 'Máximo': '', Fonte: 'X' }, { Conta: 'Vazio', 'Pontuação': '', Fonte: 'X' }] }, 'Azure');
assert.deepStrictEqual(items.map((i) => [i.label, i.value]), [['Azure · Produção', '62.2'], ['Azure · HML', '72.5']]); ok('score: converte "28 de 45" em 62,2%, aceita "72,5%" e ignora linha sem pontuação');
assert.deepStrictEqual(B.scoreItemsFromSheet({ fields: ['Score'], rows: [{ Score: '150' }, { Score: '-3' }] }).map((i) => i.value), ['100', '0']); ok('score: limita a pontuação entre 0 e 100');
{
  const it = B.scoreItemsFromSheet({ fields: ['Fonte', 'Pontuação', 'Classificação', 'Risk score'], rows: [{ Fonte: 'OCI Cloud Guard', 'Pontuação': '92', 'Classificação': 'Excelente', 'Risk score': '2186' }] })[0];
  assert.deepStrictEqual([it.desc, it.risk, it.detail], ['Excelente', '2186', '']); ok('score: classificação e risk score viram campos separados');
  const old = B.scoreItemsFromSheet({ fields: ['Pontuação', 'Classificação'], rows: [{ 'Pontuação': '92', 'Classificação': 'Excelente · risk score 2186' }] })[0];
  assert.deepStrictEqual([old.desc, old.risk], ['Excelente', '2186']); ok('score: texto antigo "Excelente · risk score N" é separado');
  const hb = { data: Object.assign({ title: 'S', items: [{ label: 'T', value: '92', detail: 'Excelente · risk score 2186' }], note: '' }, B.scoreTables('oci')) };
  const hh = defs.score.render(hb, { target: 'preview' });
  assert.ok(/Descrição<\/small><b>Excelente/.test(hh) && /Risk score<\/small><b>2186/.test(hh) && !hh.includes('risk score 2186')); ok('score: cartão mostra descrição e risk score separados (book antigo também)');
  assert.ok(defs.score.word(hb, { target: 'word' }).includes('Risk score: <b>2186</b>')); ok('score: Word mostra descrição e risk score');
}

// formatos por cloud
assert.deepStrictEqual(Object.keys(B.SCORE_FORMATS), ['oci', 'aws', 'azure', 'gcp', 'vmware', 'ovm', 'm365', 'generic']); // todos os provedores (VMware, Oracle VM e Microsoft 365 inclusive)
assert.strictEqual(B.scoreTables('azure').recs.columns[0], 'Recomendação'); assert.strictEqual(B.scoreTables('xpto').provider, 'generic'); ok('score: tabelas vazias no formato de cada cloud (desconhecida → genérico)');

// bloco completo a partir das planilhas da API
const d = B.scoreFromSheets('aws', [
  { kind: 'score', fields: ['Escopo', 'Pontuação'], rows: [{ Escopo: 'sa-east-1', 'Pontuação': '75' }] },
  { kind: 'score_recs', fields: ['Controle', 'Severidade'], rows: [{ Controle: 'S3.1', Severidade: 'Alta' }] },
  { kind: 'score_alerts', fields: ['Título'], rows: [] }], 'AWS · PRD');
assert.deepStrictEqual([d.provider, d.items[0].label, d.recs.rows, d.alerts.columns[0]], ['aws', 'AWS · PRD · sa-east-1', [['S3.1', 'Alta']], 'Título']); ok('score: API vira um bloco (pontuação + recomendações; alertas vazios mantêm o formato da cloud)');

// isEmpty e render
const blk = { data: Object.assign({ title: 'Cloud Security Score', items: [{ label: '', value: '' }], note: '' }, B.scoreTables('aws')) };
assert.strictEqual(defs.score.isEmpty(blk), true);
blk.data.alerts.rows = [['<script>x</script>', 'GuardDuty', 'Crítica', 'i-1', '2026-11-01']];
assert.strictEqual(defs.score.isEmpty(blk), false); ok('score: bloco só com alertas não é vazio (aparece no book)');
const html = defs.score.render(blk, { target: 'preview' });
assert.ok(html.includes('&lt;script&gt;') && !html.includes('<script>x')); ok('score: conteúdo das planilhas é escapado no HTML');
assert.ok(/<span class="bk br">Crítica<\/span>/.test(html)); ok('score: severidade vira etiqueta colorida');
assert.ok(defs.score.word(blk, { target: 'word' }).includes('Findings críticos')); ok('score: exportação Word inclui as planilhas com o título do formato');

// textos longos (OCID) no Word: pontos de quebra invisíveis, sem mudar textos normais
const ocid = 'ocid1.tenancy.oc1..aaaaaaaao4am5ubi7rjjmlfoa5mlyll3nidj6pikuygvil6uegbtstznxb6q';
assert.ok(B.wordText(ocid).includes('&#8203;') && B.wordText(ocid).replace(/&#8203;/g, '') === ocid); ok('Word: OCID ganha pontos de quebra invisíveis (o texto continua igual)');
assert.strictEqual(B.wordText('Servidor de banco de dados'), 'Servidor de banco de dados'); assert.strictEqual(B.wordText('<b>x</b>'), '&lt;b&gt;x&lt;/b&gt;'); ok('Word: texto normal não muda e continua escapado');

assert.strictEqual(B.cellText(ocid), `<span class="blong">${ocid}</span>`); assert.strictEqual(B.cellText('acme'), 'acme'); ok('HTML/PDF: só textos longos sem espaço podem quebrar (palavras normais ficam inteiras)');

// importação: escolher os riscos de recomendações/alertas que entram no book
const sd = Object.assign({ title: 'Cloud Security Score', items: [], note: '' }, B.scoreTables('oci'));
sd.recs.rows = [['MFA', 'Crítica', '2', '(raiz)'], ['Patch', 'Média', '10', '(raiz)'], ['API key antiga', 'Baixa', '31', '(raiz)'], ['Sem risco', '', '1', '(raiz)']];
sd.alerts.rows = [['BUCKET_IS_PUBLIC', 'Alta', 'bkt', 'Bucket', 'prod', '2026-11-14'], ['SL_OPEN', 'Baixa', 'sl', 'SecurityList', 'prod', '2026-11-09']];
assert.deepStrictEqual(JSON.parse(JSON.stringify(B.riskCounts(sd))), { critica: 1, media: 1, baixa: 2, alta: 1 }); ok('riscos: conta recomendações e alertas de cada risco (para a tela de revisão)');
const f = B.filterRisks(sd, ['critica', 'alta']);
assert.deepStrictEqual([f.recs.rows.map((r) => r[0]), f.alerts.rows.map((r) => r[0])], [['MFA', 'Sem risco'], ['BUCKET_IS_PUBLIC']]); ok('riscos: só Crítica/Alta entram (linha sem risco sempre entra)');
assert.strictEqual(sd.recs.rows.length, 4); ok('riscos: o filtro não altera os dados originais (dá para refazer a escolha)');
assert.deepStrictEqual([B.riskLevelOf('HIGH'), B.riskLevelOf('Média'), B.riskLevelOf('Informational'), B.riskLevelOf('Disaster')], ['alta', 'media', 'info', 'critica']); ok('riscos: reconhece português e inglês');
const exp = defs.score.render({ data: sd }, { target: 'web', state: { meta: { riscosExport: ['critica'] } } });
assert.ok(exp.includes('API key antiga') && exp.includes('SL_OPEN') && !/Riscos exibidos/.test(exp)); ok('exportação mostra tudo o que está no book (o filtro é só na importação)');

// escala de 4 níveis do Cloud Security Score: Bad < 60 · Fair 60–79 · Good 80–89 · Excellent ≥ 90
{
  const lv = (v) => (defs.score.render({ data: { items: [{ label: 'S', value: String(v) }] } }, { target: 'preview' }).match(/class="bsh-lv"[^>]*>([^<]+)</) || [])[1];
  assert.deepStrictEqual([lv(45), lv(60), lv(79), lv(80), lv(89), lv(90), lv(100)], ['Bad', 'Fair', 'Fair', 'Good', 'Good', 'Excellent', 'Excellent']);
  assert.ok(/Excellent ≥ 90/.test(defs.score.render({ data: { items: [{ label: 'S', value: '93' }] } }, { target: 'preview' })));
  ok('score: escala de 4 níveis (Bad, Fair, Good e Excellent) no cartão e na legenda');
}

// Cloud Guard: só a pontuação atual, gráficos de risco e o que mostrar
const cg = B.scoreFromSheets('oci', [
  { kind: 'score', fields: ['Escopo', 'Pontuação'], rows: [{ Escopo: 'Tenancy', 'Pontuação': '72' }] },
  { kind: 'score_trend', fields: ['Mês', 'Pontuação'], rows: [{ 'Mês': '2026-10', 'Pontuação': '65' }] },
  { kind: 'score_recs', fields: ['Recomendação', 'Risco', 'Problemas', 'Compartimento'], rows: [{ 'Recomendação': 'MFA', Risco: 'Crítica', Problemas: '2', Compartimento: '(raiz)' }, { 'Recomendação': 'Keys', Risco: 'Baixa', Problemas: '9', Compartimento: '(raiz)' }] },
  { kind: 'score_alerts', fields: ['Problema', 'Risco', 'Recurso', 'Tipo', 'Compartimento', 'Detectado em'], rows: [{ Problema: 'BUCKET_PUBLIC', Risco: 'Alta', Recurso: 'b', Tipo: 'Bucket', Compartimento: 'p', 'Detectado em': '2026-11-01' }] }], 'OCI');
let cgHtml = defs.score.render({ data: Object.assign({}, cg, { history: [{ label: 'OCI · Tenancy', mes: '2026-10', value: '65' }], month: '2026-11' }) }, { target: 'web', state: {} });
assert.ok(!cg.history && cgHtml.includes('72%')); ok('Cloud Guard: a API não traz mais histórico (o comparativo vem dos books anteriores)');
assert.ok(/out\/26: 65% · ▲ \+7 pts/.test(cgHtml) && /bsh-cmp/.test(cgHtml)); ok('comparativo: "out/26: 65% · ▲ +7 pts" no cartão (mês passado)');
assert.ok(/class="bsh-list"/.test(cgHtml) && /bsh-track/.test(cgHtml) && /bsh-risk/.test(cgHtml) && /Recomendações/.test(cgHtml)); ok('score: cartão largo com anel, escala 0-60-80-100 e resumo de riscos');
assert.ok(!/Evolução da pontuação/.test(cgHtml)); ok('gráfico de evolução: desligado por padrão');
const evo = defs.score.render({ data: Object.assign({}, cg, { history: [{ label: 'OCI · Tenancy', mes: '2026-08', value: '60' }, { label: 'OCI · Tenancy', mes: '2026-10', value: '65' }], month: '2026-11', show: { evolution: true } }) }, { target: 'web', state: {} });
assert.ok(/Evolução da pontuação/.test(evo) && /<svg/.test(evo)); ok('gráfico de evolução: aparece quando ligado');
const noPrev = defs.score.render({ data: Object.assign({}, cg, { history: [{ label: 'OCI · Tenancy', mes: '2026-08', value: '60' }], month: '2026-11' }) }, { target: 'web', state: {} });
assert.ok(/ago\/26: 60%/.test(noPrev)); ok('comparativo: usa o mês anterior mais recente que tiver pontuação (agosto, sem setembro/outubro)');
const pick = defs.score.render({ data: Object.assign({}, cg, { history: [{ label: 'OCI · Tenancy', mes: '2026-08', value: '60' }, { label: 'OCI · Tenancy', mes: '2026-10', value: '65' }], month: '2026-11', compareWith: '2026-08' }) }, { target: 'web', state: {} });
assert.ok(/ago\/26: 60%/.test(pick) && !/out\/26/.test(pick)); ok('comparativo: dá para escolher o mês (agosto em vez de outubro)');
const none = defs.score.render({ data: Object.assign({}, cg, { history: [], month: '2026-11', show: { evolution: true } }) }, { target: 'web', state: {} });
assert.ok(!/bscore-cmp/.test(none) && !/Evolução da pontuação/.test(none)); ok('comparativo e evolução: sem mês anterior, não aparecem');
const off = defs.score.render({ data: Object.assign({}, cg, { history: [{ label: 'OCI · Tenancy', mes: '2026-10', value: '65' }], month: '2026-11', show: { compare: false } }) }, { target: 'web', state: {} });
assert.ok(!/bscore-cmp/.test(off)); ok('comparativo: pode ser desligado');
assert.ok(/out\/26: 65%/.test(defs.score.word({ data: Object.assign({}, cg, { history: [{ label: 'OCI · Tenancy', mes: '2026-10', value: '65' }], month: '2026-11' }) }, { target: 'word', state: {} }))); ok('Word: comparativo com o mês passado');
cg.show = { charts: true }; // opção antiga gravada em books existentes
cgHtml = defs.score.render({ data: cg }, { target: 'web', state: {} });
assert.ok(!/por risco/.test(cgHtml) && !/<img src="data:image\/svg\+xml/.test(defs.score.word({ data: cg }, { target: 'word', state: {} }))); ok('gráficos de risco: não existem mais (nem em books com a opção antiga ligada)');
cg.show = { recs: false, alerts: false };
cgHtml = defs.score.render({ data: cg }, { target: 'web', state: {} });
assert.ok(!cgHtml.includes('MFA') && !cgHtml.includes('BUCKET_PUBLIC') && cgHtml.includes('72')); ok('ocultar: recomendações e problemas somem do book; a pontuação fica');
assert.strictEqual(defs.score.isEmpty({ data: Object.assign({}, cg, { items: [] }) }), true); ok('ocultar tudo e sem pontuação: o bloco não aparece no book');

// mapeadores: CIDR da OCI ("CIDRs") e função dos servidores pelo nome
BT.importer = { mappers: {} }; BT.data = BT.data || { providers: {} };
for (const f of ['common', 'network', 'servers']) vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'import', 'mappers', f + '.js'), 'utf8'), { window: { BT } });
const M = BT.importer.mappers;
assert.strictEqual(M.network.map({ fields: ['VCN Name', 'CIDRs', 'compartment_path'], rows: [{ 'VCN Name': 'VCN_JUMP', CIDRs: '10.0.0.0/16', compartment_path: 'ACME_JUMP' }] }, 'oci')[0].cidr, '10.0.0.0/16'); ok('rede: CIDR da OCI (coluna "CIDRs") preenche a planilha');
assert.deepStrictEqual(['CIDRs', 'IPAddress', 'privateIpAddress'].map(M._common.normKey), ['cidrs', 'ip address', 'private ip address']); ok('nomes de coluna: plural de sigla ("CIDRs") não é quebrado; camelCase continua');
const roles = M.servers.map({ fields: ['Display Name'], rows: ['ACME-FW-AD1', 'SRV-DC-01', 'SRV-AD-01', 'ACME-WK-005', 'ACME-ACCESS-OKE', 'ACME-PROD-MYSQL', 'ACME-IPO-003'].map((n) => ({ 'Display Name': n })) }, 'oci').map((r) => r.role);
assert.deepStrictEqual(JSON.parse(JSON.stringify(roles)), ['Firewall', 'Active Directory', 'Active Directory', 'Kubernetes', 'Kubernetes', 'Banco de Dados', '']); ok('função: FW com "AD" no nome é Firewall; workers/OKE são Kubernetes; sem pista fica em branco (não "Genérico")');
const roles2 = M.servers.map({ fields: ['Display Name'], rows: ['SRV-ZBX-01', 'ZBX-PROXY-02', 'SRV-NDD-01', 'JIRA-PRD', 'JENKINS01', 'SQL-DR-01', 'SRV-DR'].map((n) => ({ 'Display Name': n })) }, 'oci').map((r) => r.role);
assert.deepStrictEqual(JSON.parse(JSON.stringify(roles2)), ['Zabbix', 'Zabbix', 'Print Server (NDD)', 'Jira', 'Jenkins', 'Banco de Dados (DR)', 'Disaster Recovery']); ok('função: siglas conhecidas (ZBX, NDD, Jira, Jenkins) e DR como complemento');

// planilhas: colunas sem nenhum dado saem do book; linhas com listra
assert.deepStrictEqual(JSON.parse(JSON.stringify(B.filledColumns([['a', '', '—', 'x'], ['b', '-', ' ', '']], 4))), [0, 3]); ok('colunas só com "", "—" ou "-" saem do book (ex.: Utilizado, Teste Restore)');
assert.deepStrictEqual(JSON.parse(JSON.stringify(B.filledColumns([['', ''], ['—', '']], 2))), [0, 1]); ok('planilha toda vazia mantém as colunas (não some o cabeçalho)');
const sec2 = { data: Object.assign({}, B.scoreTables('aws'), { items: [], show: {} }) };
sec2.data.recs.rows = [['S3.1', 'Bloquear acesso', 'Alta', '', '—'], ['EC2.8', 'IMDSv2', 'Média', '', '—']];
const h2 = defs.score.render(sec2, { target: 'web', state: {} });
assert.ok(!/Recursos reprovados|>Região</.test(h2) && /Controle/.test(h2)); ok('Segurança: colunas vazias também saem das recomendações');
assert.ok(new RegExp(B.ZEBRA).test(defs.score.word(sec2, { target: 'word', state: {} }))); ok('Word: linhas alternadas com a cor da listra');

// ícones das soluções (catálogo de Conexões): um para cada conexão, SVG válido com o nome curto
{
  load('brand-icons.js', 'data');
  const keys = ['oci', 'aws', 'azure', 'gcp', 'vmware', 'ovm', 'snmp', 'fortigate', 'pfsense', 'veeam', 'commvault', 'zabbix', 'glpi', 'wazuh', 'defender', 'm365', 'gws'];
  assert.ok(keys.every((k) => BT.brandIcons.has(k) && /^<svg [^>]*viewBox="0 0 64 64"/.test(BT.brandIcons.svg(k, 40)) && /width="40"/.test(BT.brandIcons.svg(k, 40)) && !/NaN|undefined/.test(BT.brandIcons.svg(k))));
  assert.strictEqual(BT.brandIcons.svg('nada'), ''); ok('ícones das soluções: um para cada conexão (SVG 64×64 no tamanho pedido)');
  // conexões novas também têm ícone genérico, e todas as conexões do catálogo têm um
  assert.ok(Object.keys(BT.data.providers).filter((k) => k !== 'generic').every((k) => BT.brandIcons.has(k)), 'sem ícone: ' + Object.keys(BT.data.providers).filter((k) => k !== 'generic' && !BT.brandIcons.has(k)));
  load('brand-logos.js', 'data');
  const lg = ['aws', 'azure', 'gcp', 'oci', 'k8s', 'proxmox', 'meraki', 'entra'];
  assert.ok(lg.every((k) => BT.brandLogos.has(k) && /^<svg [^>]*viewBox="[\d. -]+"/.test(BT.brandLogos.svg(k, 30)) && /width="30"/.test(BT.brandLogos.svg(k, 30)) && !/<script|on\w+=|NaN|undefined/i.test(BT.brandLogos.svg(k))));
  assert.ok(!BT.brandLogos.has('commvault') && BT.brandLogos.svg('nada') === ''); ok('logotipos oficiais: SVG seguro (sem script/eventos) no tamanho pedido; quem não tem usa o ícone genérico');
}
// topologia de rede: redes, hub, internet e on-prem no SVG; vazio some do book; redes ocultas saem do desenho
{
  const T = BT.blocks.get('topology');
  { // tudo à vista de novo; redes sem posição guardada voltam às posições automáticas
    const TP = BT.blocks.topo, net = (id) => ({ id, name: id, cidr: '10.0.0.0/24', subnets: [], gateways: [] });
    const mk = () => ({ provider: 'oci', style: 'free', styleByUser: true, hidden: ['a', 'b'], hiddenNodes: ['h1', 'root'], hide: { auto: true }, pathOff: ['nat'], showGateways: false, layout: { fw: { x: 5, y: 5 } }, extra: { items: [{ id: 'fw', kind: 'firewall', name: 'FW' }], links: [], icons: [] }, model: { networks: [net('a'), net('b')], hubs: [{ id: 'h1', type: 'DRG', name: 'drg' }], links: [{ a: 'a', b: 'h1', type: 'attach' }] } });
    const d = mk(); assert.strictEqual(TP.offCount(d), 7); TP.showAll(d);
    assert.strictEqual(JSON.stringify([TP.offCount(d), d.hidden, d.hiddenNodes, d.hide, d.layout, d.extra.items.length]), JSON.stringify([0, [], undefined, undefined, {}, 1]).replace(/undefined/g, 'null'));
    const k = mk(); k.layout = { a: { x: 1, y: 1 }, b: { x: 2, y: 2 } }; TP.showAll(k); assert.strictEqual(k.layout.a.x, 1, 'posições guardadas continuam');
    const e = mk(); e.extra.items = []; assert.ok(/2 redes desta cloud estão ocultas/.test(TP.svg(e, 760))); ok('topologia: reiniciar exibição mostra tudo e mantém o que foi feito à mão'); }
  const d = { title: 'Topologia', provider: 'aws', model: { networks: [{ id: 'a', name: 'vpc-prd', cidr: '10.0.0.0/16', subnets: [{ name: 'pub', cidr: '10.0.1.0/24', public: true }], gateways: [{ type: 'Internet GW', name: '' }] }, { id: 'b', name: 'vpc-hml', cidr: '10.1.0.0/16', subnets: [], gateways: [] }],
    hubs: [{ id: 'tgw', type: 'Transit Gateway', name: 'tgw-core' }], links: [{ a: 'a', b: 'internet', type: 'internet' }, { a: 'b', b: 'tgw', type: 'attach' }, { a: 'tgw', b: 'onprem', type: 'vpn', label: 'VPN · matriz' }] } };
  // zona da cloud (padrão das clouds): saídas dentro da zona, Internet e on-premises fora; sem rotas, caminho pelos gateways
  const zn = T.svg(d);
  assert.ok(/INTERNET GATEWAY/.test(zn) && /TRANSIT GATEWAY/.test(zn) && />On-premises</.test(zn) && />Internet</.test(zn) && /stroke-dasharray="7 5"/.test(zn) && /AWS/.test(zn) && !/NaN|undefined/.test(zn)); ok('topologia em zona: saídas (IGW, TGW) dentro da zona da cloud; Internet e on-premises fora');
  const dr = JSON.parse(JSON.stringify(d));
  dr.model.networks[0].subnets = [{ name: 'pub', cidr: '10.0.1.0/24', egress: 'internet', via: 'igw-prd' }, { name: 'app', cidr: '10.0.2.0/24', egress: 'nat', via: 'nat-a', private: ['vpn'] }, { name: 'db', cidr: '10.0.3.0/24', egress: 'none', private: ['hub'] }];
  // visão resumida (padrão): só as linhas de hubs/firewall/VPN; NAT e internet ficam nas etiquetas
  const LV = (x, o) => T.svg(Object.assign({}, x, { style: 'free', styleByUser: true }, o || {})); // Livre (padrão)
  const zs = LV(dr);
  assert.ok(/NAT GATEWAY/.test(zs) && />NAT · VPN</.test(zs) && !/stroke-dasharray="4 3"/.test(zs)); ok('topologia em zona: visão resumida (padrão) sem as linhas de NAT/internet, com as etiquetas');
  // túneis repetidos hub ↔ on-premises: uma linha com "+N" na resumida; cada um com o seu rótulo na completa
  const dt = JSON.parse(JSON.stringify(dr)); dt.model.links.push({ a: 'tgw', b: 'onprem', type: 'vpn', label: 'VPN · filial' });
  assert.ok(/VPN · matriz \+1/.test(LV(dt)) && !/VPN · filial/.test(LV(dt)) && /VPN · filial/.test(LV(dt, { zoneView: 'full' })));
  // esconder um tipo de caminho: some a etiqueta
  assert.ok(!/>NAT · VPN</.test(LV(dr, { pathOff: ['vpn'] })) && />NAT</.test(LV(dr, { pathOff: ['vpn'] }))); ok('topologia em zona: túneis repetidos com +N (completa mostra todos) e tipos de caminho escondidos');
  const zr = LV(dr, { zoneView: 'full' });
  // Detalhado: linhas retas (também as de NAT) e só os caminhos principais (sem serviços e peering)
  const dd = JSON.parse(JSON.stringify(dr)); dd.model.networks[0].subnets.push({ name: 'svc', cidr: '10.0.4.0/24', egress: 'service' }); dd.model.links.push({ a: 'a', b: 'b', type: 'peering' });
  const zd = T.svg(Object.assign({}, dd, { style: 'tree', styleByUser: true })), zl = LV(dd, { zoneView: 'full' });
  assert.ok(/<path d="M[\d.]+,[\d.]+ L[^"]*" fill="none" stroke="#b86e00"[^>]*stroke-dasharray="4 3"/.test(zd) && !/SERVICE GATEWAY/.test(zd) && !/↔ vpc-hml/.test(zd) && /SERVICE GATEWAY/.test(zl) && /↔ vpc-hml/.test(zl));
  ok('topologia: Detalhado com linhas retas e só os caminhos principais; o Livre mostra tudo');
  assert.ok(/NAT GATEWAY/.test(zr) && />NAT · VPN</.test(zr) && />TGW</.test(zr) && /nat-a · 1 rede/.test(zr) && /Saída NAT/.test(zr) && /stroke-dasharray="4 3"/.test(zr)); ok('topologia em zona: cada subnet mostra o caminho da rota (NAT · VPN, TGW) e a rede liga ao NAT Gateway');
  assert.ok(!/INTERNET GATEWAY/.test(T.svg(Object.assign({}, dr, { zone: false })))); ok('topologia: "Zona da cloud" desligada volta à árvore antiga');
  const dv = Object.assign(JSON.parse(JSON.stringify(dr)), { styleByUser: true, style: 'tree', views: { tree: { layout: { a: { x: 3, y: 3 } } }, zone: { layout: { b: { x: 900, y: 900 } } } } });
  assert.deepStrictEqual([BT.blocks.topo.positions(dv, 'tree').b.x, BT.blocks.topo.positions(Object.assign({}, dv, { zone: false }), 'tree').a.x], [900, 3]); ok('topologia em zona: posições arrastadas guardadas à parte das da árvore antiga');
  d.zone = false;
  const tr = T.svg(d); // hierárquico (árvore antiga): raiz, switch do hub e redes com ícones
  assert.ok(/<path d="M/.test(tr) && /TRANSIT GATEWAY/.test(tr) && /vpc-prd/.test(tr) && /vpc-hml/.test(tr) && /on-premises: VPN/.test(tr) && />AWS</.test(tr)); ok('topologia hierárquica (padrão): raiz, switch do hub com o on-premises e as redes ligadas por linhas');
  const c = T.svg(Object.assign({}, d, { style: 'compact', styleByUser: true })); // compacto: um cartão por tipo de caminho
  assert.ok(/>INTERNET</.test(c) && /Saem direto para a internet/.test(c) && /TRANSIT GATEWAY/.test(c) && /tgw-core/.test(c) && /VPN ×1/.test(c) && /Chegam ao on-premises/.test(c) && /vpc-prd/.test(c) && /vpc-hml/.test(c) && !/NaN|undefined/.test(c));
  assert.ok(!/Chegam ao on-premises/.test(T.svg(Object.assign({}, d, { style: 'compact', styleByUser: true, pathOff: ['vpn'] }))));
  const cv = T.svg({ provider: 'vmware', style: 'compact', styleByUser: true, model: { networks: [{ id: 'p1', name: 'PG-APP', cidr: 'VLAN 20', group: 'vSwitch0' }, { id: 'p2', name: 'PG-DB', cidr: 'VLAN 30', group: 'vSwitch0' }], hubs: [], links: [] } });
  assert.ok(/>SWITCH</.test(cv) && /vSwitch0/.test(cv) && /VLAN 20/.test(cv) && /VLAN 30/.test(cv)); ok('topologia compacta: cartões por tipo (internet, VPN, cada hub…), tipo escondido sai; no vCenter, por switch com as VLANs');
  d.style = 'tree'; d.styleByUser = true;
  const s = T.svg(d);
  assert.ok(T.isEmpty({ data: { model: { networks: [] } } }) && !T.isEmpty({ data: d }));
  assert.strictEqual(T.svg(Object.assign({}, d, { style: 'detailed' })), s); ok('topologia: "detalhado" gravado por versões anteriores vira o detalhado de hoje (árvore)');
  const many = JSON.parse(JSON.stringify(d)); for (let i = 0; i < 9; i++) many.model.links.push({ a: 'tgw', b: 'onprem', type: 'vpn', label: 'IPSec · t' + i });
  assert.ok(/on-premises: VPN \(10\)/.test(T.svg(many))); ok('topologia detalhada: vários túneis do mesmo hub viram "VPN (10)" embaixo do hub');
  const ic = T.svg({ provider: 'vmware', model: { networks: [{ id: 'x', name: 'DPG-SQL-PRD', cidr: 'VLAN 20', gateways: [{ type: '7 VMs' }] }], hubs: [], links: [] } });
  assert.ok(/<ellipse/.test(ic) && /\+2/.test(ic)); ok('topologia: ícone de TI pelo nome da rede (banco) e computadores para as VMs');
  const s2 = T.svg(Object.assign({}, d, { hidden: ['b'] }));
  assert.ok(!/vpc-hml/.test(s2) && !/TRANSIT GATEWAY/.test(s2)); ok('topologia: desenha redes, hub, internet e on-prem; rede oculta (e o hub só dela) sai do desenho');
  // itens e ligações manuais: equipamentos prontos, ícone próprio do mesmo tamanho, ligações com rótulo e legenda
  const PNG = 'data:image/png;base64,iVBORw0KGgo=';
  const ex = { icons: [{ id: 'i1', name: 'Meu', src: PNG }, { id: 'i2', name: 'ruim', src: 'javascript:alert(1)' }],
    items: [{ id: 'fw', kind: 'firewall', name: 'FW <b>Matriz</b>', sub: '10.0.0.1' }, { id: 'cu', kind: 'custom', icon: 'i1', name: 'Appliance' }, { id: 'bad', kind: 'custom', icon: 'i2', name: 'Sem ícone' }, { id: 'sa', kind: 'saas', name: 'M365', place: 'bottom' }],
    links: [{ id: 'l1', a: 'fw', b: 'root', type: 'vpn', label: 'VPN 200 Mb' }, { id: 'l2', a: 'fw', b: 'a', type: 'mpls' }, { id: 'l3', a: 'a', b: 'sa', type: 'internet' }, { id: 'l4', a: 'fw', b: 'cu', type: 'lan' }, { id: 'l5', a: 'fw', b: 'b', type: 'dedicated', label: 'oculta' }, { id: 'l6', a: 'fw', b: 'nao-existe', type: 'vpn', label: 'fantasma' }] };
  const dx = Object.assign({}, d, { hidden: ['b'], extra: ex });
  for (const st of ['tree', 'compact']) {
    const sx = T.svg(Object.assign({}, dx, { style: st, styleByUser: true }));
    assert.ok(sx.includes('FW &lt;b&gt;Matriz&lt;/b&gt;') && !sx.includes('<b>Matriz'), st + ': nome escapado');
    assert.ok((sx.match(/<image /g) || []).length === 1 && sx.includes(`width="40" height="40" href="${PNG}"`) && sx.includes('preserveAspectRatio="xMidYMid meet"'), st + ': ícone próprio 40×40');
    assert.ok(!sx.includes('javascript:') && />\?</.test(sx), st + ': ícone com src inválido vira "?"');
    assert.ok(sx.includes('>VPN 200 Mb<') && sx.includes('>MPLS<') && sx.includes('stroke-dasharray="6 4"') && sx.includes('>M365<'), st + ': ligações com rótulo e item de baixo');
    assert.ok(!sx.includes('fantasma') && !sx.includes('>oculta<'), st + ': ligação para rede oculta ou inexistente não aparece');
    assert.ok(sx.includes('fill="#6b7194">VPN<') && !sx.includes('fill="#6b7194">Link dedicado<'), st + ': legenda só com os tipos usados');
    assert.ok(!/NaN|undefined/.test(sx), st);
  }
  ok('topologia: equipamentos e ícone próprio (40×40, sem distorcer), ligações com rótulo, legenda e itens acima/abaixo — nos dois estilos');
  const only = T.svg({ model: { networks: [] }, extra: { items: [{ id: 'x', kind: 'router', name: 'R1' }, { id: 'y', kind: 'branch', name: 'Filial' }], links: [{ a: 'x', b: 'y', type: 'mpls', label: 'MPLS' }] } });
  assert.ok(only.includes('>R1<') && only.includes('>Filial<') && / C[\d.]+,[\d.]+ [\d.]+,[\d.]+ /.test(only) && !/Sem redes/.test(only));
  assert.ok(!T.isEmpty({ data: { model: { networks: [] }, extra: { items: [{ id: 'x', kind: 'router' }] } } }));
  { // linha, cor e seta das ligações
    const TP = BT.blocks.topo, two = (l, o) => Object.assign({ kind: 'diagram', style: 'free', styleByUser: true, layout: { x: { x: 0, y: 0 }, y: { x: 400, y: 0 } }, extra: { items: [{ id: 'x', kind: 'router', name: 'R1' }, { id: 'y', kind: 'branch', name: 'Filial' }], icons: [], links: [Object.assign({ id: 'k', a: 'x', b: 'y', type: 'line' }, l)] } }, o);
    const tips = (l) => [...T.svg(two(l)).matchAll(/class="topo-arrow" d="M([\d.-]+),/g)].map((m) => Math.round(Number(m[1])));
    assert.deepStrictEqual([tips({}), tips({ arrow: 'to' }), tips({ arrow: 'from' }), tips({ arrow: 'both' }), tips({ arrow: 'to', a: 'y', b: 'x' }), tips({ arrow: 'x"><script>' })].map((x) => x.join()), ['', '400', '132', '400,132', '132', '']);
    const s1 = T.svg(two({ line: 'dash', color: '#ffcc00', arrow: 'to', label: 'fluxo' }));
    assert.ok(/stroke="#ffcc00" stroke-width="2" stroke-dasharray="7 5"/.test(s1) && />fluxo</.test(s1) && !/fill="#ffcc00">fluxo/.test(s1) && !/NaN|undefined/.test(s1), 'texto do rótulo legível');
    assert.ok(!/onload|script/.test(T.svg(two({ color: '"><script>', line: 'constructor' }))) && !/Só a linha/.test(T.svg(two({}))));
    // tipos também na topologia livre; customizado usa o nome escrito; nome e linha escondidos um a um
    assert.ok(/>VPN</.test(T.svg(two({ type: 'vpn' }))) && />Peer link</.test(T.svg(two({ type: 'peerlink' }))) && />Ethernet</.test(T.svg(two({ type: 'ethernet' }))));
    assert.strictEqual(Object.keys(TP.LINK).pop(), 'custom'); const cu = T.svg(two({ type: 'custom', label: 'Anel <b>óptico' })); assert.ok(/>Anel &lt;b&gt;óptico</.test(cu) && !/Customizado/.test(cu) && !/Customizado/.test(T.svg(two({ type: 'custom' }))));
    assert.ok(!/>MPLS 1</.test(T.svg(two({ type: 'mpls', label: 'MPLS 1', nolabel: true }))) && /stroke-dasharray="1[^"]*"|stroke="#/.test(T.svg(two({ type: 'mpls', nolabel: true }))));
    const cutM = two({ type: 'vpn', label: 'some', off: true }); assert.ok(!/>some</.test(T.svg(cutM)) && TP.offCount(cutM) === 1); TP.showAll(cutM); assert.ok(/>some</.test(T.svg(cutM)) && TP.offCount(cutM) === 0);
    const chg = { type: 'vpn', line: 'dot', color: '#123456', label: 'n' }; TP.setType(chg, 'custom'); assert.strictEqual(JSON.stringify([chg.type, chg.line, chg.color, chg.label]), JSON.stringify(['custom', 'dot', '#123456', 'n'])); TP.setType(chg, 'mpls'); assert.ok(!chg.line && !chg.color && chg.label === 'n');
    const auto = Object.assign({}, d, { hidden: [], style: 'free', styleByUser: true }); assert.ok(!/topo-arrow/.test(T.svg(auto)));
    const key = (T.svg(auto, 900, { editor: true }).match(/data-bend="([^"]+)"/) || [])[1]; assert.ok(key); const withLook = T.svg(Object.assign({}, auto, { linkLook: { [key]: { arrow: 'to', color: '#123456' } } }));
    assert.ok((withLook.match(/topo-arrow/g) || []).length === 1 && /stroke="#123456"/.test(withLook)); const gone = Object.assign({}, auto, { linkLook: { [key]: { arrow: 'to', off: true } } }); assert.ok(!/topo-arrow/.test(T.svg(gone)) && !T.svg(gone, 900, { editor: true }).includes(`data-bend="${key}"`)); assert.strictEqual(TP.offCount(gone), 1); TP.showAll(gone); assert.strictEqual(JSON.stringify([TP.offCount(gone), gone.linkLook]), JSON.stringify([0, { [key]: { arrow: 'to' } }]));
    { // automáticas: tipo, nome e mostrar/esconder ficam em linkLook; "padrão" limpa
      const da = Object.assign({}, auto, { linkLook: undefined }), all = TP.autoLinks(da), l = all.find((x) => x.base.type === 'auto'); assert.ok(all.length > 1 && l);
      TP.setType(l, 'custom'); l.label = 'Rota X'; TP.keepLook(da, l); assert.ok(/>Rota X</.test(T.svg(da)) && />Rota X</.test(T.svg(Object.assign({}, da, { style: 'tree' }))), 'nos dois estilos');
      TP.setType(l, ''); TP.keepLook(da, l); assert.ok(!('type' in ((da.linkLook || {})[l.bk] || {})));
      TP.showLink(da, l, false); assert.strictEqual(TP.offCount(da), 1); assert.ok(!T.svg(da, 900, { editor: true }).includes(`data-bend="${l.bk}"`)); TP.showLink(da, l, true); assert.strictEqual(TP.offCount(da), 0);
      const bad = Object.assign({}, da, { linkLook: { [l.bk]: { type: 'constructor', label: '<script>', color: '"><x', line: '__proto__', arrow: 'zz' } } }); assert.ok(!/<script|"><x|NaN|undefined/.test(T.svg(bad))); }
    assert.deepStrictEqual(['to', 'from', 'both', undefined].map((a) => String(TP.flipArrow({ arrow: a }).arrow)), ['from', 'to', 'both', 'undefined']); ok('topologia: linha, cor e seta nas ligações manuais e automáticas; ligação antiga mantém a aparência'); }
  ok('topologia só com itens manuais (sem sincronizar): desenha os itens ligados e o bloco não some do book');
  // modo livre (arrastar): posição gravada vale, as ligações acompanham, o editor marca os nós e o book não
  {
    const fd = JSON.parse(JSON.stringify(Object.assign({}, d, { hidden: [], extra: { items: [{ id: 'fw', kind: 'firewall', name: 'FW' }], links: [{ id: 'l', a: 'fw', b: 'a', type: 'vpn', label: 'VPN X' }], icons: [] }, style: 'free', styleByUser: true })));
    const s0 = T.svg(fd, 900);
    assert.ok(/vpc-prd/.test(s0) && /TRANSIT GATEWAY/.test(s0) && />FW</.test(s0) && />VPN X</.test(s0) && !/data-node/.test(s0) && !/NaN|undefined/.test(s0), 'livre sem posições = automático');
    const ed = T.svg(fd, 900, { editor: true, selected: 'fw' });
    ['root', 'tgw', 'a', 'b', 'fw'].forEach((id) => assert.ok(ed.includes(`data-node="${id}"`), 'nó ' + id));
    assert.ok(ed.includes('stroke-dasharray="5 4"'), 'selecionado realçado');
    const pathOf = (sv) => (sv.match(/<path d="(M[^"]+)" fill="none" stroke="#c23b6c"/) || [])[1];
    const before = pathOf(s0);
    fd.layout = { fw: { x: 1500, y: 900 } };
    const s1 = T.svg(fd, 900);
    assert.ok(/translate\(/.test(s1) && pathOf(s1) && pathOf(s1) !== before, 'a ligação acompanha o item arrastado');
    const vb = s1.match(/viewBox="(-?\d+) (-?\d+) (\d+) (\d+)"/).slice(1).map(Number);
    assert.ok(vb[0] + vb[2] >= 1500 + 132 && vb[1] + vb[3] >= 900 + 88, 'área cresce até o item arrastado: ' + vb);
    assert.ok(T.svg(fd, 900, { viewBox: [0, 0, 800, 600] }).includes('viewBox="0 0 800 600"'), 'área congelada durante o arraste');
    fd.layout.fw = { x: 'x', y: null };
    assert.ok(!/NaN/.test(T.svg(fd, 900)), 'posição inválida volta para a automática');
    ok('topologia livre: posições arrastadas, ligações acompanham, área cresce e congela no arraste; o book sai sem marcações do editor');
    // áreas, ligação clicável, alças e zoom
    fd.layout = {}; fd.areas = [{ id: 'ar1', title: 'Matriz <SP>', color: 'verde', x: -400, y: -300, w: 300, h: 200 }, { id: 'bad', x: 'x', y: 0, w: 10, h: 10 }];
    const sa = T.svg(fd, 900);
    assert.ok(sa.includes('>Matriz &lt;SP&gt;<') && sa.includes('stroke="#00845f"') && !/data-area|NaN/.test(sa), 'área no book, sem marcação e sem a inválida');
    const vba = sa.match(/viewBox="(-?\d+) (-?\d+)/).slice(1).map(Number); assert.ok(vba[0] <= -400 && vba[1] <= -312, 'área entra na área do desenho: ' + vba);
    const se = T.svg(fd, 900, { editor: true, selected: ['area:ar1'], selLink: 'l', zoom: 2 });
    assert.ok(se.includes('data-area="ar1"') && se.includes('data-resize="ar1"') && se.includes('data-link="l"') && se.includes('stroke="#d9d1ff"') && / width="1800"/.test(se), 'editor: área selecionável/redimensionável, ligação clicável e realçada, zoom');
    const sh = T.svg(fd, 900, { editor: true, selected: ['fw'] });
    assert.strictEqual((sh.match(/data-handle="fw"/g) || []).length, 4, 'quatro alças de ligação no item selecionado');
    assert.strictEqual((T.svg(fd, 900, { editor: true, selected: ['fw', 'a'] }).match(/data-handle=/g) || []).length, 0, 'sem alças com vários selecionados');
    assert.ok(!T.isEmpty({ data: { style: 'free', styleByUser: true, model: { networks: [] }, areas: [{ id: 'z', x: 0, y: 0, w: 100, h: 100 }] } }));
    ok('topologia livre: áreas com título e cor (no book e no editor), ligação clicável, alças de ligação e zoom');
  }
  // detalhado e compacto editáveis: sem mexer, o desenho automático; no editor, áreas de toque nos nós; depois de
  // arrastar, posições guardadas por estilo (d.views) e as linhas da árvore em ângulo reto
  {
    const base = JSON.parse(JSON.stringify(Object.assign({}, d, { hidden: [], extra: { items: [{ id: 'fw', kind: 'firewall', name: 'FW' }], links: [], icons: [] } })));
    for (const st of ['tree', 'compact']) {
      const td = Object.assign(JSON.parse(JSON.stringify(base)), { style: st, styleByUser: true });
      const auto = T.svg(td, 900);
      assert.ok(!/data-node/.test(auto) && /vpc-prd/.test(auto), st + ': automático sem marcação');
      const ed = T.svg(td, 900, { editor: true, selected: ['fw'] });
      (st === 'tree' ? ['a', 'b', 'tgw', 'fw'] : ['c:internet', 'tgw', 'fw']).forEach((id) => assert.ok(ed.includes(`data-node="${id}"`), st + ': nó ' + id));
      assert.strictEqual((ed.match(/data-handle="fw"/g) || []).length, 4, st + ': alças no editor antes de editar');
      assert.ok(ed.replace(/<g data-node[\s\S]*?<\/g>/g, '').length > 0 && ed.includes(auto.slice(auto.indexOf('>') + 1, auto.indexOf('>') + 200)), st + ': o editor mostra o mesmo desenho do book');
      td.views = { [st]: { layout: { [st === 'tree' ? 'a' : 'c:internet']: { x: 1200, y: 700 } } } };
      const moved = T.svg(td, 900);
      assert.ok(/translate\(/.test(moved) && /vpc-prd/.test(moved) && />FW</.test(moved) && !/data-node|NaN|undefined/.test(moved), st + ': editado sai com as posições livres');
      const vb = moved.match(/viewBox="(-?\d+) (-?\d+) (\d+) (\d+)"/).slice(1).map(Number);
      assert.ok(vb[0] + vb[2] >= 1200 + 150, st + ': área cresce até a rede arrastada');
      assert.ok(st === 'tree' ? / L[\d.]+,[\d.]+ L[\d.]+,[\d.]+ L/.test(moved) && /Switch \/ hub/.test(moved) : /Cada cartão reúne/.test(moved), st + ': linhas em ângulo reto (detalhado) e a legenda do estilo');
      // outro estilo continua automático; Livre não é afetado
      assert.strictEqual(T.svg(Object.assign({}, td, { style: st === 'tree' ? 'compact' : 'tree' }), 900), T.svg(Object.assign({}, base, { style: st === 'tree' ? 'compact' : 'tree', styleByUser: true }), 900), st + ': o outro estilo segue automático');
    }
    ok('topologia: detalhado e compacto editáveis (mesmas posições do automático, posições por estilo, ângulo reto e legenda)');
  }
  // topologia livre (bloco à parte, sem redes da cloud): backup, VMs…
  {
    const G = BT.blocks.get('diagram');
    const dd = G.create();
    assert.ok(G.isEmpty({ data: dd }) && /Desenho vazio/.test(G.svg(dd, 600)), 'novo: vazio');
    dd.extra.items.push({ id: 'v1', kind: 'vm', name: 'SRV-APP' }, { id: 'b1', kind: 'backup', name: 'Veeam' }, { id: 't1', kind: 'tape', name: 'LTO-8' });
    dd.extra.links.push({ id: 'k1', a: 'v1', b: 'b1', type: 'backup', label: 'Job diário' }, { id: 'k2', a: 'b1', b: 't1', type: 'replica', label: '' });
    const sv = G.svg(dd, 600);
    assert.ok(!G.isEmpty({ data: dd }) && />SRV-APP</.test(sv) && />Veeam</.test(sv) && />Job diário</.test(sv) && /Replicação/.test(sv) && !/NaN|undefined|data-node/.test(sv), 'desenha itens e ligações de backup');
    assert.ok(G.svg(Object.assign({}, dd, { style: 'tree' }), 600).includes('SRV-APP') && !/Sem redes/.test(G.svg(dd, 600)), 'sempre livre');
    ok('topologia livre (backup/VMs): bloco próprio de arrastar, ligações de backup e replicação');
  }
}

// padrões da equipe: book novo recebe as opções; bloco com opção gravada (book copiado/antigo) fica como estava
{
  BT.data = BT.data || {}; load('block-defaults.js', 'data'); load('defaults.js', 'data');
  const D = BT.data.defaults;
  assert.deepStrictEqual(JSON.parse(JSON.stringify([D.import().zabbixSeverities, D.import().zabbixAllHosts, D.import().risks, D.import().backupMode])), [[5, 4], false, ['critica', 'alta'], 'policies']); ok('padrões de fábrica: Zabbix só Desastre e Alta, sem servidores sem alerta, riscos Crítica e Alta, backup só políticas');
  const st = { groups: [{ sections: [{ blocks: [{ type: 'compare', data: { hideUnchanged: false } }, { type: 'score', data: {} }, { type: 'score', data: { show: { alerts: true } } }, { type: 'topology', data: { style: 'detailed' } }] }] }] };
  D.applyToNewBook(st);
  const [cmp, sc, scKept, topo] = st.groups[0].sections[0].blocks.map((b) => b.data);
  assert.deepStrictEqual(JSON.parse(JSON.stringify([cmp.hideUnchanged, sc.show, scKept.show, topo.style])), [true, { recs: true, alerts: false, compare: true, evolution: true }, { alerts: true }, 'free']);
  ok('book novo: comparativo oculta itens sem mudança, Cloud Security só com recomendações (alertas desligados), topologia hierárquica');
  D.load({ blockDefaults: { topologyStyle: 'detailed', scoreShow: { alerts: true } }, importDefaults: { backupMode: 'both' } });
  assert.deepStrictEqual([D.blocks().topologyStyle, D.blocks().scoreShow.alerts, D.blocks().scoreShow.recs, D.import().backupMode, D.import().zabbixSeverities.length], ['detailed', true, true, 'both', 2]); ok('padrão da equipe salvo nas configurações substitui o de fábrica (o resto continua)');
  // indicadores, comparativo e governança: usuário > equipe > fábrica
  const J2 = (x) => JSON.parse(JSON.stringify(x)), B = BT.data.blockDefaults, PS = BT.blocks.panelStyles;
  assert.deepStrictEqual(J2([B.LOOKS, B.ACCENTS]), J2([PS.LOOKS.map((x) => x[0]), PS.ACCENTS.map((x) => x[0])])); ok('padrões: a lista de estilos e cores é a mesma dos painéis');
  D.load({ blockDefaults: { panelLook: 'mosaico', panelOwn: { 'vm-panel': { look: 'noturno', accent: 'verde' }, xpto: { look: 'noturno' } }, compare: { showChart: true }, cover: { governanca: { codigo: 'EQ-1' } } } });
  const vm = BT.blocks.get('vm-panel').create(), bk = BT.blocks.get('backup-panel').create(), cp = BT.blocks.get('compare').create();
  assert.deepStrictEqual(J2([vm.look, vm.accent, bk.look, bk.accent, cp.look, cp.showChart, cp.showTable, cp.hideUnchanged, D.blocks().panelOwn.xpto]), J2(['noturno', 'verde', 'mosaico', undefined, 'mosaico', true, true, true, undefined])); ok('painel novo entra com o estilo e a cor do padrão da equipe (geral ou o do painel)');
  const auth = BT.auth; BT.auth = Object.assign({}, auth, { myBookDefaults: () => ({ panelLook: 'executivo', topologyStyle: 'compact' }) });
  assert.deepStrictEqual(J2([D.lookFor('backup-panel'), D.lookFor('vm-panel').look, D.blocks().compare.showChart, D.topologyFor()]), [{ look: 'executivo' }, 'noturno', true, { style: 'compact', styleByUser: true }]); ok('padrão do usuário vem antes do da equipe; o que ele não escolheu segue a equipe');
  BT.auth = auth;
  const gv = D.applyToNewBook({ meta: { governanca: {} }, groups: [] }).meta;
  assert.deepStrictEqual([gv.governanca.codigo, gv.governanca.area, gv.governanca.versao, 'paginas' in gv.governanca], ['EQ-1', 'Governança', '1.0', false]);
  assert.deepStrictEqual([D.coverGov({ governanca: { codigo: 'X' } }).governanca.area, D.coverGov({ govVazia: true, governanca: {} }).governanca.codigo, D.coverGov({}).governanca.codigo], [undefined, undefined, 'EQ-1']); ok('governança: já vem preenchida; a do book não é trocada e a apagada de propósito continua vazia');
  const cl = J2(B.clean({ panelLook: 'x', panelAccent: 'azul', topologyStyle: 'zz', compare: { order: 'change', showChart: 'sim' }, cover: { governanca: { codigo: ' A ', paginas: '9', area: 5 } }, extra: 1 }));
  assert.deepStrictEqual(cl, { panelAccent: 'azul', compare: { order: 'change' }, cover: { governanca: { codigo: 'A' } } }); ok('padrões recebidos: só chaves e valores conhecidos');
  D.load({});
}
// imagens e logo: um book importado não consegue injetar script pelo src (x" onerror="…)
{
  load('sanitize.js', 'core');
  assert.deepStrictEqual(['data:image/png;base64,AA', 'https://x/a.png', 'assets/img/l.svg', 'x" onerror="alert(1)', 'javascript:alert(1)', 'data:text/html,<b>', 'data:image/png;base64,A"x'].map(BT.safeSrc),
    ['data:image/png;base64,AA', 'https://x/a.png', 'assets/img/l.svg', '', '', '', 'data:image/png;base64,A%22x']); ok('imagens: src só aceita imagem (data:, http(s), assets) e não fecha o atributo');
}
// ciclo de vida do SO na planilha de servidores (EOL, EOS e situação do suporte)
{
  const lc = M.servers.lifecycle('Windows Server 2019 Standard');
  assert.deepStrictEqual([lc.eol, lc.eos, M.servers.lifecycle('Oracle Linux 8.9').eos, M.servers.supportOf('01/2020'), M.servers.supportOf('01/2040')], ['01/2024', '01/2029', '05/2032', 'Sem suporte', 'OK']);
  ok('servidores: EOL/EOS do sistema operacional e situação do suporte');
}
// comparativo: busca a pontuação nos books dos meses anteriores
(async () => {
  const books = { '2026-10': { groups: [{ sections: [{ blocks: [{ type: 'score', data: { items: [{ label: 'OCI · Tenancy', value: '80' }, { label: 'Outro', value: '10' }] } }] }] }] }, '2026-09': { groups: [{ sections: [{ blocks: [{ type: 'score', data: { items: [{ label: 'OCI · Tenancy', value: '' }] } }] }] }] } };
  BT.api = { getBook: async (k) => books[`${k.ano}-${k.mes}`] || null };
  const d = { items: [{ label: 'OCI · Tenancy', value: '89' }] };
  await B.loadScoreHistory(d, { cliente: 'acme', ano: '2026', mes: '11', area: 'infracloud' });
  assert.deepStrictEqual(JSON.parse(JSON.stringify([d.month, d.history])), ['2026-11', [{ label: 'OCI · Tenancy', mes: '2026-10', value: '80' }]]); ok('comparativo: busca a pontuação de outubro no book de outubro (ignora vazio e outros itens)');
  // ⇅ Transferir books: senhas cifradas no arquivo, senha errada não abre, arquivo validado
  const T = BT.editor.transfer;
  const box = await T._seal({ providers: { aws: { secretAccessKey: 'S3GR3D0' } } }, 'senha-forte-1');
  assert.ok(!JSON.stringify(box).includes('S3GR3D0'));
  assert.strictEqual((await T._unseal(box, 'senha-forte-1')).providers.aws.secretAccessKey, 'S3GR3D0');
  await assert.rejects(() => T._unseal(box, 'errada'), /Senha do arquivo incorreta/);
  ok('transferir books: senhas das conexões cifradas no arquivo (AES-GCM) e senha errada não abre');
  assert.throws(() => T._validate({ format: 'outro' }), /não é um book do Book Técnico/);
  assert.throws(() => T._validate({ format: 'book-tecnico-transfer', version: 9 }), /versão mais nova/);
  const vf = T._validate({ format: 'book-tecnico-transfer', version: 1, cliente: { nome: 'Acme' }, books: [{ ano: '2026', mes: '11', area: 'InfraCloud', state: { meta: {} } }, { ano: 'x', mes: '11', area: 'a', state: {} }, { ano: '2026', mes: '10', area: 'Infra' }] });
  assert.strictEqual(vf.books.length, 1); ok('transferir books: arquivo de outro tipo ou versão é recusado; books inválidos ficam de fora');
  {
    // projeto salvo no editor (Arquivo › Salvar projeto) também entra pela importação de books
    const pf = T._validate({ app: 'book-tecnico', savedAt: '2026-11-30T10:00:00Z', meta: { cliente: 'Acme', ano: '2026', mes: '11', area: 'InfraCloud' }, groups: [{ id: 'g', title: 'OCI', sections: [] }] });
    assert.deepStrictEqual(JSON.parse(JSON.stringify([pf.project, pf.cliente.nome, pf.books.length, pf.books[0].ano, pf.books[0].mes, pf.books[0].area, pf.books[0].state.groups[0].title, 'app' in pf.books[0].state])), [true, 'Acme', 1, '2026', '11', 'InfraCloud', 'OCI', false]);
    assert.ok(T.isProject({ meta: {}, groups: [] }) && !T.isProject({ format: 'book-tecnico-transfer', meta: {}, groups: [] }));
    ok('importar books: aceita o projeto salvo (.book.json) como um book');
  }

  // 📄 sessão do book original (GERAR-BOOK "sessao-<cliente>.json") → itens da revisão + relatório
  BT.uid = ((n) => (p) => p + (++n))(0); BT.session = { MONTHS: ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'] };
  for (const f of ['core/sanitize.js', 'import/mappers/storage.js', 'import/mappers/baseline.js', 'import/legacy-session.js']) vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8'), { window: { BT } });
  {
    // "Todos os recursos" do portal Azure em português vira o Baseline (contagem por tipo)
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'import', 'detect.js'), 'utf8'), { window: { BT } });
    const F = ['NOME', 'TIPO', 'GRUPO DE RECURSOS', 'LOCAL', 'ASSINATURA', 'LINK DE RECURSOS'];
    assert.deepStrictEqual([BT.importer.detect.provider(F, 'recursos.csv'), BT.importer.detect.kind(F)], ['azure', 'baseline']);
    const prevP = BT.data.providers; BT.data.providers = Object.assign({}, prevP, { azure: { label: 'Azure' } });
    const rows = [['a', 'Conjunto de escalas da máquina virtual'], ['b', 'Conjunto de escalas da máquina virtual'], ['c', 'Serviço do Kubernetes'], ['d', 'Banco de dados SQL'], ['e', 'Coisa nova']].map(([n, t]) => ({ NOME: n, TIPO: t }));
    const bl = BT.importer.mappers.baseline.map({ fields: F, rows }, 'azure', { sheets: [] });
    BT.data.providers = prevP;
    assert.deepStrictEqual(JSON.parse(JSON.stringify(bl.map((x) => [x.categoria, x.qtd, x._known]))), [['Scale Sets (VMSS)', '2', true], ['Kubernetes (AKS)', '1', true], ['SQL Databases', '1', true], ['Coisa nova', '1', false]]);
    ok('importar: "Todos os recursos" do portal Azure em português vira o Baseline com as categorias certas');
  }
  // Baseline Geral somado, textos breves, capa e Microsoft 365
  {
    const J = (x) => JSON.parse(JSON.stringify(x));
    const prevP = BT.data.providers;
    BT.book = BT.book || {};
    for (const x of ['blocks/kpi.js', 'data/providers.js', 'import/detect.js', 'import/wizard.js', 'import/zip-import.js', 'import/m365.js', 'import/gws.js', 'import/auto-text.js', 'book/renderer.js']) vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'js', x), 'utf8'), { window: { BT }, console });
    BT.core.utils.today = () => '01/12/2026'; BT.core.utils.monthLabel = (m, a) => `Novembro de ${a}`; BT.core.utils.clone = J;
    BT.importer.mappers.raw = BT.importer.mappers.raw || { key: 'raw', dynamicColumns: (sh) => sh.fields.map((x) => ({ key: x, name: x, on: true })), map: (sh) => sh.rows.map((r) => Object.assign({}, r)) };
    BT.importer.mappers.servers = BT.importer.mappers.servers || { key: 'servers', summary: () => [] };
    const T = { meta: { cliente: 'Acme', mes: '11', ano: '2026' }, groups: [{ id: 'g0', title: 'Book', sections: [{ id: 'ob', title: 'Objetivo', blocks: [{ type: 'text', data: { html: '<p>Apresentar a visão técnica e operacional do ambiente do cliente, consolidando inventário, topologia, segurança, incidentes e recomendações técnicas.</p>' } }] }] },
      { id: 'g', title: 'Visão Geral', sections: [{ id: 'bl', title: 'Baseline Geral', blocks: [{ id: 'kp', type: 'kpi', data: { title: 'x', items: [{ label: 'OCI', value: '' }] } }, { id: 'tb', type: 'table', data: { title: 'Baseline de recursos', columns: [{ name: 'Ambiente' }, { name: 'Categoria' }, { name: 'Quantidade' }], rows: [['', '', '']] } }] }] }] };
    const bl = (provider, list) => ({ id: provider, kind: 'data', include: true, provider, api: true, tokens: [provider, 'baseline'], entry: { name: 'Baseline' }, path: provider, dest: '', how: 'new', parsed: { name: 'b', sheets: [{ name: 'b', fields: ['resource_type'], rows: list.map((x) => ({ resource_type: x })), aoa: [] }] } });
    const sync = async (...its) => { BT.importer.zip.prepare(its, T); return BT.importer.zip.applyItems(T, its, {}); };
    const sec = T.groups[1].sections[0]; const tb = sec.blocks.find((b) => b.id === 'tb');
    await sync(bl('aws', ['EC2 Instance', 'EC2 Instance', 'VPC']));
    await sync(bl('azure', ['SQL server']));
    await sync(bl('vmware', ['Virtual Machine', 'Host ESXi']));
    assert.deepStrictEqual(J(tb.data.rows), [['AWS', 'EC2 Instances', '2'], ['AWS', 'VPCs', '1'], ['Azure', 'SQL Servers', '1'], ['VMware', 'VMs', '1'], ['VMware', 'Hosts ESXi', '1']]);
    const kpi = () => sec.blocks.find((b) => b.type === 'kpi').data.items;
    assert.deepStrictEqual(J([kpi()[0].value, { label: kpi()[1].label, value: kpi()[1].value }, sec.blocks.filter((b) => b.type === 'table').length]), ['6', { label: 'EC2 Instances/VMs', value: '3' }, 1]);
    ok('baseline: sincronizar uma cloud por vez soma com as outras (clouds e on-premises) na mesma planilha e nos indicadores');
    assert.ok(!tb.data.note); ok('importação: a nota "Fonte: …" não vem por padrão');
    await sync(bl('aws', ['EC2 Instance']), bl('azure', ['SQL server', 'SQL server']));
    assert.deepStrictEqual(J(tb.data.rows.map((r) => r.join('|'))), ['VMware|VMs|1', 'VMware|Hosts ESXi|1', 'AWS|EC2 Instances|1', 'Azure|SQL Servers|2']); assert.strictEqual(kpi()[0].value, '5');
    ok('baseline: sincronizar de novo troca só as linhas daquela cloud (sem repetir)');
    { // API genérica: a seção é procurada só no menu escolhido (o "Servidores" do On-Premises, não o da OCI)
      const T5 = { meta: T.meta, groups: [{ id: 'go', title: 'OCI', provider: 'oci', sections: [{ id: 'so', title: 'Servidores', blocks: [] }] }, { id: 'gp', title: 'VMware / On-Prem', sections: [{ id: 'sp', title: 'Servidores', blocks: [] }] }] };
      const gi = { id: 'ga', kind: 'data', include: true, api: true, provider: 'restapi', global: true, path: 'API', entry: { name: 'x' }, destTitle: 'Servidores', newTitleHint: 'Servidores', forceMapper: 'raw', tableTitle: 'Servidores (api.x)', adoptEmpty: true, shareSection: true, groupHint: 'on-prem', scopeGroup: 'on-prem', how: 'new', dest: '', tokens: [],
        parsed: { name: 'x', sheets: [{ name: 'Servidores (api.x)', fields: ['Name'], rows: [{ Name: 'srv-a' }], aoa: [] }] } };
      BT.importer.zip.prepare([gi], T5); await BT.importer.zip.applyItems(T5, [gi], {});
      assert.ok(!T5.groups[0].sections[0].blocks.length && T5.groups[1].sections[0].blocks.some((b) => b.type === 'table' && b.data.rows.length === 1), JSON.stringify(T5.groups));
      ok('API genérica: os dados vão para a seção do menu escolhido, mesmo com uma seção de mesmo nome em outro menu');
    }
    const tx = sec.blocks.find((b) => b.type === 'text');
    assert.ok(/soma 5 recursos em 3 ambientes/.test(tx.data.html) && /ambiente Acme em novembro de 2026/.test(T.groups[0].sections[0].blocks[0].data.html), tx.data.html);
    tx.data.html = '<p>Texto do técnico</p>'; await sync(bl('aws', ['VPC'])); assert.strictEqual(tx.data.html, '<p>Texto do técnico</p>');
    sec.blocks = sec.blocks.filter((b) => b.type !== 'text'); await sync(bl('aws', ['VPC'])); assert.ok(!sec.blocks.some((b) => b.type === 'text'));
    ok('textos breves: gerados com os números, não trocam o que foi escrito e não voltam se apagados');
    await BT.importer.zip.applyItems(T, [{ kind: 'data', include: true, provider: 'gcp', mapper: 'servers', items: [{}, {}], selected: new Set([0, 1]), columns: [], path: 'x', how: 'new', dest: 'ob', tokens: [] }], { opts: { kpi: false, charts: false } });
    assert.ok(tb.data.rows.some((r) => r.join('|') === 'GCP|VM Instances|2')); ok('baseline: ZIP sem arquivo de baseline conta as planilhas importadas');

    // indicadores somados de uma planilha
    {
      const K = BT.blocks.get('kpi'); const blkK = sec.blocks.find((b) => b.type === 'kpi');
      const TT = { groups: [{ title: 'G', sections: [{ id: 's', title: 'S', blocks: [{ id: 't1', type: 'table', data: { columns: [{ name: 'Ambiente' }, { name: 'Categoria' }, { name: 'Quantidade' }], rows: [['AWS', 'Subnets', '79'], ['AWS', 'Servidores', '10'], ['Azure', 'VNets', '3'], ['Azure', 'Servidores', '1.234'], ['', '', '']] } }, { id: 'k', type: 'kpi', data: { items: [] } }] }] }] };
      const base = { block: 't1', valueCol: 2, valueName: 'Quantidade', labelCol: 1, labelName: 'Categoria', all: false, picks: [] };
      const t1 = { block: TT.groups[0].sections[0].blocks[0], rows: TT.groups[0].sections[0].blocks[0].data.rows.slice(0, 4) };
      const list = K.entries(t1, base); const key = (g, l) => list.find((e) => e.g === g && e.l === l).key;
      const two = Object.assign({}, base, { picks: K.toPicks(list, new Set([key('AWS', 'Subnets'), key('Azure', 'VNets')])) });
      const one = Object.assign({}, base, { picks: K.toPicks(list, new Set([key('AWS', 'Servidores')])) });
      const every = Object.assign({}, base, { picks: K.toPicks(list, new Set([key('AWS', 'Servidores'), key('Azure', 'Servidores')])) });
      assert.deepStrictEqual(J([K.autoLabel(two), K.sumValue(two, TT), K.sumValue(one, TT), K.autoLabel(every), K.sumValue(every, TT), K.sumValue(Object.assign({}, base, { all: true }), TT), K.sumValue(Object.assign({}, two, { block: 'x' }), TT)]), ['Subnets/VNets', '82', '10', 'Servidores', '1244', '1326', null]);
      assert.strictEqual(K.sumValue(Object.assign({}, every, { valueCol: -1, valueName: '' }), TT), '2'); // contar linhas
      ok('indicadores: somam as linhas escolhidas da planilha, com o texto "A/B" quando são duas ou mais');
      TT.groups[0].sections[0].blocks[0].data.rows.push(['GCP', 'Servidores', '5'], ['GCP', 'Subnets', '1,5']);
      TT.groups[0].sections[0].blocks[0].data.columns.reverse(); TT.groups[0].sections[0].blocks[0].data.rows.forEach((x) => x.reverse());
      const kb = TT.groups[0].sections[0].blocks[1]; kb.data.items = [{ label: 'x', value: '', sum: every }, { label: 'y', value: '', sum: one }, { label: 'z', value: '7' }, { label: 'w', value: '', sum: two }];
      K.refresh(TT); assert.deepStrictEqual(J(kb.data.items.map((i) => i.value)), ['1249', '10', '7', '83,5']);
      assert.ok(/>1249</.test(K.render(kb, { state: TT, target: 'preview' }).replace(/\s/g, '')));
      ok('indicadores: ambiente novo entra sozinho, coluna que muda de lugar continua certa e valor digitado fica');
      blkK.data.items.push({ label: 'Meu número', value: '42' }); await sync(bl('aws', ['VPC', 'VPC']));
      const now = sec.blocks.find((b) => b.type === 'kpi').data.items;
      assert.ok(now.some((i) => i.label === 'Meu número' && i.value === '42') && sec.blocks.filter((b) => b.type === 'kpi').length === 1 && now[0].value === String(tb.data.rows.reduce((x, y) => x + Number(y[2]), 0)));
      ok('baseline: sincronizar não apaga os indicadores montados pelo técnico (os ligados à planilha recalculam)');
      vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'core', 'utils.js'), 'utf8').match(/  U\.remapBlockRefs = [\s\S]*?\n  \}\);/)[0], { U: BT.core.utils });
      const refs = [{ type: 'kpi', data: { items: [{ sum: { block: 'a' } }, {}] } }, { type: 'chart', data: { table: { blockId: 'a' } } }, { type: 'vm-panel', data: { fromTable: { block: 'b' } } }];
      BT.core.utils.remapBlockRefs(refs, { a: 'A' });
      assert.deepStrictEqual(J([refs[0].data.items[0].sum.block, refs[1].data.table.blockId, refs[2].data.fromTable.block]), ['A', 'A', 'b']);
      ok('copiar book ou seção: indicadores, gráficos e painéis continuam ligados à planilha copiada');
    }
    // textos breves na sincronização: só em seção e menu sem nada escrito
    {
      const mk = (txt) => ({ meta: {}, groups: [{ id: 'a', title: 'AWS', provider: 'aws', sections: [{ id: 'a1', title: 'Servidores', blocks: [{ type: 'table', data: { columns: [{ name: 'Hostname' }], rows: [['x']] } }] }, { id: 'a2', title: 'Geral', blocks: txt ? [{ type: 'text', data: { html: txt } }] : [] }] }] });
      const A = BT.importer.autoText; const it = [{ dest: 'a1', provider: 'aws' }];
      const free = mk(''), busy = mk('<p>Escrito pelo técnico</p>'); const has = (x) => x.groups[0].sections[0].blocks.some((b) => b.type === 'text');
      assert.deepStrictEqual(J([A.status(free, it), A.status(busy, it), A.status(free, [{ dest: 'x', newTitle: 'Nada a ver' }])]), [{ total: 1, free: 1 }, { total: 1, free: 0 }, { total: 0, free: 0 }]);
      A.apply(free, null, { emptyMenuOnly: true }); A.apply(busy, null, { emptyMenuOnly: true });
      assert.deepStrictEqual([has(free), has(busy), A.status(free, it).free], [true, false, 1]); // texto automático sem mudança não conta como escrito
      A.apply(busy); assert.ok(has(busy)); // o botão da capa olha só a seção
      ok('textos breves: ao sincronizar só entram se não houver nada escrito na seção e no menu');
    }

    assert.deepStrictEqual(J([BT.book.coverTime({ time: 'infraCloud', area: 'Network' }), BT.book.coverTime({ time: 'SRE', area: 'InfraCloud' }), BT.book.coverArea({}), BT.book.coverArea({ areaTecnica: 'Segurança' }), BT.book.coverArea({ areaTecnica: '' })]), ['Network', 'SRE', 'MSP', 'Segurança', '']);
    assert.deepStrictEqual(J([BT.book.coverTeam({ area: 'MSP', time: 'InfraCloud' }), BT.book.coverTeam({ area: '', time: 'InfraCloud' }), BT.book.coverTeam({ area: 'MSP', time: '' }), BT.book.coverTeam({})]), [[['Área técnica', 'MSP'], ['Time', 'InfraCloud']], [['Time', 'InfraCloud']], [['Área técnica', 'MSP']], []]);
    {
      const B0 = BT.importer.mappers.baseline; const cats = (p, l) => B0.map({ fields: ['resource_type'], rows: l.map((x) => ({ resource_type: x })) }, p, { sheets: [] }).map((x) => x.categoria);
      assert.deepStrictEqual(J([cats('oci', ['Instance', 'Cluster', 'NetworkSecurityGroup', 'PublicIp', 'Vault']), cats('azure', ['microsoft.compute/virtualmachines', 'microsoft.network/networksecuritygroups', 'microsoft.network/publicipaddresses']), cats('aws', ['EC2 Instance', 'Security Group']), cats('gcp', ['Compute Instance']), cats('vmware', ['Cluster'])]),
        [['Instances', 'OKE Clusters', 'Network Security Groups', 'Public IPs', 'Vaults'], ['Virtual Machines', 'NSGs', 'Public IP Addresses'], ['EC2 Instances', 'Security Groups'], ['VM Instances'], ['Clusters']]);
      ok('baseline: cada cloud mantém o nome do recurso nela');
      const tb2 = { id: 'tb2', type: 'table', data: { columns: [{ name: 'Ambiente' }, { name: 'Categoria' }, { name: 'Quantidade' }], rows: [['AWS', 'Security Groups', '4'], ['Azure', 'NSGs', '3'], ['OCI', 'Instances', '2'], ['Azure', 'Virtual Machines', '1']] } };
      const s2 = { blocks: [{ id: 'k2', type: 'kpi', data: { items: [] } }, tb2] }; const go = () => BT.importer.refreshBaseline(s2, tb2, { charts: false });
      go(); assert.deepStrictEqual(J(s2.blocks[0].data.items.map((i) => [i.label, i.value])), [['Recursos', '10'], ['Security Groups/NSGs', '7'], ['Instances/Virtual Machines', '3']]);
      ok('indicadores do baseline: nomes de cada cloud juntos, como "Security Groups/NSGs"');
      const sm = (picks, auto) => ({ block: 'tb2', valueCol: 2, valueName: 'Quantidade', labelCol: 1, labelName: 'Categoria', picks, auto });
      s2.blocks[0].data = { items: [{ label: 'Servidores', value: '9', sum: sm([{ g: '*', l: 'Servidores' }], 'Servidores') }, { label: 'Meu texto', value: '9', sum: sm([{ g: 'OCI', l: 'Servidores' }], 'Servidores') }, { label: 'Fixo', value: '5' }] };
      go(); assert.deepStrictEqual(J(s2.blocks[0].data.items.map((i) => [i.label, i.value])), [['Instances/Virtual Machines', '3'], ['Meu texto', '2'], ['Fixo', '5']]);
      ok('indicadores montados à mão com os nomes antigos continuam somando certo');
    }
    ok('capa: Time = o escolhido no book e Área técnica = MSP, os dois editáveis (apagado some da capa)');

    const sh = (name, rows) => ({ name, rows, fields: Object.keys(rows[0] || {}) });
    const F = { name: 'x.xlsx', sheets: [sh('CollectionInfo', [{ Key: 'TenantName', Value: 'Acme' }, { Key: 'TenantId', Value: 't1' }]), sh('Users', [{ UserPrincipalName: 'a@x', AccountEnabled: 'TRUE', UserType: 'Member', Licensed: 'TRUE' }, { UserPrincipalName: 'b@x', AccountEnabled: 'FALSE', UserType: 'Member', Licensed: 'FALSE' }]),
      sh('Licenses', [{ SkuPartNumber: 'PREMIUM', EnabledUnits: '122', ConsumedUnits: '78' }, { SkuPartNumber: 'WINDOWS_STORE', EnabledUnits: '1,000,000', ConsumedUnits: '0' }]), sh('SharePoint', [{ SiteName: 'Início', SiteUrl: 'https://x/', Owner: '', StorageUsedGB: '2,389.83', LastContentModifiedDate: '11/30/26' }]),
      sh('Mailboxes', [{ DisplayName: 'A', PrimarySmtpAddress: 'a@x', TotalItemSizeGB: '65.56', LastLogonTime: '2020-01-01', IsDeleted: 'False' }]), sh('MFA', [{ UserPrincipalName: 'a@x', IsMfaRegistered: 'FALSE', MethodsRegistered: 'Password' }, { UserPrincipalName: 'b@x', IsMfaRegistered: 'FALSE', MethodsRegistered: 'Password' }]),
      sh('SecureScore', [{ CurrentScore: '70.22', MaxScore: '267', ScorePercent: '26.3' }]), sh('Findings', [{ Area: 'Identity', Severity: 'High', Finding: 'f', Recommendation: 'r' }])] };
    assert.ok(BT.importer.m365.isAssessment(F) && !BT.importer.m365.isAssessment({ sheets: [sh('CSV', [{ a: 1 }])] }));
    const its = await BT.importer.m365.items(BT.importer.m365.fromAssessment(F), { api: false, key: {} });
    const rowsOf = (t) => its.find((x) => x.tableTitle === t).parsed.sheets[0].rows;
    assert.deepStrictEqual(J([rowsOf('Licenças MS 365').length, rowsOf('SharePoint')[0]['Uso (GB)'], rowsOf('SharePoint')[0]['Última atividade'], rowsOf('Contas sem MFA').map((r) => r['Usuário'])]), [1, '2389,83', '2026-11-30', ['a@x']]);
    assert.strictEqual(its.find((x) => x.origin === 'score-m365').blocks[0].data.items[0].value, '26.3'); // 26,3% (e não 70,22)
    ok('Microsoft 365: planilha do assessment vira as seções do book (pontuação em %, licença gratuita sem uso e conta bloqueada de fora)');
    BT.store = Object.assign(BT.store || {}, { makeSection: (x) => Object.assign({ id: BT.uid('sec'), blocks: [] }, x), makeGroup: (x) => Object.assign({ id: BT.uid('grp'), sections: [] }, x) });
    const g365 = { id: 'm', title: 'Microsoft 365', provider: '', sections: [{ id: 'sx', title: 'Security', blocks: [] }] }; T.groups.push(g365);
    BT.importer.zip.prepare(its, T); await BT.importer.zip.applyItems(T, its, {});
    const sx = g365.sections.find((x) => x.id === 'sx');
    assert.ok(sx.blocks.some((b) => b.type === 'score') && g365.sections.some((x) => x.title === 'Exchange') && /26,3%/.test(sx.blocks.find((b) => b.type === 'text').data.html));
    ok('Microsoft 365: usa o menu feito à mão (sem provedor) e a seção "Security", com texto breve');
    assert.deepStrictEqual(J(BT.importer.m365.findings([{ kind: 'm365_domains', rows: [{ 'Domínio': 'x.com', SPF: 'Não verificado', DMARC: 'Não', 'Política DMARC': '' }] }]).map((r) => r.Achado)), ['DMARC ausente em x.com']); ok('Microsoft 365: domínio sem resposta de DNS não vira recomendação');
    // Google Workspace: as mesmas seções do Microsoft 365, num menu próprio
    {
      const R = (kind, rows) => ({ kind, name: kind, fields: Object.keys(rows[0] || {}), rows });
      const res = [R('tenant', [{ 'Tenant': 'ACME', 'Usuários': '3', 'Ativos': '2', 'Bloqueados': '1', 'Domínios': '2' }]), R('gws_licenses', [{ 'Licença': 'Workspace Business Standard', 'Compradas': '50', 'Atribuídas': '30', 'Livres': '20' }]),
        R('gws_drive', [{ 'Usuário': 'Ana', 'Conta': 'a@x', 'Uso (GB)': '2,00', 'Última atividade': '' }]), R('gws_gmail', [{ 'Nome': 'Ana', 'E-mail': 'a@x', 'Uso (GB)': '1,00', 'Última atividade': '2020-01-01', 'Criada em': '' }]),
        R('gws_2sv', [{ 'Nome': 'Caio', 'Usuário': 'c@x', '2SV obrigatória': 'Não', 'Último login': 'Nunca' }]), R('gws_admins', [{ 'Função': 'Super administrador', 'Nome': 'Ana', 'Usuário': 'a@x' }]),
        R('gws_alerts', []), R('gws_domains', [{ 'Domínio': 'x.com', SPF: 'Sim', DMARC: 'Sim', 'Política DMARC': 'none', 'DKIM (google._domainkey)': 'Não' }]),
        R('gws_health', [{ 'ID': 'g1', 'Serviço': 'Gmail', 'Tipo': 'Incidente', 'Título': 't', 'Início': '2026-11-05', 'Resolvido': 'Sim' }])];
      assert.deepStrictEqual(J(BT.importer.gws.findings(res).map((r) => [r.Prioridade, r.Achado])), [['Alta', '1 conta ativa sem verificação em duas etapas'], ['Média', 'DMARC só em monitoramento em x.com'], ['Média', 'DKIM do Google não publicado em x.com'], ['Baixa', '20 de 50 licenças Workspace Business Standard livres']]);
      ok('Google Workspace: melhorias (2SV, DMARC, DKIM, licenças livres)');
      const gi = await BT.importer.gws.items(res, { key: { ano: '2026', mes: '11' } });
      const T4 = { meta: {}, groups: [{ id: 'op', title: 'Operações', sections: [] }] };
      BT.importer.zip.prepare(gi, T4); await BT.importer.zip.applyItems(T4, gi, {});
      const gw = T4.groups.find((x) => x.provider === 'gws');
      assert.deepStrictEqual(J([gw.title, gw.sections.map((x) => x.title)]), ['Google Workspace', ['Geral', 'Licenças', 'Drive', 'Gmail', 'Segurança', 'Saúde dos serviços']]);
      assert.ok(T4.groups.find((x) => x.id === 'op').sections.some((x) => x.blocks.some((b) => b.type === 'table' && /Google Workspace/.test(b.data.title))));
      const gml = gw.sections.find((x) => x.title === 'Gmail');
      assert.ok(gml.blocks.some((b) => b.type === 'kpi' && b.data.items.some((i) => /sem atividade/i.test(i.label) && i.value === '1')));
      ok('Google Workspace: menu próprio com Geral, Licenças, Drive, Gmail, Segurança e Saúde; melhorias em Operações');
      BT.importer.autoText.apply(T4);
      const txt = (t) => (gw.sections.find((x) => x.title === t).blocks.find((b) => b.type === 'text') || { data: {} }).data.html || '';
      assert.ok(/Google Workspace tem 3 usuários/.test(txt('Geral')) && /sem verificação em duas etapas/.test(txt('Segurança')) && /O Google publicou/.test(txt('Saúde dos serviços')) && /caixa do Gmail/.test(txt('Gmail')));
      ok('Google Workspace: textos breves de cada seção');
    }
    // mês sem nenhum item: a planilha copiada do mês anterior é esvaziada
    {
      const sec = { id: 'sg', title: 'Segurança', blocks: [{ id: 'mf', type: 'table', data: { title: 'Contas sem MFA', columns: [{ name: 'Nome' }, { name: 'Usuário' }], rows: [['A', 'a@x']] } }] };
      const hs = { id: 'sh', title: 'Saúde dos serviços', blocks: [{ id: 'c1', type: 'chart', data: { origin: 'm365-hea-m365', kind: 'donut', labels: ['x'], series: [] } }, { id: 'h1', type: 'table', data: { title: 'Alertas do 365 no mês', columns: [{ name: 'ID' }], rows: [['1']] } }] };
      const T3 = { meta: {}, groups: [{ id: 'g3', title: 'Microsoft 365', provider: 'm365', sections: [sec, hs] }] };
      const empty = (k) => ({ kind: k, rows: [], fields: [] });
      const list = await BT.importer.m365.items([empty('m365_mfa'), empty('m365_health'), empty('m365_admins')], { key: {} });
      BT.importer.zip.prepare(list, T3);
      assert.deepStrictEqual(J(list.map((x) => [x.kind, x.tableTitle])), [['clear', 'Contas sem MFA'], ['clear', 'Alertas do 365 no mês']]); // sem planilha no book: nada a fazer
      await BT.importer.zip.applyItems(T3, list, {});
      assert.deepStrictEqual(J([sec.blocks[0].data.rows, hs.blocks.map((b) => b.id), hs.blocks[0].data.rows]), [[['', '']], ['h1'], [['']]]);
      const none = await BT.importer.m365.items([], { key: {} }); BT.importer.zip.prepare(none, T3); assert.strictEqual(none.length, 0);
      ok('Microsoft 365: sem itens no mês, as linhas do mês anterior saem (e fonte que falhou não apaga nada)');
      const D = (v) => BT.importer.m365.fromAssessment({ sheets: [sh('OneDrive', [{ OwnerDisplayName: 'A', LastContentModifiedDate: v }])] }).find((x) => x.kind === 'm365_onedrive').rows[0]['Última atividade'];
      assert.deepStrictEqual([D('11/30/26'), D('30/11/26'), D('30/11/2026 10:00'), D('2026-11-30')], Array(4).fill('2026-11-30'));
      ok('Microsoft 365: datas com o dia primeiro não viram mês 30');
    }
    // novo book só com a estrutura: nenhum número do mês anterior
    {
      vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'core', 'session.js'), 'utf8'), { window: { BT }, console });
      const blk = (type, data) => ({ id: BT.uid('b'), type, include: true, data });
      const src = { meta: {}, groups: [{ id: 'g', title: 'AWS', sections: [{ id: 's', title: 'S', autoText: true, blocks: [
        blk('vm-panel', { title: 'VMs', show: { so: false }, vms: [{ n: 1 }] }), blk('backup-panel', { policies: [1], jobs: [2], resumo: 'meu' }), blk('object-storage', { buckets: [1] }), blk('storage-health', { devices: [1] }),
        blk('monitor', { z: { a: 1 }, show: {} }), blk('topology', { title: 't', hidden: ['x'], model: { networks: [1], hubs: [], links: [] }, extra: { items: [{ id: 'fw', kind: 'firewall' }], links: [], icons: [] }, views: { tree: { layout: { fw: { x: 1, y: 2 } }, areas: [{ id: 'z' }] } } }),
        blk('score', { items: [{ label: 'Score', value: '80', detail: 'd' }], recs: { columns: ['a'], rows: [['x']] }, alerts: { columns: ['a'], rows: [['y']] }, history: [{ mes: '2026-10' }] }),
        blk('chart', { source: 'manual', labels: ['a'], series: [{ name: 'n', values: [5] }] }),
        blk('text', { html: '<p>Há 5 VMs.</p>', auto: '<p>Há 5  VMs.</p>' }), blk('text', { html: '<p>Escrito</p>' }), blk('text', { html: '<p>Mexido</p>', auto: '<p>Auto</p>' }),
        blk('diagram', { kind: 'diagram', extra: { items: [{ id: 'v', kind: 'vm', name: 'SRV' }], links: [], icons: [] }, layout: { v: { x: 5, y: 6 } } })] }] }] };
      const out = J(BT.session.copyState(src, 'structure')); const s = out.groups[0].sections[0]; const d = s.blocks.map((b) => b.data);
      assert.deepStrictEqual([d[0].vms, d[0].title, d[0].show, d[1].policies, d[1].jobs, d[1].resumo, d[2].buckets, d[3].devices, d[4].z], [[], 'VMs', { so: false }, [], [], 'meu', [], [], null]);
      assert.deepStrictEqual([d[5].model.networks, d[5].hidden, d[6].items[0].value, d[6].items[0].label, d[6].recs.rows, d[6].alerts.rows, d[6].history, d[7].series[0].values], [[], ['x'], '', 'Score', [], [], undefined, ['']]);
      assert.deepStrictEqual([d[8].html, d[9].html, d[10].html, s.autoText], ['', '<p>Escrito</p>', '<p>Mexido</p>', undefined]);
      assert.deepStrictEqual([d[5].extra.items.length, d[5].views.tree.layout.fw, d[5].views.tree.areas.length, d[11].extra.items[0].name, d[11].layout.v], [1, { x: 1, y: 2 }, 1, 'SRV', { x: 5, y: 6 }]); // desenho feito à mão vem igual
      const all = J(BT.session.copyState(src, 'all')).groups[0].sections[0].blocks.map((b) => b.data);
      assert.deepStrictEqual([all[0].vms.length, all[8].html, all[6].items[0].value], [1, '<p>Há 5 VMs.</p>', '80']);
      ok('novo book "só a estrutura": painéis, score, topologia, gráficos e textos automáticos saem sem os dados do mês anterior');
      const gsrc = { meta: {}, groups: [{ id: 'g', title: 'G', sections: [{ id: 's', title: 'S', blocks: [{ id: 'grid1', type: 'grid', include: true, data: { cols: 2, widths: [50, 50], cells: [
        [{ id: 'tb', type: 'table', include: true, data: { columns: [{ name: 'A' }], rows: [['x']] } }], [{ id: 'ch', type: 'chart', include: true, data: { source: 'table', table: { blockId: 'tb' } } }]] } }] }] }] };
      const gc = J(BT.session.copyState(gsrc, 'structure')).groups[0].sections[0].blocks[0];
      const [tb, ch] = [gc.data.cells[0][0], gc.data.cells[1][0]];
      assert.ok(gc.id !== 'grid1' && tb.id !== 'tb' && ch.data.table.blockId === tb.id, 'ids novos e o gráfico aponta para a planilha nova');
      assert.deepStrictEqual(tb.data.rows, [['']]);
      ok('novo book: blocos dentro da grade ganham ids novos, perdem os dados do mês e o gráfico continua ligado à planilha');
    }
    BT.data.providers = prevP;
  }
  const L = BT.importer.legacy;
  const sess = {
    v: 5, savedAt: '2026-10-06T00:00:00Z',
    fields: { 'h-nome': 'Acme', 'h-mes-m': '09', 'h-mes-y': '2026', 'h-resp': 'Fulano', 'h-team': 'infraCloud', 'h-obj': 'Objetivo do book', 'c-oci': true, 'c-vmware': false,
      'gov-codigo': 'X-1', 'gov-paginas': '', 'obs-sec-oci': 'O ambiente manteve o Security Score 87 no mês.', 'bk-n-vmware': 'texto de outro ambiente', 'zbx-token': 'tok-secreto', 'zbx-url': 'https://zbx.exemplo', 'obs-xyz': 'campo estranho', 'tt-ferramentas': 'Nome' },
    tables: { 'r-eq': { rows: [{ cols: '', vals: ['Ana', 'Infra', 'Analista'] }], headers: ['Nome', 'Torre', 'Função'] }, 'r-inc': { rows: [], headers: [] }, 'r-zz': { rows: [{ vals: ['a'] }] } },
    images: { 'ig-topo-oci': [{ src: 'data:image/png;base64,iVBORw0KGgo=', name: 'topo.png', cap: 'Diagrama' }], 'ig-sec-oci': [{ src: 'blob:xx', name: 'x.png', cap: 'Score' }] },
    sources: [{ id: 's1', label: 'OCI - Setembro 2026', provider: { key: 'oci' }, loaded: true, rows: [{ hostname: 'SRV-DB-01', ip: '10.0.0.1', os: 'Windows Server 2019', location: 'OCI – sa-saopaulo-1', role: 'Banco de Dados', status: 'Ativo' }] },
      { id: 's2', label: 'OCI - Agosto 2026', provider: { key: 'oci' }, loaded: true, rows: [{ hostname: 'SRV-DB-01' }] }],
    storSources: [], storageData: [], baselineData: [{ provider: 'oci', label: 'all', total: 5, rows: [{ categoria: 'Block Volumes', qtd: 5 }] }], vcnData: { oci: [{ name: 'vcn-a', cidr: '10.0.0.0/16', compartment_path: '/ root', igw: 'Internet Gateway', nat: '' }] },
    zbx: { group: 'G', periodLabel: '01/09/2026 – 30/09/2026', totalHosts: 3, totalAlerts: 900, totalAlertsRelevant: 12, bySeverityRelevant: { 4: 10, 5: 2 }, currentCpuItems: [{ host: 'h1', val: 91 }], currentMemItems: [], currentDiskItems: [{ host: 'h2', fs: 'C:', val: 95, triggerId: '7' }],
      diskCritical: [{ name: 'h2', trigger: 'C:: Disk space is critically low', resolved: false, trigId: '7' }, { name: 'h3', trigger: '/var: Disk space is low', resolved: false, trigId: '8' }], topCpu: [{ host: 'h1', avg: 85.2, count: 4, curVal: 91 }], topMem: [], top5MemOverview: [], timeBuckets: [{ label: '1/9', cpu: 1, mem: 0, disk: 2 }], problems: [] }
  };
  assert.ok(L.isSession(sess) && !L.isSession({ groups: [], meta: {} })); ok('sessão do original: reconhece o .json do book original (e não confunde com projeto do Book Técnico)');
  const cv = L.convert(sess);
  const by = (k, t) => cv.items.filter((i) => i.kind === k && (!t || i.destTitle === t));
  const mfi = by('manifest')[0].manifest;
  assert.deepStrictEqual([mfi.cliente, mfi.mes, mfi.ano, mfi.responsavel, mfi.ambientes, JSON.stringify(mfi.governanca)], ['Acme', '09', '2026', 'Fulano', 'OCI', '{"codigo":"X-1"}']); ok('sessão do original: capa (cliente, mês, responsável, ambientes) e só a governança preenchida');
  const srv = by('data', 'Servidores');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(srv.map((i) => [i.include, i.forceMapper, i.preItems[0].role]))), [[true, 'servers', 'Banco de Dados'], [false, 'servers', '']]); ok('sessão do original: inventário do mês do book entra (com a função do original); o de outro mês fica desmarcado');
  assert.deepStrictEqual([by('data', 'Baseline Geral')[0].preItems[0].qtd, by('data', 'Networking')[0].preItems[0].gateways, by('data', 'Equipe')[0].parsed.sheets[0].rows[0].Torre], ['5', 'Internet GW', 'Infra']); ok('sessão do original: baseline, redes (gateways) e planilhas com os cabeçalhos do arquivo');
  const imgs = by('image'); assert.deepStrictEqual([imgs.length, imgs[0].caption, imgs[0].destTitle, by('error').length], [1, 'Diagrama', 'Networking', 1]); ok('sessão do original: imagem com a legenda do original; imagem sem conteúdo vira erro');
  const sc = cv.items.find((i) => i.origin === 'score-legacy-oci'); assert.strictEqual(sc.blocks[0].data.items[0].value, '87'); ok('sessão do original: nota do Cloud Security Score lida do texto ("Security Score 87")');
  const vmTxt = by('text', 'Backup').find((i) => i.provider === 'vmware'); assert.strictEqual(vmTxt.include, false); ok('sessão do original: texto de cloud desmarcada no original entra desmarcado');
  const z = cv.items.find((i) => i.origin === 'zabbix-capacity').blocks[0].data.z;
  assert.deepStrictEqual(JSON.parse(JSON.stringify([z.totalAlerts, z.cpuHigh, z.diskIssues.map((d) => d.host + ' ' + d.fs + ' ' + d.val)])), [12, 1, ['h2 C: 95', 'h3 /var null']]); ok('Zabbix do original: alertas relevantes, CPU ≥ 80% e discos (medidos + alertas ativos sem repetir)');
  const all = JSON.stringify(cv.items.map((i) => Object.assign({}, i, { parsed: undefined })));
  assert.ok(!all.includes('tok-secreto') && !all.includes('zbx.exemplo')); ok('sessão do original: token e URL do Zabbix nunca entram no book');
  const rp = cv.report;
  assert.ok(rp.missing.some((x) => /Incidentes/.test(x)) && rp.missing.some((x) => /^Governança: .*vigência/.test(x)) && !rp.missing.some((x) => /páginas/.test(x)) && rp.errors.some((x) => /r-zz/.test(x)) && rp.errors.some((x) => /obs-xyz/.test(x)) && !rp.errors.some((x) => /tt-ferramentas/.test(x)));
  ok('sessão do original: relatório lista o que falta (incidentes, governança) e o que não foi importado (planilha/campo desconhecidos)');
  // ── escala do Security Score ──
  {
    const S = BT.blocks.scoreScale;
    assert.strictEqual(S.level({ value: '92' }).t, 'Excellent'); assert.strictEqual(S.level({ value: '59,9' }).t, 'Bad'); assert.strictEqual(S.text({ value: '123' }), '100%');
    const ms = { value: '123', scale: { pct: false, min: 0, max: 250 } };
    assert.strictEqual(S.text(ms), '123'); assert.strictEqual(Math.round(S.pos(ms)), 49); assert.strictEqual(S.level(ms).t, 'Bad');
    assert.strictEqual(S.level({ value: '230', scale: { pct: false, min: 0, max: 250 } }).t, 'Excellent'); // faixas proporcionais (90% de 250 = 225)
    const named = { value: '160', scale: { pct: false, min: 0, max: 250, bands: [{ label: 'Excelente', from: 200 }, { label: 'Bom', from: 150 }, { label: 'Regular' }, { label: 'Ruim' }] } };
    assert.strictEqual(S.level(named).t, 'Bom');
    const inv = { value: '500', scale: { pct: false, min: 5000, max: 0 } }; // quanto menor, melhor
    assert.strictEqual(S.level(inv).t, 'Excellent'); assert.strictEqual(S.level({ value: '4000', scale: inv.scale }).t, 'Bad');
    const html = defs.score.render({ data: { title: 'S', items: [named], recs: { columns: [], rows: [] }, alerts: { columns: [], rows: [] } } }, { state: {}, target: 'preview' });
    assert.ok(html.includes('Bom') && html.includes('0–250') && html.includes('Excelente ≥ 200'));
    ok('Security Score: 0–100% por padrão, escala "de X até Y" (inclusive invertida) e faixas com nome e limite próprios');
    const svg = BT.charts.svg({ kind: 'bar', labels: ['A', 'B'], series: [{ name: 'out', values: [1, 2] }, { name: 'nov', values: [3, 4] }] });
    assert.ok((svg.match(/<rect /g) || []).length >= 8 && svg.includes('nov'));
    ok('gráfico de barras com duas séries (comparativo): desenha os dois meses e a legenda');
  }
  // ── CSS do book: global substitui o padrão, o do cliente entra por cima, e o gerado acompanha css/book/book.css ──
  {
    const root = path.join(__dirname, '..');
    const T = { book: {}, on: () => () => {}, api: { mode: 'local' } };
    vm.runInNewContext(fs.readFileSync(path.join(root, 'js/book/book-styles.js'), 'utf8'), { window: { BT: T } });
    assert.strictEqual(T.book.CSS.book, fs.readFileSync(path.join(root, 'css/book/book.css'), 'utf8').replace(/\r\n/g, '\n'), 'rode: node tools/build-book-styles.js');
    ok('js/book/book-styles.js está igual a css/book/book.css (padrão do "Redefinir")');
    const els = {};
    const doc = { querySelector: () => null, getElementById: (id) => els[id] || null, head: { appendChild: (e) => { e.isConnected = true; } },
      createElement: () => { const e = { textContent: '', isConnected: false, remove() { e.isConnected = false; delete els[e.id]; } }; return new Proxy(e, { set(t, k, v) { t[k] = v; if (k === 'id') els[v] = t; return true; } }); } };
    vm.runInNewContext(fs.readFileSync(path.join(root, 'js/book/book-theme.js'), 'utf8'), { window: { BT: T }, document: doc, console });
    await T.book.theme.load('acme');
    const def = T.book.theme.css();
    assert.ok(def.includes('.bcov{') && def.includes('@media print')); ok('CSS do book sem personalização: o padrão completo (variáveis, book e impressão)');
    T.api = { mode: 'server', bookCss: async (c) => ({ global: '.book{color:red}', client: c === 'acme' ? '.bcov{background:green}</style><script>x</script>' : '' }) };
    await T.book.theme.load('acme');
    const css = T.book.theme.css();
    assert.ok(css.includes('.book{color:red}') && !css.includes('.bcov{background:#0a0c1a') && css.indexOf('@media print') < css.indexOf('.bcov{background:green}'));
    ok('CSS do book: o global substitui o padrão e o do cliente vem por último (vale sobre tudo)');
    assert.ok(!/<\/style/i.test(css)); ok('CSS do book: "</style" do texto não fecha a tag no HTML exportado');
    assert.strictEqual(els['bt-css-client'].textContent.includes('background:green'), true); assert.ok(els['bt-css-global'].isConnected); ok('CSS do book aplicado na página (prévia e PDF)');
    await T.book.theme.load('outro');
    assert.ok(!els['bt-css-client'] && T.book.theme.current.cliente === 'outro'); ok('CSS do book: trocar para um cliente sem CSS próprio tira o do anterior');
  }
  // ── Apresentação: o resumo de cada seção vira números + barras + destaques (sem planilha) ──
  {
    BT.exporters = {}; BT.book = BT.book || {};
    load('deck.js', 'export');
    const D = BT.exporters.deck;
    const st = ['Running', 'Running', 'Running', 'Stopped'];
    const rows = Array.from({ length: 12 }, (_, i) => [`srv-${i}`, `10.0.0.${i}`, st[i % 4], String(i % 3 + 1)]);
    const blocks = [
      { type: 'table', data: { title: 'VMs', columns: [{ name: 'Hostname' }, { name: 'IP' }, { name: 'Status', badge: true }, { name: 'OCPUs' }], rows } },
      { type: 'callout', data: { tone: 'risk', title: 'Fim de suporte', html: '<p>Migrar o <b>SO</b>.</p>' } }];
    const m = D.summarize({ title: 'Servidores' }, blocks, { target: 'web', state: { groups: [] } });
    const J = (x) => JSON.parse(JSON.stringify(x));
    assert.ok(m.kpis.some((k) => k.value === '12'), 'conta as linhas'); assert.ok(m.kpis.some((k) => /OCPUs/.test(k.label) && k.value === '24'), 'soma a coluna numérica');
    assert.ok(!m.kpis.some((k) => /IP/.test(k.label)), 'IP não é número');
    const status = m.bars.find((b) => /status/i.test(b.title)); assert.ok(status, JSON.stringify(m.bars.map((b) => b.title)));
    assert.deepStrictEqual(J(status.rows.map((r) => [r.name, r.value])), [['Running', 9], ['Stopped', 3]]);
    assert.deepStrictEqual(J(m.insights.map((i) => [i.tone, i.title, i.text])), [['risk', 'Fim de suporte', 'Migrar o SO.']]);
    const small = D.summarize({ title: 'Tenant' }, [{ type: 'table', data: { columns: [{ name: 'Nome' }, { name: 'Região' }], rows: [['Acme', 'sa-saopaulo-1']] } }], { target: 'web', state: { groups: [] } });
    assert.deepStrictEqual(J([small.kpis.length, small.details[0].rows.map((r) => [r.label, r.value])]), [0, [['Nome', 'Acme'], ['Região', 'sa-saopaulo-1']]]);
    ok('apresentação: planilha vira contagem, total e barras por status; tabela pequena vira ficha; observação vira destaque');
    // painel do book: os mesmos indicadores (rótulos e números), a distribuição e o resumo; a contagem da planilha sai
    const ctx0 = { target: 'web', state: { groups: [] } };
    const bkp = { type: 'backup-panel', data: { provider: 'aws', providerLabel: 'AWS', show: {}, policies: [{ name: 'p1', group: 'Conta A', sched: 2 }, { name: 'p2', group: 'Conta A', sched: 2 }, { name: 'p3', group: 'Conta A', sched: 1 }], jobs: [] } };
    const tb = { type: 'table', data: { title: 'Backup', columns: [{ name: 'Política' }, { name: 'Status' }], rows: [['p1', 'Ativa'], ['p2', 'Ativa'], ['p3', 'Ativa']] } };
    const pm = D.summarize({ title: 'Backup' }, [tb, bkp], ctx0);
    assert.deepStrictEqual(J(pm.kpis.map((k) => [k.label, k.value])), [['Políticas configuradas', '3'], ['Contas', '1'], ['Agendamentos', '5']]);
    assert.ok(pm.bars.some((b) => /Distribuição por grupo/.test(b.title) && b.rows[0].label === '3 políticas'), J(pm.bars));
    assert.ok(/3 políticas personalizadas em 1 conta, com 5 agendamentos/.test(pm.notes[0]), pm.notes[0]);
    bkp.data.show = { k_grupos: false, resumo: false };
    const pm2 = D.summarize({ title: 'Backup' }, [bkp], ctx0);
    assert.ok(!pm2.kpis.some((k) => k.label === 'Contas') && !pm2.notes.length, 'indicador e resumo desligados no editor saem da apresentação');
    const sh = D.summarize({ title: 'NAS' }, [{ type: 'storage-health', data: { show: {}, devices: [{ name: 'nas1', local: 'SP', pct: 95 }, { name: 'nas2', local: 'RJ', pct: 40 }] } }], ctx0);
    assert.strictEqual(sh.kpis.length, 5);
    assert.strictEqual(D.summarize({ title: 'x' }, [{ type: 'vm-panel', data: { show: {}, vms: [] } }], ctx0).kpis.length, 0, 'painel vazio não vira indicadores zerados'); assert.ok(sh.insights.some((i) => i.tone === 'risk' && /nas1/.test(i.title)));
    const two = D.summarize({ title: 'Storage' }, [bkp, { type: 'storage-health', data: { show: {}, devices: [{ name: 'nas1', pct: 50 }] } }], ctx0);
    assert.deepStrictEqual(J([two.kpis.map((k) => k.label), two.extra.length, two.extra[0].title, two.extra[0].kpis.length]), [['Políticas configuradas', 'Agendamentos'], 1, 'NAS / SAN', 4]);
    ok('apresentação: painéis (backup, NAS…) mostram os mesmos indicadores, distribuição e resumo do book');
    // operações: os itens de Incidentes / Melhorias / Próximos passos são listados (com selo de status)
    const ops = (title, cols, rows) => D.summarize({ title }, [{ type: 'table', data: { columns: cols.map((name) => ({ name })), rows } }], ctx0);
    const inc = ops('Incidentes', ['Equipamento', 'Descrição', 'Severidade', 'Status', 'Ação Tomada', 'Obs'], [['fw1', 'Queda do link', 'Alta', 'Resolvido', 'Troca do cabo', ''], ['', '', '', '', '', '']]);
    assert.deepStrictEqual(J([inc.lists.length, inc.lists[0].cols, inc.lists[0].rows, inc.details.length]), [1, ['Equipamento', 'Descrição', 'Severidade', 'Status', 'Ação Tomada'], [['fw1', 'Queda do link', 'Alta', 'Resolvido', 'Troca do cabo']], 0]);
    assert.deepStrictEqual(J(inc.lists[0].badge), [false, false, true, true, false]);
    assert.ok(ops('Próximos Passos', ['Prioridade', 'Ação / Compromisso'], [['Alta', 'Renovar contrato']]).lists.length && ops('Melhorias', ['Descrição'], [['MFA']]).lists.length);
    assert.strictEqual(ops('Servidores', ['Nome'], [['a'], ['b']]).lists.length, 0, 'planilha comum não vira lista');
    assert.deepStrictEqual(['Crítica', 'Média', 'Concluído', 'Não concluído', 'Em andamento', 'x'].map(D.badgeTone), ['red', 'yellow', 'green', 'yellow', 'yellow', '']);
    const short = Array.from({ length: 11 }, (_, i) => ['a' + i, 'b']); const long = Array.from({ length: 10 }, () => ['Alta', 'x'.repeat(140)]);
    assert.deepStrictEqual(J([D.listPages(short, false).map((p) => p.length), D.listPages(long, false).map((p) => p.length), D.listPages(long, true)[0].length]), [[6, 5], [8, 2], 5]);
    ok('apresentação: listas com texto longo têm menos linhas por slide (não encolhem até ficar ilegível)');
    ok('apresentação: incidentes, melhorias e próximos passos viram lista (só colunas com conteúdo, selo por status)');
  }
  // ── Topologia: biblioteca de ícones, camadas escondidas e ícone trocado de rede ──
  {
    const TP = BT.blocks.topo;
    const cats = BT.topoIcons.CATS;
    const missing = cats.flatMap((c) => c.kinds).filter((k) => !TP.EQ[k]);
    assert.strictEqual(missing.join(','), '', 'tipo listado sem desenho');
    for (const id of ['forti', 'ms', 'oci', 'aws', 'azure', 'gcp']) assert.ok(cats.find((c) => c.id === id).kinds.length >= 5, id);
    for (const k of Object.keys(TP.EQ)) assert.ok(/^<(rect|path|g|circle|ellipse|line|polygon|text|image)/.test(TP.iconSvg(k, [], 40)), k);
    ok('topologia: ícones por categoria (rede, Fortinet, Microsoft, OCI, AWS, Azure, GCP, backup…), todos desenháveis');
    const d = { kind: 'diagram', style: 'free', styleByUser: true, extra: { items: [{ id: 'a', kind: 'fortigate', name: 'FW' }, { id: 'b', kind: 'aws_ec2', name: 'EC2' }], links: [{ id: 'l', a: 'a', b: 'b', type: 'vpn', label: 'Túnel 1' }], icons: [] }, areas: [{ id: 'z', title: 'DMZ', x: 0, y: 0, w: 400, h: 200 }], layout: {} };
    const full = TP.svg(d, 760);
    assert.ok(full.includes('Túnel 1') && full.includes('DMZ') && full.includes('FGT') && full.includes('EC2'));
    d.hide = { labels: true, areas: true }; const s1 = TP.svg(d, 760);
    assert.ok(!s1.includes('Túnel 1') && !s1.includes('DMZ') && s1.includes('stroke-dasharray="6 4"'), 'sem rótulo e área, a ligação continua');
    d.hide = { items: true }; assert.ok(/Desenho vazio|<svg/.test(TP.svg(d, 760)) && !TP.svg(d, 760).includes('FGT'));
    d.hide = { links: true }; assert.ok(!TP.svg(d, 760).includes('stroke-dasharray="6 4"'));
    ok('topologia: camadas escondidas (rótulos, áreas, itens, ligações) somem do desenho do book');
    const net = { title: 't', style: 'tree', provider: 'oci', hidden: [], model: { networks: [{ id: 'n1', name: 'vcn-prod', cidr: '10.0.0.0/16', subnets: [], gateways: [] }], hubs: [], links: [] } };
    assert.ok(!TP.svg(net, 760).includes('FGT'));
    net.nodeIcons = { n1: 'fortigate' }; const s2 = TP.svg(net, 760);
    assert.ok(s2.includes('FGT') && s2.includes('vcn-prod'), 'rede com ícone trocado mostra o ícone novo e o nome');
    assert.ok(s2.includes('10.0.0.0/16'), 'o cartão da rede continua inteiro');
    { // duplo clique: quem está ligado (à mão ou pela sincronização), nos dois sentidos e só o que está à vista
      const M = { networks: ['n1', 'n2'].map((id, i) => ({ id, name: id, cidr: `10.${i}.0.0/16`, subnets: [{ name: 's', cidr: `10.${i}.0.0/24`, egress: 'nat', via: 'nat', private: ['hub'] }], gateways: [{ type: 'NAT GW' }] })), hubs: [{ id: 'h1', type: 'DRG', name: 'drg' }], links: [{ a: 'n1', b: 'h1', type: 'attach' }, { a: 'n2', b: 'h1', type: 'attach' }, { a: 'h1', b: 'onprem', type: 'vpn' }] };
      const x = { title: 't', provider: 'oci', style: 'free', styleByUser: true, hidden: [], model: M, extra: { items: [{ id: 'fw', kind: 'firewall' }, { id: 'pc', kind: 'pc' }], links: [{ id: 'l', a: 'fw', b: 'h1', type: 'vpn' }], icons: [] } }, c = (id, o) => TP.connected(Object.assign({}, x, o), id).sort().join();
      assert.strictEqual(c('h1'), 'fw,n1,n2,onprem'); assert.strictEqual(c('fw'), 'h1'); assert.strictEqual(c('n1'), 'h1,x:nat'); assert.strictEqual(c('x:nat'), 'internet,n1,n2'); assert.strictEqual(c('pc'), '');
      assert.strictEqual(c('h1', { hidden: ['n2'], hide: { links: true } }), 'n1,onprem'); assert.strictEqual(c('h1', { linkLook: { 'n1~h1~auto': { off: true } } }), 'fw,n2,onprem');
      const dg = { kind: 'diagram', style: 'free', extra: { items: ['a', 'b', 'c', 'e'].map((id) => ({ id, kind: 'server' })), links: [{ id: '1', a: 'a', b: 'b', type: 'line' }, { id: '2', a: 'c', b: 'a', type: 'line' }, { id: '3', a: 'e', b: 'a', type: 'line', off: true }], icons: [] } }; assert.strictEqual(TP.connected(dg, 'a').sort().join(), 'b,c'); }
    { // ícone e cor em todo nó, em todo estilo e provedor; d.extra é sempre o mesmo objeto
      const M = { networks: [{ id: 'n1', name: 'vcn-a', cidr: '10.0.0.0/16', subnets: [{ name: 's', cidr: '10.0.0.0/24', egress: 'nat', via: 'nat', private: ['hub'] }], gateways: [{ type: 'NAT GW' }] }], hubs: [{ id: 'h1', type: 'DRG', name: 'drg' }], links: [{ a: 'n1', b: 'h1', type: 'attach' }, { a: 'h1', b: 'onprem', type: 'vpn' }] };
      for (const provider of ['oci', 'vmware']) for (const style of ['free', 'tree', 'compact']) {
        const x = { title: 't', provider, style, styleByUser: true, hidden: [], model: M }, ids = Object.keys(TP.positions(x)); assert.ok(ids.length);
        for (const id of ids) for (const ic of ['firewall', 'net_lock', 'oci_vcn', 'icon:nada', 'constructor']) { const s9 = TP.svg(Object.assign({}, x, { nodeIcons: { [id]: ic }, nodeColors: { [id]: '#0a1b2c' } }), 760); assert.ok(!/NaN|undefined|function/.test(s9), [provider, style, id, ic].join()); }
        if (ids.includes('n1')) assert.ok(TP.svg(Object.assign({}, x, { nodeIcons: { n1: 'net_lock' }, nodeColors: { n1: '#0a1b2c' } }), 760).includes('#0a1b2c'), provider + style);
      }
      const e0 = {}, a1 = TP.ensureExtra(e0); a1.links = [1]; assert.ok(TP.ensureExtra(e0) === a1 && e0.extra.links.length === 1); }
    net.nodeIcons = { n1: 'net_db' }; net.nodeColors = { n1: '#12ab34' }; const sc = TP.svg(net, 760); assert.ok(sc.includes('#12ab34') && sc.includes('10.0.0.0/16')); net.nodeColors = { n1: '"><script>' }; assert.ok(!TP.svg(net, 760).includes('script')); delete net.nodeColors; assert.ok(TP.origIcon(net, 'n1').startsWith('<'));
    ok('topologia: trocar o ícone de uma rede da sincronização (nodeIcons) aparece no desenho');
    const pe = { title: 't', style: 'tree', styleByUser: true, provider: 'oci', hidden: [], model: { networks: [{ id: 'a1', name: 'vcn-a', subnets: [], gateways: [] }, { id: 'b1', name: 'vcn-b', subnets: [], gateways: [] }],
      hubs: [{ id: 'h1', type: 'DRG', name: 'drg-x' }], links: [{ a: 'a1', b: 'h1', type: 'attach' }, { a: 'a1', b: 'b1', type: 'peering' }] }, views: { tree: { layout: { a1: { x: 10, y: 300 } } } } };
    assert.ok(!TP.svg(pe, 760).includes('stroke-dasharray="5 3"'), 'detalhado editado não desenha o peering como linha');
    // peering como linha (👁 Camadas): no Livre; o Detalhado mostra só os caminhos principais (sem peering)
    assert.ok(TP.svg(Object.assign({}, pe, { style: 'free', showPeering: true }), 760).includes('stroke-dasharray="5 3"') && !TP.svg(Object.assign({}, pe, { showPeering: true }), 760).includes('stroke-dasharray="5 3"'));
    assert.ok(TP.svg(pe, 760).includes('drg-x')); pe.hiddenNodes = ['h1', 'root'];
    const s3 = TP.svg(pe, 760); assert.ok(!s3.includes('drg-x') && !s3.includes('Oracle Cloud') && s3.includes('vcn-a'));
    ok('topologia: peering fica só como etiqueta (linha opcional) e hub/cloud podem ser ocultados um a um');
  }
  // ── Bloco Grade: colunas, larguras, filhos no book e na apresentação ──
  {
    const J = (x) => JSON.parse(JSON.stringify(x));
    BT.uid = BT.uid || ((p) => p + Math.random().toString(36).slice(2, 8));
    load('grid.js'); B.register('tnote', { create: () => ({ html: '' }), render: (b) => b.data.html, isEmpty: (b) => !b.data.html });
    const G = defs.grid;
    const d = G.normalize({ cols: 2, widths: [80, 80, 10], cells: [[{ id: 'a', type: 'tnote', include: true, data: { html: '<p>A</p>' } }], [{ id: 'g2', type: 'grid', data: {} }], [{ id: 'c', type: 'tnote', include: true, data: { html: '<p>C</p>' } }]] });
    assert.deepStrictEqual(J([d.cells.length, d.cells[1].map((b) => b.id), d.widths]), [2, ['c'], [50, 50]]); // grade dentro de grade sai; coluna 3 vai para a 2
    ok('grade: menos colunas move os blocos para a última coluna; larguras somam 100%; grade não entra em grade');
    { const all = fs.readdirSync(path.join(__dirname, '..', 'js', 'blocks')).map((f) => fs.readFileSync(path.join(__dirname, '..', 'js', 'blocks', f), 'utf8')).join('\n');
      const orders = [...all.matchAll(/\border: (\d+)/g)].map((m) => +m[1]);
      assert.strictEqual(Math.max(...orders), G.order); assert.strictEqual(orders.filter((o) => o === G.order).length, 1); }
    ok('grade: fica por último no menu de blocos');
    assert.deepStrictEqual(G.resize([50, 50], 0, 20), [70, 30]); assert.deepStrictEqual(G.resize([50, 50], 0, 60), [85, 15]);
    ok('grade: arrastar o divisor muda as duas colunas vizinhas (com largura mínima)');
    const blk = { id: 'G', type: 'grid', include: true, data: d };
    const html = G.render(blk, { target: 'web' });
    assert.ok(/class="bgrid c2"/.test(html) && html.includes('<p>A</p>') && html.includes('<p>C</p>') && /minmax\(0,50fr\) minmax\(0,50fr\)/.test(html), html);
    assert.ok(/<td width="50%"/.test(G.word(blk, { target: 'word' })));
    d.cells[0][0].include = false;
    assert.ok(!G.render(blk, { target: 'web' }).includes('<p>A</p>'), 'bloco desmarcado não vai para o book');
    assert.strictEqual(B.isEmpty(blk), false); d.cells[1][0].data.html = ''; assert.strictEqual(B.isEmpty(blk), true);
    ok('grade: book em colunas (HTML e Word), blocos desmarcados ficam de fora e grade sem conteúdo não aparece');
    assert.deepStrictEqual(J(B.deep([{ id: 'x', type: 'text' }, blk]).map((b) => b.id)), ['x', 'G', 'a', 'c']);
    ok('BT.blocks.deep acha blocos dentro das grades (gráfico → planilha, KPI, comparativo)');
  }
  // ── Apresentação: gráficos, topologia e imagens viram slides (também dentro da grade) ──
  {
    BT.safeSrc = (s) => (/^(data:image|https?:)/.test(s) ? s : '');
    const D = BT.exporters.deck;
    const sec = { title: 'Rede' };
    const blocks = [
      { type: 'chart', include: true, data: { title: 'Custos', source: 'manual', kind: 'bar', labels: ['a', 'b'], series: [{ name: 'R$', values: [3, 5] }] } },
      { type: 'grid', include: true, data: { cols: 2, widths: [50, 50], cells: [[{ type: 'image', include: true, data: { title: 'Prints', images: [{ src: 'data:image/png;base64,AAA', caption: 'Console' }, { src: 'javascript:x' }] } }], []] } }];
    defs.image = defs.image || { isEmpty: () => false }; if (!B.get('image')) B.register('image', { create: () => ({}), render: () => '', isEmpty: (b) => !(b.data.images || []).length });
    const v = D.visualsOf(sec, blocks, { state: { groups: [] }, target: 'web' });
    assert.deepStrictEqual(JSON.parse(JSON.stringify(v.map((x) => [x.kind, x.title]))), [['chart', 'Custos'], ['images', 'Prints']]);
    assert.strictEqual(v[1].images.length, 1);
    // gráfico no slide: no formato do espaço (não a faixa fina do book) e os da mesma seção dividem o slide
    const dims = (src) => { const t = Buffer.from(src.split(',')[1], 'base64').toString(); return t.match(/viewBox="0 0 (\d+) (\d+)"/).slice(1).map(Number); };
    const full = dims(D.chartFit({ data: { kind: 'column' }, res: v[0].res }, D.CHART_CELL[1]));
    const asp = D.CHART_CELL[1][0] / D.CHART_CELL[1][1];
    assert.ok(Math.abs(full[0] / full[1] - asp) < 0.15 && full[0] <= 720, 'proporção do slide: ' + full);
    const flat = { data: { kind: 'bar' }, res: { labels: ['Linux', 'Windows'], series: [{ name: 'n', values: [3, 5] }] } };
    const fb = dims(D.chartFit(flat, D.CHART_CELL[1]));
    assert.ok(fb[1] / fb[0] >= 0.15, 'barras com 2 linhas não ficam uma faixa: ' + fb);
    const g = D.groupCharts([{ kind: 'chart', title: 'a' }, { kind: 'chart', title: 'b' }, { kind: 'images' }, { kind: 'chart', title: 'c' }]);
    assert.deepStrictEqual(JSON.parse(JSON.stringify(g.map((x) => x.kind + (x.items ? x.items.length : '')))), ['charts2', 'images', 'charts1']);
    assert.deepStrictEqual(JSON.parse(JSON.stringify(D.chartPages([1, 2, 3, 4, 5]).map((p) => p.length))), [3, 2]);
    ok('apresentação: gráficos ocupam o slide e os da mesma seção dividem o slide; imagens da grade entram (sem endereço inseguro)');
    const J2 = (x) => JSON.parse(JSON.stringify(x));
    blocks[0].id = 'c1'; blocks[1].data.cells[0][0].id = 'i1';
    assert.deepStrictEqual(J2(D.visualsOf(sec, blocks, { state: { groups: [] } }, { images: false }).map((x) => x.id)), ['c1']);
    assert.deepStrictEqual(J2(D.visualsOf(sec, blocks, { state: { groups: [] } }, { skip: ['c1'] }).map((x) => x.id)), ['i1']);
    ok('apresentação: dá para tirar um tipo inteiro (imagens) ou um desenho específico');
  }
  // ── Histórico: comparar versões e desfazer no editor inteiro ──
  {
    const J = (x) => JSON.parse(JSON.stringify(x));
    const ctx = { window: { BT: {} }, self: undefined, Uint32Array, JSON, setTimeout, clearTimeout };
    ctx.self = ctx.window;
    const W = ctx.window.BT;
    const ev = []; W.emit = (n, d) => ev.push([n, d]); W.on = () => {}; let n = 0; W.uid = (p) => p + (++n);
    W.blocks = { get: () => null };
    W.core = { utils: { clone: (x) => JSON.parse(JSON.stringify(x)), remapBlockRefs: () => {} } };
    const run = (f) => vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'core', f), 'utf8'), ctx);
    run('book-history.js'); run('book-diff.js'); run('book-recover.js'); run('store.js'); run('history.js');
    const D = W.bookDiff;
    const v1 = { meta: { cliente: 'Acme', subtitulo: 'Mensal' }, groups: [{ id: 'g1', title: 'OCI', icon: '☁️', sections: [
      { id: 's1', title: 'Servidores', icon: '🖥', blocks: [{ id: 'b1', type: 'text', data: { title: '', html: '<p>O ambiente teve 3 incidentes no mês.</p>' } },
        { id: 'b2', type: 'table', data: { title: 'VMs', columns: [{ name: 'Host' }], rows: [['a'], ['b']] } }, { id: 'b3', type: 'kpi', data: { items: [{ label: 'VMs', value: '2' }] } }] },
      { id: 's2', title: 'Storage', icon: '💾', blocks: [{ id: 'b4', type: 'image', data: { images: [] } }] }] }] };
    const v2 = J(v1);
    v2.meta.subtitulo = 'Relatório mensal';
    v2.groups[0].sections[0].blocks[0].data.html = '<p>O ambiente teve 1 incidente no mês.</p>';
    v2.groups[0].sections[0].blocks[1].data.rows = [['a'], ['c'], ['d']];
    v2.groups[0].sections[0].blocks[2].data.items[0].value = '3';
    v2.groups[0].sections[0].blocks.push({ id: 'b5', type: 'callout', data: { html: 'novo' } });
    v2.groups[0].sections.splice(1, 1);
    v2.groups[0].sections[0].title = 'Servidores (VMs)';
    const d = D.diff(v1, v2);
    assert.deepStrictEqual(J(d.meta), [{ label: 'Subtítulo', before: 'Mensal', after: 'Relatório mensal' }]);
    const by = (k, w) => d.items.filter((x) => x.kind === k && (!w || x.what.includes(w)));
    assert.ok(by('removed', 'Seção excluída').length === 1 && by('added', 'Destaque').length === 1 && !by('removed', 'Imagens').length, JSON.stringify(d.items));
    const txt = d.items.find((x) => x.what === 'Texto');
    assert.deepStrictEqual(J(txt.words.filter((w) => w.t !== '=')), [{ t: '-', s: '3 incidentes' }, { t: '+', s: '1 incidente' }]);
    assert.deepStrictEqual(J(d.items.find((x) => x.what.startsWith('Planilha')).details), ['linhas: 2 → 3', '1 linha(s) com valores alterados']);
    assert.deepStrictEqual(J(d.items.find((x) => x.what === 'Indicadores').details), ['VMs: 2 → 3']);
    assert.deepStrictEqual(J(d.items.find((x) => x.what === 'Seção').details), ['nome: "Servidores" → "Servidores (VMs)"']);
    assert.strictEqual(D.diff(v1, J(v1)).total, 0); ok('comparar versões: capa, seção excluída, bloco novo, texto palavra a palavra, linhas da planilha e indicadores');
    const bad = { meta: null, groups: [null, { id: 'g1', sections: [{ id: 's1', blocks: [null, { id: 'b2', type: 'table', data: { columns: 'x', rows: {} } }, { id: 'b3', type: 'kpi', data: { items: [null, 'a'] } }] }, 7] }] };
    assert.ok(D.diff(bad, v1).total > 0 && D.diff(v1, bad).total > 0 && W.bookHistory.summary(bad).blocks === 3); ok('comparar versões: um campo fora do formato (versão antiga/importada) não quebra a comparação');

    // desfazer / refazer
    const S = W.store, H = W.history;
    S.load(J(v1), null);
    S.state.groups[0].sections[0].blocks[0].data.html = '<p>digitado</p>'; S.touch(); // digitação: passo só quando parar de digitar
    S.removeBlock('b2');                                                                 // estrutura: fecha a digitação como passo próprio
    assert.deepStrictEqual(J([H.info().canUndo, H.info().undoLabel]), [true, 'excluir bloco']);
    H.undo();
    assert.deepStrictEqual(J([S.state.groups[0].sections[0].blocks.map((b) => b.id), S.state.groups[0].sections[0].blocks[0].data.html]), [['b1', 'b2', 'b3'], '<p>digitado</p>']);
    H.undo();
    assert.strictEqual(S.state.groups[0].sections[0].blocks[0].data.html, v1.groups[0].sections[0].blocks[0].data.html);
    assert.strictEqual(H.info().canUndo, false);
    H.redo(); H.redo();
    assert.deepStrictEqual(J(S.state.groups[0].sections[0].blocks.map((b) => b.id)), ['b1', 'b3']); ok('desfazer no editor inteiro: digitação e exclusão viram passos separados; refazer volta tudo');
    S.state.meta.cliente = 'Outro'; S.touch(); S.commit(null, 'collapse');
    S.state.groups[0].collapsed = true; S.commit(null, 'collapse');
    H.undo();
    assert.deepStrictEqual(J([S.state.meta.cliente, S.state.groups[0].collapsed]), ['Acme', true]); ok('desfazer: menu recolhido é da tela (não volta) e a capa também desfaz');
    S.state.groups[0].sections[0].title = 'X'; S.commit(null, 'rename');
    H.undo(); assert.ok(H.info().canRedo);
    S.state.meta.time = 'NOC'; S.commit(null, 'edit');
    assert.strictEqual(H.info().canRedo, false); ok('desfazer: mudança nova depois de desfazer limpa o refazer');
    // um bloco que completa o próprio conteúdo ao aparecer (sem touch) não pode apagar o refazer
    S.state.groups[0].sections[0].title = 'Y'; S.commit(null, 'rename');
    H.undo(); assert.ok(H.info().canRedo);
    S.state.groups[0].sections[0].blocks[0].data.extra = 1;
    assert.ok(H.redo() && S.state.groups[0].sections[0].title === 'Y', 'refazer perdido');
    const emit0 = W.emit; // o redesenho depois de desfazer também ajusta (na hora): a foto inclui o ajuste
    W.emit = (n) => { if (n === 'store:structure' && S.state) S.state.groups[0].sections[0].blocks.forEach((b) => { b.data.norm = 1; }); };
    S.state.groups[0].sections[0].title = 'Z'; S.commit(null, 'rename');
    H.undo(); S.touch(); H.flush();
    W.emit = emit0;
    assert.ok(H.info().canRedo && H.redo() && S.state.groups[0].sections[0].title === 'Z'); ok('desfazer: ajustes que os blocos fazem ao redesenhar não apagam o refazer');
    // blocos que não mudam são reaproveitados entre os passos (memória)
    const a1 = H._snap(null); const a2 = H._snap(a1);
    assert.ok(a1.blocks.every((x, i) => x === a2.blocks[i]) && H._same(a1, a2)); ok('desfazer: blocos iguais são guardados uma vez só');

    { // recuperar itens escolhidos de uma versão
      const P = W.bookRecover, cl = (x) => JSON.parse(JSON.stringify(x)), T = (id, t) => ({ id, type: 'text', data: { title: '', html: '<p>' + t + '</p>' } });
      const old = { meta: { cliente: 'A', mes: '11', subtitulo: 'Velho' }, groups: [
        { id: 'g1', title: 'Um', sections: [{ id: 's1', title: 'S1', blocks: [T('a', 'aa'), T('b', 'bb'), T('c', 'cc')] }, { id: 's2', title: 'S2', blocks: [T('d', 'dd')] }] },
        { id: 'g2', title: 'Dois', sections: [{ id: 's3', title: 'S3', blocks: [T('e', 'ee'), { id: 'gr', type: 'grid', data: { cells: [[T('x', 'xx')], [T('y', 'yy')]] } }] }] }] };
      const now = cl(old); now.meta = { cliente: 'A', mes: '12', subtitulo: 'Novo' };
      const s1 = now.groups[0].sections[0]; s1.blocks = [cl(old.groups[0].sections[0].blocks[0]), T('c', 'mudou'), T('n', 'novo')]; // b excluído, c alterado, n novo
      now.groups[0].sections.pop();   // S2 excluída
      s1.blocks.push(now.groups[1].sections[0].blocks[0]); now.groups.pop(); // menu Dois excluído, mas o bloco "e" foi movido antes
      const before = cl(now), items = P.plan(old, now);
      assert.deepStrictEqual(cl(items.map((x) => x.id + ':' + x.state).sort()), ['block:b:deleted', 'block:c:changed', 'group:g2:deleted', 'meta:subtitulo:changed', 'section:s2:deleted']);
      assert.deepStrictEqual(cl(now), before); ok('recuperar itens: lista o excluído e o alterado (mês, cliente e o que é novo ficam de fora)');
      const r1 = cl(now); assert.strictEqual(P.apply(r1, old, ['block:b'], {}), 1);
      assert.deepStrictEqual([cl(r1.groups[0].sections[0].blocks.map((b) => b.id)), r1.groups.length, r1.meta.subtitulo], [['a', 'b', 'c', 'n', 'e'], 1, 'Novo']); ok('recuperar itens: o bloco volta para o lugar de antes e o resto não muda');
      const r2 = cl(now); P.apply(r2, old, ['block:c'], { copy: true });
      const l2 = r2.groups[0].sections[0].blocks; assert.deepStrictEqual([l2.length, l2[1].data.html, l2[2].data.html, l2[2].id !== 'c'], [5, '<p>mudou</p>', '<p>cc</p>', true]); ok('recuperar itens: manter o atual e trazer o da versão como bloco novo');
      const r3 = cl(now); assert.strictEqual(P.apply(r3, old, items.map((x) => x.id), {}), 5);
      const ids = []; const each = (l) => l.forEach((b) => { ids.push(b.id); if (b.type === 'grid') b.data.cells.forEach(each); }); r3.groups.forEach((g) => g.sections.forEach((s) => each(s.blocks)));
      assert.deepStrictEqual([ids.length, new Set(ids).size, r3.groups.map((g) => g.id), r3.groups[0].sections.map((s) => s.id), r3.meta], [9, 9, ['g1', 'g2'], ['s1', 's2'], { cliente: 'A', mes: '12', subtitulo: 'Velho' }]); ok('recuperar itens: menu e seção inteiros voltam sem repetir bloco que foi movido');
      assert.strictEqual(P.plan(old, old).length, 0); assert.ok(P.plan({ meta: null, groups: [null, { id: 'q' }] }, now).length === 1); ok('recuperar itens: versões iguais ou incompletas não quebram');
    }
    { // limites por cliente
      const Rr = W.bookHistory, D1 = 86400000;
      assert.deepStrictEqual([Rr.due([{ kind: 'auto', at: 0 }], 60 * 60000 - 1, 0, { every: 60 }), Rr.due([{ kind: 'auto', at: 0 }], 60 * 60000, 0, { every: 60 }), Rr.prune([{ kind: 'auto', at: 0 }], 100 * D1, { days: 180 }).drop.length], [false, true, 0]); ok('versões: intervalo e validade escolhidos por cliente');
    }

    { // aprovado e editado depois: só conta o que a pessoa escreve
      const Rr = W.bookHistory, bk = (x, o) => Object.assign({ meta: { cliente: 'A' }, groups: [Object.assign({ id: 'g', sections: [{ id: 's', blocks: [{ id: 'c', type: 'compare', data: { t: x, prev: { fetchedAt: o ? 2 : 1 } } }] }] }, o ? { collapsed: true } : {})] }, o ? { createdAt: 5, guid: 'z' } : {});
      assert.deepStrictEqual([Rr.editFp(bk('a')) === Rr.editFp(bk('a', true)), Rr.editFp(bk('a')) === Rr.editFp(bk('b'))], [true, false]); ok('revisão: recolher menu e reabrir o book não contam como edição depois de aprovado');
    }

    // regras da revisão com login: autor x administrador
    const R = W.bookHistory;
    let rd = R.applyReview(null, { op: 'add', sec: 's1', text: 'oi' }, { id: 'u1', name: 'Ana' });
    const id = rd.items[0].id;
    assert.throws(() => R.applyReview(rd, { op: 'delete', id }, { id: 'u2', name: 'Ana' }), /Só quem escreveu/);
    assert.throws(() => R.applyReview(rd, { op: 'edit', id, text: 'x' }, { id: 'u2', name: 'Ana', admin: true }), /Só quem escreveu/);
    rd = R.applyReview(rd, { op: 'reply', id, text: 'ok' }, { id: 'u2', name: 'Bia' });
    rd = R.applyReview(rd, { op: 'delete', id }, { id: 'u3', name: 'Adm', admin: true });
    assert.strictEqual(R.openCount(rd), 0); ok('revisão: com login, mesmo nome não basta para editar/excluir; administrador exclui');
  }
  {
    const U = {}; vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'core', 'utils.js'), 'utf8').match(/  U\.csvCell = [\s\S]*?\n  \};/)[0], { U });
    assert.deepStrictEqual(['=1+1', '@x', '+cmd', '-abc', '-12,5', '+55 (11) 99999-0000', 'a"b', null, 0].map((x) => U.csvCell(x)),
      ['"\'=1+1"', '"\'@x"', '"\'+cmd"', '"\'-abc"', '"-12,5"', '"+55 (11) 99999-0000"', '"a""b"', '""', '"0"']); ok('CSV: texto que viraria fórmula no Excel sai como texto; números e telefones ficam como estão');
  }
  console.log(`\n${passed} testes do front ok`);
})().catch((e) => { console.error(e); process.exit(1); });
