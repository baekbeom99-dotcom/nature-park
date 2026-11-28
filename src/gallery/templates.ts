export interface ColoringTemplateMeta {
  id: string;
  nameKo: string;
  speciesId: string;
  emoji: string;
  accentColor: string;
  defaultNickname: string;
}

export const COLORING_TEMPLATES: ColoringTemplateMeta[] = [
  {
    id: 'tpl-blue-tang',
    nameKo: '블루탱',
    speciesId: 'blue-tang',
    emoji: '🐠',
    accentColor: '#3B82F6',
    defaultNickname: '내 블루탱',
  },
  {
    id: 'tpl-butterfly-fish',
    nameKo: '나비고기',
    speciesId: 'butterfly-fish',
    emoji: '🐡',
    accentColor: '#F59E0B',
    defaultNickname: '내 나비고기',
  },
  {
    id: 'tpl-sea-turtle',
    nameKo: '바다거북',
    speciesId: 'sea-turtle',
    emoji: '🐢',
    accentColor: '#10B981',
    defaultNickname: '내 바다거북',
  },
  {
    id: 'tpl-pufferfish',
    nameKo: '복어',
    speciesId: 'pufferfish',
    emoji: '🐡',
    accentColor: '#EAB308',
    defaultNickname: '내 복어',
  },
  {
    id: 'tpl-baby-whale',
    nameKo: '아기 고래',
    speciesId: 'baby-whale',
    emoji: '🐳',
    accentColor: '#60A5FA',
    defaultNickname: '내 아기 고래',
  },
  {
    id: 'tpl-crab',
    nameKo: '바다 꽃게',
    speciesId: 'crab',
    emoji: '🦀',
    accentColor: '#F97316',
    defaultNickname: '내 꽃게',
  },
];

export interface TemplateLayers {
  outlineCanvas: HTMLCanvasElement;
  maskData: Uint8Array;
  width: number;
  height: number;
}

const OUTLINE_COLOR = '#2C2238';

function createCanvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D | null] {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
  }
  return [c, ctx];
}

function regionColor(regionId: number): string {
  // Encode regionId (1..255) in the red channel so maskData[i] = R.
  return `rgb(${regionId}, 0, 0)`;
}

/**
 * Draws a region shape onto both the mask canvas (flat region ID, no AA blur issues
 * via alpha threshold) and the outline canvas (clean kawaii #2C2238 stroke).
 */
function paintRegion(
  maskCtx: CanvasRenderingContext2D,
  outCtx: CanvasRenderingContext2D,
  regionId: number,
  trace: (ctx: CanvasRenderingContext2D) => void,
  lineWidth: number,
): void {
  maskCtx.save();
  maskCtx.fillStyle = regionColor(regionId);
  trace(maskCtx);
  maskCtx.fill();
  maskCtx.restore();

  outCtx.save();
  outCtx.strokeStyle = OUTLINE_COLOR;
  outCtx.lineWidth = lineWidth;
  trace(outCtx);
  outCtx.stroke();
  outCtx.restore();
}

function drawFaceDetails(outCtx: CanvasRenderingContext2D, s: number, eyeX: number, eyeY: number, r: number, smileX: number, smileY: number): void {
  outCtx.save();
  outCtx.fillStyle = OUTLINE_COLOR;
  outCtx.beginPath();
  outCtx.arc(eyeX * s, eyeY * s, r * s, 0, Math.PI * 2);
  outCtx.fill();

  outCtx.fillStyle = '#FFFFFF';
  outCtx.beginPath();
  outCtx.arc((eyeX - r * 0.28) * s, (eyeY - r * 0.28) * s, r * 0.36 * s, 0, Math.PI * 2);
  outCtx.fill();

  outCtx.strokeStyle = OUTLINE_COLOR;
  outCtx.lineWidth = Math.max(2, 4.5 * s);
  outCtx.beginPath();
  outCtx.arc(smileX * s, smileY * s, 9 * s, 0.15 * Math.PI, 0.85 * Math.PI);
  outCtx.stroke();
  outCtx.restore();
}

