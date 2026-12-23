/* ═══ ⚙️ Configurações globais ═══
 * - Template padrão e quais menus/seções de cada template aparecem nos novos books
 * - Menus extras para todos os books
 * - Comparativo mensal por padrão
 * - Armazenamento: SQLite ou MongoDB (com migração, teste e configuração da conexão do Mongo)
 * Dois menus: Usuário (Preferências, Opções de book, Indicadores e capa, Importação padrão — todos) e Administrador (Padrões, CSS do book, E-mail,
 *   Acesso = login + edição simultânea, Dados = abas Banco de dados · Backup · Lixeira, Logs). Painéis do admin: admin-book-css.js, access-settings.js, admin-backup.js, admin-trash.js, admin-logs.js
 * Marcação em html/settings.html; aqui só a lógica.
 */
(function (BT) {
  const h = BT.h;
  const $ = (id) => document.getElementById(id);
  let S = null;         // configurações em edição
  let tplCache = [];

  // ── Menus: Usuário (todos) e Administrador ─────────────
  const PANELS = [
    { group: 'Usuário', items: [['prefs', '🎨', 'Preferências'], ['book', '🧭', 'Opções de book'], ['bookdef', '📊', 'Indicadores e capa'], ['import', '📥', 'Importação padrão']] },
    { group: 'Administrador', admin: true, items: [['defaults', '📋', 'Padrões da equipe'], ['css', '🎨', 'CSS do book'], ['mail', '✉️', 'E-mail e automação'], ['access', '🔐', 'Acesso'], ['db', '💾', 'Dados'], ['logs', '📜', 'Logs e auditoria']] }
  ];
  // app local: sem login, MongoDB, edição simultânea, backup do servidor nem e-mail/book automático
  const LOCAL_PANELS = [
    PANELS[0],
    { group: 'Aplicativo', admin: true, items: [['defaults', '📋', 'Padrões da equipe'], ['css', '🎨', 'CSS do book'], ['localdb', '💾', 'Banco de dados'], ['history', '🕘', 'Histórico de edições'], ['trash', '🗑️', 'Lixeira']] }
  ];
  const panels = () => (BT.api.local ? LOCAL_PANELS : PANELS);
  // painéis que ficam dentro de outro item do menu: "Dados" tem abas; "Edição simultânea" está em "Acesso" (no app local, cada um é item próprio)
  const PARENT = { backup: 'db', trash: 'db', lock: 'access' };
  const parentOf = (id) => (BT.api.local ? id : PARENT[id] || id);
  const DATA_TABS = [['db', '💾 Banco de dados'], ['backup', '🗄️ Backup'], ['trash', '🗑️ Lixeira']];
  const ADMIN_RENDER = { localdb: () => BT.editor.localApp.renderDb(), history: () => BT.editor.localApp.renderHistory(), defaults: () => { drawTeamDefaults(); $('set-save-defaults').onclick = () => save('Padrões da equipe salvos ✓ — valem para os próximos books e importações'); }, mail: () => BT.editor.automation.renderAdmin(), css: () => BT.editor.bookCss.render(), import: () => BT.editor.importDefaults.render(), bookdef: () => BT.editor.bookDefaults.render(), access: () => BT.editor.access.render(), backup: () => BT.editor.backup.render(), trash: () => BT.editor.trash.render(), logs: () => BT.editor.logs.render(), db: () => { drawStorage(); BT.editor.backup.renderDbDelete(); } };
  let panel = null;
  const isAdmin = () => BT.auth.isAdmin && BT.api.mode === 'server';

  function drawNav() {
    const nav = $('set-nav'); nav.innerHTML = '';
    panels().filter((g) => !g.admin || isAdmin()).forEach((g) => {
      nav.appendChild(h('div', { class: 'set-nav-g' }, g.group));
      const cur = parentOf(panel);
      g.items.forEach(([id, ic, label]) => nav.appendChild(h('button', { class: 'set-nav-i' + (id === cur ? ' on' : ''), 'aria-current': id === cur ? 'page' : null, 'data-p': id, onclick: () => show(id) }, [h('span', { class: 'ic', 'aria-hidden': 'true' }, ic), label])));
    });
  }
  function show(id) {
    if (BT.api.local) id = { db: 'localdb', logs: 'history' }[id] || id; // atalhos do site levam aos painéis do app local
    if (id === 'lock' && !BT.api.local) id = 'access';
    const ok = panels().some((g) => (!g.admin || isAdmin()) && g.items.some((x) => x[0] === parentOf(id)));
    panel = ok ? id : 'prefs';
    try { localStorage.setItem('bt-settings-panel', panel); } catch (e) { /* nada */ }
    document.querySelectorAll('#settings .set-panel').forEach((el) => { el.hidden = el.dataset.panel !== panel; });
    drawNav();
    const sub = $('set-subtabs'); sub.innerHTML = '';
    if (parentOf(panel) === 'db') sub.appendChild(BT.ui.opt.choice(DATA_TABS, panel, (v) => show(v), { tabs: true, label: 'Dados' }));
    const on = document.querySelector('#set-nav .set-nav-i.on');
    if (on && on.scrollIntoView) on.scrollIntoView({ block: 'nearest', inline: 'center' }); // menu horizontal no celular
    if (ADMIN_RENDER[panel]) ADMIN_RENDER[panel]();
    $('settings').scrollTop = 0;
  }

  function drawTheme() {
    const box = $('set-theme'); box.innerHTML = '';
    const cur = BT.ui.theme.choice();
    [['light', '☀️', 'Claro'], ['dark', '🌙', 'Escuro'], ['system', '🖥️', 'Igual ao sistema']].forEach(([v, ic, l]) => box.appendChild(h('button', {
      type: 'button', role: 'radio', 'aria-checked': String(v === cur), class: 'theme-card t-' + v + (v === cur ? ' on' : ''),
      onclick: () => { BT.ui.theme.set(v); drawTheme(); BT.ui.toast(`Tema: ${l}`, { type: 'ok', ms: 1500 }); }
    }, [h('span', { class: 'theme-prev', 'aria-hidden': 'true' }, [h('i'), h('i'), h('i')]), h('b', {}, [ic + ' ', l])])));
  }

  /** Preferências › Interface: densidade, texto, largura, animações, confirmação ao excluir e o que abrir ao entrar (js/ui/ui-prefs.js). */
  function drawUi() {
    const box = $('set-ui'); if (!box || !BT.ui.prefs) return; box.innerHTML = '';
    const P = BT.ui.prefs, O = BT.ui.opt;
    const note = (t) => h('div', { class: 'set-help set-ui-note' }, t);
    const pick = (k, opts, label, desc) => O.group(label, O.radios(opts, P.get(k), (v) => { P.set({ [k]: v }); BT.ui.toast('Preferência salva ✓', { type: 'ok', ms: 1200 }); }, 'set-ui-' + k), desc ? [note(desc)] : []);
    box.append(
      h('div', { class: 'subt', style: { marginTop: 0 } }, '🖥️ Interface'),
      h('div', { class: 'set-help' }, 'Só para você, valem na hora. ' + (BT.auth.user ? 'Ficam salvas no seu usuário (valem em qualquer computador).' : 'Sem login, ficam neste navegador.')),
      O.group('🖥️ Tamanho da tela', O.radios([['small', '💻 Tela menor (notebook)'], ['large', '🖥️ Tela grande (monitor)']], P.screenOf(P.get('screen')),
        (v) => { P.set({ screen: v }); drawUi(); BT.ui.toast('Preferência salva ✓', { type: 'ok', ms: 1200 }); }, 'set-ui-screen'), [
        note('Tela menor: tudo fica mais unido para caber mais coisa sem rolar — menos espaço entre os blocos e dentro deles, barras dos blocos mais baixas, título da seção menor, menu lateral mais estreito e linhas mais baixas no menu de seções, nas janelas e na lista de Conexões. Tela grande: a página em edição fica bem mais larga (até 1440 px em vez de 980 px, com tabelas e gráficos maiores), os blocos ganham mais respiro e o texto da página e das janelas fica cerca de 15% maior, para ler de mais longe. O book exportado (PDF, Word) não muda.'),
        note(P.get('screen') === 'auto' ? `Escolhido automaticamente pela largura do seu monitor (${(window.screen && window.screen.width) || '?'} px; tela grande a partir de 1680 px) até você trocar.` : 'Você escolheu; "↺ Voltar ao padrão" volta a escolher pela largura do monitor.')]),
      pick('startView', [['clients', '👥 Lista de clientes'], ['last', '📖 Último book editado']], '🚪 Ao entrar no Book Técnico, abrir',
        'O que aparece quando você abre o Book Técnico: a lista de clientes ou direto o último book em que você mexeu.'),
      O.group('⚙️ Comportamento', [
        O.check(P.get('skipDeleteConfirm'), 'Não avisar antes de excluir um bloco preenchido', (on) => P.set({ skipDeleteConfirm: on })),
        O.check(P.get('motion') === 'reduce', 'Reduzir animações e transições', (on) => P.set({ motion: on ? 'reduce' : 'normal' }))], [
        note('Excluir um bloco com conteúdo sempre pede confirmação; marque "Não avisar" para excluir direto (também dá para marcar na própria janela de confirmação). Em qualquer caso, o aviso de bloco excluído traz ↶ Desfazer.'),
        note('Reduzir animações: tira as transições e os efeitos de movimento (para quem se incomoda com movimento na tela ou em computadores mais lentos).')]),
      h('div', { class: 'set-foot' }, h('button', { type: 'button', class: 'btn btn-ghost btn-xs', onclick: () => { P.reset(); drawUi(); BT.ui.toast('Interface voltou ao padrão ✓', { type: 'ok' }); } }, '↺ Voltar ao padrão')));
  }

  async function open(which) {
    const root = $('settings');
    root.hidden = false; document.body.classList.add('start-open');
    root.querySelectorAll('[data-set-close]').forEach((b) => (b.onclick = close));
    root.onkeydown = (e) => { if (e.key === 'Escape' && !document.querySelector('.modal-wrap')) close(); };
    // aberta pelo ⚙️ o foco ficava no botão (fora da tela) e o Esc não fechava: leva o foco para dentro
    if (!root.hasAttribute('tabindex')) root.setAttribute('tabindex', '-1');
    if (!root.contains(document.activeElement)) root.focus({ preventScroll: true });
    chosen = null;
    S = await BT.api.getSettings();
    S.defaults = Object.assign({ template: 'infracloud', disabled: {}, extraGroups: [], comparativo: true }, S.defaults);
    tplCache = await BT.data.templates.all();
    const opts = (sel, val) => { sel.innerHTML = ''; tplCache.forEach((t) => sel.appendChild(h('option', { value: t.id, selected: t.id === val }, `${t.icon} ${t.name}`))); };
    opts($('set-template'), S.defaults.template);
    opts($('set-template-edit'), S.defaults.template);
    $('set-template').onchange = (e) => { S.defaults.template = e.target.value; $('set-template-edit').value = e.target.value; drawTree(); };
    $('set-template-edit').onchange = drawTree;
    $('set-compare').checked = !!S.defaults.comparativo;
    $('set-compare').onchange = (e) => (S.defaults.comparativo = e.target.checked);
    $('set-add-extra').onclick = () => { S.defaults.extraGroups.push({ title: 'Novo menu', icon: '📁', separator: true, sections: [{ title: 'Nova seção' }] }); drawExtras(); };
    $('set-save').onclick = () => save();
    drawTheme(); drawUi(); drawTree(); drawExtras();
    let last = 'prefs'; try { last = localStorage.getItem('bt-settings-panel') || last; } catch (e) { /* nada */ }
    show(which || last);
  }
  function close() { $('settings').hidden = true; if (!document.querySelector('#start:not([hidden])')) document.body.classList.remove('start-open'); }

  async function drawTree() {
    const id = $('set-template-edit').value;
    const st = await BT.data.templates.build(id, { applyDefaults: false });
    const off = new Set(S.defaults.disabled[id] || []);
    const tree = $('set-tree'); tree.innerHTML = '';
    const set = (key, on) => { on ? off.delete(key) : off.add(key); S.defaults.disabled[id] = [...off]; };
    st.groups.forEach((g) => {
      const secs = h('div', { class: 'set-s' }, g.sections.map((s) => h('label', { class: 'chk' }, [h('input', { type: 'checkbox', checked: !off.has(g.title + '/' + s.title), onchange: (e) => set(g.title + '/' + s.title, e.target.checked) }), `${s.icon} ${s.title}`])));
      tree.appendChild(h('div', { class: 'set-g' }, [h('label', { class: 'chk' }, [h('input', { type: 'checkbox', checked: !off.has(g.title), onchange: (e) => { set(g.title, e.target.checked); secs.style.opacity = e.target.checked ? 1 : 0.4; } }), `${g.icon} ${g.title}`]), secs]));
      if (off.has(g.title)) secs.style.opacity = 0.4;
    });
  }

  function drawExtras() {
    const box = $('set-extras'); box.innerHTML = '';
    if (!S.defaults.extraGroups.length) box.appendChild(h('div', { class: 'set-help' }, 'Nenhum menu extra.'));
    S.defaults.extraGroups.forEach((eg, i) => box.appendChild(h('div', { class: 'set-extra' }, [
      h('input', { class: 'inp inp-sm', value: eg.icon || '📁', maxlength: 4, style: { textAlign: 'center' }, oninput: (e) => (eg.icon = e.target.value) }),
      h('input', { class: 'inp inp-sm', value: eg.title, placeholder: 'Nome do menu', oninput: (e) => (eg.title = e.target.value) }),
      h('button', { class: 'mini-btn', title: 'Remover', onclick: () => { S.defaults.extraGroups.splice(i, 1); drawExtras(); } }, '✕'),
      h('textarea', { class: 'inp inp-sm', placeholder: 'Uma seção por linha', oninput: (e) => (eg.sections = e.target.value.split('\n').map((t) => t.trim()).filter(Boolean).map((t) => ({ title: t }))) }, (eg.sections || []).map((s) => s.title).join('\n'))
    ])));
  }

  // ── Armazenamento: SQLite ou MongoDB ────────────────────
  const DB = {
    sqlite: { icon: '🗄️', name: 'SQLite', desc: 'Arquivo local, sem instalar nada. Backup = copiar o arquivo.' },
    mongo: { icon: '🍃', name: 'MongoDB', desc: 'Servidor de banco — ideal para equipe e vários servidores.' }
  };
  let chosen = null;

  function statusLine(info) {
    const box = $('set-storage-now'); box.innerHTML = '';
    if (BT.api.mode !== 'server') {
      box.appendChild(h('div', { class: 'db-pill warn' }, '🧭 Sem servidor — os books ficam só neste navegador. Rode "npm run dev" ou o container para usar SQLite ou MongoDB.'));
      return;
    }
    const st = info.connected === false ? 'err' : 'ok';
    const counts = info.counts ? `${info.counts.books} book(s) · ${info.counts.templates} template(s) · ${info.counts.connections} cliente(s) com conexões` : '';
    box.appendChild(h('div', { class: 'db-pill ' + st }, [
      h('span', { class: 'dot' }), h('b', {}, info.label || '—'),
      h('span', {}, info.connected === false ? 'sem conexão' : 'conectado')
    ]));
    if (info.location) box.appendChild(h('div', { class: 'db-loc mono', title: info.location }, info.location));
    if (counts) box.appendChild(h('div', { class: 'db-counts' }, counts));
    if (info.error) box.appendChild(h('div', { class: 'db-result err' }, info.error));
    if (info.lockedByEnv) box.appendChild(h('div', { class: 'set-help' }, ['Banco fixado no servidor pela variável ', h('code', {}, `BOOK_STORAGE=${info.storage}`), '. Para trocar, altere essa variável (ex.: no docker-compose.yml).']));
  }

  function drawStorage() {
    const info = S.storageInfo || {};
    const server = BT.api.mode === 'server';
    const locked = !server || !!info.lockedByEnv;
    chosen = chosen && chosen !== info.storage ? chosen : info.storage;
    statusLine(info);

    const box = $('set-storage-opts'); box.innerHTML = '';
    (info.options || []).forEach(([v]) => {
      const d = DB[v] || { icon: '💾', name: v, desc: '' };
      const active = v === info.storage;
      box.appendChild(h('button', {
        type: 'button', role: 'radio', 'aria-checked': String(v === chosen), disabled: locked && !active,
        class: 'db-card' + (v === chosen ? ' on' : '') + (active ? ' active' : ''),
        onclick: () => { if (locked) return; chosen = v; drawStorage(); }
      }, [
        h('span', { class: 'db-ic' }, d.icon),
        h('span', { class: 'db-txt' }, [h('b', {}, d.name), h('small', {}, d.desc)]),
        active ? h('span', { class: 'db-badge' }, 'Em uso') : null
      ]));
    });

    // conexão do Mongo: aparece quando o Mongo está em uso ou selecionado
    const m = info.mongo || {};
    const fromEnv = m.fromEnv || {};
    const showMongo = server && (chosen === 'mongo' || info.storage === 'mongo');
    $('set-mongo').hidden = !showMongo;
    if (showMongo) {
      $('set-mongo-url').value = m.url || ''; $('set-mongo-db').value = m.db || '';
      $('set-mongo-url').disabled = !!fromEnv.url; $('set-mongo-db').disabled = !!fromEnv.db;
      $('set-mongo-url').title = fromEnv.url ? 'Definido pela variável MONGO_URL no servidor' : '';
      $('set-mongo-save').hidden = !!(fromEnv.url && fromEnv.db);
    }
    const cfg = () => ({ url: $('set-mongo-url').value.trim(), db: $('set-mongo-db').value.trim() });
    const result = (ok, msg) => { const r = $('set-mongo-result'); r.hidden = false; r.className = 'db-result ' + (ok ? 'ok' : 'err'); r.textContent = msg; };
    $('set-mongo-result').hidden = true;
    $('set-mongo-test').onclick = () => busy($('set-mongo-test'), async () => {
      try { const r = await BT.api.testMongo(cfg()); result(true, `✓ Conectado a ${r.url || 'MongoDB'}`); }
      catch (e) { result(false, e.message); }
    });
    $('set-mongo-save').onclick = () => busy($('set-mongo-save'), async () => {
      try { await BT.api.saveMongoConfig(cfg()); await refreshStorage(); result(true, '✓ Conexão salva'); }
      catch (e) { result(false, e.message); }
    });

    const canSwitch = server && !info.lockedByEnv && chosen !== info.storage;
    $('set-switch-box').hidden = !canSwitch;
    $('set-switch').textContent = `Trocar para ${(DB[chosen] || {}).name || chosen}`;
    $('set-switch').onclick = () => busy($('set-switch'), async () => {
      const to = chosen, mig = $('set-migrate').checked;
      if (!(await BT.ui.modal.confirm(`Trocar o armazenamento para ${DB[to].name}?${mig ? ' Os dados atuais serão copiados para lá.' : ' Os dados atuais NÃO serão copiados.'}`, { okText: 'Trocar' }))) return;
      try {
        if (to === 'mongo' && !$('set-mongo-save').hidden && cfg().url !== (m.url || '')) await BT.api.saveMongoConfig(cfg());
        await BT.store.saveNow();
        const r = await BT.api.switchStorage(to, mig);
        BT.ui.toast(`✓ Agora salvando em ${DB[to].name}${r.migrated ? ` — ${r.migrated.books} book(s), ${r.migrated.templates} template(s), ${r.migrated.connections} conexão(ões) copiados` : ''}`, { type: 'ok', ms: 7000 });
        chosen = null; await refreshStorage();
      } catch (e) { BT.ui.toast(e.message, { type: 'err', ms: 8000 }); }
    });
  }
  async function refreshStorage() {
    try { S.storageInfo = await BT.api.storageStatus(); BT.api.storage = S.storageInfo; } catch (e) { /* mantém o anterior */ }
    drawStorage();
  }
  const busy = (btn, fn) => BT.ui.opt.busy(btn, fn); // botão travado com ⏳ (peça padrão)

  // ── Padrões da equipe: o que já vem marcado nos books novos e nas importações (BT.data.defaults) ──
  function drawTeamDefaults() {
    const box = $('set-team-defaults'); if (!box || !S) return; box.innerHTML = ''; // S: configurações ainda carregando
    const D = BT.data.defaults;
    const cur = D.load(S.defaults); // de fábrica + o que a equipe já salvou
    const b = S.defaults.blockDefaults = JSON.parse(JSON.stringify(cur.blocks));
    const im = S.defaults.importDefaults = JSON.parse(JSON.stringify(cur.import));
    const O = BT.ui.opt;
    const chk = (obj, k, label) => O.check(!!obj[k], label, (on) => (obj[k] = on));
    const inList = (arr, v, label) => O.check(arr.includes(v), label, (on) => { const i = arr.indexOf(v); if (on && i < 0) arr.push(v); if (!on && i >= 0) arr.splice(i, 1); });
    // severidade por controle deslizante: grava a lista (nível escolhido e os mais graves) direto no padrão da equipe
    const slider = (levels, obj, k, label, def) => BT.ui.levelSlider({ levels, label, selected: obj[k] || def || [], onChange: (vals) => (obj[k] = vals) });
    const radio = (obj, k, name, opts) => O.radios(opts, obj[k], (v) => (obj[k] = v), name);
    const help = (t) => h('div', { class: 'set-help' }, t);
    const L = BT.data.levels.LEVELS;
    const ociOpts = (BT.importer && BT.importer.ociExport && BT.importer.ociExport.OPTIONS) || [];
    const parts = {
      books: [help('Vale para books criados do zero e para os painéis que entram depois. Um book copiado (⧉ próximo mês) mantém o que estava no original; só a governança, se estiver vazia, vem preenchida.'), ...BT.editor.bookDefaults.form(b, 'td')],
      import: [
      help('O que já vem marcado ao sincronizar e ao revisar uma importação.'),
      O.section('📡 Zabbix — severidades dos alertas', [slider(L.zabbix, im, 'zabbixSeverities', 'Severidade mínima'),
        h('div', { class: 'src-grid', style: { marginTop: '8px' } }, [chk(im, 'zabbixAllHosts', 'Incluir servidores sem nenhum alerta no período (Monitoramento)')])]),
      O.section('🛡️ Segurança — riscos das recomendações e alertas', slider(L.risks, im, 'risks', 'Risco mínimo')),
      O.section('🐞 Vulnerabilidades (CVEs)', slider(L.vulns, im, 'vulnSeverities', 'Severidade mínima', ['Crítica', 'Alta'])),
      O.group('🗄️ Backup', radio(im, 'backupMode', 'td-bk', [['policies', 'Só as políticas / agendamentos'], ['jobs', 'Só os backups feitos no mês'], ['both', 'Backups feitos e políticas']])),
      O.group('⚙️ Auto scaling e clusters (EKS, OKE, AKS, GKE)', radio(im, 'managed', 'td-mg', [['split', 'Separar (resumo por grupo / cluster)'], ['list', 'Listar junto com as VMs']])),
      O.group('🧱 Firewalls, backup e chamados', [chk(im, 'emptyNotice', 'Aviso "Nenhum chamado / alerta / execução no período" quando a fonte não traz dados'),
        chk(im, 'firewallRules', 'Planilha de regras do firewall (FortiGate, pfSense) vem marcada na revisão')],
        [h('div', { class: 'fd', style: { maxWidth: '360px', marginTop: '10px' } }, [h('label', {}, '🎫 GLPI: prazo padrão (horas) para chamados sem SLA — 0 = só o SLA do GLPI'),
          h('input', { class: 'inp inp-sm', type: 'number', min: 0, max: 8760, step: 1, value: String(im.glpiSlaHours || 0), oninput: (e) => (im.glpiSlaHours = Math.max(0, Math.round(Number(e.target.value) || 0))) })])]),
      h('div', { class: 'subt' }, '🗜️ Importação de ZIP da equipe'),
      help('Vale só para arquivos ZIP. A sincronização com a cloud não usa estas opções.'),
      O.group('📂 Arquivo que não tem seção correspondente no book', radio(im, 'zipNewSections', 'td-zipnew', [[true, '➕ Criar seção nova'], [false, '🚫 Não criar (vem desmarcado na revisão)']])),
      O.group('☁️ Export em CSV da OCI (baseline) — o que vem marcado', ociOpts.map(([v, l]) => inList(im.ociExportParts || (im.ociExportParts = []), v, l)),
        [h('div', { class: 'src-grid', style: { marginTop: '8px' } }, [chk(im, 'ociExportOthers', 'Outros CSVs do export (identidade, limites, rotas, security lists…)')])])
      ],
      clients: clientRules(S.defaults.clientDefaults = BT.bookHistory.cleanTeam(S.defaults.clientDefaults))
    };
    const TABS = [['books', '📊 Books novos'], ['import', '📥 Importação'], ['clients', '🕘 Histórico e revisão']];
    const body = h('div', { class: 'td-body' }, parts[teamTab]);
    const RESET = { books: () => (S.defaults.blockDefaults = {}), import: () => (S.defaults.importDefaults = {}), clients: () => (S.defaults.clientDefaults = {}) };
    box.append(O.choice(TABS, teamTab, (v) => { teamTab = v; body.replaceChildren(...parts[v]); }, { tabs: true, label: 'Padrões da equipe' }), body,
      h('div', { class: 'set-foot' }, h('button', { type: 'button', class: 'btn btn-ghost btn-xs', title: 'Só desta aba. Vale depois de salvar', onclick: () => { RESET[teamTab](); drawTeamDefaults(); } }, '↺ Voltar esta aba ao padrão de fábrica')));
  }
  let teamTab = 'books';

  /** Padrões da equipe › Histórico e revisão: valem para os clientes que não têm escolha própria (👤 Cliente). */
  function clientRules(c) {
    const O = BT.ui.opt, V = c.versionsCfg, R = c.reviewCfg;
    const help = (t) => h('div', { class: 'set-help' }, t);
    const sel = (o, k, opts) => h('select', { class: 'inp', onchange: (e) => (o[k] = typeof o[k] === 'number' ? Number(e.target.value) : e.target.value) }, opts.map(([v, l]) => h('option', { value: String(v), selected: v === o[k] }, l)));
    const num = (k, vals, f) => sel(V, k, [...new Set([...vals, V[k]])].sort((x, y) => x - y).map((v) => [v, f(v)]));
    const chk = (k, l) => O.check(R[k], l, (on) => (R[k] = on));
    const list = h('ul', { class: 'cw-list' }), add = h('input', { class: 'inp inp-sm', maxlength: 120, placeholder: 'ex.: Números conferidos com as planilhas', 'aria-label': 'Novo item de conferência' });
    const drawList = () => list.replaceChildren(...R.checklist.map((x) => h('li', {}, [h('span', {}, x), h('button', { type: 'button', class: 'mini-btn', title: 'Tirar da lista', 'aria-label': 'Tirar ' + x, onclick: () => { R.checklist = R.checklist.filter((y) => y !== x); drawList(); } }, '✕')])));
    const push = () => { const v = add.value.replace(/\s+/g, ' ').trim(); if (v && !R.checklist.includes(v) && R.checklist.length < 30) { R.checklist.push(v); add.value = ''; drawList(); } add.focus(); };
    add.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); push(); } });
    drawList();
    return [
      help('Vale para todos os clientes que ainda não têm escolha própria em 👤 Cliente › Histórico ou Revisão. O que foi definido no cliente continua valendo.'),
      O.section('🕘 Histórico de versões', [O.toggle(c.versions, 'Guardar o histórico de versões dos books', (on) => (c.versions = on)),
        h('div', { class: 'cw-fields', style: { marginTop: '8px' } }, [
          O.field('Cópia automática, no máximo a cada', num('every', [5, 10, 30, 60, 240], (v) => (v < 60 ? `${v} minutos` : `${v / 60} hora${v > 60 ? 's' : ''}`))),
          O.field('Cópias automáticas por book', num('auto', [10, 30, 60, 100, 200], (v) => `${v} mais recentes`)),
          O.field('Apagar as automáticas com mais de', num('days', [30, 90, 180, 365, 730], (v) => `${v} dias`)),
          O.field('Versões com nome por book', num('named', [10, 30, 60, 100, 200], (v) => `${v} mais recentes`))])]),
      O.section('💬 Revisão', [O.toggle(c.review, 'Usar a revisão nos books', (on) => (c.review = on)),
        h('div', { class: 'cw-fields', style: { marginTop: '8px' } }, [
          O.field('Quem aprova o book', sel(R, 'approve', [['any', 'Qualquer pessoa'], ['admin', 'Só administradores']])),
          O.field('Quem resolve um comentário', sel(R, 'resolve', [['any', 'Qualquer pessoa'], ['author', 'Quem comentou ou um administrador']])),
          O.field('Exportar um book ainda não aprovado', sel(R, 'exporting', [['warn', 'Só avisa se houver pendência'], ['confirm', 'Pede confirmação'], ['block', 'Não deixa exportar']]))])]),
      O.group('', [chk('strict', 'Aprovar só com tudo resolvido e conferido'), chk('reopen', 'Editou depois de aprovado: volta para Em revisão')]),
      O.section('📋 Lista de conferência', [help('Itens para marcar em cada book antes de aprovar.'), list, h('div', { class: 'set-row-add' }, [add, h('button', { type: 'button', class: 'btn btn-sec btn-sm', onclick: push }, 'Adicionar')])])
    ];
  }

  async function save(okMsg) {
    try {
      if (S.defaults.importDefaults && !(S.defaults.importDefaults.zabbixSeverities || []).length) throw new Error('Escolha ao menos uma severidade do Zabbix nos padrões da equipe.');
      const old = BT.bookHistory.cleanTeam((await BT.api.getSettings()).defaults.clientDefaults).versionsCfg, now = BT.bookHistory.cleanTeam(S.defaults.clientDefaults).versionsCfg;
      if (['auto', 'named', 'days'].some((k) => now[k] < old[k]) && !(await BT.ui.modal.confirm('Guardar menos versões apaga as que passarem do novo limite, nos clientes que seguem o padrão da equipe. Elas não voltam.', { okText: 'Guardar menos', danger: true }))) return;
      await BT.api.saveSettings({ defaults: S.defaults });
      BT.data.defaults.load(S.defaults); // vale já nesta tela
      if (BT.store.sessionId) BT.api.getClientOptions(String(BT.store.sessionId).split('/')[0]).then((o) => BT.emit('client:options', o)).catch(() => {}); // histórico e revisão do book aberto
      BT.ui.toast(okMsg || 'Opções de book salvas ✓ — valem para os próximos books', { type: 'ok' });
    } catch (e) { BT.ui.toast(e.message, { type: 'err' }); }
  }

  BT.editor.settings = { open, close, show, refreshStorage: () => refreshStorage() };
})(window.BT);
