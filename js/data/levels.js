/* ═══ Níveis de severidade/risco — lista única do app (navegador e servidor) ═══
 * [valor gravado, nome, cor, ícone] do MAIS grave para o MENOS grave.
 *   zabbix: severidade dos alertas do Zabbix (número 5..0)
 *   vulns:  severidade das vulnerabilidades (CVEs)
 *   risks:  risco das recomendações e alertas de segurança (Cloud Guard, Security Hub, Defender)
 * No navegador: BT.data.levels · No Node: require('../js/data/levels').
 */
(function (root) {
  const LEVELS = {
    zabbix: [[5, 'Desastre', '#ef4444', '🟥'], [4, 'Alta', '#f97316', '🟧'], [3, 'Média', '#eab308', '🟨'], [2, 'Atenção', '#3b82f6', '🟦'], [1, 'Informação', '#38bdf8', 'ℹ️'], [0, 'Não classificado', '#94a3b8', '⬜']],
    vulns: [['Crítica', 'Crítica', '#ef4444', '🟥'], ['Alta', 'Alta', '#f97316', '🟧'], ['Média', 'Média', '#eab308', '🟨'], ['Baixa', 'Baixa', '#3b82f6', '🟦'], ['Informativa', 'Informativa', '#94a3b8', 'ℹ️']],
    risks: [['critica', 'Crítica', '#ef4444', '🟥'], ['alta', 'Alta', '#f97316', '🟧'], ['media', 'Média', '#eab308', '🟨'], ['baixa', 'Baixa', '#3b82f6', '🟦'], ['info', 'Informativa', '#94a3b8', 'ℹ️']]
  };
  const api = {
    LEVELS,
    /** Valores aceitos de uma escala (para validar o que chega do navegador). */
    values: (k) => LEVELS[k].map(([v]) => v),
    /** [valor, "🟥 Nome"] — para listas e botões. */
    labeled: (k) => LEVELS[k].map(([v, l, , ic]) => [v, `${ic} ${l}`]),
    /** Filtra uma lista recebida, mantendo só valores válidos e sem repetir. */
    clean: (k, list) => [...new Set((Array.isArray(list) ? list : []).filter((x) => api.values(k).some((v) => String(v) === String(x))))]
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root && root.BT) { root.BT.data = root.BT.data || {}; root.BT.data.levels = api; }
})(typeof window !== 'undefined' ? window : null);
