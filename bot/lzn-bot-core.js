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
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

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
function grainTex() {
  const t = canvasTex(128, 128);
  const img = t.ctx.createImageData(128, 128);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = 110 + Math.random() * 90;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
    img.data[i + 3] = 255;
  }
  t.ctx.putImageData(img, 0, 0);
  t.tex.colorSpace = THREE.NoColorSpace;
  t.tex.wrapS = t.tex.wrapT = THREE.RepeatWrapping;
  t.tex.repeat.set(3, 3);
  t.tex.needsUpdate = true;
  return t.tex;
}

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
const UPPER = 0.27, FORE = 0.27;   // comprimento do braço (ombro→cotovelo, cotovelo→mão)

/* aba do boné: meia-lua que nasce da borda da copa e avança para a frente */
function brimGeometry(ri, reach) {
  const s = new THREE.Shape();
  const A = 1.2, n = 28;
  for (let i = 0; i <= n; i++) { const a = -A + (2 * A * i) / n; const p = [ri * Math.sin(a), ri * Math.cos(a)]; i ? s.lineTo(...p) : s.moveTo(...p); }
  for (let i = n; i >= 0; i--) {
    const a = -A + (2 * A * i) / n;
    const k = Math.pow(Math.cos((a / A) * (Math.PI / 2)), 0.8);       // some nas laterais
    s.lineTo(ri * 1.03 * Math.sin(a), ri * Math.cos(a) + reach * k);
  }
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.035, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.012, bevelSegments: 2, curveSegments: 24 });
  g.rotateX(Math.PI / 2);   // plano XY → XZ (frente = +z), espessura para baixo
  return g;
}

