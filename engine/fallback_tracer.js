const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

/**
 * Pure-Node (Sharp + JS) vector preprocessing & centerline tracing fallback
 * when Python/OpenCV is unavailable (e.g., managed Node.js hosting environments).
 */

async function loadWorkingRgba(inputPath, options) {
  const meta = await sharp(inputPath).rotate().metadata();
  const origW = meta.width || 1000;
  const origH = meta.height || 1000;

  const qualityMax = {
    '6k': 2000,
    ultra_hd: 1800,
    high: 1400,
    standard: 1100,
  };
  const targetMax = qualityMax[options.vector_quality] || 1400;
  const autoUpscale = options.auto_upscale !== undefined ? Boolean(options.auto_upscale) : true;
  const origMax = Math.max(origW, origH);
  const maxSide = autoUpscale ? targetMax : Math.min(origMax, targetMax);

  const { data, info } = await sharp(inputPath)
    .rotate()
    .resize({
      width: maxSide,
      height: maxSide,
      fit: 'inside',
      withoutEnlargement: !autoUpscale,
      kernel: sharp.kernel.lanczos3,
    })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  return {
    data,
    width: info.width,
    height: info.height,
    origWidth: origW,
    origHeight: origH,
  };
}

function estimateBackgroundMask(rgba, width, height, bgRemoval) {
  const total = width * height;
  const fg = new Uint8Array(total);

  let transparentCount = 0;
  for (let i = 0; i < total; i++) {
    if (rgba[i * 4 + 3] < 200) transparentCount++;
  }

  if (transparentCount > total * 0.015) {
    for (let i = 0; i < total; i++) {
      fg[i] = rgba[i * 4 + 3] >= 40 ? 1 : 0;
    }
    return { fg, hasTransparentBg: true, bgRgb: [255, 255, 255] };
  }

  if (!bgRemoval) {
    fg.fill(1);
    return { fg, hasTransparentBg: false, bgRgb: [255, 255, 255] };
  }

  // Sample border pixels to find background color
  const borderSamples = [];
  for (let x = 0; x < width; x++) {
    borderSamples.push(x, (height - 1) * width + x);
  }
  for (let y = 1; y < height - 1; y++) {
    borderSamples.push(y * width, y * width + (width - 1));
  }

  const rs = [];
  const gs = [];
  const bs = [];
  for (let i = 0; i < borderSamples.length; i++) {
    const idx = borderSamples[i] * 4;
    rs.push(rgba[idx]);
    gs.push(rgba[idx + 1]);
    bs.push(rgba[idx + 2]);
  }
  rs.sort((a, b) => a - b);
  gs.sort((a, b) => a - b);
  bs.sort((a, b) => a - b);
  const mid = Math.floor(rs.length / 2);
  const bgR = rs[mid];
  const bgG = gs[mid];
  const bgB = bs[mid];

  // Estimate border color spread
  let spreadSum = 0;
  for (let i = 0; i < borderSamples.length; i++) {
    const idx = borderSamples[i] * 4;
    spreadSum +=
      Math.abs(rgba[idx] - bgR) +
      Math.abs(rgba[idx + 1] - bgG) +
      Math.abs(rgba[idx + 2] - bgB);
  }
  const avgSpread = spreadSum / Math.max(1, borderSamples.length);
  const tolSq = avgSpread < 18 ? 38 * 38 : 26 * 26;

  // Flood-fill background from all 4 borders
  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  const tryPush = (p) => {
    if (visited[p]) return;
    const o = p * 4;
    const dr = rgba[o] - bgR;
    const dg = rgba[o + 1] - bgG;
    const db = rgba[o + 2] - bgB;
    if (dr * dr + dg * dg + db * db <= tolSq) {
      visited[p] = 1;
      queue[tail++] = p;
    }
  };

  for (let x = 0; x < width; x++) {
    tryPush(x);
    tryPush((height - 1) * width + x);
  }
  for (let y = 1; y < height - 1; y++) {
    tryPush(y * width);
    tryPush(y * width + (width - 1));
  }

  while (head < tail) {
    const p = queue[head++];
    const x = p % width;
    const y = (p - x) / width;
    if (x > 0) tryPush(p - 1);
    if (x + 1 < width) tryPush(p + 1);
    if (y > 0) tryPush(p - width);
    if (y + 1 < height) tryPush(p + width);
  }

  for (let i = 0; i < total; i++) {
    fg[i] = visited[i] ? 0 : 1;
  }

  return { fg, hasTransparentBg: false, bgRgb: [bgR, bgG, bgB] };
}

