const bcrypt = require('bcryptjs');
const { getDb, ensureUsersTable } = require('../_lib/db');
const { signSession, setSessionCookie, readJsonBody, sendJson } = require('../_lib/auth');

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    return sendJson(res, 405, { ok: false, error: '只支援 POST 請求' });
  }

  try {
    const body = await readJsonBody(req);
    const email = String(body.email || '').trim().toLowerCase();
    const name = String(body.name || '').trim();
    const password = String(body.password || '');

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return sendJson(res, 400, { ok: false, error: '請輸入有效的 Email 格式。' });
    }
    if (!name) {
      return sendJson(res, 400, { ok: false, error: '請輸入您的姓名。' });
    }
    if (password.length < 6) {
      return sendJson(res, 400, { ok: false, error: '密碼長度至少需要 6 個字元。' });
    }

    const sql = getDb();
    await ensureUsersTable(sql);

    const existing = await sql`SELECT id FROM users WHERE email = ${email} LIMIT 1`;
    if (existing.length > 0) {
      return sendJson(res, 409, { ok: false, error: '此 Email 已經註冊過了，請直接登入。' });
    }

    const countRows = await sql`SELECT COUNT(*)::int AS total FROM users`;
    const isFirstUser = countRows[0].total === 0;
    const role = isFirstUser ? 'admin' : 'user';
    const status = isFirstUser ? 'active' : 'pending';
    const passwordHash = await bcrypt.hash(password, 10);

    const inserted = await sql`
      INSERT INTO users (email, name, password_hash, role, status)
      VALUES (${email}, ${name}, ${passwordHash}, ${role}, ${status})
      RETURNING id, email, name, role, status
    `;
    const user = inserted[0];

    if (isFirstUser) {
      const token = signSession(user);
      setSessionCookie(res, token);
      return sendJson(res, 201, {
        ok: true,
        isFirstAdmin: true,
        user,
        message: '註冊成功！您是第一位註冊者，已自動成為管理員並登入。',
      });
    }

    return sendJson(res, 201, {
      ok: true,
      isFirstAdmin: false,
      pending: true,
      message: '註冊成功！您的帳號目前為「待審核」，請等待管理員核准後再登入。',
    });
  } catch (err) {
    return sendJson(res, 500, { ok: false, error: err.message || '伺服器發生錯誤' });
  }
};
