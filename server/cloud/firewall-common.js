/* ═══ Firewalls (FortiGate, pfSense): resumo comum ═══
 * Cada conector junta o que veio da API no formato abaixo; aqui saem os indicadores,
 * os pontos de atenção e as planilhas que o front leva para o book (Network).
 *   dev = { vendor, device, model, version, serial, uptime, cpu, mem, disk, sessions, firmwareUpdate,
 *           interfaces: [{ name, alias, ip, status: 'up'|'down', speed, errors }],
 *           rules: [{ id, name, src, dst, service, action: 'accept'|'deny', enabled, log, hits, lastUsed, iface }],
 *           vpns: [{ name, type, peer, status: 'up'|'down', detail }],
 *           gateways: [{ name, ip, status, loss, delay }],
 *           licenses: [{ name, status, expires (ms) }],
 *           extraRecs?: [[item, situação, ação, prioridade]] (pontos de atenção próprios do fabricante), ifLabel?: 'Equipamentos' }
 */
const U = require('./util');

const pct = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? Math.round(n * 10) / 10 : null; };
const dmy = (ms) => (ms ? new Date(ms).toLocaleDateString('pt-BR') : '');
const isAny = (v) => /^(all|any|\*|0\.0\.0\.0\/0)$/i.test(String(v || '').trim()) || String(v || '').trim() === '';

