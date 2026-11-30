(function () {
  const TOKEN_KEY = 'stockline_token';
  const SESSION_KEY = 'stockline_session_key';

  function getSessionKey() {
    let key = localStorage.getItem(SESSION_KEY);
    if (!key) {
      key = 'sess_' + Math.random().toString(36).slice(2) + Date.now().toString(36);
      localStorage.setItem(SESSION_KEY, key);
    }
    return key;
  }

  function getToken() {
    return localStorage.getItem(TOKEN_KEY) || '';
  }

  function setToken(token) {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  }

  function showToast(message, type = 'info') {
    const container = document.getElementById('toast-container');
    if (!container) return;
    const colors = {
      info: 'bg-gray-900 text-white dark:bg-gray-800 border-gray-700',
      success: 'bg-emerald-600 text-white border-emerald-500',
      error: 'bg-red-600 text-white border-red-500',
      warning: 'bg-amber-500 text-white border-amber-400',
    };
    const el = document.createElement('div');
    el.className = `px-4 py-2.5 rounded-xl border text-xs font-semibold shadow-lg animate-fade-up flex items-center gap-2 ${colors[type] || colors.info}`;
    el.textContent = message;
    container.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transition = 'opacity 0.25s ease';
      setTimeout(() => el.remove(), 250);
    }, 3400);
  }

  async function request(url, opts = {}) {
    const headers = new Headers(opts.headers || {});
    headers.set('X-Session-Key', getSessionKey());
    const token = getToken();
    if (token) headers.set('Authorization', `Bearer ${token}`);
    if (!(opts.body instanceof FormData) && opts.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }

    const res = await fetch(url, { ...opts, headers });
    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
      return data;
    }
    if (!res.ok) {
      const text = await res.text();
      throw new Error(text || `Request failed (${res.status})`);
    }
    return res;
  }

  async function downloadFile(url, fallbackFilename) {
    const headers = new Headers({ 'X-Session-Key': getSessionKey() });
    const token = getToken();
    if (token) headers.set('Authorization', `Bearer ${token}`);
    const res = await fetch(url, { headers });
    if (!res.ok) {
      let msg = 'Download failed';
      try {
        const j = await res.json();
        msg = j.error || msg;
      } catch {}
      throw new Error(msg);
    }
    const blob = await res.blob();
    const disp = res.headers.get('content-disposition') || '';
    const m = /filename="?([^";]+)"?/i.exec(disp);
    const filename = m ? m[1] : fallbackFilename;
    const objUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = objUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(objUrl), 2000);
  }

  function formatBytes(bytes) {
    if (!bytes) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return `${(bytes / Math.pow(k, i)).toFixed(i > 0 ? 1 : 0)} ${sizes[i]}`;
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  window.StockLineAPI = {
    getSessionKey,
    getToken,
    setToken,
    showToast,
    request,
    downloadFile,
    formatBytes,
    escapeHtml,
  };
})();
