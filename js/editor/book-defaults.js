/* ═══ Padrões dos books novos: o formulário (o mesmo para o usuário e para a equipe) ═══
 *  - ⚙️ Usuário › 📊 Indicadores e capa: BT.editor.bookDefaults.render() — os do usuário (BT.auth.saveBookDefaults)
 *  - ⚙️ Administrador › 📋 Padrões da equipe: BT.editor.bookDefaults.form(b) dentro de settings.js
 * Valores: js/data/block-defaults.js. O formulário altera o objeto recebido; quem chama é que grava.
 */
(function (BT) {
  const h = BT.h;
  const B = BT.data.blockDefaults;
  const NAMES = { 'backup-panel': '📦 Backup', 'vm-panel': '🖥️ Servidores (VMs)', 'storage-health': '💾 Storage', 'object-storage': '🪣 Object storage', 'security-panel': '🔐 Segurança', 'network-panel': '🕸️ Redes', 'indicator-panel': '📊 Indicadores (genérico)', compare: '📈 Comparativo mensal' };
  let openPart = 'look'; // assunto aberto (continua o mesmo depois de salvar)
  const help = (t) => h('div', { class: 'set-help' }, t);

  /** b: padrões completos (BT.data.blockDefaults.merge). name: prefixo dos botões de escolha única. */
  function form(b, name = 'bd') {
    const O = BT.ui.opt, K = BT.blocks.infra.kit, PS = BT.blocks.panelStyles;
    // liga/desliga = chave; escolha única = botões lado a lado: dá para ver de longe qual é qual
    const upd = []; const sum = () => upd.forEach((f) => f());
    const sw = (o, k, l, sub) => { const el = O.toggle(!!o[k], h('span', {}, [h('b', {}, l), sub ? h('small', {}, sub) : null]), (on) => { o[k] = on; sum(); }); el.classList.add('bd-sw'); return el; };
    const pick = (label, opts, cur, set) => h('div', { class: 'bd-pick' }, [h('span', { class: 'bd-lbl' }, label), O.choice(opts, cur, (v) => { set(v); sum(); }, { label })]);
    const list = (label, kids) => h('div', { class: 'bd-pick' }, [h('span', { class: 'bd-lbl' }, label), h('div', { class: 'bd-sws' }, kids)]);
    const text = (opts, v) => ((opts.find((x) => x[0] === v) || opts[0])[1]).replace(/^[^\p{L}\p{N}]+/u, '');
    /** Assunto recolhível: título, resumo do que está escolhido e, aberto, as opções. Abrir um fecha o outro. */
    const part = (id, ic, title, resumo, kids) => {
      const s = h('small', { class: 'bd-sum' }); const draw = () => { s.textContent = resumo(); }; upd.push(draw); draw();
      const el = h('details', { class: 'bd-part', 'data-part': id, open: openPart === id, ontoggle: () => {
        if (el.open) { openPart = id; el.parentNode && el.parentNode.querySelectorAll(':scope > .bd-part').forEach((x) => { if (x !== el) x.open = false; }); } else if (openPart === id) openPart = '';
      } }, [h('summary', {}, [h('span', { class: 'bd-ic', 'aria-hidden': 'true' }, ic), h('span', { class: 'bd-tt' }, [h('b', {}, title), s])]), h('div', { class: 'bd-in' }, kids)]);
      return el;
    };

    // ── estilo e cor dos painéis: um geral e, se quiser, um diferente por painel ──
    const lookBox = h('div');
    const drawLook = () => {
      const A = PS.ACCENTS.find((x) => x[0] === (b.panelAccent || 'roxo'));
      const own = Object.keys(b.panelOwn).length;
      const sel = (type, key, opts) => h('select', { class: 'inp inp-sm', 'aria-label': `${key === 'look' ? 'Estilo' : 'Cor'}: ${NAMES[type].replace(/^\S+\s/, '')}`, onchange: (e) => {
        const o = Object.assign({}, b.panelOwn[type]); if (e.target.value) o[key] = e.target.value; else delete o[key];
        if (Object.keys(o).length) b.panelOwn[type] = o; else delete b.panelOwn[type];
        e.target.classList.toggle('on', !!e.target.value); sum();
      } }, [h('option', { value: '' }, key === 'look' ? 'Estilo geral' : 'Cor geral'), ...opts.map(([v, l]) => h('option', { value: v, selected: (b.panelOwn[type] || {})[key] === v }, l))]);
      lookBox.replaceChildren(
        K.lookPicker(b.panelLook, A, (k) => { b.panelLook = k; drawLook(); sum(); }),
        h('div', { class: 'plk-bar' }, K.accentPicker(b.panelAccent, (k) => { b.panelAccent = k; drawLook(); sum(); }, true)),
        h('details', { class: 'set-more bd-own', open: own > 0 }, [
          h('summary', {}, `Estilo ou cor diferente em algum painel${own ? ` (${own})` : ''}`),
          h('div', { class: 'bd-rows' }, B.PANELS.map((t) => h('div', { class: 'bd-row' }, [h('span', {}, NAMES[t]), sel(t, 'look', PS.LOOKS), sel(t, 'accent', PS.ACCENTS)])))]));
    };
    drawLook();

    const gov = b.cover.governanca;
    const c = b.compare, sc = b.scoreShow;
    const TOPO = [['free', '✋ Livre'], ['tree', '🗺️ Detalhado'], ['compact', '▦ Compacto']], topo = () => (b.topologyStyle === 'detailed' ? 'tree' : b.topologyStyle);
    const TONES = [['auto', '🟢🔴 Verde melhorou, vermelho piorou'], ['flat', 'Uma cor só']];
    const on = (o, m) => Object.entries(m).filter(([k]) => o[k]).map(([, l]) => l).join(', ') || 'nada marcado';
    return [h('div', { class: 'bd-parts' }, [
      part('look', '🎨', 'Aparência dos painéis', () => `${text(PS.LOOKS, b.panelLook)}${b.panelAccent ? ' · ' + text(PS.ACCENTS, b.panelAccent) : ''}${Object.keys(b.panelOwn).length ? ` · ${Object.keys(b.panelOwn).length} ${Object.keys(b.panelOwn).length > 1 ? 'painéis' : 'painel'} à parte` : ''}`,
        [lookBox, help('Vale para os painéis que entrarem daqui em diante; os que já estão nos books não mudam.')]),
      part('compare', '📈', 'Comparativo mensal', () => `${text(BT.blocks.compareOrders, c.order)} · ${on(c, { showKpis: 'totais', showChart: 'gráfico', showTable: 'variação', showChanges: 'entradas e saídas' })}`, [
        list('Mostrar', [sw(c, 'showKpis', 'Totais no topo'), sw(c, 'showChart', 'Gráfico'), sw(c, 'showTable', 'Lista de variação'), sw(c, 'showChanges', 'O que entrou e saiu'), sw(c, 'groupMenu', 'Separado por menu do book')]),
        list('Esconder', [sw(b, 'compareHideUnchanged', 'Itens sem mudança'), sw(c, 'hideIfNoDiff', 'O comparativo inteiro', 'quando nada mudou no mês')]),
        pick('Ordem', BT.blocks.compareOrders, c.order, (v) => (c.order = v)),
        pick('Cores', TONES, c.tones, (v) => (c.tones = v)),
        help('Só aparece quando existe o book do mês anterior.')]),
      part('score', '🛡️', 'Cloud Security Score', () => on(sc, { recs: 'recomendações', alerts: 'problemas', compare: 'mês passado', evolution: 'evolução' }).replace(/^./, (x) => x.toUpperCase()), [
        list('Mostrar', [sw(sc, 'recs', 'Recomendações'), sw(sc, 'alerts', 'Problemas e alertas'), sw(sc, 'compare', 'Comparação com o mês passado'), sw(sc, 'evolution', 'Gráfico de evolução')]),
        help('A comparação e a evolução precisam da pontuação de um mês anterior.')]),
      part('topo', '🗺️', 'Topologia de rede', () => text(TOPO, topo()), [pick('Estilo', TOPO, topo(), (v) => (b.topologyStyle = v))]),
      part('cover', '📘', 'Capa e governança', () => [gov.codigo, gov.classificacao, b.cover.mostrarSumario ? 'com sumário' : 'sem sumário'].filter(Boolean).join(' · '), [
        h('div', { class: 'fg fg4' }, B.GOV.map(([k, l]) => h('div', { class: 'fd' }, [h('label', { for: `${name}-gov-${k}` }, l), h('input', { id: `${name}-gov-${k}`, class: 'inp inp-sm', maxlength: 120, value: gov[k] || '', oninput: (e) => { gov[k] = e.target.value; sum(); } })]))),
        list('Capa', [sw(b.cover, 'mostrarSumario', 'Sumário depois da capa')]),
        help('Já vem preenchido nos books novos; em cada book dá para mudar.')])
    ])];
  }

  /** ⚙️ Usuário › 📊 Indicadores e capa */
  function render() {
    const box = document.getElementById('set-bookdef'); if (!box) return;
    const D = BT.data.defaults, own = !!BT.auth.myBookDefaults();
    const b = B.merge(D.blocks());
    const admin = BT.api.local ? 'Aplicativo' : 'Administrador';
    box.replaceChildren(h('div', { class: 'card set-card' }, [
      h('div', { class: 'subt', style: { marginTop: 0 } }, '📊 Indicadores e capa'),
      help('O que já vem escolhido nos books que você criar.' + (BT.auth.user ? '' : ' Sem login, fica salvo neste navegador.')),
      h('div', { class: 'db-pill ' + (own ? 'warn' : 'ok'), style: { margin: '8px 0' }, title: `O padrão da equipe fica em ${admin} › Padrões da equipe` }, own ? '✏️ Usando os seus padrões' : '👥 Usando o padrão da equipe. Mude e salve para ter o seu'),
      ...form(b, 'bdu'),
      BT.ui.opt.saveBar(async () => { await BT.auth.saveBookDefaults(B.clean(b)); BT.ui.toast('Seus padrões foram salvos ✓ — valem para os próximos books', { type: 'ok' }); render(); }, { extra: [
        h('button', { type: 'button', class: 'btn btn-ghost btn-sm', disabled: !own, title: own ? 'Apaga os seus padrões e usa o padrão da equipe' : 'Você já está usando o padrão da equipe', onclick: async () => {
          if (!(await BT.ui.modal.confirm('Apagar os seus padrões de indicadores e capa e voltar a usar o padrão da equipe?', { okText: 'Redefinir', title: '↺ Redefinir' }))) return;
          try { await BT.auth.saveBookDefaults(null); BT.ui.toast('Redefinido: usando o padrão da equipe ✓', { type: 'ok' }); render(); } catch (e) { BT.ui.toast(e.message, { type: 'err' }); }
        } }, '↺ Usar o da equipe')] })
    ]));
  }

  BT.editor = BT.editor || {};
  BT.editor.bookDefaults = { form, render };
})(window.BT);
