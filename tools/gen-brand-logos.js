// Gera js/data/brand-logos.js a partir dos pacotes públicos de ícones (só para desenvolvimento):
//   npm i --no-save @iconify-json/logos @iconify-json/simple-icons @iconify-json/devicon && node tools/gen-brand-logos.js js/data/brand-logos.js
const fs = require('fs');
const set = (n) => require('@iconify-json/' + n + '/icons.json');
const sets = { logos: set('logos'), devicon: set('devicon'), 'simple-icons': set('simple-icons') };
const PICK = {
  oci: ['devicon:oracle'], aws: ['logos:aws'], azure: ['logos:microsoft-azure'], gcp: ['logos:google-cloud'],
  vmware: ['simple-icons:vmware', '#607078'], ovm: ['devicon:oracle'], fortigate: ['simple-icons:fortinet', '#EE3124'], pfsense: ['devicon:pfsense'],
  veeam: ['simple-icons:veeam', '#00B336'], glpi: ['devicon:glpi'], defender: ['logos:microsoft-icon'],
  m365: ['logos:microsoft-icon'], gws: ['logos:google-icon'], meraki: ['simple-icons:cisco', '#1BA0D7'], proxmox: ['devicon:proxmox'],
  k8s: ['logos:kubernetes'], hyperv: ['devicon:hyperv'], veeamone: ['simple-icons:veeam', '#00B336'], asr: ['logos:azure-icon'],
  securescore: ['logos:microsoft-icon'], entra: ['logos:microsoft-icon']
};
const out = {}; const src = {};
for (const [k, [id, color]] of Object.entries(PICK)) {
  const [s, name] = id.split(':'); const j = sets[s]; const ic = j.icons[name];
  if (!ic) { console.error('missing', id); continue; }
  const w = ic.width || j.width || 16, h = ic.height || j.height || 16, l = ic.left || 0, t = ic.top || 0;
  let body = ic.body; if (color) body = body.replace(/currentColor/g, color);
  // ids internos (gradientes) únicos por logo: o mesmo SVG aparece várias vezes na página
  body = body.replace(/id="([^"]+)"/g, (m, x) => `id="bl-${k}-${x}"`).replace(/url\(#([^)]+)\)/g, (m, x) => `url(#bl-${k}-${x})`).replace(/href="#([^"]+)"/g, (m, x) => `href="#bl-${k}-${x}"`);
  out[k] = [`${l} ${t} ${w} ${h}`, body]; src[k] = id;
  console.log(k, id, w + 'x' + h, body.length);
}
const head = `/* ═══ Logotipos das soluções (gerado; não editar à mão) ═══
 * Fontes (pacotes públicos de ícones, versões do npm @iconify-json/*):
 *   gilbarbara/logos — CC0 1.0 · Simple Icons — CC0 1.0 · devicon — MIT (© konpa e colaboradores, https://github.com/devicons/devicon)
 * As marcas e logotipos pertencem aos respectivos fabricantes; aparecem só para identificar cada integração.
 * Origem de cada um: ${JSON.stringify(src)}
 */
`;
fs.writeFileSync(process.argv[2], head + `(function (BT) {\n  const L = ${JSON.stringify(out)};\n  BT.brandLogos = { has: (k) => !!L[k], svg: (k, s = 44) => (L[k] ? \`<svg xmlns="http://www.w3.org/2000/svg" width="\${s}" height="\${s}" viewBox="\${L[k][0]}" preserveAspectRatio="xMidYMid meet" role="img">\${L[k][1]}</svg>\` : '') };\n})(window.BT);\n`);
