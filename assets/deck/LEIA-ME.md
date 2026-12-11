# Template de apresentação (tema claro)

Cópia do template de apresentação inventCloud (tema claro), usada pela exportação
**🎞️ Apresentação** (`js/export/deck.js`). O exportador monta os slides a partir do book e
embute estes arquivos num HTML único (que também gera PDF e PPTX).

- `css/` — styles.css, componentes.css, tema-claro.css, tipografia.css (sem alterações)
- `js/deck.js` — navegação, visão geral, Gerar PDF/PPTX. Alterações: o endereço (`#slide-N`) não quebra dentro de um quadro, e a marca d'água usa
  `window.DECK_MARK` (data URI) quando existe, para funcionar no arquivo único.
- `js/escala.js`, `js/deck-pptx.js` — sem alterações
- `js/vendor/pptxgen.bundle.js` — PptxGenJS 3.12.0 (licença MIT, https://github.com/gitbrent/PptxGenJS)
- `img/inventcloud-mark.png` — marca inventCloud

Para atualizar o template, substitua os arquivos acima pelos da nova versão (mantendo a alteração do `deck.js`).
