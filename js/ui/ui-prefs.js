/* ═══ Preferências da interface (⚙️ Configurações › Preferências) ═══
 * Só para a pessoa: densidade, tamanho do texto, largura da área de edição, animações,
 * confirmação ao excluir bloco e o que abrir ao entrar. Ficam no navegador e, com login, no usuário.
 * Aplicadas como atributos no <html> (data-density, data-text, data-width, data-motion); o head.html
 * já aplica antes de pintar a página. CSS: css/base/ui-prefs.css.
 */
(function (BT) {
  const KEY = 'bt-ui';
  const DEF = { density: 'normal', text: 'normal', width: 'normal', motion: 'normal', confirmDelete: false, startView: 'clients' };
  const OPTS = { density: ['normal', 'compact'], text: ['normal', 'large'], width: ['normal', 'wide'], motion: ['normal', 'reduce'], startView: ['clients', 'last'] };
  const clean = (p) => {
    const out = {};
    Object.entries(p || {}).forEach(([k, v]) => { if (OPTS[k] ? OPTS[k].includes(v) : k === 'confirmDelete' && typeof v === 'boolean') out[k] = v; });
    return out;
  };
  const local = () => { try { return clean(JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { return {}; } };
  let cur = Object.assign({}, DEF, local());

  function apply() {
    const el = document.documentElement;
    ['density', 'text', 'width', 'motion'].forEach((k) => { if (cur[k] === DEF[k]) delete el.dataset[k]; else el.dataset[k] = cur[k]; });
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

  BT.ui.prefs = { get, set, reset, fromUser, apply, DEF };
  apply();
})(window.BT);