function drawTemplateBlueTang(maskCtx: CanvasRenderingContext2D, outCtx: CanvasRenderingContext2D, s: number): void {
  const lw = Math.max(2, 6 * s);
  // 1: Tail fin
  paintRegion(maskCtx, outCtx, 1, (c) => {
    c.beginPath();
    c.moveTo(118 * s, 256 * s);
    c.bezierCurveTo(64 * s, 184 * s, 44 * s, 198 * s, 68 * s, 256 * s);
    c.bezierCurveTo(44 * s, 314 * s, 64 * s, 328 * s, 118 * s, 256 * s);
    c.closePath();
  }, lw);
  // 2: Dorsal fin
  paintRegion(maskCtx, outCtx, 2, (c) => {
    c.beginPath();
    c.moveTo(174 * s, 174 * s);
    c.bezierCurveTo(212 * s, 118 * s, 310 * s, 118 * s, 344 * s, 168 * s);
    c.closePath();
  }, lw);
  // 3: Main body
  paintRegion(maskCtx, outCtx, 3, (c) => {
    c.beginPath();
    c.ellipse(280 * s, 256 * s, 162 * s, 108 * s, 0, 0, Math.PI * 2);
  }, lw);
  // 4: Belly band
  paintRegion(maskCtx, outCtx, 4, (c) => {
    c.beginPath();
    c.ellipse(294 * s, 318 * s, 108 * s, 38 * s, 0, 0, Math.PI * 2);
  }, lw);
  // 5: Side pectoral fin
  paintRegion(maskCtx, outCtx, 5, (c) => {
    c.beginPath();
    c.ellipse(274 * s, 286 * s, 36 * s, 22 * s, -0.3, 0, Math.PI * 2);
  }, lw);
  drawFaceDetails(outCtx, s, 376, 232, 16, 404, 252);
}

function drawTemplateButterflyFish(maskCtx: CanvasRenderingContext2D, outCtx: CanvasRenderingContext2D, s: number): void {
  const lw = Math.max(2, 6 * s);
  // 1: Tail
  paintRegion(maskCtx, outCtx, 1, (c) => {
    c.beginPath();
    c.moveTo(114 * s, 256 * s);
    c.bezierCurveTo(64 * s, 196 * s, 52 * s, 214 * s, 74 * s, 256 * s);
    c.bezierCurveTo(52 * s, 298 * s, 64 * s, 316 * s, 114 * s, 256 * s);
    c.closePath();
  }, lw);
  // 2: Top & bottom fins
  paintRegion(maskCtx, outCtx, 2, (c) => {
    c.beginPath();
    c.moveTo(188 * s, 154 * s);
    c.bezierCurveTo(222 * s, 96 * s, 310 * s, 96 * s, 326 * s, 154 * s);
    c.closePath();
  }, lw);
  // 3: Round body
  paintRegion(maskCtx, outCtx, 3, (c) => {
    c.beginPath();
    c.moveTo(114 * s, 256 * s);
    c.bezierCurveTo(132 * s, 124 * s, 372 * s, 120 * s, 434 * s, 248 * s);
    c.bezierCurveTo(454 * s, 260 * s, 454 * s, 276 * s, 424 * s, 286 * s);
    c.bezierCurveTo(366 * s, 386 * s, 136 * s, 386 * s, 114 * s, 256 * s);
    c.closePath();
  }, lw);
  // 4: Vertical stripe 1
  paintRegion(maskCtx, outCtx, 4, (c) => {
    c.beginPath();
    c.ellipse(216 * s, 258 * s, 24 * s, 92 * s, 0, 0, Math.PI * 2);
  }, lw);
  // 5: Vertical stripe 2
  paintRegion(maskCtx, outCtx, 5, (c) => {
    c.beginPath();
    c.ellipse(308 * s, 256 * s, 24 * s, 98 * s, 0, 0, Math.PI * 2);
  }, lw);
  // 6: Side fin
  paintRegion(maskCtx, outCtx, 6, (c) => {
    c.beginPath();
    c.ellipse(276 * s, 288 * s, 30 * s, 20 * s, -0.35, 0, Math.PI * 2);
  }, lw);
  drawFaceDetails(outCtx, s, 380, 240, 15, 408, 260);
}

