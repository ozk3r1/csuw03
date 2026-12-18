/**
 * 實驗室小助手浮動聊天視窗 (由 auth-guard.js 於登入後自動載入)
 * 遵守 tools/assistant/SPEC.md 規格
 */
(function () {
  'use strict';

  if (document.getElementById('lab-assistant-root')) return;

  const history = [];

  const style = document.createElement('style');
  style.textContent = `
    #lab-assistant-fab {
      position: fixed; right: 22px; bottom: 22px; z-index: 9999;
      background: linear-gradient(135deg, #0284c7, #0369a1);
      color: #fff; border: none; border-radius: 999px;
      padding: 0.75rem 1.15rem; font-size: 0.92rem; font-weight: 700;
      box-shadow: 0 8px 24px rgba(2, 132, 199, 0.35);
      cursor: pointer; display: flex; align-items: center; gap: 0.45rem;
    }
    #lab-assistant-fab:hover { transform: translateY(-2px); }
    #lab-assistant-box {
      position: fixed; right: 22px; bottom: 78px; z-index: 9999;
      width: 360px; max-width: calc(100vw - 32px); height: 480px; max-height: calc(100vh - 110px);
      background: #fff; border: 1px solid #cbd5e1; border-radius: 14px;
      box-shadow: 0 18px 40px rgba(15, 23, 42, 0.22);
      display: none; flex-direction: column; overflow: hidden;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang TC", "Microsoft JhengHei", sans-serif;
    }
    .la-header {
      background: #0f172a; color: #fff; padding: 0.85rem 1rem;
      display: flex; justify-content: space-between; align-items: center;
    }
    .la-notice {
      background: #fef3c7; color: #92400e; font-size: 0.76rem;
      padding: 0.4rem 0.8rem; border-bottom: 1px solid #fde68a;
    }
    .la-messages {
      flex: 1; overflow-y: auto; padding: 0.85rem; display: flex; flex-direction: column; gap: 0.65rem;
      background: #f8fafc;
    }
    .la-msg {
      max-width: 86%; padding: 0.6rem 0.8rem; border-radius: 10px;
      font-size: 0.86rem; line-height: 1.45; white-space: pre-wrap; word-break: break-word;
    }
    .la-msg.user { align-self: flex-end; background: #0284c7; color: #fff; }
    .la-msg.model { align-self: flex-start; background: #fff; color: #1e293b; border: 1px solid #e2e8f0; }
    .la-quick {
      padding: 0.45rem 0.75rem; display: flex; gap: 0.4rem; flex-wrap: wrap;
      background: #fff; border-top: 1px solid #e2e8f0;
    }
    .la-chip {
      font-size: 0.76rem; padding: 0.25rem 0.55rem; border-radius: 999px;
      border: 1px solid #bae6fd; background: #f0f9ff; color: #0369a1; cursor: pointer;
    }
    .la-input-row {
      display: flex; gap: 0.45rem; padding: 0.65rem 0.75rem;
      background: #fff; border-top: 1px solid #e2e8f0;
    }
    .la-input-row input {
      flex: 1; padding: 0.5rem 0.7rem; border: 1px solid #cbd5e1; border-radius: 8px; font-size: 0.88rem;
    }
    .la-input-row button {
      background: #0284c7; color: #fff; border: none; border-radius: 8px;
      padding: 0.5rem 0.85rem; font-weight: 600; cursor: pointer;
    }
  `;
  document.head.appendChild(style);

  const root = document.createElement('div');
  root.id = 'lab-assistant-root';
  root.innerHTML = `
    <button id="lab-assistant-fab" type="button">🤖 實驗室小助手</button>
    <div id="lab-assistant-box" role="dialog" aria-label="實驗室小助手">
      <div class="la-header">
        <strong>🤖 實驗室小助手</strong>
        <button id="la-close" type="button" style="background:none; border:none; color:#cbd5e1; font-size:1.1rem; cursor:pointer;">✕</button>
      </div>
      <div class="la-notice">🔒 請勿貼入真實樣品機密數據，小助手僅提供操作與原理說明。</div>
      <div id="la-messages" class="la-messages">
        <div class="la-msg model">嗨！我是實驗室小助手，有看到你正在使用的頁面。請問哪個欄位或操作需要我解釋嗎？</div>
      </div>
      <div class="la-quick">
        <button class="la-chip" type="button">這個工具怎麼用？</button>
        <button class="la-chip" type="button">需要什麼 CSV 欄位？</button>
      </div>
      <form id="la-form" class="la-input-row">
        <input id="la-input" type="text" placeholder="輸入問題..." maxlength="1000" required>
        <button type="submit">送出</button>
      </form>
    </div>
  `;
  document.body.appendChild(root);

  const fab = document.getElementById('lab-assistant-fab');
  const box = document.getElementById('lab-assistant-box');
  const closeBtn = document.getElementById('la-close');
  const msgs = document.getElementById('la-messages');
  const form = document.getElementById('la-form');
  const input = document.getElementById('la-input');

  fab.addEventListener('click', () => {
    box.style.display = box.style.display === 'flex' ? 'none' : 'flex';
  });
  closeBtn.addEventListener('click', () => {
    box.style.display = 'none';
  });

  function appendMsg(role, text) {
    const div = document.createElement('div');
    div.className = `la-msg ${role}`;
    div.textContent = text;
    msgs.appendChild(div);
    msgs.scrollTop = msgs.scrollHeight;
    return div;
  }

  async function sendQuestion(text) {
    if (!text) return;
    appendMsg('user', text);
    const loadingEl = appendMsg('model', '思考中...');

    try {
      const resp = await fetch('/api/assistant/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          message: text,
          currentPage: window.location.pathname,
          history,
        }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) {
        loadingEl.textContent = `⚠️ ${data.error || '暫時無法取得回覆'}`;
        return;
      }
      loadingEl.textContent = data.reply;
      history.push({ role: 'user', text });
      history.push({ role: 'model', text: data.reply });
    } catch {
      loadingEl.textContent = '⚠️ 無法連線到小助手服務，請稍後再試。';
    }
  }

  form.addEventListener('submit', e => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    input.value = '';
    sendQuestion(text);
  });

  root.querySelectorAll('.la-chip').forEach(btn => {
    btn.addEventListener('click', () => sendQuestion(btn.textContent));
  });
})();