function removeSmallComponents(bin, width, height, minArea) {
  if (minArea <= 1) return bin;
  const total = width * height;
  const visited = new Uint8Array(total);
  const out = new Uint8Array(total);
  const stack = new Int32Array(total);
  const comp = new Int32Array(total);

  for (let i = 0; i < total; i++) {
    if (!bin[i] || visited[i]) continue;
    let sTop = 0;
    let cLen = 0;
    visited[i] = 1;
    stack[sTop++] = i;

    while (sTop > 0) {
      const p = stack[--sTop];
      comp[cLen++] = p;
      const x = p % width;
      const y = (p - x) / width;

      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= height) continue;
        const row = ny * width;
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = x + dx;
          if (nx < 0 || nx >= width) continue;
          const np = row + nx;
          if (bin[np] && !visited[np]) {
            visited[np] = 1;
            stack[sTop++] = np;
          }
        }
      }
    }

    if (cLen >= minArea) {
      for (let k = 0; k < cLen; k++) {
        out[comp[k]] = 1;
      }
    }
  }
  return out;
}

function dilate4(bin, width, height) {
  const out = new Uint8Array(bin);
  for (let y = 1; y < height - 1; y++) {
    const row = y * width;
    for (let x = 1; x < width - 1; x++) {
      const p = row + x;
      if (bin[p]) {
        out[p - 1] = 1;
        out[p + 1] = 1;
        out[p - width] = 1;
        out[p + width] = 1;
      }
    }
  }
  return out;
}

function extractLineMask(rgba, fg, width, height, options) {
  const total = width * height;
  const lum = new Float32Array(total);
  let darkCnt = 0;
  let lightCnt = 0;
  let midCnt = 0;

  for (let i = 0; i < total; i++) {
    if (!fg[i]) {
      lum[i] = 255;
      lightCnt++;
      continue;
    }
    const o = i * 4;
    const l = 0.299 * rgba[o] + 0.587 * rgba[o + 1] + 0.114 * rgba[o + 2];
    lum[i] = l;
    if (l < 110) darkCnt++;
    else if (l > 210) lightCnt++;
    else midCnt++;
  }

  const isLineArt = (darkCnt + lightCnt) / Math.max(1, total) > 0.68 && darkCnt > total * 0.005;
  const bin = new Uint8Array(total);

  if (isLineArt) {
    const thresh = options.detail_level === 'ultra' ? 185 : options.detail_level === 'low' ? 145 : 168;
    for (let i = 0; i < total; i++) {
      if (fg[i] && lum[i] < thresh) bin[i] = 1;
    }
  } else {
    // Smooth 3x3 Gaussian pass
    const smooth = new Float32Array(total);
    for (let y = 1; y < height - 1; y++) {
      const r0 = (y - 1) * width;
      const r1 = y * width;
      const r2 = (y + 1) * width;
      for (let x = 1; x < width - 1; x++) {
        smooth[r1 + x] =
          (lum[r0 + x - 1] + 2 * lum[r0 + x] + lum[r0 + x + 1] +
            2 * lum[r1 + x - 1] + 4 * lum[r1 + x] + 2 * lum[r1 + x + 1] +
            lum[r2 + x - 1] + 2 * lum[r2 + x] + lum[r2 + x + 1]) / 16;
      }
    }

    // Sobel gradient + dark ridge extraction for photo-to-stock line art
    const edgeThresh = options.detail_level === 'ultra' ? 32 : options.detail_level === 'high' ? 44 : options.detail_level === 'medium' ? 58 : 74;
    for (let y = 1; y < height - 1; y++) {
      const r0 = (y - 1) * width;
      const r1 = y * width;
      const r2 = (y + 1) * width;
      for (let x = 1; x < width - 1; x++) {
        const p = r1 + x;
        if (!fg[p]) continue;
        const gx =
          -smooth[r0 + x - 1] + smooth[r0 + x + 1] +
          -2 * smooth[r1 + x - 1] + 2 * smooth[r1 + x + 1] +
          -smooth[r2 + x - 1] + smooth[r2 + x + 1];
        const gy =
          -smooth[r0 + x - 1] - 2 * smooth[r0 + x] - smooth[r0 + x + 1] +
          smooth[r2 + x - 1] + 2 * smooth[r2 + x] + smooth[r2 + x + 1];
        const grad = Math.hypot(gx, gy);
        if (grad >= edgeThresh || lum[p] < 48) {
          bin[p] = 1;
        }
      }
    }
  }

  const minAreaMap = { low: 28, medium: 14, high: 6, ultra: 3 };
  const minArea = minAreaMap[options.detail_level] || 8;
  let cleaned = removeSmallComponents(bin, width, height, minArea);

  if (options.line_thickness === 'thick' && !options.no_fill) {
    cleaned = dilate4(cleaned, width, height);
  }

  return cleaned;
}

