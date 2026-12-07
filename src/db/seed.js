const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const db = require('./index');

async function seedDatabase() {
  // 1. Seed pricing plans
  const existingPlans = await db.query('SELECT id FROM pricing_plans LIMIT 1');
  if (existingPlans.length === 0) {
    const plans = [
      {
        slug: 'free',
        name: 'Starter Free',
        tagline: 'Try StockLine AI on icons, sketches, and small projects',
        price_monthly: 0,
        price_yearly: 0,
        monthly_conversions: 25,
        max_file_size_mb: 10,
        max_batch_size: 100,
        allowed_formats: 'SVG,EPS,PDF,DXF',
        ultra_hd_enabled: 0,
        api_access: 0,
        priority_queue: 0,
        features_json: JSON.stringify([
          '25 vector conversions / month',
          'Batch up to 100 images at once',
          'Genuine SVG, EPS, PDF & DXF export',
          'Transparent & custom line colors',
          'Standard & High vector quality',
        ]),
        is_popular: 0,
      },
      {
        slug: 'pro',
        name: 'Pro Studio',
        tagline: 'Built for microstock contributors, illustrators & designers',
        price_monthly: 19,
        price_yearly: 15,
        monthly_conversions: 500,
        max_file_size_mb: 25,
        max_batch_size: 100,
        allowed_formats: 'SVG,EPS,PDF,DXF',
        ultra_hd_enabled: 1,
        api_access: 0,
        priority_queue: 1,
        features_json: JSON.stringify([
          '500 vector conversions / month',
          'Batch up to 100 images + ZIP export',
          'Ultra HD Bezier smoothing & detail',
          'AI semantic background removal',
          'Priority background queue',
          'Commercial microstock license',
        ]),
        is_popular: 1,
      },
      {
        slug: 'agency',
        name: 'Agency & API',
        tagline: 'Unlimited team throughput & REST API vectorization pipeline',
        price_monthly: 49,
        price_yearly: 39,
        monthly_conversions: 5000,
        max_file_size_mb: 50,
        max_batch_size: 100,
        allowed_formats: 'SVG,EPS,PDF,DXF',
        ultra_hd_enabled: 1,
        api_access: 1,
        priority_queue: 1,
        features_json: JSON.stringify([
          '5,000 vector conversions / month',
          'Batch up to 100 images at once',
          'Full REST API & webhook access',
          'Ultra HD & technical CAD DXF output',
          'Dedicated priority queue workers',
          'Team project library & analytics',
        ]),
        is_popular: 0,
      },
    ];

    for (const p of plans) {
      await db.execute(
        `INSERT INTO pricing_plans
          (slug, name, tagline, price_monthly, price_yearly, monthly_conversions, max_file_size_mb, max_batch_size, allowed_formats, ultra_hd_enabled, api_access, priority_queue, features_json, is_popular, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
        [
          p.slug, p.name, p.tagline, p.price_monthly, p.price_yearly,
          p.monthly_conversions, p.max_file_size_mb, p.max_batch_size,
          p.allowed_formats, p.ultra_hd_enabled, p.api_access, p.priority_queue,
          p.features_json, p.is_popular,
        ]
      );
    }
  }

  // 2. Seed admin & demo users
  const adminExists = await db.queryOne('SELECT id FROM users WHERE email = ?', ['admin@stockline.ai']);
  if (!adminExists) {
    const adminHash = await bcrypt.hash('Admin@12345', 10);
    await db.execute(
      `INSERT INTO users (name, email, password_hash, role, status, plan_id, api_token)
       VALUES (?, ?, ?, 'admin', 'active', 3, ?)`,
      ['Alex Morgan (Admin)', 'admin@stockline.ai', adminHash, 'sl_live_' + crypto.randomBytes(16).toString('hex')]
    );
  }

  const demoExists = await db.queryOne('SELECT id FROM users WHERE email = ?', ['demo@stockline.ai']);
  if (!demoExists) {
    const demoHash = await bcrypt.hash('Demo@12345', 10);
    await db.execute(
      `INSERT INTO users (name, email, password_hash, role, status, plan_id, api_token)
       VALUES (?, ?, ?, 'user', 'active', 2, ?)`,
      ['Clara Studio', 'demo@stockline.ai', demoHash, 'sl_demo_' + crypto.randomBytes(16).toString('hex')]
    );
  }

  // 3. Seed site settings
  const defaultSettings = [
    ['site_name', 'StockLine AI', 'branding'],
    ['site_tagline', 'Convert Any Image into Clean, Professional Stock Line Vector Artwork.', 'branding'],
    ['primary_accent', '#6366f1', 'branding'],
    ['footer_text', 'Genuine OpenCV + Potrace Stock Line Vector Artwork', 'branding'],
    ['guest_daily_limit', '150', 'limits'],
    ['max_upload_size_mb', '15', 'limits'],
    ['max_batch_files', '100', 'limits'],
    ['temp_file_ttl_hours', '24', 'limits'],
    ['auto_cleanup_enabled', 'true', 'limits'],
    ['maintenance_mode', 'false', 'general'],
    ['allow_registration', 'true', 'general'],
    ['enable_guest_conversions', 'true', 'security'],
    ['require_paid_account', 'true', 'security'],
    ['api_rate_limit_per_min', '240', 'security'],
    ['min_password_length', '6', 'security'],
    ['enable_ads', 'true', 'monetization'],
    ['default_line_style', 'stock_line', 'engine'],
    ['default_vector_mode', 'stock_stroke_only', 'engine'],
    ['default_detail_level', 'high', 'engine'],
    ['default_smoothing', 'medium', 'engine'],
    ['max_concurrent_jobs', '2', 'engine'],
    ['opencv_enabled', 'true', 'engine'],
    ['artboard_enabled', 'true', 'artboard'],
    ['artboard_mode', 'automatic', 'artboard'],
    ['artboard_min_width', '5000', 'artboard'],
    ['artboard_min_height', '300', 'artboard'],
    ['artboard_presets', '11000x6000,5000x5000,5000x3200,9000x3500,11000x3500,10000x4000', 'artboard'],
    ['artboard_padding_px', '300', 'artboard'],
    ['artboard_padding_percent', '5', 'artboard'],
    ['support_email', 'support@stockline.ai', 'general'],
    ['default_currency', 'USD', 'payment'],
    ['tax_rate_percent', '0', 'payment'],
    ['invoice_prefix', 'INV-', 'payment'],
    ['billing_enabled', 'true', 'payment'],
    ['show_pricing_section', 'true', 'payment'],
    ['free_trial_days', '0', 'payment'],
    ['allow_manual_payments', 'true', 'payment'],
  ];

  for (const [key, val, cat] of defaultSettings) {
    const exists = await db.queryOne('SELECT setting_key FROM site_settings WHERE setting_key = ?', [key]);
    if (!exists) {
      await db.execute(
        'INSERT INTO site_settings (setting_key, setting_value, category) VALUES (?, ?, ?)',
        [key, val, cat]
      );
    }
  }

  // Upgrade existing seeded limits cleanly so Batch up to 100 images works out of the box
  await db.execute(
    `UPDATE site_settings SET setting_value = '100' WHERE setting_key = 'max_batch_files' AND CAST(setting_value AS INTEGER) < 100`
  );
  await db.execute(
    `UPDATE site_settings SET setting_value = '150' WHERE setting_key = 'guest_daily_limit' AND CAST(setting_value AS INTEGER) < 150`
  );
  await db.execute(`UPDATE pricing_plans SET max_batch_size = 100 WHERE max_batch_size < 100`);

  // 4. Seed AI API providers
  const providers = [
    ['openai_vision', 'OpenAI Vision / GPT-4o Edge Prompting', 'https://api.openai.com/v1/chat/completions', 'gpt-4o-mini', 0, 1],
    ['gemini_vision', 'Google Gemini Vision Pre-Analysis', 'https://generativelanguage.googleapis.com/v1beta', 'gemini-2.0-flash', 0, 2],
    ['replicate_rembg', 'Replicate AI Background & Sketch Engine', 'https://api.replicate.com/v1/predictions', 'cjwbw/rembg', 0, 3],
    ['local_opencv_potrace', 'Built-in OpenCV + Potrace AI Line Engine', 'local://engine/vector_engine', 'opencv-xdog-potrace-v2', 1, 0],
  ];
  for (const [provider, display, endpoint, model, enabled, prio] of providers) {
    const exists = await db.queryOne('SELECT id FROM ai_api_configs WHERE provider = ?', [provider]);
    if (!exists) {
      await db.execute(
        `INSERT INTO ai_api_configs (provider, display_name, api_endpoint, api_key_encrypted, model_name, is_enabled, priority)
         VALUES (?, ?, ?, '', ?, ?, ?)`,
        [provider, display, endpoint, model, enabled, prio]
      );
    }
  }

  // 5. Seed payment gateways (International + Bangladesh MFS: bKash, Rocket, Nagad)
  const gateways = [
    ['stripe', 'Stripe Checkout & Subscriptions', 'sandbox', '', 'merchant', '', 1],
    ['paypal', 'PayPal Commerce Platform', 'sandbox', '', 'merchant', '', 0],
    ['paddle', 'Paddle SaaS Billing', 'sandbox', '', 'merchant', '', 0],
    ['bkash', 'bKash (Bangladesh MFS)', 'sandbox', '01700000000', 'merchant', 'Send money or make Merchant Payment via bKash app and submit your TrxID.', 1],
    ['rocket', 'Rocket (DBBL Mobile Banking)', 'sandbox', '01800000000', 'merchant', 'Pay via Dutch-Bangla Rocket app/USSD (*322#) and provide your Transaction ID.', 1],
    ['nagad', 'Nagad (Bangladesh MFS)', 'sandbox', '01900000000', 'merchant', 'Send money or pay via Nagad app (*167#) and enter your TrxID to verify.', 1],
  ];
  for (const [key, name, mode, accNum, accType, instr, enabled] of gateways) {
    const exists = await db.queryOne('SELECT id FROM payment_gateways WHERE gateway_key = ?', [key]);
    if (!exists) {
      await db.execute(
        `INSERT INTO payment_gateways (gateway_key, display_name, mode, account_number, account_type, instructions, public_key, secret_key, webhook_secret, is_enabled)
         VALUES (?, ?, ?, ?, ?, ?, '', '', '', ?)`,
        [key, name, mode, accNum, accType, instr, enabled]
      );
    }
  }

  // 6. Seed advertisements
  const adExists = await db.query('SELECT id FROM advertisements LIMIT 1');
  if (adExists.length === 0) {
    await db.execute(
      `INSERT INTO advertisements (title, placement, badge_text, headline, description, cta_text, target_url, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1)`,
      [
        'Pro Studio Upgrade Banner',
        'workspace_sidebar',
        'Pro Studio',
        'Unlock Ultra HD Vector Tracing & Batch ZIP',
        'Convert up to 500 stock illustrations/month with priority OpenCV + Bezier smoothing.',
        'View Pro Plans',
        '#pricing',
      ]
    );
    await db.execute(
      `INSERT INTO advertisements (title, placement, badge_text, headline, description, cta_text, target_url, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1)`,
      [
        'Microstock Contributor Pack',
        'homepage_banner',
        'New Engine v2',
        'EPS & Vector PDF Ready for Adobe Stock & Shutterstock',
        'Every exported file contains genuine editable Bezier curves with zero embedded raster images.',
        'Open Workspace',
        '#workspace',
      ]
    );
  }

  // 7. Seed sample payment transactions
  const payExists = await db.query('SELECT id FROM payment_transactions LIMIT 1');
  if (payExists.length === 0) {
    const demoUser = await db.queryOne('SELECT id, email, plan_id FROM users WHERE email = ?', ['demo@stockline.ai']);
    const proPlan = await db.queryOne('SELECT id, name, price_monthly FROM pricing_plans WHERE slug = ?', ['pro']);
    if (demoUser && proPlan) {
      await db.execute(
        `INSERT INTO payment_transactions
          (invoice_number, user_id, user_email, plan_id, plan_name, gateway_key, amount, currency, billing_cycle, status, transaction_ref, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          'INV-2026-0001',
          demoUser.id,
          demoUser.email,
          proPlan.id,
          proPlan.name,
          'stripe',
          proPlan.price_monthly,
          'USD',
          'monthly',
          'paid',
          'ch_seed_demo_001',
          'Initial Pro Studio subscription',
        ]
      );
    }
  }
}

module.exports = { seedDatabase };
