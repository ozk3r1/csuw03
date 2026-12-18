const { getDb, ensureUsersTable } = require('../_lib/db');
const { verifySession, readJsonBody, sendJson } = require('../_lib/auth');

async function requireAdmin(req, sql) {
  const session = verifySession(req);
  if (!session) return { errorStatus: 401, error: '尚未登入' };

  const rows = await sql`
    SELECT id, role, status FROM users WHERE id = ${session.id} LIMIT 1
  `;
  if (rows.length === 0 || rows[0].status !== 'active' || rows[0].role !== 'admin') {
    return { errorStatus: 403, error: '需要管理員權限' };
  }
  return { admin: rows[0] };
}

module.exports = async function handler(req, res) {
  try {
    const sql = getDb();
    await ensureUsersTable(sql);

    const auth = await requireAdmin(req, sql);
    if (auth.error) {
      return sendJson(res, auth.errorStatus, { ok: false, error: auth.error });
    }

    if (req.method === 'GET') {
      const users = await sql`
        SELECT id, email, name, role, status, created_at
        FROM users
        ORDER BY id ASC
      `;
      return sendJson(res, 200, { ok: true, users });
    }

    if (req.method === 'PATCH') {
      const body = await readJsonBody(req);
      const userId = Number(body.userId);
      const status = String(body.status || '').trim();

      if (!Number.isInteger(userId) || userId <= 0) {
        return sendJson(res, 400, { ok: false, error: '無效的使用者編號' });
      }
      if (status !== 'active' && status !== 'disabled') {
        return sendJson(res, 400, { ok: false, error: '狀態只允許設定為 active（核准/啟用）或 disabled（停用）' });
      }
      if (userId === auth.admin.id && status === 'disabled') {
        return sendJson(res, 400, { ok: false, error: '不能停用您自己的管理員帳號。' });
      }

      const updated = await sql`
        UPDATE users
        SET status = ${status}
        WHERE id = ${userId}
        RETURNING id, email, name, role, status, created_at
      `;
      if (updated.length === 0) {
        return sendJson(res, 404, { ok: false, error: '找不到該位會員' });
      }
      return sendJson(res, 200, { ok: true, user: updated[0] });
    }

    return sendJson(res, 405, { ok: false, error: '不支援的請求方法' });
  } catch (err) {
    return sendJson(res, 500, { ok: false, error: err.message || '伺服器發生錯誤' });
  }
};
