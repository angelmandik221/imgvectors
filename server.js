const express = require('express');
const fs = require('fs');
const path = require('path');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const config = require('./src/config/env');
const { initDatabase } = require('./src/db');
const { seedDatabase } = require('./src/db/seed');
const { startCleanupScheduler } = require('./src/services/cleanup');

const authRoutes = require('./src/routes/auth');
const publicRoutes = require('./src/routes/public');
const convertRoutes = require('./src/routes/convert');
const exportRoutes = require('./src/routes/export');
const dashboardRoutes = require('./src/routes/dashboard');
const adminRoutes = require('./src/routes/admin');

async function startServer() {
  // Ensure required directories exist
  [config.dataDir, config.uploadsDir, config.outputsDir, config.tempDir, config.demosDir].forEach((dir) => {
    fs.mkdirSync(dir, { recursive: true });
  });

  const app = express();

  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
    })
  );
  app.use(cors());
  app.use(express.json({ limit: '4mb' }));
  app.use(express.urlencoded({ extended: true }));

  const apiLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 240,
    standardHeaders: true,
    legacyHeaders: false,
  });
  app.use('/api', apiLimiter);

  // Static public assets
  app.use(express.static(path.join(__dirname, 'public')));

  // API Routes
  app.use('/api/auth', authRoutes);
  app.use('/api/public', publicRoutes);
  app.use('/api/convert', convertRoutes);
  app.use('/api/export', exportRoutes);
  app.use('/api/dashboard', dashboardRoutes);
  app.use('/api/admin', adminRoutes);

  app.get('/api/health', (req, res) => {
    res.json({ ok: true, service: 'StockLine AI', version: '1.0.0' });
  });

  // Fallback to index.html for SPA routes
  app.get('*', (req, res) => {
    if (req.path.startsWith('/api/')) {
      return res.status(404).json({ error: 'API endpoint not found.' });
    }
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
  });

  app.use((err, req, res, next) => {
    console.error('[Server Error]', err);
    res.status(err.status || 500).json({ error: err.message || 'Internal server error' });
  });

  await new Promise((resolve) => {
    app.listen(config.port, () => {
      console.log(`StockLine AI running at http://localhost:${config.port}`);
      resolve();
    });
  });

  await initDatabase();
  await seedDatabase();
  startCleanupScheduler();
}

// Auto-start when run directly OR when required by Hostinger/Passenger, unless skipped by test runner
if (process.env.STOCKLINE_SKIP_AUTOSTART !== '1') {
  startServer().catch((err) => {
    console.error('Fatal startup error:', err);
    process.exit(1);
  });
}

module.exports = { startServer };
