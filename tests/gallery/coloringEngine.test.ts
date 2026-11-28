import { describe, it, expect } from 'vitest';
import { ColoringEngine } from '../../src/gallery/coloringEngine';
import { COLORING_TEMPLATES, type TemplateLayers } from '../../src/gallery/templates';

function makeMockLayers(): TemplateLayers {
  const size = 32;
  const maskData = new Uint8Array(size * size);
  // Region 1: x in [4..14], y in [4..28]
  // Region 2: x in [16..27], y in [4..28]
  for (let y = 4; y <= 28; y++) {
    for (let x = 4; x <= 14; x++) maskData[y * size + x] = 1;
    for (let x = 16; x <= 27; x++) maskData[y * size + x] = 2;
  }
  const outlineCanvas = document.createElement('canvas');
  outlineCanvas.width = size;
  outlineCanvas.height = size;
  return { outlineCanvas, maskData, width: size, height: size };
}

describe('ColoringEngine & Templates', () => {
  it('defines all 16 kawaii coloring templates (ocean + grassland + desert)', () => {
    expect(COLORING_TEMPLATES.map((t) => t.id)).toEqual([
      'tpl-blue-tang',
      'tpl-butterfly-fish',
      'tpl-sea-turtle',
      'tpl-pufferfish',
      'tpl-baby-whale',
      'tpl-crab',
      'tpl-clownfish',
      'tpl-jellyfish',
      'tpl-octopus',
      'tpl-seahorse',
      'tpl-rabbit',
      'tpl-deer',
      'tpl-fox',
      'tpl-butterfly',
      'tpl-camel',
      'tpl-fennec-fox',
    ]);
  });

  it('floodFill colors only the clicked region and ignores background', () => {
    const engine = new ColoringEngine(makeMockLayers());
    // Background click (0, 0) does nothing
    expect(engine.floodFill(0, 0, '#FF0000')).toBe(false);

    // Click inside region 1
    expect(engine.floodFill(8, 10, '#FF4422')).toBe(true);
    const r1Idx = (10 * 32 + 8) * 4;
    expect(engine.paintPixels[r1Idx]).toBe(0xff);
    expect(engine.paintPixels[r1Idx + 1]).toBe(0x44);
    expect(engine.paintPixels[r1Idx + 2]).toBe(0x22);

    // Region 2 remains white (untouched)
    const r2Idx = (10 * 32 + 20) * 4;
    expect(engine.paintPixels[r2Idx]).toBe(255);
    expect(engine.paintPixels[r2Idx + 1]).toBe(255);
    expect(engine.paintPixels[r2Idx + 2]).toBe(255);

    // Background remains transparent (alpha = 0)
    expect(engine.paintPixels[3]).toBe(0);
  });

  it('drawStroke clips strictly to mask > 0 and supports eraser', () => {
    const engine = new ColoringEngine(makeMockLayers());
    engine.commitStep();
    engine.drawStroke(2, 10, 12, 10, 4, '#22AAFF', false);

    // Inside region 1: painted blue
    const inside = (10 * 32 + 10) * 4;
    expect(engine.paintPixels[inside]).toBe(0x22);
    expect(engine.paintPixels[inside + 1]).toBe(0xaa);
    expect(engine.paintPixels[inside + 2]).toBe(0xff);

    // Outside mask (x=1, y=10): still transparent
    const outside = (10 * 32 + 1) * 4;
    expect(engine.paintPixels[outside + 3]).toBe(0);

    // Eraser restores white paper inside mask
    engine.drawStroke(8, 10, 12, 10, 4, '#000000', true);
    expect(engine.paintPixels[inside]).toBe(255);
    expect(engine.paintPixels[inside + 1]).toBe(255);
    expect(engine.paintPixels[inside + 2]).toBe(255);
  });

  it('supports undo, redo, and clear', () => {
    const engine = new ColoringEngine(makeMockLayers());
    expect(engine.canUndo()).toBe(false);

    engine.floodFill(8, 10, '#10B981');
    expect(engine.canUndo()).toBe(true);
    expect(engine.canRedo()).toBe(false);

    expect(engine.undo()).toBe(true);
    const idx = (10 * 32 + 8) * 4;
    expect(engine.paintPixels[idx]).toBe(255);
    expect(engine.canRedo()).toBe(true);

    expect(engine.redo()).toBe(true);
    expect(engine.paintPixels[idx]).toBe(0x10);

    engine.clear();
    expect(engine.paintPixels[idx]).toBe(255);
  });
});
