/**
 * 戴奧辛 TEQ 計算機 — 畫面互動與匯出邏輯
 * 遵守 tools/teq/SPEC.md 規格
 */
(function () {
  'use strict';

  const Calc = window.TeqCalculator;

  const state = {
    rawSampleCsv: '',
    sourceLabel: '',
    tefMap: { ...Calc.DEFAULT_WHO2005_TEF },
    isCustomTef: false,
    minRecovery: Calc.DEFAULT_MIN_RECOVERY,
    maxRecovery: Calc.DEFAULT_MAX_RECOVERY,
    result: null,
    selectedSample: null,
  };

  // DOM 元素
  const alertContainer = document.getElementById('alert-container');
  const btnLoadExample = document.getElementById('btn-load-example');
  const btnExportSummary = document.getElementById('btn-export-summary');
  const btnExportDetail = document.getElementById('btn-export-detail');
  const minRecInput = document.getElementById('min-recovery');
  const maxRecInput = document.getElementById('max-recovery');
  const tefFileInput = document.getElementById('tef-file-input');
  const btnResetTef = document.getElementById('btn-reset-tef');
  const btnToggleTef = document.getElementById('btn-toggle-tef');
  const tefSourceBadge = document.getElementById('tef-source-badge');
  const tefPreview = document.getElementById('tef-preview');
  const uploadZone = document.getElementById('upload-zone');
  const sampleFileInput = document.getElementById('sample-file-input');
  const resultsSection = document.getElementById('results-section');
  const statsBar = document.getElementById('stats-bar');
  const summaryTbody = document.getElementById('summary-tbody');
  const detailTitle = document.getElementById('detail-title');
  const detailSubtitle = document.getElementById('detail-subtitle');
  const detailTbody = document.getElementById('detail-tbody');

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function showAlert(type, message) {
    const classMap = {
      success: 'alert-success',
      error: 'alert-error',
      warning: 'alert-warning',
      info: 'alert-info',
    };
    const iconMap = {
      success: '✅',
      error: '❌',
      warning: '⚠️',
      info: 'ℹ️',
    };
    alertContainer.innerHTML = `
      <div class="alert ${classMap[type] || 'alert-info'}">
        <span>${iconMap[type] || 'ℹ️'}</span>
        <span>${escapeHtml(message)}</span>
      </div>
    `;
  }

  function clearAlert() {
    alertContainer.innerHTML = '';
  }

  function renderTefPreview() {
    const entries = Object.entries(state.tefMap);
    const rowsHtml = entries
      .map(([name, val]) => `<tr><td>${escapeHtml(name)}</td><td>${escapeHtml(val)}</td></tr>`)
      .join('');
    tefPreview.innerHTML = `
      <table>
        <thead><tr><th>同源物 (Congener)</th><th>TEF</th></tr></thead>
        <tbody>${rowsHtml}</tbody>
      </table>
    `;
    tefSourceBadge.textContent = state.isCustomTef
      ? `自訂 TEF (${entries.length} 項)`
      : `WHO 2005 預設 (${entries.length} 項)`;
    tefSourceBadge.className = state.isCustomTef ? 'badge badge-warn' : 'badge badge-success';
    btnResetTef.style.display = state.isCustomTef ? 'inline-flex' : 'none';
  }

  function runCalculation(announceSuccess) {
    if (!state.rawSampleCsv) return;

    const minRec = Number(minRecInput.value);
    const maxRec = Number(maxRecInput.value);
    if (!Number.isFinite(minRec) || !Number.isFinite(maxRec)) {
      showAlert('error', '請輸入有效的回收率上下限數字。');
      return;
    }
    state.minRecovery = minRec;
    state.maxRecovery = maxRec;

    const calcResult = Calc.calculateTeq(state.rawSampleCsv, {
      tefMap: state.tefMap,
      minRecovery: state.minRecovery,
      maxRecovery: state.maxRecovery,
    });

    if (!calcResult.ok) {
      state.result = null;
      resultsSection.style.display = 'none';
      btnExportSummary.disabled = true;
      btnExportDetail.disabled = true;
      showAlert('error', calcResult.error);
      return;
    }

    state.result = calcResult;
    if (
      !state.selectedSample ||
      !calcResult.samples.some(s => s.sample === state.selectedSample)
    ) {
      state.selectedSample = calcResult.samples[0] ? calcResult.samples[0].sample : null;
    }

    if (calcResult.warnings.length > 0) {
      showAlert('warning', `已完成計算，但請注意：${calcResult.warnings.join('；')}`);
    } else if (announceSuccess) {
      showAlert('success', `已成功計算「${state.sourceLabel}」（共 ${calcResult.samples.length} 個樣品）。`);
    } else {
      clearAlert();
    }

    renderResults();
  }

  function renderResults() {
    const { samples, minRecovery, maxRecovery } = state.result;
    resultsSection.style.display = 'block';
    btnExportSummary.disabled = false;
    btnExportDetail.disabled = false;

    const totalSamples = samples.length;
    const alertSamples = samples.filter(s => s.recoveryAlertCount > 0).length;
    const totalNd = samples.reduce((acc, s) => acc + s.ndCount, 0);

    statsBar.innerHTML = `
      <div class="stat-pill">
        <span>🧪 樣品總數</span>
        <span class="stat-num">${totalSamples}</span>
      </div>
      <div class="stat-pill">
        <span>🔍 ND 未檢出項目</span>
        <span class="stat-num">${totalNd}</span>
      </div>
      <div class="stat-pill">
        <span>🛡️ 回收率異常樣品 (${minRecovery}%～${maxRecovery}%)</span>
        <span class="stat-num" style="color:${alertSamples > 0 ? '#b45309' : '#065f46'};">${alertSamples}</span>
      </div>
    `;

    summaryTbody.innerHTML = samples
      .map(s => {
        const isSelected = s.sample === state.selectedSample;
        const qcBadge = s.recoveryAlertCount > 0
          ? `<span class="badge-warn">⚠️ ${s.recoveryAlertCount} 項異常</span>`
          : `<span class="badge-ok">✅ 正常</span>`;
        return `
          <tr class="sample-row ${isSelected ? 'selected' : ''}" data-sample="${escapeHtml(s.sample)}">
            <td>${escapeHtml(s.sample)}</td>
            <td class="teq-primary">${Calc.formatNumber(s.totalUpper, 4)}</td>
            <td>${Calc.formatNumber(s.totalMiddle, 4)}</td>
            <td>${Calc.formatNumber(s.totalLower, 4)}</td>
            <td>${s.ndCount} / ${s.congenerCount}</td>
            <td>${qcBadge}</td>
          </tr>
        `;
      })
      .join('');

    summaryTbody.querySelectorAll('tr.sample-row').forEach(tr => {
      tr.addEventListener('click', () => {
        state.selectedSample = tr.dataset.sample;
        renderResults();
      });
    });

    renderSelectedDetail();
  }

  function renderSelectedDetail() {
    const sampleObj = state.result.samples.find(s => s.sample === state.selectedSample);
    if (!sampleObj) return;

    detailTitle.textContent = `🔍 樣品 ${sampleObj.sample} 同源物明細`;
    detailSubtitle.textContent = `Upper Bound 總計：${Calc.formatNumber(sampleObj.totalUpper, 4)} pg TEQ/g`;

    detailTbody.innerHTML = sampleObj.items
      .map(item => {
        const isAlert = item.recoveryStatus !== 'ok';
        const concHtml = item.isND
          ? `<span class="badge-nd">ND</span>`
          : escapeHtml(item.rawConc);

        let recBadge = `<span class="badge-ok">${escapeHtml(item.recovery)}%</span>`;
        if (item.recoveryStatus === 'low') {
          recBadge = `<span class="badge-warn">⚠️ ${escapeHtml(item.recovery)}% (偏低)</span>`;
        } else if (item.recoveryStatus === 'high') {
          recBadge = `<span class="badge-warn">⚠️ ${escapeHtml(item.recovery)}% (偏高)</span>`;
        }

        const pct = Math.min(100, Math.max(0, Calc.roundTo(item.contributionUpperPct, 2)));
        return `
          <tr class="${isAlert ? 'row-alert' : ''}">
            <td>${escapeHtml(item.congener)}</td>
            <td>${concHtml}</td>
            <td>${escapeHtml(item.dl)}</td>
            <td>${escapeHtml(item.tef)}</td>
            <td style="font-weight:600; color:#0369a1;">${Calc.formatNumber(item.teqUpper, 4)}</td>
            <td>${Calc.formatNumber(item.teqMiddle, 4)}</td>
            <td>${Calc.formatNumber(item.teqLower, 4)}</td>
            <td>
              <div class="contrib-bar-wrap">
                <div class="contrib-bar"><div class="contrib-bar-fill" style="width:${pct}%"></div></div>
                <span>${pct.toFixed(2)}%</span>
              </div>
            </td>
            <td>${recBadge}</td>
          </tr>
        `;
      })
      .join('');
  }

  function formatTimestamp() {
    const now = new Date();
    const pad = n => String(n).padStart(2, '0');
    return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}`;
  }

  function downloadCsv(csvContent, filename) {
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  function handleSampleFile(file) {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.csv')) {
      showAlert('error', '請上傳副檔名為 .csv 的檔案。');
      return;
    }
    const reader = new FileReader();
    reader.onload = e => {
      state.rawSampleCsv = String(e.target.result || '');
      state.sourceLabel = file.name;
      state.selectedSample = null;
      runCalculation(true);
    };
    reader.onerror = () => {
      showAlert('error', '讀取檔案失敗，請確認檔案未損毀或未被其他程式鎖定。');
    };
    reader.readAsText(file, 'UTF-8');
  }

  // 事件綁定
  btnLoadExample.addEventListener('click', async () => {
    try {
      const resp = await fetch('../../examples/teq_example.csv');
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      state.rawSampleCsv = await resp.text();
      state.sourceLabel = '內建範例資料 (teq_example.csv)';
      state.selectedSample = null;
      runCalculation(true);
    } catch (err) {
      showAlert('error', '無法載入範例資料，請確認網站是透過本機伺服器開啟而非直接雙擊 HTML。');
    }
  });

  btnExportSummary.addEventListener('click', () => {
    if (!state.result) return;
    const csv = Calc.buildSummaryCsv(
      state.result.samples,
      state.result.minRecovery,
      state.result.maxRecovery
    );
    downloadCsv(csv, `戴奧辛TEQ_總表_${formatTimestamp()}.csv`);
  });

  btnExportDetail.addEventListener('click', () => {
    if (!state.result) return;
    const csv = Calc.buildDetailCsv(
      state.result.samples,
      state.result.minRecovery,
      state.result.maxRecovery
    );
    downloadCsv(csv, `戴奧辛TEQ_明細_${formatTimestamp()}.csv`);
  });

  minRecInput.addEventListener('change', () => runCalculation(false));
  maxRecInput.addEventListener('change', () => runCalculation(false));

  btnToggleTef.addEventListener('click', () => {
    const visible = tefPreview.style.display !== 'none';
    tefPreview.style.display = visible ? 'none' : 'block';
    btnToggleTef.textContent = visible ? '👁️ 檢視目前倍率' : '🙈 收起倍率表';
  });

  tefFileInput.addEventListener('change', e => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = ev => {
      const parsed = Calc.parseTefCsv(String(ev.target.result || ''));
      if (!parsed.ok) {
        showAlert('error', parsed.error);
        return;
      }
      state.tefMap = parsed.tefMap;
      state.isCustomTef = true;
      renderTefPreview();
      if (state.rawSampleCsv) {
        runCalculation(false);
      } else {
        showAlert('success', `已載入自訂 TEF 表（共 ${parsed.count} 項），請接著上傳樣品檢測 CSV。`);
      }
    };
    reader.readAsText(file, 'UTF-8');
    tefFileInput.value = '';
  });

  btnResetTef.addEventListener('click', () => {
    state.tefMap = { ...Calc.DEFAULT_WHO2005_TEF };
    state.isCustomTef = false;
    renderTefPreview();
    if (state.rawSampleCsv) {
      runCalculation(false);
    } else {
      showAlert('info', '已還原為 WHO 2005 預設 TEF 表。');
    }
  });

  uploadZone.addEventListener('click', () => sampleFileInput.click());
  uploadZone.addEventListener('keydown', e => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      sampleFileInput.click();
    }
  });
  uploadZone.addEventListener('dragover', e => {
    e.preventDefault();
    uploadZone.classList.add('dragover');
  });
  uploadZone.addEventListener('dragleave', () => uploadZone.classList.remove('dragover'));
  uploadZone.addEventListener('drop', e => {
    e.preventDefault();
    uploadZone.classList.remove('dragover');
    handleSampleFile(e.dataTransfer.files[0]);
  });
  sampleFileInput.addEventListener('change', e => {
    handleSampleFile(e.target.files[0]);
    sampleFileInput.value = '';
  });

  // 初始化 TEF 預覽
  renderTefPreview();
})();
