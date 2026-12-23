/* ═══ Book aberto: identificação, cookie, cópia de segurança ═══
 * Um book = cliente + ano + mês + time (meta.area)  (id "cliente/ano/mes/area").
 *  - Conteúdo         → servidor (npm run dev) ou IndexedDB  — ver js/core/api.js
 *  - Book aberto/tela → URL (?cliente=…&ano=…&mes=…&area=…) + cookie 'bt_book' / 'bt_route'
 *  - Cópia síncrona   → localStorage ao recarregar/fechar (protege o que acabou de ser digitado)
 * Cookies têm ~4 KB: guardam só a identificação; o conteúdo vai para o servidor.
 */
(function (BT) {
  const BACKUP = 'book-tecnico:backup';
  const PTR = 'book-tecnico:pointer';
  const MONTHS = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
  const AREAS = ['InfraCloud', 'Network', 'Backup', 'Banco de Dados', 'Segurança', 'Aplicações / Middleware', 'Monitoramento'];

  const cookie = {
    get(name) { const m = document.cookie.match(new RegExp('(?:^|; )' + name + '=([^;]*)')); return m ? decodeURIComponent(m[1]) : ''; },
    set(name, value, days = 365) { try { document.cookie = `${name}=${encodeURIComponent(value)}; max-age=${days * 86400}; path=/; SameSite=Lax`; } catch (e) {} },
    del(name) { try { document.cookie = `${name}=; max-age=0; path=/`; } catch (e) {} }
  };
  const pointer = {
    get() {
      const id = cookie.get('bt_book');
      if (id) return { id, route: cookie.get('bt_route') };
      try { return JSON.parse(localStorage.getItem(PTR)) || {}; } catch (e) { return {}; }
    },
    set(id, route) {
      cookie.set('bt_book', id); if (route) cookie.set('bt_route', route);
      try { localStorage.setItem(PTR, JSON.stringify({ id, route })); } catch (e) {}
      remote.push({ book: id, route: route || '' });
    },
    clear() { cookie.del('bt_book'); cookie.del('bt_route'); try { localStorage.removeItem(PTR); } catch (e) {} remote.push({ book: '', route: '' }); }
  };

  /** Sessão do navegador também gravada no servidor (arquivos, SQLite ou MongoDB), além do cookie.
   *  Identificada pelo cookie 'bt_sid'. Se o cookie do book se perder, a sessão é recuperada do servidor. */
  const remote = {
    sid() {
      let s = cookie.get('bt_sid');
      if (!s) { s = 'sid' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10); cookie.set('bt_sid', s, 400); }
      return s;
    },
    _t: null, _last: null,
    push(data) {
      if (!BT.api || BT.api.mode !== 'server') return;
      remote._last = Object.assign({ url: location.pathname + location.search }, data);
      clearTimeout(remote._t);
      remote._t = setTimeout(() => BT.api.saveSession(remote.sid(), remote._last).catch(() => {}), 800);
    },
    async restore() {
      if (!BT.api || BT.api.mode !== 'server') return null;
      try {
        const s = await BT.api.getSession(remote.sid());
        if (s && s.book && !cookie.get('bt_book')) { cookie.set('bt_book', s.book); if (s.route) cookie.set('bt_route', s.route); }
        return s;
      } catch (e) { return null; }
    }
  };

  const PANEL_DATA = { 'vm-panel': ['vms'], 'object-storage': ['buckets'], 'backup-panel': ['policies', 'jobs'], 'storage-health': ['devices'], 'security-panel': ['items'], 'network-panel': ['nets'], 'indicator-panel': ['rows'] };
  /** Tira do bloco os números do mês (o título, as opções e o texto escrito à mão ficam). */
  function clearData(b, s) {
    const d = b.data || {};
    if (PANEL_DATA[b.type]) { PANEL_DATA[b.type].forEach((k) => (d[k] = [])); d.period = ''; }
    if (b.type === 'monitor') d.z = null;
    if (b.type === 'topology') d.model = { networks: [], hubs: [], links: [] };
    if (b.type === 'score') {
      (d.items || []).forEach((i) => { i.value = ''; i.detail = ''; });
      ['recs', 'alerts'].forEach((k) => { if (d[k]) d[k].rows = []; });
      ['history', 'compareWith', 'month'].forEach((k) => delete d[k]);
    }
    if (b.type === 'chart' && d.source !== 'table') (d.series || []).forEach((x) => (x.values = (x.values || []).map(() => '')));
    if (b.type === 'text' && d.auto) {
      const same = plain(d.html) === plain(d.auto); // ninguém mexeu no texto automático: sai, e a sincronização escreve o novo
      delete d.auto;
      if (same) { d.html = ''; delete s.autoText; }
    }
  }
  const plain = (x) => String(x || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();

  const S = {
    MONTHS, AREAS, cookie, pointer, remote,
    monthShort: (m) => (MONTHS[Number(m) - 1] || '—').slice(0, 3),
    label(m) { return `${m.cliente || 'Sem cliente'} · ${MONTHS[Number(m.mes) - 1] || '—'}/${m.ano || '—'}${m.area ? ' · ' + m.area : ''}`; },

    async get(id) {
      let st = await BT.api.getBook(id);
      try {
        const bk = JSON.parse(localStorage.getItem(BACKUP) || 'null');
        if (bk && bk.id === id && bk.state && (!st || (bk.state.savedAt || 0) > (st.savedAt || 0))) st = bk.state;
      } catch (e) {}
      return st;
    },
    async save(id, st) {
      st.savedAt = Date.now();
      const r = await BT.api.saveBook(id, st);
      if (r && r.reviewReopened) BT.emit('review:reopened', id); // aprovado e editado depois (regra do cliente)
      try { const bk = JSON.parse(localStorage.getItem(BACKUP) || 'null'); if (bk && bk.id === id) localStorage.removeItem(BACKUP); } catch (e) {}
    },
    backupNow(id, st) {
      if (!id || !st) return;
      st.savedAt = Date.now();
      try { localStorage.setItem(BACKUP, JSON.stringify({ id, state: st })); }
      catch (e) { /* cota estourada (muitas imagens): o salvamento normal cobre */ }
    },

    /** Cria um book. meta precisa de cliente, ano, mes, area. */
    async create(meta, base, templateId) {
      const k = BT.api.keyOf(meta);
      if (!k.cliente || !k.area || !/^\d{4}$/.test(k.ano)) throw new Error('Informe cliente, ano, mês e time.');
      const st = BT.store.migrate(base || BT.data.defaultTemplate());
      Object.assign(st.meta, meta);
      st.template = templateId || st.template || '';
      st.createdAt = Date.now();
      st.ui = st.ui && st.ui.route && st.ui.route !== 'cover' ? st.ui : { route: 'cover' };
      await S.save(k.id, st);
      return { id: k.id, state: st };
    },
    async remove(id) { await BT.api.deleteBook(id); if (pointer.get().id === id) pointer.clear(); },

    /** Copia um estado. mode 'structure' limpa planilhas, imagens e KPIs (mantém textos). */
    /** 'structure': só a estrutura e o que o técnico escreveu. Dados da sincronização e textos automáticos saem. */
    copyState(src, mode) {
      const st = BT.core.utils.clone(src);
      const ids = {};
      st.groups.forEach((g) => { g.id = BT.uid('grp'); g.sections.forEach((s) => { s.id = BT.uid('sec'); BT.blocks.deep(s.blocks).forEach((b) => {
        const id = BT.uid('blk'); ids[b.id] = id; b.id = id;
        if (b.type === 'compare') { b.data.prev = null; b.data.against = null; } // o comparativo é relativo ao mês do book
        if (mode !== 'structure') return;
        if (b.type === 'table') { b.data.rows = [b.data.columns.map(() => '')]; b.data.note = ''; }
        if (b.type === 'image') b.data.images = [];
        if (b.type === 'kpi') b.data.items.forEach((i) => (i.value = ''));
        clearData(b, s);
      }); }); });
      BT.core.utils.remapBlockRefs(st.groups.flatMap((g) => g.sections.flatMap((s) => BT.blocks.deep(s.blocks))), ids);
      if (st.meta && BT.data.defaults) BT.data.defaults.coverGov(st.meta); // original sem governança: a cópia já vem preenchida
      st.ui = { route: 'cover' };
      return st;
    }
  };
  try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch (e) {}
  BT.session = S;
})(window.BT);
