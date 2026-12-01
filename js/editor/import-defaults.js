/* ═══ ⚙️ Usuário › 📥 Importação padrão ═══
 * O que já vem marcado ao sincronizar com a cloud / Zabbix e na revisão da importação (sync e ZIP), em todos os books.
 * Com login: fica no usuário (vale em qualquer computador). Sem login: neste navegador. Lógica: BT.auth.importDefaults().
 */
(function (BT) {
  const h = BT.h;
  const ZSEV = [[5, '🟥 Desastre'], [4, '🟧 Alta'], [3, '🟨 Média'], [2, '🟦 Atenção'], [1, 'ℹ️ Informação'], [0, '⬜ Não classificado']];

  function render() {
    const box = document.getElementById('set-import'); if (!box) return; box.innerHTML = '';
    const d = BT.auth.importDefaults();
    const own = !!BT.auth.myImportDefaults(); // o usuário tem padrões próprios? (senão segue o da equipe)
    const sev = new Set(d.zabbixSeverities.map(Number));
    const risks = new Set(d.risks);
    const chk = (set, v, label) => h('label', { class: 'cp' }, [h('input', { type: 'checkbox', checked: set.has(v), onchange: (e) => (e.target.checked ? set.add(v) : set.delete(v)) }), label]);
    const allHosts = h('input', { type: 'checkbox', checked: d.zabbixAllHosts !== false });
    let newOnly = !!d.newOnly;
    let backupMode = d.backupMode || 'policies';
    let managed = d.managed === 'list' ? 'list' : 'split';
    const OX = (BT.importer && BT.importer.ociExport) || { OPTIONS: [], FACTORY_PARTS: [] };
    const ociParts = new Set(Array.isArray(d.ociExportParts) ? d.ociExportParts : OX.FACTORY_PARTS);
    const ociOthers = h('input', { type: 'checkbox', checked: !!d.ociExportOthers });
    const msg = h('div');
    const save = async () => {
      msg.innerHTML = '';
      if (!sev.size) return msg.appendChild(h('div', { class: 'db-result err' }, 'Escolha ao menos uma severidade do Zabbix.'));
      try {
        await BT.auth.saveImportDefaults({ zabbixSeverities: [...sev], risks: [...risks], newOnly, zabbixAllHosts: allHosts.checked, backupMode, managed,
          ociExportParts: [...ociParts], ociExportOthers: ociOthers.checked });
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
        h('div', { class: 'lbl', style: { margin: '14px 0 8px' } }, '📡 Zabbix — severidades dos alertas'),
        h('div', { class: 'cprow' }, ZSEV.map(([v, l]) => chk(sev, v, l))),
        h('label', { class: 'switch', style: { marginTop: '10px' } }, [allHosts, 'Incluir servidores sem nenhum alerta no período (Monitoramento)']),
        h('div', { class: 'lbl', style: { margin: '18px 0 8px' } }, '🛡️ Segurança — riscos das recomendações e alertas (Cloud Guard, Security Hub, Defender)'),
        h('div', { class: 'cprow' }, (BT.blocks.RISK_LEVELS || []).map(([k, l]) => chk(risks, k, l))),
        h('div', { class: 'lbl', style: { margin: '18px 0 8px' } }, '☁️ Servidores, storage e redes'),
        h('div', { class: 'cprow', role: 'radiogroup' }, [[false, 'Todos os recursos'], [true, 'Só os criados no mês do book']].map(([v, l]) =>
          h('label', { class: 'cp' }, [h('input', { type: 'radio', name: 'imp-scope', checked: newOnly === v, onchange: () => (newOnly = v) }), l]))),
        h('div', { class: 'lbl', style: { margin: '18px 0 8px' } }, '🗄️ Backup'),
        h('div', { class: 'cprow', role: 'radiogroup' }, [['policies', 'Só as políticas / agendamentos'], ['jobs', 'Só os backups feitos no mês'], ['both', 'Backups feitos e políticas']].map(([v, l]) =>
          h('label', { class: 'cp' }, [h('input', { type: 'radio', name: 'imp-bk', checked: backupMode === v, onchange: () => (backupMode = v) }), l]))),
        h('div', { class: 'set-help', style: { marginTop: '8px' } }, 'Os backups feitos são sempre só os do mês do book.'),
        h('div', { class: 'lbl', style: { margin: '18px 0 8px' } }, '⚙️ Auto scaling e clusters (EKS, OKE, AKS, GKE)'),
        h('div', { class: 'cprow', role: 'radiogroup' }, [['split', 'Separar (resumo por grupo / cluster)'], ['list', 'Listar junto com as VMs']].map(([v, l]) =>
          h('label', { class: 'cp' }, [h('input', { type: 'radio', name: 'imp-mg', checked: managed === v, onchange: () => (managed = v) }), l]))),
        h('div', { class: 'lbl', style: { margin: '18px 0 8px' } }, '🗜️ ZIP do baseline da OCI (export em CSV) — o que vem marcado'),
        h('div', { class: 'cprow' }, OX.OPTIONS.map(([v, l]) => chk(ociParts, v, l))),
        h('label', { class: 'switch', style: { marginTop: '10px' } }, [ociOthers, 'Outros CSVs do export (identidade, limites, rotas, security lists…)']),
        h('div', { class: 'set-help', style: { marginTop: '8px' } }, 'Os desmarcados continuam na revisão da importação, desmarcados: dá para marcar na hora.')
      ]),
      h('div', { class: 'set-actions' }, [msg,
        // redefinir: apaga os seus padrões e volta a usar o padrão da equipe (definido pelo administrador)
        h('button', { class: 'btn btn-ghost btn-sm', disabled: !own, title: own ? 'Apaga os seus padrões e usa o padrão da equipe' : 'Você já está usando o padrão da equipe', onclick: async () => {
          if (!(await BT.ui.modal.confirm('Apagar os seus padrões de importação e voltar a usar o padrão da equipe?', { okText: 'Redefinir', title: '↺ Redefinir' }))) return;
          try { await BT.auth.resetImportDefaults(); BT.ui.toast('Redefinido: usando o padrão da equipe ✓', { type: 'ok' }); render(); } catch (e) { BT.ui.toast(e.message, { type: 'err' }); }
        } }, '↺ Redefinir'),
        h('button', { class: 'btn btn-primary btn-sm', onclick: save }, 'Salvar')]));
  }

  BT.editor = BT.editor || {};
  BT.editor.importDefaults = { render };
})(window.BT);
