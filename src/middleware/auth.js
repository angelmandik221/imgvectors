const jwt = require('jsonwebtoken');
const config = require('../config/env');
const db = require('../db');

function signToken(user) {
  return jwt.sign(
    { id: user.id, email: user.email, role: user.role },
    config.jwtSecret,
    { expiresIn: config.jwtExpiresIn }
  );
}

async function resolveUserFromRequest(req) {
  const authHeader = req.headers.authorization || '';
  let token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
  if (!token && req.query && req.query.token) {
    token = String(req.query.token);
  }
  if (!token) return null;

  // Support API token (sl_live_... / sl_demo_...) or JWT
  if (token.startsWith('sl_')) {
    const apiUser = await db.queryOne(
      'SELECT u.*, p.name AS plan_name, p.slug AS plan_slug, p.monthly_conversions, p.max_file_size_mb, p.max_batch_size, p.ultra_hd_enabled, p.api_access FROM users u JOIN pricing_plans p ON u.plan_id = p.id WHERE u.api_token = ? AND u.status = ?',
      [token, 'active']
    );
    return apiUser || null;
  }

  try {
    const decoded = jwt.verify(token, config.jwtSecret);
    const user = await db.queryOne(
      'SELECT u.*, p.name AS plan_name, p.slug AS plan_slug, p.monthly_conversions, p.max_file_size_mb, p.max_batch_size, p.ultra_hd_enabled, p.api_access FROM users u JOIN pricing_plans p ON u.plan_id = p.id WHERE u.id = ?',
      [decoded.id]
    );
    if (!user || user.status !== 'active') return null;
    return user;
  } catch {
    return null;
  }
}

async function optionalAuth(req, res, next) {
  req.user = await resolveUserFromRequest(req);
  req.sessionKey = String(req.headers['x-session-key'] || req.query.sessionKey || '').slice(0, 120) || null;
  next();
}

async function requireAuth(req, res, next) {
  const user = await resolveUserFromRequest(req);
  if (!user) {
    return res.status(401).json({ error: 'Authentication required. Please sign in.' });
  }
  req.user = user;
  req.sessionKey = String(req.headers['x-session-key'] || '').slice(0, 120) || null;
  next();
}

function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Administrator privileges required.' });
  }
  next();
}

module.exports = {
  signToken,
  optionalAuth,
  requireAuth,
  requireAdmin,
};
