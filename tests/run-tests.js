const assert = require('assert');
const fs = require('fs');
const path = require('path');
const http = require('http');
const sharp = require('sharp');

// Run tests on an isolated port & test SQLite database
process.env.PORT = '3199';
process.env.DB_CLIENT = 'sqlite';
process.env.SQLITE_PATH = './data/test-stockline.db';
process.env.STOCKLINE_SKIP_AUTOSTART = '1';

const { startServer } = require('../server');

const BASE = 'http://127.0.0.1:3199';

async function api(pathname, opts = {}) {
  const res = await fetch(`${BASE}${pathname}`, opts);
  const ct = res.headers.get('content-type') || '';
  const body = ct.includes('application/json') ? await res.json() : Buffer.from(await res.arrayBuffer());
  return { status: res.status, headers: res.headers, body };
}

async function runTests() {
  const testDb = path.resolve(__dirname, '../data/test-stockline.db');
  if (fs.existsSync(testDb)) fs.unlinkSync(testDb);

  await startServer();

  // 1. Health & Bootstrap
  const health = await api('/api/health');
  assert.strictEqual(health.status, 200);
  assert.strictEqual(health.body.ok, true);

  const boot = await api('/api/public/bootstrap');
  assert.strictEqual(boot.status, 200);
  assert(boot.body.plans.length >= 3, 'Expected >= 3 pricing plans');
  assert(boot.body.demos.length >= 5, 'Expected >= 5 demo presets');

  const supBad = await api('/api/public/support', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: '', email: '', message: '' }),
  });
  assert.strictEqual(supBad.status, 400);

  const supOk = await api('/api/public/support', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Test Studio',
      email: 'support-test@stockline.ai',
      topic: 'tracing',
      subject: 'Header Support Test',
      message: 'Checking support submission endpoint.',
    }),
  });
  assert.strictEqual(supOk.status, 201);
  assert(supOk.body.ok && supOk.body.ticketCode.startsWith('SUP-'), 'Expected SUP- ticketCode');
  console.log('✓ Health, Public Bootstrap & Support Submission');

  // 1b. First Payment & Create Account Gate (require_paid_account = 'true' by default)
  const blockedGuest = await api('/api/convert/demo', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Session-Key': 'blocked-guest' },
    body: JSON.stringify({ demoId: 'camera' }),
  });
  assert.strictEqual(blockedGuest.status, 403, 'Guest should be blocked when require_paid_account is true');
  assert.strictEqual(blockedGuest.body.code, 'ACCOUNT_AND_PAYMENT_REQUIRED');

  const newBuyerChk = await api('/api/public/checkout', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      planId: 2,
      fullName: 'First Pay Buyer',
      phone: '01799887766',
      email: 'firstpay@stockline.ai',
      password: 'Buyer@12345',
      gatewayKey: 'bkash',
      transactionRef: 'TRX-FIRST-999',
      termsAccepted: true,
    }),
  });
  assert.strictEqual(newBuyerChk.status, 201, 'Checkout with password should create account + pending payment');
  assert.strictEqual(newBuyerChk.body.accountCreated, true);
  assert.strictEqual(newBuyerChk.body.status, 'pending');
  assert(newBuyerChk.body.token, 'Checkout should return JWT token for new account');

  const buyerHeaders = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${newBuyerChk.body.token}`,
  };
  const blockedPending = await api('/api/convert/demo', {
    method: 'POST',
    headers: buyerHeaders,
    body: JSON.stringify({ demoId: 'camera' }),
  });
  assert.strictEqual(blockedPending.status, 403, 'Pending payment user should be blocked until Admin approves');
  assert.strictEqual(blockedPending.body.code, 'PAYMENT_PENDING_APPROVAL');

  const preAdminLogin = await api('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'admin@stockline.ai', password: 'Admin@12345', portal: 'admin' }),
  });
  assert.strictEqual(preAdminLogin.status, 200);
  const preAdminHeaders = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${preAdminLogin.body.token}`,
  };

  const paySearch = await api(`/api/admin/payments?search=${encodeURIComponent(newBuyerChk.body.invoiceNumber)}`, {
    headers: preAdminHeaders,
  });
  assert.strictEqual(paySearch.status, 200);
  assert(paySearch.body.transactions.length === 1, 'Pending payment should appear in admin ledger');
  const buyerTxId = paySearch.body.transactions[0].id;

  const approveBuyer = await api(`/api/admin/payments/${buyerTxId}/approve`, {
    method: 'POST',
    headers: preAdminHeaders,
    body: JSON.stringify({}),
  });
  assert.strictEqual(approveBuyer.status, 200);

  const allowedAfterApprove = await api('/api/convert/demo', {
    method: 'POST',
    headers: buyerHeaders,
    body: JSON.stringify({ demoId: 'camera' }),
  });
  assert.strictEqual(allowedAfterApprove.status, 201, 'Approved user should be able to use the site');

  // Starter Free user creates an account and converts immediately using Starter Free credits
  const freeReg = await api('/api/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Starter Free User', email: 'starterfree@stockline.ai', password: 'FreeUser@123' }),
  });
  assert.strictEqual(freeReg.status, 201, 'Starter Free registration should succeed');
  const freeAllowed = await api('/api/convert/demo', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${freeReg.body.token}` },
    body: JSON.stringify({ demoId: 'camera' }),
  });
  assert.strictEqual(freeAllowed.status, 201, 'Starter Free user should convert using free credits after creating account');
  console.log('✓ First Payment + Create Account → Pending → Admin Approved & Starter Free Credits Flow');

  // Temporarily disable require_paid_account so guest engine/batch regression tests can run
  await api('/api/admin/settings', {
    method: 'PUT',
    headers: preAdminHeaders,
    body: JSON.stringify({ settings: { require_paid_account: 'false' } }),
  });

  // 2. Demo conversion + SVG/EPS/PDF/DXF genuine vector output
  const sessionHeaders = { 'Content-Type': 'application/json', 'X-Session-Key': 'test-sess-1' };
  const demoRes = await api('/api/convert/demo', {
    method: 'POST',
    headers: sessionHeaders,
    body: JSON.stringify({ demoId: 'camera' }),
  });
  assert.strictEqual(demoRes.status, 201);
  const demoUploadUuid = demoRes.body.upload.uuid;

  const startRes = await api('/api/convert/start', {
    method: 'POST',
    headers: sessionHeaders,
    body: JSON.stringify({
      uploadUuids: [demoUploadUuid],
      vector_mode: 'stock_line_only',
      no_fill: false,
      style: 'technical_line',
      line_thickness: 'medium',
      detail_level: 'high',
      background: 'transparent',
      line_color: '#000000',
      vector_quality: 'standard',
      smoothing: 'ultra',
      corner_style: 'smooth',
      bg_removal: true,
    }),
  });
  assert.strictEqual(startRes.status, 202);
  const convUuid = startRes.body.jobs[0].uuid;

  let statusData;
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 300));
    const st = await api(`/api/convert/status/${convUuid}?includeNodes=1`, {
      headers: { 'X-Session-Key': 'test-sess-1' },
    });
    if (st.body.conversion.status === 'completed') {
      statusData = st.body;
      break;
    }
    if (st.body.conversion.status === 'failed') {
      throw new Error('Conversion failed: ' + st.body.conversion.error_message);
    }
  }
  assert(statusData, 'Conversion timed out');
  assert(statusData.conversion.path_count > 0, 'Expected genuine vector paths > 0');
  assert(statusData.svgContent.includes('<path '), 'SVG must contain <path> elements');
  assert(!statusData.svgContent.includes('<image'), 'SVG must NOT contain embedded raster <image>');
  assert(statusData.previewNodes.nodes.length > 0, 'Expected Bezier preview nodes');

  // Test Reprocess / Re-trace endpoint
  const retraceRes = await api(`/api/convert/${convUuid}/reprocess`, {
    method: 'POST',
    headers: sessionHeaders,
    body: JSON.stringify({
      style: 'minimal_line',
      line_thickness: 'thick',
      detail_level: 'medium',
      background: 'white',
      line_color: '#000000',
    }),
  });
  assert.strictEqual(retraceRes.status, 202);
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 300));
    const st = await api(`/api/convert/status/${convUuid}`, {
      headers: { 'X-Session-Key': 'test-sess-1' },
    });
    if (st.body.conversion.status === 'completed' && st.body.conversion.style === 'minimal_line') {
      statusData = st.body;
      break;
    }
  }
  assert.strictEqual(statusData.conversion.style, 'minimal_line');
  console.log(`✓ OpenCV + Potrace Vectorization & Re-trace (${statusData.conversion.path_count} paths, ${statusData.conversion.node_count} nodes, ${statusData.conversion.processing_ms}ms)`);

  // Test Single-Stroke (No Fill) Vector Mode
  const strokeStart = await api('/api/convert/start', {
    method: 'POST',
    headers: sessionHeaders,
    body: JSON.stringify({
      uploadUuids: [demoUploadUuid],
      vector_mode: 'stock_stroke_only',
      no_fill: true,
      line_thickness: 'medium',
      detail_level: 'high',
      smoothing: 'high',
      corner_style: 'smooth',
      background: 'transparent',
      line_color: '#000000',
    }),
  });
  assert.strictEqual(strokeStart.status, 202);
  const strokeUuid = strokeStart.body.jobs[0].uuid;
  let strokeData;
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 300));
    const st = await api(`/api/convert/status/${strokeUuid}`, {
      headers: { 'X-Session-Key': 'test-sess-1' },
    });
    if (st.body.conversion.status === 'completed') {
      strokeData = st.body;
      break;
    }
    if (st.body.conversion.status === 'failed') {
      throw new Error('Single-stroke failed: ' + st.body.conversion.error_message);
    }
  }
  assert(strokeData, 'Single-stroke timed out');
  assert(strokeData.svgContent.includes('fill="none"'), 'Single-stroke SVG must have fill="none"');
  assert(strokeData.svgContent.includes('stroke="#000000"'), 'Single-stroke SVG must have stroke color');
  const strokeEps = await api(`/api/export/${strokeUuid}/eps`, { headers: { 'X-Session-Key': 'test-sess-1' } });
  assert(strokeEps.body.toString('utf8').includes('stroke'), 'EPS must use stroke operator');
  const strokePdf = await api(`/api/export/${strokeUuid}/pdf`, { headers: { 'X-Session-Key': 'test-sess-1' } });
  assert(strokePdf.body.toString('utf8').includes('\nS\n'), 'PDF must use S stroke operator');
  console.log(`✓ Single-Stroke No-Fill Vector (${strokeData.conversion.path_count} paths, ${strokeData.conversion.processing_ms}ms) + Stroke EPS/PDF`);

  // Test Color Vector mode (multi-layer K-Means + Potrace)
  const colorStart = await api('/api/convert/start', {
    method: 'POST',
    headers: sessionHeaders,
    body: JSON.stringify({
      uploadUuids: [demoUploadUuid],
      vector_mode: 'color_vector',
      no_fill: false,
      color_count: 6,
      detail_level: 'high',
      smoothing: 'medium',
      vector_quality: 'standard',
      background: 'transparent',
      bg_removal: true,
    }),
  });
  assert.strictEqual(colorStart.status, 202);
  const colorUuid = colorStart.body.jobs[0].uuid;
  let colorData;
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 300));
    const st = await api(`/api/convert/status/${colorUuid}`, {
      headers: { 'X-Session-Key': 'test-sess-1' },
    });
    if (st.body.conversion.status === 'completed') {
      colorData = st.body;
      break;
    }
    if (st.body.conversion.status === 'failed') {
      throw new Error('Color vector failed: ' + st.body.conversion.error_message);
    }
  }
  assert(colorData, 'Color vector timed out');
  assert.strictEqual(colorData.conversion.vector_mode, 'color_vector');
  assert(colorData.svgContent.includes('color-layer-1'), 'Expected multi-color SVG layers');
  const colorEps = await api(`/api/export/${colorUuid}/eps`, { headers: { 'X-Session-Key': 'test-sess-1' } });
  assert.strictEqual(colorEps.status, 200);
  const colorPdf = await api(`/api/export/${colorUuid}/pdf`, { headers: { 'X-Session-Key': 'test-sess-1' } });
  assert.strictEqual(colorPdf.status, 200);
  console.log(`✓ Multi-Color Vectorization (${colorData.conversion.path_count} paths, ${colorData.conversion.processing_ms}ms) + Color EPS/PDF`);

  // Test 2-Tone Flat-Shaded Color Fill (ensures shaded shadow bands of the same hue stay distinct!)
  const shadedColorBuf = await sharp({
    create: { width: 400, height: 300, channels: 3, background: { r: 255, g: 255, b: 255 } },
  })
    .composite([
      {
        input: Buffer.from(`
          <svg width="400" height="300">
            <rect x="40" y="50" width="100" height="100" fill="#1e64b4"/>
            <rect x="40" y="150" width="100" height="45" fill="#0f4187"/>
            <rect x="140" y="50" width="100" height="100" fill="#f57382"/>
            <rect x="140" y="150" width="100" height="45" fill="#d74b64"/>
            <rect x="240" y="50" width="100" height="100" fill="#91dcf5"/>
            <rect x="240" y="150" width="100" height="45" fill="#5fb9e6"/>
          </svg>
        `),
      },
    ])
    .png()
    .toBuffer();
  const shFd = new FormData();
  shFd.append('images', new Blob([shadedColorBuf], { type: 'image/png' }), 'shaded-umbrella.png');
  const shUp = await api('/api/convert/upload', {
    method: 'POST',
    headers: { 'X-Session-Key': 'test-sess-1' },
    body: shFd,
  });
  assert.strictEqual(shUp.status, 201);
  const shStart = await api('/api/convert/start', {
    method: 'POST',
    headers: sessionHeaders,
    body: JSON.stringify({
      uploadUuids: [shUp.body.uploads[0].uuid],
      vector_mode: 'color_vector',
      no_fill: false,
      color_count: 8,
      detail_level: 'high',
      smoothing: 'high',
      corner_style: 'smooth',
      bg_removal: true,
    }),
  });
  assert.strictEqual(shStart.status, 202);
  let shData;
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 300));
    const st = await api(`/api/convert/status/${shStart.body.jobs[0].uuid}`, { headers: { 'X-Session-Key': 'test-sess-1' } });
    if (st.body.conversion.status === 'completed') {
      shData = st.body;
      break;
    }
    if (st.body.conversion.status === 'failed') {
      throw new Error('Shaded color failed: ' + st.body.conversion.error_message);
    }
  }
  assert(shData, 'Shaded color timed out');
  assert(shData.svgContent.includes('color-layer-6'), 'Expected all 6 shaded flat color layers to remain distinct');
  console.log(`✓ 2-Tone Flat-Shaded Color Vector Preservation (${shData.conversion.path_count} paths)`);

  // Test Low-Res Upscaled Light-Blue Thin-Stroke + Solid Icon in Color Fill Mode (no shredded lines / chipped contours)
  const lowResBlueBuf = await sharp({
    create: { width: 340, height: 320, channels: 3, background: { r: 255, g: 255, b: 255 } },
  })
    .composite([
      {
        input: Buffer.from(`
          <svg width="340" height="320">
            <!-- Thin 2px globe grid + wreath strokes -->
            <circle cx="95" cy="95" r="55" stroke="#4b9ce2" stroke-width="2.2" fill="none"/>
            <ellipse cx="95" cy="95" rx="28" ry="55" stroke="#4b9ce2" stroke-width="2" fill="none"/>
            <line x1="40" y1="95" x2="150" y2="95" stroke="#4b9ce2" stroke-width="2"/>
            <line x1="95" y1="40" x2="95" y2="150" stroke="#4b9ce2" stroke-width="2"/>
            <path d="M 45 220 Q 95 275 145 220" stroke="#4b9ce2" stroke-width="2" fill="none"/>
            <path d="M 55 255 Q 95 280 135 255" stroke="#4b9ce2" stroke-width="2" fill="none"/>
            <!-- Thick filled globe + cuff + thin 2px stem below -->
            <circle cx="245" cy="95" r="55" fill="#4b9ce2"/>
            <line x1="190" y1="95" x2="300" y2="95" stroke="#ffffff" stroke-width="2.5"/>
            <line x1="245" y1="40" x2="245" y2="150" stroke="#ffffff" stroke-width="2.5"/>
            <path d="M 195 220 Q 245 275 295 220" stroke="#4b9ce2" stroke-width="2" fill="none"/>
            <ellipse cx="215" cy="245" rx="10" ry="5" fill="#4b9ce2"/>
            <ellipse cx="275" cy="245" rx="10" ry="5" fill="#4b9ce2"/>
          </svg>
        `),
      },
    ])
    .jpeg({ quality: 86 })
    .toBuffer();

  const lrFd = new FormData();
  lrFd.append('images', new Blob([lowResBlueBuf], { type: 'image/jpeg' }), 'lowres-blue-icon.jpg');
  const lrUp = await api('/api/convert/upload', {
    method: 'POST',
    headers: { 'X-Session-Key': 'test-sess-1' },
    body: lrFd,
  });
  assert.strictEqual(lrUp.status, 201);
  const lrStart = await api('/api/convert/start', {
    method: 'POST',
    headers: sessionHeaders,
    body: JSON.stringify({
      uploadUuids: [lrUp.body.uploads[0].uuid],
      vector_mode: 'color_vector',
      no_fill: false,
      color_count: 6,
      detail_level: 'high',
      smoothing: 'high',
      corner_style: 'smooth',
      vector_quality: 'high',
      background: 'transparent',
      bg_removal: true,
    }),
  });
  assert.strictEqual(lrStart.status, 202);
  let lrData;
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 300));
    const st = await api(`/api/convert/status/${lrStart.body.jobs[0].uuid}`, { headers: { 'X-Session-Key': 'test-sess-1' } });
    if (st.body.conversion.status === 'completed') {
      lrData = st.body;
      break;
    }
    if (st.body.conversion.status === 'failed') {
      throw new Error('Low-res blue color fill failed: ' + st.body.conversion.error_message);
    }
  }
  assert(lrData, 'Low-res blue color fill timed out');
  assert(lrData.svgContent.includes('color-layer-1'), 'Expected blue color layer in Color Fill SVG');
  assert(
    lrData.conversion.path_count >= 4 && lrData.conversion.path_count <= 35,
    `Expected clean continuous thin-stroke + filled icon contours without shredded fragments (got ${lrData.conversion.path_count} paths)`
  );
  console.log(`✓ Low-Res Upscaled Light-Blue Thin-Stroke + Solid Color Fill (${lrData.conversion.path_count} paths)`);

  // Test Thin Dark-Blue JPEG Line Art (steam curls, stipple dots, sparkles) in Color Fill & Color 1-Stroke
  const thinCupBuf = await sharp({
    create: { width: 720, height: 500, channels: 3, background: { r: 255, g: 255, b: 255 } },
  })
    .composite([
      {
        input: Buffer.from(`
          <svg width="720" height="500">
            <path d="M 180 90 C 165 65, 195 55, 185 35 C 175 18, 200 10, 210 28" stroke="#0b2c8a" stroke-width="1.3" fill="none" stroke-linecap="round"/>
            <path d="M 120 260 C 145 140, 290 140, 320 260" stroke="#0b2c8a" stroke-width="1.4" fill="none"/>
            <path d="M 380 180 L 540 180 M 390 210 L 530 290 M 400 240 L 510 310" stroke="#0b2c8a" stroke-width="1.2" fill="none"/>
            <circle cx="240" cy="310" r="1.5" fill="#0b2c8a"/>
            <circle cx="255" cy="322" r="1.5" fill="#0b2c8a"/>
            <circle cx="270" cy="312" r="1.5" fill="#0b2c8a"/>
            <path d="M 600 90 C 600 108 606 114 624 114 C 606 114 600 120 600 138 C 600 120 594 114 576 114 C 594 114 600 108 600 90 Z" stroke="#0b2c8a" stroke-width="1.4" fill="none"/>
          </svg>
        `),
      },
    ])
    .jpeg({ quality: 82 })
    .toBuffer();

  const cupFd = new FormData();
  cupFd.append('images', new Blob([thinCupBuf], { type: 'image/jpeg' }), 'thin-cup-lineart.jpg');
  const cupUp = await api('/api/convert/upload', {
    method: 'POST',
    headers: { 'X-Session-Key': 'test-sess-1' },
    body: cupFd,
  });
  assert.strictEqual(cupUp.status, 201);
  const cupStart = await api('/api/convert/start', {
    method: 'POST',
    headers: sessionHeaders,
    body: JSON.stringify({
      uploadUuids: [cupUp.body.uploads[0].uuid],
      vector_mode: 'color_vector',
      no_fill: false,
      color_count: 6,
      detail_level: 'high',
      smoothing: 'high',
      corner_style: 'smooth',
      vector_quality: 'high',
      background: 'transparent',
      bg_removal: true,
    }),
  });
  assert.strictEqual(cupStart.status, 202);
  let cupData;
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 300));
    const st = await api(`/api/convert/status/${cupStart.body.jobs[0].uuid}`, { headers: { 'X-Session-Key': 'test-sess-1' } });
    if (st.body.conversion.status === 'completed') {
      cupData = st.body;
      break;
    }
    if (st.body.conversion.status === 'failed') {
      throw new Error('Thin blue JPEG color fill failed: ' + st.body.conversion.error_message);
    }
  }
  assert(cupData, 'Thin blue JPEG color fill timed out');
  assert(!cupData.svgContent.includes('color-layer-2'), 'Single-ink blue line art must not split into AA halo layer');
  assert(
    cupData.conversion.path_count >= 9 && cupData.conversion.path_count <= 16,
    `Expected all 9 thin strokes/dots/star unbroken without shredding (got ${cupData.conversion.path_count} paths)`
  );
  console.log(`✓ Thin Dark-Blue JPEG Line Art in Color Fill (${cupData.conversion.path_count} continuous paths, single ink layer)`);

  // Test High-Res Upscaled/Downscaled Deep-Blue Line Art (5px strokes + stipple dots in ultra Color Fill)
  const hiResBlueBuf = await sharp({
    create: { width: 3000, height: 1800, channels: 3, background: { r: 255, g: 255, b: 255 } },
  })
    .composite([
      {
        input: Buffer.from(`
          <svg width="3000" height="1800">
            <path d="M 400 900 C 550 350, 1100 350, 1250 900" stroke="#011288" stroke-width="10" fill="none" stroke-linecap="round"/>
            <path d="M 550 1100 Q 825 1350 1100 1100" stroke="#011288" stroke-width="10" fill="none" stroke-linecap="round"/>
            <path d="M 1500 500 C 1420 350, 1650 300, 1580 180" stroke="#011288" stroke-width="9" fill="none" stroke-linecap="round"/>
            <circle cx="1900" cy="600" r="5" fill="#011288"/>
            <circle cx="1960" cy="640" r="5" fill="#011288"/>
            <circle cx="2020" cy="610" r="5" fill="#011288"/>
            <circle cx="2080" cy="650" r="5" fill="#011288"/>
            <path d="M 2400 400 C 2400 470 2430 500 2500 500 C 2430 500 2400 530 2400 600 C 2400 530 2370 500 2300 500 C 2370 500 2400 470 2400 400 Z" stroke="#011288" stroke-width="10" fill="none"/>
          </svg>
        `),
      },
    ])
    .jpeg({ quality: 88 })
    .toBuffer();

  const hrFd = new FormData();
  hrFd.append('images', new Blob([hiResBlueBuf], { type: 'image/jpeg' }), 'hires-blue-lineart.jpg');
  const hrUp = await api('/api/convert/upload', {
    method: 'POST',
    headers: { 'X-Session-Key': 'test-sess-1' },
    body: hrFd,
  });
  assert.strictEqual(hrUp.status, 201);
  const hrStart = await api('/api/convert/start', {
    method: 'POST',
    headers: sessionHeaders,
    body: JSON.stringify({
      uploadUuids: [hrUp.body.uploads[0].uuid],
      vector_mode: 'color_vector',
      no_fill: false,
      color_count: 8,
      detail_level: 'ultra',
      smoothing: 'ultra',
      corner_style: 'smooth',
      vector_quality: 'high',
      background: 'transparent',
      bg_removal: true,
    }),
  });
  assert.strictEqual(hrStart.status, 202);
  let hrData;
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 300));
    const st = await api(`/api/convert/status/${hrStart.body.jobs[0].uuid}`, { headers: { 'X-Session-Key': 'test-sess-1' } });
    if (st.body.conversion.status === 'completed') {
      hrData = st.body;
      break;
    }
    if (st.body.conversion.status === 'failed') {
      throw new Error('High-res blue color fill failed: ' + st.body.conversion.error_message);
    }
  }
  assert(hrData, 'High-res blue color fill timed out');
  assert(!hrData.svgContent.includes('color-layer-2'), 'High-res deep-blue line art must stay on single ink layer');
  assert(
    hrData.conversion.path_count >= 9 && hrData.conversion.path_count <= 14,
    `Expected all curves + 4 stipple dots + star intact on single layer (got ${hrData.conversion.path_count} paths)`
  );
  console.log(`✓ High-Res Downscaled Blue Line Art + Stipple Dots in Color Fill (${hrData.conversion.path_count} paths)`);

  // Test Multi-Variant Swap Arrows in Color Fill Ultra HD (smooth edges & clean low-node Beziers)
  const arrowPathTop = 'M 60 110 L 140 45 L 140 85 L 250 85 C 295 85 320 110 320 148 L 285 168 C 285 136 272 125 245 125 L 140 125 L 140 165 Z';
  const arrowPathBot = 'M 320 210 L 240 275 L 240 235 L 130 235 C 85 235 60 210 60 172 L 95 152 C 95 184 108 195 135 195 L 240 195 L 240 155 Z';
  const arrowsBuf = await sharp({
    create: { width: 2000, height: 500, channels: 3, background: { r: 255, g: 255, b: 255 } },
  })
    .composite([
      {
        input: Buffer.from(`
          <svg width="2000" height="500">
            <g transform="translate(80,90)">
              <path d="${arrowPathTop}" fill="none" stroke="#182023" stroke-width="6" stroke-linejoin="round"/>
              <path d="${arrowPathBot}" fill="none" stroke="#182023" stroke-width="6" stroke-linejoin="round"/>
            </g>
            <g transform="translate(550,90)">
              <path d="${arrowPathTop}" fill="#303536"/>
              <path d="${arrowPathBot}" fill="#303536"/>
            </g>
            <g transform="translate(1020,90)">
              <path d="${arrowPathTop}" fill="none" stroke="#6cc2f0" stroke-width="5.5" stroke-linejoin="round"/>
              <path d="${arrowPathBot}" fill="none" stroke="#6cc2f0" stroke-width="5.5" stroke-linejoin="round"/>
            </g>
            <g transform="translate(1490,90)">
              <path d="${arrowPathTop}" fill="#6cc2f0"/>
              <path d="${arrowPathBot}" fill="#173a63"/>
            </g>
          </svg>
        `),
      },
    ])
    .jpeg({ quality: 82 })
    .toBuffer();

  const arFd = new FormData();
  arFd.append('images', new Blob([arrowsBuf], { type: 'image/jpeg' }), 'swap-arrows.jpg');
  const arUp = await api('/api/convert/upload', {
    method: 'POST',
    headers: { 'X-Session-Key': 'test-sess-1' },
    body: arFd,
  });
  assert.strictEqual(arUp.status, 201);
  const arStart = await api('/api/convert/start', {
    method: 'POST',
    headers: sessionHeaders,
    body: JSON.stringify({
      uploadUuids: [arUp.body.uploads[0].uuid],
      vector_mode: 'color_vector',
      no_fill: false,
      color_count: 8,
      detail_level: 'ultra',
      smoothing: 'ultra',
      corner_style: 'smooth',
      vector_quality: 'ultra_hd',
      background: 'transparent',
      bg_removal: true,
    }),
  });
  assert.strictEqual(arStart.status, 202);
  let arData;
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 300));
    const st = await api(`/api/convert/status/${arStart.body.jobs[0].uuid}`, { headers: { 'X-Session-Key': 'test-sess-1' } });
    if (st.body.conversion.status === 'completed') {
      arData = st.body;
      break;
    }
    if (st.body.conversion.status === 'failed') {
      throw new Error('Swap arrows color fill failed: ' + st.body.conversion.error_message);
    }
  }
  assert(arData, 'Swap arrows color fill timed out');
  assert(arData.svgContent.includes('color-layer-4'), 'Expected all 4 arrow colors preserved cleanly');
  assert(
    arData.conversion.path_count >= 12 && arData.conversion.path_count <= 16 && arData.conversion.node_count <= 450,
    `Expected clean low-node smooth swap arrows without ragged teeth (got ${arData.conversion.path_count} paths, ${arData.conversion.node_count} nodes)`
  );
  console.log(`✓ Multi-Variant Swap Arrows in Color Fill Ultra HD (${arData.conversion.path_count} paths, ${arData.conversion.node_count} smooth nodes)`);

  // Test Low-Res 220x220 Raster Upload -> Progressive High-Resolution Smooth Vector (Auto HD)
  const tinyBuf = await sharp({
    create: { width: 220, height: 220, channels: 3, background: { r: 255, g: 255, b: 255 } },
  })
    .composite([
      {
        input: Buffer.from(`
          <svg width="220" height="220">
            <circle cx="110" cy="110" r="74" fill="#2563eb"/>
            <path d="M 70 112 L 98 140 L 154 84" stroke="#ffffff" stroke-width="14" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
        `),
      },
    ])
    .jpeg({ quality: 80 })
    .toBuffer();

  const tinyFd = new FormData();
  tinyFd.append('images', new Blob([tinyBuf], { type: 'image/jpeg' }), 'tiny-220-badge.jpg');
  const tinyUp = await api('/api/convert/upload', {
    method: 'POST',
    headers: { 'X-Session-Key': 'test-sess-1' },
    body: tinyFd,
  });
  assert.strictEqual(tinyUp.status, 201);
  assert.strictEqual(tinyUp.body.uploads[0].width, 220);

  const tinyStart = await api('/api/convert/start', {
    method: 'POST',
    headers: sessionHeaders,
    body: JSON.stringify({
      uploadUuids: [tinyUp.body.uploads[0].uuid],
      vector_mode: 'color_vector',
      no_fill: false,
      color_count: 4,
      detail_level: 'high',
      smoothing: 'ultra',
      corner_style: 'smooth',
      vector_quality: 'high',
      background: 'transparent',
      bg_removal: true,
    }),
  });
  assert.strictEqual(tinyStart.status, 202);
  let tinyData;
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 300));
    const st = await api(`/api/convert/status/${tinyStart.body.jobs[0].uuid}`, { headers: { 'X-Session-Key': 'test-sess-1' } });
    if (st.body.conversion.status === 'completed') {
      tinyData = st.body;
      break;
    }
    if (st.body.conversion.status === 'failed') {
      throw new Error('Tiny low-res HD upscaling failed: ' + st.body.conversion.error_message);
    }
  }
  assert(tinyData, 'Tiny low-res HD upscaling timed out');
  const vbMatch = /viewBox="0\s+0\s+([\d.]+)\s+([\d.]+)"/i.exec(tinyData.svgContent);
  assert(vbMatch && parseFloat(vbMatch[1]) >= 1600, `Expected low-res 220px upload to produce >=1600px HD vector viewBox (got ${vbMatch ? vbMatch[1] : 'none'})`);
  assert(tinyData.conversion.path_count >= 1 && tinyData.conversion.path_count <= 4, `Expected crisp single-badge vector (got ${tinyData.conversion.path_count} paths)`);
  console.log(`✓ Low-Res 220×220 Upload Auto-Upscaled to High-Res Vector (${vbMatch[1]}×${vbMatch[2]}, ${tinyData.conversion.path_count} paths)`);

  // Test Color 1-Stroke mode (smooth multi-color single stroke, no fill)
  const colorStrokeStart = await api('/api/convert/start', {
    method: 'POST',
    headers: sessionHeaders,
    body: JSON.stringify({
      uploadUuids: [demoUploadUuid],
      vector_mode: 'color_stroke',
      no_fill: true,
      color_count: 6,
      detail_level: 'high',
      smoothing: 'high',
      corner_style: 'smooth',
      line_thickness: 'medium',
      vector_quality: 'high',
      background: 'transparent',
      bg_removal: true,
    }),
  });
  assert.strictEqual(colorStrokeStart.status, 202);
  const colorStrokeUuid = colorStrokeStart.body.jobs[0].uuid;
  let colorStrokeData;
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 300));
    const st = await api(`/api/convert/status/${colorStrokeUuid}`, {
      headers: { 'X-Session-Key': 'test-sess-1' },
    });
    if (st.body.conversion.status === 'completed') {
      colorStrokeData = st.body;
      break;
    }
    if (st.body.conversion.status === 'failed') {
      throw new Error('Color stroke vector failed: ' + st.body.conversion.error_message);
    }
  }
  assert(colorStrokeData, 'Color stroke vector timed out');
  assert.strictEqual(colorStrokeData.conversion.vector_mode, 'color_stroke');
  assert.strictEqual(Boolean(colorStrokeData.conversion.no_fill), true);
  assert(colorStrokeData.svgContent.includes('color-layer-1'), 'Expected multi-color stroke SVG layers');
  assert(colorStrokeData.svgContent.includes('fill="none"'), 'Expected fill="none" on color stroke SVG');
  assert(!/fill="#[0-9a-f]{3,6}"/i.test(colorStrokeData.svgContent), 'Color 1-Stroke SVG must not output filled shapes when background is transparent');
  const csEps = await api(`/api/export/${colorStrokeUuid}/eps`, { headers: { 'X-Session-Key': 'test-sess-1' } });
  assert.strictEqual(csEps.status, 200);
  assert(csEps.body.toString('utf8').includes('\nstroke\n'), 'Color stroke EPS must use stroke operator');
  const csPdf = await api(`/api/export/${colorStrokeUuid}/pdf`, { headers: { 'X-Session-Key': 'test-sess-1' } });
  assert.strictEqual(csPdf.status, 200);
  assert(csPdf.body.toString('utf8').includes('\nS\n'), 'Color stroke PDF must use S stroke operator');
  console.log(`✓ Color 1-Stroke No-Fill Vector (${colorStrokeData.conversion.path_count} paths, ${colorStrokeData.conversion.processing_ms}ms) + Stroke EPS/PDF`);

  // Test Colored-Ink Line Art (Blue line art + crisp stipple dots -> smooth 1-Stroke Bezier preservation)
  const blueLineArtBuf = await sharp({
    create: { width: 500, height: 350, channels: 3, background: { r: 255, g: 255, b: 255 } },
  })
    .composite([
      {
        input: Buffer.from(`
          <svg width="500" height="350">
            <path d="M 80 220 C 120 90, 260 90, 300 220" stroke="#0b2c8a" stroke-width="5" fill="none" stroke-linecap="round"/>
            <path d="M 110 240 Q 190 290 270 240" stroke="#0b2c8a" stroke-width="5" fill="none" stroke-linecap="round"/>
            <circle cx="370" cy="110" r="3" fill="#0b2c8a"/>
            <circle cx="395" cy="125" r="3" fill="#0b2c8a"/>
            <circle cx="420" cy="145" r="3" fill="#0b2c8a"/>
            <circle cx="380" cy="165" r="3" fill="#0b2c8a"/>
            <circle cx="405" cy="185" r="3" fill="#0b2c8a"/>
            <path d="M 430 40 C 430 62 438 70 460 70 C 438 70 430 78 430 100 C 430 78 422 70 400 70 C 422 70 430 62 430 40 Z" stroke="#0b2c8a" stroke-width="3" fill="none" stroke-linejoin="round"/>
          </svg>
        `),
      },
    ])
    .png()
    .toBuffer();

  const blueFd = new FormData();
  blueFd.append('images', new Blob([blueLineArtBuf], { type: 'image/png' }), 'blue-lineart.png');
  const blueUp = await api('/api/convert/upload', {
    method: 'POST',
    headers: { 'X-Session-Key': 'test-sess-1' },
    body: blueFd,
  });
  assert.strictEqual(blueUp.status, 201);
  const blueStart = await api('/api/convert/start', {
    method: 'POST',
    headers: sessionHeaders,
    body: JSON.stringify({
      uploadUuids: [blueUp.body.uploads[0].uuid],
      vector_mode: 'stock_stroke_only',
      no_fill: true,
      style: 'stock_line',
      detail_level: 'high',
      smoothing: 'high',
      corner_style: 'smooth',
    }),
  });
  assert.strictEqual(blueStart.status, 202);
  const blueUuid = blueStart.body.jobs[0].uuid;
  let blueData;
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 300));
    const st = await api(`/api/convert/status/${blueUuid}`, { headers: { 'X-Session-Key': 'test-sess-1' } });
    if (st.body.conversion.status === 'completed') {
      blueData = st.body;
      break;
    }
    if (st.body.conversion.status === 'failed') {
      throw new Error('Blue line art failed: ' + st.body.conversion.error_message);
    }
  }
  assert(blueData, 'Blue line art timed out');
  assert(blueData.conversion.path_count >= 8, `Expected >= 8 paths (2 curves + 5 dots + 1 sparkle star), got ${blueData.conversion.path_count}`);
  assert(blueData.svgContent.includes(' C '), 'Expected smooth cubic Bezier curves');
  console.log(`✓ Colored-Ink Line Art, Stipple Dots & 4-Point Sparkle Stars (${blueData.conversion.path_count} smooth paths)`);

  // 3. Export SVG, EPS, PDF, DXF
  const svgDl = await api(`/api/export/${convUuid}/svg`, { headers: { 'X-Session-Key': 'test-sess-1' } });
  assert.strictEqual(svgDl.status, 200);
  assert(svgDl.body.toString('utf8').includes('<svg'));

  const epsDl = await api(`/api/export/${convUuid}/eps`, { headers: { 'X-Session-Key': 'test-sess-1' } });
  assert.strictEqual(epsDl.status, 200);
  const epsText = epsDl.body.toString('utf8');
  assert(epsText.startsWith('%!PS-Adobe-3.0 EPSF-3.0'), 'Valid EPS header');
  assert(epsText.includes('eofill'), 'Valid EPS vector fill');

  const pdfDl = await api(`/api/export/${convUuid}/pdf`, { headers: { 'X-Session-Key': 'test-sess-1' } });
  assert.strictEqual(pdfDl.status, 200);
  const pdfText = pdfDl.body.toString('utf8');
  assert(pdfText.startsWith('%PDF-1.4'), 'Valid PDF header');
  assert(pdfText.includes('f*'), 'Valid PDF vector fill operator');

  const dxfDl = await api(`/api/export/${convUuid}/dxf`, { headers: { 'X-Session-Key': 'test-sess-1' } });
  assert.strictEqual(dxfDl.status, 200);
  assert(dxfDl.body.toString('utf8').includes('LWPOLYLINE'), 'Valid DXF LWPOLYLINE');
  console.log('✓ Genuine SVG, EPS, Vector PDF, and DXF Exports');

  // 4. Batch Upload (2 real PNGs) + Magic-byte Spoof Rejection + Batch ZIP
  const pngBuf = await sharp({
    create: { width: 200, height: 200, channels: 3, background: { r: 255, g: 255, b: 255 } },
  })
    .composite([
      {
        input: Buffer.from(
          '<svg width="200" height="200"><circle cx="100" cy="100" r="60" stroke="black" stroke-width="8" fill="none"/></svg>'
        ),
      },
    ])
    .png()
    .toBuffer();

  const fd = new FormData();
  fd.append('images', new Blob([pngBuf], { type: 'image/png' }), 'circle1.png');
  fd.append('images', new Blob([pngBuf], { type: 'image/png' }), 'circle2.png');

  const upRes = await api('/api/convert/upload', {
    method: 'POST',
    headers: { 'X-Session-Key': 'test-sess-1' },
    body: fd,
  });
  assert.strictEqual(upRes.status, 201);
  assert.strictEqual(upRes.body.uploads.length, 2);

  // Spoofed file test
  const badFd = new FormData();
  badFd.append('images', new Blob([Buffer.from('not a real png')], { type: 'image/png' }), 'evil.png');
  const badUp = await api('/api/convert/upload', {
    method: 'POST',
    headers: { 'X-Session-Key': 'test-sess-1' },
    body: badFd,
  });
  assert.strictEqual(badUp.status, 400, 'Spoofed PNG must be rejected');

  const batchStart = await api('/api/convert/start', {
    method: 'POST',
    headers: sessionHeaders,
    body: JSON.stringify({
      uploadUuids: upRes.body.uploads.map((u) => u.uuid),
      style: 'bw_line_art',
    }),
  });
  assert.strictEqual(batchStart.status, 202);
  const batchId = batchStart.body.batchId;

  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 300));
    const bSt = await api(`/api/convert/batch/${batchId}`, { headers: { 'X-Session-Key': 'test-sess-1' } });
    if (bSt.body.jobs.every((j) => j.status === 'completed')) break;
  }

  const zipDl = await api(`/api/export/batch/${batchId}/zip?format=all`, {
    headers: { 'X-Session-Key': 'test-sess-1' },
  });
  assert.strictEqual(zipDl.status, 200);
  assert.strictEqual(zipDl.body[0], 0x50); // 'P'
  assert.strictEqual(zipDl.body[1], 0x4b); // 'K'
  console.log('✓ Batch Upload, Spoof-File Security Rejection, and Batch ZIP Export');

  // 4b. History All Download ZIP & Clear Recent Conversion History (Refresh button backend)
  const histBefore = await api('/api/dashboard/history', { headers: { 'X-Session-Key': 'test-sess-1' } });
  assert(histBefore.body.history.length > 0, 'Expected session conversion history before clear');
  const histAllZip = await api('/api/export/history/zip?format=all', {
    headers: { 'X-Session-Key': 'test-sess-1' },
  });
  assert.strictEqual(histAllZip.status, 200);
  assert.strictEqual(histAllZip.body[0], 0x50); // 'P'
  assert.strictEqual(histAllZip.body[1], 0x4b); // 'K'
  const histClear = await api('/api/dashboard/history', {
    method: 'DELETE',
    headers: { 'X-Session-Key': 'test-sess-1' },
  });
  assert.strictEqual(histClear.status, 200);
  assert(histClear.body.cleared > 0, 'Expected cleared > 0');
  const histAfter = await api('/api/dashboard/history', { headers: { 'X-Session-Key': 'test-sess-1' } });
  assert.strictEqual(histAfter.body.history.length, 0, 'Expected empty history after clear');
  const histEmptyZip = await api('/api/export/history/zip?format=svg', {
    headers: { 'X-Session-Key': 'test-sess-1' },
  });
  assert.strictEqual(histEmptyZip.status, 404);
  console.log('✓ Recent Conversion History All Download ZIP & Clear/Refresh');

  // 5. User Auth + Admin Login Portal + Dashboard + Admin Panel Endpoints
  const loginUser = await api('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'demo@stockline.ai', password: 'Demo@12345' }),
  });
  assert.strictEqual(loginUser.status, 200);

  // Non-admin trying Admin Login portal must be rejected with 403
  const userAsAdmin = await api('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'demo@stockline.ai', password: 'Demo@12345', portal: 'admin' }),
  });
  assert.strictEqual(userAsAdmin.status, 403, 'Non-admin must not log into admin portal');

  const userDash = await api('/api/dashboard/overview', {
    headers: { Authorization: `Bearer ${loginUser.body.token}` },
  });
  assert.strictEqual(userDash.status, 200);

  const loginAdmin = await api('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'admin@stockline.ai', password: 'Admin@12345', portal: 'admin' }),
  });
  assert.strictEqual(loginAdmin.status, 200);
  const adminHeaders = { Authorization: `Bearer ${loginAdmin.body.token}`, 'Content-Type': 'application/json' };

  for (const ep of [
    '/api/admin/analytics',
    '/api/admin/users',
    '/api/admin/payments',
    '/api/admin/conversions',
    '/api/admin/uploads',
    '/api/admin/plans',
    '/api/admin/settings',
    '/api/admin/ai-configs',
    '/api/admin/payment-gateways',
    '/api/admin/support-tickets',
    '/api/admin/ads',
    '/api/admin/reports',
  ]) {
    const r = await api(ep, { headers: adminHeaders });
    assert.strictEqual(r.status, 200, `Admin endpoint ${ep} failed`);
  }

  // Test Admin User Create, Edit, and Delete
  const createUsr = await api('/api/admin/users', {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({
      name: 'Managed Designer',
      email: 'managed@stockline.ai',
      password: 'Password123',
      role: 'user',
      plan_id: 2,
    }),
  });
  assert.strictEqual(createUsr.status, 201);
  const patchUsr = await api(`/api/admin/users/${createUsr.body.id}`, {
    method: 'PATCH',
    headers: adminHeaders,
    body: JSON.stringify({ role: 'admin', credits_used_month: 5 }),
  });
  assert.strictEqual(patchUsr.status, 200);

  // Test Admin Payment Record + Status Update + Cleanup
  const createPay = await api('/api/admin/payments', {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({
      user_id: createUsr.body.id,
      plan_id: 3,
      gateway_key: 'manual',
      amount: 49,
      currency: 'USD',
      billing_cycle: 'monthly',
      status: 'paid',
      activate_plan: true,
    }),
  });
  assert.strictEqual(createPay.status, 201);
  const patchPay = await api(`/api/admin/payments/${createPay.body.id}`, {
    method: 'PATCH',
    headers: adminHeaders,
    body: JSON.stringify({ status: 'refunded' }),
  });
  assert.strictEqual(patchPay.status, 200);
  await api(`/api/admin/payments/${createPay.body.id}`, { method: 'DELETE', headers: adminHeaders });
  await api(`/api/admin/users/${createUsr.body.id}`, { method: 'DELETE', headers: adminHeaders });

  // Test Bangladesh MFS Gateways (bKash, Rocket, Nagad) seeded & configurable
  const gwRes = await api('/api/admin/payment-gateways', { headers: adminHeaders });
  assert.strictEqual(gwRes.status, 200);
  const gwKeys = gwRes.body.gateways.map((g) => g.gateway_key);
  assert(gwKeys.includes('bkash') && gwKeys.includes('rocket') && gwKeys.includes('nagad'), 'Expected bKash, Rocket, and Nagad gateways');
  const bkashGw = gwRes.body.gateways.find((g) => g.gateway_key === 'bkash');
  const updBkash = await api(`/api/admin/payment-gateways/${bkashGw.id}`, {
    method: 'PUT',
    headers: adminHeaders,
    body: JSON.stringify({ account_number: '01711223344', account_type: 'merchant', is_enabled: true }),
  });
  assert.strictEqual(updBkash.status, 200);

  const bootWithGw = await api('/api/public/bootstrap');
  assert(bootWithGw.body.paymentGateways.some((g) => g.gateway_key === 'bkash' && g.account_number === '01711223344'), 'Public bootstrap should expose enabled bKash info without secrets');
  assert(!('secret_key' in bootWithGw.body.paymentGateways[0]), 'Public bootstrap must never expose secret_key');

  // Test Public Pro Studio Checkout endpoint (bKash / Nagad / Rocket)
  const badChk = await api('/api/public/checkout', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ planId: 2, fullName: 'Rahim Ahmed', phone: '01711223344', email: 'rahim@example.com', gatewayKey: 'bkash', termsAccepted: false }),
  });
  assert.strictEqual(badChk.status, 400, 'Checkout without accepting Terms must be rejected');

  const okChk = await api('/api/public/checkout', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      planId: 2,
      fullName: 'Rahim Ahmed',
      phone: '01711223344',
      email: 'rahim@example.com',
      gatewayKey: 'bkash',
      transactionRef: 'TRX9K2L8M',
      termsAccepted: true,
      currency: 'BDT',
    }),
  });
  assert.strictEqual(okChk.status, 201);
  assert(okChk.body.invoiceNumber, 'Checkout should return generated invoiceNumber');
  assert.strictEqual(okChk.body.gatewayKey, 'bkash');

  // --- Test Admin Approve / Reject payment ---
  // Create a pending payment transaction via admin POST
  const pendingPay = await api('/api/admin/payments', {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({
      user_email: 'admin@stockline.ai',
      plan_id: 2,
      gateway_key: 'bkash',
      amount: 19,
      currency: 'USD',
      billing_cycle: 'monthly',
      status: 'pending',
      transaction_ref: 'TEST-TRX-001',
      notes: 'Test pending',
      activate_plan: false,
    }),
  });
  assert.strictEqual(pendingPay.status, 201, 'Admin should be able to record a pending payment');
  const pendingPayId = pendingPay.body.id;

  // Approve the pending payment
  const approvePay = await api(`/api/admin/payments/${pendingPayId}/approve`, {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({}),
  });
  assert.strictEqual(approvePay.status, 200, 'Admin should approve a pending payment');
  assert(approvePay.body.ok, 'Approve response should have ok=true');
  assert.strictEqual(approvePay.body.transaction?.status, 'paid', 'Approved transaction status should be paid');

  // Trying to approve again should fail with 400
  const reapprove = await api(`/api/admin/payments/${pendingPayId}/approve`, {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({}),
  });
  assert.strictEqual(reapprove.status, 400, 'Double-approve should return 400');

  // Create another pending payment and reject it
  const pendingPay2 = await api('/api/admin/payments', {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({
      user_email: 'admin@stockline.ai',
      plan_id: 2,
      gateway_key: 'nagad',
      amount: 19,
      currency: 'USD',
      billing_cycle: 'monthly',
      status: 'pending',
      transaction_ref: 'TEST-TRX-002',
      activate_plan: false,
    }),
  });
  const rejectPay = await api(`/api/admin/payments/${pendingPay2.body.id}/reject`, {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({ reason: 'Test rejection' }),
  });
  assert.strictEqual(rejectPay.status, 200, 'Admin should be able to reject a payment');
  assert(rejectPay.body.ok, 'Reject response should have ok=true');
  // Cleanup
  await api(`/api/admin/payments/${pendingPayId}`, { method: 'DELETE', headers: adminHeaders });
  await api(`/api/admin/payments/${pendingPay2.body.id}`, { method: 'DELETE', headers: adminHeaders });
  console.log('✓ Admin payment approve/reject flow works correctly');

  // Test Custom Gateway Add + Delete
  const addGw = await api('/api/admin/payment-gateways', {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({ gateway_key: 'sslcommerz', display_name: 'SSLCommerz', mode: 'sandbox', is_enabled: true }),
  });
  assert.strictEqual(addGw.status, 201);
  await api(`/api/admin/payment-gateways/${addGw.body.id}`, { method: 'DELETE', headers: adminHeaders });

  // Test Admin Settings update
  const updSet = await api('/api/admin/settings', {
    method: 'PUT',
    headers: adminHeaders,
    body: JSON.stringify({ settings: { tax_rate_percent: '5' } }),
  });
  assert.strictEqual(updSet.status, 200);
  console.log('✓ Admin Login Portal, User Control, Payments, Gateways, Settings & Support Endpoints');

  // 6. Batch up to 100 images support (verify uploading & queueing >10 images at once)
  const batch15Fd = new FormData();
  for (let idx = 0; idx < 15; idx++) {
    batch15Fd.append('images', new Blob([pngBuf], { type: 'image/png' }), `batch_${idx + 1}.png`);
  }
  const batch15Up = await api('/api/convert/upload', {
    method: 'POST',
    headers: { 'X-Session-Key': 'test-sess-100' },
    body: batch15Fd,
  });
  assert.strictEqual(batch15Up.status, 201, 'Should accept >10 images (up to 100) in one batch');
  assert.strictEqual(batch15Up.body.uploads.length, 15);
  const batch15Start = await api('/api/convert/start', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Session-Key': 'test-sess-100' },
    body: JSON.stringify({
      uploadUuids: batch15Up.body.uploads.map((u) => u.uuid),
      vector_mode: 'stock_stroke_only',
      no_fill: true,
    }),
  });
  assert.strictEqual(batch15Start.status, 202, 'Guest batch start with 15 images should succeed (max 100)');
  assert.strictEqual(batch15Start.body.jobs.length, 15);
  console.log('✓ Batch Upload up to 100 images (15-image batch accepted & enqueued cleanly)');

  // 7. Artboard System: automatic image size reference & 5000x300 minimum size
  const { resolveArtboardSize, applyArtboardToSvg } = require('../engine/artboard');
  assert.strictEqual(resolveArtboardSize(1000, 1000, { mode: 'automatic' }).presetUsed, '5000x5000');
  assert.strictEqual(resolveArtboardSize(1920, 1080, { mode: 'automatic' }).presetUsed, '11000x6000');
  assert.strictEqual(resolveArtboardSize(1500, 960, { mode: 'automatic' }).presetUsed, '5000x3200');
  assert.strictEqual(resolveArtboardSize(2500, 1000, { mode: 'automatic' }).presetUsed, '10000x4000');
  assert.strictEqual(resolveArtboardSize(2570, 1000, { mode: 'automatic' }).presetUsed, '9000x3500');
  assert.strictEqual(resolveArtboardSize(3140, 1000, { mode: 'automatic' }).presetUsed, '11000x3500');
  const minOnly = resolveArtboardSize(1000, 200, { mode: 'minimum_only', minWidth: 5000, minHeight: 300 });
  assert(minOnly.width >= 5000 && minOnly.height >= 300, 'Minimum artboard size 5000x300 enforced');

  const sampleSvg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1000" width="1000" height="1000"><g fill="#000000"><path d="M 100 100 L 900 900 Z"/></g></svg>';
  const fittedSvg = applyArtboardToSvg(sampleSvg, { srcWidth: 1000, srcHeight: 1000, artboardConfig: { enabled: true, mode: 'automatic', minWidth: 5000, minHeight: 300 } });
  assert.strictEqual(fittedSvg.width, 5000);
  assert.strictEqual(fittedSvg.height, 5000);
  assert(fittedSvg.svg.includes('viewBox="0 0 5000 5000"'), 'Fitted SVG must have 5000x5000 viewBox');

  // Verify artboard matches actual drawing bounds (900x350 drawing inside 1000x1000 canvas -> 9000x3500) with 300px margin around
  const wideDrawingInSquareCanvas = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1000" width="1000" height="1000"><g fill="#000000"><path d="M 50 325 L 950 325 L 950 675 L 50 675 Z"/></g></svg>';
  const fittedWide = applyArtboardToSvg(wideDrawingInSquareCanvas, { srcWidth: 1000, srcHeight: 1000, artboardConfig: { enabled: true, mode: 'automatic', minWidth: 5000, minHeight: 300, paddingPx: 300 } });
  assert.strictEqual(fittedWide.width, 9000);
  assert.strictEqual(fittedWide.height, 3500);
  const { getSvgPathsBounds } = require('../engine/artboard');
  const wideBounds = getSvgPathsBounds(fittedWide.svg);
  assert(wideBounds.minX >= 299 && wideBounds.maxX <= 8701, 'Left/right 300px margin must be respected');
  assert(wideBounds.minY >= 299 && wideBounds.maxY <= 3201, 'Top/bottom 300px margin must be respected');
  console.log('✓ Artboard System (5000x300 minimum, 300px space around & automatic 6-preset drawing-bounds sizing)');

  // 8. Individual Groups (split compound paths into separate spatial <g> groups while keeping inner holes)
  const { splitCompoundPathsIntoGroups } = require('../engine/grouping');
  const compound3Icons = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 400" width="1200" height="400"><g id="stockline-artwork" fill="#000000" fill-rule="evenodd"><path d="M 50 50 L 250 50 L 250 350 L 50 350 Z M 100 100 L 200 100 L 200 200 L 100 200 Z M 500 50 L 700 50 L 700 350 L 500 350 Z M 950 50 L 1150 50 L 1150 350 L 950 350 Z"/></g></svg>';
  const groupedSvg = splitCompoundPathsIntoGroups(compound3Icons);
  assert(!groupedSvg.includes('id="stockline-all-groups"'), 'Must NOT wrap individual groups in an outer all-group <g>');
  assert(groupedSvg.includes('id="vector-group-1"'), 'Must create vector-group-1');
  assert(groupedSvg.includes('id="vector-group-2"'), 'Must create vector-group-2');
  assert(groupedSvg.includes('id="vector-group-3"'), 'Must create vector-group-3');
  assert.strictEqual((groupedSvg.match(/<path /g) || []).length, 3, 'Must split into 3 separate paths (hole kept with parent)');

  // Concave C-shaped hole + sibling hole inside C's bbox must BOTH remain holes of outer shape (not turn solid black)
  const concaveWithSiblingHole = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 500 500" width="500" height="500"><g id="stockline-artwork" fill="#000000" fill-rule="evenodd"><path d="M 20 20 L 480 20 L 480 480 L 20 480 Z M 60 60 L 440 60 L 440 120 L 140 120 L 140 380 L 440 380 L 440 440 L 60 440 Z M 220 200 L 340 200 L 340 300 L 220 300 Z"/></g></svg>';
  const concaveGrouped = splitCompoundPathsIntoGroups(concaveWithSiblingHole);
  assert.strictEqual((concaveGrouped.match(/<path /g) || []).length, 1, 'Sibling hole inside concave bbox must stay a hole of outer contour');
  console.log('✓ Separate Individual Groups (compound paths split into per-object <g> groups with concave holes preserved)');

  console.log('\nALL STOCKLINE AI TESTS PASSED!');
  process.exit(0);
}

runTests().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