function drawTemplateSeaTurtle(maskCtx: CanvasRenderingContext2D, outCtx: CanvasRenderingContext2D, s: number): void {
  const lw = Math.max(2, 6 * s);
  // 1: Back flippers
  paintRegion(maskCtx, outCtx, 1, (c) => {
    c.beginPath();
    c.ellipse(116 * s, 332 * s, 36 * s, 22 * s, -0.45, 0, Math.PI * 2);
  }, lw);
  // 2: Head
  paintRegion(maskCtx, outCtx, 2, (c) => {
    c.beginPath();
    c.ellipse(408 * s, 238 * s, 60 * s, 50 * s, 0.1, 0, Math.PI * 2);
  }, lw);
  // 3: Belly
  paintRegion(maskCtx, outCtx, 3, (c) => {
    c.beginPath();
    c.ellipse(244 * s, 304 * s, 128 * s, 36 * s, 0, 0, Math.PI * 2);
  }, lw);
  // 4: Shell
  paintRegion(maskCtx, outCtx, 4, (c) => {
    c.beginPath();
    c.moveTo(108 * s, 294 * s);
    c.bezierCurveTo(124 * s, 146 * s, 344 * s, 142 * s, 368 * s, 286 * s);
    c.quadraticCurveTo(238 * s, 314 * s, 108 * s, 294 * s);
    c.closePath();
  }, lw);
  // 5: Shell center star/hexagon
  paintRegion(maskCtx, outCtx, 5, (c) => {
    c.beginPath();
    c.ellipse(238 * s, 232 * s, 46 * s, 36 * s, 0, 0, Math.PI * 2);
  }, lw);
  // 6: Front wing flipper
  paintRegion(maskCtx, outCtx, 6, (c) => {
    c.beginPath();
    c.ellipse(308 * s, 342 * s, 34 * s, 62 * s, 0.35, 0, Math.PI * 2);
  }, lw);
  drawFaceDetails(outCtx, s, 424, 224, 14, 444, 244);
}

function drawTemplatePufferfish(maskCtx: CanvasRenderingContext2D, outCtx: CanvasRenderingContext2D, s: number): void {
  const lw = Math.max(2, 6 * s);
  // 1: Tail
  paintRegion(maskCtx, outCtx, 1, (c) => {
    c.beginPath();
    c.ellipse(90 * s, 256 * s, 38 * s, 34 * s, 0, 0, Math.PI * 2);
  }, lw);
  // 2: Top fin
  paintRegion(maskCtx, outCtx, 2, (c) => {
    c.beginPath();
    c.ellipse(248 * s, 122 * s, 28 * s, 30 * s, 0.2, 0, Math.PI * 2);
  }, lw);
  // 3: Main round body
  paintRegion(maskCtx, outCtx, 3, (c) => {
    c.beginPath();
    c.ellipse(274 * s, 256 * s, 146 * s, 128 * s, 0, 0, Math.PI * 2);
  }, lw);
  // 4: Belly
  paintRegion(maskCtx, outCtx, 4, (c) => {
    c.beginPath();
    c.ellipse(282 * s, 326 * s, 114 * s, 52 * s, 0, 0, Math.PI * 2);
  }, lw);
  // 5: Side fin
  paintRegion(maskCtx, outCtx, 5, (c) => {
    c.beginPath();
    c.ellipse(268 * s, 294 * s, 30 * s, 20 * s, -0.2, 0, Math.PI * 2);
  }, lw);
  drawFaceDetails(outCtx, s, 356, 232, 17, 388, 254);
}

function drawTemplateBabyWhale(maskCtx: CanvasRenderingContext2D, outCtx: CanvasRenderingContext2D, s: number): void {
  const lw = Math.max(2, 6 * s);
  // 1: Tail fluke
  paintRegion(maskCtx, outCtx, 1, (c) => {
    c.beginPath();
    c.moveTo(108 * s, 256 * s);
    c.bezierCurveTo(60 * s, 196 * s, 42 * s, 204 * s, 66 * s, 256 * s);
    c.bezierCurveTo(42 * s, 308 * s, 60 * s, 316 * s, 108 * s, 256 * s);
    c.closePath();
  }, lw);
  // 2: Water spout droplets
  paintRegion(maskCtx, outCtx, 2, (c) => {
    c.beginPath();
    c.ellipse(294 * s, 114 * s, 14 * s, 22 * s, -0.3, 0, Math.PI * 2);
    c.moveTo(342 * s, 112 * s);
    c.ellipse(328 * s, 112 * s, 14 * s, 22 * s, 0.3, 0, Math.PI * 2);
  }, lw);
  // 3: Main whale body
  paintRegion(maskCtx, outCtx, 3, (c) => {
    c.beginPath();
    c.moveTo(98 * s, 260 * s);
    c.bezierCurveTo(118 * s, 152 * s, 412 * s, 134 * s, 448 * s, 256 * s);
    c.bezierCurveTo(458 * s, 330 * s, 388 * s, 356 * s, 270 * s, 350 * s);
    c.bezierCurveTo(176 * s, 344 * s, 112 * s, 304 * s, 98 * s, 260 * s);
    c.closePath();
  }, lw);
  // 4: Belly
  paintRegion(maskCtx, outCtx, 4, (c) => {
    c.beginPath();
    c.ellipse(308 * s, 332 * s, 128 * s, 42 * s, -0.04, 0, Math.PI * 2);
  }, lw);
  // 5: Flipper
  paintRegion(maskCtx, outCtx, 5, (c) => {
    c.beginPath();
    c.ellipse(294 * s, 326 * s, 40 * s, 22 * s, 0.35, 0, Math.PI * 2);
  }, lw);
  drawFaceDetails(outCtx, s, 386, 246, 16, 416, 268);
}

