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
  const [c, ctx] = makeCanvas(320, SCENE_H);
  // Soft horizontally-feathered sunbeam shaft (zero hard edges!)
  const [beam, bctx] = makeCanvas(320, SCENE_H);
  const vg = bctx.createLinearGradient(160, 0, 160, SCENE_H * 0.94);
  vg.addColorStop(0, 'rgba(224, 253, 255, 0.92)');
  vg.addColorStop(0.38, 'rgba(182, 245, 255, 0.48)');
  vg.addColorStop(0.76, 'rgba(130, 224, 255, 0.14)');
  vg.addColorStop(1, 'rgba(110, 210, 255, 0)');
  bctx.fillStyle = vg;
  bctx.beginPath();
  bctx.moveTo(118, 0);
  bctx.lineTo(202, 0);
  bctx.lineTo(304, SCENE_H);
  bctx.lineTo(16, SCENE_H);
  bctx.closePath();
  bctx.fill();

  // Horizontal edge feather mask
  bctx.globalCompositeOperation = 'destination-in';
  const hg = bctx.createLinearGradient(0, 0, 320, 0);
  hg.addColorStop(0, 'rgba(255,255,255,0)');
  hg.addColorStop(0.28, 'rgba(255,255,255,0.85)');
  hg.addColorStop(0.5, 'rgba(255,255,255,1)');
  hg.addColorStop(0.72, 'rgba(255,255,255,0.85)');
  hg.addColorStop(1, 'rgba(255,255,255,0)');
  bctx.fillStyle = hg;
  bctx.fillRect(0, 0, 320, SCENE_H);

  ctx.drawImage(beam, 0, 0);
  return Texture.from(c);
}

function traceSmoothRidge(ctx: CanvasRenderingContext2D, pts: [number, number][], closeBottomY?: number): void {
  if (pts.length < 2) return;
  ctx.beginPath();
  if (closeBottomY !== undefined) {
    ctx.moveTo(pts[0][0], closeBottomY);
    ctx.lineTo(pts[0][0], pts[0][1]);
  } else {
    ctx.moveTo(pts[0][0], pts[0][1]);
  }
  for (let i = 1; i < pts.length - 1; i++) {
    const mx = (pts[i][0] + pts[i + 1][0]) * 0.5;
    const my = (pts[i][1] + pts[i + 1][1]) * 0.5;
    ctx.quadraticCurveTo(pts[i][0], pts[i][1], mx, my);
  }
  const last = pts[pts.length - 1];
  ctx.lineTo(last[0], last[1]);
  if (closeBottomY !== undefined) {
    ctx.lineTo(last[0], closeBottomY);
    ctx.closePath();
  }
}

function buildFarReefTexture(): Texture {
  const [c, ctx] = makeCanvas(SCENE_W, SCENE_H);
  const rng = createRng(104729);

  // Far wavy reef silhouette (organic rounded hills matching reference image)
  const ridgeA: [number, number][] = [
    [0, 560],
    [220, 480],
    [460, 540],
    [680, 440],
    [910, 520],
    [1120, 650],
    [1380, 640],
    [1600, 505],
    [1860, 445],
    [2120, 525],
    [2400, 470],
  ];
  const gA = ctx.createLinearGradient(0, 430, 0, 920);
  gA.addColorStop(0, 'rgba(30, 146, 214, 0.72)');
  gA.addColorStop(1, 'rgba(18, 114, 184, 0.88)');
  ctx.fillStyle = gA;
  traceSmoothRidge(ctx, ridgeA, 920);
  ctx.fill();

  // Bright aqua sunlit rim along distant smooth reef crest
  ctx.strokeStyle = 'rgba(130, 224, 255, 0.42)';
  ctx.lineWidth = 6;
  traceSmoothRidge(ctx, ridgeA);
  ctx.stroke();

  // Delicate far silhouette coral fans
  const drawSilhouetteBush = (bx: number, by: number, rad: number, color: string) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = 6;
    for (let k = -4; k <= 4; k++) {
      const ang = -Math.PI * 0.5 + k * 0.19;
      drawBranchCoral(ctx, bx + k * 14, by, rad, ang, 7, 3, color, color, rng);
    }
  };
  drawSilhouetteBush(260, 655, 84, 'rgba(17, 118, 188, 0.75)');
  drawSilhouetteBush(560, 705, 74, 'rgba(14, 102, 168, 0.78)');
  drawSilhouetteBush(1880, 670, 88, 'rgba(17, 118, 188, 0.75)');
  drawSilhouetteBush(2160, 640, 94, 'rgba(14, 102, 168, 0.78)');

  // Closer soft blue-teal wavy reef shelf
  const ridgeB: [number, number][] = [
    [0, 665],
    [320, 605],
    [680, 685],
    [1020, 665],
    [1380, 690],
    [1740, 645],
    [2060, 605],
    [2400, 650],
  ];
  const gB = ctx.createLinearGradient(0, 600, 0, 940);
  gB.addColorStop(0, 'rgba(18, 116, 186, 0.82)');
  gB.addColorStop(1, 'rgba(12, 92, 156, 0.94)');
  ctx.fillStyle = gB;
  traceSmoothRidge(ctx, ridgeB, 940);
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
// SPECIES TEXTURES — Kawaii chibi rounded style (right-facing +x = head, left = tail)
// ============================================================================

