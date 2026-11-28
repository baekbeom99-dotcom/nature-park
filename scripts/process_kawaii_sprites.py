import os
import numpy as np
from PIL import Image
from scipy.ndimage import binary_fill_holes, binary_dilation, label, sobel

ARTIFACT_DIR = r"C:\Users\user\.gemini\antigravity\brain\7da1c9fd-9f0e-4da9-834f-2abf7121a577"

SOURCES = {
    "sea-turtle": "opt1_sea_turtle_1795846624896.jpg",
    "baby-whale": "opt1_baby_whale_1795846626512.jpg",
    "blue-tang": "kawaii_blue_tang_fish_1795847149962.jpg",
    "butterfly-fish": "kawaii_butterflyfish_sticker_1795847153923.jpg",
    "school-fish": "chibi_coral_fish_1795847154694.jpg",
    "clownfish": "kawaii_clownfish_clean_1795847177832.jpg",
    "crab": "kawaii_baby_crab_1795847161337.jpg",
    "jellyfish": "kawaii_jellyfish_sticker_1795847160534.jpg",
    "pufferfish": "pufferfish_right_1795847160475.jpg",
    "octopus": "kawaii_baby_octopus_sticker_1795847162964.jpg",
    "seahorse": "baby_seahorse_right_1795847166856.jpg",
    "clover-bush": "clover_bush_kawaii_sticker_1795847188135.jpg",
    "deer": "kawaii_fawn_deer_right_1795847188816.jpg",
}

TEMPLATE_SIZE = 512
SPRITE_MAX = 512

os.makedirs("public/assets/sprites", exist_ok=True)
os.makedirs("public/assets/templates", exist_ok=True)


