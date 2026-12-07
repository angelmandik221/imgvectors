const { parseSvgPathData } = require('./path_exporters');

function fmt(n) {
  return Number.isFinite(n) ? Number(n.toFixed(2)) : 0;
}

function commandsToD(cmds) {
  const out = [];
  for (const c of cmds) {
    if (c.type === 'M') {
      out.push(`M ${fmt(c.x)} ${fmt(c.y)}`);
    } else if (c.type === 'L') {
      out.push(`L ${fmt(c.x)} ${fmt(c.y)}`);
    } else if (c.type === 'C') {
      out.push(`C ${fmt(c.x1)} ${fmt(c.y1)} ${fmt(c.x2)} ${fmt(c.y2)} ${fmt(c.x)} ${fmt(c.y)}`);
    } else if (c.type === 'Z') {
      out.push('Z');
    }
  }
  return out.join(' ');
}

function sampleCubic(x0, y0, x1, y1, x2, y2, x3, y3, steps = 12) {
  const pts = [];
  for (let s = 1; s <= steps; s++) {
    const t = s / steps;
    const mt = 1 - t;
    pts.push({
      x: mt * mt * mt * x0 + 3 * mt * mt * t * x1 + 3 * mt * t * t * x2 + t * t * t * x3,
      y: mt * mt * mt * y0 + 3 * mt * mt * t * y1 + 3 * mt * t * t * y2 + t * t * t * y3,
    });
  }
  return pts;
}

function commandsToPolygon(cmds) {
  const pts = [];
  let cx = 0;
  let cy = 0;
  for (const c of cmds) {
    if (c.type === 'M' || c.type === 'L') {
      pts.push({ x: c.x, y: c.y });
      cx = c.x;
      cy = c.y;
    } else if (c.type === 'C') {
      pts.push(...sampleCubic(cx, cy, c.x1, c.y1, c.x2, c.y2, c.x, c.y, 12));
      cx = c.x;
      cy = c.y;
    }
  }
  return pts;
}

function isSubpathInsidePolygon(childPoly, candPoly) {
  if (!childPoly.length || candPoly.length < 3) return false;
  const sampleCount = Math.min(9, childPoly.length);
  const step = Math.max(1, Math.floor(childPoly.length / sampleCount));
  let hits = 0;
  let tested = 0;
  for (let idx = 0; idx < childPoly.length && tested < sampleCount; idx += step) {
    tested++;
    if (pointInPolygon(childPoly[idx].x, childPoly[idx].y, candPoly)) {
      hits++;
    }
  }
  return hits * 2 >= tested;
}

function pointInPolygon(px, py, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersect = (yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function splitIntoSubpaths(d) {
  const cmds = parseSvgPathData(d);
  if (!cmds.length) return [];

  const subpaths = [];
  let current = [];
  for (const c of cmds) {
    if (c.type === 'M') {
      if (current.length) subpaths.push(current);
      current = [c];
    } else {
      current.push(c);
    }
  }
  if (current.length) subpaths.push(current);

  return subpaths
    .map((subCmds) => {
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
      for (const c of subCmds) {
        if (c.type === 'M' || c.type === 'L') {
          include(c.x, c.y);
        } else if (c.type === 'C') {
          include(c.x1, c.y1);
          include(c.x2, c.y2);
          include(c.x, c.y);
        }
      }
      if (!Number.isFinite(minX)) return null;
      const width = Math.max(0, maxX - minX);
      const height = Math.max(0, maxY - minY);
      const poly = commandsToPolygon(subCmds);
      return {
        d: commandsToD(subCmds),
        minX,
        minY,
        maxX,
        maxY,
        width,
        height,
        area: width * height,
        poly,
        samplePt: poly[0] || { x: (minX + maxX) / 2, y: (minY + maxY) / 2 },
      };
    })
    .filter(Boolean);
}

/**
 * For filled shapes, keep inner cutout holes attached to their true enclosing outer shape
 * using point-in-polygon testing (so concave shapes never misclassify sibling holes as islands).
 */
function mergeHolesIntoParents(subpaths) {
  if (subpaths.length <= 1) return subpaths;

  const sorted = [...subpaths].sort((a, b) => b.area - a.area);
  const parentIdx = new Array(sorted.length).fill(-1);
  const depth = new Array(sorted.length).fill(0);

  for (let i = 0; i < sorted.length; i++) {
    const child = sorted[i];
    for (let j = i - 1; j >= 0; j--) {
      const cand = sorted[j];
      if (cand.area <= child.area * 1.02) continue;
      if (
        child.minX >= cand.minX - 0.5 &&
        child.maxX <= cand.maxX + 0.5 &&
        child.minY >= cand.minY - 0.5 &&
        child.maxY <= cand.maxY + 0.5 &&
        cand.poly.length >= 3 &&
        isSubpathInsidePolygon(child.poly, cand.poly)
      ) {
        parentIdx[i] = j;
        depth[i] = depth[j] + 1;
        break;
      }
    }
  }

  const combined = new Map();
  for (let i = 0; i < sorted.length; i++) {
    if (depth[i] % 2 === 1 && parentIdx[i] >= 0) {
      const p = parentIdx[i];
      if (combined.has(p)) {
        combined.get(p).d += ' ' + sorted[i].d;
        continue;
      }
    }
    combined.set(i, { ...sorted[i] });
  }

  return Array.from(combined.values());
}

/**
 * Cluster shapes into separate spatial groups using bounding-box proximity.
 */
function clusterShapes(shapes, canvasW, canvasH) {
  if (shapes.length <= 1) return shapes.length ? [shapes] : [];

  const tol = Math.max(2, Math.min(canvasW, canvasH) * 0.015);
  const n = shapes.length;
  const parent = Array.from({ length: n }, (_, i) => i);

  const find = (x) => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]];
      x = parent[x];
    }
    return x;
  };
  const union = (a, b) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };

  for (let i = 0; i < n; i++) {
    const a = shapes[i];
    for (let j = i + 1; j < n; j++) {
      const b = shapes[j];
      const overlapX = a.minX - tol <= b.maxX + tol && a.maxX + tol >= b.minX - tol;
      const overlapY = a.minY - tol <= b.maxY + tol && a.maxY + tol >= b.minY - tol;
      if (overlapX && overlapY) {
        union(i, j);
      }
    }
  }

  const buckets = new Map();
  for (let i = 0; i < n; i++) {
    const root = find(i);
    if (!buckets.has(root)) buckets.set(root, []);
    buckets.get(root).push(shapes[i]);
  }

  const groups = Array.from(buckets.values()).map((items) => {
    items.sort((a, b) => (a.minX - b.minX) || (a.minY - b.minY));
    const minX = Math.min(...items.map((x) => x.minX));
    const minY = Math.min(...items.map((x) => x.minY));
    return { items, minX, minY };
  });

  groups.sort((a, b) => (a.minX - b.minX) || (a.minY - b.minY));
  return groups.map((g) => g.items);
}

