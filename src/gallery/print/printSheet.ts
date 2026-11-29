import { COLORING_TEMPLATES, loadTemplateLayersAsync, renderTemplateLayers, type TemplateLayers } from '../templates';
import { CORNER_MARKER_IDS, drawFiducialMarker } from '../scan/fiducial';

export const A4_SHEET_WIDTH = 1240;
export const A4_SHEET_HEIGHT = 1754;
/** Square coloring region inside the 4 corner fiducial markers (shared with scanProcessor). */
export const A4_SCAN_RECT = { x: 160, y: 260, size: 920 } as const;
export const A4_MARKER_SIZE = 96;
export const A4_MARKER_INSET = 48;

const BIOME_TITLE_KO: Record<string, string> = {
  ocean: '바닷속 친구들',
  grassland: '푸른 초원 친구들',
  desert: '황금 사막 친구들',
};

function composePrintableSheet(templateId: string, layers: TemplateLayers): HTMLCanvasElement {
  const meta = COLORING_TEMPLATES.find((t) => t.id === templateId) ?? COLORING_TEMPLATES[0];
  const canvas = document.createElement('canvas');
  canvas.width = A4_SHEET_WIDTH;
  canvas.height = A4_SHEET_HEIGHT;

  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  // Clean white paper background
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, A4_SHEET_WIDTH, A4_SHEET_HEIGHT);

  // Subtle dashed border around the square scan area
  ctx.save();
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 3;
  ctx.setLineDash([12, 10]);
  ctx.strokeRect(A4_SCAN_RECT.x, A4_SCAN_RECT.y, A4_SCAN_RECT.size, A4_SCAN_RECT.size);
  ctx.restore();

  // 4 corner fiducial markers aligned just outside A4_SCAN_RECT
  const mSize = A4_MARKER_SIZE;
  const leftX = A4_SCAN_RECT.x - mSize - 16;
  const rightX = A4_SCAN_RECT.x + A4_SCAN_RECT.size + 16;
  const topY = A4_SCAN_RECT.y - mSize - 16;
  const botY = A4_SCAN_RECT.y + A4_SCAN_RECT.size + 16;

  drawFiducialMarker(ctx, CORNER_MARKER_IDS[0], leftX, topY, mSize);
  drawFiducialMarker(ctx, CORNER_MARKER_IDS[1], rightX, topY, mSize);
  drawFiducialMarker(ctx, CORNER_MARKER_IDS[2], rightX, botY, mSize);
  drawFiducialMarker(ctx, CORNER_MARKER_IDS[3], leftX, botY, mSize);

  // Header title & instructions
  const biomeTitle = BIOME_TITLE_KO[meta.biomeId] ?? '자연 친구들';
  ctx.fillStyle = '#1E293B';
  ctx.font = 'bold 44px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(`Nature Park ${biomeTitle} — ${meta.nameKo}`, A4_SHEET_WIDTH / 2, 102);

  ctx.fillStyle = '#64748B';
  ctx.font = '24px sans-serif';
  ctx.fillText('선 안쪽을 예쁘게 색칠한 뒤, 네 모서리 마커가 모두 보이도록 촬영하세요!', A4_SHEET_WIDTH / 2, 148);

  // Template outline centered inside A4_SCAN_RECT
  ctx.drawImage(layers.outlineCanvas, A4_SCAN_RECT.x, A4_SCAN_RECT.y, A4_SCAN_RECT.size, A4_SCAN_RECT.size);

  // Student name footer
  ctx.fillStyle = '#1E293B';
  ctx.font = 'bold 34px sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('이름: __________________________', 160, 1490);
  ctx.fillText('생물 이름: _____________________', 680, 1490);

  ctx.fillStyle = '#94A3B8';
  ctx.font = '20px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('※ 인쇄 시 "배율 100% / 여백 없음"을 권장합니다.', A4_SHEET_WIDTH / 2, 1620);

  return canvas;
}

/**
 * Builds an A4 printable coloring sheet canvas synchronously (procedural fallback).
 */
export function buildPrintableSheetCanvas(templateId: string): HTMLCanvasElement {
  const meta = COLORING_TEMPLATES.find((t) => t.id === templateId) ?? COLORING_TEMPLATES[0];
  const layers = renderTemplateLayers(meta.id, A4_SCAN_RECT.size);
  return composePrintableSheet(meta.id, layers);
}

/**
 * Builds an A4 printable coloring sheet canvas using the high-res AI kawaii outline when available.
 */
export async function buildPrintableSheetCanvasAsync(templateId: string): Promise<HTMLCanvasElement> {
  const meta = COLORING_TEMPLATES.find((t) => t.id === templateId) ?? COLORING_TEMPLATES[0];
  const layers = await loadTemplateLayersAsync(meta.id, A4_SCAN_RECT.size);
  return composePrintableSheet(meta.id, layers);
}

export async function downloadTemplateSheetPng(
  templateId: string,
  existingCanvas?: HTMLCanvasElement | null,
): Promise<void> {
  const canvas =
    existingCanvas && existingCanvas.width === A4_SHEET_WIDTH && existingCanvas.height === A4_SHEET_HEIGHT
      ? existingCanvas
      : await buildPrintableSheetCanvasAsync(templateId);
  const url = canvas.toDataURL('image/png');
  const a = document.createElement('a');
  a.href = url;
  a.download = `nature-park-${templateId}-a4.png`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

export async function printTemplateSheet(
  templateId: string,
  existingCanvas?: HTMLCanvasElement | null,
): Promise<void> {
  const canvas =
    existingCanvas && existingCanvas.width === A4_SHEET_WIDTH && existingCanvas.height === A4_SHEET_HEIGHT
      ? existingCanvas
      : await buildPrintableSheetCanvasAsync(templateId);
  const dataUrl = canvas.toDataURL('image/png');

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.style.visibility = 'hidden';
  document.body.appendChild(iframe);

  const doc = iframe.contentDocument;
  if (!doc) {
    document.body.removeChild(iframe);
    return;
  }

  doc.open();
  doc.write(`<!DOCTYPE html>
<html>
<head>
<style>
  @page { size: A4; margin: 0; }
  html, body { margin: 0; padding: 0; width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; background: #fff; }
  img { width: 100%; height: auto; max-height: 100vh; object-fit: contain; }
</style>
</head>
<body>
  <img src="${dataUrl}" />
</body>
</html>`);
  doc.close();

  const img = doc.querySelector('img');
  const triggerPrint = () => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      setTimeout(() => {
        if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
      }, 1000);
    }
  };

  if (img && !img.complete) {
    img.onload = triggerPrint;
  } else {
    triggerPrint();
  }
}