const KAWAII_STROKE = '#2C2238';

function drawKawaiiEye(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.save();
  ctx.fillStyle = '#261D33';
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();

  // Primary bright sparkle catchlight
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.arc(x - r * 0.28, y - r * 0.28, r * 0.36, 0, Math.PI * 2);
  ctx.fill();

  // Tiny secondary glint
  ctx.beginPath();
  ctx.arc(x + r * 0.3, y + r * 0.28, r * 0.16, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawKawaiiBlush(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  rx: number,
  ry: number,
): void {
  ctx.save();
  ctx.fillStyle = 'rgba(255, 132, 168, 0.72)';
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawKawaiiSmile(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  lineWidth = 3.2,
): void {
  ctx.save();
  ctx.strokeStyle = KAWAII_STROKE;
  ctx.lineWidth = lineWidth;
  ctx.beginPath();
  ctx.arc(x, y, r, 0.18 * Math.PI, 0.82 * Math.PI);
  ctx.stroke();
  ctx.restore();
}

function drawShellStar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rOuter: number,
  color = '#FFE97F',
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = color;
  ctx.beginPath();
  const rInner = rOuter * 0.45;
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? rOuter : rInner;
    const a = (i * Math.PI) / 5 - Math.PI * 0.5;
    const px = Math.cos(a) * r;
    const py = Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function buildBlueTangTexture(): Texture {
  // Chubby kawaii pastel royal-blue tang, head right (+x), soft rounded yellow tail left
  const [c, ctx] = makeCanvas(260, 176);

  // Soft rounded butter-yellow heart-like tail on left
  const tg = ctx.createLinearGradient(8, 88, 66, 88);
  tg.addColorStop(0, '#FFF380');
  tg.addColorStop(1, '#FFD038');
  ctx.fillStyle = tg;
  ctx.strokeStyle = KAWAII_STROKE;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(64, 76);
  ctx.bezierCurveTo(32, 34, 8, 42, 14, 74);
  ctx.quadraticCurveTo(24, 88, 14, 102);
  ctx.bezierCurveTo(8, 134, 32, 142, 64, 100);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Cute stubby rounded top fin
  ctx.fillStyle = '#6C92FF';
  ctx.beginPath();
  ctx.ellipse(134, 34, 42, 18, -0.08, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Plump mochi-oval blue body
  ctx.save();
  const bodyPath = () => {
    ctx.beginPath();
    ctx.ellipse(154, 92, 94, 66, 0, 0, Math.PI * 2);
  };
  bodyPath();
  const bg = ctx.createLinearGradient(154, 24, 154, 160);
  bg.addColorStop(0, '#7AA5FF');
  bg.addColorStop(0.55, '#5278F8');
  bg.addColorStop(1, '#3B56D9');
  ctx.fillStyle = bg;
  ctx.fill();

  ctx.clip();
  // Soft rounded navy swirl accent
  ctx.fillStyle = '#253178';
  ctx.beginPath();
  ctx.moveTo(192, 66);
  ctx.bezierCurveTo(154, 32, 88, 42, 64, 84);
  ctx.bezierCurveTo(56, 98, 74, 114, 104, 104);
  ctx.bezierCurveTo(126, 96, 130, 74, 106, 74);
  ctx.bezierCurveTo(124, 58, 160, 58, 192, 66);
  ctx.closePath();
  ctx.fill();

  // Cream-sky soft belly tint
  ctx.fillStyle = 'rgba(204, 232, 255, 0.34)';
  ctx.beginPath();
  ctx.ellipse(164, 148, 72, 24, 0, 0, Math.PI * 2);
  ctx.fill();

  // Glossy candy forehead highlight
  ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
  ctx.beginPath();
  ctx.ellipse(168, 46, 38, 11, -0.1, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.strokeStyle = KAWAII_STROKE;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.ellipse(154, 92, 94, 66, 0, 0, Math.PI * 2);
  ctx.stroke();

  // Chubby butter-yellow side flipper
  ctx.fillStyle = '#FFE055';
  ctx.lineWidth = 4.2;
  ctx.beginPath();
  ctx.ellipse(154, 112, 22, 13, 0.35, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Kawaii face (big sparkly eye + rosy blush + tiny happy smile)
  drawKawaiiEye(ctx, 206, 82, 11.5);
  drawKawaiiBlush(ctx, 214, 102, 11, 6.5);
  drawKawaiiSmile(ctx, 230, 96, 8, 3.4);

  return Texture.from(c);
}

function buildButterflyFishTexture(): Texture {
  // Chubby kawaii dumpling butterflyfish in creamy butter & warm honey stripes
  const [c, ctx] = makeCanvas(244, 206);

  // Cute rounded honey tail on left
  ctx.fillStyle = '#FFB74D';
  ctx.strokeStyle = KAWAII_STROKE;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(60, 92);
  ctx.bezierCurveTo(26, 62, 8, 74, 16, 104);
  ctx.bezierCurveTo(8, 134, 26, 146, 60, 116);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Soft rounded top & bottom pastel fins
  ctx.fillStyle = '#FFD166';
  ctx.beginPath();
  ctx.ellipse(124, 34, 48, 22, -0.18, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(122, 174, 42, 18, 0.16, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Chubby rounded oval body with soft peach snout bump
  ctx.save();
  const traceBody = () => {
    ctx.beginPath();
    ctx.ellipse(144, 104, 88, 74, 0, 0, Math.PI * 2);
  };
  traceBody();
  const bg = ctx.createLinearGradient(144, 28, 144, 180);
  bg.addColorStop(0, '#FFE48F');
  bg.addColorStop(0.55, '#FFBA52');
  bg.addColorStop(1, '#FFF4D4');
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.clip();

  // Soft vertical cream & caramel-honey pastel stripes
  const bands: [number, number, string][] = [
    [82, 24, '#FFF9E8'],
    [112, 22, '#E58A38'],
    [144, 26, '#FFF9E8'],
    [176, 22, '#E58A38'],
  ];
  for (const [bx, bw, col] of bands) {
    ctx.fillStyle = col;
    ctx.fillRect(bx - bw * 0.5, 10, bw, 190);
  }

  // Glossy candy top highlight
  ctx.fillStyle = 'rgba(255, 255, 255, 0.48)';
  ctx.beginPath();
  ctx.ellipse(152, 50, 44, 13, 0.04, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.strokeStyle = KAWAII_STROKE;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.ellipse(144, 104, 88, 74, 0, 0, Math.PI * 2);
  ctx.stroke();

  // Cute stubby side fin
  ctx.fillStyle = '#FFE082';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.ellipse(146, 124, 18, 12, 0.25, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Kawaii face
  drawKawaiiEye(ctx, 194, 94, 11);
  drawKawaiiBlush(ctx, 202, 114, 11, 6.5);
  drawKawaiiSmile(ctx, 217, 108, 7.5, 3.4);

  return Texture.from(c);
}

function buildSchoolFishTexture(): Texture {
  // Adorable chubby mini mochi fish in pastel coral-peach & sunny butter
  const [c, ctx] = makeCanvas(144, 96);

  // Cute rounded heart-shaped tail on left
  ctx.fillStyle = '#FF9478';
  ctx.strokeStyle = KAWAII_STROKE;
  ctx.lineWidth = 4.2;
  ctx.beginPath();
  ctx.moveTo(42, 48);
  ctx.bezierCurveTo(18, 20, 4, 28, 12, 48);
  ctx.bezierCurveTo(4, 68, 18, 76, 42, 48);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Tiny rounded dorsal fin
  ctx.fillStyle = '#FF9478';
  ctx.beginPath();
  ctx.ellipse(82, 18, 18, 9, -0.1, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Plump oval body
  const bg = ctx.createLinearGradient(86, 16, 86, 82);
  bg.addColorStop(0, '#FF9E7A');
  bg.addColorStop(0.55, '#FFC766');
  bg.addColorStop(1, '#FFF3C4');
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.ellipse(88, 48, 48, 33, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Glossy shine
  ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
  ctx.beginPath();
  ctx.ellipse(90, 29, 20, 6.5, 0, 0, Math.PI * 2);
  ctx.fill();

  // Kawaii eye + tiny rosy cheek + smile
  drawKawaiiEye(ctx, 112, 44, 7);
  drawKawaiiBlush(ctx, 116, 56, 6.5, 4);
  drawKawaiiSmile(ctx, 125, 53, 4.5, 2.6);

  return Texture.from(c);
}

function buildClownfishTexture(): Texture {
  // Chubby kawaii tangerine clownfish with 3 soft cream stripes & rosy cheeks
  const [c, ctx] = makeCanvas(196, 134);

  // Cute round paddle tail
  ctx.fillStyle = '#FF8A4C';
  ctx.strokeStyle = KAWAII_STROKE;
  ctx.lineWidth = 4.6;
  ctx.beginPath();
  ctx.ellipse(30, 68, 22, 26, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Rounded bubbly dorsal fins
  ctx.fillStyle = '#FF8A4C';
  ctx.beginPath();
  ctx.ellipse(92, 22, 22, 14, -0.1, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(128, 24, 18, 12, 0.12, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Plump oval body clipped for cream bands
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(116, 70, 72, 48, 0, 0, Math.PI * 2);
  const bg = ctx.createLinearGradient(116, 20, 116, 120);
  bg.addColorStop(0, '#FFA05C');
  bg.addColorStop(0.55, '#FF7B3A');
  bg.addColorStop(1, '#F25C22');
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.clip();

  const drawStripe = (sx: number, w: number, bulge: number) => {
    ctx.fillStyle = '#FFFDF7';
    ctx.strokeStyle = KAWAII_STROKE;
    ctx.lineWidth = 4.2;
    ctx.beginPath();
    ctx.moveTo(sx - w * 0.5, 10);
    ctx.quadraticCurveTo(sx - w * 0.5 - bulge, 70, sx - w * 0.5, 130);
    ctx.lineTo(sx + w * 0.5, 130);
    ctx.quadraticCurveTo(sx + w * 0.5 + bulge, 70, sx + w * 0.5, 10);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  };
  drawStripe(60, 14, 4);
  drawStripe(108, 19, 7);
  drawStripe(150, 15, 4);

  // Glossy shine
  ctx.fillStyle = 'rgba(255, 255, 255, 0.42)';
  ctx.beginPath();
  ctx.ellipse(122, 37, 32, 9, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Body outline
  ctx.strokeStyle = KAWAII_STROKE;
  ctx.lineWidth = 4.8;
  ctx.beginPath();
  ctx.ellipse(116, 70, 72, 48, 0, 0, Math.PI * 2);
  ctx.stroke();

  // Cute stubby side flipper
  ctx.fillStyle = '#FF9452';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.ellipse(118, 84, 16, 11, 0.25, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Kawaii face
  drawKawaiiEye(ctx, 158, 62, 8.5);
  drawKawaiiBlush(ctx, 164, 78, 8.5, 5);
  drawKawaiiSmile(ctx, 175, 74, 6, 3);

  return Texture.from(c);
}

function buildCrabTexture(): Texture {
  // Adorable kawaii chibi coral-pink crab matching the uploaded reference sticker sheets
  const [c, ctx] = makeCanvas(224, 176);
  const cx = 112;
  const cy = 108;

  // 3 pairs of short stubby cute curved legs
  for (const side of [-1, 1]) {
    for (let leg = 0; leg < 3; leg++) {
      const bx = cx + side * (38 + leg * 7);
      const by = cy + 12 + leg * 6;
      const kx = cx + side * (68 + leg * 9);
      const ky = cy + 8 + leg * 11;
      const fx = cx + side * (62 + leg * 12);
      const fy = 158 - leg * 4;

      ctx.strokeStyle = KAWAII_STROKE;
      ctx.lineWidth = 12;
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.quadraticCurveTo(kx, ky, fx, fy);
      ctx.stroke();

      ctx.strokeStyle = '#FF7461';
      ctx.lineWidth = 5.5;
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.quadraticCurveTo(kx, ky, fx, fy);
      ctx.stroke();
    }

    // Cute chubby raised arms & rounded mitten claws
    ctx.save();
    const ax = cx + side * 44;
    const ay = cy - 10;
    const cxClaw = cx + side * 72;
    const cyClaw = 48;

    ctx.strokeStyle = KAWAII_STROKE;
    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.quadraticCurveTo(cx + side * 68, cy - 28, cxClaw, cyClaw + 12);
    ctx.stroke();
    ctx.strokeStyle = '#FF7B66';
    ctx.lineWidth = 7;
    ctx.stroke();

    // Chubby rounded heart-mitten claw
    const cg = ctx.createRadialGradient(cxClaw - side * 6, cyClaw - 6, 4, cxClaw, cyClaw, 28);
    cg.addColorStop(0, '#FFA996');
    cg.addColorStop(0.55, '#FF6F5C');
    cg.addColorStop(1, '#E04D3E');
    ctx.fillStyle = cg;
    ctx.strokeStyle = KAWAII_STROKE;
    ctx.lineWidth = 4.6;
    ctx.beginPath();
    ctx.arc(cxClaw, cyClaw, 24, 0.25 * Math.PI, 1.85 * Math.PI);
    ctx.lineTo(cxClaw + side * 2, cyClaw - 2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = 'rgba(255, 255, 255, 0.42)';
    ctx.beginPath();
    ctx.ellipse(cxClaw - side * 6, cyClaw - 9, 8, 5, -0.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Plump rounded mochi crab body
  ctx.save();
  const sg = ctx.createRadialGradient(cx - 12, cy - 18, 8, cx, cy, 62);
  sg.addColorStop(0, '#FFA38E');
  sg.addColorStop(0.55, '#FF725E');
  sg.addColorStop(1, '#E34B3B');
  ctx.fillStyle = sg;
  ctx.strokeStyle = KAWAII_STROKE;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.ellipse(cx, cy, 56, 40, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.clip();
  // Soft cream-peach tummy oval
  ctx.fillStyle = 'rgba(255, 232, 214, 0.55)';
  ctx.beginPath();
  ctx.ellipse(cx, cy + 24, 38, 18, 0, 0, Math.PI * 2);
  ctx.fill();

  // Glossy head highlight
  ctx.fillStyle = 'rgba(255, 255, 255, 0.4)';
  ctx.beginPath();
  ctx.ellipse(cx - 14, cy - 22, 22, 8, -0.15, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.strokeStyle = KAWAII_STROKE;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.ellipse(cx, cy, 56, 40, 0, 0, Math.PI * 2);
  ctx.stroke();

  // Wide-set adorable kawaii eyes + pink blush cheeks + sweet tiny smile
  drawKawaiiEye(ctx, cx - 20, cy - 6, 8.5);
  drawKawaiiEye(ctx, cx + 20, cy - 6, 8.5);
  drawKawaiiBlush(ctx, cx - 32, cy + 6, 9, 5.5);
  drawKawaiiBlush(ctx, cx + 32, cy + 6, 9, 5.5);
  drawKawaiiSmile(ctx, cx, cy - 1, 9, 3.5);

  return Texture.from(c);
}

function buildSeaTurtleTexture(): Texture {
  // Adorable pastel mint-green chibi sea turtle with turquoise star-patterned shell (from reference!)
  const [c, ctx] = makeCanvas(310, 206);

  // Cute stubby rear mint flipper & tiny tail on left
  ctx.fillStyle = '#8FE3B6';
  ctx.strokeStyle = KAWAII_STROKE;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.ellipse(42, 128, 28, 15, -0.25, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Plump rounded mint head on right (+x)
  const hg = ctx.createRadialGradient(258, 78, 8, 256, 92, 44);
  hg.addColorStop(0, '#C2F7D8');
  hg.addColorStop(0.6, '#8FE3B6');
  hg.addColorStop(1, '#68C496');
  ctx.fillStyle = hg;
  ctx.beginPath();
  ctx.ellipse(254, 92, 42, 36, 0.08, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Soft pastel cream underbelly
  ctx.fillStyle = '#FFF2BA';
  ctx.beginPath();
  ctx.ellipse(144, 126, 84, 24, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Domed turquoise-teal shell with golden pastel stars
  ctx.save();
  const shellPath = () => {
    ctx.beginPath();
    ctx.moveTo(52, 118);
    ctx.bezierCurveTo(64, 28, 214, 24, 232, 112);
    ctx.quadraticCurveTo(142, 132, 52, 118);
    ctx.closePath();
  };
  shellPath();
  const cg = ctx.createLinearGradient(142, 26, 142, 126);
  cg.addColorStop(0, '#6AD8D6');
  cg.addColorStop(0.55, '#46B5C2');
  cg.addColorStop(1, '#308FA3');
  ctx.fillStyle = cg;
  ctx.fill();
  ctx.clip();

  // Cute pastel golden stars on the shell (just like the reference sticker!)
  drawShellStar(ctx, 102, 78, 15, '#FFE885');
  drawShellStar(ctx, 150, 62, 18, '#FFF09E');
  drawShellStar(ctx, 194, 84, 14, '#FFE885');
  drawShellStar(ctx, 136, 102, 12, '#FFF2AD');
  drawShellStar(ctx, 178, 110, 11, '#FFE885');

  // Glossy shell highlight
  ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
  ctx.beginPath();
  ctx.ellipse(134, 48, 46, 12, -0.08, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Shell rim & outline
  ctx.strokeStyle = KAWAII_STROKE;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(52, 118);
  ctx.bezierCurveTo(64, 28, 214, 24, 232, 112);
  ctx.quadraticCurveTo(142, 132, 52, 118);
  ctx.closePath();
  ctx.stroke();

  // Chubby rounded foreground mint wing-flipper
  const fg = ctx.createLinearGradient(164, 114, 214, 190);
  fg.addColorStop(0, '#B2F2CE');
  fg.addColorStop(1, '#6AC899');
  ctx.fillStyle = fg;
  ctx.beginPath();
  ctx.ellipse(184, 150, 24, 44, 0.35, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Kawaii turtle face
  drawKawaiiEye(ctx, 266, 84, 9.5);
  drawKawaiiBlush(ctx, 272, 102, 9.5, 5.5);
  drawKawaiiSmile(ctx, 284, 97, 7, 3.4);

  return Texture.from(c);
}

function buildJellyfishTexture(): Texture {
  const [c, ctx] = makeCanvas(190, 224);
  const cx = 95;
  ctx.lineWidth = 4.5;
  ctx.strokeStyle = KAWAII_STROKE;

  // Wavy translucent pastel tentacles below dome
  const tentacleX = [56, 76, 95, 114, 134];
  const tentacleColors = ['#E9D5FF', '#FBCFE8', '#DDD6FE', '#FBCFE8', '#E9D5FF'];
  for (let i = 0; i < tentacleX.length; i++) {
    const tx = tentacleX[i];
    const len = i === 2 ? 86 : i % 2 === 1 ? 76 : 66;
    ctx.strokeStyle = KAWAII_STROKE;
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(tx, 112);
    ctx.bezierCurveTo(tx - 12, 112 + len * 0.35, tx + 14, 112 + len * 0.7, tx - 4, 112 + len);
    ctx.stroke();

    ctx.strokeStyle = tentacleColors[i];
    ctx.lineWidth = 5.5;
    ctx.beginPath();
    ctx.moveTo(tx, 112);
    ctx.bezierCurveTo(tx - 12, 112 + len * 0.35, tx + 14, 112 + len * 0.7, tx - 4, 112 + len);
    ctx.stroke();
  }

  // Scalloped frilly skirt under dome
  ctx.strokeStyle = KAWAII_STROKE;
  ctx.lineWidth = 4.5;
  ctx.fillStyle = '#F5D0FE';
  for (let i = 0; i < 4; i++) {
    ctx.beginPath();
    ctx.arc(48 + i * 31, 112, 18, 0, Math.PI, false);
    ctx.fill();
    ctx.stroke();
  }

  // Soft pastel lavender-pink translucent dome
  const g = ctx.createRadialGradient(cx - 18, 52, 12, cx, 78, 82);
  g.addColorStop(0, '#FDF4FF');
  g.addColorStop(0.55, '#E9D5FF');
  g.addColorStop(1, '#C084FC');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(28, 112);
  ctx.bezierCurveTo(24, 22, 166, 22, 162, 112);
  ctx.quadraticCurveTo(cx, 122, 28, 112);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Cute dome spots & shine
  ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
  ctx.beginPath();
  ctx.ellipse(66, 46, 18, 9, -0.35, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
  ctx.beginPath();
  ctx.arc(130, 54, 7, 0, Math.PI * 2);
  ctx.arc(140, 72, 4.5, 0, Math.PI * 2);
  ctx.fill();

  drawKawaiiEye(ctx, cx - 22, 82, 9.5);
  drawKawaiiEye(ctx, cx + 22, 82, 9.5);
  drawKawaiiBlush(ctx, cx - 36, 96, 9, 5.5);
  drawKawaiiBlush(ctx, cx + 36, 96, 9, 5.5);
  drawKawaiiSmile(ctx, cx, 91, 8, 3.4);

  return Texture.from(c);
}

function buildPufferfishTexture(): Texture {
  const [c, ctx] = makeCanvas(220, 190);
  ctx.lineWidth = 4.8;
  ctx.strokeStyle = KAWAII_STROKE;

  // Tiny rounded tail fin on left
  ctx.fillStyle = '#FDBA74';
  ctx.beginPath();
  ctx.ellipse(30, 96, 22, 20, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Tiny top fin
  ctx.beginPath();
  ctx.ellipse(104, 26, 14, 16, 0.25, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Cute short spines around silhouette
  const spineCount = 12;
  ctx.fillStyle = '#FEF08A';
  for (let i = 0; i < spineCount; i++) {
    const a = (i / spineCount) * Math.PI * 2;
    if (Math.abs(Math.cos(a) - 1) < 0.25) continue; // keep face clear
    const sx = 114 + Math.cos(a) * 74;
    const sy = 96 + Math.sin(a) * 64;
    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(a);
    ctx.beginPath();
    ctx.moveTo(0, -6);
    ctx.lineTo(13, 0);
    ctx.lineTo(0, 6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // Chubby round body (+x head)
  ctx.save();
  const bodyPath = () => {
    ctx.beginPath();
    ctx.ellipse(116, 96, 74, 64, 0, 0, Math.PI * 2);
  };
  bodyPath();
  const g = ctx.createRadialGradient(132, 66, 12, 116, 96, 76);
  g.addColorStop(0, '#FEF9C3');
  g.addColorStop(0.55, '#FDE047');
  g.addColorStop(1, '#F59E0B');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.clip();

  // Cream belly
  ctx.fillStyle = '#FFFBEB';
  ctx.beginPath();
  ctx.ellipse(120, 138, 66, 36, 0, 0, Math.PI * 2);
  ctx.fill();

  // Pastel spots on back
  ctx.fillStyle = 'rgba(217, 119, 6, 0.28)';
  ctx.beginPath();
  ctx.arc(82, 62, 10, 0, Math.PI * 2);
  ctx.arc(110, 50, 8, 0, Math.PI * 2);
  ctx.arc(64, 84, 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  bodyPath();
  ctx.stroke();

  // Tiny side flipper
  ctx.fillStyle = '#FDBA74';
  ctx.beginPath();
  ctx.ellipse(114, 116, 16, 11, -0.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Kawaii face on right
  drawKawaiiEye(ctx, 154, 84, 11.5);
  drawKawaiiBlush(ctx, 160, 106, 11, 6.5);
  // Cute O-mouth / pouty smile
  ctx.fillStyle = '#FB7185';
  ctx.beginPath();
  ctx.ellipse(179, 98, 6, 5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  return Texture.from(c);
}

function buildBabyWhaleTexture(): Texture {
  const [c, ctx] = makeCanvas(320, 206);
  ctx.lineWidth = 5;
  ctx.strokeStyle = KAWAII_STROKE;

  // Tail fluke on left (u=1)
  ctx.fillStyle = '#60A5FA';
  ctx.beginPath();
  ctx.moveTo(54, 106);
  ctx.bezierCurveTo(22, 68, 8, 72, 24, 106);
  ctx.bezierCurveTo(8, 140, 22, 144, 54, 106);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Cute water spout hearts/droplets on top
  ctx.fillStyle = '#BAE6FD';
  ctx.beginPath();
  ctx.ellipse(186, 28, 7, 12, -0.3, 0, Math.PI * 2);
  ctx.ellipse(206, 26, 7, 12, 0.3, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Plump whale body (+x head)
  ctx.save();
  const bodyPath = () => {
    ctx.beginPath();
    ctx.moveTo(48, 108);
    ctx.bezierCurveTo(64, 42, 268, 30, 294, 108);
    ctx.bezierCurveTo(302, 152, 250, 168, 166, 164);
    ctx.bezierCurveTo(100, 160, 56, 134, 48, 108);
    ctx.closePath();
  };
  bodyPath();
  const g = ctx.createLinearGradient(160, 38, 160, 166);
  g.addColorStop(0, '#BFDBFE');
  g.addColorStop(0.55, '#93C5FD');
  g.addColorStop(1, '#3B82F6');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.clip();

  // Soft cream ribbed belly
  ctx.fillStyle = '#F0F9FF';
  ctx.beginPath();
  ctx.ellipse(196, 156, 108, 40, -0.04, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(59, 130, 246, 0.35)';
  ctx.lineWidth = 3;
  for (let i = 0; i < 4; i++) {
    ctx.beginPath();
    ctx.moveTo(132 + i * 32, 134);
    ctx.lineTo(126 + i * 32, 162);
    ctx.stroke();
  }

  // Glossy back highlight
  ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
  ctx.beginPath();
  ctx.ellipse(168, 60, 54, 12, -0.05, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.strokeStyle = KAWAII_STROKE;
  ctx.lineWidth = 5;
  bodyPath();
  ctx.stroke();

  // Rounded side flipper
  ctx.fillStyle = '#60A5FA';
  ctx.beginPath();
  ctx.ellipse(186, 146, 26, 15, 0.35, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  drawKawaiiEye(ctx, 252, 102, 11.5);
  drawKawaiiBlush(ctx, 260, 124, 12, 7);
  drawKawaiiSmile(ctx, 278, 118, 9, 3.6);

  return Texture.from(c);
}

function buildOctopusTexture(): Texture {
  const [c, ctx] = makeCanvas(200, 196);
  const cx = 100;
  ctx.lineWidth = 4.5;
  ctx.strokeStyle = KAWAII_STROKE;

  // Curled chubby tentacles along bottom
  const arms = [
    { x: 46, y: 146, rx: 18, ry: 22, rot: 0.45 },
    { x: 74, y: 158, rx: 16, ry: 22, rot: 0.15 },
    { x: 100, y: 162, rx: 16, ry: 22, rot: 0 },
    { x: 126, y: 158, rx: 16, ry: 22, rot: -0.15 },
    { x: 154, y: 146, rx: 18, ry: 22, rot: -0.45 },
  ];
  for (const a of arms) {
    ctx.fillStyle = '#FCA5A5';
    ctx.beginPath();
    ctx.ellipse(a.x, a.y, a.rx, a.ry, a.rot, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#FEE2E2';
    ctx.beginPath();
    ctx.arc(a.x, a.y + 8, 4.5, 0, Math.PI * 2);
    ctx.fill();
  }

  // Plump rounded head
  const g = ctx.createRadialGradient(cx - 16, 62, 10, cx, 84, 72);
  g.addColorStop(0, '#FECACA');
  g.addColorStop(0.55, '#FCA5A5');
  g.addColorStop(1, '#F87171');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.ellipse(cx, 84, 66, 58, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Head shine & cute spots
  ctx.fillStyle = 'rgba(255, 255, 255, 0.48)';
  ctx.beginPath();
  ctx.ellipse(72, 48, 16, 8, -0.35, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255, 240, 240, 0.5)';
  ctx.beginPath();
  ctx.arc(134, 54, 7, 0, Math.PI * 2);
  ctx.arc(146, 68, 4.5, 0, Math.PI * 2);
  ctx.fill();

  drawKawaiiEye(ctx, cx - 22, 86, 10);
  drawKawaiiEye(ctx, cx + 22, 86, 10);
  drawKawaiiBlush(ctx, cx - 36, 102, 9.5, 5.5);
  drawKawaiiBlush(ctx, cx + 36, 102, 9.5, 5.5);
  drawKawaiiSmile(ctx, cx, 96, 8.5, 3.4);

  return Texture.from(c);
}

function buildSeahorseTexture(): Texture {
  const [c, ctx] = makeCanvas(146, 224);
  ctx.lineWidth = 4.5;
  ctx.strokeStyle = KAWAII_STROKE;

  // Back dorsal fin on left
  ctx.fillStyle = '#A7F3D0';
  ctx.beginPath();
  ctx.ellipse(42, 112, 16, 26, -0.25, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Curled tail + S-curve seahorse body (+x snout)
  const g = ctx.createLinearGradient(72, 24, 72, 208);
  g.addColorStop(0, '#A7F3D0');
  g.addColorStop(0.55, '#6EE7B7');
  g.addColorStop(1, '#34D399');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(76, 30);
  // Crown & snout (+x)
  ctx.bezierCurveTo(106, 28, 112, 54, 128, 62);
  ctx.bezierCurveTo(138, 66, 134, 80, 116, 78);
  ctx.bezierCurveTo(96, 78, 106, 104, 98, 134);
  // Curled tail
  ctx.bezierCurveTo(92, 166, 106, 198, 76, 204);
  ctx.bezierCurveTo(48, 208, 42, 180, 62, 170);
  ctx.bezierCurveTo(72, 166, 68, 182, 76, 182);
  ctx.bezierCurveTo(84, 180, 74, 158, 60, 146);
  ctx.bezierCurveTo(44, 130, 48, 92, 58, 72);
  ctx.bezierCurveTo(56, 46, 60, 32, 76, 30);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Cream belly stripes
  ctx.fillStyle = '#ECFDF5';
  ctx.beginPath();
  ctx.ellipse(84, 116, 13, 28, 0.1, 0, Math.PI * 2);
  ctx.fill();

  drawKawaiiEye(ctx, 90, 58, 9);
  drawKawaiiBlush(ctx, 88, 74, 8, 5);
  drawKawaiiSmile(ctx, 106, 70, 6, 2.8);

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
    jellyfish: buildJellyfishTexture(),
    pufferfish: buildPufferfishTexture(),
    'baby-whale': buildBabyWhaleTexture(),
    octopus: buildOctopusTexture(),
    seahorse: buildSeahorseTexture(),
  };
  return cachedSpecies;
}
