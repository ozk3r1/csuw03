const { getDb, ensureUsersTable } = require('../_lib/db');
const { verifySession, clearSessionCookie, sendJson } = require('../_lib/auth');

module.exports = async function handler(req, res) {
  if (req.method !== 'GET') {
    return sendJson(res, 405, { ok: false, error: '只支援 GET 請求' });
  }

  const session = verifySession(req);
  if (!session) {
    return sendJson(res, 401, { ok: false, error: '尚未登入' });
  }

  try {
    const sql = getDb();
    await ensureUsersTable(sql);
    const rows = await sql`
      SELECT id, email, name, role, status
      FROM users
      WHERE id = ${session.id}
      LIMIT 1
    `;
    if (rows.length === 0 || rows[0].status !== 'active') {
      clearSessionCookie(res);
      return sendJson(res, 401, { ok: false, error: '帳號已失效或尚未核准' });
    }
    const u = rows[0];
    return sendJson(res, 200, {
      ok: true,
      user: { id: u.id, email: u.email, name: u.name, role: u.role },
    });
  } catch (err) {
    return sendJson(res, 500, { ok: false, error: err.message || '伺服器發生錯誤' });
  }
};
