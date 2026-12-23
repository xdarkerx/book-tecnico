/* ═══ Registro dos conectores de cloud ═══
 * Cada conector exporta: { label, test(cfg) → {ok,message}, pull(cfg, kinds) → [sheet] }
 * kinds: 'servers' | 'storage' | 'network' | 'baseline' | 'backup' (só os do período) | 'tenant' | 'score' | 'vulns'
 * opts: { from, to } período do book; newOnly = servidores/storage/redes só os criados no período (coluna "Criado em")
 * Os resultados têm colunas com os mesmos nomes dos exports das consoles,
 * então os mapeadores do front (js/import/mappers) funcionam igual a um CSV.
 */
const { explain } = require('./util'); // erro técnico → mensagem com o que fazer
const connectors = { oci: require('./oci'), aws: require('./aws'), azure: require('./azure'), gcp: require('./gcp'), vmware: require('./vmware'), ovm: require('./ovm'), zabbix: require('./zabbix'), gws: require('./gws'), glpi: require('./glpi'), wazuh: require('./wazuh'), defender: require('./defender'), snmp: require('./snmp'), m365: require('./m365'), fortigate: require('./fortigate'), pfsense: require('./pfsense'), veeam: require('./veeam'), commvault: require('./commvault'),
  sophos: require('./sophos'), meraki: require('./meraki'), proxmox: require('./proxmox'), k8s: require('./k8s'), hyperv: require('./hyperv'), veeamone: require('./veeamone'), asr: require('./asr'),
  securescore: require('./securescore'), entra: require('./entra'), crowdstrike: require('./crowdstrike'), tenable: require('./tenable'), restapi: require('./restapi') };
// monitoramento / chamados / vulnerabilidades: um único "tipo" de dado, com período
// snmp = storages físicos (Dell, Seagate, Synology, QNAP, TrueNAS) via SNMP
// fortigate / pfsense = firewalls (Network); veeam / commvault = ferramentas de backup
// sophos / meraki = firewalls; veeamone / asr = backup; crowdstrike / tenable = vulnerabilidades
const TOOLS = ['zabbix', 'glpi', 'wazuh', 'defender', 'snmp', 'fortigate', 'pfsense', 'veeam', 'commvault', 'sophos', 'meraki', 'veeamone', 'asr', 'crowdstrike', 'tenable', 'restapi'];
const ALL = ['servers', 'storage', 'network', 'baseline', 'backup', 'tenant', 'score', 'vulns'];
const NEW_ONLY = ['servers', 'storage', 'network']; // dá para trazer só o que foi criado no mês
// tenant = dados da conta/tenancy/assinatura; score = Cloud Security Score (Cloud Guard, Security Hub, Defender)
// vulns = CVEs do serviço de segurança de cada cloud (VSS, Inspector, Defender for Cloud, SCC)
const EXTRA = { tenant: 'tenant', score: 'score', vulns: 'vulns' };

