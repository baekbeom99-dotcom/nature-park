export interface Point {
  x: number;
  y: number;
}

export function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number): Point {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: Number((cx + r * Math.cos(rad)).toFixed(2)),
    y: Number((cy + r * Math.sin(rad)).toFixed(2)),
  };
}

export function createStarPoints(
  cx: number,
  cy: number,
  points: number,
  outerRadius: number,
  innerRadius: number,
  rotationDeg = 0,
): string {
  const step = Math.PI / points;
  const rotOffset = ((rotationDeg - 90) * Math.PI) / 180;
  return Array.from({ length: points * 2 }, (_, i) => {
    const r = i % 2 === 0 ? outerRadius : innerRadius;
    const angle = i * step + rotOffset;
    const x = (cx + r * Math.cos(angle)).toFixed(2);
    const y = (cy + r * Math.sin(angle)).toFixed(2);
    return `${x},${y}`;
  }).join(' ');
}

export function smoothSplinePath(points: Point[], tension = 0.25, closed = false): string {
  if (points.length < 2) return '';
  const pts = closed
    ? [points[points.length - 1], ...points, points[0], points[1]]
    : [points[0], ...points, points[points.length - 1]];

  let d = `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`;
  for (let i = 1; i < pts.length - 2; i++) {
    const p0 = pts[i - 1];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2];

    const cp1x = p1.x + (p2.x - p0.x) * tension;
    const cp1y = p1.y + (p2.y - p0.y) * tension;
    const cp2x = p2.x - (p3.x - p1.x) * tension;
    const cp2y = p2.y - (p3.y - p1.y) * tension;

    d += ` C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)}, ${cp2x.toFixed(2)} ${cp2y.toFixed(2)}, ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
  }
  return closed ? `${d} Z` : d;
}

/**
 * Generates Test Illustration #1: Kawaii Mint Star-Shell Sea Turtle (right-facing +x).
 */
export function buildParametricSeaTurtleSvg(uid = 'st'): string {
  const W = 360;
  const H = 240;
  const strokeW = 5.5;
  const ink = 'var(--svg-ink, #2A2136)';

  // Shell dome parametric silhouette points (centered around cx=152, cy=122)
  const shellCx = 152;
  const shellCy = 128;
  const shellRx = 96;
  const shellRy = 76;
  const shellPts: Point[] = [
    { x: shellCx - shellRx, y: shellCy + 14 },
    { x: shellCx - shellRx * 0.88, y: shellCy - shellRy * 0.56 },
    { x: shellCx - shellRx * 0.25, y: shellCy - shellRy },
    { x: shellCx + shellRx * 0.42, y: shellCy - shellRy * 0.88 },
    { x: shellCx + shellRx * 0.94, y: shellCy - shellRy * 0.22 },
    { x: shellCx + shellRx * 0.96, y: shellCy + 12 },
    { x: shellCx + shellRx * 0.2, y: shellCy + 26 },
    { x: shellCx - shellRx * 0.58, y: shellCy + 24 },
  ];
  const shellPath = smoothSplinePath(shellPts, 0.24, true);

  // Scalloped cream rim along the lower shell edge
  const rimPts: Point[] = [
    { x: shellCx - shellRx * 0.96, y: shellCy + 10 },
    { x: shellCx - shellRx * 0.42, y: shellCy + 24 },
    { x: shellCx + shellRx * 0.28, y: shellCy + 25 },
    { x: shellCx + shellRx * 0.95, y: shellCy + 9 },
  ];
  const rimPath = smoothSplinePath(rimPts, 0.25, false);

  // Front wing-flipper parametric curve
  const flipPts: Point[] = [
    { x: 184, y: 140 },
    { x: 224, y: 152 },
    { x: 234, y: 196 },
    { x: 204, y: 218 },
    { x: 170, y: 198 },
    { x: 168, y: 158 },
  ];
  const frontFlipperPath = smoothSplinePath(flipPts, 0.24, true);

  // Rear flipper parametric curve
  const rearPts: Point[] = [
    { x: 74, y: 138 },
    { x: 34, y: 146 },
    { x: 22, y: 168 },
    { x: 46, y: 178 },
    { x: 84, y: 160 },
  ];
  const rearFlipperPath = smoothSplinePath(rearPts, 0.24, true);

  // Stars positioned parametrically on shell dome
  const stars = [
    { cx: 108, cy: 98, r: 15, rot: -12, fill: '#FFF099' },
    { cx: 154, cy: 78, r: 19, rot: 8, fill: '#FFF6BA' },
    { cx: 202, cy: 96, r: 15, rot: 18, fill: '#FFE780' },
    { cx: 134, cy: 124, r: 12, rot: -6, fill: '#FFEFA6' },
    { cx: 182, cy: 126, r: 11, rot: 15, fill: '#FFE478' },
  ];

  // Cute forehead / flipper freckle dots
  const headCx = 286;
  const headCy = 108;
  const eyeCx = headCx + 14;
  const eyeCy = headCy - 7;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" role="img" aria-labelledby="${uid}-title ${uid}-desc">
  <title id="${uid}-title">파스텔 민트 별빛 바다거북</title>
  <desc id="${uid}-desc">파라메트릭 베지어 곡선과 그라데이션으로 제작한 둥글고 귀여운 파스텔 민트 바다거북 일러스트</desc>
  <defs>
    <radialGradient id="${uid}-skin" cx="38%" cy="30%" r="72%">
      <stop offset="0%" stop-color="#D7FCE6" />
      <stop offset="52%" stop-color="#8DE2B5" />
      <stop offset="100%" stop-color="#58B88B" />
    </radialGradient>
    <linearGradient id="${uid}-shell" x1="25%" y1="5%" x2="65%" y2="98%">
      <stop offset="0%" stop-color="#87EFEA" />
      <stop offset="46%" stop-color="#48C2CC" />
      <stop offset="100%" stop-color="#2889A0" />
    </linearGradient>
    <linearGradient id="${uid}-belly" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#FFF7CA" />
      <stop offset="100%" stop-color="#F5D78A" />
    </linearGradient>
    <linearGradient id="${uid}-gloss" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.65" />
      <stop offset="100%" stop-color="#FFFFFF" stop-opacity="0" />
    </linearGradient>
    <clipPath id="${uid}-shell-clip">
      <path d="${shellPath}" />
    </clipPath>
    <filter id="${uid}-soft-shadow" x="-12%" y="-12%" width="124%" height="128%">
      <feDropShadow dx="0" dy="5" stdDeviation="4" flood-color="#133A54" flood-opacity="0.22" />
    </filter>
  </defs>

  <g id="turtle-root" filter="url(#${uid}-soft-shadow)" stroke-linecap="round" stroke-linejoin="round">
    <!-- Layer 1: Rear limbs & back flipper -->
    <g id="rear-limbs">
      <path d="${rearFlipperPath}" fill="url(#${uid}-skin)" stroke="${ink}" stroke-width="${strokeW}" />
      <ellipse cx="222" cy="144" rx="22" ry="13" transform="rotate(24 222 144)" fill="#67C798" stroke="${ink}" stroke-width="${strokeW - 0.5}" />
    </g>

    <!-- Layer 2: Soft cream underbelly -->
    <g id="underbelly">
      <ellipse cx="158" cy="152" rx="84" ry="25" fill="url(#${uid}-belly)" stroke="${ink}" stroke-width="${strokeW}" />
      <path d="M 96 158 Q 158 170 218 156" fill="none" stroke="#DFB968" stroke-width="3" opacity="0.65" />
    </g>

    <!-- Layer 3: Plump mint head & neck -->
    <g id="head">
      <path d="M 224 126 Q 248 118 262 114 L 266 138 Q 242 146 220 144 Z" fill="url(#${uid}-skin)" stroke="${ink}" stroke-width="${strokeW}" />
      <ellipse cx="${headCx}" cy="${headCy}" rx="48" ry="41" transform="rotate(6 ${headCx} ${headCy})" fill="url(#${uid}-skin)" stroke="${ink}" stroke-width="${strokeW}" />
      <!-- Glossy forehead shine -->
      <ellipse cx="${headCx - 8}" cy="${headCy - 20}" rx="20" ry="8" transform="rotate(-12 ${headCx - 8} ${headCy - 20})" fill="url(#${uid}-gloss)" />
      <!-- Soft mint cheek speckles -->
      <circle cx="${headCx - 22}" cy="${headCy - 4}" r="3.5" fill="#52AE82" opacity="0.55" />
      <circle cx="${headCx - 14}" cy="${headCy + 6}" r="2.5" fill="#52AE82" opacity="0.55" />
    </g>

    <!-- Layer 4: Starlight domed carapace shell -->
    <g id="shell">
      <path d="${shellPath}" fill="url(#${uid}-shell)" />
      <g clip-path="url(#${uid}-shell-clip)">
        <!-- Subtle geometric scute arcs -->
        <path d="M 86 138 Q 108 66 156 58 Q 204 66 222 138" fill="none" stroke="#1E748A" stroke-width="3" opacity="0.28" />
        <path d="M 60 112 Q 154 96 246 110" fill="none" stroke="#1E748A" stroke-width="3" opacity="0.24" />
        <!-- Bottom shadow curve -->
        <path d="M 52 134 Q 152 154 252 132 L 252 162 L 52 162 Z" fill="#1C687C" opacity="0.28" />
        <!-- Top glass dome highlight -->
        <ellipse cx="144" cy="72" rx="56" ry="16" transform="rotate(-7 144 72)" fill="url(#${uid}-gloss)" />
        <!-- Parametric golden stars -->
        ${stars
          .map(
            (s) =>
              `<polygon points="${createStarPoints(s.cx, s.cy, 5, s.r, s.r * 0.48, s.rot)}" fill="${s.fill}" stroke="#D9A338" stroke-width="1.6" />`,
          )
          .join('\n        ')}
      </g>
      <path d="${shellPath}" fill="none" stroke="${ink}" stroke-width="${strokeW}" />
      <!-- Cream shell rim accent -->
      <path d="${rimPath}" fill="none" stroke="#FFF4BE" stroke-width="6.5" opacity="0.92" />
      <path d="${rimPath}" fill="none" stroke="${ink}" stroke-width="3" opacity="0.7" />
    </g>

    <!-- Layer 5: Foreground wing flipper -->
    <g id="front-flipper">
      <path d="${frontFlipperPath}" fill="url(#${uid}-skin)" stroke="${ink}" stroke-width="${strokeW}" />
      <ellipse cx="204" cy="174" rx="10" ry="18" transform="rotate(14 204 174)" fill="url(#${uid}-gloss)" opacity="0.7" />
      <circle cx="192" cy="192" r="4.2" fill="#4BA87C" opacity="0.45" />
      <circle cx="208" cy="200" r="3.2" fill="#4BA87C" opacity="0.45" />
    </g>

    <!-- Layer 6: Kawaii face details -->
    <g id="face">
      <circle cx="${eyeCx}" cy="${eyeCy}" r="11" fill="#251C32" />
      <circle cx="${eyeCx - 3.4}" cy="${eyeCy - 3.6}" r="4.2" fill="#FFFFFF" />
      <circle cx="${eyeCx + 3.2}" cy="${eyeCy + 3.2}" r="1.9" fill="#FFFFFF" />
      <ellipse cx="${eyeCx + 6}" cy="${eyeCy + 19}" rx="11.5" ry="6.5" fill="#FF85AB" opacity="0.76" />
      <path d="M ${eyeCx + 15} ${eyeCy + 12} Q ${eyeCx + 22} ${eyeCy + 20} ${eyeCx + 29} ${eyeCy + 12}" fill="none" stroke="${ink}" stroke-width="3.6" />
    </g>
  </g>
</svg>`;
}

