/**
 * 戴奧辛 TEQ 計算機 — 純計算模組 (不依賴 DOM，支援 Browser 與 Node.js)
 * 遵守 tools/teq/SPEC.md 規格
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.TeqCalculator = factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const DEFAULT_WHO2005_TEF = Object.freeze({
    '2,3,7,8-TeCDD': 1,
    '1,2,3,7,8-PeCDD': 1,
    '1,2,3,4,7,8-HxCDD': 0.1,
    '1,2,3,6,7,8-HxCDD': 0.1,
    '1,2,3,7,8,9-HxCDD': 0.1,
    '1,2,3,4,6,7,8-HpCDD': 0.01,
    'OCDD': 0.0003,
    '2,3,7,8-TeCDF': 0.1,
    '1,2,3,7,8-PeCDF': 0.03,
    '2,3,4,7,8-PeCDF': 0.3,
    '1,2,3,4,7,8-HxCDF': 0.1,
    '1,2,3,6,7,8-HxCDF': 0.1,
    '2,3,4,6,7,8-HxCDF': 0.1,
    '1,2,3,7,8,9-HxCDF': 0.1,
    '1,2,3,4,6,7,8-HpCDF': 0.01,
    '1,2,3,4,7,8,9-HpCDF': 0.01,
    'OCDF': 0.0003,
  });

  const DEFAULT_MIN_RECOVERY = 40;
  const DEFAULT_MAX_RECOVERY = 130;

  /**
   * 解析 RFC-4180 CSV 文字，支援引號欄位（如 "2,3,7,8-TeCDD"）與 BOM。
   * @param {string} text
   * @returns {string[][]}
   */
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

  /**
   * 依欄位名稱比對表頭索引（不分大小寫、忽略多餘空白）。
   * @param {string[]} headers
   * @param {string[]} candidates
   * @returns {number}
   */
  function findColumnIndex(headers, candidates) {
    const normalized = headers.map(h => h.trim().toLowerCase().replace(/\s+/g, ' '));
    for (const candidate of candidates) {
      const idx = normalized.indexOf(candidate.toLowerCase());
      if (idx !== -1) return idx;
    }
    return -1;
  }

  /**
   * 四捨五入至指定小數位。
   * @param {number} value
   * @param {number} decimals
   * @returns {number}
   */
  function roundTo(value, decimals) {
    if (!Number.isFinite(value)) return 0;
    const factor = Math.pow(10, decimals);
    return Math.round((value + Number.EPSILON) * factor) / factor;
  }

  /**
   * 格式化數值字串，保留最多指定小數位並移除末尾多餘的 0。
   * @param {number} value
   * @param {number} decimals
   * @returns {string}
   */
  function formatNumber(value, decimals = 4) {
    if (!Number.isFinite(value)) return '-';
    return String(roundTo(value, decimals));
  }

  /**
   * 解析自訂 TEF CSV (欄位：Congener, TEF)。
   * @param {string} csvText
   * @returns {{ ok: boolean, tefMap?: Object<string, number>, count?: number, error?: string }}
   */
  function parseTefCsv(csvText) {
    const rows = parseCsvRows(csvText);
    if (rows.length < 2) {
      return { ok: false, error: 'TEF 對照表內容為空或缺少資料列，請確認檔案格式。' };
    }

    const headers = rows[0];
    const congenerIdx = findColumnIndex(headers, ['congener', '同源物']);
    const tefIdx = findColumnIndex(headers, ['tef', 'who-tef', 'who2005_tef']);
    if (congenerIdx === -1 || tefIdx === -1) {
      return { ok: false, error: 'TEF 對照表缺少必要欄位（Congener 與 TEF）。' };
    }

    const tefMap = {};
    for (let i = 1; i < rows.length; i++) {
      const row = rows[i];
      const name = (row[congenerIdx] || '').trim();
      const rawTef = (row[tefIdx] || '').trim();
      const tef = Number(rawTef);
      if (!name) {
        return { ok: false, error: `TEF 對照表第 ${i + 1} 列的同源物名稱不可為空。` };
      }
      if (rawTef === '' || !Number.isFinite(tef) || tef < 0) {
        return { ok: false, error: `TEF 對照表第 ${i + 1} 列（${name}）的 TEF 數值無效：「${rawTef}」。` };
      }
      tefMap[name] = tef;
    }

    return { ok: true, tefMap, count: Object.keys(tefMap).length };
  }

  /**
   * 計算樣品戴奧辛 TEQ 與回收率品管結果。
   * @param {string} csvText
   * @param {Object} [options]
   * @returns {{ ok: boolean, error?: string, samples?: Array, warnings?: Array<string>, minRecovery?: number, maxRecovery?: number }}
   */
  function calculateTeq(csvText, options = {}) {
    const tefMap = options.tefMap || DEFAULT_WHO2005_TEF;
    const minRecovery = Number.isFinite(options.minRecovery) ? options.minRecovery : DEFAULT_MIN_RECOVERY;
    const maxRecovery = Number.isFinite(options.maxRecovery) ? options.maxRecovery : DEFAULT_MAX_RECOVERY;

    if (minRecovery > maxRecovery) {
      return { ok: false, error: '回收率合格下限不可大於上限，請重新調整設定。' };
    }

    const rows = parseCsvRows(csvText);
    if (rows.length < 2) {
      return { ok: false, error: '上傳的 CSV 沒有資料列，請確認檔案是否包含表頭與檢測數據。' };
    }

    const headers = rows[0];
    const sampleIdx = findColumnIndex(headers, ['sample', '樣品編號', '樣品']);
    const congenerIdx = findColumnIndex(headers, ['congener', '同源物']);
    const concIdx = findColumnIndex(headers, ['conc (pg/g)', 'conc', 'concentration', '濃度']);
    const dlIdx = findColumnIndex(headers, ['dl (pg/g)', 'dl', 'detection limit', '偵測極限']);
    const recIdx = findColumnIndex(headers, ['13c recovery (%)', '13c recovery', 'recovery (%)', 'recovery', '回收率']);

    const missingCols = [];
    if (sampleIdx === -1) missingCols.push('Sample');
    if (congenerIdx === -1) missingCols.push('Congener');
    if (concIdx === -1) missingCols.push('Conc (pg/g)');
    if (dlIdx === -1) missingCols.push('DL (pg/g)');
    if (recIdx === -1) missingCols.push('13C Recovery (%)');

    if (missingCols.length > 0) {
      return {
        ok: false,
        error: `CSV 缺少必要欄位：${missingCols.join('、')}。請確認表頭名稱是否符合規範。`,
      };
    }

    const sampleOrder = [];
    const sampleBuckets = new Map();
    const rowErrors = [];

    for (let i = 1; i < rows.length; i++) {
      const row = rows[i];
      const lineNo = i + 1;
      const sample = (row[sampleIdx] || '').trim();
      const congener = (row[congenerIdx] || '').trim();
      const rawConc = (row[concIdx] || '').trim();
      const rawDl = (row[dlIdx] || '').trim();
      const rawRec = (row[recIdx] || '').trim();

      if (!sample) {
        rowErrors.push(`第 ${lineNo} 列缺少樣品編號 (Sample)`);
        continue;
      }
      if (!congener) {
        rowErrors.push(`第 ${lineNo} 列（樣品 ${sample}）缺少同源物名稱 (Congener)`);
        continue;
      }
      if (!Object.prototype.hasOwnProperty.call(tefMap, congener)) {
        rowErrors.push(`第 ${lineNo} 列（樣品 ${sample}）出現未知的同源物名稱「${congener}」，無法對應 TEF`);
        continue;
      }

      const dl = Number(rawDl);
      if (rawDl === '' || !Number.isFinite(dl) || dl < 0) {
        rowErrors.push(`第 ${lineNo} 列（${sample} / ${congener}）的偵測極限 DL 無效：「${rawDl}」`);
        continue;
      }

      const isND = rawConc.toUpperCase() === 'ND';
      let concValue = null;
      let concUpper = 0;
      let concMiddle = 0;
      let concLower = 0;

      if (isND) {
        concUpper = dl;
        concMiddle = 0.5 * dl;
        concLower = 0;
      } else {
        concValue = Number(rawConc);
        if (rawConc === '' || !Number.isFinite(concValue) || concValue < 0) {
          rowErrors.push(`第 ${lineNo} 列（${sample} / ${congener}）的濃度數值無效：「${rawConc}」（若未檢出請填 ND）`);
          continue;
        }
        concUpper = concValue;
        concMiddle = concValue;
        concLower = concValue;
      }

      const recovery = Number(rawRec);
      if (rawRec === '' || !Number.isFinite(recovery) || recovery < 0) {
        rowErrors.push(`第 ${lineNo} 列（${sample} / ${congener}）的 13C 回收率數值無效：「${rawRec}」`);
        continue;
      }

      const tef = tefMap[congener];
      const teqUpper = concUpper * tef;
      const teqMiddle = concMiddle * tef;
      const teqLower = concLower * tef;

      let recoveryStatus = 'ok';
      if (recovery < minRecovery) recoveryStatus = 'low';
      else if (recovery > maxRecovery) recoveryStatus = 'high';

      if (!sampleBuckets.has(sample)) {
        sampleBuckets.set(sample, []);
        sampleOrder.push(sample);
      }
      sampleBuckets.get(sample).push({
        lineNo,
        sample,
        congener,
        rawConc,
        isND,
        concValue,
        dl,
        recovery,
        recoveryStatus,
        tef,
        concUpper,
        concMiddle,
        concLower,
        teqUpper,
        teqMiddle,
        teqLower,
        contributionUpperPct: 0,
      });
    }

    if (rowErrors.length > 0) {
      const preview = rowErrors.slice(0, 5).join('；');
      const extra = rowErrors.length > 5 ? `（另有 ${rowErrors.length - 5} 筆錯誤）` : '';
      return {
        ok: false,
        error: `資料格式檢查未通過：${preview}${extra}`,
      };
    }

    const expectedCount = Object.keys(tefMap).length;
    const warnings = [];
    const samples = sampleOrder.map(sampleId => {
      const items = sampleBuckets.get(sampleId);
      let totalUpper = 0;
      let totalMiddle = 0;
      let totalLower = 0;
      let ndCount = 0;
      let recoveryAlertCount = 0;
      const seenCongeners = new Set();
      let hasDuplicate = false;

      for (const item of items) {
        if (seenCongeners.has(item.congener)) hasDuplicate = true;
        seenCongeners.add(item.congener);
        totalUpper += item.teqUpper;
        totalMiddle += item.teqMiddle;
        totalLower += item.teqLower;
        if (item.isND) ndCount++;
        if (item.recoveryStatus !== 'ok') recoveryAlertCount++;
      }

      for (const item of items) {
        item.contributionUpperPct = totalUpper > 0 ? (item.teqUpper / totalUpper) * 100 : 0;
      }

      const sampleNotices = [];
      if (items.length !== expectedCount) {
        sampleNotices.push(`同源物筆數為 ${items.length} 筆（標準為 ${expectedCount} 筆）`);
      }
      if (hasDuplicate) {
        sampleNotices.push('包含重複的同源物名稱');
      }
      if (sampleNotices.length > 0) {
        warnings.push(`樣品 ${sampleId}：${sampleNotices.join('、')}`);
      }

      return {
        sample: sampleId,
        congenerCount: items.length,
        ndCount,
        recoveryAlertCount,
        totalUpper,
        totalMiddle,
        totalLower,
        notices: sampleNotices,
        items,
      };
    });

    return {
      ok: true,
      samples,
      warnings,
      minRecovery,
      maxRecovery,
    };
  }

  /**
   * 安全跳脫 CSV 欄位值。
   * @param {string|number} val
   * @returns {string}
   */
  function escapeCsvCell(val) {
    const str = String(val ?? '');
    if (/[",\r\n]/.test(str)) {
      return '"' + str.replace(/"/g, '""') + '"';
    }
    return str;
  }

  /**
   * 產生樣品總表 CSV 字串（含 UTF-8 BOM）。
   * @param {Array} samples
   * @param {number} minRecovery
   * @param {number} maxRecovery
   * @returns {string}
   */
  function buildSummaryCsv(samples, minRecovery, maxRecovery) {
    const header = [
      '樣品編號 (Sample)',
      'Upper Bound TEQ (pg TEQ/g)',
      'Middle Bound TEQ (pg TEQ/g)',
      'Lower Bound TEQ (pg TEQ/g)',
      '同源物筆數',
      'ND 未檢出筆數',
      `13C 回收率品管 (${minRecovery}%~${maxRecovery}%)`,
    ];
    const lines = [header.map(escapeCsvCell).join(',')];
    for (const s of samples) {
      const qcText = s.recoveryAlertCount > 0
        ? `異常 (${s.recoveryAlertCount} 項)`
        : '正常';
      lines.push([
        s.sample,
        roundTo(s.totalUpper, 4),
        roundTo(s.totalMiddle, 4),
        roundTo(s.totalLower, 4),
        s.congenerCount,
        s.ndCount,
        qcText,
      ].map(escapeCsvCell).join(','));
    }
    return '\uFEFF' + lines.join('\r\n');
  }

  /**
   * 產生 17 項同源物完整明細 CSV 字串（含 UTF-8 BOM）。
   * @param {Array} samples
   * @param {number} minRecovery
   * @param {number} maxRecovery
   * @returns {string}
   */
  function buildDetailCsv(samples, minRecovery, maxRecovery) {
    const header = [
      '樣品編號 (Sample)',
      '同源物 (Congener)',
      '實測濃度 (pg/g)',
      '偵測極限 DL (pg/g)',
      'TEF',
      'Upper Bound TEQ (pg TEQ/g)',
      'Middle Bound TEQ (pg TEQ/g)',
      'Lower Bound TEQ (pg TEQ/g)',
      'Upper 貢獻率 (%)',
      '13C 回收率 (%)',
      `回收率品管 (${minRecovery}%~${maxRecovery}%)`,
    ];
    const lines = [header.map(escapeCsvCell).join(',')];
    for (const s of samples) {
      for (const item of s.items) {
        let qcLabel = '正常';
        if (item.recoveryStatus === 'low') qcLabel = `偏低 (<${minRecovery}%)`;
        else if (item.recoveryStatus === 'high') qcLabel = `偏高 (>${maxRecovery}%)`;

        lines.push([
          item.sample,
          item.congener,
          item.rawConc,
          item.dl,
          item.tef,
          roundTo(item.teqUpper, 4),
          roundTo(item.teqMiddle, 4),
          roundTo(item.teqLower, 4),
          roundTo(item.contributionUpperPct, 2),
          item.recovery,
          qcLabel,
        ].map(escapeCsvCell).join(','));
      }
    }
    return '\uFEFF' + lines.join('\r\n');
  }

  return {
    DEFAULT_WHO2005_TEF,
    DEFAULT_MIN_RECOVERY,
    DEFAULT_MAX_RECOVERY,
    parseCsvRows,
    parseTefCsv,
    calculateTeq,
    roundTo,
    formatNumber,
    buildSummaryCsv,
    buildDetailCsv,
  };
}));
