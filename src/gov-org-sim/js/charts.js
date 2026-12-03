(function () {
  'use strict';

  const GovSim = (window.GovSim = window.GovSim || {});
  const Data = GovSim.Data;
  const Models = GovSim.Models;
  const Sim = GovSim.Sim;

  function esc(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function buildDonutSvg(slices, centerTopText, centerBottomText, size) {
    const dim = size || 210;
    const cx = dim / 2;
    const cy = dim / 2;
    const r = dim * 0.36;
    const strokeW = dim * 0.17;
    const circum = 2 * Math.PI * r;

    let total = 0;
    slices.forEach((s) => {
      total += Math.max(0, s.value);
    });
    if (total <= 0) total = 1;

    let offsetAcc = 0;
    const circlesHtml = slices
      .map((s) => {
        const val = Math.max(0, s.value);
        if (val <= 0) return '';
        const ratio = val / total;
        const dash = ratio * circum;
        const gap = circum - dash;
        const dashOffset = -offsetAcc;
        offsetAcc += dash;
        return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${s.color}" stroke-width="${strokeW}" stroke-dasharray="${dash.toFixed(2)} ${gap.toFixed(2)}" stroke-dashoffset="${dashOffset.toFixed(2)}" transform="rotate(-90 ${cx} ${cy})" />`;
      })
      .join('');

    return `
      <svg viewBox="0 0 ${dim} ${dim}" width="${dim}" height="${dim}" style="flex-shrink:0;">
        <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#e2e8f0" stroke-width="${strokeW}" />
        ${circlesHtml}
        <text x="${cx}" y="${cy - 5}" text-anchor="middle" font-size="10.5" fill="#64748b" font-weight="600">${esc(centerTopText)}</text>
        <text x="${cx}" y="${cy + 13}" text-anchor="middle" font-size="12.5" fill="#0f172a" font-weight="700">${esc(centerBottomText)}</text>
      </svg>
    `;
  }

  // 1. リアル公会計 性質別・目的別歳出予算ドーナツ円グラフ ＋ 予算配分スライダー（Point 4 & Point 7）
  function renderBudgetBreakdownHtml(state, org) {
    const fin = Sim.computeMonthlyFinance(state, org);
    const bp = org.budgetPolicy || { publicWorksPct: 21, welfareMedPct: 29, industryDxPct: 19 };
    const canEdit = !org.aiControlled;

    const slices = [
      { label: '社会保障・医療・子育て扶助費', value: fin.socialWelfareTotal * 12, color: '#db2777' },
      { label: '公共事業・道路河川・防災整備費', value: fin.publicWorksTotal * 12, color: '#ea580c' },
      { label: '産業振興・環境衛生・DX事業費', value: fin.industryDxTotal * 12, color: '#0284c7' },
      { label: '人件費（職員給与・共済・福利費）', value: (fin.salaryTotal + fin.welfareTotal) * 12, color: '#2563eb' },
      { label: '公債費・庁舎及び部局維持管理費', value: fin.overheadTotal * 12, color: '#ca8a04' }
    ];
    if (fin.balance > 0) {
      slices.push({ label: '財政調整基金積立（黒字余剰）', value: fin.balance * 12, color: '#059669' });
    }

    const annualRev = fin.monthlyRevenue * 12;
    const annualExp = fin.totalExpense * 12;
    const baseTotal = fin.balance > 0 ? annualRev : annualExp;
    const donut = buildDonutSvg(slices, '年間歳出規模', Data.formatMoney(annualExp), 205);

    const legendRows = slices
      .map((s) => {
        const pct = baseTotal > 0 ? ((s.value / baseTotal) * 100).toFixed(1) : '0.0';
        return `
          <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; padding:4px 0; border-bottom:1px dashed #e2e8f0; font-size:11.5px;">
            <div style="display:flex; align-items:center; gap:6px;">
              <span style="display:inline-block; width:10px; height:10px; border-radius:2px; background:${s.color};"></span>
              <span>${esc(s.label)}</span>
            </div>
            <div style="font-variant-numeric:tabular-nums; font-weight:700;">
              ${esc(Data.formatMoney(s.value))}/年 <span style="color:#64748b;">(${pct}%)</span>
            </div>
          </div>
        `;
      })
      .join('');

    const pRatio = fin.personnelRatioPct;
    const pRatioNote =
      pRatio > 25
        ? `<span class="surface-bad" style="font-weight:700;">⚠️ 人件費率 ${pRatio}%（過大・財政硬直化注意！）</span>`
        : `<span class="surface-good" style="font-weight:700;">人件費率 ${pRatio}%（適正水準 15〜22%）</span>`;

    return `
      <div style="display:flex; align-items:center; gap:16px; flex-wrap:wrap; margin-bottom:12px;">
        ${donut}
        <div style="flex:1; min-width:250px;">
          <div style="font-size:12px; margin-bottom:5px; display:flex; justify-content:space-between; flex-wrap:wrap; gap:6px;">
            <span>年間歳入見込：<strong>${esc(Data.formatMoney(annualRev))}</strong></span>
            <span data-tip="${esc(Data.HELP_TOOLTIPS.personnel_ratio)}">${pRatioNote}</span>
          </div>
          ${legendRows}
        </div>
      </div>

      <div style="background:#f8fafc; border:1px solid #cbd5e1; border-radius:6px; padding:9px 11px;">
        <strong style="font-size:12px; display:block; margin-bottom:6px;">🎛️ 政策事業予算の重点配分調整（配分を増やすと該当分野の行政出力が向上します）</strong>
        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(185px, 1fr)); gap:10px; font-size:11.5px;">
          <div>
            <div style="display:flex; justify-content:space-between;"><span>🏗️ 公共事業・防災費</span><strong>${bp.publicWorksPct}%</strong></div>
            <div style="display:flex; gap:4px; margin-top:4px;">
              <button class="btn btn-sm" data-action="adj-budget-pct" data-key="publicWorksPct" data-delta="-2" ${!canEdit ? 'disabled' : ''}>-2%</button>
              <button class="btn btn-sm" data-action="adj-budget-pct" data-key="publicWorksPct" data-delta="2" ${!canEdit ? 'disabled' : ''}>+2%</button>
            </div>
          </div>
          <div>
            <div style="display:flex; justify-content:space-between;"><span>🏥 社会保障・医療費</span><strong>${bp.welfareMedPct}%</strong></div>
            <div style="display:flex; gap:4px; margin-top:4px;">
              <button class="btn btn-sm" data-action="adj-budget-pct" data-key="welfareMedPct" data-delta="-2" ${!canEdit ? 'disabled' : ''}>-2%</button>
              <button class="btn btn-sm" data-action="adj-budget-pct" data-key="welfareMedPct" data-delta="2" ${!canEdit ? 'disabled' : ''}>+2%</button>
            </div>
          </div>
          <div>
            <div style="display:flex; justify-content:space-between;"><span>💻 産業・環境・DX費</span><strong>${bp.industryDxPct}%</strong></div>
            <div style="display:flex; gap:4px; margin-top:4px;">
              <button class="btn btn-sm" data-action="adj-budget-pct" data-key="industryDxPct" data-delta="-2" ${!canEdit ? 'disabled' : ''}>-2%</button>
              <button class="btn btn-sm" data-action="adj-budget-pct" data-key="industryDxPct" data-delta="2" ${!canEdit ? 'disabled' : ''}>+2%</button>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  // 2. 直轄部局別の人員規模・年間人件費横棒グラフ
  function renderDepartmentBarsHtml(org) {
    const topDepts = Models.getChildrenUnits(org, org.rootUnitId);
    if (topDepts.length === 0) return '<div style="color:#64748b; font-size:12px;">直轄の部局がありません。</div>';

    const totalStaff = Math.max(1, org.staff.length);
    let maxHead = 1;
    const items = topDepts.map((u) => {
      const agg = Models.getUnitAggregate(org, u.id);
      if (agg.headcount > maxHead) maxHead = agg.headcount;
      return { unit: u, agg };
    });
    items.sort((a, b) => b.agg.headcount - a.agg.headcount);

    return items
      .map(({ unit, agg }) => {
        const meta = Data.getUnitTypeMeta(unit.unitType);
        const widthPct = Math.round((agg.headcount / maxHead) * 100);
        const sharePct = ((agg.headcount / totalStaff) * 100).toFixed(1);
        const annualSal = (agg.totalSalaryCost || 0) * 12;
        return `
          <div style="margin-bottom:8px;">
            <div style="display:flex; justify-content:space-between; font-size:11.5px; margin-bottom:2px;">
              <div>
                <span class="lvl-tag" style="background:${meta.color}; color:#fff;">${esc(unit.unitType)}</span>
                <strong>${esc(unit.name)}</strong>
              </div>
              <span style="font-variant-numeric:tabular-nums;">
                <strong>${agg.headcount.toLocaleString()}名</strong> / 定員${agg.quota.toLocaleString()}名 (${sharePct}%) ｜ 年間人件費 ${esc(Data.formatMoney(annualSal))}
              </span>
            </div>
            <div class="progress-track">
              <div class="progress-fill" style="width:${widthPct}%; background:${meta.color};"></div>
            </div>
          </div>
        `;
      })
      .join('');
  }

  // 3. 職位1〜10級ピラミッド ＆ 専門職種構成 ＆ 採用区分構成グラフ
  function renderWorkforceStructureHtml(org) {
    const gradeCounts = {};
    for (let g = 1; g <= 10; g++) gradeCounts[g] = 0;
    const jobCounts = {};
    Data.JOB_TYPES.forEach((j) => {
      jobCounts[j.id] = 0;
    });
    const examCounts = {};
    Data.EXAM_CATEGORIES.forEach((e) => {
      examCounts[e.id] = 0;
    });

    const posMap = {};
    org.positions.forEach((p) => {
      posMap[p.id] = p;
    });

    org.staff.forEach((s) => {
      const p = posMap[s.positionId];
      const g = p ? p.grade : 2;
      gradeCounts[g] = (gradeCounts[g] || 0) + 1;
      jobCounts[s.jobType] = (jobCounts[s.jobType] || 0) + 1;
      examCounts[s.examCategory || 'upper'] = (examCounts[s.examCategory || 'upper'] || 0) + 1;
    });

    let maxGradeCount = 1;
    for (let g = 1; g <= 10; g++) {
      if (gradeCounts[g] > maxGradeCount) maxGradeCount = gradeCounts[g];
    }

    const gradeBars = [];
    for (let g = 10; g >= 1; g--) {
      const cnt = gradeCounts[g] || 0;
      const wPct = Math.round((cnt / maxGradeCount) * 100);
      const repNames = org.positions
        .filter((p) => p.grade === g)
        .map((p) => p.name)
        .slice(0, 2)
        .join('・');
      gradeBars.push(`
        <div style="display:grid; grid-template-columns:160px 1fr 56px; align-items:center; gap:6px; font-size:11px; margin-bottom:4px;">
          <div style="white-space:nowrap; overflow:hidden; text-overflow:ellipsis;" title="${esc(repNames)}">
            <strong>${g}級</strong> <span style="color:#64748b;">${esc(repNames)}</span>
          </div>
          <div class="progress-track">
            <div class="progress-fill" style="width:${wPct}%; background:${g >= 5 ? '#1d4ed8' : '#0d9488'};"></div>
          </div>
          <div style="text-align:right; font-weight:700;">${cnt}名</div>
        </div>
      `);
    }

    const totalS = Math.max(1, org.staff.length);
    const jobSlices = Data.JOB_TYPES.map((j) => ({ label: j.name, value: jobCounts[j.id] || 0, color: j.color }));
    const jobDonut = buildDonutSvg(jobSlices, '総職員数', `${org.staff.length.toLocaleString()}名`, 165);

    const jobLegend = jobSlices
      .map(
        (s) => `
          <div style="display:flex; justify-content:space-between; font-size:11px; padding:2px 0;">
            <span><span style="display:inline-block;width:9px;height:9px;border-radius:2px;background:${s.color};margin-right:4px;"></span>${esc(s.label)}</span>
            <strong>${s.value}名 (${((s.value / totalS) * 100).toFixed(0)}%)</strong>
          </div>
        `
      )
      .join('');

    const examBars = Data.EXAM_CATEGORIES.map((ex) => {
      const cnt = examCounts[ex.id] || 0;
      const pct = ((cnt / totalS) * 100).toFixed(1);
      const lbl = org.tier === 'ministry' ? ex.labelMinistry : ex.labelLocal;
      return `
        <div style="margin-bottom:5px; font-size:11px;">
          <div style="display:flex; justify-content:space-between; margin-bottom:2px;">
            <span>${esc(lbl)}</span>
            <strong>${cnt}名 (${pct}%)</strong>
          </div>
          <div class="progress-track">
            <div class="progress-fill" style="width:${pct}%; background:${ex.color};"></div>
          </div>
        </div>
      `;
    }).join('');

    return `
      <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(280px, 1fr)); gap:14px;">
        <div>
          <strong style="font-size:12px; display:block; margin-bottom:6px;">📐 職位級（5級以上:部課管理職 ／ 4級以下:係員）構成</strong>
          ${gradeBars.join('')}
        </div>
        <div>
          <strong style="font-size:12px; display:block; margin-bottom:6px;">🎨 専門職種の構成比</strong>
          <div style="display:flex; align-items:center; gap:10px; margin-bottom:10px;">
            ${jobDonut}
            <div style="flex:1;">${jobLegend}</div>
          </div>
          <strong style="font-size:12px; display:block; margin-bottom:5px;">🎓 採用試験区分の構成比</strong>
          ${examBars}
        </div>
      </div>
    `;
  }

  function renderMetricsLineChartSvg(metrics) {
    if (!metrics || metrics.length < 2) {
      return '<div style="padding:22px; text-align:center; color:#64748b; font-size:12px;">時間を進めて月次データが2ヶ月以上蓄積されると長期推移グラフが表示されます。</div>';
    }
    const w = 760;
    const h = 220;
    const padL = 44;
    const padR = 20;
    const padT = 16;
    const padB = 28;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const maxStaff = Math.max(100, ...metrics.map((m) => m.staffCount));

    function makePolyline(getter, maxY, color) {
      const pts = metrics
        .map((m, idx) => {
          const x = padL + (idx / (metrics.length - 1)) * plotW;
          const val = Models.clamp(getter(m), 0, maxY);
          const y = padT + plotH - (val / maxY) * plotH;
          return `${x.toFixed(1)},${y.toFixed(1)}`;
        })
        .join(' ');
      return `<polyline fill="none" stroke="${color}" stroke-width="2.3" points="${pts}" />`;
    }

    return `
      <div style="margin-bottom:8px; display:flex; gap:14px; flex-wrap:wrap; font-size:11.5px;">
        <span><strong style="color:#059669;">━━</strong> 平均需要充足率(0-130%)</span>
        <span><strong style="color:#dc2626;">━━</strong> 世間不満度(0-100%)</span>
        <span><strong style="color:#2563eb;">━━</strong> 総職員数(最大:${maxStaff.toLocaleString()}名)</span>
      </div>
      <svg viewBox="0 0 ${w} ${h}" style="width:100%; height:auto; background:#f8fafc; border:1px solid #e2e8f0; border-radius:6px;">
        <line x1="${padL}" y1="${padT}" x2="${w - padR}" y2="${padT}" stroke="#cbd5e1" stroke-dasharray="4" />
        <line x1="${padL}" y1="${padT + plotH / 2}" x2="${w - padR}" y2="${padT + plotH / 2}" stroke="#cbd5e1" stroke-dasharray="4" />
        <line x1="${padL}" y1="${padT + plotH}" x2="${w - padR}" y2="${padT + plotH}" stroke="#94a3b8" />
        <text x="6" y="${padT + 5}" font-size="10" fill="#64748b">100%+</text>
        <text x="10" y="${padT + plotH / 2 + 4}" font-size="10" fill="#64748b">50%</text>
        <text x="16" y="${padT + plotH + 4}" font-size="10" fill="#64748b">0</text>
        ${makePolyline((m) => m.fulfillment, 130, '#059669')}
        ${makePolyline((m) => m.dissatisfaction, 100, '#dc2626')}
        ${makePolyline((m) => m.staffCount, maxStaff, '#2563eb')}
        <text x="${padL}" y="${h - 8}" font-size="10" fill="#475569">${esc(metrics[0].label)}</text>
        <text x="${w - padR - 46}" y="${h - 8}" font-size="10" fill="#475569">${esc(metrics[metrics.length - 1].label)}</text>
      </svg>
    `;
  }

  GovSim.Charts = {
    buildDonutSvg,
    renderBudgetBreakdownHtml,
    renderDepartmentBarsHtml,
    renderWorkforceStructureHtml,
    renderMetricsLineChartSvg
  };
})();
