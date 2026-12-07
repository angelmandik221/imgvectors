const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const db = require('../db');
const config = require('../config/env');
const { optionalAuth, signToken } = require('../middleware/auth');

const router = express.Router();

const DEMO_CATALOG = [
  {
    id: 'camera',
    filename: 'demo-camera.png',
    title: 'Vintage SLR Camera',
    category: 'Product / Tech',
    recommendedStyle: 'technical_line',
  },
  {
    id: 'leaf',
    filename: 'demo-botanical.png',
    title: 'Botanical Monstera',
    category: 'Illustration',
    recommendedStyle: 'stock_line',
  },
  {
    id: 'owl',
    filename: 'demo-owl.png',
    title: 'Minimalist Owl Crest',
    category: 'Icon / Emblem',
    recommendedStyle: 'clean_outline',
  },
  {
    id: 'portrait',
    filename: 'demo-portrait.png',
    title: 'Editorial Portrait',
    category: 'Portrait',
    recommendedStyle: 'smooth_contour',
  },
  {
    id: 'coffee',
    filename: 'demo-coffee.png',
    title: 'Artisan Coffee Cup',
    category: 'Microstock',
    recommendedStyle: 'stock_illustration',
  },
];

router.get('/bootstrap', async (req, res) => {
  try {
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    const settingsRows = await db.query('SELECT setting_key, setting_value FROM site_settings');
    const settings = {};
    for (const r of settingsRows) settings[r.setting_key] = r.setting_value;

    const plans = await db.query('SELECT * FROM pricing_plans WHERE is_active = 1 ORDER BY price_monthly ASC');
    const parsedPlans = plans.map((p) => ({
      ...p,
      features: JSON.parse(p.features_json || '[]'),
      currency_prices: JSON.parse(p.currency_prices || '{}'),
    }));

    let ads = [];
    if (settings.enable_ads !== 'false') {
      ads = await db.query('SELECT * FROM advertisements WHERE is_active = 1 ORDER BY id DESC');
      for (const ad of ads) {
        db.execute('UPDATE advertisements SET impressions = impressions + 1 WHERE id = ?', [ad.id]).catch(() => {});
      }
    }

    const demos = DEMO_CATALOG.filter((d) => fs.existsSync(path.join(config.demosDir, d.filename))).map((d) => ({
      ...d,
      url: `/assets/demos/${d.filename}`,
    }));

    const paymentGateways = await db.query(
      'SELECT gateway_key, display_name, mode, account_number, account_type, instructions FROM payment_gateways WHERE is_enabled = 1 ORDER BY id ASC'
    ).catch(() => []);

    res.json({
      settings,
      plans: parsedPlans,
      ads,
      demos,
      paymentGateways,
      dbClient: db.getClientType(),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/ads/:id/click', async (req, res) => {
  try {
    await db.execute('UPDATE advertisements SET clicks = clicks + 1 WHERE id = ?', [req.params.id]);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/support', async (req, res) => {
  try {
    const name = String(req.body?.name || '').trim().slice(0, 120);
    const email = String(req.body?.email || '').trim().slice(0, 160);
    const topic = String(req.body?.topic || 'general').trim().slice(0, 80);
    const subject = String(req.body?.subject || '').trim().slice(0, 200);
    const message = String(req.body?.message || '').trim().slice(0, 4000);

    if (!name || !email || !message) {
      return res.status(400).json({ error: 'Name, email, and message are required.' });
    }

    await db.execute(`
      CREATE TABLE IF NOT EXISTS support_requests (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        ticket_code TEXT NOT NULL,
        name TEXT NOT NULL,
        email TEXT NOT NULL,
        topic TEXT,
        subject TEXT,
        message TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'open',
        admin_note TEXT DEFAULT '',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);

    const ticketCode = `SUP-${Date.now().toString(36).toUpperCase()}`;
    await db.execute(
      'INSERT INTO support_requests (ticket_code, name, email, topic, subject, message) VALUES (?, ?, ?, ?, ?, ?)',
      [ticketCode, name, email, topic, subject, message]
    );

    res.status(201).json({ ok: true, ticketCode });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/checkout', optionalAuth, async (req, res) => {
  try {
    const {
      planId,
      fullName,
      phone,
      email,
      password,
      gatewayKey = 'bkash',
      transactionRef = '',
      termsAccepted = false,
      currency: clientCurrency,
    } = req.body || {};

    const cleanName = String(fullName || '').trim().slice(0, 120);
    const cleanPhone = String(phone || '').trim().slice(0, 40);
    const cleanEmail = String(email || '').trim().toLowerCase().slice(0, 160);
    const cleanGw = String(gatewayKey || 'bkash').trim().toLowerCase().slice(0, 40);
    const cleanRef = String(transactionRef || '').trim().slice(0, 120);

    if (!cleanName || !cleanPhone || !cleanEmail) {
      return res.status(400).json({ error: 'Full name, phone number, and email address are required.' });
    }
    if (!termsAccepted) {
      return res.status(400).json({ error: 'Please accept the Terms and Conditions and Refund Policy.' });
    }

    const plan = await db.queryOne('SELECT * FROM pricing_plans WHERE id = ? AND is_active = 1', [Number(planId)]);
    if (!plan) {
      return res.status(404).json({ error: 'Selected package not found.' });
    }

    let userId = req.user ? req.user.id : null;
    let issuedToken = null;
    let accountCreated = false;
    if (!userId) {
      const matched = await db.queryOne('SELECT id FROM users WHERE LOWER(email) = ?', [cleanEmail]);
      if (matched) {
        userId = matched.id;
      } else if (password !== undefined && String(password).length > 0) {
        if (String(password).length < 6) {
          return res.status(400).json({ error: 'Account password must be at least 6 characters.' });
        }
        const hash = await bcrypt.hash(String(password), 10);
        const apiToken = 'sl_live_' + crypto.randomBytes(16).toString('hex');
        const insUser = await db.execute(
          `INSERT INTO users (name, email, password_hash, role, status, plan_id, api_token)
           VALUES (?, ?, ?, 'user', 'active', 1, ?)`,
          [cleanName, cleanEmail, hash, apiToken]
        );
        userId = insUser.insertId;
        issuedToken = signToken({ id: userId, email: cleanEmail, role: 'user' });
        accountCreated = true;
      }
    }

    const prefixRow = await db.queryOne('SELECT setting_value FROM site_settings WHERE setting_key = ?', ['invoice_prefix']);
    const curRow = await db.queryOne('SELECT setting_value FROM site_settings WHERE setting_key = ?', ['default_currency']);
    const invoicePrefix = prefixRow?.setting_value || 'INV-';
    const currency = String(clientCurrency || curRow?.setting_value || 'USD').trim().toUpperCase().slice(0, 8);
    const invoiceNumber = `${invoicePrefix}${Date.now().toString(36).toUpperCase()}`;

    const isMfs = ['bkash', 'rocket', 'nagad', 'manual', 'bank_transfer'].includes(cleanGw);
    const txStatus = isMfs ? 'pending' : 'paid';

    const cleanTrxRef = cleanRef || `CHK-${Date.now().toString(36).toUpperCase()}`;

    await db.execute(
      `INSERT INTO payment_transactions
        (invoice_number, user_id, user_email, plan_id, plan_name, gateway_key, amount, currency, billing_cycle, status, transaction_ref, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'monthly', ?, ?, ?)`,
      [
        invoiceNumber,
        userId,
        cleanEmail,
        plan.id,
        plan.name,
        cleanGw,
        Number(plan.price_monthly || 0),
        currency,
        txStatus,
        cleanTrxRef,
        `Name: ${cleanName} | Phone: ${cleanPhone} | Gateway: ${cleanGw}`,
      ]
    );

    if (userId && txStatus === 'paid') {
      await db.execute('UPDATE users SET plan_id = ?, credits_used_month = 0 WHERE id = ?', [plan.id, userId]);
    }

    res.status(201).json({
      ok: true,
      invoiceNumber,
      status: txStatus,
      gatewayKey: cleanGw,
      transactionRef: cleanTrxRef,
      customerName: cleanName,
      customerPhone: cleanPhone,
      accountCreated,
      token: issuedToken,
      plan: { ...plan, features: JSON.parse(plan.features_json || '[]') },
      message: txStatus === 'pending'
        ? `Order ${invoiceNumber} submitted (Pending Admin Approval) for ${plan.name}.`
        : `Order ${invoiceNumber} confirmed for ${plan.name}!`,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
