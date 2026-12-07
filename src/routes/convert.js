const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const sharp = require('sharp');
const db = require('../db');
const config = require('../config/env');
const { optionalAuth } = require('../middleware/auth');
const { upload, validateUploadedImage } = require('../middleware/upload');
const { vectorQueue } = require('../services/queue');
const { extractPreviewNodes } = require('../../engine/path_exporters');

const router = express.Router();

const DEMO_MAP = {
  camera: { filename: 'demo-camera.png', title: 'Vintage SLR Camera.png' },
  leaf: { filename: 'demo-botanical.png', title: 'Botanical Monstera.png' },
  owl: { filename: 'demo-owl.png', title: 'Minimalist Owl Crest.png' },
  portrait: { filename: 'demo-portrait.png', title: 'Editorial Portrait.png' },
  coffee: { filename: 'demo-coffee.png', title: 'Artisan Coffee Cup.png' },
};

function canAccessRecord(record, req) {
  if (!record) return false;
  if (req.user && req.user.role === 'admin') return true;
  if (req.user && record.user_id && record.user_id === req.user.id) return true;
  if (req.sessionKey && record.session_key && record.session_key === req.sessionKey) return true;
  if (!record.user_id && !record.session_key) return true;
  return false;
}

/** Enforce account creation + approved payment gate when require_paid_account is enabled. */
async function checkAccountAccess(req) {
  const setting = await db.queryOne(
    'SELECT setting_value FROM site_settings WHERE setting_key = ?',
    ['require_paid_account']
  );
  if (!setting || setting.setting_value !== 'true') {
    return { allowed: true };
  }
  if (!req.user) {
    return {
      allowed: false,
      code: 'ACCOUNT_AND_PAYMENT_REQUIRED',
      error: 'Please create an account and complete payment first to use StockLine AI.',
    };
  }
  if (req.user.role === 'admin' || Number(req.user.plan_id || 1) > 1) {
    return { allowed: true };
  }
  const paidTx = await db.queryOne(
    "SELECT id FROM payment_transactions WHERE user_id = ? AND status = 'paid' LIMIT 1",
    [req.user.id]
  );
  if (paidTx) {
    return { allowed: true };
  }
  const pendingTx = await db.queryOne(
    "SELECT invoice_number, transaction_ref FROM payment_transactions WHERE user_id = ? AND status = 'pending' ORDER BY id DESC LIMIT 1",
    [req.user.id]
  );
  if (pendingTx) {
    return {
      allowed: false,
      code: 'PAYMENT_PENDING_APPROVAL',
      error: `Payment ${pendingTx.invoice_number} (TrxID: ${pendingTx.transaction_ref}) is pending Admin approval. Once confirmed, you can use this site.`,
    };
  }
  const freeLimit = Number(req.user.monthly_conversions || 25);
  const freeUsed = Number(req.user.credits_used_month || 0);
  if (Number(req.user.plan_id || 1) === 1 && freeUsed < freeLimit) {
    return { allowed: true };
  }
  return {
    allowed: false,
    code: 'PAYMENT_REQUIRED',
    error: Number(req.user.plan_id || 1) === 1
      ? `Starter Free credits (${freeUsed}/${freeLimit}) used up. Please upgrade to a Pro plan to continue.`
      : 'Please complete your plan payment first. Once Admin confirms your payment, your account will be activated.',
  };
}

async function checkConversionQuota(req, countNeeded) {
  const maint = await db.queryOne(
    'SELECT setting_value FROM site_settings WHERE setting_key = ?',
    ['maintenance_mode']
  );
  if (maint && maint.setting_value === 'true' && (!req.user || req.user.role !== 'admin')) {
    return { allowed: false, error: 'System is temporarily in maintenance mode.' };
  }

  if (req.user) {
    const remaining = req.user.monthly_conversions - req.user.credits_used_month;
    if (remaining < countNeeded) {
      return {
        allowed: false,
        error: `Monthly limit reached (${req.user.credits_used_month}/${req.user.monthly_conversions}). Upgrade your plan to continue.`,
      };
    }
    if (countNeeded > req.user.max_batch_size) {
      return {
        allowed: false,
        error: `Your ${req.user.plan_name} plan allows batches up to ${req.user.max_batch_size} images.`,
      };
    }
    return { allowed: true };
  }

  const guestLimitSetting = await db.queryOne(
    'SELECT setting_value FROM site_settings WHERE setting_key = ?',
    ['guest_daily_limit']
  );
  const guestLimit = parseInt(guestLimitSetting?.setting_value || '150', 10) || 150;
  if (req.sessionKey) {
    const row = await db.queryOne(
      'SELECT COUNT(*) AS cnt FROM conversions WHERE session_key = ? AND user_id IS NULL',
      [req.sessionKey]
    );
    if ((row?.cnt || 0) + countNeeded > guestLimit) {
      return {
        allowed: false,
        error: `Guest limit of ${guestLimit} free conversions reached. Sign in for more credits.`,
      };
    }
  }
  return { allowed: true };
}

