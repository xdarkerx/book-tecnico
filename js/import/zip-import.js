/* ═══ Importação em lote via ZIP — preenche várias seções de uma vez ═══
 *
 * O ZIP pode conter (em qualquer combinação):
 *   manifest.json            → dados da capa: cliente, mes, ano, area (time do book), areaTecnica, responsavel, time,
 *                              subtitulo, ambientes, governanca{}, textos{"Seção": "texto"}
 *   logo.png | logo-cliente.*→ logo do cliente na capa
 *   *.book.json              → projeto completo salvo pelo app (usado como base)
 *   oci/servidores.csv       → planilha (pasta = provedor, nome = seção)
 *   aws/storage.xlsx, azure/redes.csv, vmware/rvtools.xlsx, oci/baseline.csv …
 *   operacoes/incidentes.csv → seções sem provedor casam pelo nome (Incidentes, Equipe…)
 *   oci/networking/*.png     → imagens vão para a seção indicada pelas pastas
 *   book/objetivo.txt (.md)  → texto da seção
 * Quando o nome não diz, o conteúdo é analisado (provedor e tipo de export).
 * Antes de aplicar, uma tela de revisão permite ajustar tudo e escolher os itens.
 */
(function (BT) {
  const h = BT.h;
  const U = BT.core.utils;

  const DATA_EXT = /\.(csv|tsv|xlsx|xls|xlsm|json)$/i;
  const IMG_EXT = /\.(png|jpe?g|gif|webp|svg|bmp)$/i;
  const TXT_EXT = /\.(txt|md|html?)$/i;
  const IGNORE = /(^|\/)(__macosx|\.ds_store|thumbs\.db|desktop\.ini)|(^|\/)\.|(^|\/)(leia-?me|readme|coloque)[^/]*$/i;

  const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const tokensOf = (path) => norm(path).replace(/\.[a-z0-9]+$/, '').split(/[^a-z0-9]+/).filter(Boolean);

  const PROVIDERS = { m365: ['m365', 'o365', 'office365', 'microsoft365', '365'], gws: ['gws', 'workspace', 'gsuite', 'googleworkspace'], oci: ['oci', 'oracle'], aws: ['aws', 'amazon', 'ec2', 's3'], azure: ['azure', 'microsoft'], gcp: ['gcp', 'google'], vmware: ['vmware', 'rvtools', 'onprem', 'vsphere', 'esxi', 'vcenter'] };
  // seção canônica → palavras que a identificam + mapeador sugerido
  const ALIASES = [
    { title: 'servidores', words: ['servidores', 'servidor', 'servers', 'server', 'vms', 'vm', 'compute', 'instances', 'instancias', 'ec2', 'vinfo', 'rvtools'], mapper: 'servers' },
    { title: 'networking', words: ['networking', 'network', 'networks', 'rede', 'redes', 'vcn', 'vcns', 'vpc', 'vpcs', 'vnet', 'vnets', 'subnets'], mapper: 'network' },
    { title: 'storage', words: ['storage', 'buckets', 'bucket', 'volumes', 'discos', 'disks', 'datastores', 's3'], mapper: 'storage' },
    { title: 'baseline geral', words: ['baseline', 'recursos', 'resources', 'allresources', 'inventario'], mapper: 'baseline' },
    { title: 'backup', words: ['backup', 'backups'], mapper: 'raw' },
    { title: 'geral', words: ['geral', 'tenant', 'tenants', 'tenancy', 'tenancies', 'assinaturas', 'subscriptions', 'conta', 'account'], mapper: 'raw' },
    { title: 'seguranca', words: ['seguranca', 'security', 'nsg', 'firewall'], mapper: 'raw' },
    { title: 'objetivo', words: ['objetivo', 'introducao', 'escopo'], mapper: 'raw' }
  ];

  // ── Utilidades sobre um estado "alvo" (pode ainda não estar carregado no store) ──
  const allSections = (T) => T.groups.flatMap((g) => g.sections.map((s) => ({ group: g, section: s })));
  const findSec = (T, id) => allSections(T).find((x) => x.section.id === id);

  function providerFrom(tokens) {
    for (const [k, words] of Object.entries(PROVIDERS)) if (tokens.some((t) => words.includes(t))) return k;
    return '';
  }

  /** Encontra a seção de destino pelos tokens do caminho. */
  function matchSection(T, tokens, provider) {
    const pool = provider ? allSections(T).filter((x) => x.group.provider === provider) : [];
    // arquivo de uma cloud nunca cai no menu de OUTRA cloud (ex.: azure/geral.csv no Geral da AWS)
    const cloud = provider && !BT.data.providers[provider]?.tool && provider !== 'generic';
    const everywhere = allSections(T).filter((x) => !cloud || !x.group.provider || x.group.provider === provider);
    const alias = ALIASES.find((a) => tokens.some((t) => a.words.includes(t)));
    const words = (x) => norm(x.section.title).split(/[^a-z0-9]+/);
    const byTitle = (list, title) => list.find((x) => norm(x.section.title) === title) || list.find((x) => norm(x.section.title).includes(title))
      || (alias ? list.find((x) => words(x).some((w) => alias.words.includes(w))) : null);
    if (alias) {
      const hit = byTitle(pool, alias.title) || (!provider || alias.global || alias.title === 'baseline geral' ? byTitle(everywhere, alias.title) : null);
      if (hit) return { hit, alias };
    }
    const sig = (x) => norm(x.section.title).split(/[^a-z0-9]+/).filter((w) => w.length > 2);
    const generic = (list) => list.find((x) => sig(x).length && sig(x).every((w) => tokens.includes(w)));
    const hit = generic(pool) || generic(everywhere);
    return { hit: hit || null, alias };
  }

  // ── Leitura e classificação ───────────────────────────────
  async function analyze(entries, T) {
    const files = entries.filter((e) => !IGNORE.test(e.path) && e.size > 0);
    // remove pasta-raiz comum ("export-novembro/oci/..." → "oci/...")
    const firsts = new Set(files.map((f) => f.path.split('/')[0]));
    // …mas não quando a pasta única é a própria cloud (ZIP só com "aws/…" perderia o provedor)
    const root = firsts.size === 1 ? [...firsts][0] : '';
    const strip = root && files.every((f) => f.path.includes('/')) && !providerFrom(tokensOf(root)) ? root + '/' : '';
    const items = []; const scoreByProv = {};
    for (const e of files) {
      const rel = e.path.slice(strip.length);
      const tokens = tokensOf(rel);
      const base = norm(e.name);
      const it = { id: BT.uid('zi'), entry: e, path: rel, tokens, include: true, kind: 'ignore', provider: providerFrom(tokens), dest: '', newTitle: '', how: 'new', note: '' };
      try {
        if (/\.book\.json$/i.test(e.name)) {
          it.kind = 'project'; it.project = JSON.parse(new TextDecoder().decode(await e.read()));
        } else if (/^(manifest|capa|meta|book|cliente)\.json$/i.test(base)) {
          it.kind = 'manifest'; it.manifest = JSON.parse(new TextDecoder().decode(await e.read()).replace(/^﻿/, ''));
        } else if (IMG_EXT.test(e.name) && /^logo/.test(base) && !rel.includes('/')) {
          it.kind = 'logo';
        } else if (IMG_EXT.test(e.name)) {
          it.kind = 'image';
        } else if (TXT_EXT.test(e.name)) {
          it.kind = 'text';
        } else if (DATA_EXT.test(e.name)) {
          it.kind = 'data';
          it.parsed = await BT.importer.readFile(await e.file());
        }
        const secPart = it.kind === 'data' && scorePart(tokens);
        if (secPart) {
          const sh = it.parsed.sheets[0];
          const pk = it.provider || 'generic';
          const blockItem = scoreByProv[pk] || (scoreByProv[pk] = Object.assign(it, { kind: 'blocks', destTitle: 'Segurança', origin: 'score-zip-' + pk, replaceEmptyType: 'score', parts: [],
            blocks: [{ type: 'score', data: Object.assign({ title: 'Cloud Security Score', provider: pk, items: [], note: '' }, BT.blocks.scoreTables(pk)) }] }));
          const d = blockItem.blocks[0].data;
          if (secPart === 'score') {
            d.items = BT.blocks.scoreItemsFromSheet(sh, BT.data.providers[it.provider]?.label || '');
            if (!d.items.length) throw new Error('Planilha de score sem coluna de pontuação (use "Pontuação" ou "Score").');
          } else d[secPart] = { columns: sh.fields.slice(), rows: sh.rows.map((r) => sh.fields.map((f) => String(r[f] ?? ''))) };
          blockItem.parts.push(e.name);
          if (blockItem !== it) continue; // juntou ao bloco já existente desta cloud
          it.path = rel;
        }
      } catch (err) { it.kind = 'error'; it.include = false; it.note = err.message; }
      if (it.kind !== 'ignore') items.push(it);
    }
    Object.values(scoreByProv).forEach((x) => { if (x.kind === 'blocks') x.path = (x.path.includes('/') ? x.path.split('/').slice(0, -1).join('/') + '/' : '') + x.parts.join(' + '); });
    return items;
  }

  /** Menus da cloud/conta do item. A 1ª conta (primary) assume o menu da cloud ainda sem conta (ex.: "AWS" vira "AWS · PRD"). */
  function accountGroups(T, it) {
    const exact = T.groups.filter((g) => g.provider === it.provider && (g.account || '') === (it.account || ''));
    if (exact.length) return exact;
    // vCenter e Oracle VM: o menu "On-Premises" do book (o do VMware, ou um "On-Prem"/"On Premise" sem provedor)
    const op = BT.data.isOnprem && BT.data.isOnprem(it.provider); // Oracle VM, Proxmox, Hyper-V, Kubernetes
    if ((it.provider === 'vmware' || op) && (!it.account || it.primary)) {
      const onprem = T.groups.filter((g) => !g.account && ((op && g.provider === 'vmware') || (!g.provider && /on.?prem/i.test(g.title || ''))));
      if (onprem.length) return onprem; // usa o menu como está (título e aparência do book não mudam)
    }
    // Microsoft 365: menu feito à mão no book (sem provedor)
    if (it.provider === 'm365' && (!it.account || it.primary)) {
      const mine = T.groups.filter((g) => !g.account && !g.provider && /microsoft 365|office 365|m365/i.test(g.title || ''));
      if (mine.length) return mine;
    }
    // Google Workspace: menu feito à mão no book (sem provedor)
    if (it.provider === 'gws' && (!it.account || it.primary)) {
      const mine = T.groups.filter((g) => !g.account && !g.provider && /google workspace|g ?suite/i.test(g.title || ''));
      if (mine.length) return mine;
    }
    if (!it.account || !it.primary) return exact;
    return T.groups.filter((g) => g.provider === it.provider && !g.account);
  }

  /** Arquivo de segurança do ZIP: 'score' (pontuação), 'recs' (recomendações) ou 'alerts' (alertas). */
  function scorePart(tokens) {
    const sec = tokens.some((t) => /score|security|seguranca|securityhub|defender|cloudguard/.test(t));
    if (tokens.some((t) => /^(recomendacoes|recomendacao|recommendations|recommendation|recs)$/.test(t)) && sec) return 'recs';
    if (tokens.some((t) => /^(alertas|alerta|alerts|alert|findings|problemas|problems)$/.test(t)) && sec) return 'alerts';
    if (tokens.some((t) => /score/.test(t))) return 'score';
    return '';
  }

  /** Define destino, mapeador e linhas selecionadas de cada item (re-executável). */
  /** Seção pelo título sugerido (ex.: "Capacidade", "Incidentes"), em qualquer menu. */
  function byDestTitle(T, title) {
    const t = norm(title);
    const all = allSections(T);
    return all.find((x) => norm(x.section.title) === t) || all.find((x) => norm(x.section.title).includes(t)) || null;
  }

  const PANELS = ['storage-health', 'vm-panel', 'object-storage', 'backup-panel', 'topology'];
  /** Bloco de painel do mesmo tipo já no book: o da mesma origem (sincronização anterior) ou um vazio
   *  adicionado à mão (sem cloud ou da mesma cloud). Painel preenchido pela planilha fica como está. */
  function panelInBook(it, T) {
    const type = it.blocks && it.blocks[0] && it.blocks[0].type;
    if (!PANELS.includes(type)) return null;
    const all = allSections(T).flatMap((x) => x.section.blocks.map((block) => ({ block, section: x.section })));
    const mine = all.filter((x) => x.block.type === type && x.block.data && !x.block.data.fromTable);
    return mine.find((x) => x.block.data.origin === it.origin)
      || mine.find((x) => BT.blocks.isEmpty(x.block) && (!x.block.data.provider || x.block.data.provider === it.provider))
      || null;
  }

  const tableRowsFilled = (b) => (b.data.rows || []).some((r) => r.some((c) => String(c ?? '').trim()));
  const tableTitled = (sec, title) => sec.blocks.find((b) => b.type === 'table' && norm(b.data.title) === norm(title));
  /** Planilha que ficou sem itens neste mês: só interessa se o book ainda tem linhas antigas nela. */
  function planClear(it, T) {
    const scope = it.global ? T : { groups: accountGroups(T, it) };
    const hit = byDestTitle(scope, it.destTitle) || (it.destAlt ? byDestTitle(scope, it.destAlt) : null);
    const t = hit && tableTitled(hit.section, it.tableTitle);
    it.dest = hit ? hit.section.id : '';
    it.unused = !t || !tableRowsFilled(t);
    it.include = !it.unused;
    it.note = 'a fonte não trouxe nenhum item: as linhas antigas saem da planilha';
  }

  function plan(it, T, keepDest) {
    if (it.kind === 'clear') { planClear(it, T); return; }
    if (it.destTitle && !keepDest) {
      const cloudP = it.provider && !it.global && !BT.data.providers[it.provider]?.tool && it.provider !== 'generic';
      // scopeGroup (API genérica): só procura a seção dentro do menu escolhido (ex.: "Servidores" do On-Premises, não o da OCI)
      const scoped = cloudP ? { groups: accountGroups(T, it) } : it.scopeGroup ? { groups: T.groups.filter((g) => (it.scopeGroup === 'on-prem' ? norm(g.title).includes('on-prem') : norm(g.title).trim() === norm(it.scopeGroup).trim())) } : null;
      const find = (t) => (scoped ? byDestTitle(scoped, t) : byDestTitle(T, t));
      const hit = find(it.destTitle) || (it.destAlt ? find(it.destAlt) : null);
      it.dest = hit ? hit.section.id : '__new__';
      it.newTitle = hit ? '' : (it.newTitleHint || it.destTitle);
      // painel (storage, VMs, buckets, backup) que já está no book: a sincronização preenche ele, na seção onde estiver
      const own = it.kind === 'blocks' ? panelInBook(it, scoped || T) : null;
      if (own) { it.dest = own.section.id; it.newTitle = ''; it.include = true; it.replaceEmptyType = own.block.type; }
      if (it.kind === 'data') {
        it.mapper = it.forceMapper || 'raw';
        // tableTitle (ex.: "Pools" no SAN / NAS): só substitui a planilha com esse título; sem ela, cria uma nova
        const tables = hit ? hit.section.blocks.filter((b) => b.type === 'table') : [];
        // adoptEmpty (firewalls, backup): sem a planilha com o título, ocupa a planilha vazia do template (e ganha o título)
        it.how = (it.tableTitle ? tables.some((b) => norm(b.data.title) === norm(it.tableTitle)) || (it.adoptEmpty && tables.some((b) => !tableRowsFilled(b))) : tables.length) ? 'replace' : 'new';
        remap(it);
      }
      return;
    }
    if (it.kind === 'blocks') return;
    if (it.kind === 'data') {
      const p = it.parsed;
      if (!it.provider) it.provider = BT.importer.detect.provider(p.sheets[0].fields, it.path, p.sheets.map((s) => s.name));
      if (!keepDest) {
        // conta nomeada (ex.: AWS · HML): procura só no menu daquela conta — menos o baseline, que é do book todo (Baseline Geral)
        const scope = it.account && !(it.tokens || []).includes('baseline') ? { groups: accountGroups(T, it) } : T;
        const { hit, alias } = matchSection(scope, it.tokens, it.provider);
        it.dest = hit ? hit.section.id : '__new__';
        it.newTitle = hit ? '' : prettify(it.entry.name);
        // Geral › Tenant: primeira seção do menu da cloud
        if (alias && alias.title === 'geral') { it.first = true; if (!hit) it.newTitle = 'Geral'; }
        it.mapper = alias && alias.mapper !== 'raw' ? alias.mapper : BT.importer.detect.kind(p.sheets[0].fields, p.sheets.map((s) => s.name));
        if (alias && alias.title === 'geral') it.mapper = 'raw'; // tenant: mantém as colunas do arquivo
        // cabeçalhos iguais aos da planilha de destino → mantém colunas como estão
        const table = hit && hit.section.blocks.find((b) => b.type === 'table');
        if (table) {
          const cols = table.data.columns.map((c) => norm(c.name || c));
          const hits = p.sheets[0].fields.filter((f) => cols.includes(norm(f))).length;
          if (hits && hits >= Math.min(cols.length, p.sheets[0].fields.length) * 0.6) it.mapper = 'raw';
        }
        if (!alias && it.mapper !== 'baseline' && hit && !hit.group.provider) it.mapper = 'raw';
        it.how = table ? 'replace' : 'new';
      }
      remap(it);
    } else if (it.kind === 'image' || it.kind === 'text') {
      if (!keepDest) {
        const { hit } = matchSection(T, it.tokens, it.provider);
        it.dest = hit ? hit.section.id : '__new__';
        it.newTitle = hit ? '' : (it.kind === 'image' ? 'Anexos' : prettify(it.entry.name));
      }
    }
  }

  function remap(it) {
    const m = BT.importer.mappers[it.mapper] || BT.importer.mappers.raw;
    const sheets = it.parsed.sheets;
    let si = m.pickSheet ? m.pickSheet(sheets) : -1;
    if (si < 0) si = 0;
    it.sheetIdx = si;
    // preItems: linhas já normalizadas (ex.: sessão do book original) — o mapeador só dá as colunas, KPIs e gráficos
    it.items = it.preItems && it.mapper === it.forceMapper ? it.preItems.map((x) => Object.assign({}, x)) : sheets.length ? m.map(sheets[si], it.provider || 'generic', it.parsed) : [];
    it.columns = (m.dynamicColumns ? m.dynamicColumns(sheets[si]) : m.columns).map((c) => Object.assign({ badge: false }, c, m.dynamicColumns ? { on: true } : {}));
    if (it.badges) it.columns.forEach((c) => { if (it.badges.includes(c.name)) c.badge = true; });
    it.selected = new Set(it.items.map((x, i) => (m.defaultSelected && !m.defaultSelected(x) ? -1 : i)).filter((i) => i >= 0));
    if (!it.items.length) { it.include = false; it.note = 'sem linhas reconhecidas'; } else if (it.note === 'sem linhas reconhecidas') { it.include = true; it.note = ''; }
  }

  const prettify = (name) => { const s = String(name).replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim(); return s.charAt(0).toUpperCase() + s.slice(1); };

  // ── Tela de revisão ───────────────────────────────────────
  async function open(file, ctx = null) {
    // .json salvo pelo book original (sessão) também entra por aqui
    if (/\.json$/i.test(file.name)) {
      const S = await BT.importer.legacy.sniff(file);
      if (S) return BT.importer.legacy.open(file, ctx, S);
      return BT.ui.toast('Este .json não é uma sessão do book original. Para abrir um projeto do Book Técnico use Arquivo › Abrir projeto.', { type: 'err', ms: 7000 });
    }
    let entries;
    try { entries = await BT.core.zip.read(file); }
    catch (e) { return BT.ui.toast(e.message, { type: 'err', ms: 7000 }); }

    let T = ctx ? BT.store.migrate(ctx.base || BT.data.defaultTemplate()) : BT.store.state;
    if (!T) return BT.ui.toast('Abra ou crie um book primeiro.', { type: 'err' });
    const loading = BT.ui.modal.open({ title: '📦 Lendo ZIP…', body: h('div', { class: 'muted' }, `Analisando ${entries.length} arquivo(s) de ${file.name}…`), dismissable: false });
    let items;
    try {
      items = await analyze(entries, T);
      // ZIP do baseline da OCI (CSVs do export): vira o mesmo que a sincronização pela API
      if (BT.importer.ociExport) items = await BT.importer.ociExport.convert(items, T);
      // planilha do assessment do Microsoft 365 (XLSX com várias abas): vira o mesmo que a sincronização
      if (BT.importer.m365) items = await BT.importer.m365.convert(items, T);
    } finally { loading.close(); }

    const project = items.find((i) => i.kind === 'project');
    if (project && await BT.ui.modal.confirm(`O ZIP contém um projeto completo (${project.path}). Usar esse projeto como base (menus, seções e conteúdo) e aplicar os demais arquivos por cima?`, { okText: 'Usar projeto' })) {
      if (ctx) T = BT.store.migrate(project.project);
      else { BT.store.load(project.project); T = BT.store.state; }
    }
    items = items.filter((i) => i.kind !== 'project');
    if (!items.length) return BT.ui.toast('Nenhum arquivo aproveitável no ZIP (CSV, XLSX, imagens, textos ou manifest.json).', { type: 'err', ms: 7000 });
    return review(items, ctx, T, `📦 Importar ZIP — ${file.name}`, { zip: true });
  }

  /** Planeja destino/mapeador de cada item; vários arquivos para a mesma planilha → o 2º em diante acrescenta. */
  function prepare(items, T) {
    items.forEach((it) => plan(it, T));
    for (let i = items.length - 1; i >= 0; i--) if (items[i].unused) items.splice(i, 1);
    const seenDest = new Set();
    items.filter((it) => it.kind === 'data' && it.include).forEach((it) => {
      const k = it.dest + '|' + it.mapper + '|' + norm(it.tableTitle || '');
      if (seenDest.has(k) && it.how === 'replace') it.how = 'append';
      seenDest.add(k);
    });
    return items;
  }

  /** ZIP com "não criar seções novas" (⚙️ Usuário › Importação padrão › Importação de ZIP): o que não tem seção
   *  no book vem desmarcado na revisão (dá para marcar ou escolher outra seção na hora). */
  function noNewSections(items, defs = (BT.auth && BT.auth.importDefaults ? BT.auth.importDefaults() : {})) {
    if (defs.zipNewSections !== false) return items;
    items.forEach((it) => {
      if (it.dest !== '__new__' || !it.include || it.kind === 'manifest') return;
      it.include = false; it.offByDefault = true;
      it.note = 'sem seção correspondente no book: não cria seção nova (suas opções de importação de ZIP)';
    });
    return items;
  }

  /** Aplica os itens no book T (sem tela). Usada pela revisão e pela geração automática no servidor.
   *  o: { opts: {kpi, charts, note, applyManifest}, risks: ['critica',…], manifest, meta, ctx } → devolve as seções alteradas. */
  async function applyItems(T, items, o = {}) {
    const opts = Object.assign({ kpi: true, charts: true, note: false, texts: true, applyManifest: true }, reviewDefaults(), o.opts || {});
    const manifest = o.manifest || null, meta = o.meta || {}, ctx = o.ctx || null;
    const riskSel = new Set(o.risks || (BT.blocks.RISK_LEVELS || []).map((x) => x[0]));
      const touched = new Set();
      const filledTables = new Set();
      const baselineTables = new Map(); // seção → tabela do baseline já preenchida nesta importação (as outras fontes somam nela)
      const baselineDone = new Map();   // planilha → ambientes já trocados nesta importação
      const newSections = {};
      const zipImageBlock = new Map(); // seção → bloco de imagem usado nesta importação
      const today = U.today();

      const sectionFor = (it) => {
        if (it.dest !== '__new__') return findSec(T, it.dest).section;
        const cloudP0 = it.provider && !it.global && it.provider !== 'generic' && !BT.data.providers[it.provider]?.tool;
        // nome final antes da chave: a planilha ("Redes") e a topologia ("Networking") da mesma conta caem na MESMA seção
        if (cloudP0 && /^redes?$/i.test(norm(it.newTitle || ''))) it.newTitle = 'Networking';
        // shareSection (firewalls, backup): FortiGate e pfSense (ou Veeam e Commvault) dividem a mesma seção nova
        const key = (it.shareSection ? 'shared|' : (it.provider || '') + '|' + (it.account || '') + '|') + norm(it.newTitle);
        if (newSections[key]) return newSections[key];
        const cloudP = it.provider && !it.global && it.provider !== 'generic' && !BT.data.providers[it.provider]?.tool;
        let g = cloudP ? accountGroups(T, it)[0] || null : null;
        if (!g && it.groupHint) g = T.groups.find((x) => norm(x.title).includes(norm(it.groupHint)));
        // menu próprio quando o book não tem (ex.: "Storage Físico" para os storages via SNMP)
        if (!g && it.groupNew) g = T.groups.find((x) => norm(x.title) === norm(it.groupNew.title)) || null; // já criado por outro item desta importação
        if (!g && it.groupNew) { g = BT.store.makeGroup(Object.assign({ separator: true }, it.groupNew)); T.groups.push(g); }
        if (!g && cloudP) { const p = BT.data.providers[it.provider]; g = BT.store.makeGroup({ title: (it.provider === 'vmware' ? 'VMware / On-Prem' : BT.data.isOnprem && BT.data.isOnprem(it.provider) ? `On-Premises (${p.label})` : p.label) + (it.account ? ' · ' + it.account : ''), icon: p.icon, provider: it.provider, account: it.account || '', separator: true });
          // fica logo depois do último menu da mesma cloud (ex.: AWS · HML depois de AWS · PRD)
          const last = T.groups.map((x) => x.provider).lastIndexOf(it.provider);
          // M365 sem menu no book: entra depois da última cloud (antes de Operações)
          const at = last >= 0 ? last : (BT.data.providers[it.provider] || {}).saas ? T.groups.reduce((a, x, i) => (x.provider ? i : a), -1) : -1;
          if (at >= 0) T.groups.splice(at + 1, 0, g); else T.groups.push(g);
        }
        if (!g) g = T.groups[T.groups.length - 1] || (T.groups.push(BT.store.makeGroup({ title: 'Book', icon: '📄' })), T.groups[0]);
        // menu de cloud/conta (ex.: 2º vCenter): mesmos nomes e ícones do menu padrão ("Redes" → "Networking")
        let title = it.newTitle || 'Importados';
        if (g.provider && /^redes?$/i.test(norm(title))) title = 'Networking';
        const SEC_ICON = { geral: '🏷️', servidores: '🖥️', networking: '🌐', seguranca: '🔒', storage: '💾', backup: '📦', baseline: '🌐', vulnerabilidades: '🛡️', licencas: '📝', 'uso sharepoint & onedrive': '☁️', exchange: '📧', drive: '📁', gmail: '✉️', 'saude dos servicos': '📈' };
        const s = BT.store.makeSection({ title, icon: it.kind === 'image' ? '🖼️' : SEC_ICON[norm(title)] || '📄' });
        // menu de cloud: mantém a ordem padrão (Geral, Servidores, Networking, Segurança, Storage, Backup)
        const RANK = g.provider === 'm365' ? ['geral', 'licencas', 'uso sharepoint & onedrive', 'exchange', 'seguranca', 'saude dos servicos'] : g.provider === 'gws' ? ['geral', 'licencas', 'drive', 'gmail', 'seguranca', 'saude dos servicos'] : ['geral', 'servidores', 'networking', 'seguranca', 'storage', 'backup'];
        const rank = (t) => { const i = RANK.indexOf(norm(t)); return i < 0 ? RANK.length : i; };
        if (it.first) g.sections.unshift(s);
        else if (g.provider) { const at = g.sections.findIndex((x) => rank(x.title) > rank(s.title)); if (at < 0) g.sections.push(s); else g.sections.splice(at, 0, s); }
        else g.sections.push(s);
        g.collapsed = false;
        return (newSections[key] = s);
      };

        const useManifest = manifest && manifest.include && (ctx || opts.applyManifest);
        if (ctx || useManifest) Object.assign(T.meta, meta);
        if (useManifest) {
          const mf = manifest.manifest || {};
          if (mf.governanca) T.meta.governanca = Object.assign({}, T.meta.governanca, Object.fromEntries(Object.entries(mf.governanca).filter(([k, v]) => k !== 'paginas' && v))); // vazio no arquivo não apaga o que o book já tem
          if (mf.textos && typeof mf.textos === 'object') {
            Object.entries(mf.textos).forEach(([name, text]) => {
              const { hit } = matchSection(T, tokensOf(name), providerFrom(tokensOf(name)));
              if (hit) { fillText(hit.section, /<\/?[a-z][\s\S]*>/i.test(text) ? BT.core.sanitizeHtml(text) : BT.core.textToHtml(text)); touched.add(hit.section.id); }
            });
          }
        }

        // 1ª conta de cada cloud assume o menu existente sem conta (vira "AWS · PRD")
        for (const it of items.filter((i) => i.include && i.account && i.primary)) {
          if (T.groups.some((g) => g.provider === it.provider && g.account === it.account)) continue;
          const g = T.groups.find((x) => x.provider === it.provider && !x.account);
          if (g) { g.account = it.account; g.title = (it.provider === 'vmware' ? 'VMware / On-Prem' : BT.data.providers[it.provider]?.label || g.title) + ' · ' + it.account; }
        }
        for (const it of items.filter((i) => i.include)) {
          if (it.kind === 'logo') { T.meta.logoCliente = await U.compressImage(await U.readAsDataURL(await it.entry.file()), 600); continue; }
          if (it.kind === 'data') {
            const sec = sectionFor(it); touched.add(sec.id);
            const cols = it.columns.filter((c) => c.on);
            const list = it.items.filter((_, i) => it.selected.has(i));
            const rows = list.map((x) => cols.map((c) => String(x[c.key] ?? '')));
            const columns = cols.map((c) => ({ name: c.name, badge: !!c.badge }));
            const note = opts.note ? (it.api ? `Fonte: ${it.sourceLabel || (BT.data.providers[it.provider].tool ? '' : 'API ') + BT.data.providers[it.provider].label}${it.account ? ' · ' + it.account : ''}${it.periodLabel ? ' · ' + it.periodLabel : ''} · sincronizado em ${today}` : `Fonte: ${it.path} · ${BT.data.providers[it.provider || 'generic'].label} · importado em ${today}`) : '';
            let table = null;
            if (it.mapper === 'baseline' && it.how !== 'new') {
              const amb = cols.findIndex((c) => c.key === 'ambiente');
              if (it.account && amb >= 0) rows.forEach((r) => { if (r[amb] && !r[amb].includes(it.account)) r[amb] = `${r[amb]} · ${it.account}`; });
              // Baseline Geral = soma de todas as clouds e do on-premises: só as linhas DESTA fonte são trocadas
              const label = BT.data.providers[it.provider || 'generic']?.label || '';
              const mine = new Set(amb >= 0 ? rows.map((r) => r[amb]) : []);
              mine.add(it.account ? `${label} · ${it.account}` : label);
              if (it.account && it.primary) mine.add(label); // a conta principal assume as linhas de quando não havia conta
              table = baselineTables.get(sec.id) || BT.importer.findBaselineTable(sec);
              if (!table) { table = BT.importer._tableBlock(it.tableTitle || 'Baseline de recursos', columns, [], ''); sec.blocks.push(table); }
              const done = baselineDone.get(table.id) || new Set(); baselineDone.set(table.id, done);
              BT.importer.mergeBaseline(table, columns, rows, note, { replace: [...mine].filter((x) => !done.has(x)), source: [...mine].pop() });
              mine.forEach((x) => done.add(x));
              filledTables.add(table.id); baselineTables.set(sec.id, table);
              continue;
            }
            if (it.how !== 'new') {
              const free = (b) => b.type === 'table' && !filledTables.has(b.id);
              // planilha pelo título (ex.: "Pools"); 'append' também aceita a que já foi preenchida nesta importação
              table = it.tableTitle ? sec.blocks.find((b) => b.type === 'table' && norm(b.data.title) === norm(it.tableTitle) && (it.how === 'append' || !filledTables.has(b.id))) || null : sec.blocks.find(free);
              if (!table && it.adoptEmpty) { table = sec.blocks.find((b) => free(b) && !tableRowsFilled(b)) || null; if (table) table.data.title = it.tableTitle || table.data.title; }
            }
            if (table) BT.importer._applyToTable(table, it.how, columns, rows, note);
            else { table = BT.importer._tableBlock(it.tableTitle || '', columns, rows, note); sec.blocks.push(table); }
            filledTables.add(table.id);
            if (opts.charts && it.how !== 'append') BT.importer.insertCharts(sec, table, BT.importer.distCharts(it.mapper, table.id, cols));
            if (opts.kpi && it.mapper !== 'raw' && it.how !== 'append') {
              const m2 = BT.importer.mappers[it.mapper];
              const kdata = { title: '', items: m2.summary(list) };
              const ti = sec.blocks.indexOf(table);
              const prev = sec.blocks[ti - 1];
              if (prev && prev.type === 'kpi' && (prev.data.items || []).some((i) => i.sum)) { /* o técnico ligou a uma planilha: só recalcula */ }
              else if (prev && prev.type === 'kpi' && (BT.blocks.isEmpty(prev) || it.how === 'replace')) prev.data = kdata;
              else sec.blocks.splice(ti, 0, { id: BT.uid('blk'), type: 'kpi', include: true, data: kdata });
            }
          }
          if (it.kind === 'clear') {
            const sec = T.groups.flatMap((g) => g.sections).find((x) => x.id === it.dest);
            const t = sec && tableTitled(sec, it.tableTitle);
            if (t && !filledTables.has(t.id)) {
              t.data.rows = [t.data.columns.map(() => '')]; t.data.note = ''; touched.add(sec.id);
              if (it.dropOrigin) sec.blocks = sec.blocks.filter((b) => !(b.data && b.data.origin === it.dropOrigin));
            }
            continue;
          }
          if (it.kind === 'blocks') {
            // substitui os blocos da mesma origem (ex.: sincronização anterior do Zabbix) na mesma posição
            const sec = sectionFor(it); touched.add(sec.id);
            // score: ZIP e API se substituem (origens "score-…"); um bloco feito à mão (sem origem) fica
            const same = (b) => b.data && b.data.origin && (b.data.origin === it.origin || (/^score-/.test(it.origin) && b.type === 'score' && /^score-/.test(b.data.origin)));
            let at = sec.blocks.findIndex(same);
            // bloco anterior: o da mesma origem ou o vazio do template que este vai substituir (herda as opções dele)
            const prev = at >= 0 ? sec.blocks[at] : (it.replaceEmptyType && sec.blocks.find((b) => b.type === it.replaceEmptyType && BT.blocks.isEmpty(b))) || null;
            if (at < 0 && prev) at = sec.blocks.indexOf(prev); // entra no lugar do bloco vazio
            if (at >= 0) at -= sec.blocks.slice(0, at).filter((b) => same(b) || (it.replaceEmptyType && b.type === it.replaceEmptyType && BT.blocks.isEmpty(b))).length;
            sec.blocks = sec.blocks.filter((b) => !same(b) && !(it.replaceEmptyType && b.type === it.replaceEmptyType && BT.blocks.isEmpty(b)));
            if (at < 0 || at > sec.blocks.length) at = 0;
            const fresh = it.blocks.map((b) => Object.assign(BT.core.utils.clone(b), { id: BT.uid('blk'), include: true }));
            // só os riscos escolhidos na revisão (linhas sem risco reconhecido sempre entram)
            fresh.forEach((b) => { if (b.type === 'score') b.data = BT.blocks.filterRisks(b.data, [...riskSel]); });
            fresh.forEach((b) => (b.data.origin = it.origin));
            // topologia: mantém o que foi ajustado no mês anterior (título, redes ocultas, subnets/gateways)
            // score: mantém o que mostrar no book e o mês escolhido para o comparativo
            fresh.forEach((b) => { if (b.type === 'score' && prev && prev.type === 'score') ['show', 'compareWith', 'note'].forEach((k) => { if (prev.data[k] !== undefined) b.data[k] = prev.data[k]; }); });
            // painéis: mantém o que foi ajustado no bloco anterior (partes exibidas, título, resumo, aviso de firmware)
            fresh.forEach((b) => { if (PANELS.includes(b.type) && prev && prev.type === b.type) ['show', 'title', 'resumo', 'firmwareNote', 'look', 'accent'].forEach((k) => { if (prev.data[k] !== undefined && prev.data[k] !== '' && !(k === 'show' && !Object.keys(prev.data[k] || {}).length)) b.data[k] = prev.data[k]; }); });
            // painel que entra agora no book já começa no estilo padrão do usuário ou da equipe (os que já estavam lá não mudam)
            fresh.forEach((b) => { if (PANELS.includes(b.type) && b.type !== 'topology' && !(prev && prev.type === b.type) && !b.data.look) Object.assign(b.data, BT.data.defaults ? BT.data.defaults.lookFor(b.type) : { look: 'destaque' }); });
            // capacidade (Zabbix): mantém as partes exibidas, o título e os hosts escolhidos
            fresh.forEach((b) => { if (b.type === 'monitor' && prev && prev.type === 'monitor') ['show', 'title', 'hidden', 'showNoAvg'].forEach((k) => { if (prev.data[k] !== undefined && prev.data[k] !== '') b.data[k] = prev.data[k]; }); });
            // bloco novo sem anterior: opções padrão da equipe
            fresh.forEach((b) => { if (b.type === 'score' && !b.data.show && BT.data.defaults) BT.data.defaults.applyToBlock(b); });
            fresh.forEach((b) => { if (b.type === 'topology' && prev && prev.type === 'topology') delete b.data.styleByUser; }); // já estava no book: sincronizar não troca o estilo
            // o que foi feito à mão continua; o que estava oculto volta a aparecer, a não ser que se peça para manter
            fresh.forEach((b) => {
              if (b.type !== 'topology' || !prev || prev.type !== 'topology') return;
              const keep = it.how === 'keep' || (it.how !== 'replace' && !!prev.data.syncKeep);
              ['title', 'hidden', 'extra', 'layout', 'bends', 'areas', 'views', 'hide', 'nodeIcons', 'nodeColors', 'hiddenNodes', 'showPeering', 'pathOff', 'pathLines', 'linkLook', 'zone', 'zoneView', 'zoneFree', 'showGateways', ...(prev.data.styleByUser ? ['style', 'styleByUser', 'showSubnets'] : [])]
                .forEach((k) => { if (prev.data[k] !== undefined) b.data[k] = prev.data[k]; });
              if (keep) b.data.syncKeep = true; else BT.blocks.topo.showAll(b.data);
            });
            sec.blocks.splice(at, 0, ...fresh);
          }
          if (it.kind === 'image') {
            const sec = sectionFor(it); touched.add(sec.id);
            const src = await U.compressImage(it.src || await U.readAsDataURL(await it.entry.file()));
            let blk = zipImageBlock.get(sec.id) || sec.blocks.find((b) => b.type === 'image' && BT.blocks.isEmpty(b));
            if (!blk) { blk = { id: BT.uid('blk'), type: 'image', include: true, data: { title: '', images: [], layout: 'grid2' } }; sec.blocks.push(blk); }
            zipImageBlock.set(sec.id, blk);
            blk.data.images.push({ src, caption: it.caption || prettify(it.entry.name), name: it.entry.name });
            blk.data.layout = blk.data.images.length === 1 ? 'full' : blk.data.layout || 'grid2';
          }
          if (it.kind === 'text') {
            const sec = sectionFor(it); touched.add(sec.id);
            let html = it.html;
            if (html == null) {
              const raw = new TextDecoder().decode(await it.entry.read()).replace(/^﻿/, '');
              html = /\.html?$/i.test(it.entry.name) ? BT.core.sanitizeHtml(raw) : /\.md$/i.test(it.entry.name) ? mdToHtml(raw) : BT.core.textToHtml(raw);
            }
            fillText(sec, html, it.textFirst);
          }
        }
        if (!baselineTables.size) deriveBaseline(); else deriveBaseline([...baselineTables.values()][0]);
        baselineTables.forEach((table, secId) => { const f = findSec(T, secId); if (f) BT.importer.refreshBaseline(f.section, table, opts); });
        const kpiDef = BT.blocks.get && BT.blocks.get('kpi'); if (kpiDef && kpiDef.refresh) kpiDef.refresh(T); // indicadores somados de planilhas
        // textos breves: só em seção e menu sem nada escrito (o que foi escrito à mão nunca é trocado)
        if (opts.texts && BT.importer.autoText) BT.importer.autoText.apply(T, touched, { emptyMenuOnly: true });
    return touched;

    /** ZIP com planilhas de uma cloud/on-premises sem o arquivo de baseline (e storages via SNMP): conta o que veio. */
    function deriveBaseline(tableIn) {
      const bySrc = new Map();
      items.forEach((it) => {
        if (it.kind !== 'data' || !it.include || it.global || !it.items) return;
        const key = (it.provider || '') + '|' + (it.account || '');
        const snmp = it.provider === 'snmp';
        if (!snmp && (it.api || !it.provider || BT.data.providers[it.provider]?.tool)) return;
        if (!snmp && items.some((x) => x.kind === 'data' && x.mapper === 'baseline' && (x.provider || '') === it.provider && (x.account || '') === (it.account || ''))) return;
        const list = it.items.filter((_, i) => it.selected.has(i)); if (!list.length) return;
        const add = (cat, n) => { const m = bySrc.get(key) || { it, cats: {} }; bySrc.set(key, m); m.cats[cat] = (m.cats[cat] || 0) + n; };
        if (snmp) add('Storages físicos', list.length);
        else if (it.mapper === 'servers') add(BT.importer.mappers.baseline.serversName(it.provider), list.length);
        else if (it.mapper === 'network') add('Redes', list.length);
        else if (it.mapper === 'storage') list.forEach((x) => add(x.type ? 'Storage · ' + x.type : 'Storage', 1));
      });
      if (!bySrc.size) return;
      const hit = allSections(T).find((x) => norm(x.section.title) === 'baseline geral'); if (!hit) return;
      const table = tableIn || BT.importer.findBaselineTable(hit.section); if (!table) return;
      const M = BT.importer.mappers.baseline;
      let changed = false;
      bySrc.forEach(({ it, cats }) => {
        const amb = (it.provider === 'snmp' ? 'On-Premises' : BT.data.providers[it.provider].label) + (it.account && it.provider !== 'snmp' ? ' · ' + it.account : '');
        const derived = table.data.derived = table.data.derived || {};
        const ai = table.data.columns.findIndex((c) => /^ambiente$/i.test(c.name || c));
        // ambiente já contado por um baseline completo: não troca por uma contagem parcial
        if (!derived[amb] && ai >= 0 && table.data.rows.some((r) => r[ai] === amb)) return;
        derived[amb] = true; changed = true;
        BT.importer.mergeBaseline(table, M.columns.map((c) => ({ name: c.name, badge: false })), Object.entries(cats).sort((a, b) => b[1] - a[1]).map(([c, n]) => [amb, c, String(n)]), opts.note ? `${amb}: contagem das planilhas importadas em ${today}` : '', { replace: [amb], source: amb });
      });
      if (changed) { const f = allSections(T).find((x) => x.section.blocks.includes(table)); baselineTables.set(f.section.id, table); touched.add(f.section.id); }
    }
  }

  /** Tela de revisão + aplicação. Usada pelo ZIP e pela sincronização com a cloud (API). */
  /** Resumo da busca (sincronização): quanto cada conexão levou e quanto trouxe — ajuda a diagnosticar clientes grandes. */
  function statsBox(stats) {
    const sec = (ms) => (ms < 1000 ? ms + ' ms' : (Math.round(ms / 100) / 10).toString().replace('.', ',') + ' s');
    const total = stats.reduce((a, s) => a + s.ms, 0), slow = Math.max(...stats.map((s) => s.ms));
    return h('details', { class: 'wz-zipstats' }, [
      h('summary', {}, `⏱ Resumo da busca: ${stats.length} conexão(ões) em ${sec(total)} · ${stats.reduce((a, s) => a + s.rows, 0)} linha(s) de planilha`),
      h('table', { class: 'wz-table' }, [h('tr', {}, ['Conexão', 'Tempo', 'Itens', 'Linhas', 'Falhas'].map((x) => h('th', {}, x))),
        ...stats.map((s) => h('tr', { class: s.errors ? 'wz-zipstats-err' : '' }, [h('td', {}, `${s.icon} ${s.label}`), h('td', { class: s.ms === slow && stats.length > 1 ? 'wz-zipstats-slow' : '' }, sec(s.ms)), h('td', {}, String(s.items)), h('td', {}, String(s.rows)), h('td', {}, s.errors ? '⚠ ' + s.errors : '—')]))])]);
  }

  function review(items, ctx, T, title, hooks = {}) {
    T = T || (ctx ? BT.store.migrate(ctx.base || BT.data.defaultTemplate()) : BT.store.state);
    prepare(items, T);
    if (hooks.zip) noNewSections(items);

    const manifest = items.find((i) => i.kind === 'manifest');
    const meta = Object.assign({}, ctx ? ctx.meta : {}, {});
    if (manifest) {
      const mf = manifest.manifest || {};
      // valores do manifest preenchem a capa (o cliente digitado na tela inicial tem prioridade)
      ['cliente', 'mes', 'ano', 'area', 'responsavel', 'time', 'areaTecnica', 'subtitulo', 'ambientes'].forEach((k) => {
        if (mf[k] === undefined || mf[k] === '') return;
        if (k === 'cliente' && ctx && ctx.meta.cliente) return;
        meta[k] = String(mf[k]);
      });
      if (mf.mes) meta.mes = String(mf.mes).padStart(2, '0');
    }
    const opts = Object.assign({ kpi: true, charts: true, note: false, texts: true, applyManifest: true }, reviewDefaults()); // última importação / Importação padrão
    // Segurança: riscos das recomendações/alertas que entram no book
    const LV = BT.blocks.RISK_LEVELS || [];
    // começa no padrão do usuário (Configurações › Usuário › Importação padrão)
    const riskSel = new Set((BT.auth && BT.auth.importDefaults ? BT.auth.importDefaults().risks : LV.map((x) => x[0])));
    const scoreBlocks = () => items.filter((i) => i.kind === 'blocks' && i.include).flatMap((i) => i.blocks.filter((b) => b.type === 'score'));
    const riskTotals = () => { const t = {}; scoreBlocks().forEach((b) => Object.entries(BT.blocks.riskCounts(b.data)).forEach(([k, n]) => (t[k] = (t[k] || 0) + n))); return t; };

    const legacy = items.some((i) => i.legacy); // sessão do book original (não é ZIP)
    const introEl = hooks.intro ? hooks.intro() : null; // ex.: relatório da sessão do book original (fica igual a cada redesenho)
    const m = BT.ui.modal.open({ title, size: 'lg', body: h('div'), footer: [] });
    const body = m.body;
    const footer = m.el.querySelector('.modal-ft') || m.el.appendChild(h('div', { class: 'modal-ft' }));

    function destSelect(it) {
      const sel = h('select', { class: 'inp inp-sm', onchange: (e) => { it.dest = e.target.value; if (it.kind === 'data') { const t = findSec(T, it.dest)?.section.blocks.find((b) => b.type === 'table'); it.how = t ? 'replace' : 'new'; } draw(); } });
      T.groups.forEach((g) => sel.appendChild(h('optgroup', { label: g.icon + ' ' + g.title }, g.sections.map((s) => h('option', { value: s.id, selected: s.id === it.dest }, s.title)))));
      sel.appendChild(h('option', { value: '__new__', selected: it.dest === '__new__' }, '＋ Nova seção: ' + (it.newTitle || '…')));
      return sel;
    }

    /** Topologia que já está no book com itens ocultos: mostrar tudo (padrão) ou manter o que foi ocultado. */
    function topoHow(it) {
      if (!it.blocks.some((b) => b.type === 'topology')) return null;
      let old = null; T.groups.forEach((g) => g.sections.forEach((s) => s.blocks.forEach((b) => { if (b.type === 'topology' && b.data && b.data.origin === it.origin) old = old || b.data; })));
      const n = old ? BT.blocks.topo.offCount(old) : 0; if (!n) return null;
      if (it.how !== 'keep' && it.how !== 'replace') it.how = old.syncKeep ? 'keep' : 'replace';
      return h('select', { class: 'inp inp-sm', title: 'O que você acrescentou no desenho (equipamentos, áreas, ícones) continua nos dois casos', onchange: (e) => (it.how = e.target.value) },
        [['replace', 'Substituir e mostrar tudo'], ['keep', `Manter oculto o que ocultei (${n})`]].map(([k, l]) => h('option', { value: k, selected: k === it.how }, l)));
    }

    function draw() {
      body.innerHTML = '';
      // dados da capa
      if (ctx) {
        const f = (label, key, el) => h('div', { class: 'fd' }, [h('label', {}, label), el || h('input', { class: 'inp inp-sm', value: meta[key] || '', oninput: (e) => (meta[key] = e.target.value) })]);
        const mes = h('select', { class: 'inp inp-sm', onchange: (e) => (meta.mes = e.target.value) }, BT.session.MONTHS.map((n, i) => h('option', { value: String(i + 1).padStart(2, '0'), selected: Number(meta.mes) === i + 1 }, n)));
        body.appendChild(h('div', { class: 'wz-box', style: { marginBottom: '12px' } }, [
          h('h4', {}, ['Novo book', manifest ? h('span', { class: 'pill' }, legacy ? 'preenchido pelo arquivo' : 'preenchido pelo manifest.json') : null]),
          h('div', { class: 'fg fg4' }, [f('Cliente', 'cliente'), f('Mês', 'mes', mes), f('Ano', 'ano'), f('Time', 'area')])
        ]));
      } else {
        body.appendChild(h('div', { class: 'wz-box', style: { marginBottom: '12px', display: 'flex', gap: '14px', alignItems: 'center', flexWrap: 'wrap' } }, [
          h('span', {}, ['Aplicando em ', h('b', {}, BT.session.label(Object.assign({}, T.meta)))]),
          manifest ? BT.ui.opt.toggle(opts.applyManifest, legacy ? 'Atualizar responsável, time e governança com o arquivo' : 'Atualizar dados da capa com o manifest.json', (on) => (opts.applyManifest = on)) : null
        ]));
      }

      if (introEl) body.appendChild(introEl);
      if (hooks.stats && hooks.stats.length) body.appendChild(statsBox(hooks.stats));
      if (hooks.warnings && hooks.warnings.length) body.appendChild(h('div', { class: 'wz-warn', role: 'status' }, [h('b', {}, `⚠ ${hooks.warnings.length === 1 ? 'Um item não veio' : hooks.warnings.length + ' itens não vieram'} — o resto pode ser aplicado normalmente:`), h('ul', {}, hooks.warnings.map((w) => h('li', {}, w)))]));
      // com pesquisa: "Selecionar tudo" e "Nenhum" valem só para os itens encontrados
      const shown = (i) => !query || matches(i);
      const usable = items.filter((i) => i.kind !== 'error' && !(i.kind === 'data' && !i.items.length) && shown(i));
      const allOn = usable.length && usable.every((i) => i.include);
      body.appendChild(h('div', { class: 'wz-toolbar', style: { marginBottom: '8px' } }, [
        h('button', { class: 'btn btn-sec btn-xs', onclick: () => { usable.forEach((i) => (i.include = true)); draw(); } }, query ? '☑ Selecionar encontrados' : '☑ Selecionar tudo'),
        h('button', { class: 'btn btn-sec btn-xs', onclick: () => { items.filter(shown).forEach((i) => (i.include = false)); draw(); } }, query ? '☐ Desmarcar encontrados' : '☐ Nenhum'),
        items.length > 6 ? searchEl : null, items.length > 6 ? foundEl : null
      ]));
      const t = h('table', { class: 'wz-table zip-table' });
      t.appendChild(h('tr', {}, [h('th', {}, h('input', { type: 'checkbox', checked: allOn, title: 'Selecionar tudo / nenhum', onchange: (e) => { usable.forEach((i) => (i.include = e.target.checked)); draw(); } })),
        ...['Arquivo', 'Tipo', 'Provedor', 'Destino', 'Como', 'Itens'].map((x) => h('th', {}, x))]));
      items.forEach((it) => {
        const tr = h('tr', { class: it.include ? '' : 'off', hidden: !shown(it) });
        rowOf.set(it, tr);
        const chk = h('input', { type: 'checkbox', checked: it.include, disabled: it.kind === 'error', onchange: (e) => { it.include = e.target.checked; tr.classList.toggle('off', !it.include); updCount(); } });
        const icon = { data: '▦', image: '🖼️', text: '📝', logo: '🏷️', manifest: '📘', error: '⚠️', blocks: '🧩', clear: '🧹' }[it.kind];
        const fileCell = h('td', { title: it.path }, [h('div', { class: 'zf-name' }, `${icon} ${it.path}`), it.note ? h('small', { class: 'muted' }, it.note) : null]);
        let type = '', prov = '', dest = '', how = '', count = '';
        if (it.kind === 'data') {
          type = h('select', { class: 'inp inp-sm', onchange: (e) => { it.mapper = e.target.value; remap(it); draw(); } },
            Object.values(BT.importer.mappers).filter((x) => x && x.key).sort((a, b) => a.order - b.order).map((x) => h('option', { value: x.key, selected: x.key === it.mapper }, x.label)));
          prov = BT.data.providers[it.provider]?.tool ? BT.data.providers[it.provider].label
            : h('select', { class: 'inp inp-sm', onchange: (e) => { it.provider = e.target.value; remap(it); draw(); } }, BT.data.providerList.map((k) => h('option', { value: k, selected: k === it.provider }, BT.data.providers[k].label)));
          dest = destSelect(it);
          const hasTable = !!findSec(T, it.dest)?.section.blocks.find((b) => b.type === 'table');
          how = h('select', { class: 'inp inp-sm', onchange: (e) => (it.how = e.target.value) }, [['replace', 'Substituir'], ['append', 'Acrescentar'], ['new', 'Nova planilha']]
            .filter(([k]) => hasTable || k === 'new').map(([k, l]) => h('option', { value: k, selected: k === it.how }, l)));
          count = h('button', { class: 'btn btn-ghost btn-xs', title: 'Escolher linhas e colunas', onclick: () => picker(it, draw) }, `${it.selected.size}/${it.items.length} ✎`);
        } else if (it.kind === 'image' || it.kind === 'text') {
          type = it.kind === 'image' ? 'Imagem' : 'Texto'; dest = destSelect(it); how = it.kind === 'image' ? 'Adicionar' : 'Substituir texto';
        } else if (it.kind === 'blocks') {
          type = it.blocks.map((b) => BT.blocks.get(b.type)?.label || b.type).filter((v, i, a) => a.indexOf(v) === i).join(' + ');
          prov = BT.data.providers[it.provider]?.label || ''; dest = destSelect(it); how = topoHow(it) || 'Atualizar'; count = `${it.blocks.length} bloco(s)`;
        } else if (it.kind === 'clear') { type = 'Planilha'; prov = BT.data.providers[it.provider]?.label || ''; dest = it.destTitle; how = 'Esvaziar'; count = '0'; }
        else if (it.kind === 'logo') { type = 'Logo do cliente'; dest = 'Capa'; }
        else if (it.kind === 'manifest') { type = 'Dados da capa'; dest = 'Capa'; }
        else type = 'Erro';
        [h('td', {}, chk), fileCell, h('td', {}, type), h('td', {}, prov), h('td', {}, dest), h('td', {}, how), h('td', {}, count)].forEach((c) => tr.appendChild(c));
        t.appendChild(tr);
      });
      body.appendChild(h('div', { class: 'wz-table-wrap', style: { maxHeight: '52vh' } }, t));
      filter();
      body.appendChild(h('div', { class: 'wz-toolbar', style: { marginTop: '12px' } }, [
        BT.ui.opt.toggle(opts.kpi, 'Gerar indicadores (KPIs) para dados de cloud', (on) => (opts.kpi = on)),
        BT.ui.opt.toggle(opts.charts, 'Gráficos de distribuição', (on) => (opts.charts = on)),
        BT.ui.opt.toggle(opts.note, 'Nota com a origem dos dados', (on) => (opts.note = on)),
        textsEl,
        countEl
      ]));
      // riscos de segurança (só quando há recomendações/alertas com risco no que vai ser importado)
      const tot = riskTotals();
      if (Object.keys(tot).length) {
        const sum = h('span', { class: 'wz-hint', style: { margin: 0 } });
        const upd = () => {
          const all = Object.values(tot).reduce((a, b) => a + b, 0);
          const keep = Object.entries(tot).filter(([k]) => riskSel.has(k)).reduce((a, [, n]) => a + n, 0);
          sum.textContent = `Entram ${keep} de ${all} recomendações/alertas. O padrão fica em Configurações › Usuário › Importação padrão.`;
        };
        body.appendChild(h('div', { class: 'wz-risks' }, [
          h('span', { class: 'lbl' }, '🛡️ Segurança — riscos a importar'),
          h('div', { class: 'cprow' }, LV.filter(([k]) => tot[k]).map(([k, l]) => BT.ui.opt.check(riskSel.has(k), `${l} (${tot[k]})`, (on) => { on ? riskSel.add(k) : riskSel.delete(k); upd(); }))),
          sum
        ]));
        upd();
      }
      updCount();
    }
    const countEl = h('span', { class: 'wz-count' });
    // pesquisa: filtra a lista pelo nome, provedor, tipo e destino (sem redesenhar: o campo não perde o foco)
    let query = ''; const rowOf = new Map();
    const fold = (x) => String(x || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const matches = (it) => { const hay = fold([it.path, it.destTitle, it.newTitle, it.provider && BT.data.providers[it.provider] ? BT.data.providers[it.provider].label : '', (it.blocks || []).map((b) => b.type).join(' ')].join(' ')); return fold(query).split(/\s+/).filter(Boolean).every((w) => hay.includes(w)); };
    const foundEl = h('span', { class: 'wz-hint', style: { margin: 0 }, 'aria-live': 'polite' });
    const searchEl = h('input', { class: 'inp inp-sm wz-search', type: 'search', placeholder: '🔎 Pesquisar itens (ex.: firewall, zabbix, vpn)', 'aria-label': 'Pesquisar itens', oninput: (e) => {
      const had = !!query; query = e.target.value.trim();
      if (had !== !!query) { const pos = e.target.selectionStart; draw(); searchEl.focus(); try { searchEl.setSelectionRange(pos, pos); } catch (x) { /* nada */ } return; } // muda o texto dos botões
      filter();
    } });
    function filter() {
      let n = 0; rowOf.forEach((tr, it) => { const on = !query || matches(it); tr.hidden = !on; if (on) n++; });
      foundEl.textContent = query ? `${n} de ${items.length} encontrado(s)` : '';
    }
    const textsEl = h('label', { class: 'switch' });
    const applyBtn = h('button', { class: 'btn btn-primary btn-sm', onclick: () => apply() }, 'Aplicar');
    const unit = legacy ? 'item(ns)' : 'arquivo(s)';
    // textos breves: só onde não há nada escrito (na seção e no menu); se já houver texto em tudo, a opção fica desativada
    function updTexts() {
      const st = BT.importer.autoText ? BT.importer.autoText.status(T, items.filter((i) => i.include && ['data', 'blocks'].includes(i.kind))) : { total: 0, free: 0 };
      const off = st.total > 0 && !st.free;
      textsEl.innerHTML = '';
      textsEl.title = off ? 'As seções que vão receber dados (ou o menu delas) já têm texto escrito. Nada é adicionado.' : 'Texto curto com os números da seção. Só entra onde não há nada escrito na seção e no menu.';
      textsEl.append(h('input', { type: 'checkbox', checked: opts.texts && !off, disabled: off, onchange: (e) => (opts.texts = e.target.checked) }),
        'Textos breves das seções' + (off ? ' — desativado: já há texto escrito' : st.total > st.free ? ` (${st.free} de ${st.total}; as outras já têm texto)` : ''));
      textsEl.style.opacity = off ? '.6' : '';
    }
    function updCount() { updTexts(); const n = items.filter((i) => i.include).length; countEl.textContent = `${n} de ${items.length} ${unit} selecionado(s)`; applyBtn.textContent = ctx ? `✓ Criar book com ${n} ${unit}` : `✓ Aplicar ${n} ${unit}`; applyBtn.disabled = !n && !ctx; }
    footer.append(h('button', { class: 'btn btn-ghost btn-sm', onclick: () => m.close() }, 'Cancelar'), h('span', { class: 'spacer' }), applyBtn);
    draw();

    // ── Aplicar ─────────────────────────────────────────────
    async function apply() {
      // book novo: cliente/mês/ano podem ter mudado na tela (ou vieram do arquivo) — não sobrescreve outro book sem perguntar
      if (ctx) {
        const k = Object.assign({}, T.meta, meta);
        if (!String(k.cliente || '').trim() || !String(k.area || '').trim()) return BT.ui.toast('Informe cliente e time.', { type: 'err' });
        try { if (await BT.api.getBook(k) && !(await BT.ui.modal.confirm(`Já existe o book ${BT.session.label(k)}. Substituir pelo conteúdo importado?`, { danger: true, okText: 'Substituir' }))) return; } catch (e) {}
      }
      applyBtn.disabled = true; applyBtn.textContent = 'Aplicando…';
      let touched;
      try { touched = await applyItems(T, items, { opts, risks: [...riskSel], manifest, meta, ctx }); }
      catch (err) {
        console.error(err);
        applyBtn.disabled = false; updCount();
        return BT.ui.toast('Falha ao aplicar: ' + err.message, { type: 'err', ms: 8000 });
      }

      m.close();
      const firstSec = [...touched][0];
      if (ctx) {
        T.ui = { route: firstSec || 'cover' };
        const { id, state } = await BT.session.create(T.meta, T, ctx.template);
        BT.editor.nav.openLoaded(id, state);
      } else {
        BT.store.commit(null, 'zip-import');
        if (firstSec) BT.editor.router.go(firstSec);
      }
      if (hooks.onApplied) { try { hooks.onApplied({ risks: [...riskSel] }); } catch (e) { console.warn(e); } }
      // a próxima importação já vem com as mesmas escolhas (os riscos só contam se havia algum para escolher)
      if (BT.auth && BT.auth.rememberImport) BT.auth.rememberImport({ review: { kpi: opts.kpi, charts: opts.charts, note: opts.note, texts: opts.texts }, risks: Object.keys(riskTotals()).length ? [...riskSel] : null });
      BT.ui.toast(`✓ ${items.some((i) => i.api) ? 'Dados da cloud aplicados' : legacy ? 'Sessão do book original aplicada' : 'ZIP aplicado'}: ${items.filter((i) => i.include).length} item(ns) em ${touched.size} seção(ões)`, { type: 'ok', ms: 6000 });
    }
  }

  /** Como os dados entram no book: padrão do usuário (Configurações › Usuário › Importação padrão), atualizado a cada importação. */
  function reviewDefaults() {
    const r = (BT.auth && BT.auth.importDefaults && BT.auth.importDefaults().review) || {};
    const out = {}; ['kpi', 'charts', 'note', 'texts'].forEach((k) => { if (typeof r[k] === 'boolean') out[k] = r[k]; });
    return out;
  }

  /** Texto do ZIP substitui o primeiro bloco de texto da seção (ou cria um). */
  function fillText(sec, html, first = false) {
    const blk = sec.blocks.find((b) => b.type === 'text');
    if (blk) blk.data.html = html;
    else sec.blocks[first ? 'unshift' : 'push']({ id: BT.uid('blk'), type: 'text', include: true, data: { title: '', html } });
  }

  function mdToHtml(md) {
    const inline = (s) => BT.esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\*(.+?)\*/g, '<i>$1</i>');
    return md.replace(/\r/g, '').split(/\n{2,}/).map((blk) => {
      const lines = blk.split('\n');
      if (lines.every((l) => /^\s*[-*]\s+/.test(l))) return '<ul>' + lines.map((l) => '<li>' + inline(l.replace(/^\s*[-*]\s+/, '')) + '</li>').join('') + '</ul>';
      if (lines.every((l) => /^\s*\d+[.)]\s+/.test(l))) return '<ol>' + lines.map((l) => '<li>' + inline(l.replace(/^\s*\d+[.)]\s+/, '')) + '</li>').join('') + '</ol>';
      if (/^#{1,6}\s/.test(lines[0])) return '<h3>' + inline(lines[0].replace(/^#+\s*/, '')) + '</h3>' + (lines.length > 1 ? '<p>' + lines.slice(1).map(inline).join('<br>') + '</p>' : '');
      return '<p>' + lines.map(inline).join('<br>') + '</p>';
    }).join('');
  }

  /** Escolher linhas/colunas de um arquivo do ZIP. */
  function picker(it, done) {
    let q = '';
    const box = h('div', { class: 'wz-table-wrap', style: { maxHeight: '50vh' } });
    const colsRow = h('div', { class: 'cprow', style: { marginBottom: '10px' } }, it.columns.map((c) => BT.ui.opt.check(c.on, c.name, (on) => { c.on = on; drawT(); })));
    const cnt = h('span', { class: 'wz-count' });
    const vis = () => it.items.map((_, i) => i).filter((i) => !q || it.columns.some((c) => c.on && String(it.items[i][c.key] ?? '').toLowerCase().includes(q)));
    function drawT() {
      const cols = it.columns.filter((c) => c.on);
      const t = h('table', { class: 'wz-table' });
      t.appendChild(h('tr', {}, [h('th', {}, ''), ...cols.map((c) => h('th', {}, c.name))]));
      vis().slice(0, 500).forEach((i) => {
        const on = it.selected.has(i);
        const tr = h('tr', { class: on ? '' : 'off' }, [h('td', {}, h('input', { type: 'checkbox', checked: on, onchange: (e) => { e.target.checked ? it.selected.add(i) : it.selected.delete(i); tr.classList.toggle('off', !e.target.checked); upd(); } })),
          ...cols.map((c) => h('td', {}, String(it.items[i][c.key] ?? '')))]);
        t.appendChild(tr);
      });
      box.innerHTML = ''; box.appendChild(t); upd();
    }
    const upd = () => (cnt.textContent = `${it.selected.size} de ${it.items.length} selecionado(s)`);
    const pm = BT.ui.modal.open({
      title: `Itens de ${it.path}`, size: 'lg',
      body: [colsRow, h('div', { class: 'wz-toolbar', style: { marginBottom: '8px' } }, [
        h('input', { class: 'inp inp-sm', style: { maxWidth: '240px' }, placeholder: '🔍 Filtrar…', oninput: U.debounce((e) => { q = e.target.value.toLowerCase(); drawT(); }, 150) }),
        h('button', { class: 'btn btn-sec btn-xs', onclick: () => { it.items.forEach((_, i) => it.selected.add(i)); drawT(); } }, '☑ Selecionar tudo'),
        h('button', { class: 'btn btn-sec btn-xs', onclick: () => { it.selected.clear(); drawT(); } }, '☐ Nenhum'),
        h('button', { class: 'btn btn-ghost btn-xs', onclick: () => { vis().forEach((i) => it.selected.add(i)); drawT(); } }, '☑ Marcar visíveis'),
        h('button', { class: 'btn btn-ghost btn-xs', onclick: () => { vis().forEach((i) => it.selected.delete(i)); drawT(); } }, '☐ Desmarcar visíveis'),
        cnt]), box],
      onClose: done,
      footer: [h('button', { class: 'btn btn-primary btn-sm', onclick: () => pm.close() }, 'Concluir')]
    });
    drawT();
  }

  // ── Selecionar arquivo / modelo ───────────────────────────
  function pick(ctx) {
    const input = document.getElementById('file-zip');
    input.onchange = (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) open(f, ctx); };
    input.click();
  }

  function downloadTemplate() {
    const T = BT.data.defaultTemplate();
    const files = [];
    const csv = (cols) => '﻿' + cols.map((c) => '"' + (c.name || c) + '"').join(';') + '\r\n';
    const slug = U.slug;
    files.push({ path: 'manifest.json', content: JSON.stringify({ cliente: 'Nome do Cliente', mes: '11', ano: String(new Date().getFullYear()), area: 'InfraCloud', areaTecnica: 'MSP', responsavel: 'Nome — Cargo', subtitulo: 'Relatório Mensal de Infraestrutura e Operações', governanca: Object.fromEntries(BT.data.blockDefaults.GOV.map(([k, , v]) => [k, v])), textos: { 'Objetivo': 'Texto do objetivo deste book.', 'OCI/Segurança': 'Resumo da postura de segurança no OCI.' } }, null, 2) });
    T.groups.forEach((g) => {
      const folder = g.provider || slug(g.title);
      g.sections.forEach((s) => {
        const t = s.blocks.find((b) => b.type === 'table');
        if (t && !(g.provider && /servidores|storage|networking/i.test(s.title))) files.push({ path: `${folder}/${slug(s.title)}.csv`, content: csv(t.data.columns) });
        if (s.blocks.some((b) => b.type === 'image')) files.push({ path: `${folder}/${slug(s.title)}/COLOQUE-IMAGENS-AQUI.txt`, content: `Imagens (PNG/JPG) colocadas nesta pasta vão para a seção "${s.title}" do menu "${g.title}".` });
      });
      if (g.provider && g.provider !== 'vmware' && g.provider !== 'm365' && g.provider !== 'gws') {
        const st = BT.blocks.scoreTables(g.provider);
        files.push({ path: `${folder}/security-score.csv`, content: csv(['Conta', 'Pontuação', 'Fonte', 'Detalhe']) },
          { path: `${folder}/security-recomendacoes.csv`, content: csv(st.recs.columns) }, { path: `${folder}/security-alertas.csv`, content: csv(st.alerts.columns) });
      }
      if (g.provider === 'gws') files.push({ path: `${folder}/LEIA-ME.txt`, content: 'O Google Workspace vem pela sincronização (🔑 Conexões › Google Workspace). Planilhas CSV colocadas nas pastas das seções entram como tabelas.' });
      else if (g.provider === 'm365') files.push({ path: `${folder}/COLOQUE-EXPORTS-AQUI.txt`, content: 'Coloque aqui a planilha .xlsx do assessment do Microsoft 365 (abas Summary, Licenses, Mailboxes, SharePoint, OneDrive, MFA, SecureScore…). Ela é reconhecida pelas abas.' });
      else if (g.provider) files.push({ path: `${folder}/COLOQUE-EXPORTS-AQUI.txt`, content: `Coloque aqui os exports de ${(BT.data.providers[g.provider] || { display: g.title }).display} com estes nomes:\n  servidores.csv/.xlsx  → inventário de VMs/instâncias\n  storage.csv           → buckets, volumes, discos\n  redes.csv             → ${g.provider === 'oci' ? 'VCNs' : g.provider === 'azure' ? 'VNets' : 'VPCs/redes'}\n  baseline.csv          → todos os recursos (contagem por tipo)\n  backup.csv, seguranca.csv → planilhas no formato das colunas do book\n  geral.csv             → Geral › Tenant (colunas no formato desta cloud)\n  security-score.csv    → Cloud Security Score (Conta; Pontuação 0–100; Fonte; Detalhe)\n  security-recomendacoes.csv, security-alertas.csv → recomendações e alertas do Security Score\nO conteúdo é detectado automaticamente; os nomes só indicam o destino.` });
    });
    files.push({ path: 'book/objetivo.txt', content: 'Apresentar a visão técnica e operacional do ambiente do cliente, consolidando inventário, topologia, segurança, incidentes e recomendações técnicas.' });
    files.push({ path: 'LEIA-ME.txt', content: [
      'MODELO DE ZIP — Book Técnico', '',
      'Preencha as pastas e envie o .zip em "Importar ZIP". Tudo é opcional: só o que estiver no ZIP é aplicado.', '',
      '• manifest.json — cliente, mês, ano, time (area), área técnica (areaTecnica), responsável, governança e textos por seção.',
      '• logo.png (na raiz) — logo do cliente na capa.',
      '• <provedor>/… — pastas oci, aws, azure, gcp, vmware. O nome do arquivo indica a seção (servidores, storage, redes, baseline, backup, seguranca).',
      '• Exports nativos das clouds funcionam: as colunas são reconhecidas automaticamente (RVTools inclusive).',
      '• Planilhas .csv deste modelo trazem só o cabeçalho; preencha mantendo as colunas.',
      '• Imagens: coloque na pasta da seção (ex.: oci/networking/topologia.png).',
      '• Textos: arquivos .txt ou .md com o nome da seção (ex.: book/objetivo.txt).',
      '', 'Antes de aplicar, uma tela de revisão mostra o destino de cada arquivo e permite escolher os itens.'
    ].join('\r\n') });
    U.download(BT.core.zip.write(files), 'modelo-book-tecnico.zip', 'application/zip');
  }

  BT.importer.zip = { open, review, pick, downloadTemplate, prepare, applyItems, noNewSections, _analyze: analyze, _matchSection: matchSection };
})(window.BT);
