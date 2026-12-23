/* ═══ Utilitários gerais ═══ */
(function (BT) {
  const U = {};

  /** Escapa texto para HTML. */
  U.esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /** ID curto e único. */
  U.uid = (p = 'id') => p + '_' + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);

  /**
   * Cria elemento DOM: h('div', {class:'x', onclick: fn}, [filhos | texto])
   * Atributos iniciados com "on" viram listeners; "html" define innerHTML (já sanitizado!).
   */
  U.h = function h(tag, attrs, children) {
    const el = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v === undefined || v === null || v === false) continue;
        if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
        else if (k === 'html') el.innerHTML = v;
        else if (k === 'text') el.textContent = v;
        else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
        else if (k === 'dataset') Object.assign(el.dataset, v);
        else if (v === true) el.setAttribute(k, '');
        else el.setAttribute(k, String(v));
      }
    }
    const add = (c) => {
      if (c === null || c === undefined || c === false) return;
      if (Array.isArray(c)) return c.forEach(add);
      el.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
    };
    add(children);
    if (el.querySelector && el.classList && el.classList.contains('fd')) linkLabel(el);
    else if (el.classList && /(img-opts|score-fmt|ipn-from-row|cprow)/.test(el.className)) nameByNeighbor(el);
    return el;
  };
  /** Campo (.fd): liga o rótulo ao campo, para clicar no nome e para leitores de tela. */
  const nameByNeighbor = (el) => [...el.children].forEach((f) => {
    if (!/^(SELECT|INPUT)$/.test(f.tagName) || f.type === 'hidden' || f.title || f.placeholder || f.getAttribute('aria-label')) return;
    const t = f.previousElementSibling && f.previousElementSibling.textContent.trim();
    if (t && t.length < 60) f.setAttribute('aria-label', t.replace(/:$/, ''));
  });
  let fieldSeq = 0;
  function linkLabel(el) {
    const l = [...el.children].find((c) => c.tagName === 'LABEL' && !c.htmlFor && !c.querySelector('input,select,textarea'));
    const f = l && [...el.querySelectorAll('input:not([type=hidden]),select,textarea')].find((c) => !c.closest('label'));
    if (f) { f.id = f.id || 'fd-' + ++fieldSeq; l.htmlFor = f.id; }
  }

  U.debounce = (fn, ms = 300) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

  U.clone = (o) => (typeof structuredClone === 'function' ? structuredClone(o) : JSON.parse(JSON.stringify(o)));

  U.slug = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'book';

  /** Célula de CSV para o Excel: entre aspas e sem virar fórmula (texto vindo de fora que começa com = @ + -). Números ficam como estão. */
  U.csvCell = (v) => {
    let s = v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
    if (/^[=@\t\r]/.test(s) || (/^[+-]./.test(s) && !/^[+-][\d\s.,%()-]+$/.test(s))) s = "'" + s;
    return '"' + s.replace(/"/g, '""') + '"';
  };

  /** Baixa um Blob/string como arquivo. */
  U.download = (content, filename, mime = 'application/octet-stream') => {
    const blob = content instanceof Blob ? content : new Blob([content], { type: mime });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2500);
  };

  U.readAsDataURL = (file) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(file); });
  U.readAsText = (file) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsText(file); });
  U.readAsArrayBuffer = (file) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsArrayBuffer(file); });

  U.isImage = (f) => f && f.type && f.type.startsWith('image/') && f.size <= 15 * 1024 * 1024;

  /** Reduz imagens muito grandes (mantém o book leve). */
  U.compressImage = (dataUrl, maxW = 1800, quality = 0.88) => new Promise((resolve) => {
    if (!/^data:image\/(png|jpe?g|webp)/i.test(dataUrl)) return resolve(dataUrl);
    const img = new Image();
    img.onload = () => {
      if (img.width <= maxW) return resolve(dataUrl);
      const c = document.createElement('canvas');
      c.width = maxW; c.height = Math.round(img.height * (maxW / img.width));
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      const type = /^data:(image\/(?:png|webp))/i.exec(dataUrl); // png e webp guardam a transparência
      resolve(type ? c.toDataURL(type[1].toLowerCase(), quality) : c.toDataURL('image/jpeg', quality));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });

  /** Baixa a imagem de um link e devolve um data: URL (fica guardada no book). Quem baixa é o servidor; sem servidor, o
   *  navegador tenta (só funciona se o site permitir). */
  U.imageFromUrl = async (url) => {
    url = String(url || '').trim();
    if (!/^https?:\/\//i.test(url)) throw new Error('Use um link http:// ou https://.');
    if (BT.api && BT.api.fetchImage) return (await BT.api.fetchImage(url)).src;
    let blob;
    try { const r = await fetch(url); if (!r.ok) throw new Error('O site respondeu ' + r.status + '.'); blob = await r.blob(); }
    catch (e) { throw new Error((/^O site/.test(e.message) ? e.message : 'O site não deixa o navegador baixar esta imagem.') + ' Baixe o arquivo e envie do computador.'); }
    if (!/^image\//i.test(blob.type)) throw new Error('O link não é uma imagem.');
    return U.readAsDataURL(blob);
  };

  /** Blocos copiados com ids novos: gráficos, painéis e indicadores continuam ligados à planilha copiada. map: { idAntigo: idNovo } */
  U.remapBlockRefs = (blocks, map) => blocks.forEach((b) => {
    const d = b.data || {};
    if (d.table && map[d.table.blockId]) d.table.blockId = map[d.table.blockId];
    if (d.fromTable && map[d.fromTable.block]) d.fromTable.block = map[d.fromTable.block];
    if (b.type === 'kpi') (d.items || []).forEach((i) => { if (i.sum && map[i.sum.block]) i.sum.block = map[i.sum.block]; });
  });

  /** Interpreta texto colado do Excel/Sheets (TSV) ou CSV simples. */
  U.parseDelimited = (text) => {
    const t = String(text || '').replace(/\r\n?/g, '\n').replace(/\n+$/, '');
    if (!t) return [];
    const delim = t.includes('\t') ? '\t' : (t.split('\n')[0].split(';').length > t.split('\n')[0].split(',').length ? ';' : ',');
    return U.parseCSV(t, delim);
  };

  /** Parser CSV com suporte a aspas (fallback quando PapaParse não está disponível). */
  U.parseCSV = (text, delim = ',') => {
    const rows = []; let row = []; let cur = ''; let q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) {
        if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; }
        else cur += c;
      } else if (c === '"') q = true;
      else if (c === delim) { row.push(cur); cur = ''; }
      else if (c === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; }
      else if (c !== '\r') cur += c;
    }
    row.push(cur); rows.push(row);
    return rows.filter((r) => r.some((v) => String(v).trim() !== ''));
  };

  U.monthLabel = (m, y) => {
    if (!m || !y) return '—';
    const d = new Date(Number(y), Number(m) - 1, 2);
    const s = d.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
    return s.charAt(0).toUpperCase() + s.slice(1);
  };

  U.today = () => new Date().toLocaleDateString('pt-BR');

  BT.core.utils = U;
  // atalhos
  BT.esc = U.esc; BT.h = U.h; BT.uid = U.uid;
})(window.BT);
