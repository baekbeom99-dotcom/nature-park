import { Texture } from 'pixi.js';
import { createRng, randRange } from '../../engine/core/rng';

export interface OceanTextures {
  water: Texture;
  surface: Texture;
  lightRay: Texture;
  farReef: Texture;
  farFish: Texture;
  midReef: Texture;
  seabed: Texture;
  nearLeft: Texture;
  nearRight: Texture;
  kelp: Texture[];
  anemone: Texture;
  bubble: Texture;
  caustics: Texture;
}

const SCENE_W = 2400;
const SCENE_H = 1080;

let cachedOcean: OceanTextures | null = null;
let cachedSpecies: Record<string, Texture> | null = null;

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  return [c, ctx];
}

function drawRockMound(
  ctx: CanvasRenderingContext2D,
  pts: [number, number][],
  base: string,
  topLight: string,
  shadow: string,
  stroke = '#3E2E35',
): void {
  if (pts.length < 3) return;
  ctx.save();

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [x, y] of pts) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const w = maxX - minX;
  const h = maxY - minY;
  const cx = (minX + maxX) * 0.5;

  // Soft contact shadow on sand beneath the rock
  ctx.fillStyle = 'rgba(72, 42, 92, 0.28)';
  ctx.beginPath();
  ctx.ellipse(cx, maxY - 2, w * 0.52, Math.max(8, h * 0.11), 0, 0, Math.PI * 2);
  ctx.fill();

  const tracePath = () => {
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) {
      const prev = pts[i - 1];
      const cur = pts[i];
      const mx = (prev[0] + cur[0]) * 0.5;
      const my = (prev[1] + cur[1]) * 0.5;
      ctx.quadraticCurveTo(prev[0], prev[1], mx, my);
    }
    ctx.lineTo(pts[pts.length - 1][0], pts[pts.length - 1][1]);
    ctx.closePath();
  };

  tracePath();
  const g = ctx.createLinearGradient(0, minY, 0, maxY);
  g.addColorStop(0, topLight);
  g.addColorStop(0.5, base);
  g.addColorStop(1, shadow);
  ctx.fillStyle = g;
  ctx.fill();

  // Clipped inner rock facets, strata bands, sunlit rim & pores
  ctx.save();
  tracePath();
  ctx.clip();

  // Sunlit top bevel highlight
  ctx.fillStyle = 'rgba(255, 240, 232, 0.22)';
  ctx.beginPath();
  ctx.ellipse(cx - w * 0.08, minY + h * 0.14, w * 0.44, Math.max(10, h * 0.18), -0.06, 0, Math.PI * 2);
  ctx.fill();

  // Subtle horizontal strata cracks
  ctx.strokeStyle = 'rgba(42, 22, 32, 0.22)';
  ctx.lineWidth = 2.5;
  for (let s = 0; s < 2; s++) {
    const sy = minY + h * (0.42 + s * 0.26);
    ctx.beginPath();
    ctx.moveTo(minX + w * 0.08, sy);
    ctx.quadraticCurveTo(cx, sy - 8 + s * 10, maxX - w * 0.1, sy + 5);
    ctx.stroke();
  }

  // Porous stone dimples & pebbles
  const rng = createRng(Math.floor(minX * 31 + minY * 17));
  const dimples = Math.max(4, Math.min(12, Math.floor(w / 42)));
  for (let i = 0; i < dimples; i++) {
    const dx = randRange(rng, minX + w * 0.14, maxX - w * 0.14);
    const dy = randRange(rng, minY + h * 0.22, maxY - h * 0.18);
    const rx = randRange(rng, 4, Math.min(16, w * 0.07));
    const ry = rx * randRange(rng, 0.55, 0.85);
    ctx.fillStyle = i % 3 === 0 ? 'rgba(255, 238, 228, 0.16)' : 'rgba(46, 24, 34, 0.24)';
    ctx.beginPath();
    ctx.ellipse(dx, dy, rx, ry, randRange(rng, -0.4, 0.4), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  tracePath();
  ctx.lineWidth = 3;
  ctx.strokeStyle = stroke;
  ctx.stroke();
  ctx.restore();
}

function drawBranchCoral(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  len: number,
  angle: number,
  thickness: number,
  depth: number,
  colorA: string,
  colorB: string,
  rng: () => number,
): void {
  if (depth <= 0 || len < 6) return;
  const nx = x + Math.cos(angle) * len;
  const ny = y + Math.sin(angle) * len;
  const g = ctx.createLinearGradient(x, y, nx, ny);
  g.addColorStop(0, colorA);
  g.addColorStop(1, colorB);
  ctx.strokeStyle = g;
  ctx.lineWidth = thickness;
  ctx.beginPath();
  const cx = (x + nx) * 0.5 + (rng() - 0.5) * len * 0.18;
  const cy = (y + ny) * 0.5 + (rng() - 0.5) * len * 0.12;
  ctx.moveTo(x, y);
  ctx.quadraticCurveTo(cx, cy, nx, ny);
  ctx.stroke();

  if (depth === 1) {
    ctx.fillStyle = colorB;
    ctx.beginPath();
    ctx.arc(nx, ny, thickness * 0.55, 0, Math.PI * 2);
    ctx.fill();
  }

  const branches = depth >= 3 ? 3 : 2;
  for (let b = 0; b < branches; b++) {
    const spread = (b - (branches - 1) * 0.5) * randRange(rng, 0.42, 0.62);
    drawBranchCoral(
      ctx,
      nx,
      ny,
      len * randRange(rng, 0.68, 0.82),
      angle + spread + randRange(rng, -0.1, 0.1),
      Math.max(2.2, thickness * 0.68),
      depth - 1,
      colorA,
      colorB,
      rng,
    );
  }
}

function drawTubeCluster(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  count: number,
  scale = 1,
): void {
  for (let i = 0; i < count; i++) {
    const t = i - (count - 1) * 0.5;
    const tx = cx + t * 22 * scale;
    const ty = cy + Math.abs(t) * 4 * scale;
    const h = (70 - Math.abs(t) * 8) * scale;
    const wTop = 22 * scale;
    const wBot = 14 * scale;
    const tilt = t * 4 * scale;

    ctx.save();
    const g = ctx.createLinearGradient(tx - wTop, ty - h, tx + wTop, ty);
    g.addColorStop(0, '#FFB347');
    g.addColorStop(0.5, '#F47621');
    g.addColorStop(1, '#B63D10');
    ctx.fillStyle = g;
    ctx.strokeStyle = '#6E2208';
    ctx.lineWidth = 2.5;

    ctx.beginPath();
    ctx.moveTo(tx - wBot * 0.5, ty);
    ctx.quadraticCurveTo(tx + tilt * 0.4 - wTop * 0.55, ty - h * 0.5, tx + tilt - wTop * 0.5, ty - h);
    ctx.lineTo(tx + tilt + wTop * 0.5, ty - h);
    ctx.quadraticCurveTo(tx + tilt * 0.4 + wTop * 0.55, ty - h * 0.5, tx + wBot * 0.5, ty);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Rim + dark orifice
    ctx.fillStyle = '#FFD17A';
    ctx.beginPath();
    ctx.ellipse(tx + tilt, ty - h, wTop * 0.52, 6.5 * scale, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#5B1A06';
    ctx.beginPath();
    ctx.ellipse(tx + tilt, ty - h, wTop * 0.32, 3.6 * scale, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

function drawBlueClams(ctx: CanvasRenderingContext2D, cx: number, cy: number): void {
  const pods: [number, number, number, number][] = [
    [-40, -35, 52, -0.2],
    [-80, 12, 56, -0.35],
    [6, 15, 58, 0.2],
  ];
  for (const [dx, dy, r, rot] of pods) {
    ctx.save();
    ctx.translate(cx + dx, cy + dy);
    ctx.rotate(rot);
    const g = ctx.createRadialGradient(-r * 0.25, -r * 0.25, 4, 0, 0, r);
    g.addColorStop(0, '#7AB8FF');
    g.addColorStop(0.55, '#3E72D6');
    g.addColorStop(1, '#233F8C');
    ctx.fillStyle = g;
    ctx.strokeStyle = '#182A60';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, r * 0.72);
    ctx.bezierCurveTo(-r * 0.95, r * 0.55, -r * 0.9, -r * 0.65, 0, -r * 0.85);
    ctx.bezierCurveTo(r * 0.9, -r * 0.65, r * 0.95, r * 0.55, 0, r * 0.72);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Ribs
    ctx.strokeStyle = 'rgba(180,225,255,0.55)';
    ctx.lineWidth = 2.4;
    for (let k = -2; k <= 2; k++) {
      ctx.beginPath();
      ctx.moveTo(0, r * 0.62);
      ctx.quadraticCurveTo(k * r * 0.34, 0, k * r * 0.22, -r * 0.74);
      ctx.stroke();
    }
    ctx.restore();
  }
}

function drawPinkFingerCoral(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  scale = 1,
): void {
  const lobes: [number, number, number, number][] = [
    [-68, -22, 22, -0.58],
    [-40, -54, 24, -0.32],
    [-10, -70, 26, -0.06],
    [22, -64, 25, 0.22],
    [52, -40, 23, 0.48],
    [72, -12, 20, 0.72],
  ];
  for (const [dx, dy, rad, ang] of lobes) {
    ctx.save();
    ctx.translate(cx + dx * scale, cy + dy * scale);
    ctx.rotate(ang);
    const rx = rad * 0.65 * scale;
    const ry = rad * 1.65 * scale;
    const g = ctx.createLinearGradient(-rx, -ry, rx, ry);
    g.addColorStop(0, '#FFD0F8');
    g.addColorStop(0.5, '#E574DC');
    g.addColorStop(1, '#9E38A8');
    ctx.fillStyle = g;
    ctx.strokeStyle = '#681E73';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.beginPath();
    ctx.ellipse(-rx * 0.28, -ry * 0.25, rx * 0.22, ry * 0.45, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

function drawAnemonePainting(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  scale = 1,
  hue: 'orange' | 'green' = 'orange',
): void {
  const stalkTop = cy - 35 * scale;
  // Stalk
  ctx.save();
  const sg = ctx.createLinearGradient(cx - 24 * scale, stalkTop, cx + 24 * scale, cy + 40 * scale);
  sg.addColorStop(0, hue === 'orange' ? '#A4483F' : '#1E8A5E');
  sg.addColorStop(1, hue === 'orange' ? '#582524' : '#0E4F34');
  ctx.fillStyle = sg;
  ctx.strokeStyle = '#381518';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(cx - 24 * scale, cy + 36 * scale);
  ctx.quadraticCurveTo(cx - 30 * scale, cy, cx - 34 * scale, stalkTop);
  ctx.lineTo(cx + 34 * scale, stalkTop);
  ctx.quadraticCurveTo(cx + 30 * scale, cy, cx + 24 * scale, cy + 36 * scale);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Tentacles fan
  const count = 19;
  for (let i = 0; i < count; i++) {
    const u = i / (count - 1) - 0.5;
    const bx = cx + u * 66 * scale;
    const by = stalkTop + Math.abs(u) * 14 * scale;
    const h = (115 - Math.abs(u) * 45 + ((i * 37) % 18)) * scale;
    const tipX = bx + u * 95 * scale + Math.sin(i * 1.4) * 10 * scale;
    const tipY = by - h;

    const tg = ctx.createLinearGradient(bx, by, tipX, tipY);
    if (hue === 'orange') {
      tg.addColorStop(0, '#B92B1B');
      tg.addColorStop(0.55, '#FF6426');
      tg.addColorStop(1, '#FFC44D');
    } else {
      tg.addColorStop(0, '#0E7B56');
      tg.addColorStop(0.6, '#2AD18C');
      tg.addColorStop(1, '#A4FFCE');
    }
    ctx.strokeStyle = tg;
    ctx.lineWidth = 8.5 * scale;
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.quadraticCurveTo((bx + tipX) * 0.5 + u * 18 * scale, by - h * 0.55, tipX, tipY);
    ctx.stroke();

    ctx.fillStyle = hue === 'orange' ? '#FFE27A' : '#D5FFE8';
    ctx.beginPath();
    ctx.arc(tipX, tipY, 4.2 * scale, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawStarfish(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rOuter: number,
  rot = -0.2,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rot);
  ctx.scale(1, 0.64); // perspective flatten on sand

  // Contact shadow on sand
  ctx.fillStyle = 'rgba(72, 42, 92, 0.3)';
  ctx.beginPath();
  ctx.ellipse(4, 14, rOuter * 0.92, rOuter * 0.72, 0, 0, Math.PI * 2);
  ctx.fill();

  const g = ctx.createRadialGradient(-6, -8, 4, 0, 0, rOuter);
  g.addColorStop(0, '#FFD166');
  g.addColorStop(0.45, '#FA7823');
  g.addColorStop(1, '#B33508');
  ctx.fillStyle = g;
  ctx.strokeStyle = '#6D1E03';
  ctx.lineWidth = 3;

  const arms = 5;
  const rInner = rOuter * 0.36;
  ctx.beginPath();
  for (let i = 0; i < arms; i++) {
    const aTip = (i * 2 * Math.PI) / arms - Math.PI * 0.5;
    const aPrev = aTip - Math.PI / arms;
    const aNext = aTip + Math.PI / arms;
    const ix1 = Math.cos(aPrev) * rInner;
    const iy1 = Math.sin(aPrev) * rInner;
    const tx = Math.cos(aTip) * rOuter;
    const ty = Math.sin(aTip) * rOuter;
    const ix2 = Math.cos(aNext) * rInner;
    const iy2 = Math.sin(aNext) * rInner;
    if (i === 0) ctx.moveTo(ix1, iy1);
    ctx.quadraticCurveTo(tx * 1.04, ty * 1.04, ix2, iy2);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Raised arm ridge lines & bead bumps
  for (let a = 0; a < arms; a++) {
    const ang = (a * 2 * Math.PI) / arms - Math.PI * 0.5;
    ctx.strokeStyle = 'rgba(255, 224, 150, 0.45)';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(ang) * rOuter * 0.78, Math.sin(ang) * rOuter * 0.78);
    ctx.stroke();

    ctx.fillStyle = '#FFE8A8';
    for (let s = 0.22; s <= 0.72; s += 0.22) {
      ctx.beginPath();
      ctx.arc(Math.cos(ang) * rOuter * s, Math.sin(ang) * rOuter * s, 2.8, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.fillStyle = '#FFF0BE';
  ctx.beginPath();
  ctx.arc(0, 0, 4.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawSpiralShell(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number): void {
  ctx.save();
  ctx.translate(cx, cy);

  // Soft shadow on sand
  ctx.fillStyle = 'rgba(72, 42, 92, 0.32)';
  ctx.beginPath();
  ctx.ellipse(6, r * 0.68, r * 1.12, r * 0.34, 0, 0, Math.PI * 2);
  ctx.fill();

  const g = ctx.createRadialGradient(-r * 0.25, -r * 0.28, 4, 0, 0, r * 1.15);
  g.addColorStop(0, '#FFF1B8');
  g.addColorStop(0.45, '#E8A83E');
  g.addColorStop(0.85, '#B46918');
  g.addColorStop(1, '#7A400A');
  ctx.fillStyle = g;
  ctx.strokeStyle = '#522A05';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.ellipse(0, 0, r * 1.12, r * 0.9, -0.14, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Outer ribbing bands
  ctx.strokeStyle = 'rgba(102, 52, 8, 0.6)';
  ctx.lineWidth = 2.4;
  for (let i = -2; i <= 2; i++) {
    ctx.beginPath();
    ctx.arc(i * r * 0.14, 0, r * (0.8 - Math.abs(i) * 0.1), -0.95, 1.15);
    ctx.stroke();
  }

  // Distinct nautilus spiral whorl on the left-center face
  ctx.strokeStyle = '#5A2D06';
  ctx.lineWidth = 2.8;
  ctx.beginPath();
  for (let t = 0; t < Math.PI * 4.2; t += 0.22) {
    const sr = (t / (Math.PI * 4.2)) * r * 0.64;
    const sx = -r * 0.16 + Math.cos(t) * sr;
    const sy = r * 0.04 + Math.sin(t) * sr * 0.88;
    if (t === 0) ctx.moveTo(sx, sy);
    else ctx.lineTo(sx, sy);
  }
  ctx.stroke();

  // Specular highlight
  ctx.fillStyle = 'rgba(255, 252, 232, 0.55)';
  ctx.beginPath();
  ctx.ellipse(-r * 0.25, -r * 0.42, r * 0.34, r * 0.14, -0.25, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawScallopShell(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number): void {
  ctx.save();
  ctx.translate(cx, cy);

  // Soft shadow on sand
  ctx.fillStyle = 'rgba(72, 42, 92, 0.3)';
  ctx.beginPath();
  ctx.ellipse(4, r * 0.56, r * 1.24, r * 0.34, 0, 0, Math.PI * 2);
  ctx.fill();

  const g = ctx.createLinearGradient(-r, -r * 0.6, r, r * 0.6);
  g.addColorStop(0, '#FFF0B0');
  g.addColorStop(0.5, '#E0A340');
  g.addColorStop(1, '#8C5412');
  ctx.fillStyle = g;
  ctx.strokeStyle = '#583207';
  ctx.lineWidth = 2.8;

  // Fan-shaped scalloped edge
  ctx.beginPath();
  ctx.moveTo(-r * 0.95, r * 0.32);
  const flutes = 7;
  for (let i = 0; i < flutes; i++) {
    const a1 = -Math.PI * 0.82 + (i / flutes) * Math.PI * 0.98;
    const a2 = -Math.PI * 0.82 + ((i + 1) / flutes) * Math.PI * 0.98;
    const am = (a1 + a2) * 0.5;
    const x1 = Math.cos(a1) * r * 1.15;
    const y1 = Math.sin(a1) * r * 0.78 + r * 0.1;
    const xm = Math.cos(am) * r * 1.28;
    const ym = Math.sin(am) * r * 0.88 + r * 0.1;
    const x2 = Math.cos(a2) * r * 1.15;
    const y2 = Math.sin(a2) * r * 0.78 + r * 0.1;
    if (i === 0) ctx.lineTo(x1, y1);
    ctx.quadraticCurveTo(xm, ym, x2, y2);
  }
  ctx.quadraticCurveTo(0, r * 0.76, -r * 0.95, r * 0.32);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Radiating ribs with alternating highlight strokes
  for (let k = -3; k <= 3; k++) {
    const ang = -Math.PI * 0.35 + k * 0.24;
    const ex = Math.cos(ang) * r * 1.12;
    const ey = Math.sin(ang) * r * 0.74 + r * 0.08;
    ctx.strokeStyle = 'rgba(92, 50, 8, 0.75)';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(-r * 0.75, r * 0.28);
    ctx.quadraticCurveTo((ex - r * 0.75) * 0.5, ey * 0.75 - r * 0.12, ex, ey);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 248, 210, 0.45)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-r * 0.68, r * 0.22);
    ctx.quadraticCurveTo((ex - r * 0.68) * 0.5, ey * 0.75 - r * 0.18, ex * 0.94, ey - 3);
    ctx.stroke();
  }
  ctx.restore();
}

function drawPurpleConch(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(0.18);

  ctx.fillStyle = 'rgba(72, 42, 92, 0.28)';
  ctx.beginPath();
  ctx.ellipse(2, r * 0.52, r * 1.15, r * 0.32, 0, 0, Math.PI * 2);
  ctx.fill();

  const g = ctx.createLinearGradient(-r, -r * 0.6, r, r * 0.5);
  g.addColorStop(0, '#F7C6FF');
  g.addColorStop(0.55, '#C47CE0');
  g.addColorStop(1, '#7D41A6');
  ctx.fillStyle = g;
  ctx.strokeStyle = '#4B226B';
  ctx.lineWidth = 2.6;

  ctx.beginPath();
  ctx.moveTo(-r * 1.15, 0);
  ctx.quadraticCurveTo(-r * 0.4, -r * 0.82, r * 0.55, -r * 0.52);
  ctx.quadraticCurveTo(r * 1.18, -r * 0.1, r * 0.62, r * 0.58);
  ctx.quadraticCurveTo(-r * 0.35, r * 0.74, -r * 1.15, 0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Inner rosy opening
  ctx.fillStyle = '#FF9FD6';
  ctx.beginPath();
  ctx.ellipse(r * 0.36, r * 0.08, r * 0.38, r * 0.24, 0.3, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Spiral ridges
  ctx.strokeStyle = 'rgba(75, 34, 107, 0.6)';
  ctx.lineWidth = 2;
  for (let i = -2; i <= 0; i++) {
    ctx.beginPath();
    ctx.arc(i * r * 0.28, 0, r * (0.48 + i * 0.08), -1.1, 1.1);
    ctx.stroke();
  }
  ctx.restore();
}

function drawPebbleCluster(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  seed: number,
  count = 5,
): void {
  const rng = createRng(seed);
  const colors = ['#9E849C', '#B59AB0', '#866D85', '#C2A8BC', '#7A627B'];
  for (let i = 0; i < count; i++) {
    const px = cx + randRange(rng, -55, 55);
    const py = cy + randRange(rng, -14, 16);
    const rx = randRange(rng, 8, 20);
    const ry = rx * randRange(rng, 0.48, 0.68);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(randRange(rng, -0.25, 0.25));
    ctx.fillStyle = 'rgba(72, 42, 92, 0.24)';
    ctx.beginPath();
    ctx.ellipse(2, ry * 0.55, rx * 1.04, ry * 0.55, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = colors[i % colors.length];
    ctx.strokeStyle = '#4B364A';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = 'rgba(255, 245, 255, 0.38)';
    ctx.beginPath();
    ctx.ellipse(-rx * 0.24, -ry * 0.3, rx * 0.38, ry * 0.24, -0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

function buildWaterTexture(): Texture {
  const [c, ctx] = makeCanvas(64, SCENE_H);
  const g = ctx.createLinearGradient(0, 0, 0, SCENE_H);
  g.addColorStop(0, '#6FD3F5');
  g.addColorStop(0.32, '#42B5EC');
  g.addColorStop(0.72, '#2291D6');
  g.addColorStop(1, '#1C7FC4');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, SCENE_H);

  // Subtle central radial glow near the upper middle
  const rg = ctx.createRadialGradient(32, 90, 4, 32, 220, 480);
  rg.addColorStop(0, 'rgba(195,248,255,0.38)');
  rg.addColorStop(1, 'rgba(195,248,255,0)');
  ctx.fillStyle = rg;
  ctx.fillRect(0, 0, 64, 620);
  return Texture.from(c);
}

function buildSurfaceTexture(): Texture {
  const [c, ctx] = makeCanvas(SCENE_W, 380);
  const cx = SCENE_W * 0.5;

  // Bright overhead sun portal glow
  const glow = ctx.createRadialGradient(cx, -40, 40, cx, 40, 720);
  glow.addColorStop(0, 'rgba(220,252,255,0.65)');
  glow.addColorStop(0.55, 'rgba(150,235,255,0.28)');
  glow.addColorStop(1, 'rgba(111,211,245,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, SCENE_W, 380);

  // Concentric curved ripple rings matching the reference image top center
  const rings: [number, number, number, number, number][] = [
    [220, 34, 6, 0.55, -18],
    [340, 58, 7, 0.5, -10],
    [480, 92, 8, 0.44, 0],
    [620, 132, 7, 0.36, 12],
    [770, 175, 6, 0.28, 25],
  ];
  for (const [rx, ry, lw, alpha, yOff] of rings) {
    ctx.strokeStyle = `rgba(215, 250, 255, ${alpha})`;
    ctx.lineWidth = lw;
    for (let seg = -2; seg <= 2; seg++) {
      const a0 = Math.PI * (0.12 + (seg + 2) * 0.15);
      const a1 = a0 + Math.PI * 0.11;
      ctx.beginPath();
      ctx.ellipse(cx, yOff, rx, ry, 0, a0, a1);
      ctx.stroke();
    }
  }

  // Horizontal bright shimmer streaks beneath the rings
  const streaks: [number, number, number, number][] = [
    [cx - 40, 165, 220, 7],
    [cx + 30, 208, 175, 6],
    [cx - 25, 252, 235, 6],
    [cx + 45, 298, 140, 5],
    [cx + 15, 338, 95, 4],
  ];
  for (const [sx, sy, sw, sh] of streaks) {
    ctx.fillStyle = 'rgba(210, 248, 255, 0.36)';
    ctx.beginPath();
    ctx.ellipse(sx, sy, sw, sh, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  return Texture.from(c);
}

function buildLightRayTexture(): Texture {
  const [c, ctx] = makeCanvas(280, SCENE_H);
  const g = ctx.createLinearGradient(140, 0, 140, SCENE_H * 0.92);
  g.addColorStop(0, 'rgba(215, 252, 255, 0.95)');
  g.addColorStop(0.35, 'rgba(180, 242, 255, 0.55)');
  g.addColorStop(0.75, 'rgba(135, 225, 255, 0.16)');
  g.addColorStop(1, 'rgba(110, 210, 255, 0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(95, 0);
  ctx.lineTo(185, 0);
  ctx.lineTo(275, SCENE_H);
  ctx.lineTo(5, SCENE_H);
  ctx.closePath();
  ctx.fill();
  return Texture.from(c);
}

function buildFarReefTexture(): Texture {
  const [c, ctx] = makeCanvas(SCENE_W, SCENE_H);
  const rng = createRng(104729);

  // Far ridge layer 1 (lighter distant blue)
  ctx.fillStyle = '#1478BE';
  ctx.beginPath();
  ctx.moveTo(0, 880);
  const ridgeA: [number, number][] = [
    [0, 520],
    [220, 470],
    [430, 540],
    [680, 415],
    [880, 455],
    [1060, 620],
    [1360, 610],
    [1560, 460],
    [1820, 420],
    [2080, 500],
    [2400, 450],
  ];
  for (const [x, y] of ridgeA) ctx.lineTo(x, y);
  ctx.lineTo(SCENE_W, 920);
  ctx.closePath();
  ctx.fill();

  // Subtle brighter rim lines along distant cliffs (like reference center-left)
  ctx.strokeStyle = 'rgba(95, 200, 245, 0.45)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  for (let i = 0; i < ridgeA.length; i++) {
    const [x, y] = ridgeA[i];
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();

  // Far silhouette staghorn & sea fans on left and right horizons
  const drawSilhouetteBush = (bx: number, by: number, rad: number, color: string) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = 6;
    for (let k = -4; k <= 4; k++) {
      const ang = -Math.PI * 0.5 + k * 0.19;
      drawBranchCoral(ctx, bx + k * 14, by, rad, ang, 7, 3, color, color, rng);
    }
  };
  drawSilhouetteBush(260, 640, 80, '#0F6EB4');
  drawSilhouetteBush(540, 690, 72, '#0D63A5');
  drawSilhouetteBush(1920, 660, 86, '#0F6EB4');
  drawSilhouetteBush(2160, 630, 92, '#0D63A5');

  // Deeper blue-teal closer silhouette ledge
  ctx.fillStyle = '#0D67A8';
  ctx.beginPath();
  ctx.moveTo(0, 920);
  ctx.lineTo(0, 650);
  ctx.lineTo(360, 610);
  ctx.lineTo(740, 675);
  ctx.lineTo(1180, 660);
  ctx.lineTo(1620, 680);
  ctx.lineTo(2040, 615);
  ctx.lineTo(2400, 645);
  ctx.lineTo(2400, 920);
  ctx.closePath();
  ctx.fill();

  return Texture.from(c);
}

function buildFarFishTexture(): Texture {
  const [c, ctx] = makeCanvas(120, 56);
  ctx.fillStyle = '#0D74B8';
  ctx.beginPath();
  // Facing right (+x), tail at left
  ctx.moveTo(28, 28);
  ctx.quadraticCurveTo(64, 6, 108, 26);
  ctx.quadraticCurveTo(116, 28, 108, 31);
  ctx.quadraticCurveTo(64, 50, 28, 28);
  ctx.moveTo(30, 28);
  ctx.lineTo(6, 11);
  ctx.lineTo(15, 28);
  ctx.lineTo(6, 45);
  ctx.closePath();
  ctx.fill();
  // Dorsal fin
  ctx.beginPath();
  ctx.moveTo(54, 15);
  ctx.lineTo(72, 4);
  ctx.lineTo(78, 16);
  ctx.closePath();
  ctx.fill();
  return Texture.from(c);
}

function buildMidReefTexture(): Texture {
  const [c, ctx] = makeCanvas(SCENE_W, SCENE_H);
  const rng = createRng(20261128);

  // Tall violet/pink branching sea fan on the right-center background (reference image!)
  drawBranchCoral(ctx, 1740, 760, 105, -Math.PI * 0.52, 13, 4, '#9B6EE8', '#EB8AE5', rng);
  drawBranchCoral(ctx, 1820, 775, 92, -Math.PI * 0.42, 11, 4, '#9B6EE8', '#F29CEB', rng);

  // Yellow-gold candelabra sponge / coral in front of the purple bush
  drawBranchCoral(ctx, 1775, 815, 72, -Math.PI * 0.5, 11, 3, '#F4A23A', '#FFE37A', rng);

  // Central rocky arch (signature landmark in the reference image)
  ctx.save();
  ctx.beginPath();
  // Outer arch contour
  ctx.moveTo(810, 845);
  ctx.quadraticCurveTo(845, 710, 955, 675);
  ctx.quadraticCurveTo(1065, 630, 1185, 615);
  ctx.quadraticCurveTo(1320, 612, 1410, 690);
  ctx.quadraticCurveTo(1510, 770, 1555, 845);
  ctx.closePath();

  // Inner arch cutout (even-odd hole so water & distant fish show through!)
  ctx.moveTo(1085, 842);
  ctx.quadraticCurveTo(1090, 735, 1195, 728);
  ctx.quadraticCurveTo(1300, 730, 1315, 842);
  ctx.closePath();

  const archGrad = ctx.createLinearGradient(1180, 610, 1180, 855);
  archGrad.addColorStop(0, '#72759C');
  archGrad.addColorStop(0.55, '#595A7E');
  archGrad.addColorStop(1, '#3E3E5B');
  ctx.fillStyle = archGrad;
  ctx.fill('evenodd');
  ctx.lineWidth = 3.5;
  ctx.strokeStyle = '#30304A';
  ctx.stroke();

  // Rock facet highlights on the arch
  ctx.fillStyle = 'rgba(155, 165, 208, 0.35)';
  ctx.beginPath();
  ctx.ellipse(1175, 645, 95, 18, -0.08, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(965, 715, 55, 16, -0.35, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Green pleated lettuce/sponge coral tucked to the right of the arch
  ctx.save();
  for (let i = 0; i < 4; i++) {
    const lx = 1480 + i * 38;
    const ly = 825 + (i % 2) * 10;
    const rx = 44;
    const ry = 65 - i * 6;
    const gg = ctx.createLinearGradient(lx, ly - ry, lx, ly + 20);
    gg.addColorStop(0, '#4EE39B');
    gg.addColorStop(0.55, '#16AC6E');
    gg.addColorStop(1, '#0B6843');
    ctx.fillStyle = gg;
    ctx.strokeStyle = '#07492E';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(lx - rx, ly + 25);
    ctx.bezierCurveTo(lx - rx * 1.1, ly - ry, lx + rx * 1.1, ly - ry, lx + rx, ly + 25);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();

  return Texture.from(c);
}

function buildSeabedTexture(): Texture {
  const [c, ctx] = makeCanvas(SCENE_W, SCENE_H);

  // Warm lavender-pink sandy floor matching reference image
  const g = ctx.createLinearGradient(0, 790, 0, SCENE_H);
  g.addColorStop(0, '#E7D5F2');
  g.addColorStop(0.35, '#DFC4EC');
  g.addColorStop(0.75, '#C9A7DC');
  g.addColorStop(1, '#B38CCB');
  ctx.fillStyle = g;

  ctx.beginPath();
  ctx.moveTo(0, 880);
  ctx.bezierCurveTo(380, 825, 760, 860, 1180, 830);
  ctx.bezierCurveTo(1560, 805, 1960, 860, SCENE_W, 840);
  ctx.lineTo(SCENE_W, SCENE_H);
  ctx.lineTo(0, SCENE_H);
  ctx.closePath();
  ctx.fill();

  // Gentle sand dune shadow ripples & sunlit sand speckles
  ctx.fillStyle = 'rgba(158, 118, 190, 0.35)';
  const dunes: [number, number, number, number][] = [
    [480, 945, 260, 22],
    [1160, 915, 310, 20],
    [1640, 965, 290, 24],
    [980, 1015, 340, 22],
    [1380, 995, 210, 16],
  ];
  for (const [dx, dy, rw, rh] of dunes) {
    ctx.beginPath();
    ctx.ellipse(dx, dy, rw, rh, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Fine sand grain & sunlit speckles across the seabed
  const sandRng = createRng(774411);
  for (let i = 0; i < 160; i++) {
    const sx = randRange(sandRng, 60, SCENE_W - 60);
    const sy = randRange(sandRng, 860, SCENE_H - 18);
    const sr = randRange(sandRng, 1.5, 4.2);
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255, 246, 255, 0.45)' : 'rgba(128, 90, 160, 0.25)';
    ctx.beginPath();
    ctx.ellipse(sx, sy, sr * 1.4, sr * 0.8, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Scattered smooth pebble clusters across the floor
  drawPebbleCluster(ctx, 640, 995, 101, 6);
  drawPebbleCluster(ctx, 1180, 975, 202, 5);
  drawPebbleCluster(ctx, 1465, 950, 303, 5);
  drawPebbleCluster(ctx, 2050, 1010, 404, 4);

  // Foreground scattered rocks, orange starfish, spiral, scallop & purple conch shells
  drawRockMound(
    ctx,
    [
      [310, 1030],
      [345, 965],
      [440, 955],
      [535, 985],
      [560, 1035],
    ],
    '#7E5C6B',
    '#9F7A8A',
    '#573C49',
  );
  drawStarfish(ctx, 485, 920, 58, -0.22);
  drawStarfish(ctx, 1345, 935, 32, 0.45);
  drawSpiralShell(ctx, 935, 960, 54);
  drawScallopShell(ctx, 1690, 1018, 62);
  drawPurpleConch(ctx, 2095, 995, 44);

  drawRockMound(
    ctx,
    [
      [1765, 1025],
      [1790, 982],
      [1870, 980],
      [1910, 1025],
    ],
    '#7C5968',
    '#9C7686',
    '#523844',
  );

  return Texture.from(c);
}

function buildNearLeftTexture(): Texture {
  const [c, ctx] = makeCanvas(SCENE_W, SCENE_H);
  const rng = createRng(991122);

  // Tall orange-red staghorn coral tree behind the left rock mound
  drawBranchCoral(ctx, 510, 545, 118, -Math.PI * 0.55, 16, 4, '#FF5126', '#FF9333', rng);
  drawBranchCoral(ctx, 545, 555, 104, -Math.PI * 0.38, 14, 4, '#FF471F', '#FFA13B', rng);

  // Main left rocky terrace
  drawRockMound(
    ctx,
    [
      [180, 930],
      [215, 705],
      [335, 675],
      [430, 520],
      [605, 515],
      [685, 635],
      [795, 645],
      [855, 895],
    ],
    '#8B635C',
    '#B58A7E',
    '#593B38',
  );

  // Blue grooved clams on the left ledge
  drawBlueClams(ctx, 415, 670);

  // Orange tube coral cluster on middle-left shelf
  drawTubeCluster(ctx, 685, 635, 5, 1.0);

  // Pink/violet finger coral & front brown rock
  drawPinkFingerCoral(ctx, 845, 830, 1.15);
  drawRockMound(
    ctx,
    [
      [690, 945],
      [720, 835],
      [840, 815],
      [965, 842],
      [990, 950],
    ],
    '#916A63',
    '#BA9288',
    '#5E403B',
  );

  return Texture.from(c);
}

function buildNearRightTexture(): Texture {
  const [c, ctx] = makeCanvas(SCENE_W, SCENE_H);

  // Tall dark-brown rocky spire on the right side
  drawRockMound(
    ctx,
    [
      [1830, 925],
      [1895, 575],
      [1995, 350],
      [2105, 345],
      [2190, 460],
      [2280, 520],
      [2340, 935],
    ],
    '#6B4A50',
    '#8E676D',
    '#472E33',
  );

  // Trio of glowing orange sea anemones perched on the right cliff
  drawAnemonePainting(ctx, 2145, 585, 1.05, 'orange');
  drawAnemonePainting(ctx, 2005, 690, 0.92, 'orange');
  drawAnemonePainting(ctx, 2140, 775, 0.88, 'orange');

  // Lower right flat rock + golden ruffles + pink shells
  drawRockMound(
    ctx,
    [
      [1640, 925],
      [1675, 810],
      [1835, 795],
      [1960, 825],
      [1985, 935],
    ],
    '#8A665C',
    '#B18A7D',
    '#593E38',
  );

  drawPinkFingerCoral(ctx, 1985, 815, 0.72);

  // Golden wavy sponge leaf on far right bottom rock
  ctx.save();
  const wg = ctx.createLinearGradient(1980, 770, 2240, 940);
  wg.addColorStop(0, '#FFE48F');
  wg.addColorStop(0.6, '#E2A34B');
  wg.addColorStop(1, '#9A621E');
  ctx.fillStyle = wg;
  ctx.strokeStyle = '#633C0D';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(2075, 920);
  ctx.quadraticCurveTo(1945, 855, 1995, 795);
  ctx.quadraticCurveTo(2050, 825, 2065, 765);
  ctx.quadraticCurveTo(2125, 810, 2185, 760);
  ctx.quadraticCurveTo(2265, 800, 2155, 920);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  drawRockMound(
    ctx,
    [
      [1910, 1020],
      [1945, 895],
      [2130, 885],
      [2285, 915],
      [2320, 1030],
    ],
    '#6E4B53',
    '#946B74',
    '#482E34',
  );

  return Texture.from(c);
}

/**
 * Note on Pixi v8 MeshRope:
 * RopeGeometry lays the texture horizontally along the spline (u = 0 at point[0], u = 1 at point[N-1])
 * and spans the texture height perpendicular to the curve.
 * Therefore we author the kelp texture with its root at x = 0 (left) and leaf tip at x = width (right),
 * while also staying visually cohesive when stood upright via vertical rope points (root at bottom, tip at top).
 */
function buildKelpVariants(): Texture[] {
  const palettes: [string, string, string][] = [
    ['#1A8E3B', '#54D14B', '#B8F764'],
    ['#117A4B', '#2CC67B', '#92F4B5'],
    ['#2E8522', '#6EC938', '#C9F26F'],
  ];
  return palettes.map(([dark, mid, light], idx) => {
    const w = 320;
    const h = 96;
    const [c, ctx] = makeCanvas(w, h);
    const g = ctx.createLinearGradient(0, 0, w, 0);
    g.addColorStop(0, dark);
    g.addColorStop(0.55, mid);
    g.addColorStop(1, light);

    ctx.fillStyle = g;
    ctx.strokeStyle = '#0D4A22';
    ctx.lineWidth = 3;

    // Blade body from root (left, x=4) to pointed tip (right, x=w-6)
    const wave = (idx - 1) * 7;
    ctx.beginPath();
    ctx.moveTo(4, h * 0.5 - 10);
    ctx.bezierCurveTo(w * 0.3, h * 0.12 + wave, w * 0.68, h * 0.14 - wave, w - 6, h * 0.5);
    ctx.bezierCurveTo(w * 0.68, h * 0.86 - wave, w * 0.3, h * 0.88 + wave, 4, h * 0.5 + 10);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Central bright midrib vein
    ctx.strokeStyle = light;
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(8, h * 0.5);
    ctx.quadraticCurveTo(w * 0.5, h * 0.5 + wave * 0.4, w - 16, h * 0.5);
    ctx.stroke();

    return Texture.from(c);
  });
}

function buildAnemoneTexture(): Texture {
  const [c, ctx] = makeCanvas(220, 200);
  drawAnemonePainting(ctx, 110, 148, 0.95, 'orange');
  return Texture.from(c);
}

function buildBubbleTexture(): Texture {
  const [c, ctx] = makeCanvas(64, 64);
  const g = ctx.createRadialGradient(24, 22, 4, 32, 32, 28);
  g.addColorStop(0, 'rgba(255,255,255,0.15)');
  g.addColorStop(0.7, 'rgba(195,245,255,0.38)');
  g.addColorStop(0.92, 'rgba(255,255,255,0.88)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(32, 32, 28, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = 'rgba(255,255,255,0.92)';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.arc(32, 32, 24, 0, Math.PI * 2);
  ctx.stroke();

  // Gloss highlight dot
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.ellipse(22, 20, 6.5, 4, -0.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(41, 41, 2.5, 0, Math.PI * 2);
  ctx.fill();
  return Texture.from(c);
}

function buildCausticsTexture(): Texture {
  const [c, ctx] = makeCanvas(512, 256);
  const rng = createRng(777331);
  ctx.strokeStyle = 'rgba(215, 252, 255, 0.85)';
  ctx.lineWidth = 4;
  for (let row = 0; row < 6; row++) {
    ctx.beginPath();
    const baseY = 24 + row * 40;
    for (let x = 0; x <= 512; x += 16) {
      const y =
        baseY +
        Math.sin((x / 512) * Math.PI * 4 + row * 1.1) * 14 +
        Math.cos((x / 512) * Math.PI * 6 - row) * 8;
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  for (let i = 0; i < 18; i++) {
    ctx.fillStyle = 'rgba(230,255,255,0.45)';
    ctx.beginPath();
    ctx.ellipse(
      randRange(rng, 20, 492),
      randRange(rng, 20, 236),
      randRange(rng, 16, 40),
      randRange(rng, 5, 11),
      randRange(rng, -0.4, 0.4),
      0,
      Math.PI * 2,
    );
    ctx.fill();
  }
  return Texture.from(c);
}

export function createOceanTextures(): OceanTextures {
  if (cachedOcean) return cachedOcean;
  cachedOcean = {
    water: buildWaterTexture(),
    surface: buildSurfaceTexture(),
    lightRay: buildLightRayTexture(),
    farReef: buildFarReefTexture(),
    farFish: buildFarFishTexture(),
    midReef: buildMidReefTexture(),
    seabed: buildSeabedTexture(),
    nearLeft: buildNearLeftTexture(),
    nearRight: buildNearRightTexture(),
    kelp: buildKelpVariants(),
    anemone: buildAnemoneTexture(),
    bubble: buildBubbleTexture(),
    caustics: buildCausticsTexture(),
  };
  return cachedOcean;
}

// ============================================================================
// SPECIES TEXTURES — All right-facing (+x = head, left = tail), 2x cartoon vector
// ============================================================================

function drawCartoonEye(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.save();
  ctx.fillStyle = '#FFFFFF';
  ctx.strokeStyle = '#141B2D';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#111625';
  ctx.beginPath();
  ctx.arc(x + r * 0.2, y, r * 0.56, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.arc(x + r * 0.35, y - r * 0.28, r * 0.24, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function buildBlueTangTexture(): Texture {
  // 260x156, 4px margin around silhouette. Head at right (+x), bright yellow wedge tail at left.
  const [c, ctx] = makeCanvas(260, 156);

  // Yellow wedge tail fin on the LEFT (x: 6..58)
  const tg = ctx.createLinearGradient(6, 78, 60, 78);
  tg.addColorStop(0, '#FFF163');
  tg.addColorStop(1, '#F6B819');
  ctx.fillStyle = tg;
  ctx.strokeStyle = '#182042';
  ctx.lineWidth = 4.5;
  ctx.beginPath();
  ctx.moveTo(56, 68);
  ctx.lineTo(8, 36);
  ctx.quadraticCurveTo(14, 78, 8, 120);
  ctx.lineTo(56, 88);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Royal blue oval body (x: 48..252)
  const bg = ctx.createLinearGradient(140, 14, 140, 142);
  bg.addColorStop(0, '#5F84FF');
  bg.addColorStop(0.5, '#3E59F2');
  bg.addColorStop(1, '#2634B8');
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.moveTo(50, 78);
  ctx.bezierCurveTo(68, 14, 198, 10, 250, 74);
  ctx.quadraticCurveTo(256, 78, 250, 84);
  ctx.bezierCurveTo(198, 146, 68, 142, 50, 78);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Signature dark navy "palette" swirl marking from eye toward tail
  ctx.fillStyle = '#131A4B';
  ctx.beginPath();
  ctx.moveTo(205, 58);
  ctx.bezierCurveTo(160, 22, 86, 30, 56, 72);
  ctx.bezierCurveTo(50, 80, 62, 96, 92, 92);
  ctx.bezierCurveTo(114, 88, 124, 66, 98, 64);
  ctx.bezierCurveTo(116, 46, 166, 48, 205, 58);
  ctx.closePath();
  ctx.fill();

  // Top glossy highlight
  ctx.fillStyle = 'rgba(185, 220, 255, 0.38)';
  ctx.beginPath();
  ctx.ellipse(152, 34, 52, 11, -0.06, 0, Math.PI * 2);
  ctx.fill();

  // Yellow pectoral fin
  ctx.fillStyle = '#FFD93B';
  ctx.strokeStyle = '#182042';
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.moveTo(175, 92);
  ctx.quadraticCurveTo(142, 82, 140, 106);
  ctx.quadraticCurveTo(156, 116, 175, 92);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  drawCartoonEye(ctx, 214, 62, 11);
  return Texture.from(c);
}

function buildButterflyFishTexture(): Texture {
  // High-bodied golden-orange striped butterflyfish (top-right in reference image), facing right (+x)
  const [c, ctx] = makeCanvas(250, 210);

  // Dark tail fin at left
  ctx.fillStyle = '#3B2212';
  ctx.strokeStyle = '#2A160B';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(46, 94);
  ctx.lineTo(8, 66);
  ctx.quadraticCurveTo(16, 105, 8, 144);
  ctx.lineTo(46, 116);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Flowing ventral streamer fin
  ctx.fillStyle = '#8F4D14';
  ctx.beginPath();
  ctx.moveTo(140, 170);
  ctx.quadraticCurveTo(86, 202, 38, 204);
  ctx.quadraticCurveTo(84, 184, 112, 162);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Body clip path for vertical cream/amber/brown stripes
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(42, 105);
  // Swept dorsal crest
  ctx.bezierCurveTo(50, 22, 145, 6, 175, 16);
  ctx.quadraticCurveTo(192, 46, 218, 86);
  // Pointed snout on the right (+x)
  ctx.lineTo(244, 102);
  ctx.lineTo(244, 109);
  ctx.lineTo(216, 122);
  ctx.bezierCurveTo(180, 178, 72, 184, 42, 105);
  ctx.closePath();

  const bg = ctx.createLinearGradient(120, 10, 120, 190);
  bg.addColorStop(0, '#FFB834');
  bg.addColorStop(0.5, '#F3931C');
  bg.addColorStop(1, '#FFF3D6');
  ctx.fillStyle = bg;
  ctx.fill();

  ctx.clip();
  // Vertical cream and warm brown bands
  const bands: [number, number, string][] = [
    [68, 22, '#FFF7E4'],
    [94, 20, '#B56316'],
    [122, 24, '#FFF7E4'],
    [150, 22, '#B56316'],
    [178, 22, '#FFF7E4'],
    [202, 16, '#8B4510'],
  ];
  for (const [bx, bw, col] of bands) {
    ctx.fillStyle = col;
    ctx.fillRect(bx - bw * 0.5, 0, bw, 210);
  }

  // Glossy dorsal sheen
  ctx.fillStyle = 'rgba(255,255,255,0.28)';
  ctx.beginPath();
  ctx.ellipse(135, 44, 62, 18, 0.1, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Re-stroke body outline cleanly
  ctx.strokeStyle = '#2A160B';
  ctx.lineWidth = 4.5;
  ctx.beginPath();
  ctx.moveTo(42, 105);
  ctx.bezierCurveTo(50, 22, 145, 6, 175, 16);
  ctx.quadraticCurveTo(192, 46, 218, 86);
  ctx.lineTo(244, 102);
  ctx.lineTo(244, 109);
  ctx.lineTo(216, 122);
  ctx.bezierCurveTo(180, 178, 72, 184, 42, 105);
  ctx.closePath();
  ctx.stroke();

  // Dark ocellus eye-spot on upper rear dorsal
  ctx.fillStyle = '#1E120B';
  ctx.strokeStyle = '#FFE799';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(82, 34, 8, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  drawCartoonEye(ctx, 204, 96, 9.5);
  return Texture.from(c);
}

function buildSchoolFishTexture(): Texture {
  // Small golden-orange / coral anthias school fish, facing right (+x)
  const [c, ctx] = makeCanvas(140, 76);

  // Forked tail on left
  ctx.fillStyle = '#FF5E36';
  ctx.strokeStyle = '#3B1810';
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.moveTo(34, 38);
  ctx.lineTo(6, 14);
  ctx.lineTo(16, 38);
  ctx.lineTo(6, 62);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Streamlined body
  const bg = ctx.createLinearGradient(75, 10, 75, 66);
  bg.addColorStop(0, '#FF6B3D');
  bg.addColorStop(0.55, '#FFAE2B');
  bg.addColorStop(1, '#FFF1B8');
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.moveTo(28, 38);
  ctx.bezierCurveTo(46, 10, 106, 10, 134, 36);
  ctx.quadraticCurveTo(137, 38, 134, 41);
  ctx.bezierCurveTo(106, 66, 46, 66, 28, 38);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Bright lateral stripe
  ctx.fillStyle = 'rgba(255, 248, 210, 0.65)';
  ctx.beginPath();
  ctx.ellipse(82, 42, 36, 7, 0, 0, Math.PI * 2);
  ctx.fill();

  drawCartoonEye(ctx, 114, 32, 6.5);
  return Texture.from(c);
}

function buildClownfishTexture(): Texture {
  // Bright orange anemonefish with 3 black-rimmed white saddle bars, facing right (+x)
  const [c, ctx] = makeCanvas(180, 108);

  // Rounded orange paddle tail at left with black tip
  ctx.fillStyle = '#FF6A1A';
  ctx.strokeStyle = '#1A120C';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(38, 44);
  ctx.bezierCurveTo(4, 20, 4, 88, 38, 64);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Dorsal & ventral fins with bold black rims
  ctx.fillStyle = '#FF6A1A';
  ctx.beginPath();
  ctx.moveTo(64, 24);
  ctx.quadraticCurveTo(84, 4, 106, 20);
  ctx.quadraticCurveTo(124, 6, 144, 24);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Body clip for white stripes
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(32, 54);
  ctx.bezierCurveTo(50, 16, 138, 14, 174, 52);
  ctx.quadraticCurveTo(177, 55, 174, 58);
  ctx.bezierCurveTo(138, 94, 50, 92, 32, 54);
  ctx.closePath();

  const bg = ctx.createLinearGradient(90, 14, 90, 94);
  bg.addColorStop(0, '#FF8324');
  bg.addColorStop(0.55, '#FF5C12');
  bg.addColorStop(1, '#D93B06');
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.clip();

  // 3 white bars bordered in black
  const drawStripe = (sx: number, w: number, bulge: number) => {
    ctx.fillStyle = '#FFFFFF';
    ctx.strokeStyle = '#1A120C';
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.moveTo(sx - w * 0.5, 4);
    ctx.quadraticCurveTo(sx - w * 0.5 - bulge, 54, sx - w * 0.5, 104);
    ctx.lineTo(sx + w * 0.5, 104);
    ctx.quadraticCurveTo(sx + w * 0.5 + bulge, 54, sx + w * 0.5, 4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  };
  drawStripe(45, 14, 4);
  drawStripe(96, 18, 8);
  drawStripe(142, 16, 5);
  ctx.restore();

  // Outer body stroke
  ctx.strokeStyle = '#1A120C';
  ctx.lineWidth = 4.2;
  ctx.beginPath();
  ctx.moveTo(32, 54);
  ctx.bezierCurveTo(50, 16, 138, 14, 174, 52);
  ctx.quadraticCurveTo(177, 55, 174, 58);
  ctx.bezierCurveTo(138, 94, 50, 92, 32, 54);
  ctx.closePath();
  ctx.stroke();

  // Pectoral fin
  ctx.fillStyle = '#FF7620';
  ctx.beginPath();
  ctx.ellipse(122, 62, 15, 11, 0.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  drawCartoonEye(ctx, 156, 46, 7.5);
  return Texture.from(c);
}

function buildCrabTexture(): Texture {
  // Symmetrical front-facing orange crab matching the center of the reference image
  const [c, ctx] = makeCanvas(220, 160);
  const cx = 110;
  const cy = 96;

  ctx.strokeStyle = '#5B1A06';
  ctx.lineWidth = 4;

  // 3 pairs of jointed walking legs on left and right
  for (const side of [-1, 1]) {
    for (let leg = 0; leg < 3; leg++) {
      const bx = cx + side * (36 + leg * 8);
      const by = cy + 12 + leg * 5;
      const kx = cx + side * (66 + leg * 11);
      const ky = cy + 2 + leg * 11;
      const fx = cx + side * (58 + leg * 14);
      const fy = 148 - leg * 3;

      ctx.strokeStyle = '#5B1A06';
      ctx.lineWidth = 9;
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.quadraticCurveTo(kx, ky, fx, fy);
      ctx.stroke();

      ctx.strokeStyle = '#F25A18';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.quadraticCurveTo(kx, ky, fx, fy);
      ctx.stroke();
    }

    // Raised pincer arms & big claws (like the cheering crab in reference)
    ctx.save();
    const ax = cx + side * 44;
    const ay = cy - 10;
    const cxClaw = cx + side * 76;
    const cyClaw = 42;

    ctx.strokeStyle = '#5B1A06';
    ctx.lineWidth = 12;
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.quadraticCurveTo(cx + side * 72, cy - 28, cxClaw, cyClaw);
    ctx.stroke();
    ctx.strokeStyle = '#F4621A';
    ctx.lineWidth = 7;
    ctx.stroke();

    // Pincer head
    const cg = ctx.createRadialGradient(cxClaw - side * 6, cyClaw - 8, 3, cxClaw, cyClaw, 28);
    cg.addColorStop(0, '#FFB54A');
    cg.addColorStop(0.6, '#F25816');
    cg.addColorStop(1, '#A92A06');
    ctx.fillStyle = cg;
    ctx.strokeStyle = '#5B1A06';
    ctx.lineWidth = 3.8;
    ctx.beginPath();
    ctx.moveTo(cxClaw - side * 12, cyClaw + 14);
    ctx.bezierCurveTo(
      cxClaw - side * 26,
      cyClaw - 18,
      cxClaw + side * 4,
      cyClaw - 34,
      cxClaw + side * 16,
      cyClaw - 24,
    );
    ctx.lineTo(cxClaw + side * 4, cyClaw - 6);
    ctx.lineTo(cxClaw + side * 20, cyClaw - 12);
    ctx.bezierCurveTo(
      cxClaw + side * 24,
      cyClaw + 8,
      cxClaw + side * 6,
      cyClaw + 22,
      cxClaw - side * 12,
      cyClaw + 14,
    );
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // Round orange-red carapace shell
  const sg = ctx.createRadialGradient(cx - 12, cy - 16, 6, cx, cy, 56);
  sg.addColorStop(0, '#FFB649');
  sg.addColorStop(0.55, '#F45D18');
  sg.addColorStop(1, '#B32E08');
  ctx.fillStyle = sg;
  ctx.strokeStyle = '#5B1A06';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.ellipse(cx, cy, 48, 32, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Cute eye stalks & big cartoon eyes
  for (const side of [-1, 1]) {
    const ex = cx + side * 16;
    const ey = cy - 30;
    ctx.strokeStyle = '#5B1A06';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(ex, cy - 18);
    ctx.lineTo(ex, ey);
    ctx.stroke();
    drawCartoonEye(ctx, ex, ey - 4, 8.5);
  }

  // Friendly smile
  ctx.strokeStyle = '#5B1A06';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(cx, cy - 2, 14, 0.2, Math.PI - 0.2);
  ctx.stroke();

  return Texture.from(c);
}

function buildSeaTurtleTexture(): Texture {
  // Side-profile green sea turtle swimming right (+x), head at right, flippers below/ahead
  const [c, ctx] = makeCanvas(320, 190);

  // Rear left flipper & tiny tail at left
  ctx.fillStyle = '#4B9B47';
  ctx.strokeStyle = '#1B3E1B';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(58, 108);
  ctx.quadraticCurveTo(16, 114, 8, 134);
  ctx.quadraticCurveTo(32, 142, 68, 122);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Head extending to the right (+x)
  const hg = ctx.createLinearGradient(230, 62, 310, 116);
  hg.addColorStop(0, '#7ED968');
  hg.addColorStop(1, '#47963E');
  ctx.fillStyle = hg;
  ctx.beginPath();
  ctx.moveTo(224, 84);
  ctx.bezierCurveTo(254, 62, 306, 66, 312, 92);
  ctx.bezierCurveTo(314, 112, 276, 122, 224, 110);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Cream plastron (underbelly)
  ctx.fillStyle = '#F3E59A';
  ctx.beginPath();
  ctx.moveTo(56, 102);
  ctx.quadraticCurveTo(142, 140, 232, 104);
  ctx.lineTo(226, 94);
  ctx.lineTo(60, 94);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Domed patterned carapace shell
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(46, 102);
  ctx.bezierCurveTo(62, 22, 208, 18, 236, 98);
  ctx.quadraticCurveTo(142, 114, 46, 102);
  ctx.closePath();

  const cg = ctx.createLinearGradient(140, 24, 140, 110);
  cg.addColorStop(0, '#B78137');
  cg.addColorStop(0.55, '#8E5A1E');
  cg.addColorStop(1, '#5D370D');
  ctx.fillStyle = cg;
  ctx.fill();
  ctx.clip();

  // Scute tiles on shell
  ctx.fillStyle = '#D7A04E';
  ctx.strokeStyle = '#4B2A08';
  ctx.lineWidth = 3.5;
  const scutes: [number, number, number, number][] = [
    [94, 58, 24, 18],
    [144, 52, 28, 20],
    [194, 62, 24, 18],
    [74, 92, 22, 14],
    [120, 90, 26, 14],
    [168, 90, 26, 14],
    [212, 92, 20, 14],
  ];
  for (const [sx, sy, rx, ry] of scutes) {
    ctx.beginPath();
    ctx.ellipse(sx, sy, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();

  // Shell outline
  ctx.strokeStyle = '#1B3E1B';
  ctx.lineWidth = 4.5;
  ctx.beginPath();
  ctx.moveTo(46, 102);
  ctx.bezierCurveTo(62, 22, 208, 18, 236, 98);
  ctx.quadraticCurveTo(142, 114, 46, 102);
  ctx.closePath();
  ctx.stroke();

  // Large sweeping foreground wing-flipper
  const fg = ctx.createLinearGradient(160, 100, 235, 178);
  fg.addColorStop(0, '#7ED968');
  fg.addColorStop(1, '#3D8738');
  ctx.fillStyle = fg;
  ctx.beginPath();
  ctx.moveTo(192, 102);
  ctx.bezierCurveTo(228, 112, 244, 162, 214, 182);
  ctx.bezierCurveTo(184, 174, 162, 134, 168, 104);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  drawCartoonEye(ctx, 284, 84, 9);
  return Texture.from(c);
}

export function createSpeciesTextures(): Record<string, Texture> {
  if (cachedSpecies) return cachedSpecies;
  cachedSpecies = {
    'blue-tang': buildBlueTangTexture(),
    'butterfly-fish': buildButterflyFishTexture(),
    'school-fish': buildSchoolFishTexture(),
    crab: buildCrabTexture(),
    'sea-turtle': buildSeaTurtleTexture(),
    clownfish: buildClownfishTexture(),
  };
  return cachedSpecies;
}
