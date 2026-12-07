const path = require('path');
const fs = require('fs');
const config = require('../config/env');
const db = require('../db');
const { convertRasterToVector } = require('../../engine/vector_engine');

class VectorJobQueue {
  constructor(concurrency = 2) {
    this.concurrency = concurrency;
    this.queue = [];
    this.activeCount = 0;
  }

  enqueue(conversionId) {
    if (!this.queue.includes(conversionId)) {
      this.queue.push(conversionId);
    }
    this.drain();
  }

  drain() {
    while (this.activeCount < this.concurrency && this.queue.length > 0) {
      const nextId = this.queue.shift();
      this.activeCount++;
      this.processJob(nextId)
        .catch((err) => console.error(`[Queue] Job ${nextId} error:`, err))
        .finally(() => {
          this.activeCount--;
          this.drain();
        });
    }
  }

  async processJob(conversionId) {
    const row = await db.queryOne(
      `SELECT c.*, u.stored_name, u.is_demo
       FROM conversions c
       JOIN uploads u ON c.upload_id = u.id
       WHERE c.id = ?`,
      [conversionId]
    );
    if (!row) return;

    await db.execute(
      `UPDATE conversions SET status = 'processing', progress = 10, error_message = NULL WHERE id = ?`,
      [conversionId]
    );

    const inputPath = row.is_demo
      ? path.join(config.demosDir, row.stored_name)
      : path.join(config.uploadsDir, row.stored_name);

    const outputSvgName = `${row.uuid}.svg`;
    const outputSvgPath = path.join(config.outputsDir, outputSvgName);

    if (!fs.existsSync(inputPath)) {
      await db.execute(
        `UPDATE conversions SET status = 'failed', progress = 0, error_message = ? WHERE id = ?`,
        ['Source image file could not be found.', conversionId]
      );
      return;
    }

    let lastReported = 10;
    const onProgress = async (pct) => {
      if (pct - lastReported >= 15 && pct < 100) {
        lastReported = pct;
        await db.execute('UPDATE conversions SET progress = ? WHERE id = ?', [pct, conversionId]);
      }
    };

    try {
      const artboardRows = await db.query(
        `SELECT setting_key, setting_value FROM site_settings WHERE setting_key LIKE 'artboard_%'`
      );
      const abMap = {};
      for (const r of artboardRows) abMap[r.setting_key] = r.setting_value;

      const result = await convertRasterToVector({
        inputPath,
        outputSvgPath,
        options: {
          vector_mode: row.vector_mode || 'stock_line_only',
          no_fill: Boolean(row.no_fill),
          color_count: row.color_count || 8,
          style: row.style,
          line_thickness: row.line_thickness,
          detail_level: row.detail_level,
          background: row.background,
          line_color: row.line_color,
          vector_quality: row.vector_quality,
          auto_upscale: row.auto_upscale !== undefined ? Boolean(row.auto_upscale) : true,
          smoothing: row.smoothing,
          corner_style: row.corner_style || 'balanced',
          bg_removal: Boolean(row.bg_removal),
          artboard: {
            enabled: abMap.artboard_enabled === 'true',
            mode: (row.artboard_mode && row.artboard_mode !== 'automatic')
              ? row.artboard_mode
              : (abMap.artboard_mode || 'automatic'),
            minWidth: abMap.artboard_min_width || '5000',
            minHeight: abMap.artboard_min_height || '300',
            presets: abMap.artboard_presets || '11000x6000,5000x5000,5000x3200,9000x3500,11000x3500,10000x4000',
            paddingPx: abMap.artboard_padding_px || '300',
          },
        },
        onProgress,
      });

      await db.execute(
        `UPDATE conversions
         SET status = 'completed',
             progress = 100,
             svg_path = ?,
             path_count = ?,
             node_count = ?,
             processing_ms = ?,
             completed_at = NOW()
         WHERE id = ?`,
        [outputSvgName, result.pathCount, result.nodeCount, result.processingMs, conversionId]
      );

      if (row.user_id) {
        await db.execute(
          `UPDATE users
           SET total_conversions = total_conversions + 1,
               credits_used_month = credits_used_month + 1
           WHERE id = ?`,
          [row.user_id]
        );
      }
    } catch (err) {
      await db.execute(
        `UPDATE conversions SET status = 'failed', progress = 0, error_message = ? WHERE id = ?`,
        [err.message || 'Vectorization failed', conversionId]
      );
    }
  }
}

const vectorQueue = new VectorJobQueue(config.vectorConcurrency);

module.exports = { vectorQueue };
