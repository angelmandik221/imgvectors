(function () {
  const { request, downloadFile, showToast, escapeHtml, getToken } = window.StockLineAPI;

  let currentTab = 'history';
  let overviewData = null;
  let historyFilterMode = 'all';
  let historySearchQuery = '';

  const MODE_LABEL_MAP = {
    stock_stroke_only: '1-Stroke',
    stock_line_only: 'Fill',
    color_vector: 'Color Fill',
    color_stroke: 'Color 1-Stroke',
  };

  function getInitials(name, email) {
    const src = (name || email || 'SL').trim();
    const parts = src.split(/\s+/);
    if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
    return src.slice(0, 2).toUpperCase();
  }

  function renderStats() {
    if (!overviewData) return;
    const s = overviewData.stats;
    const sub = overviewData.subscription;
    const user = window.StockLineApp?.getUser();

    document.getElementById('dash-stat-converted').textContent = s.total_converted;
    document.getElementById('dash-stat-downloads').textContent = s.total_downloads;
    document.getElementById('dash-stat-saved').textContent = s.saved_count;
    document.getElementById('dash-stat-credits').textContent = `${s.credits_used} / ${s.credits_limit}`;

    const rem = Math.max(0, Number(s.credits_limit || 0) - Number(s.credits_used || 0));
    const subEl = document.getElementById('dash-stat-credits-sub');
    if (subEl) subEl.textContent = `${rem} remaining this cycle`;

    const pct = Math.min(100, Math.round((Number(s.credits_used || 0) / Math.max(1, Number(s.credits_limit || 1))) * 100));
    const barEl = document.getElementById('dash-credit-bar');
    if (barEl) barEl.style.width = `${pct}%`;

    const sideCred = document.getElementById('dash-sidebar-credits');
    if (sideCred) sideCred.textContent = `${s.credits_used} / ${s.credits_limit}`;

    const histBadge = document.getElementById('dash-badge-history');
    if (histBadge) histBadge.textContent = (overviewData.history || []).length;
    const savedBadge = document.getElementById('dash-badge-saved');
    if (savedBadge) savedBadge.textContent = (overviewData.savedProjects || []).length;

    const heroPlan = document.getElementById('dash-hero-plan');
    if (heroPlan) heroPlan.textContent = sub?.name || 'Starter Free';

    if (user) {
      const greetingEl = document.getElementById('dash-hero-greeting');
      if (greetingEl) greetingEl.textContent = `Welcome back, ${user.name.split(' ')[0]}`;
      const nameEl = document.getElementById('dash-user-name');
      if (nameEl) nameEl.textContent = user.name;
      const emailEl = document.getElementById('dash-user-email');
      if (emailEl) emailEl.textContent = user.email;
      const avEl = document.getElementById('dash-avatar-initials');
      if (avEl) avEl.textContent = getInitials(user.name, user.email);
    }
  }

  async function loadDashboard() {
    const authReq = document.getElementById('dash-auth-required');
    const content = document.getElementById('dash-content');

    if (!getToken()) {
      authReq?.classList.remove('hidden');
      content?.classList.add('hidden');
      return;
    }

    authReq?.classList.add('hidden');
    content?.classList.remove('hidden');

    try {
      overviewData = await request('/api/dashboard/overview');
      renderStats();
      renderTab(currentTab);
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  function renderTab(tab) {
    currentTab = tab;
    document.querySelectorAll('.dash-tab-btn').forEach((b) => {
      b.classList.toggle('active', b.getAttribute('data-dash-tab') === tab);
    });
    document.querySelectorAll('.dash-panel').forEach((p) => p.classList.add('hidden'));
    document.getElementById(`dash-panel-${tab}`)?.classList.remove('hidden');

    if (!overviewData) return;

    if (tab === 'history') renderHistoryPanel();
    if (tab === 'saved') renderSavedPanel();
    if (tab === 'account') renderAccountPanel();
    if (tab === 'subscription') renderSubscriptionPanel();
    if (tab === 'invoices') renderInvoicesPanel();
  }

  function renderHistoryPanel() {
    const panel = document.getElementById('dash-panel-history');
    const allRows = overviewData.history || [];
    if (!allRows.length) {
      panel.innerHTML = `
        <div class="text-center py-10 space-y-3">
          <div class="w-12 h-12 rounded-2xl bg-indigo-500/12 text-indigo-600 dark:text-indigo-400 flex items-center justify-center mx-auto">
            <svg class="w-6 h-6" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"/></svg>
          </div>
          <div class="text-sm font-bold">No vector conversions yet</div>
          <p class="text-xs text-muted max-w-sm mx-auto">Upload any raster image (including low-res icons) in Converter Studio to generate smooth microstock vectors.</p>
          <button data-nav="workspace" class="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold">Launch Converter Studio</button>
        </div>`;
      panel.querySelector('[data-nav="workspace"]')?.addEventListener('click', () => window.StockLineApp?.navigate('workspace'));
      return;
    }

    const filtered = allRows.filter((r) => {
      const q = historySearchQuery.trim().toLowerCase();
      const title = (r.project_title || r.original_name || '').toLowerCase();
      const matchesQ = !q || title.includes(q) || (r.vector_mode || '').toLowerCase().includes(q);
      if (!matchesQ) return false;
      if (historyFilterMode === 'color') return r.vector_mode === 'color_vector' || r.vector_mode === 'color_stroke';
      if (historyFilterMode === 'stroke') return r.vector_mode === 'stock_stroke_only' || r.vector_mode === 'color_stroke';
      return true;
    });

    panel.innerHTML = `
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
        <div class="flex flex-wrap items-center gap-1.5">
          ${[
            { k: 'all', l: 'All Jobs' },
            { k: 'color', l: 'Color Vectors' },
            { k: 'stroke', l: '1-Stroke Paths' },
          ]
            .map(
              (f) => `<button data-hist-filter="${f.k}" class="px-3 py-1 rounded-lg text-[11px] font-semibold transition ${
                historyFilterMode === f.k ? 'bg-indigo-600 text-white' : 'surface-subtle text-muted hover:text-indigo-600'
              }">${f.l}</button>`
            )
            .join('')}
        </div>
        <div class="relative w-full sm:w-64">
          <input id="dash-hist-search" type="search" value="${escapeHtml(historySearchQuery)}" placeholder="Search project name..." class="w-full rounded-xl border border-gray-300 dark:border-gray-700 bg-transparent pl-8 pr-3 py-1.5 text-xs focus:outline-none focus:border-indigo-500" />
          <svg class="w-3.5 h-3.5 text-muted absolute left-2.5 top-2" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"/></svg>
        </div>
      </div>
      ${
        !filtered.length
          ? '<div class="text-xs text-muted text-center py-8">No matching projects found for your filter.</div>'
          : `<table class="admin-table w-full text-left text-xs">
              <thead>
                <tr>
                  <th>Project</th>
                  <th>Vector Mode</th>
                  <th>Paths / Nodes</th>
                  <th>Status</th>
                  <th class="text-right">Actions</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-gray-200 dark:divide-gray-800">
                ${filtered
                  .map(
                    (r) => `
                  <tr>
                    <td>
                      <div class="font-semibold truncate max-w-[230px]">${escapeHtml(r.project_title || r.original_name)}</div>
                      <div class="text-[10px] text-muted">${r.processing_ms ? `${r.processing_ms} ms` : 'Ready'}</div>
                    </td>
                    <td>
                      <span class="px-2 py-0.5 rounded-md surface-subtle text-[11px] font-semibold">${escapeHtml(MODE_LABEL_MAP[r.vector_mode] || r.style || 'Vector')}</span>
                    </td>
                    <td class="tabular-nums text-muted">${r.path_count || 0} / ${r.node_count || 0}</td>
                    <td>
                      <span class="px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                        r.status === 'completed' ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400' : 'bg-amber-500/15 text-amber-600'
                      }">${escapeHtml(r.status)}</span>
                    </td>
                    <td class="text-right whitespace-nowrap space-x-1">
                      <button data-open-ws="${r.uuid}" class="px-2.5 py-1 rounded-lg bg-indigo-500/12 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-500/20 font-semibold transition">Open</button>
                      <button data-toggle-save="${r.uuid}" class="px-2 py-1 rounded-lg border border-gray-300 dark:border-gray-700 hover:border-amber-400 ${r.is_saved ? 'text-amber-500' : ''}" title="Toggle favorite">${r.is_saved ? '★' : '☆'}</button>
                      <button data-dl-fmt="svg" data-uuid="${r.uuid}" class="px-2 py-1 rounded-lg border border-gray-300 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-800 font-semibold">SVG</button>
                      <button data-dl-fmt="eps" data-uuid="${r.uuid}" class="px-2 py-1 rounded-lg border border-gray-300 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-800 font-semibold">EPS</button>
                      <button data-dl-fmt="pdf" data-uuid="${r.uuid}" class="px-2 py-1 rounded-lg border border-gray-300 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-800 font-semibold">PDF</button>
                      <button data-del-conv="${r.uuid}" class="px-2 py-1 rounded-lg text-red-500 hover:bg-red-500/10" title="Delete">✕</button>
                    </td>
                  </tr>`
                  )
                  .join('')}
              </tbody>
            </table>`
      }`;

    panel.querySelectorAll('[data-hist-filter]').forEach((b) => {
      b.addEventListener('click', () => {
        historyFilterMode = b.getAttribute('data-hist-filter');
        renderHistoryPanel();
      });
    });
    const searchEl = document.getElementById('dash-hist-search');
    searchEl?.addEventListener('input', (e) => {
      historySearchQuery = e.target.value;
      renderHistoryPanel();
      const reEl = document.getElementById('dash-hist-search');
      if (reEl) {
        reEl.focus();
        reEl.setSelectionRange(reEl.value.length, reEl.value.length);
      }
    });

    panel.querySelectorAll('[data-open-ws]').forEach((b) => {
      b.addEventListener('click', () => window.StockLineWorkspace.openExistingConversion(b.getAttribute('data-open-ws')));
    });
    panel.querySelectorAll('[data-dl-fmt]').forEach((b) => {
      b.addEventListener('click', () => {
        const u = b.getAttribute('data-uuid');
        const fmt = b.getAttribute('data-dl-fmt');
        downloadFile(`/api/export/${u}/${fmt}`, `vector-${u.slice(0, 8)}.${fmt}`).catch((e) => showToast(e.message, 'error'));
      });
    });
    panel.querySelectorAll('[data-toggle-save]').forEach((b) => {
      b.addEventListener('click', async () => {
        await request(`/api/dashboard/projects/${b.getAttribute('data-toggle-save')}/save`, { method: 'POST', body: '{}' });
        loadDashboard();
      });
    });
    panel.querySelectorAll('[data-del-conv]').forEach((b) => {
      b.addEventListener('click', async () => {
        await request(`/api/dashboard/conversions/${b.getAttribute('data-del-conv')}`, { method: 'DELETE' });
        showToast('Conversion deleted.', 'info');
        loadDashboard();
      });
    });
  }

  function renderSavedPanel() {
    const panel = document.getElementById('dash-panel-saved');
    const saved = overviewData.savedProjects || [];
    if (!saved.length) {
      panel.innerHTML = '<div class="col-span-full surface-card p-10 text-center text-sm text-muted">No saved projects yet. Click "Save Project" inside Converter Studio or star an item in your history.</div>';
      return;
    }

    panel.innerHTML = saved
      .map(
        (p) => `
      <div class="surface-card overflow-hidden flex flex-col justify-between group hover:border-indigo-500/45 transition">
        <div class="dash-project-preview h-28 px-4 py-3 flex items-between flex-col justify-between border-b border-gray-200 dark:border-gray-800">
          <div class="flex items-center justify-between gap-2">
            <span class="px-2 py-0.5 rounded-md bg-white/85 dark:bg-gray-900/85 text-[10px] font-bold">${escapeHtml(MODE_LABEL_MAP[p.vector_mode] || p.style || 'Vector')}</span>
            <button data-unstar="${p.uuid}" class="text-amber-500 text-sm hover:scale-110 transition" title="Remove from saved">★</button>
          </div>
          <div class="text-[11px] font-mono text-muted">${p.path_count || 0} paths • ${p.node_count || 0} nodes</div>
        </div>
        <div class="p-4 space-y-3">
          <div class="font-bold text-sm truncate">${escapeHtml(p.project_title || p.original_name)}</div>
          <div class="flex gap-1.5">
            <button data-open-ws="${p.uuid}" class="flex-1 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition">Open in Studio</button>
            <button data-dl-fmt="svg" data-uuid="${p.uuid}" class="px-2.5 py-1.5 rounded-xl border border-gray-300 dark:border-gray-700 text-xs font-semibold hover:bg-gray-100 dark:hover:bg-gray-800">SVG</button>
            <button data-dl-fmt="eps" data-uuid="${p.uuid}" class="px-2.5 py-1.5 rounded-xl border border-gray-300 dark:border-gray-700 text-xs font-semibold hover:bg-gray-100 dark:hover:bg-gray-800">EPS</button>
          </div>
        </div>
      </div>`
      )
      .join('');

    panel.querySelectorAll('[data-open-ws]').forEach((b) => {
      b.addEventListener('click', () => window.StockLineWorkspace.openExistingConversion(b.getAttribute('data-open-ws')));
    });
    panel.querySelectorAll('[data-dl-fmt]').forEach((b) => {
      b.addEventListener('click', () => {
        const u = b.getAttribute('data-uuid');
        const fmt = b.getAttribute('data-dl-fmt');
        downloadFile(`/api/export/${u}/${fmt}`, `project-${u.slice(0, 8)}.${fmt}`).catch((e) => showToast(e.message, 'error'));
      });
    });
    panel.querySelectorAll('[data-unstar]').forEach((b) => {
      b.addEventListener('click', async () => {
        await request(`/api/dashboard/projects/${b.getAttribute('data-unstar')}/save`, { method: 'POST', body: '{}' });
        loadDashboard();
      });
    });
  }

  function renderAccountPanel() {
    const panel = document.getElementById('dash-panel-account');
    const user = window.StockLineApp?.getUser();
    if (!user) return;

    panel.innerHTML = `
      <div class="grid md:grid-cols-2 gap-5">
        <div class="surface-card p-6">
          <h3 class="font-bold text-base mb-1">Profile &amp; Security</h3>
          <p class="text-xs text-muted mb-4">Update your creator name or rotate your account password.</p>
          <form id="dash-profile-form" class="space-y-3.5">
            <div>
              <label class="block text-xs font-semibold mb-1">Full Name</label>
              <input id="prof-name" type="text" value="${escapeHtml(user.name)}" class="w-full rounded-xl border border-gray-300 dark:border-gray-700 bg-transparent px-3 py-2 text-sm" />
            </div>
            <div>
              <label class="block text-xs font-semibold mb-1">Email</label>
              <input type="email" disabled value="${escapeHtml(user.email)}" class="w-full rounded-xl border border-gray-200 dark:border-gray-800 bg-gray-100 dark:bg-gray-800/50 px-3 py-2 text-sm opacity-75" />
            </div>
            <div class="grid sm:grid-cols-2 gap-3 pt-1">
              <div>
                <label class="block text-xs font-semibold mb-1">Current Password</label>
                <input id="prof-curr-pw" type="password" placeholder="Optional" class="w-full rounded-xl border border-gray-300 dark:border-gray-700 bg-transparent px-3 py-2 text-sm" />
              </div>
              <div>
                <label class="block text-xs font-semibold mb-1">New Password</label>
                <input id="prof-new-pw" type="password" placeholder="Optional" class="w-full rounded-xl border border-gray-300 dark:border-gray-700 bg-transparent px-3 py-2 text-sm" />
              </div>
            </div>
            <button type="submit" class="px-5 py-2 rounded-xl bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-700 transition">Save Profile Changes</button>
          </form>
        </div>

        <div class="surface-card p-6 flex flex-col justify-between gap-4">
          <div class="space-y-3">
            <h3 class="font-bold text-base">Developer REST API</h3>
            <p class="text-xs text-muted">Automate raster-to-vector conversions directly from your scripts or CI workflow.</p>
            <div>
              <div class="text-xs font-semibold mb-1.5">Personal API Token</div>
              <div class="flex gap-2">
                <input id="prof-api-token" readonly value="${escapeHtml(user.api_token || '')}" class="flex-1 rounded-xl border border-gray-300 dark:border-gray-700 bg-transparent px-3 py-1.5 text-xs font-mono" />
                <button id="prof-copy-token" type="button" class="px-3 py-1.5 rounded-xl border border-gray-300 dark:border-gray-700 text-xs font-semibold hover:bg-gray-100 dark:hover:bg-gray-800">Copy</button>
                <button id="prof-regen-token" type="button" class="px-3 py-1.5 rounded-xl bg-indigo-500/12 text-indigo-600 dark:text-indigo-400 text-xs font-semibold hover:bg-indigo-500/20">Rotate</button>
              </div>
            </div>
          </div>
          <div class="p-3.5 rounded-xl surface-subtle text-[11px] font-mono text-muted overflow-x-auto">
            curl -X POST /api/convert/upload -H "Authorization: Bearer &lt;token&gt;" -F "images=@icon.png"
          </div>
        </div>
      </div>`;

    document.getElementById('dash-profile-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const res = await request('/api/auth/profile', {
          method: 'PUT',
          body: JSON.stringify({
            name: document.getElementById('prof-name').value,
            currentPassword: document.getElementById('prof-curr-pw').value || undefined,
            newPassword: document.getElementById('prof-new-pw').value || undefined,
          }),
        });
        window.StockLineApp?.setUser(res.user);
        renderStats();
        showToast('Account settings updated!', 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    document.getElementById('prof-copy-token')?.addEventListener('click', async () => {
      const val = document.getElementById('prof-api-token')?.value || '';
      if (!val) return;
      await navigator.clipboard.writeText(val);
      showToast('API token copied to clipboard.', 'success');
    });

    document.getElementById('prof-regen-token')?.addEventListener('click', async () => {
      const res = await request('/api/auth/regenerate-token', { method: 'POST' });
      document.getElementById('prof-api-token').value = res.api_token;
      showToast('API token regenerated.', 'success');
    });
  }

  function renderSubscriptionPanel() {
    const panel = document.getElementById('dash-panel-subscription');
    const sub = overviewData.subscription;
    const plans = overviewData.availablePlans || [];
    const gateways = window.StockLineApp?.getGateways ? window.StockLineApp.getGateways() : [];

    panel.innerHTML = `
      <div class="surface-card p-6">
        <div class="flex flex-wrap items-center justify-between gap-4">
          <div>
            <span class="text-xs uppercase tracking-wider font-semibold text-indigo-600">Current Plan</span>
            <h3 class="text-xl font-bold mt-0.5">${escapeHtml(sub?.name || 'Starter Free')}</h3>
            <p class="text-xs text-muted mt-1">${escapeHtml(sub?.tagline || '')}</p>
          </div>
          <div class="text-right">
            <div class="text-2xl font-extrabold">${window.StockLineApp?.formatPrice ? window.StockLineApp.formatPrice(sub?.price_monthly || 0) : '$' + Number(sub?.price_monthly || 0)}<span class="text-xs font-normal text-muted">/mo</span></div>
            <div class="text-xs text-muted">${overviewData.stats.credits_used} / ${overviewData.stats.credits_limit} monthly conversions</div>
          </div>
        </div>
      </div>
      ${gateways.length ? `
        <div class="surface-card p-5 space-y-3 text-xs">
          <div class="font-bold text-sm">Select Payment Method (Bangladesh MFS &amp; Global)</div>
          <div class="grid sm:grid-cols-2 gap-3">
            <div>
              <label class="block text-muted mb-1">Payment Gateway</label>
              <select id="dash-pay-gateway" class="w-full rounded-xl border border-gray-300 dark:border-gray-700 bg-transparent px-3 py-2">
                ${gateways.map((g) => `<option value="${escapeHtml(g.gateway_key)}">${escapeHtml(g.display_name)}${g.account_number ? ' (' + escapeHtml(g.account_number) + ')' : ''}</option>`).join('')}
              </select>
            </div>
            <div>
              <label class="block text-muted mb-1">Transaction ID / TrxID (for bKash / Rocket / Nagad)</label>
              <input id="dash-pay-trxid" placeholder="e.g. 9G7H2K1L8M" class="w-full rounded-xl border border-gray-300 dark:border-gray-700 bg-transparent px-3 py-2" />
            </div>
          </div>
          <div id="dash-pay-instructions" class="text-[11px] text-muted"></div>
        </div>` : ''}
      <div class="max-w-md mx-auto grid grid-cols-1 gap-4">
        ${((plans || []).filter((p) => p.slug === 'pro').length ? (plans || []).filter((p) => p.slug === 'pro') : (plans || []).slice(0, 1))
          .map(
            (p) => `
          <div class="surface-card p-5 flex flex-col justify-between ${p.id === sub?.id ? 'ring-2 ring-indigo-600' : ''}">
            <div>
              <div class="font-bold text-base">${escapeHtml(p.name)}</div>
              <div class="text-2xl font-extrabold my-2">${window.StockLineApp?.formatPrice ? window.StockLineApp.formatPrice(p.price_monthly) : '$' + p.price_monthly}<span class="text-xs font-normal text-muted">/mo</span></div>
              <ul class="space-y-1.5 text-xs text-muted mb-4">
                ${(p.features || []).map((f) => `<li>✓ ${escapeHtml(f)}</li>`).join('')}
              </ul>
            </div>
            <button data-switch-plan="${p.id}" ${p.id === sub?.id ? 'disabled' : ''} class="w-full py-2 rounded-xl text-xs font-semibold ${
              p.id === sub?.id ? 'bg-gray-200 dark:bg-gray-800 text-muted cursor-default' : 'bg-indigo-600 hover:bg-indigo-700 text-white'
            }">
              ${p.id === sub?.id ? 'Active Plan' : 'Switch to ' + escapeHtml(p.name)}
            </button>
          </div>`
          )
          .join('')}
      </div>`;

    const gwSel = document.getElementById('dash-pay-gateway');
    const instrEl = document.getElementById('dash-pay-instructions');
    const updateInstr = () => {
      if (!gwSel || !instrEl) return;
      const g = gateways.find((x) => x.gateway_key === gwSel.value);
      instrEl.textContent = g ? [g.account_number ? `Account (${g.account_type || 'merchant'}): ${g.account_number}` : '', g.instructions || ''].filter(Boolean).join(' — ') : '';
    };
    gwSel?.addEventListener('change', updateInstr);
    updateInstr();

    panel.querySelectorAll('[data-switch-plan]').forEach((b) => {
      b.addEventListener('click', async () => {
        const planId = Number(b.getAttribute('data-switch-plan'));
        const trxVal = document.getElementById('dash-pay-trxid')?.value.trim() || '';
        if (!trxVal && window.StockLineApp?.openCheckout) {
          window.StockLineApp.openCheckout(planId);
          return;
        }
        try {
          const res = await request('/api/dashboard/subscription/change', {
            method: 'POST',
            body: JSON.stringify({
              planId,
              gatewayKey: gwSel?.value || undefined,
              transactionRef: trxVal || undefined,
            }),
          });
          showToast(res.message, 'success');
          await window.StockLineApp?.refreshMe();
          loadDashboard();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });
  }

  /** Render the user's payment/invoice history panel */
  async function renderInvoicesPanel() {
    const panel = document.getElementById('dash-panel-invoices');
    if (!panel) return;
    panel.innerHTML = `<div class="text-center py-8 text-muted text-sm">Loading invoices…</div>`;

    let payments = [];
    try {
      const data = await request('/api/dashboard/payments');
      payments = data.payments || [];
    } catch (_) {}

    // Update pending badge
    const pendingCount = payments.filter((p) => p.status === 'pending').length;
    const badge = document.getElementById('dash-badge-invoices');
    if (badge) {
      if (pendingCount > 0) {
        badge.textContent = pendingCount;
        badge.classList.remove('hidden');
      } else {
        badge.classList.add('hidden');
      }
    }

    if (!payments.length) {
      panel.innerHTML = `
        <div class="text-center py-12 space-y-3">
          <div class="w-12 h-12 rounded-2xl bg-indigo-500/12 text-indigo-600 dark:text-indigo-400 flex items-center justify-center mx-auto">
            <svg class="w-6 h-6" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"/></svg>
          </div>
          <div class="font-semibold">No invoices yet</div>
          <p class="text-xs text-muted max-w-xs mx-auto">Your payment history will appear here after you subscribe to a Pro plan.</p>
          <button data-dash-tab="subscription" class="dash-tab-btn mt-2 px-4 py-1.5 rounded-xl bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-700 transition">View Plans</button>
        </div>`;
      panel.querySelector('[data-dash-tab="subscription"]')?.addEventListener('click', () => renderTab('subscription'));
      return;
    }

    const statusBadge = (s) => {
      const map = {
        paid:     'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400',
        pending:  'bg-amber-500/15 text-amber-600 dark:text-amber-400',
        failed:   'bg-red-500/15 text-red-600 dark:text-red-400',
        refunded: 'bg-slate-500/15 text-slate-500',
      };
      const labels = {
        paid:     '✓ Approved',
        pending:  '⏳ Pending Admin Approval',
        failed:   '✗ Rejected',
        refunded: '↩ Refunded',
      };
      return `<span class="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-bold uppercase tracking-wide ${map[s] || map.failed}">${labels[s] || s}</span>`;
    };

    panel.innerHTML = `
      <div class="mb-4">
        <h3 class="font-bold text-sm">Invoices &amp; Payment History</h3>
        <p class="text-xs text-muted mt-0.5">Your subscription and billing records. Pending payments activate after admin confirmation.</p>
      </div>
      ${pendingCount > 0 ? `
        <div class="mb-4 flex items-start gap-3 px-4 py-3 rounded-xl bg-amber-500/10 border border-amber-500/25 text-xs text-amber-700 dark:text-amber-300">
          <svg class="w-4 h-4 shrink-0 mt-0.5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>
          <span><strong>${pendingCount} payment${pendingCount > 1 ? 's' : ''} pending admin approval.</strong> Your plan will activate once confirmed. Contact support if you have questions.</span>
        </div>` : ''}
      <div class="overflow-x-auto rounded-xl border border-gray-200 dark:border-gray-800">
        <table class="w-full text-left text-xs">
          <thead class="bg-gray-50 dark:bg-gray-900/60 border-b border-gray-200 dark:border-gray-800 text-muted">
            <tr>
              <th class="px-4 py-2.5 font-semibold">Invoice #</th>
              <th class="px-4 py-2.5 font-semibold">Plan &amp; Details</th>
              <th class="px-4 py-2.5 font-semibold">Gateway / TrxID</th>
              <th class="px-4 py-2.5 font-semibold">Amount</th>
              <th class="px-4 py-2.5 font-semibold">Status</th>
              <th class="px-4 py-2.5 font-semibold">Date</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-gray-100 dark:divide-gray-800/60">
            ${payments.map((p) => `
              <tr class="hover:bg-gray-50 dark:hover:bg-gray-900/40 transition">
                <td class="px-4 py-3 font-mono font-semibold">${escapeHtml(p.invoice_number || '-')}</td>
                <td class="px-4 py-3">
                  <div class="font-medium">${escapeHtml(p.plan_name || 'Custom')}</div>
                  ${p.notes ? `<div class="text-[11px] text-muted whitespace-normal break-words mt-0.5">${escapeHtml(p.notes)}</div>` : ''}
                </td>
                <td class="px-4 py-3">
                  <span class="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                    p.gateway_key === 'bkash'  ? 'bg-pink-500/15 text-pink-600 dark:text-pink-400' :
                    p.gateway_key === 'nagad'  ? 'bg-orange-500/15 text-orange-600 dark:text-orange-400' :
                    p.gateway_key === 'rocket' ? 'bg-purple-500/15 text-purple-600 dark:text-purple-400' :
                                                 'bg-slate-500/10 text-muted'
                  }">${escapeHtml(p.gateway_key || 'manual')}</span>
                  ${p.transaction_ref ? `<div class="mt-1 font-mono text-[11px] text-muted">TrxID: <span class="font-semibold">${escapeHtml(p.transaction_ref)}</span></div>` : ''}
                </td>
                <td class="px-4 py-3 font-bold tabular-nums">${escapeHtml(p.currency || 'USD')} ${Number(p.amount || 0).toFixed(2)}</td>
                <td class="px-4 py-3">${statusBadge(p.status)}</td>
                <td class="px-4 py-3 text-muted tabular-nums">${p.created_at ? new Date(p.created_at).toLocaleDateString('en-US', {year:'numeric',month:'short',day:'numeric'}) : '-'}</td>
              </tr>`).join('')}
          </tbody>
        </table>
      </div>`;
  }

  function initDashboard() {
    document.querySelectorAll('.dash-tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => renderTab(btn.getAttribute('data-dash-tab')));
    });
    document.getElementById('dash-signin-btn')?.addEventListener('click', () => {
      window.StockLineApp?.openAuthModal('login');
    });
    document.getElementById('dash-refresh-btn')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      const icon = btn.querySelector('.refresh-icon');
      icon?.classList.add('animate-spin');
      btn.disabled = true;
      try {
        await loadDashboard();
        showToast('Dashboard data refreshed.', 'success');
      } finally {
        icon?.classList.remove('animate-spin');
        btn.disabled = false;
      }
    });
  }

  window.StockLineDashboard = {
    init: initDashboard,
    load: loadDashboard,
  };
})();
