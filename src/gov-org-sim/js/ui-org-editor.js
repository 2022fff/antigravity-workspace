(function () {
  'use strict';

  // ====== v1.1 ドラッグ＆ドロップ対応「🧭 組織構造エディタ」（所属移管・建制順変更専用ウィンドウ） ======
  const GovSim = (window.GovSim = window.GovSim || {});
  const Data = GovSim.Data;
  const Models = GovSim.Models;
  const UI = GovSim.UI;
  const { esc, uiState } = UI;
  const Panes = (GovSim.UIPanes = GovSim.UIPanes || {});

  function renderOrgEditorWindowBody(state, org) {
    Models.ensureOrgReorgState(org);
    Models.ensureUnitSortOrders(org);
    const canEdit = !org.aiControlled;
    const topUnits = Models.getChildrenUnits(org, org.rootUnitId);
    const deptFilter = uiState.editorDeptFilter || 'all';
    const divFilter = uiState.editorDivFilter || 'all';
    const search = (uiState.editorSearch || '').trim().toLowerCase();

    // 第2段（課・室・所・事務所）フィルター候補を抽出
    const divCandidates = [];
    topUnits.forEach((tu) => {
      if (deptFilter !== 'all' && tu.id !== deptFilter) return;
      const ch = Models.getChildrenUnits(org, tu.id);
      ch.forEach((c) => {
        if (Models.getChildrenUnits(org, c.id).length > 0 || /課|室|所|事務所|センター|局|事務局/.test(c.unitType)) {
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
          <select class="form-select" id="editor-div-select" data-action-change="editor-set-div" style="max-width:16rem; padding:0.2rem 0.45rem; font-size:0.82rem;">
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
      const agg = isPlanned ? { headcount: 0, quota: u.quota || 0 } : Models.getUnitAggregate(org, u.id);
      const isCollapsed = Boolean(uiState.editorCollapsed[u.id]) && !search && divFilter === 'all';
      const canDrag = canEdit && !isRoot && !isPlanned;

      let fulfillHtml = '';
      if (!isPlanned) {
        if (u.domains && u.domains.length > 0) {
          fulfillHtml = u.domains
            .map((dId) => {
              const d = Data.DOMAIN_MAP[dId];
              if (!d) return '';
              const f = (org.domainStats[dId] && org.domainStats[dId].fulfillment) || 100;
              return `<span class="domain-chip ${f < 82 ? 'shortage' : ''}">${esc(d.shortName)} ${f}%</span>`;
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

      const rowActions =
        !isRoot && !isPlanned
          ? `
            <div style="display:flex; align-items:center; gap:3px; flex-shrink:0;">
              <span class="quota-pill" style="margin-right:3px;">${agg.headcount}/${agg.quota}名</span>
              <button type="button" class="btn btn-sm" data-action="reorder-unit" data-unit-id="${esc(u.id)}" data-dir="top" ${!canEdit ? 'disabled' : ''} title="同じ階層内で建制順を筆頭へ">⏫</button>
              <button type="button" class="btn btn-sm" data-action="reorder-unit" data-unit-id="${esc(u.id)}" data-dir="up" ${!canEdit ? 'disabled' : ''} title="建制順を1つ上へ">⬆️</button>
              <button type="button" class="btn btn-sm" data-action="reorder-unit" data-unit-id="${esc(u.id)}" data-dir="down" ${!canEdit ? 'disabled' : ''} title="建制順を1つ下へ">⬇️</button>
              <button type="button" class="btn btn-sm" data-action="open-reorg-for-unit" data-unit-id="${esc(u.id)}" data-reorg-tab="move" ${!canEdit ? 'disabled' : ''} title="別の部・課・所へ所属移管">📦 移管</button>
            </div>
          `
          : `<span class="quota-pill">${isPlanned ? `予定 定員${agg.quota}名` : `全庁 ${agg.headcount}/${agg.quota}名`}</span>`;

      const rowHtml = `
        <div class="org-dnd-row ${isPlanned ? 'planned-unit' : ''} ${isRoot ? 'is-root' : ''}"
          style="margin-left:${Math.min(depth, 5) * 18}px; border-left-color:${meta.color};"
          draggable="${canDrag ? 'true' : 'false'}"
          data-dnd-unit-id="${esc(u.id)}"
          data-dnd-parent-id="${esc(u.parentId || '')}"
          data-dnd-is-planned="${isPlanned ? '1' : '0'}">
          <div style="display:flex; align-items:center; gap:5px; min-width:0; flex-wrap:wrap; flex:1;">
            ${canDrag ? '<span class="dnd-handle" title="ドラッグして別の部課へ移管／兄弟の上下へドロップで建制順変更">⠿</span>' : '<span style="display:inline-block; width:0.9rem;"></span>'}
            ${collapseBtn}
            <span class="lvl-tag" style="background:${meta.color}; color:#fff;">${esc(u.unitType)}</span>
            <strong style="font-size:0.88rem;">${esc(u.name)}</strong>
            ${u.isEnterprise ? '<span class="enterprise-chip">🏭公営</span>' : ''}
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

    const pendingPanel = Panes.renderPendingReorgsPanel ? Panes.renderPendingReorgsPanel(state, org) : '';

    return `
      ${pendingPanel}
      <div class="notice-banner" style="background:#eff6ff; border-color:#93c5fd; color:#1e3a8a; margin-bottom:0.5rem; font-size:0.82rem;">
        <strong>🖱️ ドラッグ＆ドロップ操作ガイド：</strong>
        行の <strong>⠿</strong> をつかんで、<strong>① 別の部・課・所の中央へドロップ → 「📦 所属移管（3Pt）」を改編案へ登録</strong> ／
        <strong>② 同じ階層内の兄弟の上端・下端へドロップ → 「⬆️⬇️ 建制順（0Pt）」を即時変更</strong>！
      </div>

      <div style="display:flex; flex-direction:column; gap:5px; margin-bottom:0.55rem; background:#f8fafc; border:1px solid #cbd5e1; border-radius:6px; padding:6px 8px;">
        <div style="display:flex; gap:5px; align-items:center; flex-wrap:wrap; justify-content:space-between;">
          <div style="display:flex; gap:5px; align-items:center; flex-wrap:wrap;">
            <input type="text" class="form-input" id="editor-search-input" style="width:13rem; padding:0.22rem 0.5rem; font-size:0.82rem;" placeholder="🔍 部署名で絞り込み..." value="${esc(uiState.editorSearch || '')}">
            ${divSelectHtml}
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

      <div class="org-editor-tree-wrap">
        ${buildRow(org.rootUnitId, 0, null, null)}
      </div>
    `;
  }

  Panes.renderOrgEditorWindowBody = renderOrgEditorWindowBody;
})();
