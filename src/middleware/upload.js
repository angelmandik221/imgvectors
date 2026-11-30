const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const sharp = require('sharp');
const config = require('../config/env');

const ALLOWED_MIMES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
const ALLOWED_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp']);

fs.mkdirSync(config.uploadsDir, { recursive: true });

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, config.uploadsDir);
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const safeExt = ALLOWED_EXTS.has(ext) ? ext : '.png';
    cb(null, `${crypto.randomUUID()}${safeExt}`);
  },
});

const upload = multer({
  storage,
  limits: {
    fileSize: config.maxUploadSizeMb * 1024 * 1024,
    files: config.maxBatchFiles,
  },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const mime = (file.mimetype || '').toLowerCase();
    if (!ALLOWED_EXTS.has(ext) || !ALLOWED_MIMES.has(mime)) {
      return cb(new Error('Unsupported file format. Allowed formats: JPG, JPEG, PNG, WEBP.'));
    }
    cb(null, true);
  },
});

/**
 * Verify magic bytes + decode image dimensions via sharp to prevent spoofed uploads.
 */
async function validateUploadedImage(filePath) {
  const fd = fs.openSync(filePath, 'r');
  const header = Buffer.alloc(16);
  fs.readSync(fd, header, 0, 16, 0);
  fs.closeSync(fd);

  const isJpeg = header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff;
  const isPng =
    header[0] === 0x89 &&
    header[1] === 0x50 &&
    header[2] === 0x4e &&
    header[3] === 0x47;
  const isWebp =
    header.slice(0, 4).toString('ascii') === 'RIFF' &&
    header.slice(8, 12).toString('ascii') === 'WEBP';

  if (!isJpeg && !isPng && !isWebp) {
    throw new Error('File signature validation failed. File is not a valid JPG, PNG, or WEBP image.');
  }

  const meta = await sharp(filePath).metadata();
  if (!meta.width || !meta.height) {
    throw new Error('Could not read image dimensions.');
  }

  return {
    width: meta.width,
    height: meta.height,
    format: meta.format,
  };
}

module.exports = {
  upload,
  validateUploadedImage,
};
