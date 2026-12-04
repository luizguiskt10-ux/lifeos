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
 *   core.dispose()
 */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export const BOT_STATES = ['idle', 'hover', 'listening', 'thinking', 'searching', 'success', 'sleep', 'deliver'];

/* Quadros por segundo por estado: parado gasta pouco, ação fica fluida. */
const FPS = { idle: 30, hover: 60, listening: 60, thinking: 60, searching: 60, success: 60, sleep: 12, deliver: 60 };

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
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#ffffff';
    ctx.shadowColor = 'rgba(255,255,255,0.95)';
    ctx.shadowBlur = 34;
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
  return { tex: t.tex, draw };
}

/* ---------- holograma da busca ---------- */
function createHolo() {
  const W = 512, H = 300;
  const t = canvasTex(W, H);
  const { ctx } = t;
  let data = { title: 'BUSCANDO', query: '', progress: 0 };
  let lastKey = '';
  function draw(time) {
    const scan = (time * 0.6) % 1;
    const key = `${data.title}|${data.query}|${data.progress.toFixed(2)}|${scan.toFixed(2)}`;
    if (key === lastKey) return;
    lastKey = key;
    ctx.clearRect(0, 0, W, H);
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.roundRect(8, 8, W - 16, H - 16, 26); ctx.fill(); ctx.stroke();
    // linhas de interface
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    for (let i = 0; i < 4; i++) ctx.fillRect(40, 150 + i * 22, (W - 80) * (0.4 + ((i * 37) % 50) / 100), 8);
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 30px "Inter", Arial, sans-serif';
    ctx.fillText(data.title, 40, 62);
    ctx.font = '500 26px "Inter", Arial, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    const q = data.query.length > 26 ? data.query.slice(0, 25) + '…' : data.query;
    ctx.fillText(q ? `“${q}”` : '', 40, 108);
    // barra de progresso
    ctx.fillStyle = 'rgba(255,255,255,0.15)';
    ctx.beginPath(); ctx.roundRect(40, H - 58, W - 80, 12, 6); ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.roundRect(40, H - 58, (W - 80) * clamp(data.progress, 0.02, 1), 12, 6); ctx.fill();
    // varredura
    ctx.fillStyle = 'rgba(255,255,255,0.10)';
    ctx.fillRect(8, 8 + scan * (H - 40), W - 16, 24);
    t.tex.needsUpdate = true;
  }
  return { tex: t.tex, draw, set: (d) => { data = { ...data, ...d }; lastKey = ''; } };
}

