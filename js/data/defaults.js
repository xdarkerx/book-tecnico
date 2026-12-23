/* ═══ Padrões da equipe (⚙️ Configurações › Opções de book) ═══
 * O que já vem marcado:
 *  - blocks: nos books criados do zero (template) e nos painéis que entram depois. O usuário pode ter os dele
 *    (⚙️ Usuário › Indicadores e capa). Um book copiado mantém o que estava no original,
 *    e books antigos sem a opção gravada continuam como eram.
 *  - import: na sincronização e na revisão da importação. Se o usuário salvar os padrões dele
 *    (⚙️ Usuário › Importação padrão), valem os dele.
 * Os valores abaixo são o padrão de fábrica; a equipe muda em Configurações e fica em settings.defaults.
 */
(function (BT) {
  const B = BT.data.blockDefaults;
  const FACTORY = {
    blocks: B.FACTORY, // js/data/block-defaults.js
    import: {
      zabbixSeverities: [5, 4],   // Desastre e Alta
      zabbixAllHosts: false,      // servidores sem alerta ficam de fora do Monitoramento
      risks: ['critica', 'alta'], // riscos das recomendações e alertas de segurança
      newOnly: false,
      backupMode: 'policies',     // só as políticas / agendamentos
      managed: 'split',           // VMs de auto scaling e nós de cluster: resumo à parte (não entram na lista de servidores)
      vulnSeverities: ['Crítica', 'Alta'],
      // ZIP do baseline da OCI (export em CSV): partes que entram marcadas; as outras vêm desmarcadas na revisão
      ociExportParts: ['network_vcn', 'all_resources', 'compute', 'block_volumes', 'object_storage_buckets', 'block_volumes_backups', 'security_cloud_guards'],
      ociExportOthers: false,     // demais CSVs do export (identidade, limites, rotas…)
      zipNewSections: true,       // ZIP: arquivo sem seção no book cria seção nova (false = vem desmarcado na revisão)
      emptyNotice: true,          // fonte sem dados no período (0 chamados/alertas/execuções): aviso "Nenhum … no período" no book
      firewallRules: true,        // FortiGate/pfSense: a planilha de regras vem marcada na revisão (pode ser longa)
      glpiSlaHours: 0,            // GLPI: prazo padrão (horas) para chamados sem SLA; 0 = só o SLA configurado no GLPI
      // revisão da importação (sync e ZIP): como os dados entram no book. Cada importação guarda o que foi usado.
      review: { kpi: true, charts: true, note: false, texts: true }
    }
  };
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const D = {
    FACTORY,
    team: clone(FACTORY), // carregado do servidor (settings.defaults.blockDefaults / importDefaults)
    /** Junta o padrão da equipe salvo no servidor com o de fábrica. */
    load(defaults = {}) {
      D.team = {
        blocks: B.merge(defaults.blockDefaults),
        import: Object.assign(clone(FACTORY.import), defaults.importDefaults || {})
      };
      return D.team;
    },
    /** Do usuário (⚙️ Usuário › Indicadores e capa), se ele salvou; senão, da equipe. */
    blocks: () => { const own = D.own(); return own ? B.merge(D.team.blocks, own) : D.team.blocks; },
    own: () => (BT.auth && BT.auth.myBookDefaults ? BT.auth.myBookDefaults() : null),
    import: () => D.team.import,
    /** Estilo e cor de um painel novo (type: tipo do bloco; o comparativo mensal é 'compare'). */
    lookFor(type) {
      const b = D.blocks(), o = b.panelOwn[type] || {}, accent = o.accent || b.panelAccent;
      return Object.assign({ look: o.look || b.panelLook }, accent ? { accent } : {});
    },
    /** Estilo de uma topologia nova. O da equipe pode mudar depois; o que o usuário prefere fica gravado no bloco. */
    topologyFor() {
      const team = D.team.blocks.topologyStyle, style = D.blocks().topologyStyle;
      return style === team ? { style } : { style, styleByUser: true };
    },
    /** Governança: completa só os campos vazios. */
    fillGov(meta) {
      const g = meta.governanca = meta.governanca || {}, def = D.blocks().cover.governanca;
      B.GOV.forEach(([k]) => { if (!String(g[k] || '').trim()) g[k] = def[k]; });
      return meta;
    },
    /** Book novo ou copiado sem nada na governança: já vem preenchida. meta.govVazia = a pessoa apagou de propósito. */
    coverGov(meta) {
      if (meta && !meta.govVazia && !B.GOV.some(([k]) => String((meta.governanca || {})[k] || '').trim())) D.fillGov(meta);
      return meta;
    },
    /** Book novo (do zero): grava as opções padrão nos blocos (assim elas ficam no book, mesmo se o padrão mudar depois). */
    applyToNewBook(st) {
      const b = D.blocks();
      (st.groups || []).forEach((g) => (g.sections || []).forEach((s) => (s.blocks || []).forEach((blk) => D.applyToBlock(blk, b))));
      if (st.meta) { D.coverGov(st.meta); st.meta.mostrarSumario = b.cover.mostrarSumario; }
      return st;
    },
    applyToBlock(blk, b = D.blocks()) {
      if (!blk || !blk.data) return blk;
      if (blk.type === 'compare') blk.data.hideUnchanged = !!b.compareHideUnchanged;
      if (blk.type === 'score' && !blk.data.show) blk.data.show = Object.assign({}, b.scoreShow);
      if (blk.type === 'topology' && blk.data.kind !== 'diagram' && !blk.data.styleByUser) // template com estilo escolhido: fica
        Object.assign(blk.data, D.topologyFor());
      return blk;
    }
  };
  BT.data.defaults = D;
})(window.BT);