function estimateStrokeWidth(bin, width, height) {
  let fgTotal = 0;
  let interior = 0;
  for (let y = 1; y < height - 1; y++) {
    const row = y * width;
    for (let x = 1; x < width - 1; x++) {
      const p = row + x;
      if (!bin[p]) continue;
      fgTotal++;
      if (bin[p - 1] && bin[p + 1] && bin[p - width] && bin[p + width]) {
        interior++;
      }
    }
  }
  if (!fgTotal) return 3.0;
  const edgeRatio = (fgTotal - interior) / fgTotal;
  const est = edgeRatio > 0.05 ? 2.0 / edgeRatio : 6.0;
  return Math.max(1.8, Math.min(18.0, est));
}

function zhangSuenThin(bin, width, height) {
  const img = new Uint8Array(bin);
  const toClear = [];
  let changing = true;
  let iters = 0;

  while (changing && iters < 140) {
    changing = false;
    iters++;

    for (let step = 0; step < 2; step++) {
      toClear.length = 0;
      for (let y = 1; y < height - 1; y++) {
        const r0 = (y - 1) * width;
        const r1 = y * width;
        const r2 = (y + 1) * width;
        for (let x = 1; x < width - 1; x++) {
          const idx = r1 + x;
          if (!img[idx]) continue;

          const p2 = img[r0 + x];
          const p3 = img[r0 + x + 1];
          const p4 = img[r1 + x + 1];
          const p5 = img[r2 + x + 1];
          const p6 = img[r2 + x];
          const p7 = img[r2 + x - 1];
          const p8 = img[r1 + x - 1];
          const p9 = img[r0 + x - 1];

          const nSum = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9;
          if (nSum < 2 || nSum > 6) continue;

          const transitions =
            (p2 === 0 && p3 === 1 ? 1 : 0) +
            (p3 === 0 && p4 === 1 ? 1 : 0) +
            (p4 === 0 && p5 === 1 ? 1 : 0) +
            (p5 === 0 && p6 === 1 ? 1 : 0) +
            (p6 === 0 && p7 === 1 ? 1 : 0) +
            (p7 === 0 && p8 === 1 ? 1 : 0) +
            (p8 === 0 && p9 === 1 ? 1 : 0) +
            (p9 === 0 && p2 === 1 ? 1 : 0);
          if (transitions !== 1) continue;

          if (step === 0) {
            if (p2 * p4 * p6 !== 0 || p4 * p6 * p8 !== 0) continue;
          } else {
            if (p2 * p4 * p8 !== 0 || p2 * p6 * p8 !== 0) continue;
          }
          toClear.push(idx);
        }
      }
      if (toClear.length > 0) {
        changing = true;
        for (let i = 0; i < toClear.length; i++) img[toClear[i]] = 0;
      }
    }
  }
  return img;
}

