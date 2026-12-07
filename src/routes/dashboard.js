const express = require('express');
const fs = require('fs');
const path = require('path');
const db = require('../db');
const config = require('../config/env');
const { requireAuth, optionalAuth } = require('../middleware/auth');

const router = express.Router();

router.get('/history', optionalAuth, async (req, res) => {
  try {
    let rows = [];
    if (req.user) {
      rows = await db.query(
        `SELECT c.*, u.uuid AS upload_uuid, u.original_name, u.width, u.height, u.file_size
         FROM conversions c
         JOIN uploads u ON c.upload_id = u.id
         WHERE c.user_id = ?
         ORDER BY c.id DESC
         LIMIT 100`,
        [req.user.id]
      );
    } else if (req.sessionKey) {
      rows = await db.query(
        `SELECT c.*, u.uuid AS upload_uuid, u.original_name, u.width, u.height, u.file_size
         FROM conversions c
         JOIN uploads u ON c.upload_id = u.id
         WHERE c.session_key = ?
         ORDER BY c.id DESC
         LIMIT 100`,
        [req.sessionKey]
      );
    }
    res.json({ history: rows });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/history', optionalAuth, async (req, res) => {
  try {
    let rows = [];
    if (req.user) {
      rows = await db.query('SELECT id, svg_path FROM conversions WHERE user_id = ?', [req.user.id]);
      await db.execute('DELETE FROM conversions WHERE user_id = ?', [req.user.id]);
    } else if (req.sessionKey) {
      rows = await db.query('SELECT id, svg_path FROM conversions WHERE session_key = ? AND user_id IS NULL', [
        req.sessionKey,
      ]);
      await db.execute('DELETE FROM conversions WHERE session_key = ? AND user_id IS NULL', [req.sessionKey]);
    }

    for (const row of rows) {
      if (row.svg_path) {
        const f = path.join(config.outputsDir, row.svg_path);
        if (fs.existsSync(f)) fs.unlink(f, () => {});
      }
    }

    res.json({ cleared: rows.length });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/overview', requireAuth, async (req, res) => {
  try {
    const history = await db.query(
      `SELECT c.*, u.uuid AS upload_uuid, u.original_name, u.width, u.height, u.file_size
       FROM conversions c
       JOIN uploads u ON c.upload_id = u.id
       WHERE c.user_id = ?
       ORDER BY c.id DESC
       LIMIT 40`,
      [req.user.id]
    );

    const savedProjects = history.filter((h) => h.is_saved);
    const plan = await db.queryOne('SELECT * FROM pricing_plans WHERE id = ?', [req.user.plan_id]);
    const plans = await db.query('SELECT * FROM pricing_plans WHERE is_active = 1 ORDER BY price_monthly ASC');

    const statsRow = await db.queryOne(
      `SELECT
        COUNT(*) AS total_jobs,
        SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completed_jobs,
        COALESCE(SUM(download_count), 0) AS total_downloads
       FROM conversions WHERE user_id = ?`,
      [req.user.id]
    );

    res.json({
      stats: {
        total_converted: statsRow?.completed_jobs || req.user.total_conversions || 0,
        total_downloads: statsRow?.total_downloads || req.user.total_downloads || 0,
        saved_count: savedProjects.length,
        credits_used: req.user.credits_used_month,
        credits_limit: req.user.monthly_conversions,
      },
      history,
      savedProjects,
      subscription: {
        ...plan,
        features: JSON.parse(plan?.features_json || '[]'),
      },
      availablePlans: plans.map((p) => ({
        ...p,
        features: JSON.parse(p.features_json || '[]'),
      })),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/projects/:uuid/save', requireAuth, async (req, res) => {
  try {
    const conv = await db.queryOne('SELECT * FROM conversions WHERE uuid = ? AND user_id = ?', [
      req.params.uuid,
      req.user.id,
    ]);
    if (!conv) return res.status(404).json({ error: 'Project not found.' });

    const nextSaved = req.body?.is_saved !== undefined ? (req.body.is_saved ? 1 : 0) : (conv.is_saved ? 0 : 1);
    const title = req.body?.project_title ? String(req.body.project_title).trim().slice(0, 180) : conv.project_title;
    await db.execute('UPDATE conversions SET is_saved = ?, project_title = ? WHERE id = ?', [
      nextSaved,
      title,
      conv.id,
    ]);
    res.json({ is_saved: Boolean(nextSaved), project_title: title });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/conversions/:uuid', requireAuth, async (req, res) => {
  try {
    const conv = await db.queryOne('SELECT * FROM conversions WHERE uuid = ? AND user_id = ?', [
      req.params.uuid,
      req.user.id,
    ]);
    if (!conv) return res.status(404).json({ error: 'Conversion not found.' });
    if (conv.svg_path) {
      const f = path.join(config.outputsDir, conv.svg_path);
      if (fs.existsSync(f)) fs.unlink(f, () => {});
    }
    await db.execute('DELETE FROM conversions WHERE id = ?', [conv.id]);
    res.json({ deleted: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/subscription/change', requireAuth, async (req, res) => {
  try {
    const { planId, gatewayKey, transactionRef } = req.body || {};
    const plan = await db.queryOne('SELECT * FROM pricing_plans WHERE id = ? AND is_active = 1', [planId]);
    if (!plan) return res.status(404).json({ error: 'Selected plan not found.' });

    await db.execute('UPDATE users SET plan_id = ? WHERE id = ?', [plan.id, req.user.id]);

    if (Number(plan.price_monthly || 0) > 0) {
      const prefixRow = await db.queryOne('SELECT setting_value FROM site_settings WHERE setting_key = ?', ['invoice_prefix']);
      const curRow = await db.queryOne('SELECT setting_value FROM site_settings WHERE setting_key = ?', ['default_currency']);
      const activeGw = await db.queryOne('SELECT gateway_key FROM payment_gateways WHERE is_enabled = 1 ORDER BY id ASC LIMIT 1');
      const prefix = prefixRow?.setting_value || 'INV-';
      const currency = curRow?.setting_value || 'USD';
      const gw = String(gatewayKey || activeGw?.gateway_key || 'stripe').trim().toLowerCase();
      const isMfs = ['bkash', 'rocket', 'nagad'].includes(gw);
      const inv = `${prefix}${Date.now().toString(36).toUpperCase()}`;

      await db.execute(
        `INSERT INTO payment_transactions
          (invoice_number, user_id, user_email, plan_id, plan_name, gateway_key, amount, currency, billing_cycle, status, transaction_ref, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'monthly', ?, ?, ?)`,
        [
          inv,
          req.user.id,
          req.user.email,
          plan.id,
          plan.name,
          gw,
          Number(plan.price_monthly),
          currency,
          isMfs && !transactionRef ? 'pending' : 'paid',
          String(transactionRef || `sub_${Date.now()}`).trim(),
          `User plan upgrade to ${plan.name} via ${gw}`,
        ]
      );
    }

    res.json({
      message: `Subscription updated to ${plan.name}.`,
      plan: { ...plan, features: JSON.parse(plan.features_json || '[]') },
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==================== PAYMENT HISTORY (user-facing) ====================
router.get('/payments', requireAuth, async (req, res) => {
  try {
    const rows = await db.query(
      `SELECT pt.id, pt.invoice_number, pt.plan_name, pt.gateway_key,
              pt.amount, pt.currency, pt.billing_cycle, pt.status,
              pt.transaction_ref, pt.notes, pt.created_at,
              pp.monthly_conversions
         FROM payment_transactions pt
         LEFT JOIN pricing_plans pp ON pt.plan_id = pp.id
        WHERE pt.user_id = ?
        ORDER BY pt.id DESC
        LIMIT 50`,
      [req.user.id]
    );
    res.json({ payments: rows });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
