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

  function buildDonutSvg(slices, centerTopText, centerBottomText, size, cssClass) {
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

    const clsAttr = cssClass ? `class="${cssClass}"` : `width="${dim}" height="${dim}" style="flex-shrink:0;"`;
    return `
      <svg viewBox="0 0 ${dim} ${dim}" ${clsAttr}>
        <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#e2e8f0" stroke-width="${strokeW}" />
        ${circlesHtml}
        <text x="${cx}" y="${cy - 6}" text-anchor="middle" font-size="11.5" fill="#64748b" font-weight="600">${esc(centerTopText)}</text>
        <text x="${cx}" y="${cy + 14}" text-anchor="middle" font-size="13.5" fill="#0f172a" font-weight="700">${esc(centerBottomText)}</text>
      </svg>
    `;
  }

  // 1. リアル公会計 性質別・目的別歳出予算ドーナツ円グラフ ＋ 予算配分スライダー
  function renderBudgetBreakdownHtml(state, org) {
    const fin = Sim.computeMonthlyFinance(state, org);
    const bp = org.budgetPolicy || { publicWorksPct: 21, welfareMedPct: 29, industryDxPct: 19 };
    const canEdit = !org.aiControlled;

    const slices = [
      { label: '社会保障・医療・子育て扶助費', value: fin.socialWelfareTotal * 12, color: '#db2777' },
      { label: '公共事業・道路河川・防災整備費', value: fin.publicWorksTotal * 12, color: '#ea580c' },
      { label: '産業振興・環境衛生・DX事業費', value: fin.industryDxTotal * 12, color: '#0284c7' },
      { label: '人件費（正規職員給与・共済・福利費）', value: (fin.salaryTotal + fin.welfareTotal) * 12, color: '#2563eb' },
      ...(fin.fiscalStaffCost > 0 ? [{ label: `会計年度任用職員報酬（定員外・月額${Data.formatMoney(fin.fiscalStaffCost)}）`, value: fin.fiscalStaffCost * 12, color: '#0ea5e9' }] : []),
      { label: '公債費・庁舎及び部局維持管理費', value: fin.overheadTotal * 12, color: '#ca8a04' }
    ];
    if (fin.jurisdictionTotal && fin.jurisdictionTotal > 0) {
      slices.push({ label: '移管事業費・他機関への交付金', value: fin.jurisdictionTotal * 12, color: '#7c3aed' });
    }
    if (fin.balance > 0) {
      slices.push({ label: '財政調整基金積立（黒字余剰）', value: fin.balance * 12, color: '#059669' });
    }

    const annualRev = fin.monthlyRevenue * 12;
    const annualExp = fin.totalExpense * 12;
    const baseTotal = fin.balance > 0 ? annualRev : annualExp;
    const donut = buildDonutSvg(slices, '年間歳出規模', Data.formatMoney(annualExp), 210, 'chart-donut-lg');

    const legendRows = slices
      .map((s) => {
        const rawPct = baseTotal > 0 ? (s.value / baseTotal) * 100 : 0;
        const pctStr = s.value > 0 && rawPct < 0.05 ? '<0.1%' : `${rawPct.toFixed(1)}%`;
        return `
          <div style="display:flex; align-items:center; justify-content:space-between; gap:0.55rem; padding:0.3rem 0; border-bottom:1px dashed #e2e8f0; font-size:0.88rem;">
            <div style="display:flex; align-items:center; gap:0.45rem;">
              <span style="display:inline-block; width:0.75rem; height:0.75rem; border-radius:2px; background:${s.color}; flex-shrink:0;"></span>
              <span>${esc(s.label)}</span>
            </div>
            <div style="font-variant-numeric:tabular-nums; font-weight:700; white-space:nowrap;">
              ${esc(Data.formatMoney(s.value))}/年 <span style="color:#64748b;">(${pctStr})</span>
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
      <div style="display:flex; align-items:center; gap:1.1rem; flex-wrap:wrap; margin-bottom:0.9rem;">
        ${donut}
        <div style="flex:1; min-width:18rem;">
          <div style="font-size:0.92rem; margin-bottom:0.4rem; display:flex; justify-content:space-between; flex-wrap:wrap; gap:0.45rem;">
            <span>年間歳入見込：<strong>${esc(Data.formatMoney(annualRev))}</strong></span>
            <span data-tip="${esc(Data.HELP_TOOLTIPS.personnel_ratio)}">${pRatioNote}</span>
          </div>
          ${legendRows}
          ${(fin.grantsIn || fin.grantsOut || fin.jurisdictionExtraCost || (fin.powerMult && Math.abs(fin.powerMult - 1) >= 0.002)) ? `
            <div style="display:flex; flex-wrap:wrap; gap:0.35rem; margin-top:0.45rem; font-size:0.78rem;">
              ${fin.powerMult && Math.abs(fin.powerMult - 1) >= 0.002 ? `<span class="formula-pill highlight">👑 権限歳入 ${fin.powerMult >= 1 ? '+' : ''}${((fin.powerMult - 1) * 100).toFixed(1)}%</span>` : ''}
              ${fin.grantsIn ? `<span class="formula-pill">📥 交付金受入 +${esc(Data.formatMoney(fin.grantsIn))}/月</span>` : ''}
              ${fin.grantsOut ? `<span class="formula-pill warn">📤 交付金支払 −${esc(Data.formatMoney(fin.grantsOut))}/月</span>` : ''}
              ${fin.jurisdictionExtraCost ? `<span class="formula-pill ${fin.jurisdictionExtraCost > 0 ? 'warn' : 'highlight'}">🗺️ 所掌事業費 ${fin.jurisdictionExtraCost > 0 ? '+' : ''}${esc(Data.formatMoney(fin.jurisdictionExtraCost))}/月</span>` : ''}
            </div>
          ` : ''}
        </div>
      </div>

      ${(() => {
        const Parl = GovSim.Parliament;
        const bc = org.budgetConstraints || (Parl ? Parl.computeBudgetConstraints(state, org) : null);
        const parl = Parl ? Parl.ensureParliamentState(state, org) : null;
        const groups = bc ? [bc.groups.public_works, bc.groups.welfare, bc.groups.industry_dx] : [];
        const barsHtml = groups
          .map((g) => {
            const pctRatio = Math.round(g.fundingRatio * 100);
            const col = g.constrained ? '#dc2626' : pctRatio >= 100 ? '#059669' : '#d97706';
            const fillW = Math.min(100, Math.round((g.effectivePct / Math.max(1, g.requiredPct * 1.25)) * 100));
            return `
              <div style="background:#fff; border:1px solid ${g.constrained ? '#fca5a5' : '#e2e8f0'}; border-radius:0.38rem; padding:0.45rem 0.55rem;">
                <div style="display:flex; justify-content:space-between; align-items:center; font-size:0.84rem;">
                  <span>${g.icon} <strong>${esc(g.label)}</strong></span>
                  <strong style="color:${col};">${g.effectivePct}% / 必要${g.requiredPct}%</strong>
                </div>
                <div class="progress-track" style="height:0.38rem; margin:0.28rem 0;">
                  <div class="progress-fill" style="width:${fillW}%; background:${col};"></div>
                  <div style="position:absolute; top:0; bottom:0; left:80%; width:2px; background:#0f172a;"></div>
                </div>
                <div style="font-size:0.76rem; color:${g.constrained ? '#b91c1c' : '#64748b'}; font-weight:${g.constrained ? '700' : '400'};">
                  ${g.constrained ? `💸 予算不足（充足上限 ${pctRatio}%）` : `充足率 ${pctRatio}%（予算制約なし）`}
                </div>
              </div>
            `;
          })
          .join('');
        return `
          <div style="background:#f8fafc; border:1px solid #cbd5e1; border-radius:0.45rem; padding:0.65rem 0.8rem;">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:0.5rem; flex-wrap:wrap; margin-bottom:0.45rem;">
              <strong style="font-size:0.9rem;">💸 承認済み事業予算 vs 必要事業費${bc && bc.provisionalMode ? ' <span class="mini-pill danger">暫定予算 −12%</span>' : ''}${bc && bc.fundCrisis ? ' <span class="mini-pill danger">赤字緊縮 −15%</span>' : ''}</strong>
              <button type="button" class="btn btn-sm btn-primary" data-action="open-win" data-win-type="parliament">🏛️ ${esc(parl ? parl.assemblyName : '議会')}で予算を編成・採決</button>
            </div>
            <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(11rem, 1fr)); gap:0.55rem;">
              ${barsHtml}
            </div>
          </div>
        `;
      })()}
    `;
  }

  // 2. 直轄部局別の人員規模・年間人件費横棒グラフ
  function renderDepartmentBarsHtml(org) {
    const topDepts = Models.getChildrenUnits(org, org.rootUnitId);
    if (topDepts.length === 0) return '<div style="color:#64748b; font-size:0.9rem;">直轄の部局がありません。</div>';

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
          <div style="margin-bottom:0.6rem;">
            <div style="display:flex; justify-content:space-between; font-size:0.88rem; margin-bottom:0.2rem; gap:0.5rem; flex-wrap:wrap;">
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
    const jobOrder = [];
    const addJobKey = (id) => {
      if (jobCounts[id] === undefined) {
        jobCounts[id] = 0;
        jobOrder.push(id);
      }
    };
    addJobKey('admin');
    if (Models.ensureOrgJobConfig) {
      Models.ensureOrgJobConfig(org).forEach(addJobKey);
    } else {
      Data.JOB_TYPES.forEach((j) => addJobKey(j.id));
    }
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
      addJobKey(s.jobType);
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
        <div style="display:grid; grid-template-columns:12.2rem 1fr 4.2rem; align-items:center; gap:0.45rem; font-size:0.84rem; margin-bottom:0.32rem;">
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
    const jobSlices = jobOrder
      .filter((id) => (jobCounts[id] || 0) > 0)
      .map((id) => {
        const info = Data.getJobTypeInfo ? Data.getJobTypeInfo(id, org) : Data.JOB_TYPE_MAP[id] || { name: id, color: '#64748b' };
        return { id, label: info.name, value: jobCounts[id] || 0, color: info.color };
      })
      .sort((a, b) => (a.id === 'admin' ? -1 : b.id === 'admin' ? 1 : b.value - a.value));
    const jobDonut = buildDonutSvg(jobSlices, '総職員数', `${org.staff.length.toLocaleString()}名`, 175, 'chart-donut-md');

    const jobLegend = jobSlices
      .map(
        (s) => `
          <div style="display:flex; justify-content:space-between; font-size:0.84rem; padding:0.16rem 0;">
            <span><span style="display:inline-block;width:0.68rem;height:0.68rem;border-radius:2px;background:${s.color};margin-right:0.32rem;"></span>${esc(s.label)}</span>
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
        <div style="margin-bottom:0.4rem; font-size:0.84rem;">
          <div style="display:flex; justify-content:space-between; margin-bottom:0.16rem;">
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
      <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(21rem, 1fr)); gap:1rem;">
        <div>
          <strong style="font-size:0.92rem; display:block; margin-bottom:0.45rem;">📐 職位級（5級以上:部課管理職 ／ 4級以下:係員）構成</strong>
          ${gradeBars.join('')}
        </div>
        <div>
          <strong style="font-size:0.92rem; display:block; margin-bottom:0.45rem;">🎨 専門職種の構成比</strong>
          <div style="display:flex; align-items:center; gap:0.75rem; margin-bottom:0.75rem; flex-wrap:wrap;">
            ${jobDonut}
            <div style="flex:1; min-width:12rem;">${jobLegend}</div>
          </div>
          <strong style="font-size:0.92rem; display:block; margin-bottom:0.4rem;">🎓 採用試験区分の構成比</strong>
          ${examBars}
        </div>
      </div>
    `;
  }

  function renderMetricsLineChartSvg(metrics) {
    if (!metrics || metrics.length < 2) {
      return '<div style="padding:1.6rem; text-align:center; color:#64748b; font-size:0.92rem;">時間を進めて月次データが2ヶ月以上蓄積されると長期推移グラフが表示されます。</div>';
    }
    const w = 780;
    const h = 250;
    const padL = 50;
    const padR = 22;
    const padT = 18;
    const padB = 32;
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
      return `<polyline fill="none" stroke="${color}" stroke-width="2.6" points="${pts}" />`;
    }

    return `
      <div style="margin-bottom:0.6rem; display:flex; gap:1rem; flex-wrap:wrap; font-size:0.88rem;">
        <span><strong style="color:#059669;">━━</strong> 平均需要充足率(0-130%)</span>
        <span><strong style="color:#dc2626;">━━</strong> 世間不満度(0-100%)</span>
        <span><strong style="color:#2563eb;">━━</strong> 総職員数(最大:${maxStaff.toLocaleString()}名)</span>
      </div>
      <svg viewBox="0 0 ${w} ${h}" style="width:100%; height:auto; background:#f8fafc; border:1px solid #e2e8f0; border-radius:0.45rem;">
        <line x1="${padL}" y1="${padT}" x2="${w - padR}" y2="${padT}" stroke="#cbd5e1" stroke-dasharray="4" />
        <line x1="${padL}" y1="${padT + plotH / 2}" x2="${w - padR}" y2="${padT + plotH / 2}" stroke="#cbd5e1" stroke-dasharray="4" />
        <line x1="${padL}" y1="${padT + plotH}" x2="${w - padR}" y2="${padT + plotH}" stroke="#94a3b8" />
        <text x="6" y="${padT + 5}" font-size="11.5" fill="#64748b">100%+</text>
        <text x="10" y="${padT + plotH / 2 + 4}" font-size="11.5" fill="#64748b">50%</text>
        <text x="16" y="${padT + plotH + 4}" font-size="11.5" fill="#64748b">0</text>
        ${makePolyline((m) => m.fulfillment, 130, '#059669')}
        ${makePolyline((m) => m.dissatisfaction, 100, '#dc2626')}
        ${makePolyline((m) => m.staffCount, maxStaff, '#2563eb')}
        <text x="${padL}" y="${h - 9}" font-size="11.5" fill="#475569">${esc(metrics[0].label)}</text>
        <text x="${w - padR - 54}" y="${h - 9}" font-size="11.5" fill="#475569">${esc(metrics[metrics.length - 1].label)}</text>
      </svg>
    `;
  }

  // 4. 地方公営企業会計（特別会計・独立採算制・老朽化＆経営改革）パネル
  function renderEnterprisesHtml(state, org) {
    const fin = Sim.computeMonthlyFinance(state, org);
    const entSum = fin.enterpriseSummary || { items: [] };
    const canEdit = !org.aiControlled;
    const topUnits = Models.getChildrenUnits(org, org.rootUnitId).filter((u) => !u.isEnterprise && !u.isRegionalOffice && !u.regionId);
    const Juris = GovSim.Juris;
    const ownedEligibleSubs =
      Juris && org.tier !== 'ministry'
        ? Juris.getOwnedSubs(state, org).filter((s) => s.enterpriseEligible)
        : [];
    const entSubMap = org.enterpriseSubItems || {};

    const cardsHtml =
      entSum.items.length === 0
        ? '<div style="padding:14px; background:#f8fafc; border:1px solid #cbd5e1; border-radius:6px; color:#64748b; font-size:0.88rem;">現在、地方公営企業（特別会計）は設置されていません。下のリストから直轄の局・部を公営企業化（独立採算化）するか、改編画面で区分「公営企業局」を新設できます。</div>'
        : entSum.items
            .map((it) => {
              const balCls = it.balance >= 0 ? 'surface-good' : 'surface-bad';
              const trTxt =
                it.transferToGeneral > 0
                  ? `<span class="mini-pill good">一般会計へ黒字繰出 +${esc(Data.formatMoney(it.transferToGeneral))}/月</span>`
                  : it.transferToGeneral < 0
                  ? `<span class="mini-pill danger">一般会計から繰出補填 −${esc(Data.formatMoney(-it.transferToGeneral))}/月</span>`
                  : '<span class="mini-pill">一般会計繰出なし（独立採算維持）</span>';
              const agingColor = it.agingPct >= 70 ? '#dc2626' : it.agingPct >= 50 ? '#d97706' : '#059669';
              const modeBadges = {
                direct: '🏛️ 単独直営',
                outsourced: '🤝 民間委託中',
                consortium: '🌐 広域企業団'
              };
              const dutiesHtml = (it.subDuties || [])
                .map((d) => `<span class="mini-pill" style="background:#f1f5f9; color:#334155;">${esc(d)}</span>`)
                .join(' ');
              const xferSubsHtml = (it.transferredSubIds || [])
                .map((sid) => {
                  const s = Juris && Juris.SUB_MAP ? Juris.SUB_MAP[sid] : null;
                  return s
                    ? `<button type="button" class="btn btn-sm" style="font-size:0.72rem; padding:1px 6px;" data-action="transfer-sub-enterprise" data-sub-id="${esc(sid)}" ${!canEdit ? 'disabled' : ''} title="クリックで一般会計直営へ戻す（-3Pt）">🏭 ${esc(s.name)} ↩</button>`
                    : '';
                })
                .join(' ');
              return `
                <div style="border:1.5px solid #99f6e4; border-left:4px solid #0d9488; border-radius:0.48rem; padding:0.65rem 0.8rem; margin-bottom:0.65rem; background:#ffffff;">
                  <div style="display:flex; justify-content:space-between; align-items:center; gap:0.5rem; flex-wrap:wrap;">
                    <div style="display:flex; align-items:center; gap:0.35rem; flex-wrap:wrap;">
                      <strong style="font-size:0.98rem; color:#0f172a;">${it.icon} ${esc(it.name)}</strong>
                      <span class="mini-pill" style="background:#ccfbf1; color:#115e59;">${esc(it.kindLabel)}</span>
                      <span class="mini-pill" style="background:#eef2ff; color:#3730a3;">${modeBadges[it.managementMode] || modeBadges.direct}</span>
                      <span style="font-size:0.78rem; color:#64748b;">正規${it.headcount}名(目安${it.effectiveNeededStaff}名)${it.fiscalCount > 0 ? `＋臨任${it.fiscalCount}名` : ''} ／ 充足<strong>${it.fulfillmentPct}%</strong></span>
                    </div>
                    <div style="display:flex; gap:0.35rem; align-items:center;">
                      <button type="button" class="btn btn-sm" data-action="focus-unit-in-org" data-unit-id="${esc(it.unitId)}">🗂️ 組織図</button>
                      <button type="button" class="btn btn-sm btn-danger" data-action="toggle-enterprise" data-unit-id="${esc(it.unitId)}" ${!canEdit ? 'disabled' : ''}>一般会計へ戻す</button>
                    </div>
                  </div>
                  ${dutiesHtml ? `<div style="display:flex; gap:0.25rem; flex-wrap:wrap; margin-top:0.32rem;">${dutiesHtml}</div>` : ''}

                  <div style="display:grid; grid-template-columns:repeat(4, 1fr); gap:0.4rem; margin:0.5rem 0; font-size:0.8rem;">
                    <div style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:4px; padding:0.32rem 0.45rem;">
                      <div style="color:#64748b; font-size:0.74rem;">月次料金収入</div>
                      <strong>${esc(Data.formatMoney(it.revenue))}</strong>
                    </div>
                    <div style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:4px; padding:0.32rem 0.45rem;">
                      <div style="color:#64748b; font-size:0.74rem;">月次事業費用${it.outsourceFee > 0 ? ` (委託${esc(Data.formatMoney(it.outsourceFee))})` : ''}</div>
                      <strong>${esc(Data.formatMoney(it.expense))}</strong>
                    </div>
                    <div style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:4px; padding:0.32rem 0.45rem;">
                      <div style="color:#64748b; font-size:0.74rem;">企業月次純損益</div>
                      <strong class="${balCls}">${it.balance >= 0 ? '+' : ''}${esc(Data.formatMoney(it.balance))}</strong>
                    </div>
                    <div style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:4px; padding:0.32rem 0.45rem;">
                      <div style="color:#64748b; font-size:0.74rem;">企業内部留保金</div>
                      <strong>${esc(Data.formatMoney(it.reserveFund))}</strong>
                    </div>
                  </div>

                  <div style="display:flex; align-items:center; gap:0.55rem; margin:0.38rem 0; flex-wrap:wrap; font-size:0.78rem;">
                    <span style="font-weight:700; color:${agingColor};">🏗️ 施設老朽化 ${Math.round(it.agingPct)}%</span>
                    <div class="ent-aging-track" style="flex:1; min-width:7rem;">
                      <div class="ent-aging-fill" style="width:${Math.min(100, Math.round(it.agingPct))}%; background:${agingColor};"></div>
                    </div>
                    <span style="color:${it.accidentRiskPct > 0 ? '#dc2626' : '#64748b'}; font-weight:${it.accidentRiskPct > 0 ? '700' : '400'};">
                      ${it.accidentRiskPct > 0 ? `⚠事故リスク ${it.accidentRiskPct}%` : '稼働安定'}
                    </span>
                    <button type="button" class="btn btn-sm btn-primary" data-action="invest-enterprise-renewal" data-unit-id="${esc(it.unitId)}" ${!canEdit || it.agingPct <= 8 ? 'disabled' : ''} title="老朽化度を-35%改善します（企業留保金を優先充当・不足分は一般基金）">
                      🔧 更新投資 (${esc(Data.formatMoney(it.renewalCost))})
                    </button>
                  </div>

                  <div class="ent-mode-bar">
                    <div style="display:flex; align-items:center; gap:0.25rem; flex-wrap:wrap;">
                      <span style="font-size:0.76rem; color:#475569; font-weight:700;">経営形態:</span>
                      <button type="button" class="btn btn-sm ${it.managementMode === 'direct' ? 'btn-primary' : ''}" data-action="set-enterprise-mode" data-unit-id="${esc(it.unitId)}" data-mode="direct" ${!canEdit ? 'disabled' : ''} title="自治体単独直営（独自料金80〜130%・フル権限）">🏛️ 直営</button>
                      <button type="button" class="btn btn-sm ${it.managementMode === 'outsourced' ? 'btn-primary' : ''}" data-action="set-enterprise-mode" data-unit-id="${esc(it.unitId)}" data-mode="outsourced" ${!canEdit ? 'disabled' : ''} title="指定管理者・コンセッション委託（必要人員-45%・委託費発生・監督手薄時リスク増／-5Pt）">🤝 民間委託 (-5Pt)</button>
                      <button type="button" class="btn btn-sm ${it.managementMode === 'consortium' ? 'btn-primary' : ''}" data-action="set-enterprise-mode" data-unit-id="${esc(it.unitId)}" data-mode="consortium" ${!canEdit ? 'disabled' : ''} title="県市共同の広域企業団を設立（固定・更新費-25%／単独権限低下＆料金幅90〜115%／議会過半数・-8Pt）">🌐 広域企業団 (-8Pt)</button>
                      <button type="button" class="btn btn-sm ${it.subsidyMode === 'support' ? 'btn-primary' : ''}" data-action="toggle-enterprise-subsidy" data-unit-id="${esc(it.unitId)}" ${!canEdit ? 'disabled' : ''} title="一般会計から計画繰出を行い料金負担と老朽化進行を抑えます">
                        ${it.subsidyMode === 'support' ? '💸 計画繰出ON' : '💸 計画繰出OFF'}
                      </button>
                    </div>
                  </div>

                  <div style="display:flex; justify-content:space-between; align-items:center; gap:0.5rem; flex-wrap:wrap; font-size:0.82rem; margin-top:0.42rem;">
                    <div>${trTxt}${it.underSupervised ? ' <span class="mini-pill danger">⚠委託監督不足(2名未満)</span>' : ''}</div>
                    <div style="display:flex; align-items:center; gap:0.3rem;">
                      <span style="color:#475569;">${esc(it.feeLabel)}水準:</span>
                      <button type="button" class="btn btn-sm" data-action="adj-enterprise-fee" data-unit-id="${esc(it.unitId)}" data-delta="-5" ${!canEdit ? 'disabled' : ''}>−5%</button>
                      <strong style="min-width:3rem; text-align:center; color:${it.feeIndex > 105 ? '#b45309' : it.feeIndex < 95 ? '#059669' : '#0f172a'};">${it.feeIndex}%</strong>
                      <button type="button" class="btn btn-sm" data-action="adj-enterprise-fee" data-unit-id="${esc(it.unitId)}" data-delta="5" ${!canEdit ? 'disabled' : ''}>＋5%</button>
                    </div>
                  </div>
                  ${xferSubsHtml ? `<div style="margin-top:0.38rem; display:flex; align-items:center; gap:0.3rem; flex-wrap:wrap;"><span style="font-size:0.74rem; color:#0f766e; font-weight:700;">法適用移管済み細目:</span>${xferSubsHtml}</div>` : ''}
                </div>
              `;
            })
            .join('');

    const subTransferHtml =
      ownedEligibleSubs.length > 0 && entSum.items.length > 0
        ? `
          <div style="background:#f0fdfa; border:1px solid #99f6e4; border-radius:0.45rem; padding:0.55rem 0.7rem; margin-top:0.65rem;">
            <strong style="font-size:0.84rem; color:#115e59; display:block; margin-bottom:0.32rem;">🔄 一般会計の対象細目を公営企業（特別会計）へ移管 / 再直営化</strong>
            <div style="display:flex; flex-wrap:wrap; gap:0.32rem;">
              ${ownedEligibleSubs
                .map((s) => {
                  const inEnt = Boolean(entSubMap[s.id]);
                  return `<button type="button" class="btn btn-sm ${inEnt ? 'btn-primary' : ''}" data-action="transfer-sub-enterprise" data-sub-id="${esc(s.id)}" ${!canEdit ? 'disabled' : ''}>${inEnt ? '🏭 特別会計中' : '➕ 公営化(-4Pt)'}: ${esc(s.name)}</button>`;
                })
                .join('')}
            </div>
          </div>
        `
        : '';

    const convertHtml =
      topUnits.length > 0 && org.tier !== 'ministry'
        ? `
          <div style="background:#f8fafc; border:1px solid #cbd5e1; border-radius:0.45rem; padding:0.55rem 0.7rem; margin-top:0.65rem;">
            <strong style="font-size:0.85rem; display:block; margin-bottom:0.35rem;">🏭 既存の直轄部局を地方公営企業化（独立採算・一般会計から分離／議会承認・12Pt）</strong>
            <div style="display:flex; flex-wrap:wrap; gap:0.35rem;">
              ${topUnits
                .map(
                  (u) =>
                    `<button type="button" class="btn btn-sm" data-action="toggle-enterprise" data-unit-id="${esc(u.id)}" ${!canEdit ? 'disabled' : ''}>🏭 「${esc(u.name)}」を公営企業化</button>`
                )
                .join('')}
            </div>
          </div>
        `
        : '';

    return `
      <div class="hint-text">地方公営企業は一般会計とは別の「企業会計（独立採算制）」で運営されます。料金水準・施設更新投資（老朽化放置で漏水/障害リスク）・民間委託（人員削減と委託費）・広域企業団（固定費-25%と権限低下）の経営判断が求められます。</div>
      ${cardsHtml}
      ${subTransferHtml}
      ${convertHtml}
    `;
  }

  GovSim.Charts = {
    buildDonutSvg,
    renderBudgetBreakdownHtml,
    renderDepartmentBarsHtml,
    renderWorkforceStructureHtml,
    renderMetricsLineChartSvg,
    renderEnterprisesHtml
  };
})();
