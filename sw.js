// LIFE OS · service worker
// Faz o app abrir sem internet e mostrar os últimos dados vistos.
// Regras:
//  - Telas do app (HTML): rede primeiro; sem rede, a última versão guardada. Assim nunca fica preso numa versão velha.
//  - Arquivos do próprio app (bot, efeitos, ícones): rede primeiro, para cada publicação aparecer na hora; sem rede, a cópia guardada.
//  - Bibliotecas e fontes de fora (versões fixas): cache primeiro e atualiza em segundo plano.
//  - Leituras do banco (GET /rest/v1): rede primeiro; sem rede, a última resposta. Gravações nunca passam pelo cache.
//  - Login, funções (Life AI, calendário) e qualquer POST/PATCH/DELETE: sempre direto na rede.
// Para publicar mudanças no app shell, suba o número da VERSAO.
const VERSAO = "lifeos-v5";
const SHELL = `${VERSAO}-shell`;
const DADOS = `${VERSAO}-dados`;
const ARQUIVOS = ["./", "./index.html", "./manifest.json", "./icon.svg", "./icon-512.png", "./apple-touch-icon.png",
  // LZN BOT: o mascote também abre sem internet (o three.js da jsdelivr entra no cache no primeiro uso)
  "./bot/lzn-bot-core.js", "./bot/lzn-voice.js", "./bot/lzn-bot.js", "./bot/lzn-bot.css", "./bot/lifeos-bot.js", "./bot/lifeos-bot.css", "./fx/ambient.css", "./fx/ambient.js"];
const SUPABASE = "uhrrtgklkpjidvmicivn.supabase.co";

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(ARQUIVOS)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((ks) => Promise.all(ks.filter((k) => !k.startsWith(VERSAO)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// O app avisa quando a pessoa sai da conta: apaga os dados guardados deste aparelho.
self.addEventListener("message", (e) => {
  if (e.data === "limpar-dados") e.waitUntil(caches.delete(DADOS));
});

async function redePrimeiro(req, nome) {
  const cache = await caches.open(nome);
  try {
    const r = await fetch(req);
    if (r.ok) cache.put(req, r.clone());
    return r;
  } catch (err) {
    const salvo = await cache.match(req, { ignoreVary: true });
    if (salvo) return salvo;
    throw err;
  }
}

async function cachePrimeiro(e, req) {
  const cache = await caches.open(SHELL);
  const salvo = await cache.match(req);
  const novo = fetch(req).then((r) => { if (r.ok || r.type === "opaque") cache.put(req, r.clone()); return r; }).catch(() => null);
  if (salvo) { e.waitUntil(novo); return salvo; }
  return (await novo) || Response.error();
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  if (url.hostname === SUPABASE) {
    if (url.pathname.startsWith("/rest/v1/")) e.respondWith(redePrimeiro(req, DADOS));
    return; // auth, functions, storage: direto na rede
  }
  if (req.mode === "navigate") {
    e.respondWith(redePrimeiro(req, SHELL).catch(() => caches.match("./index.html")));
    return;
  }
  if (url.origin === location.origin) {
    e.respondWith(redePrimeiro(req, SHELL));
    return;
  }
  if (["cdn.jsdelivr.net", "fonts.googleapis.com", "fonts.gstatic.com"].includes(url.hostname)) {
    e.respondWith(cachePrimeiro(e, req));
  }
});
