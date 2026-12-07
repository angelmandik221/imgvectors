const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const mysql = require('mysql2/promise');
const config = require('../config/env');

let sqliteDb = null;
let mysqlPool = null;
let activeClient = config.db.client;

const SQLITE_SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS pricing_plans (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  tagline TEXT DEFAULT '',
  price_monthly REAL NOT NULL DEFAULT 0,
  price_yearly REAL NOT NULL DEFAULT 0,
  monthly_conversions INTEGER NOT NULL DEFAULT 25,
  max_file_size_mb INTEGER NOT NULL DEFAULT 10,
  max_batch_size INTEGER NOT NULL DEFAULT 3,
  allowed_formats TEXT NOT NULL DEFAULT 'SVG,EPS,PDF,DXF',
  ultra_hd_enabled INTEGER NOT NULL DEFAULT 0,
  api_access INTEGER NOT NULL DEFAULT 0,
  priority_queue INTEGER NOT NULL DEFAULT 0,
  features_json TEXT NOT NULL,
  is_popular INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  currency_prices TEXT DEFAULT '{}',
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user',
  status TEXT NOT NULL DEFAULT 'active',
  plan_id INTEGER NOT NULL DEFAULT 1,
  credits_used_month INTEGER NOT NULL DEFAULT 0,
  total_conversions INTEGER NOT NULL DEFAULT 0,
  total_downloads INTEGER NOT NULL DEFAULT 0,
  api_token TEXT DEFAULT NULL,
  last_login_at TEXT DEFAULT NULL,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY (plan_id) REFERENCES pricing_plans(id)
);