def process_one(species_id: str, filename: str) -> None:
    src_path = os.path.join(ARTIFACT_DIR, filename)
    im = Image.open(src_path).convert("RGBA")
    arr = np.array(im, dtype=np.float32)
    rgb = arr[:, :, :3]

    # 1. Key pure white background (preserves white eyes & bellies via binary_fill_holes)
    dist_white = np.linalg.norm(255.0 - rgb, axis=2)
    non_white = dist_white > 24.0
    fg = binary_fill_holes(non_white)

    alpha = np.where(fg, 255.0, 0.0)
    edge = binary_dilation(fg, iterations=2) & (~fg)
    soft = np.clip((dist_white - 10.0) / 22.0, 0.0, 1.0) * 255.0
    alpha = np.where(edge, np.minimum(alpha + soft, 255.0), alpha)

    rgba = arr.copy()
    rgba[:, :, 3] = np.clip(alpha, 0, 255)

    # Tight crop with 14px padding
    ys, xs = np.where(rgba[:, :, 3] > 24)
    y0, y1 = max(0, int(ys.min()) - 14), min(rgba.shape[0], int(ys.max()) + 15)
    x0, x1 = max(0, int(xs.min()) - 14), min(rgba.shape[1], int(xs.max()) + 15)
    cropped = Image.fromarray(rgba[y0:y1, x0:x1].astype(np.uint8), "RGBA")

    sprite = cropped.copy()
    sprite.thumbnail((SPRITE_MAX, SPRITE_MAX), Image.Resampling.LANCZOS)
    sprite.save(f"public/assets/sprites/{species_id}.png", "PNG", optimize=True)

    # 2. Build 512x512 square canvas for pixel-exact coloring template
    canvas = Image.new("RGBA", (TEMPLATE_SIZE, TEMPLATE_SIZE), (0, 0, 0, 0))
    fit = cropped.copy()
    max_inner = int(TEMPLATE_SIZE * 0.86)
    fit.thumbnail((max_inner, max_inner), Image.Resampling.LANCZOS)
    ox = (TEMPLATE_SIZE - fit.width) // 2
    oy = (TEMPLATE_SIZE - fit.height) // 2
    canvas.paste(fit, (ox, oy))

    carr = np.array(canvas, dtype=np.float32)
    crgb = carr[:, :, :3]
    calpha = carr[:, :, 3]
    in_body = calpha > 96

    # Combine dark-ink detection + Sobel chromatic edge detection for crisp inner motifs (stars, stripes, claws)
    lum = 0.299 * crgb[:, :, 0] + 0.587 * crgb[:, :, 1] + 0.114 * crgb[:, :, 2]
    max_c = np.max(crgb, axis=2)
    min_c = np.min(crgb, axis=2)
    sat = (max_c - min_c) / np.maximum(max_c, 1.0)

    # Dark ink lines (outlines + glossy eyes + smile)
    dark_strength = np.clip((152.0 - lum) / 52.0, 0.0, 1.0)
    dark_alpha = np.where(in_body & (sat < 0.68), dark_strength * 255.0, 0.0)

    # Color-boundary edge detection (catches golden star edges, belly ribs, fawn spots cleanly)
    gx_r, gy_r = sobel(crgb[:, :, 0], axis=1), sobel(crgb[:, :, 0], axis=0)
    gx_g, gy_g = sobel(crgb[:, :, 1], axis=1), sobel(crgb[:, :, 1], axis=0)
    gx_b, gy_b = sobel(crgb[:, :, 2], axis=1), sobel(crgb[:, :, 2], axis=0)
    grad = np.sqrt(gx_r**2 + gy_r**2 + gx_g**2 + gy_g**2 + gx_b**2 + gy_b**2) / 4.0
    # Ignore pure gloss highlights (very bright white) while keeping distinct color borders
    inner_edge = in_body & (lum < 235.0) & (grad > 68.0)
    edge_alpha = np.where(inner_edge, np.clip((grad - 62.0) / 55.0, 0.0, 1.0) * 210.0, 0.0)

    line_alpha = np.maximum(dark_alpha, edge_alpha)
    line_alpha = np.where(line_alpha < 44.0, 0.0, line_alpha)

    outline = np.zeros((TEMPLATE_SIZE, TEMPLATE_SIZE, 4), dtype=np.uint8)
    outline[:, :, 0] = 44  # #2C2238 cozy dark brown-plum ink
    outline[:, :, 1] = 34
    outline[:, :, 2] = 56
    outline[:, :, 3] = np.clip(line_alpha, 0, 255).astype(np.uint8)
    Image.fromarray(outline, "RGBA").save(
        f"public/assets/templates/{species_id}-outline.png", "PNG", optimize=True
    )

    # 3. Region-ID mask: connected components separated by dark lines + crisp color borders
    is_barrier = (dark_alpha > 110.0) | (edge_alpha > 115.0)
    barrier = binary_dilation(is_barrier, iterations=1)
    paintable = in_body & (~barrier)
    labeled, num = label(paintable)

    mask_rgba = np.zeros((TEMPLATE_SIZE, TEMPLATE_SIZE, 4), dtype=np.uint8)
    region_id = 1
    if num > 0:
        counts = np.bincount(labeled.ravel())
        order = np.argsort(counts[1:])[::-1] + 1
        remap = np.zeros(num + 1, dtype=np.uint8)
        for comp_idx in order:
            if counts[comp_idx] < 45:
                continue
            if region_id > 250:
                break
            remap[comp_idx] = region_id
            region_id += 1
        mapped = remap[labeled]
        for _ in range(3):
            empty_under_line = (mapped == 0) & in_body
            if not np.any(empty_under_line):
                break
            up = np.roll(mapped, 1, axis=0)
            down = np.roll(mapped, -1, axis=0)
            left = np.roll(mapped, 1, axis=1)
            right = np.roll(mapped, -1, axis=1)
            fill_val = np.maximum(np.maximum(up, down), np.maximum(left, right))
            mapped = np.where(empty_under_line & (fill_val > 0), fill_val, mapped)
        mapped = np.where(in_body & (mapped == 0), 1, mapped)
        mask_rgba[:, :, 0] = mapped
        mask_rgba[:, :, 3] = np.where(mapped > 0, 255, 0)

    Image.fromarray(mask_rgba, "RGBA").save(
        f"public/assets/templates/{species_id}-mask.png", "PNG", optimize=True
    )
    print(f"[OK] {species_id}: sprite={sprite.size}, regions={region_id - 1}")


if __name__ == "__main__":
    for sp_id, fname in SOURCES.items():
        process_one(sp_id, fname)
