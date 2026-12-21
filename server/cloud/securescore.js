/* ═══ Conector Microsoft Secure Score (Microsoft Graph, somente leitura) ═══
 * Config (por cliente): { tenantId, clientId, clientSecret } ou authMode: 'user' (login com a conta da pessoa)
 * App Registration com a permissão de APLICATIVO SecurityEvents.Read.All (consentimento de administrador).
 * Traz a pontuação atual e as ações recomendadas — o mesmo bloco "Microsoft Secure Score" do conector Microsoft 365,
 * para quem só quer a pontuação (sem dar ao book acesso a licenças, caixas e relatórios de uso).
 */
const M = require('./m365').graph;

async function test(cfg) {
  const last = (await M.need('SecurityEvents.Read.All', () => M.one(cfg, '/security/secureScores?$top=1'))).value || [];
  if (!last[0]) return { message: 'Conectado ao Microsoft Graph — o tenant ainda não tem Secure Score calculado.' };
  const s = last[0];
  return { message: `Conectado — Secure Score de ${String(s.currentScore).replace('.', ',')} de ${String(s.maxScore).replace('.', ',')} pontos (${String(s.createdDateTime || '').slice(0, 10)})` };
}
async function pull(cfg) { return M.secureScore(cfg); }

module.exports = { label: 'Microsoft Secure Score', test, pull, OWN: ['score'] };