router.post('/upload', optionalAuth, async (req, res) => {
  const access = await checkAccountAccess(req);
  if (!access.allowed) {
    return res.status(403).json({ error: access.error, code: access.code });
  }
  upload.array('images', config.maxBatchFiles)(req, res, async (err) => {
    if (err) {
      return res.status(400).json({ error: err.message || 'Upload failed.' });
    }
    const files = req.files || [];
    if (!files.length) {
      return res.status(400).json({ error: 'Please select at least one image (JPG, JPEG, PNG, or WEBP).' });
    }

    const uploadedItems = [];
    try {
      for (const file of files) {
        const meta = await validateUploadedImage(file.path);
        const uuid = crypto.randomUUID();
        const insertRes = await db.execute(
          `INSERT INTO uploads (uuid, user_id, session_key, original_name, stored_name, mime_type, file_size, width, height, is_demo)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`,
          [
            uuid,
            req.user ? req.user.id : null,
            req.sessionKey || null,
            file.originalname,
            file.filename,
            file.mimetype,
            file.size,
            meta.width,
            meta.height,
          ]
        );

        uploadedItems.push({
          id: insertRes.insertId,
          uuid,
          original_name: file.originalname,
          mime_type: file.mimetype,
          file_size: file.size,
          width: meta.width,
          height: meta.height,
          is_demo: false,
          preview_url: `/api/convert/file/original/${uuid}${req.sessionKey ? `?sessionKey=${encodeURIComponent(req.sessionKey)}` : ''}`,
        });
      }
      res.status(201).json({ uploads: uploadedItems });
    } catch (validationErr) {
      for (const f of files) {
        if (fs.existsSync(f.path)) fs.unlink(f.path, () => {});
      }
      res.status(400).json({ error: validationErr.message });
    }
  });
});

