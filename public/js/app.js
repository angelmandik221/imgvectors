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

  const HERO_DEMO_META = {
    camera: '28 paths • 96 nodes • 0.06s',
    leaf: '22 paths • 84 nodes • 0.05s',
    owl: '34 paths • 118 nodes • 0.07s',
    portrait: '26 paths • 104 nodes • 0.06s',
    coffee: '24 paths • 88 nodes • 0.05s',
  };

  // Generate crisp, studio-grade editorial vector SVG + optional Bezier anchor nodes
  function getInitialHeroVectorSvg(demoId, showNodes = false) {
    const nodeMarker = (x, y, hx1, hy1, hx2, hy2) => {
      let out = '';
      if (hx1 !== undefined) {
        out += `<line x1="${hx1}" y1="${hy1}" x2="${x}" y2="${y}" stroke="#6366f1" stroke-width="2" opacity="0.75"/>`;
        out += `<circle cx="${hx1}" cy="${hy1}" r="5" fill="#ffffff" stroke="#06b6d4" stroke-width="2"/>`;
      }
      if (hx2 !== undefined) {
        out += `<line x1="${x}" y1="${y}" x2="${hx2}" y2="${hy2}" stroke="#6366f1" stroke-width="2" opacity="0.75"/>`;
        out += `<circle cx="${hx2}" cy="${hy2}" r="5" fill="#ffffff" stroke="#06b6d4" stroke-width="2"/>`;
      }
      out += `<rect x="${x - 5}" y="${y - 5}" width="10" height="10" rx="1.5" fill="#6366f1" stroke="#ffffff" stroke-width="2"/>`;
      return out;
    };

    const nodes = {
      camera: `<g class="hero-bezier-nodes">${nodeMarker(190, 220, 190, 275, 245, 220)}${nodeMarker(375, 145, 345, 185, 420, 145)}${nodeMarker(475, 262, 405, 262, 545, 262)}${nodeMarker(613, 400, 613, 330, 613, 470)}${nodeMarker(475, 538, 545, 538, 405, 538)}${nodeMarker(710, 540, 710, 485, 655, 540)}</g>`,
      leaf: `<g class="hero-bezier-nodes">${nodeMarker(375, 100, 330, 100, 420, 100)}${nodeMarker(140, 270, 110, 248, 178, 298)}${nodeMarker(610, 266, 572, 294, 640, 245)}${nodeMarker(285, 560)}${nodeMarker(465, 560)}</g>`,
      owl: `<g class="hero-bezier-nodes">${nodeMarker(215, 175)}${nodeMarker(545, 175)}${nodeMarker(315, 234, 282, 234, 348, 234)}${nodeMarker(445, 234, 412, 234, 478, 234)}${nodeMarker(380, 600, 315, 600, 445, 600)}</g>`,
      portrait: `<g class="hero-bezier-nodes">${nodeMarker(445, 93, 408, 93, 482, 93)}${nodeMarker(248, 335, 248, 270, 248, 400)}${nodeMarker(472, 335, 472, 270, 472, 400)}${nodeMarker(360, 480, 310, 480, 410, 480)}${nodeMarker(140, 760)}</g>`,
      coffee: `<g class="hero-bezier-nodes">${nodeMarker(255, 310, 255, 285, 315, 310)}${nodeMarker(565, 310, 505, 310, 615, 335)}${nodeMarker(640, 415, 640, 365, 640, 465)}${nodeMarker(410, 603, 330, 603, 490, 603)}</g>`,
    };

    const strokes = {
      camera: `<svg viewBox="0 0 900 720" xmlns="http://www.w3.org/2000/svg">
        <g fill="none" stroke="#0f172a" stroke-linecap="round" stroke-linejoin="round">
          <ellipse cx="450" cy="560" rx="255" ry="22" stroke-width="2" stroke-dasharray="8 8" opacity="0.35"/>
          <rect x="190" y="220" width="520" height="320" rx="18" stroke-width="5"/>
          <line x1="190" y1="295" x2="710" y2="295" stroke-width="3.2"/>
          <path d="M320 220 L375 145 L525 145 L580 220" stroke-width="5"/>
          <path d="M358 220 L392 168 L508 168 L542 220" stroke-width="2.2" opacity="0.65"/>
          <rect x="235" y="192" width="60" height="28" rx="6" stroke-width="3.5"/>
          <rect x="600" y="185" width="70" height="35" rx="7" stroke-width="3.5"/>
          <line x1="618" y1="185" x2="618" y2="220" stroke-width="2"/><line x1="635" y1="185" x2="635" y2="220" stroke-width="2"/><line x1="652" y1="185" x2="652" y2="220" stroke-width="2"/>
          <circle cx="240" cy="258" r="16" stroke-width="3.5"/>
          <circle cx="240" cy="258" r="6" fill="#0f172a"/>
          <rect x="198" y="308" width="94" height="222" rx="10" stroke-width="2.8"/>
          <line x1="214" y1="322" x2="214" y2="516" stroke-width="2.2"/><line x1="230" y1="322" x2="230" y2="516" stroke-width="2.2"/><line x1="246" y1="322" x2="246" y2="516" stroke-width="2.2"/><line x1="262" y1="322" x2="262" y2="516" stroke-width="2.2"/><line x1="278" y1="322" x2="278" y2="516" stroke-width="2.2"/>
          <circle cx="475" cy="400" r="138" stroke-width="5"/>
          <circle cx="475" cy="400" r="114" stroke-width="3"/>
          <circle cx="475" cy="400" r="92" stroke-width="2.4" stroke-dasharray="10 6"/>
          <circle cx="475" cy="400" r="68" stroke-width="3.5"/>
          <circle cx="475" cy="400" r="42" stroke-width="2.5"/>
          <path d="M432 365 A52 52 0 0 1 495 352" stroke-width="3"/>
          <circle cx="445" cy="372" r="16" stroke-width="2.5"/>
          <circle cx="505" cy="425" r="8" stroke-width="2.2"/>
          <rect x="595" y="320" width="80" height="50" rx="8" stroke-width="3.8"/>
          <rect x="606" y="330" width="58" height="30" rx="4" stroke-width="2" opacity="0.7"/>
        </g>
        ${showNodes ? nodes.camera : ''}
      </svg>`,
      leaf: `<svg viewBox="0 0 750 800" xmlns="http://www.w3.org/2000/svg">
        <g fill="none" stroke="#0f172a" stroke-linecap="round" stroke-linejoin="round">
          <polygon points="285,560 465,560 435,725 315,725" stroke-width="5"/>
          <rect x="270" y="535" width="210" height="30" rx="7" stroke-width="5"/>
          <line x1="315" y1="595" x2="435" y2="595" stroke-width="2.2" opacity="0.5"/>
          <path d="M375 535 L375 210" stroke-width="4.5"/>
          <path d="M375 535 Q315 420 225 330" stroke-width="3.8"/>
          <path d="M375 535 Q435 420 525 325" stroke-width="3.8"/>
          <path d="M375 535 Q325 480 270 440" stroke-width="3"/>
          <path d="M375 535 Q425 485 485 445" stroke-width="3"/>
          <ellipse cx="375" cy="215" rx="68" ry="115" stroke-width="4.8"/>
          <path d="M375 118 L375 312 M375 170 L340 145 M375 210 L412 182 M375 250 L338 222 M375 275 L410 248" stroke-width="2.4"/>
          <g transform="rotate(-35 225 330)">
            <ellipse cx="225" cy="330" rx="105" ry="58" stroke-width="4.5"/>
            <path d="M135 330 L315 330 M185 330 L165 302 M225 330 L205 358 M265 330 L245 302" stroke-width="2.2"/>
          </g>
          <g transform="rotate(35 525 325)">
            <ellipse cx="525" cy="325" rx="105" ry="58" stroke-width="4.5"/>
            <path d="M435 325 L615 325 M485 325 L505 297 M525 325 L545 353 M565 325 L585 297" stroke-width="2.2"/>
          </g>
          <ellipse cx="270" cy="440" rx="80" ry="44" transform="rotate(-25 270 440)" stroke-width="3.8"/>
          <ellipse cx="485" cy="445" rx="80" ry="44" transform="rotate(25 485 445)" stroke-width="3.8"/>
        </g>
        ${showNodes ? nodes.leaf : ''}
      </svg>`,
      owl: `<svg viewBox="0 0 760 760" xmlns="http://www.w3.org/2000/svg">
        <g fill="none" stroke="#0f172a" stroke-linecap="round" stroke-linejoin="round">
          <path d="M120 610 L640 580" stroke-width="6"/>
          <path d="M120 622 L640 592" stroke-width="2.5" opacity="0.5"/>
          <ellipse cx="380" cy="415" rx="155" ry="185" stroke-width="5"/>
          <ellipse cx="380" cy="465" rx="96" ry="118" stroke-width="3"/>
          <path d="M320 400 Q332 414 344 400 M368 400 Q380 414 392 400 M416 400 Q428 414 440 400" stroke-width="2.6"/>
          <path d="M320 440 Q332 454 344 440 M368 440 Q380 454 392 440 M416 440 Q428 454 440 440" stroke-width="2.6"/>
          <path d="M338 480 Q350 494 362 480 M398 480 Q410 494 422 480" stroke-width="2.6"/>
          <ellipse cx="240" cy="435" rx="48" ry="128" transform="rotate(14 240 435)" stroke-width="4.5"/>
          <ellipse cx="520" cy="435" rx="48" ry="128" transform="rotate(-14 520 435)" stroke-width="4.5"/>
          <polygon points="240,270 215,175 315,235" stroke-width="4.5"/>
          <polygon points="520,270 545,175 445,235" stroke-width="4.5"/>
          <circle cx="315" cy="290" r="56" stroke-width="4.8"/>
          <circle cx="445" cy="290" r="56" stroke-width="4.8"/>
          <circle cx="315" cy="290" r="32" stroke-width="2.6"/>
          <circle cx="445" cy="290" r="32" stroke-width="2.6"/>
          <circle cx="315" cy="290" r="18" fill="#0f172a"/>
          <circle cx="445" cy="290" r="18" fill="#0f172a"/>
          <circle cx="307" cy="280" r="6" fill="#ffffff" stroke="none"/>
          <circle cx="437" cy="280" r="6" fill="#ffffff" stroke="none"/>
          <polygon points="358,325 402,325 380,372" stroke-width="4.5"/>
          <path d="M335 595 L325 612 M350 595 L345 614 M410 592 L405 610 M425 592 L432 610" stroke-width="3.5"/>
        </g>
        ${showNodes ? nodes.owl : ''}
      </svg>`,
      portrait: `<svg viewBox="0 0 720 800" xmlns="http://www.w3.org/2000/svg">
        <g fill="none" stroke="#0f172a" stroke-linecap="round" stroke-linejoin="round">
          <path d="M140 760 A220 170 0 0 1 580 760" stroke-width="5"/>
          <path d="M300 605 L360 655 L420 605" stroke-width="3"/>
          <rect x="315" y="470" width="90" height="145" stroke-width="3.8"/>
          <ellipse cx="360" cy="280" rx="155" ry="185" stroke-width="3.5" stroke-dasharray="12 6" opacity="0.55"/>
          <circle cx="445" cy="155" r="60" stroke-width="4.5"/>
          <ellipse cx="360" cy="335" rx="112" ry="145" stroke-width="4.8"/>
          <path d="M248 258 C275 162 445 162 472 258" stroke-width="4.5"/>
          <path d="M265 232 Q360 190 455 242" stroke-width="3"/>
          <ellipse cx="315" cy="315" rx="18" ry="10" stroke-width="3.2"/>
          <circle cx="315" cy="315" r="6" fill="#0f172a"/>
          <ellipse cx="405" cy="315" rx="18" ry="10" stroke-width="3.2"/>
          <circle cx="405" cy="315" r="6" fill="#0f172a"/>
          <path d="M293 290 L337 287 M383 287 L427 290" stroke-width="4"/>
          <path d="M360 318 L352 368 L372 372" stroke-width="3"/>
          <path d="M332 412 Q360 432 388 412" stroke-width="3.5"/>
          <path d="M336 412 Q360 420 384 412" stroke-width="2" opacity="0.6"/>
        </g>
        ${showNodes ? nodes.portrait : ''}
      </svg>`,
      coffee: `<svg viewBox="0 0 820 740" xmlns="http://www.w3.org/2000/svg">
        <g fill="none" stroke="#0f172a" stroke-linecap="round" stroke-linejoin="round">
          <ellipse cx="410" cy="555" rx="225" ry="48" stroke-width="5"/>
          <ellipse cx="410" cy="552" rx="160" ry="26" stroke-width="2.2" opacity="0.5"/>
          <path d="M562 345 C655 345 655 485 538 485" stroke-width="6"/>
          <path d="M558 365 C628 365 628 465 542 465" stroke-width="2.8"/>
          <polygon points="255,310 565,310 520,540 300,540" stroke-width="5"/>
          <ellipse cx="410" cy="310" rx="155" ry="36" stroke-width="4.8"/>
          <ellipse cx="410" cy="314" rx="132" ry="24" stroke-width="2.6"/>
          <path d="M345 255 Q325 205 360 160 T335 115" stroke-width="4"/>
          <path d="M410 255 Q390 205 425 160 T400 115" stroke-width="4"/>
          <path d="M475 255 Q455 205 490 160 T465 115" stroke-width="4"/>
        </g>
        ${showNodes ? nodes.coffee : ''}
      </svg>`,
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
      <div class="bento-card p-4 space-y-3.5 group">
        <div class="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-muted">
          <span class="px-2 py-0.5 rounded-md bg-gray-100 dark:bg-gray-800">${escapeHtml(d.category)}</span>
          <span class="text-indigo-600 dark:text-indigo-400">Hover to compare</span>
        </div>
        <div class="gallery-ba-stage relative h-52 rounded-xl overflow-hidden border border-gray-200 dark:border-gray-700 checkerboard-bg select-none cursor-ew-resize">
          <img src="${d.url}" alt="${escapeHtml(d.title)}" class="w-full h-full object-contain p-2 pointer-events-none" />
          <div class="gallery-ba-after absolute inset-0 checkerboard-bg pointer-events-none" style="clip-path: inset(0 0 0 50%);">
            <div class="w-full h-full flex items-center justify-center p-2 svg-stage">${getInitialHeroVectorSvg(d.id, false)}</div>
          </div>
          <div class="gallery-ba-line pointer-events-none absolute top-0 bottom-0 w-0.5 bg-indigo-600 shadow-[0_0_8px_rgba(99,102,241,0.55)]" style="left: 50%;">
            <span class="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-6 h-6 rounded-full bg-indigo-600 text-white border-2 border-white shadow flex items-center justify-center">
              <svg class="w-3 h-3" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M8 9l-3 3 3 3m8-6l3 3-3 3"/></svg>
            </span>
          </div>
          <span class="pointer-events-none absolute bottom-2 left-2 px-1.5 py-0.5 rounded bg-slate-900/75 text-white text-[9px] font-bold uppercase tracking-wider">Raster</span>
          <span class="pointer-events-none absolute bottom-2 right-2 px-1.5 py-0.5 rounded bg-indigo-600/90 text-white text-[9px] font-bold uppercase tracking-wider">Vector</span>
        </div>
        <div class="flex items-center justify-between gap-2 pt-0.5">
          <div>
            <div class="font-bold text-sm">${escapeHtml(d.title)}</div>
            <div class="text-[11px] font-mono text-muted">SVG • EPS • PDF • DXF</div>
          </div>
          <button data-try-preset="${d.id}" class="px-3.5 py-1.5 rounded-xl bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-700 transition shadow-sm shadow-indigo-600/20 flex items-center gap-1 shrink-0">
            <span>Trace Live</span>
            <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2.2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M9 5l7 7-7 7"/></svg>
          </button>
        </div>
      </div>`
      )
      .join('');

    grid.querySelectorAll('.gallery-ba-stage').forEach((stage) => {
      const after = stage.querySelector('.gallery-ba-after');
      const line = stage.querySelector('.gallery-ba-line');
      const setPct = (pct) => {
        const clamped = Math.max(4, Math.min(96, pct));
        after.style.clipPath = `inset(0 0 0 ${clamped}%)`;
        line.style.left = `${clamped}%`;
      };
      stage.addEventListener('pointermove', (e) => {
        const rect = stage.getBoundingClientRect();
        setPct(((e.clientX - rect.left) / rect.width) * 100);
      });
      stage.addEventListener('pointerleave', () => setPct(50));
    });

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
      const freePlan = (bootstrapData?.plans || []).find((p) => p.slug === 'free' || Number(p.id) === 1);
      const freeCredits = Number(freePlan?.monthly_conversions || 25);
      gate.classList.remove('hidden');
      gate.innerHTML = `
        <div class="surface-card p-4 sm:p-5 border border-indigo-500/30 bg-gradient-to-r from-indigo-500/10 via-purple-500/5 to-transparent flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div class="space-y-1">
            <div class="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 text-[11px] font-bold uppercase tracking-wide">Starter Free Credits • ${freeCredits} Free Vectors</div>
            <h3 class="font-bold text-sm sm:text-base">Create a free account to get ${freeCredits} Starter Free vector credits</h3>
            <p class="text-xs text-muted">Register in seconds to convert images to vector using your Starter Free credits, or unlock Pro Studio anytime.</p>
          </div>
          <div class="flex flex-wrap gap-2 shrink-0">
            <button id="ws-gate-register-btn" type="button" class="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-sm transition">Create Free Account</button>
            <button id="ws-gate-pay-btn" type="button" class="px-4 py-2 rounded-xl border border-indigo-500/40 text-indigo-600 dark:text-indigo-400 text-xs font-bold hover:bg-indigo-500/10 transition">Go Pro</button>
            <button id="ws-gate-login-btn" type="button" class="px-4 py-2 rounded-xl border border-gray-300 dark:border-gray-700 text-xs font-semibold hover:bg-gray-100 dark:hover:bg-gray-800 transition">Sign In</button>
          </div>
        </div>`;
      document.getElementById('ws-gate-register-btn')?.addEventListener('click', () => openAuthModal('register'));
      document.getElementById('ws-gate-pay-btn')?.addEventListener('click', () => openCheckout(2));
      document.getElementById('ws-gate-login-btn')?.addEventListener('click', () => openAuthModal('login'));
      return;
    }

    const hasFreeCredits =
      Number(currentUser.plan_id || 1) === 1 &&
      !currentUser.pending_payment &&
      Number(currentUser.credits_used_month || 0) < Number(currentUser.monthly_conversions || 25);
    const isActivated = currentUser.role === 'admin' || Number(currentUser.plan_id || 1) > 1 || currentUser.account_activated || hasFreeCredits;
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
      document.title = `${s.site_name} — AI Raster to Vector Converter`;
    }
    if (s.primary_accent && /^#[0-9a-fA-F]{3,8}$/.test(String(s.primary_accent).trim())) {
      document.documentElement.style.setProperty('--accent', String(s.primary_accent).trim());
    }
    if (s.default_currency && !localStorage.getItem('stockline_currency') && CURRENCY_CONFIG[s.default_currency]) {
      currentCurrency = s.default_currency;
      applyCurrencyUI();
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
        const mobileNavEl = document.getElementById('mobile-nav');
        const mobileAdminBtn = document.getElementById('mobile-admin-btn');
        if (mobileNavEl && Array.isArray(items)) {
          const activeItems = items.filter((it) => it && it.enabled !== false && it.label);
          const mobileHtml = activeItems.map((it) => {
            const target = String(it.target || 'home').trim();
            if (target === 'external' || /^https?:\/\//i.test(String(it.url || ''))) {
              return `<a href="${escapeHtml(it.url || '#')}" target="_blank" rel="noopener" class="nav-tab px-3 py-1.5 rounded-lg text-sm font-medium">${escapeHtml(it.label)}</a>`;
            }
            return `<button data-nav="${escapeHtml(target)}" class="nav-tab px-3 py-1.5 rounded-lg text-sm font-medium">${escapeHtml(it.label)}</button>`;
          }).join('');
          mobileNavEl.innerHTML = mobileHtml;
          if (mobileAdminBtn) mobileNavEl.appendChild(mobileAdminBtn);
          mobileNavEl.querySelectorAll('[data-nav]').forEach((el) => {
            if (el === mobileAdminBtn) return;
            el.addEventListener('click', (e) => {
              e.preventDefault();
              navigate(el.getAttribute('data-nav'));
              mobileNavEl.classList.add('hidden');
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
          const activeLinks = fItems.filter((it) => it && it.enabled !== false && it.label);
          const renderFooterLink = (it) => {
            const target = String(it.target || 'home').trim();
            if (target === 'external' || /^https?:\/\//i.test(String(it.url || ''))) {
              return `<a href="${escapeHtml(it.url || '#')}" target="_blank" rel="noopener" class="hover:underline">${escapeHtml(it.label)}</a>`;
            }
            return `<a href="#${escapeHtml(target)}" data-nav="${escapeHtml(target)}" class="hover:underline">${escapeHtml(it.label)}</a>`;
          };
          const splitAt = activeLinks.length > 1 ? Math.ceil(activeLinks.length / 2) : activeLinks.length;
          const line1 = activeLinks.slice(0, splitAt).map(renderFooterLink).join('');
          const line2 = activeLinks.slice(splitAt).map(renderFooterLink).join('');
          fNav.className = 'flex flex-col items-center sm:items-start gap-1.5';
          fNav.innerHTML = line2
            ? `<div class="flex flex-wrap items-center justify-center sm:justify-start gap-x-5 gap-y-1">${line1}</div><div class="flex flex-wrap items-center justify-center sm:justify-start gap-x-5 gap-y-1">${line2}</div>`
            : `<div class="flex flex-wrap items-center justify-center sm:justify-start gap-x-5 gap-y-1">${line1}</div>`;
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
      window.StockLineWorkspace?.applyDefaultSettings?.(s);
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
    updateWorkspaceAccessGate();
    document.getElementById('auth-modal')?.classList.add('hidden');
    showToast(`Welcome, ${currentUser.name}!`, 'success');
    if (currentUser.role === 'admin') {
      navigate('admin');
      return;
    }
    if (window.location.hash === '#dashboard') window.StockLineDashboard?.load();
    if (window.location.hash === '#admin') window.StockLineAdmin?.load();
  }

  // Populate 100-item full-column box pattern of 60deg rotated sketch-style Icons, Logos & Illustrations
  function renderHeroSketchPattern() {
    const container = document.getElementById('hero-sketch-pattern');
    if (!container) return;

    const shapes = [
      // Logo: Diamond Eye Crest
      `<path class="sketch-path" d="M24 6 L42 24 L24 42 L6 24 Z" stroke="#6366f1" stroke-width="2"/><path class="sketch-path" d="M24 12 C30 19 30 29 24 36 C18 29 18 19 24 12 Z" stroke="currentColor" stroke-width="1.7"/>`,
      // Icon: Camera
      `<rect class="sketch-path" x="8" y="12" width="32" height="24" rx="6" stroke="currentColor" stroke-width="2"/><circle class="sketch-path" cx="24" cy="24" r="7" stroke="#8b5cf6" stroke-width="2"/><circle cx="33" cy="17" r="1.5" fill="#0ea5e9"/>`,
      // Illustration: Bezier Pen Curve
      `<path class="sketch-path" d="M6 34 C14 14 34 34 42 14" stroke="#6366f1" stroke-width="2" stroke-linecap="round"/><rect x="20" y="20" width="8" height="8" rx="1.5" stroke="currentColor" stroke-width="1.6"/>`,
      // Illustration: Botanical Leaf
      `<path class="sketch-path" d="M24 40 C24 26 26 14 32 8" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path class="sketch-path" d="M24 28 C14 26 12 16 16 11 C22 13 24 20 24 28 Z" stroke="#8b5cf6" stroke-width="1.8"/><path class="sketch-path" d="M26 22 C35 20 39 12 37 7 C31 9 26 15 26 22 Z" stroke="#0ea5e9" stroke-width="1.8"/>`,
      // Logo: Hexagon Emblem
      `<polygon class="sketch-path" points="24,6 40,15 40,33 24,42 8,33 8,15" stroke="#0ea5e9" stroke-width="2" stroke-linejoin="round"/><circle class="sketch-path" cx="24" cy="24" r="7" stroke="#8b5cf6" stroke-width="1.8"/>`,
      // Logo: Shield Star
      `<path class="sketch-path" d="M24 7 L38 13 V25 C38 34 31 39 24 42 C17 39 10 34 10 25 V13 Z" stroke="currentColor" stroke-width="2"/><path class="sketch-path" d="M24 16 L27 22 L33 24 L27 26 L24 32 L21 26 L15 24 L21 22 Z" stroke="#6366f1" stroke-width="1.7"/>`,
      // Icon: Sun Rays
      `<circle class="sketch-path" cx="24" cy="24" r="9" stroke="#0ea5e9" stroke-width="2"/><path class="sketch-path" d="M24 7 V11 M24 37 V41 M7 24 H11 M37 24 H41 M12 12 L15 15 M33 33 L36 36 M36 12 L33 15 M15 33 L12 36" stroke="#6366f1" stroke-width="1.8" stroke-linecap="round"/>`,
      // Icon: Bolt / Vector Spark
      `<path class="sketch-path" d="M27 6 L13 26 H24 L21 42 L35 22 H24 Z" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>`,
      // Icon: Pen Nib
      `<path class="sketch-path" d="M24 7 L36 27 L29 39 H19 L12 27 Z" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><line x1="24" y1="7" x2="24" y2="23" stroke="#0ea5e9" stroke-width="1.8"/><circle cx="24" cy="25" r="2.5" stroke="#6366f1" stroke-width="1.8"/>`,
      // Icon: Sparkle Star
      `<path class="sketch-path" d="M24 6 L28 20 L42 24 L28 28 L24 42 L20 28 L6 24 L20 20 Z" stroke="#6366f1" stroke-width="2" stroke-linejoin="round"/>`,
      // Icon: Rocket
      `<path class="sketch-path" d="M24 7 C31 13 33 24 29 33 H19 C15 24 17 13 24 7 Z" stroke="#8b5cf6" stroke-width="2"/><circle cx="24" cy="20" r="3" stroke="#0ea5e9" stroke-width="1.8"/><path d="M18 28 L12 34 M30 28 L36 34" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>`,
      // Icon: Compass
      `<circle class="sketch-path" cx="24" cy="24" r="16" stroke="currentColor" stroke-width="2"/><polygon class="sketch-path" points="30,18 26,26 18,30 22,22" stroke="#6366f1" stroke-width="1.8" stroke-linejoin="round"/>`,
      // Icon: Crown
      `<path class="sketch-path" d="M8 35 L11 16 L19 24 L24 12 L29 24 L37 16 L40 35 Z" stroke="#8b5cf6" stroke-width="2" stroke-linejoin="round"/>`,
      // Icon: Paper Plane
      `<path class="sketch-path" d="M40 10 L8 22 L20 27 L25 39 Z" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><line x1="40" y1="10" x2="20" y2="27" stroke="#6366f1" stroke-width="1.8"/>`,
      // Illustration: Crescent Moon & Star
      `<path class="sketch-path" d="M29 10 A14 14 0 1 0 38 32 A11 11 0 1 1 29 10 Z" stroke="#8b5cf6" stroke-width="2" stroke-linejoin="round"/><path d="M33 16 L35 20 L39 21 L35 22 L33 26 L31 22 L27 21 L31 20 Z" stroke="#0ea5e9" stroke-width="1.5"/>`,
      // Illustration: Tulip Flower
      `<path class="sketch-path" d="M24 41 V24 M16 11 C16 20 32 20 32 11 L28 16 L24 10 L20 16 Z" stroke="#8b5cf6" stroke-width="2" stroke-linejoin="round"/>`,
      // Illustration: Spiral Shell
      `<path class="sketch-path" d="M24 24 C24 21 28 21 28 24 C28 29 20 29 20 24 C20 16 32 16 32 24 C32 34 15 34 15 24" stroke="#6366f1" stroke-width="2" stroke-linecap="round"/>`,
      // Icon: Palette
      `<path class="sketch-path" d="M24 8 C14 8 8 15 8 24 C8 33 15 39 23 39 C26 39 27 37 27 35 C27 33 29 32 31 32 H34 C38 32 40 28 40 24 C40 15 33 8 24 8 Z" stroke="currentColor" stroke-width="2"/><circle cx="17" cy="20" r="2" fill="#6366f1"/><circle cx="24" cy="15" r="2" fill="#0ea5e9"/><circle cx="31" cy="20" r="2" fill="#8b5cf6"/>`,
      // Logo: Infinity Loops
      `<path class="sketch-path" d="M16 17 C11 17 8 21 8 24 C8 27 11 31 16 31 C21 31 27 17 32 17 C37 17 40 21 40 24 C40 27 37 31 32 31 C27 31 21 17 16 17 Z" stroke="#6366f1" stroke-width="2"/>`,
      // Logo: Isometric Cube
      `<polygon class="sketch-path" points="24,7 39,15 39,33 24,41 9,33 9,15" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path class="sketch-path" d="M9 15 L24 24 L39 15 M24 24 V41" stroke="#0ea5e9" stroke-width="1.8"/>`,
      // Illustration: Mountain Peaks
      `<path class="sketch-path" d="M6 36 L18 16 L27 29 L33 20 L42 36 Z" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M14 23 L18 25 L22 23" stroke="#6366f1" stroke-width="1.6"/>`,
      // Illustration: Flowing Wave Ribbon
      `<path class="sketch-path" d="M6 20 Q15 10 24 20 T42 20 M6 30 Q15 20 24 30 T42 30" stroke="#0ea5e9" stroke-width="2" stroke-linecap="round"/>`,
      // Icon: Vector Anchor Handle
      `<path class="sketch-path" d="M10 34 Q24 10 38 34" stroke="#6366f1" stroke-width="2" stroke-linecap="round"/><line x1="12" y1="16" x2="36" y2="16" stroke="#0ea5e9" stroke-width="1.5"/><circle cx="12" cy="16" r="2.5" fill="#fff" stroke="#0ea5e9" stroke-width="1.5"/><circle cx="36" cy="16" r="2.5" fill="#fff" stroke="#0ea5e9" stroke-width="1.5"/><rect x="21" y="13" width="6" height="6" fill="#6366f1"/>`,
      // Logo: Geometric Gem
      `<polygon class="sketch-path" points="14,10 34,10 42,20 24,40 6,20" stroke="#8b5cf6" stroke-width="2" stroke-linejoin="round"/><line x1="6" y1="20" x2="42" y2="20" stroke="#0ea5e9" stroke-width="1.6"/>`,
      // Illustration: Flying Bird
      `<path class="sketch-path" d="M8 26 Q16 14 24 24 Q32 14 40 26" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>`,
    ];

    const delayClasses = ['sketch-path-d1', 'sketch-path-d2', 'sketch-path-d3', 'sketch-path-d4'];
    const cells = [];
    for (let i = 0; i < 100; i++) {
      const shape = shapes[i % shapes.length];
      const delayCls = delayClasses[i % delayClasses.length];
      cells.push(
        `<div class="flex items-center justify-center w-12 h-12 sm:w-14 sm:h-14 ${delayCls}">
          <svg viewBox="0 0 48 48" class="w-10 h-10 sm:w-11 sm:h-11 text-slate-700 dark:text-slate-200" fill="none" style="transform: rotate(60deg);">
            ${shape}
          </svg>
        </div>`
      );
    }

    container.innerHTML = `<div class="grid grid-cols-5 sm:grid-cols-8 lg:grid-cols-10 gap-3 sm:gap-5 p-3 sm:p-6 w-full h-full place-items-center">${cells.join('')}</div>`;
  }

  document.addEventListener('DOMContentLoaded', async () => {
    renderHeroSketchPattern();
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
    const heroAfterLayer = document.getElementById('hero-after-layer');
    const heroDivider = document.getElementById('hero-ba-divider');
    const heroNodesBtn = document.getElementById('hero-nodes-toggle');
    const heroMetaEl = document.getElementById('hero-demo-meta');
    let heroDemoId = 'camera';
    let heroShowNodes = true;

    const renderHeroVector = () => {
      if (heroAfterSvg) heroAfterSvg.innerHTML = getInitialHeroVectorSvg(heroDemoId, heroShowNodes);
      if (heroMetaEl) heroMetaEl.textContent = HERO_DEMO_META[heroDemoId] || HERO_DEMO_META.camera;
    };
    const setHeroSplit = (pct) => {
      if (heroAfterLayer) heroAfterLayer.style.clipPath = `inset(0 0 0 ${pct}%)`;
      if (heroDivider) heroDivider.style.left = `${pct}%`;
    };

    renderHeroVector();
    window.StockLineWorkspace?.initSliderDrag(
      document.getElementById('hero-ba-slider'),
      heroAfterLayer,
      heroDivider
    );

    heroNodesBtn?.addEventListener('click', () => {
      heroShowNodes = !heroShowNodes;
      heroNodesBtn.setAttribute('aria-pressed', String(heroShowNodes));
      heroNodesBtn.classList.toggle('bg-indigo-500/10', heroShowNodes);
      heroNodesBtn.classList.toggle('text-indigo-600', heroShowNodes);
      heroNodesBtn.classList.toggle('dark:text-indigo-400', heroShowNodes);
      heroNodesBtn.classList.toggle('bg-gray-100', !heroShowNodes);
      heroNodesBtn.classList.toggle('dark:bg-gray-800', !heroShowNodes);
      renderHeroVector();
    });
    document.getElementById('hero-snap-raster')?.addEventListener('click', () => setHeroSplit(90));
    document.getElementById('hero-snap-vector')?.addEventListener('click', () => setHeroSplit(10));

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
        heroDemoId = btn.getAttribute('data-demo') || 'camera';
        document.getElementById('hero-before-img').src = demoFileMap[heroDemoId] || demoFileMap.camera;
        renderHeroVector();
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

    const rawHash = decodeURIComponent((window.location.hash || '#home').replace('#', '')).trim().toLowerCase();
    const initialHash = ['image-to-stock', 'images-to-stock', 'images to vector', 'images-to-vector'].includes(rawHash)
      ? 'workspace'
      : rawHash;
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
