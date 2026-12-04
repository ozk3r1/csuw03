/**
 * QC 管制圖 — 畫面互動與 SVG 繪圖邏輯
 * 遵守 tools/qc/SPEC.md 規格
 */
(function () {
  'use strict';

  const Calc = window.QcCalculator;

  const state = {
    groups: [],
    selectedKey: '',
    sourceLabel: '',
    analyzed: null,
  };

  const alertContainer = document.getElementById('alert-container');
  const btnLoadExample = document.getElementById('btn-load-example');
  const btnExportCsv = document.getElementById('btn-export-csv');
  const groupSelect = document.getElementById('group-select');
  const modeSelect = document.getElementById('mode-select');
  const fixedInputs = document.getElementById('fixed-inputs');
  const fixedMinInput = document.getElementById('fixed-min');
  const fixedMaxInput = document.getElementById('fixed-max');
  const uploadZone = document.getElementById('upload-zone');
  const qcFileInput = document.getElementById('qc-file-input');
  const resultsSection = document.getElementById('results-section');
  const statsBar = document.getElementById('stats-bar');
  const chartTitle = document.getElementById('chart-title');
  const chartLimitsText = document.getElementById('chart-limits-text');
  const svgContainer = document.getElementById('svg-container');
  const chartTooltip = document.getElementById('chart-tooltip');
  const filterAlerts = document.getElementById('filter-alerts');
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
    const iconMap = { success: '✅', error: '❌', warning: '⚠️', info: 'ℹ️' };
    alertContainer.innerHTML = `
      <div class="alert ${classMap[type] || 'alert-info'}">
        <span>${iconMap[type] || 'ℹ️'}</span>
        <span>${escapeHtml(message)}</span>
      </div>
    `;
  }

  function runAnalysis(announce) {
    const group = state.groups.find(g => g.key === state.selectedKey);
    if (!group) return;

    const mode = modeSelect.value;
    const fixedMin = Number(fixedMinInput.value);
    const fixedMax = Number(fixedMaxInput.value);

    const res = Calc.analyzeQcSeries(group.points, {
      mode,
      fixedCenter: 100,
      fixedMin,
      fixedMax,
    });

    if (!res.ok) {
      state.analyzed = null;
      resultsSection.style.display = 'none';
      btnExportCsv.disabled = true;
      showAlert('error', res.error);
      return;
    }

    state.analyzed = res;
    resultsSection.style.display = 'block';
    btnExportCsv.disabled = false;

    if (announce) {
      showAlert('success', `已載入「${state.sourceLabel}」（${group.key}，共 ${res.count} 筆數據）。`);
    }

    renderStats();
    renderSvgChart();
    renderTable();
  }

  function renderStats() {
    const a = state.analyzed;
    statsBar.innerHTML = `
      <div class="stat-pill"><span>📅 數據筆數</span><span class="stat-num">${a.count}</span></div>
      <div class="stat-pill"><span>📊 平均值 (Mean)</span><span class="stat-num">${Calc.roundTo(a.mean, 2)}%</span></div>
      <div class="stat-pill"><span>📐 標準差 (s)</span><span class="stat-num">${Calc.roundTo(a.sd, 2)}%</span></div>
      <div class="stat-pill"><span>🟡 警告點</span><span class="stat-num" style="color:#b45309;">${a.warnCount}</span></div>
      <div class="stat-pill"><span>🔴 失控點</span><span class="stat-num" style="color:#b91c1c;">${a.outCount}</span></div>
    `;
  }

  function renderSvgChart() {
    const a = state.analyzed;
    const group = state.groups.find(g => g.key === state.selectedKey);
    chartTitle.textContent = `📈 ${group.qcSample} — ${group.element} 回收率管制圖`;
    chartLimitsText.textContent = a.mode === 'sd'
      ? `CL: ${Calc.roundTo(a.cl, 2)}% | ±2s: ${Calc.roundTo(a.lwl, 2)}～${Calc.roundTo(a.uwl, 2)}% | ±3s: ${Calc.roundTo(a.lcl, 2)}～${Calc.roundTo(a.ucl, 2)}%`
      : `中心線: ${Calc.roundTo(a.cl, 2)}% | 公差範圍: ${Calc.roundTo(a.lcl, 2)}～${Calc.roundTo(a.ucl, 2)}%`;

    const width = Math.max(760, a.points.length * 22);
    const height = 340;
    const pad = { top: 24, right: 68, bottom: 48, left: 54 };
    const plotW = width - pad.left - pad.right;
    const plotH = height - pad.top - pad.bottom;

    const vals = a.points.map(p => p.recovery).concat([a.ucl, a.lcl, a.cl]);
    const rawMin = Math.min(...vals);
    const rawMax = Math.max(...vals);
    const margin = Math.max(2, (rawMax - rawMin) * 0.12);
    const yMin = rawMin - margin;
    const yMax = rawMax + margin;

    const xOf = idx => (a.points.length === 1 ? pad.left + plotW / 2 : pad.left + (idx / (a.points.length - 1)) * plotW);
    const yOf = val => pad.top + ((yMax - val) / (yMax - yMin)) * plotH;

    const hLine = (val, color, dash, label) => {
      if (val === null || !Number.isFinite(val)) return '';
      const y = yOf(val);
      return `
        <line x1="${pad.left}" y1="${y}" x2="${pad.left + plotW}" y2="${y}" stroke="${color}" stroke-width="1.5" ${dash ? `stroke-dasharray="${dash}"` : ''}/>
        <text x="${pad.left + plotW + 6}" y="${y + 4}" font-size="11" fill="${color}" font-weight="600">${label} ${Calc.roundTo(val, 2)}</text>
      `;
    };

    const yTicks = 5;
    let yAxisHtml = '';
    for (let i = 0; i <= yTicks; i++) {
      const v = yMin + (i / yTicks) * (yMax - yMin);
      const y = yOf(v);
      yAxisHtml += `
        <line x1="${pad.left}" y1="${y}" x2="${pad.left + plotW}" y2="${y}" stroke="#f1f5f9" stroke-width="1"/>
        <text x="${pad.left - 8}" y="${y + 4}" text-anchor="end" font-size="11" fill="#64748b">${Calc.roundTo(v, 1)}%</text>
      `;
    }

    const polyPoints = a.points.map((p, i) => `${xOf(i)},${yOf(p.recovery)}`).join(' ');
    const xStep = Math.max(1, Math.ceil(a.points.length / 10));
    const xLabels = a.points
      .map((p, i) => {
        if (i % xStep !== 0 && i !== a.points.length - 1) return '';
        return `<text x="${xOf(i)}" y="${pad.top + plotH + 20}" text-anchor="middle" font-size="11" fill="#64748b">${escapeHtml(p.date.slice(5))}</text>`;
      })
      .join('');

    const dotsHtml = a.points
      .map((p, i) => {
        const cx = xOf(i);
        const cy = yOf(p.recovery);
        const fill = p.status === 'out' ? '#dc2626' : p.status === 'warn' ? '#eab308' : '#0284c7';
        const r = p.status === 'ok' ? 4 : 6;
        return `<circle class="qc-point" cx="${cx}" cy="${cy}" r="${r}" fill="${fill}" stroke="#ffffff" stroke-width="1.5" data-idx="${i}" style="cursor:pointer;"/>`;
      })
      .join('');

    svgContainer.innerHTML = `
      <svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" style="display:block; max-width:100%; height:auto;">
        ${yAxisHtml}
        <line x1="${pad.left}" y1="${pad.top}" x2="${pad.left}" y2="${pad.top + plotH}" stroke="#cbd5e1" stroke-width="1"/>
        <line x1="${pad.left}" y1="${pad.top + plotH}" x2="${pad.left + plotW}" y2="${pad.top + plotH}" stroke="#cbd5e1" stroke-width="1"/>
        ${hLine(a.ucl, '#dc2626', '', 'UCL')}
        ${hLine(a.uwl, '#eab308', '5,4', '+2s')}
        ${hLine(a.cl, '#0f766e', '3,3', 'CL')}
        ${hLine(a.lwl, '#eab308', '5,4', '-2s')}
        ${hLine(a.lcl, '#dc2626', '', 'LCL')}
        <polyline fill="none" stroke="#38bdf8" stroke-width="2" points="${polyPoints}"/>
        ${xLabels}
        ${dotsHtml}
      </svg>
    `;

    svgContainer.querySelectorAll('.qc-point').forEach(circle => {
      circle.addEventListener('mouseenter', e => {
        const p = a.points[Number(circle.dataset.idx)];
        const statusText = p.status === 'out' ? '🔴 失控' : p.status === 'warn' ? '🟡 警告' : '✅ 正常';
        chartTooltip.innerHTML = `
          <div><strong>${escapeHtml(p.date)}</strong></div>
          <div>回收率：<strong>${escapeHtml(p.recovery)}%</strong></div>
          <div>狀態：${statusText}</div>
          <div style="color:#cbd5e1;">${escapeHtml(p.reason)}</div>
        `;
        chartTooltip.style.display = 'block';
        const rect = svgContainer.getBoundingClientRect();
        const cRect = circle.getBoundingClientRect();
        chartTooltip.style.left = `${Math.max(8, cRect.left - rect.left + 12)}px`;
        chartTooltip.style.top = `${Math.max(8, cRect.top - rect.top - 12)}px`;
      });
      circle.addEventListener('mouseleave', () => {
        chartTooltip.style.display = 'none';
      });
    });
  }

  function renderTable() {
    const onlyAlerts = filterAlerts.checked;
    const rows = onlyAlerts
      ? state.analyzed.points.filter(p => p.status !== 'ok')
      : state.analyzed.points;

    if (rows.length === 0) {
      detailTbody.innerHTML = `<tr><td colspan="7" style="text-align:center; color:#64748b; padding:1.2rem;">目前沒有警告或失控點位 🎉</td></tr>`;
      return;
    }

    detailTbody.innerHTML = rows
      .map(p => {
        const rowClass = p.status === 'out' ? 'row-out' : p.status === 'warn' ? 'row-warn' : '';
        const badge = p.status === 'out'
          ? '<span class="badge-out">🔴 失控</span>'
          : p.status === 'warn'
            ? '<span class="badge-warn">🟡 警告</span>'
            : '<span class="badge-ok">✅ 正常</span>';
        return `
          <tr class="${rowClass}">
            <td>${p.index}</td>
            <td>${escapeHtml(p.date)}</td>
            <td>${escapeHtml(p.qcSample)}</td>
            <td>${escapeHtml(p.element)}</td>
            <td><strong>${escapeHtml(p.recovery)}%</strong></td>
            <td>${badge}</td>
            <td>${escapeHtml(p.reason)}</td>
          </tr>
        `;
      })
      .join('');
  }

  function loadCsvText(csvText, label) {
    const parsed = Calc.parseQcData(csvText);
    if (!parsed.ok) {
      state.groups = [];
      state.analyzed = null;
      resultsSection.style.display = 'none';
      btnExportCsv.disabled = true;
      groupSelect.innerHTML = '<option value="">無可用組別</option>';
      groupSelect.disabled = true;
      showAlert('error', parsed.error);
      return;
    }

    state.groups = parsed.groups;
    state.sourceLabel = label;
    state.selectedKey = parsed.groups[0].key;

    groupSelect.innerHTML = parsed.groups
      .map(g => `<option value="${escapeHtml(g.key)}">${escapeHtml(g.key)} (${g.points.length} 筆)</option>`)
      .join('');
    groupSelect.disabled = parsed.groups.length <= 1;
    groupSelect.value = state.selectedKey;

    runAnalysis(true);
  }

  function handleFile(file) {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.csv')) {
      showAlert('error', '請上傳副檔名為 .csv 的檔案。');
      return;
    }
    const reader = new FileReader();
    reader.onload = e => loadCsvText(String(e.target.result || ''), file.name);
    reader.onerror = () => showAlert('error', '讀取檔案失敗，請確認檔案未損毀。');
    reader.readAsText(file, 'UTF-8');
  }

  btnLoadExample.addEventListener('click', async () => {
    try {
      const resp = await fetch('../../examples/qc_example.csv');
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const text = await resp.text();
      loadCsvText(text, '內建範例資料 (qc_example.csv)');
    } catch (err) {
      showAlert('error', '無法載入範例資料，請確認網站是透過本機伺服器開啟。');
    }
  });

  btnExportCsv.addEventListener('click', () => {
    if (!state.analyzed) return;
    const now = new Date();
    const pad = n => String(n).padStart(2, '0');
    const ts = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}`;
    const csv = Calc.buildQcCsv(state.analyzed);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `QC管制圖_結果_${ts}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  });

  groupSelect.addEventListener('change', () => {
    state.selectedKey = groupSelect.value;
    runAnalysis(false);
  });

  modeSelect.addEventListener('change', () => {
    fixedInputs.style.display = modeSelect.value === 'fixed' ? 'flex' : 'none';
    runAnalysis(false);
  });

  fixedMinInput.addEventListener('change', () => runAnalysis(false));
  fixedMaxInput.addEventListener('change', () => runAnalysis(false));
  filterAlerts.addEventListener('change', () => {
    if (state.analyzed) renderTable();
  });

  uploadZone.addEventListener('click', () => qcFileInput.click());
  uploadZone.addEventListener('keydown', e => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      qcFileInput.click();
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
    handleFile(e.dataTransfer.files[0]);
  });
  qcFileInput.addEventListener('change', e => {
    handleFile(e.target.files[0]);
    qcFileInput.value = '';
  });
})();