function rdpSimplify(pts, eps) {
  if (pts.length <= 2) return pts;
  const first = pts[0];
  const last = pts[pts.length - 1];
  const dx = last[0] - first[0];
  const dy = last[1] - first[1];
  const lenSq = dx * dx + dy * dy;

  let maxDist = 0;
  let maxIdx = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    let dist;
    if (lenSq < 1e-9) {
      dist = Math.hypot(pts[i][0] - first[0], pts[i][1] - first[1]);
    } else {
      const t = Math.max(0, Math.min(1, ((pts[i][0] - first[0]) * dx + (pts[i][1] - first[1]) * dy) / lenSq));
      const projX = first[0] + t * dx;
      const projY = first[1] + t * dy;
      dist = Math.hypot(pts[i][0] - projX, pts[i][1] - projY);
    }
    if (dist > maxDist) {
      maxDist = dist;
      maxIdx = i;
    }
  }

  if (maxDist > eps) {
    const left = rdpSimplify(pts.slice(0, maxIdx + 1), eps);
    const right = rdpSimplify(pts.slice(maxIdx), eps);
    return left.slice(0, -1).concat(right);
  }
  return [first, last];
}

function polylineToBezierPath(pts, closed, cornerStyle) {
  if (pts.length < 2) return '';
  const fmt = (n) => Number(n.toFixed(2));

  if (cornerStyle === 'sharp' || pts.length === 2) {
    const parts = [`M ${fmt(pts[0][0])} ${fmt(pts[0][1])}`];
    for (let i = 1; i < pts.length; i++) {
      parts.push(`L ${fmt(pts[i][0])} ${fmt(pts[i][1])}`);
    }
    if (closed) parts.push('Z');
    return parts.join(' ');
  }

  const tension = cornerStyle === 'smooth' ? 0.38 : 0.24;
  const n = pts.length;
  const parts = [`M ${fmt(pts[0][0])} ${fmt(pts[0][1])}`];

  const getPt = (idx) => {
    if (closed) return pts[(idx + n) % n];
    return pts[Math.max(0, Math.min(n - 1, idx))];
  };

  const count = closed ? n : n - 1;
  for (let i = 0; i < count; i++) {
    const p0 = getPt(i - 1);
    const p1 = getPt(i);
    const p2 = getPt(i + 1);
    const p3 = getPt(i + 2);

    const cp1x = p1[0] + (p2[0] - p0[0]) * tension;
    const cp1y = p1[1] + (p2[1] - p0[1]) * tension;
    const cp2x = p2[0] - (p3[0] - p1[0]) * tension;
    const cp2y = p2[1] - (p3[1] - p1[1]) * tension;

    parts.push(
      `C ${fmt(cp1x)} ${fmt(cp1y)}, ${fmt(cp2x)} ${fmt(cp2y)}, ${fmt(p2[0])} ${fmt(p2[1])}`
    );
  }
  if (closed) parts.push('Z');
  return parts.join(' ');
}

