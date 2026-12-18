const { clearSessionCookie, sendJson } = require('../_lib/auth');

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    return sendJson(res, 405, { ok: false, error: '只支援 POST 請求' });
  }
  clearSessionCookie(res);
  return sendJson(res, 200, { ok: true });
};
