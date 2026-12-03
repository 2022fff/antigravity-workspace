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

  // SVGドーナツ円グラフ汎用生成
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
        <text x="${cx}" y="${cy - 5}" text-anchor="middle" font-size="11" fill="#64748b" font-weight="600">${esc(centerTopText)}</text>
        <text x="${cx}" y="${cy + 14}" text-anchor="middle" font-size="13.5" fill="#0f172a" font-weight="700">${esc(centerBottomText)}</text>
      </svg>
    `;
  }

  // 1. 月次予算（歳出・黒字積立）ドーナツ円グラフ＋凡例表
  function renderBudgetBreakdownHtml(state, org) {
    const fin = Sim.computeMonthlyFinance(state, org);
    const slices = [
      { label: '職員給与・諸手当', value: fin.salaryTotal, color: '#2563eb' },
      { label: '行政事業運営費', value: fin.operationsTotal, color: '#0ea5e9' },
      { label: '部局・施設維持費', value: fin.overheadTotal, color: '#f59e0b' },
      { label: '福利厚生・研修費', value: fin.welfareTotal, color: '#10b981' }
    ];
    if (fin.balance > 0) {
      slices.push({ label: '財政基金積立（黒字分）', value: fin.balance, color: '#8b5cf6' });
    }

    const baseTotal = fin.balance > 0 ? fin.monthlyRevenue : fin.totalExpense;
    const donut = buildDonutSvg(slices, '月次歳出規模', Data.formatMoney(fin.totalExpense), 205);

    const legendRows = slices
      .map((s) => {
        const pct = baseTotal > 0 ? ((s.value / baseTotal) * 100).toFixed(1) : '0.0';
        return `
          <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; padding:5px 0; border-bottom:1px dashed #e2e8f0; font-size:12px;">
            <div style="display:flex; align-items:center; gap:7px;">
              <span style="display:inline-block; width:11px; height:11px; border-radius:3px; background:${s.color};"></span>
              <span>${esc(s.label)}</span>
            </div>
            <div style="font-variant-numeric:tabular-nums; font-weight:700;">
              ${esc(Data.formatMoney(s.value))} <span style="color:#64748b; font-weight:600;">(${pct}%)</span>
            </div>
          </div>
        `;
      })
      .join('');

    return `
      <div style="display:flex; align-items:center; gap:18px; flex-wrap:wrap;">
        ${donut}
        <div style="flex:1; min-width:230px;">
          <div style="font-size:12px; color:#475569; margin-bottom:6px; display:flex; justify-content:space-between;">
            <span>月次歳入合計：<strong>${esc(Data.formatMoney(fin.monthlyRevenue))}</strong></span>
            <span>月次収支：<strong class="${fin.balance >= 0 ? 'val-good' : 'val-bad'}">${fin.balance >= 0 ? '+' : ''}${esc(Data.formatMoney(fin.balance))}</strong></span>
          </div>
          ${legendRows}
          <div style="font-size:11.5px; color:#64748b; margin-top:6px;">
            年間換算予算規模：約 <strong>${esc(Data.formatMoney(fin.monthlyRevenue * 12))}</strong> ／ 現在基金残高：<strong>${esc(Data.formatMoney(org.finance.fund))}</strong>
          </div>
        </div>
      </div>
    `;
  }

  // 2. 部局別（本省・本庁直下の各局・部・外局ごと）の人員数・人件費横棒グラフ
  function renderDepartmentBarsHtml(org) {
    const topDepts = Models.getChildrenUnits(org, org.rootUnitId);
    if (topDepts.length === 0) {
      return '<div style="color:#64748b; font-size:12px;">直轄の部局がありません。</div>';
    }

    const totalStaff = Math.max(1, org.staff.length);
    let maxHead = 1;
    let totalDeptSal = 0;
    const items = topDepts.map((u) => {
      const agg = Models.getUnitAggregate(org, u.id);
      if (agg.headcount > maxHead) maxHead = agg.headcount;
      totalDeptSal += agg.totalSalaryCost || 0;
      return { unit: u, agg };
    });
    items.sort((a, b) => b.agg.headcount - a.agg.headcount);

    return items
      .map(({ unit, agg }) => {
        const meta = Data.getUnitTypeMeta(unit.unitType);
        const widthPct = Math.round((agg.headcount / maxHead) * 100);
        const sharePct = ((agg.headcount / totalStaff) * 100).toFixed(1);
        const salPct = totalDeptSal > 0 ? (((agg.totalSalaryCost || 0) / totalDeptSal) * 100).toFixed(1) : '0.0';
        return `
          <div style="margin-bottom:9px;">
            <div style="display:flex; justify-content:space-between; font-size:12px; margin-bottom:3px;">
              <div>
                <span class="lvl-tag" style="background:${meta.color}; color:#fff; font-size:10px;">${esc(unit.unitType)}</span>
                <strong>${esc(unit.name)}</strong>
              </div>
              <span style="font-variant-numeric:tabular-nums;">
                <strong>${agg.headcount.toLocaleString()}</strong> / ${agg.quota.toLocaleString()}名 (${sharePct}%) ｜ 人件費 ${esc(Data.formatMoney(agg.totalSalaryCost || 0))}/月 (${salPct}%)
              </span>
            </div>
            <div class="progress-track" style="height:11px;">
              <div class="progress-fill" style="width:${widthPct}%; background:${meta.color};"></div>
            </div>
          </div>
        `;
      })
      .join('');
  }

  // 3. 職位1〜10級ピラミッド ＆ 職種構成ドーナツ ＆ 年齢構成棒グラフ
  function renderWorkforceStructureHtml(org) {
    const gradeCounts = {};
    for (let g = 1; g <= 10; g++) gradeCounts[g] = 0;
    const jobCounts = {};
    Data.JOB_TYPES.forEach((j) => {
      jobCounts[j.id] = 0;
    });
    const ageBands = [
      { label: '18〜29歳（若手層）', min: 0, max: 29, count: 0, color: '#38bdf8' },
      { label: '30〜39歳（中堅層）', min: 30, max: 39, count: 0, color: '#3b82f6' },
      { label: '40〜49歳（基幹層）', min: 40, max: 49, count: 0, color: '#6366f1' },
      { label: '50〜64歳（ベテラン・幹部層）', min: 50, max: 99, count: 0, color: '#8b5cf6' }
    ];

    const posMap = {};
    org.positions.forEach((p) => {
      posMap[p.id] = p;
    });

    org.staff.forEach((s) => {
      const p = posMap[s.positionId];
      const g = p ? p.grade : 2;
      gradeCounts[g] = (gradeCounts[g] || 0) + 1;
      jobCounts[s.jobType] = (jobCounts[s.jobType] || 0) + 1;
      for (let b = 0; b < ageBands.length; b++) {
        if (s.age >= ageBands[b].min && s.age <= ageBands[b].max) {
          ageBands[b].count++;
          break;
        }
      }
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
        <div style="display:grid; grid-template-columns:155px 1fr 62px; align-items:center; gap:8px; font-size:11.5px; margin-bottom:4px;">
          <div style="white-space:nowrap; overflow:hidden; text-overflow:ellipsis;" title="${esc(repNames)}">
            <strong>${g}級</strong> <span style="color:#64748b;">${esc(repNames)}</span>
          </div>
          <div class="progress-track" style="height:9px;">
            <div class="progress-fill" style="width:${wPct}%; background:${g >= 7 ? '#1d4ed8' : g >= 4 ? '#0d9488' : '#64748b'};"></div>
          </div>
          <div style="text-align:right; font-variant-numeric:tabular-nums; font-weight:700;">${cnt}名</div>
        </div>
      `);
    }

    const jobSlices = Data.JOB_TYPES.map((j) => ({
      label: j.name,
      value: jobCounts[j.id] || 0,
      color: j.color
    }));
    const jobDonut = buildDonutSvg(jobSlices, '総職員数', `${org.staff.length.toLocaleString()}名`, 175);

    const totalS = Math.max(1, org.staff.length);
    const jobLegend = jobSlices
      .map(
        (s) => `
          <div style="display:flex; justify-content:space-between; font-size:11.5px; padding:2px 0;">
            <span><span style="display:inline-block;width:9px;height:9px;border-radius:2px;background:${s.color};margin-right:5px;"></span>${esc(s.label)}</span>
            <strong>${s.value}名 (${((s.value / totalS) * 100).toFixed(0)}%)</strong>
          </div>
        `
      )
      .join('');

    const ageHtml = ageBands
      .map((ab) => {
        const pct = ((ab.count / totalS) * 100).toFixed(1);
        return `
          <div style="margin-bottom:6px; font-size:11.5px;">
            <div style="display:flex; justify-content:space-between; margin-bottom:2px;">
              <span>${esc(ab.label)}</span>
              <strong>${ab.count}名 (${pct}%)</strong>
            </div>
            <div class="progress-track" style="height:8px;">
              <div class="progress-fill" style="width:${pct}%; background:${ab.color};"></div>
            </div>
          </div>
        `;
      })
      .join('');

    return `
      <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(290px, 1fr)); gap:16px;">
        <div>
          <strong style="font-size:12.5px; display:block; margin-bottom:8px;">📐 職位級（1級〜10級）人員ピラミッド</strong>
          ${gradeBars.join('')}
        </div>
        <div>
          <strong style="font-size:12.5px; display:block; margin-bottom:8px;">🎨 専門職種別 構成比</strong>
          <div style="display:flex; align-items:center; gap:12px; margin-bottom:12px;">
            ${jobDonut}
            <div style="flex:1;">${jobLegend}</div>
          </div>
          <strong style="font-size:12.5px; display:block; margin-bottom:6px;">🎂 年齢階層バランス</strong>
          ${ageHtml}
        </div>
      </div>
    `;
  }

  // 4. 長期推移マルチ折れ線グラフ
  function renderMetricsLineChartSvg(metrics) {
    if (!metrics || metrics.length < 2) {
      return '<div style="padding:22px; text-align:center; color:#64748b; font-size:12.5px;">時間を進めて月次データが2ヶ月以上蓄積されると、ここに長期推移折れ線グラフが描画されます。</div>';
    }
    const w = 780;
    const h = 230;
    const padL = 46;
    const padR = 20;
    const padT = 18;
    const padB = 30;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;

    const maxStaff = Math.max(100, ...metrics.map((m) => m.staffCount));
    const maxFund = Math.max(10000, ...metrics.map((m) => Math.max(0, m.fund || 0)));

    function makePolyline(getter, maxY, color, dashed) {
      const pts = metrics
        .map((m, idx) => {
          const x = padL + (idx / (metrics.length - 1)) * plotW;
          const val = Models.clamp(getter(m), 0, maxY);
          const y = padT + plotH - (val / maxY) * plotH;
          return `${x.toFixed(1)},${y.toFixed(1)}`;
        })
        .join(' ');
      return `<polyline fill="none" stroke="${color}" stroke-width="2.3" ${dashed ? 'stroke-dasharray="5 3"' : ''} points="${pts}" />`;
    }

    const firstLabel = metrics[0].label;
    const midLabel = metrics[Math.floor(metrics.length / 2)].label;
    const lastLabel = metrics[metrics.length - 1].label;

    return `
      <div style="margin-bottom:8px; display:flex; gap:14px; flex-wrap:wrap; font-size:11.5px;">
        <span><strong style="color:#059669;">━━</strong> 平均充足率(0-130%)</span>
        <span><strong style="color:#dc2626;">━━</strong> 世間不満度(0-100%)</span>
        <span><strong style="color:#2563eb;">━━</strong> 総職員数(最大:${maxStaff.toLocaleString()}名)</span>
        <span><strong style="color:#8b5cf6;">┅┅</strong> 財政基金(最大:${Data.formatMoney(maxFund)})</span>
      </div>
      <svg viewBox="0 0 ${w} ${h}" style="width:100%; height:auto; background:#f8fafc; border:1px solid #e2e8f0; border-radius:6px;">
        <line x1="${padL}" y1="${padT}" x2="${w - padR}" y2="${padT}" stroke="#cbd5e1" stroke-dasharray="4" />
        <line x1="${padL}" y1="${padT + plotH / 2}" x2="${w - padR}" y2="${padT + plotH / 2}" stroke="#cbd5e1" stroke-dasharray="4" />
        <line x1="${padL}" y1="${padT + plotH}" x2="${w - padR}" y2="${padT + plotH}" stroke="#94a3b8" />
        <text x="6" y="${padT + 5}" font-size="10.5" fill="#64748b">上限</text>
        <text x="8" y="${padT + plotH / 2 + 4}" font-size="10.5" fill="#64748b">50%</text>
        <text x="16" y="${padT + plotH + 4}" font-size="10.5" fill="#64748b">0</text>
        ${makePolyline((m) => m.fulfillment, 130, '#059669', false)}
        ${makePolyline((m) => m.dissatisfaction, 100, '#dc2626', false)}
        ${makePolyline((m) => m.staffCount, maxStaff, '#2563eb', false)}
        ${makePolyline((m) => Math.max(0, m.fund || 0), maxFund, '#8b5cf6', true)}
        <text x="${padL}" y="${h - 8}" font-size="10.5" fill="#475569">${esc(firstLabel)}</text>
        <text x="${padL + plotW / 2 - 20}" y="${h - 8}" font-size="10.5" fill="#475569">${esc(midLabel)}</text>
        <text x="${w - padR - 46}" y="${h - 8}" font-size="10.5" fill="#475569">${esc(lastLabel)}</text>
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
