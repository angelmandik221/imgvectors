# StockLine AI

**Convert Any Image into Clean, Professional Stock Line Vector Artwork.**

StockLine AI is a full-stack AI-powered raster-to-vector web application that transforms JPG, JPEG, PNG, and WEBP images into genuine, editable cubic-Bezier line vector artwork (SVG, EPS, Vector PDF, and AutoCAD DXF).

---

## Key Architecture

- **Frontend**: Responsive SaaS UI built with HTML5, CSS3, Tailwind CSS, and modular Vanilla JavaScript (`public/`), featuring Dark/Light mode, interactive Before/After comparison slider, Side-by-Side split view, Zoom/Fit/Fullscreen, Transparency Checkerboard, and Bezier Anchor Nodes inspector.
- **Backend**: Node.js + Express (`server.js`, `src/`) with JWT authentication, magic-byte file upload validation, concurrent background job queue, scheduled temporary-file cleanup, and full REST API.
- **Vector Conversion Engine**: Python OpenCV (`engine/preprocess_opencv.py`) for GrabCut background removal, bilateral denoising, XDoG / Canny / Scharr line extraction, and morphological thickness/speckle control + Potrace (`engine/vector_engine.js`) for cubic Bezier curve tracing + pure vector path exporters (`engine/path_exporters.js`) for EPSF-3.0, PDF 1.4, and AutoCAD DXF.
- **Database**: Full MySQL 8+ schema (`database/schema.sql`) via `mysql2/promise`, with automatic zero-config embedded SQLite (`node:sqlite`) fallback for local development.

---

## Local Installation

### Prerequisites
- Node.js 22+ (tested on v26)
- Python 3.10+ with `opencv-python-headless`, `numpy`, `pillow`
- Optional: MySQL 8.0+ (defaults to embedded SQLite if `DB_CLIENT=sqlite`)

### Steps
```bash
# 1. Install Node.js dependencies
npm install

# 2. Install Python OpenCV vector preprocessing dependencies
python -m pip install opencv-python-headless numpy pillow

# 3. Generate built-in demo raster images (if not already present)
python scripts/generate_demos.py

# 4. Configure environment
cp .env.example .env

# 5. Start the server
npm start
```
Open **http://localhost:3000** in your browser.

### Default Demo Accounts (Seeded Automatically)
- **Admin**: `admin@stockline.ai` / `Admin@12345`
- **Demo User**: `demo@stockline.ai` / `Demo@12345`

---

## Switching to MySQL

1. Import the schema into MySQL:
```bash
mysql -u root -p < database/schema.sql
```
2. Update `.env`:
```env
DB_CLIENT=mysql
MYSQL_HOST=127.0.0.1
MYSQL_PORT=3306
MYSQL_USER=stockline_user
MYSQL_PASSWORD=strong_password_here
MYSQL_DATABASE=stockline_ai
```
3. Restart the server (`npm start`). Seeding runs idempotently on startup.

---

## Production Deployment Guide

1. **Environment Hardening**:
   - Set `NODE_ENV=production` and a strong random 64-char `JWT_SECRET` in `.env`.
   - Use MySQL 8+ with dedicated credentials.
2. **Process Manager (PM2)**:
   ```bash
   npm install -g pm2
   pm2 start server.js --name stockline-ai -i 1
   pm2 save && pm2 startup
   ```
   *(Keep `-i 1` or use Redis/BullMQ if scaling across multiple instances so the in-memory queue and SQLite/local storage stay consistent, or mount shared storage `storage/` across workers.)*
3. **Nginx Reverse Proxy & SSL**:
   ```nginx
   server {
       listen 80;
       server_name stockline.example.com;
       client_max_body_size 25M;

       location / {
           proxy_pass http://127.0.0.1:3000;
           proxy_http_version 1.1;
           proxy_set_header Upgrade $http_upgrade;
           proxy_set_header Connection 'upgrade';
           proxy_set_header Host $host;
           proxy_set_header X-Real-IP $remote_addr;
       }
   }
   ```
   Enable HTTPS via Certbot: `sudo certbot --nginx -d stockline.example.com`.
4. **AI API Configuration**:
   - Sign in as Admin -> **Admin Panel -> AI API Configuration** to optionally connect OpenAI Vision, Google Gemini Vision, or Replicate keys alongside the built-in OpenCV + Potrace engine.

---

## Verification & Tests

Run the automated end-to-end integration test suite:
```bash
npm test
```
