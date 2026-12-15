/* ============================================================
   Templates inventCloud — exportação PPTX editável (genérica)
   Botão "Gerar PPTX" na visão geral. Usa a PptxGenJS embutida (js/vendor).

   Diferente dos exportadores dos decks de referência (um desenho fixo por
   slide), este lê o próprio slide renderizado: mede cada elemento e recria
   no PowerPoint
     - caixas com fundo/borda → formas nativas (retângulo ou arredondado);
     - textos → caixas de texto editáveis (fonte, tamanho, negrito, cor);
     - SVG (diagramas, ícones) → imagem PNG;
     - imagens de assets/ → imagem (embutidas em js/pptx-assets.js).
   Funciona com qualquer layout do catálogo e com slides novos.
   Limites: sombras, desfoques e gradientes complexos viram cores sólidas;
   um logo adicionado depois em assets/ só entra se o template for gerado de
   novo (gerar_templates.py); sem isso, aparece um marcador no lugar.
   ============================================================ */
(function () {
  const W = 1600, H = 900;                 // slide nativo em px
  let S = 1;                               // escala do tamanho escolhido (window.DECK_EXPORT_TAM, ver opcoes.js)
  const IN = (v) => v / 120 * S;           // px → polegadas (1600 px = 13,333" no tamanho padrão)
  const PT = (v) => v * 0.6 * S;           // px → pt
  const FONT = 'Poppins';

  // ---------------- cores
  function parseColor(c) {
    if (!c) return null;
    const m = c.match(/rgba?\(([^)]+)\)/);
    if (!m) return null;
    const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
    const a = p.length > 3 ? p[3] : 1;
    if (a <= 0.01) return null;
    return { r: p[0], g: p[1], b: p[2], a };
  }
  const hex = (c) => [c.r, c.g, c.b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('').toUpperCase();
  function mix(c, base) {                  // cor com alfa sobre um fundo → cor sólida
    if (!base || c.a >= 0.99) return c;
    return { r: c.r * c.a + base.r * (1 - c.a), g: c.g * c.a + base.g * (1 - c.a), b: c.b * c.a + base.b * (1 - c.a), a: 1 };
  }
  function gradientColors(bg) {
    if (!bg || bg === 'none' || !/linear-gradient/.test(bg)) return [];
    const lin = bg.slice(bg.indexOf('linear-gradient'));
    return (lin.match(/rgba?\([^)]+\)/g) || []).map(parseColor).filter(Boolean);
  }
  function fillOf(cs) {
    const solid = parseColor(cs.backgroundColor);
    if (solid) return solid;
    const g = gradientColors(cs.backgroundImage);
    if (!g.length) return null;
    const a = g[0], b = g[g.length - 1];  // média do início e do fim do gradiente
    return { r: (a.r + b.r) / 2, g: (a.g + b.g) / 2, b: (a.b + b.b) / 2, a: (a.a + b.a) / 2 };
  }
  const dado = (d) => d.replace(/^data:/, '');   // a PptxGenJS espera "image/png;base64,..." sem o prefixo data:
  const fillOpt = (c) => ({ color: hex(c), transparency: Math.round((1 - c.a) * 100) });

  // ---------------- contexto do slide em exportação
  let pres, pslide, base, k, fundo;
  const pos = (r) => ({ x: (r.left - base.left) / k, y: (r.top - base.top) / k, w: r.width / k, h: r.height / k });
  const dentro = (r) => r.w > 0.5 && r.h > 0.5 && r.x < W && r.y < H && r.x + r.w > 0 && r.y + r.h > 0;
  const px = (v) => parseFloat(v) || 0;

  function forma(r, cs, fill) {
    const bw = ['Top', 'Right', 'Bottom', 'Left'].map((s) => px(cs['border' + s + 'Width']));
    const bc = ['Top', 'Right', 'Bottom', 'Left'].map((s) => parseColor(cs['border' + s + 'Color']));
    const uniforme = bw.every((w) => w > 0 && Math.abs(w - bw[0]) < 0.5) && bc.every((c) => c && bc[0] && hex(c) === hex(bc[0]));
    const raio = Math.min(px(cs.borderTopLeftRadius), r.w / 2, r.h / 2);
    if (fill || uniforme) {
      const o = { x: IN(r.x), y: IN(r.y), w: IN(r.w), h: IN(r.h),
        fill: fill ? fillOpt(fill) : { type: 'none' },
        line: uniforme ? { color: hex(bc[0]), width: PT(bw[0]), transparency: Math.round((1 - bc[0].a) * 100) } : { type: 'none' } };
      if (raio > 1) o.rectRadius = IN(raio);
      pslide.addShape(raio > 1 ? pres.ShapeType.roundRect : pres.ShapeType.rect, o);
    }
    if (!uniforme) {                       // bordas de um lado só (filete lateral, linha de tabela)
      const lados = [[r.x, r.y, r.w, bw[0]], [r.x + r.w - bw[1], r.y, bw[1], r.h], [r.x, r.y + r.h - bw[2], r.w, bw[2]], [r.x, r.y, bw[3], r.h]];
      lados.forEach(([x, y, w, h], i) => {
        if (bw[i] > 0 && bc[i]) pslide.addShape(pres.ShapeType.rect, { x: IN(x), y: IN(y), w: IN(w), h: IN(h), fill: fillOpt(bc[i]), line: { type: 'none' } });
      });
    }
  }

  // Pseudo-elementos com caixa (barras de destaque no topo dos cards, marcadores de lista)
  function pseudoForma(el, which, rEl) {
    const ps = getComputedStyle(el, which);
    if (!ps || ps.content === 'none' || ps.display === 'none') return;
    let fill = fillOf(ps);
    if (!fill || ps.position !== 'absolute') return;
    fill = { ...fill, a: fill.a * (parseFloat(ps.opacity) || 0) };   // decorações semitransparentes
    if (fill.a < 0.04) return;
    const w = px(ps.width), h = px(ps.height);
    if (w < 1 || h < 1) return;
    const left = ps.left !== 'auto' ? px(ps.left) : rEl.w - px(ps.right) - w;
    const top = ps.top !== 'auto' ? px(ps.top) : rEl.h - px(ps.bottom) - h;
    if (w > rEl.w * 1.2 || h > rEl.h * 1.2) return;  // halos/decorações grandes ficam de fora
    const o = { x: IN(rEl.x + left), y: IN(rEl.y + top), w: IN(w), h: IN(h), fill: fillOpt(fill), line: { type: 'none' } };
    const raio = Math.min(px(ps.borderTopLeftRadius), w / 2, h / 2);
    if (raio > 1) o.rectRadius = IN(raio);
    pslide.addShape(raio > 1 ? pres.ShapeType.roundRect : pres.ShapeType.rect, o);
  }

  // ---------------- texto
  const INLINE = new Set(['inline', 'contents']);
  function corTexto(cs, el) {
    let c = parseColor(cs.color);
    if (!c || cs.webkitTextFillColor === 'rgba(0, 0, 0, 0)') {   // texto em gradiente (background-clip: text)
      let e = el;
      while (e && e !== document.body) { const g = gradientColors(getComputedStyle(e).backgroundImage); if (g.length) { c = g[0]; break; } e = e.parentElement; }
    }
    return mix(c || { r: 23, g: 28, b: 55, a: 1 }, fundo);
  }
  function estiloRun(el) {
    const cs = getComputedStyle(el);
    const o = { fontFace: /consolas|mono|courier/i.test(cs.fontFamily) ? 'Consolas' : FONT, fontSize: Math.max(PT(px(cs.fontSize)), 5), bold: parseInt(cs.fontWeight, 10) >= 600,
      italic: cs.fontStyle === 'italic', color: hex(corTexto(cs, el)) };
    const ls = px(cs.letterSpacing);
    if (ls) o.charSpacing = PT(ls);
    return { o, upper: cs.textTransform === 'uppercase' };
  }
  function pseudoTexto(el, which) {
    const ps = getComputedStyle(el, which);
    if (!ps || ps.display === 'none' || ps.position === 'absolute') return '';
    const m = (ps.content || '').match(/^"(.+)"$/);
    return m ? m[1] : '';
  }
  function runs(el) {
    const out = [];
    const quebra = () => { if (out.length) out[out.length - 1].options.breakLine = true; };
    (function walk(e) {
      const antes = pseudoTexto(e, '::before');
      if (antes) { const s = estiloRun(e); out.push({ text: antes + ' ', options: { ...s.o } }); }
      e.childNodes.forEach((n) => {
        if (n.nodeType === 3) {
          let t = n.textContent.replace(/\s+/g, ' ');
          if (!t.trim()) { if (out.length && !/\s$/.test(out[out.length - 1].text) && !out[out.length - 1].options.breakLine) out[out.length - 1].text += ' '; return; }
          const s = estiloRun(n.parentElement);
          if (s.upper) t = t.toUpperCase();
          out.push({ text: t, options: { ...s.o } });
        } else if (n.nodeName === 'BR') {
          quebra();
        } else if (n.nodeType === 1) {
          const cs = getComputedStyle(n);
          if (cs.display === 'none' || n.matches('svg, img')) return;
          const bloco = !INLINE.has(cs.display) && !/inline/.test(cs.display);
          if (bloco) quebra();
          walk(n);
          if (bloco) quebra();
        }
      });
    })(el);
    while (out.length && !out[out.length - 1].text.trim()) out.pop();
    if (!out.length) return out;
    out[0].text = out[0].text.replace(/^\s+/, '');
    out.forEach((r, i) => { if (r.options.breakLine || i === out.length - 1) r.text = r.text.replace(/\s+$/, ''); });
    delete out[out.length - 1].options.breakLine;
    return out;
  }
  function blocoDeTexto(el) {
    // Texto direto no elemento (ex.: <p><strong class="lbl">Rótulo</strong>texto</p>) → um bloco só
    for (const n of el.childNodes) if (n.nodeType === 3 && n.textContent.trim()) return true;
    let texto = false;
    for (const n of el.childNodes) {
      if (n.nodeType === 1) {
        const cs = getComputedStyle(n);
        if (cs.display === 'none') continue;
        if (!INLINE.has(cs.display) || n.matches('svg, img')) return false;
        if (n.textContent.trim()) texto = true;
      }
    }
    return texto;
  }
  function caixaTexto(el, cs, r) {
    const rs = runs(el);
    if (!rs.length) return;
    const pl = px(cs.paddingLeft) + px(cs.borderLeftWidth), pr = px(cs.paddingRight) + px(cs.borderRightWidth);
    const pt = px(cs.paddingTop) + px(cs.borderTopWidth), pb = px(cs.paddingBottom) + px(cs.borderBottomWidth);
    const fs = px(cs.fontSize) || 14, lh = cs.lineHeight === 'normal' ? fs * 1.25 : px(cs.lineHeight);
    const flex = /flex/.test(cs.display);
    let align = { start: 'left', left: 'left', center: 'center', right: 'right', end: 'right', justify: 'justify' }[cs.textAlign] || 'left';
    if (flex && cs.justifyContent === 'center') align = 'center';
    const valign = (flex && cs.alignItems === 'center') || cs.verticalAlign === 'middle' || el.tagName === 'TD' ? 'middle' : 'top';
    const w = Math.max(r.w - pl - pr, 4) + 6;             // folga: o PowerPoint quebra linha um pouco antes
    pslide.addText(rs, { x: IN(r.x + pl - 1), y: IN(r.y + pt), w: IN(w), h: IN(Math.max(r.h - pt - pb, lh)),
      margin: 0, align, valign, fit: 'none', wrap: cs.whiteSpace !== 'nowrap',
      lineSpacingMultiple: Math.min(Math.max(lh / fs, 0.9), 2.2), paraSpaceBefore: 0, paraSpaceAfter: 0 });
  }

  // ---------------- imagens
  function nomeArquivo(src) { return decodeURIComponent((src || '').split(/[?#]/)[0].split('/').pop()); }
  function carregar(src) {
    return new Promise((ok, erro) => { const i = new Image(); i.onload = () => ok(i); i.onerror = erro; i.src = src; });
  }
  async function paraPng(src, w, h) {
    const img = await carregar(src);
    const esc = 2, cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.round(w * esc)); cv.height = Math.max(1, Math.round(h * esc));
    cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
    return cv.toDataURL('image/png');
  }
  // object-fit: contain / scale-down → a área ocupada de fato pela imagem (sem esticar no PPTX)
  function caixa(el, r) {
    const fit = getComputedStyle(el).objectFit, nw = el.naturalWidth, nh = el.naturalHeight;
    if (!/contain|scale-down/.test(fit) || !nw || !nh || !r.w || !r.h) return r;
    let k = Math.min(r.w / nw, r.h / nh); if (fit === 'scale-down') k = Math.min(1, k);
    const w = nw * k, h = nh * k;
    return { x: r.x + (r.w - w) / 2, y: r.y + (r.h - h) / 2, w, h };
  }
  async function imagem(el, r) {
    log('  img ' + (el.getAttribute('src') || ''));
    r = caixa(el, r);
    const nome = nomeArquivo(el.getAttribute('src'));
    const emb = (window.PPTX_ASSETS || {})[nome];
    try {
      const conteudo = await paraPng(emb || el.currentSrc || el.src, r.w, r.h);   // redimensiona para o tamanho exibido
      pslide.addImage({ data: dado(conteudo), x: IN(r.x), y: IN(r.y), w: IN(r.w), h: IN(r.h) });
    } catch (e) {                          // imagem fora do pacote (ex.: logo novo): marcador editável
      pslide.addText('[' + (el.alt || nome || 'imagem') + ']', { x: IN(r.x), y: IN(r.y), w: IN(r.w), h: IN(r.h), fontFace: FONT, fontSize: 9,
        color: '8A93B5', align: 'center', valign: 'middle', line: { color: '8A93B5', width: 0.75, dashType: 'dash' }, margin: 0 });
    }
  }
  const PROPS_SVG = ['fill', 'fill-opacity', 'stroke', 'stroke-width', 'stroke-dasharray', 'stroke-opacity', 'stroke-linecap', 'stroke-linejoin',
    'opacity', 'font-size', 'font-weight', 'font-family', 'letter-spacing', 'text-anchor'];
  async function svg(el, r) {
    log('  svg ' + Math.round(r.w) + 'x' + Math.round(r.h));
    const clone = el.cloneNode(true);
    const orig = [el, ...el.querySelectorAll('*')], copia = [clone, ...clone.querySelectorAll('*')];
    orig.forEach((o, i) => { const cs = getComputedStyle(o); copia[i].setAttribute('style', PROPS_SVG.map((p) => p + ':' + cs.getPropertyValue(p)).join(';')); });
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    clone.setAttribute('width', r.w); clone.setAttribute('height', r.h);
    const src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(clone));
    try { pslide.addImage({ data: dado(await paraPng(src, r.w, r.h)), x: IN(r.x), y: IN(r.y), w: IN(r.w), h: IN(r.h) }); } catch (e) { console.warn('SVG não exportado', e); }
  }

  // ---------------- percurso do slide
  const IGNORAR = '.controls, .overview, .overview-btn, .progress-bar, script, style, .cover-bg, .thanks-bg';
  async function percorrer(el) {
    if (el.matches(IGNORAR)) return;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) < 0.05) return;
    const r = pos(el.getBoundingClientRect());
    if (el instanceof SVGSVGElement) { if (dentro(r)) await svg(el, r); return; }
    if (el.tagName === 'IMG') { if (dentro(r)) await imagem(el, r); return; }
    if (dentro(r) && !el.classList.contains('slide')) {
      const textoEmDegrade = cs.webkitBackgroundClip === 'text' || cs.backgroundClip === 'text';
      forma(r, cs, textoEmDegrade ? null : fillOf(cs));
      pseudoForma(el, '::before', r);
      pseudoForma(el, '::after', r);
      if (blocoDeTexto(el)) { caixaTexto(el, cs, r); return; }
    }
    for (const filho of el.children) await percorrer(filho);
  }

  async function fundoDoSlide(slideEl) {
    const cs = getComputedStyle(slideEl);
    const cores = gradientColors(cs.backgroundImage);
    const solida = parseColor(cs.backgroundColor);
    const lista = cores.length ? cores : [solida || { r: 255, g: 255, b: 255, a: 1 }];
    fundo = mix(lista[Math.floor(lista.length / 2)], { r: 255, g: 255, b: 255, a: 1 });
    const cv = document.createElement('canvas'); cv.width = 800; cv.height = 450;
    const ctx = cv.getContext('2d'), g = ctx.createLinearGradient(0, 0, 800, 450);
    lista.forEach((c, i) => g.addColorStop(lista.length > 1 ? i / (lista.length - 1) : 0, `rgba(${c.r},${c.g},${c.b},${c.a})`));
    ctx.fillStyle = g; ctx.fillRect(0, 0, 800, 450);
    pslide.background = { data: dado(cv.toDataURL('image/jpeg', 0.9)) };   // degradê em JPEG: arquivo bem menor
  }

  const LOG = (window.DECK_PPTX_LOG = []);
  const log = (m) => LOG.push(Math.round(performance.now()) + 'ms ' + m);
  const quadro = () => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));

  async function exportar() {
    if (typeof PptxGenJS === 'undefined') throw new Error('Biblioteca PptxGenJS não carregada (js/vendor/pptxgen.bundle.js).');
    if (document.fonts && document.fonts.ready) await document.fonts.ready;
    pres = new PptxGenJS();
    const T = window.DECK_EXPORT_TAM;
    if (T && T.w && Math.abs(T.w - W / 120) > 0.01) {
      pres.defineLayout({ name: 'BT_TAMANHO', width: T.w, height: T.h }); pres.layout = 'BT_TAMANHO'; S = T.w / (W / 120);
    } else { pres.layout = 'LAYOUT_WIDE'; S = 1; }
    pres.title = document.title; pres.author = 'inventCloud';
    const slides = Array.from(document.querySelectorAll('.slide')).filter((s) => !s.classList.contains('is-hidden'));
    const ativo = document.querySelector('.slide.active');
    document.body.classList.add('exportando-pptx');
    let n = 0;
    try {
      for (const s of slides) {
        document.querySelectorAll('.slide.active').forEach((a) => a.classList.remove('active'));
        s.classList.add('active');
        await quadro();
        base = s.getBoundingClientRect(); k = base.width / W;
        pslide = pres.addSlide(); log('slide ' + (n + 1) + ' ' + (s.dataset.slide || ''));
        await fundoDoSlide(s);
        for (const filho of s.children) await percorrer(filho);
        n++;
      }
    } finally {
      document.querySelectorAll('.slide.active').forEach((a) => a.classList.remove('active'));
      if (ativo) ativo.classList.add('active');
      document.body.classList.remove('exportando-pptx');
    }
    return n;
  }

  // Transição em fade entre os slides (a PptxGenJS não grava transições: entram no XML de cada slide)
  const TRANSICAO = '<p:transition spd="med"><p:fade/></p:transition>';
  async function comTransicoes(tipo) {
    const b64 = await pres.write({ outputType: 'base64' });
    if (typeof JSZip === 'undefined') return tipo === 'base64' ? b64 : pres.write({ outputType: 'blob' });
    const zip = await JSZip.loadAsync(b64, { base64: true });
    const nomes = Object.keys(zip.files).filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f));
    for (const f of nomes) {
      let xml = await zip.file(f).async('string');
      if (!xml.includes('<p:transition')) {
        xml = xml.includes('<p:timing') ? xml.replace('<p:timing', TRANSICAO + '<p:timing')
          : xml.includes('</p:clrMapOvr>') ? xml.replace('</p:clrMapOvr>', '</p:clrMapOvr>' + TRANSICAO) : xml.replace('</p:sld>', TRANSICAO + '</p:sld>');
        zip.file(f, xml);
      }
    }
    return zip.generateAsync({ type: tipo, compression: 'DEFLATE', mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' });
  }

  // nome só com letras sem acento: alguns navegadores trocam por "download" um nome com acentos ou travessão
  const nomeArquivoSeguro = (t) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[—–]/g, '-').replace(/[^\w .()-]+/g, '-').replace(/\s+/g, ' ').trim();
  window.DECK_NOME_ARQUIVO = nomeArquivoSeguro;

  async function exportarArquivo() {
    const n = await exportar();
    const nome = nomeArquivoSeguro(document.title || 'apresentacao') + '.pptx';
    const blob = await comTransicoes('blob');
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = nome;
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 30000);   // remover o link na hora faz o navegador perder o nome do arquivo
    return n;
  }

  // exportar() + base64 (Book Técnico e testes automatizados)
  async function exportarBase64() { const n = await exportar(); return { n, base64: await comTransicoes('base64') }; }

  window.DECK_PPTX = { export: exportarArquivo, base64: exportarBase64 };
})();
