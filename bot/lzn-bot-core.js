/*
 * LZN BOT — núcleo 3D (personagem + máquina de estados)
 * ----------------------------------------------------
 * Personagem procedural em Three.js: cabeça cromada com visor e olhos de luz,
 * boné LZN, fones, moletom técnico, tênis chunky e anéis de energia.
 *
 * Não depende de nenhum arquivo externo. Quando existir um modelo 3D
 * profissional (.glb com rig), passe `modelUrl`: o núcleo carrega o modelo,
 * usa as animações dele por nome de estado e mantém a mesma API.
 *
 * API
 *   const core = createBotCore(canvas, { modelUrl?, reducedMotion? })
 *   core.setState('idle'|'hover'|'listening'|'thinking'|'searching'|'success'|'sleep'|'deliver')
 *   core.setLook(x, y)        // -1..1, para onde o bot olha (cursor)
 *   core.startle()            // susto rápido (cursor chegou rápido)
 *   core.setAudioLevel(v)     // 0..1, nível da voz enquanto escuta
 *   core.setHolo({ title, query, progress })
 *   core.setActive(bool)      // pausa o render (economia de energia)
 *   core.setReducedMotion(bool)
 *   core.refreshTheme()       // relê --lzn-light / --cy (o observer já faz isso ao trocar data-theme)
 *   core.dispose()
 */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

export const BOT_STATES = ['idle', 'hover', 'listening', 'thinking', 'searching', 'success', 'sleep', 'deliver'];

/* Quadros por segundo por estado: parado gasta pouco, ação fica fluida. */
const FPS = { idle: 24, hover: 60, listening: 60, thinking: 60, searching: 60, success: 60, sleep: 12, deliver: 60 };

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const damp = (cur, tgt, speed, dt) => cur + (tgt - cur) * (1 - Math.exp(-speed * dt));

/* ---------- texturas desenhadas em canvas ---------- */
function canvasTex(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return { c, ctx: c.getContext('2d'), tex };
}

function wordmark(text, w = 512, h = 256, size = 150) {
  const t = canvasTex(w, h);
  const { ctx } = t;
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = '#f5f5f2';
  ctx.font = `800 ${size}px "Inter", "Helvetica Neue", Arial, sans-serif`;
  if ('letterSpacing' in ctx) ctx.letterSpacing = `${Math.round(size * 0.02)}px`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, w / 2, h / 2 + size * 0.04);
  t.tex.needsUpdate = true;
  return t.tex;
}

/* Grão fino para o tecido (identidade granulada do Live OS). */
function radialTex(inner = 'rgba(255,255,255,1)', outer = 'rgba(255,255,255,0)', size = 128) {
  const t = canvasTex(size, size);
  const g = t.ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, inner);
  g.addColorStop(1, outer);
  t.ctx.fillStyle = g;
  t.ctx.fillRect(0, 0, size, size);
  t.tex.needsUpdate = true;
  return t.tex;
}

/* ---------- olhos: desenhados por expressão ---------- */
export function createEyes() {
  const W = 528, H = 320;
  const t = canvasTex(W, H);
  const { ctx } = t;
  let lastKey = '';
  let glow = 'rgba(255,255,255,0.95)';

  function pill(cx, cy, w, h, ang, r) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(ang);
    const rr = Math.min(r, h / 2, w / 2);
    ctx.beginPath();
    ctx.roundRect(-w / 2, -h / 2, w, h, rr);
    ctx.fill();
    ctx.restore();
  }

  function draw(p) {
    // p: { expr, blink(0..1 aberto), lookX, lookY, bright, scan }
    const key = `${p.expr}|${p.blink.toFixed(2)}|${p.lookX.toFixed(2)}|${p.lookY.toFixed(2)}|${p.bright.toFixed(2)}|${p.expr === 'scan' ? p.scan.toFixed(2) : ''}`;
    if (key === lastKey) return;
    lastKey = key;

    ctx.clearRect(0, 0, W, H);
    ctx.globalAlpha = clamp(p.bright, 0, 1);
    // núcleo branco-quente, brilho na cor do tema
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#ffffff';
    ctx.shadowColor = glow;
    ctx.shadowBlur = 38;
    ctx.lineCap = 'round';

    const ox = p.lookX * 46, oy = -p.lookY * 26;
    const L = { x: W * 0.32 + ox, y: H * 0.52 + oy };
    const R = { x: W * 0.68 + ox, y: H * 0.52 + oy };
    const open = clamp(p.blink, 0.06, 1);

    switch (p.expr) {
      case 'happy':
        ctx.lineWidth = 24;
        for (const e of [L, R]) { ctx.beginPath(); ctx.arc(e.x, e.y + 24, 46, Math.PI * 1.12, Math.PI * 1.88); ctx.stroke(); }
        break;
      case 'closed':
        ctx.lineWidth = 16;
        for (const e of [L, R]) { ctx.beginPath(); ctx.arc(e.x, e.y - 18, 44, Math.PI * 0.18, Math.PI * 0.82); ctx.stroke(); }
        break;
      case 'wide':
        pill(L.x, L.y, 96, 104 * open, 0, 40);
        pill(R.x, R.y, 96, 104 * open, 0, 40);
        break;
      case 'surprised':
        for (const e of [L, R]) { ctx.beginPath(); ctx.ellipse(e.x, e.y, 50, 54 * open, 0, 0, Math.PI * 2); ctx.fill(); }
        break;
      case 'focus':
        pill(L.x, L.y + 8, 118, 40 * open, 0.12, 20);
        pill(R.x, R.y - 4, 112, 72 * open, -0.2, 26);
        break;
      case 'scan': {
        pill(L.x, L.y, 120, 52 * open, 0.1, 22);
        pill(R.x, R.y, 120, 52 * open, -0.1, 22);
        // linha de varredura atravessando o visor
        const sx = W * 0.12 + p.scan * W * 0.76;
        ctx.globalAlpha = clamp(p.bright, 0, 1) * 0.55;
        ctx.fillRect(sx - 3, H * 0.22, 6, H * 0.6);
        break;
      }
      default: // 'normal' — olhar confiante, cantos internos mais baixos
        pill(L.x, L.y, 122, 66 * open, 0.2, 26);
        pill(R.x, R.y, 122, 66 * open, -0.2, 26);
    }
    ctx.globalAlpha = 1;
    t.tex.needsUpdate = true;
  }
  return { tex: t.tex, draw, setColor: (c) => { glow = `#${c.getHexString()}`; lastKey = ''; } };
}