function skeletonToBezierPaths(skel, width, height, options) {
  const dirs = [
    [-1, 0], [1, 0], [0, -1], [0, 1],
    [-1, -1], [-1, 1], [1, -1], [1, 1],
  ];

  const active = [];
  const deg = new Uint8Array(width * height);

  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      const p = row + x;
      if (!skel[p]) continue;
      active.push(p);
      let cnt = 0;
      for (let d = 0; d < 8; d++) {
        const nx = x + dirs[d][1];
        const ny = y + dirs[d][0];
        if (nx >= 0 && nx < width && ny >= 0 && ny < height && skel[ny * width + nx]) {
          cnt++;
        }
      }
      deg[p] = cnt;
    }
  }

  if (active.length === 0) return [];

  const visitedEdges = new Set();
  const edgeKey = (a, b) => (a < b ? `${a}_${b}` : `${b}_${a}`);

  const getNeighbors = (p) => {
    const x = p % width;
    const y = (p - x) / width;
    const list = [];
    for (let d = 0; d < 8; d++) {
      const nx = x + dirs[d][1];
      const ny = y + dirs[d][0];
      if (nx >= 0 && nx < width && ny >= 0 && ny < height) {
        const np = ny * width + nx;
        if (skel[np]) list.push(np);
      }
    }
    return list;
  };

  const traceChain = (startP, firstNext) => {
    const chain = [startP, firstNext];
    visitedEdges.add(edgeKey(startP, firstNext));
    let prev = startP;
    let curr = firstNext;

    while (true) {
      if (curr === startP) break;
      const unvisited = getNeighbors(curr).filter((nb) => nb !== prev && !visitedEdges.has(edgeKey(curr, nb)));
      if (unvisited.length === 0) break;

      let chosen = unvisited[0];
      if (unvisited.length > 1) {
        const back = chain[Math.max(0, chain.length - 6)];
        const bx = back % width;
        const by = (back - bx) / width;
        const cx = curr % width;
        const cy = (curr - cx) / width;
        const vx = cx - bx;
        const vy = cy - by;
        const vn = Math.hypot(vx, vy) || 1;
        let bestDot = 0.45;
        let bestNb = null;
        for (const nb of unvisited) {
          const nbx = nb % width;
          const nby = (nb - nbx) / width;
          const dx = nbx - cx;
          const dy = nby - cy;
          const dn = Math.hypot(dx, dy) || 1;
          const dot = (vx * dx + vy * dy) / (vn * dn);
          if (dot > bestDot) {
            bestDot = dot;
            bestNb = nb;
          }
        }
        if (bestNb === null) break;
        chosen = bestNb;
      }

      visitedEdges.add(edgeKey(curr, chosen));
      chain.push(chosen);
      prev = curr;
      curr = chosen;
    }
    return chain;
  };

  const rawChains = [];
  // Pass 1: endpoints / junctions first
  for (const p of active) {
    if (deg[p] !== 2) {
      for (const nb of getNeighbors(p)) {
        if (!visitedEdges.has(edgeKey(p, nb))) {
          rawChains.push(traceChain(p, nb));
        }
      }
    }
  }
  // Pass 2: closed loops
  for (const p of active) {
    for (const nb of getNeighbors(p)) {
      if (!visitedEdges.has(edgeKey(p, nb))) {
        rawChains.push(traceChain(p, nb));
      }
    }
  }

  const epsMap = { low: 0.9, medium: 1.4, high: 2.0, ultra: 2.8 };
  const eps = epsMap[options.smoothing] || 1.6;
  const cornerStyle = options.corner_style || 'balanced';
  const paths = [];

  for (const chain of rawChains) {
    if (chain.length < 3) continue;
    const closed = chain.length > 5 && chain[0] === chain[chain.length - 1];
    const pts = (closed ? chain.slice(0, -1) : chain).map((p) => {
      const x = p % width;
      const y = (p - x) / width;
      return [x, y];
    });
    const simplified = rdpSimplify(pts, eps);
    if (simplified.length < 2) continue;
    const d = polylineToBezierPath(simplified, closed, cornerStyle);
    if (d) paths.push(d);
  }

  return paths;
}

