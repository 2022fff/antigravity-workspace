(function () {
  'use strict';

  // ====== v1.3 改編前 ⇄ 改編後 対照シームレスD&D編集ワークベンチ ＆ 単一ツリー編集 ======
  const GovSim = (window.GovSim = window.GovSim || {});
  const Data = GovSim.Data;
  const Models = GovSim.Models;
  const UI = GovSim.UI;
  const { esc, uiState } = UI;
  const Panes = (GovSim.UIPanes = GovSim.UIPanes || {});

  function unitTypeOptions(selected) {
    return Data.UNIT_TYPES.filter((u) => u.id !== 'root')
      .map((u) => `<option value="${esc(u.label)}" ${u.label === selected ? 'selected' : ''}>${esc(u.label)}</option>`)
      .join('');
  }

  function renderFilterToolbar(org, canEdit, isCompare) {
    const topUnits = Models.getChildrenUnits(org, org.rootUnitId);
    const deptFilter = uiState.editorDeptFilter || 'all';
    const divFilter = uiState.editorDivFilter || 'all';
    const onlyChanges = Boolean(uiState.editorCompareOnlyChanges);

    const divCandidates = [];
    topUnits.forEach((tu) => {
      if (deptFilter !== 'all' && tu.id !== deptFilter) return;
      const ch = Models.getProjectedChildrenUnits ? Models.getProjectedChildrenUnits(org, tu.id) : Models.getChildrenUnits(org, tu.id);
      ch.forEach((c) => {
        const subCh = Models.getProjectedChildrenUnits ? Models.getProjectedChildrenUnits(org, c.id) : Models.getChildrenUnits(org, c.id);
        if (subCh.length > 0 || /課|室|所|事務所|センター|局|事務局/.test(c.unitType)) {
          divCandidates.push({ unit: c, deptName: tu.name });
        }
      });
    });

    const deptPills =
      `<button type="button" class="btn btn-sm ${deptFilter === 'all' ? 'btn-primary' : ''}" data-action="editor-set-dept" data-dept="all">全庁</button>` +
      topUnits
        .map(
          (tu) =>
            `<button type="button" class="btn btn-sm ${deptFilter === tu.id ? 'btn-primary' : ''}" data-action="editor-set-dept" data-dept="${esc(tu.id)}">${esc(tu.name)}</button>`
        )
        .join('');

    const divSelectHtml =
      divCandidates.length > 0
        ? `
          <select class="form-select" id="editor-div-select" data-action-change="editor-set-div" style="max-width:15rem; padding:0.2rem 0.45rem; font-size:0.82rem;">
            <option value="all" ${divFilter === 'all' ? 'selected' : ''}>📂 課・所：すべて (${divCandidates.length})</option>
            ${divCandidates
              .map(
                (it) =>
                  `<option value="${esc(it.unit.id)}" ${divFilter === it.unit.id ? 'selected' : ''}>${deptFilter === 'all' ? `[${esc(it.deptName)}] ` : ''}${esc(it.unit.name)}</option>`
              )
              .join('')}
          </select>
        `
        : '';

    return `
      <div style="display:flex; flex-direction:column; gap:5px; margin-bottom:0.5rem; background:#f8fafc; border:1px solid #cbd5e1; border-radius:6px; padding:6px 8px;">
        <div style="display:flex; gap:5px; align-items:center; flex-wrap:wrap; justify-content:space-between;">
          <div style="display:flex; gap:5px; align-items:center; flex-wrap:wrap;">
            <input type="text" class="form-input" id="editor-search-input" style="width:12.5rem; padding:0.22rem 0.5rem; font-size:0.82rem;" placeholder="🔍 部署名で絞り込み..." value="${esc(uiState.editorSearch || '')}">
            ${divSelectHtml}
            ${isCompare ? `
              <label style="display:flex; align-items:center; gap:4px; font-size:0.82rem; font-weight:700; cursor:pointer; color:#1d4ed8; margin-left:4px;">
                <input type="checkbox" data-action="editor-toggle-only-changes" ${onlyChanges ? 'checked' : ''}>🔍 変更箇所のみ
              </label>
            ` : ''}
          </div>
          <div style="display:flex; gap:4px; flex-wrap:wrap;">
            <button type="button" class="btn btn-sm" data-action="editor-collapse-divisions">課・所まで表示</button>
            <button type="button" class="btn btn-sm" data-action="editor-expand-all">全階層を展開</button>
          </div>
        </div>
        <div style="display:flex; gap:3px; flex-wrap:wrap;">
          ${deptPills}
        </div>
      </div>
    `;
  }

  // ====== シームレス対照D&D編集モード（左：改編前現行 ／ 右：改編後予想図を直接D&D＆連続追加・廃止！） ======
  function renderCompareModeBody(state, org, canEdit) {
    const preview = Models.buildProjectedPreviewTree ? Models.buildProjectedPreviewTree(org) : null;
    if (!preview) return '<div class="empty-msg">改編比較データが生成できませんでした。</div>';

    const onlyChanges = Boolean(uiState.editorCompareOnlyChanges);
    const deptFilter = uiState.editorDeptFilter || 'all';
    const divFilter = uiState.editorDivFilter || 'all';
    const search = (uiState.editorSearch || '').trim().toLowerCase();
    const ds = preview.diffStats;
    const fmtDelta = (d) => (d === 0 ? '±0' : d > 0 ? `+${d}` : `${d}`);
    const deltaCol = (d) => (d > 0 ? '#059669' : d < 0 ? '#dc2626' : '#64748b');

    // クイック連続新設バーの親部署と記憶済み区分を決定
    const afterById = {};
    preview.afterUnits.forEach((u) => { afterById[u.id] = u; });
    let quickParent =
      (uiState.quickCreateParentId && afterById[uiState.quickCreateParentId]) ||
      (uiState.selectedUnitId && afterById[uiState.selectedUnitId]) ||
      afterById[org.rootUnitId];
    if (!quickParent) quickParent = preview.afterUnits[0];
    if (quickParent) uiState.quickCreateParentId = quickParent.id;

    const pMeta = quickParent ? Data.getUnitTypeMeta(quickParent.unitType) : { roleLevel: 'top' };
    const smartDefType =
      !quickParent || quickParent.parentId === null
        ? '部'
        : pMeta.roleLevel === 'bureau' || pMeta.roleLevel === 'dept'
        ? '課'
        : '係';
    const chosenType = uiState.lastCreateUnitType || smartDefType;
    const chosenMeta = Data.getUnitTypeMeta(chosenType);
    const chosenQuota =
      uiState.lastCreateQuota !== null && uiState.lastCreateQuota !== undefined
        ? uiState.lastCreateQuota
        : chosenMeta.roleLevel === 'section'
        ? 5
        : 3;

    const tagMeta = {
      abolish: { label: '🗑️廃止予定', cls: 'cmp-tag-del' },
      moved_out: { label: '📤移管元', cls: 'cmp-tag-move' },
      split_src: { label: '✂️分割元', cls: 'cmp-tag-split' },
      merged_away: { label: '🔗統合吸収', cls: 'cmp-tag-del' },
      edited: { label: '✏️改定', cls: 'cmp-tag-edit' },
      new: { label: '🆕新設', cls: 'cmp-tag-add' },
      split_a: { label: '✂️分割A', cls: 'cmp-tag-split' },
      split_b: { label: '✂️分割新設B', cls: 'cmp-tag-add' },
      moved_in: { label: '📥移管先', cls: 'cmp-tag-move' },
      merged: { label: '🔗統合後', cls: 'cmp-tag-edit' },
      bulk: { label: '🔄一括改編', cls: 'cmp-tag-edit' }
    };

    function buildTreeHtml(unitList, side) {
      const byId = {};
      const childrenByParent = {};
      unitList.forEach((u) => {
        byId[u.id] = u;
        const pKey = u.parentId || '__root__';
        if (!childrenByParent[pKey]) childrenByParent[pKey] = [];
        childrenByParent[pKey].push(u);
      });
      Object.keys(childrenByParent).forEach((k) => {
        childrenByParent[k].sort((a, b) => (a.sortOrder || 9999) - (b.sortOrder || 9999));
      });

      function hasChangedInSubtree(uId) {
        const u = byId[uId];
        if (!u) return false;
        if (side === 'before' && preview.beforeTags[u.id]) return true;
        if (side === 'after' && u.afterTag) return true;
        const ch = childrenByParent[u.id] || [];
        return ch.some((c) => hasChangedInSubtree(c.id));
      }

      function matchesSearchInSubtree(uId) {
        const u = byId[uId];
        if (!u) return false;
        if (!search) return true;
        if (u.name.toLowerCase().indexOf(search) !== -1 || u.unitType.toLowerCase().indexOf(search) !== -1) return true;
        return (childrenByParent[u.id] || []).some((c) => matchesSearchInSubtree(c.id));
      }

      function hasTargetInSubtree(uId, targetId) {
        if (uId === targetId) return true;
        return (childrenByParent[uId] || []).some((c) => hasTargetInSubtree(c.id, targetId));
      }

      function walk(uId, depth, topAncestorId, divAncestorId) {
        const u = byId[uId];
        if (!u) return '';
        const isRoot = u.parentId === null;
        if (!isRoot && deptFilter !== 'all' && topAncestorId !== deptFilter) return '';
        if (!isRoot && divFilter !== 'all') {
          const isAncestor = hasTargetInSubtree(u.id, divFilter);
          const isInside = u.id === divFilter || divAncestorId === divFilter;
          if (!isAncestor && !isInside) return '';
        }
        if (!isRoot && search && !matchesSearchInSubtree(u.id)) return '';
        if (onlyChanges && !isRoot && !hasChangedInSubtree(u.id)) return '';

        const ch = childrenByParent[u.id] || [];
        const meta = Data.getUnitTypeMeta(u.unitType);
        const isCollapsed = Boolean(uiState.editorCollapsed[u.id]) && !search && divFilter === 'all' && !onlyChanges;
        const tagInfo = side === 'before' ? preview.beforeTags[u.id] : u.afterTag ? { tag: u.afterTag, note: u.afterNote } : null;
        const tm = tagInfo && tagMeta[tagInfo.tag];
        const rowHighlight = tagInfo
          ? tagInfo.tag === 'abolish' || tagInfo.tag === 'merged_away'
            ? 'cmp-row-del'
            : tagInfo.tag === 'new' || tagInfo.tag === 'split_b'
            ? 'cmp-row-add'
            : tagInfo.tag === 'moved_in' || tagInfo.tag === 'moved_out'
            ? 'cmp-row-move'
            : 'cmp-row-edit'
          : '';

        const collapseBtn =
          ch.length > 0 && !isRoot
            ? `<button type="button" class="btn btn-sm" style="padding:0 4px; font-size:0.72rem;" data-action="editor-toggle-collapse" data-unit-id="${esc(u.id)}">${isCollapsed ? `▶(${ch.length})` : '▼'}</button>`
            : '<span style="display:inline-block; width:1.1rem;"></span>';

        const realUnit = Models.getUnitById(org, u.id);
        const agg = realUnit ? Models.getUnitAggregate(org, u.id) : { directHeadcount: 0, headcount: 0, quota: u.quota || 0 };
        const isMgrNode = Boolean(realUnit) && (isRoot || ch.length > 0);
        const countLabel = realUnit
          ? isMgrNode
            ? `👔${agg.directHeadcount}/${u.quota || 3}(計${agg.headcount})`
            : `${agg.headcount}/${u.quota || 0}`
          : `🆕定${u.quota || 0}`;

        let selfHtml = '';
        if (side === 'before') {
          selfHtml = `
            <div class="org-cmp-row ${rowHighlight}" style="margin-left:${Math.min(depth, 5) * 14}px; border-left-color:${meta.color};">
              <div style="display:flex; align-items:center; gap:4px; flex-wrap:wrap; min-width:0; flex:1;">
                ${collapseBtn}
                <span class="lvl-tag" style="background:${meta.color}; color:#fff;">${esc(u.unitType)}</span>
                <strong style="font-size:0.83rem;">${esc(u.name)}</strong>
                ${tm ? `<span class="cmp-tag ${tm.cls}" title="${esc(tagInfo.note || '')}">${tm.label}</span>` : ''}
              </div>
              <span class="quota-pill" style="font-size:0.72rem;">${countLabel}</span>
            </div>
          `;
        } else {
          // 右ペイン：そのままドラッグ＆ドロップ＋連続追加親選択・編集・廃止・取消が可能！
          const isPlanned = Boolean(u.isPlanned);
          const canDrag = canEdit && !isRoot;
          const isQuickParent = quickParent && quickParent.id === u.id;
          const cancelPlanId = u.sourcePlanId || u.lastPlanId || '';

          selfHtml = `
            <div class="org-dnd-row org-cmp-row ${rowHighlight} ${isPlanned ? 'planned-unit' : ''} ${isRoot ? 'is-root' : ''} ${canDrag ? 'is-draggable' : ''} ${isQuickParent ? 'is-quick-parent' : ''}"
              style="margin-left:${Math.min(depth, 5) * 14}px; border-left-color:${meta.color};"
              data-dnd-unit-id="${esc(u.id)}"
              data-dnd-unit-name="${esc(u.name)}"
              data-dnd-unit-type="${esc(u.unitType)}"
              data-dnd-parent-id="${esc(u.parentId || '')}"
              data-dnd-can-drag="${canDrag ? '1' : '0'}"
              data-dnd-is-planned="${isPlanned ? '1' : '0'}">
              <div style="display:flex; align-items:center; gap:4px; flex-wrap:wrap; min-width:0; flex:1;">
                ${canDrag ? '<span class="dnd-handle" title="つかんでホイールスクロールしながら別部課へ移管／兄弟上下端へ建制順並替">⠿</span>' : '<span style="display:inline-block; width:0.8rem;"></span>'}
                ${collapseBtn}
                <span class="lvl-tag" style="background:${meta.color}; color:#fff;">${esc(u.unitType)}</span>
                <strong style="font-size:0.83rem;">${esc(u.name)}</strong>
                ${tm ? `<span class="cmp-tag ${tm.cls}" title="${esc(tagInfo.note || '')}">${tm.label}</span>` : ''}
              </div>
              <div style="display:flex; align-items:center; gap:2px; flex-shrink:0;">
                <span class="quota-pill" style="font-size:0.72rem; margin-right:2px;">${countLabel}</span>
                <button type="button" class="btn btn-sm ${isQuickParent ? 'btn-primary' : ''}" style="padding:1px 5px; font-size:0.74rem;" data-action="editor-pick-quick-parent" data-unit-id="${esc(u.id)}" ${!canEdit ? 'disabled' : ''} title="この部署を上の連続追加バーの設置先（親）に選択">➕</button>
                ${!isPlanned && !isRoot ? `<button type="button" class="btn btn-sm" style="padding:1px 5px; font-size:0.74rem;" data-action="open-reorg-for-unit" data-unit-id="${esc(u.id)}" data-reorg-tab="edit" ${!canEdit ? 'disabled' : ''} title="名称・区分・所掌業務を編集">✏️</button>` : ''}
                ${!isPlanned && !isRoot ? `<button type="button" class="btn btn-sm btn-danger" style="padding:1px 5px; font-size:0.74rem;" data-action="editor-quick-abolish" data-unit-id="${esc(u.id)}" ${!canEdit ? 'disabled' : ''} title="この部署の廃止案を予約 (2Pt)">🗑️</button>` : ''}
                ${cancelPlanId ? `<button type="button" class="btn btn-sm btn-danger" style="padding:1px 5px; font-size:0.74rem;" data-action="cancel-reorg-plan" data-plan-id="${esc(cancelPlanId)}" ${!canEdit ? 'disabled' : ''} title="この改編予約を取り消してPt返還">↩️</button>` : ''}
              </div>
            </div>
          `;
        }

        const nextTop = isRoot ? null : topAncestorId;
        const childrenHtml =
          ch.length > 0 && !isCollapsed
            ? ch
                .map((c) => {
                  const cTop = isRoot ? c.id : nextTop;
                  const cDiv = depth === 1 ? c.id : divAncestorId;
                  return walk(c.id, depth + 1, cTop, cDiv);
                })
                .join('')
            : '';
        return selfHtml + childrenHtml;
      }
      return walk(org.rootUnitId, 0, null, null);
    }

    return `
      <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; background:#eff6ff; border:1px solid #93c5fd; border-radius:6px; padding:6px 10px; margin-bottom:6px; font-size:0.82rem; color:#1e3a8a;">
        <div style="display:flex; gap:10px; flex-wrap:wrap;">
          <span>📋 改編予約: <strong>${ds.planCount}件</strong>（${ds.totalCost}Pt）</span>
          <span>🏢 部課所: <strong>${ds.beforeDepts}→${ds.afterDepts}</strong> <span style="color:${deltaCol(ds.afterDepts - ds.beforeDepts)}; font-weight:700;">(${fmtDelta(ds.afterDepts - ds.beforeDepts)})</span></span>
          <span>📂 実働係: <strong>${ds.beforeSections}→${ds.afterSections}</strong> <span style="color:${deltaCol(ds.afterSections - ds.beforeSections)}; font-weight:700;">(${fmtDelta(ds.afterSections - ds.beforeSections)})</span></span>
          <span>👥 総定員: <strong>${ds.beforeQuota}→${ds.afterQuota}名</strong> <span style="color:${deltaCol(ds.afterQuota - ds.beforeQuota)}; font-weight:700;">(${fmtDelta(ds.afterQuota - ds.beforeQuota)})</span></span>
        </div>
        <span>🖱️ <strong>右側ツリー上でD&D移管・建制順並替</strong>（つかんだままホイールスクロール可・Esc中断）</span>
      </div>

      ${renderFilterToolbar(org, canEdit, true)}

      <!-- クイック連続新設バー（区分と親を記憶するので「課」を一気に何個でも追加できる！） -->
      <div class="quick-create-bar">
        <span style="font-weight:800; color:#0f766e; white-space:nowrap;">⚡ 連続新設:</span>
        <span class="mini-pill" style="background:#e0f2fe; color:#0369a1; border:1px solid #7dd3fc; max-width:13rem; overflow:hidden; text-overflow:ellipsis;" title="右ツリーの各行の ➕ ボタンで設置先を切り替えられます">
          設置先: <strong>${quickParent ? esc(quickParent.name) : '—'}</strong>
        </span>
        <select class="form-select" id="editor-quick-type" data-action-change="remember-create-type" style="width:7.2rem; padding:0.2rem 0.4rem; font-size:0.82rem;" ${!canEdit ? 'disabled' : ''}>
          ${unitTypeOptions(chosenType)}
        </select>
        <input type="number" class="form-input" id="editor-quick-quota" value="${esc(chosenQuota)}" min="0" max="30" style="width:4.4rem; padding:0.2rem 0.4rem; font-size:0.82rem;" title="定員（名）" ${!canEdit ? 'disabled' : ''}>
        <input type="text" class="form-input" id="editor-quick-name" placeholder="新設部署名を入力（Enterで連続登録… 例: 税務課）" style="flex:1; min-width:11rem; padding:0.22rem 0.5rem; font-size:0.84rem;" ${!canEdit ? 'disabled' : ''}>
        <button type="button" class="btn btn-sm btn-primary" data-action="editor-quick-create" ${!canEdit ? 'disabled' : ''}>➕ 連続登録</button>
      </div>

      <div class="org-compare-grid">
        <div class="org-compare-pane">
          <div class="org-compare-header" style="background:#f1f5f9; color:#334155;">📌 改編前（現行の組織図）</div>
          <div class="org-compare-scroll org-compare-scroll-left">
            ${buildTreeHtml(preview.beforeUnits, 'before')}
          </div>
        </div>
        <div class="org-compare-pane">
          <div class="org-compare-header" style="background:#dbeafe; color:#1e3a8a; display:flex; justify-content:space-between; align-items:center;">
            <span>✨ 改編後（予想図 ― 直接D&D編集・➕設置先選択・🗑️廃止・↩️取消）</span>
          </div>
          <div class="org-compare-scroll org-compare-scroll-right" id="org-editor-compare-right">
            ${buildTreeHtml(preview.afterUnits, 'after')}
          </div>
        </div>
      </div>
    `;
  }

  // ====== 単一ツリー広々D&D編集モード ======
  function renderSingleDndModeBody(state, org, canEdit) {
    const deptFilter = uiState.editorDeptFilter || 'all';
    const divFilter = uiState.editorDivFilter || 'all';
    const search = (uiState.editorSearch || '').trim().toLowerCase();

    const pendingUnitCountMap = {};
    (org.pendingReorgs || []).forEach((p) => {
      if (p.targetUnitId) pendingUnitCountMap[p.targetUnitId] = (pendingUnitCountMap[p.targetUnitId] || 0) + 1;
    });

    function buildRow(uId, depth, topAncestorId, divAncestorId) {
      const u = Models.getProjectedUnitById(org, uId);
      if (!u) return '';
      const children = Models.getProjectedChildrenUnits(org, uId);
      const isRoot = u.parentId === null;
      const isPlanned = Boolean(u.isPlanned);

      if (!isRoot && deptFilter !== 'all' && topAncestorId !== deptFilter) return '';
      if (!isRoot && divFilter !== 'all') {
        const isTopOfDiv = u.id === topAncestorId && Models.getDescendantUnitIds(org, u.id).indexOf(divFilter) !== -1;
        const isDivOrInside = u.id === divFilter || divAncestorId === divFilter;
        if (!isTopOfDiv && !isDivOrInside) return '';
      }

      if (search && !isRoot) {
        const subIds = isPlanned ? [u.id] : [u.id].concat(Models.getDescendantUnitIds(org, u.id));
        const anyMatch = subIds.some((id) => {
          const n = Models.getProjectedUnitById(org, id);
          return n && (n.name.toLowerCase().indexOf(search) !== -1 || n.unitType.toLowerCase().indexOf(search) !== -1);
        });
        if (!anyMatch) return '';
      }

      const meta = Data.getUnitTypeMeta(u.unitType);
      const agg = isPlanned ? { directHeadcount: 0, headcount: 0, quota: u.quota || 0 } : Models.getUnitAggregate(org, u.id);
      const isCollapsed = Boolean(uiState.editorCollapsed[u.id]) && !search && divFilter === 'all';
      const canDrag = canEdit && !isRoot;
      const isManagerUnit = !isPlanned && (isRoot || children.length > 0);
      const mgrInfo = !isPlanned ? u.managerSummary : null;

      let mgrBadgeHtml = '';
      if (isManagerUnit && mgrInfo) {
        if (mgrInfo.vacant) {
          mgrBadgeHtml = '<span class="mgr-badge vacant" title="管理職が不在です（傘下効率 -12%・疲労増）">⚠管理職不在</span>';
        } else if (mgrInfo.topMgrLabel) {
          mgrBadgeHtml = `<span class="mgr-badge ${mgrInfo.understaffed ? 'under' : 'ok'}" title="直属管理職 ${mgrInfo.mgrCount}/${mgrInfo.mgrQuota}名">${esc(mgrInfo.topMgrLabel)}</span>`;
        }
      }

      let fulfillHtml = '';
      if (!isPlanned) {
        if (u.domains && u.domains.length > 0) {
          fulfillHtml = u.domains
            .map((dId) => {
              const d = Data.DOMAIN_MAP[dId];
              if (d) {
                const f = (org.domainStats[dId] && org.domainStats[dId].fulfillment) || 100;
                return `<span class="domain-chip ${f < 82 ? 'shortage' : ''}">${esc(d.shortName)} ${f}%</span>`;
              }
              const ed = Data.ENTERPRISE_DOMAIN_MAP && Data.ENTERPRISE_DOMAIN_MAP[dId];
              if (!ed) return '';
              const est = org.enterpriseDomainStats && org.enterpriseDomainStats[dId];
              const ef = est ? est.fulfillment : 100;
              return `<span class="domain-chip enterprise-dom-chip ${ef < 82 ? 'shortage' : ''}">${ed.icon}${esc(ed.shortName)} ${ef}%</span>`;
            })
            .join(' ');
        } else if (children.length > 0 && Models.getUnitSubtreeFulfillment) {
          const subF = Models.getUnitSubtreeFulfillment(org, u.id);
          if (subF) {
            const cls = subF.minFulfillment < 80 ? 'shortage' : subF.avgFulfillment < 92 ? 'warn' : 'good';
            fulfillHtml = `<span class="subtree-fulfill-chip ${cls}" title="傘下${subF.domainCount}分野 平均${subF.avgFulfillment}% ／ 最低:${esc(subF.worstDomainName)} ${subF.minFulfillment}%">📊 平均${subF.avgFulfillment}%${subF.shortageCount > 0 ? ` (最低${subF.minFulfillment}%)` : ''}</span>`;
          }
        }
      }

      const collapseBtn =
        children.length > 0 && !isRoot
          ? `<button type="button" class="btn btn-sm" style="padding:0 5px; font-size:0.76rem;" data-action="editor-toggle-collapse" data-unit-id="${esc(u.id)}">${isCollapsed ? `▶(${children.length})` : '▼'}</button>`
          : '<span style="display:inline-block; width:1.3rem;"></span>';

      const pendingBadge = pendingUnitCountMap[u.id]
        ? `<span class="pending-reorg-chip">📝予定(${pendingUnitCountMap[u.id]})</span>`
        : '';

      const countText = isPlanned
        ? `予定 定員${agg.quota}名`
        : isManagerUnit
        ? `👔直属${agg.directHeadcount}/${u.quota || 3} (計${agg.headcount}/${agg.quota})`
        : `${agg.headcount}/${agg.quota}名`;

      const rowActions =
        !isRoot && !isPlanned
          ? `
            <div style="display:flex; align-items:center; gap:3px; flex-shrink:0;">
              <span class="quota-pill" style="margin-right:3px;">${countText}</span>
              <button type="button" class="btn btn-sm" data-action="reorder-unit" data-unit-id="${esc(u.id)}" data-dir="top" ${!canEdit ? 'disabled' : ''} title="同じ階層内で建制順を筆頭へ">⏫</button>
              <button type="button" class="btn btn-sm" data-action="reorder-unit" data-unit-id="${esc(u.id)}" data-dir="up" ${!canEdit ? 'disabled' : ''} title="建制順を1つ上へ">⬆️</button>
              <button type="button" class="btn btn-sm" data-action="reorder-unit" data-unit-id="${esc(u.id)}" data-dir="down" ${!canEdit ? 'disabled' : ''} title="建制順を1つ下へ">⬇️</button>
              <button type="button" class="btn btn-sm" data-action="open-reorg-for-unit" data-unit-id="${esc(u.id)}" data-reorg-tab="move" ${!canEdit ? 'disabled' : ''} title="別の部・課・所へ所属移管">📦 移管</button>
            </div>
          `
          : `<span class="quota-pill">${countText}</span>`;

      const rowHtml = `
        <div class="org-dnd-row ${isPlanned ? 'planned-unit' : ''} ${isRoot ? 'is-root' : ''} ${canDrag ? 'is-draggable' : ''}"
          style="margin-left:${Math.min(depth, 5) * 18}px; border-left-color:${meta.color};"
          data-dnd-unit-id="${esc(u.id)}"
          data-dnd-unit-name="${esc(u.name)}"
          data-dnd-unit-type="${esc(u.unitType)}"
          data-dnd-parent-id="${esc(u.parentId || '')}"
          data-dnd-can-drag="${canDrag ? '1' : '0'}"
          data-dnd-is-planned="${isPlanned ? '1' : '0'}">
          <div style="display:flex; align-items:center; gap:5px; min-width:0; flex-wrap:wrap; flex:1;">
            ${canDrag ? '<span class="dnd-handle" title="つかんだままホイールスクロール＆上下端自動スクロール可能！">⠿</span>' : '<span style="display:inline-block; width:0.9rem;"></span>'}
            ${collapseBtn}
            <span class="lvl-tag" style="background:${meta.color}; color:#fff;">${esc(u.unitType)}</span>
            <strong style="font-size:0.88rem;">${esc(u.name)}</strong>
            ${u.isEnterprise ? '<span class="enterprise-chip">🏭公営</span>' : ''}
            ${mgrBadgeHtml}
            ${isPlanned ? '<span class="planned-new-chip">🆕新設予定</span>' : ''}
            ${pendingBadge}
            ${fulfillHtml}
          </div>
          ${rowActions}
        </div>
      `;

      const nextTop = isRoot ? null : topAncestorId;
      const childrenHtml =
        children.length > 0 && !isCollapsed
          ? children
              .map((c) => {
                const cTop = isRoot ? c.id : nextTop;
                const cDiv = depth === 1 ? c.id : divAncestorId;
                return buildRow(c.id, depth + 1, cTop, cDiv);
              })
              .join('')
          : '';

      return rowHtml + childrenHtml;
    }

    return `
      <div class="notice-banner" style="background:#eff6ff; border-color:#93c5fd; color:#1e3a8a; margin-bottom:0.5rem; font-size:0.82rem;">
        <strong>🖱️ カスタムドラッグ＆ドロップ（ホイール＆端自動スクロール対応）：</strong>
        行をつかんだまま<strong>マウスホイールで自由にスクロール</strong>！
        ① 別部課の中央へドロップ → <strong>📦所属移管(3Pt)</strong> ／ ② 兄弟の上下端へドロップ → <strong>⬆️⬇️建制順(0Pt)</strong>
      </div>
      ${renderFilterToolbar(org, canEdit, false)}
      <div class="org-editor-tree-wrap" id="org-editor-tree-wrap">
        ${buildRow(org.rootUnitId, 0, null, null)}
      </div>
    `;
  }

  function renderOrgEditorWindowBody(state, org) {
    Models.ensureOrgReorgState(org);
    Models.ensureUnitSortOrders(org);
    const canEdit = !org.aiControlled;
    const mode = uiState.editorMode || 'compare';
    const pendingCount = (org.pendingReorgs || []).length;
    const pendingPanel = Panes.renderPendingReorgsPanel ? Panes.renderPendingReorgsPanel(state, org) : '';

    const modeTabsHtml = `
      <div class="sub-tabs" style="justify-content:space-between; align-items:center; margin-bottom:6px;">
        <div style="display:flex; gap:5px; flex-wrap:wrap;">
          <button type="button" class="btn btn-sm ${mode === 'compare' ? 'btn-primary' : ''}" data-action="editor-set-mode" data-mode="compare">🪞 改編前 ⇄ 改編後 対照D&D編集 ${pendingCount > 0 ? `<span class="badge-count" style="background:#2563eb; margin-left:3px;">${pendingCount}</span>` : ''}</button>
          <button type="button" class="btn btn-sm ${mode === 'dnd' ? 'btn-primary' : ''}" data-action="editor-set-mode" data-mode="dnd">🌳 単一ツリー編集（詳細・充足率表示）</button>
        </div>
        <button type="button" class="btn btn-sm" data-action="open-win" data-win-type="reorg">🛠️ 個別詳細エディタ（分割・統合・提案）</button>
      </div>
    `;

    return `
      ${pendingPanel}
      ${modeTabsHtml}
      ${mode === 'compare' ? renderCompareModeBody(state, org, canEdit) : renderSingleDndModeBody(state, org, canEdit)}
    `;
  }

  Panes.renderOrgEditorWindowBody = renderOrgEditorWindowBody;
})();
