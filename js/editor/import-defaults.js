/* ═══ ⚙️ Usuário › 📥 Importação padrão ═══
 * O que já vem marcado ao sincronizar com a cloud / Zabbix e na revisão da importação (sync e ZIP), em todos os books.
 * Com login: fica no usuário (vale em qualquer computador). Sem login: neste navegador. Lógica: BT.auth.importDefaults().
 */
(function (BT) {
  const h = BT.h;

  function render() {
    const box = document.getElementById('set-import'); if (!box) return; box.innerHTML = '';
    const d = BT.auth.importDefaults();
    const O = BT.ui.opt;
    const own = !!BT.auth.myImportDefaults(); // o usuário tem padrões próprios? (senão segue o da equipe)
    const sev = new Set(d.zabbixSeverities.map(Number));
    const risks = new Set(d.risks);
    const vsev = new Set(d.vulnSeverities || ['Crítica', 'Alta']);
    // severidade por controle deslizante (nível mínimo: entram ele e os mais graves), igual ao Sincronizar
    const slider = (levels, set, label) => BT.ui.levelSlider({ levels, label, selected: [...set], onChange: (vals) => { set.clear(); vals.forEach((v) => set.add(v)); } });
    const allHostsSw = O.toggle(d.zabbixAllHosts !== false, 'Incluir servidores sem nenhum alerta no período (Monitoramento)');
    const allHosts = allHostsSw.input;
    let newOnly = !!d.newOnly;
    let backupMode = d.backupMode || 'policies';
    let managed = d.managed === 'list' ? 'list' : 'split';
    const OX = (BT.importer && BT.importer.ociExport) || { OPTIONS: [], FACTORY_PARTS: [] };
    const ociParts = new Set(Array.isArray(d.ociExportParts) ? d.ociExportParts : OX.FACTORY_PARTS);
    const ociOthersSw = O.toggle(!!d.ociExportOthers, 'Outros CSVs do export (identidade, limites, rotas, security lists…)');
    const ociOthers = ociOthersSw.input;
    let zipNew = d.zipNewSections !== false;
    const extra = { emptyNotice: d.emptyNotice !== false, firewallRules: d.firewallRules !== false, glpiSlaHours: Number(d.glpiSlaHours) || 0 };
    const rv = Object.assign({ kpi: true, charts: true, note: false, texts: true }, d.review || {});
    const rvSw = (k, label, help) => Object.assign(O.toggle(!!rv[k], label, (on) => (rv[k] = on)), { title: help || '' });
    const msg = h('div');
    // botão da grade com título e explicação embaixo (peça padrão .cp)
    const titled = (title, help) => h('span', {}, [h('b', {}, title), help ? h('small', {}, help) : null]);
    const save = async () => {
      msg.innerHTML = '';
      if (!sev.size) return msg.appendChild(h('div', { class: 'db-result err' }, 'Escolha ao menos uma severidade do Zabbix.'));
      try {
        await BT.auth.saveImportDefaults(Object.assign({}, BT.auth.myImportDefaults() || {}, { review: rv, zabbixSeverities: [...sev].map(Number), risks: [...risks], vulnSeverities: [...vsev], newOnly, zabbixAllHosts: allHosts.checked, backupMode, managed,
          ociExportParts: [...ociParts], ociExportOthers: ociOthers.checked, zipNewSections: zipNew }, extra));
        BT.ui.toast(BT.auth.user ? 'Padrões de importação salvos no seu usuário ✓' : 'Padrões de importação salvos neste navegador ✓', { type: 'ok' });
        render(); // mostra que agora são os seus
      } catch (e) { msg.appendChild(h('div', { class: 'db-result err' }, e.message)); }
    };
    box.append(
      h('div', { class: 'card set-card' }, [
        h('div', { class: 'subt', style: { marginTop: 0 } }, '📥 Importação padrão'),
        h('div', { class: 'set-help' }, ['O que já vem marcado ao sincronizar e ao revisar uma importação, em todos os books. Dá para mudar em cada importação. ',
          BT.auth.user ? 'Fica salvo no seu usuário (vale em qualquer computador).' : 'Sem login, fica salvo neste navegador.']),
        h('div', { class: 'db-pill ' + (own ? 'warn' : 'ok'), style: { margin: '8px 0' } }, own ? '✏️ Você está usando os seus padrões (não os da equipe). "↺ Redefinir" volta ao padrão da equipe.' : `👥 Seguindo o padrão da equipe (${BT.api.local ? 'Aplicativo' : 'Administrador'} › Padrões da equipe). Salvar aqui cria os seus.`),
        O.section('📡 Zabbix — severidades dos alertas', [slider(BT.data.levels.LEVELS.zabbix, sev, 'Severidade mínima'), allHostsSw]),
        O.section('🛡️ Segurança — riscos das recomendações e alertas (Cloud Guard, Security Hub, Defender)', slider(BT.data.levels.LEVELS.risks, risks, 'Risco mínimo')),
        O.section('🐞 Vulnerabilidades (CVEs)', slider(BT.data.levels.LEVELS.vulns, vsev, 'Severidade mínima')),
        O.group('☁️ Servidores, storage e redes', O.radios([[false, 'Todos os recursos'], [true, 'Só os criados no mês do book']], newOnly, (v) => (newOnly = v))),
        O.group('🗄️ Backup', O.radios([['policies', 'Só as políticas / agendamentos'], ['jobs', 'Só os backups feitos no mês'], ['both', 'Backups feitos e políticas']], backupMode, (v) => (backupMode = v)),
          [h('div', { class: 'set-help', style: { marginTop: '8px' } }, 'Os backups feitos são sempre só os do mês do book.')]),
        O.group('⚙️ Auto scaling e clusters (EKS, OKE, AKS, GKE)', O.radios([['split', 'Separar (resumo por grupo / cluster)'], ['list', 'Listar junto com as VMs']], managed, (v) => (managed = v))),
        O.group('🧱 Firewalls, backup e chamados', [
          O.check(extra.emptyNotice, 'Aviso "Nenhum chamado / alerta / execução no período" quando a fonte não traz dados', (on) => (extra.emptyNotice = on)),
          O.check(extra.firewallRules, 'Planilha de regras do firewall (FortiGate, pfSense) vem marcada', (on) => (extra.firewallRules = on))],
          [h('div', { class: 'fd', style: { maxWidth: '360px', marginTop: '10px' } }, [h('label', {}, '🎫 GLPI: prazo padrão (horas) para chamados sem SLA — 0 = só o SLA do GLPI'),
            h('input', { class: 'inp inp-sm', type: 'number', min: 0, max: 8760, step: 1, value: String(extra.glpiSlaHours), oninput: (e) => (extra.glpiSlaHours = Math.max(0, Math.round(Number(e.target.value) || 0))) })])])
      ]),
      // ── como os dados entram no book (revisão da sincronização e do ZIP) ──
      h('div', { class: 'card set-card' }, [
        h('div', { class: 'subt', style: { marginTop: 0 } }, '🧩 Como os dados entram no book'),
        h('div', { class: 'set-help' }, 'Opções da revisão, antes de aplicar (sincronização e ZIP). Cada importação guarda aqui o que você usou, para a próxima já vir igual. Mude aqui quando quiser.'),
        h('div', { class: 'imp-review' }, [
          rvSw('kpi', 'Gerar indicadores (KPIs) para dados de cloud'),
          rvSw('charts', 'Gráficos de distribuição'),
          rvSw('note', 'Nota com a origem dos dados (fonte)', 'Texto abaixo da planilha dizendo de onde vieram os dados e quando'),
          rvSw('texts', 'Textos breves das seções', 'Só onde ainda não há texto escrito')])
      ]),
      // ── só para arquivos ZIP (⬆ Importar › ZIP): separado das opções de sincronização ──
      h('div', { class: 'card set-card' }, [
        h('div', { class: 'subt', style: { marginTop: 0 } }, '🗜️ Importação de ZIP'),
        h('div', { class: 'set-help' }, 'Vale só para arquivos ZIP (planilhas, imagens e o export em CSV da OCI). A sincronização com a cloud não usa estas opções.'),
        O.group('📂 Arquivo que não tem seção correspondente no book', O.radios([
          [true, titled('➕ Criar seção nova', 'O arquivo entra numa seção nova, com o nome dele (ex.: "Load Balancers"). Bom para books que ainda estão sendo montados.')],
          [false, titled('🚫 Não criar seção nova', 'O book fica com as seções que já tem. O arquivo vem desmarcado na revisão: marque e escolha a seção na hora, se quiser.')]], zipNew, (v) => (zipNew = v), 'imp-zipnew')),
        O.group('☁️ Export em CSV da OCI (baseline) — o que vem marcado', OX.OPTIONS.map(([v, l, dest]) => O.check(ociParts.has(v), titled(l, dest ? '→ ' + dest : ''), (on) => (on ? ociParts.add(v) : ociParts.delete(v)))), [ociOthersSw]),
        h('div', { class: 'set-help', style: { marginTop: '8px' } }, 'Os desmarcados continuam na revisão da importação, desmarcados: dá para marcar na hora.')
      ]),
      BT.ui.opt.saveBar(save, { msg, extra: [
        // redefinir: apaga os seus padrões e volta a usar o padrão da equipe (definido pelo administrador)
        h('button', { class: 'btn btn-ghost btn-sm', disabled: !own, title: own ? 'Apaga os seus padrões e usa o padrão da equipe' : 'Você já está usando o padrão da equipe', onclick: async () => {
          if (!(await BT.ui.modal.confirm('Apagar os seus padrões de importação e voltar a usar o padrão da equipe?', { okText: 'Redefinir', title: '↺ Redefinir' }))) return;
          try { await BT.auth.resetImportDefaults(); BT.ui.toast('Redefinido: usando o padrão da equipe ✓', { type: 'ok' }); render(); } catch (e) { BT.ui.toast(e.message, { type: 'err' }); }
        } }, '↺ Redefinir'),
        null] }));
  }

  BT.editor = BT.editor || {};
  BT.editor.importDefaults = { render };
})(window.BT);
