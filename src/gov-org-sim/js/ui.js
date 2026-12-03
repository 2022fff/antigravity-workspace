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

  const uiState = {
    activeTab: 'org', // 'org' | 'demand' | 'staff' | 'hr' | 'archive'
    archiveSubTab: 'timeline', // 'timeline' | 'compare' | 'abolished' | 'chart'
    timelineFilter: 'all', // 'all' | 'reorg' | 'hr' | 'event'
    compareLeftSnapId: null,
    compareRightSnapId: '__current__',
    selectedUnitId: null,
    staffFilterUnit: 'all',
    staffFilterJob: 'all',
    staffSort: 'rank',
    staffSearch: ''
  };

  function getActiveOrg(state) {
    let org = state.organizations.find((o) => o.id === state.activeOrgId);
    if (!org) {
      org = state.organizations[0];
      state.activeOrgId = org.id;
    }
    return org;
  }

  function ensureSelectedUnit(org) {
    if (!uiState.selectedUnitId || !Models.getUnitById(org, uiState.selectedUnitId)) {
      const firstChild = Models.getChildrenUnits(org, org.rootUnitId)[0];
      uiState.selectedUnitId = firstChild ? firstChild.id : org.rootUnitId;
    }
  }

  // トースト通知表示
  function showToast(title, body, severity) {
    const container = document.getElementById('toast-root');
    if (!container) return;
    const item = document.createElement('div');
    item.className = `toast-item ${severity === 'critical' ? 'critical' : severity === 'warn' ? 'warn' : ''}`;
    item.innerHTML = `<div class="toast-title">${esc(title)}</div><div>${esc(body).replace(/\n/g, '<br>')}</div>`;
    container.appendChild(item);
    setTimeout(() => {
      if (item.parentNode) item.parentNode.removeChild(item);
    }, 6500);
  }

  // ====== 上部ヘッダー・組織切替・KPI描画 ======
  function renderChrome(app) {
    const state = app.state;
    if (!state) return;
    const chromeEl = document.getElementById('chrome-root');
    if (!chromeEl) return;

    const org = getActiveOrg(state);
    const era = Data.getEraForYear(state.date.year);
    const rootAgg = Models.getUnitAggregate(org, org.rootUnitId);

    // 平均充足率と不足業務数カウント
    let fulfillSum = 0;
    let shortageDomains = 0;
    Data.DOMAINS.forEach((d) => {
      const ds = org.domainStats[d.id];
      const f = ds ? ds.fulfillment : 100;
      fulfillSum += Math.min(130, f);
      if (f < 85 || (ds && ds.assignedUnits === 0)) shortageDomains++;
    });
    const avgFulfill = Math.round(fulfillSum / Data.DOMAINS.length);

    const dissatVal = org.dissatisfaction.toFixed(1);
    const dissatClass = org.dissatisfaction < 22 ? 'val-good' : org.dissatisfaction < 48 ? 'val-warn' : 'val-bad';
    const fulfillClass = avgFulfill >= 95 ? 'val-good' : avgFulfill >= 80 ? 'val-warn' : 'val-bad';
    const bal = org.finance.lastMonthlyBalance || 0;
    const balClass = bal >= 0 ? 'val-good' : 'val-bad';

    const orgTabsHtml = state.organizations
      .map((o) => {
        const isActive = o.id === org.id;
        const pillClass = o.aiControlled ? 'ai' : 'player';
        const pillText = o.aiControlled ? 'AI自動運営' : '直接指揮';
        return `
          <button class="org-tab ${isActive ? 'active' : ''}" data-action="switch-org" data-org-id="${esc(o.id)}">
            <span class="org-tab-icon">${o.icon}</span>
            <div class="org-tab-info">
              <div class="org-tab-title">
                <span>${esc(o.name)}</span>
                <span class="mode-pill ${pillClass}">${pillText}</span>
              </div>
              <div class="org-tab-meta">${esc(o.tierLabel)} ｜ 職員${o.staff.length}名 ｜ 不満 ${o.dissatisfaction.toFixed(0)}%</div>
            </div>
          </button>
        `;
      })
      .join('');

    const eventBannersHtml = (state.activeEvents || [])
      .map((ev) => {
        const domTags = Object.keys(ev.multipliers || {})
          .map((dId) => {
            const d = Data.DOMAIN_MAP[dId];
            return d ? `${d.shortName} ×${ev.multipliers[dId]}` : '';
          })
          .filter(Boolean)
          .join(' / ');
        return `
          <div class="event-alert ${ev.severity === 'critical' ? 'critical' : ''}">
            <div>
              <div class="event-alert-title">🚨 発生中時事：${esc(ev.title)}（残り約 ${ev.remainingDays}日 ／ 需要影響: ${esc(domTags)}）</div>
              <div class="event-alert-desc">${esc(ev.desc)} <strong>💡 ${esc(ev.hint)}</strong></div>
            </div>
            <button class="btn btn-sm" data-action="goto-tab" data-tab="demand">需要詳細を見る</button>
          </div>
        `;
      })
      .join('');

    const pauseActive = app.speed === 0 ? 'paused-active' : '';

    chromeEl.innerHTML = `
      <header class="top-header">
        <div class="brand-area">
          <div>
            <span class="brand-title">🏛️ 庁舎の系譜 ― 行政組織運営シミュレーション ―</span>
            <span class="brand-sub">${state.gameMode === 'full_control' ? '国〜市町村・団体 全体統括モード' : '単一組織専任＋他機関AI運営モード'}</span>
          </div>
          <span class="era-badge" title="${esc(era.summary)}">時代：${esc(era.name)}</span>
        </div>

        <div class="clock-controls">
          <span class="date-display">📅 ${esc(Models.formatDateFull(state.date))}</span>
          <button class="speed-btn ${pauseActive}" data-action="set-speed" data-speed="0" title="スペースキーでも一時停止できます">⏸ 停止</button>
          <button class="speed-btn ${app.speed === 1 ? 'active' : ''}" data-action="set-speed" data-speed="1">▶ 1x</button>
          <button class="speed-btn ${app.speed === 2 ? 'active' : ''}" data-action="set-speed" data-speed="2">▶▶ 2x</button>
          <button class="speed-btn ${app.speed === 4 ? 'active' : ''}" data-action="set-speed" data-speed="4">⏩ 4x</button>
          <button class="speed-btn" data-action="step-once" title="停止中に1日だけ進めます">＋1日</button>
        </div>

        <div class="system-actions">
          <label style="font-size:12px; display:flex; align-items:center; gap:4px; cursor:pointer; color:#cbd5e1; margin-right:4px;">
            <input type="checkbox" data-action="toggle-pause-event" ${state.settings && state.settings.pauseOnEvent ? 'checked' : ''}>
            有事自動停止
          </label>
          <button class="sys-btn" data-action="save-browser">💾 保存</button>
          <button class="sys-btn" data-action="export-save">📥 ファイル出力</button>
          <button class="sys-btn" data-action="import-save">📤 読込</button>
          <button class="sys-btn" data-action="open-newgame">🆕 新規開始</button>
        </div>
      </header>

      <div class="org-switcher-bar">
        ${orgTabsHtml}
      </div>

      <div class="kpi-strip">
        <div class="kpi-group">
          <div class="kpi-item">
            <span class="kpi-label">現在表示中の機関</span>
            <span class="kpi-value">${org.icon} ${esc(org.name)}</span>
          </div>
          <div class="kpi-item">
            <span class="kpi-label">現員 ／ 総定員（待機）</span>
            <span class="kpi-value">${org.staff.length}名 ／ ${rootAgg.quota}名 <small style="color:#64748b;">(待機:${org.idleStaffCount || 0})</small></span>
          </div>
          <div class="kpi-item">
            <span class="kpi-label">平均需要充足率</span>
            <span class="kpi-value ${fulfillClass}">${avgFulfill}%</span>
          </div>
          <div class="kpi-item">
            <span class="kpi-label">世間の不満度</span>
            <span class="kpi-value ${dissatClass}">${dissatVal}%</span>
          </div>
          <div class="kpi-item">
            <span class="kpi-label">行政信頼度</span>
            <span class="kpi-value">${org.trustRating.toFixed(0)}%</span>
          </div>
          <div class="kpi-item">
            <span class="kpi-label">財政基金残高（月次収支）</span>
            <span class="kpi-value">${Math.round(org.finance.fund).toLocaleString()}万円 <small class="${balClass}">(${bal >= 0 ? '+' : ''}${bal.toLocaleString()}/月)</small></span>
          </div>
        </div>
        <div>
          <button class="btn btn-sm" data-action="toggle-org-ai">
            ${org.aiControlled ? '👤 この組織を自分で直接指揮する' : '🤖 この組織をAI自動運営に委任'}
          </button>
        </div>
      </div>

      ${eventBannersHtml ? `<div class="event-banner-area">${eventBannersHtml}</div>` : ''}

      <nav class="main-nav">
        <button class="nav-tab ${uiState.activeTab === 'org' ? 'active' : ''}" data-action="goto-tab" data-tab="org">
          🗂️ 組織図・分掌改編
        </button>
        <button class="nav-tab ${uiState.activeTab === 'demand' ? 'active' : ''}" data-action="goto-tab" data-tab="demand">
          📊 世間需要・時事分析
          ${shortageDomains > 0 ? `<span class="badge-count">${shortageDomains}</span>` : ''}
        </button>
        <button class="nav-tab ${uiState.activeTab === 'staff' ? 'active' : ''}" data-action="goto-tab" data-tab="staff">
          👥 職員名簿・人事採用
          ${org.idleStaffCount > 0 ? `<span class="badge-count" style="background:#d97706;">待機${org.idleStaffCount}</span>` : ''}
        </button>
        <button class="nav-tab ${uiState.activeTab === 'hr' ? 'active' : ''}" data-action="goto-tab" data-tab="hr">
          💴 給与・福利厚生・財政
        </button>
        <button class="nav-tab ${uiState.activeTab === 'archive' ? 'active' : ''}" data-action="goto-tab" data-tab="archive">
          📜 組織改編史・アーカイブ <small style="opacity:0.75;">(${org.history.length})</small>
        </button>
      </nav>
    `;
  }

  // ====== タブ1：組織図ツリー＆右インスペクタ ======
  function renderUnitTreeRecursive(org, unitId) {
    const u = Models.getUnitById(org, unitId);
    if (!u) return '';
    const agg = Models.getUnitAggregate(org, unitId);
    const children = Models.getChildrenUnits(org, unitId);
    const isSelected = uiState.selectedUnitId === u.id;
    const lvlLabel = org.levels[u.levelIndex] || '部署';
    const diag = u.diagnostics || {};

    const domainChips = (u.domains || [])
      .map((dId) => {
        const d = Data.DOMAIN_MAP[dId];
        if (!d) return '';
        const st = org.domainStats[dId];
        const f = st ? st.fulfillment : 100;
        const isShort = f < 82;
        return `<span class="domain-chip ${isShort ? 'shortage' : ''}">${esc(d.shortName)} ${f}%</span>`;
      })
      .join('');

    let quotaClass = '';
    if (agg.quota > 0 && agg.headcount === 0) quotaClass = 'empty';
    else if (agg.headcount < agg.quota) quotaClass = 'under';

    const effNote =
      u.parentId !== null && (u.domains || []).length > 0 && diag.focusTag
        ? `<span style="font-size:11px; color:#64748b;">効率:${diag.efficiencyPct}%</span>`
        : '';

    const childrenHtml =
      children.length > 0
        ? `<div class="tree-children">${children.map((c) => renderUnitTreeRecursive(org, c.id)).join('')}</div>`
        : '';

    return `
      <div class="tree-branch">
        <div class="unit-node-card lvl-${Math.min(4, u.levelIndex)} ${isSelected ? 'selected' : ''}" data-action="select-unit" data-unit-id="${esc(u.id)}">
          <div class="unit-left">
            <span class="lvl-tag">${esc(lvlLabel)}</span>
            <span class="unit-name">${esc(u.name)}</span>
            ${domainChips}
          </div>
          <div class="unit-right">
            ${effNote}
            <span class="quota-pill ${quotaClass}">${agg.headcount} / ${agg.quota}名</span>
          </div>
        </div>
        ${childrenHtml}
      </div>
    `;
  }

  function renderOrgTab(state, org) {
    ensureSelectedUnit(org);
    const selUnit = Models.getUnitById(org, uiState.selectedUnitId) || Models.getUnitById(org, org.rootUnitId);
    const selAgg = Models.getUnitAggregate(org, selUnit.id);
    const selDiag = selUnit.diagnostics || {};
    const isRoot = selUnit.parentId === null;
    const canEdit = !org.aiControlled;
    const maxLevel = org.levels.length - 1;

    const directStaff = org.staff.filter((s) => s.unitId === selUnit.id);
    const idleStaffBanner =
      org.idleStaffCount > 0
        ? `
          <div style="background:#fffbeb; border:1px solid #f59e0b; border-radius:6px; padding:9px 12px; margin-bottom:12px; display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap;">
            <div>
              <strong>📌 人事待機枠に未配属の職員が ${org.idleStaffCount}名 います</strong>
              <div style="font-size:12px; color:#78350f;">廃止部署からの異動者や新規採用者を各係へ配属しましょう。</div>
            </div>
            <div style="display:flex; gap:6px;">
              ${canEdit ? `<button class="btn btn-primary btn-sm" data-action="auto-assign-idle">✨ 適材適所へ一括配属</button>` : ''}
              <button class="btn btn-sm" data-action="goto-idle-staff">名簿で確認</button>
            </div>
          </div>
        `
        : '';

    const aiNotice = org.aiControlled
      ? `
        <div style="background:#f1f5f9; border:1px solid #94a3b8; border-radius:6px; padding:9px 12px; margin-bottom:12px; font-size:12.5px;">
          🤖 <strong>現在この組織はAIが自動運営しています。</strong> 組織図や改編履歴を自由に閲覧できます。自分で直接改編したい場合は右上の「自分で直接指揮する」を押してください。
        </div>
      `
      : '';

    const staffRowsHtml =
      directStaff.length === 0
        ? `<div style="font-size:12px; color:#64748b; padding:8px 0;">${
            Models.getChildrenUnits(org, selUnit.id).length > 0
              ? '（中間統括部署のため、職員は傘下の各課・係に所属しています）'
              : '直属の職員が配置されていません。待機職員や他部署から異動させてください。'
          }</div>`
        : directStaff
            .map((st) => {
              const rank = Data.RANKS[st.rankIndex] || Data.RANKS[0];
              const jt = Data.JOB_TYPE_MAP[st.jobType];
              const qualText = st.qualifications
                .map((q) => (Data.QUAL_MAP[q] ? Data.QUAL_MAP[q].name : ''))
                .filter(Boolean)
                .join('・');
              return `
                <div class="mini-staff-row">
                  <div>
                    <strong><a href="#" data-action="open-staff-modal" data-staff-id="${esc(st.id)}" style="color:#1d4ed8; text-decoration:none;">${esc(st.name)}</a></strong>
                    <span style="color:#64748b;">(${st.age}歳・${esc(rank.name)})</span>
                    <div style="font-size:11px; color:#475569;">
                      [${esc(jt.short)}] 実${st.stats.clerical}/専${st.stats.expertise} ｜ 疲労:${st.fatigue}
                      ${qualText ? `｜ 🎓${esc(qualText)}` : ''}
                    </div>
                  </div>
                  <div style="display:flex; gap:4px;">
                    <button class="btn btn-sm" data-action="open-staff-modal" data-staff-id="${esc(st.id)}">詳細・異動</button>
                  </div>
                </div>
              `;
            })
            .join('');

    const lineageHtml = (selUnit.lineage || [])
      .slice()
      .reverse()
      .map(
        (item) => `
          <div class="lineage-item">
            <span class="lineage-date">${esc(item.dateStr)}</span>
            <span>${esc(item.text)}</span>
          </div>
        `
      )
      .join('');

    const siloPct = Math.round((org.siloMult || 1) * 100);
    const dxPct = Math.round((org.dxOrgBonus || 1) * 100);

    return `
      ${aiNotice}
      ${idleStaffBanner}
      <div class="org-layout">
        <div class="panel-card">
          <div class="panel-header">
            <h2 class="panel-title">🗂️ ${esc(org.name)} 現行組織図ツリー</h2>
            <div style="font-size:12px; color:#475569;">
              階層構造：<strong>${org.levels.map(esc).join(' › ')}</strong> ｜
              組織調整効率：<strong>${siloPct}%</strong> ｜ DX事務補正：<strong>${dxPct}%</strong>
            </div>
          </div>
          <div class="panel-body org-tree-root">
            ${renderUnitTreeRecursive(org, org.rootUnitId)}
          </div>
        </div>

        <div class="panel-card inspector-sticky">
          <div class="panel-header">
            <div>
              <div class="inspector-path">${esc(Models.getUnitPathNames(org, selUnit.id))}</div>
              <h3 class="panel-title">
                <span class="lvl-tag">${esc(org.levels[selUnit.levelIndex] || '部署')}</span>
                ${esc(selUnit.name)}
              </h3>
            </div>
            <span style="font-size:11px; color:#64748b;">設置：${esc(selUnit.foundedDate)}</span>
          </div>
          <div class="panel-body">
            <div class="diag-grid">
              <div class="diag-box">
                <div class="diag-box-label">現員 / 定員(傘下含)</div>
                <div class="diag-box-val">${selAgg.headcount} / ${selAgg.quota}名</div>
              </div>
              <div class="diag-box">
                <div class="diag-box-label">部署実効効率</div>
                <div class="diag-box-val">${selDiag.efficiencyPct || 100}%</div>
              </div>
              <div class="diag-box">
                <div class="diag-box-label">習熟度 / 平均疲労</div>
                <div class="diag-box-val">${selDiag.avgFamiliarity || '-'} / ${selDiag.avgFatigue || '-'}</div>
              </div>
            </div>

            <div style="font-size:12px; margin-bottom:8px;">
              <strong>所掌業務：</strong>
              ${
                (selUnit.domains || []).length > 0
                  ? selUnit.domains
                      .map((id) => (Data.DOMAIN_MAP[id] ? `<span class="domain-chip">${esc(Data.DOMAIN_MAP[id].name)}</span>` : ''))
                      .join(' ')
                  : '<span style="color:#64748b;">なし（上位統括部署、または未割当）</span>'
              }
              ${
                (selUnit.domains || []).length >= 3
                  ? '<div style="color:#b45309; font-size:11.5px; margin-top:4px;">⚠️ 1部署の担当業務が多いため分散ロスが発生しています。係の分割・新設が有効です。</div>'
                  : ''
              }
            </div>

            <div class="reorg-btn-grid">
              <button class="btn btn-primary" data-action="modal-create-unit" ${!canEdit || selUnit.levelIndex >= maxLevel ? 'disabled' : ''}>
                ➕ 傘下に新部署設置
              </button>
              <button class="btn" data-action="modal-edit-unit" ${!canEdit ? 'disabled' : ''}>
                ✏️ 名称・定員・業務編集
              </button>
              <button class="btn" data-action="modal-level-unit" data-dir="promote" ${!canEdit || isRoot || selUnit.levelIndex <= 1 ? 'disabled' : ''}>
                ⬆️ 1階層へ昇格(格上げ)
              </button>
              <button class="btn" data-action="modal-level-unit" data-dir="demote" ${!canEdit || isRoot || selUnit.levelIndex >= maxLevel ? 'disabled' : ''}>
                ⬇️ 1階層へ格下げ
              </button>
              <button class="btn" data-action="modal-move-unit" ${!canEdit || isRoot ? 'disabled' : ''}>
                🔀 上位部署を移管
              </button>
              <button class="btn" data-action="modal-merge-unit" ${!canEdit || isRoot ? 'disabled' : ''}>
                🔗 他部署と統合(合併)
              </button>
              <button class="btn" data-action="modal-assign-here" ${!canEdit || isRoot ? 'disabled' : ''}>
                👤 ここへ職員を呼ぶ
              </button>
              <button class="btn btn-danger" data-action="modal-abolish-unit" ${!canEdit || isRoot ? 'disabled' : ''}>
                🗑️ この部署を廃止
              </button>
            </div>

            <hr style="border:none; border-top:1px solid #e2e8f0; margin:12px 0;">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
              <strong style="font-size:12.5px;">👥 直属配置メンバー（${directStaff.length}名）</strong>
              ${
                !isRoot && directStaff.length > 0 && !selDiag.hasLeader
                  ? '<span style="font-size:11px; color:#b45309;">⚠️ 係長級以上が不在 (-7%)</span>'
                  : ''
              }
            </div>
            <div class="mini-staff-list">
              ${staffRowsHtml}
            </div>

            <hr style="border:none; border-top:1px solid #e2e8f0; margin:12px 0;">
            <strong style="font-size:12.5px; display:block; margin-bottom:6px;">📜 この部署の系譜・変遷履歴</strong>
            <div class="lineage-list">
              ${lineageHtml}
            </div>
          </div>
        </div>
      </div>
    `;
  }

  // ====== タブ2：世間需要・時事分析 ======
  function renderDemandTab(state, org) {
    const era = Data.getEraForYear(state.date.year);
    const inter = state.interGovEffects || {};
    const unassigned = Data.DOMAINS.filter((d) => (org.domainStats[d.id] ? org.domainStats[d.id].assignedUnits === 0 : false));

    const blankWarningHtml =
      unassigned.length > 0
        ? `
          <div class="event-alert critical" style="margin-bottom:14px;">
            <div>
              <div class="event-alert-title">⚠️ 所掌部署が存在しない「空白の行政業務」があります！</div>
              <div class="event-alert-desc">
                現在、<strong>${unassigned.map((d) => d.name).join('、')}</strong> を担当する係・課が1つもありません（供給力0・不満急増中）。組織図から係の新設または業務割当を行ってください。
              </div>
            </div>
            <button class="btn btn-sm btn-primary" data-action="goto-tab" data-tab="org">組織図で割り当てる</button>
          </div>
        `
        : '';

    const rowsHtml = Data.DOMAINS.map((d) => {
      const st = org.domainStats[d.id] || { demand: 0, capacity: 0, fulfillment: 100, backlog: 0 };
      const f = st.fulfillment;
      const barColor = f >= 98 ? '#059669' : f >= 80 ? '#d97706' : '#dc2626';
      const barWidth = Math.min(100, Math.round((st.capacity / Math.max(1, st.demand * 1.25)) * 100));
      const demandMarker = Math.min(100, Math.round((st.demand / Math.max(1, st.demand * 1.25)) * 100));

      const handlingUnits = org.units.filter((u) => u.domains && u.domains.indexOf(d.id) !== -1);
      const unitLinks =
        handlingUnits.length > 0
          ? handlingUnits
              .map(
                (u) =>
                  `<button class="btn btn-sm" style="padding:2px 7px; font-size:11px;" data-action="jump-to-unit" data-unit-id="${esc(u.id)}">${esc(u.name)}</button>`
              )
              .join(' ')
          : '<span style="color:#dc2626; font-weight:700; font-size:12px;">⚠️ 未割当（0部署）</span>';

      const dupNote =
        handlingUnits.length >= 3
          ? `<span style="font-size:11px; color:#b45309; display:block;">※${handlingUnits.length}部署重複（二重行政ロス）</span>`
          : '';

      // イベントによる倍率表示
      let evMult = 1.0;
      (state.activeEvents || []).forEach((ev) => {
        if (ev.multipliers && ev.multipliers[d.id]) evMult *= ev.multipliers[d.id];
      });
      const evBadge =
        evMult > 1.02
          ? `<span style="background:#fee2e2; color:#b91c1c; font-size:10.5px; font-weight:700; padding:1px 5px; border-radius:4px; margin-left:4px;">時事×${evMult.toFixed(2)}</span>`
          : '';

      return `
        <tr>
          <td><span style="font-size:11px; color:#64748b;">${esc(d.category)}</span></td>
          <td>
            <strong>${esc(d.name)}</strong>${evBadge}
            <div style="font-size:11px; color:#64748b;">${esc(d.desc)}</div>
          </td>
          <td>${unitLinks}${dupNote}</td>
          <td style="min-width:190px;">
            <div style="display:flex; justify-content:space-between; font-size:11.5px; margin-bottom:3px;">
              <span>供給 <strong>${st.capacity}</strong></span>
              <span>需要 <strong>${st.demand}</strong></span>
            </div>
            <div class="progress-track" title="縦線が現在の需要ライン（80%位置）です">
              <div class="progress-fill" style="width:${barWidth}%; background:${barColor};"></div>
              <div style="position:absolute; top:0; bottom:0; left:${demandMarker}%; width:2px; background:#0f172a;"></div>
            </div>
          </td>
          <td>
            <strong class="${f >= 98 ? 'val-good' : f >= 80 ? 'val-warn' : 'val-bad'}">${f}%</strong>
          </td>
          <td>
            ${st.backlog > 0 ? `<span class="val-bad" style="font-weight:700;">${st.backlog.toFixed(1)}</span>` : '<span style="color:#94a3b8;">0</span>'}
          </td>
        </tr>
      `;
    }).join('');

    return `
      ${blankWarningHtml}
      <div class="panel-card" style="margin-bottom:14px;">
        <div class="panel-header">
          <h2 class="panel-title">🌏 時代潮流と国・都道府県・市町村間の連携状況</h2>
          <button class="btn btn-sm" data-action="force-random-event" title="組織の耐久テスト用に今すぐ時事イベントを1件発生させます">
            🎲 時事イベントを今すぐ発生させる（テスト）
          </button>
        </div>
        <div class="panel-body" style="display:flex; gap:20px; flex-wrap:wrap; justify-content:space-between;">
          <div style="flex:2; min-width:280px;">
            <strong>現在の時代：${esc(era.name)}（${era.startYear}年〜）</strong>
            <p style="margin:4px 0 0 0; font-size:12.5px; color:#475569;">${esc(era.summary)}</p>
          </div>
          <div style="flex:1; min-width:250px; background:#f8fafc; padding:8px 12px; border-radius:6px; border:1px solid #e2e8f0; font-size:12px;">
            <div>🏛️ 国の交付金・財源支援補正：<strong>${Math.round((inter.nationalGrantMult || 1) * 100)}%</strong></div>
            <div>💻 全国標準化・制度支援補正：<strong>${Math.round((inter.nationalPolicyEff || 1) * 100)}%</strong></div>
            <div>🏢 広域医療・防災バックアップ：<strong>${Math.round((inter.prefRegionalSupport || 1) * 100)}%</strong></div>
          </div>
        </div>
      </div>

      <div class="panel-card">
        <div class="panel-header">
          <h2 class="panel-title">📊 ${esc(org.name)} ― 16分野の世間需要 vs 行政処理能力</h2>
          <span style="font-size:12px; color:#64748b;">バー上の黒縦線＝必要需要水準（100%ライン）。下回ると未処理残務と世間の不満度が蓄積します。</span>
        </div>
        <div style="overflow-x:auto;">
          <table class="data-table">
            <thead>
              <tr>
                <th>区分</th>
                <th>行政分野・効果</th>
                <th>現在の所掌部署（クリックで移動）</th>
                <th>供給能力 ／ 世間需要</th>
                <th>充足率</th>
                <th>未処理残務</th>
              </tr>
            </thead>
            <tbody>
              ${rowsHtml}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  // ====== タブ3：職員名簿・人事採用 ======
  function renderStaffTab(state, org) {
    const canEdit = !org.aiControlled;
    const search = (uiState.staffSearch || '').trim().toLowerCase();

    let list = org.staff.filter((st) => {
      if (uiState.staffFilterUnit === '__idle__' && st.unitId !== null) return false;
      if (uiState.staffFilterUnit !== 'all' && uiState.staffFilterUnit !== '__idle__' && st.unitId !== uiState.staffFilterUnit) {
        return false;
      }
      if (uiState.staffFilterJob !== 'all' && st.jobType !== uiState.staffFilterJob) return false;
      if (search) {
        const qualNames = st.qualifications.map((q) => (Data.QUAL_MAP[q] ? Data.QUAL_MAP[q].name : '')).join(' ');
        const hay = `${st.name} ${st.education} ${qualNames}`.toLowerCase();
        if (hay.indexOf(search) === -1) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      if (uiState.staffSort === 'power') {
        const pa = a.stats.clerical + a.stats.expertise + a.stats.policy + a.stats.coordination;
        const pb = b.stats.clerical + b.stats.expertise + b.stats.policy + b.stats.coordination;
        return pb - pa;
      }
      if (uiState.staffSort === 'fatigue') return b.fatigue - a.fatigue;
      if (uiState.staffSort === 'age') return b.age - a.age;
      return b.rankIndex - a.rankIndex || b.serviceYears - a.serviceYears;
    });

    const unitOptions = org.units
      .filter((u) => u.parentId !== null)
      .map(
        (u) =>
          `<option value="${esc(u.id)}" ${uiState.staffFilterUnit === u.id ? 'selected' : ''}>${esc(Models.getUnitPathNames(org, u.id))}</option>`
      )
      .join('');

    const jobOptions = Data.JOB_TYPES.map(
      (j) => `<option value="${esc(j.id)}" ${uiState.staffFilterJob === j.id ? 'selected' : ''}>${esc(j.name)}</option>`
    ).join('');

    const staffRows = list
      .map((st) => {
        const rank = Data.RANKS[st.rankIndex] || Data.RANKS[0];
        const jt = Data.JOB_TYPE_MAP[st.jobType];
        const uName = st.unitId ? Models.getUnitPathNames(org, st.unitId) : '⚠️ 人事待機枠（未配属）';
        const quals = st.qualifications
          .map((q) => (Data.QUAL_MAP[q] ? `<span class="domain-chip" style="background:#eff6ff; border-color:#bfdbfe;">${esc(Data.QUAL_MAP[q].name)}</span>` : ''))
          .join(' ');
        const specs = st.specialties
          .map((dId) => (Data.DOMAIN_MAP[dId] ? Data.DOMAIN_MAP[dId].shortName : ''))
          .filter(Boolean)
          .join('・');

        return `
          <tr>
            <td>
              <strong><a href="#" data-action="open-staff-modal" data-staff-id="${esc(st.id)}" style="color:#1d4ed8; text-decoration:none;">${esc(st.name)}</a></strong>
              <div style="font-size:11.5px; color:#64748b;">${st.age}歳（勤続${st.serviceYears}年・${st.joinYear}年入庁）</div>
            </td>
            <td><span class="lvl-tag">${esc(rank.name)}</span></td>
            <td><strong style="color:${jt.color}; font-size:12.5px;">${esc(jt.short)}</strong></td>
            <td style="font-size:12px;">${esc(uName)}</td>
            <td>
              <div style="font-size:12px;">${esc(st.education)}</div>
              <div style="margin-top:2px;">${quals || '<span style="font-size:11px; color:#94a3b8;">資格なし</span>'}</div>
            </td>
            <td style="font-size:12px;">${esc(specs)}</td>
            <td style="font-variant-numeric:tabular-nums; font-size:12px;">
              実<strong>${st.stats.clerical}</strong> / 企<strong>${st.stats.policy}</strong> / 調<strong>${st.stats.coordination}</strong> / 専<strong>${st.stats.expertise}</strong>
            </td>
            <td style="font-size:12px;">
              士気:${st.morale} ／ 疲労:<strong class="${st.fatigue > 70 ? 'val-bad' : ''}">${st.fatigue}</strong> ／ 習熟:${st.familiarity}%
            </td>
            <td>
              <button class="btn btn-sm" data-action="open-staff-modal" data-staff-id="${esc(st.id)}">カルテ・異動</button>
            </td>
          </tr>
        `;
      })
      .join('');

    return `
      <div class="panel-card" style="margin-bottom:14px;">
        <div class="panel-header">
          <h2 class="panel-title">👥 人事発令・採用コマンド（総職員数：${org.staff.length}名）</h2>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <button class="btn" data-action="auto-assign-idle" ${!canEdit || !org.idleStaffCount ? 'disabled' : ''}>
              ✨ 待機職員（${org.idleStaffCount || 0}名）を自動配属
            </button>
            <button class="btn" data-action="auto-reshuffle-all" ${!canEdit ? 'disabled' : ''} title="全職員の資格・職種・需要逼迫度を見て全庁の適材適所異動を実施します">
              🔄 全庁の適材適所異動を実施
            </button>
            <button class="btn btn-primary" data-action="modal-emergency-recruit" ${!canEdit ? 'disabled' : ''}>
              🎓 即戦力・専門職の中途採用
            </button>
          </div>
        </div>
        <div class="panel-body" style="display:flex; gap:10px; flex-wrap:wrap; align-items:center;">
          <input type="text" class="form-input" style="max-width:220px;" placeholder="氏名・大学・資格で検索..." id="staff-search-input" value="${esc(uiState.staffSearch)}">
          <select class="form-select" style="max-width:250px;" id="staff-filter-unit">
            <option value="all" ${uiState.staffFilterUnit === 'all' ? 'selected' : ''}>すべての所属部署</option>
            <option value="__idle__" ${uiState.staffFilterUnit === '__idle__' ? 'selected' : ''}>⚠️ 人事待機枠（未配属）のみ</option>
            ${unitOptions}
          </select>
          <select class="form-select" style="max-width:170px;" id="staff-filter-job">
            <option value="all" ${uiState.staffFilterJob === 'all' ? 'selected' : ''}>すべての職種</option>
            ${jobOptions}
          </select>
          <select class="form-select" style="max-width:170px;" id="staff-sort-select">
            <option value="rank" ${uiState.staffSort === 'rank' ? 'selected' : ''}>職位・年次順</option>
            <option value="power" ${uiState.staffSort === 'power' ? 'selected' : ''}>総合能力が高い順</option>
            <option value="fatigue" ${uiState.staffSort === 'fatigue' ? 'selected' : ''}>疲労が溜まっている順</option>
            <option value="age" ${uiState.staffSort === 'age' ? 'selected' : ''}>年齢順</option>
          </select>
          <span style="font-size:12px; color:#64748b;">該当：${list.length}名</span>
        </div>
      </div>

      <div class="panel-card">
        <div style="overflow-x:auto;">
          <table class="data-table">
            <thead>
              <tr>
                <th>氏名・年齢・入庁</th>
                <th>職位</th>
                <th>職種</th>
                <th>現所属部署</th>
                <th>最終学歴・保有資格</th>
                <th>得意分野</th>
                <th>能力(実/企/調/専)</th>
                <th>状態(士気/疲労/習熟)</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              ${staffRows || '<tr><td colspan="9" style="text-align:center; padding:24px; color:#64748b;">条件に一致する職員がいません。</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  // ====== タブ4：給与・福利厚生・財政 ======
  function renderHrFinanceTab(state, org) {
    const canEdit = !org.aiControlled;
    const fin = Sim.computeMonthlyFinance(state, org);
    const curYear = state.date.year;

    const welfareCards = Data.WELFARE_POLICIES.map((p) => {
      const unlocked = curYear >= p.minYear;
      const isOn = Boolean(org.hrPolicy.welfare[p.id]) && unlocked;
      const monthlyTotal = Math.round(p.costPerStaff * org.staff.length);
      return `
        <div class="welfare-card ${isOn ? 'enabled' : ''} ${!unlocked ? 'locked' : ''}">
          <div>
            <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
              <strong>${esc(p.name)}</strong>
              <span style="font-size:11.5px; color:#475569; font-weight:700;">約 ${monthlyTotal}万円/月</span>
            </div>
            <p style="font-size:12px; color:#475569; margin:6px 0 0 0;">${esc(p.desc)}</p>
          </div>
          <div style="display:flex; justify-content:space-between; align-items:center; margin-top:6px;">
            <span style="font-size:11px; color:#64748b;">
              ${unlocked ? `1人あたり ${p.costPerStaff}万/月` : `🔒 ${p.minYear}年以降に制度解禁`}
            </span>
            <button class="btn btn-sm ${isOn ? 'btn-primary' : ''}" data-action="toggle-welfare" data-welfare-id="${esc(p.id)}" ${!canEdit || !unlocked ? 'disabled' : ''}>
              ${isOn ? '✓ 導入中（クリックで停止）' : '導入する'}
            </button>
          </div>
        </div>
      `;
    }).join('');

    const jobFocusOpts = Data.JOB_TYPES.map(
      (j) => `<option value="${esc(j.id)}" ${org.hrPolicy.recruitFocusJob === j.id ? 'selected' : ''}>${esc(j.name)}を重点採用</option>`
    ).join('');

    return `
      <div class="choice-grid" style="margin-bottom:16px;">
        <div class="panel-card"><div class="panel-body">
          <div class="kpi-label">財政基金残高（繰越準備金）</div>
          <div class="kpi-value" style="font-size:20px; margin-top:4px;">${Math.round(org.finance.fund).toLocaleString()} 万円</div>
          <div style="font-size:11.5px; color:#64748b; margin-top:4px;">マイナスになると行政停滞で不満度が上昇します</div>
        </div></div>
        <div class="panel-card"><div class="panel-body">
          <div class="kpi-label">月次歳入見込（税収・交付金）</div>
          <div class="kpi-value val-good" style="font-size:20px; margin-top:4px;">+${fin.monthlyRevenue.toLocaleString()} 万円/月</div>
          <div style="font-size:11.5px; color:#64748b; margin-top:4px;">「税務・歳入徴収」「産業振興」の充足率で増加</div>
        </div></div>
        <div class="panel-card"><div class="panel-body">
          <div class="kpi-label">月次歳出見込（人件費・福利・組織維持）</div>
          <div class="kpi-value" style="font-size:20px; margin-top:4px;">-${(fin.salaryTotal + fin.welfareTotal + fin.overheadTotal).toLocaleString()} 万円/月</div>
          <div style="font-size:11.5px; color:#64748b; margin-top:4px;">給与:${fin.salaryTotal}万 ／ 福利:${fin.welfareTotal}万 ／ 組織維持:${fin.overheadTotal}万</div>
        </div></div>
        <div class="panel-card"><div class="panel-body">
          <div class="kpi-label">月次財政収支見込</div>
          <div class="kpi-value ${fin.balance >= 0 ? 'val-good' : 'val-bad'}" style="font-size:20px; margin-top:4px;">
            ${fin.balance >= 0 ? '+' : ''}${fin.balance.toLocaleString()} 万円/月
          </div>
          <div style="font-size:11.5px; color:#64748b; margin-top:4px;">「予算・行財政管理」充足で組織維持費を圧縮可能</div>
        </div></div>
      </div>

      <div class="compare-grid" style="margin-bottom:16px;">
        <div class="panel-card">
          <div class="panel-header"><h2 class="panel-title">💴 職員給与ベース（俸給水準）設定</h2></div>
          <div class="panel-body">
            <p style="font-size:12.5px; color:#475569; margin-top:0;">
              ラスパイレス指数（基準100）に相当する給与水準を設定します。引き上げると職員の<strong>士気・採用応募者の質・定着率</strong>が向上しますが、毎月の人件費が増大します。
            </p>
            <div style="display:flex; align-items:center; gap:12px; margin:14px 0;">
              <button class="btn btn-sm" data-action="adj-salary" data-delta="-5" ${!canEdit ? 'disabled' : ''}>-5%</button>
              <button class="btn btn-sm" data-action="adj-salary" data-delta="-1" ${!canEdit ? 'disabled' : ''}>-1%</button>
              <div style="flex:1; text-align:center; font-size:18px; font-weight:700; color:#1d4ed8;">
                対基準比：${org.hrPolicy.salaryIndex}%
              </div>
              <button class="btn btn-sm" data-action="adj-salary" data-delta="1" ${!canEdit ? 'disabled' : ''}>+1%</button>
              <button class="btn btn-sm" data-action="adj-salary" data-delta="5" ${!canEdit ? 'disabled' : ''}>+5%</button>
            </div>
            <div style="font-size:12px; color:#475569; background:#f8fafc; padding:8px 10px; border-radius:6px;">
              現在の月次給与総額：<strong>${fin.salaryTotal.toLocaleString()}万円</strong> ｜
              士気補正：<strong>${org.hrPolicy.salaryIndex >= 100 ? '+' : ''}${Math.round((org.hrPolicy.salaryIndex - 100) * 0.55)}</strong>
            </div>
          </div>
        </div>

        <div class="panel-card">
          <div class="panel-header"><h2 class="panel-title">🌸 毎年4月1日の新規定期採用計画</h2></div>
          <div class="panel-body">
            <p style="font-size:12.5px; color:#475569; margin-top:0;">
              毎年4月1日の年度替わりに採用する新卒職員数と重点職種を指定します（定年退職者の補充および組織拡大のベースとなります）。
            </p>
            <div style="display:flex; align-items:center; gap:12px; margin-bottom:12px;">
              <label style="font-weight:700; font-size:13px;">年間新卒採用枠：</label>
              <button class="btn btn-sm" data-action="adj-recruit" data-delta="-1" ${!canEdit ? 'disabled' : ''}>-1名</button>
              <strong style="font-size:16px; min-width:55px; text-align:center;">${org.hrPolicy.annualRecruitCount} 名</strong>
              <button class="btn btn-sm" data-action="adj-recruit" data-delta="1" ${!canEdit ? 'disabled' : ''}>+1名</button>
            </div>
            <div>
              <label class="form-label">重点採用職種方針</label>
              <select class="form-select" id="recruit-focus-select" ${!canEdit ? 'disabled' : ''}>
                <option value="auto" ${org.hrPolicy.recruitFocusJob === 'auto' ? 'selected' : ''}>自動判定（その時点で最も人手不足の業務に合う職種を優先）</option>
                ${jobFocusOpts}
              </select>
            </div>
          </div>
        </div>
      </div>

      <div class="panel-card">
        <div class="panel-header">
          <h2 class="panel-title">🏥 福利厚生・職場環境・庁内DX制度（ON/OFF切替）</h2>
          <span style="font-size:12px; color:#64748b;">時代が進むとテレワークや電子決裁などの新しい制度が解禁されます</span>
        </div>
        <div class="panel-body">
          <div class="welfare-grid">
            ${welfareCards}
          </div>
        </div>
      </div>
    `;
  }

  // ====== タブ5：組織改編史・アーカイブ ======
  function renderSnapshotTreeStatic(node) {
    if (!node) return '';
    const domText = (node.domains || [])
      .map((dId) => (Data.DOMAIN_MAP[dId] ? Data.DOMAIN_MAP[dId].shortName : ''))
      .filter(Boolean)
      .join('・');
    const childrenHtml =
      node.children && node.children.length > 0
        ? `<div class="tree-children">${node.children.map((c) => renderSnapshotTreeStatic(c)).join('')}</div>`
        : '';

    return `
      <div>
        <div style="border:1px solid #cbd5e1; border-left:3px solid #3b82f6; border-radius:5px; padding:5px 9px; background:#fff; display:flex; justify-content:space-between; font-size:12px; gap:8px;">
          <div>
            <span class="lvl-tag" style="font-size:10px;">${esc(node.levelLabel)}</span>
            <strong>${esc(node.name)}</strong>
            ${domText ? `<span style="color:#475569; font-size:11px; margin-left:4px;">[${esc(domText)}]</span>` : ''}
          </div>
          <span style="font-variant-numeric:tabular-nums; color:#334155; font-weight:600;">${node.headcount}/${node.quota}名</span>
        </div>
        ${childrenHtml}
      </div>
    `;
  }

  function renderMetricsSvgChart(metrics) {
    if (!metrics || metrics.length < 2) {
      return '<div style="padding:28px; text-align:center; color:#64748b;">時間を進めて月次データが蓄積されると、ここに長期推移折れ線グラフが描画されます。</div>';
    }
    const w = 820;
    const h = 260;
    const padL = 48;
    const padR = 24;
    const padT = 20;
    const padB = 34;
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
      return `<polyline fill="none" stroke="${color}" stroke-width="2.5" points="${pts}" />`;
    }

    const firstLabel = metrics[0].label;
    const midLabel = metrics[Math.floor(metrics.length / 2)].label;
    const lastLabel = metrics[metrics.length - 1].label;

    return `
      <div style="margin-bottom:10px; display:flex; gap:18px; flex-wrap:wrap; font-size:12.5px;">
        <span><strong style="color:#059669;">━━</strong> 平均充足率 (0〜130%)</span>
        <span><strong style="color:#dc2626;">━━</strong> 世間不満度 (0〜100%)</span>
        <span><strong style="color:#2563eb;">━━</strong> 総職員数 (最大目盛:${maxStaff}名)</span>
      </div>
      <svg viewBox="0 0 ${w} ${h}" style="width:100%; max-width:920px; height:auto; background:#f8fafc; border:1px solid #e2e8f0; border-radius:6px;">
        <line x1="${padL}" y1="${padT}" x2="${w - padR}" y2="${padT}" stroke="#cbd5e1" stroke-dasharray="4" />
        <line x1="${padL}" y1="${padT + plotH / 2}" x2="${w - padR}" y2="${padT + plotH / 2}" stroke="#cbd5e1" stroke-dasharray="4" />
        <line x1="${padL}" y1="${padT + plotH}" x2="${w - padR}" y2="${padT + plotH}" stroke="#94a3b8" />
        <text x="8" y="${padT + 5}" font-size="11" fill="#64748b">100%+</text>
        <text x="14" y="${padT + plotH / 2 + 4}" font-size="11" fill="#64748b">50%</text>
        <text x="20" y="${padT + plotH + 4}" font-size="11" fill="#64748b">0%</text>
        ${makePolyline((m) => m.fulfillment, 130, '#059669')}
        ${makePolyline((m) => m.dissatisfaction, 100, '#dc2626')}
        ${makePolyline((m) => m.staffCount, maxStaff, '#2563eb')}
        <text x="${padL}" y="${h - 10}" font-size="11" fill="#475569">${esc(firstLabel)}</text>
        <text x="${padL + plotW / 2 - 20}" y="${h - 10}" font-size="11" fill="#475569">${esc(midLabel)}</text>
        <text x="${w - padR - 48}" y="${h - 10}" font-size="11" fill="#475569">${esc(lastLabel)}</text>
      </svg>
    `;
  }

  function renderArchiveTab(state, org) {
    let bodyContent = '';

    if (uiState.archiveSubTab === 'timeline') {
      const items = org.history.filter((h) => uiState.timelineFilter === 'all' || h.category === uiState.timelineFilter);
      const listHtml = items
        .map(
          (h) => `
            <div class="timeline-card cat-${esc(h.category)}">
              <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
                <strong>${esc(h.title)}</strong>
                <span style="font-size:11.5px; color:#64748b;">${esc(h.dateStr)}</span>
              </div>
              ${h.detail ? `<div style="font-size:12.5px; color:#475569; margin-top:3px;">${esc(h.detail)}</div>` : ''}
              ${h.memo ? `<div style="font-size:12px; color:#1d4ed8; margin-top:3px;">📝 改編理由メモ：${esc(h.memo)}</div>` : ''}
            </div>
          `
        )
        .join('');

      bodyContent = `
        <div style="display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap; margin-bottom:12px;">
          <div style="display:flex; gap:6px; flex-wrap:wrap;">
            <button class="btn btn-sm ${uiState.timelineFilter === 'all' ? 'btn-primary' : ''}" data-action="set-tl-filter" data-filter="all">すべて (${org.history.length})</button>
            <button class="btn btn-sm ${uiState.timelineFilter === 'reorg' ? 'btn-primary' : ''}" data-action="set-tl-filter" data-filter="reorg">組織改編のみ</button>
            <button class="btn btn-sm ${uiState.timelineFilter === 'hr' ? 'btn-primary' : ''}" data-action="set-tl-filter" data-filter="hr">人事・採用</button>
            <button class="btn btn-sm ${uiState.timelineFilter === 'event' ? 'btn-primary' : ''}" data-action="set-tl-filter" data-filter="event">時代・時事イベント</button>
          </div>
          <button class="btn btn-sm" data-action="manual-snapshot">📸 現時点の組織図を手動記念保存</button>
        </div>
        <div class="timeline-list">
          ${listHtml || '<div style="padding:20px; color:#64748b;">該当する履歴はまだありません。</div>'}
        </div>
      `;
    } else if (uiState.archiveSubTab === 'compare') {
      const snaps = org.snapshots || [];
      const oldest = snaps[snaps.length - 1];
      if (!uiState.compareLeftSnapId || !snaps.find((s) => s.id === uiState.compareLeftSnapId)) {
        uiState.compareLeftSnapId = oldest ? oldest.id : null;
      }

      // 現在のライブ状態を仮想スナップショット化
      const liveSnap = {
        id: '__current__',
        label: `現在（${Models.formatYearMonth(state.date)} 最新編成）`,
        stats: {
          staffCount: org.staff.length,
          quotaTotal: Models.getUnitAggregate(org, org.rootUnitId).quota,
          sectionCount: org.units.filter((u) => u.parentId !== null && Models.getChildrenUnits(org, u.id).length === 0).length,
          deptCount: org.units.filter((u) => u.parentId !== null && Models.getChildrenUnits(org, u.id).length > 0).length,
          dissatisfaction: Math.round(org.dissatisfaction * 10) / 10,
          fund: Math.round(org.finance.fund)
        },
        tree: (function buildLive(uId) {
          const u = Models.getUnitById(org, uId);
          if (!u) return null;
          const agg = Models.getUnitAggregate(org, uId);
          return {
            name: u.name,
            levelLabel: org.levels[u.levelIndex] || '部署',
            headcount: agg.headcount,
            quota: agg.quota,
            domains: u.domains || [],
            children: Models.getChildrenUnits(org, uId).map((c) => buildLive(c.id))
          };
        })(org.rootUnitId)
      };

      const leftSnap = snaps.find((s) => s.id === uiState.compareLeftSnapId) || oldest || liveSnap;
      const rightSnap =
        uiState.compareRightSnapId === '__current__'
          ? liveSnap
          : snaps.find((s) => s.id === uiState.compareRightSnapId) || liveSnap;

      const leftOpts = snaps
        .map(
          (s) =>
            `<option value="${esc(s.id)}" ${leftSnap && leftSnap.id === s.id ? 'selected' : ''}>${esc(s.label)} (${esc(s.shortDate)})</option>`
        )
        .join('');
      const rightOpts =
        `<option value="__current__" ${uiState.compareRightSnapId === '__current__' ? 'selected' : ''}>現在（最新編成）</option>` +
        snaps
          .map(
            (s) =>
              `<option value="${esc(s.id)}" ${uiState.compareRightSnapId === s.id ? 'selected' : ''}>${esc(s.label)} (${esc(s.shortDate)})</option>`
          )
          .join('');

      bodyContent = `
        <p style="margin-top:0; font-size:12.5px; color:#475569;">
          発足当初や過去の改編時点と、現在の組織図・定員・職員数を並べて比較できます（毎年4月1日および組織改編のたびに自動保存されます）。
        </p>
        <div class="compare-grid">
          <div class="panel-card" style="background:#f8fafc;">
            <div class="panel-header">
              <strong>🕰️ 比較元（過去時点）</strong>
              <select class="form-select" style="max-width:280px;" id="compare-left-select">${leftOpts}</select>
            </div>
            <div class="panel-body">
              <div style="font-size:12px; margin-bottom:10px; background:#fff; padding:8px; border-radius:6px; border:1px solid #e2e8f0;">
                職員数：<strong>${leftSnap.stats.staffCount}名</strong>（定員${leftSnap.stats.quotaTotal}） ｜
                中間部課：<strong>${leftSnap.stats.deptCount}</strong> ／ 末端係：<strong>${leftSnap.stats.sectionCount}</strong> ｜
                不満度：<strong>${leftSnap.stats.dissatisfaction}%</strong>
              </div>
              ${renderSnapshotTreeStatic(leftSnap.tree)}
            </div>
          </div>

          <div class="panel-card" style="background:#f8fafc;">
            <div class="panel-header">
              <strong>🏛️ 比較先（現在または別時点）</strong>
              <select class="form-select" style="max-width:280px;" id="compare-right-select">${rightOpts}</select>
            </div>
            <div class="panel-body">
              <div style="font-size:12px; margin-bottom:10px; background:#fff; padding:8px; border-radius:6px; border:1px solid #e2e8f0;">
                職員数：<strong>${rightSnap.stats.staffCount}名</strong>（定員${rightSnap.stats.quotaTotal}） ｜
                中間部課：<strong>${rightSnap.stats.deptCount}</strong> ／ 末端係：<strong>${rightSnap.stats.sectionCount}</strong> ｜
                不満度：<strong>${rightSnap.stats.dissatisfaction}%</strong>
              </div>
              ${renderSnapshotTreeStatic(rightSnap.tree)}
            </div>
          </div>
        </div>
      `;
    } else if (uiState.archiveSubTab === 'abolished') {
      const abList = org.abolishedUnits || [];
      bodyContent =
        abList.length === 0
          ? '<div style="padding:24px; text-align:center; color:#64748b;">まだ統合・廃止された旧部署はありません。組織改編で統合や廃止を行うと、ここに旧部署の記録と系譜が永久保存されます。</div>'
          : `<div class="timeline-list">${abList
              .map(
                (u) => `
                  <div class="timeline-card" style="border-left-color:#64748b;">
                    <div style="display:flex; justify-content:space-between; flex-wrap:wrap;">
                      <strong>旧「${esc(u.name)}」（${esc(org.levels[u.levelIndex] || '部署')}）</strong>
                      <span style="font-size:12px; color:#64748b;">存続期間：${esc(u.foundedDate)} 〜 ${esc(u.abolishedDate)}</span>
                    </div>
                    <div style="font-size:12px; color:#475569; margin-top:4px;">
                      事由・継承先：<strong>${esc(u.abolishedReason || u.successorName)}</strong>
                    </div>
                    <div style="margin-top:6px; padding-left:8px; border-left:2px solid #cbd5e1; font-size:11.5px; color:#475569;">
                      ${(u.lineage || []).map((l) => `<div>・${esc(l.dateStr)}：${esc(l.text)}</div>`).join('')}
                    </div>
                  </div>
                `
              )
              .join('')}</div>`;
    } else {
      bodyContent = renderMetricsSvgChart(org.metricsHistory);
    }

    return `
      <div class="panel-card">
        <div class="panel-header">
          <h2 class="panel-title">📜 ${esc(org.name)} ― 組織改編史・アーカイブ</h2>
          <div style="display:flex; gap:6px; flex-wrap:wrap;">
            <button class="btn btn-sm ${uiState.archiveSubTab === 'timeline' ? 'btn-primary' : ''}" data-action="set-archive-sub" data-sub="timeline">📖 改編・行政史年表</button>
            <button class="btn btn-sm ${uiState.archiveSubTab === 'compare' ? 'btn-primary' : ''}" data-action="set-archive-sub" data-sub="compare">🕰️ 過去組織図との新旧比較 (${org.snapshots.length})</button>
            <button class="btn btn-sm ${uiState.archiveSubTab === 'abolished' ? 'btn-primary' : ''}" data-action="set-archive-sub" data-sub="abolished">🏛️ 廃止・統合部署の記録 (${(org.abolishedUnits || []).length})</button>
            <button class="btn btn-sm ${uiState.archiveSubTab === 'chart' ? 'btn-primary' : ''}" data-action="set-archive-sub" data-sub="chart">📈 長期運営推移グラフ</button>
          </div>
        </div>
        <div class="panel-body">
          ${bodyContent}
        </div>
      </div>
    `;
  }

  function renderWorkspace(app, isBackgroundTick) {
    const state = app.state;
    if (!state) return;
    const wsEl = document.getElementById('workspace-root');
    if (!wsEl) return;

    // 入力欄・セレクト操作中はバックグラウンドティックでフォーカスを奪わない
    if (isBackgroundTick) {
      const active = document.activeElement;
      if (active && wsEl.contains(active)) {
        const tag = active.tagName;
        if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') {
          return;
        }
      }
      // 名簿・給与・アーカイブは月替わり以外の通常日ティックでは再描画不要（高速＆安定）
      if (
        state.date.day !== 1 &&
        (uiState.activeTab === 'staff' || uiState.activeTab === 'hr' || uiState.activeTab === 'archive')
      ) {
        return;
      }
    }

    const org = getActiveOrg(state);
    if (uiState.activeTab === 'org') {
      wsEl.innerHTML = renderOrgTab(state, org);
    } else if (uiState.activeTab === 'demand') {
      wsEl.innerHTML = renderDemandTab(state, org);
    } else if (uiState.activeTab === 'staff') {
      wsEl.innerHTML = renderStaffTab(state, org);
    } else if (uiState.activeTab === 'hr') {
      wsEl.innerHTML = renderHrFinanceTab(state, org);
    } else if (uiState.activeTab === 'archive') {
      wsEl.innerHTML = renderArchiveTab(state, org);
    }
  }

  function renderAll(app, isBackgroundTick) {
    renderChrome(app);
    renderWorkspace(app, isBackgroundTick);
  }

  // ====== モーダルダイアログ群 ======
  function closeModal() {
    const modalRoot = document.getElementById('modal-root');
    if (modalRoot) modalRoot.innerHTML = '';
  }

  function buildDomainCheckboxes(selectedIds) {
    const set = {};
    (selectedIds || []).forEach((id) => {
      set[id] = true;
    });
    return `
      <div class="domain-check-grid">
        ${Data.DOMAINS.map(
          (d) => `
            <label class="domain-check-item">
              <input type="checkbox" name="modal-domain" value="${esc(d.id)}" ${set[d.id] ? 'checked' : ''}>
              <span>${esc(d.name)}</span>
            </label>
          `
        ).join('')}
      </div>
    `;
  }

  // 1. 新部署設置モーダル
  function openCreateUnitModal(app) {
    const org = getActiveOrg(app.state);
    const parent = Models.getUnitById(org, uiState.selectedUnitId) || Models.getUnitById(org, org.rootUnitId);
    const maxLevel = org.levels.length - 1;
    const defaultLevel = Math.min(maxLevel, parent.levelIndex + 1);

    const levelOptions = org.levels
      .map((lbl, idx) => {
        if (idx <= parent.levelIndex) return '';
        return `<option value="${idx}" ${idx === defaultLevel ? 'selected' : ''}>${esc(lbl)}</option>`;
      })
      .join('');

    const modalRoot = document.getElementById('modal-root');
    modalRoot.innerHTML = `
      <div class="modal-backdrop">
        <div class="modal-box">
          <div class="modal-header">
            <h3 class="modal-title">➕ 「${esc(parent.name)}」の傘下に新部署を設置</h3>
            <button class="btn btn-sm" data-action="close-modal">✕</button>
          </div>
          <div class="modal-body">
            <div class="form-group">
              <label class="form-label">新設する部署の階層区分</label>
              <select class="form-select" id="modal-unit-level">${levelOptions}</select>
            </div>
            <div class="form-group">
              <label class="form-label">新しい部署名（例：感染症対策係、DX推進課、危機管理室 など）</label>
              <input type="text" class="form-input" id="modal-unit-name" placeholder="部署名を入力...">
            </div>
            <div class="form-group">
              <label class="form-label">定員枠（実働係・直轄室の場合は3〜8名が目安。中間統括部課なら0名でOK）</label>
              <input type="number" class="form-input" id="modal-unit-quota" value="${defaultLevel === maxLevel ? 4 : 0}" min="0" max="30">
            </div>
            <div class="form-group">
              <label class="form-label">所掌業務（末端の係・実働対策室に割り当てる業務を選択。1〜2業務に絞ると高効率！）</label>
              ${buildDomainCheckboxes([])}
            </div>
            <div class="form-group">
              <label style="display:flex; align-items:center; gap:6px; font-size:12.5px; cursor:pointer;">
                <input type="checkbox" id="modal-autofill-idle" checked>
                人事待機枠に未配属職員がいれば自動的に定員まで初期配属する
              </label>
            </div>
            <div class="form-group">
              <label class="form-label">改編理由メモ（任意・年表と部署系譜に記録されます）</label>
              <input type="text" class="form-input" id="modal-unit-memo" placeholder="例：感染症拡大に備えた専門係の独立新設">
            </div>
          </div>
          <div class="modal-footer">
            <button class="btn" data-action="close-modal">キャンセル</button>
            <button class="btn btn-primary" data-action="confirm-create-unit" data-parent-id="${esc(parent.id)}">この内容で新設する</button>
          </div>
        </div>
      </div>
    `;
    const input = document.getElementById('modal-unit-name');
    if (input) input.focus();
  }

  // 2. 名称・定員・業務編集モーダル
  function openEditUnitModal(app) {
    const org = getActiveOrg(app.state);
    const unit = Models.getUnitById(org, uiState.selectedUnitId);
    if (!unit) return;
    const isRoot = unit.parentId === null;

    const modalRoot = document.getElementById('modal-root');
    modalRoot.innerHTML = `
      <div class="modal-backdrop">
        <div class="modal-box">
          <div class="modal-header">
            <h3 class="modal-title">✏️ 「${esc(unit.name)}」の名称・定員・所掌業務を編集</h3>
            <button class="btn btn-sm" data-action="close-modal">✕</button>
          </div>
          <div class="modal-body">
            <div class="form-group">
              <label class="form-label">部署名（改称すると系譜と年表に記録されます）</label>
              <input type="text" class="form-input" id="modal-edit-name" value="${esc(unit.name)}">
            </div>
            ${
              !isRoot
                ? `
                  <div class="form-group">
                    <label class="form-label">直属定員枠（名）</label>
                    <input type="number" class="form-input" id="modal-edit-quota" value="${unit.quota || 0}" min="0" max="40">
                  </div>
                  <div class="form-group">
                    <label class="form-label">所掌業務（チェックで追加・解除）</label>
                    ${buildDomainCheckboxes(unit.domains || [])}
                  </div>
                `
                : '<p style="font-size:12px; color:#64748b;">最上位機関の名称を変更できます。</p>'
            }
            <div class="form-group">
              <label class="form-label">改編理由メモ（任意）</label>
              <input type="text" class="form-input" id="modal-edit-memo" placeholder="例：時代の変化に合わせ電算情報係からDX推進係へ改称">
            </div>
          </div>
          <div class="modal-footer">
            <button class="btn" data-action="close-modal">キャンセル</button>
            <button class="btn btn-primary" data-action="confirm-edit-unit" data-unit-id="${esc(unit.id)}">変更を決裁する</button>
          </div>
        </div>
      </div>
    `;
  }

  // 3. 昇格・格下げモーダル
  function openLevelUnitModal(app, dir) {
    const org = getActiveOrg(app.state);
    const unit = Models.getUnitById(org, uiState.selectedUnitId);
    if (!unit || unit.parentId === null) return;
    const targetLevel = dir === 'promote' ? unit.levelIndex - 1 : unit.levelIndex + 1;
    const targetLabel = org.levels[targetLevel];
    if (!targetLabel) return;

    const word = dir === 'promote' ? '昇格（格上げ）' : '格下げ再編';
    const modalRoot = document.getElementById('modal-root');
    modalRoot.innerHTML = `
      <div class="modal-backdrop">
        <div class="modal-box">
          <div class="modal-header">
            <h3 class="modal-title">${dir === 'promote' ? '⬆️' : '⬇️'} 「${esc(unit.name)}」を${esc(targetLabel)}へ${word}</h3>
            <button class="btn btn-sm" data-action="close-modal">✕</button>
          </div>
          <div class="modal-body">
            <p style="font-size:13px; color:#475569; margin-top:0;">
              現在の階層「<strong>${esc(org.levels[unit.levelIndex])}</strong>」から「<strong>${esc(targetLabel)}</strong>」へ変更します。合わせて名称を変更することも可能です（例：〇〇係 → 〇〇課・室）。
            </p>
            <div class="form-group">
              <label class="form-label">改組後の部署名</label>
              <input type="text" class="form-input" id="modal-lvl-name" value="${esc(unit.name)}">
            </div>
            <div class="form-group">
              <label class="form-label">改編理由メモ（任意）</label>
              <input type="text" class="form-input" id="modal-lvl-memo" placeholder="例：業務重要度の高まりに伴う課への格上げ">
            </div>
          </div>
          <div class="modal-footer">
            <button class="btn" data-action="close-modal">キャンセル</button>
            <button class="btn btn-primary" data-action="confirm-level-unit" data-unit-id="${esc(unit.id)}" data-dir="${esc(dir)}">${word}を実行</button>
          </div>
        </div>
      </div>
    `;
  }

  // 4. 上位部署の移管モーダル
  function openMoveUnitModal(app) {
    const org = getActiveOrg(app.state);
    const unit = Models.getUnitById(org, uiState.selectedUnitId);
    if (!unit || unit.parentId === null) return;
    const descIds = Models.getDescendantUnitIds(org, unit.id);
    const maxLevel = org.levels.length - 1;

    const candidates = org.units.filter(
      (u) => u.id !== unit.id && descIds.indexOf(u.id) === -1 && u.levelIndex < maxLevel
    );
    const opts = candidates
      .map(
        (u) =>
          `<option value="${esc(u.id)}" ${u.id === unit.parentId ? 'selected' : ''}>[${esc(org.levels[u.levelIndex])}] ${esc(Models.getUnitPathNames(org, u.id))}</option>`
      )
      .join('');

    const modalRoot = document.getElementById('modal-root');
    modalRoot.innerHTML = `
      <div class="modal-backdrop">
        <div class="modal-box">
          <div class="modal-header">
            <h3 class="modal-title">🔀 「${esc(unit.name)}」の上位組織を移管</h3>
            <button class="btn btn-sm" data-action="close-modal">✕</button>
          </div>
          <div class="modal-body">
            <div class="form-group">
              <label class="form-label">新しい移管先（親部署）を選択</label>
              <select class="form-select" id="modal-move-parent">${opts}</select>
            </div>
            <div class="form-group">
              <label class="form-label">改編理由メモ（任意）</label>
              <input type="text" class="form-input" id="modal-move-memo" placeholder="例：窓口・福祉連携強化のため市民福祉部傘下へ移管">
            </div>
          </div>
          <div class="modal-footer">
            <button class="btn" data-action="close-modal">キャンセル</button>
            <button class="btn btn-primary" data-action="confirm-move-unit" data-unit-id="${esc(unit.id)}">移管を決裁する</button>
          </div>
        </div>
      </div>
    `;
  }

  // 5. 他部署との統合モーダル
  function openMergeUnitModal(app) {
    const org = getActiveOrg(app.state);
    const unit = Models.getUnitById(org, uiState.selectedUnitId);
    if (!unit || unit.parentId === null) return;
    const descIds = Models.getDescendantUnitIds(org, unit.id);

    const candidates = org.units.filter((u) => {
      if (u.parentId === null || u.id === unit.id) return false;
      if (descIds.indexOf(u.id) !== -1) return false;
      const theirDesc = Models.getDescendantUnitIds(org, u.id);
      if (theirDesc.indexOf(unit.id) !== -1) return false;
      return true;
    });

    if (candidates.length === 0) {
      showToast('統合できる他部署がありません', '親子関係にない別の部署が必要です。', 'warn');
      return;
    }

    const opts = candidates
      .map(
        (u) =>
          `<option value="${esc(u.id)}">[${esc(org.levels[u.levelIndex])}] ${esc(Models.getUnitPathNames(org, u.id))}（定員${u.quota}）</option>`
      )
      .join('');

    const modalRoot = document.getElementById('modal-root');
    modalRoot.innerHTML = `
      <div class="modal-backdrop">
        <div class="modal-box">
          <div class="modal-header">
            <h3 class="modal-title">🔗 「${esc(unit.name)}」と他部署を統合（合併）</h3>
            <button class="btn btn-sm" data-action="close-modal">✕</button>
          </div>
          <div class="modal-body">
            <p style="font-size:12.5px; color:#475569; margin-top:0;">
              選択した相手部署の<strong>所属職員・所掌業務・傘下部署</strong>をすべて引き継ぎ、相手部署は「統合廃止アーカイブ」へ歴史保存されます。
            </p>
            <div class="form-group">
              <label class="form-label">統合する相手部署</label>
              <select class="form-select" id="modal-merge-target">${opts}</select>
            </div>
            <div class="form-group">
              <label class="form-label">統合後の新しい部署名</label>
              <input type="text" class="form-input" id="modal-merge-name" value="${esc(unit.name)}">
            </div>
            <div class="form-group">
              <label class="form-label">改編理由メモ（任意）</label>
              <input type="text" class="form-input" id="modal-merge-memo" placeholder="例：行財政改革に伴う関連係の集約・ワンストップ化">
            </div>
          </div>
          <div class="modal-footer">
            <button class="btn" data-action="close-modal">キャンセル</button>
            <button class="btn btn-primary" data-action="confirm-merge-unit" data-unit-id="${esc(unit.id)}">2部署を統合する</button>
          </div>
        </div>
      </div>
    `;
  }

  // 6. 部署廃止確認モーダル
  function openAbolishUnitModal(app) {
    const org = getActiveOrg(app.state);
    const unit = Models.getUnitById(org, uiState.selectedUnitId);
    if (!unit || unit.parentId === null) return;
    const agg = Models.getUnitAggregate(org, unit.id);
    const subCount = Models.getDescendantUnitIds(org, unit.id).length;

    const modalRoot = document.getElementById('modal-root');
    modalRoot.innerHTML = `
      <div class="modal-backdrop">
        <div class="modal-box">
          <div class="modal-header">
            <h3 class="modal-title">🗑️ 「${esc(unit.name)}」の廃止確認</h3>
            <button class="btn btn-sm" data-action="close-modal">✕</button>
          </div>
          <div class="modal-body">
            <p style="font-size:13px; color:#0f172a; margin-top:0;">
              「<strong>${esc(unit.name)}</strong>」${subCount > 0 ? `および傘下 ${subCount} 部署` : ''}を廃止しますか？
            </p>
            <ul style="font-size:12.5px; color:#475569;">
              <li>所属している職員 <strong>${agg.headcount}名</strong> は解雇されず「人事待機枠」へ移ります（すぐに他部署へ再配置できます）。</li>
              <li>この部署のこれまでの系譜は「廃止・統合部署の記録」に永久保存されます。</li>
            </ul>
            <div class="form-group">
              <label class="form-label">廃止理由メモ（任意）</label>
              <input type="text" class="form-input" id="modal-abolish-memo" placeholder="例：緊急事態収束に伴う臨時対策室の廃止">
            </div>
          </div>
          <div class="modal-footer">
            <button class="btn" data-action="close-modal">キャンセル</button>
            <button class="btn btn-danger" data-action="confirm-abolish-unit" data-unit-id="${esc(unit.id)}">廃止を実行する</button>
          </div>
        </div>
      </div>
    `;
  }

  // 7. この部署へ職員を呼ぶモーダル
  function openAssignHereModal(app) {
    const org = getActiveOrg(app.state);
    const unit = Models.getUnitById(org, uiState.selectedUnitId);
    if (!unit) return;

    const candidates = org.staff
      .filter((s) => s.unitId !== unit.id)
      .map((s) => ({
        staff: s,
        fit: Math.round(Models.scoreStaffForUnit(org, s, unit))
      }))
      .sort((a, b) => {
        const aIdle = a.staff.unitId === null ? 1 : 0;
        const bIdle = b.staff.unitId === null ? 1 : 0;
        return bIdle - aIdle || b.fit - a.fit;
      });

    const rows = candidates
      .slice(0, 40)
      .map(({ staff, fit }) => {
        const jt = Data.JOB_TYPE_MAP[staff.jobType];
        const curLoc = staff.unitId ? Models.getUnitNameById(org, staff.unitId) : '★人事待機枠';
        const quals = staff.qualifications.map((q) => (Data.QUAL_MAP[q] ? Data.QUAL_MAP[q].name : '')).join('・');
        return `
          <tr>
            <td><strong>${esc(staff.name)}</strong> (${staff.age}歳)</td>
            <td>${esc(jt.short)}</td>
            <td>${esc(curLoc)}</td>
            <td style="font-size:11.5px;">${esc(quals || '-')}</td>
            <td><strong>${fit}</strong></td>
            <td>
              <button class="btn btn-sm btn-primary" data-action="quick-pull-staff" data-staff-id="${esc(staff.id)}" data-target-unit="${esc(unit.id)}">ここへ異動</button>
            </td>
          </tr>
        `;
      })
      .join('');

    const modalRoot = document.getElementById('modal-root');
    modalRoot.innerHTML = `
      <div class="modal-backdrop">
        <div class="modal-box modal-lg">
          <div class="modal-header">
            <h3 class="modal-title">👤 「${esc(unit.name)}」へ職員を異動配置（適性順）</h3>
            <button class="btn btn-sm" data-action="close-modal">✕</button>
          </div>
          <div class="modal-body">
            <table class="data-table">
              <thead>
                <tr><th>氏名</th><th>職種</th><th>現所属</th><th>保有資格</th><th>適性値</th><th>発令</th></tr>
              </thead>
              <tbody>${rows || '<tr><td colspan="6">異動可能な他部署職員がいません。</td></tr>'}</tbody>
            </table>
          </div>
          <div class="modal-footer">
            <button class="btn" data-action="close-modal">閉じる</button>
          </div>
        </div>
      </div>
    `;
  }

  // 8. 職員個人カルテ＆異動モーダル
  function openStaffDetailModal(app, staffId) {
    const org = getActiveOrg(app.state);
    const st = org.staff.find((s) => s.id === staffId);
    if (!st) return;
    const rank = Data.RANKS[st.rankIndex] || Data.RANKS[0];
    const jt = Data.JOB_TYPE_MAP[st.jobType];
    const canEdit = !org.aiControlled;

    const unitOpts =
      `<option value="" ${st.unitId === null ? 'selected' : ''}>人事待機枠（未配属）</option>` +
      org.units
        .filter((u) => u.parentId !== null)
        .map(
          (u) =>
            `<option value="${esc(u.id)}" ${st.unitId === u.id ? 'selected' : ''}>[${esc(org.levels[u.levelIndex])}] ${esc(Models.getUnitPathNames(org, u.id))} (${org.staff.filter((x) => x.unitId === u.id).length}/${u.quota}名)</option>`
        )
        .join('');

    const qualBadges = st.qualifications
      .map((q) => (Data.QUAL_MAP[q] ? `<span class="domain-chip">${esc(Data.QUAL_MAP[q].name)}</span>` : ''))
      .join(' ');
    const specBadges = st.specialties
      .map((d) => (Data.DOMAIN_MAP[d] ? `<span class="domain-chip">${esc(Data.DOMAIN_MAP[d].name)}</span>` : ''))
      .join(' ');

    const careerHtml = (st.careerLog || [])
      .slice()
      .reverse()
      .map((c) => `<div class="lineage-item"><span class="lineage-date">${esc(c.dateStr)}</span>${esc(c.text)}</div>`)
      .join('');

    const modalRoot = document.getElementById('modal-root');
    modalRoot.innerHTML = `
      <div class="modal-backdrop">
        <div class="modal-box">
          <div class="modal-header">
            <h3 class="modal-title">🪪 職員人事カルテ：${esc(st.name)}（${st.age}歳）</h3>
            <button class="btn btn-sm" data-action="close-modal">✕</button>
          </div>
          <div class="modal-body">
            <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px; background:#f8fafc; padding:12px; border-radius:6px; border:1px solid #e2e8f0; margin-bottom:12px; font-size:12.5px;">
              <div><strong>職位：</strong>${esc(rank.name)}</div>
              <div><strong>職種区分：</strong>${esc(jt.name)}</div>
              <div><strong>入庁年・勤続：</strong>${st.joinYear}年入庁（勤続${st.serviceYears}年）</div>
              <div><strong>最終学歴：</strong>${esc(st.education)}</div>
              <div><strong>保有資格：</strong>${qualBadges || 'なし'}</div>
              <div><strong>得意分野：</strong>${specBadges || 'なし'}</div>
            </div>

            <div class="diag-grid">
              <div class="diag-box"><div class="diag-box-label">実務処理 / 政策企画</div><div class="diag-box-val">${st.stats.clerical} / ${st.stats.policy}</div></div>
              <div class="diag-box"><div class="diag-box-label">調整統率 / 専門知見</div><div class="diag-box-val">${st.stats.coordination} / ${st.stats.expertise}</div></div>
              <div class="diag-box"><div class="diag-box-label">士気 / 疲労 / 習熟</div><div class="diag-box-val">${st.morale} / ${st.fatigue} / ${st.familiarity}%</div></div>
            </div>

            <div class="form-group">
              <label class="form-label">配置転換（異動先部署の指定）</label>
              <div style="display:flex; gap:8px;">
                <select class="form-select" id="modal-staff-dest" ${!canEdit ? 'disabled' : ''}>${unitOpts}</select>
                <button class="btn btn-primary" data-action="confirm-transfer-staff" data-staff-id="${esc(st.id)}" ${!canEdit ? 'disabled' : ''}>異動発令</button>
              </div>
            </div>

            <strong style="font-size:12.5px; display:block; margin:12px 0 6px 0;">📜 個人異動・任用履歴</strong>
            <div class="lineage-list">${careerHtml}</div>
          </div>
          <div class="modal-footer">
            <button class="btn" data-action="close-modal">閉じる</button>
          </div>
        </div>
      </div>
    `;
  }

  // 9. 即戦力中途採用モーダル
  function openEmergencyRecruitModal(app) {
    const org = getActiveOrg(app.state);
    const jobOpts = Data.JOB_TYPES.map((j) => `<option value="${esc(j.id)}">${esc(j.name)}</option>`).join('');
    const unitOpts =
      `<option value="">人事待機枠へ入れる（あとで配属）</option>` +
      org.units
        .filter((u) => Models.isOperationalUnit(org, u))
        .map((u) => `<option value="${esc(u.id)}">${esc(Models.getUnitPathNames(org, u.id))} (${org.staff.filter((x) => x.unitId === u.id).length}/${u.quota}名)</option>`)
        .join('');

    const modalRoot = document.getElementById('modal-root');
    modalRoot.innerHTML = `
      <div class="modal-backdrop">
        <div class="modal-box">
          <div class="modal-header">
            <h3 class="modal-title">🎓 即戦力・専門職の中途採用</h3>
            <button class="btn btn-sm" data-action="close-modal">✕</button>
          </div>
          <div class="modal-body">
            <p style="font-size:12.5px; color:#475569; margin-top:0;">
              感染症拡大やDX対応など急な需要増に対し、年度途中でも社会人経験者・有資格者を緊急採用できます（採用・研修費：<strong>1名あたり 280万円</strong> ／ 現在基金：${Math.round(org.finance.fund).toLocaleString()}万円）。
            </p>
            <div class="form-group">
              <label class="form-label">募集する専門職種</label>
              <select class="form-select" id="modal-rec-job">${jobOpts}</select>
            </div>
            <div class="form-group">
              <label class="form-label">採用人数（1〜8名）</label>
              <input type="number" class="form-input" id="modal-rec-count" value="2" min="1" max="8">
            </div>
            <div class="form-group">
              <label class="form-label">初期配属先</label>
              <select class="form-select" id="modal-rec-unit">${unitOpts}</select>
            </div>
          </div>
          <div class="modal-footer">
            <button class="btn" data-action="close-modal">キャンセル</button>
            <button class="btn btn-primary" data-action="confirm-emergency-recruit">中途採用を実施する</button>
          </div>
        </div>
      </div>
    `;
  }

  // 10. 新規ゲーム開始・設定モーダル
  function openNewGameModal(app, canCancel) {
    const curTier = (app.state && app.state.playerTier) || 'municipality';
    const curMode = (app.state && app.state.gameMode) || 'single_ai';
    const curYear = 2025;

    const orgCards = Data.ORG_TEMPLATES.map(
      (tpl) => `
        <div class="choice-card ${tpl.tier === curTier ? 'selected' : ''}" data-action="pick-ng-org" data-tier="${esc(tpl.tier)}">
          <div style="font-size:15px; font-weight:700;">${tpl.icon} ${esc(tpl.tierLabel)}：${esc(tpl.name)}</div>
          <div style="font-size:11.5px; color:#1d4ed8; font-weight:600; margin:2px 0 5px 0;">階層：${tpl.levels.map(esc).join(' › ')}</div>
          <div style="font-size:12px; color:#475569;">${esc(tpl.desc)}</div>
        </div>
      `
    ).join('');

    const yearCards = Data.START_SCENARIOS.map(
      (sc) => `
        <div class="choice-card ${sc.year === curYear ? 'selected' : ''}" data-action="pick-ng-year" data-year="${sc.year}">
          <div style="font-size:11px; font-weight:700; color:#1d4ed8;">${esc(sc.badge)}</div>
          <div style="font-size:13.5px; font-weight:700; margin:2px 0 4px 0;">${esc(sc.title)}</div>
          <div style="font-size:12px; color:#475569;">${esc(sc.desc)}</div>
        </div>
      `
    ).join('');

    const modalRoot = document.getElementById('modal-root');
    modalRoot.innerHTML = `
      <div class="modal-backdrop">
        <div class="modal-box modal-lg">
          <div class="modal-header">
            <h3 class="modal-title">🏛️ 役所組織運営ゲーム ― 新規運営スタート設定</h3>
            ${canCancel ? '<button class="btn btn-sm" data-action="close-modal">✕</button>' : ''}
          </div>
          <div class="modal-body" id="newgame-form-box" data-sel-tier="${esc(curTier)}" data-sel-mode="${esc(curMode)}" data-sel-year="${curYear}">
            <div class="form-group">
              <label class="form-label">1. 管理モードを選択</label>
              <div class="choice-grid">
                <div class="choice-card ${curMode === 'single_ai' ? 'selected' : ''}" data-action="pick-ng-mode" data-mode="single_ai">
                  <div style="font-weight:700;">👤 単一組織専任 ＋ 他機関AI自動運営モード（おすすめ）</div>
                  <div style="font-size:12px; color:#475569; margin-top:4px;">選んだ1つの役所をじっくり運営し、他の省庁・県・市・団体はAIが時世に合わせて自動で改編・連携します。</div>
                </div>
                <div class="choice-card ${curMode === 'full_control' ? 'selected' : ''}" data-action="pick-ng-mode" data-mode="full_control">
                  <div style="font-weight:700;">🌐 国〜都道府県〜市町村〜団体 全体統括モード</div>
                  <div style="font-size:12px; color:#475569; margin-top:4px;">国の省庁から県庁・市役所・公社まですべての組織図と人事をプレイヤー自身が横断的に操作できます。</div>
                </div>
              </div>
            </div>

            <div class="form-group">
              <label class="form-label">2. 最初に担当する組織を選択（省庁・都道府県・市町村・その他団体）</label>
              <div class="choice-grid" id="ng-org-grid">
                ${orgCards}
              </div>
            </div>

            <div class="form-group">
              <label class="form-label">任意の組織名カスタマイズ（空欄なら上記の標準名称になります）</label>
              <input type="text" class="form-input" id="ng-custom-name" placeholder="例：さくら市役所、厚生環境省、みどり県庁 など自由に入力可能">
            </div>

            <div class="form-group">
              <label class="form-label">3. 開始する時代を選択（どの時代から始めても歴史が未来へ進行します）</label>
              <div class="choice-grid" id="ng-year-grid">
                ${yearCards}
              </div>
            </div>
          </div>
          <div class="modal-footer">
            ${canCancel ? '<button class="btn" data-action="close-modal">キャンセル</button>' : ''}
            <button class="btn btn-primary" data-action="start-newgame-confirm" style="padding:9px 20px; font-size:14px;">🚀 この設定で行政運営を開始する</button>
          </div>
        </div>
      </div>
    `;
  }

  GovSim.UI = {
    uiState,
    getActiveOrg,
    showToast,
    renderChrome,
    renderWorkspace,
    renderAll,
    closeModal,
    openCreateUnitModal,
    openEditUnitModal,
    openLevelUnitModal,
    openMoveUnitModal,
    openMergeUnitModal,
    openAbolishUnitModal,
    openAssignHereModal,
    openStaffDetailModal,
    openEmergencyRecruitModal,
    openNewGameModal
  };
})();
