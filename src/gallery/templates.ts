import type { BiomeId } from '../types/world';

export interface ColoringTemplateMeta {
  id: string;
  biomeId: BiomeId;
  nameKo: string;
  speciesId: string;
  emoji: string;
  accentColor: string;
  defaultNickname: string;
  freeDraw?: boolean;
}

export const FREE_DRAW_TEMPLATE_ID = 'tpl-free-draw';

export const FREE_DRAW_TEMPLATE: ColoringTemplateMeta = {
  id: FREE_DRAW_TEMPLATE_ID,
  biomeId: 'ocean',
  nameKo: '자유 그리기',
  speciesId: 'blue-tang',
  emoji: '✏️',
  accentColor: '#1E293B',
  defaultNickname: '내 바다 친구',
  freeDraw: true,
};

export const COLORING_TEMPLATES: ColoringTemplateMeta[] = [
  {
    id: 'tpl-blue-tang',
    biomeId: 'ocean',
    nameKo: '블루탱',
    speciesId: 'blue-tang',
    emoji: '🐠',
    accentColor: '#3B82F6',
    defaultNickname: '내 블루탱',
  },
  {
    id: 'tpl-butterfly-fish',
    biomeId: 'ocean',
    nameKo: '나비고기',
    speciesId: 'butterfly-fish',
    emoji: '🐡',
    accentColor: '#F59E0B',
    defaultNickname: '내 나비고기',
  },
  {
    id: 'tpl-sea-turtle',
    biomeId: 'ocean',
    nameKo: '바다거북',
    speciesId: 'sea-turtle',
    emoji: '🐢',
    accentColor: '#10B981',
    defaultNickname: '내 바다거북',
  },
  {
    id: 'tpl-pufferfish',
    biomeId: 'ocean',
    nameKo: '복어',
    speciesId: 'pufferfish',
    emoji: '🐡',
    accentColor: '#EAB308',
    defaultNickname: '내 복어',
  },
  {
    id: 'tpl-crab',
    biomeId: 'ocean',
    nameKo: '바다 꽃게',
    speciesId: 'crab',
    emoji: '🦀',
    accentColor: '#F97316',
    defaultNickname: '내 꽃게',
  },
  {
    id: 'tpl-clownfish',
    biomeId: 'ocean',
    nameKo: '흰동가리',
    speciesId: 'clownfish',
    emoji: '🐠',
    accentColor: '#FB923C',
    defaultNickname: '내 흰동가리',
  },
  {
    id: 'tpl-jellyfish',
    biomeId: 'ocean',
    nameKo: '해파리',
    speciesId: 'jellyfish',
    emoji: '🪼',
    accentColor: '#C084FC',
    defaultNickname: '내 해파리',
  },
  {
    id: 'tpl-octopus',
    biomeId: 'ocean',
    nameKo: '아기 문어',
    speciesId: 'octopus',
    emoji: '🐙',
    accentColor: '#F472B6',
    defaultNickname: '내 문어',
  },
  {
    id: 'tpl-seahorse',
    biomeId: 'ocean',
    nameKo: '해마',
    speciesId: 'seahorse',
    emoji: '🐴',
    accentColor: '#FBBF24',
    defaultNickname: '내 해마',
  },
  {
    id: 'tpl-baby-dolphin',
    biomeId: 'ocean',
    nameKo: '아기 돌고래',
    speciesId: 'baby-dolphin',
    emoji: '🐬',
    accentColor: '#38BDF8',
    defaultNickname: '내 돌고래',
  },
  {
    id: 'tpl-manta-ray',
    biomeId: 'ocean',
    nameKo: '만타가오리',
    speciesId: 'manta-ray',
    emoji: '🦈',
    accentColor: '#64748B',
    defaultNickname: '내 가오리',
  },
  {
    id: 'tpl-moorish-idol',
    biomeId: 'ocean',
    nameKo: '깃대돔',
    speciesId: 'moorish-idol',
    emoji: '🐠',
    accentColor: '#FACC15',
    defaultNickname: '내 깃대돔',
  },
  {
    id: 'tpl-hermit-crab',
    biomeId: 'ocean',
    nameKo: '소라게',
    speciesId: 'hermit-crab',
    emoji: '🐚',
    accentColor: '#FB7185',
    defaultNickname: '내 소라게',
  },
];

