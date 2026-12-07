const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const db = require('../db');
const config = require('../config/env');
const { requireAuth, requireAdmin } = require('../middleware/auth');
const { cleanupExpiredFiles } = require('../services/cleanup');

const router = express.Router();
router.use(requireAuth, requireAdmin);

function getDirSizeMb(dirPath) {
  if (!fs.existsSync(dirPath)) return 0;
  let total = 0;
  for (const name of fs.readdirSync(dirPath)) {
    const full = path.join(dirPath, name);
    try {
      const st = fs.statSync(full);
      if (st.isFile()) total += st.size;
    } catch {}
  }
  return +(total / (1024 * 1024)).toFixed(2);
}

router.get('/analytics', async (req, res) => {
  try {
    const usersCount = await db.queryOne('SELECT COUNT(*) AS cnt FROM users');
    const activeUsers = await db.queryOne("SELECT COUNT(*) AS cnt FROM users WHERE status = 'active'");
    const convTotals = await db.queryOne(
      `SELECT
        COUNT(*) AS total_conversions,
        SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completed,
        SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed,
        SUM(CASE WHEN status IN ('queued','processing') THEN 1 ELSE 0 END) AS active_queue,
        COALESCE(AVG(CASE WHEN status = 'completed' THEN processing_ms END), 0) AS avg_ms
       FROM conversions`
    );
    const dlTotal = await db.queryOne('SELECT COUNT(*) AS cnt FROM downloads');
    const uploadsTotal = await db.queryOne('SELECT COUNT(*) AS cnt, COALESCE(SUM(file_size),0) AS bytes FROM uploads');
    const payStats = await db.queryOne(
      `SELECT
        COALESCE(SUM(CASE WHEN status = 'paid' THEN amount ELSE 0 END), 0) AS total_paid_revenue,
        COUNT(*) AS total_transactions
       FROM payment_transactions`
    ).catch(() => ({ total_paid_revenue: 0, total_transactions: 0 }));

    let openTickets = 0;
    try {
      const tRow = await db.queryOne("SELECT COUNT(*) AS cnt FROM support_requests WHERE status IN ('open', 'in_progress')");
      openTickets = tRow?.cnt || 0;
    } catch {}

    const styleBreakdown = await db.query(
      'SELECT style, COUNT(*) AS cnt FROM conversions GROUP BY style ORDER BY cnt DESC'
    );
    const formatBreakdown = await db.query(
      'SELECT format, COUNT(*) AS cnt FROM downloads GROUP BY format ORDER BY cnt DESC'
    );
    const planDistribution = await db.query(
      `SELECT p.id, p.name, p.price_monthly, COUNT(u.id) AS subscribers
       FROM pricing_plans p
       LEFT JOIN users u ON u.plan_id = p.id
       GROUP BY p.id, p.name, p.price_monthly
       ORDER BY p.price_monthly ASC`
    );

    const estimatedMrr = planDistribution.reduce(
      (sum, row) => sum + Number(row.price_monthly || 0) * Number(row.subscribers || 0),
      0
    );

    const recentUsers = await db.query(
      `SELECT u.id, u.name, u.email, u.role, u.status, p.name AS plan_name, u.created_at
       FROM users u JOIN pricing_plans p ON u.plan_id = p.id
       ORDER BY u.id DESC LIMIT 5`
    );
    const recentPayments = await db.query(
      `SELECT id, invoice_number, user_email, plan_name, gateway_key, amount, currency, status, created_at
       FROM payment_transactions ORDER BY id DESC LIMIT 5`
    ).catch(() => []);

    res.json({
      kpis: {
        total_users: usersCount?.cnt || 0,
        active_users: activeUsers?.cnt || 0,
        total_conversions: convTotals?.total_conversions || 0,
        completed_conversions: convTotals?.completed || 0,
        failed_conversions: convTotals?.failed || 0,
        active_queue: convTotals?.active_queue || 0,
        avg_processing_ms: Math.round(convTotals?.avg_ms || 0),
        total_downloads: dlTotal?.cnt || 0,
        total_uploads: uploadsTotal?.cnt || 0,
        storage_mb: +(getDirSizeMb(config.uploadsDir) + getDirSizeMb(config.outputsDir)).toFixed(2),
        estimated_mrr: +estimatedMrr.toFixed(2),
        total_paid_revenue: +Number(payStats?.total_paid_revenue || 0).toFixed(2),
        total_transactions: payStats?.total_transactions || 0,
        open_tickets: openTickets,
      },
      styleBreakdown,
      formatBreakdown,
      planDistribution,
      recentUsers,
      recentPayments,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==================== USERS MANAGEMENT ====================
router.get('/users', async (req, res) => {
  try {
    const search = String(req.query.search || '').trim().toLowerCase();
    const role = String(req.query.role || '').trim();
    const status = String(req.query.status || '').trim();
    const planId = req.query.plan_id ? Number(req.query.plan_id) : null;

    let sql = `
      SELECT u.id, u.name, u.email, u.role, u.status, u.plan_id, p.name AS plan_name, p.monthly_conversions,
             u.credits_used_month, u.total_conversions, u.total_downloads, u.api_token, u.last_login_at, u.created_at
      FROM users u
      JOIN pricing_plans p ON u.plan_id = p.id
      WHERE 1=1
    `;
    const params = [];
    if (search) {
      sql += ' AND (LOWER(u.name) LIKE ? OR LOWER(u.email) LIKE ?)';
      params.push(`%${search}%`, `%${search}%`);
    }
    if (['user', 'admin'].includes(role)) {
      sql += ' AND u.role = ?';
      params.push(role);
    }
    if (['active', 'suspended'].includes(status)) {
      sql += ' AND u.status = ?';
      params.push(status);
    }
    if (planId) {
      sql += ' AND u.plan_id = ?';
      params.push(planId);
    }
    sql += ' ORDER BY u.id DESC';

    const users = await db.query(sql, params);
    res.json({ users });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/users', async (req, res) => {
  try {
    const { name, email, password, role, status, plan_id, credits_used_month } = req.body || {};
    if (!name || !email || !password) {
      return res.status(400).json({ error: 'Name, email, and password are required.' });
    }
    if (String(password).length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters.' });
    }

    const cleanEmail = String(email).trim().toLowerCase();
    const existing = await db.queryOne('SELECT id FROM users WHERE email = ?', [cleanEmail]);
    if (existing) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }

    const nextRole = ['user', 'admin'].includes(role) ? role : 'user';
    const nextStatus = ['active', 'suspended'].includes(status) ? status : 'active';
    const nextPlan = Number(plan_id) || 1;
    const planExists = await db.queryOne('SELECT id FROM pricing_plans WHERE id = ?', [nextPlan]);
    if (!planExists) return res.status(400).json({ error: 'Selected plan does not exist.' });

    const hash = await bcrypt.hash(String(password), 10);
    const apiToken = (nextRole === 'admin' ? 'sl_live_' : 'sl_usr_') + crypto.randomBytes(16).toString('hex');
    const ins = await db.execute(
      `INSERT INTO users (name, email, password_hash, role, status, plan_id, credits_used_month, api_token)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        String(name).trim().slice(0, 120),
        cleanEmail,
        hash,
        nextRole,
        nextStatus,
        nextPlan,
        Math.max(0, Number(credits_used_month) || 0),
        apiToken,
      ]
    );
    res.status(201).json({ id: ins.insertId, created: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.patch('/users/:id', async (req, res) => {
  try {
    const {
      name,
      email,
      role,
      status,
      plan_id,
      credits_used_month,
      reset_credits,
      new_password,
      regenerate_token,
    } = req.body || {};

    const target = await db.queryOne('SELECT * FROM users WHERE id = ?', [req.params.id]);
    if (!target) return res.status(404).json({ error: 'User not found.' });

    const nextName = name !== undefined && String(name).trim() ? String(name).trim().slice(0, 120) : target.name;
    let nextEmail = target.email;
    if (email !== undefined && String(email).trim()) {
      const cleanEmail = String(email).trim().toLowerCase();
      if (cleanEmail !== target.email) {
        const dup = await db.queryOne('SELECT id FROM users WHERE email = ? AND id != ?', [cleanEmail, target.id]);
        if (dup) return res.status(409).json({ error: 'Another user already uses this email.' });
      }
      nextEmail = cleanEmail;
    }

    const nextRole = ['user', 'admin'].includes(role) ? role : target.role;
    const nextStatus = ['active', 'suspended'].includes(status) ? status : target.status;

    if (target.id === req.user.id && (nextRole !== 'admin' || nextStatus !== 'active')) {
      return res.status(400).json({ error: 'You cannot demote or suspend your own active admin account.' });
    }

    let nextPlan = target.plan_id;
    if (plan_id !== undefined && plan_id !== null && plan_id !== '') {
      const planRow = await db.queryOne('SELECT id FROM pricing_plans WHERE id = ?', [Number(plan_id)]);
      if (!planRow) return res.status(400).json({ error: 'Selected plan not found.' });
      nextPlan = planRow.id;
    }

    let nextCredits = target.credits_used_month;
    if (reset_credits) nextCredits = 0;
    else if (credits_used_month !== undefined && credits_used_month !== '') {
      nextCredits = Math.max(0, Number(credits_used_month) || 0);
    }

    let nextHash = target.password_hash;
    if (new_password && String(new_password).trim()) {
      if (String(new_password).length < 6) {
        return res.status(400).json({ error: 'New password must be at least 6 characters.' });
      }
      nextHash = await bcrypt.hash(String(new_password), 10);
    }

    const nextToken = regenerate_token
      ? (nextRole === 'admin' ? 'sl_live_' : 'sl_usr_') + crypto.randomBytes(16).toString('hex')
      : target.api_token;

    await db.execute(
      `UPDATE users
       SET name = ?, email = ?, password_hash = ?, role = ?, status = ?, plan_id = ?, credits_used_month = ?, api_token = ?
       WHERE id = ?`,
      [nextName, nextEmail, nextHash, nextRole, nextStatus, nextPlan, nextCredits, nextToken, target.id]
    );
    res.json({ updated: true, api_token: nextToken });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/users/:id', async (req, res) => {
  try {
    if (Number(req.params.id) === req.user.id) {
      return res.status(400).json({ error: 'Cannot delete your own admin account.' });
    }
    await db.execute('DELETE FROM users WHERE id = ?', [req.params.id]);
    res.json({ deleted: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==================== PAYMENTS & TRANSACTIONS ====================
router.get('/payments', async (req, res) => {
  try {
    const status = String(req.query.status || '').trim();
    const search = String(req.query.search || '').trim().toLowerCase();

    let sql = 'SELECT * FROM payment_transactions WHERE 1=1';
    const params = [];
    if (['paid', 'pending', 'failed', 'refunded'].includes(status)) {
      sql += ' AND status = ?';
      params.push(status);
    }
    if (search) {
      sql += ' AND (LOWER(invoice_number) LIKE ? OR LOWER(user_email) LIKE ? OR LOWER(plan_name) LIKE ? OR LOWER(transaction_ref) LIKE ?)';
      params.push(`%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`);
    }
    sql += ' ORDER BY id DESC LIMIT 200';

    const transactions = await db.query(sql, params);

    if (req.query.export === 'csv') {
      const header = 'Invoice,UserEmail,Plan,Gateway,Amount,Currency,Cycle,Status,Reference,Date\n';
      const body = transactions
        .map((t) =>
          [
            t.invoice_number,
            t.user_email,
            t.plan_name,
            t.gateway_key,
            t.amount,
            t.currency,
            t.billing_cycle,
            t.status,
            t.transaction_ref,
            t.created_at,
          ]
            .map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`)
            .join(',')
        )
        .join('\n');
      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', 'attachment; filename="stockline-payments.csv"');
      return res.send(header + body);
    }

    const summary = await db.queryOne(
      `SELECT
        COALESCE(SUM(CASE WHEN status = 'paid' THEN amount ELSE 0 END), 0) AS total_paid,
        COALESCE(SUM(CASE WHEN status = 'pending' THEN amount ELSE 0 END), 0) AS total_pending,
        COALESCE(SUM(CASE WHEN status = 'refunded' THEN amount ELSE 0 END), 0) AS total_refunded,
        COUNT(*) AS total_count
       FROM payment_transactions`
    );

    res.json({
      transactions,
      summary: {
        total_paid: +Number(summary?.total_paid || 0).toFixed(2),
        total_pending: +Number(summary?.total_pending || 0).toFixed(2),
        total_refunded: +Number(summary?.total_refunded || 0).toFixed(2),
        total_count: summary?.total_count || 0,
      },
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/payments', async (req, res) => {
  try {
    const {
      user_id,
      user_email,
      plan_id,
      gateway_key,
      amount,
      currency,
      billing_cycle,
      status,
      transaction_ref,
      notes,
      activate_plan,
    } = req.body || {};

    let userRow = null;
    if (user_id) {
      userRow = await db.queryOne('SELECT id, email FROM users WHERE id = ?', [Number(user_id)]);
    } else if (user_email) {
      userRow = await db.queryOne('SELECT id, email FROM users WHERE email = ?', [String(user_email).trim().toLowerCase()]);
    }
    const emailVal = userRow?.email || String(user_email || '').trim().toLowerCase();
    if (!emailVal) {
      return res.status(400).json({ error: 'Please select a user or enter a customer email.' });
    }

    let planRow = null;
    if (plan_id) {
      planRow = await db.queryOne('SELECT id, name, price_monthly, price_yearly FROM pricing_plans WHERE id = ?', [Number(plan_id)]);
    }

    const cycle = ['monthly', 'yearly', 'one_time'].includes(billing_cycle) ? billing_cycle : 'monthly';
    const nextStatus = ['paid', 'pending', 'failed', 'refunded'].includes(status) ? status : 'paid';
    const computedAmount =
      amount !== undefined && amount !== ''
        ? Number(amount)
        : cycle === 'yearly'
          ? Number(planRow?.price_yearly || 0)
          : Number(planRow?.price_monthly || 0);

    const prefixRow = await db.queryOne('SELECT setting_value FROM site_settings WHERE setting_key = ?', ['invoice_prefix']);
    const prefix = prefixRow?.setting_value || 'INV-';
    const invoiceNumber = `${prefix}${Date.now().toString(36).toUpperCase()}`;

    const ins = await db.execute(
      `INSERT INTO payment_transactions
        (invoice_number, user_id, user_email, plan_id, plan_name, gateway_key, amount, currency, billing_cycle, status, transaction_ref, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        invoiceNumber,
        userRow ? userRow.id : null,
        emailVal,
        planRow ? planRow.id : null,
        planRow ? planRow.name : 'Custom Credit / Service',
        String(gateway_key || 'manual').trim(),
        Number.isFinite(computedAmount) ? computedAmount : 0,
        String(currency || 'USD').toUpperCase().slice(0, 8),
        cycle,
        nextStatus,
        String(transaction_ref || '').trim(),
        String(notes || '').trim(),
      ]
    );

    if (activate_plan && userRow && planRow && nextStatus === 'paid') {
      await db.execute('UPDATE users SET plan_id = ?, credits_used_month = 0 WHERE id = ?', [planRow.id, userRow.id]);
    }

    res.status(201).json({ id: ins.insertId, invoice_number: invoiceNumber });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.patch('/payments/:id', async (req, res) => {
  try {
    const existing = await db.queryOne('SELECT * FROM payment_transactions WHERE id = ?', [req.params.id]);
    if (!existing) return res.status(404).json({ error: 'Transaction not found.' });

    const { status, notes, transaction_ref } = req.body || {};
    const nextStatus = ['paid', 'pending', 'failed', 'refunded'].includes(status) ? status : existing.status;

    await db.execute(
      `UPDATE payment_transactions SET status = ?, notes = ?, transaction_ref = ?, updated_at = NOW() WHERE id = ?`,
      [
        nextStatus,
        notes !== undefined ? String(notes) : existing.notes,
        transaction_ref !== undefined ? String(transaction_ref) : existing.transaction_ref,
        existing.id,
      ]
    );
    res.json({ updated: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/payments/:id', async (req, res) => {
  try {
    await db.execute('DELETE FROM payment_transactions WHERE id = ?', [req.params.id]);
    res.json({ deleted: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ---- Approve a pending payment → set paid + upgrade user plan ----
router.post('/payments/:id/approve', requireAdmin, async (req, res) => {
  try {
    const tx = await db.queryOne('SELECT * FROM payment_transactions WHERE id = ?', [req.params.id]);
    if (!tx) return res.status(404).json({ error: 'Transaction not found.' });
    if (tx.status === 'paid') return res.status(400).json({ error: 'Already approved.' });

    await db.execute(
      `UPDATE payment_transactions SET status = 'paid', notes = ?, updated_at = NOW() WHERE id = ?`,
      [String(req.body?.notes || tx.notes || '').trim(), tx.id]
    );

    // Upgrade the linked user's plan and reset monthly credits (also match by email if guest checkout)
    let targetUserId = tx.user_id;
    if (!targetUserId && tx.user_email) {
      const matchedUser = await db.queryOne('SELECT id FROM users WHERE LOWER(email) = LOWER(?)', [tx.user_email]);
      if (matchedUser) {
        targetUserId = matchedUser.id;
        await db.execute('UPDATE payment_transactions SET user_id = ? WHERE id = ?', [targetUserId, tx.id]);
      }
    }
    if (targetUserId && tx.plan_id) {
      const planRow = await db.queryOne('SELECT id, monthly_conversions FROM pricing_plans WHERE id = ?', [tx.plan_id]);
      if (planRow) {
        await db.execute(
          `UPDATE users SET plan_id = ?, credits_used_month = 0, updated_at = NOW() WHERE id = ?`,
          [planRow.id, targetUserId]
        );
      }
    }

    const updated = await db.queryOne('SELECT * FROM payment_transactions WHERE id = ?', [tx.id]);
    res.json({ ok: true, transaction: updated, message: 'Payment approved and plan activated.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ---- Reject a pending payment ----
router.post('/payments/:id/reject', requireAdmin, async (req, res) => {
  try {
    const tx = await db.queryOne('SELECT * FROM payment_transactions WHERE id = ?', [req.params.id]);
    if (!tx) return res.status(404).json({ error: 'Transaction not found.' });

    const reason = String(req.body?.reason || 'Rejected by admin').trim();
    await db.execute(
      `UPDATE payment_transactions SET status = 'failed', notes = ?, updated_at = NOW() WHERE id = ?`,
      [reason, tx.id]
    );

    res.json({ ok: true, message: 'Payment rejected.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==================== CONVERSIONS MANAGEMENT ====================
router.get('/conversions', async (req, res) => {
  try {
    const status = String(req.query.status || '').trim();
    const search = String(req.query.search || '').trim().toLowerCase();
    let sql = `
      SELECT c.*, u.original_name, usr.email AS user_email
      FROM conversions c
      JOIN uploads u ON c.upload_id = u.id
      LEFT JOIN users usr ON c.user_id = usr.id
      WHERE 1=1
    `;
    const params = [];
    if (['queued', 'processing', 'completed', 'failed'].includes(status)) {
      sql += ' AND c.status = ?';
      params.push(status);
    }
    if (search) {
      sql += ' AND (LOWER(u.original_name) LIKE ? OR LOWER(COALESCE(usr.email, \'\')) LIKE ?)';
      params.push(`%${search}%`, `%${search}%`);
    }
    sql += ' ORDER BY c.id DESC LIMIT 150';

    const conversions = await db.query(sql, params);
    res.json({ conversions });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/conversions-failed/purge', async (req, res) => {
  try {
    const resDel = await db.execute("DELETE FROM conversions WHERE status = 'failed'");
    res.json({ purged: resDel.affectedRows });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/conversions/:id', async (req, res) => {
  try {
    const c = await db.queryOne('SELECT svg_path FROM conversions WHERE id = ?', [req.params.id]);
    if (c?.svg_path) {
      const f = path.join(config.outputsDir, c.svg_path);
      if (fs.existsSync(f)) fs.unlink(f, () => {});
    }
    await db.execute('DELETE FROM conversions WHERE id = ?', [req.params.id]);
    res.json({ deleted: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==================== UPLOADS MANAGEMENT ====================
router.get('/uploads', async (req, res) => {
  try {
    const search = String(req.query.search || '').trim().toLowerCase();
    let sql = `
      SELECT u.*, usr.email AS user_email
      FROM uploads u
      LEFT JOIN users usr ON u.user_id = usr.id
      WHERE 1=1
    `;
    const params = [];
    if (search) {
      sql += ' AND (LOWER(u.original_name) LIKE ? OR LOWER(COALESCE(usr.email, \'\')) LIKE ?)';
      params.push(`%${search}%`, `%${search}%`);
    }
    sql += ' ORDER BY u.id DESC LIMIT 150';
    const uploads = await db.query(sql, params);
    res.json({ uploads });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/uploads/:id', async (req, res) => {
  try {
    const u = await db.queryOne('SELECT * FROM uploads WHERE id = ?', [req.params.id]);
    if (u && !u.is_demo) {
      const f = path.join(config.uploadsDir, u.stored_name);
      if (fs.existsSync(f)) fs.unlink(f, () => {});
    }
    await db.execute('DELETE FROM uploads WHERE id = ?', [req.params.id]);
    res.json({ deleted: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==================== PRICING & SUBSCRIPTION PLANS ====================
router.get('/plans', async (req, res) => {
  try {
    const plans = await db.query('SELECT * FROM pricing_plans ORDER BY price_monthly ASC');
    res.json({
      plans: plans.map((p) => ({
        ...p,
        features: JSON.parse(p.features_json || '[]'),
        currency_prices: JSON.parse(p.currency_prices || '{}'),
      })),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/plans', async (req, res) => {
  try {
    const {
      slug,
      name,
      tagline,
      price_monthly,
      price_yearly,
      monthly_conversions,
      max_file_size_mb,
      max_batch_size,
      allowed_formats,
      ultra_hd_enabled,
      api_access,
      priority_queue,
      is_popular,
      is_active,
      features,
      currency_prices,
    } = req.body || {};

    if (!name || !slug) {
      return res.status(400).json({ error: 'Plan name and slug are required.' });
    }
    const cleanSlug = String(slug).trim().toLowerCase().replace(/[^a-z0-9_-]/g, '-');
    const dup = await db.queryOne('SELECT id FROM pricing_plans WHERE slug = ?', [cleanSlug]);
    if (dup) return res.status(409).json({ error: 'A plan with this slug already exists.' });

    const featArr = Array.isArray(features)
      ? features
      : String(features || '')
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean);

    const ins = await db.execute(
      `INSERT INTO pricing_plans
        (slug, name, tagline, price_monthly, price_yearly, monthly_conversions, max_file_size_mb, max_batch_size, allowed_formats, ultra_hd_enabled, api_access, priority_queue, features_json, is_popular, is_active, currency_prices)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        cleanSlug,
        String(name).trim(),
        String(tagline || '').trim(),
        Number(price_monthly) || 0,
        Number(price_yearly) || 0,
        Number(monthly_conversions) || 25,
        Number(max_file_size_mb) || 15,
        Number(max_batch_size) || 100,
        String(allowed_formats || 'SVG,EPS,PDF,DXF'),
        ultra_hd_enabled ? 1 : 0,
        api_access ? 1 : 0,
        priority_queue ? 1 : 0,
        JSON.stringify(featArr),
        is_popular ? 1 : 0,
        is_active === false ? 0 : 1,
        JSON.stringify(currency_prices && typeof currency_prices === 'object' ? currency_prices : {}),
      ]
    );
    res.status(201).json({ id: ins.insertId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.put('/plans/:id', async (req, res) => {
  try {
    const {
      name,
      slug,
      tagline,
      price_monthly,
      price_yearly,
      monthly_conversions,
      max_file_size_mb,
      max_batch_size,
      allowed_formats,
      ultra_hd_enabled,
      api_access,
      priority_queue,
      is_popular,
      is_active,
      features,
      currency_prices,
    } = req.body || {};

    const existing = await db.queryOne('SELECT * FROM pricing_plans WHERE id = ?', [req.params.id]);
    if (!existing) return res.status(404).json({ error: 'Plan not found.' });

    const featJson = Array.isArray(features)
      ? JSON.stringify(features)
      : typeof features === 'string'
        ? JSON.stringify(features.split('\n').map((s) => s.trim()).filter(Boolean))
        : existing.features_json;

    await db.execute(
      `UPDATE pricing_plans
       SET slug = ?, name = ?, tagline = ?, price_monthly = ?, price_yearly = ?, monthly_conversions = ?,
           max_file_size_mb = ?, max_batch_size = ?, allowed_formats = ?, ultra_hd_enabled = ?, api_access = ?,
           priority_queue = ?, is_popular = ?, is_active = ?, features_json = ?, currency_prices = ?
       WHERE id = ?`,
      [
        slug ? String(slug).trim().toLowerCase() : existing.slug,
        name ?? existing.name,
        tagline ?? existing.tagline,
        price_monthly ?? existing.price_monthly,
        price_yearly ?? existing.price_yearly,
        monthly_conversions ?? existing.monthly_conversions,
        max_file_size_mb ?? existing.max_file_size_mb,
        max_batch_size ?? existing.max_batch_size,
        allowed_formats ?? existing.allowed_formats,
        ultra_hd_enabled !== undefined ? (ultra_hd_enabled ? 1 : 0) : existing.ultra_hd_enabled,
        api_access !== undefined ? (api_access ? 1 : 0) : existing.api_access,
        priority_queue !== undefined ? (priority_queue ? 1 : 0) : existing.priority_queue,
        is_popular !== undefined ? (is_popular ? 1 : 0) : existing.is_popular,
        is_active !== undefined ? (is_active ? 1 : 0) : existing.is_active,
        featJson,
        currency_prices !== undefined
          ? JSON.stringify(typeof currency_prices === 'object' ? currency_prices : {})
          : (existing.currency_prices || '{}'),
        existing.id,
      ]
    );
    res.json({ updated: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/plans/:id', async (req, res) => {
  try {
    const assigned = await db.queryOne('SELECT COUNT(*) AS cnt FROM users WHERE plan_id = ?', [req.params.id]);
    if (assigned && assigned.cnt > 0) {
      return res.status(400).json({ error: `Cannot delete plan while ${assigned.cnt} user(s) are assigned to it.` });
    }
    await db.execute('DELETE FROM pricing_plans WHERE id = ?', [req.params.id]);
    res.json({ deleted: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==================== WEBSITE SETTINGS & USAGE LIMITS ====================
router.get('/settings', async (req, res) => {
  try {
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    const rows = await db.query('SELECT * FROM site_settings ORDER BY category, setting_key');
    res.json({ settings: rows });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.put('/settings', async (req, res) => {
  try {
    const updates = req.body?.settings || {};
    const categories = req.body?.categories || {};
    for (const [key, val] of Object.entries(updates)) {
      const cleanKey = String(key).trim().slice(0, 100);
      if (!cleanKey) continue;
      const existing = await db.queryOne('SELECT setting_key, category FROM site_settings WHERE setting_key = ?', [cleanKey]);
      if (existing) {
        const nextCat = categories[cleanKey] || existing.category;
        await db.execute('UPDATE site_settings SET setting_value = ?, category = ? WHERE setting_key = ?', [
          String(val),
          nextCat,
          cleanKey,
        ]);
      } else {
        await db.execute('INSERT INTO site_settings (setting_key, setting_value, category) VALUES (?, ?, ?)', [
          cleanKey,
          String(val),
          categories[cleanKey] || 'general',
        ]);
      }
    }
    res.json({ updated: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/cleanup-now', async (req, res) => {
  try {
    await cleanupExpiredFiles();
    res.json({ ok: true, message: 'Expired temporary files cleaned up.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==================== AI API CONFIGURATION ====================
router.get('/ai-configs', async (req, res) => {
  try {
    const rows = await db.query('SELECT * FROM ai_api_configs ORDER BY priority ASC');
    res.json({
      configs: rows.map((r) => ({
        ...r,
        has_key: Boolean(r.api_key_encrypted && r.api_key_encrypted.length > 0),
        api_key_masked: r.api_key_encrypted ? '••••••••' + r.api_key_encrypted.slice(-4) : '',
      })),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/ai-configs', async (req, res) => {
  try {
    const { provider, display_name, api_endpoint, api_key, model_name, is_enabled, priority } = req.body || {};
    if (!provider || !display_name) {
      return res.status(400).json({ error: 'Provider key and display name are required.' });
    }
    const cleanProv = String(provider).trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
    const dup = await db.queryOne('SELECT id FROM ai_api_configs WHERE provider = ?', [cleanProv]);
    if (dup) return res.status(409).json({ error: 'Provider already exists.' });

    const ins = await db.execute(
      `INSERT INTO ai_api_configs (provider, display_name, api_endpoint, api_key_encrypted, model_name, is_enabled, priority)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        cleanProv,
        String(display_name).trim(),
        String(api_endpoint || '').trim(),
        String(api_key || '').trim(),
        String(model_name || '').trim(),
        is_enabled ? 1 : 0,
        Number(priority) || 5,
      ]
    );
    res.status(201).json({ id: ins.insertId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.put('/ai-configs/:id', async (req, res) => {
  try {
    const { api_endpoint, api_key, model_name, is_enabled, priority } = req.body || {};
    const existing = await db.queryOne('SELECT * FROM ai_api_configs WHERE id = ?', [req.params.id]);
    if (!existing) return res.status(404).json({ error: 'AI config not found.' });

    const nextKey = api_key !== undefined && api_key !== '' && !String(api_key).startsWith('••')
      ? String(api_key)
      : existing.api_key_encrypted;

    await db.execute(
      `UPDATE ai_api_configs
       SET api_endpoint = ?, api_key_encrypted = ?, model_name = ?, is_enabled = ?, priority = ?
       WHERE id = ?`,
      [
        api_endpoint ?? existing.api_endpoint,
        nextKey,
        model_name ?? existing.model_name,
        is_enabled !== undefined ? (is_enabled ? 1 : 0) : existing.is_enabled,
        priority ?? existing.priority,
        existing.id,
      ]
    );
    res.json({ updated: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==================== PAYMENT GATEWAY SETTINGS ====================
router.get('/payment-gateways', async (req, res) => {
  try {
    const rows = await db.query('SELECT * FROM payment_gateways ORDER BY id ASC');
    res.json({ gateways: rows });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/payment-gateways', async (req, res) => {
  try {
    const {
      gateway_key,
      display_name,
      mode,
      account_number,
      account_type,
      instructions,
      public_key,
      secret_key,
      webhook_secret,
      is_enabled,
    } = req.body || {};
    if (!gateway_key || !display_name) {
      return res.status(400).json({ error: 'Gateway key and display name are required.' });
    }
    const cleanKey = String(gateway_key).trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
    const dup = await db.queryOne('SELECT id FROM payment_gateways WHERE gateway_key = ?', [cleanKey]);
    if (dup) return res.status(409).json({ error: 'A gateway with this key already exists.' });

    const ins = await db.execute(
      `INSERT INTO payment_gateways (gateway_key, display_name, mode, account_number, account_type, instructions, public_key, secret_key, webhook_secret, is_enabled)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        cleanKey,
        String(display_name).trim(),
        ['sandbox', 'live'].includes(mode) ? mode : 'sandbox',
        String(account_number || '').trim(),
        ['merchant', 'personal', 'agent'].includes(account_type) ? account_type : 'merchant',
        String(instructions || '').trim(),
        String(public_key || '').trim(),
        String(secret_key || '').trim(),
        String(webhook_secret || '').trim(),
        is_enabled ? 1 : 0,
      ]
    );
    res.status(201).json({ id: ins.insertId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.put('/payment-gateways/:id', async (req, res) => {
  try {
    const {
      display_name,
      mode,
      account_number,
      account_type,
      instructions,
      public_key,
      secret_key,
      webhook_secret,
      is_enabled,
    } = req.body || {};
    const existing = await db.queryOne('SELECT * FROM payment_gateways WHERE id = ?', [req.params.id]);
    if (!existing) return res.status(404).json({ error: 'Payment gateway not found.' });

    await db.execute(
      `UPDATE payment_gateways
       SET display_name = ?, mode = ?, account_number = ?, account_type = ?, instructions = ?, public_key = ?, secret_key = ?, webhook_secret = ?, is_enabled = ?
       WHERE id = ?`,
      [
        display_name !== undefined && String(display_name).trim() ? String(display_name).trim() : existing.display_name,
        ['sandbox', 'live'].includes(mode) ? mode : existing.mode,
        account_number !== undefined ? String(account_number).trim() : (existing.account_number || ''),
        ['merchant', 'personal', 'agent'].includes(account_type) ? account_type : (existing.account_type || 'merchant'),
        instructions !== undefined ? String(instructions).trim() : (existing.instructions || ''),
        public_key ?? existing.public_key,
        secret_key && !String(secret_key).startsWith('••') ? secret_key : existing.secret_key,
        webhook_secret && !String(webhook_secret).startsWith('••') ? webhook_secret : existing.webhook_secret,
        is_enabled !== undefined ? (is_enabled ? 1 : 0) : existing.is_enabled,
        existing.id,
      ]
    );
    res.json({ updated: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/payment-gateways/:id', async (req, res) => {
  try {
    await db.execute('DELETE FROM payment_gateways WHERE id = ?', [req.params.id]);
    res.json({ deleted: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==================== SUPPORT TICKETS MANAGEMENT ====================
router.get('/support-tickets', async (req, res) => {
  try {
    const tickets = await db.query('SELECT * FROM support_requests ORDER BY id DESC LIMIT 150').catch(() => []);
    res.json({ tickets });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.patch('/support-tickets/:id', async (req, res) => {
  try {
    const existing = await db.queryOne('SELECT * FROM support_requests WHERE id = ?', [req.params.id]);
    if (!existing) return res.status(404).json({ error: 'Ticket not found.' });
    const { status, admin_note } = req.body || {};
    const nextStatus = ['open', 'in_progress', 'resolved', 'closed'].includes(status) ? status : existing.status;
    await db.execute('UPDATE support_requests SET status = ?, admin_note = ? WHERE id = ?', [
      nextStatus,
      admin_note !== undefined ? String(admin_note) : (existing.admin_note || ''),
      existing.id,
    ]);
    res.json({ updated: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/support-tickets/:id', async (req, res) => {
  try {
    await db.execute('DELETE FROM support_requests WHERE id = ?', [req.params.id]);
    res.json({ deleted: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==================== ADVERTISEMENT MANAGEMENT ====================
router.get('/ads', async (req, res) => {
  try {
    const ads = await db.query('SELECT * FROM advertisements ORDER BY id DESC');
    res.json({ ads });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/ads', async (req, res) => {
  try {
    const { title, placement, badge_text, headline, description, cta_text, target_url, is_active } = req.body || {};
    if (!title || !headline || !target_url) {
      return res.status(400).json({ error: 'Title, headline, and target URL are required.' });
    }
    const ins = await db.execute(
      `INSERT INTO advertisements (title, placement, badge_text, headline, description, cta_text, target_url, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        title,
        placement || 'homepage_banner',
        badge_text || 'Sponsored',
        headline,
        description || '',
        cta_text || 'Learn More',
        target_url,
        is_active === false ? 0 : 1,
      ]
    );
    res.status(201).json({ id: ins.insertId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.put('/ads/:id', async (req, res) => {
  try {
    const existing = await db.queryOne('SELECT * FROM advertisements WHERE id = ?', [req.params.id]);
    if (!existing) return res.status(404).json({ error: 'Ad not found.' });
    const b = req.body || {};
    await db.execute(
      `UPDATE advertisements
       SET title = ?, placement = ?, badge_text = ?, headline = ?, description = ?, cta_text = ?, target_url = ?, is_active = ?
       WHERE id = ?`,
      [
        b.title ?? existing.title,
        b.placement ?? existing.placement,
        b.badge_text ?? existing.badge_text,
        b.headline ?? existing.headline,
        b.description ?? existing.description,
        b.cta_text ?? existing.cta_text,
        b.target_url ?? existing.target_url,
        b.is_active !== undefined ? (b.is_active ? 1 : 0) : existing.is_active,
        existing.id,
      ]
    );
    res.json({ updated: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/ads/:id', async (req, res) => {
  try {
    await db.execute('DELETE FROM advertisements WHERE id = ?', [req.params.id]);
    res.json({ deleted: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==================== ADMIN ACCOUNT (NAME, EMAIL & PASSWORD) ====================
router.put('/account', async (req, res) => {
  try {
    const { name, email, currentPassword, newPassword } = req.body || {};
    const target = await db.queryOne('SELECT * FROM users WHERE id = ?', [req.user.id]);
    if (!target) return res.status(404).json({ error: 'Admin account not found.' });

    let nextName = target.name;
    if (name !== undefined) {
      const cleanName = String(name).trim().slice(0, 120);
      if (!cleanName) {
        return res.status(400).json({ error: 'Admin name cannot be empty.' });
      }
      nextName = cleanName;
    }

    let nextEmail = target.email;
    if (email !== undefined) {
      const cleanEmail = String(email).trim().toLowerCase();
      if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        return res.status(400).json({ error: 'Please enter a valid email address.' });
      }
      if (cleanEmail !== target.email) {
        const dup = await db.queryOne('SELECT id FROM users WHERE email = ? AND id != ?', [cleanEmail, target.id]);
        if (dup) return res.status(409).json({ error: 'Another account already uses this email.' });
      }
      nextEmail = cleanEmail;
    }

    let nextHash = target.password_hash;
    if (newPassword !== undefined && String(newPassword).length > 0) {
      if (!currentPassword) {
        return res.status(400).json({ error: 'Current password is required to set a new password.' });
      }
      const match = await bcrypt.compare(String(currentPassword), target.password_hash);
      if (!match) {
        return res.status(400).json({ error: 'Current password is incorrect.' });
      }
      if (String(newPassword).length < 6) {
        return res.status(400).json({ error: 'New password must be at least 6 characters.' });
      }
      nextHash = await bcrypt.hash(String(newPassword), 10);
    }

    await db.execute(
      'UPDATE users SET name = ?, email = ?, password_hash = ? WHERE id = ?',
      [nextName, nextEmail, nextHash, target.id]
    );

    const updated = await db.queryOne(
      `SELECT u.id, u.name, u.email, u.role, u.status, u.plan_id, p.name AS plan_name, p.slug AS plan_slug,
              p.monthly_conversions, p.max_file_size_mb, p.max_batch_size, p.ultra_hd_enabled, p.api_access,
              u.credits_used_month, u.total_conversions, u.total_downloads, u.api_token, u.created_at
       FROM users u JOIN pricing_plans p ON u.plan_id = p.id WHERE u.id = ?`,
      [target.id]
    );

    if (updated) {
      updated.ultra_hd_enabled = Boolean(updated.ultra_hd_enabled);
      updated.api_access = Boolean(updated.api_access);
      updated.account_activated = true;
    }

    res.json({ user: updated, message: 'Admin account updated successfully.' });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Failed to update admin account.' });
  }
});

// ==================== REPORTS & SYSTEM INFO ====================
router.get('/reports', async (req, res) => {
  try {
    const recentDownloads = await db.query(
      `SELECT d.id, d.format, d.created_at, usr.email AS user_email
       FROM downloads d
       LEFT JOIN users usr ON d.user_id = usr.id
       ORDER BY d.id DESC
       LIMIT 50`
    );
    const topUsers = await db.query(
      `SELECT u.id, u.name, u.email, p.name AS plan_name, u.total_conversions, u.total_downloads
       FROM users u
       JOIN pricing_plans p ON u.plan_id = p.id
       ORDER BY u.total_conversions DESC
       LIMIT 10`
    );
    const enginePerformance = await db.query(
      `SELECT style,
              COUNT(*) AS total,
              ROUND(AVG(processing_ms), 0) AS avg_ms,
              ROUND(AVG(path_count), 0) AS avg_paths,
              ROUND(AVG(node_count), 0) AS avg_nodes
       FROM conversions
       WHERE status = 'completed'
       GROUP BY style`
    );

    if (req.query.export === 'csv') {
      const header = 'Style,Total,AvgProcessingMs,AvgPaths,AvgNodes\n';
      const csvBody = enginePerformance
        .map((r) => `${r.style},${r.total},${r.avg_ms},${r.avg_paths},${r.avg_nodes}`)
        .join('\n');
      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', 'attachment; filename="stockline-report.csv"');
      return res.send(header + csvBody);
    }

    res.json({
      recentDownloads,
      topUsers,
      enginePerformance,
      system: {
        dbClient: db.getClientType(),
        nodeVersion: process.version,
        uptimeSec: Math.round(process.uptime()),
        uploadsMb: getDirSizeMb(config.uploadsDir),
        outputsMb: getDirSizeMb(config.outputsDir),
      },
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
