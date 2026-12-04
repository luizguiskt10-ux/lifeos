// Gera demo/index.html: um arquivo único com CSS e JS embutidos (three.js via CDN).
// Uso: node build/build.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('..', import.meta.url));
const read = (p) => readFileSync(root + p, 'utf8');
const strip = (code) => code
  .replace(/^import\s+[^;]*?from\s+'\.\/[^']+';\s*$/gm, '')   // imports locais viram código no mesmo arquivo
  .replace(/^export\s+(?=(const|function|async|let|class)\b)/gm, '');
const threeImports = new Set();
const mods = ['src/lzn-bot-core.js', 'src/lzn-voice.js', 'src/lzn-bot.js'].map((f) => {
  let c = read(f);
  c = c.replace(/^import\s+[^;]*?from\s+'three[^']*';\s*$/gm, (m) => { threeImports.add(m.trim()); return ''; });
  return `// ===== ${f} =====\n` + strip(c);
});
const js = [...threeImports].join('\n') + '\n' + mods.join('\n');
const html = read('demo/template.html')
  .replace('/*@CSS@*/', () => read('src/lzn-bot.css'))
  .replace('/*@JS@*/', () => js);
writeFileSync(root + 'demo/index.html', html);
console.log('demo/index.html', (html.length / 1024).toFixed(1) + ' KB');
