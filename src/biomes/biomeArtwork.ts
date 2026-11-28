import { Texture } from 'pixi.js';
import { createRng, randRange } from '../engine/core/rng';

export interface LandTextures {
  sky: Texture;
  clouds: Texture;
  farHills: Texture;
  midGround: Texture;
  ground: Texture;
  foreground: Texture;
  swayPlants: Texture[];
  particle: Texture;
}

const SCENE_W = 2400;
const SCENE_H = 1080;
const KAWAII_STROKE = '#2C2238';

const cachedLand: Partial<Record<'grassland' | 'desert', LandTextures>> = {};
let cachedLandSpecies: Record<string, Texture> | null = null;

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  return [c, ctx];
}

// ============================================================================
// KAWAII SHARED HELPERS (matching oceanArtwork.ts style)
// ============================================================================

function drawKawaiiEye(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.save();
  ctx.fillStyle = '#261D33';
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.arc(x - r * 0.28, y - r * 0.28, r * 0.36, 0, Math.PI * 2);
  ctx.fill();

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

// ============================================================================
// ENVIRONMENT HELPERS
// ============================================================================

function drawPuffyCloud(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  scale: number,
  topColor: string,
  bottomColor: string,
  strokeColor: string,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);

  const puffs: [number, number, number][] = [
    [-70, 12, 38],
    [-34, -14, 48],
    [16, -20, 54],
    [64, -2, 42],
    [92, 16, 30],
    [0, 16, 46],
  ];

  ctx.beginPath();
  for (const [px, py, pr] of puffs) {
    ctx.moveTo(px + pr, py);
    ctx.arc(px, py, pr, 0, Math.PI * 2);
  }
  const g = ctx.createLinearGradient(0, -70, 0, 55);
  g.addColorStop(0, topColor);
  g.addColorStop(0.75, topColor);
  g.addColorStop(1, bottomColor);
  ctx.fillStyle = g;
  ctx.fill();

  // Soft outer rim on upper puffs
  ctx.strokeStyle = strokeColor;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(-70, 12, 38, Math.PI * 0.75, Math.PI * 1.65);
  ctx.arc(-34, -14, 48, Math.PI * 1.05, Math.PI * 1.8);
  ctx.arc(16, -20, 54, Math.PI * 1.15, Math.PI * 1.88);
  ctx.arc(64, -2, 42, Math.PI * 1.35, Math.PI * 0.12);
  ctx.stroke();

  ctx.restore();
}

function drawRoundedHill(
  ctx: CanvasRenderingContext2D,
  points: [number, number][],
  topColor: string,
  bottomColor: string,
  strokeColor: string,
  strokeWidth = 3,
): void {
  if (points.length < 3) return;
  ctx.save();
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [, y] of points) {
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }

  ctx.beginPath();
  ctx.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length - 2; i++) {
    const cur = points[i];
    const next = points[i + 1];
    ctx.quadraticCurveTo(cur[0], cur[1], (cur[0] + next[0]) * 0.5, (cur[1] + next[1]) * 0.5);
  }
  ctx.lineTo(points[points.length - 2][0], points[points.length - 2][1]);
  ctx.lineTo(points[points.length - 1][0], points[points.length - 1][1]);
  ctx.closePath();

  const g = ctx.createLinearGradient(0, minY, 0, maxY);
  g.addColorStop(0, topColor);
  g.addColorStop(1, bottomColor);
  ctx.fillStyle = g;
  ctx.fill();

  if (strokeWidth > 0) {
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = strokeWidth;
    ctx.stroke();
  }
  ctx.restore();
}

