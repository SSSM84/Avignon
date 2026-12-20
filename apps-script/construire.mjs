// Génère apps-script/Index.html : l'appli en une seule page (CSS et JS en ligne) pour HtmlService.
// Usage : node apps-script/construire.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const racine = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const lire = (f) => fs.readFileSync(path.join(racine, f), 'utf8');
const ORDRE = ['js/config.js', 'js/dates.js', 'js/pharmacie.js', 'js/saisie.js', 'js/controles.js', 'js/arbre.js', 'js/types.js', 'js/stockage.js', 'js/demo.js', 'js/photos.js', 'js/synchro.js', 'js/recadrage.js', 'js/bibliotheque.js', 'js/app.js'];

const code = ORDRE.map((f) => `// ===== ${f} =====\n${lire(f)
  .replace(/^import[\s\S]*?from '[^']+';\n/gm, '')
  .replace(/^export (?=(const|function|class|let|async) )/gm, '')}`).join('\n');

const icone = `data:image/svg+xml,${encodeURIComponent(lire('icons/icone.svg').trim())}`;
let html = lire('index.html')
  .replace(/<link rel="manifest"[^>]*>\n\s*/, '')
  .replace(/<link rel="apple-touch-icon"[^>]*>\n\s*/, '')
  .replace(/<meta name="viewport"[^>]*>\n\s*/, '') // ajouté par doGet (addMetaTag)
  .replace(/icons\/icone\.svg/g, icone)
  .replace('<link rel="stylesheet" href="css/app.css">', () => `<style>\n${lire('css/app.css')}\n</style>`)
  .replace('<script type="module" src="js/app.js"></script>', () => `<script>\n(() => {\n'use strict';\n${code}\n})();\n</script>`);
const sortie = path.join(racine, 'apps-script', 'Index.html');
fs.writeFileSync(sortie, html);
fs.writeFileSync(path.join(racine, 'apps-script', 'verif-module.mjs'), code); // pour node --check
console.log(`${sortie} : ${(html.length / 1024).toFixed(0)} Ko`);