CREATE TABLE IF NOT EXISTS uploads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  uuid TEXT NOT NULL UNIQUE,
  user_id INTEGER NULL,
  session_key TEXT NULL,
  original_name TEXT NOT NULL,
  stored_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  file_size INTEGER NOT NULL,
  width INTEGER NOT NULL DEFAULT 0,
  height INTEGER NOT NULL DEFAULT 0,
  is_demo INTEGER NOT NULL DEFAULT 0,
  expires_at TEXT NULL,
  created_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS conversions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  uuid TEXT NOT NULL UNIQUE,
  batch_id TEXT NULL,
  user_id INTEGER NULL,
  session_key TEXT NULL,
  upload_id INTEGER NOT NULL,
  project_title TEXT DEFAULT '',
  style TEXT NOT NULL DEFAULT 'stock_line',
  line_thickness TEXT NOT NULL DEFAULT 'medium',
  detail_level TEXT NOT NULL DEFAULT 'high',
  background TEXT NOT NULL DEFAULT 'transparent',
  line_color TEXT NOT NULL DEFAULT '#000000',
  vector_quality TEXT NOT NULL DEFAULT 'high',
  auto_upscale INTEGER NOT NULL DEFAULT 1,
  smoothing TEXT NOT NULL DEFAULT 'medium',
  bg_removal INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'queued',
  progress INTEGER NOT NULL DEFAULT 0,
  error_message TEXT NULL,
  svg_path TEXT NULL,
  path_count INTEGER NOT NULL DEFAULT 0,
  node_count INTEGER NOT NULL DEFAULT 0,
  processing_ms INTEGER NOT NULL DEFAULT 0,
  is_saved INTEGER NOT NULL DEFAULT 0,
  download_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now')),
  completed_at TEXT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (upload_id) REFERENCES uploads(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS downloads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversion_id INTEGER NULL,
  batch_id TEXT NULL,
  user_id INTEGER NULL,
  format TEXT NOT NULL,
  ip_address TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS site_settings (
  setting_key TEXT PRIMARY KEY,
  setting_value TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'general',
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS ai_api_configs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  provider TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  api_endpoint TEXT DEFAULT '',
  api_key_encrypted TEXT DEFAULT '',
  model_name TEXT DEFAULT '',
  is_enabled INTEGER NOT NULL DEFAULT 0,
  priority INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS payment_gateways (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  gateway_key TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  mode TEXT NOT NULL DEFAULT 'sandbox',
  account_number TEXT DEFAULT '',
  account_type TEXT DEFAULT 'merchant',
  instructions TEXT DEFAULT '',
  public_key TEXT DEFAULT '',
  secret_key TEXT DEFAULT '',
  webhook_secret TEXT DEFAULT '',
  is_enabled INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS advertisements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  placement TEXT NOT NULL DEFAULT 'homepage_banner',
  badge_text TEXT DEFAULT 'Sponsored',
  headline TEXT NOT NULL,
  description TEXT DEFAULT '',
  cta_text TEXT DEFAULT 'Learn More',
  target_url TEXT NOT NULL,
  impressions INTEGER NOT NULL DEFAULT 0,
  clicks INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS payment_transactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  invoice_number TEXT NOT NULL UNIQUE,
  user_id INTEGER NULL,
  user_email TEXT DEFAULT '',
  plan_id INTEGER NULL,
  plan_name TEXT DEFAULT '',
  gateway_key TEXT NOT NULL DEFAULT 'manual',
  amount REAL NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'USD',
  billing_cycle TEXT NOT NULL DEFAULT 'monthly',
  status TEXT NOT NULL DEFAULT 'paid',
  transaction_ref TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (plan_id) REFERENCES pricing_plans(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS support_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ticket_code TEXT NOT NULL,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  topic TEXT DEFAULT 'general',
  subject TEXT DEFAULT '',
  message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  admin_note TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now'))
);
`;

async function initDatabase() {
  if (activeClient === 'mysql') {
    try {
      mysqlPool = mysql.createPool({
        host: config.db.mysql.host,
        port: config.db.mysql.port,
        user: config.db.mysql.user,
        password: config.db.mysql.password,
        database: config.db.mysql.database,
        waitForConnections: true,
        connectionLimit: 10,
      });
      await mysqlPool.query('SELECT 1');
      console.log(`[DB] Connected to MySQL (${config.db.mysql.host}/${config.db.mysql.database})`);
      return;
    } catch (err) {
      console.warn(`[DB] MySQL unavailable (${err.message}). Falling back to embedded SQLite.`);
      activeClient = 'sqlite';
    }
  }

  fs.mkdirSync(path.dirname(config.db.sqlitePath), { recursive: true });
  sqliteDb = new DatabaseSync(config.db.sqlitePath);
  sqliteDb.exec(SQLITE_SCHEMA);

  // Idempotent column migrations for existing local SQLite databases
  const cols = sqliteDb.prepare('PRAGMA table_info(conversions)').all().map((c) => c.name);
  if (!cols.includes('vector_mode')) {
    sqliteDb.exec("ALTER TABLE conversions ADD COLUMN vector_mode TEXT NOT NULL DEFAULT 'stock_line_only'");
  }
  if (!cols.includes('color_count')) {
    sqliteDb.exec('ALTER TABLE conversions ADD COLUMN color_count INTEGER NOT NULL DEFAULT 8');
  }
  if (!cols.includes('corner_style')) {
    sqliteDb.exec("ALTER TABLE conversions ADD COLUMN corner_style TEXT NOT NULL DEFAULT 'balanced'");
  }
  if (!cols.includes('no_fill')) {
    sqliteDb.exec('ALTER TABLE conversions ADD COLUMN no_fill INTEGER NOT NULL DEFAULT 0');
  }
  if (!cols.includes('auto_upscale')) {
    sqliteDb.exec('ALTER TABLE conversions ADD COLUMN auto_upscale INTEGER NOT NULL DEFAULT 1');
  }
  if (!cols.includes('artboard_mode')) {
    sqliteDb.exec("ALTER TABLE conversions ADD COLUMN artboard_mode TEXT NOT NULL DEFAULT 'automatic'");
  }

  const supCols = sqliteDb.prepare('PRAGMA table_info(support_requests)').all().map((c) => c.name);
  if (supCols.length > 0 && !supCols.includes('status')) {
    sqliteDb.exec("ALTER TABLE support_requests ADD COLUMN status TEXT NOT NULL DEFAULT 'open'");
  }
  if (supCols.length > 0 && !supCols.includes('admin_note')) {
    sqliteDb.exec("ALTER TABLE support_requests ADD COLUMN admin_note TEXT DEFAULT ''");
  }

  const pgCols = sqliteDb.prepare('PRAGMA table_info(payment_gateways)').all().map((c) => c.name);
  if (pgCols.length > 0 && !pgCols.includes('account_number')) {
    sqliteDb.exec("ALTER TABLE payment_gateways ADD COLUMN account_number TEXT DEFAULT ''");
  }
  if (pgCols.length > 0 && !pgCols.includes('account_type')) {
    sqliteDb.exec("ALTER TABLE payment_gateways ADD COLUMN account_type TEXT DEFAULT 'merchant'");
  }
  if (pgCols.length > 0 && !pgCols.includes('instructions')) {
    sqliteDb.exec("ALTER TABLE payment_gateways ADD COLUMN instructions TEXT DEFAULT ''");
  }

  // Multi-currency pricing support
  const ppCols = sqliteDb.prepare('PRAGMA table_info(pricing_plans)').all().map((c) => c.name);
  if (ppCols.length > 0 && !ppCols.includes('currency_prices')) {
    sqliteDb.exec("ALTER TABLE pricing_plans ADD COLUMN currency_prices TEXT DEFAULT '{}'");
  }

  console.log(`[DB] Connected to SQLite (${config.db.sqlitePath})`);
}

function normalizeSqlForSqlite(sql) {
  return sql
    .replace(/NOW\(\)/gi, "datetime('now')")
    .replace(/ON DUPLICATE KEY UPDATE[\s\S]*$/i, '');
}

async function query(sql, params = []) {
  if (activeClient === 'mysql') {
    const [rows] = await mysqlPool.execute(sql, params);
    return rows;
  }
  const stmt = sqliteDb.prepare(normalizeSqlForSqlite(sql));
  return stmt.all(...params);
}

async function queryOne(sql, params = []) {
  const rows = await query(sql, params);
  return rows[0] || null;
}

async function execute(sql, params = []) {
  if (activeClient === 'mysql') {
    const [result] = await mysqlPool.execute(sql, params);
    return {
      insertId: result.insertId || 0,
      affectedRows: result.affectedRows || 0,
    };
  }
  const stmt = sqliteDb.prepare(normalizeSqlForSqlite(sql));
  const res = stmt.run(...params);
  return {
    insertId: Number(res.lastInsertRowid || 0),
    affectedRows: Number(res.changes || 0),
  };
}

function getClientType() {
  return activeClient;
}

module.exports = {
  initDatabase,
  query,
  queryOne,
  execute,
  getClientType,
};
