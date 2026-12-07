/**
 * Genuine Vector Path Parser & Multi-Format Exporters (SVG -> EPS, Vector PDF, AutoCAD DXF)
 * Zero embedded rasters: every exported EPS, PDF, and DXF contains pure mathematical Bezier/polyline geometry.
 */

function hexToRgbNorm(hex) {
  const clean = (hex || '#000000').replace('#', '').trim();
  const full = clean.length === 3
    ? clean.split('').map((c) => c + c).join('')
    : clean.padEnd(6, '0').slice(0, 6);
  const r = parseInt(full.slice(0, 2), 16) / 255;
  const g = parseInt(full.slice(2, 4), 16) / 255;
  const b = parseInt(full.slice(4, 6), 16) / 255;
  return {
    r: Number.isFinite(r) ? r : 0,
    g: Number.isFinite(g) ? g : 0,
    b: Number.isFinite(b) ? b : 0,
  };
}

/**
 * Tokenize & convert an SVG path `d` string into absolute commands: M, L, C, Z.
 */
function parseSvgPathData(d) {
  const tokens = d.match(/[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+)(?:[eE][-+]?\d+)?/g) || [];
  const commands = [];
  let i = 0;
  let cmd = '';
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;
  let prevCtrlX = 0;
  let prevCtrlY = 0;

  const nextNum = () => parseFloat(tokens[i++]);
  const isNum = (tok) => tok !== undefined && !/^[a-zA-Z]$/.test(tok);

  while (i < tokens.length) {
    if (/^[a-zA-Z]$/.test(tokens[i])) {
      cmd = tokens[i++];
      if (cmd === 'Z' || cmd === 'z') {
        commands.push({ type: 'Z' });
        cx = sx;
        cy = sy;
        continue;
      }
    }

    const rel = cmd === cmd.toLowerCase();
    const upper = cmd.toUpperCase();

    if (upper === 'M') {
      const x = nextNum() + (rel ? cx : 0);
      const y = nextNum() + (rel ? cy : 0);
      cx = x;
      cy = y;
      sx = x;
      sy = y;
      commands.push({ type: 'M', x, y });
      cmd = rel ? 'l' : 'L';
    } else if (upper === 'L') {
      const x = nextNum() + (rel ? cx : 0);
      const y = nextNum() + (rel ? cy : 0);
      cx = x;
      cy = y;
      commands.push({ type: 'L', x, y });
    } else if (upper === 'H') {
      const x = nextNum() + (rel ? cx : 0);
      cx = x;
      commands.push({ type: 'L', x, y: cy });
    } else if (upper === 'V') {
      const y = nextNum() + (rel ? cy : 0);
      cy = y;
      commands.push({ type: 'L', x: cx, y });
    } else if (upper === 'C') {
      const x1 = nextNum() + (rel ? cx : 0);
      const y1 = nextNum() + (rel ? cy : 0);
      const x2 = nextNum() + (rel ? cx : 0);
      const y2 = nextNum() + (rel ? cy : 0);
      const x = nextNum() + (rel ? cx : 0);
      const y = nextNum() + (rel ? cy : 0);
      prevCtrlX = x2;
      prevCtrlY = y2;
      cx = x;
      cy = y;
      commands.push({ type: 'C', x1, y1, x2, y2, x, y });
    } else if (upper === 'S') {
      const x1 = 2 * cx - prevCtrlX;
      const y1 = 2 * cy - prevCtrlY;
      const x2 = nextNum() + (rel ? cx : 0);
      const y2 = nextNum() + (rel ? cy : 0);
      const x = nextNum() + (rel ? cx : 0);
      const y = nextNum() + (rel ? cy : 0);
      prevCtrlX = x2;
      prevCtrlY = y2;
      cx = x;
      cy = y;
      commands.push({ type: 'C', x1, y1, x2, y2, x, y });
    } else if (upper === 'Q') {
      const qx = nextNum() + (rel ? cx : 0);
      const qy = nextNum() + (rel ? cy : 0);
      const x = nextNum() + (rel ? cx : 0);
      const y = nextNum() + (rel ? cy : 0);
      const x1 = cx + (2 / 3) * (qx - cx);
      const y1 = cy + (2 / 3) * (qy - cy);
      const x2 = x + (2 / 3) * (qx - x);
      const y2 = y + (2 / 3) * (qy - y);
      prevCtrlX = qx;
      prevCtrlY = qy;
      cx = x;
      cy = y;
      commands.push({ type: 'C', x1, y1, x2, y2, x, y });
    } else {
      // Skip unknown token safely
      if (!isNum(tokens[i])) i++;
      else i++;
    }
  }

  return commands;
}