/**
 * Split compound Potrace paths in an SVG into separate <path> elements organized into
 * individual spatial <g> groups so each object/icon can be selected independently.
 */
function splitCompoundPathsIntoGroups(svgString) {
  const vbMatch = /\bviewBox="0\s+0\s+([\d.]+)\s+([\d.]+)"/i.exec(svgString);
  const canvasW = vbMatch ? parseFloat(vbMatch[1]) : 1000;
  const canvasH = vbMatch ? parseFloat(vbMatch[2]) : 1000;

  let groupCounter = 0;

  const withGroups = svgString.replace(/<g\b([^>]*)>([\s\S]*?)<\/g>/gi, (full, gAttrs, gBody) => {
    const isStrokeOnly = /\bfill="none"/i.test(gAttrs) || (/\bstroke="/i.test(gAttrs) && !/\bfill="(?!none)/i.test(gAttrs));
    const idMatch = /\bid="([^"]+)"/i.exec(gAttrs);
    const origId = idMatch ? idMatch[1] : '';
    const cleanAttrs = gAttrs.replace(/\s*\bid="[^"]*"/i, '').trim();

    const rawSubpaths = [];
    const pathRegex = /<path\b([^>]*)>/gi;
    let pMatch;
    while ((pMatch = pathRegex.exec(gBody)) !== null) {
      const attrs = pMatch[1];
      const dMatch = /\bd="([^"]+)"/i.exec(attrs);
      if (dMatch && dMatch[1]) {
        const extraAttrs = [];
        const clsMatch = /\bclass="([^"]+)"/i.exec(attrs);
        const plMatch = /\bpathLength="([^"]+)"/i.exec(attrs);
        const stMatch = /\bstyle="([^"]+)"/i.exec(attrs);
        if (clsMatch) extraAttrs.push(`class="${clsMatch[1]}"`);
        if (plMatch) extraAttrs.push(`pathLength="${plMatch[1]}"`);
        if (stMatch) extraAttrs.push(`style="${stMatch[1]}"`);
        const extraStr = extraAttrs.length ? ` ${extraAttrs.join(' ')}` : '';
        for (const sub of splitIntoSubpaths(dMatch[1])) {
          sub.extraStr = extraStr;
          rawSubpaths.push(sub);
        }
      }
    }

    if (!rawSubpaths.length) return full;

    const shapes = isStrokeOnly ? rawSubpaths : mergeHolesIntoParents(rawSubpaths);
    const groups = clusterShapes(shapes, canvasW, canvasH);

    return groups
      .map((items, localIdx) => {
        groupCounter++;
        const groupId = origId.startsWith('color-layer-')
          ? `${origId}-group-${localIdx + 1}`
          : `vector-group-${groupCounter}`;
        const pathsMarkup = items
          .map((item, idx) => `      <path id="group-${groupCounter}-path-${idx + 1}"${item.extraStr || ''} d="${item.d}"/>`)
          .join('\n');
        const attrStr = cleanAttrs ? ` ${cleanAttrs}` : '';
        return `<g id="${groupId}"${attrStr}>\n${pathsMarkup}\n  </g>`;
      })
      .join('\n  ');
  });

  return withGroups;
}

module.exports = {
  splitCompoundPathsIntoGroups,
  splitIntoSubpaths,
  mergeHolesIntoParents,
  clusterShapes,
};
