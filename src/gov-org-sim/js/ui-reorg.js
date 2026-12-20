(function () {
  "use strict";
  const GovSim = (window.GovSim = window.GovSim || {});
  const Data = GovSim.Data;
  const Models = GovSim.Models;
  const Sim = GovSim.Sim;
  const Juris = GovSim.Juris;
  const Parliament = GovSim.Parliament;
  const UI = GovSim.UI;
  const { esc, uiState, ensureSelectedUnit, renderVisualUnitPicker } = UI;
  const Panes = (GovSim.UIPanes = GovSim.UIPanes || {});

  function renderPendingReorgsPanel(state, org) {
    Models.ensureOrgReorgState(org);
    const canEdit = !org.aiControlled;
    const nextInfo = Models.getNextReorgDateInfo(state.date, org);
    const plans = org.pendingReorgs || [];
    const totalPlannedCost = plans.reduce((acc, p) => acc + (p.cost || 0), 0);
    const emergencyExtra = nextInfo.isToday ? 0 : totalPlannedCost;
    const gainInfo = org.lastMonthlyReorgGain || (Sim.computeMonthlyReorgPointGain ? Sim.computeMonthlyReorgPointGain(org) : { total: 8 });
    const ptPct = Math.min(100, Math.round((org.reorgPoints / Math.max(1, org.reorgPointsCap)) * 100));

    const listHtml =
      plans.length === 0
        ? '<div style="color:#64748b; padding:0.35rem 0; font-size:0.84rem;">まだ改編案は登録されていません。下のフォームから改編案を積み上げると、次期定期改編日（<strong>' +
          esc(nextInfo.shortLabel) +
          '</strong>）に一斉発令されます。</div>'
        : `<div class="reorg-plan-list">${plans
            .map(
              (p, idx) => `
                <div class="reorg-plan-item">
                  <div style="flex:1; min-width:0;">
                    <strong>#${idx + 1}</strong> ${esc(p.summary)}
                    <span class="lvl-tag" style="margin-left:0.3rem; background:#dbeafe; color:#1e40af;">-${p.cost}Pt確保済</span>
                  </div>
                  <div style="display:flex; gap:0.25rem; flex-shrink:0;">
                    ${p.createdUnits && p.createdUnits.length > 0 ? `<button type="button" class="btn btn-sm btn-primary" data-action="select-planned-for-create" data-unit-id="${esc(p.createdUnits[0].id)}" ${!canEdit ? 'disabled' : ''} title="この新設/分割予定部署の下に課や係を続けて予約します">➕ 傘下に新設</button>` : ''}
                    <button type="button" class="btn btn-sm btn-danger" data-action="cancel-reorg-plan" data-plan-id="${esc(p.id)}" ${!canEdit ? 'disabled' : ''} title="取り消して行革ポイントを返還">✕ 取消</button>
                  </div>
                </div>
              `
            )
            .join('')}</div>`;

    const execBtnHtml =
      plans.length > 0
        ? nextInfo.isToday
          ? `<button type="button" class="btn btn-sm btn-primary" data-action="exec-pending-reorgs" ${!canEdit ? 'disabled' : ''}>🏛️ 本日の定期機構改革を一斉発令（追加 0Pt）</button>`
          : `<button type="button" class="btn btn-sm btn-primary" data-action="exec-pending-reorgs" ${!canEdit || org.reorgPoints < emergencyExtra ? 'disabled' : ''} title="定期発令日まで待てば定例割引（追加0Pt）。臨時即時発令は割増（+100%）がかかります">⚡ 臨時即時一斉発令（追加 ${emergencyExtra}Pt）</button>`
        : '';

    return `
      <div class="reorg-plan-box">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:0.5rem; flex-wrap:wrap;">
          <div data-tip="${esc(Data.HELP_TOOLTIPS.kpi_reorg_pts)}">
            <strong>⚡ 行革ポイント（改編Pt）：</strong>
            <strong style="color:#1d4ed8; font-size:1.02rem;">${org.reorgPoints} / ${org.reorgPointsCap} Pt</strong>
            <span style="color:#475569; font-size:0.8rem;">（毎月1日 +${gainInfo.total}Pt回復：基本${gainInfo.base || 5}＋世論${gainInfo.trustBonus || 0}＋総務${gainInfo.adminBonus || 0}${gainInfo.fiscalMod ? `＋財政${gainInfo.fiscalMod}` : ''}）</span>
          </div>
          <div style="display:flex; align-items:center; gap:0.3rem; flex-wrap:wrap;">
            <span style="font-size:0.8rem; color:#475569;">定期発令:</span>
            <button type="button" class="btn btn-sm ${org.reorgSchedule === 'april' ? 'btn-primary' : ''}" data-action="set-reorg-schedule" data-schedule="april" ${!canEdit ? 'disabled' : ''}>年1回（4月1日）</button>
            <button type="button" class="btn btn-sm ${org.reorgSchedule === 'april_october' ? 'btn-primary' : ''}" data-action="set-reorg-schedule" data-schedule="april_october" ${!canEdit ? 'disabled' : ''}>年2回（4月・10月）</button>
          </div>
        </div>
        <div class="progress-track" style="height:0.42rem; margin:0.35rem 0 0.45rem 0;">
          <div class="progress-fill" style="width:${ptPct}%; background:${org.reorgPoints >= 20 ? '#2563eb' : '#d97706'};"></div>
        </div>

        <div style="display:flex; justify-content:space-between; align-items:center; gap:0.5rem; flex-wrap:wrap;">
          <strong>📋 次期定期機構改革案（${plans.length}件・確保計 ${totalPlannedCost}Pt ／ 次回発令：${esc(nextInfo.fullLabel)}）</strong>
          <div style="display:flex; gap:0.35rem; flex-wrap:wrap;">
            <button type="button" class="btn btn-sm" data-action="open-org-compare" title="改編前（現行）と改編後（予想）の組織図を左右に並べて対照比較します">🪞 改編前後を比較</button>
            ${execBtnHtml}
            ${plans.length > 0 ? `<button type="button" class="btn btn-sm btn-danger" data-action="clear-reorg-plans" ${!canEdit ? 'disabled' : ''}>🗑️ 全取消</button>` : ''}
          </div>
        </div>
        ${listHtml}
      </div>
    `;
  }

  // ====== [2] 個別部署改編・分割・新設エディタ ======
  function renderReorgWindowBody(state, org) {
    Models.ensureOrgReorgState(org);
    ensureSelectedUnit(org);
    const unit = Models.getProjectedUnitById(org, uiState.selectedUnitId) || Models.getUnitById(org, org.rootUnitId);
    const isPlanned = Boolean(unit && unit.isPlanned);
    const isRoot = unit.parentId === null;
    const canEdit = !org.aiControlled;
    if (isPlanned && uiState.reorgTab !== 'create' && uiState.reorgTab !== 'propose') uiState.reorgTab = 'create';

    const unitTypeOptions = (selectedVal) =>
      Data.UNIT_TYPES.filter((t) => t.id !== 'root')
        .map((t) => `<option value="${esc(t.label)}" ${selectedVal === t.label ? 'selected' : ''}>${esc(t.label)}</option>`)
        .join('');

    function domainChecks(inputName, selectedList) {
      const set = {};
      (selectedList || []).forEach((d) => {
        set[d] = true;
      });
      const entList = Data.ENTERPRISE_DOMAINS || [];
      return `
        <div class="domain-check-grid">
          ${Data.DOMAINS.map(
            (d) => `
              <label class="domain-check-item">
                <input type="checkbox" name="${esc(inputName)}" value="${esc(d.id)}" ${set[d.id] ? 'checked' : ''}>
                <span>${esc(d.name)}</span>
              </label>
            `
          ).join('')}
        </div>
        ${
          entList.length > 0 && org.tier !== 'ministry'
            ? `
              <div class="ent-domain-check-block">
                <div class="ent-domain-check-title">🏭 地方公営企業 専用業務（特別会計・独立採算）</div>
                <div class="domain-check-grid">
                  ${entList
                    .map(
                      (ed) => `
                        <label class="domain-check-item enterprise-check-item" title="${esc(ed.desc)}">
                          <input type="checkbox" name="${esc(inputName)}" value="${esc(ed.id)}" ${set[ed.id] ? 'checked' : ''}>
                          <span>${ed.icon} ${esc(ed.name)}</span>
                        </label>
                      `
                    )
                    .join('')}
                </div>
              </div>
            `
            : ''
        }
      `;
    }

    let formHtml = '';
    const tab = uiState.reorgTab;

    if (tab === 'edit') {
      const isPreset = Data.UNIT_TYPES.some((t) => t.label === unit.unitType);
      formHtml = `
        <div class="form-group">
          <label class="form-label">部署名</label>
          <input type="text" class="form-input" id="reorg-edit-name" value="${esc(unit.name)}">
        </div>
        ${
          !isRoot
            ? `
              <div style="display:grid; grid-template-columns:1fr 1fr 100px; gap:6px;">
                <div class="form-group">
                  <label class="form-label">部署区分</label>
                  <select class="form-select" id="reorg-edit-type">${unitTypeOptions(unit.unitType)}</select>
                </div>
                <div class="form-group">
                  <label class="form-label">独自区分名（任意）</label>
                  <input type="text" class="form-input" id="reorg-edit-custom-type" value="${isPreset ? '' : esc(unit.unitType)}" placeholder="例: 対策群">
                </div>
                <div class="form-group">
                  <label class="form-label">直属定員(係は4〜6推奨)</label>
                  <input type="number" class="form-input" id="reorg-edit-quota" value="${unit.quota || 0}" min="0" max="50">
                </div>
              </div>
              <div class="form-group">
                <label class="form-label">所掌する行政分野（末端の係・班に設定）</label>
                ${domainChecks('reorg-edit-domain', unit.domains)}
              </div>
              ${(() => {
                if (!GovSim.GeoMap) return '';
                const layer = GovSim.GeoMap.getMapLayerForOrg(state, org);
                if (!layer || !Array.isArray(layer.zones)) return '';
                const opts = ['<option value="">本庁（全域統括・地域指定なし）</option>']
                  .concat(
                    layer.zones.map(
                      (z) =>
                        `<option value="${esc(z.id)}" ${unit.regionId === z.id ? 'selected' : ''}>${z.isHq ? '★ ' : '📍 '}${esc(z.name)}（人口${Math.round((z.population || 0) / 1000) / 10}万）</option>`
                    )
                  )
                  .join('');
                return `
                  <div class="form-group">
                    <label class="form-label">所管地域（地方機関・出先機関として配置する場合に選択）</label>
                    <select class="form-select" id="reorg-edit-region">${opts}</select>
                  </div>
                `;
              })()}
            `
            : ''
        }
        <div class="form-group">
          <label class="form-label">独自の事務分掌条文（1行に1項目入力すると部署実態パネルに表示されます）</label>
          <textarea class="form-textarea" rows="2" id="reorg-edit-duties" placeholder="例：市長特命の新庁舎建設プロジェクトに関すること。">${esc((unit.customDuties || []).join('\n'))}</textarea>
        </div>
        <div class="form-group">
          <label class="form-label">改編理由メモ（年表・沿革に記録）</label>
          <input type="text" class="form-input" id="reorg-edit-memo" placeholder="例：DX推進体制強化に伴う改組">
        </div>
        <button class="btn btn-primary" data-action="exec-edit-unit" ${!canEdit ? 'disabled' : ''}>📋 改編案に登録（定例 2Pt ／ 分掌のみ 1Pt）</button>
      `;
    } else if (tab === 'create') {
      const parentRole = Models.getUnitRoleLevel ? Models.getUnitRoleLevel(org, unit) : unit.parentId === null ? 'top' : 'division';
      const smartDefaultType = parentRole === 'top' ? '部' : parentRole === 'bureau' || parentRole === 'dept' ? '課' : '係';
      const chosenType = uiState.lastCreateUnitType || smartDefaultType;
      const chosenMeta = Data.getUnitTypeMeta(chosenType);
      const defaultQuotaVal =
        uiState.lastCreateQuota !== null && uiState.lastCreateQuota !== undefined
          ? uiState.lastCreateQuota
          : chosenMeta.roleLevel === 'section'
          ? 5
          : 3;
      formHtml = `
        <p class="hint-text">
          「<strong>${esc(unit.name)}（${esc(unit.unitType)}）</strong>」の直下に新部署を設置する案を登録します（定例消費：係・班 4Pt ／ 課・室 7Pt ／ 局・部 10Pt）。連続登録時は選んだ区分（例：課）がそのまま保持されます。
        </p>
        <div style="display:grid; grid-template-columns:1fr 1fr 90px; gap:6px;">
          <div class="form-group">
            <label class="form-label">新設区分（連続保持）</label>
            <select class="form-select" id="reorg-create-type" data-action-change="remember-create-type">${unitTypeOptions(chosenType)}</select>
          </div>
          <div class="form-group">
            <label class="form-label">独自区分名（任意）</label>
            <input type="text" class="form-input" id="reorg-create-custom-type" placeholder="例: 特命チーム">
          </div>
          <div class="form-group">
            <label class="form-label">定員(名)</label>
            <input type="number" class="form-input" id="reorg-create-quota" value="${esc(defaultQuotaVal)}" min="0" max="30">
          </div>
        </div>
        <div class="form-group">
          <label class="form-label">新設する部署名</label>
          <input type="text" class="form-input" id="reorg-create-name" placeholder="例: 防疫企画係、税務局、DX推進室...">
        </div>
        <div class="form-group">
          <label class="form-label">所掌業務（中間統括部課なら未選択でOK）</label>
          ${domainChecks('reorg-create-domain', [])}
        </div>
        ${(() => {
          if (!GovSim.GeoMap) return '';
          const layer = GovSim.GeoMap.getMapLayerForOrg(state, org);
          if (!layer || !Array.isArray(layer.zones)) return '';
          const opts = ['<option value="">本庁（地域指定なし）</option>']
            .concat(
              layer.zones.map(
                (z) =>
                  `<option value="${esc(z.id)}">${z.isHq ? '★ ' : '📍 '}${esc(z.name)}（人口${Math.round((z.population || 0) / 1000) / 10}万）</option>`
              )
            )
            .join('');
          return `
            <div class="form-group">
              <label class="form-label">所管地域（地方機関・出先機関として設置する場合に選択）</label>
              <select class="form-select" id="reorg-create-region">${opts}</select>
            </div>
          `;
        })()}
        <div class="form-group">
          <label class="form-label">改編理由メモ</label>
          <input type="text" class="form-input" id="reorg-create-memo" placeholder="例：感染症拡大に対応する専門係の増設">
        </div>
        <button class="btn btn-primary" data-action="exec-create-unit" ${!canEdit ? 'disabled' : ''}>📋 新設案を登録（定例 4〜10Pt）</button>
      `;
    } else if (tab === 'split') {
      if (isRoot) {
        formHtml = '<div style="color:#64748b; padding:12px;">最上位機関自体は分割できません。</div>';
      } else {
        const curDomains = unit.domains || [];
        const domHalfA = curDomains.length > 1 ? curDomains.slice(0, Math.ceil(curDomains.length / 2)) : curDomains;
        const domHalfB = curDomains.length > 1 ? curDomains.slice(Math.ceil(curDomains.length / 2)) : curDomains;
        const qA = Math.max(2, Math.ceil((unit.quota || 5) / 2));
        const qB = Math.max(2, Math.floor((unit.quota || 5) / 2));
        const childUnits = Models.getChildrenUnits(org, unit.id);
        const baseClean = unit.name.replace(/(係|班|課|室|部|局)$/, '');

        // 移管先ピッカー・フィルター切替時に入力中の係名・設定が消えないようドラフトを復元
        const draft = uiState.splitFormDraft && uiState.splitFormDraft.unitId === unit.id ? uiState.splitFormDraft : null;
        const nameAVal = draft && draft.nameA !== undefined ? draft.nameA : baseClean + '第一' + unit.unitType;
        const nameBVal = draft && draft.nameB !== undefined ? draft.nameB : baseClean + '第二' + unit.unitType;
        const typeAVal = draft && draft.typeA ? draft.typeA : unit.unitType;
        const typeBVal = draft && draft.typeB ? draft.typeB : unit.unitType;
        const qAVal = draft && draft.quotaA !== undefined ? draft.quotaA : qA;
        const qBVal = draft && draft.quotaB !== undefined ? draft.quotaB : qB;
        const domAVal = draft && Array.isArray(draft.domA) ? draft.domA : domHalfA;
        const domBVal = draft && Array.isArray(draft.domB) ? draft.domB : domHalfB;
        const moveChildSet = draft && Array.isArray(draft.moveChildren)
          ? draft.moveChildren.reduce((m, id) => { m[id] = true; return m; }, {})
          : null;
        const memoVal = draft && draft.memo !== undefined ? draft.memo : '';

        formHtml = `
          <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">
            <div style="border:1px solid #cbd5e1; border-radius:6px; padding:7px; background:#f8fafc;">
              <strong style="color:#1d4ed8; font-size:0.88rem;">🅰️ 分割後A（存続・改称側）</strong>
              <input type="text" class="form-input" id="split-name-a" value="${esc(nameAVal)}" style="margin:4px 0;">
              <div style="display:flex; gap:4px; margin-bottom:5px;">
                <select class="form-select" id="split-type-a">${unitTypeOptions(typeAVal)}</select>
                <input type="number" class="form-input" id="split-quota-a" value="${esc(qAVal)}" min="1" max="30" style="width:70px;">
              </div>
              ${domainChecks('split-dom-a', domAVal)}
            </div>

            <div style="border:1px solid #93c5fd; border-radius:6px; padding:7px; background:#eff6ff;">
              <strong style="color:#047857; font-size:0.88rem;">🅱️ 分割後B（分離新設側）</strong>
              <input type="text" class="form-input" id="split-name-b" value="${esc(nameBVal)}" style="margin:4px 0;">
              <div style="display:flex; gap:4px; margin-bottom:5px;">
                <select class="form-select" id="split-type-b">${unitTypeOptions(typeBVal)}</select>
                <input type="number" class="form-input" id="split-quota-b" value="${esc(qBVal)}" min="1" max="30" style="width:70px;">
              </div>
              ${domainChecks('split-dom-b', domBVal)}
            </div>
          </div>

          ${
            childUnits.length > 0
              ? `
                <div class="form-group" style="margin-top:6px;">
                  <label class="form-label">傘下子部署のうちB側へ移管する部署</label>
                  <div style="display:flex; gap:6px; flex-wrap:wrap;">
                    ${childUnits
                      .map(
                        (ch, idx) => {
                          const isChk = moveChildSet ? Boolean(moveChildSet[ch.id]) : idx >= Math.ceil(childUnits.length / 2);
                          return `<label class="domain-check-item"><input type="checkbox" name="split-move-child" value="${esc(ch.id)}" ${isChk ? 'checked' : ''}><span>${esc(ch.name)}</span></label>`;
                        }
                      )
                      .join('')}
                  </div>
                </div>
              `
              : ''
          }
          <div class="form-group" style="margin-top:8px;">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; flex-wrap:wrap; margin-bottom:4px;">
              <label class="form-label" style="margin:0;">🅱️ 分割後B側の移管先所属（別部・別課・所への直接移管可／入力内容は保持されます）</label>
              <div style="display:flex; gap:4px;">
                <button type="button" class="btn btn-sm ${!uiState.pickedSplitParentBId || uiState.pickedSplitParentBId === unit.parentId ? 'btn-primary' : ''}" data-action="pick-split-parent-b" data-unit-id="${esc(unit.parentId)}">元の親と同じ</button>
                <button type="button" class="btn btn-sm ${uiState.pickedSplitParentBId === unit.id ? 'btn-primary' : ''}" data-action="pick-split-parent-b" data-unit-id="${esc(unit.id)}">A側の直下</button>
              </div>
            </div>
            ${renderVisualUnitPicker(org, {
              pickedId: uiState.pickedSplitParentBId || unit.parentId,
              excludeIds: Models.getDescendantUnitIds(org, unit.id),
              includePlanned: true,
              actionName: 'pick-split-parent-b',
              maxHeight: 230
            })}
          </div>
          <input type="text" class="form-input" id="split-memo" value="${esc(memoVal)}" placeholder="分割理由メモ（任意）" style="margin-bottom:8px;">
          <button class="btn btn-primary" data-action="exec-split-unit" ${!canEdit ? 'disabled' : ''}>📋 2分割案を登録（定例 5Pt ／ 別組織移管 6Pt）</button>
        `;
      }
    } else if (tab === 'move') {
      if (isRoot) {
        formHtml = '<div style="color:#64748b; padding:12px;">最上位機関自体は移管できません。</div>';
      } else {
        const exclude = [unit.id].concat(Models.getDescendantUnitIds(org, unit.id));
        if (!uiState.pickedMoveParentId || exclude.indexOf(uiState.pickedMoveParentId) !== -1) {
          uiState.pickedMoveParentId = unit.parentId;
        }
        const pickedDest = Models.getProjectedUnitById(org, uiState.pickedMoveParentId);
        formHtml = `
          <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; flex-wrap:wrap; margin-bottom:6px; font-size:0.86rem;">
            <div><strong>📦 別の部・課・所へ所属移管（移動）</strong>：選択中の移管先 → <strong style="color:#1d4ed8;">${pickedDest ? esc(pickedDest.name) : '未選択'}</strong></div>
            <button type="button" class="btn btn-sm" data-action="open-win" data-win-type="org_editor">🧭 D&D構造エディタで移管・並替</button>
          </div>
          ${renderVisualUnitPicker(org, { pickedId: uiState.pickedMoveParentId, excludeIds: exclude, includePlanned: true, actionName: 'pick-move-parent', maxHeight: 340 })}
          <input type="text" class="form-input" id="reorg-move-memo" value="${esc(uiState.moveFormMemo || '')}" placeholder="移管理由メモ（任意）" style="margin:8px 0;">
          <button class="btn btn-primary" data-action="exec-move-unit" ${!canEdit ? 'disabled' : ''}>📋 所属移管案を登録（定例 3Pt）</button>
        `;
      }
    } else if (tab === 'merge') {
      if (isRoot) {
        formHtml = '<div style="color:#64748b; padding:12px;">最上位機関自体は統合できません。</div>';
      } else {
        const exclude = [org.rootUnitId, unit.id].concat(Models.getDescendantUnitIds(org, unit.id));
        org.units.forEach((u) => {
          if (Models.getDescendantUnitIds(org, u.id).indexOf(unit.id) !== -1) exclude.push(u.id);
        });
        formHtml = `
          ${renderVisualUnitPicker(org, { pickedId: uiState.pickedMergeTargetId, excludeIds: exclude, disallowRoot: true, actionName: 'pick-merge-target', maxHeight: 260 })}
          <div style="display:grid; grid-template-columns:2fr 1fr; gap:6px; margin-top:6px;">
            <input type="text" class="form-input" id="reorg-merge-name" value="${esc(unit.name)}" placeholder="統合後の名称">
            <select class="form-select" id="reorg-merge-type">${unitTypeOptions(unit.unitType)}</select>
          </div>
          <input type="text" class="form-input" id="reorg-merge-memo" placeholder="統合理由メモ（任意）" style="margin:6px 0;">
          <button class="btn btn-primary" data-action="exec-merge-unit" ${!canEdit || !uiState.pickedMergeTargetId ? 'disabled' : ''}>📋 統合案を登録（定例 4Pt）</button>
        `;
      }
    } else if (tab === 'propose') {
      const props = Models.generateReorgProposals ? Models.generateReorgProposals(state, org) : [];
      uiState.cachedProposals = props;
      formHtml =
        props.length === 0
          ? '<div style="padding:14px; text-align:center; color:#059669; font-weight:700;">✅ 現在の組織体制に大きなボトルネックは見当たりません。</div>'
          : props
              .map((pr, idx) => {
                const bCls = pr.priority === 'critical' ? 'danger' : pr.priority === 'warn' ? 'warn' : 'good';
                const btnLabel =
                  pr.actionType === 'queue_reorg'
                    ? `📋 案に登録 (−${pr.cost}Pt)`
                    : pr.actionType === 'hire_fiscal'
                    ? `🕒 今すぐ${pr.count || 3}名任用 (0Pt)`
                    : '🏛️ 議会・予算を開く';
                return `
                  <div style="border:1px solid #cbd5e1; border-left:4px solid ${pr.priority === 'critical' ? '#dc2626' : pr.priority === 'warn' ? '#d97706' : '#059669'}; border-radius:6px; padding:7px 9px; margin-bottom:6px; background:#fff; display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
                    <div style="flex:1; min-width:14rem;">
                      <div style="display:flex; align-items:center; gap:5px; flex-wrap:wrap;">
                        <span class="mini-pill ${bCls}">${esc(pr.badge)}</span>
                        <strong style="font-size:0.88rem;">${esc(pr.title)}</strong>
                      </div>
                      <div style="font-size:0.78rem; color:#475569; margin-top:2px;">${esc(pr.reason)}</div>
                    </div>
                    <button type="button" class="btn btn-sm btn-primary" data-action="apply-reorg-proposal" data-prop-idx="${idx}" ${!canEdit && pr.actionType !== 'open_parliament' ? 'disabled' : ''}>${btnLabel}</button>
                  </div>
                `;
              })
              .join('');
    } else {
      if (isRoot) {
        formHtml = '<div style="color:#64748b; padding:12px;">最上位機関自体は廃止できません。</div>';
      } else {
        const agg = Models.getUnitAggregate(org, unit.id);
        formHtml = `
          <div style="background:#fef2f2; border:1px solid #fca5a5; border-radius:6px; padding:9px; margin-bottom:8px; font-size:0.92rem;">
            「<strong>${esc(unit.name)}</strong>」（傘下計 ${agg.headcount}名）の廃止案を登録します。発令時に所属職員は解雇されず他部署または待機枠へ移ります。
          </div>
          <input type="text" class="form-input" id="reorg-abolish-memo" placeholder="廃止理由メモ（任意）" style="margin-bottom:8px;">
          <button class="btn btn-danger" data-action="exec-abolish-unit" ${!canEdit ? 'disabled' : ''}>📋 廃止案を登録（定例 2Pt）</button>
        `;
      }
    }

    return `
      ${renderPendingReorgsPanel(state, org)}
      <div style="font-size:0.88rem; margin-bottom:7px; padding:5px 8px; background:${isPlanned ? '#f0f9ff' : '#eff6ff'}; border-radius:5px; border:1px ${isPlanned ? 'dashed #0ea5e9' : 'solid #bfdbfe'};">
        対象：${isPlanned ? '<span class="planned-new-chip" style="margin-right:4px;">🆕発令予定</span>' : ''}<strong>[${esc(unit.unitType)}] ${esc(isPlanned ? unit.name : Models.getUnitPathNames(org, unit.id))}</strong>
        ${isPlanned ? '<div style="font-size:0.78rem; color:#0369a1; margin-top:2px;">この発令予定部署の直下に課や係を続けて予約できます（親案と一緒に4月発令されます）。</div>' : ''}
      </div>
      <div class="sub-tabs">
        <button class="btn btn-sm ${tab === 'propose' ? 'btn-primary' : ''}" data-action="set-reorg-tab" data-tab="propose">💡 現状提案</button>
        <button class="btn btn-sm ${tab === 'edit' ? 'btn-primary' : ''}" data-action="set-reorg-tab" data-tab="edit" ${isPlanned ? 'disabled' : ''}>✏️ 編集(2Pt)</button>
        <button class="btn btn-sm ${tab === 'create' ? 'btn-primary' : ''}" data-action="set-reorg-tab" data-tab="create">➕ 新設(4〜10Pt)</button>
        <button class="btn btn-sm ${tab === 'split' ? 'btn-primary' : ''}" data-action="set-reorg-tab" data-tab="split" ${isPlanned ? 'disabled' : ''}>✂️ 2分割(5Pt)</button>
        <button class="btn btn-sm ${tab === 'move' ? 'btn-primary' : ''}" data-action="set-reorg-tab" data-tab="move" ${isPlanned ? 'disabled' : ''}>📦 所属移管(3Pt)</button>
        <button class="btn btn-sm ${tab === 'merge' ? 'btn-primary' : ''}" data-action="set-reorg-tab" data-tab="merge" ${isPlanned ? 'disabled' : ''}>🔗 統合(4Pt)</button>
        <button class="btn btn-sm ${tab === 'abolish' ? 'btn-primary' : ''}" data-action="set-reorg-tab" data-tab="abolish" ${isPlanned ? 'disabled' : ''}>🗑️ 廃止(2Pt)</button>
      </div>
      ${formHtml}
    `;
  }

  // ====== [3] 一括組織改編ウィンドウ（係→班一括改組、一括改称、一律定数査定） ======
  function renderBulkWindowBody(state, org) {
    Models.ensureOrgReorgState(org);
    const canEdit = !org.aiControlled;
    const mode = uiState.bulkMode;
    const majorUnits = org.units.filter((u) => u.parentId !== null && Models.getChildrenUnits(org, u.id).length > 0);
    const scopeOpts =
      `<option value="all" ${uiState.bulkScopeId === 'all' ? 'selected' : ''}>🏢 全庁すべての部署を対象にする</option>` +
      majorUnits
        .map(
          (u) =>
            `<option value="${esc(u.id)}" ${uiState.bulkScopeId === u.id ? 'selected' : ''}>[${esc(u.unitType)}] ${esc(Models.getUnitPathNames(org, u.id))} の傘下のみ</option>`
        )
        .join('');

    // 現存する区分一覧を集計
    const existingTypes = {};
    org.units.forEach((u) => {
      if (u.parentId !== null) existingTypes[u.unitType] = (existingTypes[u.unitType] || 0) + 1;
    });
    const fromTypeOpts = Object.keys(existingTypes)
      .map((t) => `<option value="${esc(t)}">${esc(t)}（現在 ${existingTypes[t]} 部署）</option>`)
      .join('');
    const toTypeOpts = Data.UNIT_TYPES.filter((t) => t.id !== 'root')
      .map((t) => `<option value="${esc(t.label)}" ${t.label === '班' ? 'selected' : ''}>${esc(t.label)}</option>`)
      .join('');

    let bodyHtml = '';
    if (mode === 'convert_type') {
      bodyHtml = `
        <p class="hint-text">
          例：全庁または特定部局のすべての<strong>「係」を「班」や「グループ」に一括改組</strong>する案を登録します（消費：規模に応じ 7〜18Pt）。
        </p>
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">
          <div class="form-group">
            <label class="form-label">変換元の組織区分</label>
            <select class="form-select" id="bulk-from-type">${fromTypeOpts}</select>
          </div>
          <div class="form-group">
            <label class="form-label">変換先の組織区分</label>
            <select class="form-select" id="bulk-to-type">${toTypeOpts}</select>
          </div>
        </div>
        <div class="form-group">
          <label class="form-label">または独自の変換先区分名を入力（空欄なら上の選択を使用）</label>
          <input type="text" class="form-input" id="bulk-custom-to-type" placeholder="例: チーム、ユニット、担当...">
        </div>
        <label style="font-size:0.92rem; display:flex; align-items:center; gap:6px; margin-bottom:10px; cursor:pointer;">
          <input type="checkbox" id="bulk-replace-suffix" checked>
          部署名の末尾も一括置換する（例：「道路計画係」→「道路計画班」）
        </label>
        <input type="text" class="form-input" id="bulk-memo" placeholder="改革理由メモ（例：全庁フラット化・グループ制導入改革）" style="margin-bottom:10px;">
        <button class="btn btn-primary" data-action="exec-bulk-reorg" ${!canEdit ? 'disabled' : ''}>📋 一括改組案を定期改編に登録（7〜18Pt）</button>
      `;
    } else if (mode === 'rename_keyword') {
      bodyHtml = `
        <p class="hint-text">
          対象範囲内の部署名に含まれるキーワードを一括置換する案を登録します（例：「電算」→「デジタル」、「情報」→「DX」等／消費 7〜18Pt）。
        </p>
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">
          <div class="form-group">
            <label class="form-label">検索キーワード（置換前）</label>
            <input type="text" class="form-input" id="bulk-find-str" placeholder="例: 情報">
          </div>
          <div class="form-group">
            <label class="form-label">新しい語句（置換後）</label>
            <input type="text" class="form-input" id="bulk-replace-str" placeholder="例: DX">
          </div>
        </div>
        <input type="text" class="form-input" id="bulk-memo" placeholder="改称理由メモ（任意）" style="margin-bottom:10px;">
        <button class="btn btn-primary" data-action="exec-bulk-reorg" ${!canEdit ? 'disabled' : ''}>📋 一括改称案を定期改編に登録（7〜18Pt）</button>
      `;
    } else {
      bodyHtml = `
        <p class="hint-text">
          対象範囲内のすべての実働部署（係・班など）の定員枠を一律増減査定する案を登録します（下限2名〜上限15名／消費 7〜18Pt）。
        </p>
        <div class="form-group">
          <label class="form-label">実働1部署あたりの定員増減数</label>
          <select class="form-select" id="bulk-quota-delta">
            <option value="-2">一律 -2名（抜本スリム化）</option>
            <option value="-1" selected>一律 -1名（行革シーリング削減）</option>
            <option value="1">一律 +1名（現場体制の一斉強化）</option>
            <option value="2">一律 +2名（大幅増員）</option>
          </select>
        </div>
        <input type="text" class="form-input" id="bulk-memo" placeholder="定数査定メモ（例：行革大綱に基づく一律定数見直し）" style="margin-bottom:10px;">
        <button class="btn btn-primary" data-action="exec-bulk-reorg" ${!canEdit ? 'disabled' : ''}>📋 一括定数査定案を定期改編に登録（7〜18Pt）</button>
      `;
    }

    return `
      ${renderPendingReorgsPanel(state, org)}
      <div class="form-group">
        <label class="form-label">🎯 一括改編を適用する範囲</label>
        <select class="form-select" id="bulk-scope-select">${scopeOpts}</select>
      </div>
      <div class="sub-tabs">
        <button class="btn btn-sm ${mode === 'convert_type' ? 'btn-primary' : ''}" data-action="set-bulk-mode" data-mode="convert_type">① 区分一括改組(係→班等)</button>
        <button class="btn btn-sm ${mode === 'rename_keyword' ? 'btn-primary' : ''}" data-action="set-bulk-mode" data-mode="rename_keyword">② 名称語句の一括置換</button>
        <button class="btn btn-sm ${mode === 'adjust_quota' ? 'btn-primary' : ''}" data-action="set-bulk-mode" data-mode="adjust_quota">③ 定員の一律±査定</button>
      </div>
      ${bodyHtml}
    `;
  }

  // ====== [3.5] 所掌・権限マップ（国・県・市・公社の業務分担 ＆ 業務移管・権限移譲） ======

  Panes.renderPendingReorgsPanel = renderPendingReorgsPanel;
  Panes.renderReorgWindowBody = renderReorgWindowBody;
  Panes.renderBulkWindowBody = renderBulkWindowBody;
})();