async function writeBinaryPngForPotrace(bin, width, height, outPath) {
  const total = width * height;
  const gray = Buffer.allocUnsafe(total);
  for (let i = 0; i < total; i++) {
    gray[i] = bin[i] ? 0 : 255;
  }
  await sharp(gray, { raw: { width, height, channels: 1 } }).png().toFile(outPath);
}

async function fallbackMonochromePreprocess(inputPath, outputPngPath, options) {
  const { data, width, height, origWidth, origHeight } = await loadWorkingRgba(inputPath, options);
  const { fg } = estimateBackgroundMask(data, width, height, options.bg_removal !== false);
  const lineMask = extractLineMask(data, fg, width, height, options);
  const detectedStrokeWidth = estimateStrokeWidth(lineMask, width, height);

  if (options.no_fill) {
    const skel = zhangSuenThin(lineMask, width, height);
    const paths = skeletonToBezierPaths(skel, width, height, options);
    if (paths.length > 0) {
      return {
        width,
        height,
        original_width: origWidth,
        original_height: origHeight,
        mode: 'single_stroke',
        paths,
        has_solid_mask: false,
        detected_stroke_width: detectedStrokeWidth,
        fallback: true,
      };
    }

    await writeBinaryPngForPotrace(lineMask, width, height, outputPngPath);
    return {
      width,
      height,
      original_width: origWidth,
      original_height: origHeight,
      mode: 'single_stroke',
      paths: [],
      has_solid_mask: true,
      detected_stroke_width: detectedStrokeWidth,
      fallback: true,
    };
  }

  await writeBinaryPngForPotrace(lineMask, width, height, outputPngPath);
  return {
    width,
    height,
    original_width: origWidth,
    original_height: origHeight,
    mode: 'filled',
    detected_stroke_width: detectedStrokeWidth,
    fallback: true,
  };
}

