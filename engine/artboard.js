const { parseSvgPathData } = require('./path_exporters');

const DEFAULT_ARTBOARD_PRESETS = [
  '11000x6000',
  '5000x5000',
  '5000x3200',
  '9000x3500',
  '11000x3500',
  '10000x4000',
];

function parsePresetPair(str) {
  const m = /^\s*(\d{2,6})\s*[xX×]\s*(\d{2,6})\s*$/.exec(String(str || ''));
  if (!m) return null;
  const w = parseInt(m[1], 10);
  const h = parseInt(m[2], 10);
  if (!Number.isFinite(w) || !Number.isFinite(h) || w < 100 || h < 100) return null;
  return { w, h, label: `${w}x${h}` };
}

function parsePresetsList(presetsInput) {
  const rawList = Array.isArray(presetsInput)
    ? presetsInput
    : String(presetsInput || DEFAULT_ARTBOARD_PRESETS.join(',')).split(/[\s,;]+/);
  const seen = new Set();
  const parsed = [];
  for (const item of rawList) {
    const p = parsePresetPair(item);
    if (p && !seen.has(p.label)) {
      seen.add(p.label);
      parsed.push(p);
    }
  }
  if (!parsed.length) {
    return DEFAULT_ARTBOARD_PRESETS.map(parsePresetPair).filter(Boolean);
  }
  return parsed;
}

/**
 * Determine target artboard dimensions using image size reference, presets, and minimum size rules.
 */
function resolveArtboardSize(srcWidth, srcHeight, artboardConfig = {}) {
  const safeW = Math.max(1, Number(srcWidth) || 1000);
  const safeH = Math.max(1, Number(srcHeight) || 1000);
  const minW = Math.max(100, parseInt(artboardConfig.minWidth, 10) || 5000);
  const minH = Math.max(100, parseInt(artboardConfig.minHeight, 10) || 300);
  const mode = String(artboardConfig.mode || 'automatic').trim();
  const presets = parsePresetsList(artboardConfig.presets);

  // Fixed preset selected (e.g. "11000x6000")
  const fixed = mode !== 'automatic' && mode !== 'minimum_only' ? parsePresetPair(mode) : null;
  if (fixed) {
    return {
      width: Math.max(minW, fixed.w),
      height: Math.max(minH, fixed.h),
      presetUsed: fixed.label,
      mode: 'fixed',
    };
  }

  // Minimum size only: scale proportionally so both width >= minW and height >= minH
  if (mode === 'minimum_only') {
    const scale = Math.max(minW / safeW, minH / safeH, 1);
    const w = Math.round(safeW * scale);
    const h = Math.round(safeH * scale);
    return {
      width: Math.max(minW, w),
      height: Math.max(minH, h),
      presetUsed: `${Math.max(minW, w)}x${Math.max(minH, h)}`,
      mode: 'minimum_only',
    };
  }

  // Automatic: match source image aspect ratio against configured presets
  const imgRatio = safeW / safeH;
  let best = presets[0];
  let bestScore = Infinity;
  for (const preset of presets) {
    const presetRatio = preset.w / preset.h;
    const ratioDiff = Math.abs(Math.log(presetRatio / imgRatio));
    if (ratioDiff < bestScore) {
      bestScore = ratioDiff;
      best = preset;
    }
  }

  const targetW = Math.max(minW, best.w);
  const targetH = Math.max(minH, best.h);
  return {
    width: targetW,
    height: targetH,
    presetUsed: best.label,
    mode: 'automatic',
  };
}

function fmt(n) {
  return Number.isFinite(n) ? Number(n.toFixed(2)) : 0;
}

/**
 * Compute the tight bounding box of all vector <path> elements in the SVG.
 */
function getSvgPathsBounds(svgString) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const include = (x, y) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  };

  const regex = /\bd="([^"]+)"/gi;
  let m;
  while ((m = regex.exec(svgString)) !== null) {
    const cmds = parseSvgPathData(m[1]);
    for (const c of cmds) {
      if (c.type === 'M' || c.type === 'L') {
        include(c.x, c.y);
      } else if (c.type === 'C') {
        include(c.x1, c.y1);
        include(c.x2, c.y2);
        include(c.x, c.y);
      }
    }
  }

  if (!Number.isFinite(minX) || maxX <= minX || maxY <= minY) {
    return null;
  }
  return {
    minX,
    minY,
    maxX,
    maxY,
    width: maxX - minX,
    height: maxY - minY,
  };
}