module.exports = {
  list: () => Object.keys(connectors),
  async test(provider, cfg) {
    const c = Object.prototype.hasOwnProperty.call(connectors, provider) ? connectors[provider] : null; // "__proto__" etc. não são conectores
    if (!c) return { ok: false, message: 'Provedor desconhecido.' };
    if (!cfg || cfg.enabled === false) return { ok: false, message: 'Conexão não configurada para este cliente.' };
    try { return Object.assign({ ok: true }, await c.test(cfg)); }
    catch (e) { return { ok: false, message: explain(e) }; }
  },
  async pull(provider, cfg, kinds, opts = {}) {
    const c = Object.prototype.hasOwnProperty.call(connectors, provider) ? connectors[provider] : null;
    if (!c) throw Object.assign(new Error('Provedor desconhecido.'), { status: 400 });
    if (!cfg || cfg.enabled === false) throw Object.assign(new Error(`Conexão ${provider.toUpperCase()} não configurada para este cliente.`), { status: 400 });
    if (TOOLS.includes(provider)) {
      try {
        const got = await c.pull(cfg, provider, opts);
        // avisos parciais (ex.: um storage não respondeu ao SNMP) vão para a lista de erros da tela
        return { provider, pulledAt: Date.now(), results: got.filter((r) => !(r && r.kind === 'warning')), errors: got.filter((r) => r && r.kind === 'warning').map((w) => ({ kind: provider, message: w.message })) };
      }
      catch (e) { console.error(`[${provider}]`, e.message); return { provider, pulledAt: Date.now(), results: [], errors: [{ kind: provider, message: explain(e) }] }; }
    }
    const all = c.OWN || ALL; // OWN: conector com tipos próprios (Microsoft 365)
    const want = (Array.isArray(kinds) && kinds.length ? kinds : all).filter((k) => all.includes(k));
    const results = []; const errors = [];
    for (const kind of want) {
      if (c.KINDS && !c.KINDS.includes(kind)) continue; // ex.: o vCenter não tem backup, Security Score nem CVEs
      try {
        if (EXTRA[kind] && !c.OWN) {
          if (!c[EXTRA[kind]]) throw new Error(kind === 'score' ? 'Este provedor não tem um Security Score nativo pela API: preencha no bloco ou importe pelo ZIP (arquivo com "score" no nome).' : 'Informações de tenant indisponíveis para este provedor.');
          const got = await c[EXTRA[kind]](cfg);
          // avisos parciais (ex.: recomendações vieram, a pontuação não) vão para a lista de erros da tela
          got.filter((r) => r && r.kind === 'warning').forEach((w) => errors.push({ kind, message: w.message }));
          results.push(...got.filter((r) => !(r && r.kind === 'warning')));
        } else {
          const got = await c.pull(cfg, kind, opts);
          // avisos parciais (ex.: a planilha de redes veio, a topologia não) vão para a lista de erros da tela
          got.filter((r) => r && r.kind === 'warning').forEach((w) => errors.push({ kind, message: w.message }));
          const sheets = got.filter((r) => !(r && r.kind === 'warning'));
          if (opts.newOnly && NEW_ONLY.includes(kind)) {
            // só os criados no período; quem não informa data de criação fica de fora (e a tela avisa)
            const from = opts.from || '0000', to = opts.to || '9999';
            for (const sh of sheets) {
              const before = sh.rows.length; let noDate = 0;
              sh.rows = sh.rows.filter((r) => { const d = String(r['Criado em'] || ''); if (!d) { noDate++; return false; } return d >= from && d <= to; });
              sh.name += ' — criados no período';
              const api = { vmware: 'do vCenter', ovm: 'do Oracle VM' }[provider] || 'da cloud';
              if (noDate) errors.push({ kind, message: `${noDate} de ${before} item(ns) ficaram de fora: a API ${api} não informa a data de criação (use "Todos os recursos" para trazê-los).` });
            }
          }
          results.push(...sheets);
        }
      }
      catch (e) {
        console.error(`[${provider}/${kind}]`, e.message); errors.push({ kind, message: explain(e) });
        // on-premises (vCenter/Oracle VM): falha de acesso (rede, login, sessão) faz os outros tipos falharem igual — para aqui.
        // Nas clouds não: um serviço pode falhar (ex.: Security Hub desligado) e os outros funcionarem.
        if (c.KINDS && (e.status === 401 || e.status === 403 || /^Falha de rede|\/session|recusou|inválido|Informe/i.test(e.message))) { // só vCenter/Oracle VM: tudo depende da mesma sessão
          const rest = want.slice(want.indexOf(kind) + 1).filter((k) => !c.KINDS || c.KINDS.includes(k));
          if (rest.length) errors[errors.length - 1].kind += ', ' + rest.join(', ');
          break;
        }
      }
    }
    // a mesma mensagem em vários tipos vira uma linha só ("servers, storage: …")
    const merged = [];
    for (const er of errors) { const m = merged.find((x) => x.message === er.message); if (m) m.kind += ', ' + er.kind; else merged.push(Object.assign({}, er)); }
    return { provider, pulledAt: Date.now(), results, errors: merged };
  }
};
