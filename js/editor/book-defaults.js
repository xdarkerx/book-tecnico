/* ═══ Padrões dos books novos: o formulário (o mesmo para o usuário e para a equipe) ═══
 *  - ⚙️ Usuário › 📊 Indicadores e capa: BT.editor.bookDefaults.render() — os do usuário (BT.auth.saveBookDefaults)
 *  - ⚙️ Administrador › 📋 Padrões da equipe: BT.editor.bookDefaults.form(b) dentro de settings.js
 * Valores: js/data/block-defaults.js. O formulário altera o objeto recebido; quem chama é que grava.
 */
(function (BT) {
  const h = BT.h;
  const B = BT.data.blockDefaults;
  const NAMES = { 'backup-panel': '📦 Backup', 'vm-panel': '🖥️ Servidores (VMs)', 'storage-health': '💾 Storage', 'object-storage': '🪣 Object storage', 'security-panel': '🔐 Segurança', 'network-panel': '🕸️ Redes', 'indicator-panel': '📊 Indicadores (genérico)', compare: '📈 Comparativo mensal' };
  const help = (t) => h('div', { class: 'set-help' }, t);

  /** b: padrões completos (BT.data.blockDefaults.merge). name: prefixo dos botões de escolha única. */
  function form(b, name = 'bd') {
    const O = BT.ui.opt, K = BT.blocks.infra.kit, PS = BT.blocks.panelStyles;
    const chk = (o, k, l) => O.check(!!o[k], l, (on) => (o[k] = on));
    const radio = (o, k, opts) => O.radios(opts, o[k], (v) => (o[k] = v), `${name}-${k}`);

    // ── estilo e cor dos painéis: um geral e, se quiser, um diferente por painel ──
    const lookBox = h('div');
    const drawLook = () => {
      const A = PS.ACCENTS.find((x) => x[0] === (b.panelAccent || 'roxo'));
      const own = Object.keys(b.panelOwn).length;
      const sel = (type, key, opts) => h('select', { class: 'inp inp-sm', 'aria-label': `${key === 'look' ? 'Estilo' : 'Cor'}: ${NAMES[type].replace(/^\S+\s/, '')}`, onchange: (e) => {
        const o = Object.assign({}, b.panelOwn[type]); if (e.target.value) o[key] = e.target.value; else delete o[key];
        if (Object.keys(o).length) b.panelOwn[type] = o; else delete b.panelOwn[type];
        e.target.classList.toggle('on', !!e.target.value);
      } }, [h('option', { value: '' }, key === 'look' ? 'Estilo geral' : 'Cor geral'), ...opts.map(([v, l]) => h('option', { value: v, selected: (b.panelOwn[type] || {})[key] === v }, l))]);
      lookBox.replaceChildren(
        K.lookPicker(b.panelLook, A, (k) => { b.panelLook = k; drawLook(); }),
        h('div', { class: 'plk-bar' }, K.accentPicker(b.panelAccent, (k) => { b.panelAccent = k; drawLook(); }, true)),
        h('details', { class: 'set-more bd-own', open: own > 0 }, [
          h('summary', {}, `Estilo ou cor diferente em algum painel${own ? ` (${own})` : ''}`),
          h('div', { class: 'bd-rows' }, B.PANELS.map((t) => h('div', { class: 'bd-row' }, [h('span', {}, NAMES[t]), sel(t, 'look', PS.LOOKS), sel(t, 'accent', PS.ACCENTS)])))]));
    };
    drawLook();

    const gov = b.cover.governanca;
    return [
      O.section('📊 Painéis de indicadores', [help('Estilo dos painéis que entram no book: backup, servidores, storage, segurança, redes, indicadores e o comparativo mensal. Os que já estão nos books não mudam.'), lookBox]),
      O.group('📈 Comparativo mensal — mostrar', [chk(b.compare, 'showChart', '📊 Gráfico'), chk(b.compare, 'showTable', '📋 Lista de variação'), chk(b.compare, 'showChanges', '↕️ Listar o que entrou e saiu'), chk(b.compare, 'showKpis', 'Totais no topo'),
        chk(b.compare, 'groupMenu', 'Separar por menu do book'), chk(b, 'compareHideUnchanged', 'Ocultar itens sem mudança'), chk(b.compare, 'hideIfNoDiff', 'Sem nenhuma mudança: não mostrar no book')],
      [help('O comparativo liga sozinho quando existe o book do mês anterior; sem ele, fica desligado.')]),
      O.group('📈 Comparativo mensal — ordem', radio(b.compare, 'order', BT.blocks.compareOrders), [help('Por prioridade: primeiro o que piorou, depois o que só mudou, o que melhorou e o que ficou igual.')]),
      O.group('📈 Comparativo mensal — cores da variação', radio(b.compare, 'tones', [['auto', 'Verde = melhorou, vermelho = piorou'], ['flat', 'Uma cor só']])),
      O.group('🛡️ Cloud Security Score (todas as clouds)', [chk(b.scoreShow, 'recs', '💡 Recomendações'), chk(b.scoreShow, 'alerts', '🚨 Problemas / alertas'), chk(b.scoreShow, 'compare', '↔️ Comparativo com o mês passado'), chk(b.scoreShow, 'evolution', '📈 Gráfico de evolução')],
        [help('Comparativo e evolução só aparecem quando há pontuação de um mês anterior.')]),
      O.group('🗺️ Topologia de rede', O.radios([['free', '✋ Livre'], ['tree', '🗺️ Detalhado'], ['compact', '▦ Compacto']], b.topologyStyle === 'detailed' ? 'tree' : b.topologyStyle, (v) => (b.topologyStyle = v), name + '-topo')),
      O.section('🏛️ Rodapé de governança', [help('Já vem preenchido na capa dos books novos. Em cada book dá para mudar.'),
        h('div', { class: 'fg fg4' }, B.GOV.map(([k, l]) => h('div', { class: 'fd' }, [h('label', { for: `${name}-gov-${k}` }, l), h('input', { id: `${name}-gov-${k}`, class: 'inp inp-sm', maxlength: 120, value: gov[k] || '', oninput: (e) => (gov[k] = e.target.value) })])))]),
      O.group('📘 Capa', [chk(b.cover, 'mostrarSumario', 'Incluir sumário após a capa')])
    ];
  }

  /** ⚙️ Usuário › 📊 Indicadores e capa */
  function render() {
    const box = document.getElementById('set-bookdef'); if (!box) return;
    const D = BT.data.defaults, own = !!BT.auth.myBookDefaults();
    const b = B.merge(D.blocks());
    const admin = BT.api.local ? 'Aplicativo' : 'Administrador';
    box.replaceChildren(h('div', { class: 'card set-card' }, [
      h('div', { class: 'subt', style: { marginTop: 0 } }, '📊 Indicadores e capa'),
      help('O que já vem escolhido nos books que você criar e nos painéis que entrarem neles. ' + (BT.auth.user ? 'Fica salvo no seu usuário (vale em qualquer computador).' : 'Sem login, fica salvo neste navegador.')),
      h('div', { class: 'db-pill ' + (own ? 'warn' : 'ok'), style: { margin: '8px 0' } }, own ? '✏️ Você está usando os seus padrões (não os da equipe). "↺ Redefinir" volta ao padrão da equipe.' : `👥 Seguindo o padrão da equipe (${admin} › Padrões da equipe). Salve para ter os seus.`),
      ...form(b, 'bdu'),
      BT.ui.opt.saveBar(async () => { await BT.auth.saveBookDefaults(B.clean(b)); BT.ui.toast('Seus padrões foram salvos ✓ — valem para os próximos books', { type: 'ok' }); render(); }, { extra: [
        h('button', { type: 'button', class: 'btn btn-ghost btn-sm', disabled: !own, title: own ? 'Apaga os seus padrões e usa o padrão da equipe' : 'Você já está usando o padrão da equipe', onclick: async () => {
          if (!(await BT.ui.modal.confirm('Apagar os seus padrões de indicadores e capa e voltar a usar o padrão da equipe?', { okText: 'Redefinir', title: '↺ Redefinir' }))) return;
          try { await BT.auth.saveBookDefaults(null); BT.ui.toast('Redefinido: usando o padrão da equipe ✓', { type: 'ok' }); render(); } catch (e) { BT.ui.toast(e.message, { type: 'err' }); }
        } }, '↺ Redefinir')] })
    ]));
  }

  BT.editor = BT.editor || {};
  BT.editor.bookDefaults = { form, render };
})(window.BT);
