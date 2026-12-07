(function () {
  const { request, downloadFile, showToast, formatBytes, escapeHtml } = window.StockLineAPI;
  let activeTab = 'analytics';

  const SETTING_META = {
    site_name: { label: 'Site Name', type: 'text', category: 'branding' },
    site_tagline: { label: 'Site Tagline', type: 'text', category: 'branding' },
    primary_accent: { label: 'Primary Accent Color', type: 'color', category: 'branding' },
    footer_text: { label: 'Footer Tagline', type: 'text', category: 'branding' },
    support_email: { label: 'Support Email', type: 'email', category: 'general' },
    maintenance_mode: { label: 'Maintenance Mode (Admin Only)', type: 'boolean', category: 'general' },
    allow_registration: { label: 'Allow New User Registration', type: 'boolean', category: 'general' },
    enable_guest_conversions: { label: 'Allow Guest Conversions', type: 'boolean', category: 'security' },
    api_rate_limit_per_min: { label: 'API Rate Limit (req/min)', type: 'number', category: 'security' },
    min_password_length: { label: 'Minimum Password Length', type: 'number', category: 'security' },
    opencv_enabled: { label: 'OpenCV Preprocessing Enabled', type: 'boolean', category: 'engine' },
    default_line_style: {
      label: 'Default Line Style',
      type: 'select',
      category: 'engine',
      options: ['stock_line', 'bw_line_art', 'clean_outline', 'minimal_line', 'smooth_contour', 'technical_line', 'stock_illustration'],
    },
    default_vector_mode: {
      label: 'Default Vector Output Mode',
      type: 'select',
      category: 'engine',
      options: ['stock_stroke_only', 'stock_line_only', 'color_vector', 'color_stroke', 'live_sketch'],
    },
    default_detail_level: { label: 'Default Detail Level', type: 'select', category: 'engine', options: ['low', 'medium', 'high', 'ultra'] },
    default_smoothing: { label: 'Default Smoothing', type: 'select', category: 'engine', options: ['low', 'medium', 'high', 'ultra'] },
    max_concurrent_jobs: { label: 'Max Concurrent Jobs', type: 'number', category: 'engine' },
    default_currency: { label: 'Default Billing Currency', type: 'select', category: 'payment', options: ['USD', 'BDT', 'EUR', 'GBP', 'INR', 'PKR', 'SAR', 'AED', 'MYR', 'IDR', 'CAD', 'AUD', 'JPY'] },
    tax_rate_percent: { label: 'Tax / VAT Rate (%)', type: 'number', category: 'payment' },
    invoice_prefix: { label: 'Invoice Number Prefix', type: 'text', category: 'payment' },
    billing_enabled: { label: 'Billing & Subscriptions Enabled', type: 'boolean', category: 'payment' },
    show_pricing_section: { label: 'Show Pricing Section on Site', type: 'boolean', category: 'payment' },
    free_trial_days: { label: 'Free Trial Days', type: 'number', category: 'payment' },
    allow_manual_payments: { label: 'Allow Manual / Bank Payments', type: 'boolean', category: 'payment' },
    enable_ads: { label: 'Enable Sponsored Ad Slots', type: 'boolean', category: 'monetization' },
    guest_daily_limit: { label: 'Guest Conversion Limit', type: 'number', category: 'limits' },
    max_upload_size_mb: { label: 'Max Upload File Size (MB)', type: 'number', category: 'limits' },
    max_batch_files: { label: 'Max Batch Files per Upload', type: 'number', category: 'limits' },
    temp_file_ttl_hours: { label: 'Temp File Retention (Hours)', type: 'number', category: 'limits' },
    auto_cleanup_enabled: { label: 'Auto Cleanup Expired Files', type: 'boolean', category: 'limits' },
  };

  function statusBadge(status) {
    const map = {
      active: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400',
      paid: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400',
      completed: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400',
      resolved: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400',
      pending: 'bg-amber-500/15 text-amber-600 dark:text-amber-400',
      in_progress: 'bg-amber-500/15 text-amber-600 dark:text-amber-400',
      queued: 'bg-amber-500/15 text-amber-600 dark:text-amber-400',
      processing: 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-400',
      open: 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-400',
      suspended: 'bg-red-500/15 text-red-500',
      failed: 'bg-red-500/15 text-red-500',
      refunded: 'bg-slate-500/15 text-slate-600 dark:text-slate-300',
      closed: 'bg-slate-500/15 text-slate-600 dark:text-slate-300',
    };
    const cls = map[status] || 'bg-gray-500/15 text-muted';
    return `<span class="px-2 py-0.5 rounded-full text-[10px] font-semibold ${cls}">${escapeHtml(status)}</span>`;
  }

  function renderSettingControl(s) {
    const meta = SETTING_META[s.setting_key] || { label: s.setting_key, type: 'text' };
    const key = escapeHtml(s.setting_key);
    const val = String(s.setting_value ?? '');

    if (meta.type === 'boolean') {
      const checked = val === 'true' || val === '1';
      return `
        <div class="flex items-center justify-between gap-3 p-3 rounded-xl surface-subtle">
          <div>
            <div class="font-semibold text-xs">${escapeHtml(meta.label)}</div>
            <div class="text-[10px] text-muted font-mono">${key}</div>
          </div>
          <label class="relative inline-flex items-center cursor-pointer shrink-0">
            <input type="checkbox" data-setting-key="${key}" data-setting-type="boolean" ${checked ? 'checked' : ''} class="sr-only peer" />
            <div class="w-10 h-5 bg-gray-300 dark:bg-gray-700 rounded-full peer peer-checked:bg-indigo-600 after:content-[''] after:absolute after:top-0.5 after:left-0.5 after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:after:translate-x-5"></div>
          </label>
        </div>`;
    }

    if (meta.type === 'select') {
      return `
        <div>
          <label class="block font-semibold mb-1">${escapeHtml(meta.label)} <span class="text-[10px] font-normal text-muted">(${key})</span></label>
          <select data-setting-key="${key}" class="w-full rounded-xl border border-gray-300 dark:border-gray-700 bg-transparent px-3 py-2 text-xs">
            ${meta.options.map((opt) => `<option value="${escapeHtml(opt)}" ${val === opt ? 'selected' : ''}>${escapeHtml(opt)}</option>`).join('')}
          </select>
        </div>`;
    }

    if (meta.type === 'color') {
      return `
        <div>
          <label class="block font-semibold mb-1">${escapeHtml(meta.label)} <span class="text-[10px] font-normal text-muted">(${key})</span></label>
          <div class="flex items-center gap-2">
            <input type="color" value="${escapeHtml(val || '#6366f1')}" oninput="this.nextElementSibling.value = this.value" class="w-10 h-9 rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent cursor-pointer" />
            <input type="text" data-setting-key="${key}" value="${escapeHtml(val)}" oninput="this.previousElementSibling.value = this.value" class="flex-1 rounded-xl border border-gray-300 dark:border-gray-700 bg-transparent px-3 py-2 text-xs font-mono" />
          </div>
        </div>`;
    }

    const inpType = meta.type === 'number' ? 'number' : meta.type === 'email' ? 'email' : 'text';
    return `
      <div>
        <label class="block font-semibold mb-1">${escapeHtml(meta.label)} <span class="text-[10px] font-normal text-muted">(${key})</span></label>
        <input type="${inpType}" data-setting-key="${key}" value="${escapeHtml(val)}" class="w-full rounded-xl border border-gray-300 dark:border-gray-700 bg-transparent px-3 py-2 text-xs" />
      </div>`;
  }

  function collectSettingsPayload(container) {
    const payload = {};
    container.querySelectorAll('[data-setting-key]').forEach((el) => {
      const k = el.getAttribute('data-setting-key');
      if (el.getAttribute('data-setting-type') === 'boolean') {
        payload[k] = el.checked ? 'true' : 'false';
      } else {
        payload[k] = el.value;
      }
    });
    return payload;
  }

  function initialsOf(nameOrEmail) {
    const clean = String(nameOrEmail || 'U').trim();
    const parts = clean.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
    return clean.slice(0, 2).toUpperCase();
  }

  function updateSidebarBadges(k) {
    if (!k) return;
    const setBadge = (id, count) => {
      const el = document.getElementById(id);
      if (!el) return;
      const n = Number(count || 0);
      el.textContent = n;
      el.classList.toggle('hidden', n <= 0);
    };
    setBadge('admin-badge-users', k.total_users);
    setBadge('admin-badge-payments', k.total_transactions);
    setBadge('admin-badge-tickets', k.open_tickets);
  }

  function setNavActive(tab) {
    activeTab = tab;
    document.querySelectorAll('.admin-nav-btn').forEach((btn) => {
      const isMe = btn.getAttribute('data-admin-tab') === tab;
      btn.classList.toggle('is-active', isMe);
    });
  }

  function renderPanelHeader(title, subtitle, iconPath, actionsHtml = '') {
    return `
      <div class="admin-panel-header">
        <div class="flex items-center gap-3.5">
          <div class="w-10 h-10 rounded-xl bg-indigo-500/12 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
            <svg class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="${iconPath}"/></svg>
          </div>
          <div>
            <h2 class="text-lg font-extrabold tracking-tight leading-snug">${title}</h2>
            <p class="text-xs text-muted">${subtitle}</p>
          </div>
        </div>
        ${actionsHtml ? `<div class="flex flex-wrap items-center gap-2">${actionsHtml}</div>` : ''}
      </div>`;
  }

  function renderSvgDonut(rows, labelKey, valueKey, emptyMsg) {
    const palette = ['#6366f1', '#10b981', '#8b5cf6', '#0ea5e9', '#f59e0b', '#ec4899'];
    const valid = (rows || []).filter((r) => Number(r[valueKey] || 0) > 0);
    const total = valid.reduce((sum, r) => sum + Number(r[valueKey] || 0), 0);
    if (!valid.length || total <= 0) {
      return `<div class="text-xs text-muted py-6 text-center">${emptyMsg}</div>`;
    }
    const r = 34;
    const circ = 2 * Math.PI * r;
    let offset = 0;
    const segments = valid
      .map((item, i) => {
        const val = Number(item[valueKey] || 0);
        const len = (val / total) * circ;
        const color = palette[i % palette.length];
        const seg = `<circle cx="44" cy="44" r="${r}" fill="none" stroke="${color}" stroke-width="11" stroke-dasharray="${len.toFixed(2)} ${(circ - len).toFixed(2)}" stroke-dashoffset="${(-offset).toFixed(2)}" stroke-linecap="butt" />`;
        offset += len;
        return seg;
      })
      .join('');

    const legend = valid
      .map((item, i) => {
        const val = Number(item[valueKey] || 0);
        const pct = Math.round((val / total) * 100);
        return `
          <div class="flex items-center justify-between gap-2 text-xs">
            <span class="inline-flex items-center gap-1.5 truncate"><span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${palette[i % palette.length]}"></span><span class="truncate">${escapeHtml(item[labelKey])}</span></span>
            <span class="font-bold tabular-nums shrink-0">${val} <span class="text-muted font-normal">(${pct}%)</span></span>
          </div>`;
      })
      .join('');

    return `
      <div class="flex items-center gap-4">
        <div class="relative w-24 h-24 shrink-0">
          <svg viewBox="0 0 88 88" class="w-full h-full -rotate-90">
            <circle cx="44" cy="44" r="${r}" fill="none" stroke="currentColor" class="text-gray-200 dark:text-gray-800" stroke-width="11" />
            ${segments}
          </svg>
          <div class="absolute inset-0 flex flex-col items-center justify-center">
            <span class="text-sm font-extrabold tabular-nums">${total}</span>
            <span class="text-[9px] uppercase tracking-wider text-muted">Total</span>
          </div>
        </div>
        <div class="flex-1 min-w-0 space-y-1.5">${legend}</div>
      </div>`;
  }

  async function loadAdminTab(tab = activeTab) {
    const user = window.StockLineApp?.getUser();
    const authCard = document.getElementById('admin-auth-required');
    const adminContent = document.getElementById('admin-content');
    const authMsg = document.getElementById('admin-auth-msg');
    const sidebarRole = document.getElementById('admin-sidebar-role');

    if (!user || user.role !== 'admin') {
      authCard?.classList.remove('hidden');
      adminContent?.classList.add('hidden');
      if (authMsg) {
        authMsg.textContent = user
          ? `Signed in as ${user.email} (${user.role}). Administrator privileges are required.`
          : 'Sign in with an administrator account to access user control, payments, and system settings.';
      }
      return;
    }

    if (sidebarRole) {
      sidebarRole.textContent = user.name || user.email;
    }

    authCard?.classList.add('hidden');
    adminContent?.classList.remove('hidden');

    setNavActive(tab);
    const panel = document.getElementById('admin-panel-content');
    if (!panel) return;
    panel.innerHTML = '<div class="surface-card p-6 text-xs text-muted">Loading...</div>';

    try {
      if (tab === 'analytics') return await renderAnalytics(panel);
      if (tab === 'users') return await renderUsers(panel);
      if (tab === 'payments') return await renderPaymentsLedger(panel);
      if (tab === 'gateways') return await renderGateways(panel);
      if (tab === 'plans') return await renderPlans(panel);
      if (tab === 'conversions') return await renderConversions(panel);
      if (tab === 'uploads') return await renderUploads(panel);
      if (tab === 'support') return await renderSupportTickets(panel);
      if (tab === 'appearance') return await renderAppearance(panel);
      if (tab === 'settings') return await renderAllSettings(panel);
      if (tab === 'artboard') return await renderArtboardSettings(panel);
      if (tab === 'limits') return await renderLimits(panel);
      if (tab === 'ai') return await renderAiConfigs(panel);
      if (tab === 'ads') return await renderAds(panel);
      if (tab === 'reports') return await renderReports(panel);
      if (tab === 'account') return await renderAdminAccount(panel);
    } catch (err) {
      panel.innerHTML = `<div class="surface-card p-6 text-xs text-red-500">${escapeHtml(err.message)}</div>`;
    }
  }

  // ==================== 1. ANALYTICS ====================
  async function renderAnalytics(panel) {
    const data = await request('/api/admin/analytics');
    const k = data.kpis;
    updateSidebarBadges(k);

    const kpiCards = [
      { label: 'Total Users', sub: `${k.active_users} active accounts`, val: k.total_users, accent: 'linear-gradient(90deg,#6366f1,#818cf8)', color: 'text-indigo-600 dark:text-indigo-400', bg: 'bg-indigo-500/12', icon: 'M17 20h5v-2a4 4 0 00-5-3.87M9 20H4v-2a4 4 0 015-3.87m6-5.13a4 4 0 11-8 0 4 4 0 018 0z' },
      { label: 'Collected Revenue', sub: `${k.total_transactions || 0} recorded invoices`, val: `$${k.total_paid_revenue || 0}`, accent: 'linear-gradient(90deg,#10b981,#34d399)', color: 'text-emerald-600 dark:text-emerald-400', bg: 'bg-emerald-500/12', icon: 'M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8V7m0 10v1m9-6a9 9 0 11-18 0 9 9 0 0118 0z' },
      { label: 'Estimated MRR', sub: 'Recurring plan value', val: `$${k.estimated_mrr}`, accent: 'linear-gradient(90deg,#8b5cf6,#a78bfa)', color: 'text-violet-600 dark:text-violet-400', bg: 'bg-violet-500/12', icon: 'M13 7h8m0 0v8m0-8l-8 8-4-4-6 6' },
      { label: 'Total Conversions', sub: `${k.completed_conversions} ok • ${k.failed_conversions} failed`, val: k.total_conversions, accent: 'linear-gradient(90deg,#0ea5e9,#38bdf8)', color: 'text-sky-600 dark:text-sky-400', bg: 'bg-sky-500/12', icon: 'M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14' },
    ];

    const subTelemetry = [
      { label: 'Vector Downloads', val: k.total_downloads, sub: 'SVG • EPS • PDF • DXF' },
      { label: 'Active Queue', val: k.active_queue, sub: 'Background workers' },
      { label: 'Avg Trace Speed', val: `${k.avg_processing_ms} ms`, sub: 'OpenCV + Potrace' },
      { label: 'Disk / Tickets', val: `${k.storage_mb} MB`, sub: `${k.open_tickets || 0} open support` },
    ];

    const renderBars = (rows, labelKey, countKey, colorClass, emptyMsg) => {
      const maxVal = Math.max(1, ...(rows || []).map((r) => Number(r[countKey] || 0)));
      if (!rows || !rows.length) return `<div class="text-xs text-muted py-4 text-center">${emptyMsg}</div>`;
      return rows
        .map((r) => {
          const val = Number(r[countKey] || 0);
          const pct = Math.max(4, Math.round((val / maxVal) * 100));
          return `
            <div class="space-y-1">
              <div class="flex justify-between text-xs"><span class="font-medium truncate">${escapeHtml(r[labelKey])}</span><span class="font-bold tabular-nums">${val}</span></div>
              <div class="admin-bar-track"><div class="admin-bar-fill ${colorClass}" style="width: ${pct}%;"></div></div>
            </div>`;
        })
        .join('');
    };

    panel.innerHTML = `
      ${renderPanelHeader(
        'Analytics Overview',
        'Real-time platform metrics across users, billing revenue, vector conversions, and storage.',
        'M3 13h4v8H3v-8zm7-6h4v14h-4V7zm7-4h4v18h-4V3z',
        `<button type="button" data-jump-tab="users" class="px-3 py-1.5 rounded-xl border border-gray-200 dark:border-gray-700 text-xs font-semibold hover:border-indigo-500 transition">Users</button>
         <button type="button" data-jump-tab="account" class="px-3 py-1.5 rounded-xl border border-gray-200 dark:border-gray-700 text-xs font-semibold hover:border-indigo-500 transition">Admin Account</button>
         <button type="button" data-jump-tab="payments" class="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition">Payments</button>`
      )}

      <div class="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
        ${kpiCards
          .map(
            (c) => `
          <div class="admin-kpi-card p-4" style="--kpi-accent: ${c.accent}">
            <div class="flex items-start justify-between gap-3">
              <div>
                <div class="text-[11px] font-bold uppercase tracking-wider text-muted">${c.label}</div>
                <div class="text-2xl font-extrabold mt-1 tabular-nums">${c.val}</div>
                <div class="text-[11px] text-muted mt-1">${c.sub}</div>
              </div>
              <div class="w-10 h-10 rounded-xl ${c.bg} ${c.color} flex items-center justify-center shrink-0">
                <svg class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="${c.icon}"/></svg>
              </div>
            </div>
          </div>`
          )
          .join('')}
      </div>

      <div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
        ${subTelemetry
          .map(
            (t) => `
          <div class="surface-card px-4 py-3 flex items-center justify-between gap-2">
            <div>
              <div class="text-[11px] text-muted font-medium">${t.label}</div>
              <div class="text-lg font-extrabold tabular-nums mt-0.5">${t.val}</div>
            </div>
            <span class="text-[10px] font-semibold px-2 py-0.5 rounded-lg surface-subtle text-muted">${t.sub}</span>
          </div>`
          )
          .join('')}
      </div>

      <div class="grid md:grid-cols-3 gap-4">
        <div class="surface-card p-5 space-y-3">
          <div class="flex items-center justify-between">
            <h3 class="font-bold text-sm">Plan Distribution</h3>
            <span class="text-[10px] font-semibold uppercase tracking-wider text-muted">Users</span>
          </div>
          ${renderSvgDonut(data.planDistribution, 'name', 'subscribers', 'No plans')}
        </div>
        <div class="surface-card p-5 space-y-3">
          <div class="flex items-center justify-between">
            <h3 class="font-bold text-sm">Export Formats</h3>
            <span class="text-[10px] font-semibold uppercase tracking-wider text-muted">Downloads</span>
          </div>
          ${renderSvgDonut(data.formatBreakdown, 'format', 'cnt', 'No downloads yet')}
        </div>
        <div class="surface-card p-5 space-y-3">
          <div class="flex items-center justify-between">
            <h3 class="font-bold text-sm">Tracing Styles</h3>
            <span class="text-[10px] font-semibold uppercase tracking-wider text-muted">Jobs</span>
          </div>
          <div class="space-y-2.5">
            ${renderBars(data.styleBreakdown, 'style', 'cnt', 'bg-gradient-to-r from-sky-500 to-indigo-500', 'No conversions yet')}
          </div>
        </div>
      </div>

      <div class="grid md:grid-cols-2 gap-4">
        <div class="surface-card p-5">
          <div class="flex items-center justify-between mb-3">
            <h3 class="font-bold text-sm">Recent Users</h3>
            <button type="button" data-jump-tab="users" class="text-xs text-indigo-600 dark:text-indigo-400 font-semibold hover:underline">Manage All →</button>
          </div>
          <div class="space-y-2 text-xs">
            ${(data.recentUsers || [])
              .map(
                (u) => `
              <div class="flex items-center justify-between p-2.5 rounded-xl surface-subtle">
                <div class="flex items-center gap-2.5 min-w-0">
                  <div class="w-8 h-8 rounded-full bg-indigo-600/15 text-indigo-600 dark:text-indigo-400 font-bold text-[11px] flex items-center justify-center shrink-0">${escapeHtml(initialsOf(u.name))}</div>
                  <div class="min-w-0">
                    <div class="font-semibold truncate">${escapeHtml(u.name)}</div>
                    <div class="text-[11px] text-muted truncate">${escapeHtml(u.email)}</div>
                  </div>
                </div>
                <div class="flex items-center gap-1.5 shrink-0"><span class="text-[11px] text-muted">${escapeHtml(u.plan_name)}</span>${statusBadge(u.status)}</div>
              </div>`
              )
              .join('') || '<div class="text-muted">No users</div>'}
          </div>
        </div>
        <div class="surface-card p-5">
          <div class="flex items-center justify-between mb-3">
            <h3 class="font-bold text-sm">Recent Payments</h3>
            <button type="button" data-jump-tab="payments" class="text-xs text-indigo-600 dark:text-indigo-400 font-semibold hover:underline">Manage Payments →</button>
          </div>
          <div class="space-y-2 text-xs">
            ${(data.recentPayments || [])
              .map(
                (p) => `
              <div class="flex items-center justify-between p-2.5 rounded-xl surface-subtle">
                <div class="min-w-0">
                  <div class="font-semibold truncate"><span class="font-mono text-indigo-600 dark:text-indigo-400">${escapeHtml(p.invoice_number)}</span> • ${escapeHtml(p.user_email)}</div>
                  <div class="text-[11px] text-muted">${escapeHtml(p.plan_name)} • <span class="uppercase">${escapeHtml(p.gateway_key)}</span></div>
                </div>
                <div class="flex items-center gap-2 shrink-0"><span class="font-bold tabular-nums">$${Number(p.amount).toFixed(2)}</span>${statusBadge(p.status)}</div>
              </div>`
              )
              .join('') || '<div class="text-muted">No payments yet</div>'}
          </div>
        </div>
      </div>`;

    panel.querySelectorAll('[data-jump-tab]').forEach((b) => {
      b.addEventListener('click', () => loadAdminTab(b.getAttribute('data-jump-tab')));
    });
  }

  // ==================== 2. USERS MANAGEMENT ====================
  let userFilters = { search: '', role: '', status: '', plan_id: '' };

  async function renderUsers(panel) {
    const qs = new URLSearchParams();
    if (userFilters.search) qs.set('search', userFilters.search);
    if (userFilters.role) qs.set('role', userFilters.role);
    if (userFilters.status) qs.set('status', userFilters.status);
    if (userFilters.plan_id) qs.set('plan_id', userFilters.plan_id);

    const [{ users }, { plans }] = await Promise.all([
      request(`/api/admin/users?${qs.toString()}`),
      request('/api/admin/plans'),
    ]);

    panel.innerHTML = `
      ${renderPanelHeader(
        `User &amp; Role Management (${users.length})`,
        'Create users or admins, assign subscription plans, reset passwords, adjust monthly credits, or suspend accounts.',
        'M17 20h5v-2a4 4 0 00-5-3.87M9 20H4v-2a4 4 0 015-3.87m6-5.13a4 4 0 11-8 0 4 4 0 018 0zm6 2a3 3 0 11-6 0 3 3 0 016 0z',
        `<button id="toggle-create-user-btn" type="button" class="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shadow-sm shadow-indigo-600/20 transition">+ Create User / Admin</button>`
      )}

      <div class="surface-card p-5 space-y-4">

        <form id="admin-create-user-form" class="hidden p-4 rounded-xl surface-subtle space-y-3 text-xs border border-indigo-500/20">
          <div class="font-bold text-sm">Create New Account</div>
          <div class="grid sm:grid-cols-3 gap-3">
            <input name="name" required placeholder="Full Name" class="rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5" />
            <input name="email" type="email" required placeholder="user@studio.com" class="rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5" />
            <input name="password" type="password" required minlength="6" placeholder="Password (min 6 chars)" class="rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5" />
          </div>
          <div class="grid sm:grid-cols-4 gap-3">
            <select name="role" class="rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5">
              <option value="user">Role: User</option>
              <option value="admin">Role: Admin</option>
            </select>
            <select name="plan_id" class="rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5">
              ${plans.map((p) => `<option value="${p.id}">Plan: ${escapeHtml(p.name)}</option>`).join('')}
            </select>
            <select name="status" class="rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5">
              <option value="active">Status: Active</option>
              <option value="suspended">Status: Suspended</option>
            </select>
            <button type="submit" class="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold">Create Account</button>
          </div>
        </form>

        <div class="grid sm:grid-cols-4 gap-2.5 text-xs">
          <input id="uf-search" value="${escapeHtml(userFilters.search)}" placeholder="Search name or email..." class="rounded-xl border border-gray-300 dark:border-gray-700 bg-transparent px-3 py-1.5" />
          <select id="uf-role" class="rounded-xl border border-gray-300 dark:border-gray-700 bg-transparent px-3 py-1.5">
            <option value="">All Roles</option>
            <option value="user" ${userFilters.role === 'user' ? 'selected' : ''}>User</option>
            <option value="admin" ${userFilters.role === 'admin' ? 'selected' : ''}>Admin</option>
          </select>
          <select id="uf-status" class="rounded-xl border border-gray-300 dark:border-gray-700 bg-transparent px-3 py-1.5">
            <option value="">All Statuses</option>
            <option value="active" ${userFilters.status === 'active' ? 'selected' : ''}>Active</option>
            <option value="suspended" ${userFilters.status === 'suspended' ? 'selected' : ''}>Suspended</option>
          </select>
          <select id="uf-plan" class="rounded-xl border border-gray-300 dark:border-gray-700 bg-transparent px-3 py-1.5">
            <option value="">All Plans</option>
            ${plans.map((p) => `<option value="${p.id}" ${String(userFilters.plan_id) === String(p.id) ? 'selected' : ''}>${escapeHtml(p.name)}</option>`).join('')}
          </select>
        </div>

        <div class="overflow-x-auto rounded-xl border border-gray-200 dark:border-gray-800">
          <table class="admin-table w-full text-left text-xs">
            <thead class="border-b border-gray-200 dark:border-gray-800 text-muted">
              <tr>
                <th class="py-2 pr-3">User</th>
                <th class="py-2 px-2">Role</th>
                <th class="py-2 px-2">Plan</th>
                <th class="py-2 px-2">Status</th>
                <th class="py-2 px-2">Credits / Usage</th>
                <th class="py-2 pl-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-gray-200 dark:divide-gray-800">
              ${users
                .map(
                  (u) => {
                    const pct = u.monthly_conversions > 0 ? Math.min(100, Math.round((u.credits_used_month / u.monthly_conversions) * 100)) : 0;
                    return `
                <tr>
                  <td class="py-2.5 pr-3">
                    <div class="flex items-center gap-2.5">
                      <div class="w-8 h-8 rounded-full bg-indigo-600/15 text-indigo-600 dark:text-indigo-400 font-bold text-[11px] flex items-center justify-center shrink-0">${escapeHtml(initialsOf(u.name))}</div>
                      <div>
                        <div class="font-semibold">${escapeHtml(u.name)}</div>
                        <div class="text-[11px] text-muted">${escapeHtml(u.email)}</div>
                      </div>
                    </div>
                  </td>
                  <td class="py-2.5 px-2">
                    <select data-u-role="${u.id}" class="rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2 py-1 text-xs">
                      <option value="user" ${u.role === 'user' ? 'selected' : ''}>user</option>
                      <option value="admin" ${u.role === 'admin' ? 'selected' : ''}>admin</option>
                    </select>
                  </td>
                  <td class="py-2.5 px-2">
                    <select data-u-plan="${u.id}" class="rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2 py-1 text-xs">
                      ${plans.map((p) => `<option value="${p.id}" ${u.plan_id === p.id ? 'selected' : ''}>${escapeHtml(p.name)}</option>`).join('')}
                    </select>
                  </td>
                  <td class="py-2.5 px-2">${statusBadge(u.status)}</td>
                  <td class="py-2.5 px-2 min-w-[120px]">
                    <div class="flex justify-between text-[11px] font-semibold"><span>${u.credits_used_month} / ${u.monthly_conversions}</span><span class="text-muted">${pct}%</span></div>
                    <div class="admin-bar-track my-1"><div class="admin-bar-fill bg-indigo-500" style="width: ${pct}%;"></div></div>
                    <div class="text-[10px] text-muted">${u.total_conversions} conv • ${u.total_downloads} dl</div>
                  </td>
                  <td class="py-2.5 pl-2 text-right whitespace-nowrap space-x-1">
                    <button data-u-edit="${u.id}" class="px-2 py-1 rounded-lg bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 font-semibold">Edit</button>
                    <button data-u-toggle="${u.id}" data-cur="${u.status}" class="px-2 py-1 rounded-lg border border-gray-300 dark:border-gray-700">${u.status === 'active' ? 'Suspend' : 'Activate'}</button>
                    <button data-u-reset="${u.id}" class="px-2 py-1 rounded-lg border border-gray-300 dark:border-gray-700">Reset Credits</button>
                    <button data-u-del="${u.id}" class="px-2 py-1 rounded-lg text-red-500 hover:bg-red-500/10">Delete</button>
                  </td>
                </tr>`;
                  }
                )
                .join('') || '<tr><td colspan="6" class="py-6 text-center text-muted">No matching users found.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>

      <div id="admin-edit-user-card" class="hidden surface-card p-5 space-y-3 text-xs border border-indigo-500/30"></div>`;

    document.getElementById('toggle-create-user-btn')?.addEventListener('click', () => {
      document.getElementById('admin-create-user-form')?.classList.toggle('hidden');
    });

    document.getElementById('admin-create-user-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const fd = new FormData(e.target);
        await request('/api/admin/users', { method: 'POST', body: JSON.stringify(Object.fromEntries(fd.entries())) });
        showToast('Account created!', 'success');
        loadAdminTab('users');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    const applyFilter = () => {
      userFilters = {
        search: document.getElementById('uf-search')?.value || '',
        role: document.getElementById('uf-role')?.value || '',
        status: document.getElementById('uf-status')?.value || '',
        plan_id: document.getElementById('uf-plan')?.value || '',
      };
      loadAdminTab('users');
    };
    document.getElementById('uf-search')?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') applyFilter();
    });
    ['uf-role', 'uf-status', 'uf-plan'].forEach((id) => {
      document.getElementById(id)?.addEventListener('change', applyFilter);
    });

    panel.querySelectorAll('[data-u-role]').forEach((sel) => {
      sel.addEventListener('change', async () => {
        try {
          await request(`/api/admin/users/${sel.getAttribute('data-u-role')}`, {
            method: 'PATCH',
            body: JSON.stringify({ role: sel.value }),
          });
          showToast('User role updated.', 'success');
        } catch (err) {
          showToast(err.message, 'error');
          loadAdminTab('users');
        }
      });
    });

    panel.querySelectorAll('[data-u-plan]').forEach((sel) => {
      sel.addEventListener('change', async () => {
        try {
          await request(`/api/admin/users/${sel.getAttribute('data-u-plan')}`, {
            method: 'PATCH',
            body: JSON.stringify({ plan_id: Number(sel.value) }),
          });
          showToast('User plan updated.', 'success');
          loadAdminTab('users');
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });

    panel.querySelectorAll('[data-u-toggle]').forEach((b) => {
      b.addEventListener('click', async () => {
        try {
          const next = b.getAttribute('data-cur') === 'active' ? 'suspended' : 'active';
          await request(`/api/admin/users/${b.getAttribute('data-u-toggle')}`, {
            method: 'PATCH',
            body: JSON.stringify({ status: next }),
          });
          loadAdminTab('users');
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });

    panel.querySelectorAll('[data-u-reset]').forEach((b) => {
      b.addEventListener('click', async () => {
        await request(`/api/admin/users/${b.getAttribute('data-u-reset')}`, {
          method: 'PATCH',
          body: JSON.stringify({ reset_credits: true }),
        });
        showToast('Monthly credits reset to 0.', 'success');
        loadAdminTab('users');
      });
    });

    panel.querySelectorAll('[data-u-del]').forEach((b) => {
      b.addEventListener('click', async () => {
        try {
          await request(`/api/admin/users/${b.getAttribute('data-u-del')}`, { method: 'DELETE' });
          showToast('User deleted.', 'info');
          loadAdminTab('users');
        } catch (e) {
          showToast(e.message, 'error');
        }
      });
    });

    panel.querySelectorAll('[data-u-edit]').forEach((b) => {
      b.addEventListener('click', () => {
        const uid = Number(b.getAttribute('data-u-edit'));
        const u = users.find((x) => x.id === uid);
        if (!u) return;
        const card = document.getElementById('admin-edit-user-card');
        card.classList.remove('hidden');
        card.innerHTML = `
          <div class="flex items-center justify-between">
            <h4 class="font-bold text-sm">Edit User #${u.id}: ${escapeHtml(u.name)}</h4>
            <button id="close-edit-user" type="button" class="text-muted hover:underline">Close</button>
          </div>
          <form id="admin-edit-user-form" class="space-y-3">
            <div class="grid sm:grid-cols-3 gap-3">
              <div><label class="block text-muted mb-1">Full Name</label><input name="name" value="${escapeHtml(u.name)}" class="w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5" /></div>
              <div><label class="block text-muted mb-1">Email</label><input name="email" type="email" value="${escapeHtml(u.email)}" class="w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5" /></div>
              <div><label class="block text-muted mb-1">Set New Password (optional)</label><input name="new_password" type="password" placeholder="Leave blank to keep" class="w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5" /></div>
            </div>
            <div class="grid sm:grid-cols-4 gap-3">
              <div><label class="block text-muted mb-1">Role</label><select name="role" class="w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5"><option value="user" ${u.role === 'user' ? 'selected' : ''}>user</option><option value="admin" ${u.role === 'admin' ? 'selected' : ''}>admin</option></select></div>
              <div><label class="block text-muted mb-1">Status</label><select name="status" class="w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5"><option value="active" ${u.status === 'active' ? 'selected' : ''}>active</option><option value="suspended" ${u.status === 'suspended' ? 'selected' : ''}>suspended</option></select></div>
              <div><label class="block text-muted mb-1">Plan</label><select name="plan_id" class="w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5">${plans.map((p) => `<option value="${p.id}" ${u.plan_id === p.id ? 'selected' : ''}>${escapeHtml(p.name)}</option>`).join('')}</select></div>
              <div><label class="block text-muted mb-1">Credits Used This Month</label><input name="credits_used_month" type="number" min="0" value="${u.credits_used_month}" class="w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5" /></div>
            </div>
            <div class="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div class="text-[11px] text-muted font-mono">API Token: ${escapeHtml(u.api_token || 'none')}</div>
              <div class="flex gap-2">
                <button id="regen-u-token" type="button" class="px-3 py-1.5 rounded-lg border border-gray-300 dark:border-gray-700 font-semibold">Regenerate Token</button>
                <button type="submit" class="px-4 py-1.5 rounded-lg bg-indigo-600 text-white font-semibold">Save User Changes</button>
              </div>
            </div>
          </form>`;

        card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        document.getElementById('close-edit-user')?.addEventListener('click', () => card.classList.add('hidden'));
        document.getElementById('regen-u-token')?.addEventListener('click', async () => {
          await request(`/api/admin/users/${u.id}`, { method: 'PATCH', body: JSON.stringify({ regenerate_token: true }) });
          showToast('User API token regenerated.', 'success');
          loadAdminTab('users');
        });
        document.getElementById('admin-edit-user-form')?.addEventListener('submit', async (e) => {
          e.preventDefault();
          try {
            const fd = new FormData(e.target);
            const body = Object.fromEntries(fd.entries());
            body.plan_id = Number(body.plan_id);
            body.credits_used_month = Number(body.credits_used_month);
            if (!body.new_password) delete body.new_password;
            await request(`/api/admin/users/${u.id}`, { method: 'PATCH', body: JSON.stringify(body) });
            showToast('User updated!', 'success');
            loadAdminTab('users');
          } catch (err) {
            showToast(err.message, 'error');
          }
        });
      });
    });
  }

  // ==================== 3. PAYMENTS & INVOICES ====================
  let paymentFilters = { status: '', search: '' };

  async function renderPaymentsLedger(panel) {
    const qs = new URLSearchParams();
    if (paymentFilters.status) qs.set('status', paymentFilters.status);
    if (paymentFilters.search) qs.set('search', paymentFilters.search);

    const [payData, { users }, { plans }, { settings }] = await Promise.all([
      request(`/api/admin/payments?${qs.toString()}`),
      request('/api/admin/users'),
      request('/api/admin/plans'),
      request('/api/admin/settings'),
    ]);

    const s = payData.summary || {};
    const paySettings = settings.filter((x) => x.category === 'payment');

    panel.innerHTML = `
      ${renderPanelHeader(
        'Payments &amp; Billing Ledger',
        'Record manual or bank payments, manage invoice statuses, issue refunds, and configure billing settings.',
        'M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z',
        `<button id="export-payments-csv" type="button" class="px-3 py-1.5 rounded-xl border border-gray-300 dark:border-gray-700 text-xs font-semibold hover:bg-gray-100 dark:hover:bg-gray-800 transition">Export CSV</button>
         <button id="toggle-new-payment-btn" type="button" class="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shadow-sm shadow-indigo-600/20 transition">+ Record Payment</button>`
      )}

      <div class="grid sm:grid-cols-4 gap-4">
        <div class="admin-kpi-card p-4" style="--kpi-accent: linear-gradient(90deg,#10b981,#34d399)"><div class="text-[11px] font-bold uppercase tracking-wider text-muted">Paid Revenue</div><div class="text-2xl font-extrabold mt-1 text-emerald-600 tabular-nums">$${s.total_paid || 0}</div></div>
        <div class="admin-kpi-card p-4" style="--kpi-accent: linear-gradient(90deg,#f59e0b,#fbbf24)"><div class="text-[11px] font-bold uppercase tracking-wider text-muted">Pending</div><div class="text-2xl font-extrabold mt-1 text-amber-500 tabular-nums">$${s.total_pending || 0}</div></div>
        <div class="admin-kpi-card p-4" style="--kpi-accent: linear-gradient(90deg,#64748b,#94a3b8)"><div class="text-[11px] font-bold uppercase tracking-wider text-muted">Refunded</div><div class="text-2xl font-extrabold mt-1 tabular-nums">$${s.total_refunded || 0}</div></div>
        <div class="admin-kpi-card p-4" style="--kpi-accent: linear-gradient(90deg,#6366f1,#8b5cf6)"><div class="text-[11px] font-bold uppercase tracking-wider text-muted">Transactions</div><div class="text-2xl font-extrabold mt-1 tabular-nums">${s.total_count || 0}</div></div>
      </div>

      <div class="surface-card p-5 space-y-4">

        <form id="admin-new-payment-form" class="hidden p-4 rounded-xl surface-subtle space-y-3 text-xs border border-indigo-500/20">
          <div class="font-bold text-sm">Record Payment / Grant Subscription</div>
          <div class="grid sm:grid-cols-3 gap-3">
            <div>
              <label class="block text-muted mb-1">Select User</label>
              <select name="user_id" class="w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5">
                <option value="">-- Enter email manually --</option>
                ${users.map((u) => `<option value="${u.id}">${escapeHtml(u.name)} (${escapeHtml(u.email)})</option>`).join('')}
              </select>
            </div>
            <div><label class="block text-muted mb-1">Or Customer Email</label><input name="user_email" type="email" placeholder="customer@studio.com" class="w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5" /></div>
            <div>
              <label class="block text-muted mb-1">Plan</label>
              <select name="plan_id" class="w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5">
                ${plans.map((p) => `<option value="${p.id}">${escapeHtml(p.name)} ($${p.price_monthly}/mo)</option>`).join('')}
              </select>
            </div>
          </div>
          <div class="grid sm:grid-cols-5 gap-3">
            <div><label class="block text-muted mb-1">Amount</label><input name="amount" type="number" step="0.01" placeholder="19.00" class="w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5" /></div>
            <div><label class="block text-muted mb-1">Currency</label><input name="currency" value="USD" class="w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5" /></div>
            <div>
              <label class="block text-muted mb-1">Gateway</label>
              <select name="gateway_key" class="w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5">
                <option value="bkash">bKash (Bangladesh)</option>
                <option value="rocket">Rocket (DBBL)</option>
                <option value="nagad">Nagad (Bangladesh)</option>
                <option value="manual">Manual / Cash</option>
                <option value="bank_transfer">Bank Transfer</option>
                <option value="stripe">Stripe</option>
                <option value="paypal">PayPal</option>
                <option value="paddle">Paddle</option>
              </select>
            </div>
            <div>
              <label class="block text-muted mb-1">Cycle</label>
              <select name="billing_cycle" class="w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5">
                <option value="monthly">Monthly</option>
                <option value="yearly">Yearly</option>
                <option value="one_time">One-Time</option>
              </select>
            </div>
            <div>
              <label class="block text-muted mb-1">Status</label>
              <select name="status" class="w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5">
                <option value="paid">Paid</option>
                <option value="pending">Pending</option>
                <option value="failed">Failed</option>
              </select>
            </div>
          </div>
          <div class="grid sm:grid-cols-2 gap-3">
            <input name="transaction_ref" placeholder="Transaction Ref / Receipt ID" class="rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5" />
            <input name="notes" placeholder="Notes (optional)" class="rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5" />
          </div>
          <div class="flex items-center justify-between pt-1">
            <label class="flex items-center gap-2 font-semibold"><input type="checkbox" name="activate_plan" checked /> Activate selected plan &amp; reset user credits (when Paid)</label>
            <button type="submit" class="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold">Save Transaction</button>
          </div>
        </form>

        <div class="flex flex-wrap gap-2 text-xs">
          <input id="pf-search" value="${escapeHtml(paymentFilters.search)}" placeholder="Search invoice, email, plan, ref..." class="flex-1 min-w-[200px] rounded-xl border border-gray-300 dark:border-gray-700 bg-transparent px-3 py-1.5" />
          <select id="pf-status" class="rounded-xl border border-gray-300 dark:border-gray-700 bg-transparent px-3 py-1.5">
            <option value="">All Statuses</option>
            <option value="paid" ${paymentFilters.status === 'paid' ? 'selected' : ''}>Paid</option>
            <option value="pending" ${paymentFilters.status === 'pending' ? 'selected' : ''}>Pending</option>
            <option value="failed" ${paymentFilters.status === 'failed' ? 'selected' : ''}>Failed</option>
            <option value="refunded" ${paymentFilters.status === 'refunded' ? 'selected' : ''}>Refunded</option>
          </select>
        </div>

        <div class="overflow-x-auto rounded-xl border border-gray-200 dark:border-gray-800">
          <table class="admin-table w-full text-left text-xs">
            <thead class="border-b border-gray-200 dark:border-gray-800 text-muted">
              <tr>
                <th class="py-2 pr-2">Invoice</th>
                <th class="py-2 px-2">Customer &amp; Details</th>
                <th class="py-2 px-2">Plan</th>
                <th class="py-2 px-2">Gateway / TrxID</th>
                <th class="py-2 px-2">Amount</th>
                <th class="py-2 px-2">Status</th>
                <th class="py-2 pl-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-gray-200 dark:divide-gray-800">
              ${(payData.transactions || [])
                .map(
                  (t) => `
                <tr>
                  <td class="py-2.5 pr-2 font-mono font-semibold">${escapeHtml(t.invoice_number)}</td>
                  <td class="py-2.5 px-2">
                    <div class="font-medium">${escapeHtml(t.user_email)}</div>
                    ${t.notes ? `<div class="text-[11px] text-muted whitespace-normal break-words mt-0.5">${escapeHtml(t.notes)}</div>` : ''}
                  </td>
                  <td class="py-2.5 px-2">${escapeHtml(t.plan_name)} <span class="text-[10px] text-muted">(${escapeHtml(t.billing_cycle)})</span></td>
                  <td class="py-2.5 px-2">
                    <span class="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                      t.gateway_key === 'bkash'
                        ? 'bg-pink-500/15 text-pink-600 dark:text-pink-400'
                        : t.gateway_key === 'rocket'
                          ? 'bg-purple-500/15 text-purple-600 dark:text-purple-400'
                          : t.gateway_key === 'nagad'
                            ? 'bg-orange-500/15 text-orange-600 dark:text-orange-400'
                            : 'bg-slate-500/10 text-muted'
                    }">${escapeHtml(t.gateway_key)}</span>
                    ${t.transaction_ref ? `<div class="mt-1 font-mono text-[11px] text-muted">TrxID: <span class="text-indigo-500 dark:text-indigo-400 font-semibold">${escapeHtml(t.transaction_ref)}</span></div>` : ''}
                  </td>
                  <td class="py-2.5 px-2 font-bold">${escapeHtml(t.currency)} ${Number(t.amount).toFixed(2)}</td>
                  <td class="py-2.5 px-2">
                    <span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold uppercase tracking-wide ${
                      t.status === 'paid'
                        ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                        : t.status === 'pending'
                          ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                          : t.status === 'refunded'
                            ? 'bg-slate-500/15 text-slate-600 dark:text-slate-400'
                            : 'bg-red-500/15 text-red-600 dark:text-red-400'
                    }">
                      ${t.status === 'paid' ? '✓ Approved' : t.status === 'pending' ? '⏳ Pending' : t.status === 'refunded' ? '↩ Refunded' : '✗ Rejected'}
                    </span>
                  </td>
                  <td class="py-2.5 pl-2 text-right">
                    <div class="flex items-center justify-end gap-1.5 flex-wrap">
                      ${t.status === 'pending' ? `
                        <button data-pay-approve="${t.id}" title="Approve & activate plan"
                          class="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold transition">
                          ✓ Approve
                        </button>
                        <button data-pay-reject="${t.id}" title="Reject payment"
                          class="px-2.5 py-1 rounded-lg bg-red-600 hover:bg-red-700 text-white text-[10px] font-bold transition">
                          ✗ Reject
                        </button>
                      ` : ''}
                      <button data-pay-del="${t.id}"
                        class="px-2.5 py-1 rounded-lg border border-red-300 dark:border-red-800 text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 text-[10px] font-semibold transition">
                        Delete
                      </button>
                    </div>
                  </td>
                </tr>`
                )
                .join('') || '<tr><td colspan="7" class="py-6 text-center text-muted">No payment transactions yet.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>

      <form id="admin-pay-settings-form" class="surface-card p-5 space-y-4 text-xs">
        <h3 class="font-bold text-base">Payment &amp; Billing Settings</h3>
        <div class="grid sm:grid-cols-2 gap-4">
          ${paySettings.map((item) => renderSettingControl(item)).join('')}
        </div>
        <button type="submit" class="px-5 py-2 rounded-xl bg-indigo-600 text-white font-semibold">Save Payment Settings</button>
      </form>`;

    document.getElementById('toggle-new-payment-btn')?.addEventListener('click', () => {
      document.getElementById('admin-new-payment-form')?.classList.toggle('hidden');
    });
    document.getElementById('export-payments-csv')?.addEventListener('click', () => {
      downloadFile('/api/admin/payments?export=csv', 'stockline-payments.csv')
        .then(() => showToast('Payments CSV exported!', 'success'))
        .catch((e) => showToast(e.message, 'error'));
    });

    document.getElementById('admin-new-payment-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const fd = new FormData(e.target);
        const body = Object.fromEntries(fd.entries());
        body.activate_plan = e.target.querySelector('[name="activate_plan"]').checked;
        if (!body.user_id) delete body.user_id;
        await request('/api/admin/payments', { method: 'POST', body: JSON.stringify(body) });
        showToast('Payment transaction recorded!', 'success');
        loadAdminTab('payments');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    const applyPayFilter = () => {
      paymentFilters = {
        search: document.getElementById('pf-search')?.value || '',
        status: document.getElementById('pf-status')?.value || '',
      };
      loadAdminTab('payments');
    };
    document.getElementById('pf-search')?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') applyPayFilter();
    });
    document.getElementById('pf-status')?.addEventListener('change', applyPayFilter);

    panel.querySelectorAll('[data-pay-approve]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-pay-approve');
        if (!confirm('Approve this payment and activate the user\'s plan?')) return;
        try {
          await request(`/api/admin/payments/${id}/approve`, { method: 'POST', body: JSON.stringify({}) });
          showToast('Payment approved & plan activated!', 'success');
          loadAdminTab('payments');
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });

    panel.querySelectorAll('[data-pay-reject]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-pay-reject');
        const reason = prompt('Reason for rejection (optional):') ?? '';
        try {
          await request(`/api/admin/payments/${id}/reject`, { method: 'POST', body: JSON.stringify({ reason }) });
          showToast('Payment rejected.', 'info');
          loadAdminTab('payments');
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });

    panel.querySelectorAll('[data-pay-del]').forEach((b) => {
      b.addEventListener('click', async () => {
        await request(`/api/admin/payments/${b.getAttribute('data-pay-del')}`, { method: 'DELETE' });
        showToast('Transaction deleted.', 'info');
        loadAdminTab('payments');
      });
    });

    document.getElementById('admin-pay-settings-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const payload = collectSettingsPayload(e.target);
      await request('/api/admin/settings', { method: 'PUT', body: JSON.stringify({ settings: payload }) });
      showToast('Payment settings updated!', 'success');
    });
  }

  // ==================== 4. PAYMENT GATEWAYS ====================
  async function renderGateways(panel) {
    const { gateways } = await request('/api/admin/payment-gateways');
    const bdKeys = new Set(['bkash', 'rocket', 'nagad']);
    const bdBrand = {
      bkash: { badge: 'bg-pink-500/15 text-pink-600 dark:text-pink-400', accent: 'linear-gradient(90deg,#e2136e,#f43f5e)', tag: 'Bangladesh MFS' },
      rocket: { badge: 'bg-purple-500/15 text-purple-600 dark:text-purple-400', accent: 'linear-gradient(90deg,#8c3494,#a855f7)', tag: 'DBBL Mobile Banking' },
      nagad: { badge: 'bg-orange-500/15 text-orange-600 dark:text-orange-400', accent: 'linear-gradient(90deg,#f6921e,#ea580c)', tag: 'Bangladesh MFS' },
    };

    const bdGateways = gateways.filter((g) => bdKeys.has(g.gateway_key));
    const intlGateways = gateways.filter((g) => !bdKeys.has(g.gateway_key));

    const renderGwCard = (g) => {
      const isBd = bdKeys.has(g.gateway_key);
      const brand = bdBrand[g.gateway_key] || {
        badge: 'bg-indigo-500/12 text-indigo-600 dark:text-indigo-400',
        accent: 'linear-gradient(90deg,#6366f1,#8b5cf6)',
        tag: 'Payment Gateway',
      };
      return `
        <form data-pg-form="${g.id}" class="admin-kpi-card p-5 space-y-3.5 text-xs" style="--kpi-accent: ${brand.accent}">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex items-center gap-2.5">
              <span class="px-2.5 py-1 rounded-lg text-[10px] font-bold uppercase tracking-wider ${brand.badge}">${escapeHtml(g.gateway_key)}</span>
              <div>
                <h4 class="font-bold text-sm">${escapeHtml(g.display_name)}</h4>
                <div class="text-[11px] text-muted">${brand.tag} • <span class="uppercase font-semibold">${escapeHtml(g.mode)}</span></div>
              </div>
            </div>
            <label class="relative inline-flex items-center gap-2 cursor-pointer font-semibold">
              <input type="checkbox" name="is_enabled" ${g.is_enabled ? 'checked' : ''} class="sr-only peer" />
              <div class="w-9 h-5 bg-gray-300 dark:bg-gray-700 rounded-full peer peer-checked:bg-emerald-600 after:content-[''] after:absolute after:top-0.5 after:left-0.5 after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:after:translate-x-4"></div>
              <span>${g.is_enabled ? 'Active' : 'Disabled'}</span>
            </label>
          </div>

          <div class="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <div><label class="block text-muted mb-1">Display Name</label><input name="display_name" value="${escapeHtml(g.display_name)}" class="w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5" /></div>
            <div>
              <label class="block text-muted mb-1">Environment Mode</label>
              <select name="mode" class="w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5">
                <option value="sandbox" ${g.mode === 'sandbox' ? 'selected' : ''}>Sandbox / Test</option>
                <option value="live" ${g.mode === 'live' ? 'selected' : ''}>Live / Production</option>
              </select>
            </div>
            ${isBd ? `
              <div>
                <label class="block text-muted mb-1">Account Type</label>
                <select name="account_type" class="w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5">
                  <option value="merchant" ${(g.account_type || 'merchant') === 'merchant' ? 'selected' : ''}>Merchant (Payment)</option>
                  <option value="personal" ${g.account_type === 'personal' ? 'selected' : ''}>Personal (Send Money)</option>
                  <option value="agent" ${g.account_type === 'agent' ? 'selected' : ''}>Agent (Cash Out)</option>
                </select>
              </div>` : `<div><label class="block text-muted mb-1">Merchant / Account ID</label><input name="account_number" value="${escapeHtml(g.account_number || '')}" placeholder="Optional account ID" class="w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5" /></div>`}
          </div>

          <div class="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
            ${isBd ? `<div><label class="block text-muted mb-1">Wallet / Merchant Number</label><input name="account_number" value="${escapeHtml(g.account_number || '')}" placeholder="01XXXXXXXXX" class="w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5 font-mono" /></div>` : ''}
            <div><label class="block text-muted mb-1">${isBd ? 'App Key / Public Key' : 'Public Key'}</label><input name="public_key" value="${escapeHtml(g.public_key)}" placeholder="${isBd ? 'App Key (optional)' : 'pk_live_...'}" class="w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5" /></div>
            <div><label class="block text-muted mb-1">${isBd ? 'App Secret / Private Key' : 'Secret Key'}</label><input name="secret_key" type="password" placeholder="${g.secret_key ? '••••••••' : (isBd ? 'App Secret' : 'sk_test_...')}" class="w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5" /></div>
            <div class="${isBd ? '' : 'lg:col-span-2'}"><label class="block text-muted mb-1">${isBd ? 'Merchant ID / Username' : 'Webhook Secret'}</label><input name="webhook_secret" type="password" placeholder="${g.webhook_secret ? '••••••••' : (isBd ? 'Merchant ID / Webhook' : 'whsec_...')}" class="w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5" /></div>
          </div>

          <div>
            <label class="block text-muted mb-1">Customer Payment Instructions</label>
            <input name="instructions" value="${escapeHtml(g.instructions || '')}" placeholder="e.g. Send money to 01XXXXXXXXX and enter your TrxID" class="w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5" />
          </div>

          <div class="flex items-center justify-between pt-1">
            <button type="button" data-pg-del="${g.id}" class="text-red-500 hover:underline">Delete Gateway</button>
            <button type="submit" class="px-4 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold transition">Save ${escapeHtml(g.gateway_key.toUpperCase())}</button>
          </div>
        </form>`;
    };

    panel.innerHTML = `
      ${renderPanelHeader(
        'Payment Gateways Control',
        'Configure Bangladesh mobile banking (bKash, Rocket, Nagad) and international gateways (Stripe, PayPal, Paddle).',
        'M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8V7m0 10v1m9-6a9 9 0 11-18 0 9 9 0 0118 0z',
        `<button id="toggle-add-gw-btn" type="button" class="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition">+ Add Custom Gateway</button>`
      )}

      <form id="admin-add-gw-form" class="hidden surface-card p-5 space-y-3 text-xs border border-indigo-500/25">
        <div class="font-bold text-sm">Add Custom Payment Gateway</div>
        <div class="grid sm:grid-cols-4 gap-3">
          <input name="gateway_key" required placeholder="Key (e.g. upay, sslcommerz)" class="rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5" />
          <input name="display_name" required placeholder="Display Name" class="rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5" />
          <input name="account_number" placeholder="Wallet / Merchant Number" class="rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5" />
          <select name="mode" class="rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5">
            <option value="sandbox">Sandbox</option>
            <option value="live">Live</option>
          </select>
        </div>
        <div class="grid sm:grid-cols-3 gap-3">
          <input name="public_key" placeholder="Public / App Key" class="rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5" />
          <input name="secret_key" type="password" placeholder="Secret Key" class="rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5" />
          <input name="webhook_secret" type="password" placeholder="Webhook Secret" class="rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5" />
        </div>
        <input name="instructions" placeholder="Customer payment instructions (optional)" class="w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5" />
        <div class="flex items-center justify-between">
          <label class="flex items-center gap-1.5 font-semibold"><input type="checkbox" name="is_enabled" checked /> Enable Gateway</label>
          <button type="submit" class="px-4 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold">Create Gateway</button>
        </div>
      </form>

      ${bdGateways.length ? `
        <div class="space-y-3">
          <div class="flex items-center gap-2 px-1">
            <span class="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">Bangladesh Payment Options</span>
            <span class="text-xs text-muted">bKash • Rocket • Nagad</span>
          </div>
          <div class="space-y-4">${bdGateways.map(renderGwCard).join('')}</div>
        </div>` : ''}

      ${intlGateways.length ? `
        <div class="space-y-3 pt-2">
          <div class="flex items-center gap-2 px-1">
            <span class="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-indigo-500/15 text-indigo-600 dark:text-indigo-400">International &amp; Custom Gateways</span>
            <span class="text-xs text-muted">Stripe • PayPal • Paddle</span>
          </div>
          <div class="space-y-4">${intlGateways.map(renderGwCard).join('')}</div>
        </div>` : ''}`;

    document.getElementById('toggle-add-gw-btn')?.addEventListener('click', () => {
      document.getElementById('admin-add-gw-form')?.classList.toggle('hidden');
    });
    document.getElementById('admin-add-gw-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const fd = new FormData(e.target);
        const body = Object.fromEntries(fd.entries());
        body.is_enabled = e.target.querySelector('[name="is_enabled"]').checked;
        await request('/api/admin/payment-gateways', { method: 'POST', body: JSON.stringify(body) });
        showToast('Payment gateway added!', 'success');
        window.StockLineApp?.loadBootstrap();
        loadAdminTab('gateways');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    panel.querySelectorAll('[data-pg-form]').forEach((f) => {
      f.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(f);
        await request(`/api/admin/payment-gateways/${f.getAttribute('data-pg-form')}`, {
          method: 'PUT',
          body: JSON.stringify({
            display_name: fd.get('display_name'),
            mode: fd.get('mode'),
            account_number: fd.get('account_number'),
            account_type: fd.get('account_type'),
            instructions: fd.get('instructions'),
            public_key: fd.get('public_key'),
            secret_key: fd.get('secret_key'),
            webhook_secret: fd.get('webhook_secret'),
            is_enabled: f.querySelector('[name="is_enabled"]').checked,
          }),
        });
        showToast('Payment gateway saved!', 'success');
        window.StockLineApp?.loadBootstrap();
        loadAdminTab('gateways');
      });
    });

    panel.querySelectorAll('[data-pg-del]').forEach((b) => {
      b.addEventListener('click', async () => {
        await request(`/api/admin/payment-gateways/${b.getAttribute('data-pg-del')}`, { method: 'DELETE' });
        showToast('Gateway deleted.', 'info');
        loadAdminTab('gateways');
      });
    });
  }

  // ==================== 5. PLANS & SUBSCRIPTIONS ====================
  // Supported currencies with symbols, flags, names
  const CURRENCIES = [
    { code: 'USD', symbol: '$',   flag: '🇺🇸', name: 'US Dollar' },
    { code: 'BDT', symbol: '৳',   flag: '🇧🇩', name: 'Bangladeshi Taka' },
    { code: 'EUR', symbol: '€',   flag: '🇪🇺', name: 'Euro' },
    { code: 'GBP', symbol: '£',   flag: '🇬🇧', name: 'British Pound' },
    { code: 'INR', symbol: '₹',   flag: '🇮🇳', name: 'Indian Rupee' },
    { code: 'PKR', symbol: '₨',   flag: '🇵🇰', name: 'Pakistani Rupee' },
    { code: 'SAR', symbol: '﷼',   flag: '🇸🇦', name: 'Saudi Riyal' },
    { code: 'AED', symbol: 'د.إ', flag: '🇦🇪', name: 'UAE Dirham' },
    { code: 'MYR', symbol: 'RM',  flag: '🇲🇾', name: 'Malaysian Ringgit' },
    { code: 'IDR', symbol: 'Rp',  flag: '🇮🇩', name: 'Indonesian Rupiah' },
    { code: 'CAD', symbol: 'C$',  flag: '🇨🇦', name: 'Canadian Dollar' },
    { code: 'AUD', symbol: 'A$',  flag: '🇦🇺', name: 'Australian Dollar' },
  ];

  async function renderPlans(panel) {
    const [{ plans }, settingsRes] = await Promise.all([
      request('/api/admin/plans'),
      request('/api/admin/settings').catch(() => ({ settings: [] })),
    ]);
    const settingsMap = {};
    for (const row of (Array.isArray(settingsRes?.settings) ? settingsRes.settings : [])) {
      settingsMap[row.setting_key] = row.setting_value;
    }
    const pricingSectionOn = settingsMap.show_pricing_section !== 'false';
    panel.innerHTML = `
      <div class="surface-card p-5 space-y-3 text-xs">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 class="font-bold text-base">Subscriptions &amp; Pricing Plans</h3>
            <p class="text-muted">Manage your 3 subscription plans, toggle each plan ON/OFF, or show/hide pricing on the website.</p>
          </div>
          <div class="flex flex-wrap items-center gap-3">
            <label class="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-900/50 cursor-pointer select-none">
              <span class="font-semibold">Show Pricing on Site</span>
              <input id="admin-toggle-pricing-section" type="checkbox" ${pricingSectionOn ? 'checked' : ''} class="sr-only peer" />
              <span class="w-9 h-5 bg-gray-300 dark:bg-gray-700 rounded-full relative transition peer-checked:bg-emerald-500 after:content-[''] after:absolute after:top-0.5 after:left-0.5 after:w-4 after:h-4 after:bg-white after:rounded-full after:transition peer-checked:after:translate-x-4"></span>
              <span id="admin-pricing-sec-badge" class="text-[10px] font-bold px-1.5 py-0.5 rounded-full ${pricingSectionOn ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400' : 'bg-gray-500/15 text-gray-500'}">${pricingSectionOn ? 'ON' : 'OFF'}</span>
            </label>
            <button id="toggle-new-plan-btn" type="button" class="px-3.5 py-2 rounded-xl bg-indigo-600 text-white font-semibold">+ Create Plan</button>
          </div>
        </div>

        <form id="admin-new-plan-form" class="hidden p-4 rounded-xl surface-subtle space-y-3 border border-indigo-500/20">
          <div class="grid sm:grid-cols-3 gap-3">
            <input name="name" required placeholder="Plan Name (e.g. Enterprise)" class="rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5" />
            <input name="slug" required placeholder="Slug (e.g. enterprise)" class="rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5" />
            <input name="tagline" placeholder="Short Tagline" class="rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5" />
          </div>
          <div class="grid sm:grid-cols-4 gap-3">
            <input name="price_monthly" type="number" step="0.01" placeholder="Monthly USD $" value="99" class="rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5" />
            <input name="price_yearly" type="number" step="0.01" placeholder="Yearly USD $" value="79" class="rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5" />
            <input name="monthly_conversions" type="number" placeholder="Monthly Credits" value="10000" class="rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5" />
            <input name="max_batch_size" type="number" placeholder="Max Batch" value="100" class="rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5" />
          </div>
          <textarea name="features" rows="2" placeholder="One feature per line..." class="w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5"></textarea>
          <button type="submit" class="px-4 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold">Create Plan</button>
        </form>
      </div>

      <div class="space-y-4">
        ${plans.map((p) => {
          const cp = p.currency_prices || {};
          return `
          <form data-plan-form="${p.id}" class="surface-card p-5 space-y-4 text-xs ${p.is_active ? '' : 'opacity-75'}">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex items-center gap-2.5">
                <h4 class="font-bold text-sm">${escapeHtml(p.name)} <span class="text-muted font-mono text-xs">(${escapeHtml(p.slug)})</span></h4>
                <label class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-gray-200 dark:border-gray-700 cursor-pointer select-none">
                  <input type="checkbox" data-plan-toggle-active="${p.id}" ${p.is_active ? 'checked' : ''} class="sr-only peer" />
                  <span class="w-7 h-4 bg-gray-300 dark:bg-gray-700 rounded-full relative transition peer-checked:bg-emerald-500 after:content-[''] after:absolute after:top-0.5 after:left-0.5 after:w-3 after:h-3 after:bg-white after:rounded-full after:transition peer-checked:after:translate-x-3"></span>
                  <span data-plan-active-badge="${p.id}" class="text-[10px] font-bold ${p.is_active ? 'text-emerald-600 dark:text-emerald-400' : 'text-gray-500'}">${p.is_active ? 'ON' : 'OFF'}</span>
                </label>
              </div>
              <div class="flex flex-wrap items-center gap-3">
                <label class="flex items-center gap-1"><input type="checkbox" name="ultra_hd_enabled" ${p.ultra_hd_enabled ? 'checked' : ''} /> Ultra HD</label>
                <label class="flex items-center gap-1"><input type="checkbox" name="api_access" ${p.api_access ? 'checked' : ''} /> API Access</label>
                <label class="flex items-center gap-1"><input type="checkbox" name="priority_queue" ${p.priority_queue ? 'checked' : ''} /> Priority</label>
                <label class="flex items-center gap-1"><input type="checkbox" name="is_popular" ${p.is_popular ? 'checked' : ''} /> Popular</label>
                <label class="flex items-center gap-1 font-semibold"><input type="checkbox" name="is_active" ${p.is_active ? 'checked' : ''} /> Active</label>
              </div>
            </div>

            <div class="grid sm:grid-cols-3 gap-3">
              <div><label class="block text-muted mb-1">Plan Name</label><input name="name" value="${escapeHtml(p.name)}" class="w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5" /></div>
              <div><label class="block text-muted mb-1">Tagline</label><input name="tagline" value="${escapeHtml(p.tagline)}" class="w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5" /></div>
              <div><label class="block text-muted mb-1">Allowed Formats</label><input name="allowed_formats" value="${escapeHtml(p.allowed_formats || 'SVG,EPS,PDF,DXF')}" class="w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5" /></div>
            </div>

            <div class="grid sm:grid-cols-4 gap-3">
              <div><label class="block text-muted mb-1">Monthly Credits</label><input type="number" name="monthly_conversions" value="${p.monthly_conversions}" class="w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5" /></div>
              <div><label class="block text-muted mb-1">Max File (MB)</label><input type="number" name="max_file_size_mb" value="${p.max_file_size_mb}" class="w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5" /></div>
              <div><label class="block text-muted mb-1">Max Batch Size</label><input type="number" name="max_batch_size" value="${p.max_batch_size}" class="w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5" /></div>
              <div>
                <label class="block text-muted mb-1">Features (one per line)</label>
                <textarea name="features" rows="2" class="w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5">${escapeHtml((p.features || []).join('\n'))}</textarea>
              </div>
            </div>

            <!-- ===== Multi-Currency Pricing (Dropdown + Quick Switch) ===== -->
            <div class="rounded-xl border border-gray-200 dark:border-gray-800 p-3.5 space-y-3 bg-gray-50/40 dark:bg-gray-900/20">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div class="flex items-center gap-2">
                  <svg class="w-4 h-4 text-indigo-500" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>
                  <span class="font-bold text-sm">Multi-Currency Pricing</span>
                </div>
                <div class="flex items-center gap-2">
                  <label class="text-[11px] text-muted font-medium">Select Currency:</label>
                  <select data-plan-currency-select="${p.id}" class="rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 px-2.5 py-1.5 text-xs font-semibold">
                    ${CURRENCIES.map((cur) => {
                      const ecp = cp[cur.code] || {};
                      const hasVal = cur.code === 'USD' ? true : (ecp.monthly != null && ecp.enabled);
                      return `<option value="${cur.code}">${cur.flag} ${cur.code} — ${cur.name} (${cur.symbol})${hasVal ? ' ✓' : ''}</option>`;
                    }).join('')}
                  </select>
                  <button type="button" data-plan-currency-all="${p.id}" class="px-2.5 py-1.5 rounded-lg border border-gray-300 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-800 text-[11px] font-medium transition">Show All</button>
                </div>
              </div>

              <div class="overflow-x-auto rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-950/40">
                <table class="w-full text-xs">
                  <thead class="bg-gray-50 dark:bg-gray-900/60 border-b border-gray-200 dark:border-gray-800">
                    <tr>
                      <th class="px-3 py-2 text-left font-semibold text-muted w-44">Currency</th>
                      <th class="px-3 py-2 text-center font-semibold text-muted">Monthly Price</th>
                      <th class="px-3 py-2 text-center font-semibold text-muted">Yearly Price <span class="text-[10px] font-normal">(per mo.)</span></th>
                      <th class="px-3 py-2 text-center font-semibold text-muted w-24">Show on Site</th>
                    </tr>
                  </thead>
                  <tbody class="divide-y divide-gray-100 dark:divide-gray-800/60">
                    ${CURRENCIES.map((cur) => {
                      const existing_cp = cp[cur.code] || {};
                      const isUsd = cur.code === 'USD';
                      return `
                      <tr data-currency-row="${cur.code}" class="${isUsd ? 'bg-indigo-500/5' : 'hidden'}">
                        <td class="px-3 py-2">
                          <div class="flex items-center gap-2">
                            <span class="text-base">${cur.flag}</span>
                            <div>
                              <div class="font-semibold">${cur.code}</div>
                              <div class="text-muted text-[10px]">${cur.name}</div>
                            </div>
                            ${isUsd ? '<span class="ml-1 px-1.5 py-0.5 rounded-full bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 text-[10px] font-bold">Base</span>' : ''}
                          </div>
                        </td>
                        <td class="px-3 py-2">
                          <div class="relative">
                            <span class="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted font-bold">${cur.symbol}</span>
                            <input type="number" step="0.01" min="0"
                              name="cp_monthly_${cur.code}"
                              value="${isUsd ? p.price_monthly : (existing_cp.monthly ?? '')}"
                              ${isUsd ? 'placeholder="Base price"' : `placeholder="e.g. ${cur.code === 'BDT' ? '2100' : cur.code === 'INR' ? '1600' : cur.code === 'EUR' ? '18' : cur.code === 'GBP' ? '15' : '—'}"`}
                              class="w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent pl-8 pr-2.5 py-1.5 ${isUsd ? 'font-semibold' : ''}" />
                          </div>
                        </td>
                        <td class="px-3 py-2">
                          <div class="relative">
                            <span class="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted font-bold">${cur.symbol}</span>
                            <input type="number" step="0.01" min="0"
                              name="cp_yearly_${cur.code}"
                              value="${isUsd ? p.price_yearly : (existing_cp.yearly ?? '')}"
                              ${isUsd ? 'placeholder="Base yearly"' : 'placeholder="optional"'}
                              class="w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent pl-8 pr-2.5 py-1.5 ${isUsd ? 'font-semibold' : ''}" />
                          </div>
                        </td>
                        <td class="px-3 py-2 text-center">
                          <label class="inline-flex items-center justify-center">
                            <input type="checkbox" name="cp_enabled_${cur.code}" ${isUsd || existing_cp.enabled ? 'checked' : ''} ${isUsd ? 'disabled' : ''} class="w-4 h-4 rounded" />
                          </label>
                        </td>
                      </tr>`;
                    }).join('')}
                  </tbody>
                </table>
              </div>

              <div class="flex flex-wrap items-center gap-1.5 pt-1">
                <span class="text-[10px] uppercase tracking-wider font-semibold text-muted mr-1">Configured:</span>
                ${CURRENCIES.map((cur) => {
                  const ecp = cp[cur.code] || {};
                  const isUsd = cur.code === 'USD';
                  const active = isUsd || (ecp.enabled && ecp.monthly != null);
                  const val = isUsd ? p.price_monthly : ecp.monthly;
                  return `<button type="button" data-plan-currency-pill="${p.id}:${cur.code}" class="px-2 py-0.5 rounded-full text-[11px] font-medium border transition ${active ? 'border-indigo-500/40 bg-indigo-500/10 text-indigo-600 dark:text-indigo-400' : 'border-gray-200 dark:border-gray-800 text-muted hover:border-gray-400'}">${cur.flag} ${cur.code}${val != null && val !== '' ? ` ${cur.symbol}${val}` : ''}</button>`;
                }).join('')}
              </div>
            </div>

            <div class="flex items-center justify-between pt-1">
              <button type="button" data-plan-del="${p.id}" class="text-red-500 hover:underline">Delete Plan</button>
              <button type="submit" class="px-4 py-1.5 rounded-xl bg-indigo-600 text-white font-semibold">Save Plan &amp; Prices</button>
            </div>
          </form>`}).join('')}
      </div>`;

    document.getElementById('admin-toggle-pricing-section')?.addEventListener('change', async (e) => {
      const enabled = e.target.checked;
      try {
        await request('/api/admin/settings', {
          method: 'PUT',
          body: JSON.stringify({
            settings: { show_pricing_section: enabled ? 'true' : 'false' },
            categories: { show_pricing_section: 'payment' },
          }),
        });
        const badge = document.getElementById('admin-pricing-sec-badge');
        if (badge) {
          badge.textContent = enabled ? 'ON' : 'OFF';
          badge.className = `text-[10px] font-bold px-1.5 py-0.5 rounded-full ${enabled ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400' : 'bg-gray-500/15 text-gray-500'}`;
        }
        showToast(enabled ? 'Pricing section turned ON for users.' : 'Pricing section turned OFF on site.', 'success');
        window.StockLineApp?.loadBootstrap();
      } catch (err) {
        e.target.checked = !enabled;
        showToast(err.message, 'error');
      }
    });

    panel.querySelectorAll('[data-plan-toggle-active]').forEach((chk) => {
      chk.addEventListener('change', async () => {
        const planId = chk.getAttribute('data-plan-toggle-active');
        const active = chk.checked;
        const form = panel.querySelector(`[data-plan-form="${planId}"]`);
        const hiddenChk = form?.querySelector('[name="is_active"]');
        const badge = form?.querySelector(`[data-plan-active-badge="${planId}"]`);
        try {
          await request(`/api/admin/plans/${planId}`, {
            method: 'PUT',
            body: JSON.stringify({ is_active: active }),
          });
          if (hiddenChk) hiddenChk.checked = active;
          if (badge) {
            badge.textContent = active ? 'ON' : 'OFF';
            badge.className = `text-[10px] font-bold ${active ? 'text-emerald-600 dark:text-emerald-400' : 'text-gray-500'}`;
          }
          form?.classList.toggle('opacity-75', !active);
          showToast(`Plan turned ${active ? 'ON' : 'OFF'}!`, 'success');
          window.StockLineApp?.loadBootstrap();
        } catch (err) {
          chk.checked = !active;
          showToast(err.message, 'error');
        }
      });
    });

    document.getElementById('toggle-new-plan-btn')?.addEventListener('click', () => {
      document.getElementById('admin-new-plan-form')?.classList.toggle('hidden');
    });
    document.getElementById('admin-new-plan-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const fd = new FormData(e.target);
        await request('/api/admin/plans', { method: 'POST', body: JSON.stringify(Object.fromEntries(fd.entries())) });
        showToast('Pricing plan created!', 'success');
        loadAdminTab('plans');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    panel.querySelectorAll('[data-plan-currency-select]').forEach((sel) => {
      sel.addEventListener('change', () => {
        const planId = sel.getAttribute('data-plan-currency-select');
        const form = panel.querySelector(`[data-plan-form="${planId}"]`);
        const code = sel.value;
        form?.querySelectorAll('[data-currency-row]').forEach((row) => {
          row.classList.toggle('hidden', row.getAttribute('data-currency-row') !== code);
        });
        const allBtn = form?.querySelector(`[data-plan-currency-all="${planId}"]`);
        if (allBtn) {
          allBtn.dataset.showingAll = '0';
          allBtn.textContent = 'Show All';
        }
      });
    });

    panel.querySelectorAll('[data-plan-currency-all]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const planId = btn.getAttribute('data-plan-currency-all');
        const form = panel.querySelector(`[data-plan-form="${planId}"]`);
        const sel = form?.querySelector(`[data-plan-currency-select="${planId}"]`);
        const showAll = btn.dataset.showingAll !== '1';
        btn.dataset.showingAll = showAll ? '1' : '0';
        btn.textContent = showAll ? 'Show Selected' : 'Show All';
        form?.querySelectorAll('[data-currency-row]').forEach((row) => {
          row.classList.toggle('hidden', !showAll && row.getAttribute('data-currency-row') !== sel?.value);
        });
      });
    });

    panel.querySelectorAll('[data-plan-currency-pill]').forEach((pill) => {
      pill.addEventListener('click', () => {
        const [planId, code] = pill.getAttribute('data-plan-currency-pill').split(':');
        const sel = panel.querySelector(`[data-plan-currency-select="${planId}"]`);
        if (sel) {
          sel.value = code;
          sel.dispatchEvent(new Event('change'));
        }
      });
    });

    panel.querySelectorAll('[data-plan-form]').forEach((form) => {
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const id = form.getAttribute('data-plan-form');
        const fd = new FormData(form);

        // Build currency_prices object from named inputs
        const currency_prices = {};
        CURRENCIES.forEach((cur) => {
          const monthly = parseFloat(fd.get(`cp_monthly_${cur.code}`));
          const yearly  = parseFloat(fd.get(`cp_yearly_${cur.code}`));
          const enabled = cur.code === 'USD' || form.querySelector(`[name="cp_enabled_${cur.code}"]`)?.checked;
          if (cur.code !== 'USD') {
            currency_prices[cur.code] = {
              monthly: isNaN(monthly) ? null : monthly,
              yearly:  isNaN(yearly)  ? null : yearly,
              enabled: enabled || false,
            };
          }
        });

        try {
          await request(`/api/admin/plans/${id}`, {
            method: 'PUT',
            body: JSON.stringify({
              name: fd.get('name'),
              tagline: fd.get('tagline'),
              allowed_formats: fd.get('allowed_formats'),
              price_monthly: Number(fd.get('cp_monthly_USD') || fd.get('price_monthly')),
              price_yearly:  Number(fd.get('cp_yearly_USD')  || fd.get('price_yearly')),
              monthly_conversions: Number(fd.get('monthly_conversions')),
              max_file_size_mb:    Number(fd.get('max_file_size_mb')),
              max_batch_size:      Number(fd.get('max_batch_size')),
              features: fd.get('features'),
              currency_prices,
              ultra_hd_enabled: form.querySelector('[name="ultra_hd_enabled"]').checked,
              api_access:       form.querySelector('[name="api_access"]').checked,
              priority_queue:   form.querySelector('[name="priority_queue"]').checked,
              is_popular:       form.querySelector('[name="is_popular"]').checked,
              is_active:        form.querySelector('[name="is_active"]').checked,
            }),
          });
          showToast('Pricing plan saved!', 'success');
          window.StockLineApp?.loadBootstrap();
          loadAdminTab('plans');
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });

    panel.querySelectorAll('[data-plan-del]').forEach((b) => {
      b.addEventListener('click', async () => {
        try {
          await request(`/api/admin/plans/${b.getAttribute('data-plan-del')}`, { method: 'DELETE' });
          showToast('Plan deleted.', 'info');
          loadAdminTab('plans');
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });
  }

  // ==================== 6. CONVERSIONS ====================
  let convFilters = { status: '', search: '' };

  async function renderConversions(panel) {
    const qs = new URLSearchParams();
    if (convFilters.status) qs.set('status', convFilters.status);
    if (convFilters.search) qs.set('search', convFilters.search);
    const { conversions } = await request(`/api/admin/conversions?${qs.toString()}`);
    panel.innerHTML = `
      <div class="surface-card p-5 space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h3 class="font-bold text-base">Conversions &amp; Jobs (${conversions.length})</h3>
          <button id="purge-failed-conv-btn" type="button" class="px-3 py-1.5 rounded-xl border border-red-500/30 text-red-500 text-xs font-semibold hover:bg-red-500/10">Purge Failed Jobs</button>
        </div>
        <div class="flex flex-wrap gap-2 text-xs">
          <input id="cf-search" value="${escapeHtml(convFilters.search)}" placeholder="Search filename or user email..." class="flex-1 rounded-xl border border-gray-300 dark:border-gray-700 bg-transparent px-3 py-1.5" />
          <select id="cf-status" class="rounded-xl border border-gray-300 dark:border-gray-700 bg-transparent px-3 py-1.5">
            <option value="">All Statuses</option>
            <option value="completed" ${convFilters.status === 'completed' ? 'selected' : ''}>Completed</option>
            <option value="queued" ${convFilters.status === 'queued' ? 'selected' : ''}>Queued</option>
            <option value="processing" ${convFilters.status === 'processing' ? 'selected' : ''}>Processing</option>
            <option value="failed" ${convFilters.status === 'failed' ? 'selected' : ''}>Failed</option>
          </select>
        </div>
        <div class="overflow-x-auto rounded-xl border border-gray-200 dark:border-gray-800">
          <table class="admin-table w-full text-left text-xs">
            <thead class="border-b border-gray-200 dark:border-gray-800 text-muted">
              <tr><th class="py-2">File</th><th class="py-2">User</th><th class="py-2">Mode / Style</th><th class="py-2">Paths</th><th class="py-2">Time</th><th class="py-2">Status</th><th class="py-2 text-right">Action</th></tr>
            </thead>
            <tbody class="divide-y divide-gray-200 dark:divide-gray-800">
              ${conversions
                .map(
                  (c) => `
                <tr>
                  <td class="py-2.5 font-semibold">${escapeHtml(c.original_name)}</td>
                  <td class="py-2.5 text-muted">${escapeHtml(c.user_email || 'Guest')}</td>
                  <td class="py-2.5">${escapeHtml(c.vector_mode || '')} • ${escapeHtml(c.style)}</td>
                  <td class="py-2.5">${c.path_count}</td>
                  <td class="py-2.5">${c.processing_ms || 0} ms</td>
                  <td class="py-2.5">${statusBadge(c.status)}</td>
                  <td class="py-2.5 text-right"><button data-del-c="${c.id}" class="text-red-500 hover:underline">Delete</button></td>
                </tr>`
                )
                .join('') || '<tr><td colspan="7" class="py-5 text-center text-muted">No conversions found.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>`;

    document.getElementById('purge-failed-conv-btn')?.addEventListener('click', async () => {
      const r = await request('/api/admin/conversions-failed/purge', { method: 'DELETE' });
      showToast(`Purged ${r.purged} failed job(s).`, 'info');
      loadAdminTab('conversions');
    });
    const applyConvFilter = () => {
      convFilters = {
        search: document.getElementById('cf-search')?.value || '',
        status: document.getElementById('cf-status')?.value || '',
      };
      loadAdminTab('conversions');
    };
    document.getElementById('cf-search')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') applyConvFilter(); });
    document.getElementById('cf-status')?.addEventListener('change', applyConvFilter);

    panel.querySelectorAll('[data-del-c]').forEach((b) => {
      b.addEventListener('click', async () => {
        await request(`/api/admin/conversions/${b.getAttribute('data-del-c')}`, { method: 'DELETE' });
        loadAdminTab('conversions');
      });
    });
  }

  // ==================== 7. UPLOADS ====================
  async function renderUploads(panel) {
    const { uploads } = await request('/api/admin/uploads');
    panel.innerHTML = `
      <div class="surface-card p-5 overflow-x-auto">
        <h3 class="font-bold text-base mb-4">Uploads &amp; Storage (${uploads.length})</h3>
        <table class="w-full text-left text-xs">
          <thead class="border-b border-gray-200 dark:border-gray-800 text-muted">
            <tr><th class="py-2">Filename</th><th class="py-2">Dimensions</th><th class="py-2">Size</th><th class="py-2">Owner</th><th class="py-2 text-right">Action</th></tr>
          </thead>
          <tbody class="divide-y divide-gray-200 dark:divide-gray-800">
            ${uploads
              .map(
                (u) => `
              <tr>
                <td class="py-2.5 font-semibold">${escapeHtml(u.original_name)}</td>
                <td class="py-2.5">${u.width}×${u.height}</td>
                <td class="py-2.5">${formatBytes(u.file_size)}</td>
                <td class="py-2.5 text-muted">${escapeHtml(u.user_email || 'Guest')}</td>
                <td class="py-2.5 text-right"><button data-del-u="${u.id}" class="text-red-500 hover:underline">Delete</button></td>
              </tr>`
              )
              .join('') || '<tr><td colspan="5" class="py-5 text-center text-muted">No uploads yet.</td></tr>'}
          </tbody>
        </table>
      </div>`;
    panel.querySelectorAll('[data-del-u]').forEach((b) => {
      b.addEventListener('click', async () => {
        await request(`/api/admin/uploads/${b.getAttribute('data-del-u')}`, { method: 'DELETE' });
        loadAdminTab('uploads');
      });
    });
  }

  // ==================== 8. SUPPORT TICKETS ====================
  async function renderSupportTickets(panel) {
    const { tickets } = await request('/api/admin/support-tickets');
    panel.innerHTML = `
      <div class="surface-card p-5 space-y-4">
        <h3 class="font-bold text-base">Support Tickets (${tickets.length})</h3>
        <div class="space-y-3 text-xs">
          ${tickets
            .map(
              (t) => `
            <form data-ticket-form="${t.id}" class="p-4 rounded-xl surface-subtle space-y-2.5">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span class="font-mono font-bold text-indigo-600 dark:text-indigo-400">${escapeHtml(t.ticket_code)}</span>
                  <span class="font-bold ml-2">${escapeHtml(t.subject || '(No Subject)')}</span>
                  <span class="text-muted ml-2">• ${escapeHtml(t.name)} (${escapeHtml(t.email)})</span>
                </div>
                ${statusBadge(t.status || 'open')}
              </div>
              <p class="text-muted">${escapeHtml(t.message)}</p>
              <div class="grid sm:grid-cols-12 gap-2 pt-1">
                <select name="status" class="sm:col-span-3 rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5">
                  ${['open', 'in_progress', 'resolved', 'closed'].map((st) => `<option value="${st}" ${(t.status || 'open') === st ? 'selected' : ''}>${st}</option>`).join('')}
                </select>
                <input name="admin_note" value="${escapeHtml(t.admin_note || '')}" placeholder="Admin internal note..." class="sm:col-span-6 rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5" />
                <button type="submit" class="sm:col-span-2 px-3 py-1.5 rounded-lg bg-indigo-600 text-white font-semibold">Update</button>
                <button type="button" data-ticket-del="${t.id}" class="sm:col-span-1 text-red-500 hover:underline">Del</button>
              </div>
            </form>`
            )
            .join('') || '<div class="text-muted py-4 text-center">No support requests submitted yet.</div>'}
        </div>
      </div>`;

    panel.querySelectorAll('[data-ticket-form]').forEach((f) => {
      f.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(f);
        await request(`/api/admin/support-tickets/${f.getAttribute('data-ticket-form')}`, {
          method: 'PATCH',
          body: JSON.stringify({ status: fd.get('status'), admin_note: fd.get('admin_note') }),
        });
        showToast('Support ticket updated.', 'success');
        loadAdminTab('support');
      });
    });
    panel.querySelectorAll('[data-ticket-del]').forEach((b) => {
      b.addEventListener('click', async () => {
        await request(`/api/admin/support-tickets/${b.getAttribute('data-ticket-del')}`, { method: 'DELETE' });
        loadAdminTab('support');
      });
    });
  }

  // ==================== 9. ALL SYSTEM SETTINGS ====================
  async function renderAllSettings(panel) {
    const { settings } = await request('/api/admin/settings');
    const groups = [
      { title: 'General & Branding', cats: ['branding', 'general'] },
      { title: 'Security & Access Control', cats: ['security'] },
      { title: 'Vector Engine Defaults', cats: ['engine'] },
      { title: 'Payments & Monetization', cats: ['payment', 'monetization'] },
    ];
    const knownKeys = new Set();
    groups.forEach((g) => settings.filter((s) => g.cats.includes(s.category)).forEach((s) => knownKeys.add(s.setting_key)));
    const customSettings = settings.filter((s) => !knownKeys.has(s.setting_key) && s.category !== 'limits');

    panel.innerHTML = `
      <form id="admin-all-settings-form" class="space-y-4 text-xs">
        ${groups
          .map((g) => {
            const items = settings.filter((s) => g.cats.includes(s.category));
            if (!items.length) return '';
            return `
            <div class="surface-card p-5 space-y-4">
              <h3 class="font-bold text-base">${escapeHtml(g.title)}</h3>
              <div class="grid sm:grid-cols-2 gap-4">
                ${items.map((s) => renderSettingControl(s)).join('')}
              </div>
            </div>`;
          })
          .join('')}

        ${customSettings.length ? `
          <div class="surface-card p-5 space-y-4">
            <h3 class="font-bold text-base">Custom Settings</h3>
            <div class="grid sm:grid-cols-2 gap-4">
              ${customSettings.map((s) => renderSettingControl(s)).join('')}
            </div>
          </div>` : ''}

        <div class="flex justify-end">
          <button type="submit" class="px-6 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold">Save All System Settings</button>
        </div>
      </form>

      <form id="admin-custom-setting-form" class="surface-card p-5 space-y-3 text-xs">
        <h3 class="font-bold text-sm">Add / Override Custom Setting</h3>
        <div class="grid sm:grid-cols-4 gap-3">
          <input name="key" required placeholder="setting_key" class="rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5" />
          <input name="value" required placeholder="setting_value" class="rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5" />
          <select name="category" class="rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5">
            <option value="general">general</option>
            <option value="branding">branding</option>
            <option value="security">security</option>
            <option value="engine">engine</option>
            <option value="payment">payment</option>
            <option value="limits">limits</option>
          </select>
          <button type="submit" class="px-4 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold">Add Setting</button>
        </div>
      </form>`;

    document.getElementById('admin-all-settings-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const payload = collectSettingsPayload(e.target);
      await request('/api/admin/settings', { method: 'PUT', body: JSON.stringify({ settings: payload }) });
      showToast('All system settings saved!', 'success');
      window.StockLineApp?.loadBootstrap();
    });

    document.getElementById('admin-custom-setting-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const k = String(fd.get('key')).trim();
      const v = String(fd.get('value'));
      const cat = String(fd.get('category'));
      await request('/api/admin/settings', {
        method: 'PUT',
        body: JSON.stringify({ settings: { [k]: v }, categories: { [k]: cat } }),
      });
      showToast(`Saved setting "${k}"`, 'success');
      window.StockLineApp?.loadBootstrap();
      loadAdminTab('settings');
    });
  }

  // ==================== 9B. ARTBOARD SYSTEM ====================
  async function renderArtboardSettings(panel) {
    const { settings } = await request('/api/admin/settings');
    const map = {};
    for (const s of settings) map[s.setting_key] = s.setting_value;

    const DEFAULT_PRESETS = '11000x6000,5000x5000,5000x3200,9000x3500,11000x3500,10000x4000';
    const enabled = (map.artboard_enabled ?? 'true') === 'true';
    const mode = map.artboard_mode || 'automatic';
    const minW = parseInt(map.artboard_min_width, 10) || 5000;
    const minH = parseInt(map.artboard_min_height, 10) || 300;
    const padPxRaw = parseInt(map.artboard_padding_px, 10);
    const paddingPx = Number.isFinite(padPxRaw) ? padPxRaw : 300;
    const presetsStr = map.artboard_presets || DEFAULT_PRESETS;

    const parsePresets = (raw) =>
      String(raw || DEFAULT_PRESETS)
        .split(/[\s,;]+/)
        .map((s) => s.trim())
        .filter((s) => /^\d{2,6}[xX×]\d{2,6}$/.test(s))
        .map((s) => s.toLowerCase().replace('×', 'x'));

    const presets = parsePresets(presetsStr);

    panel.innerHTML = `
      <form id="admin-artboard-form" class="space-y-4 text-xs">
        <div class="surface-card p-6 space-y-5">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 class="font-bold text-base">Artboard System &amp; Automatic Size Reference</h3>
              <p class="text-muted">Automatically place generated vectors onto standardized stock artboards using image size reference and minimum dimensions.</p>
            </div>
            <label class="inline-flex items-center gap-2 cursor-pointer px-3 py-1.5 rounded-xl border border-gray-300 dark:border-gray-700">
              <input id="ab-enabled" type="checkbox" ${enabled ? 'checked' : ''} class="accent-indigo-600 w-4 h-4" />
              <span class="font-semibold">Enable Artboard System</span>
            </label>
          </div>

          <div class="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label class="block font-semibold text-muted mb-1">Artboard Setup Mode</label>
              <select id="ab-mode" class="w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-2">
                <option value="automatic" ${mode === 'automatic' ? 'selected' : ''}>Automatic (Image Size Reference)</option>
                <option value="minimum_only" ${mode === 'minimum_only' ? 'selected' : ''}>Minimum Size Only (Proportional)</option>
                ${presets
                  .map((p) => `<option value="${escapeHtml(p)}" ${mode === p ? 'selected' : ''}>Fixed: ${escapeHtml(p)} px</option>`)
                  .join('')}
              </select>
            </div>
            <div>
              <label class="block font-semibold text-muted mb-1">Minimum Width (px)</label>
              <input id="ab-min-w" type="number" min="100" max="50000" value="${minW}" class="w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-2" />
            </div>
            <div>
              <label class="block font-semibold text-muted mb-1">Minimum Height (px)</label>
              <input id="ab-min-h" type="number" min="100" max="50000" value="${minH}" class="w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-2" />
            </div>
            <div>
              <label class="block font-semibold text-muted mb-1">Space Around / Margin (px)</label>
              <input id="ab-padding-px" type="number" min="0" max="2000" value="${paddingPx}" class="w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-2" />
            </div>
          </div>

          <div class="space-y-2">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <label class="font-semibold text-muted">Automatic Artboard Presets (Image Size Reference)</label>
              <button id="ab-reset-presets-btn" type="button" class="text-[11px] font-semibold text-indigo-500 hover:underline">Reset Default 6 Presets</button>
            </div>
            <div id="ab-preset-chips" class="flex flex-wrap gap-2"></div>
            <div class="flex flex-wrap gap-2 pt-1">
              <input id="ab-presets-input" type="text" value="${escapeHtml(presets.join(','))}" placeholder="11000x6000,5000x5000,..." class="flex-1 min-w-[240px] rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5 font-mono" />
              <input id="ab-add-preset-val" type="text" placeholder="e.g. 8000x4500" class="w-36 rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5 font-mono" />
              <button id="ab-add-preset-btn" type="button" class="px-3.5 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold">+ Add Preset</button>
            </div>
          </div>

          <div class="p-4 rounded-xl surface-subtle border border-gray-200 dark:border-gray-800 space-y-2">
            <div class="font-semibold">Image Size Reference Preview</div>
            <div class="flex flex-wrap items-center gap-2">
              <span class="text-muted">Test Image Size:</span>
              <input id="ab-sim-w" type="number" min="10" value="1920" class="w-24 rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2 py-1" />
              <span>×</span>
              <input id="ab-sim-h" type="number" min="10" value="1080" class="w-24 rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2 py-1" />
              <span class="text-muted">px</span>
              <span class="mx-2 text-muted">→</span>
              <span id="ab-sim-result" class="font-bold text-indigo-500"></span>
            </div>
          </div>

          <div class="flex justify-end">
            <button type="submit" class="px-6 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold">Save Artboard Settings</button>
          </div>
        </div>
      </form>
    `;

    const presetsInput = document.getElementById('ab-presets-input');
    const chipsWrap = document.getElementById('ab-preset-chips');
    const modeSelect = document.getElementById('ab-mode');

    function renderChipsAndSim() {
      const list = parsePresets(presetsInput.value);
      chipsWrap.innerHTML = list
        .map((p) => {
          const [w, h] = p.split('x').map(Number);
          const ratio = (w / h).toFixed(2);
          return `<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-500/10 border border-indigo-500/20 font-mono font-semibold">
            <span>${escapeHtml(p)}px</span>
            <span class="text-[10px] text-muted">(${ratio}:1)</span>
            <button type="button" data-remove-preset="${escapeHtml(p)}" class="text-red-500 hover:text-red-400 font-bold ml-1" title="Remove">×</button>
          </span>`;
        })
        .join('');

      chipsWrap.querySelectorAll('[data-remove-preset]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const rem = btn.getAttribute('data-remove-preset');
          const next = parsePresets(presetsInput.value).filter((x) => x !== rem);
          presetsInput.value = next.join(',');
          renderChipsAndSim();
        });
      });

      const curMode = modeSelect.value;
      const simW = Math.max(1, parseInt(document.getElementById('ab-sim-w').value, 10) || 1920);
      const simH = Math.max(1, parseInt(document.getElementById('ab-sim-h').value, 10) || 1080);
      const curMinW = Math.max(100, parseInt(document.getElementById('ab-min-w').value, 10) || 5000);
      const curMinH = Math.max(100, parseInt(document.getElementById('ab-min-h').value, 10) || 300);

      let outW = simW;
      let outH = simH;
      let label = '';
      if (curMode === 'minimum_only') {
        const s = Math.max(curMinW / simW, curMinH / simH, 1);
        outW = Math.max(curMinW, Math.round(simW * s));
        outH = Math.max(curMinH, Math.round(simH * s));
        label = `${outW}×${outH}px (Minimum Size)`;
      } else if (curMode !== 'automatic' && /^\d+x\d+$/.test(curMode)) {
        const [pw, ph] = curMode.split('x').map(Number);
        outW = Math.max(curMinW, pw);
        outH = Math.max(curMinH, ph);
        label = `${outW}×${outH}px (Fixed Preset)`;
      } else {
        const imgRatio = simW / simH;
        let best = list[0] || '5000x5000';
        let bestScore = Infinity;
        for (const p of list) {
          const [pw, ph] = p.split('x').map(Number);
          const score = Math.abs(Math.log((pw / ph) / imgRatio));
          if (score < bestScore) {
            bestScore = score;
            best = p;
          }
        }
        const [bw, bh] = best.split('x').map(Number);
        outW = Math.max(curMinW, bw);
        outH = Math.max(curMinH, bh);
        label = `${outW}×${outH}px (Auto-matched ${best})`;
      }
      document.getElementById('ab-sim-result').textContent = label;
    }

    renderChipsAndSim();
    ['ab-presets-input', 'ab-mode', 'ab-min-w', 'ab-min-h', 'ab-sim-w', 'ab-sim-h'].forEach((id) => {
      document.getElementById(id)?.addEventListener('input', renderChipsAndSim);
      document.getElementById(id)?.addEventListener('change', renderChipsAndSim);
    });

    document.getElementById('ab-add-preset-btn')?.addEventListener('click', () => {
      const valEl = document.getElementById('ab-add-preset-val');
      const cleaned = String(valEl.value || '').trim().toLowerCase().replace('×', 'x');
      if (!/^\d{2,6}x\d{2,6}$/.test(cleaned)) {
        return showToast('Enter preset as WIDTHxHEIGHT (e.g. 8000x4500)', 'error');
      }
      const next = parsePresets(`${presetsInput.value},${cleaned}`);
      presetsInput.value = next.join(',');
      valEl.value = '';
      renderChipsAndSim();
    });

    document.getElementById('ab-reset-presets-btn')?.addEventListener('click', () => {
      presetsInput.value = DEFAULT_PRESETS;
      renderChipsAndSim();
    });

    document.getElementById('admin-artboard-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const cleanPresets = parsePresets(presetsInput.value).join(',') || DEFAULT_PRESETS;
      const payload = {
        artboard_enabled: document.getElementById('ab-enabled').checked ? 'true' : 'false',
        artboard_mode: document.getElementById('ab-mode').value,
        artboard_min_width: String(Math.max(100, parseInt(document.getElementById('ab-min-w').value, 10) || 5000)),
        artboard_min_height: String(Math.max(100, parseInt(document.getElementById('ab-min-h').value, 10) || 300)),
        artboard_padding_px: String(Math.max(0, Math.min(2000, parseInt(document.getElementById('ab-padding-px').value, 10) || 0))),
        artboard_presets: cleanPresets,
      };
      await request('/api/admin/settings', {
        method: 'PUT',
        body: JSON.stringify({
          settings: payload,
          categories: {
            artboard_enabled: 'artboard',
            artboard_mode: 'artboard',
            artboard_min_width: 'artboard',
            artboard_min_height: 'artboard',
            artboard_padding_px: 'artboard',
            artboard_presets: 'artboard',
          },
        }),
      });
      showToast('Artboard settings saved!', 'success');
      window.StockLineApp?.loadBootstrap();
    });
  }

  // ==================== 10. USAGE & STORAGE LIMITS ====================
  async function renderLimits(panel) {
    const { settings } = await request('/api/admin/settings');
    const items = settings.filter((s) => s.category === 'limits');

    panel.innerHTML = `
      <form id="admin-limits-form" class="surface-card p-6 space-y-4 text-xs">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 class="font-bold text-base">Usage, Upload &amp; Storage Limits</h3>
            <p class="text-muted">Control guest quotas, upload size caps, batch queue limits, and auto-cleanup TTL.</p>
          </div>
          <button id="admin-cleanup-now-btn" type="button" class="px-3.5 py-2 rounded-xl border border-amber-500/40 text-amber-600 dark:text-amber-400 font-semibold hover:bg-amber-500/10">Run Cleanup Now</button>
        </div>
        <div class="grid sm:grid-cols-2 gap-4">
          ${items.map((s) => renderSettingControl(s)).join('')}
        </div>
        <button type="submit" class="px-5 py-2 rounded-xl bg-indigo-600 text-white font-semibold">Save Usage Limits</button>
      </form>`;

    document.getElementById('admin-cleanup-now-btn')?.addEventListener('click', async () => {
      const r = await request('/api/admin/cleanup-now', { method: 'POST' });
      showToast(r.message || 'Cleanup completed.', 'success');
    });

    document.getElementById('admin-limits-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const payload = collectSettingsPayload(e.target);
      await request('/api/admin/settings', { method: 'PUT', body: JSON.stringify({ settings: payload }) });
      showToast('Usage limits updated!', 'success');
      window.StockLineApp?.loadBootstrap();
    });
  }

  // ==================== 11. AI CONFIGS ====================
  async function renderAiConfigs(panel) {
    const { configs } = await request('/api/admin/ai-configs');
    panel.innerHTML = `
      <div class="surface-card p-5 space-y-3 text-xs">
        <div class="flex items-center justify-between">
          <div>
            <h3 class="font-bold text-base">AI Engine &amp; Vision APIs</h3>
            <p class="text-muted">Configure local OpenCV/Potrace engine and external vision/background removal providers.</p>
          </div>
          <button id="toggle-add-ai-btn" type="button" class="px-3.5 py-2 rounded-xl bg-indigo-600 text-white font-semibold">+ Add Provider</button>
        </div>
        <form id="admin-add-ai-form" class="hidden p-4 rounded-xl surface-subtle space-y-3 border border-indigo-500/20">
          <div class="grid sm:grid-cols-3 gap-3">
            <input name="provider" required placeholder="provider_key" class="rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5" />
            <input name="display_name" required placeholder="Display Name" class="rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5" />
            <input name="model_name" placeholder="Model Name" class="rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5" />
          </div>
          <div class="grid sm:grid-cols-2 gap-3">
            <input name="api_endpoint" placeholder="https://api..." class="rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5" />
            <input name="api_key" type="password" placeholder="API Key" class="rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5" />
          </div>
          <button type="submit" class="px-4 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold">Add Provider</button>
        </form>
      </div>

      <div class="space-y-4">
        ${configs
          .map(
            (c) => `
          <form data-ai-form="${c.id}" class="surface-card p-5 space-y-3 text-xs">
            <div class="flex items-center justify-between">
              <div>
                <h4 class="font-bold text-sm">${escapeHtml(c.display_name)}</h4>
                <div class="text-muted font-mono">${escapeHtml(c.provider)}</div>
              </div>
              <label class="flex items-center gap-1.5 font-semibold"><input type="checkbox" name="is_enabled" ${c.is_enabled ? 'checked' : ''} /> Enabled</label>
            </div>
            <div class="grid sm:grid-cols-4 gap-3">
              <div class="sm:col-span-2"><label class="block text-muted mb-1">Endpoint</label><input name="api_endpoint" value="${escapeHtml(c.api_endpoint)}" class="w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5" /></div>
              <div><label class="block text-muted mb-1">Model</label><input name="model_name" value="${escapeHtml(c.model_name)}" class="w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5" /></div>
              <div><label class="block text-muted mb-1">Priority</label><input type="number" name="priority" value="${c.priority}" class="w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5" /></div>
            </div>
            <div><label class="block text-muted mb-1">API Key</label><input name="api_key" type="password" placeholder="${c.has_key ? c.api_key_masked : 'Enter API Key'}" class="w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5" /></div>
            <button type="submit" class="px-4 py-1.5 rounded-xl bg-indigo-600 text-white font-semibold">Save AI Provider</button>
          </form>`
          )
          .join('')}
      </div>`;

    document.getElementById('toggle-add-ai-btn')?.addEventListener('click', () => {
      document.getElementById('admin-add-ai-form')?.classList.toggle('hidden');
    });
    document.getElementById('admin-add-ai-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const fd = new FormData(e.target);
        await request('/api/admin/ai-configs', { method: 'POST', body: JSON.stringify(Object.fromEntries(fd.entries())) });
        showToast('AI Provider added!', 'success');
        loadAdminTab('ai');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    panel.querySelectorAll('[data-ai-form]').forEach((f) => {
      f.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(f);
        await request(`/api/admin/ai-configs/${f.getAttribute('data-ai-form')}`, {
          method: 'PUT',
          body: JSON.stringify({
            api_endpoint: fd.get('api_endpoint'),
            model_name: fd.get('model_name'),
            api_key: fd.get('api_key'),
            priority: Number(fd.get('priority')),
            is_enabled: f.querySelector('[name="is_enabled"]').checked,
          }),
        });
        showToast('AI API configuration updated!', 'success');
      });
    });
  }

  // ==================== 12. ADS ====================
  async function renderAds(panel) {
    const { ads } = await request('/api/admin/ads');
    panel.innerHTML = `
      <form id="admin-new-ad" class="surface-card p-5 space-y-3 text-xs">
        <h3 class="font-bold text-sm">Create New Advertisement</h3>
        <div class="grid sm:grid-cols-3 gap-3">
          <input name="title" required placeholder="Campaign Title" class="rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5" />
          <select name="placement" class="rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5">
            <option value="homepage_banner">Homepage Banner</option>
            <option value="workspace_sidebar">Workspace Sidebar</option>
          </select>
          <input name="target_url" required placeholder="https://... or #pricing" class="rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5" />
        </div>
        <div class="grid sm:grid-cols-3 gap-3">
          <input name="badge_text" placeholder="Badge (e.g. Sponsored)" class="rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5" />
          <input name="headline" required placeholder="Ad Headline" class="rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5" />
          <input name="cta_text" placeholder="CTA Button Text (e.g. Upgrade Now)" class="rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5" />
        </div>
        <input name="description" placeholder="Ad Description" class="w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5" />
        <button type="submit" class="px-4 py-1.5 rounded-xl bg-indigo-600 text-white font-semibold">Add Advertisement</button>
      </form>
      <div class="surface-card p-5 space-y-2.5 text-xs">
        <h3 class="font-bold text-sm mb-2">Active &amp; Paused Ads</h3>
        ${ads
          .map(
            (a) => `
          <div class="flex items-center justify-between p-3 rounded-xl surface-subtle">
            <div>
              <div class="font-bold">${escapeHtml(a.title)} <span class="text-[10px] text-muted">(${a.placement})</span></div>
              <div class="text-muted">${escapeHtml(a.headline)} • ${a.impressions} views / ${a.clicks} clicks</div>
            </div>
            <div class="flex gap-2">
              <button data-ad-toggle="${a.id}" data-cur="${a.is_active}" class="px-2.5 py-1 rounded-lg border border-gray-300 dark:border-gray-700">${a.is_active ? 'Disable' : 'Enable'}</button>
              <button data-ad-del="${a.id}" class="px-2.5 py-1 rounded-lg text-red-500">Delete</button>
            </div>
          </div>`
          )
          .join('')}
      </div>`;

    document.getElementById('admin-new-ad')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      await request('/api/admin/ads', { method: 'POST', body: JSON.stringify(Object.fromEntries(fd.entries())) });
      showToast('Ad created!', 'success');
      loadAdminTab('ads');
    });
    panel.querySelectorAll('[data-ad-toggle]').forEach((b) => {
      b.addEventListener('click', async () => {
        await request(`/api/admin/ads/${b.getAttribute('data-ad-toggle')}`, {
          method: 'PUT',
          body: JSON.stringify({ is_active: b.getAttribute('data-cur') !== '1' }),
        });
        loadAdminTab('ads');
      });
    });
    panel.querySelectorAll('[data-ad-del]').forEach((b) => {
      b.addEventListener('click', async () => {
        await request(`/api/admin/ads/${b.getAttribute('data-ad-del')}`, { method: 'DELETE' });
        loadAdminTab('ads');
      });
    });
  }

  // ==================== 13. REPORTS & SYSTEM INFO ====================
  async function renderReports(panel) {
    const data = await request('/api/admin/reports');
    const sys = data.system || {};
    panel.innerHTML = `
      <div class="grid sm:grid-cols-4 gap-4 text-xs">
        <div class="surface-card p-4"><div class="text-muted">Database Engine</div><div class="text-base font-bold uppercase mt-1">${escapeHtml(sys.dbClient || 'sqlite')}</div></div>
        <div class="surface-card p-4"><div class="text-muted">Node.js Runtime</div><div class="text-base font-bold mt-1">${escapeHtml(sys.nodeVersion || '')}</div></div>
        <div class="surface-card p-4"><div class="text-muted">Server Uptime</div><div class="text-base font-bold mt-1">${sys.uptimeSec || 0}s</div></div>
        <div class="surface-card p-4"><div class="text-muted">Uploads / Outputs</div><div class="text-base font-bold mt-1">${sys.uploadsMb || 0} / ${sys.outputsMb || 0} MB</div></div>
      </div>

      <div class="surface-card p-5 space-y-4">
        <h3 class="font-bold text-base">Vector Engine Performance by Style</h3>
        <table class="w-full text-left text-xs">
          <thead class="border-b border-gray-200 dark:border-gray-800 text-muted">
            <tr><th class="py-2">Style</th><th class="py-2">Total</th><th class="py-2">Avg ms</th><th class="py-2">Avg Paths</th><th class="py-2">Avg Nodes</th></tr>
          </thead>
          <tbody class="divide-y divide-gray-200 dark:divide-gray-800">
            ${(data.enginePerformance || [])
              .map(
                (r) => `<tr><td class="py-2 font-semibold">${escapeHtml(r.style)}</td><td class="py-2">${r.total}</td><td class="py-2">${r.avg_ms} ms</td><td class="py-2">${r.avg_paths}</td><td class="py-2">${r.avg_nodes}</td></tr>`
              )
              .join('') || '<tr><td colspan="5" class="py-4 text-center text-muted">No completed conversions yet.</td></tr>'}
          </tbody>
        </table>
      </div>
      <div class="surface-card p-5 space-y-3">
        <h3 class="font-bold text-base">Top Contributors</h3>
        <div class="space-y-2 text-xs">
          ${(data.topUsers || [])
            .map(
              (u) => `<div class="flex justify-between p-2.5 rounded-xl surface-subtle"><span><strong>${escapeHtml(u.name)}</strong> (${escapeHtml(u.plan_name)})</span><span>${u.total_conversions} conversions • ${u.total_downloads} downloads</span></div>`
            )
            .join('')}
        </div>
      </div>`;
  }

  // ==================== 15. ADMIN ACCOUNT & PASSWORD ====================
  async function renderAdminAccount(panel) {
    const user = window.StockLineApp?.getUser();
    if (!user) return;

    panel.innerHTML = `
      ${renderPanelHeader(
        'Admin Account &amp; Password',
        'Update your administrator display name, login email/username, or change your account password.',
        'M15 7a2 2 0 012 2m4 0a6 6 0 01-7.743 5.743L11 17H9v2H7v2H4a1 1 0 01-1-1v-2.586a1 1 0 01.293-.707l5.964-5.964A6 6 0 1121 9z'
      )}

      <div class="grid md:grid-cols-2 gap-6">
        <div class="surface-card p-6 space-y-4">
          <div class="flex items-center gap-3">
            <div class="w-11 h-11 rounded-full bg-indigo-600/15 text-indigo-600 dark:text-indigo-400 font-bold text-sm flex items-center justify-center shrink-0">
              ${escapeHtml(initialsOf(user.name || user.email))}
            </div>
            <div>
              <h3 class="font-bold text-base">Admin Profile &amp; Username</h3>
              <p class="text-xs text-muted">Role: <span class="font-semibold text-indigo-600 dark:text-indigo-400 uppercase">${escapeHtml(user.role)}</span> • Status: <span class="font-semibold text-emerald-600 dark:text-emerald-400">${escapeHtml(user.status || 'active')}</span></p>
            </div>
          </div>

          <form id="admin-profile-form" class="space-y-3.5 text-xs">
            <div>
              <label class="block font-semibold mb-1">Admin Display Name</label>
              <input id="admin-acc-name" type="text" required value="${escapeHtml(user.name || '')}" class="w-full rounded-xl border border-gray-300 dark:border-gray-700 bg-transparent px-3 py-2 text-sm" />
            </div>
            <div>
              <label class="block font-semibold mb-1">Admin Login Email / Username</label>
              <input id="admin-acc-email" type="email" required value="${escapeHtml(user.email || '')}" class="w-full rounded-xl border border-gray-300 dark:border-gray-700 bg-transparent px-3 py-2 text-sm" />
              <p class="text-[11px] text-muted mt-1">Used to sign in to the Admin Portal.</p>
            </div>
            <button type="submit" class="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold transition">Save Admin Profile</button>
          </form>
        </div>

        <div class="surface-card p-6 space-y-4">
          <div>
            <h3 class="font-bold text-base">Change Admin Password</h3>
            <p class="text-xs text-muted mt-0.5">Verify your current password before setting a new one (minimum 6 characters).</p>
          </div>

          <form id="admin-password-form" class="space-y-3.5 text-xs">
            <div>
              <label class="block font-semibold mb-1">Current Password</label>
              <input id="admin-acc-curr-pw" type="password" required placeholder="Enter current password" class="w-full rounded-xl border border-gray-300 dark:border-gray-700 bg-transparent px-3 py-2 text-sm" />
            </div>
            <div>
              <label class="block font-semibold mb-1">New Password</label>
              <input id="admin-acc-new-pw" type="password" required minlength="6" placeholder="At least 6 characters" class="w-full rounded-xl border border-gray-300 dark:border-gray-700 bg-transparent px-3 py-2 text-sm" />
            </div>
            <div>
              <label class="block font-semibold mb-1">Confirm New Password</label>
              <input id="admin-acc-confirm-pw" type="password" required minlength="6" placeholder="Re-enter new password" class="w-full rounded-xl border border-gray-300 dark:border-gray-700 bg-transparent px-3 py-2 text-sm" />
            </div>
            <button type="submit" class="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold transition">Update Password</button>
          </form>
        </div>
      </div>`;

    document.getElementById('admin-profile-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const res = await request('/api/admin/account', {
          method: 'PUT',
          body: JSON.stringify({
            name: document.getElementById('admin-acc-name').value.trim(),
            email: document.getElementById('admin-acc-email').value.trim(),
          }),
        });
        window.StockLineApp?.setUser(res.user);
        const sidebarRole = document.getElementById('admin-sidebar-role');
        if (sidebarRole) sidebarRole.textContent = res.user.name || res.user.email;
        showToast(res.message || 'Admin profile updated!', 'success');
        renderAdminAccount(panel);
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    document.getElementById('admin-password-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const currentPassword = document.getElementById('admin-acc-curr-pw').value;
      const newPassword = document.getElementById('admin-acc-new-pw').value;
      const confirmPassword = document.getElementById('admin-acc-confirm-pw').value;

      if (newPassword !== confirmPassword) {
        return showToast('New password and confirmation do not match.', 'error');
      }

      try {
        const res = await request('/api/admin/account', {
          method: 'PUT',
          body: JSON.stringify({ currentPassword, newPassword }),
        });
        window.StockLineApp?.setUser(res.user);
        showToast('Admin password updated successfully!', 'success');
        e.target.reset();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  }

  function initAdmin() {
    document.querySelectorAll('.admin-nav-btn').forEach((btn) => {
      btn.addEventListener('click', () => loadAdminTab(btn.getAttribute('data-admin-tab')));
    });
    document.querySelectorAll('[data-admin-quick]').forEach((btn) => {
      btn.addEventListener('click', () => loadAdminTab(btn.getAttribute('data-admin-quick')));
    });
    document.getElementById('admin-sidebar-theme-btn')?.addEventListener('click', () => {
      document.getElementById('theme-toggle')?.click();
    });
    document.getElementById('admin-signin-btn')?.addEventListener('click', () => {
      window.StockLineApp?.openAuthModal('login');
    });
    document.getElementById('admin-refresh-btn')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      const icon = btn.querySelector('.refresh-icon');
      icon?.classList.add('animate-spin');
      btn.disabled = true;
      try {
        await loadAdminTab(activeTab);
        showToast('Admin panel refreshed.', 'success');
      } finally {
        icon?.classList.remove('animate-spin');
        btn.disabled = false;
      }
    });
    document.getElementById('admin-csv-export')?.addEventListener('click', (e) => {
      e.preventDefault();
      downloadFile('/api/admin/reports?export=csv', 'stockline-report.csv')
        .then(() => showToast('CSV report downloaded!', 'success'))
        .catch((err) => showToast(err.message, 'error'));
    });
  }

  // ==================== 9B. LOGO, HEADER MENU & FOOTER ====================
  const DEFAULT_HEADER_MENU = [
    { label: 'Home', target: 'home', url: '#home', enabled: true },
    { label: 'Converter Studio', target: 'workspace', url: '#workspace', enabled: true },
    { label: 'Pricing', target: 'pricing', url: '#pricing', enabled: true },
    { label: 'Support', target: 'support', url: '#support', enabled: true },
  ];

  const DEFAULT_FOOTER_LINKS = [
    { label: 'Home', target: 'home', url: '#home', enabled: true },
    { label: 'Converter Studio', target: 'workspace', url: '#workspace', enabled: true },
    { label: 'Pricing', target: 'pricing', url: '#pricing', enabled: true },
    { label: 'Support', target: 'support', url: '#support', enabled: true },
    { label: 'Dashboard', target: 'dashboard', url: '#dashboard', enabled: true },
  ];

  function parseMenuJson(raw, fallback) {
    try {
      const parsed = JSON.parse(raw || '');
      if (Array.isArray(parsed) && parsed.length) return parsed;
    } catch {}
    return fallback.map((x) => ({ ...x }));
  }

  function renderMenuRows(container, items) {
    const targetOpts = [
      { value: 'home', label: 'Home' },
      { value: 'workspace', label: 'Converter Studio' },
      { value: 'pricing', label: 'Pricing' },
      { value: 'support', label: 'Support' },
      { value: 'dashboard', label: 'Dashboard' },
      { value: 'external', label: 'Custom URL' },
    ];
    container.innerHTML = items.map((it, idx) => `
      <div data-menu-row="${idx}" class="grid sm:grid-cols-12 gap-2 items-center p-2.5 rounded-xl border border-gray-200 dark:border-gray-800 surface-subtle">
        <div class="sm:col-span-3">
          <input data-menu-field="label" value="${escapeHtml(it.label || '')}" placeholder="Label (e.g. Home)" class="w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5 text-xs" />
        </div>
        <div class="sm:col-span-3">
          <select data-menu-field="target" class="w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 px-2 py-1.5 text-xs">
            ${targetOpts.map((o) => `<option value="${o.value}" ${it.target === o.value ? 'selected' : ''}>${o.label}</option>`).join('')}
          </select>
        </div>
        <div class="sm:col-span-3">
          <input data-menu-field="url" value="${escapeHtml(it.url || '')}" placeholder="https://... or #home" class="w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5 text-xs" />
        </div>
        <div class="sm:col-span-2 flex items-center gap-1.5">
          <label class="inline-flex items-center gap-1.5 cursor-pointer text-xs">
            <input type="checkbox" data-menu-field="enabled" ${it.enabled !== false ? 'checked' : ''} class="w-4 h-4 rounded" />
            <span>Show</span>
          </label>
        </div>
        <div class="sm:col-span-1 text-right">
          <button type="button" data-menu-remove="${idx}" class="text-red-500 hover:underline text-[11px] font-semibold">✕</button>
        </div>
      </div>
    `).join('');

    container.querySelectorAll('[data-menu-remove]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const current = collectMenuRows(container);
        current.splice(Number(btn.getAttribute('data-menu-remove')), 1);
        renderMenuRows(container, current);
      });
    });
  }

  function collectMenuRows(container) {
    const rows = [];
    container.querySelectorAll('[data-menu-row]').forEach((row) => {
      const label = row.querySelector('[data-menu-field="label"]')?.value.trim() || '';
      const target = row.querySelector('[data-menu-field="target"]')?.value || 'home';
      const url = row.querySelector('[data-menu-field="url"]')?.value.trim() || `#${target}`;
      const enabled = Boolean(row.querySelector('[data-menu-field="enabled"]')?.checked);
      if (label) rows.push({ label, target, url, enabled });
    });
    return rows;
  }

  async function renderAppearance(panel) {
    const { settings } = await request('/api/admin/settings');
    const s = {};
    if (Array.isArray(settings)) {
      for (const row of settings) s[row.setting_key] = row.setting_value;
    } else if (settings && typeof settings === 'object') {
      Object.assign(s, settings);
    }
    const headerItems = parseMenuJson(s.header_menu_json, DEFAULT_HEADER_MENU);
    const footerItems = parseMenuJson(s.footer_links_json, DEFAULT_FOOTER_LINKS);
    const footerVisible = s.footer_visible !== 'false';
    const currentLogo = s.logo_url || '';

    panel.innerHTML = `
      <form id="admin-appearance-form" class="space-y-5 text-xs">
        <!-- Header Bar -->
        <div class="surface-card p-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 class="font-bold text-base">Logo, Header Menu &amp; Footer</h3>
            <p class="text-muted">Customize your website logo, brand badge, top navigation links, and footer content.</p>
          </div>
          <button type="submit" class="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold">Save All Changes</button>
        </div>

        <!-- 1. Logo & Brand -->
        <div class="surface-card p-5 space-y-4">
          <h4 class="font-bold text-sm">1. Site Logo &amp; Brand</h4>
          <div class="grid md:grid-cols-12 gap-4 items-center">
            <div class="md:col-span-4 p-4 rounded-xl surface-subtle border border-gray-200 dark:border-gray-800 flex items-center gap-3">
              <div id="app-logo-preview" class="w-10 h-10 rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center text-white overflow-hidden shrink-0">
                ${currentLogo
                  ? `<img src="${escapeHtml(currentLogo)}" alt="Logo" class="w-full h-full object-contain" />`
                  : `<svg class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="2.2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" /></svg>`}
              </div>
              <div>
                <div id="app-brand-preview" class="font-bold text-sm">${escapeHtml(s.site_name || 'StockLine AI')}</div>
                <span id="app-badge-preview" class="inline-block text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-indigo-500/10 text-indigo-600 dark:text-indigo-400">${escapeHtml(s.site_badge !== undefined ? s.site_badge : 'Vector v2')}</span>
              </div>
            </div>

            <div class="md:col-span-8 grid sm:grid-cols-2 gap-3">
              <div>
                <label class="block text-muted mb-1">Brand Name</label>
                <input id="app-site-name" value="${escapeHtml(s.site_name || 'StockLine AI')}" class="w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5" />
              </div>
              <div>
                <label class="block text-muted mb-1">Brand Badge (leave blank to hide)</label>
                <input id="app-site-badge" value="${escapeHtml(s.site_badge !== undefined ? s.site_badge : 'Vector v2')}" placeholder="e.g. Vector v2" class="w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5" />
              </div>
              <div class="sm:col-span-2">
                <label class="block text-muted mb-1">Logo Image URL or Upload</label>
                <div class="flex flex-wrap gap-2">
                  <input id="app-logo-url" value="${escapeHtml(currentLogo)}" placeholder="https://... or upload an image file" class="flex-1 min-w-[200px] rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5" />
                  <label class="px-3 py-1.5 rounded-lg border border-gray-300 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-800 cursor-pointer font-semibold">
                    Upload Logo
                    <input id="app-logo-file" type="file" accept="image/*" class="hidden" />
                  </label>
                  <button id="app-logo-reset" type="button" class="px-3 py-1.5 rounded-lg border border-gray-300 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-800 text-muted font-semibold">Reset Icon</button>
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- 2. Header Menu -->
        <div class="surface-card p-5 space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 class="font-bold text-sm">2. Header Navigation Menu</h4>
              <p class="text-muted text-[11px]">Edit labels, targets, custom URLs, or turn any menu item ON/OFF.</p>
            </div>
            <div class="flex gap-2">
              <button id="app-reset-header-btn" type="button" class="px-2.5 py-1.5 rounded-lg border border-gray-300 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-800 font-semibold">Reset Default</button>
              <button id="app-add-header-btn" type="button" class="px-3 py-1.5 rounded-lg bg-indigo-600 text-white font-semibold">+ Add Menu Item</button>
            </div>
          </div>
          <div id="app-header-rows" class="space-y-2"></div>
        </div>

        <!-- 3. Footer -->
        <div class="surface-card p-5 space-y-4">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 class="font-bold text-sm">3. Footer Settings &amp; Links</h4>
              <p class="text-muted text-[11px]">Customize footer brand, copyright/tagline, links, or hide footer completely.</p>
            </div>
            <label class="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border border-gray-200 dark:border-gray-700 cursor-pointer select-none">
              <input id="app-footer-visible" type="checkbox" ${footerVisible ? 'checked' : ''} class="w-4 h-4 rounded" />
              <span class="font-semibold">Show Footer on Site</span>
            </label>
          </div>

          <div class="grid sm:grid-cols-2 gap-3">
            <div>
              <label class="block text-muted mb-1">Footer Brand Name</label>
              <input id="app-footer-brand" value="${escapeHtml(s.footer_brand || s.site_name || 'StockLine AI')}" class="w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5" />
            </div>
            <div>
              <label class="block text-muted mb-1">Footer Text / Copyright</label>
              <input id="app-footer-text" value="${escapeHtml(s.footer_text || 'Genuine OpenCV + Potrace Stock Line Vector Artwork')}" class="w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5" />
            </div>
          </div>

          <div class="flex items-center justify-between pt-1">
            <span class="font-semibold text-muted">Footer Links</span>
            <div class="flex gap-2">
              <button id="app-reset-footer-btn" type="button" class="px-2.5 py-1.5 rounded-lg border border-gray-300 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-800 font-semibold">Reset Default</button>
              <button id="app-add-footer-btn" type="button" class="px-3 py-1.5 rounded-lg bg-indigo-600 text-white font-semibold">+ Add Footer Link</button>
            </div>
          </div>
          <div id="app-footer-rows" class="space-y-2"></div>

          <!-- Social Media Icon Links -->
          <div class="pt-3 border-t border-gray-200 dark:border-gray-800 space-y-2.5">
            <div>
              <span class="font-semibold text-sm">Social Media Icon Links</span>
              <p class="text-muted text-[11px]">Add your social profile URLs and toggle which icons appear in the website footer.</p>
            </div>
            <div class="grid sm:grid-cols-2 gap-3" id="app-social-grid">
              ${(() => {
                let soc = {};
                try { soc = JSON.parse(s.footer_social_json || '{}'); } catch {}
                const platforms = [
                  { key: 'facebook', name: 'Facebook', placeholder: 'https://facebook.com/yourpage', color: 'text-blue-600' },
                  { key: 'whatsapp', name: 'WhatsApp', placeholder: 'https://wa.me/88017XXXXXXXX', color: 'text-emerald-600' },
                  { key: 'youtube',  name: 'YouTube',  placeholder: 'https://youtube.com/@yourchannel', color: 'text-red-600' },
                  { key: 'telegram', name: 'Telegram', placeholder: 'https://t.me/yourusername', color: 'text-sky-500' },
                ];
                return platforms.map((pl) => {
                  const cur = soc[pl.key] || {};
                  const isShown = cur.enabled !== undefined ? Boolean(cur.enabled) : true;
                  return `
                  <div class="p-3 rounded-xl border border-gray-200 dark:border-gray-800 surface-subtle space-y-2">
                    <div class="flex items-center justify-between">
                      <span class="font-bold text-xs ${pl.color}">${pl.name}</span>
                      <label class="inline-flex items-center gap-1.5 cursor-pointer text-[11px]">
                        <input type="checkbox" id="app-social-${pl.key}-enabled" ${isShown ? 'checked' : ''} class="w-4 h-4 rounded" />
                        <span>Show Icon</span>
                      </label>
                    </div>
                    <input id="app-social-${pl.key}-url" type="url" value="${escapeHtml(cur.url || '')}" placeholder="${pl.placeholder}" class="w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2.5 py-1.5 text-xs" />
                  </div>`;
                }).join('');
              })()}
            </div>
          </div>
        </div>

        <div class="flex justify-end">
          <button type="submit" class="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold">Save Logo, Header &amp; Footer</button>
        </div>
      </form>
    `;

    const headerRowsEl = document.getElementById('app-header-rows');
    const footerRowsEl = document.getElementById('app-footer-rows');
    renderMenuRows(headerRowsEl, headerItems);
    renderMenuRows(footerRowsEl, footerItems);

    const updateLogoPreview = () => {
      const url = document.getElementById('app-logo-url')?.value.trim() || '';
      const prev = document.getElementById('app-logo-preview');
      if (prev) {
        if (url) {
          prev.className = 'w-10 h-10 rounded-xl flex items-center justify-center overflow-hidden shrink-0';
          prev.innerHTML = `<img src="${escapeHtml(url)}" alt="Logo" class="w-full h-full object-contain" />`;
        } else {
          prev.className = 'w-10 h-10 rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center text-white overflow-hidden shrink-0';
          prev.innerHTML = `<svg class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="2.2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" /></svg>`;
        }
      }
      const bPrev = document.getElementById('app-brand-preview');
      if (bPrev) bPrev.textContent = document.getElementById('app-site-name')?.value || 'StockLine AI';
      const bdPrev = document.getElementById('app-badge-preview');
      if (bdPrev) {
        const bTxt = document.getElementById('app-site-badge')?.value.trim() || '';
        bdPrev.textContent = bTxt;
        bdPrev.classList.toggle('hidden', !bTxt);
      }
    };

    document.getElementById('app-site-name')?.addEventListener('input', updateLogoPreview);
    document.getElementById('app-site-badge')?.addEventListener('input', updateLogoPreview);
    document.getElementById('app-logo-url')?.addEventListener('input', updateLogoPreview);
    document.getElementById('app-logo-reset')?.addEventListener('click', () => {
      document.getElementById('app-logo-url').value = '';
      updateLogoPreview();
    });

    document.getElementById('app-logo-file')?.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          document.getElementById('app-logo-url').value = reader.result;
          updateLogoPreview();
        }
      };
      reader.readAsDataURL(file);
    });

    document.getElementById('app-add-header-btn')?.addEventListener('click', () => {
      const cur = collectMenuRows(headerRowsEl);
      cur.push({ label: 'New Link', target: 'external', url: 'https://', enabled: true });
      renderMenuRows(headerRowsEl, cur);
    });
    document.getElementById('app-reset-header-btn')?.addEventListener('click', () => {
      renderMenuRows(headerRowsEl, DEFAULT_HEADER_MENU.map((x) => ({ ...x })));
    });

    document.getElementById('app-add-footer-btn')?.addEventListener('click', () => {
      const cur = collectMenuRows(footerRowsEl);
      cur.push({ label: 'New Link', target: 'external', url: 'https://', enabled: true });
      renderMenuRows(footerRowsEl, cur);
    });
    document.getElementById('app-reset-footer-btn')?.addEventListener('click', () => {
      renderMenuRows(footerRowsEl, DEFAULT_FOOTER_LINKS.map((x) => ({ ...x })));
    });

    document.getElementById('admin-appearance-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const nextHeader = collectMenuRows(headerRowsEl);
        const nextFooter = collectMenuRows(footerRowsEl);
        const footerSocial = {
          facebook: {
            url: document.getElementById('app-social-facebook-url')?.value.trim() || '',
            enabled: Boolean(document.getElementById('app-social-facebook-enabled')?.checked),
          },
          whatsapp: {
            url: document.getElementById('app-social-whatsapp-url')?.value.trim() || '',
            enabled: Boolean(document.getElementById('app-social-whatsapp-enabled')?.checked),
          },
          youtube: {
            url: document.getElementById('app-social-youtube-url')?.value.trim() || '',
            enabled: Boolean(document.getElementById('app-social-youtube-enabled')?.checked),
          },
          telegram: {
            url: document.getElementById('app-social-telegram-url')?.value.trim() || '',
            enabled: Boolean(document.getElementById('app-social-telegram-enabled')?.checked),
          },
        };
        const payload = {
          site_name: document.getElementById('app-site-name').value.trim() || 'StockLine AI',
          site_badge: document.getElementById('app-site-badge').value.trim(),
          logo_url: document.getElementById('app-logo-url').value.trim(),
          header_menu_json: JSON.stringify(nextHeader),
          footer_visible: document.getElementById('app-footer-visible').checked ? 'true' : 'false',
          footer_brand: document.getElementById('app-footer-brand').value.trim(),
          footer_text: document.getElementById('app-footer-text').value.trim(),
          footer_links_json: JSON.stringify(nextFooter),
          footer_social_json: JSON.stringify(footerSocial),
        };
        await request('/api/admin/settings', {
          method: 'PUT',
          body: JSON.stringify({
            settings: payload,
            categories: {
              site_name: 'branding',
              site_badge: 'branding',
              logo_url: 'branding',
              header_menu_json: 'branding',
              footer_visible: 'branding',
              footer_brand: 'branding',
              footer_text: 'branding',
              footer_links_json: 'branding',
              footer_social_json: 'branding',
            },
          }),
        });
        showToast('Logo, Header & Footer updated!', 'success');
        window.StockLineApp?.loadBootstrap();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  }

  window.StockLineAdmin = {
    init: initAdmin,
    load: () => loadAdminTab(activeTab),
  };
})();
