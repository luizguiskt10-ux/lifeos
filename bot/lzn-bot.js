/*
 * LZN BOT — módulo principal (personagem + interface + voz + notificações)
 * -----------------------------------------------------------------------
 * O LZN BOT não é uma IA separada: é a interface visual do LZN Assistant.
 * Ele não busca, não guarda e não inventa dados. Tudo que ele mostra vem dos
 * "providers" que o Live OS conecta (busca no Cloud, agenda, tarefas, IA).
 * Função sem provider conectado = o bot diz que ainda não está conectado.
 *
 *   import { createLznBot } from './lzn-bot.js';
 *   const bot = createLznBot({
 *     providers: {
 *       search:   async (query, { signal, onProgress }) => [{ id, title, subtitle, kind, href }],
 *       open:     async (target) => true,             // 'projetos', 'agenda', item...
 *       progress: async () => ({ title, body, progress }),
 *       tasks:    async () => ({ title, body, items }),
 *       ask:      async (text, { signal }) => ({ text, results? }),
 *     },
 *   });
 *   bot.notify({ type: 'mission', title: 'Nova missão disponível.', body: 'Treino de hoje às 09:00.' });
 *
 * Eventos: bot.on('state' | 'command' | 'notify' | 'action' | 'open' | 'result', fn)
 */
import { createBotCore } from './lzn-bot-core.js';
import { createVoice, parseCommand } from './lzn-voice.js';

/* ---------- ícones (traço fino, herdam a cor do texto) ---------- */
const P = {
  mission: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.2"/>',
  progress: '<path d="M3 17l6-6 4 4 8-8"/><path d="M14 7h7v7"/>',
  project: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M3 11h18M7 7l2-4M12 7l2-4M17 7l2-4"/>',
  finance: '<circle cx="12" cy="12" r="9"/><path d="M15 9.5c-.6-1-1.7-1.5-3-1.5-1.7 0-3 .9-3 2s1.3 1.8 3 2 3 .9 3 2-1.3 2-3 2c-1.3 0-2.4-.5-3-1.5M12 6v12"/>',
  reminder: '<path d="M6 9a6 6 0 1 1 12 0c0 6 3 7 3 7H3s3-1 3-7"/><path d="M10.3 20a1.9 1.9 0 0 0 3.4 0"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  doc: '<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5M10 13h6M10 17h6"/>',
  video: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M10 9l5 3-5 3z"/>',
  event: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  task: '<circle cx="12" cy="12" r="9"/><path d="M8 12l3 3 5-6"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
  grid: '<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>',
  cloud: '<path d="M7 18a4.5 4.5 0 1 1 .9-8.9A6 6 0 0 1 19 11a3.5 3.5 0 0 1-1 7z"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  ref: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="M21 15l-5-5L5 21"/>',
};
const icon = (k) => `<svg viewBox="0 0 24 24" aria-hidden="true">${P[k] || P.info}</svg>`;
const KIND = { folder: 'folder', project: 'folder', doc: 'doc', document: 'doc', file: 'doc', video: 'video', event: 'event', task: 'task', reference: 'ref', image: 'ref' };
const NOTE_LABEL = { mission: 'Missão', progress: 'Progresso', project: 'Projeto', finance: 'Finanças', reminder: 'Lembrete', info: 'Live OS' };

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Math.random().toString(36).slice(2, 10);
const PRIORITY = { high: 3, normal: 2, low: 1 };