function buildCharacter(maxAniso) {
  const grain = grainTex();
  grain.anisotropy = maxAniso;
  const light = readLight();
  const M = {
    // casco: grafite acetinado com verniz (lê como capacete, não como bolha de vidro)
    shell: new THREE.MeshPhysicalMaterial({ color: 0x111114, metalness: 0.25, roughness: 0.42, clearcoat: 0.7, clearcoatRoughness: 0.32 }),
    // visor: preto profundo e espelhado, contrasta com o casco
    visor: new THREE.MeshPhysicalMaterial({ color: 0x000000, metalness: 0.2, roughness: 0.04, clearcoat: 1, clearcoatRoughness: 0.03 }),
    chrome: new THREE.MeshStandardMaterial({ color: 0xececea, metalness: 1, roughness: 0.12 }),
    gunmetal: new THREE.MeshStandardMaterial({ color: 0x4a4a4f, metalness: 1, roughness: 0.26 }),
    fabric: new THREE.MeshStandardMaterial({ color: 0x17171a, metalness: 0, roughness: 0.92, bumpMap: grain, bumpScale: 0.6 }),
    fabricLight: new THREE.MeshStandardMaterial({ color: 0x2a2a2f, metalness: 0, roughness: 0.88, bumpMap: grain, bumpScale: 0.6 }),
    cap: new THREE.MeshStandardMaterial({ color: 0x232328, metalness: 0.05, roughness: 0.72, bumpMap: grain, bumpScale: 0.35 }),
    white: new THREE.MeshStandardMaterial({ color: 0xf2f2ef, metalness: 0, roughness: 0.5 }),
    glow: new THREE.MeshBasicMaterial({ color: tint(light, 0.35), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }),
  };
  M.sole = M.white;
  const glows = [];                                   // tudo que recebe a cor da luz
  const glowMat = () => { const m = M.glow.clone(); glows.push(m); return m; };

  const root = new THREE.Group();          // posição/pulo/giro
  const hips = new THREE.Group();          // quadril (sentar, agachar)
  hips.position.y = 0.55;
  root.add(hips);

  /* pernas + tênis chunky */
  const legs = {};
  for (const side of ['L', 'R']) {
    const s = side === 'L' ? -1 : 1;
    const hip = new THREE.Group(); hip.position.set(0.14 * s, 0, 0);
    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.1, 0.13, 6, 14), M.fabricLight);
    thigh.position.y = -0.12;
    const knee = new THREE.Group(); knee.position.y = -0.24;
    const kneeCap = new THREE.Mesh(new THREE.SphereGeometry(0.078, 16, 12), M.gunmetal);
    const shin = new THREE.Mesh(new THREE.CapsuleGeometry(0.09, 0.11, 6, 14), M.fabricLight);
    shin.position.y = -0.1;
    const foot = new THREE.Group(); foot.position.set(0, -0.235, 0.05);
    const sole = new THREE.Mesh(new RoundedBoxGeometry(0.25, 0.1, 0.4, 3, 0.04), M.white);
    sole.position.y = -0.03;
    const upper = new THREE.Mesh(new RoundedBoxGeometry(0.22, 0.14, 0.3, 3, 0.06), M.shell);
    upper.position.set(0, 0.07, -0.03);
    const toe = new THREE.Mesh(new RoundedBoxGeometry(0.2, 0.08, 0.12, 3, 0.035), M.white);
    toe.position.set(0, 0.04, 0.13);
    const collarF = new THREE.Mesh(new THREE.TorusGeometry(0.095, 0.022, 8, 24), M.white);
    collarF.rotation.x = Math.PI / 2; collarF.position.set(0, 0.14, -0.04);
    const lace = new THREE.Mesh(new RoundedBoxGeometry(0.11, 0.02, 0.12, 2, 0.008), M.chrome);
    lace.position.set(0, 0.135, 0.04);
    foot.add(sole, upper, toe, collarF, lace);
    knee.add(kneeCap, shin, foot);
    hip.add(thigh, knee);
    hips.add(hip);
    legs[side] = { hip, knee, foot };
  }

  /* tronco: moletom técnico (perfil torneado, ombros largos, cintura fina) */
  const torso = new THREE.Group(); torso.position.y = 0.06;
  hips.add(torso);
  const prof = [[0, -0.02], [0.27, -0.02], [0.31, 0.04], [0.32, 0.18], [0.35, 0.32], [0.38, 0.42], [0.33, 0.5], [0.2, 0.555], [0, 0.565]]
    .map(([r, y]) => new THREE.Vector2(r, y));
  const body = new THREE.Mesh(new THREE.LatheGeometry(prof, 40), M.fabric);
  body.scale.set(1, 1, 0.8);
  const hem = new THREE.Mesh(new THREE.TorusGeometry(0.285, 0.035, 10, 40), M.fabricLight);
  hem.rotation.x = Math.PI / 2; hem.scale.set(1, 0.8, 1); hem.position.y = 0.0;
  const pocket = new THREE.Mesh(new RoundedBoxGeometry(0.34, 0.12, 0.05, 2, 0.025), M.fabricLight);
  pocket.position.set(0, 0.13, 0.245); pocket.rotation.x = -0.08;
  const chest = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.12), new THREE.MeshBasicMaterial({ map: wordmark('LZN'), transparent: true, depthWrite: false, toneMapped: false }));
  chest.position.set(0, 0.34, 0.288); chest.rotation.x = -0.12;
  const hood = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.075, 12, 28), M.fabricLight);
  hood.position.set(0, 0.54, -0.06); hood.rotation.x = Math.PI / 2.4;
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.125, 0.028, 10, 28), M.chrome);
  collar.position.y = 0.57; collar.rotation.x = Math.PI / 2;
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 0.14, 18), M.gunmetal);
  neck.position.y = 0.62;
  torso.add(body, hem, pocket, chest, hood, collar, neck);
  for (const s of [-1, 1]) { // cordões do capuz (brancos, ponteira cromada)
    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.17, 8), M.white);
    cord.position.set(0.06 * s, 0.45, 0.255); cord.rotation.x = -0.25;
    const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.04, 10), M.chrome);
    tip.position.set(0.06 * s, 0.355, 0.278); tip.rotation.x = -0.25;
    torso.add(cord, tip);
  }

  /* braços */
  const arms = {};
  for (const side of ['L', 'R']) {
    const s = side === 'L' ? -1 : 1;
    const shoulder = new THREE.Group(); shoulder.position.set(0.37 * s, 0.43, 0);
    const pad = new THREE.Mesh(new THREE.SphereGeometry(0.105, 18, 14), M.shell);
    const upperArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.13, 6, 12), M.fabric);
    upperArm.position.y = -UPPER / 2;
    const elbow = new THREE.Group(); elbow.position.y = -UPPER;
    const joint = new THREE.Mesh(new THREE.SphereGeometry(0.064, 14, 10), M.chrome);
    const fore = new THREE.Mesh(new THREE.CapsuleGeometry(0.066, 0.11, 6, 12), M.fabric);
    fore.position.y = -0.11;
    const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.066, 0.02, 8, 20), M.white);
    cuff.position.y = -0.195; cuff.rotation.x = Math.PI / 2;
    const hand = new THREE.Group(); hand.position.y = -FORE;
    const palm = new THREE.Mesh(new THREE.SphereGeometry(0.088, 16, 12), M.shell);
    palm.scale.set(1, 1.05, 0.82);
    const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.026, 0.05, 4, 8), M.shell);
    thumb.position.set(-0.07 * s, 0.01, 0.04); thumb.rotation.z = 0.8 * s;
    const knuckle = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.012, 6, 18, Math.PI), M.chrome);
    knuckle.position.set(0, -0.02, 0.05); knuckle.rotation.set(0, 0, Math.PI);
    hand.add(palm, thumb, knuckle);
    elbow.add(joint, fore, cuff, hand);
    shoulder.add(pad, upperArm, elbow);
    torso.add(shoulder);
    arms[side] = { shoulder, elbow, hand };
  }

  /* cabeça: capacete grafite, visor preto espelhado com moldura cromada, boné LZN, fones */
  const R = 0.6, SK = [1.05, 0.9, 0.96];
  const head = new THREE.Group(); head.position.y = 1.1;
  torso.add(head);
  const skullG = new THREE.Group(); skullG.scale.set(...SK);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(R, 56, 40), M.shell);
  const PH = Math.PI / 2;                     // phi do centro da frente (+z)
  const seg = (r, w, t0, t1) => new THREE.SphereGeometry(r, 48, 24, PH - w / 2, w, t0, t1 - t0);
  const frame = new THREE.Mesh(seg(R * 1.008, 2.22, 1.16, 2.36), M.chrome);
  const visor = new THREE.Mesh(seg(R * 1.016, 2.1, 1.2, 2.31), M.visor);
  const eyes = createEyes();
  const face = new THREE.Mesh(seg(R * 1.022, 1.8, 1.24, 2.26), new THREE.MeshBasicMaterial({ map: eyes.tex, transparent: true, depthWrite: false, toneMapped: false }));
  skullG.add(skull, frame, visor, face);
  const eyeGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: radialTex('rgba(255,255,255,0.6)'), color: light, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.4 }));
  eyeGlow.scale.set(1.1, 0.5, 1);
  eyeGlow.position.set(0, -0.08, 0.66);

  // boné LZN: copa em tecido mais claro que o casco, debrum cromado, aba de lado
  const cap = new THREE.Group();
  cap.position.set(0, 0.015, -0.01);
  cap.rotation.set(-0.1, 0, 0.06);
  const TC = 1.13, RC = R * 1.075;
  const crownG = new THREE.Group(); crownG.scale.set(...SK);
  const crown = new THREE.Mesh(new THREE.SphereGeometry(RC, 48, 24, 0, Math.PI * 2, 0, TC), M.cap);
  const pipe = new THREE.Mesh(new THREE.TorusGeometry(RC * Math.sin(TC), 0.016, 8, 64), M.chrome);
  pipe.rotation.x = Math.PI / 2; pipe.position.y = RC * Math.cos(TC);
  const panel = new THREE.Mesh(new THREE.SphereGeometry(RC * 1.004, 32, 12, PH - 0.75 + 0.42, 1.5, 0.5, 0.55),
    new THREE.MeshBasicMaterial({ map: wordmark('LZN', 512, 256, 168), transparent: true, depthWrite: false, toneMapped: false }));
  const button = new THREE.Mesh(new THREE.SphereGeometry(0.055, 16, 10), M.chrome);
  button.position.y = RC * 0.995;
  crownG.add(crown, pipe, panel, button);
  const brim = new THREE.Mesh(brimGeometry(RC * Math.sin(TC) * 0.98, 0.5), [M.cap, M.white]);
  brim.position.set(0, RC * Math.cos(TC) * SK[1] + 0.01, 0);
  brim.scale.set(SK[0], 1, SK[2]);
  const brimTilt = new THREE.Group(); brimTilt.rotation.set(0.2, 0.26, 0); brimTilt.add(brim);
  cap.add(crownG, brimTilt);

  // fones com anel de luz + microfone
  const phones = new THREE.Group();
  const band = new THREE.Mesh(new THREE.TorusGeometry(0.73, 0.045, 12, 56, Math.PI), M.gunmetal);
  const bandPad = new THREE.Mesh(new THREE.TorusGeometry(0.73, 0.03, 8, 40, Math.PI * 0.5), M.fabricLight);
  bandPad.rotation.z = Math.PI * 0.25; bandPad.position.z = 0.0;
  phones.add(band, bandPad);
  const phoneRings = [], cups = [];
  for (const s of [-1, 1]) {
    const cup = new THREE.Group(); cup.position.set(0.71 * s, -0.02, 0); cup.rotation.z = (Math.PI / 2) * s;
    const shell = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.25, 0.2, 36), M.shell);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.225, 0.03, 12, 40), M.chrome);
    ring.rotation.x = Math.PI / 2; ring.position.y = -0.1;
    const lightRing = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.016, 8, 40), glowMat());
    lightRing.rotation.x = Math.PI / 2; lightRing.position.y = -0.112;
    const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.02, 28), M.gunmetal);
    plate.position.y = -0.108;
    cup.add(shell, ring, lightRing, plate);
    phones.add(cup);
    phoneRings.push(lightRing); cups.push(cup);
  }
  const boom = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.74, -0.1, 0.08), new THREE.Vector3(-0.66, -0.34, 0.38), new THREE.Vector3(-0.36, -0.47, 0.56)]), 24, 0.016, 8), M.gunmetal);
  const micTip = new THREE.Mesh(new THREE.SphereGeometry(0.035, 14, 10), glowMat());
  micTip.position.set(-0.34, -0.475, 0.565);
  const micBase = new THREE.Mesh(new THREE.SphereGeometry(0.042, 14, 10), M.shell);
  micBase.position.copy(micTip.position);
  phones.add(boom, micBase, micTip);
  head.add(skullG, eyeGlow, cap, phones);

  /* anéis de energia + partículas + holograma + sombra */
  const fx = new THREE.Group(); fx.position.y = 1.05;
  const rings = [];
  for (let i = 0; i < 2; i++) {
    const g = new THREE.Group();
    const core = new THREE.Mesh(new THREE.TorusGeometry(0.92 + i * 0.16, 0.008, 6, 128), glowMat());
    const halo = new THREE.Mesh(new THREE.TorusGeometry(0.92 + i * 0.16, 0.032, 6, 128), glowMat());
    g.add(core, halo);
    g.rotation.set(Math.PI / 2 + (i ? -0.5 : 0.35), 0, i ? 0.4 : -0.25);
    fx.add(g);
    rings.push({ g, core, halo });
  }
  const N = 140;
  const pos = new Float32Array(N * 3);
  const seeds = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    seeds[i * 3] = Math.random() * Math.PI * 2;
    seeds[i * 3 + 1] = 0.6 + Math.random() * 0.8;
    seeds[i * 3 + 2] = Math.random() * 2 - 1;
  }
  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const pMat = new THREE.PointsMaterial({ size: 0.035, map: radialTex(), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, color: tint(light, 0.3) });
  glows.push(pMat);
  const particles = new THREE.Points(pGeo, pMat);
  fx.add(particles);

  const holo = createHolo();
  const holoMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.53), new THREE.MeshBasicMaterial({ map: holo.tex, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, toneMapped: false }));
  holoMesh.position.set(0.62, 1.12, 0.62);
  holoMesh.rotation.y = -0.5;

  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.85), new THREE.MeshBasicMaterial({ map: radialTex('rgba(0,0,0,0.8)', 'rgba(0,0,0,0)'), transparent: true, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.005;

  root.add(fx, holoMesh);

  function setLight(c) {
    for (const m of glows) m.color.copy(tint(c, 0.35));
    pMat.color.copy(tint(c, 0.3));
    eyeGlow.material.color.copy(c);
    eyes.setColor(c);
    holo.setColor(c);
  }
  setLight(light);

  return {
    root, shadow, hips, torso, head, cap, legs, arms, eyes, eyeGlow, phoneRings, cups, micTip, rings, particles, seeds, holo, holoMesh,
    materials: M, setLight,
  };
}

/* ---------- poses por estado ---------- */
function targetPose(state, t, ctx) {
  const { look, idleAct, reduced, audio, actT } = ctx;
  const amp = reduced ? 0.35 : 1;
  const p = {
    rootY: 0, rootRotY: 0, rootX: 0, hipsY: 0.55, torsoX: 0, torsoZ: 0, breath: 0.012 * Math.sin(t * 1.7) * amp,
    headX: -look.y * 0.22, headY: look.x * 0.5, headZ: 0,
    shLx: 0.05, shLy: 0, shLz: -0.12, elLx: -0.15, elLy: 0, elLz: 0, shRx: 0.05, shRy: 0, shRz: 0.12, elRx: -0.15, elRy: 0, elRz: 0,
    hipLx: 0, hipRx: 0, kneeLx: 0, kneeRx: 0,
    expr: 'normal', bright: 1, lookX: look.x, lookY: look.y,
    rings: 0, ringSpeed: 0.4, particles: 0, holo: 0, phone: 0.15, mic: 0.1, speed: 7,
    ik: null,                 // mãos que vão até um ponto (fone, queixo, holograma, joelhos)
  };
  const sway = Math.sin(t * 0.9) * 0.04 * amp;
  p.shLz += sway; p.shRz += sway;

  switch (state) {
    case 'idle': {
      p.headZ = Math.sin(t * 0.6) * 0.04 * amp;
      p.rootX = Math.sin(t * 0.5) * 0.015 * amp;
      if (idleAct === 'tilt') { p.headZ = 0.24; p.headX -= 0.08; }
      if (idleAct === 'glance') { p.headY = Math.sin(actT * 3) * 0.7; p.lookX = Math.sin(actT * 3); }
      if (idleAct === 'stretch') { p.shLz = -2.6; p.shRz = 2.6; p.elLx = -0.3; p.elRx = -0.3; p.torsoX = -0.08; p.expr = 'closed'; }
      if (idleAct === 'hop') { p.rootY = Math.max(0, Math.sin(actT * 9)) * 0.12 * amp; }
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
      p.rings = 0.25; p.ringSpeed = 0.8;
      break;
    }
    case 'thinking': {
      p.expr = 'focus';
      p.headZ = 0.12 + Math.sin(t * 2.2) * 0.06 * amp; p.headX = -0.1; p.headY = 0.22; p.lookX = 0.5; p.lookY = 0.45;
      p.ik = [['L', 'chin']];                                  // mão no queixo
      p.shRz = 0.35 + Math.sin(t * 4) * 0.12 * amp;
      p.rings = 0.9; p.ringSpeed = 2.2; p.particles = 0.9; p.phone = 0.5;
      p.rootY = (0.03 + Math.sin(t * 3) * 0.02) * amp;
      break;
    }
    case 'searching': {
      p.expr = 'scan';
      p.headY = 0.55; p.headX = 0.05; p.lookX = 0.8; p.lookY = 0.1;
      p.ik = [['R', 'holo']];                                  // mão operando o holograma
      p.shLx = -0.35; p.elLx = -0.9; p.shLz = -0.2;
      p.holo = 1; p.rings = 0.45; p.ringSpeed = 1.4; p.particles = 0.35;
      break;
    }
    case 'success': {
      const k = Math.min(actT, 1.4);
      p.expr = 'happy'; p.bright = 1.15;
      p.rootY = Math.max(0, Math.sin(k * Math.PI / 0.7)) * 0.2 * amp * (k < 1.4 ? 1 : 0);
      p.rootRotY = reduced ? 0 : (k < 0.7 ? (k / 0.7) * Math.PI * 2 : Math.PI * 2);
      p.shLz = -2.5; p.shRz = 2.5; p.elLx = -0.2; p.elRx = -0.2;
      p.headX = -0.15;
      p.hipLx = -0.25; p.kneeLx = 0.5;
      p.rings = 1; p.ringSpeed = 3; p.particles = 1; p.speed = 14;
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
      // sentado, abraçando os joelhos, cabeça apoiada
      p.hipsY = 0.17; p.hipLx = -2.0; p.hipRx = -2.0; p.kneeLx = 2.2; p.kneeRx = 2.2;
      p.torsoX = 0.26 + Math.sin(t * 0.8) * 0.015;
      p.headX = 0.16; p.headY = 0.1; p.headZ = 0.2;
      p.ik = [['L', 'knee'], ['R', 'knee']];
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
  camera.position.set(0, 1.25, 6.1);
  camera.lookAt(0, 1.13, 0);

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
    holo: (s) => new THREE.Vector3(s * 0.8, -1, -0.1), knee: (s) => new THREE.Vector3(s, 0.1, 0.25),
  };
  function ikTarget(side, what, out) {
    const s = side === 'L' ? -1 : 1;
    if (what === 'cup') return C.cups[side === 'L' ? 0 : 1].localToWorld(out.set(-0.05, -0.2, 0.06));
    if (what === 'chin') return C.head.localToWorld(out.set(0.05 * s, -0.5, 0.42));
    if (what === 'holo') return C.holoMesh.localToWorld(out.set(-0.3, -0.12, 0.03));
    if (what === 'knee') return C.legs[side].knee.localToWorld(out.set(0.02 * s, 0.03, 0.12));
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
    C.legs.L.hip.rotation.x = cur.hipLx; C.legs.R.hip.rotation.x = cur.hipRx;
    C.legs.L.knee.rotation.x = cur.kneeLx; C.legs.R.knee.rotation.x = cur.kneeRx;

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
    const sh = 1 - clamp(cur.rootY, 0, 0.5);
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