function extractPathsFromSvg(svgString) {
  const paths = [];
  // Match leaf <g ...>...</g> blocks (supports outer <g id="stockline-all-groups"> wrapper)
  const groupRegex = /<g\b([^>]*)>((?:(?!<g\b)[\s\S])*?)<\/g>/gi;
  let gMatch;
  let foundGrouped = false;

  while ((gMatch = groupRegex.exec(svgString)) !== null) {
    const gAttrs = gMatch[1];
    const gBody = gMatch[2];
    const gIdMatch = /\bid="([^"]+)"/i.exec(gAttrs);
    const groupId = gIdMatch ? gIdMatch[1] : `group-${paths.length}`;
    const gFillMatch = /\bfill="([^"]+)"/i.exec(gAttrs);
    const gStrokeMatch = /\bstroke="([^"]+)"/i.exec(gAttrs);
    const gWidthMatch = /\bstroke-width="([\d.]+)"/i.exec(gAttrs);
    const groupFillRaw = gFillMatch ? gFillMatch[1] : null;
    const groupStroke = gStrokeMatch && gStrokeMatch[1] !== 'none' ? gStrokeMatch[1] : null;
    const groupStrokeWidth = gWidthMatch ? parseFloat(gWidthMatch[1]) : 3.0;

    const pathRegex = /<path\b([^>]*)>/gi;
    let pMatch;
    while ((pMatch = pathRegex.exec(gBody)) !== null) {
      const attrs = pMatch[1];
      const dMatch = /\bd="([^"]+)"/i.exec(attrs);
      const pFillMatch = /\bfill="([^"]+)"/i.exec(attrs);
      const pStrokeMatch = /\bstroke="([^"]+)"/i.exec(attrs);
      const pWidthMatch = /\bstroke-width="([\d.]+)"/i.exec(attrs);

      const fillRaw = pFillMatch ? pFillMatch[1] : groupFillRaw;
      const stroke = (pStrokeMatch && pStrokeMatch[1] !== 'none' ? pStrokeMatch[1] : null) || groupStroke;
      const strokeWidth = pWidthMatch ? parseFloat(pWidthMatch[1]) : groupStrokeWidth;
      const isStrokeOnly = fillRaw === 'none' || (!fillRaw && Boolean(stroke));

      if (dMatch && dMatch[1]) {
        paths.push({
          d: dMatch[1],
          fill: isStrokeOnly ? null : fillRaw,
          stroke,
          strokeWidth,
          isStrokeOnly,
          groupId,
        });
        foundGrouped = true;
      }
    }
  }

  if (!foundGrouped) {
    const pathRegex = /<path\b([^>]*)>/gi;
    let match;
    while ((match = pathRegex.exec(svgString)) !== null) {
      const attrs = match[1];
      const dMatch = /\bd="([^"]+)"/i.exec(attrs);
      const pFillMatch = /\bfill="([^"]+)"/i.exec(attrs);
      const pStrokeMatch = /\bstroke="([^"]+)"/i.exec(attrs);
      const isStrokeOnly = (pFillMatch && pFillMatch[1] === 'none') || (!pFillMatch && Boolean(pStrokeMatch));
      if (dMatch && dMatch[1]) {
        paths.push({
          d: dMatch[1],
          fill: isStrokeOnly ? null : (pFillMatch ? pFillMatch[1] : null),
          stroke: pStrokeMatch && pStrokeMatch[1] !== 'none' ? pStrokeMatch[1] : null,
          strokeWidth: 3.0,
          isStrokeOnly,
        });
      }
    }
  }

  const widthMatch = /\bviewBox="0\s+0\s+([\d.]+)\s+([\d.]+)"/i.exec(svgString)
    || /\bwidth="([\d.]+)"[^>]*\bheight="([\d.]+)"/i.exec(svgString);
  const width = widthMatch ? parseFloat(widthMatch[1]) : 1000;
  const height = widthMatch ? parseFloat(widthMatch[2]) : 1000;

  return { width, height, paths };
}