export function createLznBot(options = {}) {
  const o = {
    mount: document.body,
    providers: {},
    storageKey: 'lzn-bot',
    sleepAfterMs: 120000,        // dorme depois de 2 min sem interação (0 = nunca)
    modelUrl: null,              // .glb profissional, quando existir
    labels: {},
    ...options,
  };
  const providers = { search: null, open: null, agenda: null, progress: null, tasks: null, ask: null, ...o.providers };
  const L = {
    greeting: 'Qual vai ser a próxima?',
    listening: 'Estou ouvindo…',
    listeningSub: 'Fale um comando ou peça uma busca.',
    found: 'Pronto! Encontrei.',
    notFound: 'Não encontrei nada.',
    sleeping: 'Modo descanso…',
    sleepingSub: 'Até a próxima!',
    notConnected: 'Ainda não estou conectado a isso.',
    notConnectedSub: 'Essa função depende da integração com o Live OS.',
    app: 'Live OS',                                      // nome do sistema nos textos
    where: 'no Cloud',                                   // onde a busca procura (texto do balão)
    searchTitle: 'Pesquisar no Cloud',
    searchSub: 'Projetos, arquivos, referências e documentos',
    placeholder: 'Buscar no Cloud ou dar um comando…',
    holo: 'BUSCANDO NO CLOUD',
    ...o.labels,
  };

  /* ---------- ajustes persistidos (só conveniência deste navegador) ---------- */
  const reducedPref = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const defaults = { minimized: false, sounds: true, wake: false, speak: false, reduced: reducedPref, autoSleep: true };
  let settings = { ...defaults };
  try { settings = { ...defaults, ...JSON.parse(localStorage.getItem(o.storageKey) || '{}') }; } catch {}
  settings.wake = false; // escuta contínua nunca começa sozinha: precisa ser ligada a cada sessão
  const save = () => { try { localStorage.setItem(o.storageKey, JSON.stringify({ ...settings, wake: false })); } catch {} };

  /* ---------- eventos ---------- */
  const listeners = {};
  const on = (ev, fn) => ((listeners[ev] ||= new Set()).add(fn), () => listeners[ev].delete(fn));
  const emit = (ev, data) => listeners[ev]?.forEach((fn) => { try { fn(data); } catch (e) { console.error(e); } });

  /* ---------- DOM ---------- */
  const root = document.createElement('div');
  root.className = 'lzn-bot';
  root.dataset.state = 'idle';
  root.innerHTML = `
    <div class="lzn-mic lzn-glass" role="status" aria-live="polite">
      <span class="lzn-mic-t">Microfone ativo</span>
      <button class="lzn-btn" type="button" data-act="cancel">Cancelar <kbd style="opacity:.6;font:inherit">Esc</kbd></button>
    </div>
    <div class="lzn-stack" aria-live="polite"></div>
    <div class="lzn-bubble lzn-glass" role="status" aria-live="polite">
      <div class="lzn-wave" hidden>${Array.from({ length: 7 }, (_, i) => `<i style="--i:${i}"></i>`).join('')}</div>
      <div><b></b><span></span></div>
    </div>
    <section class="lzn-panel lzn-glass" role="dialog" aria-label="LZN BOT" aria-modal="false">
      <div class="lzn-head">
        <div><div class="lzn-brand">LZN BOT</div><div class="lzn-title"></div></div>
        <button class="lzn-x" type="button" data-act="close" aria-label="Fechar">×</button>
      </div>
      <form class="lzn-search" autocomplete="off">
        ${icon('search')}
        <input class="lzn-input" name="q" placeholder="${esc(L.placeholder)}" aria-label="Comando ou busca" />
        <button class="lzn-icon-btn" type="button" data-act="listen" aria-label="Comando por voz">${icon('mic')}</button>
      </form>
      <div class="lzn-body"></div>
      <nav class="lzn-tabs" role="tablist">
        <button class="lzn-tab" role="tab" data-view="home">Início</button>
        <button class="lzn-tab" role="tab" data-view="notes">Avisos</button>
        <button class="lzn-tab" role="tab" data-view="history">Histórico</button>
        <button class="lzn-tab" role="tab" data-view="settings">Ajustes</button>
      </nav>
    </section>
    <button class="lzn-stage" type="button" aria-label="LZN BOT: abrir assistente" aria-haspopup="dialog">
      <canvas aria-hidden="true"></canvas>
      <span class="lzn-status"><span class="lzn-count"></span><span class="lzn-dot"></span></span>
    </button>`;
  o.mount.appendChild(root);

  const $ = (s) => root.querySelector(s);
  const stage = $('.lzn-stage'), canvas = $('canvas'), bubble = $('.lzn-bubble'), stack = $('.lzn-stack');
  const panel = $('.lzn-panel'), body = $('.lzn-body'), input = $('.lzn-input'), mic = $('.lzn-mic'), count = $('.lzn-count');
  const wave = $('.lzn-wave'), waveBars = [...wave.children];

  /* ---------- personagem 3D (com plano B se não houver WebGL) ---------- */
  let core;
  try {
    core = createBotCore(canvas, { modelUrl: o.modelUrl, reducedMotion: settings.reduced });
  } catch (err) {
    console.warn('[LZN BOT] WebGL indisponível, usando o selo estático.', err);
    canvas.remove();
    stage.insertAdjacentHTML('afterbegin', '<span class="lzn-fallback" aria-hidden="true">LZN</span>');
    core = { setState() {}, getState: () => 'idle', setLook() {}, startle() {}, setAudioLevel() {}, setHolo() {}, setActive() {}, setReducedMotion() {}, dispose() {} };
  }

  /* ---------- sons discretos (Web Audio, sem arquivos) ---------- */
  let actx = null;
  function blip(notes, type = 'sine', gain = 0.035) {
    if (!settings.sounds) return;
    try {
      actx ||= new (window.AudioContext || window.webkitAudioContext)();
      let t = actx.currentTime;
      for (const [f, d] of notes) {
        const osc = actx.createOscillator(), g = actx.createGain();
        osc.type = type; osc.frequency.value = f;
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(gain, t + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0001, t + d);
        osc.connect(g).connect(actx.destination);
        osc.start(t); osc.stop(t + d + 0.02);
        t += d * 0.7;
      }
    } catch {}
  }
  const SND = {
    listen: () => blip([[660, 0.09], [990, 0.12]]),
    success: () => blip([[784, 0.1], [988, 0.1], [1318, 0.18]], 'triangle'),
    note: () => blip([[1046, 0.14], [1568, 0.2]], 'sine', 0.025),
    cancel: () => blip([[520, 0.08], [390, 0.12]]),
  };

  /* ---------- estado ---------- */
  let state = 'idle';
  let stateTimer = 0, sleepTimer = 0;
  function setState(next, { holdMs = 0, then = 'idle' } = {}) {
    clearTimeout(stateTimer);
    state = next;
    root.dataset.state = next;
    core.setState(next);
    emit('state', next);
    if (holdMs) stateTimer = setTimeout(() => setState(then), holdMs);
    armSleep();
  }
  function armSleep() {
    clearTimeout(sleepTimer);
    if (!settings.autoSleep || !o.sleepAfterMs || state !== 'idle' || panelOpen) return;
    sleepTimer = setTimeout(() => goSleep(), o.sleepAfterMs);
  }
  function goSleep() {
    closePanel();
    setState('sleep');
    say(L.sleeping, L.sleepingSub, { ttl: 2600 });
  }
  function wake() { if (state === 'sleep') setState('idle'); }

  /* ---------- balão ---------- */
  let bubbleTimer = 0;
  function say(title, sub = '', { ttl = 4200, wave: showWave = false, speak = true } = {}) {
    clearTimeout(bubbleTimer);
    bubble.querySelector('b').textContent = title || '';
    bubble.querySelector('span').textContent = sub || '';
    bubble.querySelector('span').hidden = !sub;
    wave.hidden = !showWave;
    bubble.dataset.on = '';
    if (ttl) bubbleTimer = setTimeout(hush, ttl);
    if (speak && settings.speak && title) voice.speak(sub ? `${title} ${sub}` : title);
  }
  function hush() { delete bubble.dataset.on; }

  /* ---------- histórico de interações (memória da sessão) ---------- */
  const history = [];
  function log(who, text) {
    history.unshift({ who, text, at: new Date() });
    if (history.length > 60) history.pop();
    if (panelOpen && view === 'history') render();
  }

  /* ---------- notificações ---------- */
  const notes = [];            // central: todas
  const live = new Map();      // visíveis agora: id -> { el, timer }
  let unread = 0;
  const updateCount = () => { count.textContent = unread ? String(Math.min(unread, 99)) : ''; };

  function noteHTML(n, inCenter = false) {
    const acts = (n.actions || []).map((a) => `<button class="lzn-btn" type="button" data-note="${esc(n.id)}" data-action="${esc(a.id)}" ${a.primary ? 'data-primary' : ''}>${esc(a.label)}</button>`).join('');
    const bar = typeof n.progress === 'number' ? `<div class="lzn-bar" role="progressbar" aria-valuenow="${Math.round(n.progress * 100)}" aria-valuemin="0" aria-valuemax="100"><i style="--p:${Math.round(Math.max(0, Math.min(1, n.progress)) * 100)}%"></i></div>` : '';
    const when = inCenter ? ` · ${n.at.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}` : '';
    return `<span class="lzn-ico">${icon(n.type in NOTE_LABEL ? n.type : 'info')}</span>
      <span class="lzn-note-k">LZN BOT · ${esc(n.type === 'info' || !NOTE_LABEL[n.type] ? L.app : NOTE_LABEL[n.type])}${when}</span>
      ${inCenter ? '' : `<button class="lzn-x" type="button" data-dismiss="${esc(n.id)}" aria-label="Dispensar">×</button>`}
      <span class="lzn-note-t">${esc(n.title)}</span>
      ${n.body ? `<span class="lzn-note-b">${esc(n.body)}</span>` : ''}${bar}${acts ? `<div class="lzn-acts">${acts}</div>` : ''}`;
  }

  /**
   * Notificação vinda de um evento REAL do Live OS.
   * { id?, type: mission|progress|project|finance|reminder|info, title, body?, progress?(0..1),
   *   actions?: [{ id, label, primary? }], priority?: low|normal|high, ttl?(ms; 0 = fica) }
   */
  function notify(input) {
    const n = { ...input, id: input.id || uid(), type: input.type || 'info', priority: input.priority || 'normal', at: new Date(), read: false };
    if (!n.title) throw new Error('[LZN BOT] notify() precisa de title');
    const existing = notes.findIndex((x) => x.id === n.id);
    if (existing >= 0) notes.splice(existing, 1); else unread++;
    notes.unshift(n);
    if (notes.length > 50) notes.pop();
    updateCount();
    emit('notify', n);

    if (panelOpen && view === 'notes') { markAllRead(); render(); return n.id; }

    // personagem aparece para entregar e depois volta
    if (['idle', 'hover', 'sleep'].includes(state) && !settings.minimized) {
      if (stage.dataset.peek) delete stage.dataset.peek;
      setState('deliver', { holdMs: 1600 });
    }
    SND.note();

    // limita a 3 visíveis, prioriza as mais importantes
    if (live.has(n.id)) dismiss(n.id, true);
    const el = document.createElement('article');
    el.className = 'lzn-note lzn-glass';
    el.dataset.priority = n.priority;
    el.innerHTML = noteHTML(n);
    stack.appendChild(el);
    const ttl = n.ttl ?? (n.priority === 'high' ? 0 : n.priority === 'low' ? 6000 : 9000);
    live.set(n.id, { el, n, timer: ttl ? setTimeout(() => dismiss(n.id), ttl) : 0 });
    const visible = [...live.values()].sort((a, b) => (PRIORITY[b.n.priority] - PRIORITY[a.n.priority]) || (b.n.at - a.n.at));
    visible.slice(3).forEach((v) => dismiss(v.n.id));
    return n.id;
  }
  function dismiss(id, instant = false) {
    const v = live.get(id);
    if (!v) return;
    clearTimeout(v.timer);
    live.delete(id);
    if (instant) { v.el.remove(); return; }
    v.el.dataset.out = '';
    setTimeout(() => v.el.remove(), 320);
  }
  function markAllRead() { notes.forEach((n) => (n.read = true)); unread = 0; updateCount(); }

  stack.addEventListener('click', (e) => {
    const d = e.target.closest('[data-dismiss]');
    if (d) { dismiss(d.dataset.dismiss); return; }
    const a = e.target.closest('[data-action]');
    if (a) { emit('action', { noteId: a.dataset.note, actionId: a.dataset.action }); dismiss(a.dataset.note); }
  });

  /* ---------- painel ---------- */
  let panelOpen = false, view = 'home', results = [], lastQuery = '';
  function openPanel(v = 'home') {
    wake();
    view = v;
    panelOpen = true;
    panel.dataset.on = '';
    stage.setAttribute('aria-expanded', 'true');
    if (v === 'notes') markAllRead();
    render();
    hush();
    if (v === 'home') setTimeout(() => input.focus({ preventScroll: true }), 60);
    clearTimeout(sleepTimer);
  }
  function closePanel() {
    if (!panelOpen) return;
    panelOpen = false;
    delete panel.dataset.on;
    stage.setAttribute('aria-expanded', 'false');
    armSleep();
  }

  const ACTIONS = [
    { id: 'search', ico: 'cloud', t: L.searchTitle, s: L.searchSub },
    { id: 'projects', ico: 'folder', t: 'Abrir projetos', s: 'Ir direto para os seus projetos' },
    { id: 'notes', ico: 'reminder', t: 'Ver notificações', s: `Tudo o que o ${L.app} avisou` },
    { id: 'ask', ico: 'grid', t: `Consultar ${L.app}`, s: 'Agenda, tarefas, metas e progresso' },
    { id: 'voice', ico: 'mic', t: 'Iniciar comando por voz', s: 'Fale “LZN, procura…”', kbd: '⌥ L' },
  ];

  function render() {
    $('.lzn-title').textContent = { home: L.greeting, results: 'Resultados', notes: 'Notificações', history: 'Histórico', settings: 'Ajustes' }[view];
    root.querySelectorAll('.lzn-tab').forEach((t) => t.setAttribute('aria-selected', String(t.dataset.view === view || (view === 'results' && t.dataset.view === 'home'))));
    let html = '';
    if (view === 'home') {
      html = ACTIONS.map((a) => `<button class="lzn-item" type="button" data-go="${a.id}"><span class="lzn-ico">${icon(a.ico)}</span><span><b>${a.t}</b><small>${a.s}</small></span>${a.kbd ? `<kbd>${a.kbd}</kbd>` : ''}</button>`).join('');
    } else if (view === 'results') {
      html = `<div class="lzn-sec">${results.length} ${results.length === 1 ? 'resultado' : 'resultados'} para “${esc(lastQuery)}”</div>` +
        (results.length ? results.map((r, i) => `<button class="lzn-item" type="button" data-result="${i}"><span class="lzn-ico">${icon(KIND[r.kind] || 'doc')}</span><span><b>${esc(r.title)}</b>${r.subtitle ? `<small>${esc(r.subtitle)}</small>` : ''}</span>${icon('arrow').replace('<svg', '<svg width="16" height="16" style="stroke:currentColor;fill:none;stroke-width:1.6;opacity:.5"')}</button>`).join('')
          : `<div class="lzn-empty">Nada encontrado ${esc(L.where)} para essa busca.<br>Tente outro nome, cliente ou ano.</div>`);
    } else if (view === 'notes') {
      html = notes.length
        ? notes.map((n) => `<article class="lzn-note" style="animation:none;padding:10px;border:0;background:none;box-shadow:none" data-priority="${esc(n.priority)}">${noteHTML(n, true)}</article>`).join('')
        : `<div class="lzn-empty">Nenhuma notificação ainda.<br>Elas aparecem aqui quando o ${esc(L.app)} registrar algo.</div>`;
    } else if (view === 'history') {
      html = history.length
        ? history.map((h) => `<div class="lzn-item" style="cursor:default"><span class="lzn-ico">${icon(h.who === 'user' ? 'mic' : 'grid')}</span><span><b>${esc(h.text)}</b><small>${h.who === 'user' ? 'Você' : 'LZN BOT'} · ${h.at.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</small></span></div>`).join('')
        : `<div class="lzn-empty">Nenhuma interação nesta sessão.</div>`;
    } else if (view === 'settings') {
      const sw = (k, t, s, dis = false) => `<label class="lzn-switch"><span><b>${t}</b><small>${s}</small></span><input type="checkbox" data-set="${k}" ${settings[k] ? 'checked' : ''} ${dis ? 'disabled' : ''}><i></i></label>`;
      html = sw('sounds', 'Sons', 'Toques curtos ao ouvir, concluir e avisar.') +
        sw('wake', 'Escuta por palavra-chave', voice.supported ? 'Fica atento a “LZN, …”. Desligada por padrão; o indicador de microfone aparece enquanto estiver ativa.' : 'Este navegador não oferece reconhecimento de voz.', !voice.supported) +
        sw('speak', 'Resposta falada', 'O LZN BOT lê as respostas em voz alta (beta).') +
        sw('autoSleep', 'Descansar quando parado', 'Dorme depois de alguns minutos sem interação.') +
        sw('reduced', 'Reduzir movimento', 'Animações mais suaves e sem saltos.') +
        sw('minimized', 'Minimizar para ícone', 'Esconde o personagem e deixa só o selo LZN.');
    }
    body.innerHTML = html;
  }

  body.addEventListener('click', (e) => {
    const go = e.target.closest('[data-go]')?.dataset.go;
    if (go === 'search') { input.placeholder = `O que você procura ${L.where}?`; input.focus(); return; }
    if (go === 'projects') { handleCommand('abre projetos', 'panel'); return; }
    if (go === 'notes') { view = 'notes'; markAllRead(); render(); return; }
    if (go === 'ask') { input.placeholder = 'Ex.: como está meu progresso hoje?'; input.focus(); return; }
    if (go === 'voice') { listen(); return; }
    const ri = e.target.closest('[data-result]')?.dataset.result;
    if (ri != null) {
      const item = results[+ri];
      emit('result', item);
      if (providers.open) providers.open(item); else if (item.href) location.href = item.href;
      return;
    }
    const a = e.target.closest('[data-action]');
    if (a) emit('action', { noteId: a.dataset.note, actionId: a.dataset.action });
  });
  body.addEventListener('change', (e) => {
    const k = e.target.dataset.set;
    if (!k) return;
    setSettings({ [k]: e.target.checked });
  });
  root.querySelectorAll('.lzn-tab').forEach((t) => t.addEventListener('click', () => { view = t.dataset.view; if (view === 'notes') markAllRead(); render(); }));
  panel.addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'close') closePanel();
    if (act === 'listen') listen();
  });
  $('.lzn-search').addEventListener('submit', (e) => {
    e.preventDefault();
    const v = input.value.trim();
    if (!v) return;
    input.value = '';
    handleCommand(v, 'text');
  });
  mic.addEventListener('click', (e) => { if (e.target.closest('[data-act="cancel"]')) cancel(); });

  /* ---------- comandos ---------- */
  let searchAbort = null;
  async function handleCommand(text, source = 'text') {
    wake();
    const cmd = parseCommand(text);
    log('user', text);
    emit('command', { ...cmd, source });
    switch (cmd.intent) {
      case 'empty': return say('Pode falar.', 'Ex.: “LZN, procura meu último projeto.”');
      case 'sleep': return goSleep();
      case 'notifications': return openPanel('notes');
      case 'search': return search(cmd.query);
      case 'agenda':
      case 'open': {
        const fn = cmd.intent === 'agenda' ? (providers.agenda || providers.open) : providers.open;
        if (!fn) return notConnected();
        setState('thinking');
        try {
          const ok = await fn(cmd.target);
          if (ok === false) { setState('idle'); return reply(`Não achei “${cmd.target}” no ${L.app}.`); }
          setState('success', { holdMs: 1600 });
          SND.success();
          return reply(`Abrindo ${cmd.target}.`);
        } catch (err) { return fail(err); }
      }
      case 'progress':
      case 'tasks': {
        const fn = providers[cmd.intent];
        if (!fn) return notConnected();
        setState('thinking');
        try {
          const r = await fn();
          setState('success', { holdMs: 1400 });
          SND.success();
          if (r?.items?.length && panelOpen) { results = r.items; lastQuery = r.label || 'tarefas de hoje'; view = 'results'; render(); }
          return reply(r?.title || 'Pronto.', r?.body || '', { progress: r?.progress });
        } catch (err) { return fail(err); }
      }
      default: { // pergunta livre → cérebro do LZN Assistant
        if (!providers.ask) return notConnected();
        setState('thinking');
        searchAbort?.abort();
        searchAbort = new AbortController();
        try {
          const r = await providers.ask(cmd.raw, { signal: searchAbort.signal });
          const textOut = typeof r === 'string' ? r : r?.text;
          if (r?.results?.length) { results = r.results; lastQuery = cmd.query; openPanel('results'); }
          setState('success', { holdMs: 1400 });
          return reply(textOut || 'Pronto.');
        } catch (err) { if (err?.notConnected) notConnected(); else if (err?.name !== 'AbortError') fail(err); }
      }
    }
  }
  function reply(title, sub = '', extra = {}) {
    log('bot', sub ? `${title} ${sub}` : title);
    say(title, sub, { ttl: 5200 });
    if (typeof extra.progress === 'number') notify({ type: 'progress', title, body: sub, progress: extra.progress, priority: 'low' });
  }
  function notConnected() {
    setState('idle');
    log('bot', L.notConnected);
    say(L.notConnected, L.notConnectedSub, { ttl: 5200 });
  }
  function fail(err) {
    console.error('[LZN BOT]', err);
    setState('idle');
    log('bot', 'Algo deu errado.');
    say('Algo deu errado.', 'Tente de novo em instantes.');
  }

  async function search(query) {
    if (!query) return say('O que eu procuro?', 'Ex.: “projetos de 2027”.');
    if (!providers.search) return notConnected();
    searchAbort?.abort();
    searchAbort = new AbortController();
    const { signal } = searchAbort;
    lastQuery = query;
    hush();
    setState('thinking');
    let shown = 0.04, real = null;
    core.setHolo({ title: L.holo, query, progress: shown });
    // indicador de carregamento: usa o progresso real se o provider informar
    const tick = setInterval(() => {
      shown = real != null ? real : shown + (0.9 - shown) * 0.08;
      core.setHolo({ progress: shown });
    }, 120);
    const t0 = performance.now();
    setTimeout(() => { if (!signal.aborted && state === 'thinking') setState('searching'); }, 380);
    try {
      const list = await providers.search(query, { signal, onProgress: (p) => (real = Math.max(0, Math.min(1, p))) });
      if (signal.aborted) return;
      const wait = Math.max(0, 900 - (performance.now() - t0)); // tempo mínimo para a animação ser lida
      await new Promise((r) => setTimeout(r, wait));
      clearInterval(tick);
      core.setHolo({ progress: 1 });
      results = Array.isArray(list) ? list : [];
      if (!results.length) {
        setState('idle');
        log('bot', `${L.notFound} (${query})`);
        say(L.notFound, `Nada para “${query}” ${L.where}.`);
        if (panelOpen) { view = 'results'; render(); }
        return;
      }
      setState('success', { holdMs: 1700 });
      SND.success();
      log('bot', `${results.length} resultados para “${query}”`);
      openPanel('results');
      say(L.found, `${results.length} ${results.length === 1 ? 'item' : 'itens'} para “${query}”.`);
    } catch (err) {
      clearInterval(tick);
      if (err?.name === 'AbortError') return;
      fail(err);
    } finally { clearInterval(tick); }
  }

  /* ---------- voz ---------- */
  const voice = (o.createVoice || createVoice)({   // o app de Mac injeta a voz nativa (SFSpeechRecognizer); o padrão é a Web Speech API
    onState(s) {
      if (s === 'listening') {
        wake();
        mic.dataset.on = '';
        mic.querySelector('.lzn-mic-t').textContent = 'Microfone ativo';
        setState('listening');
        SND.listen();
        say(L.listening, L.listeningSub, { ttl: 0, wave: true, speak: false });
      } else if (s === 'wake') {
        mic.dataset.on = '';
        mic.querySelector('.lzn-mic-t').textContent = 'Escuta por palavra-chave ativa';
      } else if (s === 'waiting') {
        say('Sim?', 'Pode falar.', { ttl: 3000, speak: false });
      } else { // idle
        if (!voice.wakeEnabled) delete mic.dataset.on;
        else mic.querySelector('.lzn-mic-t').textContent = 'Escuta por palavra-chave ativa';
        if (state === 'listening') { setState('idle'); hush(); }
      }
    },
    onPartial(t) { if (t) say(L.listening, t, { ttl: 0, wave: true, speak: false }); },
    onCommand(t) { hush(); if (!voice.wakeEnabled) delete mic.dataset.on; handleCommand(t, 'voice'); },
    onError(msg) { delete mic.dataset.on; setState('idle'); say('Não consegui ouvir.', msg, { ttl: 5000 }); },
    onLevel(v) {
      core.setAudioLevel(v);
      waveBars.forEach((b, i) => b.style.setProperty('--l', Math.max(0, v * (0.6 + Math.sin(i * 1.7 + performance.now() / 120) * 0.4)).toFixed(2)));
    },
  });

  function listen() {
    closePanel();
    if (!voice.supported) {
      say('Voz indisponível aqui.', 'Use o Chrome ou digite o comando no painel.', { ttl: 5000 });
      return;
    }
    voice.listenOnce();
  }
  function cancel() {
    searchAbort?.abort();
    voice.cancel();
    if (!voice.wakeEnabled) delete mic.dataset.on;
    SND.cancel();
    if (['listening', 'thinking', 'searching'].includes(state)) setState('idle');
    hush();
  }

  /* ---------- cursor: olhar, curiosidade e desvio ---------- */
  let base = stage.getBoundingClientRect();
  const measure = () => {
    const prev = stage.style.transition;
    stage.style.transition = 'none';
    const peek = stage.dataset.peek; delete stage.dataset.peek;
    base = stage.getBoundingClientRect();
    if (peek) stage.dataset.peek = peek;
    void stage.offsetWidth;
    stage.style.transition = prev;
  };
  addEventListener('resize', measure);
  let px = -1, py = -1, lastT = 0, speed = 0, moveRaf = 0, peekTimer = 0;
  const INTERACTIVE = 'a,button,input,select,textarea,[role="button"],[role="link"],[tabindex]:not([tabindex="-1"])';

  function peek() {
    if (stage.dataset.peek || panelOpen) return;
    core.startle();
    stage.dataset.peek = 'right';
    clearTimeout(peekTimer);
    const back = () => {
      const d = Math.hypot(px - (base.left + base.width / 2), py - (base.top + base.height / 2));
      if (d < Math.max(base.width, base.height) * 0.75) { peekTimer = setTimeout(back, 1200); return; }
      delete stage.dataset.peek;
    };
    peekTimer = setTimeout(back, 2600);
  }

  function onMove(e) {
    const now = performance.now();
    const dx = e.clientX - px, dy = e.clientY - py;
    if (px >= 0 && now > lastT) speed = speed * 0.6 + (Math.hypot(dx, dy) / (now - lastT)) * 0.4;
    px = e.clientX; py = e.clientY; lastT = now;
    if (moveRaf) return;
    moveRaf = requestAnimationFrame(() => {
      moveRaf = 0;
      const cx = base.left + base.width / 2, cy = base.top + base.height * 0.35;
      core.setLook((px - cx) / (innerWidth * 0.45), -(py - cy) / (innerHeight * 0.45));
      if (state === 'sleep' || panelOpen || settings.minimized) return;
      const d = Math.hypot(px - cx, py - (base.top + base.height / 2));
      const inside = px > base.left && px < base.right && py > base.top && py < base.bottom;

      // 1) chegou rápido → se esquiva (o usuário estava indo para outro lugar)
      if (d < 130 && speed > 1.4 && ['idle', 'hover'].includes(state)) { peek(); return; }
      // 2) cursor parado em cima de algo clicável da página que o bot cobre → sai da frente
      if (inside && !stage.dataset.peek) {
        const under = document.elementsFromPoint(px, py).find((el) => !root.contains(el));
        if (under?.closest(INTERACTIVE)) { peek(); return; }
      }
      // 3) aproximação calma → percebe e fica curioso (e clicável)
      if (d < 280 && state === 'idle') setState('hover');
      else if (d > 340 && state === 'hover') setState('idle');
    });
  }
  addEventListener('pointermove', onMove, { passive: true });

  /* ---------- clique, teclado ---------- */
  stage.addEventListener('click', () => {
    if (stage.dataset.peek) { delete stage.dataset.peek; return; }
    if (settings.minimized) { setSettings({ minimized: false }); return; }
    if (state === 'listening') { cancel(); return; }
    panelOpen ? closePanel() : openPanel('home');
  });
  function onKey(e) {
    if (e.altKey && e.code === 'KeyL') { e.preventDefault(); state === 'listening' ? cancel() : listen(); return; }
    if (e.key === 'Escape') {
      if (state === 'listening' || state === 'searching' || state === 'thinking') cancel();
      else if (panelOpen) { closePanel(); stage.focus(); }
    }
  }
  addEventListener('keydown', onKey);
  const onOutside = (e) => { if (panelOpen && !root.contains(e.target)) closePanel(); };
  document.addEventListener('pointerdown', onOutside);

  /* ---------- ajustes ---------- */
  function setSettings(patch) {
    settings = { ...settings, ...patch };
    if ('wake' in patch) settings.wake = voice.setWakeWord(patch.wake);
    if ('reduced' in patch) core.setReducedMotion(settings.reduced);
    if ('autoSleep' in patch) armSleep();
    if ('minimized' in patch) applyMinimized();
    save();
    if (panelOpen && view === 'settings') render();
  }
  function applyMinimized() {
    if (settings.minimized) {
      closePanel();
      core.setActive(false);
      stage.style.cssText = 'width:56px;height:56px;border-radius:50%';
      stage.setAttribute('aria-label', 'LZN BOT minimizado: restaurar');
      if (!stage.querySelector('.lzn-fallback')) stage.insertAdjacentHTML('afterbegin', '<span class="lzn-fallback lzn-mini" aria-hidden="true" style="inset:0;font-size:14px">LZN</span>');
      canvas.style.visibility = 'hidden';
    } else {
      stage.style.cssText = '';
      stage.setAttribute('aria-label', 'LZN BOT: abrir assistente');
      stage.querySelector('.lzn-mini')?.remove();
      canvas.style.visibility = '';
      core.setActive(true);
    }
    requestAnimationFrame(measure);
  }
  if (settings.minimized) applyMinimized();

  armSleep();

  /* ---------- API pública ---------- */
  return {
    on,
    setState: (s) => setState(s),
    getState: () => state,
    say,
    notify,
    dismiss,
    clearNotifications() { notes.length = 0; unread = 0; updateCount(); [...live.keys()].forEach((id) => dismiss(id)); },
    search,
    command: (text) => handleCommand(text, 'api'),
    listen,
    cancel,
    open: openPanel,
    close: closePanel,
    sleep: goSleep,
    wake,
    setProvider(name, fn) { providers[name] = fn; },
    setHolo: (d) => core.setHolo(d),
    getSettings: () => ({ ...settings }),
    setSettings,
    destroy() {
      voice.dispose();
      core.dispose();
      removeEventListener('pointermove', onMove);
      removeEventListener('keydown', onKey);
      removeEventListener('resize', measure);
      document.removeEventListener('pointerdown', onOutside);
      clearTimeout(stateTimer); clearTimeout(sleepTimer); clearTimeout(bubbleTimer); clearTimeout(peekTimer);
      root.remove();
    },
  };
}
