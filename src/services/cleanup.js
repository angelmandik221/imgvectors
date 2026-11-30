const fs = require('fs');
const path = require('path');
const config = require('../config/env');
const db = require('../db');

async function cleanupExpiredFiles() {
  try {
    const setting = await db.queryOne(
      'SELECT setting_value FROM site_settings WHERE setting_key = ?',
      ['temp_file_ttl_hours']
    );
    const ttlHours = parseInt(setting?.setting_value || config.tempFileTtlHours, 10) || 24;
    const cutoffMs = Date.now() - ttlHours * 3600 * 1000;
    const cutoffSql = new Date(cutoffMs).toISOString().slice(0, 19).replace('T', ' ');

    if (fs.existsSync(config.tempDir)) {
      for (const file of fs.readdirSync(config.tempDir)) {
        const full = path.join(config.tempDir, file);
        const stat = fs.statSync(full);
        if (stat.mtimeMs < cutoffMs) {
          fs.unlink(full, () => {});
        }
      }
    }

    const expired = await db.query(
      `SELECT u.id, u.stored_name
       FROM uploads u
       WHERE u.is_demo = 0
         AND u.created_at < ?
         AND NOT EXISTS (
           SELECT 1 FROM conversions c WHERE c.upload_id = u.id AND c.is_saved = 1
         )`,
      [cutoffSql]
    ).catch(() => []);

    for (const u of expired) {
      const upFile = path.join(config.uploadsDir, u.stored_name);
      if (fs.existsSync(upFile)) fs.unlink(upFile, () => {});
      const convs = await db.query('SELECT svg_path FROM conversions WHERE upload_id = ?', [u.id]);
      for (const c of convs) {
        if (c.svg_path) {
          const outFile = path.join(config.outputsDir, c.svg_path);
          if (fs.existsSync(outFile)) fs.unlink(outFile, () => {});
        }
      }
      await db.execute('DELETE FROM uploads WHERE id = ?', [u.id]);
    }
  } catch (err) {
    console.warn('[Cleanup] Scheduled cleanup warning:', err.message);
  }
}

function startCleanupScheduler() {
  const interval = setInterval(cleanupExpiredFiles, 60 * 60 * 1000);
  if (interval.unref) interval.unref();
}

module.exports = { cleanupExpiredFiles, startCleanupScheduler };