function countSvgMetrics(svgString) {
  const { paths } = extractPathsFromSvg(svgString);
  let nodeCount = 0;
  let subpathCount = 0;
  for (const item of paths) {
    const cmds = parseSvgPathData(item.d);
    for (const c of cmds) {
      if (c.type === 'M') subpathCount++;
      if (c.type === 'M' || c.type === 'L' || c.type === 'C') nodeCount++;
    }
  }
  return { pathCount: subpathCount || paths.length, nodeCount };
}

/**
 * Extract anchor points & Bezier handles (capped for UI node overlay performance).
 */
function extractPreviewNodes(svgString, maxNodes = 450) {
  const { width, height, paths } = extractPathsFromSvg(svgString);
  const nodes = [];
  for (const item of paths) {
    const cmds = parseSvgPathData(item.d);
    for (const c of cmds) {
      if (c.type === 'M' || c.type === 'L') {
        nodes.push({ x: c.x, y: c.y, type: 'anchor' });
      } else if (c.type === 'C') {
        nodes.push({ x: c.x, y: c.y, x1: c.x1, y1: c.y1, x2: c.x2, y2: c.y2, type: 'bezier' });
      }
      if (nodes.length >= maxNodes) break;
    }
    if (nodes.length >= maxNodes) break;
  }
  return { width, height, nodes };
}

/**
 * Generate genuine Encapsulated PostScript (EPSF-3.0) with true Bezier curves.
 */
function svgToEps(svgString, options = {}) {
  const { width, height, paths } = extractPathsFromSvg(svgString);
  const defaultRgb = hexToRgbNorm(options.lineColor || '#000000');
  const bgMode = options.background || 'transparent';

  const lines = [
    '%!PS-Adobe-3.0 EPSF-3.0',
    `%%BoundingBox: 0 0 ${Math.ceil(width)} ${Math.ceil(height)}`,
    `%%HiResBoundingBox: 0.00 0.00 ${width.toFixed(2)} ${height.toFixed(2)}`,
    '%%Creator: StockLine AI Vector Engine',
    '%%Title: StockLine AI Vector Artwork',
    '%%LanguageLevel: 2',
    '%%Pages: 1',
    '%%EndComments',
    '%%BeginProlog',
    '/M { moveto } bind def',
    '/L { lineto } bind def',
    '/C { curveto } bind def',
    '/Z { closepath } bind def',
    '%%EndProlog',
    '%%Page: 1 1',
    'gsave',
  ];

  if (bgMode === 'white' || bgMode === 'black') {
    const bgVal = bgMode === 'white' ? '1.000 1.000 1.000' : '0.045 0.055 0.078';
    lines.push(`${bgVal} setrgbcolor`);
    lines.push(`0 0 ${width.toFixed(2)} ${height.toFixed(2)} rectfill`);
  }

  let lastColorKey = '';
  let lastLineWidth = -1;
  let activeGroup = null;
  for (const item of paths) {
    const cmds = parseSvgPathData(item.d);
    if (!cmds.length) continue;
    const gId = item.groupId || 'default';
    if (gId !== activeGroup) {
      if (activeGroup !== null) lines.push('grestore');
      lines.push(`gsave % ${gId}`);
      activeGroup = gId;
      lastColorKey = '';
      lastLineWidth = -1;
    }
    const rgb = item.isStrokeOnly
      ? hexToRgbNorm(item.stroke || options.lineColor || '#000000')
      : (item.fill ? hexToRgbNorm(item.fill) : defaultRgb);
    const colorKey = `${rgb.r.toFixed(4)} ${rgb.g.toFixed(4)} ${rgb.b.toFixed(4)}`;
    if (colorKey !== lastColorKey) {
      lines.push(`${colorKey} setrgbcolor`);
      lastColorKey = colorKey;
    }
    if (item.isStrokeOnly && item.strokeWidth !== lastLineWidth) {
      lines.push(`${item.strokeWidth.toFixed(2)} setlinewidth 1 setlinecap 1 setlinejoin`);
      lastLineWidth = item.strokeWidth;
    }
    lines.push('newpath');
    for (const c of cmds) {
      if (c.type === 'M') {
        lines.push(`${c.x.toFixed(2)} ${(height - c.y).toFixed(2)} M`);
      } else if (c.type === 'L') {
        lines.push(`${c.x.toFixed(2)} ${(height - c.y).toFixed(2)} L`);
      } else if (c.type === 'C') {
        lines.push(
          `${c.x1.toFixed(2)} ${(height - c.y1).toFixed(2)} ` +
          `${c.x2.toFixed(2)} ${(height - c.y2).toFixed(2)} ` +
          `${c.x.toFixed(2)} ${(height - c.y).toFixed(2)} C`
        );
      } else if (c.type === 'Z') {
        lines.push('Z');
      }
    }
    lines.push(item.isStrokeOnly ? 'stroke' : 'eofill');
  }
  if (activeGroup !== null) lines.push('grestore');

  lines.push('grestore');
  lines.push('showpage');
  lines.push('%%EOF');
  return Buffer.from(lines.join('\n'), 'utf8');
}

