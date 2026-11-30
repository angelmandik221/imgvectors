const express = require('express');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const db = require('../db');
const { signToken, requireAuth } = require('../middleware/auth');

const router = express.Router();

function sanitizeUser(u) {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role,
    status: u.status,
    plan_id: u.plan_id,
    plan_name: u.plan_name,
    plan_slug: u.plan_slug,
    monthly_conversions: u.monthly_conversions,
    max_file_size_mb: u.max_file_size_mb,
    max_batch_size: u.max_batch_size,
    ultra_hd_enabled: Boolean(u.ultra_hd_enabled),
    api_access: Boolean(u.api_access),
    credits_used_month: u.credits_used_month,
    total_conversions: u.total_conversions,
    total_downloads: u.total_downloads,
    api_token: u.api_token,
    created_at: u.created_at,
  };
}

router.post('/register', async (req, res) => {
  try {
    const allowReg = await db.queryOne(
      'SELECT setting_value FROM site_settings WHERE setting_key = ?',
      ['allow_registration']
    );
    if (allowReg && allowReg.setting_value === 'false') {
      return res.status(403).json({ error: 'New registrations are currently disabled by administrator.' });
    }

    const { name, email, password } = req.body || {};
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

    const hash = await bcrypt.hash(String(password), 10);
    const apiToken = 'sl_usr_' + crypto.randomBytes(16).toString('hex');
    const result = await db.execute(
      `INSERT INTO users (name, email, password_hash, role, status, plan_id, api_token)
       VALUES (?, ?, ?, 'user', 'active', 1, ?)`,
      [String(name).trim().slice(0, 120), cleanEmail, hash, apiToken]
    );

    const user = await db.queryOne(
      `SELECT u.*, p.name AS plan_name, p.slug AS plan_slug, p.monthly_conversions, p.max_file_size_mb, p.max_batch_size, p.ultra_hd_enabled, p.api_access
       FROM users u JOIN pricing_plans p ON u.plan_id = p.id WHERE u.id = ?`,
      [result.insertId]
    );
    const token = signToken(user);
    res.status(201).json({ token, user: sanitizeUser(user) });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Registration failed' });
  }
});

router.post('/login', async (req, res) => {
  try {
    const { email, password, portal } = req.body || {};
    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    const user = await db.queryOne(
      `SELECT u.*, p.name AS plan_name, p.slug AS plan_slug, p.monthly_conversions, p.max_file_size_mb, p.max_batch_size, p.ultra_hd_enabled, p.api_access
       FROM users u JOIN pricing_plans p ON u.plan_id = p.id WHERE u.email = ?`,
      [String(email).trim().toLowerCase()]
    );

    if (!user) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }
    if (user.status !== 'active') {
      return res.status(403).json({ error: 'Your account has been suspended. Please contact support.' });
    }

    const valid = await bcrypt.compare(String(password), user.password_hash);
    if (!valid) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    if (portal === 'admin' && user.role !== 'admin') {
      return res.status(403).json({ error: 'Administrator privileges required for Admin Login.' });
    }

    await db.execute('UPDATE users SET last_login_at = NOW() WHERE id = ?', [user.id]);
    const token = signToken(user);
    res.json({ token, user: sanitizeUser(user) });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Login failed' });
  }
});

router.get('/me', requireAuth, async (req, res) => {
  const user = sanitizeUser(req.user);
  const pendingTx = await db.queryOne(
    `SELECT invoice_number, plan_name, gateway_key, transaction_ref, amount, currency, created_at
       FROM payment_transactions
      WHERE user_id = ? AND status = 'pending'
      ORDER BY id DESC LIMIT 1`,
    [req.user.id]
  );
  user.pending_payment = pendingTx || null;
  user.account_activated = req.user.role === 'admin' || Number(req.user.plan_id || 1) > 1;
  res.json({ user });
});

router.put('/profile', requireAuth, async (req, res) => {
  try {
    const { name, currentPassword, newPassword } = req.body || {};
    if (name && String(name).trim()) {
      await db.execute('UPDATE users SET name = ? WHERE id = ?', [String(name).trim().slice(0, 120), req.user.id]);
    }
    if (newPassword) {
      if (!currentPassword) {
        return res.status(400).json({ error: 'Current password is required to set a new password.' });
      }
      const fullUser = await db.queryOne('SELECT password_hash FROM users WHERE id = ?', [req.user.id]);
      const match = await bcrypt.compare(String(currentPassword), fullUser.password_hash);
      if (!match) {
        return res.status(400).json({ error: 'Current password is incorrect.' });
      }
      if (String(newPassword).length < 6) {
        return res.status(400).json({ error: 'New password must be at least 6 characters.' });
      }
      const newHash = await bcrypt.hash(String(newPassword), 10);
      await db.execute('UPDATE users SET password_hash = ? WHERE id = ?', [newHash, req.user.id]);
    }

    const updated = await db.queryOne(
      `SELECT u.*, p.name AS plan_name, p.slug AS plan_slug, p.monthly_conversions, p.max_file_size_mb, p.max_batch_size, p.ultra_hd_enabled, p.api_access
       FROM users u JOIN pricing_plans p ON u.plan_id = p.id WHERE u.id = ?`,
      [req.user.id]
    );
    res.json({ user: sanitizeUser(updated), message: 'Profile updated successfully.' });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Failed to update profile' });
  }
});

router.post('/regenerate-token', requireAuth, async (req, res) => {
  try {
    const newToken = 'sl_live_' + crypto.randomBytes(16).toString('hex');
    await db.execute('UPDATE users SET api_token = ? WHERE id = ?', [newToken, req.user.id]);
    res.json({ api_token: newToken });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
