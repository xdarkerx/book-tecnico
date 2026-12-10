#!/usr/bin/env node
/* Gera js/book/book-styles.js a partir de css/base/variables.css + css/book/*.css.
 * Por quê: aberto via file://, o navegador bloqueia a leitura das folhas CSS por script,
 * e o export HTML precisa embutir o CSS do book. Rode após editar css/book/*.css:
 *     node tools/build-book-styles.js
 * BT.book.CSS guarda cada parte em separado: "book" é o CSS global padrão (o que o botão
 * "Redefinir" de ⚙️ Configurações › CSS do book restaura); vars e print continuam fixos.
 */
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const parts = { vars: 'css/base/variables.css', book: 'css/book/book.css', print: 'css/book/print.css' };
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8').replace(/\r\n/g, '\n');
const min = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\n\s*\n/g, '\n');
const CSS = { vars: min(read(parts.vars)), book: read(parts.book), print: min(read(parts.print)) };
const out = `/* ARQUIVO GERADO por tools/build-book-styles.js — não edite à mão.\n   Fonte: ${Object.values(parts).join(', ')} */\n(function (BT) {\n  BT.book.CSS = ${JSON.stringify(CSS)};\n  BT.book.STYLES = BT.book.CSS.vars + '\\n' + BT.book.CSS.book + '\\n' + BT.book.CSS.print;\n})(window.BT);\n`;
fs.writeFileSync(path.join(root, 'js/book/book-styles.js'), out);
console.log('js/book/book-styles.js atualizado (' + out.length + ' bytes)');