/**
 * Generate genuine Vector PDF 1.4 with pure PDF vector path operators (m, l, c, h, f*).
 */
function svgToPdf(svgString, options = {}, infoDict = null) {
  const { width, height, paths } = extractPathsFromSvg(svgString);
  const defaultRgb = hexToRgbNorm(options.lineColor || '#000000');
  const bgMode = options.background || 'transparent';

  // Fit artboard cleanly onto a standard point size (max 792pt) preserving aspect ratio
  const scale = Math.min(1, 792 / Math.max(width, height));
  const pdfW = +(width * scale).toFixed(2);
  const pdfH = +(height * scale).toFixed(2);

  const streamParts = ['q'];
  if (bgMode === 'white' || bgMode === 'black') {
    const bgVal = bgMode === 'white' ? '1.000 1.000 1.000' : '0.045 0.055 0.078';
    streamParts.push(`${bgVal} rg`);
    streamParts.push(`0 0 ${pdfW} ${pdfH} re f`);
  }

  let lastColorKey = '';
  let lastLineWidth = -1;
  let activeGroup = null;
  for (const item of paths) {
    const cmds = parseSvgPathData(item.d);
    if (!cmds.length) continue;
    const gId = item.groupId || 'default';
    if (gId !== activeGroup) {
      if (activeGroup !== null) streamParts.push('Q');
      streamParts.push('q');
      activeGroup = gId;
      lastColorKey = '';
      lastLineWidth = -1;
    }
    const rgb = item.isStrokeOnly
      ? hexToRgbNorm(item.stroke || options.lineColor || '#000000')
      : (item.fill ? hexToRgbNorm(item.fill) : defaultRgb);
    const colorKey = `${rgb.r.toFixed(4)} ${rgb.g.toFixed(4)} ${rgb.b.toFixed(4)}`;
    if (colorKey !== lastColorKey) {
      streamParts.push(item.isStrokeOnly ? `${colorKey} RG` : `${colorKey} rg`);
      lastColorKey = colorKey;
    }
    if (item.isStrokeOnly && item.strokeWidth !== lastLineWidth) {
      streamParts.push(`${(item.strokeWidth * scale).toFixed(2)} w 1 J 1 j`);
      lastLineWidth = item.strokeWidth;
    }
    for (const c of cmds) {
      if (c.type === 'M') {
        streamParts.push(`${(c.x * scale).toFixed(2)} ${(pdfH - c.y * scale).toFixed(2)} m`);
      } else if (c.type === 'L') {
        streamParts.push(`${(c.x * scale).toFixed(2)} ${(pdfH - c.y * scale).toFixed(2)} l`);
      } else if (c.type === 'C') {
        streamParts.push(
          `${(c.x1 * scale).toFixed(2)} ${(pdfH - c.y1 * scale).toFixed(2)} ` +
          `${(c.x2 * scale).toFixed(2)} ${(pdfH - c.y2 * scale).toFixed(2)} ` +
          `${(c.x * scale).toFixed(2)} ${(pdfH - c.y * scale).toFixed(2)} c`
        );
      } else if (c.type === 'Z') {
        streamParts.push('h');
      }
    }
    streamParts.push(item.isStrokeOnly ? 'S' : 'f*');
  }
  if (activeGroup !== null) streamParts.push('Q');
  streamParts.push('Q');

  const contentStream = streamParts.join('\n');
  const streamLen = Buffer.byteLength(contentStream, 'utf8');

  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pdfW} ${pdfH}] /Contents 4 0 R /Resources << >> >>\nendobj\n`,
    `4 0 obj\n<< /Length ${streamLen} >>\nstream\n${contentStream}\nendstream\nendobj\n`,
  ];
  if (infoDict) {
    objects.push(
      `5 0 obj\n<< /Creator (${infoDict.creator}) /Producer (${infoDict.producer}) /Title (${infoDict.title}) >>\nendobj\n`
    );
  }

  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += obj;
  }

  const xrefOffset = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let idx = 1; idx < offsets.length; idx++) {
    pdf += `${String(offsets[idx]).padStart(10, '0')} 00000 n \n`;
  }
  const infoRef = infoDict ? ' /Info 5 0 R' : '';
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R${infoRef} >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  return Buffer.from(pdf, 'utf8');
}

/**
 * Generate a PDF-compatible Adobe Illustrator (.ai) vector file with editable Bezier paths.
 */
function svgToAi(svgString, options = {}) {
  return svgToPdf(svgString, options, {
    creator: 'Adobe Illustrator(R) 24.0',
    producer: 'StockLine AI Vector Engine',
    title: 'StockLine AI Vector Artwork',
  });
}

/**
 * Sample cubic Bezier curve into polyline vertices for AutoCAD DXF LWPOLYLINE export.
 */
function sampleCubicBezier(x0, y0, x1, y1, x2, y2, x3, y3, steps = 6) {
  const pts = [];
  for (let s = 1; s <= steps; s++) {
    const t = s / steps;
    const mt = 1 - t;
    const x = mt * mt * mt * x0 + 3 * mt * mt * t * x1 + 3 * mt * t * t * x2 + t * t * t * x3;
    const y = mt * mt * mt * y0 + 3 * mt * mt * t * y1 + 3 * mt * t * t * y2 + t * t * t * y3;
    pts.push({ x, y });
  }
  return pts;
}

/**
 * Generate genuine AutoCAD ASCII DXF with LWPOLYLINE vector contours.
 */
function svgToDxf(svgString) {
  const { height, paths } = extractPathsFromSvg(svgString);
  const out = [
    '0', 'SECTION',
    '2', 'HEADER',
    '9', '$ACADVER', '1', 'AC1015',
    '0', 'ENDSEC',
    '0', 'SECTION',
    '2', 'ENTITIES',
  ];

  for (const item of paths) {
    const cmds = parseSvgPathData(item.d);
    let currentSubpath = [];
    let cx = 0;
    let cy = 0;

    const flushSubpath = (closed) => {
      if (currentSubpath.length < 2) {
        currentSubpath = [];
        return;
      }
      out.push('0', 'LWPOLYLINE');
      out.push('8', 'STOCKLINE_VECTORS');
      out.push('90', String(currentSubpath.length));
      out.push('70', closed ? '1' : '0');
      for (const pt of currentSubpath) {
        out.push('10', pt.x.toFixed(3));
        out.push('20', (height - pt.y).toFixed(3));
      }
      currentSubpath = [];
    };

    for (const c of cmds) {
      if (c.type === 'M') {
        flushSubpath(false);
        cx = c.x;
        cy = c.y;
        currentSubpath.push({ x: cx, y: cy });
      } else if (c.type === 'L') {
        cx = c.x;
        cy = c.y;
        currentSubpath.push({ x: cx, y: cy });
      } else if (c.type === 'C') {
        const seg = sampleCubicBezier(cx, cy, c.x1, c.y1, c.x2, c.y2, c.x, c.y, 6);
        currentSubpath.push(...seg);
        cx = c.x;
        cy = c.y;
      } else if (c.type === 'Z') {
        flushSubpath(true);
      }
    }
    flushSubpath(false);
  }

  out.push('0', 'ENDSEC', '0', 'EOF');
  return Buffer.from(out.join('\n'), 'utf8');
}

module.exports = {
  parseSvgPathData,
  countSvgMetrics,
  extractPreviewNodes,
  svgToEps,
  svgToPdf,
  svgToAi,
  svgToDxf,
};