/**
 * Generates Test Illustration #2: Kawaii Pastel Sky Baby Whale (right-facing +x).
 */
export function buildParametricBabyWhaleSvg(uid = 'bw'): string {
  const W = 360;
  const H = 240;
  const strokeW = 5.5;
  const ink = 'var(--svg-ink, #2A2136)';

  // Plump whale body parametric spline (head on right +x, tapered tail peduncle on left)
  const bodyPts: Point[] = [
    { x: 80, y: 146 },
    { x: 118, y: 114 },
    { x: 178, y: 74 },
    { x: 256, y: 76 },
    { x: 318, y: 112 },
    { x: 328, y: 158 },
    { x: 288, y: 196 },
    { x: 204, y: 200 },
    { x: 124, y: 184 },
    { x: 82, y: 162 },
  ];
  const bodyPath = smoothSplinePath(bodyPts, 0.24, true);

  // Cute heart-fluke tail on left
  const upperFlukePts: Point[] = [
    { x: 86, y: 148 },
    { x: 52, y: 110 },
    { x: 24, y: 118 },
    { x: 38, y: 146 },
    { x: 76, y: 156 },
  ];
  const lowerFlukePts: Point[] = [
    { x: 84, y: 158 },
    { x: 46, y: 166 },
    { x: 30, y: 192 },
    { x: 64, y: 192 },
    { x: 90, y: 166 },
  ];
  const upperFlukePath = smoothSplinePath(upperFlukePts, 0.24, true);
  const lowerFlukePath = smoothSplinePath(lowerFlukePts, 0.24, true);

  // Parametric rainbow-aqua water spout droplets radiating from blowhole (232, 74)
  const spoutCx = 232;
  const spoutCy = 74;
  const leftDrop = polarToCartesian(spoutCx, spoutCy, 42, -32);
  const rightDrop = polarToCartesian(spoutCx, spoutCy, 42, 32);
  const topSparkle = createStarPoints(spoutCx, 22, 4, 8, 3.2, 0);

  // Belly grooves computed mathematically
  const grooveXs = [194, 214, 234, 254, 274, 294];

  const eyeCx = 276;
  const eyeCy = 144;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" role="img" aria-labelledby="${uid}-title ${uid}-desc">
  <title id="${uid}-title">파스텔 하늘 아기 고래</title>
  <desc id="${uid}-desc">파라메트릭 베지어 곡선과 물줄기 하이라이트로 제작한 둥글고 귀여운 파스텔 아기 고래 일러스트</desc>
  <defs>
    <linearGradient id="${uid}-body" x1="28%" y1="6%" x2="72%" y2="96%">
      <stop offset="0%" stop-color="#B9E2FF" />
      <stop offset="48%" stop-color="#7CB8FF" />
      <stop offset="100%" stop-color="#5386E4" />
    </linearGradient>
    <linearGradient id="${uid}-belly" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#FFFFFF" />
      <stop offset="100%" stop-color="#DCF0FF" />
    </linearGradient>
    <linearGradient id="${uid}-spout" x1="0%" y1="100%" x2="0%" y2="0%">
      <stop offset="0%" stop-color="#7DE8FF" />
      <stop offset="100%" stop-color="#DFF9FF" />
    </linearGradient>
    <linearGradient id="${uid}-gloss" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.72" />
      <stop offset="100%" stop-color="#FFFFFF" stop-opacity="0" />
    </linearGradient>
    <clipPath id="${uid}-body-clip">
      <path d="${bodyPath}" />
    </clipPath>
    <filter id="${uid}-soft-shadow" x="-12%" y="-12%" width="124%" height="128%">
      <feDropShadow dx="0" dy="5" stdDeviation="4" flood-color="#143760" flood-opacity="0.22" />
    </filter>
  </defs>

  <g id="whale-root" filter="url(#${uid}-soft-shadow)" stroke-linecap="round" stroke-linejoin="round">
    <!-- Layer 1: Sparkling water spout -->
    <g id="water-spout">
      <path d="M ${spoutCx - 3} ${spoutCy} Q ${spoutCx - 10} 38 ${leftDrop.x} ${leftDrop.y}" fill="none" stroke="url(#${uid}-spout)" stroke-width="11" />
      <path d="M ${spoutCx + 3} ${spoutCy} Q ${spoutCx + 10} 38 ${rightDrop.x} ${rightDrop.y}" fill="none" stroke="url(#${uid}-spout)" stroke-width="11" />
      <path d="M ${spoutCx - 3} ${spoutCy} Q ${spoutCx - 10} 38 ${leftDrop.x} ${leftDrop.y}" fill="none" stroke="${ink}" stroke-width="3.6" />
      <path d="M ${spoutCx + 3} ${spoutCy} Q ${spoutCx + 10} 38 ${rightDrop.x} ${rightDrop.y}" fill="none" stroke="${ink}" stroke-width="3.6" />
      <circle cx="${leftDrop.x - 10}" cy="${leftDrop.y - 4}" r="6.5" fill="#B6F4FF" stroke="${ink}" stroke-width="3" />
      <circle cx="${rightDrop.x + 10}" cy="${rightDrop.y - 4}" r="6.5" fill="#B6F4FF" stroke="${ink}" stroke-width="3" />
      <polygon points="${topSparkle}" fill="#FFF08A" stroke="#E0A82E" stroke-width="1.4" />
    </g>

    <!-- Layer 2: Tail flukes -->
    <g id="tail-flukes">
      <path d="${lowerFlukePath}" fill="#5F94EB" stroke="${ink}" stroke-width="${strokeW}" />
      <path d="${upperFlukePath}" fill="url(#${uid}-body)" stroke="${ink}" stroke-width="${strokeW}" />
    </g>

    <!-- Layer 3: Plump whale body with clipped cream belly & glossy shine -->
    <g id="body">
      <path d="${bodyPath}" fill="url(#${uid}-body)" />
      <g clip-path="url(#${uid}-body-clip)">
        <!-- Cream underbelly dome -->
        <ellipse cx="250" cy="194" rx="92" ry="34" fill="url(#${uid}-belly)" stroke="${ink}" stroke-width="4" />
        <!-- Pleated belly grooves -->
        ${grooveXs
          .map(
            (gx) =>
              `<path d="M ${gx} 170 Q ${gx + 2} 186 ${gx - 2} 204" fill="none" stroke="#A7CBEB" stroke-width="2.6" />`,
          )
          .join('\n        ')}
        <!-- Subtle top candy reflection -->
        <ellipse cx="236" cy="96" rx="54" ry="15" transform="rotate(6 236 96)" fill="url(#${uid}-gloss)" />
        <!-- Tiny decorative heart freckles on upper back -->
        <circle cx="176" cy="108" r="5" fill="#D4EEFF" opacity="0.65" />
        <circle cx="192" cy="100" r="3.5" fill="#D4EEFF" opacity="0.65" />
      </g>
      <path d="${bodyPath}" fill="none" stroke="${ink}" stroke-width="${strokeW}" />
    </g>

    <!-- Layer 4: Cute stubby side flipper -->
    <g id="side-flipper">
      <ellipse cx="194" cy="176" rx="28" ry="16" transform="rotate(26 194 176)" fill="url(#${uid}-body)" stroke="${ink}" stroke-width="${strokeW}" />
      <ellipse cx="190" cy="171" rx="13" ry="5" transform="rotate(26 190 171)" fill="url(#${uid}-gloss)" opacity="0.7" />
    </g>

    <!-- Layer 5: Kawaii face -->
    <g id="face">
      <circle cx="${eyeCx}" cy="${eyeCy}" r="11.5" fill="#251C32" />
      <circle cx="${eyeCx - 3.6}" cy="${eyeCy - 3.6}" r="4.4" fill="#FFFFFF" />
      <circle cx="${eyeCx + 3.4}" cy="${eyeCy + 3.4}" r="2" fill="#FFFFFF" />
      <ellipse cx="${eyeCx + 12}" cy="${eyeCy + 17}" rx="12" ry="6.8" fill="#FF85AB" opacity="0.76" />
      <path d="M ${eyeCx + 20} ${eyeCy + 10} Q ${eyeCx + 28} ${eyeCy + 20} ${eyeCx + 36} ${eyeCy + 10}" fill="none" stroke="${ink}" stroke-width="3.8" />
    </g>
  </g>
</svg>`;
}