export interface TemplateLayers {
  outlineCanvas: HTMLCanvasElement;
  maskData: Uint8Array;
  width: number;
  height: number;
  freeDraw?: boolean;
}

export function createFreeDrawLayers(size = 512): TemplateLayers {
  const [outlineCanvas] = createCanvas(size);
  const maskData = new Uint8Array(size * size);
  maskData.fill(1);
  return {
    outlineCanvas,
    maskData,
    width: size,
    height: size,
    freeDraw: true,
  };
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

function drawTemplateRabbit(
  maskCtx: CanvasRenderingContext2D,
  outCtx: CanvasRenderingContext2D,
  s: number,
): void {
  const lw = 7.5 * s;
  // Region 1: Fluffy cotton tail
  paintRegion(maskCtx, outCtx, 1, (c) => {
    c.beginPath();
    c.arc(108 * s, 304 * s, 38 * s, 0, Math.PI * 2);
  }, lw);
  // Region 2: Back long ear
  paintRegion(maskCtx, outCtx, 2, (c) => {
    c.beginPath();
    c.ellipse(276 * s, 118 * s, 26 * s, 72 * s, -0.22, 0, Math.PI * 2);
  }, lw);
  // Region 3: Plump rounded body
  paintRegion(maskCtx, outCtx, 3, (c) => {
    c.beginPath();
    c.ellipse(222 * s, 314 * s, 118 * s, 88 * s, 0, 0, Math.PI * 2);
  }, lw);
  // Region 4: Front feet
  paintRegion(maskCtx, outCtx, 4, (c) => {
    c.beginPath();
    c.ellipse(166 * s, 392 * s, 34 * s, 22 * s, 0, 0, Math.PI * 2);
  }, lw);
  paintRegion(maskCtx, outCtx, 4, (c) => {
    c.beginPath();
    c.ellipse(298 * s, 392 * s, 34 * s, 22 * s, 0, 0, Math.PI * 2);
  }, lw);
  // Region 5: Round head
  paintRegion(maskCtx, outCtx, 5, (c) => {
    c.beginPath();
    c.ellipse(330 * s, 236 * s, 86 * s, 78 * s, 0, 0, Math.PI * 2);
  }, lw);
  // Region 6: Front long ear + inner ear
  paintRegion(maskCtx, outCtx, 6, (c) => {
    c.beginPath();
    c.ellipse(326 * s, 116 * s, 28 * s, 76 * s, 0.14, 0, Math.PI * 2);
  }, lw);
  drawFaceDetails(outCtx, s, 366, 224, 13, 384, 246);
}

function drawTemplateDeer(
  maskCtx: CanvasRenderingContext2D,
  outCtx: CanvasRenderingContext2D,
  s: number,
): void {
  const lw = 7.5 * s;
  // Region 1: Legs
  for (const lx of [154, 198, 286, 330]) {
    paintRegion(maskCtx, outCtx, 1, (c) => {
      c.beginPath();
      c.roundRect((lx - 14) * s, 326 * s, 28 * s, 96 * s, 12 * s);
    }, lw);
  }
  // Region 2: Tail
  paintRegion(maskCtx, outCtx, 2, (c) => {
    c.beginPath();
    c.ellipse(104 * s, 272 * s, 30 * s, 18 * s, -0.45, 0, Math.PI * 2);
  }, lw);
  // Region 3: Body
  paintRegion(maskCtx, outCtx, 3, (c) => {
    c.beginPath();
    c.ellipse(238 * s, 294 * s, 124 * s, 72 * s, 0, 0, Math.PI * 2);
  }, lw);
  // Region 4: Cute fawn spots on back
  for (const [sx, sy, sr] of [[190, 268, 16], [234, 256, 18], [274, 274, 15]]) {
    paintRegion(maskCtx, outCtx, 4, (c) => {
      c.beginPath();
      c.arc(sx * s, sy * s, sr * s, 0, Math.PI * 2);
    }, lw * 0.7);
  }
  // Region 5: Neck & Head
  paintRegion(maskCtx, outCtx, 5, (c) => {
    c.beginPath();
    c.ellipse(344 * s, 196 * s, 72 * s, 64 * s, 0, 0, Math.PI * 2);
  }, lw);
  // Region 6: Cute antlers
  paintRegion(maskCtx, outCtx, 6, (c) => {
    c.beginPath();
    c.roundRect(310 * s, 86 * s, 18 * s, 66 * s, 8 * s);
  }, lw);
  paintRegion(maskCtx, outCtx, 6, (c) => {
    c.beginPath();
    c.roundRect(356 * s, 86 * s, 18 * s, 66 * s, 8 * s);
  }, lw);
  drawFaceDetails(outCtx, s, 376, 188, 12, 392, 206);
}

function drawTemplateFox(
  maskCtx: CanvasRenderingContext2D,
  outCtx: CanvasRenderingContext2D,
  s: number,
): void {
  const lw = 7.5 * s;
  // Region 1: Big fluffy tail
  paintRegion(maskCtx, outCtx, 1, (c) => {
    c.beginPath();
    c.ellipse(116 * s, 292 * s, 78 * s, 44 * s, -0.32, 0, Math.PI * 2);
  }, lw);
  // Region 2: Tail tip
  paintRegion(maskCtx, outCtx, 2, (c) => {
    c.beginPath();
    c.arc(62 * s, 272 * s, 32 * s, 0, Math.PI * 2);
  }, lw);
  // Region 3: Body
  paintRegion(maskCtx, outCtx, 3, (c) => {
    c.beginPath();
    c.ellipse(244 * s, 316 * s, 108 * s, 76 * s, 0, 0, Math.PI * 2);
  }, lw);
  // Region 4: Pointy cute ears
  paintRegion(maskCtx, outCtx, 4, (c) => {
    c.beginPath();
    c.moveTo(276 * s, 190 * s);
    c.lineTo(298 * s, 108 * s);
    c.lineTo(344 * s, 174 * s);
    c.closePath();
  }, lw);
  paintRegion(maskCtx, outCtx, 4, (c) => {
    c.beginPath();
    c.moveTo(340 * s, 174 * s);
    c.lineTo(382 * s, 112 * s);
    c.lineTo(398 * s, 196 * s);
    c.closePath();
  }, lw);
  // Region 5: Chubby fox head
  paintRegion(maskCtx, outCtx, 5, (c) => {
    c.beginPath();
    c.ellipse(342 * s, 232 * s, 84 * s, 68 * s, 0, 0, Math.PI * 2);
  }, lw);
  // Region 6: Cream tummy / cheek patch
  paintRegion(maskCtx, outCtx, 6, (c) => {
    c.beginPath();
    c.ellipse(358 * s, 260 * s, 56 * s, 34 * s, 0, 0, Math.PI * 2);
  }, lw * 0.8);
  drawFaceDetails(outCtx, s, 372, 220, 12, 392, 240);
}

function drawTemplateButterfly(
  maskCtx: CanvasRenderingContext2D,
  outCtx: CanvasRenderingContext2D,
  s: number,
): void {
  const lw = 7.5 * s;
  // Region 1: Upper wings
  paintRegion(maskCtx, outCtx, 1, (c) => {
    c.beginPath();
    c.ellipse(154 * s, 194 * s, 104 * s, 78 * s, -0.35, 0, Math.PI * 2);
  }, lw);
  paintRegion(maskCtx, outCtx, 1, (c) => {
    c.beginPath();
    c.ellipse(358 * s, 194 * s, 104 * s, 78 * s, 0.35, 0, Math.PI * 2);
  }, lw);
  // Region 2: Lower wings
  paintRegion(maskCtx, outCtx, 2, (c) => {
    c.beginPath();
    c.ellipse(174 * s, 326 * s, 76 * s, 64 * s, 0.28, 0, Math.PI * 2);
  }, lw);
  paintRegion(maskCtx, outCtx, 2, (c) => {
    c.beginPath();
    c.ellipse(338 * s, 326 * s, 76 * s, 64 * s, -0.28, 0, Math.PI * 2);
  }, lw);
  // Region 3: Wing decorative dots
  paintRegion(maskCtx, outCtx, 3, (c) => {
    c.beginPath();
    c.arc(146 * s, 186 * s, 30 * s, 0, Math.PI * 2);
  }, lw * 0.8);
  paintRegion(maskCtx, outCtx, 3, (c) => {
    c.beginPath();
    c.arc(366 * s, 186 * s, 30 * s, 0, Math.PI * 2);
  }, lw * 0.8);
  // Region 4: Chubby body
  paintRegion(maskCtx, outCtx, 4, (c) => {
    c.beginPath();
    c.ellipse(256 * s, 274 * s, 34 * s, 96 * s, 0, 0, Math.PI * 2);
  }, lw);
  // Region 5: Round head
  paintRegion(maskCtx, outCtx, 5, (c) => {
    c.beginPath();
    c.arc(256 * s, 162 * s, 42 * s, 0, Math.PI * 2);
  }, lw);
  drawFaceDetails(outCtx, s, 240, 158, 9, 256, 174);
  drawFaceDetails(outCtx, s, 272, 158, 9, 256, 174);
}

function drawTemplateCamel(
  maskCtx: CanvasRenderingContext2D,
  outCtx: CanvasRenderingContext2D,
  s: number,
): void {
  const lw = 7.5 * s;
  // Region 1: Legs
  for (const lx of [166, 214, 286, 330]) {
    paintRegion(maskCtx, outCtx, 1, (c) => {
      c.beginPath();
      c.ellipse(lx * s, 368 * s, 15 * s, 58 * s, 0, 0, Math.PI * 2);
    }, lw);
  }
  // Region 2: Tail
  paintRegion(maskCtx, outCtx, 2, (c) => {
    c.beginPath();
    c.ellipse(116 * s, 284 * s, 24 * s, 14 * s, -0.5, 0, Math.PI * 2);
  }, lw);
  // Region 3: Hump
  paintRegion(maskCtx, outCtx, 3, (c) => {
    c.beginPath();
    c.ellipse(244 * s, 188 * s, 68 * s, 66 * s, 0, 0, Math.PI * 2);
  }, lw);
  // Region 4: Body
  paintRegion(maskCtx, outCtx, 4, (c) => {
    c.beginPath();
    c.ellipse(246 * s, 272 * s, 118 * s, 68 * s, 0, 0, Math.PI * 2);
  }, lw);
  // Region 5: Neck + Head
  paintRegion(maskCtx, outCtx, 5, (c) => {
    c.beginPath();
    c.ellipse(362 * s, 224 * s, 32 * s, 62 * s, 0.25, 0, Math.PI * 2);
  }, lw);
  paintRegion(maskCtx, outCtx, 5, (c) => {
    c.beginPath();
    c.ellipse(394 * s, 166 * s, 54 * s, 40 * s, 0.08, 0, Math.PI * 2);
  }, lw);
  // Region 6: Ear
  paintRegion(maskCtx, outCtx, 6, (c) => {
    c.beginPath();
    c.ellipse(358 * s, 126 * s, 14 * s, 22 * s, -0.3, 0, Math.PI * 2);
  }, lw);
  drawFaceDetails(outCtx, s, 406, 158, 12, 424, 178);
}

function drawTemplateFennecFox(
  maskCtx: CanvasRenderingContext2D,
  outCtx: CanvasRenderingContext2D,
  s: number,
): void {
  const lw = 7.5 * s;
  // Region 1: Huge fluffy tail
  paintRegion(maskCtx, outCtx, 1, (c) => {
    c.beginPath();
    c.ellipse(128 * s, 314 * s, 82 * s, 44 * s, -0.35, 0, Math.PI * 2);
  }, lw);
  // Region 2: Body
  paintRegion(maskCtx, outCtx, 2, (c) => {
    c.beginPath();
    c.ellipse(246 * s, 324 * s, 92 * s, 64 * s, 0, 0, Math.PI * 2);
  }, lw);
  // Region 3: Oversized fennec ears
  paintRegion(maskCtx, outCtx, 3, (c) => {
    c.beginPath();
    c.moveTo(252 * s, 198 * s);
    c.quadraticCurveTo(186 * s, 72 * s, 242 * s, 68 * s);
    c.quadraticCurveTo(294 * s, 108 * s, 304 * s, 186 * s);
    c.closePath();
  }, lw);
  paintRegion(maskCtx, outCtx, 3, (c) => {
    c.beginPath();
    c.moveTo(336 * s, 184 * s);
    c.quadraticCurveTo(384 * s, 72 * s, 434 * s, 88 * s);
    c.quadraticCurveTo(426 * s, 162 * s, 378 * s, 206 * s);
    c.closePath();
  }, lw);
  // Region 4: Head
  paintRegion(maskCtx, outCtx, 4, (c) => {
    c.beginPath();
    c.ellipse(326 * s, 224 * s, 76 * s, 62 * s, 0, 0, Math.PI * 2);
  }, lw);
  // Region 5: Paws
  for (const px of [212, 296]) {
    paintRegion(maskCtx, outCtx, 5, (c) => {
      c.beginPath();
      c.ellipse(px * s, 396 * s, 26 * s, 18 * s, 0, 0, Math.PI * 2);
    }, lw);
  }
  drawFaceDetails(outCtx, s, 350, 216, 14, 372, 238);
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
    case 'tpl-rabbit':
      drawTemplateRabbit(maskCtx, outCtx, s);
      break;
    case 'tpl-deer':
      drawTemplateDeer(maskCtx, outCtx, s);
      break;
    case 'tpl-fox':
      drawTemplateFox(maskCtx, outCtx, s);
      break;
    case 'tpl-butterfly':
      drawTemplateButterfly(maskCtx, outCtx, s);
      break;
    case 'tpl-camel':
      drawTemplateCamel(maskCtx, outCtx, s);
      break;
    case 'tpl-fennec-fox':
      drawTemplateFennecFox(maskCtx, outCtx, s);
      break;
    case 'tpl-clownfish':
    case 'tpl-jellyfish':
    case 'tpl-octopus':
    case 'tpl-seahorse':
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

const ASSET_TEMPLATE_SPECIES = new Set([
  'sea-turtle',
  'baby-whale',
  'blue-tang',
  'butterfly-fish',
  'school-fish',
  'clownfish',
  'crab',
  'jellyfish',
  'pufferfish',
  'octopus',
  'seahorse',
  'baby-dolphin',
  'manta-ray',
  'moorish-idol',
  'hermit-crab',
  'clover-bush',
  'deer',
]);

const templateLayersCache = new Map<string, TemplateLayers>();

export function hasAssetTemplate(templateId: string): boolean {
  const meta = COLORING_TEMPLATES.find((t) => t.id === templateId);
  return Boolean(meta && ASSET_TEMPLATE_SPECIES.has(meta.speciesId));
}

export function getCachedTemplateLayers(templateId: string, size = 512): TemplateLayers | null {
  return templateLayersCache.get(`${templateId}:${size}`) ?? null;
}

function loadImageEl(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = url;
  });
}