/* ---------- holograma da busca ---------- */
function createHolo() {
  const W = 512, H = 300;
  const t = canvasTex(W, H);
  const { ctx } = t;
  let data = { title: 'BUSCANDO', query: '', progress: 0 };
  let lastKey = '';
  let rgb = '255,255,255';
  function draw(time) {
    const scan = (time * 0.6) % 1;
    const key = `${data.title}|${data.query}|${data.progress.toFixed(2)}|${scan.toFixed(2)}`;
    if (key === lastKey) return;
    lastKey = key;
    ctx.clearRect(0, 0, W, H);
    ctx.strokeStyle = `rgba(${rgb},0.85)`;
    ctx.fillStyle = `rgba(${rgb},0.07)`;
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.roundRect(8, 8, W - 16, H - 16, 26); ctx.fill(); ctx.stroke();
    // linhas de interface
    ctx.fillStyle = `rgba(${rgb},0.2)`;
    for (let i = 0; i < 4; i++) ctx.fillRect(40, 150 + i * 22, (W - 80) * (0.4 + ((i * 37) % 50) / 100), 8);
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 30px "Inter", Arial, sans-serif';
    ctx.fillText(data.title, 40, 62);
    ctx.font = '500 26px "Inter", Arial, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    const q = data.query.length > 26 ? data.query.slice(0, 25) + '…' : data.query;
    ctx.fillText(q ? `“${q}”` : '', 40, 108);
    // barra de progresso
    ctx.fillStyle = `rgba(${rgb},0.16)`;
    ctx.beginPath(); ctx.roundRect(40, H - 58, W - 80, 12, 6); ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.roundRect(40, H - 58, (W - 80) * clamp(data.progress, 0.02, 1), 12, 6); ctx.fill();
    // varredura
    ctx.fillStyle = `rgba(${rgb},0.12)`;
    ctx.fillRect(8, 8 + scan * (H - 40), W - 16, 24);
    t.tex.needsUpdate = true;
  }
  return {
    tex: t.tex, draw, set: (d) => { data = { ...data, ...d }; lastKey = ''; },
    setColor: (c) => { rgb = [c.r, c.g, c.b].map((v) => Math.round(v * 255)).join(','); lastKey = ''; },
  };
}

/* ---------- cor da luz (vem do tema do Live OS: --cy) ---------- */
function readLight() {
  try {
    const v = getComputedStyle(document.documentElement).getPropertyValue('--lzn-light').trim()
      || getComputedStyle(document.documentElement).getPropertyValue('--cy').trim();
    if (v) return new THREE.Color(v);
  } catch (e) { /* sem DOM: usa branco */ }
  return new THREE.Color(0xffffff);
}
/* luz "quente no centro": cor do tema misturada com branco, para não virar neon chapado */
const tint = (c, k) => c.clone().lerp(new THREE.Color(0xffffff), k);
const cssColor = (c) => `#${c.getHexString()}`;

/* ---------- construção do personagem ---------- */
/* braços invisíveis: só existem para levar as mãos flutuantes até onde precisam (IK) */
const UPPER = 0.3, FORE = 0.3;
const GR = 0.5;            // raio da cúpula
const GC = 0.72;           // altura do centro da cúpula (no tronco)

/* paleta do tema: --cy, --bl, --vi (a mesma do gradiente do Life OS) */
function readPalette() {
  const fb = ['#3DE8FF', '#2F4BFF', '#8A5CFF'];
  try {
    const cs = getComputedStyle(document.documentElement);
    return ['--cy', '--bl', '--vi'].map((k, i) => new THREE.Color(cs.getPropertyValue(k).trim() || fb[i]));
  } catch (e) { return fb.map((c) => new THREE.Color(c)); }
}

