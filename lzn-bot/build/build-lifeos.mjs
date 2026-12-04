// Gera demo/lifeos.html: o laboratório do LZN BOT com a cara do Life OS, num arquivo só.
// Lê o código de produção (../bot/*.js e *.css) e os ícones e o logo do próprio index.html,
// então a demo nunca se afasta do que roda no app. Uso: node lzn-bot/build/build-lifeos.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../../', import.meta.url));
const read = (p) => readFileSync(root + p, 'utf8');
const strip = (code) => code
  .replace(/^import\s+[^;]*?from\s+'\.\/[^']+';\s*$/gm, '')
  .replace(/^export\s+(?=(const|function|async|let|class)\b)/gm, '');
const threeImports = new Set();
const mods = ['bot/lzn-bot-core.js', 'bot/lzn-voice.js', 'bot/lzn-bot.js'].map((f) => {
  let c = read(f);
  c = c.replace(/^import\s+[^;]*?from\s+'three[^']*';\s*$/gm, (m) => { threeImports.add(m.trim()); return ''; });
  return `// ===== ${f} =====\n` + strip(c);
});
const js = [...threeImports].join('\n') + '\n' + mods.join('\n');
const app = read('index.html');
const ic = app.match(/^const IC = \{[\s\S]*?^\};/m);
const logo = app.match(/<div class="navlogo">[\s\S]*?<\/span><\/div>/);
if (!ic || !logo) throw new Error('não achei os ícones ou o logo no index.html');
const html = read('lzn-bot/demo/lifeos-template.html')
  .replace('/*@CSS@*/', () => read('bot/lzn-bot.css') + '\n' + read('bot/lifeos-bot.css'))
  .replace('/*@IC@*/', () => ic[0])
  .replace('<!--@LOGO@-->', () => logo[0].replace(/`/g, '\\`'))
  .replace('/*@JS@*/', () => js);
writeFileSync(root + 'lzn-bot/demo/lifeos.html', html);
console.log('lzn-bot/demo/lifeos.html', (html.length / 1024).toFixed(1) + ' KB');

// Gera lzn-bot/desktop/bot.html: só o robô, fundo transparente, para o app de Mac (WKWebView no painel do LZN DOT).
// Mesmo código de produção, mais a cola com o Life OS (bot/lifeos-bot.js), tudo num arquivo.
const glue = strip(read('bot/lifeos-bot.js'));
const desk = read('lzn-bot/desktop/template.html')
  .replace('/*@CSS@*/', () => read('bot/lzn-bot.css') + '\n' + read('bot/lifeos-bot.css'))
  .replace('/*@JS@*/', () => js + '\n// ===== bot/lifeos-bot.js =====\n{\n' + glue + '\n}');
writeFileSync(root + 'lzn-bot/desktop/bot.html', desk);
console.log('lzn-bot/desktop/bot.html', (desk.length / 1024).toFixed(1) + ' KB');
