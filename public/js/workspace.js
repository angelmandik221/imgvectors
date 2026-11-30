(function () {
  const { request, downloadFile, showToast, formatBytes, escapeHtml } = window.StockLineAPI;

  const state = {
    uploads: [], // { uuid, original_name, file_size, width, height, preview_url }
    jobs: [], // { uuid, upload_uuid, original_name, status, progress, svgContent, previewNodes, conversion }
    activeBatchId: null,
    activeJobUuid: null,
    viewMode: 'slider',
    zoom: 1,
    checkerboard: true,
    sliderPct: 50,
    settings: {
      vector_mode: 'stock_stroke_only',
      no_fill: true,
      color_count: '8',
      style: 'stock_line',
      line_thickness: 'medium',
      detail_level: 'high',
      smoothing: 'high',
      corner_style: 'smooth',
      vector_quality: 'high',
      background: 'transparent',
      line_color: '#111827',
      bg_removal: true,
    },
    pollingTimer: null,
  };

  const WS_STORAGE_KEY = 'stockline_ws_state_v1';

  function saveWorkspaceState() {
    try {
      sessionStorage.setItem(
        WS_STORAGE_KEY,
        JSON.stringify({
          uploads: state.uploads,
          activeBatchId: state.activeBatchId,
          activeJobUuid: state.activeJobUuid,
          jobUuids: state.jobs.map((j) => j.uuid),
          settings: state.settings,
        })
      );
    } catch {}
  }

  function syncSettingsUI() {
    const s = state.settings;
    const styleEl = document.getElementById('opt-style');
    if (styleEl) styleEl.value = s.style;
    const bgRemEl = document.getElementById('opt-bg-removal');
    if (bgRemEl) bgRemEl.checked = Boolean(s.bg_removal);
    const noFillEl = document.getElementById('opt-no-fill');
    if (noFillEl) noFillEl.checked = Boolean(s.no_fill);
    const colorEl = document.getElementById('opt-line-color');
    if (colorEl) colorEl.value = s.line_color;

    document.querySelectorAll('[data-pill-group]').forEach((group) => {
      const key = group.getAttribute('data-pill-group');
      group.querySelectorAll('.pill-btn').forEach((btn) => {
        btn.classList.toggle('active', btn.getAttribute('data-val') === String(s[key]));
      });
    });

    const isColor = s.vector_mode === 'color_vector' || s.vector_mode === 'color_stroke';
    const isColorStroke = s.vector_mode === 'color_stroke' || (s.vector_mode === 'color_vector' && s.no_fill);
    document.getElementById('ws-color-palette-wrap')?.classList.toggle('hidden', !isColor);
    document.getElementById('ws-line-style-wrap')?.classList.toggle('hidden', isColor);
    document.getElementById('ws-line-thickness-wrap')?.classList.toggle('hidden', isColor && !isColorStroke);
    document.getElementById('ws-line-color-wrap')?.classList.toggle('hidden', isColor);

    const hintEl = document.getElementById('ws-mode-hint');
    if (hintEl) {
      if (s.vector_mode === 'stock_stroke_only') {
        hintEl.textContent = 'All shapes traced as one smooth stroke (fill="none").';
      } else if (isColor) {
        hintEl.textContent = isColorStroke
          ? 'Smooth multi-color strokes with NO fill (fill="none").'
          : 'Smooth & clean multi-layer color vector shapes.';
      } else {
        hintEl.textContent = s.no_fill
          ? 'One smooth stroke per shape (fill="none").'
          : 'Classic filled black-and-white stock vector.';
      }
    }

    document.querySelectorAll('.color-preset-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-color-preset') === s.line_color);
    });
    const modeLabels = {
      stock_stroke_only: '1-Stroke',
      stock_line_only: 'Fill',
      color_vector: 'Color Fill',
      color_stroke: 'Color 1-Stroke',
    };
    const summaryEl = document.getElementById('ws-settings-summary');
    if (summaryEl) summaryEl.textContent = modeLabels[s.vector_mode] || '1-Stroke';

    updateGenerateButtonLabel();
  }

  function updateGenerateButtonLabel() {
    const genBtn = document.getElementById('ws-generate-btn');
    if (!genBtn) return;
    let modeLabel = '1-Stroke Vector';
    if (state.settings.vector_mode === 'color_stroke' || (state.settings.vector_mode === 'color_vector' && state.settings.no_fill)) {
      modeLabel = 'Color 1-Stroke Vector';
    } else if (state.settings.vector_mode === 'color_vector') {
      modeLabel = 'Color Vector';
    } else if (state.settings.vector_mode === 'stock_line_only' && !state.settings.no_fill) {
      modeLabel = 'Fill Vector';
    }
    genBtn.textContent = state.uploads.length > 1
      ? `Generate Batch (${state.uploads.length} ${modeLabel}s)`
      : `Generate ${modeLabel}`;
  }

  async function restoreWorkspaceState() {
    try {
      const raw = sessionStorage.getItem(WS_STORAGE_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (saved.settings) {
        state.settings = { ...state.settings, ...saved.settings };
        syncSettingsUI();
      }
      if (Array.isArray(saved.uploads) && saved.uploads.length) {
        state.uploads = saved.uploads;
        renderUploadQueue();
      }
      if (Array.isArray(saved.jobUuids) && saved.jobUuids.length) {
        const restoredJobs = [];
        for (const uuid of saved.jobUuids) {
          try {
            const res = await request(`/api/convert/status/${uuid}?includeNodes=1`);
            const conv = res.conversion;
            restoredJobs.push({
              uuid: conv.uuid,
              upload_uuid: conv.upload_uuid,
              original_name: conv.original_name,
              status: conv.status,
              progress: conv.progress,
              conversion: conv,
              svgContent: res.svgContent,
              previewNodes: res.previewNodes,
              upload: state.uploads.find((u) => u.uuid === conv.upload_uuid),
            });
          } catch {}
        }
        if (restoredJobs.length) {
          state.jobs = restoredJobs;
          state.activeBatchId = saved.activeBatchId || restoredJobs[0].conversion?.batch_id || null;
          state.activeJobUuid =
            restoredJobs.find((j) => j.uuid === saved.activeJobUuid)?.uuid || restoredJobs[0].uuid;
          renderBatchStrip();
          renderActiveJob();
          if (restoredJobs.some((j) => j.status === 'queued' || j.status === 'processing')) {
            pollJobs();
          }
          return;
        }
      }
      if (state.uploads.length) {
        showPreConversionPreview(state.uploads[state.uploads.length - 1]);
      }
    } catch {}
  }

  function initSliderDrag(containerEl, afterLayerEl, dividerEl, onMove) {
    if (!containerEl || !afterLayerEl || !dividerEl) return;
    let dragging = false;

    const updateAt = (clientX) => {
      const rect = containerEl.getBoundingClientRect();
      if (!rect.width) return;
      const pct = Math.max(2, Math.min(98, ((clientX - rect.left) / rect.width) * 100));
      afterLayerEl.style.clipPath = `inset(0 0 0 ${pct}%)`;
      dividerEl.style.left = `${pct}%`;
      if (onMove) onMove(pct);
    };

    dividerEl.addEventListener('pointerdown', (e) => {
      dragging = true;
      dividerEl.setPointerCapture(e.pointerId);
      updateAt(e.clientX);
    });
    containerEl.addEventListener('pointerdown', (e) => {
      if (e.target === containerEl || containerEl.contains(e.target)) {
        dragging = true;
        updateAt(e.clientX);
      }
    });
    window.addEventListener('pointermove', (e) => {
      if (dragging) updateAt(e.clientX);
    });
    window.addEventListener('pointerup', () => {
      dragging = false;
    });
  }

  function syncUploadActionsBar() {
    const actionsEl = document.getElementById('ws-upload-actions');
    const generateWrap = document.getElementById('ws-generate-wrap');
    const settingsCard = document.getElementById('ws-settings-card');
    const countEl = document.getElementById('ws-upload-count');
    const count = state.uploads.length;
    const showReset = count > 0 || state.jobs.length > 0;
    const showAfterUpload = count > 0;
    if (actionsEl) actionsEl.classList.toggle('hidden', !showReset);
    if (generateWrap) generateWrap.classList.toggle('hidden', !showAfterUpload);
    if (settingsCard) settingsCard.classList.toggle('hidden', !showAfterUpload);
    if (countEl) {
      countEl.textContent = count > 0 ? `${count} file${count === 1 ? '' : 's'} queued` : '';
    }
  }

  function resetUploadedFiles() {
    if (state.pollingTimer) {
      clearTimeout(state.pollingTimer);
      state.pollingTimer = null;
    }

    const removedUploads = state.uploads.slice();
    const hadJobs = state.jobs.length > 0;
    state.uploads = [];
    state.jobs = [];
    state.activeBatchId = null;
    state.activeJobUuid = null;

    for (const u of removedUploads) {
      if (u?.uuid) request(`/api/convert/upload/${u.uuid}`, { method: 'DELETE' }).catch(() => {});
    }

    const fileInput = document.getElementById('ws-file-input');
    if (fileInput) fileInput.value = '';

    const genBtn = document.getElementById('ws-generate-btn');
    if (genBtn) genBtn.disabled = false;
    document.getElementById('ws-progress-wrap')?.classList.add('hidden');
    document.getElementById('ws-empty-state')?.classList.remove('hidden');
    document.getElementById('ws-zoom-stage')?.classList.add('hidden');
    document.getElementById('ws-nodes-overlay')?.classList.add('hidden');

    ['ws-before-img', 'ws-split-before'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.removeAttribute('src');
    });
    ['ws-after-svg', 'ws-split-after', 'ws-only-svg', 'ws-nodes-overlay'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.innerHTML = '';
    });
    ['stat-paths', 'stat-nodes', 'stat-dims', 'stat-ms'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.textContent = '—';
    });

    document.querySelectorAll('.ws-export-btn').forEach((b) => (b.disabled = true));
    const copyBtn = document.getElementById('ws-copy-svg-btn');
    if (copyBtn) copyBtn.disabled = true;
    const retraceBtn = document.getElementById('ws-retrace-btn');
    if (retraceBtn) retraceBtn.disabled = true;
    document.getElementById('ws-save-project-btn')?.classList.add('hidden');

    renderBatchStrip();
    renderUploadQueue();
    if (removedUploads.length || hadJobs) {
      showToast('Queued files cleared.', 'info');
    }
  }

  function renderUploadQueue() {
    const list = document.getElementById('ws-upload-list');
    if (!list) return;
    syncUploadActionsBar();
    if (!state.uploads.length) {
      list.innerHTML = '<div class="text-[11px] text-muted text-center py-2">No images queued yet.</div>';
      updateGenerateButtonLabel();
      saveWorkspaceState();
      return;
    }

    list.innerHTML = state.uploads
      .map(
        (u, idx) => `
      <div class="flex items-center gap-2.5 p-2 rounded-xl surface-subtle">
        <img src="${u.preview_url}" alt="" class="w-10 h-10 rounded-lg object-cover bg-white dark:bg-gray-900 shrink-0 border border-gray-200 dark:border-gray-700" />
        <div class="min-w-0 flex-1">
          <div class="text-xs font-semibold truncate">${escapeHtml(u.original_name)}</div>
          <div class="text-[10px] text-muted flex items-center gap-1.5 flex-wrap">
            <span>${u.width}×${u.height}px • ${formatBytes(u.file_size)}</span>
            ${Math.max(u.width || 0, u.height || 0) < 1000 ? '<span class="px-1.5 py-0.2 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-semibold">Auto HD</span>' : ''}
          </div>
        </div>
        <button data-replace-idx="${idx}" class="text-[11px] px-1.5 py-1 rounded hover:bg-gray-200 dark:hover:bg-gray-700" title="Replace image">↻</button>
        <button data-remove-uuid="${u.uuid}" class="text-[11px] px-1.5 py-1 rounded text-red-500 hover:bg-red-500/10" title="Remove">✕</button>
      </div>`
      )
      .join('');

    list.querySelectorAll('[data-remove-uuid]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const uuid = btn.getAttribute('data-remove-uuid');
        state.uploads = state.uploads.filter((x) => x.uuid !== uuid);
        renderUploadQueue();
        request(`/api/convert/upload/${uuid}`, { method: 'DELETE' }).catch(() => {});
      });
    });

    list.querySelectorAll('[data-replace-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-replace-idx'));
        const tempInput = document.createElement('input');
        tempInput.type = 'file';
        tempInput.accept = '.jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp';
        tempInput.onchange = async () => {
          if (!tempInput.files.length) return;
          const oldUuid = state.uploads[idx]?.uuid;
          const fd = new FormData();
          fd.append('images', tempInput.files[0]);
          try {
            const data = await request('/api/convert/upload', { method: 'POST', body: fd });
            if (data.uploads?.[0]) {
              state.uploads[idx] = data.uploads[0];
              renderUploadQueue();
              if (oldUuid) request(`/api/convert/upload/${oldUuid}`, { method: 'DELETE' }).catch(() => {});
              showToast('Image replaced.', 'success');
            }
          } catch (err) {
            showToast(err.message, 'error');
          }
        };
        tempInput.click();
      });
    });

    updateGenerateButtonLabel();
    saveWorkspaceState();
  }

  async function uploadFiles(fileList, autoStart = false) {
    const files = Array.from(fileList || []);
    if (!files.length) return;

    const fd = new FormData();
    files.forEach((f) => fd.append('images', f));

    try {
      showToast(`Uploading ${files.length} image(s)...`, 'info');
      const data = await request('/api/convert/upload', { method: 'POST', body: fd });
      state.uploads.push(...(data.uploads || []));
      renderUploadQueue();

      // Immediately show first uploaded image in preview before conversion
      if (state.uploads.length && !state.activeJobUuid) {
        showPreConversionPreview(state.uploads[state.uploads.length - 1]);
      }

      showToast(`${data.uploads.length} image(s) ready.`, 'success');
      if (autoStart) {
        await startConversion();
      }
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function loadDemoAndConvert(demoId = 'camera', autoConvert = true) {
    try {
      const data = await request('/api/convert/demo', {
        method: 'POST',
        body: JSON.stringify({ demoId }),
      });
      if (data.upload) {
        state.uploads = [data.upload];
        renderUploadQueue();
        showPreConversionPreview(data.upload);
        if (autoConvert) {
          await startConversion();
        }
      }
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  function showPreConversionPreview(uploadItem) {
    document.getElementById('ws-empty-state')?.classList.add('hidden');
    document.getElementById('ws-zoom-stage')?.classList.remove('hidden');
    const beforeImg = document.getElementById('ws-before-img');
    const splitBefore = document.getElementById('ws-split-before');
    if (beforeImg) beforeImg.src = uploadItem.preview_url;
    if (splitBefore) splitBefore.src = uploadItem.preview_url;
    document.getElementById('ws-after-svg').innerHTML = '<div class="text-xs text-muted">Click "Generate Vector" to trace paths</div>';
    document.getElementById('ws-split-after').innerHTML = '<div class="text-xs text-muted">Pending trace...</div>';
    document.getElementById('ws-only-svg').innerHTML = '';
    document.getElementById('stat-dims').textContent = `${uploadItem.width}×${uploadItem.height}`;
  }

  async function startConversion() {
    if (!state.uploads.length) {
      showToast('Please upload an image or click Try Demo first.', 'warning');
      return;
    }

    const genBtn = document.getElementById('ws-generate-btn');
    const progWrap = document.getElementById('ws-progress-wrap');
    genBtn.disabled = true;
    progWrap.classList.remove('hidden');
    updateProgressUI(10, 'Queueing OpenCV + Potrace job...');

    try {
      const payload = {
        uploadUuids: state.uploads.map((u) => u.uuid),
        ...state.settings,
      };
      const data = await request('/api/convert/start', {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      state.activeBatchId = data.batchId;
      state.jobs = data.jobs.map((j) => ({
        ...j,
        upload: state.uploads.find((u) => u.uuid === j.upload_uuid),
        svgContent: null,
        previewNodes: null,
        conversion: null,
      }));
      state.activeJobUuid = state.jobs[0]?.uuid || null;

      saveWorkspaceState();
      renderBatchStrip();
      pollJobs();
    } catch (err) {
      genBtn.disabled = false;
      progWrap.classList.add('hidden');
      showToast(err.message, 'error');
    }
  }

  function updateProgressUI(pct, label) {
    const bar = document.getElementById('ws-progress-bar');
    const pctEl = document.getElementById('ws-progress-pct');
    const lblEl = document.getElementById('ws-progress-label');
    if (bar) bar.style.width = `${pct}%`;
    if (pctEl) pctEl.textContent = `${pct}%`;
    if (lblEl && label) lblEl.textContent = label;
  }

  async function pollJobs() {
    if (state.pollingTimer) clearTimeout(state.pollingTimer);
    let anyPending = false;
    let totalProgress = 0;

    for (const job of state.jobs) {
      if (job.status === 'completed' || job.status === 'failed') {
        totalProgress += 100;
        continue;
      }
      try {
        const res = await request(`/api/convert/status/${job.uuid}?includeNodes=1`);
        const conv = res.conversion;
        job.status = conv.status;
        job.progress = conv.progress;
        job.conversion = conv;
        job.svgContent = res.svgContent;
        job.previewNodes = res.previewNodes;
        totalProgress += conv.status === 'completed' || conv.status === 'failed' ? 100 : conv.progress;
        if (conv.status === 'queued' || conv.status === 'processing') anyPending = true;
      } catch {
        anyPending = true;
      }
    }

    const avgPct = state.jobs.length ? Math.round(totalProgress / state.jobs.length) : 0;
    updateProgressUI(avgPct, anyPending ? 'Tracing & smoothing Bezier curves...' : 'Vectorization complete!');
    renderBatchStrip();
    renderActiveJob();

    if (anyPending) {
      state.pollingTimer = setTimeout(pollJobs, 550);
    } else {
      document.getElementById('ws-generate-btn').disabled = false;
      setTimeout(() => {
        document.getElementById('ws-progress-wrap')?.classList.add('hidden');
      }, 1200);
      loadWorkspaceHistory();
      const failed = state.jobs.filter((j) => j.status === 'failed');
      if (failed.length) {
        showToast(failed[0].conversion?.error_message || 'A conversion failed.', 'error');
      } else {
        showToast('Genuine editable vector artwork ready!', 'success');
      }
    }
  }

  function renderBatchStrip() {
    syncUploadActionsBar();
    const strip = document.getElementById('ws-batch-strip');
    const zipBox = document.getElementById('ws-batch-zip-box');
    if (!strip) return;

    if (state.jobs.length <= 1) {
      strip.classList.add('hidden');
      zipBox?.classList.add('hidden');
      return;
    }

    strip.classList.remove('hidden');
    zipBox?.classList.remove('hidden');
    strip.innerHTML = state.jobs
      .map((j) => {
        const active = j.uuid === state.activeJobUuid;
        const badge =
          j.status === 'completed'
            ? '<span class="text-emerald-500">●</span>'
            : j.status === 'failed'
            ? '<span class="text-red-500">●</span>'
            : '<span class="text-amber-500 animate-pulse">●</span>';
        return `
        <button data-job-uuid="${j.uuid}" class="shrink-0 flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-medium transition ${
          active ? 'border-indigo-500 bg-indigo-500/10 text-indigo-600 dark:text-indigo-300' : 'border-gray-200 dark:border-gray-700'
        }">
          ${badge}
          <span class="max-w-[120px] truncate">${escapeHtml(j.original_name)}</span>
        </button>`;
      })
      .join('');

    strip.querySelectorAll('[data-job-uuid]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.activeJobUuid = btn.getAttribute('data-job-uuid');
        renderBatchStrip();
        renderActiveJob();
      });
    });
  }

  function renderBezierNodesOverlay(previewNodes) {
    const overlay = document.getElementById('ws-nodes-overlay');
    if (!overlay) return;
    if (state.viewMode !== 'nodes' || !previewNodes || !previewNodes.nodes?.length) {
      overlay.classList.add('hidden');
      overlay.innerHTML = '';
      return;
    }

    overlay.classList.remove('hidden');
    overlay.setAttribute('viewBox', `0 0 ${previewNodes.width} ${previewNodes.height}`);
    const r = Math.max(2, previewNodes.width * 0.0032);
    const sw = Math.max(0.8, previewNodes.width * 0.0012);

    const els = [];
    for (const n of previewNodes.nodes) {
      if (n.type === 'bezier') {
        els.push(`<line x1="${n.x}" y1="${n.y}" x2="${n.x2}" y2="${n.y2}" stroke="#38bdf8" stroke-width="${sw}" opacity="0.7"/>`);
        els.push(`<circle cx="${n.x2}" cy="${n.y2}" r="${r * 0.75}" fill="#a855f7" opacity="0.85"/>`);
      }
      els.push(`<circle cx="${n.x}" cy="${n.y}" r="${r}" fill="#ffffff" stroke="#6366f1" stroke-width="${sw * 1.2}"/>`);
    }
    overlay.innerHTML = els.join('');
  }

  function renderActiveJob() {
    const job = state.jobs.find((j) => j.uuid === state.activeJobUuid);
    if (!job) return;

    document.getElementById('ws-empty-state')?.classList.add('hidden');
    document.getElementById('ws-zoom-stage')?.classList.remove('hidden');

    const origUrl = job.upload?.preview_url || `/api/convert/file/original/${job.conversion?.upload_uuid}?sessionKey=${encodeURIComponent(window.StockLineAPI.getSessionKey())}`;
    document.getElementById('ws-before-img').src = origUrl;
    document.getElementById('ws-split-before').src = origUrl;

    const ready = job.status === 'completed' && job.svgContent;
    if (ready) {
      document.getElementById('ws-after-svg').innerHTML = job.svgContent;
      document.getElementById('ws-split-after').innerHTML = job.svgContent;
      document.getElementById('ws-only-svg').innerHTML = job.svgContent;
      renderBezierNodesOverlay(job.previewNodes);
    } else if (job.status === 'failed') {
      const errHtml = `<div class="text-xs text-red-500 p-4 text-center">${escapeHtml(job.conversion?.error_message || 'Conversion failed')}</div>`;
      document.getElementById('ws-after-svg').innerHTML = errHtml;
      document.getElementById('ws-split-after').innerHTML = errHtml;
      document.getElementById('ws-only-svg').innerHTML = errHtml;
    } else {
      const waitHtml = `<div class="text-xs text-muted animate-pulse">Tracing vector paths (${job.progress || 15}%)...</div>`;
      document.getElementById('ws-after-svg').innerHTML = waitHtml;
      document.getElementById('ws-split-after').innerHTML = waitHtml;
    }

    // Stats
    const c = job.conversion;
    document.getElementById('stat-paths').textContent = c?.path_count ? c.path_count.toLocaleString() : '—';
    document.getElementById('stat-nodes').textContent = c?.node_count ? c.node_count.toLocaleString() : '—';
    document.getElementById('stat-dims').textContent = c?.width ? `${c.width}×${c.height}` : '—';
    document.getElementById('stat-ms').textContent = c?.processing_ms ? `${c.processing_ms} ms` : '—';

    // Enable/disable export & re-trace buttons
    document.querySelectorAll('.ws-export-btn').forEach((b) => (b.disabled = !ready));
    const copyBtn = document.getElementById('ws-copy-svg-btn');
    if (copyBtn) copyBtn.disabled = !ready;
    const retraceBtn = document.getElementById('ws-retrace-btn');
    if (retraceBtn) retraceBtn.disabled = !job || job.status === 'queued' || job.status === 'processing';

    const saveBtn = document.getElementById('ws-save-project-btn');
    if (saveBtn) {
      if (ready && window.StockLineAPI.getToken()) {
        saveBtn.classList.remove('hidden');
        saveBtn.textContent = c?.is_saved ? 'Saved ★' : 'Save Project';
      } else {
        saveBtn.classList.add('hidden');
      }
    }
  }

  function applyViewMode(mode) {
    state.viewMode = mode;
    document.querySelectorAll('.ws-mode-btn').forEach((b) => {
      b.classList.toggle('active', b.getAttribute('data-view-mode') === mode);
    });
    document.getElementById('ws-mode-slider').classList.toggle('hidden', mode !== 'slider');
    document.getElementById('ws-mode-split').classList.toggle('hidden', mode !== 'split');
    document.getElementById('ws-mode-vector').classList.toggle('hidden', mode !== 'vector' && mode !== 'nodes');

    const job = state.jobs.find((j) => j.uuid === state.activeJobUuid);
    if (job) renderBezierNodesOverlay(job.previewNodes);
  }

  async function retraceActiveJob() {
    const job = state.jobs.find((j) => j.uuid === state.activeJobUuid);
    if (!job) {
      showToast('Select or upload an image first.', 'warning');
      return;
    }

    const retraceBtn = document.getElementById('ws-retrace-btn');
    const icon = retraceBtn?.querySelector('.refresh-icon');
    const progWrap = document.getElementById('ws-progress-wrap');
    if (retraceBtn) retraceBtn.disabled = true;
    icon?.classList.add('animate-spin');
    progWrap?.classList.remove('hidden');
    updateProgressUI(15, 'Re-tracing vector with updated settings...');

    try {
      await request(`/api/convert/${job.uuid}/reprocess`, {
        method: 'POST',
        body: JSON.stringify(state.settings),
      });
      job.status = 'queued';
      job.progress = 0;
      renderActiveJob();
      await pollJobs();
    } catch (err) {
      showToast(err.message, 'error');
      progWrap?.classList.add('hidden');
      if (retraceBtn) retraceBtn.disabled = false;
    } finally {
      icon?.classList.remove('animate-spin');
    }
  }

  function setHistoryAllDownloadEnabled(enabled) {
    const wrap = document.getElementById('ws-history-all-wrap');
    const dlBtn = document.getElementById('ws-history-all-dl');
    const fmtSelect = document.getElementById('ws-history-all-format');
    if (wrap) wrap.classList.toggle('hidden', !enabled);
    if (dlBtn) dlBtn.disabled = !enabled;
    if (fmtSelect) fmtSelect.disabled = !enabled;
  }

  async function downloadAllHistory() {
    const dlBtn = document.getElementById('ws-history-all-dl');
    const fmt = document.getElementById('ws-history-all-format')?.value || 'svg';
    const labelSpan = dlBtn?.querySelector('span');
    if (dlBtn) {
      dlBtn.disabled = true;
      if (labelSpan) labelSpan.textContent = 'Downloading...';
    }
    try {
      await downloadFile(`/api/export/history/zip?format=${encodeURIComponent(fmt)}`, `stockline-history-${fmt}.zip`);
      showToast(`Downloaded all history vectors (${fmt.toUpperCase()} ZIP)!`, 'success');
    } catch (err) {
      showToast(err.message || 'Could not download history archive.', 'error');
    } finally {
      if (labelSpan) labelSpan.textContent = 'All Download';
      loadWorkspaceHistory();
    }
  }

  async function clearAndRefreshHistory() {
    const container = document.getElementById('ws-history-list');
    const refreshBtn = document.getElementById('ws-refresh-history');
    const refreshIcon = refreshBtn?.querySelector('.refresh-icon');
    const refreshLabel = refreshBtn?.querySelector('.refresh-label');

    if (refreshBtn) {
      refreshBtn.disabled = true;
      refreshIcon?.classList.add('animate-spin');
      if (refreshLabel) refreshLabel.textContent = 'Clearing...';
    }

    try {
      const res = await request('/api/dashboard/history', { method: 'DELETE' });
      if (container) {
        container.innerHTML = '<div class="text-muted text-center py-3">No recent conversions yet.</div>';
      }
      setHistoryAllDownloadEnabled(false);
      showToast(
        res.cleared > 0
          ? `Removed all ${res.cleared} recent conversion${res.cleared === 1 ? '' : 's'}.`
          : 'Recent conversion history is empty.',
        'success'
      );
    } catch (err) {
      showToast(err.message || 'Could not clear history.', 'error');
    } finally {
      if (refreshBtn) {
        refreshBtn.disabled = false;
        refreshIcon?.classList.remove('animate-spin');
        if (refreshLabel) refreshLabel.textContent = 'Refresh';
      }
    }
  }

  async function loadWorkspaceHistory() {
    const container = document.getElementById('ws-history-list');
    if (!container) return;

    try {
      const data = await request('/api/dashboard/history');
      const items = data.history || [];
      if (!items.length) {
        container.innerHTML = '<div class="text-muted text-center py-3">No recent conversions yet.</div>';
        setHistoryAllDownloadEnabled(false);
        return;
      }
      setHistoryAllDownloadEnabled(items.some((item) => item.status === 'completed'));
      container.innerHTML = items
        .slice(0, 12)
        .map(
          (item) => `
        <div class="flex items-center justify-between gap-2 p-2.5 rounded-xl surface-subtle">
          <div class="min-w-0">
            <div class="font-semibold truncate">${escapeHtml(item.project_title || item.original_name)}</div>
            <div class="text-[10px] text-muted">${escapeHtml(item.style)} • ${item.path_count || 0} paths • ${item.status}</div>
          </div>
          <div class="flex items-center gap-1.5 shrink-0">
            <button data-load-conv="${item.uuid}" class="px-2 py-1 rounded-lg bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 font-semibold hover:bg-indigo-500/20">Open</button>
            ${
              item.status === 'completed'
                ? `<button data-dl-svg="${item.uuid}" class="px-2 py-1 rounded-lg border border-gray-300 dark:border-gray-600 font-semibold hover:bg-gray-100 dark:hover:bg-gray-800">SVG</button>`
                : ''
            }
          </div>
        </div>`
        )
        .join('');

      container.querySelectorAll('[data-load-conv]').forEach((btn) => {
        btn.addEventListener('click', () => openExistingConversion(btn.getAttribute('data-load-conv')));
      });
      container.querySelectorAll('[data-dl-svg]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.getAttribute('data-dl-svg');
          downloadFile(`/api/export/${id}/svg`, `stockline-${id.slice(0, 8)}.svg`).catch((e) => showToast(e.message, 'error'));
        });
      });
    } catch {
      container.innerHTML = '<div class="text-muted text-center py-2">Could not load history.</div>';
      setHistoryAllDownloadEnabled(false);
    }
  }

  async function openExistingConversion(uuid) {
    try {
      const res = await request(`/api/convert/status/${uuid}?includeNodes=1`);
      const conv = res.conversion;
      const jobObj = {
        uuid: conv.uuid,
        upload_uuid: conv.upload_uuid,
        original_name: conv.original_name,
        status: conv.status,
        progress: conv.progress,
        conversion: conv,
        svgContent: res.svgContent,
        previewNodes: res.previewNodes,
      };
      state.jobs = [jobObj];
      state.activeJobUuid = conv.uuid;
      state.activeBatchId = conv.batch_id;
      saveWorkspaceState();
      renderBatchStrip();
      renderActiveJob();
      window.StockLineApp?.navigate('workspace');
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  function initWorkspace() {
    // Slider drag inside workspace
    initSliderDrag(
      document.getElementById('ws-mode-slider'),
      document.getElementById('ws-after-layer'),
      document.getElementById('ws-ba-divider')
    );

    // Dropzone & file input
    const dropzone = document.getElementById('ws-dropzone');
    const fileInput = document.getElementById('ws-file-input');
    dropzone?.addEventListener('click', () => fileInput?.click());
    dropzone?.addEventListener('dragover', (e) => {
      e.preventDefault();
      dropzone.classList.add('dropzone-active');
    });
    dropzone?.addEventListener('dragleave', () => dropzone.classList.remove('dropzone-active'));
    dropzone?.addEventListener('drop', (e) => {
      e.preventDefault();
      dropzone.classList.remove('dropzone-active');
      uploadFiles(e.dataTransfer.files);
    });
    fileInput?.addEventListener('change', () => {
      uploadFiles(fileInput.files);
      fileInput.value = '';
    });

    // Demo triggers
    document.getElementById('ws-demo-btn')?.addEventListener('click', () => loadDemoAndConvert('leaf', true));
    document.getElementById('ws-empty-demo-btn')?.addEventListener('click', () => loadDemoAndConvert('camera', true));

    // Pill selectors
    document.querySelectorAll('[data-pill-group]').forEach((group) => {
      const key = group.getAttribute('data-pill-group');
      group.querySelectorAll('.pill-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          group.querySelectorAll('.pill-btn').forEach((b) => b.classList.remove('active'));
          btn.classList.add('active');
          state.settings[key] = btn.getAttribute('data-val');
          if (key === 'vector_mode') {
            if (state.settings.vector_mode === 'stock_stroke_only' || state.settings.vector_mode === 'color_stroke') {
              state.settings.no_fill = true;
            } else if (state.settings.vector_mode === 'stock_line_only' || state.settings.vector_mode === 'color_vector') {
              state.settings.no_fill = false;
            }
            syncSettingsUI();
          }
          saveWorkspaceState();
        });
      });
    });

    document.getElementById('opt-no-fill')?.addEventListener('change', (e) => {
      state.settings.no_fill = e.target.checked;
      if (state.settings.vector_mode === 'color_vector' || state.settings.vector_mode === 'color_stroke') {
        state.settings.vector_mode = e.target.checked ? 'color_stroke' : 'color_vector';
      } else {
        state.settings.vector_mode = e.target.checked ? 'stock_stroke_only' : 'stock_line_only';
      }
      syncSettingsUI();
      saveWorkspaceState();
    });

    document.getElementById('opt-style')?.addEventListener('change', (e) => {
      state.settings.style = e.target.value;
      saveWorkspaceState();
    });
    document.getElementById('opt-bg-removal')?.addEventListener('change', (e) => {
      state.settings.bg_removal = e.target.checked;
      saveWorkspaceState();
    });

    // Color presets & picker
    const colorInput = document.getElementById('opt-line-color');
    document.querySelectorAll('.color-preset-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.color-preset-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        const hex = btn.getAttribute('data-color-preset');
        state.settings.line_color = hex;
        if (colorInput) colorInput.value = hex;
        saveWorkspaceState();
      });
    });
    colorInput?.addEventListener('input', (e) => {
      document.querySelectorAll('.color-preset-btn').forEach((b) => b.classList.remove('active'));
      state.settings.line_color = e.target.value;
      saveWorkspaceState();
    });

    // Collapsible 2. AI Line Vector Settings column dropdown
    const settingsToggle = document.getElementById('ws-settings-toggle');
    const settingsBody = document.getElementById('ws-settings-body');
    const settingsChevron = document.getElementById('ws-settings-chevron');
    const applySettingsOpen = (open) => {
      settingsBody?.classList.toggle('hidden', !open);
      settingsChevron?.classList.toggle('rotate-180', open);
      settingsToggle?.setAttribute('aria-expanded', open ? 'true' : 'false');
    };
    applySettingsOpen(localStorage.getItem('stockline_ws_settings_open') === 'true');
    settingsToggle?.addEventListener('click', () => {
      const nextOpen = settingsBody?.classList.contains('hidden');
      applySettingsOpen(Boolean(nextOpen));
      try {
        localStorage.setItem('stockline_ws_settings_open', nextOpen ? 'true' : 'false');
      } catch {}
    });

    // Generate button
    document.getElementById('ws-generate-btn')?.addEventListener('click', startConversion);

    // View mode switcher
    document.querySelectorAll('.ws-mode-btn').forEach((btn) => {
      btn.addEventListener('click', () => applyViewMode(btn.getAttribute('data-view-mode')));
    });

    // Zoom controls
    const updateZoom = (val) => {
      state.zoom = Math.max(0.5, Math.min(3, val));
      const stage = document.getElementById('ws-zoom-stage');
      if (stage) stage.style.transform = `scale(${state.zoom})`;
      document.getElementById('ws-zoom-label').textContent = `${Math.round(state.zoom * 100)}%`;
    };
    document.getElementById('ws-zoom-in')?.addEventListener('click', () => updateZoom(state.zoom + 0.25));
    document.getElementById('ws-zoom-out')?.addEventListener('click', () => updateZoom(state.zoom - 0.25));
    document.getElementById('ws-zoom-reset')?.addEventListener('click', () => updateZoom(1));

    // Checkerboard toggle
    document.getElementById('ws-checker-toggle')?.addEventListener('click', (e) => {
      state.checkerboard = !state.checkerboard;
      const vp = document.getElementById('ws-viewport');
      vp?.classList.toggle('checkerboard-bg', state.checkerboard);
      e.currentTarget.classList.toggle('bg-indigo-500/10', state.checkerboard);
    });

    // Fullscreen modal
    const fsModal = document.getElementById('fullscreen-modal');
    document.getElementById('ws-fullscreen-btn')?.addEventListener('click', () => {
      const job = state.jobs.find((j) => j.uuid === state.activeJobUuid);
      if (!job?.svgContent) {
        showToast('Generate a vector first to preview full-screen.', 'warning');
        return;
      }
      document.getElementById('fullscreen-stage').innerHTML = job.svgContent;
      fsModal.classList.remove('hidden');
    });
    document.getElementById('close-fullscreen-btn')?.addEventListener('click', () => fsModal.classList.add('hidden'));
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') fsModal?.classList.add('hidden');
    });

    // Export buttons
    document.querySelectorAll('.ws-export-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const fmt = btn.getAttribute('data-export-fmt');
        if (!state.activeJobUuid) return;
        downloadFile(`/api/export/${state.activeJobUuid}/${fmt}`, `stockline-artwork.${fmt}`)
          .then(() => showToast(`Downloaded .${fmt.toUpperCase()} vector file!`, 'success'))
          .catch((err) => showToast(err.message, 'error'));
      });
    });

    document.getElementById('ws-copy-svg-btn')?.addEventListener('click', async () => {
      const job = state.jobs.find((j) => j.uuid === state.activeJobUuid);
      if (!job?.svgContent) return;
      await navigator.clipboard.writeText(job.svgContent);
      showToast('SVG vector path code copied to clipboard!', 'success');
    });

    document.getElementById('ws-download-zip-btn')?.addEventListener('click', () => {
      if (!state.activeBatchId) return;
      const fmt = document.getElementById('ws-zip-format').value || 'svg';
      downloadFile(`/api/export/batch/${state.activeBatchId}/zip?format=${fmt}`, `stockline-batch.zip`)
        .then(() => showToast('Batch ZIP archive downloaded!', 'success'))
        .catch((err) => showToast(err.message, 'error'));
    });

    document.getElementById('ws-save-project-btn')?.addEventListener('click', async () => {
      if (!state.activeJobUuid) return;
      try {
        const res = await request(`/api/dashboard/projects/${state.activeJobUuid}/save`, {
          method: 'POST',
          body: JSON.stringify({}),
        });
        const job = state.jobs.find((j) => j.uuid === state.activeJobUuid);
        if (job?.conversion) job.conversion.is_saved = res.is_saved;
        renderActiveJob();
        showToast(res.is_saved ? 'Saved to your Projects!' : 'Removed from Saved Projects.', 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    document.getElementById('ws-retrace-btn')?.addEventListener('click', retraceActiveJob);
    document.getElementById('ws-reset-files')?.addEventListener('click', resetUploadedFiles);
    document.getElementById('ws-history-all-dl')?.addEventListener('click', downloadAllHistory);
    document.getElementById('ws-refresh-history')?.addEventListener('click', clearAndRefreshHistory);

    syncSettingsUI();
    renderUploadQueue();
    restoreWorkspaceState();
    loadWorkspaceHistory();
  }

  window.StockLineWorkspace = {
    init: initWorkspace,
    uploadFiles,
    loadDemoAndConvert,
    openExistingConversion,
    initSliderDrag,
    loadWorkspaceHistory,
  };
})();
