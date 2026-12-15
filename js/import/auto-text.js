/* ═══ Textos breves das seções (gerados a partir do que já está no book) ═══
 * Ao sincronizar ou importar um ZIP, cada seção com dados ganha um parágrafo curto com os números dela, mas só se
 * não houver nada escrito na seção nem no menu. O botão da capa olha só a seção. O técnico pode completar: texto escrito ou alterado à mão NUNCA é trocado;
 * texto automático que ninguém mexeu é atualizado; texto automático apagado não volta.
 * Guardado no próprio bloco de texto: data.auto = último texto gerado (para saber se alguém mexeu).
 */
(function (BT) {
  const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
  const plain = (h) => String(h || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();
  const esc = (s) => BT.esc(s);
  const n = (x) => Number(x).toLocaleString('pt-BR');
  const pl = (q, one, many) => `${n(q)} ${q === 1 ? one : many}`;
  const join = (l) => (l.length < 2 ? l.join('') : l.slice(0, -1).join(', ') + ' e ' + l[l.length - 1]);
  const toNum = (v) => { let s = String(v ?? '').trim(); if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.'); const x = parseFloat(s); return isFinite(x) ? x : 0; };
  const gb = (x) => (x >= 1024 ? (x / 1024).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' TB' : x.toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' GB');

  // ── leitura das planilhas da seção ──
  const tables = (s) => s.blocks.filter((b) => b.type === 'table' && b.include !== false).map((b) => ({ title: norm(b.data.title), cols: (b.data.columns || []).map((c) => norm(c.name || c)), rows: (b.data.rows || []).filter((r) => r.some((v) => !/^\s*(—|-)?\s*$/.test(String(v ?? '')))) })).filter((t) => t.rows.length);
  const col = (t, re) => t.cols.findIndex((c) => re.test(c));
  const vals = (t, re) => { const i = col(t, re); return i < 0 ? [] : t.rows.map((r) => String(r[i] ?? '').trim()); };
  const count = (list) => { const m = new Map(); list.filter((x) => x && x !== '—').forEach((x) => m.set(x, (m.get(x) || 0) + 1)); return [...m].sort((a, b) => b[1] - a[1]); };
  const withCol = (s, re) => tables(s).find((t) => col(t, re) >= 0);
  const titled = (s, re) => tables(s).find((t) => re.test(t.title));
  const isOff = (v) => /deslig|inativ|stop|parad|off|dealloc|terminat/i.test(v);

  const CLOUD = { aws: 'VPCs', oci: 'VCNs', azure: 'VNets', gcp: 'VPCs', vmware: 'redes', ovm: 'redes' };
  const label = (g) => (BT.data.providers[g.provider] || {}).label || g.title;

  const GEN = {
    geral(s, g, T) {
      if (g.provider === 'gws') {
        const t = withCol(s, /^usuarios$/); if (!t) return '';
        const v = (re) => toNum(vals(t, re)[0]);
        const lic = col(t, /^licenciados$/) >= 0 ? ` ${pl(v(/^licenciados$/), 'licença está atribuída', 'licenças estão atribuídas')}.` : '';
        return `<p>O Google Workspace tem ${pl(v(/^usuarios$/), 'usuário', 'usuários')}, sendo ${pl(v(/^ativos$/), 'conta ativa', 'contas ativas')} e ${pl(v(/^bloqueados$/), 'suspensa ou arquivada', 'suspensas ou arquivadas')}.${lic}${v(/^dominios$/) ? ` O ambiente usa ${pl(v(/^dominios$/), 'domínio', 'domínios')}.` : ''}</p>`;
      }
      if (g.provider === 'm365') {
        const t = withCol(s, /^usuarios$/); if (!t) return '';
        const v = (re) => toNum(vals(t, re)[0]);
        return `<p>O tenant Microsoft 365 tem ${pl(v(/^usuarios$/), 'usuário', 'usuários')}, sendo ${pl(v(/^ativos$/), 'conta ativa', 'contas ativas')} e ${pl(v(/^bloqueados$/), 'bloqueada', 'bloqueadas')}. ${pl(v(/^licenciados$/), 'conta tem', 'contas têm')} licença atribuída${v(/^dominios$/) ? ` e há ${pl(v(/^dominios$/), 'domínio verificado', 'domínios verificados')}` : ''}.</p>`;
      }
      if (!tables(s).length) return '';
      // resumo da cloud, com o que já está nas outras seções do mesmo menu
      const sec = (re) => g.sections.find((x) => re.test(norm(x.title)));
      const q = (x, re) => { const t = x && withCol(x, re); return t ? t.rows.length : 0; };
      const srv = sec(/^servidores$/), net = sec(/^networking$|^redes$/), sto = sec(/^storage$/);
      const parts = [];
      if (q(srv, /^hostname$/)) parts.push(pl(q(srv, /^hostname$/), 'servidor', 'servidores'));
      if (q(net, /cidr/)) parts.push(`${n(q(net, /cidr/))} ${CLOUD[g.provider] || 'redes'}`);
      if (q(sto, /^tipo$/)) parts.push(pl(q(sto, /^tipo$/), 'recurso de storage', 'recursos de storage'));
      const acc = tables(s)[0].rows.length;
      const what = { azure: ['assinatura', 'assinaturas'], aws: ['conta', 'contas'], gcp: ['projeto', 'projetos'], oci: ['tenancy', 'tenancies'] }[g.provider];
      return `<p>O ambiente ${esc(label(g))}${what ? ` é formado por ${pl(acc, what[0], what[1])}` : ''}${parts.length ? `${what ? ' e reúne' : ' reúne'} ${join(parts)}` : ''}. Os detalhes estão nas próximas seções.</p>`;
    },
    servidores(s, g) {
      const t = withCol(s, /^hostname$|^nome$|^servidor$/); const mg = titled(s, /auto scaling/);
      if (!t) return mg ? `<p>A computação deste ambiente é formada por grupos de auto scaling e clusters, resumidos na planilha abaixo.</p>` : '';
      const st = vals(t, /^status$|^estado$/); const off = st.filter(isOff).length;
      const os = vals(t, /^so$|sistema operacional/); const win = os.filter((x) => /windows/i.test(x)).length; const known = os.filter((x) => x && x !== '—').length;
      const loc = count(vals(t, /^localizacao$|^regiao$/))[0];
      return `<p>${t.rows.length === 1 ? 'É' : 'São'} ${pl(t.rows.length, 'servidor', 'servidores')}${st.some(Boolean) ? `: ${pl(t.rows.length - off, 'ligado', 'ligados')} e ${pl(off, 'desligado', 'desligados')}` : ''}.${known ? ` ${win ? `${n(win)} com Windows e ${n(known - win)} com Linux ou outros sistemas.` : 'Todos com Linux ou outros sistemas (nenhum Windows).'}` : ''}${loc && t.rows.length > 1 ? ` A maior parte fica em ${esc(loc[0])} (${n(loc[1])} de ${n(t.rows.length)}).` : ''}${mg ? ' Os grupos de auto scaling e clusters estão resumidos à parte.' : ''}</p>`;
    },
    networking(s, g) {
      const t = withCol(s, /cidr|address/); if (!t) return '';
      const grp = count(vals(t, /compartimento|grupo|resource group|projeto|conta|cluster/)).length;
      return `<p>A rede tem ${n(t.rows.length)} ${t.rows.length === 1 ? 'rede virtual' : 'redes virtuais'}${CLOUD[g.provider] && CLOUD[g.provider] !== 'redes' ? ` (${CLOUD[g.provider]})` : ''}${grp > 1 ? `, distribuídas em ${n(grp)} grupos` : ''}. A planilha traz a faixa de endereços de cada uma e, quando disponível, o desenho da topologia.</p>`;
    },
    storage(s) {
      const t = withCol(s, /^tipo$/); if (!t) return '';
      const ty = count(vals(t, /^tipo$/));
      return `<p>${t.rows.length === 1 ? 'É' : 'São'} ${pl(t.rows.length, 'recurso', 'recursos')} de armazenamento${ty.length ? `: ${join(ty.slice(0, 4).map(([k, q]) => `${n(q)} ${esc(k)}`))}${ty.length > 4 ? ' e outros tipos' : ''}` : ''}. A planilha mostra a capacidade e a situação de cada um.</p>`;
    },
    backup(s, g) {
      const t = withCol(s, /^situacao$/); if (!t) return '';
      const st = vals(t, /^situacao$/); const pol = st.filter((x) => /politica/i.test(x)).length; const bad = st.filter((x) => /falha|erro|failed/i.test(x)).length; const jobs = st.filter(Boolean).length - pol;
      const p = [];
      if (pol) p.push(pl(pol, 'política de backup configurada', 'políticas de backup configuradas'));
      if (jobs > 0) p.push(pl(jobs, 'backup registrado', 'backups registrados') + ` no período${bad ? `, sendo ${n(bad)} com falha` : ', sem falhas'}`);
      if (!p.length) return '';
      return `<p>O ambiente ${esc(label(g))} tem ${join(p)}. A frequência e a retenção de cada item estão na planilha.</p>`;
    },
    seguranca(s, g) {
      const sc = s.blocks.find((b) => b.type === 'score' && (b.data.items || []).some((i) => String(i.value).trim()));
      const p = [];
      if (sc) {
        const list = sc.data.items.filter((i) => String(i.value).trim());
        // valor com a escala de cada item (0–100% ou de X até Y, ver score-scale.js)
        const SS = BT.blocks && BT.blocks.scoreScale;
        const txt = (i) => (SS ? SS.text(i) : String(i.value).replace('.', ',') + '%');
        const allPct = !SS || list.every((i) => SS.of(i).pct);
        const vals = list.map((i) => toNum(String(i.value).replace('.', ',')));
        p.push(list.length === 1 ? `A pontuação de segurança está em ${esc(txt(list[0]))}${list[0].desc ? ` (${esc(list[0].desc)})` : ''}.`
          : allPct ? `A pontuação de segurança é medida em ${n(list.length)} escopos, entre ${esc(String(Math.min(...vals)).replace('.', ','))}% e ${esc(String(Math.max(...vals)).replace('.', ','))}%.`
            : `A pontuação de segurança é medida em ${n(list.length)} escopos: ${list.map((i) => `${esc(i.label || 'Score')} ${esc(txt(i))}`).join('; ')}.`);
        const r = ((sc.data.recs && sc.data.recs.rows) || []).length; if (r) p.push(`Há ${pl(r, 'recomendação em aberto', 'recomendações em aberto')}, que devem ser tratadas por ordem de risco.`);
      }
      if (g.provider === 'gws') {
        const sv = titled(s, /duas etapas/), ad = titled(s, /administradores/), dom = titled(s, /autenticacao de e-mail/), al = titled(s, /alertas de seguranca/);
        if (sv) p.push(sv.rows.length ? `${pl(sv.rows.length, 'conta ativa está', 'contas ativas estão')} sem verificação em duas etapas.` : 'Todas as contas ativas usam verificação em duas etapas.');
        if (ad) { const sa = vals(ad, /^funcao$/).filter((x) => /^super/i.test(x)).length; if (sa) p.push(`O Workspace tem ${pl(sa, 'super administrador', 'super administradores')}.`); }
        if (al && al.rows.length) { const hi = vals(al, /^severidade$/).filter((x) => /^alta$/i.test(x)).length; p.push(`O Alert Center registrou ${pl(al.rows.length, 'alerta', 'alertas')} no período${hi ? `, ${pl(hi, 'de severidade alta', 'de severidade alta')}` : ''}.`); }
        if (dom) { const miss = vals(dom, /^dmarc$/).filter((x) => /^nao$/.test(norm(x))).length; if (miss) p.push(`${pl(miss, 'domínio está', 'domínios estão')} sem DMARC.`); }
      }
      if (g.provider === 'm365') {
        const mfa = titled(s, /sem mfa/), ad = titled(s, /administradores/), dom = titled(s, /autenticacao de e-mail/);
        if (mfa) p.push(`${pl(mfa.rows.length, 'conta ativa está', 'contas ativas estão')} sem MFA.`);
        if (ad) { const ga = vals(ad, /^funcao$/).filter((x) => /^(global|company) administrator$/i.test(x)).length; if (ga) p.push(`O tenant tem ${pl(ga, 'administrador global', 'administradores globais')}.`); }
        if (dom) { const miss = vals(dom, /^dmarc$/).filter((x) => /^nao$/.test(norm(x))).length; if (miss) p.push(`${pl(miss, 'domínio está', 'domínios estão')} sem DMARC.`); }
      }
      return p.length ? `<p>${p.join(' ')}</p>` : '';
    },
    licencas(s, g) {
      const t = withCol(s, /^atribuidas$/); if (!t) return '';
      // pagas = fora as gratuitas (10.000 unidades ou mais) e o espaço extra do SharePoint (em GB, não por pessoa)
      const i = col(t, /^compradas$/), a = col(t, /^atribuidas$/), l = col(t, /^licenca$/);
      const paid = t.rows.filter((r) => toNum(r[i]) > 0 && toNum(r[i]) < 10000 && !/STORAGE/i.test(r[l]));
      const free = paid.map((r) => [r[l], toNum(r[i]) - toNum(r[a])]).sort((x, y) => y[1] - x[1])[0];
      return `<p>O ${g && g.provider === 'gws' ? 'Workspace' : 'tenant'} tem ${pl(t.rows.length, 'tipo de licença', 'tipos de licença')}.${free && free[1] > 0 ? ` A maior sobra é de ${esc(free[0])}, com ${pl(free[1], 'licença livre', 'licenças livres')}: vale revisar antes da renovação.` : ''}</p>`;
    },
    sharepoint(s) {
      const sp = titled(s, /^sharepoint$/), od = titled(s, /^onedrive$/);
      const total = (t) => vals(t, /uso/).reduce((x, v) => x + toNum(v), 0);
      const p = [];
      if (sp) p.push(`${pl(sp.rows.length, 'site SharePoint', 'sites SharePoint')} (${gb(total(sp))})`);
      if (od) p.push(`${pl(od.rows.length, 'conta OneDrive', 'contas OneDrive')} (${gb(total(od))})`);
      return p.length ? `<p>O armazenamento soma ${join(p)}. As planilhas estão em ordem de consumo, do maior para o menor.</p>` : '';
    },
    drive(s) {
      const t = titled(s, /google drive/); if (!t) return '';
      return `<p>${pl(t.rows.length, 'conta usa', 'contas usam')} o Google Drive, somando ${gb(vals(t, /uso/).reduce((x, v) => x + toNum(v), 0))}. A planilha está em ordem de consumo, do maior para o menor.</p>`;
    },
    gmail(s) {
      const t = titled(s, /caixas do gmail/); if (!t) return '';
      const idle = s.blocks.filter((b) => b.type === 'kpi').flatMap((b) => b.data.items || []).find((i) => /sem atividade/i.test(i.label));
      const q = idle ? toNum(idle.value) : 0;
      return `<p>${t.rows.length === 1 ? 'É' : 'São'} ${pl(t.rows.length, 'caixa do Gmail', 'caixas do Gmail')}, somando ${gb(vals(t, /uso/).reduce((x, v) => x + toNum(v), 0))}.${q ? ` ${pl(q, 'caixa está', 'caixas estão')} sem atividade há um ano ou mais: avalie suspender, arquivar (licença de usuário arquivado) ou transferir os dados.` : ''}</p>`;
    },
    exchange(s) {
      const t = titled(s, /caixas de e-mail/); if (!t) return '';
      const idle = s.blocks.filter((b) => b.type === 'kpi').flatMap((b) => b.data.items || []).find((i) => /sem atividade/i.test(i.label));
      const q = idle ? toNum(idle.value) : 0;
      return `<p>${t.rows.length === 1 ? 'É' : 'São'} ${pl(t.rows.length, 'caixa postal', 'caixas postais')}, somando ${gb(vals(t, /uso/).reduce((x, v) => x + toNum(v), 0))}.${q ? ` ${pl(q, 'caixa está', 'caixas estão')} sem atividade há um ano ou mais: avalie converter em caixa compartilhada (sem licença) ou arquivar.` : ''}</p>`;
    },
    saude(s, g) {
      const t = withCol(s, /^servico$/); if (!t) return '';
      const who = g && g.provider === 'gws' ? 'O Google' : 'A Microsoft';
      const ty = vals(t, /^tipo$/); const inc = ty.filter((x) => /incident/i.test(x)).length; const open = vals(t, /^resolvido$/).filter((x) => /^(nao|false)$/.test(norm(x))).length;
      const top = count(vals(t, /^servico$/)).slice(0, 3).map((x) => esc(x[0]));
      return `<p>${who} publicou ${pl(t.rows.length, 'alerta de serviço', 'alertas de serviço')} no período${inc ? `, sendo ${pl(inc, 'incidente', 'incidentes')}` : ''}. ${open ? `${pl(open, 'segue aberto', 'seguem abertos')}. ` : 'Todos foram resolvidos. '}Os serviços com mais alertas foram ${join(top)}.</p>`;
    },
    baseline(s, g, T) {
      const t = withCol(s, /^categoria$/); if (!t) return '';
      const ai = col(t, /^ambiente$/), qi = col(t, /^quantidade$/), ci = col(t, /^categoria$/); if (qi < 0) return '';
      const by = new Map(), cat = new Map(); let total = 0;
      t.rows.forEach((r) => { const q = toNum(r[qi]); total += q; if (ai >= 0 && r[ai]) by.set(r[ai], (by.get(r[ai]) || 0) + q); if (r[ci]) cat.set(r[ci], (cat.get(r[ci]) || 0) + q); });
      if (!total) return '';
      const amb = [...by].sort((a, b) => b[1] - a[1]); const c = [...cat].sort((a, b) => b[1] - a[1]).slice(0, 3);
      return `<p>O ambiente${T.meta.cliente ? ' ' + esc(T.meta.cliente) : ''} soma ${pl(total, 'recurso', 'recursos')}${amb.length > 1 ? ` em ${n(amb.length)} ambientes: ${join(amb.map(([k, q]) => `${esc(k)} (${n(q)})`))}` : amb.length ? ` em ${esc(amb[0][0])}` : ''}. As categorias com mais itens são ${join(c.map(([k, q]) => `${esc(k)} (${n(q)})`))}.</p>`;
    },
    objetivo(s, g, T) {
      const m = T.meta; const hasData = (x) => x.sections.some((sec) => tables(sec).length || sec.blocks.some((b) => b.type === 'score' && (b.data.items || []).some((i) => String(i.value).trim())));
      const cl = [...new Set(T.groups.filter((x) => x.provider && x.include !== false && hasData(x)).map((x) => (BT.data.providers[x.provider] || {}).display || x.title))];
      const mes = m.mes && m.ano && BT.core.utils.monthLabel ? BT.core.utils.monthLabel(m.mes, m.ano) : '';
      return `<p>Este documento reúne a situação técnica e operacional do ambiente${m.cliente ? ' ' + esc(m.cliente) : ''}${mes ? ' em ' + esc(mes.toLowerCase()) : ''}.${cl.length ? ` Ele cobre ${esc(join(cl))}.` : ''} O objetivo é dar à gestão de TI e ao time técnico uma base única para acompanhar a evolução da infraestrutura, identificar riscos de segurança e capacidade e priorizar as próximas ações.</p>`;
    },
    san(s) {
      const t = titled(s, /equipamentos|storage fisico/) || tables(s)[0]; if (!t) return '';
      return `<p>O ambiente on-premises tem ${pl(t.rows.length, 'equipamento', 'equipamentos')} de storage. As planilhas mostram capacidade, uso e saúde de cada um.</p>`;
    },
    vulnerabilidades(s) {
      const t = withCol(s, /^cve$/); if (!t) return '';
      const c = count(vals(t, /^severidade$/));
      return `<p>Foram encontradas ${pl(t.rows.length, 'vulnerabilidade (CVE)', 'vulnerabilidades (CVEs)')}${c.length ? `: ${join(c.map(([k, q]) => `${n(q)} de severidade ${esc(norm(k) === k ? k : k.toLowerCase())}`))}` : ''}. Comece pelas mais graves e que afetam mais sistemas.</p>`;
    },
    incidentes(s) {
      const t = withCol(s, /^status$|^situacao$/) || tables(s)[0]; if (!t) return '';
      const open = vals(t, /^status$|^situacao$/).filter((x) => x && !/resolvid|solucionad|fechad|conclu|encerrad/i.test(x)).length;
      return `<p>O período teve ${pl(t.rows.length, 'registro', 'registros')} de incidentes ou chamados${col(t, /^status$|^situacao$/) >= 0 ? (open ? `, com ${pl(open, 'ainda em aberto', 'ainda em aberto')}` : ', todos resolvidos') : ''}. A planilha traz a descrição e a ação tomada em cada um.</p>`;
    },
    monitoramento(s) { const t = withCol(s, /^host$/); return t ? `<p>${pl(t.rows.length, 'host monitorado aparece', 'hosts monitorados aparecem')} abaixo, com o consumo médio e os alertas do período.</p>` : ''; },
    recomendacoes(s) { const t = tables(s)[0]; return t ? `<p>${pl(t.rows.length, 'recomendação de ajuste', 'recomendações de ajuste')} de CPU, memória ou disco, com base no consumo do período.</p>` : ''; },
    melhorias(s) { const q = tables(s).reduce((x, t) => x + t.rows.length, 0); return q ? `<p>${q === 1 ? 'Foi levantada' : 'Foram levantadas'} ${pl(q, 'melhoria', 'melhorias')} para o ambiente. Siga a ordem de prioridade.</p>` : ''; },
    passos(s) { const t = tables(s)[0]; return t ? `<p>Ações combinadas para o próximo ciclo, com responsável e prazo.</p>` : ''; }
  };

  /** Qual texto vale para a seção. Só seções do modelo padrão (menus próprios ficam de fora). */
  function kindOf(s, g) {
    const t = norm(s.title);
    const m365 = g.provider === 'm365' || (!g.provider && /microsoft 365|m365/.test(norm(g.title)));
    const gws = g.provider === 'gws' || (!g.provider && /google workspace/.test(norm(g.title)));
    if (gws) return /^geral$/.test(t) ? 'geral' : /licen/.test(t) ? 'licencas' : /^drive/.test(t) ? 'drive' : /^gmail/.test(t) ? 'gmail' : /^seguranca|^security/.test(t) ? 'seguranca' : /saude/.test(t) ? 'saude' : '';
    if (m365) return /^geral$/.test(t) ? 'geral' : /licen/.test(t) ? 'licencas' : /sharepoint|onedrive/.test(t) ? 'sharepoint' : /exchange/.test(t) ? 'exchange' : /^seguranca|^security/.test(t) ? 'seguranca' : /saude/.test(t) ? 'saude' : '';
    if (g.provider) return { geral: 'geral', servidores: 'servidores', networking: 'networking', redes: 'networking', storage: 'storage', backup: 'backup', seguranca: 'seguranca' }[t] || '';
    if (t === 'objetivo') return 'objetivo';
    if (t === 'baseline geral') return 'baseline';
    if (/^san \/ nas/.test(t)) return 'san';
    if (/opera/.test(norm(g.title))) return { incidentes: 'incidentes', vulnerabilidades: 'vulnerabilidades', monitoramento: 'monitoramento', melhorias: 'melhorias', 'proximos passos': 'passos' }[t] || (/recomendac/.test(t) ? 'recomendacoes' : '');
    return '';
  }
  // textos fixos do modelo que podem ser trocados (ninguém escreveu)
  const DEFAULTS = ['Apresentar a visão técnica e operacional do ambiente do cliente, consolidando inventário, topologia, segurança, incidentes e recomendações técnicas.'];

  let tplTexts = null;
  /** textos que já vêm nos modelos de book (não contam como escritos) */
  function templateTexts() {
    if (tplTexts) return tplTexts;
    const out = new Set(DEFAULTS);
    const walk = (st) => (st && st.groups || []).forEach((g) => g.sections.forEach((s) => (s.blocks || []).forEach((b) => { if ((b.type === 'text' || b.type === 'callout') && plain(b.data && b.data.html)) out.add(plain(b.data.html)); })));
    (((BT.data || {}).templates || {}).BUILTIN || []).forEach((t) => { try { walk(t.build()); } catch (e) { /* modelo sem textos */ } });
    return (tplTexts = out);
  }
  /** Há texto escrito por alguém na seção? (texto automático sem mudança e texto do modelo não contam) */
  const written = (s) => s.blocks.some((b) => (b.type === 'text' || b.type === 'callout') && plain(b.data.html) && !templateTexts().has(plain(b.data.html)) && !(b.data.auto && plain(b.data.html) === plain(b.data.auto)));
  const menuWritten = (g) => g.sections.some(written);

  function applyOne(T, g, s, opts) {
    const kind = kindOf(s, g); if (!kind) return false;
    const gg = !g.provider && /microsoft 365|m365/.test(norm(g.title)) ? Object.assign({}, g, { provider: 'm365' }) : !g.provider && /google workspace/.test(norm(g.title)) ? Object.assign({}, g, { provider: 'gws' }) : g;
    let html = ''; try { html = GEN[kind](s, gg, T); } catch (e) { console.warn('texto automático', kind, e); }
    if (!html) return false;
    const all = s.blocks.filter((b) => b.type === 'text');
    const auto = all.find((b) => b.data.auto);
    if (auto) {
      if (plain(auto.data.html) !== plain(auto.data.auto) || plain(auto.data.html) === plain(html)) return false; // alguém mexeu (ou já está igual)
      auto.data.html = auto.data.auto = html; return true;
    }
    if (s.autoText) return false; // já teve e foi apagado
    if (opts.emptyMenuOnly && menuWritten(g)) return false; // já há texto escrito neste menu
    const def = all.find((b) => DEFAULTS.includes(plain(b.data.html)));
    if (def) { def.data.html = def.data.auto = html; s.autoText = true; return true; }
    if (all.some((b) => plain(b.data.html))) return false; // já tem texto do técnico
    const empty = all.find((b) => !plain(b.data.html));
    if (empty) { empty.data.html = empty.data.auto = html; }
    else s.blocks.unshift({ id: BT.uid('blk'), type: 'text', include: true, data: { title: '', html, auto: html } });
    s.autoText = true;
    return true;
  }
  /** Revisão da sincronização: das seções que vão receber dados e podem ter texto breve, quantas ainda não têm nada escrito. */
  function status(T, items) {
    const seen = new Set(); let total = 0, free = 0;
    items.forEach((it) => {
      const g0 = T.groups.find((g) => g.sections.some((s) => s.id === it.dest));
      const s0 = g0 ? g0.sections.find((s) => s.id === it.dest) : null;
      const g = g0 || T.groups.find((x) => it.provider && x.provider === it.provider) || { title: '', provider: it.global ? '' : it.provider, sections: [] };
      const s = s0 || { title: it.newTitle || it.destTitle || '', blocks: [] };
      const key = s0 ? s0.id : g.title + '/' + s.title;
      if (seen.has(key) || !kindOf(s, g)) return;
      seen.add(key); total++;
      if (!menuWritten(g)) free++;
    });
    return { total, free };
  }
  /** touched: ids das seções alteradas (vazio = todas). Objetivo e Geral sempre são conferidos. Devolve quantos textos mudaram.
   *  opts.emptyMenuOnly: texto novo só em menu sem nada escrito (sincronização e ZIP). */
  function apply(T, touched, opts = {}) {
    let c = 0;
    // "Geral" e "Objetivo" por último: leem as planilhas das outras seções
    T.groups.forEach((g) => g.sections.forEach((s) => { if (touched && !touched.has(s.id) && !['objetivo', 'geral'].includes(kindOf(s, g))) return; if (applyOne(T, g, s, opts)) c++; }));
    return c;
  }

  BT.importer = BT.importer || {};
  BT.importer.autoText = { apply, status, kindOf, GEN };
})(window.BT);
