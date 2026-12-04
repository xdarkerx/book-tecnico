/* ═══ Controle deslizante de nível (severidades do Zabbix, das vulnerabilidades e riscos de segurança) ═══
 * levels: [[valor, rótulo, cor]] do MAIS grave para o MENOS grave — use as escalas de BT.data.levels.LEVELS.
 * A posição escolhida é o nível mínimo: entram ele e todos os mais graves (ex.: "Média" = Desastre + Alta + Média).
 * selected: valores marcados hoje (a posição inicial é o menos grave deles). onChange(valores) a cada mudança.
 */
(function (BT) {
  const h = BT.h;
  let seq = 0;

  BT.ui.levelSlider = function ({ levels, selected, onChange, label = 'Nível mínimo' }) {
    const n = levels.length;
    const has = (v) => (selected || []).some((s) => String(s) === String(v));
    let idx = levels.reduce((acc, [v], i) => (has(v) ? i : acc), -1);
    if (idx < 0) idx = Math.min(1, n - 1);
    const id = 'lvl-' + (++seq);
    const values = () => levels.slice(0, idx + 1).map(([v]) => v);
    const now = h('b', { class: 'lvl-now' });
    const which = h('span', { class: 'lvl-which' });
    const range = h('input', { type: 'range', id, min: 0, max: n - 1, step: 1, value: idx, 'aria-valuetext': '',
      oninput: (e) => set(Number(e.target.value)) });
    const ticks = levels.map(([v, l, color], i) => {
      const b = h('button', { type: 'button', class: 'lvl-tick', onclick: () => set(i), title: 'A partir de ' + l }, [h('span', { class: 'lvl-dot' }), h('span', { class: 'lvl-txt' }, l)]);
      b.style.setProperty('--lv', color || 'var(--p)'); // h() não aplica variáveis CSS pelo objeto style
      return b;
    });
    const wrap = h('div', { class: 'lvl-slider' }, [
      h('div', { class: 'lvl-head' }, [h('label', { for: id }, label + ': '), now, which]),
      h('div', { class: 'lvl-track' }, [range]),
      h('div', { class: 'lvl-ticks' }, ticks)]);
    wrap.style.setProperty('--n', n);
    function draw() {
      range.value = idx;
      const cur = levels[idx];
      now.textContent = cur[1];
      now.style.color = cur[2] || '';
      which.textContent = idx === 0 ? ' — só este nível' : idx === n - 1 ? ' — todos os níveis' : ' — e os mais graves';
      range.setAttribute('aria-valuetext', `${cur[1]}: entram ${levels.slice(0, idx + 1).map((x) => x[1]).join(', ')}`);
      range.style.setProperty('--fill', (n > 1 ? (idx / (n - 1)) * 100 : 100) + '%');
      ticks.forEach((t, i) => t.classList.toggle('on', i <= idx));
    }
    function set(i) { idx = Math.max(0, Math.min(n - 1, i)); draw(); onChange && onChange(values()); }
    draw();
    wrap.values = values;
    return wrap;
  };
})(window.BT);