function drawTemplateCrab(maskCtx: CanvasRenderingContext2D, outCtx: CanvasRenderingContext2D, s: number): void {
  const lw = Math.max(2, 6 * s);
  // 1: Left & right claws
  paintRegion(maskCtx, outCtx, 1, (c) => {
    c.beginPath();
    c.ellipse(122 * s, 174 * s, 44 * s, 38 * s, -0.4, 0, Math.PI * 2);
    c.moveTo(434 * s, 174 * s);
    c.ellipse(390 * s, 174 * s, 44 * s, 38 * s, 0.4, 0, Math.PI * 2);
  }, lw);
  // 2: Legs
  paintRegion(maskCtx, outCtx, 2, (c) => {
    c.beginPath();
    c.ellipse(116 * s, 328 * s, 34 * s, 16 * s, -0.3, 0, Math.PI * 2);
    c.moveTo(166 * s, 360 * s);
    c.ellipse(134 * s, 360 * s, 32 * s, 15 * s, -0.5, 0, Math.PI * 2);
    c.moveTo(430 * s, 328 * s);
    c.ellipse(396 * s, 328 * s, 34 * s, 16 * s, 0.3, 0, Math.PI * 2);
    c.moveTo(410 * s, 360 * s);
    c.ellipse(378 * s, 360 * s, 32 * s, 15 * s, 0.5, 0, Math.PI * 2);
  }, lw);
  // 3: Main shell
  paintRegion(maskCtx, outCtx, 3, (c) => {
    c.beginPath();
    c.ellipse(256 * s, 274 * s, 134 * s, 96 * s, 0, 0, Math.PI * 2);
  }, lw);
  // 4: Belly patch
  paintRegion(maskCtx, outCtx, 4, (c) => {
    c.beginPath();
    c.ellipse(256 * s, 322 * s, 86 * s, 42 * s, 0, 0, Math.PI * 2);
  }, lw);
  drawFaceDetails(outCtx, s, 212, 248, 14, 256, 266);
  drawFaceDetails(outCtx, s, 300, 248, 14, 256, 266);
}

export function renderTemplateLayers(templateId: string, size = 512): TemplateLayers {
  const [, maskCtx] = createCanvas(size);
  const [outlineCanvas, outCtx] = createCanvas(size);
  if (!maskCtx || !outCtx) {
    return { outlineCanvas, maskData: new Uint8Array(size * size), width: size, height: size };
  }
  const s = size / 512;

  switch (templateId) {
    case 'tpl-butterfly-fish':
      drawTemplateButterflyFish(maskCtx, outCtx, s);
      break;
    case 'tpl-sea-turtle':
      drawTemplateSeaTurtle(maskCtx, outCtx, s);
      break;
    case 'tpl-pufferfish':
      drawTemplatePufferfish(maskCtx, outCtx, s);
      break;
    case 'tpl-baby-whale':
      drawTemplateBabyWhale(maskCtx, outCtx, s);
      break;
    case 'tpl-crab':
      drawTemplateCrab(maskCtx, outCtx, s);
      break;
    case 'tpl-blue-tang':
    default:
      drawTemplateBlueTang(maskCtx, outCtx, s);
      break;
  }

  const img = maskCtx.getImageData(0, 0, size, size);
  const maskData = new Uint8Array(size * size);
  for (let i = 0; i < maskData.length; i++) {
    const off = i * 4;
    maskData[i] = img.data[off + 3] > 64 ? img.data[off] : 0;
  }

  return { outlineCanvas, maskData, width: size, height: size };
}
