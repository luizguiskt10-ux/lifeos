/*
 * LZN BOT — voz (pt-BR)
 * ---------------------
 * Usa o reconhecimento de fala do navegador (Web Speech API).
 * - Chrome / Edge: completo.  Safari 14.1+: funciona com limitações.
 * - O microfone só abre depois da autorização do usuário.
 * - Escuta contínua por palavra-chave ("LZN, ...") é OPCIONAL e começa desligada.
 *
 * No app desktop (Tauri/Electron) o mesmo contrato pode ser atendido por
 * reconhecimento nativo do macOS: basta outro objeto com a mesma API.
 *
 * API
 *   const voice = createVoice({ onState, onPartial, onCommand, onError, onLevel })
 *   voice.supported           // boolean
 *   voice.listenOnce()        // aperta-e-fala (atalho, botão, clique)
 *   voice.cancel()            // cancela e fecha o microfone
 *   voice.setWakeWord(bool)   // escuta contínua aguardando "LZN"
 *   voice.speak(text)         // resposta falada (opcional)
 */

/* Variações de como o reconhecimento costuma escrever "LZN" em português. */
const WAKE = /^(?:(?:ei|hey|oi|e ai|ô|o)\s+)?(?:lzn|l\s*z\s*n|l\.?\s*z\.?\s*n\.?|elezen|ele\s*ze\s*ene|ele\s*z\s*ene|el\s*zen|eli\s*zen|lizen|lisen|elzen|ele\s*zen|bot\s*lzn|lzn\s*bot)\b[\s,.:!-]*/i;

