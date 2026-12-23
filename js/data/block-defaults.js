/* ═══ Padrões dos books novos — lista única do app (navegador e servidor) ═══
 * O que já vem escolhido nos blocos e na capa: estilo e cor dos painéis de indicadores, comparativo mensal,
 * Cloud Security, topologia e rodapé de governança. Vale nesta ordem: do usuário, da equipe, de fábrica (FACTORY).
 * No navegador: BT.data.blockDefaults (quem usa é BT.data.defaults) · No Node: require('../js/data/block-defaults').
 */
(function (root) {
  const LOOKS = ['destaque', 'mosaico', 'executivo', 'compacto', 'noturno', 'classico']; // os de js/blocks/panel-styles.js
  const ACCENTS = ['roxo', 'azul', 'petroleo', 'verde', 'laranja', 'vermelho', 'grafite'];
  const PANELS = ['backup-panel', 'vm-panel', 'storage-health', 'object-storage', 'security-panel', 'network-panel', 'indicator-panel', 'compare'];
  /** Rodapé de governança: [campo, nome, valor de fábrica] */
  const GOV = [['codigo', 'Código', '001/1.0-REL-GOV'], ['area', 'Área responsável', 'Governança'], ['tipo', 'Tipo de documento', 'Relatório'], ['status', 'Status', 'Vigente'],
    ['vigencia', 'Vigência', '01/09/2027'], ['classificacao', 'Classificação', 'Uso Interno – Controlado'], ['versao', 'Versão', '1.0']];
  const FACTORY = {
    panelLook: 'destaque',      // estilo dos painéis de indicadores e do comparativo
    panelAccent: '',            // '' = cada painel com a cor dele
    panelOwn: {},               // só os que fogem do geral: { 'backup-panel': { look, accent } }
    compareHideUnchanged: true, // Comparativo mensal: "Ocultar itens sem mudança"
    compare: { showChart: false, showTable: true, showChanges: true, showKpis: true, groupMenu: true, hideIfNoDiff: false, order: 'priority', tones: 'auto' },
    // Cloud Security Score: recomendações ligadas; problemas/alertas desligados (muitos itens);
    // comparativo e evolução ligados, mas só aparecem quando há pontuação de um mês anterior
    scoreShow: { recs: true, alerts: false, compare: true, evolution: true },
    topologyStyle: 'free',      // Livre (padrão): tudo, com curvas e arrastar; Detalhado: linhas retas e caminhos principais; Compacto: cartões por tipo
    cover: { mostrarSumario: false, governanca: Object.fromEntries(GOV.map(([k, , v]) => [k, v])) }
  };
  const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const bools = (o, keys) => Object.fromEntries(keys.filter((k) => typeof o[k] === 'boolean').map((k) => [k, o[k]]));
  const look = (o, a, b) => Object.assign(LOOKS.includes(o[a]) ? { [a]: o[a] } : {}, o[b] === '' || ACCENTS.includes(o[b]) ? { [b]: o[b] } : {});

  const api = {
    LOOKS, ACCENTS, PANELS, GOV, FACTORY,
    /** Só chaves e valores conhecidos (valida o que chega do navegador). O que não veio fica de fora. */
    clean(d) {
      if (!isObj(d)) return {};
      const out = Object.assign(look(d, 'panelLook', 'panelAccent'), bools(d, ['compareHideUnchanged']));
      if (['free', 'tree', 'compact', 'detailed'].includes(d.topologyStyle)) // "detailed": nome antigo do detalhado (tree)
        out.topologyStyle = d.topologyStyle;
      if (isObj(d.panelOwn)) {
        out.panelOwn = {};
        PANELS.forEach((p) => { if (!isObj(d.panelOwn[p])) return; const x = look(d.panelOwn[p], 'look', 'accent'); if (!x.accent) delete x.accent; if (Object.keys(x).length) out.panelOwn[p] = x; });
      }
      if (isObj(d.scoreShow)) out.scoreShow = bools(d.scoreShow, Object.keys(FACTORY.scoreShow));
      if (isObj(d.compare)) {
        out.compare = bools(d.compare, Object.keys(FACTORY.compare));
        if (['priority', 'change', 'menu'].includes(d.compare.order)) out.compare.order = d.compare.order;
        if (['auto', 'flat'].includes(d.compare.tones)) out.compare.tones = d.compare.tones;
      }
      if (isObj(d.cover)) {
        out.cover = bools(d.cover, ['mostrarSumario']);
        if (isObj(d.cover.governanca)) out.cover.governanca = Object.fromEntries(GOV.filter(([k]) => typeof d.cover.governanca[k] === 'string').map(([k]) => [k, d.cover.governanca[k].trim().slice(0, 120)]));
      }
      return out;
    },
    /** Junta camadas (a última vence), sem perder as opções que a camada não tem. */
    merge(...layers) {
      const r = clone(FACTORY);
      layers.forEach((l) => {
        l = api.clean(l); const cover = l.cover || {};
        Object.assign(r, l, {
          scoreShow: Object.assign(r.scoreShow, l.scoreShow), compare: Object.assign(r.compare, l.compare),
          cover: Object.assign(r.cover, cover, { governanca: Object.assign(r.cover.governanca, cover.governanca) })
        });
      });
      return r;
    }
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root && root.BT) { root.BT.data = root.BT.data || {}; root.BT.data.blockDefaults = api; }
})(typeof window !== 'undefined' ? window : null);
