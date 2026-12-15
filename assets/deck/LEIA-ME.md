# Template de apresentação (tema claro + aparência do book)

Cópia do template de apresentação inventCloud (tema claro), usada pela exportação
**🎞️ Apresentação** (`js/export/deck.js`). O exportador monta os slides a partir do book e
embute estes arquivos num HTML único (que também gera PDF e PPTX).

A **disposição** dos slides é a do template (capa, agenda, resumo executivo, KPIs + painéis +
faixa de leitura, encerramento). A **aparência** é a do Book Técnico, em `css/tema-book.css`.

- `css/styles.css`, `componentes.css`, `tema-claro.css`, `tipografia.css` — do template, sem alterações
- `css/tema-book.css` — aparência do book: capa escura, faixa de título com ícone, cartões de
  número, observações (info/ok/atenção/risco), selos, rótulos em mono. Também traz as transições
  (fade-out do slide que sai, fade-in do que entra, conteúdo entrando em sequência). Vale só com
  `<body class="book-skin">`.
- `js/deck.js` — navegação, visão geral, Gerar PDF/PPTX. Alterações: o endereço (`#slide-N`) não
  quebra dentro de um quadro, e a marca d'água usa `window.DECK_MARK` (data URI) quando existe,
  para funcionar no arquivo único. A visão geral monta o painel de opções (`opcoes.js`), as setas
  não trocam de slide enquanto um texto é editado e os slides ocultos gravados no arquivo valem
  quando o navegador não tem escolha guardada.
- `js/deck-pptx.js` — Alterações: rótulos em fonte mono saem em Consolas, e cada slide do PPTX
  ganha a transição **Esmaecer** (fade), gravada no XML com o JSZip que vem na PptxGenJS. O
  tamanho do slide segue `window.DECK_EXPORT_TAM` (opção "Tamanho do arquivo"), e o nome do
  arquivo sai sem acentos (alguns navegadores trocam um nome acentuado por "download").
- `js/escala.js` — Alteração: a tecla F não liga a tela cheia enquanto um texto é editado.
- `js/ajuste.js` (do Book Técnico) — quando um cartão ou a faixa de leitura não comporta o texto, a
  letra diminui aos poucos (até 60%) em vez de cortar; marca `window.DECK_FIT_DONE` ao terminar.
  Aplica também o "Tamanho do texto" (`window.DECK_ESCALA_TEXTO`).
- `js/opcoes.js` (do Book Técnico) — painel na visão geral: mostrar/ocultar "Gerado em", tamanho
  do texto (80% a 130%), tamanho do arquivo PPTX/PDF (padrão, compacto, Full HD, 4K), editar os
  textos nos slides e "Salvar HTML" (arquivo novo com os textos e as opções gravados).
- `js/vendor/pptxgen.bundle.js` — PptxGenJS 3.12.0 (licença MIT, https://github.com/gitbrent/PptxGenJS)
- `img/inventcloud-mark.png` — marca inventCloud

Para atualizar o template, substitua os arquivos do template pelos da nova versão, mantendo
`tema-book.css`, `ajuste.js`, `opcoes.js` e as alterações de `deck.js`, `deck-pptx.js` e `escala.js`.