/* aura: três manchas desfocadas nas cores do tema, com grão (o "orbe granulado") */
function createAura() {
  const S = 256;
  const t = canvasTex(S, S);
  const { ctx } = t;
  const noise = document.createElement('canvas'); noise.width = noise.height = S;
  const nctx = noise.getContext('2d');
  const id = nctx.createImageData(S, S);
  for (let i = 0; i < id.data.length; i += 4) { const v = Math.random() * 255; id.data[i] = id.data[i + 1] = id.data[i + 2] = v; id.data[i + 3] = 34; }
  nctx.putImageData(id, 0, 0);
  function draw(pal) {
    ctx.clearRect(0, 0, S, S);
    const blob = (x, y, r, c, a) => {
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      const rgb = [c.r, c.g, c.b].map((v) => Math.round(v * 255)).join(',');
      g.addColorStop(0, `rgba(${rgb},${a})`); g.addColorStop(0.55, `rgba(${rgb},${a * 0.35})`); g.addColorStop(1, `rgba(${rgb},0)`);
      ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
    };
    blob(S * 0.38, S * 0.4, S * 0.42, pal[0], 1);
    blob(S * 0.64, S * 0.5, S * 0.44, pal[1], 1);
    blob(S * 0.48, S * 0.66, S * 0.4, pal[2], 1);
    // grão só onde existe cor
    ctx.globalCompositeOperation = 'source-atop';
    ctx.drawImage(noise, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    // borda some em círculo
    ctx.globalCompositeOperation = 'destination-in';
    const m = ctx.createRadialGradient(S / 2, S / 2, S * 0.2, S / 2, S / 2, S / 2);
    m.addColorStop(0, 'rgba(0,0,0,1)'); m.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = m; ctx.fillRect(0, 0, S, S);
    ctx.globalCompositeOperation = 'source-over';
    t.tex.needsUpdate = true;
  }
  return { tex: t.tex, draw };
}

/* brilho cromado de 4 pontas (aparece na comemoração) */
function sparkleTex() {
  const S = 128;
  const t = canvasTex(S, S);
  const { ctx } = t;
  const c = S / 2;
  const g = ctx.createRadialGradient(c, c, 0, c, c, c);
  g.addColorStop(0, 'rgba(255,255,255,0.9)'); g.addColorStop(0.18, 'rgba(255,255,255,0.25)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  ctx.moveTo(c, 4);
  ctx.quadraticCurveTo(c + 6, c - 6, S - 4, c);
  ctx.quadraticCurveTo(c + 6, c + 6, c, S - 4);
  ctx.quadraticCurveTo(c - 6, c + 6, 4, c);
  ctx.quadraticCurveTo(c - 6, c - 6, c, 4);
  ctx.fill();
  t.tex.needsUpdate = true;
  return t.tex;
}

/* corpo do fantasma: cúpula + saia que afina e abre numa barra ondulada */
function ghostGeometry() {
  const pts = [];
  pts.push(new THREE.Vector2(0.001, 0.1), new THREE.Vector2(0.3, 0.07), new THREE.Vector2(0.43, 0.02));   // fundo côncavo
  const skirt = [[0.47, -0.02], [0.455, 0.06], [0.44, 0.16], [0.45, 0.3], [0.475, 0.45], [0.493, 0.6]];
  for (const [r, y] of skirt) pts.push(new THREE.Vector2(r, y));
  for (let i = 0; i <= 24; i++) { const a = (i / 24) * (Math.PI / 2); pts.push(new THREE.Vector2(Math.max(0.001, GR * Math.cos(a)), GC + GR * Math.sin(a))); }
  const g = new THREE.LatheGeometry(pts, 72);
  g.userData.base = g.attributes.position.array.slice();
  return g;
}

function buildCharacter(maxAniso) {
  const light = readLight();
  const pal = readPalette();
  const M = {
    // casco: grafite profundo com verniz e um brilho de borda na cor do tema
    shell: new THREE.MeshPhysicalMaterial({ color: 0x08080a, metalness: 0.1, roughness: 0.38, clearcoat: 1, clearcoatRoughness: 0.08, sheen: 0.55, sheenRoughness: 0.22, sheenColor: tint(light, 0.1), envMapIntensity: 0.55 }),
    visor: new THREE.MeshPhysicalMaterial({ color: 0x000000, metalness: 0.3, roughness: 0.03, clearcoat: 1, clearcoatRoughness: 0.02 }),
    chrome: new THREE.MeshStandardMaterial({ color: 0xf0f0ee, metalness: 1, roughness: 0.1 }),
    gunmetal: new THREE.MeshStandardMaterial({ color: 0x3c3c42, metalness: 1, roughness: 0.24 }),
    glow: new THREE.MeshBasicMaterial({ color: tint(light, 0.35), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }),
  };
  const glows = [];
  const glowMat = () => { const m = M.glow.clone(); glows.push(m); return m; };

  const root = new THREE.Group();
  const hips = new THREE.Group(); hips.position.y = 0.4;     // flutua: a barra fica acima do chão
  root.add(hips);
  // sem pernas: grupos vazios mantêm a mesma interface de pose
  const legs = {};
  for (const side of ['L', 'R']) { const hip = new THREE.Group(), knee = new THREE.Group(), foot = new THREE.Group(); hip.add(knee); knee.add(foot); hips.add(hip); legs[side] = { hip, knee, foot }; }

  const torso = new THREE.Group(); torso.position.y = 0.04;
  hips.add(torso);
  const bodyGeo = ghostGeometry();
  const body = new THREE.Mesh(bodyGeo, M.shell);
  // filete cromado na barra
  const hemLine = new THREE.Mesh(new THREE.TorusGeometry(0.47, 0.007, 6, 96), M.chrome);
  hemLine.rotation.x = Math.PI / 2; hemLine.position.y = -0.02;
  const chest = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.1), new THREE.MeshBasicMaterial({ map: wordmark('LZN'), transparent: true, depthWrite: false, toneMapped: false, opacity: 0.85 }));
  chest.position.set(0, 0.3, 0.452); chest.rotation.x = -0.06;
  torso.add(body, chest);

  /* mãos flutuantes (os braços existem, mas não aparecem) */
  const arms = {};
  for (const side of ['L', 'R']) {
    const s = side === 'L' ? -1 : 1;
    const shoulder = new THREE.Group(); shoulder.position.set(0.4 * s, 0.72, 0.05);
    const elbow = new THREE.Group(); elbow.position.y = -UPPER;
    const hand = new THREE.Group(); hand.position.y = -FORE;
    const palm = new THREE.Mesh(new THREE.SphereGeometry(0.088, 20, 14), M.shell);
    palm.scale.set(0.95, 1.12, 0.8);
    const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.022, 0.04, 4, 8), M.shell);
    thumb.position.set(-0.06 * s, 0.015, 0.03); thumb.rotation.z = 0.8 * s;
    const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.052, 0.011, 8, 24), M.chrome);
    cuff.rotation.x = Math.PI / 2; cuff.position.y = 0.075;
    hand.add(palm, thumb, cuff);
    elbow.add(hand);
    shoulder.add(elbow);
    torso.add(shoulder);
    arms[side] = { shoulder, elbow, hand };
  }

  /* cabeça = rosto deslizando sobre a cúpula (gira em volta do centro dela) */
  const head = new THREE.Group(); head.position.y = GC;
  torso.add(head);
  const PH = Math.PI / 2;
  const seg = (r, w, t0, t1) => new THREE.SphereGeometry(r, 48, 24, PH - w / 2, w, t0, t1 - t0);
  const frame = new THREE.Mesh(seg(GR * 1.006, 1.98, 1.02, 1.98), M.chrome);
  const visor = new THREE.Mesh(seg(GR * 1.012, 1.9, 1.06, 1.94), M.visor);
  const eyes = createEyes();
  const face = new THREE.Mesh(seg(GR * 1.018, 1.62, 1.1, 1.9), new THREE.MeshBasicMaterial({ map: eyes.tex, transparent: true, depthWrite: false, toneMapped: false }));
  const eyeGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: radialTex('rgba(255,255,255,0.6)'), color: light, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.4 }));
  eyeGlow.scale.set(0.9, 0.42, 1);
  eyeGlow.position.set(0, -0.02, 0.56);

  // luzes laterais (reagem à voz) e farol no topo
  const phoneRings = [], cups = [];
  for (const s of [-1, 1]) {
    const cup = new THREE.Group(); cup.position.set(GR * 0.985 * s, 0.02, 0); cup.rotation.z = (Math.PI / 2) * s;
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.11, 0.04, 32), M.gunmetal);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.012, 8, 32), M.chrome);
    rim.rotation.x = Math.PI / 2; rim.position.y = -0.02;
    const lightRing = new THREE.Mesh(new THREE.TorusGeometry(0.065, 0.012, 8, 32), glowMat());
    lightRing.rotation.x = Math.PI / 2; lightRing.position.y = -0.024;
    cup.add(disc, rim, lightRing);
    head.add(cup);
    phoneRings.push(lightRing); cups.push(cup);
  }
  const stub = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.024, 0.07, 12), M.chrome);
  stub.position.y = GR + 0.02;
  const micBase = new THREE.Mesh(new THREE.SphereGeometry(0.036, 16, 12), M.gunmetal);
  micBase.position.y = GR + 0.065;
  const micTip = new THREE.Mesh(new THREE.SphereGeometry(0.03, 16, 12), glowMat());
  micTip.position.y = GR + 0.07;
  head.add(frame, visor, face, eyeGlow, stub, micBase, micTip);

  /* aura granulada nas cores do tema (atrás do corpo) */
  const aura = createAura();
  aura.draw(pal);
  const auraSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: aura.tex, transparent: true, depthWrite: false, opacity: 0.4, toneMapped: false }));
  auraSprite.scale.set(2.1, 2.1, 1);
  auraSprite.position.set(0, 1.05, -0.9);
  auraSprite.renderOrder = -1;

  /* anéis, partículas, brilhos, holograma, sombra */
  const fx = new THREE.Group(); fx.position.y = 1.16;
  const rings = [];
  for (let i = 0; i < 2; i++) {
    const g = new THREE.Group();
    const core = new THREE.Mesh(new THREE.TorusGeometry(0.72 + i * 0.12, 0.007, 6, 128), glowMat());
    const halo = new THREE.Mesh(new THREE.TorusGeometry(0.72 + i * 0.12, 0.028, 6, 128), glowMat());
    g.add(core, halo);
    g.rotation.set(Math.PI / 2 + (i ? -0.5 : 0.35), 0, i ? 0.4 : -0.25);
    fx.add(g);
    rings.push({ g, core, halo });
  }
  const N = 120;
  const pos = new Float32Array(N * 3);
  const seeds = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    seeds[i * 3] = Math.random() * Math.PI * 2;
    seeds[i * 3 + 1] = 0.5 + Math.random() * 0.6;
    seeds[i * 3 + 2] = Math.random() * 2 - 1;
  }
  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const pMat = new THREE.PointsMaterial({ size: 0.03, map: radialTex(), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, color: tint(light, 0.3) });
  glows.push(pMat);
  const particles = new THREE.Points(pGeo, pMat);
  fx.add(particles);

  const sTex = sparkleTex();
  const SPARK = [[-0.62, 0.42, 0.2, 0.22], [0.66, 0.3, 0.15, 0.16], [0.5, 0.72, -0.1, 0.12], [-0.42, -0.2, 0.35, 0.12], [0.08, 0.86, 0.1, 0.15], [-0.75, 0.05, -0.2, 0.1], [0.7, -0.28, 0.3, 0.13]];
  const sparkles = SPARK.map(([x, y, z, s], i) => {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: sTex, transparent: true, opacity: 0, depthWrite: false, toneMapped: false, color: i % 2 ? tint(pal[0], 0.6) : 0xffffff }));
    sp.position.set(x, y, z); sp.userData.s = s; sp.userData.ph = i * 1.7;
    fx.add(sp);
    return sp;
  });

  const holo = createHolo();
  const holoMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.74, 0.44), new THREE.MeshBasicMaterial({ map: holo.tex, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, toneMapped: false }));
  holoMesh.position.set(0.56, 1.02, 0.55);
  holoMesh.rotation.y = -0.5;

  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.6), new THREE.MeshBasicMaterial({ map: radialTex('rgba(0,0,0,0.7)', 'rgba(0,0,0,0)'), transparent: true, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.005;
  // reflexo da cor do tema no "chão", embaixo do fantasma
  const floorGlow = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.5), new THREE.MeshBasicMaterial({ map: radialTex('rgba(255,255,255,0.8)'), color: tint(light, 0.2), transparent: true, opacity: 0.18, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
  floorGlow.rotation.x = -Math.PI / 2;
  floorGlow.position.y = 0.01;
  shadow.add(floorGlow); floorGlow.rotation.x = 0; floorGlow.position.set(0, 0, 0.002);

  root.add(fx, holoMesh, auraSprite);

  /* barra ondulada: só os vértices de baixo se mexem */
  const posAttr = bodyGeo.attributes.position, base = bodyGeo.userData.base;
  function waveHem(t, amp) {
    const a = posAttr.array;
    for (let i = 0; i < a.length; i += 3) {
      const y = base[i + 1];
      if (y > 0.3) continue;
      const x = base[i], z = base[i + 2];
      const w = Math.pow(1 - Math.max(0, y + 0.02) / 0.32, 2) * amp;
      const ph = Math.atan2(x, z) * 5 + t * 2.2;
      const k = 1 + w * 0.045 * Math.sin(ph + 1.2);
      a[i] = x * k; a[i + 2] = z * k;
      a[i + 1] = y + w * 0.045 * Math.sin(ph);
    }
    posAttr.needsUpdate = true;
    bodyGeo.computeVertexNormals();
  }
  hemLine.visible = false;   // a barra ondula; um anel rígido brigaria com ela

  function setLight(c) {
    const p = readPalette();
    for (const m of glows) m.color.copy(tint(c, 0.35));
    pMat.color.copy(tint(c, 0.3));
    eyeGlow.material.color.copy(c);
    M.shell.sheenColor.copy(tint(c, 0.15));
    floorGlow.material.color.copy(tint(c, 0.2));
    sparkles.forEach((sp, i) => { if (i % 2) sp.material.color.copy(tint(p[0], 0.6)); });
    aura.draw(p);
    eyes.setColor(c);
    holo.setColor(c);
  }
  setLight(light);

  return {
    root, shadow, hips, torso, head, legs, arms, eyes, eyeGlow, phoneRings, cups, micTip, rings, particles, seeds, holo, holoMesh,
    aura: auraSprite, sparkles, waveHem, floorGlow,
    materials: M, setLight,
  };
}

/* ---------- poses por estado ---------- */
function targetPose(state, t, ctx) {
  const { look, idleAct, reduced, audio, actT } = ctx;
  const amp = reduced ? 0.35 : 1;
  const p = {
    rootY: 0.035 * Math.sin(t * 1.5) * amp, rootRotY: 0, rootX: 0, hipsY: 0.4, torsoX: 0, torsoZ: 0, breath: 0.012 * Math.sin(t * 1.7) * amp,
    headX: -look.y * 0.22, headY: look.x * 0.5, headZ: 0,
    shLx: -0.25, shLy: 0, shLz: -0.26, elLx: -0.95, elLy: 0, elLz: 0, shRx: -0.25, shRy: 0, shRz: 0.26, elRx: -0.95, elRy: 0, elRz: 0,
    hipLx: 0, hipRx: 0, kneeLx: 0, kneeRx: 0,
    expr: 'normal', bright: 1, lookX: look.x, lookY: look.y,
    rings: 0, ringSpeed: 0.4, particles: 0, holo: 0, phone: 0.15, mic: 0.1, speed: 7,
    aura: 0.55, sparkle: 0, hem: 1,
    ik: null,                 // mãos que vão até um ponto (lateral da cabeça, queixo, holograma, colo)
  };
  const sway = Math.sin(t * 1.5 - 0.6) * 0.06 * amp;   // mãos flutuam um pouco atrasadas em relação ao corpo
  p.shLx += sway; p.shRx += sway;

  switch (state) {
    case 'idle': {
      p.headZ = Math.sin(t * 0.6) * 0.04 * amp;
      p.rootX = Math.sin(t * 0.5) * 0.015 * amp;
      if (idleAct === 'tilt') { p.headZ = 0.24; p.headX -= 0.08; }
      if (idleAct === 'glance') { p.headY = Math.sin(actT * 3) * 0.7; p.lookX = Math.sin(actT * 3); }
      if (idleAct === 'stretch') { p.shLz = -2.6; p.shRz = 2.6; p.elLx = -0.3; p.elRx = -0.3; p.torsoX = -0.08; p.expr = 'closed'; }
      if (idleAct === 'hop') { p.rootY += Math.max(0, Math.sin(actT * 9)) * 0.1 * amp; p.hem = 1.8; }
      if (idleAct === 'phones') { p.ik = [['R', 'cup']]; p.headZ = -0.14; p.phone = 0.6; }
      break;
    }
    case 'hover': { // percebeu o cursor: curioso, inclina na direção dele
      p.expr = 'wide';
      p.torsoZ = -look.x * 0.12;
      p.torsoX = 0.05;
      p.headY = look.x * 0.7; p.headX = -look.y * 0.3;
      p.headZ = -look.x * 0.12;
      p.speed = 12;
      break;
    }
    case 'listening': {
      p.expr = 'wide'; p.bright = 1.1;
      p.headZ = -0.2; p.headY = -0.12; p.headX = 0.04; p.torsoZ = -0.04;
      p.ik = [['R', 'cup']];                                   // mão no fone
      p.mic = 0.5 + clamp(audio, 0, 1) * 0.5;
      p.phone = 0.45 + clamp(audio, 0, 1) * 0.55 + Math.sin(t * 6) * 0.08;
      p.rings = 0.25; p.ringSpeed = 0.8; p.aura = 0.6;
      break;
    }
    case 'thinking': {
      p.expr = 'focus';
      p.headZ = 0.12 + Math.sin(t * 2.2) * 0.06 * amp; p.headX = -0.1; p.headY = 0.22; p.lookX = 0.5; p.lookY = 0.45;
      p.ik = [['L', 'chin']];                                  // mão no queixo
      p.shRz = 0.35 + Math.sin(t * 4) * 0.12 * amp;
      p.rings = 0.9; p.ringSpeed = 2.2; p.particles = 0.9; p.phone = 0.5; p.aura = 0.75; p.hem = 1.4;
      p.rootY = (0.05 + Math.sin(t * 3) * 0.025) * amp;
      break;
    }
    case 'searching': {
      p.expr = 'scan';
      p.headY = 0.38; p.headX = 0.05; p.lookX = 0.8; p.lookY = 0.1;
      p.ik = [['R', 'holo']];                                  // mão operando o holograma
      p.shLx = -0.35; p.elLx = -0.9; p.shLz = -0.2;
      p.holo = 1; p.rings = 0.45; p.ringSpeed = 1.4; p.particles = 0.35; p.aura = 0.6;
      break;
    }
    case 'success': {
      const k = Math.min(actT, 1.4);
      p.expr = 'happy'; p.bright = 1.15;
      p.rootY = Math.max(0, Math.sin(k * Math.PI / 0.7)) * 0.22 * amp * (k < 1.4 ? 1 : 0);
      p.rootRotY = reduced ? 0 : (k < 0.7 ? (k / 0.7) * Math.PI * 2 : Math.PI * 2);
      p.shLz = -2.5; p.shRz = 2.5; p.elLx = -0.2; p.elRx = -0.2;
      p.headX = -0.15;
      p.hipLx = -0.25; p.kneeLx = 0.5;
      p.rings = 1; p.ringSpeed = 3; p.particles = 1; p.speed = 14; p.aura = 0.95; p.sparkle = 1; p.hem = 2;
      break;
    }
    case 'deliver': { // aparece para entregar notificação: aceno
      p.expr = 'normal';
      p.shRz = 2.5; p.shRx = -0.2;
      p.headZ = -0.1; p.headY = -0.35; p.lookX = -0.7;
      p.rootY = Math.max(0, Math.sin(actT * 8)) * 0.05 * amp * (actT < 0.8 ? 1 : 0);
      // aceno com o antebraço, de um lado para o outro
      p.elRx = 0; p.elRz = Math.sin(t * 10) * 0.45 * amp;
      p.rings = 0.2; p.speed = 10;
      break;
    }
    case 'sleep': {
      p.expr = 'closed'; p.bright = 0.55;
      // pousa perto do chão, rosto para baixo, mãos juntas na frente; a barra quase para
      p.hipsY = 0.16; p.rootY = 0.012 * Math.sin(t * 0.8);
      p.torsoX = 0.1 + Math.sin(t * 0.8) * 0.012;
      p.headX = 0.26; p.headY = 0.1; p.headZ = 0.1;
      p.ik = [['L', 'lap'], ['R', 'lap']];
      p.aura = 0.14; p.hem = 0.25;
      p.breath = 0.02 * Math.sin(t * 0.8);
      p.lookX = 0; p.lookY = 0; p.phone = 0.05; p.speed = 3;
      break;
    }
  }
  return p;
}

/* ---------- criação ---------- */
export function createBotCore(canvas, options = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.95;
  renderer.setClearColor(0x000000, 0);

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new RoomEnvironment();
  scene.environment = pmrem.fromScene(envScene, 0.04).texture;
  envScene.traverse((o) => { o.geometry?.dispose?.(); });

  // enquadramento: personagem ocupa o palco (cabeça + pulo cabem, sem sobra em cima)
  const camera = new THREE.PerspectiveCamera(26, 1, 0.1, 50);
  camera.position.set(0, 1.15, 4.9);
  camera.lookAt(0, 1.0, 0);

  // luz: chave suave, contraluz forte (borda cromada) e preenchimento baixo
  const key = new THREE.DirectionalLight(0xffffff, 1.7); key.position.set(-2.5, 4, 3);
  const rim = new THREE.DirectionalLight(0xffffff, 3.2); rim.position.set(2.5, 2.5, -3);
  const rim2 = new THREE.DirectionalLight(0xffffff, 1.4); rim2.position.set(-3, 1.5, -2);
  const fill = new THREE.HemisphereLight(0xffffff, 0x101012, 0.18);
  scene.add(key, rim, rim2, fill);

  const C = buildCharacter(renderer.capabilities.getMaxAnisotropy());
  scene.add(C.root, C.shadow);

  /* modelo profissional opcional (.glb) */
  let gltf = null, mixer = null, actions = {}, currentAction = null;
  if (options.modelUrl) {
    import('three/addons/loaders/GLTFLoader.js').then(({ GLTFLoader }) => {
      new GLTFLoader().load(options.modelUrl, (g) => {
        gltf = g.scene;
        C.root.visible = false;
        scene.add(gltf);
        mixer = new THREE.AnimationMixer(gltf);
        for (const clip of g.animations) actions[clip.name.toLowerCase()] = mixer.clipAction(clip);
        playClip(state);
      }, undefined, (err) => console.warn('[LZN BOT] modelo .glb não carregou, usando o personagem procedural.', err));
    });
  }
  function playClip(name) {
    if (!mixer) return;
    const next = actions[name] || actions.idle;
    if (!next || next === currentAction) return;
    next.reset().fadeIn(0.25).play();
    currentAction?.fadeOut(0.25);
    currentAction = next;
  }

  /* estado */
  let state = 'idle';
  let stateStart = performance.now() / 1000;
  let reduced = !!options.reducedMotion;
  let active = true;
  const look = { x: 0, y: 0 }, lookTgt = { x: 0, y: 0 };
  let audio = 0;
  let idleAct = null, idleActStart = 0, nextIdleAct = 3 + Math.random() * 4;
  let blinkAt = 2 + Math.random() * 3, blink = 1;
  let startleUntil = 0;
  const cur = targetPose('idle', 0, { look, idleAct: null, reduced, audio, actT: 0 });

  function setState(next) {
    if (!BOT_STATES.includes(next) || next === state) return;
    // depois do giro de comemoração, volta pelo caminho curto
    const TAU = Math.PI * 2;
    cur.rootRotY = ((cur.rootRotY % TAU) + TAU) % TAU;
    if (cur.rootRotY > Math.PI) cur.rootRotY -= TAU;
    state = next;
    stateStart = performance.now() / 1000;
    idleAct = null;
    playClip(next);
    kick();
  }


  /* IK de dois ossos: leva a mão até um ponto do mundo, cotovelo para o lado do "polo" */
  const DOWN = new THREE.Vector3(0, -1, 0);
  const _T = new THREE.Vector3(), _d = new THREE.Vector3(), _n = new THREE.Vector3(), _u = new THREE.Vector3(), _E = new THREE.Vector3(), _f = new THREE.Vector3();
  const _qS = new THREE.Quaternion(), _qE = new THREE.Quaternion(), _qI = new THREE.Quaternion(), _e = new THREE.Euler();
  const POLE = {
    cup: (s) => new THREE.Vector3(s, -0.45, 0.15), chin: (s) => new THREE.Vector3(s, -0.9, 0.35),
    holo: (s) => new THREE.Vector3(s * 0.8, -1, -0.1), lap: (s) => new THREE.Vector3(s, -0.2, 0.3),
  };
  function ikTarget(side, what, out) {
    const s = side === 'L' ? -1 : 1;
    if (what === 'cup') return C.head.localToWorld(out.set(0.6 * s, 0.02, 0.1));
    if (what === 'chin') return C.head.localToWorld(out.set(0.06 * s, -0.4, 0.5));
    if (what === 'holo') return C.holoMesh.localToWorld(out.set(-0.25, -0.1, 0.03));
    if (what === 'lap') return C.torso.localToWorld(out.set(0.07 * s, 0.24, 0.56));
    return null;
  }
  function solveArm(side, what, p) {
    const s = side === 'L' ? -1 : 1;
    if (!ikTarget(side, what, _T)) return;
    C.torso.worldToLocal(_T);
    const S = C.arms[side].shoulder.position;
    _d.subVectors(_T, S);
    const dist = clamp(_d.length(), 0.05, UPPER + FORE - 0.002);
    _d.normalize();
    const A = Math.acos(clamp((UPPER * UPPER + dist * dist - FORE * FORE) / (2 * UPPER * dist), -1, 1));
    _n.crossVectors(_d, POLE[what](s)).normalize();
    _u.copy(_d).applyAxisAngle(_n, A);                       // braço de cima, girado na direção do polo
    _E.copy(S).addScaledVector(_u, UPPER);
    _f.subVectors(_T, _E).normalize();
    _qS.setFromUnitVectors(DOWN, _u);
    _qI.copy(_qS).invert();
    _qE.setFromUnitVectors(DOWN, _f.applyQuaternion(_qI));
    _e.setFromQuaternion(_qS, 'XYZ'); p[`sh${side}x`] = _e.x; p[`sh${side}y`] = _e.y; p[`sh${side}z`] = _e.z;
    _e.setFromQuaternion(_qE, 'XYZ'); p[`el${side}x`] = _e.x; p[`el${side}y`] = _e.y; p[`el${side}z`] = _e.z;
  }

  /* loop com cadência por estado e pausa automática */
  let raf = 0, last = 0, acc = 0, elapsed = 0;
  function frame(nowMs) {
    raf = 0;
    if (!active) return;
    raf = requestAnimationFrame(frame);
    const now = nowMs / 1000;
    const dt = Math.min(0.1, last ? now - last : 0.016);
    last = now;
    acc += dt;
    const minStep = 1 / (FPS[state] || 30);
    if (acc < minStep * 0.92) return;
    const step = Math.min(acc, 0.1);
    acc = 0;
    elapsed += step;
    update(step, now);
    renderer.render(scene, camera);
  }
  function kick() { if (active && !raf) { last = 0; raf = requestAnimationFrame(frame); } }

  function update(dt, now) {
    const t = elapsed;
    const actT = now - stateStart;

    look.x = damp(look.x, lookTgt.x, 6, dt);
    look.y = damp(look.y, lookTgt.y, 6, dt);

    // micro-ações aleatórias no idle
    if (state === 'idle') {
      if (!idleAct && actT > nextIdleAct) {
        const pool = reduced ? ['tilt', 'glance'] : ['tilt', 'glance', 'stretch', 'hop', 'phones'];
        idleAct = pool[Math.floor(Math.random() * pool.length)];
        idleActStart = now;
      }
      if (idleAct && now - idleActStart > 1.6) {
        idleAct = null;
        stateStart = now; nextIdleAct = 4 + Math.random() * 6;
      }
    }

    // piscar
    if (state !== 'sleep' && t > blinkAt) {
      const k = (t - blinkAt) / 0.14;
      blink = k < 1 ? Math.abs(1 - 2 * k) : 1;
      if (k >= 1) blinkAt = t + 2.2 + Math.random() * 4;
    } else blink = 1;

    const ctx = { look, idleAct, reduced, audio, actT: state === 'idle' && idleAct ? now - idleActStart : actT };
    const tp = targetPose(state, t, ctx);
    if (now < startleUntil) { tp.torsoX = -0.18; tp.headX = -0.2; tp.expr = 'surprised'; tp.rootY = 0.06; tp.speed = 18; }
    if (tp.ik && !mixer) { C.root.updateMatrixWorld(true); for (const [side, what] of tp.ik) solveArm(side, what, tp); }

    for (const k in tp) if (typeof tp[k] === 'number' && k !== 'speed') cur[k] = damp(cur[k] ?? tp[k], tp[k], tp.speed, dt);

    if (mixer) { mixer.update(dt); return; }

    // aplica pose
    C.root.position.set(cur.rootX, cur.rootY, 0);
    C.root.rotation.y = cur.rootRotY;
    C.hips.position.y = cur.hipsY;
    C.torso.rotation.set(cur.torsoX, 0, cur.torsoZ);
    C.torso.scale.set(1 - cur.breath * 0.5, 1 + cur.breath, 1 - cur.breath * 0.5);
    C.head.rotation.set(cur.headX, cur.headY, cur.headZ);
    C.arms.L.shoulder.rotation.set(cur.shLx, cur.shLy, cur.shLz);
    C.arms.R.shoulder.rotation.set(cur.shRx, cur.shRy, cur.shRz);
    C.arms.L.elbow.rotation.set(cur.elLx, cur.elLy, cur.elLz);
    C.arms.R.elbow.rotation.set(cur.elRx, cur.elRy, cur.elRz);
    C.waveHem(t, reduced ? cur.hem * 0.4 : cur.hem);

    // aura granulada respira com o estado; brilhos cromados na comemoração
    C.aura.material.opacity = clamp(cur.aura, 0, 1) * (0.92 + 0.08 * Math.sin(t * 1.3));
    const as = 2.1 * (0.94 + 0.06 * Math.sin(t * 0.9)) * (0.9 + cur.aura * 0.2);
    C.aura.scale.set(as, as, 1);
    for (const sp of C.sparkles) {
      const tw = Math.max(0, Math.sin(t * 5 + sp.userData.ph));
      sp.visible = cur.sparkle > 0.01;
      sp.material.opacity = cur.sparkle * (0.35 + 0.65 * tw);
      const k = sp.userData.s * (0.5 + 0.7 * tw) * (0.4 + cur.sparkle * 0.6);
      sp.scale.set(k, k, 1); sp.material.rotation = t * 0.6 + sp.userData.ph;
    }

    // olhos
    C.eyes.draw({ expr: tp.expr, blink, lookX: clamp(cur.lookX, -1, 1), lookY: clamp(cur.lookY, -1, 1), bright: Math.min(cur.bright, 1), scan: (t * 0.8) % 1 });
    C.eyeGlow.material.opacity = 0.32 * cur.bright;

    // fones reagem à voz
    for (const r of C.phoneRings) r.material.opacity = clamp(cur.phone, 0, 1);
    C.micTip.material.opacity = clamp(cur.mic, 0, 1);

    // anéis
    C.rings.forEach((r, i) => {
      r.g.rotation.z += dt * cur.ringSpeed * (i ? -1 : 1);
      r.core.material.opacity = cur.rings * 0.95;
      r.halo.material.opacity = cur.rings * 0.18;
      r.g.visible = cur.rings > 0.01;
    });

    // partículas orbitando
    const pa = C.particles.geometry.attributes.position;
    C.particles.visible = cur.particles > 0.01;
    if (C.particles.visible) {
      for (let i = 0; i < pa.count; i++) {
        const a = C.seeds[i * 3] + t * (0.6 + C.seeds[i * 3 + 1] * 0.5);
        const r = C.seeds[i * 3 + 1];
        pa.setXYZ(i, Math.cos(a) * r, C.seeds[i * 3 + 2] * 0.7 + Math.sin(t * 2 + i) * 0.05, Math.sin(a) * r * 0.6);
      }
      pa.needsUpdate = true;
      C.particles.material.opacity = cur.particles * 0.9;
    }

    // holograma
    C.holoMesh.visible = cur.holo > 0.01;
    C.holoMesh.material.opacity = cur.holo * 0.95;
    if (C.holoMesh.visible) C.holo.draw(t);

    // sombra acompanha o pulo
    const sh = 1 - clamp(cur.rootY + cur.hipsY - 0.4, 0, 0.5) + (0.4 - Math.min(cur.hipsY, 0.4)) * 0.6;
    C.shadow.scale.set(sh, sh, 1);
    C.shadow.material.opacity = 0.9 * sh;
  }

  /* tamanho */
  function resize() {
    const w = canvas.clientWidth || 240, h = canvas.clientHeight || 280;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.render(scene, camera);
  }
  const ro = new ResizeObserver(resize);
  ro.observe(canvas);
  resize();

  const onVis = () => setActive(!document.hidden);
  document.addEventListener('visibilitychange', onVis);

  // tema do Live OS (Neon / Golden hour / Aurora): a luz do bot acompanha --cy
  const themeObs = new MutationObserver(() => { C.setLight(readLight()); kick(); });
  themeObs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'style', 'class'] });

  function setActive(v) {
    active = !!v;
    if (active) kick(); else if (raf) { cancelAnimationFrame(raf); raf = 0; }
  }

  kick();

  return {
    setState,
    getState: () => state,
    setLook(x, y) { lookTgt.x = clamp(x, -1, 1); lookTgt.y = clamp(y, -1, 1); },
    startle() { startleUntil = performance.now() / 1000 + 0.45; kick(); },
    setAudioLevel(v) { audio = clamp(v, 0, 1); },
    setHolo(d) { C.holo.set(d); },
    setActive,
    setReducedMotion(v) { reduced = !!v; },
    refreshTheme() { C.setLight(readLight()); kick(); },
    dispose() {
      setActive(false);
      ro.disconnect();
      themeObs.disconnect();
      document.removeEventListener('visibilitychange', onVis);
      scene.traverse((o) => {
        o.geometry?.dispose?.();
        const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
        for (const m of mats) { for (const v of Object.values(m)) v?.isTexture && v.dispose(); m.dispose(); }
      });
      pmrem.dispose();
      renderer.dispose();
    },
  };
}