function rgbToHex(r, g, b) {
  const h = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${h(r)}${h(g)}${h(b)}`.toUpperCase();
}

async function fallbackColorPreprocess(inputPath, outputDir, options) {
  fs.mkdirSync(outputDir, { recursive: true });
  const { data, width, height, origWidth, origHeight } = await loadWorkingRgba(inputPath, options);
  const { fg } = estimateBackgroundMask(data, width, height, options.bg_removal !== false);
  const total = width * height;

  // Collect foreground samples
  const samples = [];
  const stride = Math.max(1, Math.floor(total / 8000));
  for (let i = 0; i < total; i += stride) {
    if (!fg[i]) continue;
    const o = i * 4;
    samples.push([data[o], data[o + 1], data[o + 2]]);
  }

  if (samples.length === 0) {
    return {
      width,
      height,
      original_width: origWidth,
      original_height: origHeight,
      mode: options.no_fill ? 'color_stroke' : 'color_vector',
      layers: [],
      fallback: true,
    };
  }

  const k = Math.max(2, Math.min(20, parseInt(options.color_count || '8', 10) || 8, samples.length));
  // Deterministic farthest-point initialization
  const centroids = [samples[0].slice()];
  while (centroids.length < k) {
    let bestSample = samples[0];
    let bestDist = -1;
    for (let s = 0; s < samples.length; s++) {
      const pt = samples[s];
      let minD = Infinity;
      for (let c = 0; c < centroids.length; c++) {
        const d =
          (pt[0] - centroids[c][0]) ** 2 +
          (pt[1] - centroids[c][1]) ** 2 +
          (pt[2] - centroids[c][2]) ** 2;
        if (d < minD) minD = d;
      }
      if (minD > bestDist) {
        bestDist = minD;
        bestSample = pt;
      }
    }
    centroids.push(bestSample.slice());
  }

  // Run K-Means iterations
  for (let iter = 0; iter < 10; iter++) {
    const sumR = new Float64Array(k);
    const sumG = new Float64Array(k);
    const sumB = new Float64Array(k);
    const cnt = new Int32Array(k);

    for (let s = 0; s < samples.length; s++) {
      const pt = samples[s];
      let bestC = 0;
      let bestD = Infinity;
      for (let c = 0; c < k; c++) {
        const d =
          (pt[0] - centroids[c][0]) ** 2 +
          (pt[1] - centroids[c][1]) ** 2 +
          (pt[2] - centroids[c][2]) ** 2;
        if (d < bestD) {
          bestD = d;
          bestC = c;
        }
      }
      sumR[bestC] += pt[0];
      sumG[bestC] += pt[1];
      sumB[bestC] += pt[2];
      cnt[bestC]++;
    }

    for (let c = 0; c < k; c++) {
      if (cnt[c] > 0) {
        centroids[c][0] = sumR[c] / cnt[c];
        centroids[c][1] = sumG[c] / cnt[c];
        centroids[c][2] = sumB[c] / cnt[c];
      }
    }
  }

  // Deduplicate very close centroids
  const merged = [];
  for (const c of centroids) {
    const dup = merged.find(
      (m) => (m[0] - c[0]) ** 2 + (m[1] - c[1]) ** 2 + (m[2] - c[2]) ** 2 < 18 * 18
    );
    if (!dup) merged.push(c);
  }

  const mCount = merged.length;
  const labels = new Int16Array(total).fill(-1);
  const areas = new Int32Array(mCount);

  for (let i = 0; i < total; i++) {
    if (!fg[i]) continue;
    const o = i * 4;
    const r = data[o];
    const g = data[o + 1];
    const b = data[o + 2];
    let bestC = 0;
    let bestD = Infinity;
    for (let c = 0; c < mCount; c++) {
      const d = (r - merged[c][0]) ** 2 + (g - merged[c][1]) ** 2 + (b - merged[c][2]) ** 2;
      if (d < bestD) {
        bestD = d;
        bestC = c;
      }
    }
    labels[i] = bestC;
    areas[bestC]++;
  }

  const minArea = { low: 36, medium: 18, high: 9, ultra: 4 }[options.detail_level] || 10;
  const isColorStroke = Boolean(options.no_fill || options.vector_mode === 'color_stroke');
  const layers = [];

  for (let c = 0; c < mCount; c++) {
    if (areas[c] < minArea) continue;
    const rawMask = new Uint8Array(total);
    for (let i = 0; i < total; i++) {
      if (labels[i] === c) rawMask[i] = 1;
    }
    const cleanMask = removeSmallComponents(rawMask, width, height, minArea);
    let cleanArea = 0;
    for (let i = 0; i < total; i++) if (cleanMask[i]) cleanArea++;
    if (cleanArea < minArea) continue;

    const hexColor = rgbToHex(merged[c][0], merged[c][1], merged[c][2]);

    if (isColorStroke) {
      const skel = zhangSuenThin(cleanMask, width, height);
      const paths = skeletonToBezierPaths(skel, width, height, options);
      if (paths.length > 0) {
        layers.push({ color: hexColor, area: cleanArea, paths });
      } else {
        const solidFile = path.join(outputDir, `solid_${c}.png`);
        await writeBinaryPngForPotrace(cleanMask, width, height, solidFile);
        layers.push({ color: hexColor, area: cleanArea, paths: [], solid_file: solidFile });
      }
    } else {
      const layerFile = path.join(outputDir, `layer_${c}.png`);
      await writeBinaryPngForPotrace(cleanMask, width, height, layerFile);
      layers.push({ file: layerFile, color: hexColor, area: cleanArea });
    }
  }

  layers.sort((a, b) => b.area - a.area);

  return {
    width,
    height,
    original_width: origWidth,
    original_height: origHeight,
    mode: isColorStroke ? 'color_stroke' : 'color_vector',
    layers,
    detected_stroke_width: 3.0,
    fallback: true,
  };
}

module.exports = {
  fallbackMonochromePreprocess,
  fallbackColorPreprocess,
};
