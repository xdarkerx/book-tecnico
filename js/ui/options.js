/* ═══ Peças padrão de formulário (mesmo visual no Sincronizar, Conexões, Configurações e editores de bloco) ═══
 * Use estas peças em vez de montar o HTML na mão — assim tudo fica igual e muda num lugar só.
 *
 * section(título, itens)     título pequeno em cima e os itens embaixo (sem grade: slider, campos, textos)
 * group(título, itens)       igual, com os itens em grade que estica até o fim da linha (máx. 4 por linha)
 * check(on, rótulo, fn)      botão de opção que liga/desliga (.cp)          → fn(ligado, evento)
 * radios(opções, atual, fn)  botões de escolha única (.cp)                  → fn(valor)
 * choice(opções, atual, fn)  botões de escolha única maiores (abas, tipo de gráfico, tom)
 * toggle(on, rótulo, fn)     chave liga/desliga (.switch) para opções soltas → fn(ligado, evento)
 * field(rótulo, input)       campo com rótulo, do mesmo tamanho dos botões da grade
 * saveBar(fn, {...})         rodapé "💾 Salvar" do cartão (mensagem e botões extras à esquerda)
 * busy(botão, fn)            trava o botão e mostra ⏳ enquanto a ação roda; erro vira aviso na tela
 * Os elementos de check/toggle trazem .input (o <input> de verdade), para ler ou travar depois.
 */
(function (BT) {
  const h = BT.h;
  let seq = 0;
  const box = (cls, type, checked, label, onchange, attrs) => {
    const input = h('input', Object.assign({ type, checked: !!checked, onchange: onchange ? (e) => onchange(e.target.checked, e) : null }, attrs || {}));
    const el = h('label', { class: cls }, [input, label]);
    el.input = input;
    return el;
  };
  const O = BT.ui.opt = {
    section(title, kids) {
      return h('div', { class: 'opt-group' }, [title ? h('div', { class: 'src-row-lbl' }, title) : null, ...[].concat(kids)]);
    },
    group(title, kids, after) {
      return O.section(title, [h('div', { class: 'src-grid' }, kids), ...(after || [])]);
    },
    check: (checked, label, onchange, attrs) => box('cp', 'checkbox', checked, label, onchange, attrs),
    toggle: (checked, label, onchange, attrs) => box('switch', 'checkbox', checked, label, onchange, attrs),
    radios(options, cur, onchange, name) {
      const nm = name || 'opt-r' + (++seq);
      return options.map(([v, l, attrs]) => box('cp', 'radio', cur === v, l, () => onchange(v), Object.assign({ name: nm }, attrs || {})));
    },
    choice(options, cur, onPick, { tabs = false, label } = {}) {
      const row = h('div', { class: 'tone-row', role: tabs ? 'tablist' : 'group', 'aria-label': label || null });
      const mark = (v) => row.querySelectorAll('button').forEach((b) => { const on = b.dataset.v === String(v); b.classList.toggle('on', on); b.setAttribute(tabs ? 'aria-selected' : 'aria-pressed', String(on)); });
      options.forEach(([v, l]) => row.appendChild(h('button', { type: 'button', role: tabs ? 'tab' : null, 'data-v': String(v), onclick: () => { mark(v); onPick(v); } }, l)));
      mark(cur);
      return row;
    },
    field(label, input) { return h('label', { class: 'opt-field' }, [h('span', {}, label), input]); },
    async busy(btn, fn) {
      if (btn.disabled) return;
      const txt = btn.textContent;
      btn.disabled = true; btn.textContent = '⏳ ' + txt.replace(/^[^\p{L}\p{N}]+\s/u, ''); // troca o ícone do botão pela ampulheta
      try { await fn(); } catch (e) { BT.ui.toast(e.message, { type: 'err', ms: 7000 }); } finally { btn.disabled = false; if (btn.textContent.startsWith('⏳')) btn.textContent = txt; }
    },
    saveBar(onSave, { label = '💾 Salvar', msg = null, extra = [] } = {}) {
      const btn = h('button', { type: 'button', class: 'btn btn-primary btn-sm', onclick: () => O.busy(btn, onSave) }, label);
      return h('div', { class: 'set-foot' }, [msg ? h('div', { class: 'set-msg' }, msg) : null, ...extra, btn]);
    }
  };
})(window.BT);