function transformSvgPathData(d, scale, tx, ty) {
  const cmds = parseSvgPathData(d);
  if (!cmds.length) return d;
  const out = [];
  for (const c of cmds) {
    if (c.type === 'M') {
      out.push(`M ${fmt(c.x * scale + tx)} ${fmt(c.y * scale + ty)}`);
    } else if (c.type === 'L') {
      out.push(`L ${fmt(c.x * scale + tx)} ${fmt(c.y * scale + ty)}`);
    } else if (c.type === 'C') {
      out.push(
        `C ${fmt(c.x1 * scale + tx)} ${fmt(c.y1 * scale + ty)} ` +
        `${fmt(c.x2 * scale + tx)} ${fmt(c.y2 * scale + ty)} ` +
        `${fmt(c.x * scale + tx)} ${fmt(c.y * scale + ty)}`
      );
    } else if (c.type === 'Z') {
      out.push('Z');
    }
  }
  return out.join(' ');
}

/**
 * Scale and center the generated vector drawing onto the resolved artboard dimensions.
 */
function applyArtboardToSvg(svgString, { srcWidth, srcHeight, artboardConfig = {} }) {
  const vbMatch = /\bviewBox="0\s+0\s+([\d.]+)\s+([\d.]+)"/i.exec(svgString);
  const curW = vbMatch ? parseFloat(vbMatch[1]) : Math.max(1, Number(srcWidth) || 1000);
  const curH = vbMatch ? parseFloat(vbMatch[2]) : Math.max(1, Number(srcHeight) || 1000);

  const bounds = getSvgPathsBounds(svgString);
  const refW = bounds ? bounds.width : (srcWidth || curW);
  const refH = bounds ? bounds.height : (srcHeight || curH);
  const originX = bounds ? bounds.minX : 0;
  const originY = bounds ? bounds.minY : 0;

  const resolved = resolveArtboardSize(refW, refH, artboardConfig);
  const targetW = resolved.width;
  const targetH = resolved.height;

  const padPxRaw = parseFloat(artboardConfig.paddingPx);
  const rawMarginPx = Number.isFinite(padPxRaw) ? Math.max(0, padPxRaw) : 300;
  const maxSafeMargin = Math.floor(Math.min(targetW, targetH) * 0.4);
  const marginPx = Math.min(rawMarginPx, maxSafeMargin);
  const availW = Math.max(10, targetW - 2 * marginPx);
  const availH = Math.max(10, targetH - 2 * marginPx);

  const scale = Math.min(availW / refW, availH / refH);
  const tx = (targetW - refW * scale) / 2 - originX * scale;
  const ty = (targetH - refH * scale) / 2 - originY * scale;

  let nextSvg = svgString;

  // Update root <svg ...> viewBox, width, height
  nextSvg = nextSvg.replace(/<svg\b([^>]*)>/i, (full, attrs) => {
    let updated = attrs
      .replace(/\bviewBox="[^"]*"/i, `viewBox="0 0 ${targetW} ${targetH}"`)
      .replace(/\bwidth="[^"]*"/i, `width="${targetW}"`)
      .replace(/\bheight="[^"]*"/i, `height="${targetH}"`);
    if (!/\bviewBox=/i.test(updated)) updated += ` viewBox="0 0 ${targetW} ${targetH}"`;
    if (!/\bwidth=/i.test(updated)) updated += ` width="${targetW}"`;
    if (!/\bheight=/i.test(updated)) updated += ` height="${targetH}"`;
    return `<svg${updated}>`;
  });

  // Update background rect if present
  nextSvg = nextSvg.replace(
    /(<rect\b[^>]*id="stockline-background"[^>]*)(width="[^"]*")([^>]*)(height="[^"]*")/i,
    `$1width="${targetW}"$3height="${targetH}"`
  );

  // Scale stroke-width attributes so line thickness stays proportional on the larger artboard
  nextSvg = nextSvg.replace(/\bstroke-width="([\d.]+)"/gi, (_, sw) => {
    const val = parseFloat(sw);
    return `stroke-width="${Number.isFinite(val) ? fmt(val * scale) : sw}"`;
  });

  // Bake artboard scale & centering into every <path d="...">
  nextSvg = nextSvg.replace(/\bd="([^"]+)"/gi, (_, d) => {
    return `d="${transformSvgPathData(d, scale, tx, ty)}"`;
  });

  return {
    svg: nextSvg,
    width: targetW,
    height: targetH,
    presetUsed: resolved.presetUsed,
    mode: resolved.mode,
  };
}

module.exports = {
  DEFAULT_ARTBOARD_PRESETS,
  parsePresetsList,
  resolveArtboardSize,
  getSvgPathsBounds,
  applyArtboardToSvg,
};
