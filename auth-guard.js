/**
 * 全站登入保護腳本 (Auth Guard)
 * 載入後先檢查 /api/auth/me，未登入則導向 /login.html
 */
(function () {
  'use strict';

  document.documentElement.style.visibility = 'hidden';

  async function checkAuth() {
    try {
      const resp = await fetch('/api/auth/me', { credentials: 'same-origin' });
      if (!resp.ok) {
        const next = encodeURIComponent(window.location.pathname + window.location.search);
        window.location.replace(`/login.html?next=${next}`);
        return;
      }
      const data = await resp.json();
      if (!data.ok || !data.user) {
        window.location.replace('/login.html');
        return;
      }

      window.currentUser = data.user;
      document.documentElement.style.visibility = 'visible';

      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => {
          injectUserPanel(data.user);
          loadAssistantWidget();
        });
      } else {
        injectUserPanel(data.user);
        loadAssistantWidget();
      }
      window.dispatchEvent(new CustomEvent('auth:ready', { detail: data.user }));
    } catch {
      window.location.replace('/login.html');
    }
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function injectUserPanel(user) {
    const footer = document.querySelector('.sidebar-footer');
    if (!footer || document.getElementById('auth-user-panel')) return;

    const panel = document.createElement('div');
    panel.id = 'auth-user-panel';
    panel.style.cssText = 'margin-top:0.8rem; padding:0.75rem; background:rgba(255,255,255,0.06); border:1px solid #334155; border-radius:8px; font-size:0.82rem; color:#e2e8f0;';

    const roleLabel = user.role === 'admin' ? '👑 管理員' : '👤 會員';
    const adminLink = user.role === 'admin'
      ? `<a href="/admin.html" style="display:block; margin-top:0.5rem; padding:0.35rem 0.6rem; background:#0284c7; color:#fff; border-radius:6px; text-decoration:none; text-align:center; font-weight:600;">👑 管理員後台</a>`
      : '';

    panel.innerHTML = `
      <div style="font-weight:700; color:#fff; margin-bottom:0.2rem;">${escapeHtml(user.name)} <span style="font-weight:500; color:#94a3b8;">(${roleLabel})</span></div>
      <div style="font-size:0.75rem; color:#94a3b8; word-break:break-all;">${escapeHtml(user.email)}</div>
      ${adminLink}
      <button id="btn-global-logout" style="margin-top:0.5rem; width:100%; padding:0.35rem 0.6rem; background:transparent; color:#fca5a5; border:1px solid #7f1d1d; border-radius:6px; cursor:pointer; font-size:0.8rem;">🚪 登出</button>
    `;

    footer.appendChild(panel);
    document.getElementById('btn-global-logout').addEventListener('click', async () => {
      await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
      window.location.replace('/login.html');
    });
  }

  function loadAssistantWidget() {
    if (document.getElementById('lab-assistant-script')) return;
    const s = document.createElement('script');
    s.id = 'lab-assistant-script';
    s.src = '/assistant-widget.js';
    document.body.appendChild(s);
  }

  checkAuth();
})();
