/**
 * QC 管制圖 — 純計算模組 (不依賴 DOM，支援 Browser 與 Node.js)
 * 遵守 tools/qc/SPEC.md 規格
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.QcCalculator = factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function parseCsvRows(text) {
    if (typeof text !== 'string') return [];
    const cleaned = text.replace(/^\uFEFF/, '');
    const rows = [];
    let row = [];
    let field = '';
    let inQuotes = false;

    for (let i = 0; i < cleaned.length; i++) {
      const ch = cleaned[i];
      if (inQuotes) {
        if (ch === '"') {
          if (cleaned[i + 1] === '"') {
            field += '"';
            i++;
          } else {
            inQuotes = false;
          }
        } else {
          field += ch;
        }
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(field.trim());
        field = '';
      } else if (ch === '\r') {
        if (cleaned[i + 1] === '\n') i++;
        row.push(field.trim());
        if (row.some(cell => cell !== '')) rows.push(row);
        row = [];
        field = '';
      } else if (ch === '\n') {
        row.push(field.trim());
        if (row.some(cell => cell !== '')) rows.push(row);
        row = [];
        field = '';
      } else {
        field += ch;
      }
    }
    row.push(field.trim());
    if (row.some(cell => cell !== '')) rows.push(row);
    return rows;
  }

  function findColumnIndex(headers, candidates) {
    const normalized = headers.map(h => h.trim().toLowerCase().replace(/\s+/g, ' '));
    for (const candidate of candidates) {
      const idx = normalized.indexOf(candidate.toLowerCase());
      if (idx !== -1) return idx;
    }
    return -1;
  }

  function roundTo(value, decimals = 2) {
    if (!Number.isFinite(value)) return 0;
    const factor = Math.pow(10, decimals);
    return Math.round((value + Number.EPSILON) * factor) / factor;
  }

  /**
   * 解析 QC CSV 並依 (QC Sample, Element) 分組。
   * @param {string} csvText
   */
  function parseQcData(csvText) {
    const rows = parseCsvRows(csvText);
    if (rows.length < 2) {
      return { ok: false, error: '上傳的 CSV 沒有資料列，請確認檔案是否包含表頭與數據。' };
    }

    const headers = rows[0];
    const dateIdx = findColumnIndex(headers, ['date', '日期', '檢測日期']);
    const sampleIdx = findColumnIndex(headers, ['qc sample', 'sample', '品管樣品']);
    const elemIdx = findColumnIndex(headers, ['element', '項目', '元素', 'analyte']);
    const recIdx = findColumnIndex(headers, ['recovery (%)', 'recovery', '回收率 (%)', '回收率']);

    const missing = [];
    if (dateIdx === -1) missing.push('Date');
    if (sampleIdx === -1) missing.push('QC Sample');
    if (elemIdx === -1) missing.push('Element');
    if (recIdx === -1) missing.push('Recovery (%)');

    if (missing.length > 0) {
      return {
        ok: false,
        error: `CSV 缺少必要欄位：${missing.join('、')}。請確認表頭名稱是否符合規範。`,
      };
    }

    const errors = [];
    const groupOrder = [];
    const groupMap = new Map();

    for (let i = 1; i < rows.length; i++) {
      const row = rows[i];
      const lineNo = i + 1;
      const date = (row[dateIdx] || '').trim();
      const qcSample = (row[sampleIdx] || '').trim();
      const element = (row[elemIdx] || '').trim();
      const rawRec = (row[recIdx] || '').trim();

      if (!date) {
        errors.push(`第 ${lineNo} 列缺少日期 (Date)`);
        continue;
      }
      if (!qcSample) {
        errors.push(`第 ${lineNo} 列缺少品管樣品名稱 (QC Sample)`);
        continue;
      }
      if (!element) {
        errors.push(`第 ${lineNo} 列缺少檢測項目 (Element)`);
        continue;
      }
      const recovery = Number(rawRec);
      if (rawRec === '' || !Number.isFinite(recovery) || recovery < 0) {
        errors.push(`第 ${lineNo} 列（${date}）的回收率數值無效：「${rawRec}」`);
        continue;
      }

      const key = `${qcSample} | ${element}`;
      if (!groupMap.has(key)) {
        groupMap.set(key, { key, qcSample, element, points: [] });
        groupOrder.push(key);
      }
      groupMap.get(key).points.push({ lineNo, date, qcSample, element, recovery });
    }

    if (errors.length > 0) {
      const preview = errors.slice(0, 5).join('；');
      const extra = errors.length > 5 ? `（另有 ${errors.length - 5} 筆錯誤）` : '';
      return { ok: false, error: `資料格式檢查未通過：${preview}${extra}` };
    }

    const groups = groupOrder.map(k => groupMap.get(k));
    return { ok: true, groups };
  }

  /**
   * 對單一組別進行統計計算、界線計算與異常判定。
   * @param {Array} rawPoints
   * @param {Object} [options]
   */
  function analyzeQcSeries(rawPoints, options = {}) {
    if (!Array.isArray(rawPoints) || rawPoints.length < 2) {
      return { ok: false, error: '至少需要 2 筆有效數據才能計算標準差與繪製管制圖。' };
    }

    const mode = options.mode === 'fixed' ? 'fixed' : 'sd';
    const fixedCenter = Number.isFinite(options.fixedCenter) ? options.fixedCenter : 100;
    const fixedMin = Number.isFinite(options.fixedMin) ? options.fixedMin : 85;
    const fixedMax = Number.isFinite(options.fixedMax) ? options.fixedMax : 115;

    if (mode === 'fixed' && fixedMin >= fixedMax) {
      return { ok: false, error: '固定公差模式的下限必須小於上限，請重新調整。' };
    }

    const sorted = [...rawPoints].sort((a, b) => a.date.localeCompare(b.date));
    const n = sorted.length;
    const sum = sorted.reduce((acc, p) => acc + p.recovery, 0);
    const mean = sum / n;
    const variance = sorted.reduce((acc, p) => acc + Math.pow(p.recovery - mean, 2), 0) / (n - 1);
    const sd = Math.sqrt(variance);

    const cl = mode === 'sd' ? mean : fixedCenter;
    const ucl = mode === 'sd' ? mean + 3 * sd : fixedMax;
    const lcl = mode === 'sd' ? mean - 3 * sd : fixedMin;
    const uwl = mode === 'sd' ? mean + 2 * sd : null;
    const lwl = mode === 'sd' ? mean - 2 * sd : null;

    let side = 0; // 1: above cl, -1: below cl, 0: equal
    let streak = 0;
    let outCount = 0;
    let warnCount = 0;

    const points = sorted.map((p, idx) => {
      const val = p.recovery;
      if (val > cl) {
        streak = side === 1 ? streak + 1 : 1;
        side = 1;
      } else if (val < cl) {
        streak = side === -1 ? streak + 1 : 1;
        side = -1;
      } else {
        side = 0;
        streak = 0;
      }

      const reasons = [];
      let status = 'ok';

      if (val > ucl) {
        status = 'out';
        reasons.push(mode === 'sd' ? '超出 +3s 管制上限' : '超出固定上限');
      } else if (val < lcl) {
        status = 'out';
        reasons.push(mode === 'sd' ? '低於 -3s 管制下限' : '低於固定下限');
      } else if (mode === 'sd' && val > uwl) {
        status = 'warn';
        reasons.push('落於 +2s～+3s 警告區間');
      } else if (mode === 'sd' && val < lwl) {
        status = 'warn';
        reasons.push('落於 -2s～-3s 警告區間');
      }

      if (streak >= 7) {
        if (status === 'ok') status = 'warn';
        reasons.push(`連續 ${streak} 點位於中心線同一側`);
      }

      if (status === 'out') outCount++;
      else if (status === 'warn') warnCount++;

      return {
        index: idx + 1,
        ...p,
        status,
        reason: reasons.length > 0 ? reasons.join('；') : '正常',
      };
    });

    return {
      ok: true,
      mode,
      count: n,
      mean,
      sd,
      cl,
      ucl,
      lcl,
      uwl,
      lwl,
      outCount,
      warnCount,
      points,
    };
  }

  function escapeCsvCell(val) {
    const str = String(val ?? '');
    if (/[",\r\n]/.test(str)) {
      return '"' + str.replace(/"/g, '""') + '"';
    }
    return str;
  }

  function buildQcCsv(analyzed) {
    const statusMap = {
      ok: '正常',
      warn: '警告',
      out: '失控',
    };
    const header = [
      '日期 (Date)',
      '品管樣品 (QC Sample)',
      '檢測項目 (Element)',
      '回收率 (%)',
      '中心線 CL (%)',
      '管制下限 LCL (%)',
      '管制上限 UCL (%)',
      '判定狀態',
      '說明',
    ];
    const lines = [header.map(escapeCsvCell).join(',')];
    for (const p of analyzed.points) {
      lines.push([
        p.date,
        p.qcSample,
        p.element,
        p.recovery,
        roundTo(analyzed.cl, 2),
        roundTo(analyzed.lcl, 2),
        roundTo(analyzed.ucl, 2),
        statusMap[p.status] || '正常',
        p.reason,
      ].map(escapeCsvCell).join(','));
    }
    return '\uFEFF' + lines.join('\r\n');
  }

  return {
    parseCsvRows,
    parseQcData,
    analyzeQcSeries,
    roundTo,
    buildQcCsv,
  };
}));
