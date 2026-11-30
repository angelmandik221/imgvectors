const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../../.env') });

const ROOT_DIR = path.resolve(__dirname, '../..');

module.exports = {
  port: parseInt(process.env.PORT || '3000', 10),
  nodeEnv: process.env.NODE_ENV || 'development',
  appUrl: process.env.APP_URL || 'http://localhost:3000',
  rootDir: ROOT_DIR,
  dataDir: path.join(ROOT_DIR, 'data'),
  uploadsDir: path.join(ROOT_DIR, 'storage', 'uploads'),
  outputsDir: path.join(ROOT_DIR, 'storage', 'outputs'),
  tempDir: path.join(ROOT_DIR, 'storage', 'temp'),
  demosDir: path.join(ROOT_DIR, 'public', 'assets', 'demos'),
  db: {
    client: (process.env.DB_CLIENT || 'sqlite').toLowerCase(),
    sqlitePath: path.resolve(ROOT_DIR, process.env.SQLITE_PATH || './data/stockline.db'),
    mysql: {
      host: process.env.MYSQL_HOST || '127.0.0.1',
      port: parseInt(process.env.MYSQL_PORT || '3306', 10),
      user: process.env.MYSQL_USER || 'root',
      password: process.env.MYSQL_PASSWORD || '',
      database: process.env.MYSQL_DATABASE || 'stockline_ai',
    },
  },
  jwtSecret: process.env.JWT_SECRET || 'stockline-ai-dev-secret-key-2026',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  maxUploadSizeMb: parseInt(process.env.MAX_UPLOAD_SIZE_MB || '15', 10),
  maxBatchFiles: parseInt(process.env.MAX_BATCH_FILES || '100', 10),
  tempFileTtlHours: parseInt(process.env.TEMP_FILE_TTL_HOURS || '24', 10),
  pythonBin: process.env.PYTHON_BIN || 'python',
  vectorConcurrency: parseInt(process.env.VECTOR_CONCURRENCY || '2', 10),
};