/* ---------- construção do personagem ---------- */
function buildCharacter(maxAniso) {
  const grain = grainTex();
  const M = {
    shell: new THREE.MeshPhysicalMaterial({ color: 0x0c0c0d, metalness: 0.5, roughness: 0.16, clearcoat: 1, clearcoatRoughness: 0.06 }),
    chrome: new THREE.MeshStandardMaterial({ color: 0xe4e4e2, metalness: 1, roughness: 0.1 }),
    gunmetal: new THREE.MeshStandardMaterial({ color: 0x3b3b3e, metalness: 1, roughness: 0.24 }),
    fabric: new THREE.MeshStandardMaterial({ color: 0x18181a, metalness: 0, roughness: 0.9, bumpMap: grain, bumpScale: 0.6 }),
    fabricLight: new THREE.MeshStandardMaterial({ color: 0x2a2a2d, metalness: 0, roughness: 0.85, bumpMap: grain, bumpScale: 0.6 }),
    cap: new THREE.MeshStandardMaterial({ color: 0x0f0f10, metalness: 0.05, roughness: 0.55, bumpMap: grain, bumpScale: 0.3 }),
    visor: new THREE.MeshPhysicalMaterial({ color: 0x020203, metalness: 0.25, roughness: 0.03, clearcoat: 1, clearcoatRoughness: 0.02 }),
    sole: new THREE.MeshStandardMaterial({ color: 0xf1f1ee, metalness: 0, roughness: 0.45 }),
    glow: new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }),
  };
  grain.anisotropy = maxAniso;

  const root = new THREE.Group();          // posição/pulo/giro
  const hips = new THREE.Group();          // quadril (sentar, agachar)
  hips.position.y = 0.55;
  root.add(hips);

  /* pernas */
  const legs = {};
  for (const side of ['L', 'R']) {
    const s = side === 'L' ? -1 : 1;
    const hip = new THREE.Group(); hip.position.set(0.15 * s, 0, 0);
    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.1, 0.14, 6, 14), M.fabric);
    thigh.position.y = -0.12;
    const knee = new THREE.Group(); knee.position.y = -0.24;
    const kneeCap = new THREE.Mesh(new THREE.SphereGeometry(0.075, 16, 12), M.gunmetal);
    const shin = new THREE.Mesh(new THREE.CapsuleGeometry(0.085, 0.12, 6, 14), M.fabricLight);
    shin.position.y = -0.11;
    const foot = new THREE.Group(); foot.position.set(0, -0.24, 0.05);
    const sole = new THREE.Mesh(new RoundedBoxGeometry(0.22, 0.08, 0.36, 3, 0.035), M.sole);
    sole.position.y = -0.02;
    const upper = new THREE.Mesh(new RoundedBoxGeometry(0.2, 0.11, 0.28, 3, 0.05), M.shell);
    upper.position.set(0, 0.06, -0.02);
    const lace = new THREE.Mesh(new RoundedBoxGeometry(0.12, 0.02, 0.12, 2, 0.008), M.chrome);
    lace.position.set(0, 0.115, 0.03);
    foot.add(sole, upper, lace);
    knee.add(kneeCap, shin, foot);
    hip.add(thigh, knee);
    hips.add(hip);
    legs[side] = { hip, knee };
  }

  /* tronco (moletom técnico) */
  const torso = new THREE.Group(); torso.position.y = 0.06;
  hips.add(torso);
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.3, 0.2, 8, 24), M.fabric);
  body.scale.set(1, 1, 0.82);
  body.position.y = 0.26;
  const pocket = new THREE.Mesh(new RoundedBoxGeometry(0.34, 0.1, 0.06, 2, 0.03), M.fabricLight);
  pocket.position.set(0, 0.12, 0.23);
  const chest = new THREE.Mesh(new THREE.PlaneGeometry(0.26, 0.13), new THREE.MeshBasicMaterial({ map: wordmark('LZN'), transparent: true, depthWrite: false, toneMapped: false }));
  chest.position.set(0, 0.36, 0.255);
  const hood = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.065, 12, 28), M.fabricLight);
  hood.position.set(0, 0.52, -0.05); hood.rotation.x = Math.PI / 2.3;
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.03, 10, 28), M.chrome);
  collar.position.y = 0.56; collar.rotation.x = Math.PI / 2;
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 0.12, 18), M.gunmetal);
  neck.position.y = 0.6;
  torso.add(body, pocket, chest, hood, collar, neck);

  /* braços */
  const arms = {};
  for (const side of ['L', 'R']) {
    const s = side === 'L' ? -1 : 1;
    const shoulder = new THREE.Group(); shoulder.position.set(0.36 * s, 0.44, 0);
    const pad = new THREE.Mesh(new THREE.SphereGeometry(0.1, 18, 14), M.shell);
    const upperArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.07, 0.14, 6, 12), M.fabric);
    upperArm.position.y = -0.13;
    const elbow = new THREE.Group(); elbow.position.y = -0.27;
    const joint = new THREE.Mesh(new THREE.SphereGeometry(0.062, 14, 10), M.chrome);
    const fore = new THREE.Mesh(new THREE.CapsuleGeometry(0.062, 0.12, 6, 12), M.fabricLight);
    fore.position.y = -0.11;
    const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.064, 0.018, 8, 20), M.chrome);
    cuff.position.y = -0.2; cuff.rotation.x = Math.PI / 2;
    const hand = new THREE.Group(); hand.position.y = -0.27;
    const palm = new THREE.Mesh(new THREE.SphereGeometry(0.085, 16, 12), M.shell);
    palm.scale.set(1, 1.05, 0.8);
    const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.025, 0.05, 4, 8), M.shell);
    thumb.position.set(-0.07 * s, 0.01, 0.04); thumb.rotation.z = 0.8 * s;
    hand.add(palm, thumb);
    elbow.add(joint, fore, cuff, hand);
    shoulder.add(pad, upperArm, elbow);
    torso.add(shoulder);
    arms[side] = { shoulder, elbow, hand };
  }

  /* cabeça */
  const head = new THREE.Group(); head.position.y = 1.08;
  torso.add(head);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.6, 48, 36), M.shell);
  skull.scale.set(1, 0.9, 0.94);
  skull.position.y = 0.0;

  // visor (vidro escuro) e tela dos olhos, como segmentos de esfera na frente
  const visorGeo = new THREE.SphereGeometry(0.605, 48, 24, Math.PI / 2 - 0.85, 1.7, Math.PI / 2 - 0.5, 1.0);
  const visor = new THREE.Mesh(visorGeo, M.visor);
  visor.scale.set(1, 0.9, 0.95);
  const eyes = createEyes();
  const faceGeo = new THREE.SphereGeometry(0.612, 48, 24, Math.PI / 2 - 0.75, 1.5, Math.PI / 2 - 0.45, 0.9);
  const face = new THREE.Mesh(faceGeo, new THREE.MeshBasicMaterial({ map: eyes.tex, transparent: true, depthWrite: false, toneMapped: false }));
  face.scale.set(1, 0.9, 0.95);
  const eyeGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: radialTex('rgba(255,255,255,0.55)'), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.5 }));
  eyeGlow.scale.set(1.1, 0.55, 1);
  eyeGlow.position.set(0, 0.0, 0.62);

  // boné LZN
  const cap = new THREE.Group();
  cap.position.set(0, 0.08, -0.02);
  cap.rotation.set(-0.14, 0, 0.05);
  const crown = new THREE.Mesh(new THREE.SphereGeometry(0.64, 40, 20, 0, Math.PI * 2, 0, Math.PI * 0.46), M.cap);
  crown.scale.set(1, 0.86, 1);
  const panelGeo = new THREE.SphereGeometry(0.645, 32, 12, Math.PI / 2 - 0.55, 1.1, 0.42, 0.5);
  const panel = new THREE.Mesh(panelGeo, new THREE.MeshBasicMaterial({ map: wordmark('LZN', 512, 256, 170), transparent: true, depthWrite: false, toneMapped: false }));
  panel.scale.set(1, 0.86, 1);
  const button = new THREE.Mesh(new THREE.SphereGeometry(0.06, 16, 10), M.chrome);
  button.position.y = 0.55;
  const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.6, 0.035, 48, 1, false, -Math.PI / 2, Math.PI), M.cap);
  brim.scale.set(1.02, 1, 1.15);
  brim.position.set(0, 0.07, 0.12);
  brim.rotation.set(0.2, 0.32, 0);
  const brimEdge = new THREE.Mesh(new THREE.TorusGeometry(0.6, 0.012, 6, 48, Math.PI), M.gunmetal);
  brimEdge.scale.set(1.02, 1.15, 1);
  brimEdge.rotation.set(Math.PI / 2 + 0.2, 0, -0.32);
  brimEdge.position.copy(brim.position);
  cap.add(crown, panel, button, brim, brimEdge);

  // fones
  const phones = new THREE.Group();
  const band = new THREE.Mesh(new THREE.TorusGeometry(0.7, 0.04, 12, 48, Math.PI), M.gunmetal);
  band.position.y = 0.02;
  phones.add(band);
  const phoneRings = [];
  for (const s of [-1, 1]) {
    const cup = new THREE.Group(); cup.position.set(0.66 * s, 0.02, 0); cup.rotation.z = (Math.PI / 2) * s;
    const shell = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.22, 0.16, 32), M.shell);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.028, 12, 36), M.chrome);
    ring.rotation.x = Math.PI / 2; ring.position.y = -0.08; // face externa = -y local nos dois lados
    const lightRing = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.014, 8, 36), M.glow.clone());
    lightRing.rotation.x = Math.PI / 2; lightRing.position.y = -0.092;
    const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.02, 24), M.chrome);
    plate.position.y = -0.088;
    cup.add(shell, ring, lightRing, plate);
    phones.add(cup);
    phoneRings.push(lightRing);
  }
  head.add(skull, visor, face, eyeGlow, cap, phones);

  /* anéis de energia + partículas + holograma + sombra */
  const fx = new THREE.Group(); fx.position.y = 1.05;
  const rings = [];
  for (let i = 0; i < 2; i++) {
    const g = new THREE.Group();
    const core = new THREE.Mesh(new THREE.TorusGeometry(0.95 + i * 0.18, 0.008, 6, 120), M.glow.clone());
    const halo = new THREE.Mesh(new THREE.TorusGeometry(0.95 + i * 0.18, 0.03, 6, 120), M.glow.clone());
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
    seeds[i * 3 + 1] = 0.6 + Math.random() * 0.9;
    seeds[i * 3 + 2] = Math.random() * 2 - 1;
  }
  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const particles = new THREE.Points(pGeo, new THREE.PointsMaterial({ size: 0.035, map: radialTex(), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, color: 0xffffff }));
  fx.add(particles);

  const holo = createHolo();
  const holoMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.56), new THREE.MeshBasicMaterial({ map: holo.tex, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, toneMapped: false }));
  holoMesh.position.set(0.72, 1.2, 0.55);
  holoMesh.rotation.y = -0.45;

  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.9), new THREE.MeshBasicMaterial({ map: radialTex('rgba(0,0,0,0.75)', 'rgba(0,0,0,0)'), transparent: true, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.005;

  root.add(fx, holoMesh);

  return {
    root, shadow, hips, torso, head, cap, legs, arms, eyes, eyeGlow, phoneRings, rings, particles, seeds, holo, holoMesh,
    materials: M,
  };
}

/* ---------- poses por estado ---------- */
function targetPose(state, t, ctx) {
  const { look, idleAct, reduced, audio, actT } = ctx;
  const amp = reduced ? 0.35 : 1;
  const p = {
    rootY: 0, rootRotY: 0, rootX: 0, hipsY: 0.55, torsoX: 0, torsoZ: 0, breath: 0.012 * Math.sin(t * 1.7) * amp,
    headX: -look.y * 0.22, headY: look.x * 0.5, headZ: 0,
    shLx: 0.05, shLz: -0.12, elLx: -0.15, elLz: 0, shRx: 0.05, shRz: 0.12, elRx: -0.15, elRz: 0,
    hipLx: 0, hipRx: 0, kneeLx: 0, kneeRx: 0,
    expr: 'normal', bright: 1, lookX: look.x, lookY: look.y,
    rings: 0, ringSpeed: 0.4, particles: 0, holo: 0, phone: 0.15, speed: 7,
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
      if (idleAct === 'phones') { p.shRz = 2.2; p.shRx = 0; p.elRx = 0; p.elRz = 0.9; p.headZ = 0.12; p.phone = 0.6; }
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
      p.headZ = 0.14; p.headY = 0.1; p.headX = 0.04;
      p.shRz = 2.2; p.shRx = 0; p.elRx = 0; p.elRz = 0.9; // mão no fone
      p.phone = 0.45 + clamp(audio, 0, 1) * 0.55 + Math.sin(t * 6) * 0.08;
      p.rings = 0.25; p.ringSpeed = 0.8;
      break;
    }
    case 'thinking': {
      p.expr = 'focus';
      p.headZ = Math.sin(t * 2.2) * 0.1 * amp; p.headX = -0.12; p.headY = 0.25;
      p.shLx = -1.2; p.shLz = 0.15; p.elLx = -2.2; // mão no queixo
      p.shRz = 0.35 + Math.sin(t * 4) * 0.12 * amp;
      p.rings = 0.9; p.ringSpeed = 2.2; p.particles = 0.9; p.phone = 0.5;
      p.rootY = (0.03 + Math.sin(t * 3) * 0.02) * amp;
      break;
    }
    case 'searching': {
      p.expr = 'scan';
      p.headY = 0.55; p.headX = 0.05; p.lookX = 0.8; p.lookY = 0.1;
      p.shRx = -1.3; p.shRz = 0.5; p.elRx = -0.5 + Math.sin(t * 5) * 0.15 * amp; // mexendo no holograma
      p.shLx = -0.6; p.elLx = -1.2;
      p.holo = 1; p.rings = 0.45; p.ringSpeed = 1.4; p.particles = 0.35;
      break;
    }
    case 'success': {
      const k = Math.min(actT, 1.4);
      p.expr = 'happy'; p.bright = 1.15;
      p.rootY = Math.max(0, Math.sin(k * Math.PI / 0.7)) * 0.38 * amp * (k < 1.4 ? 1 : 0);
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
      p.hipsY = 0.2; p.hipLx = -1.45; p.hipRx = -1.45; p.kneeLx = 0.1; p.kneeRx = 0.1;
      p.torsoX = 0.22 + Math.sin(t * 0.8) * 0.015;
      p.headX = 0.42; p.headY = 0.1; p.headZ = 0.14;
      p.shLx = -0.5; p.shRx = -0.5; p.elLx = -0.6; p.elRx = -0.6; p.shLz = -0.25; p.shRz = 0.25;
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
  renderer.toneMappingExposure = 1.05;
  renderer.setClearColor(0x000000, 0);

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new RoomEnvironment();
  scene.environment = pmrem.fromScene(envScene, 0.04).texture;
  envScene.traverse((o) => { o.geometry?.dispose?.(); });

  const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 50);
  camera.position.set(0, 1.3, 6.4);
  camera.lookAt(0, 1.12, 0);

  // luz: chave suave, contraluz forte (borda cromada) e preenchimento baixo
  const key = new THREE.DirectionalLight(0xffffff, 2.2); key.position.set(-2.5, 4, 3);
  const rim = new THREE.DirectionalLight(0xffffff, 3.2); rim.position.set(2.5, 2.5, -3);
  const rim2 = new THREE.DirectionalLight(0xffffff, 1.4); rim2.position.set(-3, 1.5, -2);
  const fill = new THREE.HemisphereLight(0xffffff, 0x101012, 0.35);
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

    for (const k in tp) if (typeof tp[k] === 'number' && k !== 'speed') cur[k] = damp(cur[k] ?? tp[k], tp[k], tp.speed, dt);

    if (mixer) { mixer.update(dt); return; }

    // aplica pose
    C.root.position.set(cur.rootX, cur.rootY, 0);
    C.root.rotation.y = cur.rootRotY;
    C.hips.position.y = cur.hipsY;
    C.torso.rotation.set(cur.torsoX, 0, cur.torsoZ);
    C.torso.scale.set(1 - cur.breath * 0.5, 1 + cur.breath, 1 - cur.breath * 0.5);
    C.head.rotation.set(cur.headX, cur.headY, cur.headZ);
    C.arms.L.shoulder.rotation.set(cur.shLx, 0, cur.shLz);
    C.arms.R.shoulder.rotation.set(cur.shRx, 0, cur.shRz);
    C.arms.L.elbow.rotation.set(cur.elLx, 0, cur.elLz);
    C.arms.R.elbow.rotation.set(cur.elRx, 0, cur.elRz);
    C.legs.L.hip.rotation.x = cur.hipLx; C.legs.R.hip.rotation.x = cur.hipRx;
    C.legs.L.knee.rotation.x = cur.kneeLx; C.legs.R.knee.rotation.x = cur.kneeRx;

    // olhos
    C.eyes.draw({ expr: tp.expr, blink, lookX: clamp(cur.lookX, -1, 1), lookY: clamp(cur.lookY, -1, 1), bright: Math.min(cur.bright, 1), scan: (t * 0.8) % 1 });
    C.eyeGlow.material.opacity = 0.32 * cur.bright;

    // fones reagem à voz
    for (const r of C.phoneRings) r.material.opacity = clamp(cur.phone, 0, 1);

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
    dispose() {
      setActive(false);
      ro.disconnect();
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