export function normalize(text) {
  return String(text || '')
    .toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Remove a palavra-chave. Retorna { woke, rest }. */
export function stripWake(text) {
  const n = normalize(text);
  const m = n.match(WAKE);
  return m ? { woke: true, rest: n.slice(m[0].length).trim() } : { woke: false, rest: n };
}

/**
 * Interpreta um comando falado ou digitado.
 * Retorna { intent, query?, target?, raw }.
 * Intenções: search | open | progress | tasks | notifications | agenda | sleep | ask
 */
export function parseCommand(text) {
  const raw = String(text || '').trim();
  // duas versões do mesmo texto, com o mesmo comprimento:
  //   n = sem acentos (para reconhecer a intenção)   l = com acentos (para exibir a busca)
  const orig = raw.normalize('NFC').replace(/\s+/g, ' ').trim();
  const l0 = orig.toLowerCase();
  const n0 = l0.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const same = n0.length === l0.length;
  const w = n0.match(WAKE);
  let off = w ? w[0].length : 0;
  let n = n0.slice(off), l = (same ? l0 : n0).slice(off);
  const tail = n.match(/[\s?!.]+$/);
  if (tail) { n = n.slice(0, tail.index); l = l.slice(0, tail.index); }
  const s = n.trim();
  if (!s) return { intent: 'empty', raw };
  const lead = n.length - n.trimStart().length;
  const show = (m, g) => cleanQuery(l.slice(lead + m.indices[g][0], lead + m.indices[g][1]));

  if (/^(dorme|descansa|vai descansar|modo descanso|tchau|ate mais)\b/.test(s)) return { intent: 'sleep', raw };
  if (/\b(notificac\w*|avisos?|novidades)\b/.test(s) && !/\b(procura|pesquisa|busca)\b/.test(s)) return { intent: 'notifications', raw };
  if (/\b(progresso|como (esta|estou|ta|to) (meu dia|hoje|indo)|como estou|minhas metas de hoje)\b/.test(s)) return { intent: 'progress', raw };
  if (/\b(tarefas?|pendencias?|pendentes?|o que falta)\b/.test(s) && !/\b(procura|pesquisa|busca|encontra)\b/.test(s)) return { intent: 'tasks', raw };

  const open = s.match(/^(?:abre|abrir|abra|mostra|mostre|me mostra|vai para|vai pra|leva para|leva pra)\s+(?:(?:a|o|as|os|minha|meu|minhas|meus)\s+)?(.+)$/d);
  if (open) {
    const target = show(open, 1);
    if (/^agenda\b/.test(open[1])) return { intent: 'agenda', target, raw };
    return { intent: 'open', target, raw };
  }

  const search = s.match(/^(?:procura|procure|procurar|pesquisa|pesquise|pesquisar|busca|busque|buscar|encontra|encontre|encontrar|acha|ache|achar|localiza|localize)\s+(?:(?:por|pelo|pela|o|a|os|as|meu|minha|meus|minhas|aquele|aquela|aqueles|aquelas|um|uma)\s+)*(.+)$/d);
  if (search) return { intent: 'search', query: show(search, 1), raw };

  return { intent: 'ask', query: l.trim(), raw };
}

function cleanQuery(q) {
  return q
    .replace(/(^|\s)(no|na|nos|nas) (cloud|nuvem|drive|live os|sistema)(?=\s|$)/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function createVoice(handlers = {}) {
  const SR = typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition);
  const h = { onState() {}, onPartial() {}, onCommand() {}, onError() {}, onLevel() {}, ...handlers };
  let rec = null;
  let mode = 'off';        // off | once | wake
  let wakeEnabled = false;
  let awaitingAfterWake = false;
  let stream = null, audioCtx = null, levelRaf = 0;

  async function openMeter() {
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      const src = audioCtx.createMediaStreamSource(stream);
      const an = audioCtx.createAnalyser();
      an.fftSize = 512;
      src.connect(an);
      const buf = new Uint8Array(an.fftSize);
      const tick = () => {
        an.getByteTimeDomainData(buf);
        let sum = 0;
        for (const v of buf) { const d = (v - 128) / 128; sum += d * d; }
        h.onLevel(Math.min(1, Math.sqrt(sum / buf.length) * 4));
        levelRaf = requestAnimationFrame(tick);
      };
      tick();
    } catch { /* sem medidor: o reconhecimento ainda funciona */ }
  }
  function closeMeter() {
    cancelAnimationFrame(levelRaf);
    stream?.getTracks().forEach((t) => t.stop());
    audioCtx?.close?.();
    stream = null; audioCtx = null;
    h.onLevel(0);
  }

  function build(continuous) {
    const r = new SR();
    r.lang = 'pt-BR';
    r.interimResults = true;
    r.continuous = continuous;
    r.maxAlternatives = 1;
    r.onresult = (e) => {
      let interim = '', final = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const txt = e.results[i][0].transcript;
        if (e.results[i].isFinal) final += txt; else interim += txt;
      }
      if (mode === 'wake') {
        const heard = final || interim;
        const { woke, rest } = stripWake(heard);
        if (!awaitingAfterWake && woke) { awaitingAfterWake = true; h.onState('listening'); openMeter(); }
        if (awaitingAfterWake) h.onPartial(rest);
        if (final && awaitingAfterWake) {
          awaitingAfterWake = false;
          closeMeter();
          if (rest) h.onCommand(final); else h.onState('waiting');
        }
        return;
      }
      if (interim) h.onPartial(interim);
      if (final) h.onCommand(final);
    };
    r.onerror = (e) => {
      if (e.error === 'no-speech' || e.error === 'aborted') return;
      h.onError(e.error === 'not-allowed' || e.error === 'service-not-allowed'
        ? 'Sem permissão para o microfone.'
        : `Não consegui ouvir (${e.error}).`);
      if (e.error === 'not-allowed') { wakeEnabled = false; mode = 'off'; }
    };
    r.onend = () => {
      closeMeter();
      if (mode === 'wake' && wakeEnabled) { try { r.start(); } catch {} return; }
      if (mode === 'once') { mode = wakeEnabled ? 'wake' : 'off'; h.onState('idle'); if (wakeEnabled) startWake(); }
    };
    return r;
  }

  function stopRec() { if (rec) { rec.onend = null; try { rec.abort(); } catch {} rec = null; } closeMeter(); }

  function startWake() {
    stopRec();
    mode = 'wake';
    rec = build(true);
    try { rec.start(); h.onState('wake'); } catch { /* já iniciado */ }
  }

  return {
    supported: !!SR,
    listenOnce() {
      if (!SR) { h.onError('Este navegador não tem reconhecimento de voz. Use o Chrome ou digite o comando.'); return; }
      stopRec();
      mode = 'once';
      rec = build(false);
      try { rec.start(); h.onState('listening'); openMeter(); }
      catch { h.onError('O microfone não pôde ser iniciado.'); }
    },
    cancel() {
      const keepWake = wakeEnabled;
      stopRec();
      mode = 'off';
      h.onState('idle');
      if (keepWake) startWake();
    },
    setWakeWord(on) {
      wakeEnabled = !!on && !!SR;
      if (wakeEnabled) startWake(); else { stopRec(); mode = 'off'; h.onState('idle'); }
      return wakeEnabled;
    },
    get wakeEnabled() { return wakeEnabled; },
    speak(text) {
      if (!('speechSynthesis' in window) || !text) return;
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'pt-BR';
      u.rate = 1.05;
      const v = speechSynthesis.getVoices().find((x) => x.lang?.toLowerCase().startsWith('pt'));
      if (v) u.voice = v;
      speechSynthesis.cancel();
      speechSynthesis.speak(u);
    },
    dispose() { wakeEnabled = false; stopRec(); },
  };
}
