/* ═══ Preferências da interface (⚙️ Configurações › Preferências) ═══
 * Só para a pessoa: tamanho da tela (tela menor = itens mais unidos; tela grande = área larga e texto maior;
 * sem escolha, decide pela largura do monitor), animações,
 * aviso ao excluir bloco (padrão: sempre avisa; skipDeleteConfirm desliga) e o que abrir ao entrar. Ficam no navegador e, com login, no usuário.
 * Aplicadas como atributos no <html> (data-density, data-text, data-width, data-motion); o head.html
 * já aplica antes de pintar a página. CSS: css/base/ui-prefs.css.
 */
(function (BT) {
  const KEY = 'bt-ui';
  const DEF = { screen: 'auto', motion: 'normal', skipDeleteConfirm: false, startView: 'clients' };
  const OPTS = { screen: ['auto', 'small', 'large'], motion: ['normal', 'reduce'], startView: ['clients', 'last'] };
  // o que cada tamanho de tela liga (atributos usados pelo css/base/ui-prefs.css); mesma regra no html/head.html
  const LOOK = { small: { density: 'compact' }, large: { width: 'wide', text: 'large' } };
  const autoScreen = () => { try { return (window.screen && window.screen.width >= 1680) ? 'large' : 'small'; } catch (e) { return 'small'; } };
  const screenOf = (v) => (v === 'small' || v === 'large' ? v : autoScreen());
  const clean = (p) => {
    const out = {};
    Object.entries(p || {}).forEach(([k, v]) => { if (OPTS[k] ? OPTS[k].includes(v) : k === 'skipDeleteConfirm' && typeof v === 'boolean') out[k] = v; });
    return out;
  };
  const local = () => { try { return clean(JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { return {}; } };
  let cur = Object.assign({}, DEF, local());

  function apply() {
    const el = document.documentElement;
    const look = Object.assign({ motion: cur.motion === 'reduce' ? 'reduce' : '' }, LOOK[screenOf(cur.screen)]);
    ['density', 'text', 'width', 'motion'].forEach((k) => { if (look[k]) el.dataset[k] = look[k]; else delete el.dataset[k]; });
  }
  /** Muda uma ou mais preferências. Com login, também no usuário (acompanha a pessoa em qualquer computador). */
  function set(patch, { remote = true } = {}) {
    cur = Object.assign({}, cur, clean(patch));
    const diff = Object.fromEntries(Object.entries(cur).filter(([k, v]) => DEF[k] !== v));
    try { if (Object.keys(diff).length) localStorage.setItem(KEY, JSON.stringify(diff)); else localStorage.removeItem(KEY); } catch (e) { /* modo privado */ }
    apply();
    if (remote && BT.api && BT.api.mode === 'server' && BT.auth && BT.auth.user && BT.api.savePrefs) BT.api.savePrefs({ ui: diff }).catch(() => {});
    if (BT.emit) BT.emit('ui:prefs', cur);
  }
  /** Preferências salvas no usuário (login): valem sobre as do navegador. */
  function fromUser(p) { if (p && typeof p === 'object') { cur = Object.assign({}, DEF, clean(p)); set({}, { remote: false }); } }
  const get = (k) => (k ? cur[k] : Object.assign({}, cur));
  function reset() { cur = Object.assign({}, DEF); set({}); }

  BT.ui.prefs = { get, set, reset, fromUser, apply, DEF, screenOf };
  apply();
})(window.BT);
