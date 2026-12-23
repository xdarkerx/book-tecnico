/* ═══ ⚙️ Administrador › Logs e auditoria ═══
 * Abas: Requisições HTTP · Banco de dados · Demais informações · Auditoria.
 * Filtros: período, texto e limite de linhas (vale para a tela e o CSV); HTTP pode esconder os "sinais de vida".
 * Retenção de cada tipo ajustável (dias). Exporta CSV com tudo o que a consulta trouxe.
 * Servidor: server/logs.js (arquivos diários em data/logs).
 */
(function (BT) {
  const h = BT.h;
  const $ = (id) => document.getElementById(id);
  const TABS = [['http', '🌐 Requisições HTTP'], ['db', '💾 Banco de dados'], ['app', 'ℹ️ Demais informações'], ['audit', '🛡️ Auditoria']];
  const RANGES = [[3600000, 'Última hora'], [86400000, 'Últimas 24 h'], [7 * 86400000, 'Últimos 7 dias'], [30 * 86400000, 'Últimos 30 dias'], [90 * 86400000, 'Últimos 90 dias']];
  const LIMITS = [100, 500, 1000, 5000, 20000, 50000];
  const SHOW_MAX = 2000; // linhas desenhadas na tabela (o CSV leva todas)
  let kind = 'audit', range = 86400000, q = '', hideBeats = true, onlyErr = false, rows = [], limit = 1000, turn = 0;

  const ts = (t) => new Date(t).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const COLS = {
    http: [['Quando', (e) => ts(e.t)], ['Método', (e) => e.method], ['Caminho', (e) => e.path, 'mono wrap'], ['Status', (e) => h('span', { class: 'lg-st s' + String(e.status)[0] }, String(e.status))], ['Tempo', (e) => e.ms + ' ms'], ['Usuário', (e) => e.user || '—'], ['IP', (e) => e.ip || '', 'mono']],
    db: [['Quando', (e) => ts(e.t)], ['Operação', (e) => e.op, 'mono'], ['Alvo', (e) => e.target, 'mono wrap'], ['Banco', (e) => e.backend], ['Tempo', (e) => e.ms + ' ms'], ['Resultado', (e) => (e.ok ? h('span', { class: 'lg-st s2' }, 'ok') : h('span', { class: 'lg-st s5', title: e.error }, 'erro: ' + e.error))], ['Usuário', (e) => e.user || '—']],
    app: [['Quando', (e) => ts(e.t)], ['Nível', (e) => h('span', { class: 'lg-lv ' + e.level }, e.level)], ['Mensagem', (e) => [e.msg, e.data && e.data.stack ? h('pre', { class: 'lg-pre' }, e.data.stack) : null], 'wrap'], ['Usuário', (e) => e.user || '—']],
    audit: [['Quando', (e) => ts(e.t)], ['Ação', (e) => h('span', { class: 'lg-act' }, e.action)], ['O que aconteceu', (e) => e.msg, 'wrap'], ['Quem', (e) => e.user || (e.data && e.data.by) || '—'], ['IP', (e) => e.ip || (e.data && e.data.ip) || '', 'mono']]
  };

  async function render() {
    const box = $('set-logs'); box.innerHTML = '';
    const table = h('div', { class: 'acc-table-wrap lg-wrap' });
    const count = h('span', { class: 'muted' });
    const load = async () => {
      table.innerHTML = ''; table.appendChild(h('div', { class: 'st-empty' }, 'Carregando…'));
      const mine = ++turn; // digitando rápido ou trocando de aba: só a última consulta escreve na tela
      let got;
      try { got = await BT.api.logs(kind, Object.assign({ from: Date.now() - range, q, limit }, kind === 'http' && hideBeats ? { beats: 0 } : {}, onlyErr && kind !== 'audit' ? { err: 1 } : {})); }
      catch (e) { if (mine === turn) { rows = []; count.textContent = ''; table.innerHTML = ''; table.appendChild(h('div', { class: 'db-result err' }, e.message)); } return; }
      if (mine !== turn) return;
      rows = got;
      count.textContent = `${rows.length.toLocaleString('pt-BR')} registro(s)${rows.length >= limit ? ' (chegou ao limite — aumente o limite ou refine o filtro)' : ''}${rows.length > SHOW_MAX ? ` · tabela mostra os ${SHOW_MAX} mais recentes, o CSV leva todos` : ''}`;
      table.innerHTML = '';
      if (!rows.length) { table.appendChild(h('div', { class: 'st-empty' }, 'Nenhum registro no período.')); return; }
      const cols = COLS[kind];
      table.appendChild(h('table', { class: 'acc-table lg-table' }, [
        h('thead', {}, h('tr', {}, cols.map((c) => h('th', {}, c[0])))),
        h('tbody', {}, rows.slice(0, SHOW_MAX).map((e) => h('tr', {}, cols.map((c) => h('td', { class: c[2] || '' }, [].concat(c[1](e)))))))
      ]));
    };
    let timer = null;
    // retenção: por quanto tempo cada tipo fica guardado (o que passar disso é apagado na limpeza a cada 6 h)
    const NAMES = [['http', 'Requisições HTTP'], ['db', 'Banco de dados'], ['app', 'Demais informações'], ['audit', 'Auditoria']];
    const helpEl = h('div', { class: 'set-help' }, 'Guardados em data/logs (um arquivo por dia). Senhas e tokens nunca são registrados.');
    const retBox = h('details', { class: 'lg-ret' });
    (async () => {
      let R; try { R = await BT.api.logRetention(); } catch (e) { return; }
      const human = (d) => (d % 365 === 0 ? (d === 365 ? '1 ano' : `${d / 365} anos`) : d === 1 ? '1 dia' : `${d} dias`);
      helpEl.textContent = `Guardados em data/logs (um arquivo por dia): ${NAMES.map(([k, n]) => `${n.toLowerCase()} ${human(R.days[k])}`).join(', ')}. Senhas e tokens nunca são registrados.`;
      const inputs = {};
      retBox.replaceChildren(
        h('summary', {}, '⏳ Por quanto tempo guardar os logs'),
        h('div', { class: 'lg-ret-grid' }, NAMES.map(([k, n]) => h('label', { class: 'fd' }, [h('span', {}, `${n} (dias)`),
          inputs[k] = h('input', { class: 'inp inp-sm', type: 'number', min: R.min[k], max: R.max, step: 1, value: R.days[k] })]))),
        h('div', { class: 'set-help' }, `O que passar do prazo é apagado na limpeza automática (a cada 6 horas). Auditoria: no mínimo ${R.min.audit} dias; máximo ${R.max} dias (10 anos). Padrão: ${R.defaults.http} dias e auditoria ${R.defaults.audit}.`),
        h('div', { class: 'lg-ret-act' }, [h('button', { class: 'btn btn-primary btn-sm', onclick: async () => {
          const days = Object.fromEntries(NAMES.map(([k]) => [k, Number(inputs[k].value)]));
          try { await BT.api.saveLogRetention(days); BT.ui.toast('Retenção dos logs salva ✓', { type: 'ok' }); render(); } catch (e) { BT.ui.toast(e.message, { type: 'err' }); }
        } }, 'Salvar retenção')]));
    })();
    const tabs = BT.ui.opt.choice(TABS, kind, (k) => { kind = k; render(); }, { tabs: true, label: 'Tipo de log' });
    box.appendChild(h('div', { class: 'card set-card' }, [
      h('div', { class: 'subt', style: { marginTop: 0 } }, '📜 Logs e auditoria'),
      helpEl,
      retBox,
      tabs,
      h('div', { class: 'tr-tools' }, [
        h('input', { class: 'inp inp-sm', type: 'search', value: q, placeholder: 'Filtrar (usuário, caminho, cliente, GUID…)', 'aria-label': 'Filtrar logs', oninput: (e) => { q = e.target.value; clearTimeout(timer); timer = setTimeout(load, 350); } }),
        h('select', { class: 'inp inp-sm', 'aria-label': 'Período', onchange: (e) => { range = Number(e.target.value); load(); } }, RANGES.map(([v, l]) => h('option', { value: v, selected: v === range }, l))),
        h('select', { class: 'inp inp-sm', 'aria-label': 'Limite de linhas', title: 'Quantos registros trazer (os mais recentes primeiro). Vale para a tabela e para o CSV.', onchange: (e) => { limit = Number(e.target.value); load(); } }, LIMITS.map((v) => h('option', { value: v, selected: v === limit }, `Até ${v.toLocaleString('pt-BR')} linhas`))),
        kind === 'http' ? BT.ui.opt.toggle(hideBeats, 'Ocultar sinais de vida', (on) => { hideBeats = on; load(); }) : null,
        kind !== 'audit' ? BT.ui.opt.toggle(onlyErr, '⚠️ Só erros', (on) => { onlyErr = on; load(); }) : null,
        h('button', { class: 'btn btn-ghost btn-sm', onclick: load }, '↻ Atualizar'),
        h('button', { class: 'btn btn-ghost btn-sm', title: 'Exporta todos os registros da consulta (período, filtro e limite escolhidos)', onclick: csv }, '⬇ Exportar CSV'),
        count
      ]),
      table
    ]));
    load();
  }

  function csv() {
    if (!rows.length) return BT.ui.toast('Nada para exportar.');
    const keys = [...new Set(rows.flatMap((e) => Object.keys(e)))];
    const cell = BT.core.utils.csvCell;
    const out = [keys.join(';'), ...rows.map((e) => keys.map((k) => cell(k === 't' ? new Date(e.t).toISOString() : e[k])).join(';'))].join('\n');
    BT.core.utils.download('\ufeff' + out, `book-tecnico-log-${kind}-${new Date().toISOString().slice(0, 10)}.csv`, 'text/csv;charset=utf-8');
  }

  BT.editor.logs = { render };
})(window.BT);
