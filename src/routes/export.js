const express = require('express');
const fs = require('fs');
const path = require('path');
const archiver = require('archiver');
const db = require('../db');
const config = require('../config/env');
const { optionalAuth } = require('../middleware/auth');
const { svgToEps, svgToPdf, svgToAi, svgToDxf } = require('../../engine/path_exporters');

const router = express.Router();

function canDownload(conv, req) {
  if (!conv) return false;
  if (req.user && req.user.role === 'admin') return true;
  if (req.user && conv.user_id && conv.user_id === req.user.id) return true;
  if (req.sessionKey && conv.session_key && conv.session_key === req.sessionKey) return true;
  if (!conv.user_id && !conv.session_key) return true;
  return false;
}

function safeFileBase(title) {
  return (title || 'stockline-vector')
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'stockline-vector';
}

async function streamZipArchive(res, req, eligible, zipFilename, format, batchIdForLog = null) {
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="${zipFilename}"`);

  const archive = archiver('zip', { zlib: { level: 9 } });
  archive.on('error', (err) => {
    if (!res.headersSent) res.status(500).json({ error: err.message });
  });
  archive.pipe(res);

  const formatsToInclude = format === 'all' ? ['svg', 'ai', 'eps', 'pdf', 'dxf'] : [format];

  for (let i = 0; i < eligible.length; i++) {
    const item = eligible[i];
    const svgFile = path.join(config.outputsDir, item.svg_path);
    if (!fs.existsSync(svgFile)) continue;
    const svgContent = fs.readFileSync(svgFile, 'utf8');
    const base = `${safeFileBase(item.project_title || item.original_name)}-${i + 1}`;
    const exportOpts = { lineColor: item.line_color, background: item.background };

    for (const fmt of formatsToInclude) {
      if (fmt === 'svg') {
        archive.append(svgContent, { name: `${base}.svg` });
      } else if (fmt === 'ai') {
        archive.append(svgToAi(svgContent, exportOpts), { name: `${base}.ai` });
      } else if (fmt === 'eps') {
        archive.append(svgToEps(svgContent, exportOpts), { name: `${base}.eps` });
      } else if (fmt === 'pdf') {
        archive.append(svgToPdf(svgContent, exportOpts), { name: `${base}.pdf` });
      } else if (fmt === 'dxf') {
        archive.append(svgToDxf(svgContent), { name: `${base}.dxf` });
      }
    }

    await db.execute('UPDATE conversions SET download_count = download_count + 1 WHERE id = ?', [item.id]);
  }

  await db.execute(
    'INSERT INTO downloads (conversion_id, batch_id, user_id, format, ip_address) VALUES (NULL, ?, ?, ?, ?)',
    [batchIdForLog, req.user ? req.user.id : null, `zip:${format}`, req.ip || '']
  );
  if (req.user) {
    await db.execute('UPDATE users SET total_downloads = total_downloads + ? WHERE id = ?', [eligible.length, req.user.id]);
  }

  await archive.finalize();
}

router.get('/batch/:batchId/zip', optionalAuth, async (req, res) => {
  try {
    const format = String(req.query.format || 'svg').toLowerCase();
    if (!['svg', 'ai', 'eps', 'pdf', 'dxf', 'all'].includes(format)) {
      return res.status(400).json({ error: 'Unsupported export format. Choose SVG, AI, EPS, PDF, DXF, or ALL.' });
    }
    const rows = await db.query(
      `SELECT c.*, u.original_name
       FROM conversions c
       JOIN uploads u ON c.upload_id = u.id
       WHERE c.batch_id = ? AND c.status = 'completed'`,
      [req.params.batchId]
    );

    const eligible = rows.filter((r) => canDownload(r, req) && r.svg_path && fs.existsSync(path.join(config.outputsDir, r.svg_path)));
    if (!eligible.length) {
      return res.status(404).json({ error: 'No completed vectors found for this batch.' });
    }

    await streamZipArchive(
      res,
      req,
      eligible,
      `stockline-batch-${req.params.batchId.slice(0, 8)}.zip`,
      format,
      req.params.batchId
    );
  } catch (err) {
    if (!res.headersSent) res.status(500).json({ error: err.message });
  }
});

router.get('/history/zip', optionalAuth, async (req, res) => {
  try {
    const format = String(req.query.format || 'svg').toLowerCase();
    if (!['svg', 'ai', 'eps', 'pdf', 'dxf', 'all'].includes(format)) {
      return res.status(400).json({ error: 'Unsupported export format. Choose SVG, AI, EPS, PDF, DXF, or ALL.' });
    }

    let rows = [];
    if (req.user) {
      rows = await db.query(
        `SELECT c.*, u.original_name
         FROM conversions c
         JOIN uploads u ON c.upload_id = u.id
         WHERE c.user_id = ? AND c.status = 'completed'
         ORDER BY c.id DESC
         LIMIT 100`,
        [req.user.id]
      );
    } else if (req.sessionKey) {
      rows = await db.query(
        `SELECT c.*, u.original_name
         FROM conversions c
         JOIN uploads u ON c.upload_id = u.id
         WHERE c.session_key = ? AND c.status = 'completed'
         ORDER BY c.id DESC
         LIMIT 100`,
        [req.sessionKey]
      );
    }

    const eligible = rows.filter((r) => canDownload(r, req) && r.svg_path && fs.existsSync(path.join(config.outputsDir, r.svg_path)));
    if (!eligible.length) {
      return res.status(404).json({ error: 'No completed vectors found in recent conversion history.' });
    }

    await streamZipArchive(
      res,
      req,
      eligible,
      `stockline-history-${format}.zip`,
      format,
      null
    );
  } catch (err) {
    if (!res.headersSent) res.status(500).json({ error: err.message });
  }
});

router.get('/:uuid/:format', optionalAuth, async (req, res) => {
  try {
    const fmt = String(req.params.format || 'svg').toLowerCase();
    if (!['svg', 'ai', 'eps', 'pdf', 'dxf'].includes(fmt)) {
      return res.status(400).json({ error: 'Unsupported export format. Choose SVG, AI, EPS, PDF, or DXF.' });
    }

    const conv = await db.queryOne(
      `SELECT c.*, u.original_name
       FROM conversions c
       JOIN uploads u ON c.upload_id = u.id
       WHERE c.uuid = ?`,
      [req.params.uuid]
    );
    if (!conv || !canDownload(conv, req)) {
      return res.status(404).json({ error: 'Vector conversion not found or access denied.' });
    }
    if (conv.status !== 'completed' || !conv.svg_path) {
      return res.status(400).json({ error: 'Vector conversion is not yet completed.' });
    }

    const svgFile = path.join(config.outputsDir, conv.svg_path);
    if (!fs.existsSync(svgFile)) {
      return res.status(404).json({ error: 'Vector output file no longer exists on server.' });
    }

    const svgContent = fs.readFileSync(svgFile, 'utf8');
    const baseName = safeFileBase(conv.project_title || conv.original_name);
    const exportOpts = { lineColor: conv.line_color, background: conv.background };

    let payload;
    let contentType;
    if (fmt === 'svg') {
      payload = Buffer.from(svgContent, 'utf8');
      contentType = 'image/svg+xml';
    } else if (fmt === 'ai') {
      payload = svgToAi(svgContent, exportOpts);
      contentType = 'application/postscript';
    } else if (fmt === 'eps') {
      payload = svgToEps(svgContent, exportOpts);
      contentType = 'application/postscript';
    } else if (fmt === 'pdf') {
      payload = svgToPdf(svgContent, exportOpts);
      contentType = 'application/pdf';
    } else {
      payload = svgToDxf(svgContent);
      contentType = 'application/dxf';
    }

    await db.execute('UPDATE conversions SET download_count = download_count + 1 WHERE id = ?', [conv.id]);
    await db.execute(
      'INSERT INTO downloads (conversion_id, batch_id, user_id, format, ip_address) VALUES (?, ?, ?, ?, ?)',
      [conv.id, conv.batch_id, req.user ? req.user.id : null, fmt, req.ip || '']
    );
    if (req.user) {
      await db.execute('UPDATE users SET total_downloads = total_downloads + 1 WHERE id = ?', [req.user.id]);
    }

    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${baseName}.${fmt}"`);
    res.send(payload);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