function drawCuteTree(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  scale: number,
  leafLight: string,
  leafMid: string,
  leafDark: string,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);

  // Ground shadow
  ctx.fillStyle = 'rgba(22, 75, 48, 0.22)';
  ctx.beginPath();
  ctx.ellipse(0, 4, 48, 12, 0, 0, Math.PI * 2);
  ctx.fill();

  // Trunk
  const tg = ctx.createLinearGradient(-14, -95, 16, 0);
  tg.addColorStop(0, '#B47B48');
  tg.addColorStop(1, '#7C4D27');
  ctx.fillStyle = tg;
  ctx.strokeStyle = '#3B2313';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-14, 0);
  ctx.quadraticCurveTo(-10, -48, -11, -92);
  ctx.lineTo(11, -92);
  ctx.quadraticCurveTo(10, -48, 15, 0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Canopy puffs
  const blobs: [number, number, number][] = [
    [-38, -108, 40],
    [38, -106, 38],
    [0, -148, 48],
    [-22, -130, 38],
    [24, -128, 38],
    [0, -98, 42],
  ];
  ctx.beginPath();
  for (const [bx, by, br] of blobs) {
    ctx.moveTo(bx + br, by);
    ctx.arc(bx, by, br, 0, Math.PI * 2);
  }
  const cg = ctx.createLinearGradient(0, -196, 0, -56);
  cg.addColorStop(0, leafLight);
  cg.addColorStop(0.55, leafMid);
  cg.addColorStop(1, leafDark);
  ctx.fillStyle = cg;
  ctx.fill();

  // Canopy outer contour
  ctx.strokeStyle = '#1E462B';
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.arc(-38, -108, 40, Math.PI * 0.55, Math.PI * 1.48);
  ctx.arc(-22, -130, 38, Math.PI * 1.15, Math.PI * 1.68);
  ctx.arc(0, -148, 48, Math.PI * 1.12, Math.PI * 1.88);
  ctx.arc(24, -128, 38, Math.PI * 1.32, Math.PI * 1.85);
  ctx.arc(38, -106, 38, Math.PI * 1.52, Math.PI * 0.45);
  ctx.stroke();

  // Highlight dots
  ctx.fillStyle = 'rgba(255, 255, 224, 0.36)';
  ctx.beginPath();
  ctx.ellipse(-12, -162, 18, 10, -0.35, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(-42, -120, 12, 7, -0.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function drawBushCluster(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  scale: number,
  light: string,
  mid: string,
  dark: string,
  stroke = '#1E462B',
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);

  const puffs: [number, number, number][] = [
    [-42, -14, 28],
    [-16, -28, 34],
    [18, -26, 32],
    [44, -12, 26],
    [0, -10, 32],
  ];
  ctx.beginPath();
  for (const [px, py, pr] of puffs) {
    ctx.moveTo(px + pr, py);
    ctx.arc(px, py, pr, 0, Math.PI * 2);
  }
  const g = ctx.createLinearGradient(0, -62, 0, 18);
  g.addColorStop(0, light);
  g.addColorStop(0.55, mid);
  g.addColorStop(1, dark);
  ctx.fillStyle = g;
  ctx.fill();

  ctx.strokeStyle = stroke;
  ctx.lineWidth = 2.8;
  ctx.beginPath();
  ctx.arc(-42, -14, 28, Math.PI * 0.72, Math.PI * 1.58);
  ctx.arc(-16, -28, 34, Math.PI * 1.08, Math.PI * 1.82);
  ctx.arc(18, -26, 32, Math.PI * 1.18, Math.PI * 1.9);
  ctx.arc(44, -12, 26, Math.PI * 1.42, Math.PI * 0.25);
  ctx.stroke();

  ctx.restore();
}

function drawWildflower(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  scale: number,
  petalColor: string,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);

  ctx.strokeStyle = '#2F855A';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(3, -12, 0, -22);
  ctx.stroke();

  ctx.fillStyle = petalColor;
  ctx.strokeStyle = '#4A2C40';
  ctx.lineWidth = 1.6;
  for (let i = 0; i < 5; i++) {
    const a = (i * Math.PI * 2) / 5 - Math.PI * 0.5;
    const px = Math.cos(a) * 7;
    const py = -22 + Math.sin(a) * 7;
    ctx.beginPath();
    ctx.arc(px, py, 4.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  ctx.fillStyle = '#FDE047';
  ctx.beginPath();
  ctx.arc(0, -22, 4, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function drawCloverPatch(ctx: CanvasRenderingContext2D, x: number, y: number, scale: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.fillStyle = '#4ADE80';
  ctx.strokeStyle = '#166534';
  ctx.lineWidth = 1.8;
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + 0.35;
    const lx = Math.cos(a) * 8;
    const ly = Math.sin(a) * 6;
    ctx.beginPath();
    ctx.arc(lx, ly, 6.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

function drawPalmTree(ctx: CanvasRenderingContext2D, x: number, y: number, scale: number, lean = 1): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale * lean, scale);

  // Trunk
  const topX = 28;
  const topY = -168;
  ctx.strokeStyle = '#4A2B13';
  ctx.lineWidth = 22;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(6, -86, topX, topY);
  ctx.stroke();

  ctx.strokeStyle = '#C27D48';
  ctx.lineWidth = 16;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(6, -86, topX, topY);
  ctx.stroke();

  // Fronds
  const fronds: [number, number, number][] = [
    [-68, -14, -0.3],
    [-58, -48, -0.6],
    [12, -56, 0.1],
    [66, -34, 0.5],
    [62, 6, 0.7],
  ];
  for (const [fx, fy, rot] of fronds) {
    ctx.save();
    ctx.translate(topX, topY);
    ctx.rotate(rot);
    const fg = ctx.createLinearGradient(0, 0, fx, fy);
    fg.addColorStop(0, '#22C55E');
    fg.addColorStop(1, '#86EFAC');
    ctx.fillStyle = fg;
    ctx.strokeStyle = '#14532D';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(fx * 0.5, fy - 18, fx, fy);
    ctx.quadraticCurveTo(fx * 0.45, fy + 16, 0, 0);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  ctx.restore();
}

function drawMesaRock(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  topW: number,
  botW: number,
  h: number,
  topColor: string,
  midColor: string,
  shadowColor: string,
): void {
  ctx.save();
  const g = ctx.createLinearGradient(0, y - h, 0, y);
  g.addColorStop(0, topColor);
  g.addColorStop(0.55, midColor);
  g.addColorStop(1, shadowColor);
  ctx.fillStyle = g;
  ctx.strokeStyle = 'rgba(124, 45, 18, 0.35)';
  ctx.lineWidth = 2.5;

  ctx.beginPath();
  ctx.moveTo(x - botW * 0.5, y);
  ctx.quadraticCurveTo(x - botW * 0.36, y - h * 0.55, x - topW * 0.5, y - h);
  ctx.lineTo(x + topW * 0.5, y - h);
  ctx.quadraticCurveTo(x + botW * 0.36, y - h * 0.55, x + botW * 0.5, y);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Horizontal mesa strata band
  ctx.fillStyle = 'rgba(255, 237, 213, 0.18)';
  ctx.fillRect(x - topW * 0.52, y - h * 0.58, topW * 1.04, h * 0.1);
  ctx.restore();
}

function drawRoundCactus(ctx: CanvasRenderingContext2D, x: number, y: number, scale: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);

  const g = ctx.createLinearGradient(-32, -70, 32, 0);
  g.addColorStop(0, '#86EFAC');
  g.addColorStop(0.5, '#34D399');
  g.addColorStop(1, '#059669');
  ctx.fillStyle = g;
  ctx.strokeStyle = '#14532D';
  ctx.lineWidth = 3;

  // Main trunk
  ctx.beginPath();
  ctx.roundRect(-20, -96, 40, 98, 20);
  ctx.fill();
  ctx.stroke();

  // Left arm
  ctx.beginPath();
  ctx.roundRect(-44, -68, 26, 18, 9);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.roundRect(-44, -88, 18, 34, 9);
  ctx.fill();
  ctx.stroke();

  // Right arm
  ctx.beginPath();
  ctx.roundRect(18, -54, 26, 18, 9);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.roundRect(26, -78, 18, 38, 9);
  ctx.fill();
  ctx.stroke();

  // Vertical ribs
  ctx.strokeStyle = 'rgba(20, 83, 45, 0.32)';
  ctx.lineWidth = 2;
  for (const rx of [-8, 0, 8]) {
    ctx.beginPath();
    ctx.moveTo(rx, -88);
    ctx.lineTo(rx, -6);
    ctx.stroke();
  }

  ctx.restore();
}

// ============================================================================
// GRASSLAND TEXTURE BUILDERS
// ============================================================================

function buildGrasslandTextures(): LandTextures {
  const rng = createRng(4041);

  // 1. Sky
  const [skyC, skyCtx] = makeCanvas(SCENE_W, SCENE_H);
  const skyGrad = skyCtx.createLinearGradient(0, 0, 0, SCENE_H);
  skyGrad.addColorStop(0, '#7DD3FC');
  skyGrad.addColorStop(0.55, '#BAE6FD');
  skyGrad.addColorStop(1, '#E0F2FE');
  skyCtx.fillStyle = skyGrad;
  skyCtx.fillRect(0, 0, SCENE_W, SCENE_H);

  // Soft pastel sun
  const sunGlow = skyCtx.createRadialGradient(1880, 175, 24, 1880, 175, 220);
  sunGlow.addColorStop(0, 'rgba(254, 249, 195, 0.95)');
  sunGlow.addColorStop(0.32, 'rgba(254, 240, 138, 0.5)');
  sunGlow.addColorStop(1, 'rgba(254, 240, 138, 0)');
  skyCtx.fillStyle = sunGlow;
  skyCtx.beginPath();
  skyCtx.arc(1880, 175, 220, 0, Math.PI * 2);
  skyCtx.fill();

  // 2. Clouds
  const [cloudsC, cloudsCtx] = makeCanvas(SCENE_W, SCENE_H);
  const cloudSpots: [number, number, number][] = [
    [220, 170, 1.05],
    [610, 125, 0.85],
    [1020, 190, 1.2],
    [1460, 135, 0.92],
    [1940, 210, 1.1],
    [2240, 145, 0.78],
  ];
  for (const [cx, cy, cs] of cloudSpots) {
    drawPuffyCloud(cloudsCtx, cx, cy, cs, '#FFFFFF', '#E0F2FE', 'rgba(148, 197, 232, 0.55)');
  }

  // 3. Far hills (distant blue-green mountain/hill silhouettes)
  const [farC, farCtx] = makeCanvas(SCENE_W, SCENE_H);
  drawRoundedHill(
    farCtx,
    [
      [0, 1080],
      [0, 690],
      [260, 560],
      [540, 620],
      [880, 515],
      [1210, 595],
      [1540, 505],
      [1870, 585],
      [2180, 540],
      [2400, 625],
      [2400, 1080],
    ],
    '#93C5FD',
    '#BFDBFE',
    'rgba(96, 165, 250, 0.4)',
    2,
  );
  drawRoundedHill(
    farCtx,
    [
      [0, 1080],
      [0, 740],
      [340, 645],
      [690, 710],
      [1050, 620],
      [1390, 695],
      [1740, 635],
      [2080, 690],
      [2400, 650],
      [2400, 1080],
    ],
    '#A7F3D0',
    '#6EE7B7',
    'rgba(52, 211, 153, 0.45)',
    2,
  );

  // 4. MidGround (green rolling hills y≈780..870 + trees & bushes)
  const [midC, midCtx] = makeCanvas(SCENE_W, SCENE_H);
  drawRoundedHill(
    midCtx,
    [
      [0, 1080],
      [0, 815],
      [290, 775],
      [640, 825],
      [980, 780],
      [1360, 830],
      [1720, 785],
      [2060, 825],
      [2400, 790],
      [2400, 1080],
    ],
    '#6EE7B7',
    '#34D399',
    '#15803D',
    3,
  );

  const treeSpots: [number, number, number][] = [
    [160, 800, 0.88],
    [350, 788, 1.05],
    [770, 812, 0.78],
    [1040, 788, 0.96],
    [1520, 815, 0.84],
    [1760, 792, 1.06],
    [2140, 810, 0.9],
  ];
  for (const [tx, ty, ts] of treeSpots) {
    drawCuteTree(midCtx, tx, ty, ts, '#A7F3D0', '#4ADE80', '#16A34A');
  }

  const midBushes: [number, number, number][] = [
    [255, 812, 0.9],
    [455, 816, 0.76],
    [930, 805, 0.85],
    [1145, 810, 0.72],
    [1650, 815, 0.88],
    [1880, 810, 0.78],
  ];
  for (const [bx, by, bs] of midBushes) {
    drawBushCluster(midCtx, bx, by, bs, '#BBF7D0', '#4ADE80', '#16A34A');
  }

  // 5. Ground (wildflower & clover meadow floor)
  const [groundC, groundCtx] = makeCanvas(SCENE_W, SCENE_H);
  drawRoundedHill(
    groundCtx,
    [
      [0, 1080],
      [0, 865],
      [380, 845],
      [820, 872],
      [1260, 848],
      [1720, 875],
      [2120, 850],
      [2400, 862],
      [2400, 1080],
    ],
    '#A3E635',
    '#4D7C0F',
    '#365314',
    3.5,
  );

  // Meadow sunlit bands
  groundCtx.fillStyle = 'rgba(217, 249, 157, 0.35)';
  groundCtx.beginPath();
  groundCtx.ellipse(620, 910, 320, 26, -0.02, 0, Math.PI * 2);
  groundCtx.fill();
  groundCtx.beginPath();
  groundCtx.ellipse(1640, 925, 360, 28, 0.02, 0, Math.PI * 2);
  groundCtx.fill();

  // Clover patches & wildflowers
  for (let i = 0; i < 34; i++) {
    const cx = randRange(rng, 100, 2300);
    const cy = randRange(rng, 885, 1045);
    drawCloverPatch(groundCtx, cx, cy, randRange(rng, 0.75, 1.25));
  }
  const flowerColors = ['#F9A8D4', '#FDE047', '#FFFFFF', '#C4B5FD', '#FCA5A5'];
  for (let i = 0; i < 28; i++) {
    const fx = randRange(rng, 120, 2280);
    const fy = randRange(rng, 880, 1030);
    drawWildflower(
      groundCtx,
      fx,
      fy,
      randRange(rng, 0.85, 1.3),
      flowerColors[i % flowerColors.length],
    );
  }

  // 6. Foreground (corner bushes & framing wildflowers)
  const [foreC, foreCtx] = makeCanvas(SCENE_W, SCENE_H);
  drawBushCluster(foreCtx, 110, 1030, 1.65, '#86EFAC', '#22C55E', '#15803D');
  drawBushCluster(foreCtx, 250, 1048, 1.2, '#BBF7D0', '#4ADE80', '#16A34A');
  drawBushCluster(foreCtx, 2290, 1030, 1.65, '#86EFAC', '#22C55E', '#15803D');
  drawBushCluster(foreCtx, 2140, 1050, 1.2, '#BBF7D0', '#4ADE80', '#16A34A');
  drawWildflower(foreCtx, 195, 1035, 1.5, '#F9A8D4');
  drawWildflower(foreCtx, 295, 1045, 1.35, '#FDE047');
  drawWildflower(foreCtx, 2195, 1038, 1.45, '#C4B5FD');
  drawWildflower(foreCtx, 2085, 1048, 1.3, '#FFFFFF');

  // 7. SwayPlants (3 horizontal strips root->tip for MeshRope)
  const swayPlants = buildGrasslandSwayPlants();

  // 8. Particle (dandelion puff / petal)
  const particle = buildDandelionParticleTexture();

  return {
    sky: Texture.from(skyC),
    clouds: Texture.from(cloudsC),
    farHills: Texture.from(farC),
    midGround: Texture.from(midC),
    ground: Texture.from(groundC),
    foreground: Texture.from(foreC),
    swayPlants,
    particle,
  };
}

function buildGrasslandSwayPlants(): Texture[] {
  const out: Texture[] = [];

  // Variant 0: Tall lush grass blade
  {
    const w = 320;
    const h = 100;
    const [c, ctx] = makeCanvas(w, h);
    const g = ctx.createLinearGradient(0, 0, w, 0);
    g.addColorStop(0, '#15803D');
    g.addColorStop(0.55, '#4ADE80');
    g.addColorStop(1, '#BEF264');
    ctx.fillStyle = g;
    ctx.strokeStyle = '#14532D';
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.moveTo(4, h * 0.5 - 12);
    ctx.bezierCurveTo(w * 0.32, h * 0.22, w * 0.72, h * 0.34, w - 8, h * 0.5);
    ctx.bezierCurveTo(w * 0.72, h * 0.66, w * 0.32, h * 0.78, 4, h * 0.5 + 12);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    out.push(Texture.from(c));
  }

  // Variant 1: Pink wildflower stem
  {
    const w = 320;
    const h = 110;
    const [c, ctx] = makeCanvas(w, h);
    ctx.strokeStyle = '#16A34A';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(4, h * 0.5);
    ctx.quadraticCurveTo(w * 0.45, h * 0.44, w - 26, h * 0.5);
    ctx.stroke();

    // Cute side leaves
    ctx.fillStyle = '#4ADE80';
    ctx.strokeStyle = '#14532D';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.ellipse(w * 0.38, h * 0.34, 22, 10, -0.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(w * 0.58, h * 0.66, 20, 9, 0.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Blossom at tip
    const fx = w - 28;
    const fy = h * 0.5;
    ctx.fillStyle = '#F9A8D4';
    ctx.strokeStyle = KAWAII_STROKE;
    ctx.lineWidth = 2.2;
    for (let i = 0; i < 5; i++) {
      const a = (i * Math.PI * 2) / 5;
      ctx.beginPath();
      ctx.arc(fx + Math.cos(a) * 14, fy + Math.sin(a) * 14, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.fillStyle = '#FDE047';
    ctx.beginPath();
    ctx.arc(fx, fy, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    out.push(Texture.from(c));
  }

  // Variant 2: White/yellow daisy stem
  {
    const w = 320;
    const h = 110;
    const [c, ctx] = makeCanvas(w, h);
    ctx.strokeStyle = '#22C55E';
    ctx.lineWidth = 7.5;
    ctx.beginPath();
    ctx.moveTo(4, h * 0.5);
    ctx.quadraticCurveTo(w * 0.5, h * 0.56, w - 26, h * 0.5);
    ctx.stroke();

    const fx = w - 26;
    const fy = h * 0.5;
    ctx.fillStyle = '#FFFFFF';
    ctx.strokeStyle = KAWAII_STROKE;
    ctx.lineWidth = 2;
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI * 2) / 6;
      ctx.beginPath();
      ctx.ellipse(fx + Math.cos(a) * 14, fy + Math.sin(a) * 14, 10, 6.5, a, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.fillStyle = '#FACC15';
    ctx.beginPath();
    ctx.arc(fx, fy, 8.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    out.push(Texture.from(c));
  }

  return out;
}

function buildDandelionParticleTexture(): Texture {
  const [c, ctx] = makeCanvas(64, 64);
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 26);
  g.addColorStop(0, 'rgba(255, 255, 255, 0.98)');
  g.addColorStop(0.45, 'rgba(254, 249, 195, 0.65)');
  g.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(32, 32, 26, 0, Math.PI * 2);
  ctx.fill();

  // Delicate seed rays
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
  ctx.lineWidth = 1.6;
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI * 2) / 8;
    ctx.beginPath();
    ctx.moveTo(32, 32);
    ctx.lineTo(32 + Math.cos(a) * 16, 32 + Math.sin(a) * 16);
    ctx.stroke();
  }
  ctx.fillStyle = '#FEF08A';
  ctx.beginPath();
  ctx.arc(32, 32, 4, 0, Math.PI * 2);
  ctx.fill();
  return Texture.from(c);
}

// ============================================================================
// DESERT TEXTURE BUILDERS
// ============================================================================

function buildDesertTextures(): LandTextures {
  const rng = createRng(5051);

  // 1. Sky (sunset pastel desert)
  const [skyC, skyCtx] = makeCanvas(SCENE_W, SCENE_H);
  const skyGrad = skyCtx.createLinearGradient(0, 0, 0, SCENE_H);
  skyGrad.addColorStop(0, '#FDBA74');
  skyGrad.addColorStop(0.52, '#FED7AA');
  skyGrad.addColorStop(1, '#FEF3C7');
  skyCtx.fillStyle = skyGrad;
  skyCtx.fillRect(0, 0, SCENE_W, SCENE_H);

  // Warm setting sun
  const sunGlow = skyCtx.createRadialGradient(1680, 260, 32, 1680, 260, 260);
  sunGlow.addColorStop(0, 'rgba(255, 251, 235, 0.96)');
  sunGlow.addColorStop(0.28, 'rgba(253, 224, 71, 0.55)');
  sunGlow.addColorStop(1, 'rgba(251, 146, 60, 0)');
  skyCtx.fillStyle = sunGlow;
  skyCtx.beginPath();
  skyCtx.arc(1680, 260, 260, 0, Math.PI * 2);
  skyCtx.fill();

  // 2. Clouds (warm sunset clouds)
  const [cloudsC, cloudsCtx] = makeCanvas(SCENE_W, SCENE_H);
  const cloudSpots: [number, number, number][] = [
    [280, 155, 1.0],
    [720, 195, 1.15],
    [1180, 130, 0.85],
    [1560, 175, 0.95],
    [2060, 150, 1.08],
  ];
  for (const [cx, cy, cs] of cloudSpots) {
    drawPuffyCloud(cloudsCtx, cx, cy, cs, '#FFFBEB', '#FED7AA', 'rgba(251, 146, 60, 0.4)');
  }

  // 3. FarHills (red/terracotta mesa rock mountains)
  const [farC, farCtx] = makeCanvas(SCENE_W, SCENE_H);
  drawMesaRock(farCtx, 360, 820, 220, 420, 270, '#FB923C', '#EA580C', '#C2410C');
  drawMesaRock(farCtx, 820, 830, 300, 540, 220, '#FDBA74', '#F97316', '#C2410C');
  drawMesaRock(farCtx, 1420, 825, 250, 480, 290, '#FB923C', '#EA580C', '#9A3412');
  drawMesaRock(farCtx, 1980, 830, 280, 520, 240, '#FDBA74', '#F97316', '#C2410C');

  // 4. MidGround (golden dunes + oasis pond y≈790..885)
  const [midC, midCtx] = makeCanvas(SCENE_W, SCENE_H);
  drawRoundedHill(
    midCtx,
    [
      [0, 1080],
      [0, 815],
      [380, 770],
      [780, 825],
      [1200, 795],
      [1640, 835],
      [2040, 780],
      [2400, 820],
      [2400, 1080],
    ],
    '#FDE68A',
    '#F59E0B',
    '#B45309',
    3,
  );

  // Oasis pond around x=1220..1580, y≈825..875
  midCtx.save();
  midCtx.fillStyle = '#FCD34D';
  midCtx.beginPath();
  midCtx.ellipse(1390, 845, 215, 36, 0, 0, Math.PI * 2);
  midCtx.fill();

  const oasisGrad = midCtx.createLinearGradient(1200, 818, 1580, 868);
  oasisGrad.addColorStop(0, '#7DD3FC');
  oasisGrad.addColorStop(0.5, '#38BDF8');
  oasisGrad.addColorStop(1, '#0284C7');
  midCtx.fillStyle = oasisGrad;
  midCtx.strokeStyle = '#0369A1';
  midCtx.lineWidth = 2.8;
  midCtx.beginPath();
  midCtx.ellipse(1390, 845, 190, 25, 0, 0, Math.PI * 2);
  midCtx.fill();
  midCtx.stroke();

  // Oasis water shimmer highlight
  midCtx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
  midCtx.lineWidth = 3;
  midCtx.beginPath();
  midCtx.ellipse(1365, 840, 110, 8, 0, 0.1, Math.PI * 0.9);
  midCtx.stroke();
  midCtx.restore();

  // Palm trees & oasis shrubs
  drawPalmTree(midCtx, 1185, 840, 0.95, -1);
  drawPalmTree(midCtx, 1590, 842, 0.88, 1);
  drawBushCluster(midCtx, 1235, 846, 0.68, '#86EFAC', '#22C55E', '#15803D');
  drawBushCluster(midCtx, 1545, 846, 0.65, '#86EFAC', '#22C55E', '#15803D');

  // Distant cacti on dunes
  drawRoundCactus(midCtx, 420, 822, 0.72);
  drawRoundCactus(midCtx, 1940, 822, 0.78);

  // 5. Ground (sandy floor + pebbles)
  const [groundC, groundCtx] = makeCanvas(SCENE_W, SCENE_H);
  drawRoundedHill(
    groundCtx,
    [
      [0, 1080],
      [0, 870],
      [440, 850],
      [920, 878],
      [1400, 855],
      [1860, 882],
      [2200, 858],
      [2400, 870],
      [2400, 1080],
    ],
    '#FDE68A',
    '#D97706',
    '#92400E',
    3.5,
  );

  // Wind-rippled sand streaks
  groundCtx.strokeStyle = 'rgba(255, 251, 235, 0.35)';
  groundCtx.lineWidth = 3;
  for (let i = 0; i < 12; i++) {
    const sx = randRange(rng, 140, 2120);
    const sy = randRange(rng, 895, 1020);
    groundCtx.beginPath();
    groundCtx.moveTo(sx, sy);
    groundCtx.quadraticCurveTo(sx + 65, sy - 7, sx + 130, sy);
    groundCtx.stroke();
  }

  // Smooth desert pebbles
  const pebbleColors = ['#FDBA74', '#D97706', '#B45309', '#FCD34D'];
  for (let i = 0; i < 32; i++) {
    const px = randRange(rng, 100, 2300);
    const py = randRange(rng, 888, 1048);
    const rx = randRange(rng, 6, 14);
    const ry = rx * randRange(rng, 0.55, 0.78);
    groundCtx.fillStyle = pebbleColors[i % pebbleColors.length];
    groundCtx.strokeStyle = '#78350F';
    groundCtx.lineWidth = 1.8;
    groundCtx.beginPath();
    groundCtx.ellipse(px, py, rx, ry, randRange(rng, -0.3, 0.3), 0, Math.PI * 2);
    groundCtx.fill();
    groundCtx.stroke();
  }

  // 6. Foreground (corner desert rocks & small cacti)
  const [foreC, foreCtx] = makeCanvas(SCENE_W, SCENE_H);
  drawRoundedHill(
    foreCtx,
    [
      [0, 1080],
      [0, 960],
      [130, 955],
      [230, 1010],
      [310, 1080],
    ],
    '#FB923C',
    '#C2410C',
    '#7C2D12',
    3.5,
  );
  drawRoundedHill(
    foreCtx,
    [
      [2090, 1080],
      [2180, 1005],
      [2280, 955],
      [2400, 960],
      [2400, 1080],
    ],
    '#FB923C',
    '#C2410C',
    '#7C2D12',
    3.5,
  );
  drawRoundCactus(foreCtx, 130, 1020, 1.05);
  drawRoundCactus(foreCtx, 2270, 1025, 1.0);

  // 7. SwayPlants (3 horizontal strips root->tip for MeshRope)
  const swayPlants = buildDesertSwayPlants();

  // 8. Particle (shimmering sand wind / sun mote)
  const particle = buildSandParticleTexture();

  return {
    sky: Texture.from(skyC),
    clouds: Texture.from(cloudsC),
    farHills: Texture.from(farC),
    midGround: Texture.from(midC),
    ground: Texture.from(groundC),
    foreground: Texture.from(foreC),
    swayPlants,
    particle,
  };
}

function buildDesertSwayPlants(): Texture[] {
  const out: Texture[] = [];

  // Variant 0: Ribbed cactus stem with pink flower bud at tip
  {
    const w = 320;
    const h = 110;
    const [c, ctx] = makeCanvas(w, h);
    const g = ctx.createLinearGradient(0, h * 0.25, 0, h * 0.75);
    g.addColorStop(0, '#86EFAC');
    g.addColorStop(0.5, '#34D399');
    g.addColorStop(1, '#059669');
    ctx.fillStyle = g;
    ctx.strokeStyle = '#14532D';
    ctx.lineWidth = 2.8;

    ctx.beginPath();
    ctx.roundRect(4, h * 0.5 - 20, w - 22, 40, 20);
    ctx.fill();
    ctx.stroke();

    // Flower bud at tip
    ctx.fillStyle = '#F472B6';
    ctx.strokeStyle = KAWAII_STROKE;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(w - 16, h * 0.5, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    out.push(Texture.from(c));
  }

  // Variant 1: Golden desert grass blade
  {
    const w = 320;
    const h = 100;
    const [c, ctx] = makeCanvas(w, h);
    const g = ctx.createLinearGradient(0, 0, w, 0);
    g.addColorStop(0, '#B45309');
    g.addColorStop(0.55, '#F59E0B');
    g.addColorStop(1, '#FDE68A');
    ctx.fillStyle = g;
    ctx.strokeStyle = '#78350F';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(4, h * 0.5 - 11);
    ctx.bezierCurveTo(w * 0.35, h * 0.24, w * 0.75, h * 0.36, w - 8, h * 0.5);
    ctx.bezierCurveTo(w * 0.75, h * 0.64, w * 0.35, h * 0.76, 4, h * 0.5 + 11);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    out.push(Texture.from(c));
  }

  // Variant 2: Prickly-pear cactus paddle with yellow bloom
  {
    const w = 320;
    const h = 110;
    const [c, ctx] = makeCanvas(w, h);
    ctx.fillStyle = '#4ADE80';
    ctx.strokeStyle = '#14532D';
    ctx.lineWidth = 2.8;

    ctx.beginPath();
    ctx.ellipse(w * 0.28, h * 0.5, 62, 24, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.ellipse(w * 0.68, h * 0.48, 56, 22, -0.08, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#FACC15';
    ctx.strokeStyle = KAWAII_STROKE;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(w - 22, h * 0.44, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    out.push(Texture.from(c));
  }

  return out;
}

function buildSandParticleTexture(): Texture {
  const [c, ctx] = makeCanvas(64, 64);
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 26);
  g.addColorStop(0, 'rgba(255, 251, 235, 0.96)');
  g.addColorStop(0.5, 'rgba(253, 224, 71, 0.55)');
  g.addColorStop(1, 'rgba(251, 191, 36, 0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(32, 32, 26, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.arc(32, 32, 4.5, 0, Math.PI * 2);
  ctx.fill();
  return Texture.from(c);
}

export function createLandTextures(biomeId: 'grassland' | 'desert'): LandTextures {
  const existing = cachedLand[biomeId];
  if (existing) return existing;
  const built = biomeId === 'grassland' ? buildGrasslandTextures() : buildDesertTextures();
  cachedLand[biomeId] = built;
  return built;
}

// ============================================================================
// LAND SPECIES TEXTURES (11 species, kawaii chibi 2x, +x head or symmetric)
// ============================================================================

function buildCloverBushTexture(): Texture {
  // Front-symmetric cute 4-leaf clover bush with tiny flowers
  const [c, ctx] = makeCanvas(240, 220);
  const cx = 120;
  const cy = 122;

  const leaves: [number, number, number][] = [
    [-46, -34, 42],
    [46, -34, 42],
    [-48, 28, 42],
    [48, 28, 42],
    [0, -48, 38],
    [0, 36, 40],
  ];
  const g = ctx.createRadialGradient(cx, cy - 18, 12, cx, cy, 90);
  g.addColorStop(0, '#BBF7D0');
  g.addColorStop(0.55, '#4ADE80');
  g.addColorStop(1, '#16A34A');

  ctx.fillStyle = g;
  ctx.strokeStyle = KAWAII_STROKE;
  ctx.lineWidth = 4.5;
  ctx.beginPath();
  for (const [lx, ly, lr] of leaves) {
    ctx.moveTo(cx + lx + lr, cy + ly);
    ctx.arc(cx + lx, cy + ly, lr, 0, Math.PI * 2);
  }
  ctx.fill();
  ctx.stroke();

  // Soft center fill so face sits cleanly
  ctx.fillStyle = '#86EFAC';
  ctx.beginPath();
  ctx.arc(cx, cy, 46, 0, Math.PI * 2);
  ctx.fill();

  // Tiny pink flowers on top
  for (const [fx, fy] of [
    [cx - 38, cy - 58],
    [cx + 38, cy - 56],
  ]) {
    ctx.fillStyle = '#F9A8D4';
    ctx.strokeStyle = KAWAII_STROKE;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(fx, fy, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#FDE047';
    ctx.beginPath();
    ctx.arc(fx, fy, 4.5, 0, Math.PI * 2);
    ctx.fill();
  }

  drawKawaiiEye(ctx, cx - 22, cy - 4, 8.5);
  drawKawaiiEye(ctx, cx + 22, cy - 4, 8.5);
  drawKawaiiBlush(ctx, cx - 34, cy + 12, 9, 5.5);
  drawKawaiiBlush(ctx, cx + 34, cy + 12, 9, 5.5);
  drawKawaiiSmile(ctx, cx, cy + 6, 8.5, 3.4);

  return Texture.from(c);
}

function buildRabbitTexture(): Texture {
  // Chubby baby rabbit facing +x
  const [c, ctx] = makeCanvas(240, 220);

  // Fluffy cotton tail on left
  ctx.fillStyle = '#FFFFFF';
  ctx.strokeStyle = KAWAII_STROKE;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(46, 146, 20, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Back ear
  ctx.fillStyle = '#FFF5EB';
  ctx.beginPath();
  ctx.ellipse(128, 52, 16, 42, -0.15, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Plump body + head
  const bg = ctx.createLinearGradient(55, 88, 195, 190);
  bg.addColorStop(0, '#FFFFFF');
  bg.addColorStop(0.6, '#FFF1E6');
  bg.addColorStop(1, '#FDE2CC');
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.ellipse(106, 148, 54, 42, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.beginPath();
  ctx.ellipse(158, 114, 44, 40, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Front ear
  ctx.fillStyle = '#FFF5EB';
  ctx.beginPath();
  ctx.ellipse(148, 48, 17, 44, 0.12, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#FBCFE8';
  ctx.beginPath();
  ctx.ellipse(148, 50, 9, 28, 0.12, 0, Math.PI * 2);
  ctx.fill();

  // Little paws
  ctx.fillStyle = '#FFF1E6';
  for (const [px, py] of [
    [82, 186],
    [136, 186],
  ]) {
    ctx.beginPath();
    ctx.ellipse(px, py, 14, 9, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // Cute pink nose & face on +x
  drawKawaiiEye(ctx, 172, 108, 9);
  drawKawaiiBlush(ctx, 168, 126, 10, 6);
  ctx.fillStyle = '#F472B6';
  ctx.beginPath();
  ctx.arc(194, 118, 5, 0, Math.PI * 2);
  ctx.fill();
  drawKawaiiSmile(ctx, 186, 124, 6.5, 3);

  return Texture.from(c);
}

function buildDeerTexture(): Texture {
  // Cute flower-spotted fawn facing +x
  const [c, ctx] = makeCanvas(280, 240);

  // Legs
  ctx.fillStyle = '#E69F66';
  ctx.strokeStyle = KAWAII_STROKE;
  ctx.lineWidth = 4;
  for (const lx of [76, 102, 146, 170]) {
    ctx.beginPath();
    ctx.roundRect(lx - 7, 168, 14, 46, 7);
    ctx.fill();
    ctx.stroke();
  }

  // Tail
  ctx.fillStyle = '#FFFBEB';
  ctx.beginPath();
  ctx.ellipse(48, 134, 14, 10, -0.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Body
  const bg = ctx.createLinearGradient(55, 110, 185, 190);
  bg.addColorStop(0, '#FDBA74');
  bg.addColorStop(0.65, '#FB923C');
  bg.addColorStop(1, '#EA580C');
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.ellipse(122, 152, 66, 40, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Cream spots on back
  ctx.fillStyle = '#FEF3C7';
  for (const [sx, sy, sr] of [
    [95, 136, 8],
    [120, 130, 9.5],
    [142, 140, 7.5],
  ]) {
    ctx.beginPath();
    ctx.arc(sx, sy, sr, 0, Math.PI * 2);
    ctx.fill();
  }

  // Neck + Head
  ctx.fillStyle = '#FDBA74';
  ctx.beginPath();
  ctx.ellipse(176, 126, 22, 34, 0.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Antlers
  ctx.strokeStyle = '#92400E';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(186, 60);
  ctx.lineTo(182, 28);
  ctx.moveTo(184, 42);
  ctx.lineTo(198, 32);
  ctx.stroke();

  // Ear
  ctx.fillStyle = '#FB923C';
  ctx.strokeStyle = KAWAII_STROKE;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.ellipse(162, 64, 12, 22, -0.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Head
  ctx.fillStyle = '#FDBA74';
  ctx.beginPath();
  ctx.ellipse(194, 88, 42, 36, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  drawKawaiiEye(ctx, 208, 84, 9);
  drawKawaiiBlush(ctx, 204, 102, 9.5, 5.5);
  ctx.fillStyle = KAWAII_STROKE;
  ctx.beginPath();
  ctx.arc(230, 92, 5.5, 0, Math.PI * 2);
  ctx.fill();
  drawKawaiiSmile(ctx, 220, 98, 6.5, 3);

  return Texture.from(c);
}

function buildButterflyTexture(): Texture {
  // Pastel yellow butterfly facing +x
  const [c, ctx] = makeCanvas(220, 200);

  // Upper & lower wings (left of body, angled gracefully)
  const wg = ctx.createLinearGradient(25, 25, 145, 165);
  wg.addColorStop(0, '#FEF08A');
  wg.addColorStop(0.55, '#FACC15');
  wg.addColorStop(1, '#FB923C');
  ctx.fillStyle = wg;
  ctx.strokeStyle = KAWAII_STROKE;
  ctx.lineWidth = 4;

  // Back wing
  ctx.beginPath();
  ctx.ellipse(86, 72, 52, 38, -0.55, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Lower wing
  ctx.beginPath();
  ctx.ellipse(82, 130, 40, 28, 0.45, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Wing spots
  ctx.fillStyle = '#FFFBEB';
  ctx.beginPath();
  ctx.arc(72, 66, 12, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(74, 132, 8.5, 0, Math.PI * 2);
  ctx.fill();

  // Chubby body facing +x
  ctx.fillStyle = '#FEF3C7';
  ctx.strokeStyle = KAWAII_STROKE;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.ellipse(126, 108, 34, 16, 0.1, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Antennae
  ctx.beginPath();
  ctx.moveTo(164, 86);
  ctx.quadraticCurveTo(182, 56, 194, 60);
  ctx.stroke();
  ctx.fillStyle = '#FACC15';
  ctx.beginPath();
  ctx.arc(194, 60, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Head
  ctx.fillStyle = '#FEF08A';
  ctx.beginPath();
  ctx.arc(158, 104, 24, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  drawKawaiiEye(ctx, 166, 100, 7.5);
  drawKawaiiBlush(ctx, 162, 114, 7.5, 4.5);
  drawKawaiiSmile(ctx, 174, 110, 5, 2.8);

  return Texture.from(c);
}

function buildFoxTexture(): Texture {
  // Cute red fox facing +x with big fluffy tail on left
  const [c, ctx] = makeCanvas(280, 220);

  // Fluffy tail on left
  const tg = ctx.createLinearGradient(15, 115, 95, 165);
  tg.addColorStop(0, '#FFF7ED');
  tg.addColorStop(0.45, '#FB923C');
  tg.addColorStop(1, '#EA580C');
  ctx.fillStyle = tg;
  ctx.strokeStyle = KAWAII_STROKE;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.ellipse(56, 134, 44, 24, -0.45, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Legs
  ctx.fillStyle = '#EA580C';
  for (const lx of [92, 116, 152, 174]) {
    ctx.beginPath();
    ctx.roundRect(lx - 7, 166, 14, 34, 7);
    ctx.fill();
    ctx.stroke();
  }

  // Body
  const bg = ctx.createLinearGradient(75, 112, 190, 185);
  bg.addColorStop(0, '#FB923C');
  bg.addColorStop(1, '#EA580C');
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.ellipse(132, 146, 56, 36, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Cream chest
  ctx.fillStyle = '#FFF7ED';
  ctx.beginPath();
  ctx.ellipse(174, 148, 22, 26, 0.2, 0, Math.PI * 2);
  ctx.fill();

  // Pointy ears
  for (const ex of [174, 206]) {
    ctx.fillStyle = '#FB923C';
    ctx.beginPath();
    ctx.moveTo(ex - 16, 86);
    ctx.lineTo(ex, 40);
    ctx.lineTo(ex + 16, 86);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // Head
  ctx.fillStyle = '#FB923C';
  ctx.beginPath();
  ctx.ellipse(196, 102, 42, 36, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Cream cheek patch
  ctx.fillStyle = '#FFF7ED';
  ctx.beginPath();
  ctx.ellipse(206, 116, 26, 18, 0, 0, Math.PI * 2);
  ctx.fill();

  drawKawaiiEye(ctx, 206, 98, 9);
  drawKawaiiBlush(ctx, 200, 115, 9, 5.5);
  ctx.fillStyle = KAWAII_STROKE;
  ctx.beginPath();
  ctx.arc(234, 106, 5.5, 0, Math.PI * 2);
  ctx.fill();
  drawKawaiiSmile(ctx, 222, 112, 6, 3);

  return Texture.from(c);
}

function buildBluebirdTexture(): Texture {
  // Chubby bluebird facing +x
  const [c, ctx] = makeCanvas(220, 180);

  // Tail feathers on left
  ctx.fillStyle = '#38BDF8';
  ctx.strokeStyle = KAWAII_STROKE;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.ellipse(42, 106, 28, 12, -0.35, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Round body
  const bg = ctx.createLinearGradient(58, 42, 165, 146);
  bg.addColorStop(0, '#7DD3FC');
  bg.addColorStop(0.6, '#38BDF8');
  bg.addColorStop(1, '#0284C7');
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.ellipse(116, 96, 56, 46, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Cream belly
  ctx.fillStyle = '#F0F9FF';
  ctx.beginPath();
  ctx.ellipse(126, 116, 36, 22, -0.1, 0, Math.PI * 2);
  ctx.fill();

  // Cute wing
  ctx.fillStyle = '#0EA5E9';
  ctx.beginPath();
  ctx.ellipse(98, 96, 30, 18, -0.25, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Little beak on +x
  ctx.fillStyle = '#FACC15';
  ctx.beginPath();
  ctx.moveTo(168, 86);
  ctx.lineTo(190, 94);
  ctx.lineTo(168, 102);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  drawKawaiiEye(ctx, 148, 84, 9);
  drawKawaiiBlush(ctx, 144, 102, 9, 5.5);

  return Texture.from(c);
}

function buildCactusFruitTexture(): Texture {
  // Front-symmetric cute round cactus with pink prickly-pear fruit
  const [c, ctx] = makeCanvas(220, 220);
  const cx = 110;
  const cy = 128;

  // Little arms
  ctx.fillStyle = '#4ADE80';
  ctx.strokeStyle = KAWAII_STROKE;
  ctx.lineWidth = 4.2;
  ctx.beginPath();
  ctx.roundRect(cx - 72, cy - 18, 30, 18, 9);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.roundRect(cx + 42, cy - 18, 30, 18, 9);
  ctx.fill();
  ctx.stroke();

  // Main round cactus body
  const g = ctx.createRadialGradient(cx - 18, cy - 22, 10, cx, cy, 68);
  g.addColorStop(0, '#86EFAC');
  g.addColorStop(0.55, '#34D399');
  g.addColorStop(1, '#059669');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.ellipse(cx, cy, 56, 62, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Pink cactus fruit on top
  const fg = ctx.createRadialGradient(cx - 6, cy - 72, 4, cx, cy - 68, 24);
  fg.addColorStop(0, '#FBCFE8');
  fg.addColorStop(0.6, '#F472B6');
  fg.addColorStop(1, '#DB2777');
  ctx.fillStyle = fg;
  ctx.beginPath();
  ctx.ellipse(cx, cy - 68, 22, 20, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  drawKawaiiEye(ctx, cx - 20, cy - 6, 8.5);
  drawKawaiiEye(ctx, cx + 20, cy - 6, 8.5);
  drawKawaiiBlush(ctx, cx - 32, cy + 10, 9, 5.5);
  drawKawaiiBlush(ctx, cx + 32, cy + 10, 9, 5.5);
  drawKawaiiSmile(ctx, cx, cy + 5, 8, 3.2);

  return Texture.from(c);
}

function buildFennecFoxTexture(): Texture {
  // Big-eared desert fennec fox facing +x
  const [c, ctx] = makeCanvas(280, 230);

  // Fluffy sandy tail on left
  ctx.fillStyle = '#FEF3C7';
  ctx.strokeStyle = KAWAII_STROKE;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.ellipse(54, 142, 42, 22, -0.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Legs
  ctx.fillStyle = '#FDE68A';
  for (const lx of [92, 116, 152, 174]) {
    ctx.beginPath();
    ctx.roundRect(lx - 6, 172, 12, 34, 6);
    ctx.fill();
    ctx.stroke();
  }

  // Body
  const bg = ctx.createLinearGradient(75, 118, 190, 190);
  bg.addColorStop(0, '#FEF3C7');
  bg.addColorStop(0.6, '#FDE68A');
  bg.addColorStop(1, '#F59E0B');
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.ellipse(132, 154, 54, 34, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Huge fennec ears
  for (const [ex, tilt] of [
    [164, -0.35],
    [212, 0.28],
  ]) {
    ctx.save();
    ctx.translate(ex, 68);
    ctx.rotate(tilt);
    ctx.fillStyle = '#FDE68A';
    ctx.beginPath();
    ctx.ellipse(0, 0, 22, 48, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#FBCFE8';
    ctx.beginPath();
    ctx.ellipse(0, 4, 12, 32, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Head
  ctx.fillStyle = '#FEF3C7';
  ctx.beginPath();
  ctx.ellipse(194, 112, 42, 34, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  drawKawaiiEye(ctx, 206, 108, 9);
  drawKawaiiBlush(ctx, 200, 124, 9, 5.5);
  ctx.fillStyle = KAWAII_STROKE;
  ctx.beginPath();
  ctx.arc(232, 116, 5, 0, Math.PI * 2);
  ctx.fill();
  drawKawaiiSmile(ctx, 222, 122, 6, 3);

  return Texture.from(c);
}

function buildCamelTexture(): Texture {
  // Chubby baby camel facing +x
  const [c, ctx] = makeCanvas(280, 240);

  // Legs
  ctx.fillStyle = '#F59E0B';
  ctx.strokeStyle = KAWAII_STROKE;
  ctx.lineWidth = 4;
  for (const lx of [84, 108, 150, 174]) {
    ctx.beginPath();
    ctx.roundRect(lx - 8, 168, 16, 46, 8);
    ctx.fill();
    ctx.stroke();
  }

  // Tail
  ctx.beginPath();
  ctx.moveTo(64, 140);
  ctx.quadraticCurveTo(44, 152, 48, 170);
  ctx.stroke();

  // Single cute rounded hump + body
  const bg = ctx.createLinearGradient(65, 80, 195, 190);
  bg.addColorStop(0, '#FDE68A');
  bg.addColorStop(0.55, '#FBBF24');
  bg.addColorStop(1, '#D97706');
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.ellipse(126, 118, 36, 36, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.beginPath();
  ctx.ellipse(130, 150, 66, 38, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Neck + head
  ctx.fillStyle = '#FBBF24';
  ctx.beginPath();
  ctx.ellipse(186, 124, 20, 38, 0.25, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Ear
  ctx.beginPath();
  ctx.ellipse(180, 62, 10, 14, -0.3, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Head
  ctx.fillStyle = '#FDE68A';
  ctx.beginPath();
  ctx.ellipse(206, 86, 38, 30, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  drawKawaiiEye(ctx, 214, 82, 8.5);
  drawKawaiiBlush(ctx, 210, 98, 9, 5.5);
  drawKawaiiSmile(ctx, 228, 94, 6.5, 3);

  return Texture.from(c);
}

function buildDesertLizardTexture(): Texture {
  // Cute sand lizard facing +x
  const [c, ctx] = makeCanvas(280, 170);

  // Curved tail on left
  ctx.fillStyle = '#86EFAC';
  ctx.strokeStyle = KAWAII_STROKE;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(92, 92);
  ctx.quadraticCurveTo(36, 88, 22, 118);
  ctx.quadraticCurveTo(46, 124, 96, 114);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Little legs
  ctx.fillStyle = '#4ADE80';
  for (const [lx, ly] of [
    [104, 126],
    [168, 126],
  ]) {
    ctx.beginPath();
    ctx.roundRect(lx - 8, ly - 10, 16, 26, 8);
    ctx.fill();
    ctx.stroke();
  }

  // Body
  const bg = ctx.createLinearGradient(85, 65, 225, 130);
  bg.addColorStop(0, '#BEF264');
  bg.addColorStop(0.55, '#4ADE80');
  bg.addColorStop(1, '#16A34A');
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.ellipse(142, 98, 58, 28, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Cute spots
  ctx.fillStyle = '#FEF08A';
  for (const [sx, sy, sr] of [
    [118, 88, 6.5],
    [142, 84, 7.5],
    [164, 90, 6],
  ]) {
    ctx.beginPath();
    ctx.arc(sx, sy, sr, 0, Math.PI * 2);
    ctx.fill();
  }

  // Head on +x
  ctx.fillStyle = '#86EFAC';
  ctx.beginPath();
  ctx.ellipse(208, 92, 34, 28, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  drawKawaiiEye(ctx, 216, 86, 8.5);
  drawKawaiiBlush(ctx, 212, 104, 8.5, 5);
  drawKawaiiSmile(ctx, 228, 100, 6, 3);

  return Texture.from(c);
}

function buildDesertHawkTexture(): Texture {
  // Cute desert hawk facing +x
  const [c, ctx] = makeCanvas(260, 200);

  // Tail feathers on left
  ctx.fillStyle = '#C2410C';
  ctx.strokeStyle = KAWAII_STROKE;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.ellipse(46, 114, 34, 14, -0.25, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Body
  const bg = ctx.createLinearGradient(75, 56, 195, 155);
  bg.addColorStop(0, '#FDBA74');
  bg.addColorStop(0.55, '#EA580C');
  bg.addColorStop(1, '#9A3412');
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.ellipse(134, 106, 62, 42, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Cream chest
  ctx.fillStyle = '#FFF7ED';
  ctx.beginPath();
  ctx.ellipse(154, 120, 34, 24, -0.1, 0, Math.PI * 2);
  ctx.fill();

  // Spread wing
  ctx.fillStyle = '#FB923C';
  ctx.beginPath();
  ctx.ellipse(112, 76, 48, 24, -0.32, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Curved yellow beak on +x
  ctx.fillStyle = '#FACC15';
  ctx.beginPath();
  ctx.moveTo(192, 92);
  ctx.quadraticCurveTo(220, 96, 212, 114);
  ctx.lineTo(190, 108);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  drawKawaiiEye(ctx, 174, 92, 9.5);
  drawKawaiiBlush(ctx, 168, 110, 9, 5.5);

  return Texture.from(c);
}

export function createLandSpeciesTextures(): Record<string, Texture> {
  if (cachedLandSpecies) return cachedLandSpecies;
  cachedLandSpecies = {
    'clover-bush': buildCloverBushTexture(),
    rabbit: buildRabbitTexture(),
    deer: buildDeerTexture(),
    butterfly: buildButterflyTexture(),
    fox: buildFoxTexture(),
    bluebird: buildBluebirdTexture(),
    'cactus-fruit': buildCactusFruitTexture(),
    'fennec-fox': buildFennecFoxTexture(),
    camel: buildCamelTexture(),
    'desert-lizard': buildDesertLizardTexture(),
    'desert-hawk': buildDesertHawkTexture(),
  };
  return cachedLandSpecies;
}
