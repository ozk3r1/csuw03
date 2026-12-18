const { verifySession, readJsonBody, sendJson } = require('../_lib/auth');

const SYSTEM_PROMPT = `你是「我的實驗室工具箱 (Lab Toolbox)」的專屬 AI 實驗室小助手，請一律使用親切、清楚的繁體中文（台灣用語）回答。

你的職責：
1. 解釋這個網站裡各個實驗室小工具的用途、操作步驟、CSV 欄位要求、計算公式與品管警告燈號意義。
2. 絕對不要求使用者提供真實樣品機密數據；如果使用者貼上數據，提醒他們本工具箱所有計算都在瀏覽器本機端完成，請勿將機密數據貼到對話中。

工具箱內現有工具一覽：
- 【工具箱大廳 (/index.html)】：總覽所有工具，亦內建「🧪 溶液稀釋換算機」（依據 C1V1 = C2V2 計算母液取樣體積與稀釋劑補足量，支援單點與梯度配製）。
- 【稀釋與單位換算 (/tools/units/index.html)】：批次上傳微量分析 CSV，依樣品基質（水樣報 µg/L、土壤與食品報 mg/kg）自動正規化單位並做前處理定容稱重換算。
- 【多批次結果彙整 (/tools/merge/index.html)】：跨週跨批次農藥殘留 CSV 自動對齊與異構欄位映射，產出矩陣總表並篩檢超標項目。
- 【戴奧辛 TEQ 計算機 (/tools/teq/index.html)】：內建 WHO 2005 TEF 17 項同源物倍率（也可上傳自訂 TEF CSV）。需上傳含 Sample、Congener、Conc (pg/g)、DL (pg/g)、13C Recovery (%) 欄位的 CSV。同時算出 Upper Bound (ND=1×DL，主顯示)、Middle Bound (ND=0.5×DL)、Lower Bound (ND=0) 三種 TEQ，並檢查 13C 回收率（預設 40%～130%，超出會亮黃燈警告但照常計算）。
- 【QC 管制圖 (/tools/qc/index.html)】：追蹤 LCS 回收率時間趨勢。需上傳含 Date、QC Sample、Element、Recovery (%) 欄位的 CSV。支援「標準差模式 (Mean ±2s 警告、±3s 失控)」與「固定公差模式 (預設 85%～115%)」，並會抓出連續 7 點位於中心線同一側的趨勢偏移。

所有工具都有「載入範例資料」按鈕可以一鍵體驗，也有「匯出 CSV」按鈕（UTF-8 with BOM 格式，中文版 Excel 打開不會亂碼）。`;

function describePage(path) {
  if (!path) return '工具箱頁面';
  if (path.includes('/tools/teq')) return '戴奧辛 TEQ 計算機';
  if (path.includes('/tools/qc')) return 'QC 管制圖';
  if (path.includes('/tools/units')) return '稀釋與單位換算';
  if (path.includes('/tools/merge')) return '多批次結果彙整';
  if (path.includes('/admin')) return '管理員後台';
  return '工具箱大廳（含溶液稀釋換算機）';
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    return sendJson(res, 405, { ok: false, error: '只支援 POST 請求' });
  }

  const session = verifySession(req);
  if (!session) {
    return sendJson(res, 401, { ok: false, error: '請先登入後再使用實驗室小助手。' });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return sendJson(res, 503, {
      ok: false,
      error: '尚未設定 GEMINI_API_KEY，請管理員到 Vercel 專案的 Environment Variables 加入 Gemini API 金鑰後重新部署。',
    });
  }

  try {
    const body = await readJsonBody(req);
    const message = String(body.message || '').trim();
    const currentPage = describePage(String(body.currentPage || ''));
    const history = Array.isArray(body.history) ? body.history.slice(-6) : [];

    if (!message) {
      return sendJson(res, 400, { ok: false, error: '請輸入您想詢問的問題。' });
    }
    if (message.length > 1000) {
      return sendJson(res, 400, { ok: false, error: '問題字數請控制在 1000 字以內。' });
    }

    const contents = [];
    for (const item of history) {
      if (!item || !item.text) continue;
      contents.push({
        role: item.role === 'model' ? 'model' : 'user',
        parts: [{ text: String(item.text).slice(0, 1000) }],
      });
    }
    contents.push({
      role: 'user',
      parts: [{ text: `（使用者目前所在頁面：${currentPage}）\n${message}` }],
    });

    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`;
    const aiResp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
        contents,
        generationConfig: { temperature: 0.4, maxOutputTokens: 800 },
      }),
    });

    const aiData = await aiResp.json();
    if (!aiResp.ok) {
      const detail = aiData?.error?.message || `HTTP ${aiResp.status}`;
      return sendJson(res, 502, { ok: false, error: `AI 服務暫時無法回應（${detail}）。` });
    }

    const reply = aiData?.candidates?.[0]?.content?.parts?.[0]?.text || '抱歉，我暫時無法產生回答，請換個方式問問看。';
    return sendJson(res, 200, { ok: true, reply });
  } catch (err) {
    return sendJson(res, 500, { ok: false, error: '伺服器處理小助手請求時發生錯誤，請稍後再試。' });
  }
};
