/* ═══ ZIP do baseline da OCI (export em CSV: <TENANCY>_compute.csv, _network_vcn.csv, _all_resources.csv…) ═══
 * Antes cada CSV virava uma seção própria, com o mapeador errado (políticas, limites, usuários… como "servidores").
 * Agora os CSVs são convertidos nas MESMAS planilhas que a sincronização da OCI pela API devolve
 * (server/cloud/oci.js) e seguem o mesmo caminho: Geral › Tenant, Servidores (+ painel e auto scaling),
 * Storage (+ Object Storage), Networking (+ topologia), Backup (+ painel) e Baseline.
 * Marcados por padrão: VCN, all_resources, compute, block volumes, buckets, backups de block volume (os feitos no mês
 * entram junto com as políticas) e Cloud Guard (alvos, na seção Segurança).
 * Os outros CSVs (identidade, limites, rotas, security lists…) entram desmarcados na revisão.
 */
(function (BT) {
  // partes do export usadas na conversão
  const USED = ['all_resources', 'compute', 'block_volumes', 'block_volumes_backups', 'object_storage_buckets', 'network_vcn', 'network_subnet',
    'network_drgs', 'network_drg_ipsec_tunnels', 'network_drg_virtual_circuits', 'security_cloud_guards'];
  const KEY = ['compute', 'network_vcn', 'all_resources'];
  // o que dá para marcar/desmarcar nas opções (⚙️ Usuário › Importação padrão); os CSVs de rede auxiliares seguem a VCN
  // [parte, rótulo, para onde vai no book]
  const OPTIONS = [['network_vcn', '🌐 VCN (redes e topologia)', 'Networking + topologia'], ['all_resources', '📦 All resources (baseline)', 'Baseline Geral'], ['compute', '🖥️ Compute (servidores)', 'Servidores'],
    ['block_volumes', '💾 Block volumes (e políticas de backup)', 'Storage + Backup'], ['object_storage_buckets', '🪣 Storage buckets', 'Storage'], ['block_volumes_backups', '🗄️ Block volumes backup (feitos no mês)', 'Backup'],
    ['security_cloud_guards', '🛡️ Cloud Guard (alvos)', 'Segurança']];
  const NET_AUX = ['network_subnet', 'network_drgs', 'network_drg_ipsec_tunnels', 'network_drg_virtual_circuits'];
  const FACTORY_PARTS = OPTIONS.map((o) => o[0]);
  // planilhas que cada parte gera quando convertida sozinha (parte desmarcada nas opções)
  const OFF_KINDS = { network_vcn: ['network', 'topology'], all_resources: ['baseline'], compute: ['servers'], block_volumes: ['storage', 'backup'],
    object_storage_buckets: ['storage'], block_volumes_backups: ['backup'], security_cloud_guards: ['security'] };
  // nome do arquivo → [prefixo (tenancy), parte]; a parte mais longa que casar ganha (network_drgs antes de network)
  const PARTS = [...USED, 'announcements', 'api_gateways', 'certificates', 'database', 'database_backups', 'database_db_all', 'database_db_pdbs', 'database_db_vm_bm',
    'errors', 'identity_compartments', 'identity_domains', 'identity_domains_auth', 'identity_domains_dyngroup', 'identity_domains_groups', 'identity_domains_idps',
    'identity_domains_kmsi', 'identity_domains_policies', 'identity_domains_pwd_policies', 'identity_domains_rules', 'identity_domains_users', 'identity_policy',
    'identity_tag_namespaces', 'limits', 'load_balancers', 'load_balancer_backendset', 'load_balancer_listeners', 'monitor_alarms', 'monitor_topics_subs',
    'network_dhcp_options', 'network_routes', 'network_security_group', 'network_security_list', 'network_subnet_prv_ips', 'security_bastions',
    'security_cloud_guards', 'security_kms_vaults', 'security_loggings'].sort((a, b) => b.length - a.length);

  function partOf(name) {
    const base = String(name || '').split('/').pop().replace(/\.csv$/i, '');
    const low = base.toLowerCase();
    for (const p of PARTS) if (low.endsWith('_' + p) && low.length > p.length + 1) return [base.slice(0, base.length - p.length - 1), p];
    return null;
  }

  const v = (r, k) => String((r && r[k]) ?? '').trim();
  const day = (t) => v({ t }, 't').slice(0, 10);
  const sheet = (kind, name, rows) => ({ kind, name, fields: [...new Set(rows.flatMap((r) => Object.keys(r)))], rows });
  const pathOf = (r) => v(r, 'compartment_path') || v(r, 'compartment_name') || v(r, 'compartment');
  const STATE = { RUNNING: 'RUNNING', STOPPED: 'STOPPED' };

  // políticas padrão da Oracle (bronze, prata, ouro): agendamentos conhecidos
  const ORACLE_POL = {
    gold: ['Diário (incremental); Semanal (incremental); Mensal (incremental); Anual (completo)', '7 dias / 4 semanas / 12 meses / 5 anos'],
    silver: ['Semanal (incremental); Mensal (incremental); Anual (completo)', '4 semanas / 12 meses / 5 anos'],
    bronze: ['Mensal (incremental); Anual (completo)', '12 meses / 5 anos']
  };

  /** CSVs de uma tenancy ({ parte: linhas }) → planilhas iguais às da API da OCI.
   *  o = { from, to (mês do book, AAAA-MM-DD), backupMode: 'policies' | 'jobs' | 'both' } */
  function toResults(csv, o = {}) {
    const out = [];
    const rowsOf = (p) => csv[p] || [];
    const all = Object.values(csv).flat();
    // Geral › Tenant
    const t0 = all.find((r) => v(r, 'tenant_name')) || {};
    const regions = [...new Set(all.map((r) => v(r, 'region_name')).filter(Boolean))];
    const count = {}; rowsOf('compute').concat(rowsOf('all_resources')).forEach((r) => { const g = v(r, 'region_name'); if (g) count[g] = (count[g] || 0) + 1; });
    const home = Object.entries(count).sort((a, b) => b[1] - a[1])[0];
    if (t0.tenant_name) out.push(sheet('tenant', 'Tenancy OCI (export)', [{ 'Tenancy': v(t0, 'tenant_name'), 'OCID': v(t0, 'tenant_id'), 'Região principal': home ? home[0] : (regions[0] || ''), 'Regiões assinadas': regions.join(', '), 'Descrição': '' }]));

    // Servidores (instâncias)
    if (csv.compute) {
      out.push(sheet('servers', 'Instâncias OCI (export)', rowsOf('compute').filter((r) => !/TERMINAT/i.test(v(r, 'status'))).map((r) => {
        const name = v(r, 'server_name');
        const oke = /^oke-/i.test(name) ? { 'Gerenciado por': 'Cluster OKE', 'Grupo gerenciado': 'OKE' } : {};
        return { 'Display Name': name, 'Private IP': v(r, 'private_ips').split(/\s*,\s*/)[0] || '', 'Image': v(r, 'image'), 'Lifecycle State': STATE[v(r, 'status')] || v(r, 'status'), 'Region': v(r, 'region_name'),
          'compartment_path': pathOf(r), 'Shape': v(r, 'shape'), 'OCPUs': v(r, 'ocpus').replace(/\.0$/, ''), 'Memory (GB)': v(r, 'memory_gb').replace(/\.0$/, ''), 'Availability Domain': v(r, 'availability_domain'), 'Criado em': day(v(r, 'time_created')), ...oke };
      })));
    }

    // Storage: volumes (block e boot) + buckets
    if (csv.block_volumes || csv.object_storage_buckets) {
      const rows = rowsOf('block_volumes').map((r) => {
        const boot = /\(boot volume\)\s*$/i.test(v(r, 'display_name'));
        return { 'Display Name': v(r, 'display_name').replace(/\s*\((boot|block) volume\)\s*$/i, ''), 'Volume Type': boot ? 'Boot Volume' : 'Block Volume', 'Size in GBs': v(r, 'size') ? v(r, 'size') + ' GB' : '', 'Region': v(r, 'region_name'),
          'compartment_path': pathOf(r), 'Lifecycle State': 'AVAILABLE', 'Criado em': day(v(r, 'Tag_Oracle-Tags.CreatedOn')) };
      });
      rowsOf('object_storage_buckets').forEach((r) => {
        const gb = parseFloat(v(r, 'size_gb'));
        rows.push({ 'Display Name': v(r, 'bucket_name'), 'Volume Type': 'Object Storage', 'Size in GBs': isNaN(gb) ? '' : (gb >= 1000 ? (Math.round(gb / 100) / 10).toLocaleString('pt-BR') + ' TB' : (Math.round(gb * 10) / 10).toLocaleString('pt-BR') + ' GB'),
          'Region': v(r, 'region_name'), 'compartment_path': pathOf(r), 'Lifecycle State': 'AVAILABLE', 'Criado em': day(v(r, 'time_created')) });
      });
      out.push(sheet('storage', 'Volumes + Buckets OCI (export)', rows));
    }

    // Networking: VCNs + topologia
    if (csv.network_vcn) {
      const subs = rowsOf('network_subnet');
      const vcns = rowsOf('network_vcn');
      out.push(sheet('network', 'VCNs OCI (export)', vcns.map((r) => ({ 'VCN Name': v(r, 'name'), 'CIDRs': v(r, 'cidrs') || v(r, 'cidr'), 'compartment_path': pathOf(r), 'Region': v(r, 'region_name'),
        'Subnets': subs.filter((s) => v(s, 'vcn_id') === v(r, 'vcn_id')).map((s) => `${v(s, 'subnet_name')} (${v(s, 'subnet_cidr')})`).join('; ') || v(r, 'subnets'), 'Criado em': day(v(r, 'Tag_Oracle-Tags.CreatedOn')) }))));
      out.push(topology(csv));
    }

    // Backup: políticas (dos volumes) e/ou backups feitos no mês do book
    const mode = o.backupMode || 'policies';
    const bk = [];
    if (mode !== 'jobs') {
      const pol = new Map();
      const add = (name, r) => {
        name = String(name || '').trim(); if (!name || /^(none|nenhum|-|—)$/i.test(name)) return;
        // uma linha por política (as padrão da Oracle valem para a tenancy toda); compartimentos dos volumes que a usam
        const k = name.toLowerCase();
        if (!pol.has(k)) pol.set(k, { name, comps: {}, region: v(r, 'region_name'), n: 0 });
        const p = pol.get(k); p.n++; p.comps[pathOf(r)] = (p.comps[pathOf(r)] || 0) + 1;
      };
      rowsOf('block_volumes').forEach((r) => add(v(r, 'backup_policy'), r));
      rowsOf('compute').forEach((r) => { if (!rowsOf('block_volumes').some((b) => v(b, 'instance_name') === v(r, 'server_name') && /boot volume/i.test(v(b, 'display_name')))) add(v(r, 'boot_volume_b_policy'), r); });
      for (const p of pol.values()) {
        const std = ORACLE_POL[p.name.toLowerCase()];
        bk.push({ 'Item': std ? `${p.name.charAt(0).toUpperCase() + p.name.slice(1).toLowerCase()} (padrão Oracle)` : p.name, 'Situação': 'Política ativa', 'Ferramenta': 'Política de backup OCI',
          'Frequência': std ? std[0] : 'Agendado (política)', 'Retenção': std ? std[1] : '—', 'Criado em': '', 'Região': p.region,
          'Compartimento': std ? 'Tenancy (padrão Oracle)' : Object.entries(p.comps).sort((x, y) => y[1] - x[1])[0][0], 'Volumes': String(p.n) });
      }
    }
    if (mode !== 'policies') {
      const from = o.from || '0000-00-00', to = o.to || '9999-99-99';
      rowsOf('block_volumes_backups').filter((r) => { const d = day(v(r, 'time_created')); return d >= from && d <= to; }).forEach((r) => {
        const created = new Date(v(r, 'time_created').replace(' ', 'T')); const exp = new Date(v(r, 'expiration_time').replace(' ', 'T'));
        const boot = /boot/i.test(v(r, 'volume_type')) || /\(boot volume\)/i.test(v(r, 'source_name'));
        bk.push({ 'Item': v(r, 'source_name'), 'Situação': 'OK', 'Ferramenta': `OCI ${boot ? 'Boot Volume' : 'Block Volume'} Backup (${/INCREMENTAL/i.test(v(r, 'backup_type')) ? 'incremental' : 'completo'})`,
          'Frequência': /SCHEDULED/i.test(v(r, 'schedule_type')) ? 'Agendado (política)' : 'Manual', 'Retenção': isNaN(exp) || isNaN(created) ? 'Sem expiração' : Math.round((exp - created) / 86400000) + ' dias',
          'Criado em': day(v(r, 'time_created')), 'Região': v(r, 'region_name'), 'Compartimento': pathOf(r) });
      });
    }
    if (bk.length) out.push(sheet('backup', 'Backups OCI (export)', bk.sort((a, b) => (a['Situação'] === 'Política ativa' ? 0 : 1) - (b['Situação'] === 'Política ativa' ? 0 : 1) || String(b['Criado em']).localeCompare(a['Criado em']))));

    // Cloud Guard: alvos (o que é monitorado, receitas de detecção/resposta e estado) na seção Segurança
    if (rowsOf('security_cloud_guards').length) out.push(sheet('security', 'Cloud Guard — alvos (export)', rowsOf('security_cloud_guards').map((r) => ({
      'Alvo': v(r, 'name'), 'Tipo do alvo': v(r, 'target_resource_type'), 'Recurso monitorado': v(r, 'target_resource_name'),
      'Receitas de detecção': v(r, 'target_detector_recipes'), 'Receitas de resposta': v(r, 'target_responder_recipes'),
      'Estado': STATE[v(r, 'lifecycle_state')] || v(r, 'lifecycle_state'), 'Região': v(r, 'region_name'), 'Compartimento': pathOf(r), 'Criado em': day(v(r, 'time_created')) }))));

    // Baseline: todos os recursos
    if (csv.all_resources) out.push(sheet('baseline', 'Recursos OCI (export)', rowsOf('all_resources').map((r) => ({ resource_type: v(r, 'resource_type'), resource_name: v(r, 'resource_name'), region_name: v(r, 'region_name'), compartment_name: pathOf(r) }))));
    return out;
  }

  /** Topologia (mesmo modelo de server/cloud/topology.js): VCNs, subnets, gateways, DRGs, IPSec e FastConnect. */
  function topology(csv) {
    const m = { networks: [], hubs: [], links: [] }; const seen = new Set();
    const link = (a, b, type, label = '') => { if (!a || !b || a === b) return; const k = type + '|' + [a, b].sort().join('|') + '|' + label; if (seen.has(k)) return; seen.add(k); m.links.push({ a, b, type, label }); };
    const subs = csv.network_subnet || [];
    const drgs = csv.network_drgs || [];
    drgs.forEach((d) => { if (!m.hubs.some((x) => x.id === v(d, 'id'))) m.hubs.push({ id: v(d, 'id'), type: 'DRG', name: v(d, 'name'), region: v(d, 'region_name') }); });
    const drgByName = (txt) => drgs.find((d) => v(d, 'name') && String(txt).includes(v(d, 'name')));
    const gw = (txt) => String(txt || '').split(/\s*,\s*/).map((s) => s.trim()).filter(Boolean).map((s) => s.split(/\s+/)[0]);
    (csv.network_vcn || []).forEach((r) => {
      const id = v(r, 'vcn_id') || v(r, 'name');
      const gws = [...gw(v(r, 'internet_gateway')).map((n) => ({ type: 'Internet GW', name: n })), ...gw(v(r, 'nat')).map((n) => ({ type: 'NAT GW', name: n })),
        ...gw(v(r, 'service_gateway')).map((n) => ({ type: 'Service GW', name: n })), ...gw(v(r, 'local_peering')).map((n) => ({ type: 'LPG', name: n }))];
      m.networks.push({ id, name: v(r, 'name'), cidr: v(r, 'cidrs') || v(r, 'cidr'), group: pathOf(r), region: v(r, 'region_name'),
        subnets: subs.filter((s) => v(s, 'vcn_id') === v(r, 'vcn_id')).map((s) => ({ name: v(s, 'subnet_name'), cidr: v(s, 'subnet_cidr'), public: /public/i.test(v(s, 'public_private')) })), gateways: gws });
      if (v(r, 'internet_gateway')) link(id, 'internet', 'internet');
      const d = v(r, 'drg') && drgByName(v(r, 'drg'));
      if (d) link(id, v(d, 'id'), 'attach');
    });
    const ipsecSeen = new Set();
    (csv.network_drg_ipsec_tunnels || []).forEach((x) => { const k = v(x, 'drg_id') + '|' + v(x, 'ipsec_name'); if (ipsecSeen.has(k) || !v(x, 'drg_id')) return; ipsecSeen.add(k); link(v(x, 'drg_id'), 'onprem', 'vpn', 'IPSec · ' + v(x, 'ipsec_name')); });
    (csv.network_drg_virtual_circuits || []).forEach((x) => { const g = v(x, 'gateway_id') || v(x, 'drg_id'); if (g) link(g, 'onprem', 'dedicated', 'FastConnect' + (v(x, 'bandwidth_shape_name') ? ' ' + v(x, 'bandwidth_shape_name') : '')); });
    return { kind: 'topology', name: 'Topologia OCI (export)', fields: [], rows: [], topology: m };
  }

  /** Itens de dados do ZIP → itens iguais aos da sincronização da OCI (por tenancy). Os CSVs não usados ficam desmarcados.
   *  Devolve a nova lista de itens. */
  async function convert(items, T) {
    const groups = {};
    items.forEach((it) => {
      if (it.kind !== 'data' || !/\.csv$/i.test(it.entry && it.entry.name || '')) return;
      const pp = partOf(it.entry.name); if (!pp) return;
      const sh = it.parsed && it.parsed.sheets[0];
      if (!sh || !sh.fields.includes('tenant_name')) return;
      (groups[pp[0]] = groups[pp[0]] || []).push({ it, part: pp[1], rows: sh.rows });
    });
    let out = items.slice();
    // lidos uma vez, antes do primeiro await
    const defs = (BT.auth && BT.auth.importDefaults && BT.auth.importDefaults()) || {};
    const cloud = BT.importer.cloud, label = BT.data.providers.oci.label;
    for (const [prefix, list] of Object.entries(groups)) {
      if (!list.some((x) => KEY.includes(x.part))) continue;
      // partes marcadas nas opções (padrão: as 7 do FACTORY_PARTS); os CSVs auxiliares de rede seguem a VCN
      const on = new Set(Array.isArray(defs.ociExportParts) ? defs.ociExportParts : FACTORY_PARTS);
      const isOn = (part) => on.has(part) || (NET_AUX.includes(part) && on.has('network_vcn'));
      const csv = {}; list.forEach((x) => { if (isOn(x.part)) csv[x.part] = x.rows; });
      // o tenant sai de qualquer CSV da tenancy, mesmo com tudo desmarcado
      const anyRow = list.find((x) => x.rows && x.rows.length);
      if (!Object.keys(csv).length && anyRow) csv._tenant = [anyRow.rows[0]];
      const meta = (T && T.meta) || {};
      const y = Number(meta.ano), mo = Number(meta.mes);
      const pad = (n) => String(n).padStart(2, '0');
      const per = y && mo ? { from: `${y}-${pad(mo)}-01`, to: `${y}-${pad(mo)}-${pad(new Date(y, mo, 0).getDate())}` } : {};
      // backups feitos: vêm marcados quando o ZIP traz block_volumes_backups (políticas + backups do mês), salvo "só feitos"
      const backupMode = defs.backupMode === 'jobs' ? 'jobs' : csv.block_volumes_backups ? 'both' : (defs.backupMode || 'policies');
      const results = toResults(csv, Object.assign({ backupMode }, per));
      const key = Object.assign({ mes: meta.mes, ano: meta.ano }, BT.store && BT.store.sessionId && BT.api && BT.api.keyOf ? BT.api.keyOf(BT.store.sessionId) : {});
      const pf = { managed: defs.managed === 'list' ? 'list' : 'split' };
      const made = await cloud.cloudItems('oci', results, { label, account: '', primary: true, k: 'oci', key, pf });
      // partes desmarcadas nas opções: também convertidas (igual à sincronização), mas entram desmarcadas.
      // Assim, marcar na revisão traz a planilha certa, e não o CSV cru com o mapeador errado.
      for (const [part] of OPTIONS) {
        if (isOn(part) || !list.some((x) => x.part === part && x.rows.length)) continue;
        const one = {}; list.forEach((x) => { if (x.part === part || (part === 'network_vcn' && NET_AUX.includes(x.part))) one[x.part] = x.rows; });
        const kinds = OFF_KINDS[part];
        const res = toResults(one, Object.assign({ backupMode: part === 'block_volumes_backups' ? 'jobs' : 'policies' }, per)).filter((sh) => kinds.includes(sh.kind));
        if (!res.length) continue;
        (await cloud.cloudItems('oci', res, { label, account: '', primary: true, k: 'oci-' + part, key, pf })).forEach((m) => {
          m.include = false; m.offByDefault = true; m.note = 'export da OCI: desmarcado nas suas opções (⚙️ Usuário › Importação padrão)'; made.push(m);
        });
      }
      made.forEach((m) => {
        m.api = false; m.path = m.path.replace(label + ' · ', `${label} · ${prefix} · `).replace('(API)', '(export)');
        // Cloud Guard na Segurança: planilha com título próprio (substitui só ela, nunca outra planilha da seção)
        if (m.kind === 'data' && m.parsed && /^Cloud Guard/.test(m.parsed.name || '')) m.tableTitle = 'Cloud Guard — alvos';
      });
      // usados = convertidos (saem da lista); os outros CSVs seguem "Outros CSVs do export"
      const used = new Set(list.filter((x) => USED.includes(x.part)).map((x) => x.it));
      const rest = new Set(list.filter((x) => !used.has(x.it)).map((x) => x.it));
      rest.forEach((it) => {
        it.include = !!defs.ociExportOthers; it.offByDefault = !it.include;
        it.note = 'export da OCI: a sincronização não usa este arquivo' + (it.include ? '' : ' (marque para incluir)');
      });
      // os itens convertidos entram no lugar do primeiro CSV da tenancy; os CSVs usados saem da lista
      const at = out.findIndex((it) => used.has(it) || rest.has(it));
      out = out.filter((it) => !used.has(it));
      out.splice(Math.max(0, Math.min(at, out.length)), 0, ...made);
      // os não usados vão para o fim
      const tail = out.filter((it) => rest.has(it)); out = out.filter((it) => !rest.has(it)).concat(tail);
    }
    return out;
  }

  BT.importer = BT.importer || {};
  BT.importer.ociExport = { partOf, toResults, convert, OPTIONS, FACTORY_PARTS };
})(window.BT);
