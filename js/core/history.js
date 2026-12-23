/* ═══ Desfazer / refazer no editor inteiro (Ctrl+Z, Ctrl+Shift+Z ou Ctrl+Y) ═══
 * Cada mudança no book vira um passo: mudanças de estrutura (bloco excluído, seção movida…) na hora,
 * digitação quando a pessoa para de digitar (700 ms). Guarda até 100 passos por book aberto.
 * Para não gastar memória com imagens, cada passo guarda os blocos como texto e reaproveita o texto
 * dos blocos que não mudaram desde o passo anterior (o navegador guarda uma cópia só).
 * Dentro de um campo de texto, Ctrl+Z continua sendo o do campo.
 */
(function (BT) {
  const MAX = 100, IDLE = 700;
  const S = () => BT.store;
  let undo = [], redo = [];
  let base = null;            // foto do book depois do último passo
  let timer = null, pendingLabel = '';
  let restoring = false;

  const LABELS = {
    'panel-look': 'estilo dos painéis',
    'add-group': 'criar menu', 'update-group': 'alterar menu', 'remove-group': 'excluir menu', 'move-group': 'mover menu', 'restore-group': 'restaurar menu',
    'add-section': 'criar seção', 'update-section': 'alterar seção', 'remove-section': 'excluir seção', 'dup-section': 'duplicar seção', 'move-section': 'mover seção', 'restore-section': 'restaurar seção',
    'add-block': 'adicionar bloco', 'remove-block': 'excluir bloco', 'dup-block': 'duplicar bloco', 'move-block': 'mover bloco', 'restore-block': 'restaurar bloco',
    rename: 'renomear', import: 'importar dados', sync: 'sincronizar', version: 'restaurar versão', edit: 'edição'
  };
  const label = (reason) => LABELS[reason] || 'edição';

  /** Foto do book: tudo menos a tela aberta e a hora de gravação. Os blocos ficam separados para reaproveitar. */
  function snap(prev) {
    const st = S().state;
    const prevBlocks = new Map();
    if (prev) prev.ids.forEach((id, i) => prevBlocks.set(id, prev.blocks[i]));
    const blocks = [], ids = [];
    const groups = (st.groups || []).map((g) => Object.assign({}, g, { collapsed: undefined }, {
      sections: (g.sections || []).map((s) => Object.assign({}, s, {
        blocks: (s.blocks || []).map((b) => {
          const txt = JSON.stringify(b), old = prevBlocks.get(b.id);
          blocks.push(old === txt ? old : txt); ids.push(b.id);
          return blocks.length - 1;
        })
      }))
    }));
    const rest = {};
    Object.keys(st).forEach((k) => { if (k !== 'groups' && k !== 'ui' && k !== 'savedAt') rest[k] = st[k]; });
    return { rest: JSON.stringify(rest), skel: JSON.stringify(groups), blocks, ids, route: st.ui && st.ui.route };
  }
  const same = (a, b) => a && b && a.rest === b.rest && a.skel === b.skel && a.blocks.length === b.blocks.length && a.blocks.every((x, i) => x === b.blocks[i]);

  function apply(sn) {
    const st = S().state;
    const rest = JSON.parse(sn.rest);
    Object.keys(st).forEach((k) => { if (k !== 'groups' && k !== 'ui' && k !== 'savedAt' && !(k in rest)) delete st[k]; });
    Object.assign(st, rest);
    const fold = new Map((st.groups || []).map((g) => [g.id, g.collapsed])); // menu recolhido/aberto é da tela, não volta
    st.groups = JSON.parse(sn.skel).map((g) => Object.assign(g, { collapsed: !!fold.get(g.id) }, { sections: g.sections.map((s) => Object.assign(s, { blocks: s.blocks.map((i) => JSON.parse(sn.blocks[i])) })) }));
  }

  /** Grava agora o passo pendente (se o book mudou desde a última foto). */
  function capture(reason) {
    clearTimeout(timer); timer = null;
    if (!base || restoring || !S().state) return false;
    const cur = snap(base);
    if (same(cur, base)) { pendingLabel = ''; return false; }
    undo.push({ snap: base, label: label(reason || pendingLabel) });
    if (undo.length > MAX) undo.shift();
    redo = [];
    base = cur; pendingLabel = '';
    changed();
    return true;
  }

  const changed = () => BT.emit('history:change', H.info());

  const H = {
    /** Book aberto (ou trocado): começa um histórico novo. */
    reset() { clearTimeout(timer); timer = null; undo = []; redo = []; pendingLabel = ''; base = S().state ? snap(null) : null; changed(); },
    /** Chamado pelo store a cada mudança. structural = grava o passo já; senão espera parar de digitar. */
    note(reason, structural) {
      if (restoring || !base || reason === 'collapse' || reason === 'load') return;
      if (structural) { capture(reason); return; }
      if (!pendingLabel) pendingLabel = reason || 'edit';
      clearTimeout(timer); timer = setTimeout(() => capture(), IDLE);
    },
    /** Antes de uma mudança de estrutura: fecha a digitação pendente como um passo separado. */
    flush() { if (timer) capture(); },
    /** Trocar o book por outro estado inteiro (restaurar uma versão) também é um passo que dá para desfazer. */
    get busy() { return restoring; },
    undo() { return step(undo, redo, 'Desfeito'); },
    redo() { return step(redo, undo, 'Refeito'); },
    info() { return { canUndo: undo.length > 0, canRedo: redo.length > 0, undoLabel: undo.length ? undo[undo.length - 1].label : '', redoLabel: redo.length ? redo[redo.length - 1].label : '' }; },
    _snap: snap, _same: same
  };

  function step(from, to, verb) {
    if (S().readOnly) { BT.ui && BT.ui.toast && BT.ui.toast('Book aberto só para leitura: nada para desfazer.'); return false; }
    // só a digitação pendente vira passo aqui. Um ajuste que um bloco faz sozinho ao aparecer na tela (sem
    // touch) não conta como edição: antes ele virava um passo novo e apagava o que dava para refazer.
    if (timer) capture();
    if (!from.length) return false;
    const it = from.pop();
    to.push({ snap: base, label: it.label });
    restoring = true;
    try {
      apply(it.snap);
      S().commit(null, 'history');   // redesenha já (os blocos podem completar o próprio conteúdo ao aparecer)
    } finally {
      base = snap(it.snap);          // a foto é tirada depois do redesenho, com esses ajustes incluídos
      restoring = false;
    }
    changed();
    if (BT.ui && BT.ui.toast) BT.ui.toast(`${verb === 'Desfeito' ? '↶' : '↷'} ${verb}: ${it.label}`, { ms: 2200 });
    return true;
  }

  // Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y fora dos campos de texto e de janelas abertas
  if (typeof document !== 'undefined') document.addEventListener('keydown', (e) => {
    const mod = e.ctrlKey || e.metaKey;
    if (!mod || e.altKey || e.defaultPrevented) return;
    const k = e.key.toLowerCase();
    if (k !== 'z' && k !== 'y') return;
    const t = e.target;
    if (t && (/^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName) || t.isContentEditable)) return;
    if (document.querySelector('.modal-wrap') || !S() || !S().sessionId) return;
    if (BT.editor && BT.editor.nav && BT.editor.nav.isOpen()) return;
    if (document.querySelector('.pv.on')) return; // pré-visualização aberta
    e.preventDefault();
    if (k === 'y' || e.shiftKey) H.redo(); else H.undo();
  });

  BT.history = H;
})(window.BT);