function summarize(dev, opts = {}) {
  const warn = { cpu: Number(opts.cpuWarn) || 80, mem: Number(opts.memWarn) || 80, licDays: Number(opts.licenseDays) || 30 };
  const now = opts.now || Date.now();
  const rules = dev.rules || [], ifs = dev.interfaces || [], vpns = dev.vpns || [], gws = dev.gateways || [], lic = dev.licenses || [];
  const enabled = rules.filter((r) => r.enabled !== false);
  const hasHits = enabled.some((r) => r.hits != null);
  const unused = hasHits ? enabled.filter((r) => Number(r.hits) === 0) : [];
  const anyAny = enabled.filter((r) => r.action === 'accept' && isAny(r.src) && isAny(r.dst) && isAny(r.service));
  const noLog = enabled.filter((r) => r.log === false);
  const licRows = lic.map((l) => {
    const days = l.expires ? Math.floor((l.expires - now) / 86400000) : null;
    return Object.assign({}, l, { days });
  });
  const licSoon = licRows.filter((l) => l.days != null && l.days <= warn.licDays);
  const vpnDown = vpns.filter((v) => v.status !== 'up');
  const ifDown = ifs.filter((i) => i.status === 'down' && i.ip); // interface com IP configurado e sem link
  const gwDown = gws.filter((g) => !/^(online|up|none)$/i.test(String(g.status || '')) || (pct(g.loss) || 0) >= 10);

  // pontos de atenção (viram a planilha de recomendações e o texto do bloco)
  const recs = [];
  const rec = (item, sit, acao, prio) => recs.push({ 'Equipamento': dev.device, 'Item': item, 'Situação': sit, 'Ação sugerida': acao, 'Prioridade': prio });
  if (anyAny.length) rec('Regras', `${anyAny.length} regra(s) liberando qualquer origem, destino e serviço (${anyAny.slice(0, 3).map((r) => r.name || '#' + r.id).join(', ')})`, 'Restringir origem, destino e serviços ao necessário.', 'Alta');
  if (vpnDown.length) rec('VPN', `${vpnDown.length} túnel(is) fora do ar: ${vpnDown.slice(0, 4).map((v) => v.name).join(', ')}`, 'Verificar o par remoto, a fase 1/2 e a conectividade do link.', 'Alta');
  if (gwDown.length) rec('Links', `${gwDown.length} gateway(s) com falha ou perda: ${gwDown.slice(0, 4).map((g) => g.name).join(', ')}`, 'Verificar o link com a operadora e o monitoramento do gateway.', 'Alta');
  licSoon.forEach((l) => rec('Licença', `${l.name} ${l.days < 0 ? 'vencida em' : 'vence em'} ${dmy(l.expires)}${l.days >= 0 ? ` (${l.days} dia(s))` : ''}`, 'Renovar a licença/contrato antes do vencimento.', l.days < 0 ? 'Alta' : 'Média'));
  if (dev.firmwareUpdate) rec('Firmware', `Versão ${dev.version || '?'} instalada; ${dev.firmwareUpdate} disponível`, 'Planejar a atualização em janela de manutenção (ler as notas da versão).', 'Média');
  if (pct(dev.cpu) >= warn.cpu) rec('CPU', `CPU em ${pct(dev.cpu)}%`, 'Revisar perfis de inspeção (UTM/IPS) e o dimensionamento do equipamento.', 'Média');
  if (pct(dev.mem) >= warn.mem) rec('Memória', `Memória em ${pct(dev.mem)}%`, 'Revisar sessões, perfis de inspeção e o dimensionamento.', 'Média');
  if (unused.length) rec('Regras', `${unused.length} regra(s) ativa(s) sem nenhum acesso (contador zerado)`, 'Revisar e remover regras sem uso para reduzir a superfície de ataque.', 'Baixa');
  if (noLog.length) rec('Regras', `${noLog.length} regra(s) sem registro de log`, 'Ativar o log nas regras para auditoria e investigação.', 'Baixa');
  (dev.extraRecs || []).forEach((r) => rec(...r));
  if (ifDown.length && !dev.extraRecs) rec('Interfaces', `${ifDown.length} interface(s) com IP e sem link: ${ifDown.slice(0, 4).map((i) => i.name).join(', ')}`, 'Confirmar se a interface ainda é usada; desativar se não for.', 'Baixa');
  const order = { Alta: 0, 'Média': 1, Baixa: 2 };
  recs.sort((a, b) => order[a.Prioridade] - order[b.Prioridade]);

  const summary = {
    vendor: dev.vendor, device: dev.device, model: dev.model || '', version: dev.version || '', serial: dev.serial || '', uptime: dev.uptime || '',
    cpu: pct(dev.cpu), mem: pct(dev.mem), disk: pct(dev.disk), sessions: dev.sessions == null ? null : Number(dev.sessions) || 0,
    firmwareUpdate: dev.firmwareUpdate || null,
    rules: { total: rules.length, enabled: enabled.length, disabled: rules.length - enabled.length, unused: hasHits ? unused.length : null, anyAny: anyAny.length, noLog: noLog.length,
      byAction: { Permitir: enabled.filter((r) => r.action === 'accept').length, Bloquear: enabled.filter((r) => r.action !== 'accept').length } },
    interfaces: { total: ifs.length, up: ifs.filter((i) => i.status === 'up').length, down: ifs.filter((i) => i.status === 'down').length },
    vpn: { total: vpns.length, up: vpns.length - vpnDown.length, down: vpnDown.length },
    gateways: { total: gws.length, down: gwDown.length },
    licenses: { total: licRows.length, soon: licSoon.length },
    attention: recs.length, fetchedAt: new Date().toLocaleString('pt-BR')
  };
  const name = dev.device;
  return [{
    kind: 'firewall', name: dev.vendor, summary,
    sheets: {
      interfaces: U.sheet('raw', `Interfaces (${name})`, ifs.map((i) => ({ 'Interface / VLAN': i.name, 'Nome': i.alias || '', 'Faixa de IP': i.ip || '', 'Status': i.status === 'up' ? 'Up' : i.status === 'down' ? 'Down' : '', 'Velocidade': i.speed || '', 'Erros': i.errors == null ? '' : String(i.errors) }))),
      vpn: U.sheet('raw', `VPNs (${name})`, vpns.map((v) => ({ 'Nome': v.name, 'Tipo': v.type || 'IPsec', 'Par remoto': v.peer || '', 'Status': v.status === 'up' ? 'Up' : 'Down', 'Detalhe': v.detail || '' }))),
      rules: U.sheet('raw', `Regras de firewall (${name})`, rules.map((r) => ({ 'ID': String(r.id ?? ''), 'Nome': r.name || '', 'Interface': r.iface || '', 'Origem': r.src || '', 'Destino': r.dst || '', 'Serviço': r.service || '',
        'Ação': r.action === 'accept' ? 'Permitir' : 'Bloquear', 'Status': r.enabled === false ? 'Desativada' : 'Ativa', 'Log': r.log === false ? 'Não' : 'Sim', 'Acessos': r.hits == null ? '' : String(r.hits), 'Último uso': r.lastUsed ? dmy(r.lastUsed) : '' }))),
      gateways: U.sheet('raw', `Links / gateways (${name})`, gws.map((g) => ({ 'Gateway': g.name, 'IP': g.ip || '', 'Status': g.status || '', 'Perda': g.loss || '', 'Latência': g.delay || '' }))),
      licenses: U.sheet('raw', `Licenças (${name})`, licRows.map((l) => ({ 'Equipamento': name, 'Licença / serviço': l.name, 'Status': l.status || '', 'Vencimento': dmy(l.expires), 'Dias restantes': l.days == null ? '' : String(l.days) }))),
      recommendations: U.sheet('raw', `Firewall — pontos de atenção (${name})`, recs)
    }
  }];
}

module.exports = { summarize, pct, isAny };
