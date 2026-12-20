(function () {
  "use strict";
  const GovSim = (window.GovSim = window.GovSim || {});
  const Data = GovSim.Data;
  const Models = GovSim.Models;
  const Sim = GovSim.Sim;
  const Juris = GovSim.Juris;
  const Parliament = GovSim.Parliament;
  const UI = GovSim.UI;
  const { esc, uiState } = UI;
  const Panes = (GovSim.UIPanes = GovSim.UIPanes || {});

  function renderDemandBreakdownPanel(state, org, domainId) {
    if (!domainId) return '';
    const entDomDef = !Data.DOMAIN_MAP[domainId] && Data.ENTERPRISE_DOMAIN_MAP ? Data.ENTERPRISE_DOMAIN_MAP[domainId] : null;
    if (entDomDef) {
      const est = (org.enterpriseDomainStats && org.enterpriseDomainStats[domainId]) || {
        demand: entDomDef.baseDemand,
        capacity: 0,
        fulfillment: 0,
        assignedUnits: 0,
        units: []
      };
      const kindMeta = Data.ENTERPRISE_KINDS && Data.ENTERPRISE_KINDS[entDomDef.kind];
      const unitRows =
        !est.units || est.units.length === 0
          ? '<div style="color:#64748b; font-size:0.8rem;">現在この専用業務を担当する係は未設置です。改編の「所掌業務」から係へ割り当てられます。</div>'
          : est.units
              .map(
                (u) => `
                  <div style="display:flex; justify-content:space-between; align-items:center; gap:0.35rem; font-size:0.79rem; margin-bottom:0.25rem;">
                    <div>
                      <button type="button" class="btn btn-sm" style="padding:0.06rem 0.35rem; font-size:0.76rem;" data-action="focus-unit-in-org" data-unit-id="${esc(u.unitId)}">${esc(u.unitName)}</button>
                      <span style="color:#64748b;">${u.staffCount}名</span>
                    </div>
                    <strong style="font-variant-numeric:tabular-nums;">出力 ${u.output.toLocaleString()}</strong>
                  </div>
                `
              )
              .join('');
      return `
        <div class="breakdown-panel" style="border-color:#5eead4; background:#f0fdfa;">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:0.4rem; flex-wrap:wrap;">
            <div style="display:flex; align-items:center; gap:0.4rem; flex-wrap:wrap;">
              <strong style="font-size:0.95rem; color:#0f766e;">${entDomDef.icon} ${esc(entDomDef.name)}</strong>
              <span class="mini-pill ${est.assignedUnits === 0 ? '' : est.fulfillment >= 95 ? 'good' : est.fulfillment >= 80 ? 'warn' : 'danger'}">
                ${est.assignedUnits > 0 ? `充足 ${est.fulfillment}%` : '未設置'}
              </span>
              <span class="mini-pill">処理 ${est.capacity.toLocaleString()} ／ 需要 ${est.demand.toLocaleString()}</span>
              ${kindMeta ? `<span class="mini-pill">財源: ${esc(kindMeta.feeLabel)}（独立採算）</span>` : ''}
            </div>
            <div style="display:flex; gap:0.3rem; flex-wrap:wrap;">
              <button type="button" class="btn btn-sm btn-primary" data-action="open-enterprise-tab">🏭 公営企業会計で運営</button>
              <button type="button" class="btn btn-sm" data-action="ctx-create-domain-unit" data-domain-id="${esc(domainId)}">➕ 担当係を新設</button>
            </div>
          </div>
          <div class="hint-text" style="margin-top:0.3rem;">${esc(entDomDef.desc)}</div>
          ${
            kindMeta && kindMeta.subDuties
              ? `<div style="display:flex; flex-wrap:wrap; gap:0.28rem; margin-top:0.35rem;">${kindMeta.subDuties.map((sd) => `<span class="enterprise-chip">${esc(sd)}</span>`).join('')}</div>`
              : ''
          }
          <div style="margin-top:0.5rem;">${unitRows}</div>
        </div>
      `;
    }
    const domDef = Data.DOMAIN_MAP[domainId];
    if (!domDef) return '';
    const st = org.domainStats[domainId] || { demand: 0, capacity: 0, fulfillment: 100 };
    const bd = org.domainBreakdowns && org.domainBreakdowns[domainId];
    if (!bd) return '';

    const dem = bd.demand;
    const cap = bd.capacity;
    const icon = (Juris && Juris.DOMAIN_ICONS[domainId]) || '📌';
    const subs = (Juris && Juris.SUBS_BY_DOMAIN[domainId]) || [];

    const subsHtml = subs
      .map((sub) => {
        const ownerT = Juris.getOwnerTier(state, sub.id);
        const meta = Juris.TIER_META[ownerT];
        const isMine = ownerT === org.tier;
        const pending = Juris.isSubPending(state, sub.id);
        return `
          <button type="button" class="juris-chip ${isMine ? 'mine' : ''} ${pending ? 'pending' : ''}" data-action="open-juris-sub" data-sub-id="${esc(sub.id)}" data-tip="クリックで所掌・権限マップを開き移管を協議（業務量 ${sub.w.toFixed(2)}・権限 ★${sub.power}）">
            <span class="tier-tag ${ownerT}">${meta.short}</span>
            <span>${esc(sub.name)}</span>
            <span class="juris-stars">★${sub.power}</span>
            ${pending ? '<span>📋</span>' : ''}
          </button>
        `;
      })
      .join('');

    const evDetailHtml =
      dem.eventDetails && dem.eventDetails.length > 0
        ? dem.eventDetails
            .map((ed) => `<span class="mini-pill warn">🚨 ${esc(ed.title)} ${esc(ed.phaseLabel)}${ed.trendArrow} +${ed.curPct}%</span>`)
            .join(' ')
        : '';

    const maxUnitOut = Math.max(1, ...(cap.units || []).map((u) => u.output));
    const unitRowsHtml =
      !cap.units || cap.units.length === 0
        ? '<div style="color:#dc2626; font-weight:700; font-size:0.82rem;">⚠️ 担当係なし</div>'
        : cap.units
            .map((u) => {
              const barW = Math.min(100, Math.round((u.output / maxUnitOut) * 100));
              const sharePctOfCap = cap.totalCapacity > 0 ? Math.round((u.output / cap.totalCapacity) * 100) : 0;
              return `
                <div style="margin-bottom:0.35rem;">
                  <div style="display:flex; justify-content:space-between; align-items:center; gap:0.35rem; font-size:0.79rem;">
                    <div>
                      <button type="button" class="btn btn-sm" style="padding:0.06rem 0.35rem; font-size:0.76rem;" data-action="focus-unit-in-org" data-unit-id="${esc(u.unitId)}">${esc(u.unitName)}</button>
                      <span style="color:#64748b;">${u.staffCount}名</span>
                    </div>
                    <strong style="font-variant-numeric:tabular-nums;">${u.output.toLocaleString()} <span style="color:#64748b; font-weight:400;">(${sharePctOfCap}%)</span></strong>
                  </div>
                  <div class="progress-track" style="height:0.32rem; margin-top:0.15rem;" data-tip="職員基礎${u.rawStaffPower} × 配分${u.sharePct}% × ${esc(u.focusTag)} × ${u.hasLeader ? '長×1.04' : '不在×0.91'} × 統率×${u.commandMult.toFixed(2)}${u.spanMult < 1 ? ` × 過密×${u.spanMult.toFixed(2)}` : ''}">
                    <div class="progress-fill" style="width:${barW}%; background:#2563eb;"></div>
                  </div>
                </div>
              `;
            })
            .join('');

    const ftPart = (Models.FISCAL_TYPES && Models.FISCAL_TYPES.part_time) || { label: '第1号（パート）', workHours: 29, baseMonthlyWage: 16, outputMult: 0.60 };
    const ftFull = (Models.FISCAL_TYPES && Models.FISCAL_TYPES.full_time) || { label: '第2号（フル）', workHours: 38.75, baseMonthlyWage: 24, outputMult: 0.85 };
    const wagePart = Models.getFiscalStaffMonthlyWageFor ? Models.getFiscalStaffMonthlyWageFor(org, 'part_time') : (ftPart.baseMonthlyWage || 16);
    const wageFull = Models.getFiscalStaffMonthlyWageFor ? Models.getFiscalStaffMonthlyWageFor(org, 'full_time') : (ftFull.baseMonthlyWage || 24);
    const partOutPct = Math.round((ftPart.outputMult || 0.60) * 100);
    const fullOutPct = Math.round((ftFull.outputMult || 0.85) * 100);
    const partHireFee = Math.max(5, Math.round(wagePart * 0.35));
    const fullHireFee = Math.max(5, Math.round(wageFull * 0.35));

    return `
      <div class="breakdown-panel">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:0.4rem; flex-wrap:wrap;">
          <div style="display:flex; align-items:center; gap:0.45rem; flex-wrap:wrap;">
            <strong style="font-size:0.95rem; color:#0f172a;">${icon} ${esc(domDef.name)}</strong>
            <span class="mini-pill ${st.fulfillment >= 98 ? 'good' : st.fulfillment >= 80 ? 'warn' : 'danger'}">充足 ${st.fulfillment}%</span>
            <span class="mini-pill">処理 ${st.capacity.toLocaleString()} ／ 需要 ${st.demand.toLocaleString()}</span>
          </div>
          <div style="display:flex; gap:0.3rem; flex-wrap:wrap;">
            <button type="button" class="btn btn-sm" data-action="hire-fiscal-staff" data-domain-id="${esc(domainId)}" data-fiscal-type="part_time" data-count="1" ${org.aiControlled ? 'disabled' : ''} title="${esc(ftPart.label)}（週${ftPart.workHours}h・報酬${esc(Data.formatMoney(wagePart))}/月・初期費${esc(Data.formatMoney(partHireFee))}・出力${partOutPct}%）">🕒+1号</button><button type="button" class="btn btn-sm" data-action="hire-fiscal-staff" data-domain-id="${esc(domainId)}" data-fiscal-type="full_time" data-count="1" ${org.aiControlled ? 'disabled' : ''} title="${esc(ftFull.label)}（週${ftFull.workHours}h・報酬${esc(Data.formatMoney(wageFull))}/月・初期費${esc(Data.formatMoney(fullHireFee))}・出力${fullOutPct}%）">🕒+2号</button>
            ${st.fiscalCount > 0 ? `<button type="button" class="btn btn-sm" data-action="release-fiscal-staff" data-domain-id="${esc(domainId)}" data-count="1" ${org.aiControlled ? 'disabled' : ''}>−1臨任(${st.fiscalCount})</button>` : ''}
            <button type="button" class="btn btn-sm" data-action="ctx-create-domain-unit" data-domain-id="${esc(domainId)}">➕ 係新設</button>
            <button type="button" class="btn btn-sm" data-action="select-demand-domain" data-domain-id="">✕</button>
          </div>
        </div>

        <div class="sub-chip-row">${subsHtml}</div>
        ${
          cap.budgetConstrained
            ? `
              <div class="budget-constraint-alert">
                <span>💸 <strong>予算不足による制約</strong>：職員力 ${cap.staffCapacity.toLocaleString()} → ${esc(cap.budgetGroupName)}上限 ${cap.budgetCap.toLocaleString()}（資金充足 ${Math.round(cap.fundingRatio * 100)}%）</span>
                <button type="button" class="btn btn-sm btn-primary" data-action="open-win" data-win-type="parliament">🏛️ 議会で予算増額</button>
              </div>
            `
            : ''
        }

        <details class="game-details" ${uiState.demandBreakdownOpen ? 'open' : ''}>
          <summary data-action="toggle-demand-breakdown"><span>📐 算出内訳（需要・処理力）</span><span style="font-size:0.76rem; color:#64748b;">${uiState.demandBreakdownOpen ? 'クリックで閉じる' : 'クリックで展開'}</span></summary>
          <div class="game-details-body">
            <div class="breakdown-grid">
              <div class="breakdown-card">
                <strong style="color:#b45309; font-size:0.84rem;">📈 需要 ${st.demand.toLocaleString()}</strong>
                <div class="formula-pill-row">
                  <span class="formula-pill">基礎 <strong>${dem.baseDemand}</strong></span>
                  <span class="formula-pill">所掌量 <strong>×${dem.tierWeight.toFixed(2)}</strong></span>
                  ${dem.regionCalib && Math.abs(dem.regionCalib - 1) >= 0.01 ? `<span class="formula-pill">地域特性 <strong>×${dem.regionCalib.toFixed(2)}</strong></span>` : ''}
                  <span class="formula-pill">時代 <strong>×${dem.eraMult.toFixed(2)}</strong></span>
                  <span class="formula-pill">規模 <strong>×${dem.demandScale.toFixed(2)}</strong></span>
                  <span class="formula-pill">経年 <strong>×${dem.organicGrowth.toFixed(2)}</strong></span>
                  ${dem.eventAddPct > 0 ? `<span class="formula-pill warn">時事 <strong>+${dem.eventAddPct}%</strong></span>` : ''}
                  ${dem.spillover > 1.005 ? `<span class="formula-pill warn">波及 <strong>×${dem.spillover.toFixed(2)}</strong></span>` : ''}
                  <span class="formula-pill highlight">→ ${dem.currentDemand.toLocaleString()}</span>
                </div>
                ${evDetailHtml ? `<div style="margin-top:0.25rem;">${evDetailHtml}</div>` : ''}
              </div>

              <div class="breakdown-card">
                <strong style="color:#1d4ed8; font-size:0.84rem;">⚙️ 処理力 ${st.capacity.toLocaleString()}</strong>
                <div class="formula-pill-row">
                  <span class="formula-pill">${esc(cap.budgetGroupName)} <strong>×${cap.budgetGroupMult.toFixed(2)}</strong></span>
                  <span class="formula-pill">DX <strong>×${cap.dxOrgBonus.toFixed(2)}</strong></span>
                  <span class="formula-pill">福利 <strong>×${cap.welfareOutputMult.toFixed(2)}</strong></span>
                  ${cap.spatialMult && Math.abs(cap.spatialMult - 1) >= 0.005 ? `<span class="formula-pill ${cap.spatialMult < 0.98 ? 'warn' : 'highlight'}" data-tip="地図上の地方機関配置による現場アクセス補正です。遠隔地に職員を配置した地方機関（出先機関）を設けると改善します。">🗾 空間 <strong>×${cap.spatialMult.toFixed(2)}</strong></span>` : ''}
                  ${cap.siloMult < 0.995 ? `<span class="formula-pill warn">縦割 <strong>×${cap.siloMult.toFixed(2)}</strong></span>` : ''}
                  ${cap.affairsBottleneckMult && cap.affairsBottleneckMult < 0.995 ? `<span class="formula-pill warn">庶務滞り <strong>×${cap.affairsBottleneckMult.toFixed(2)}</strong></span>` : ''}
                </div>
                ${cap.fiscalCount > 0 ? `<div style="font-size:0.79rem; padding:0.26rem 0.45rem; background:#e0f2fe; border-radius:0.3rem; color:#0369a1; font-weight:700; margin-bottom:0.35rem;">🕒 会計年度任用職員（定員外 ${cap.fiscalCount}名：1号${cap.fiscalPartCount || 0}・2号${cap.fiscalFullCount || 0}）：処理力 ＋${(cap.fiscalOutput || 0).toLocaleString()}</div>` : ''}<div style="max-height:9rem; overflow-y:auto; padding-right:0.15rem;">${unitRowsHtml}</div>
              </div>
            </div>
          </div>
        </details>
      </div>
    `;
  }

  function renderDemandWindowBody(state, org) {
    const eventsHtml = (state.activeEvents || [])
      .map((ev) => {
        const pInfo = Sim.getEventPhaseInfo(ev);
        const multItems = Object.keys(ev.multipliers || {})
          .map((dId) => {
            const dDef = Data.DOMAIN_MAP[dId];
            if (!dDef) return '';
            let peakMult = ev.multipliers[dId];
            if (peakMult > 1.75) peakMult = 1 + (peakMult - 1) * 0.55;
            const curPct = Math.round(Math.max(0, (peakMult - 1) * pInfo.intensity) * 100);
            return `<span class="domain-chip">${esc(dDef.shortName)} <strong>+${curPct}%</strong></span>`;
          })
          .filter(Boolean)
          .join(' ');

        return `
          <div class="event-card ${ev.severity === 'medium' ? 'medium' : ''}" data-tip="${esc(ev.desc)} 💡${esc(ev.hint)}">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:0.4rem; flex-wrap:wrap;">
              <strong>🚨 ${esc(ev.title)}</strong>
              <div style="display:flex; align-items:center; gap:0.35rem; flex-wrap:wrap;">
                <span class="event-phase-pill ${pInfo.phase}">${pInfo.trendArrow} ${esc(pInfo.phaseLabel)} ${pInfo.intensityPct}%</span>
                <span style="font-size:0.78rem; color:#475569;">残${ev.remainingDays}日</span>
              </div>
            </div>
            <div class="hint-text" style="margin-top:0.2rem;">${esc(ev.desc)} 💡${esc(ev.hint)}</div>
            <div style="display:flex; gap:0.28rem; flex-wrap:wrap; margin-top:0.3rem;">${multItems}</div>
            <div class="progress-track" style="height:0.32rem; margin-top:0.32rem;">
              <div class="progress-fill" style="width:${pInfo.progressPct}%; background:${pInfo.phase === 'peak' ? '#dc2626' : pInfo.phase === 'rising' ? '#d97706' : '#059669'};"></div>
            </div>
          </div>
        `;
      })
      .join('');

    const tiles = Data.DOMAINS.map((d) => {
      const st = org.domainStats[d.id] || { demand: 0, capacity: 0, fulfillment: 100, backlog: 0, eventAddPct: 0, eventTrend: '' };
      const f = st.fulfillment;
      const barColor = f >= 95 ? '#059669' : f >= 80 ? '#d97706' : '#dc2626';
      const pctCls = f >= 95 ? 'surface-good' : f >= 80 ? 'surface-warn' : 'surface-bad';
      const tileState = f < 75 ? 'critical' : f < 90 ? 'warn' : '';
      const barWidth = Math.min(100, Math.round((st.capacity / Math.max(1, st.demand * 1.25)) * 100));
      const isSelected = uiState.selectedDemandDomainId === d.id;
      const icon = (Juris && Juris.DOMAIN_ICONS[d.id]) || '📌';
      const ownedSubs = Juris ? Juris.getOwnedSubs(state, org, d.id).length : 0;
      const handling = org.units.filter((u) => u.domains && u.domains.indexOf(d.id) !== -1).length;

      return `
        <div class="domain-tile ${tileState} ${isSelected ? 'selected' : ''}" data-action="select-demand-domain" data-domain-id="${esc(d.id)}" data-ctx-domain="${esc(d.id)}" data-tip="${esc(d.name)}：${esc(d.desc)}（処理 ${st.capacity} ／ 需要 ${st.demand}）">
          <div class="domain-tile-top">
            <span class="domain-tile-name">${icon} ${esc(d.shortName)}</span>
            <span class="domain-tile-pct ${pctCls}">${f}%</span>
          </div>
          <div class="domain-tile-bar">
            <div class="domain-tile-fill" style="width:${barWidth}%; background:${barColor};"></div>
            <div class="domain-tile-tick"></div>
          </div>
          <div class="domain-tile-meta">
            <span>${handling > 0 ? `${handling}係` : '<strong class="surface-bad">0係</strong>'}・所掌${ownedSubs}</span>
            <span>
              ${st.fiscalCount > 0 ? `<span class="mini-pill" style="background:#e0f2fe; color:#0369a1;" title="会計年度任用職員（定員外）">臨${st.fiscalCount}</span>` : ''}${st.budgetConstrained ? '<span class="mini-pill danger" title="人は足りているが事業予算不足で頭打ち">💸予算</span>' : ''}
              ${st.eventAddPct > 0 ? `<span class="mini-pill warn">+${st.eventAddPct}%${esc(st.eventTrend || '')}</span>` : ''}
              ${st.backlog >= 1 ? `<span class="mini-pill danger">残${Math.round(st.backlog)}</span>` : ''}
            </span>
          </div>
        </div>
      `;
    }).join('');

    const entDomList = org.tier !== 'ministry' && Data.ENTERPRISE_DOMAINS ? Data.ENTERPRISE_DOMAINS : [];
    const entStripHtml =
      entDomList.length > 0
        ? `
          <div class="ent-domain-strip">
            <div class="ent-domain-strip-head">
              <strong style="font-size:0.84rem; color:#0f766e;">🏭 地方公営企業 専用業務（特別会計・独立採算 5事業）</strong>
              <button type="button" class="btn btn-sm" data-action="open-enterprise-tab">🏭 公営企業会計で詳細管理</button>
            </div>
            <div class="ent-domain-tile-grid">
              ${entDomList
                .map((ed) => {
                  const est = (org.enterpriseDomainStats && org.enterpriseDomainStats[ed.id]) || {
                    demand: ed.baseDemand,
                    capacity: 0,
                    fulfillment: 0,
                    assignedUnits: 0
                  };
                  const active = est.assignedUnits > 0;
                  const f = est.fulfillment;
                  const barColor = !active ? '#94a3b8' : f >= 95 ? '#0d9488' : f >= 80 ? '#d97706' : '#dc2626';
                  const pctCls = !active ? '' : f >= 95 ? 'surface-good' : f >= 80 ? 'surface-warn' : 'surface-bad';
                  const barWidth = active ? Math.min(100, Math.round((est.capacity / Math.max(1, est.demand * 1.25)) * 100)) : 0;
                  const isSel = uiState.selectedDemandDomainId === ed.id;
                  return `
                    <div class="domain-tile ent-domain-tile ${active ? '' : 'inactive'} ${isSel ? 'selected' : ''}" data-action="select-demand-domain" data-domain-id="${esc(ed.id)}" data-tip="${esc(ed.name)}：${esc(ed.desc)}">
                      <div class="domain-tile-top">
                        <span class="domain-tile-name">${ed.icon} ${esc(ed.shortName)}</span>
                        <span class="domain-tile-pct ${pctCls}">${active ? `${f}%` : '未設置'}</span>
                      </div>
                      <div class="domain-tile-bar">
                        <div class="domain-tile-fill" style="width:${barWidth}%; background:${barColor};"></div>
                        <div class="domain-tile-tick"></div>
                      </div>
                      <div class="domain-tile-meta">
                        <span>${active ? `${est.assignedUnits}係・特別会計` : '0係（改編で設置可）'}</span>
                        <span>${active ? `${est.capacity}/${est.demand}` : `需要${est.demand}`}</span>
                      </div>
                    </div>
                  `;
                })
                .join('')}
            </div>
          </div>
        `
        : '';

    return `
      ${(() => {
        const af = org.affairsSummary || { regime: 'centralized', bottleneckMult: 1 };
        const regLabel =
          af.regime === 'centralized'
            ? '📎 庶務:集中型(+18%)'
            : af.regime === 'decentralized'
            ? `📎 庶務:分散型(${af.boostedDepts}部+7%)`
            : af.regime === 'hybrid'
            ? `📎 庶務:併用(集中+18%/現場+7%)`
            : '⚠️ 庶務係なし';
        const regCls = af.bottleneckMult < 0.98 ? 'danger' : 'good';
        return `
          <div style="display:flex; justify-content:space-between; align-items:center; gap:0.4rem; margin-bottom:0.5rem; flex-wrap:wrap;">
            <div style="display:flex; gap:0.35rem; align-items:center; flex-wrap:wrap;">
              <button type="button" class="btn btn-sm btn-primary" data-action="open-win" data-win-type="juris">🗺️ 所掌・移管</button><button type="button" class="btn btn-sm" data-action="open-reorg-for" data-reorg-tab="propose">💡 改編提案</button>
              <span class="mini-pill ${regCls}" data-tip="庶務・契約・経理の配置方式。総務・官房等に集約すると効率+18%、事業部局に分散配置すると同部局の事業係が+7%されます。">${regLabel}</span>
            </div>
            <button type="button" class="btn btn-sm" data-action="force-random-event">🎲 テスト時事</button>
          </div>
        `;
      })()}
      ${eventsHtml}
      <div class="domain-tile-grid">${tiles}</div>
      ${entStripHtml}
      ${renderDemandBreakdownPanel(state, org, uiState.selectedDemandDomainId)}
    `;
  }

  // ====== [5] 予算配分・統計グラフウィンドウ ======

  Panes.renderDemandBreakdownPanel = renderDemandBreakdownPanel;
  Panes.renderDemandWindowBody = renderDemandWindowBody;
})();
