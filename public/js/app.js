(function () {
  const { request, setToken, getToken, showToast, escapeHtml } = window.StockLineAPI;

  let currentUser = null;
  let bootstrapData = null;
  let authMode = 'login';

  const CURRENCY_MAP = {
    USD: { code: 'USD', symbol: '$',  rate: 1 },
    EUR: { code: 'EUR', symbol: '€',  rate: 0.92 },
    GBP: { code: 'GBP', symbol: '£',  rate: 0.79 },
    BDT: { code: 'BDT', symbol: '৳',  rate: 120 },
    INR: { code: 'INR', symbol: '₹',  rate: 84 },
    PKR: { code: 'PKR', symbol: '₨',  rate: 278 },
    SAR: { code: 'SAR', symbol: 'SAR', rate: 3.75 },
    AED: { code: 'AED', symbol: 'AED', rate: 3.67 },
    MYR: { code: 'MYR', symbol: 'RM', rate: 4.72 },
    IDR: { code: 'IDR', symbol: 'Rp', rate: 15800 },
    CAD: { code: 'CAD', symbol: 'C$', rate: 1.39 },
    AUD: { code: 'AUD', symbol: 'A$', rate: 1.53 },
    JPY: { code: 'JPY', symbol: '¥',  rate: 154 },
  };
  let selectedCurrency = CURRENCY_MAP[localStorage.getItem('stockline_currency')] ? localStorage.getItem('stockline_currency') : 'USD';

  // Returns { symbol, monthly, yearly } using admin-set currency_prices when available, else rate-converted USD prices
  function getPlanCurrencyPrice(plan, currCode) {
    const c = CURRENCY_MAP[currCode] || CURRENCY_MAP.USD;
    const cp = plan?.currency_prices?.[currCode];
    if (currCode !== 'USD' && cp && cp.enabled && cp.monthly != null) {
      return { symbol: c.symbol, monthly: cp.monthly, yearly: cp.yearly != null ? cp.yearly : cp.monthly };
    }
    // Fallback: USD prices (or rate-converted)
    const base = Number(plan?.price_monthly || 0);
    const baseY = Number(plan?.price_yearly || 0);
    if (currCode === 'USD' || c.rate === 1) {
      return { symbol: c.symbol, monthly: base, yearly: baseY };
    }
    return { symbol: c.symbol, monthly: Math.round(base * c.rate), yearly: Math.round(baseY * c.rate) };
  }

  function formatPrice(usdAmount, planObj) {
    const c = CURRENCY_MAP[selectedCurrency] || CURRENCY_MAP.USD;
    if (planObj) {
      const p = getPlanCurrencyPrice(planObj, selectedCurrency);
      const val = Number(p.monthly || 0);
      if (val <= 0) return `${p.symbol}0`;
      return `${p.symbol}${val.toLocaleString()}`;
    }
    const base = Number(usdAmount || 0);
    if (base <= 0) return `${c.symbol}0`;
    if (c.code === 'USD') return `${c.symbol}${base}`;
    return `${c.symbol}${Math.round(base * c.rate).toLocaleString()}`;
  }

  function applyCurrencyUI() {
    const labelEl = document.getElementById('currency-current-label');
    if (labelEl) labelEl.textContent = selectedCurrency;
    document.querySelectorAll('.currency-opt-btn').forEach((btn) => {
      const isSelected = btn.getAttribute('data-currency-opt') === selectedCurrency;
      btn.classList.toggle('bg-indigo-500/10', isSelected);
      btn.classList.toggle('text-indigo-600', isSelected);
      btn.classList.toggle('dark:text-indigo-400', isSelected);
      btn.classList.toggle('font-semibold', isSelected);
    });
  }

  // Generate crisp inline preview SVG placeholder until live hero demo is traced
  function getInitialHeroVectorSvg(demoId) {
    const strokes = {
      camera: `<svg viewBox="0 0 900 720" xmlns="http://www.w3.org/2000/svg"><g fill="none" stroke="#111827" stroke-width="5" stroke-linejoin="round"><rect x="190" y="220" width="520" height="320" rx="14"/><path d="M320 220 L375 145 L525 145 L580 220"/><circle cx="475" cy="400" r="138"/><circle cx="475" cy="400" r="108"/><circle cx="475" cy="400" r="68"/><rect x="595" y="320" width="80" height="50" rx="6"/><line x1="215" y1="320" x2="215" y2="520"/><line x1="235" y1="320" x2="235" y2="520"/><line x1="255" y1="320" x2="255" y2="520"/></g></svg>`,
      leaf: `<svg viewBox="0 0 750 800" xmlns="http://www.w3.org/2000/svg"><g fill="none" stroke="#111827" stroke-width="5" stroke-linecap="round"><polygon points="285,560 465,560 435,725 315,725"/><rect x="270" y="535" width="210" height="30" rx="6"/><line x1="375" y1="535" x2="375" y2="120"/><ellipse cx="375" cy="215" rx="68" ry="115"/><ellipse cx="225" cy="330" rx="105" ry="58" transform="rotate(-35 225 330)"/><ellipse cx="525" cy="325" rx="105" ry="58" transform="rotate(35 525 325)"/></g></svg>`,
      owl: `<svg viewBox="0 0 760 760" xmlns="http://www.w3.org/2000/svg"><g fill="none" stroke="#111827" stroke-width="5"><ellipse cx="380" cy="415" rx="155" ry="185"/><circle cx="315" cy="290" r="56"/><circle cx="445" cy="290" r="56"/><circle cx="315" cy="290" r="20" fill="#111827"/><circle cx="445" cy="290" r="20" fill="#111827"/><polygon points="358,325 402,325 380,372"/><line x1="120" y1="610" x2="640" y2="580"/></g></svg>`,
      portrait: `<svg viewBox="0 0 720 800" xmlns="http://www.w3.org/2000/svg"><g fill="none" stroke="#111827" stroke-width="5" stroke-linecap="round"><ellipse cx="360" cy="335" rx="112" ry="145"/><path d="M245 260 C270 160 450 160 475 260"/><circle cx="445" cy="155" r="55"/><path d="M295 315 Q315 302 335 315 M385 315 Q405 302 425 315"/><path d="M360 320 L352 368 L372 372"/><path d="M332 412 Q360 428 388 412"/><path d="M140 760 A220 170 0 0 1 580 760"/></g></svg>`,
      coffee: `<svg viewBox="0 0 820 740" xmlns="http://www.w3.org/2000/svg"><g fill="none" stroke="#111827" stroke-width="5" stroke-linecap="round"><ellipse cx="410" cy="555" rx="225" ry="48"/><polygon points="255,310 565,310 520,540 300,540"/><ellipse cx="410" cy="310" rx="155" ry="36"/><path d="M555 345 C645 345 645 485 535 485"/><path d="M345 255 Q325 205 360 160 T335 115 M410 255 Q390 205 425 160 T400 115 M475 255 Q455 205 490 160 T465 115"/></g></svg>`,
    };
    return strokes[demoId] || strokes.camera;
  }

  function applyTheme(dark) {
    document.documentElement.classList.toggle('dark', dark);
    localStorage.setItem('stockline_theme', dark ? 'dark' : 'light');
  }

  let currentView = 'home';

  function syncAdminOnlyMode() {
    const isAdminOnly = currentView === 'admin' && currentUser?.role === 'admin';
    document.body.classList.toggle('admin-only-mode', isAdminOnly);
  }

  function navigate(view) {
    const valid = ['home', 'workspace', 'pricing', 'support', 'dashboard', 'admin', 'checkout'].includes(view) ? view : 'home';
    currentView = valid;
    syncAdminOnlyMode();
    document.querySelectorAll('.view-section').forEach((sec) => {
      sec.classList.toggle('hidden', sec.id !== `view-${valid}`);
    });
    document.querySelectorAll('.nav-tab').forEach((btn) => {
      const active = btn.getAttribute('data-nav') === valid;
      btn.classList.toggle('font-semibold', active);
      btn.classList.toggle('text-indigo-600', active);
      btn.classList.toggle('dark:text-indigo-400', active);
    });
    window.location.hash = valid;
    window.scrollTo({ top: 0, behavior: 'smooth' });

    if (valid === 'dashboard') window.StockLineDashboard?.load();
    if (valid === 'admin') window.StockLineAdmin?.load();
    if (valid === 'workspace') window.StockLineWorkspace?.loadWorkspaceHistory();
  }

  function updateAuthUI() {
    syncAdminOnlyMode();
    const guestBox = document.getElementById('auth-guest-actions');
    const userBox = document.getElementById('auth-user-menu');
    const adminBtn = document.getElementById('nav-admin-btn');
    const mobileAdminBtn = document.getElementById('mobile-admin-btn');

    if (currentUser) {
      guestBox?.classList.add('hidden');
      userBox?.classList.remove('hidden');
      userBox?.classList.add('flex');
      document.getElementById('header-user-name').textContent = currentUser.name;
      document.getElementById('header-user-plan').textContent = `${currentUser.plan_name} • ${currentUser.role}`;
      const isAdmin = currentUser.role === 'admin';
      adminBtn?.classList.toggle('hidden', !isAdmin);
      mobileAdminBtn?.classList.toggle('hidden', !isAdmin);
      document.getElementById('dropdown-admin-btn')?.classList.toggle('hidden', !isAdmin);
    } else {
      guestBox?.classList.remove('hidden');
      userBox?.classList.add('hidden');
      userBox?.classList.remove('flex');
      document.getElementById('user-menu-dropdown')?.classList.add('hidden');
      adminBtn?.classList.add('hidden');
      mobileAdminBtn?.classList.add('hidden');
      document.getElementById('dropdown-admin-btn')?.classList.add('hidden');
    }
  }

  function openAuthModal(mode = 'login') {
    authMode = mode === 'register' ? 'register' : 'login';
    const modal = document.getElementById('auth-modal');
    const isReg = authMode === 'register';

    document.getElementById('auth-name-wrap')?.classList.toggle('hidden', !isReg);

    const submitBtn = document.getElementById('auth-submit-btn');
    if (submitBtn) {
      submitBtn.textContent = isReg ? 'Create Free Account' : 'Sign In';
    }

    const setTabState = (id, active) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.classList.toggle('bg-white', active);
      el.classList.toggle('dark:bg-gray-700', active);
      el.classList.toggle('shadow-sm', active);
      el.classList.toggle('text-muted', !active);
    };
    setTabState('tab-login', !isReg);
    setTabState('tab-register', isReg);

    modal?.classList.remove('hidden');
  }

  function renderAds(ads) {
    const hpSlot = document.getElementById('homepage-ad-slot');
    const wsSlot = document.getElementById('workspace-ad-slot');
    const hpAd = (ads || []).find((a) => a.placement === 'homepage_banner');
    const wsAd = (ads || []).find((a) => a.placement === 'workspace_sidebar');

    const cardMarkup = (ad) => `
      <div class="surface-card p-4 border-indigo-500/20 bg-gradient-to-r from-indigo-500/5 to-violet-500/5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <span class="inline-block text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 mb-1">${escapeHtml(ad.badge_text)}</span>
          <h4 class="font-bold text-sm">${escapeHtml(ad.headline)}</h4>
          <p class="text-xs text-muted">${escapeHtml(ad.description)}</p>
        </div>
        <button data-ad-click="${ad.id}" data-ad-url="${escapeHtml(ad.target_url)}" class="shrink-0 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold">${escapeHtml(ad.cta_text)}</button>
      </div>`;

    if (hpSlot) hpSlot.innerHTML = hpAd ? cardMarkup(hpAd) : '';
    if (wsSlot) wsSlot.innerHTML = wsAd ? cardMarkup(wsAd) : '';

    document.querySelectorAll('[data-ad-click]').forEach((b) => {
      b.addEventListener('click', () => {
        const id = b.getAttribute('data-ad-click');
        const url = b.getAttribute('data-ad-url');
        request(`/api/public/ads/${id}/click`, { method: 'POST' }).catch(() => {});
        if (url === '#workspace') navigate('workspace');
        else if (url === '#pricing') navigate('pricing');
        else if (url === '#support') navigate('support');
        else window.open(url, '_blank', 'noopener');
      });
    });
  }

  function renderPricing(plans) {
    const pricingEnabled = bootstrapData?.settings?.show_pricing_section !== 'false';
    const homePricingSec = document.getElementById('pricing');
    if (homePricingSec) homePricingSec.classList.toggle('hidden', !pricingEnabled);

    const grids = ['pricing-cards-grid', 'pricing-view-cards-grid']
      .map((id) => document.getElementById(id))
      .filter(Boolean);
    if (!grids.length) return;

    const displayPlans = pricingEnabled ? (plans || []) : [];
    const colClass = displayPlans.length <= 1
      ? 'max-w-md mx-auto grid grid-cols-1 gap-6'
      : displayPlans.length === 2
        ? 'max-w-3xl mx-auto grid grid-cols-1 md:grid-cols-2 gap-6'
        : 'max-w-5xl mx-auto grid grid-cols-1 md:grid-cols-3 gap-6';

    const html = !pricingEnabled
      ? `<div class="surface-card p-8 text-center text-sm text-muted col-span-full">Subscription plans are currently turned off by the administrator.</div>`
      : displayPlans.length === 0
        ? `<div class="surface-card p-8 text-center text-sm text-muted col-span-full">No active pricing plans available right now.</div>`
        : displayPlans
            .map((p) => {
              const cp = getPlanCurrencyPrice(p, selectedCurrency);
              const priceLabel = cp.monthly <= 0 ? `${cp.symbol}0` : `${cp.symbol}${Number(cp.monthly).toLocaleString()}`;
              const isPopular = Boolean(p.is_popular);
              return `
      <div class="surface-card p-6 sm:p-7 flex flex-col justify-between ${isPopular ? 'ring-2 ring-indigo-600 relative' : 'border border-gray-200 dark:border-gray-800'}">
        ${isPopular ? '<span class="absolute -top-3 right-5 px-3 py-0.5 rounded-full bg-indigo-600 text-white text-[10px] font-bold uppercase">Most Popular</span>' : ''}
        <div>
          <h3 class="font-bold text-lg">${escapeHtml(p.name)}</h3>
          <p class="text-xs text-muted mt-1">${escapeHtml(p.tagline)}</p>
          <div class="my-5">
            <span class="text-3xl font-extrabold">${priceLabel}</span>
            <span class="text-xs text-muted">/month</span>
          </div>
          <ul class="space-y-2 text-xs text-muted mb-6">
            ${(p.features || []).map((f) => `<li class="flex items-start gap-2"><span class="text-indigo-500 font-bold">✓</span><span>${escapeHtml(f)}</span></li>`).join('')}
          </ul>
        </div>
        <button data-select-plan="${p.id}" data-plan-free="${Number(p.price_monthly) === 0 ? '1' : '0'}" class="w-full py-2.5 rounded-xl font-semibold text-xs transition ${isPopular ? 'bg-indigo-600 hover:bg-indigo-700 text-white' : Number(p.price_monthly) === 0 ? 'border border-gray-300 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-800' : 'bg-indigo-600/90 hover:bg-indigo-600 text-white'}">
          ${Number(p.price_monthly) === 0 ? 'Start Free' : 'Choose ' + escapeHtml(p.name)}
        </button>
      </div>`;
            })
            .join('');

    grids.forEach((grid) => {
      grid.className = pricingEnabled && displayPlans.length > 0 ? colClass : 'max-w-xl mx-auto grid grid-cols-1 gap-6';
      grid.innerHTML = html;
      grid.querySelectorAll('[data-select-plan]').forEach((b) => {
        b.addEventListener('click', () => {
          const isFree = b.getAttribute('data-plan-free') === '1';
          if (isFree) {
            navigate('workspace');
          } else {
            openCheckout(Number(b.getAttribute('data-select-plan')));
          }
        });
      });
    });
  }

  let checkoutPlanId = null;
  let checkoutGatewayKey = 'bkash';

  function getGatewayLogoSvg(gwKey, displayName) {
    if (gwKey === 'bkash') {
      return `<div class="flex items-center gap-1.5 font-extrabold text-sm tracking-tight"><span class="text-slate-900 dark:text-white">bKash</span><svg class="w-5 h-5" viewBox="0 0 24 24" fill="none"><path d="M4 5l8 5-3 6L4 5z" fill="#e2136e"/><path d="M12 10l8-2-6 9-2-7z" fill="#ff3b8d"/><path d="M9 16l5 1-3 4-2-5z" fill="#b80f58"/></svg></div>`;
    }
    if (gwKey === 'nagad') {
      return `<div class="flex items-center gap-1.5 font-extrabold text-sm"><svg class="w-5 h-5" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="9" stroke="#f7941d" stroke-width="2.5"/><path d="M9 11a3 3 0 116 0c0 2-3 4-3 4s-3-2-3-4z" fill="#ed1c24"/></svg><span class="text-orange-600 dark:text-orange-400">নগদ</span></div>`;
    }
    if (gwKey === 'rocket') {
      return `<div class="flex items-center gap-1.5 font-extrabold text-sm"><svg class="w-5 h-5" viewBox="0 0 24 24" fill="none"><path d="M12 2l5 9H7l5-9z" fill="#a855f7"/><path d="M9 11h6v7l-3 3-3-3v-7z" fill="#8c3092"/></svg><span class="text-fuchsia-700 dark:text-fuchsia-400">রকেট</span></div>`;
    }
    return `<span class="text-xs font-bold text-slate-800 dark:text-slate-200">${escapeHtml(displayName || gwKey)}</span>`;
  }

  function renderCheckoutGateways() {
    const grid = document.getElementById('chk-gateway-grid');
    if (!grid) return;
    const allGws = bootstrapData?.paymentGateways || [];
    const fallbackMfs = [
      { gateway_key: 'bkash', display_name: 'bKash', account_type: 'merchant', account_number: '017XXXXXXXX', instructions: 'Use bKash Send Money / Payment and enter your TrxID below.' },
      { gateway_key: 'nagad', display_name: 'Nagad', account_type: 'merchant', account_number: '018XXXXXXXX', instructions: 'Use Nagad Send Money / Payment and enter your TrxID below.' },
      { gateway_key: 'rocket', display_name: 'Rocket', account_type: 'merchant', account_number: '019XXXXXXXX', instructions: 'Use Rocket Send Money and enter your TrxID below.' },
    ];
    const gws = allGws.length ? allGws : fallbackMfs;
    if (!gws.some((g) => g.gateway_key === checkoutGatewayKey)) {
      checkoutGatewayKey = gws[0].gateway_key;
    }
    grid.className = gws.length <= 3 ? 'grid grid-cols-3 gap-3' : 'grid grid-cols-2 sm:grid-cols-3 gap-3';
    grid.innerHTML = gws
      .map(
        (g) => `
      <button type="button" data-chk-gw="${escapeHtml(g.gateway_key)}" class="checkout-gw-card ${g.gateway_key === checkoutGatewayKey ? 'active' : ''}">
        ${getGatewayLogoSvg(g.gateway_key, g.display_name)}
        <span class="text-[10px] text-slate-500 dark:text-slate-400 font-medium">${escapeHtml(g.display_name)}</span>
      </button>`
      )
      .join('');

    const syncGwDetails = () => {
      const sel = gws.find((x) => x.gateway_key === checkoutGatewayKey) || gws[0];
      const lbl = document.getElementById('chk-gw-account-label');
      const num = document.getElementById('chk-gw-account-num');
      const instr = document.getElementById('chk-gw-instructions');
      if (lbl) lbl.textContent = `${sel.display_name} (${sel.account_type || 'merchant'}) Account`;
      if (num) num.textContent = sel.account_number || 'Contact support / enter TrxID';
      if (instr) instr.textContent = sel.instructions || `Complete payment via ${sel.display_name} and submit your transaction reference below.`;
    };
    syncGwDetails();

    grid.querySelectorAll('[data-chk-gw]').forEach((btn) => {
      btn.addEventListener('click', () => {
        checkoutGatewayKey = btn.getAttribute('data-chk-gw');
        grid.querySelectorAll('[data-chk-gw]').forEach((x) => x.classList.toggle('active', x === btn));
        syncGwDetails();
      });
    });
  }

  function renderCheckoutSummary() {
    const plans = bootstrapData?.plans || [];
    const plan = plans.find((p) => Number(p.id) === Number(checkoutPlanId))
      || plans.find((p) => p.slug === 'pro')
      || plans[0];
    if (!plan) return;
    checkoutPlanId = plan.id;

    const cp = getPlanCurrencyPrice(plan, selectedCurrency);
    const price = Number(cp.monthly || 0);
    const regularPrice = price > 0 ? Math.round(price / 0.75) : 0;
    const savings = Math.max(0, regularPrice - price);
    const fmt = (amt) => `${cp.symbol}${Number(amt || 0).toLocaleString()}`;

    const subEl = document.getElementById('chk-subtitle');
    if (subEl) subEl.textContent = `Complete your details below to activate ${plan.name}.`;
    const pkgEl = document.getElementById('chk-pkg-name');
    if (pkgEl) pkgEl.textContent = plan.name;
    const credEl = document.getElementById('chk-credits');
    if (credEl) credEl.textContent = Number(plan.monthly_conversions || 500).toLocaleString();
    const regEl = document.getElementById('chk-regular-price');
    if (regEl) regEl.textContent = fmt(regularPrice);
    const savEl = document.getElementById('chk-discount-amt');
    if (savEl) savEl.textContent = `-${fmt(savings)}`;
    const totEl = document.getElementById('chk-total-payable');
    if (totEl) totEl.textContent = fmt(price);
    const payBtn = document.getElementById('chk-submit-btn');
    if (payBtn) payBtn.textContent = `Pay ${fmt(price)} & Confirm`;
  }

  function openCheckout(planId) {
    if (planId) checkoutPlanId = planId;
    document.getElementById('chk-success-box')?.classList.add('hidden');
    document.getElementById('chk-form')?.classList.remove('hidden');
    const pwWrap = document.getElementById('chk-password-wrap');
    const pwInput = document.getElementById('chk-password');
    if (currentUser) {
      pwWrap?.classList.add('hidden');
      if (pwInput) pwInput.required = false;
      const nEl = document.getElementById('chk-name');
      const eEl = document.getElementById('chk-email');
      if (nEl && !nEl.value) nEl.value = currentUser.name || '';
      if (eEl && !eEl.value) eEl.value = currentUser.email || '';
    } else {
      pwWrap?.classList.remove('hidden');
      if (pwInput) pwInput.required = true;
    }
    renderCheckoutGateways();
    renderCheckoutSummary();
    navigate('checkout');
  }

  function renderGallery(demos) {
    const grid = document.getElementById('home-gallery-grid');
    if (!grid) return;
    grid.innerHTML = (demos || [])
      .slice(0, 3)
      .map(
        (d) => `
      <div class="surface-card p-4 space-y-3">
        <div class="grid grid-cols-2 gap-2 h-44 rounded-xl overflow-hidden border border-gray-200 dark:border-gray-800 checkerboard-bg p-2">
          <img src="${d.url}" alt="${escapeHtml(d.title)}" class="w-full h-full object-contain" />
          <div class="w-full h-full flex items-center justify-center svg-stage">${getInitialHeroVectorSvg(d.id)}</div>
        </div>
        <div class="flex items-center justify-between">
          <div>
            <div class="font-bold text-sm">${escapeHtml(d.title)}</div>
            <div class="text-[11px] text-muted">${escapeHtml(d.category)}</div>
          </div>
          <button data-try-preset="${d.id}" class="px-3 py-1.5 rounded-xl bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-700">Trace Live</button>
        </div>
      </div>`
      )
      .join('');

    grid.querySelectorAll('[data-try-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-try-preset');
        navigate('workspace');
        window.StockLineWorkspace.loadDemoAndConvert(id, true);
      });
    });
  }

  /** Render activation gate banner in Workspace when require_paid_account is enabled. */
  function updateWorkspaceAccessGate() {
    const gate = document.getElementById('ws-activation-gate');
    if (!gate) return;
    const requirePaid = bootstrapData?.settings?.require_paid_account === 'true';
    if (!requirePaid) {
      gate.classList.add('hidden');
      gate.innerHTML = '';
      return;
    }

    if (!currentUser) {
      gate.classList.remove('hidden');
      gate.innerHTML = `
        <div class="surface-card p-4 sm:p-5 border border-indigo-500/30 bg-gradient-to-r from-indigo-500/10 via-purple-500/5 to-transparent flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div class="space-y-1">
            <div class="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 text-[11px] font-bold uppercase tracking-wide">Account &amp; Payment Required</div>
            <h3 class="font-bold text-sm sm:text-base">Create an account &amp; complete payment first to use the Vectorizer</h3>
            <p class="text-xs text-muted">Step 1: Choose a plan, enter your Name, Phone, Email, Password &amp; Transaction ID → Step 2: Admin approves → Start converting!</p>
          </div>
          <div class="flex flex-wrap gap-2 shrink-0">
            <button id="ws-gate-pay-btn" type="button" class="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-sm transition">Create Account &amp; Pay</button>
            <button id="ws-gate-login-btn" type="button" class="px-4 py-2 rounded-xl border border-gray-300 dark:border-gray-700 text-xs font-semibold hover:bg-gray-100 dark:hover:bg-gray-800 transition">Sign In</button>
          </div>
        </div>`;
      document.getElementById('ws-gate-pay-btn')?.addEventListener('click', () => openCheckout(2));
      document.getElementById('ws-gate-login-btn')?.addEventListener('click', () => openAuthModal('login'));
      return;
    }

    const isActivated = currentUser.role === 'admin' || Number(currentUser.plan_id || 1) > 1 || currentUser.account_activated;
    if (isActivated) {
      gate.classList.add('hidden');
      gate.innerHTML = '';
      return;
    }

    gate.classList.remove('hidden');
    if (currentUser.pending_payment) {
      const p = currentUser.pending_payment;
      gate.innerHTML = `
        <div class="surface-card p-4 sm:p-5 border border-amber-500/35 bg-amber-500/10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div class="space-y-1">
            <div class="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-500/20 text-amber-700 dark:text-amber-300 text-[11px] font-bold uppercase tracking-wide">⏳ Pending Admin Approval</div>
            <h3 class="font-bold text-sm sm:text-base">Your payment (${escapeHtml(p.invoice_number)}) is awaiting Admin confirmation</h3>
            <p class="text-xs text-muted">TrxID: <span class="font-mono font-semibold">${escapeHtml(p.transaction_ref || '—')}</span> · Once Admin approves your payment, this workspace unlocks automatically.</p>
          </div>
          <div class="flex flex-wrap gap-2 shrink-0">
            <button id="ws-gate-inv-btn" type="button" class="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold transition">View Invoice Status</button>
            <button id="ws-gate-recheck-btn" type="button" class="px-3.5 py-2 rounded-xl border border-amber-500/40 text-xs font-semibold hover:bg-amber-500/10 transition">Refresh Status</button>
          </div>
        </div>`;
      document.getElementById('ws-gate-inv-btn')?.addEventListener('click', () => navigate('dashboard'));
      document.getElementById('ws-gate-recheck-btn')?.addEventListener('click', () => refreshMe());
      return;
    }

    gate.innerHTML = `
      <div class="surface-card p-4 sm:p-5 border border-indigo-500/30 bg-indigo-500/10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div class="space-y-1">
          <div class="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-indigo-500/20 text-indigo-600 dark:text-indigo-400 text-[11px] font-bold uppercase tracking-wide">Payment Required</div>
          <h3 class="font-bold text-sm sm:text-base">Complete your plan payment to activate your account</h3>
          <p class="text-xs text-muted">Your account is registered, but you need an approved plan payment before converting images.</p>
        </div>
        <button id="ws-gate-pay-btn" type="button" class="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shrink-0 transition">Pay &amp; Activate Now</button>
      </div>`;
    document.getElementById('ws-gate-pay-btn')?.addEventListener('click', () => openCheckout(2));
  }

  function applyAppearanceSettings(s) {
    // 1. Logo & Brand
    if (s.site_name) {
      const bn = document.getElementById('brand-name');
      if (bn) bn.textContent = s.site_name;
    }
    const badgeEl = document.getElementById('brand-badge');
    if (badgeEl) {
      if (s.site_badge !== undefined) {
        const txt = String(s.site_badge || '').trim();
        badgeEl.textContent = txt;
        badgeEl.classList.toggle('hidden', !txt);
        badgeEl.classList.toggle('sm:inline-block', Boolean(txt));
      }
    }
    const logoBox = document.getElementById('brand-logo-box');
    if (logoBox) {
      const logoUrl = String(s.logo_url || '').trim();
      if (logoUrl) {
        logoBox.className = 'w-9 h-9 rounded-xl flex items-center justify-center overflow-hidden shrink-0';
        logoBox.innerHTML = `<img src="${escapeHtml(logoUrl)}" alt="${escapeHtml(s.site_name || 'Logo')}" class="w-full h-full object-contain" />`;
      } else {
        logoBox.className = 'w-9 h-9 rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center text-white shadow-md shadow-indigo-500/25 overflow-hidden shrink-0';
        logoBox.innerHTML = `<svg class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="2.2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" /></svg>`;
      }
    }

    // 2. Header Menu
    if (s.header_menu_json) {
      try {
        const items = JSON.parse(s.header_menu_json);
        const navEl = document.getElementById('main-public-nav');
        const adminBtn = document.getElementById('nav-admin-btn');
        if (navEl && Array.isArray(items)) {
          const activeItems = items.filter((it) => it && it.enabled !== false && it.label);
          const linksHtml = activeItems.map((it) => {
            const target = String(it.target || 'home').trim();
            if (target === 'external' || /^https?:\/\//i.test(String(it.url || ''))) {
              return `<a href="${escapeHtml(it.url || '#')}" target="_blank" rel="noopener" class="nav-tab px-3.5 py-1.5 rounded-lg text-sm font-medium transition hover:text-indigo-600 dark:hover:text-indigo-400">${escapeHtml(it.label)}</a>`;
            }
            return `<button data-nav="${escapeHtml(target)}" class="nav-tab px-3.5 py-1.5 rounded-lg text-sm font-medium transition hover:text-indigo-600 dark:hover:text-indigo-400">${escapeHtml(it.label)}</button>`;
          }).join('');
          navEl.innerHTML = linksHtml;
          if (adminBtn) navEl.appendChild(adminBtn);
          navEl.querySelectorAll('[data-nav]').forEach((el) => {
            if (el === adminBtn) return;
            el.addEventListener('click', (e) => {
              e.preventDefault();
              navigate(el.getAttribute('data-nav'));
            });
          });
        }
      } catch {}
    }

    // 3. Footer
    const footerEl = document.getElementById('site-footer');
    if (footerEl) {
      footerEl.classList.toggle('hidden', s.footer_visible === 'false');
    }
    const fBrand = document.getElementById('footer-brand-name');
    if (fBrand) fBrand.textContent = s.footer_brand || s.site_name || 'StockLine AI';
    const fTag = document.getElementById('footer-tagline');
    if (fTag && s.footer_text !== undefined) fTag.textContent = s.footer_text;
    if (s.footer_links_json) {
      try {
        const fItems = JSON.parse(s.footer_links_json);
        const fNav = document.getElementById('footer-links-nav');
        if (fNav && Array.isArray(fItems)) {
          fNav.innerHTML = fItems
            .filter((it) => it && it.enabled !== false && it.label)
            .map((it) => {
              const target = String(it.target || 'home').trim();
              if (target === 'external' || /^https?:\/\//i.test(String(it.url || ''))) {
                return `<a href="${escapeHtml(it.url || '#')}" target="_blank" rel="noopener" class="hover:underline">${escapeHtml(it.label)}</a>`;
              }
              return `<a href="#${escapeHtml(target)}" data-nav="${escapeHtml(target)}" class="hover:underline">${escapeHtml(it.label)}</a>`;
            })
            .join('');
          fNav.querySelectorAll('[data-nav]').forEach((el) => {
            el.addEventListener('click', (e) => {
              e.preventDefault();
              navigate(el.getAttribute('data-nav'));
            });
          });
        }
      } catch {}
    }

    const socialEl = document.getElementById('footer-social-links');
    if (socialEl) {
      let soc = {};
      try { soc = JSON.parse(s.footer_social_json || '{}'); } catch {}
      const socialDefs = [
        {
          key: 'facebook',
          label: 'Facebook',
          cls: 'hover:text-blue-600 hover:border-blue-500/40',
          svg: '<svg class="w-3.5 h-3.5" fill="currentColor" viewBox="0 0 24 24"><path d="M22 12c0-5.52-4.48-10-10-10S2 6.48 2 12c0 4.84 3.44 8.87 8 9.8V15H8v-3h2V9.5C10 7.57 11.57 6 13.5 6H16v3h-2c-.55 0-1 .45-1 1v2h3v3h-3v6.95c5.05-.5 9-4.76 9-9.95z"/></svg>',
        },
        {
          key: 'whatsapp',
          label: 'WhatsApp',
          cls: 'hover:text-emerald-600 hover:border-emerald-500/40',
          svg: '<svg class="w-3.5 h-3.5" fill="currentColor" viewBox="0 0 24 24"><path d="M12.04 2c-5.46 0-9.91 4.45-9.91 9.91 0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38c1.45.79 3.08 1.21 4.74 1.21 5.46 0 9.91-4.45 9.91-9.91 0-2.65-1.03-5.14-2.9-7.01A9.816 9.816 0 0012.04 2zm5.81 14.11c-.25.7-1.43 1.34-1.97 1.42-.52.08-1.18.11-1.9-.12-.44-.14-1-.33-1.72-.64-3.03-1.31-5.01-4.37-5.16-4.57-.15-.2-1.23-1.64-1.23-3.13 0-1.49.78-2.22 1.06-2.52.28-.3.61-.38.81-.38.2 0 .41 0 .59.01.19.01.44-.07.69.53.25.6.85 2.08.93 2.23.08.15.13.33.03.53-.1.2-.15.33-.3.5-.15.18-.32.4-.46.53-.15.15-.31.32-.13.62.18.3.78 1.29 1.68 2.09 1.16 1.03 2.13 1.35 2.43 1.5.3.15.48.13.66-.08.18-.2.75-.88.95-1.18.2-.3.4-.25.67-.15.28.1 1.75.83 2.05.98.3.15.5.23.57.35.08.13.08.73-.17 1.43z"/></svg>',
        },
        {
          key: 'youtube',
          label: 'YouTube',
          cls: 'hover:text-red-600 hover:border-red-500/40',
          svg: '<svg class="w-3.5 h-3.5" fill="currentColor" viewBox="0 0 24 24"><path d="M21.58 7.19a2.75 2.75 0 00-1.94-1.94C17.93 4.8 12 4.8 12 4.8s-5.93 0-7.64.45a2.75 2.75 0 00-1.94 1.94C2 8.9 2 12 2 12s0 3.1.42 4.81a2.75 2.75 0 001.94 1.94c1.71.45 7.64.45 7.64.45s5.93 0 7.64-.45a2.75 2.75 0 001.94-1.94C22 15.1 22 12 22 12s0-3.1-.42-4.81zM10 15.1V8.9l5.2 3.1-5.2 3.1z"/></svg>',
        },
        {
          key: 'telegram',
          label: 'Telegram',
          cls: 'hover:text-sky-500 hover:border-sky-500/40',
          svg: '<svg class="w-3.5 h-3.5" fill="currentColor" viewBox="0 0 24 24"><path d="M9.78 18.65l.28-4.23 7.68-6.92c.34-.31-.07-.46-.52-.19L7.74 13.3 3.64 12c-.88-.25-.89-.86.2-1.3l15.97-6.16c.73-.33 1.43.18 1.15 1.3l-2.72 12.81c-.19.91-.74 1.13-1.5.71L12.6 16.3l-1.99 1.93c-.23.23-.42.42-.83.42z"/></svg>',
        },
      ];
      const hasSavedSocial = Boolean(s.footer_social_json);
      const activeSocials = socialDefs.filter((d) => {
        if (!hasSavedSocial) return true;
        const entry = soc[d.key];
        return entry ? entry.enabled !== false : true;
      });
      socialEl.classList.toggle('hidden', activeSocials.length === 0);
      socialEl.innerHTML = activeSocials.map((d) => {
        const rawUrl = String(soc[d.key]?.url || '').trim();
        let href = rawUrl || '#support';
        if (rawUrl && !/^https?:\/\//i.test(rawUrl) && !rawUrl.startsWith('#')) href = `https://${rawUrl}`;
        const extAttrs = rawUrl ? 'target="_blank" rel="noopener noreferrer"' : '';
        return `<a href="${escapeHtml(href)}" ${extAttrs} title="${d.label}" aria-label="${d.label}" class="w-7 h-7 rounded-lg border border-gray-200 dark:border-gray-700 flex items-center justify-center text-muted transition ${d.cls}">${d.svg}</a>`;
      }).join('');
    }
  }

  async function loadBootstrap() {
    try {
      bootstrapData = await request('/api/public/bootstrap');
      const s = bootstrapData.settings || {};
      applyAppearanceSettings(s);
      if (s.site_tagline) document.getElementById('hero-tagline').textContent = s.site_tagline;
      document.getElementById('maintenance-banner')?.classList.toggle('hidden', s.maintenance_mode !== 'true');
      renderPricing(bootstrapData.plans);
      renderAds(bootstrapData.ads);
      renderGallery(bootstrapData.demos);
      updateWorkspaceAccessGate();
    } catch (err) {
      console.error('Bootstrap failed:', err);
    }
  }

  async function refreshMe() {
    if (!getToken()) {
      currentUser = null;
      updateAuthUI();
      return;
    }
    try {
      const data = await request('/api/auth/me');
      currentUser = data.user;
    } catch {
      setToken('');
      currentUser = null;
    }
    updateAuthUI();
    updateWorkspaceAccessGate();
  }

  async function submitAuth(email, password, name) {
    const endpoint = authMode === 'register' ? '/api/auth/register' : '/api/auth/login';
    const payload = authMode === 'register' ? { email, password, name } : { email, password };
    const data = await request(endpoint, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    setToken(data.token);
    currentUser = data.user;
    updateAuthUI();
    document.getElementById('auth-modal')?.classList.add('hidden');
    showToast(`Welcome, ${currentUser.name}!`, 'success');
    if (currentUser.role === 'admin') {
      navigate('admin');
      return;
    }
    if (window.location.hash === '#dashboard') window.StockLineDashboard?.load();
    if (window.location.hash === '#admin') window.StockLineAdmin?.load();
  }

  document.addEventListener('DOMContentLoaded', async () => {
    // Theme init
    const savedTheme = localStorage.getItem('stockline_theme');
    applyTheme(savedTheme === 'dark');
    document.getElementById('theme-toggle')?.addEventListener('click', () => {
      applyTheme(!document.documentElement.classList.contains('dark'));
    });

    // Currency menu
    applyCurrencyUI();
    const curBtn = document.getElementById('currency-menu-btn');
    const curDrop = document.getElementById('currency-dropdown');
    const closeCurrencyMenu = () => {
      curDrop?.classList.add('hidden');
      curBtn?.setAttribute('aria-expanded', 'false');
    };
    curBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = curDrop?.classList.contains('hidden');
      curDrop?.classList.toggle('hidden', !willOpen);
      curBtn.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
    });
    document.querySelectorAll('.currency-opt-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const code = btn.getAttribute('data-currency-opt');
        if (!CURRENCY_MAP[code]) return;
        selectedCurrency = code;
        localStorage.setItem('stockline_currency', code);
        applyCurrencyUI();
        closeCurrencyMenu();
        if (bootstrapData?.plans) {
          renderPricing(bootstrapData.plans);
          if (currentView === 'checkout') renderCheckoutSummary();
        }
        if (window.location.hash === '#dashboard') window.StockLineDashboard?.load();
      });
    });
    document.addEventListener('click', (e) => {
      if (!document.getElementById('currency-menu-wrap')?.contains(e.target)) {
        closeCurrencyMenu();
      }
    });

    // Navigation bindings
    document.querySelectorAll('[data-nav]').forEach((el) => {
      el.addEventListener('click', (e) => {
        e.preventDefault();
        navigate(el.getAttribute('data-nav'));
        document.getElementById('mobile-nav')?.classList.add('hidden');
      });
    });
    document.getElementById('mobile-menu-btn')?.addEventListener('click', () => {
      document.getElementById('mobile-nav')?.classList.toggle('hidden');
    });

    // Hero Before/After slider
    const heroAfterSvg = document.getElementById('hero-after-svg');
    if (heroAfterSvg) heroAfterSvg.innerHTML = getInitialHeroVectorSvg('camera');
    window.StockLineWorkspace?.initSliderDrag(
      document.getElementById('hero-ba-slider'),
      document.getElementById('hero-after-layer'),
      document.getElementById('hero-ba-divider')
    );

    const demoFileMap = {
      camera: '/assets/demos/demo-camera.png',
      leaf: '/assets/demos/demo-botanical.png',
      owl: '/assets/demos/demo-owl.png',
      portrait: '/assets/demos/demo-portrait.png',
      coffee: '/assets/demos/demo-coffee.png',
    };
    document.querySelectorAll('.hero-demo-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.hero-demo-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        const id = btn.getAttribute('data-demo');
        document.getElementById('hero-before-img').src = demoFileMap[id] || demoFileMap.camera;
        if (heroAfterSvg) heroAfterSvg.innerHTML = getInitialHeroVectorSvg(id);
      });
    });

    // Homepage dropzone & Try Demo Image -> jumps directly into Workspace & traces!
    const homeDrop = document.getElementById('home-dropzone');
    const homeInput = document.getElementById('home-file-input');
    document.getElementById('home-browse-btn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      homeInput?.click();
    });
    homeDrop?.addEventListener('click', () => homeInput?.click());
    homeDrop?.addEventListener('dragover', (e) => {
      e.preventDefault();
      homeDrop.classList.add('dropzone-active');
    });
    homeDrop?.addEventListener('dragleave', () => homeDrop.classList.remove('dropzone-active'));
    homeDrop?.addEventListener('drop', (e) => {
      e.preventDefault();
      homeDrop.classList.remove('dropzone-active');
      if (e.dataTransfer.files.length) {
        navigate('workspace');
        window.StockLineWorkspace.uploadFiles(e.dataTransfer.files, false);
      }
    });
    homeInput?.addEventListener('change', () => {
      if (homeInput.files.length) {
        navigate('workspace');
        window.StockLineWorkspace.uploadFiles(homeInput.files, false);
        homeInput.value = '';
      }
    });

    document.getElementById('home-try-demo-btn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      navigate('workspace');
      window.StockLineWorkspace.loadDemoAndConvert('camera', true);
    });

    // Auth modal bindings
    document.getElementById('open-login-btn')?.addEventListener('click', () => openAuthModal('login'));
    document.getElementById('open-register-btn')?.addEventListener('click', () => openAuthModal('register'));
    document.getElementById('close-auth-modal')?.addEventListener('click', () => document.getElementById('auth-modal')?.classList.add('hidden'));
    document.getElementById('tab-login')?.addEventListener('click', () => openAuthModal('login'));
    document.getElementById('tab-register')?.addEventListener('click', () => openAuthModal('register'));
    document.getElementById('auth-toggle-pw')?.addEventListener('click', (e) => {
      const inp = document.getElementById('auth-password');
      if (!inp) return;
      const show = inp.type === 'password';
      inp.type = show ? 'text' : 'password';
      e.currentTarget.textContent = show ? 'Hide' : 'Show';
    });
    const userMenuToggle = document.getElementById('user-menu-toggle');
    const userMenuDropdown = document.getElementById('user-menu-dropdown');
    userMenuToggle?.addEventListener('click', (e) => {
      e.stopPropagation();
      const isHidden = userMenuDropdown?.classList.toggle('hidden');
      userMenuToggle.setAttribute('aria-expanded', String(!isHidden));
    });
    document.addEventListener('click', (e) => {
      if (userMenuDropdown && !userMenuDropdown.classList.contains('hidden')) {
        if (!document.getElementById('auth-user-menu')?.contains(e.target)) {
          userMenuDropdown.classList.add('hidden');
          userMenuToggle?.setAttribute('aria-expanded', 'false');
        }
      }
    });
    userMenuDropdown?.querySelectorAll('[data-nav]').forEach((el) => {
      el.addEventListener('click', () => {
        userMenuDropdown.classList.add('hidden');
        userMenuToggle?.setAttribute('aria-expanded', 'false');
      });
    });

    document.getElementById('logout-btn')?.addEventListener('click', () => {
      userMenuDropdown?.classList.add('hidden');
      userMenuToggle?.setAttribute('aria-expanded', 'false');
      setToken('');
      currentUser = null;
      updateAuthUI();
      showToast('Signed out.', 'info');
      navigate('home');
    });

    document.getElementById('auth-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await submitAuth(
          document.getElementById('auth-email').value,
          document.getElementById('auth-password').value,
          document.getElementById('auth-name').value
        );
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    document.getElementById('support-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const submitBtn = document.getElementById('support-submit-btn');
      const resultEl = document.getElementById('support-ticket-result');
      if (submitBtn) submitBtn.disabled = true;
      try {
        const res = await request('/api/public/support', {
          method: 'POST',
          body: JSON.stringify({
            name: document.getElementById('support-name').value.trim(),
            email: document.getElementById('support-email').value.trim(),
            topic: document.getElementById('support-topic').value,
            subject: document.getElementById('support-subject').value.trim(),
            message: document.getElementById('support-message').value.trim(),
          }),
        });
        if (resultEl) {
          resultEl.textContent = `Ticket ${res.ticketCode} received. We'll respond by email shortly.`;
          resultEl.classList.remove('hidden');
        }
        document.getElementById('support-form').reset();
        showToast(`Support ticket ${res.ticketCode} submitted!`, 'success');
      } catch (err) {
        showToast(err.message || 'Could not submit support request.', 'error');
      } finally {
        if (submitBtn) submitBtn.disabled = false;
      }
    });

    // Checkout interactions
    document.getElementById('chk-back-btn')?.addEventListener('click', () => navigate('pricing'));
    document.getElementById('chk-copy-acct')?.addEventListener('click', async () => {
      const num = document.getElementById('chk-gw-account-num')?.textContent?.trim();
      if (!num || num === '—' || num.includes('Contact support')) return;
      await navigator.clipboard.writeText(num);
      showToast(`Account ${num} copied!`, 'success');
    });
    document.getElementById('chk-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!document.getElementById('chk-terms')?.checked) {
        showToast('Please agree to the Terms and Conditions and Refund Policy.', 'error');
        return;
      }
      const btn = document.getElementById('chk-submit-btn');
      const prevTxt = btn ? btn.textContent : '';
      if (btn) {
        btn.disabled = true;
        btn.textContent = 'Processing Order...';
      }
      try {
        const res = await request('/api/public/checkout', {
          method: 'POST',
          body: JSON.stringify({
            planId: checkoutPlanId,
            fullName: document.getElementById('chk-name')?.value.trim(),
            phone: document.getElementById('chk-phone')?.value.trim(),
            email: document.getElementById('chk-email')?.value.trim(),
            password: currentUser ? undefined : (document.getElementById('chk-password')?.value || ''),
            gatewayKey: checkoutGatewayKey,
            transactionRef: document.getElementById('chk-trxid')?.value.trim(),
            termsAccepted: Boolean(document.getElementById('chk-terms')?.checked),
            currency: selectedCurrency,
          }),
        });
        document.getElementById('chk-form')?.classList.add('hidden');
        document.getElementById('chk-success-box')?.classList.remove('hidden');
        document.getElementById('chk-success-inv').textContent = res.invoiceNumber || '—';
        const sName = document.getElementById('chk-success-name');
        const sPhone = document.getElementById('chk-success-phone');
        const sTrx = document.getElementById('chk-success-trx');
        if (sName) sName.textContent = res.customerName || document.getElementById('chk-name')?.value.trim() || '—';
        if (sPhone) sPhone.textContent = res.customerPhone || document.getElementById('chk-phone')?.value.trim() || '—';
        if (sTrx) sTrx.textContent = res.transactionRef || document.getElementById('chk-trxid')?.value.trim() || '—';
        document.getElementById('chk-success-plan').textContent = res.plan?.name || 'Pro Studio';
        document.getElementById('chk-success-gw').textContent = res.gatewayKey || checkoutGatewayKey;
        const stBadge = document.getElementById('chk-success-status');
        if (stBadge) {
          if (res.status === 'paid') {
            stBadge.textContent = 'Approved / Activated';
            stBadge.className = 'inline-block px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase bg-emerald-500/15 text-emerald-400';
          } else {
            stBadge.textContent = 'Pending Admin Approval';
            stBadge.className = 'inline-block px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase bg-amber-500/15 text-amber-400';
          }
        }
        document.getElementById('chk-success-msg').textContent = res.message || 'Order received successfully!';
        showToast(res.message || 'Checkout completed!', 'success');
        if (res.token && !currentUser) {
          setToken(res.token);
        }
        if (currentUser || res.token) await refreshMe();
      } catch (err) {
        showToast(err.message || 'Checkout failed.', 'error');
      } finally {
        if (btn) {
          btn.disabled = false;
          btn.textContent = prevTxt;
        }
      }
    });

    // Init sub-modules & bootstrap
    window.StockLineWorkspace?.init();
    window.StockLineDashboard?.init();
    window.StockLineAdmin?.init();

    await Promise.all([refreshMe(), loadBootstrap()]);

    if (currentView === 'checkout' || (window.location.hash || '') === '#checkout') {
      renderCheckoutGateways();
      renderCheckoutSummary();
    }

    const initialHash = (window.location.hash || '#home').replace('#', '');
    if (initialHash === 'checkout') openCheckout();
    else navigate(['home', 'workspace', 'pricing', 'support', 'dashboard', 'admin'].includes(initialHash) ? initialHash : 'home');
  });

  window.StockLineApp = {
    navigate,
    openAuthModal,
    openCheckout,
    refreshMe,
    loadBootstrap,
    formatPrice,
    getCurrency: () => selectedCurrency,
    getGateways: () => bootstrapData?.paymentGateways || [],
    getUser: () => currentUser,
    setUser: (u) => {
      currentUser = u;
      updateAuthUI();
    },
  };
})();