/**
 * Loads pixel-exact kawaii coloring outline & region-ID mask extracted from the
 * real creature sprite PNG when available, falling back to procedural layers.
 */
export async function loadTemplateLayersAsync(
  templateId: string,
  size = 512,
): Promise<TemplateLayers> {
  const cacheKey = `${templateId}:${size}`;
  const cached = templateLayersCache.get(cacheKey);
  if (cached) return cached;

  const meta = COLORING_TEMPLATES.find((t) => t.id === templateId);
  if (!meta || !ASSET_TEMPLATE_SPECIES.has(meta.speciesId) || typeof Image === 'undefined') {
    return renderTemplateLayers(templateId, size);
  }

  const base = import.meta.env.BASE_URL ?? '/';
  try {
    const [outImg, maskImg] = await Promise.all([
      loadImageEl(`${base}assets/templates/${meta.speciesId}-outline.png`),
      loadImageEl(`${base}assets/templates/${meta.speciesId}-mask.png`),
    ]);

    const [outlineCanvas, outCtx] = createCanvas(size);
    const [, maskCtx] = createCanvas(size);
    if (!outCtx || !maskCtx) {
      return renderTemplateLayers(templateId, size);
    }

    outCtx.clearRect(0, 0, size, size);
    outCtx.drawImage(outImg, 0, 0, size, size);

    maskCtx.imageSmoothingEnabled = false;
    maskCtx.clearRect(0, 0, size, size);
    maskCtx.drawImage(maskImg, 0, 0, size, size);
    const imgData = maskCtx.getImageData(0, 0, size, size).data;
    const maskData = new Uint8Array(size * size);
    for (let i = 0; i < maskData.length; i++) {
      const off = i * 4;
      maskData[i] = imgData[off + 3] > 64 ? imgData[off] : 0;
    }

    const result: TemplateLayers = { outlineCanvas, maskData, width: size, height: size };
    templateLayersCache.set(cacheKey, result);
    return result;
  } catch {
    return renderTemplateLayers(templateId, size);
  }
}
