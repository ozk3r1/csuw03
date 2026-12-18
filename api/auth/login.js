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
    const password = String(body.password || '');

    if (!email || !password) {
      return sendJson(res, 400, { ok: false, error: '請輸入 Email 與密碼。' });
    }

    const sql = getDb();
    await ensureUsersTable(sql);

    const rows = await sql`
      SELECT id, email, name, password_hash, role, status
      FROM users
      WHERE email = ${email}
      LIMIT 1
    `;

    if (rows.length === 0) {
      return sendJson(res, 401, { ok: false, error: '帳號或密碼錯誤。' });
    }

    const user = rows[0];
    const match = await bcrypt.compare(password, user.password_hash);
    if (!match) {
      return sendJson(res, 401, { ok: false, error: '帳號或密碼錯誤。' });
    }

    if (user.status === 'pending') {
      return sendJson(res, 403, { ok: false, error: '您的帳號尚在「待審核」中，請等待管理員核准。' });
    }
    if (user.status === 'disabled') {
      return sendJson(res, 403, { ok: false, error: '您的帳號已被管理員停用，如有疑問請聯繫管理員。' });
    }

    const token = signSession(user);
    setSessionCookie(res, token);

    return sendJson(res, 200, {
      ok: true,
      user: { id: user.id, email: user.email, name: user.name, role: user.role },
    });
  } catch (err) {
    return sendJson(res, 500, { ok: false, error: err.message || '伺服器發生錯誤' });
  }
};