router.post('/demo', optionalAuth, async (req, res) => {
  try {
    const access = await checkAccountAccess(req);
    if (!access.allowed) {
      return res.status(403).json({ error: access.error, code: access.code });
    }
    const demoKey = (req.body?.demoId || 'camera').toLowerCase();
    const demo = DEMO_MAP[demoKey] || DEMO_MAP.camera;
    const demoFilePath = path.join(config.demosDir, demo.filename);
    if (!fs.existsSync(demoFilePath)) {
      return res.status(404).json({ error: 'Demo asset not found.' });
    }

    const stat = fs.statSync(demoFilePath);
    const meta = await sharp(demoFilePath).metadata();
    const uuid = crypto.randomUUID();
    const resDb = await db.execute(
      `INSERT INTO uploads (uuid, user_id, session_key, original_name, stored_name, mime_type, file_size, width, height, is_demo)
       VALUES (?, ?, ?, ?, ?, 'image/png', ?, ?, ?, 1)`,
      [
        uuid,
        req.user ? req.user.id : null,
        req.sessionKey || null,
        demo.title,
        demo.filename,
        stat.size,
        meta.width || 900,
        meta.height || 900,
      ]
    );

    res.status(201).json({
      upload: {
        id: resDb.insertId,
        uuid,
        original_name: demo.title,
        mime_type: 'image/png',
        file_size: stat.size,
        width: meta.width || 900,
        height: meta.height || 900,
        is_demo: true,
        preview_url: `/api/convert/file/original/${uuid}${req.sessionKey ? `?sessionKey=${encodeURIComponent(req.sessionKey)}` : ''}`,
      },
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/start', optionalAuth, async (req, res) => {
  try {
    const access = await checkAccountAccess(req);
    if (!access.allowed) {
      return res.status(403).json({ error: access.error, code: access.code });
    }
    const {
      uploadUuids = [],
      vector_mode = 'stock_stroke_only',
      no_fill,
      color_count = 8,
      style = 'stock_line',
      line_thickness = 'medium',
      detail_level = 'high',
      background = 'transparent',
      line_color = '#000000',
      vector_quality = 'high',
      auto_upscale = true,
      smoothing = 'medium',
      corner_style = 'balanced',
      artboard_mode = 'automatic',
      bg_removal = true,
    } = req.body || {};

    if (!Array.isArray(uploadUuids) || uploadUuids.length === 0) {
      return res.status(400).json({ error: 'No uploaded images selected for conversion.' });
    }

    const quota = await checkConversionQuota(req, uploadUuids.length);
    if (!quota.allowed) {
      return res.status(403).json({ error: quota.error });
    }

    const allowedModes = ['stock_stroke_only', 'stock_line_only', 'color_vector', 'color_stroke', 'live_sketch'];
    const safeMode = allowedModes.includes(vector_mode) ? vector_mode : 'stock_line_only';
    const effectiveNoFill = (safeMode === 'stock_stroke_only' || safeMode === 'color_stroke' || safeMode === 'live_sketch')
      ? true
      : (no_fill !== undefined ? Boolean(no_fill) : false);

    const batchId = crypto.randomUUID();
    const jobs = [];

    for (const uUuid of uploadUuids) {
      const up = await db.queryOne('SELECT * FROM uploads WHERE uuid = ?', [uUuid]);
      if (!up || !canAccessRecord(up, req)) continue;

      const convUuid = crypto.randomUUID();
      const title = up.original_name.replace(/\.[^.]+$/, '');
      const ins = await db.execute(
        `INSERT INTO conversions
          (uuid, batch_id, user_id, session_key, upload_id, project_title, vector_mode, no_fill, color_count, style, line_thickness, detail_level, background, line_color, vector_quality, auto_upscale, smoothing, corner_style, artboard_mode, bg_removal, status, progress)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'queued', 0)`,
        [
          convUuid,
          batchId,
          req.user ? req.user.id : null,
          req.sessionKey || null,
          up.id,
          title,
          safeMode,
          effectiveNoFill ? 1 : 0,
          Math.max(2, Math.min(20, parseInt(color_count || 8, 10) || 8)),
          style,
          line_thickness,
          detail_level,
          background,
          line_color,
          vector_quality,
          auto_upscale ? 1 : 0,
          smoothing,
          ['sharp', 'balanced', 'smooth'].includes(corner_style) ? corner_style : 'balanced',
          String(artboard_mode || 'automatic').trim().slice(0, 32),
          bg_removal ? 1 : 0,
        ]
      );

      jobs.push({
        id: ins.insertId,
        uuid: convUuid,
        upload_uuid: up.uuid,
        original_name: up.original_name,
        status: 'queued',
        progress: 0,
      });

      vectorQueue.enqueue(ins.insertId);
    }

    if (jobs.length === 0) {
      return res.status(404).json({ error: 'Selected uploads could not be accessed.' });
    }

    res.status(202).json({ batchId, jobs });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/:uuid/reprocess', optionalAuth, async (req, res) => {
  try {
    const access = await checkAccountAccess(req);
    if (!access.allowed) {
      return res.status(403).json({ error: access.error, code: access.code });
    }
    const existing = await db.queryOne('SELECT * FROM conversions WHERE uuid = ?', [req.params.uuid]);
    if (!existing || !canAccessRecord(existing, req)) {
      return res.status(404).json({ error: 'Conversion not found.' });
    }

    const {
      vector_mode = existing.vector_mode || 'stock_line_only',
      no_fill,
      color_count = existing.color_count || 8,
      style = existing.style,
      line_thickness = existing.line_thickness,
      detail_level = existing.detail_level,
      background = existing.background,
      line_color = existing.line_color,
      vector_quality = existing.vector_quality,
      auto_upscale = existing.auto_upscale !== undefined ? Boolean(existing.auto_upscale) : true,
      smoothing = existing.smoothing,
      corner_style = existing.corner_style || 'balanced',
      artboard_mode = existing.artboard_mode || 'automatic',
      bg_removal = Boolean(existing.bg_removal),
    } = req.body || {};

    const allowedModes = ['stock_stroke_only', 'stock_line_only', 'color_vector', 'color_stroke', 'live_sketch'];
    const safeMode = allowedModes.includes(vector_mode) ? vector_mode : 'stock_line_only';
    const effectiveNoFill = (safeMode === 'stock_stroke_only' || safeMode === 'color_stroke' || safeMode === 'live_sketch')
      ? true
      : (no_fill !== undefined ? Boolean(no_fill) : Boolean(existing.no_fill));

    await db.execute(
      `UPDATE conversions
       SET vector_mode = ?, no_fill = ?, color_count = ?, style = ?, line_thickness = ?, detail_level = ?, background = ?, line_color = ?,
           vector_quality = ?, auto_upscale = ?, smoothing = ?, corner_style = ?, artboard_mode = ?, bg_removal = ?, status = 'queued', progress = 0, error_message = NULL
       WHERE id = ?`,
      [
        safeMode,
        effectiveNoFill ? 1 : 0,
        Math.max(2, Math.min(20, parseInt(color_count || 8, 10) || 8)),
        style,
        line_thickness,
        detail_level,
        background,
        line_color,
        vector_quality,
        auto_upscale ? 1 : 0,
        smoothing,
        ['sharp', 'balanced', 'smooth'].includes(corner_style) ? corner_style : 'balanced',
        String(artboard_mode || 'automatic').trim().slice(0, 32),
        bg_removal ? 1 : 0,
        existing.id,
      ]
    );

    vectorQueue.enqueue(existing.id);
    res.status(202).json({ uuid: existing.uuid, status: 'queued' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/status/:uuid', optionalAuth, async (req, res) => {
  try {
    const conv = await db.queryOne(
      `SELECT c.*, u.uuid AS upload_uuid, u.original_name, u.width, u.height, u.file_size
       FROM conversions c
       JOIN uploads u ON c.upload_id = u.id
       WHERE c.uuid = ?`,
      [req.params.uuid]
    );
    if (!conv || !canAccessRecord(conv, req)) {
      return res.status(404).json({ error: 'Conversion not found.' });
    }

    let svgContent = null;
    let previewNodes = null;
    if (conv.status === 'completed' && conv.svg_path) {
      const fullSvg = path.join(config.outputsDir, conv.svg_path);
      if (fs.existsSync(fullSvg)) {
        svgContent = fs.readFileSync(fullSvg, 'utf8');
        if (req.query.includeNodes === '1') {
          previewNodes = extractPreviewNodes(svgContent, 380);
        }
      }
    }

    res.json({
      conversion: {
        uuid: conv.uuid,
        batch_id: conv.batch_id,
        upload_uuid: conv.upload_uuid,
        original_name: conv.original_name,
        project_title: conv.project_title,
        width: conv.width,
        height: conv.height,
        file_size: conv.file_size,
        vector_mode: conv.vector_mode || 'stock_line_only',
        no_fill: Boolean(conv.no_fill),
        color_count: conv.color_count || 8,
        style: conv.style,
        line_thickness: conv.line_thickness,
        detail_level: conv.detail_level,
        background: conv.background,
        line_color: conv.line_color,
        vector_quality: conv.vector_quality,
        smoothing: conv.smoothing,
        corner_style: conv.corner_style || 'balanced',
        bg_removal: Boolean(conv.bg_removal),
        status: conv.status,
        progress: conv.progress,
        error_message: conv.error_message,
        path_count: conv.path_count,
        node_count: conv.node_count,
        processing_ms: conv.processing_ms,
        is_saved: Boolean(conv.is_saved),
        download_count: conv.download_count,
        created_at: conv.created_at,
      },
      svgContent,
      previewNodes,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/batch/:batchId', optionalAuth, async (req, res) => {
  try {
    const rows = await db.query(
      `SELECT c.*, u.uuid AS upload_uuid, u.original_name, u.width, u.height, u.file_size
       FROM conversions c
       JOIN uploads u ON c.upload_id = u.id
       WHERE c.batch_id = ?
       ORDER BY c.id ASC`,
      [req.params.batchId]
    );
    const accessible = rows.filter((r) => canAccessRecord(r, req));
    res.json({ jobs: accessible });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/upload/:uuid', optionalAuth, async (req, res) => {
  try {
    const up = await db.queryOne('SELECT * FROM uploads WHERE uuid = ?', [req.params.uuid]);
    if (!up || !canAccessRecord(up, req)) {
      return res.status(404).json({ error: 'Upload not found.' });
    }
    if (!up.is_demo) {
      const f = path.join(config.uploadsDir, up.stored_name);
      if (fs.existsSync(f)) fs.unlink(f, () => {});
    }
    await db.execute('DELETE FROM uploads WHERE id = ?', [up.id]);
    res.json({ deleted: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/file/original/:uuid', optionalAuth, async (req, res) => {
  try {
    const up = await db.queryOne('SELECT * FROM uploads WHERE uuid = ?', [req.params.uuid]);
    if (!up) return res.status(404).send('Not found');
    // Allow preview if user owns it, session matches, admin, or demo
    if (!up.is_demo && !canAccessRecord(up, req)) {
      return res.status(403).send('Forbidden');
    }
    const filePath = up.is_demo
      ? path.join(config.demosDir, up.stored_name)
      : path.join(config.uploadsDir, up.stored_name);
    if (!fs.existsSync(filePath)) return res.status(404).send('File missing');
    res.type(up.mime_type).sendFile(filePath);
  } catch (err) {
    res.status(500).send(err.message);
  }
});

module.exports = router;
