(function () {
  'use strict';

  const GovSim = (window.GovSim = window.GovSim || {});
  const Data = GovSim.Data;
  const Models = GovSim.Models;
  const Sim = GovSim.Sim;
  const Charts = GovSim.Charts;
  const Juris = GovSim.Juris;
  const Parliament = GovSim.Parliament;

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
    windows: [],
    topZ: 20,
    focusedWinId: null,
    lastTileMode: null,
    uiScale: 1.0,
    selectedUnitId: null,
    collapsedUnits: {},
    orgTreeFilter: '',
    orgAreaFilter: 'all', // 'all' | 'hq' | 'regional'
    causalPopoverOpen: false,
    reorgTab: 'edit',
    pickedMoveParentId: null,
    pickedSplitParentBId: null,
    pickedMergeTargetId: null,
    vtpSearch: '',
    vtpDeptFilter: 'all',
    vtpDivFilter: 'all',
    splitFormDraft: null,
    moveFormMemo: '',
    lastCreateUnitType: null,
    lastCreateQuota: null,
    quickCreateParentId: null,
    // D&D 組織構造エディタ状態（既定は改編前後対照シームレスD&D編集）
    editorMode: 'compare', // 'compare' | 'dnd'
    editorCompareOnlyChanges: false,
    editorDeptFilter: 'all',
    editorDivFilter: 'all',
    editorSearch: '',
    editorCollapsed: {},
    // 職制・専門職区分ウィンドウ状態
    posSubTab: 'positions', // 'positions' | 'jobs'
    // 一括改編ウィンドウ状態
    bulkMode: 'convert_type', // 'convert_type' | 'rename_keyword' | 'adjust_quota'
    bulkScopeId: 'all',
    // 人事ボード状態
    hrSubTab: 'board',
    boardSourceUnitId: '__idle__',
    boardSelectedStaffIds: {},
    boardDestUnitId: null,
    recruitDestUnitId: null,
    ledgerPage: 1,
    ledgerSearch: '',
    ledgerJob: 'all',
    ledgerExam: 'all',
    ledgerSort: 'grade',
    // 統計・アーカイブ・需要内訳状態
    selectedDemandDomainId: 'civil_reg',
    demandBreakdownOpen: false,
    cachedProposals: [],
    jurisSubId: null,
    jurisTargetTier: null,
    jurisFunded: true,
    jurisSearch: '',
    jurisCatFilter: 'all',
    showHints: false,
    statsSubTab: 'budget',
    archiveSubTab: 'timeline',
    timelineFilter: 'all',
    compareLeftSnapId: null,
    compareRightSnapId: '__current__',
    diskSaves: [],
    // シームレス行政地図・SLGレイアウト状態 (v2.0)
    activeNavCategory: 'map', // 'map' | 'org' | 'demand' | 'parliament' | 'hr' | 'archive'
    activeDrawerTab: null, // null (地図全画面) | 'org' | 'org_editor' | ...
    drawerWide: false,
    activeModal: null, // { id, type, title, payload } | null
    mapScale: null,
    mapLayer: 'demand',
    mapDomainFilter: 'all',
    mapSelectedRegionId: null,
    mapDossierCollapsed: false,
    mapZoneListClosed: false,
    mapZoom: 1.0,
    mapPanX: 0,
    mapPanY: 0,
    _kpiPrev: {}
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
    const exists =
      uiState.selectedUnitId &&
      (Models.getUnitById(org, uiState.selectedUnitId) ||
        (Models.getProjectedUnitById && Models.getProjectedUnitById(org, uiState.selectedUnitId)));
    if (!exists) {
      const firstChild = Models.getChildrenUnits(org, org.rootUnitId)[0];
      uiState.selectedUnitId = firstChild ? firstChild.id : org.rootUnitId;
    }
  }

  function showToast(title, body, severity) {
    const container = document.getElementById('toast-root');
    if (!container) return;
    const item = document.createElement('div');
    item.className = `toast-item ${severity === 'critical' ? 'critical' : severity === 'warn' ? 'warn' : ''}`;
    item.innerHTML = `<div class="toast-title">${esc(title)}</div><div>${esc(body).replace(/\n/g, '<br>')}</div>`;
    container.appendChild(item);
    setTimeout(() => {
      if (item.parentNode) item.parentNode.removeChild(item);
    }, 5500);
  }

  // ====== 右クリック・コンテキストメニュー ======
  function closeContextMenu() {
    const root = document.getElementById('context-menu-root');
    if (root) root.innerHTML = '';
  }

  function openContextMenu(x, y, headerTitle, items) {
    const root = document.getElementById('context-menu-root');
    if (!root) return;
    const rowsHtml = items
      .map((it) => {
        if (it.sep) return '<div class="ctx-sep"></div>';
        const attrs = Object.keys(it.attrs || {})
          .map((k) => `${k}="${esc(it.attrs[k])}"`)
          .join(' ');
        return `<button type="button" class="ctx-item ${it.danger ? 'danger' : ''}" data-action="${esc(it.action)}" ${attrs} ${it.disabled ? 'disabled' : ''}>${esc(it.label)}</button>`;
      })
      .join('');

    root.innerHTML = `
      <div class="ctx-menu" style="left:${x}px; top:${y}px;">
        <div class="ctx-header">${esc(headerTitle)}</div>
        ${rowsHtml}
      </div>
    `;
    const menuEl = root.querySelector('.ctx-menu');
    if (menuEl) {
      const rect = menuEl.getBoundingClientRect();
      const left = Math.min(x, Math.max(8, window.innerWidth - rect.width - 10));
      const top = Math.min(y, Math.max(8, window.innerHeight - rect.height - 10));
      menuEl.style.left = `${left}px`;
      menuEl.style.top = `${top}px`;
    }
  }

  // ====== カスタム確認モーダル（破壊的操作の誤クリック防止） ======
  let activeConfirmResolver = null;

  function isConfirmDialogOpen() {
    const root = document.getElementById('confirm-modal-root');
    return Boolean(activeConfirmResolver && root && root.innerHTML);
  }

  function closeConfirmDialog(result) {
    const root = document.getElementById('confirm-modal-root');
    if (root) root.innerHTML = '';
    const resolver = activeConfirmResolver;
    activeConfirmResolver = null;
    if (typeof resolver === 'function') resolver(Boolean(result));
  }

  function confirmDialog(opts) {
    opts = opts || {};
    if (activeConfirmResolver) closeConfirmDialog(false);
    const root = document.getElementById('confirm-modal-root');
    if (!root) return Promise.resolve(true);

    const title = opts.title || '操作の確認';
    const message = opts.message || 'この操作を実行してもよろしいですか？';
    const confirmText = opts.confirmText || '実行する';
    const cancelText = opts.cancelText || 'キャンセル';
    const danger = Boolean(opts.danger);

    return new Promise((resolve) => {
      activeConfirmResolver = resolve;
      root.innerHTML = `
        <div class="confirm-backdrop" data-confirm-cancel="1">
          <div class="confirm-dialog" role="dialog" aria-modal="true" aria-label="${esc(title)}">
            <div class="confirm-title">${esc(title)}</div>
            <div class="confirm-message">${esc(message).replace(/\n/g, '<br>')}</div>
            <div class="confirm-actions">
              <button type="button" class="btn" data-confirm-cancel="1">${esc(cancelText)}</button>
              <button type="button" class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-confirm-ok="1">${esc(confirmText)}</button>
            </div>
          </div>
        </div>
      `;
      const okBtn = root.querySelector('[data-confirm-ok="1"]');
      if (okBtn && typeof okBtn.focus === 'function') {
        try { okBtn.focus(); } catch (_) {}
      }
    });
  }

  // ====== v2.0 現代SLGレイアウト：6カテゴリ統合ドロワー＆モーダル管理 ======
  const NAV_CATEGORIES = [
    {
      id: 'map',
      icon: '🗺️',
      label: '地図',
      shortcut: 'M',
      title: 'シームレス行政地図へフォーカス (M)',
      tabs: []
    },
    {
      id: 'org',
      icon: '🏛️',
      label: '組織',
      shortcut: 'O',
      title: '組織図・構造D&D編集・改編案・一括改編 (O)',
      tabs: [
        { type: 'org', label: '🗂️ 組織図', wideDefault: true },
        { type: 'org_editor', label: '🧭 対照D&D', wideDefault: true },
        { type: 'reorg', label: '🛠️ 改編案', wideDefault: false },
        { type: 'bulk', label: '🔄 一括改編', wideDefault: false }
      ]
    },
    {
      id: 'demand',
      icon: '📊',
      label: '需要',
      shortcut: 'D',
      title: '行政需要・時事イベント・所掌権限マップ (D)',
      tabs: [
        { type: 'demand', label: '📊 需要・時事', wideDefault: false },
        { type: 'juris', label: '🗺️ 所掌・権限', wideDefault: true }
      ]
    },
    {
      id: 'parliament',
      icon: '⚖️',
      label: '財政',
      shortcut: 'B',
      title: '議会・予算採決・選挙・公会計統計 (B / S)',
      tabs: [
        { type: 'parliament', label: '🏛️ 議会・選挙', wideDefault: false },
        { type: 'stats', label: '📈 公会計・統計', wideDefault: false }
      ]
    },
    {
      id: 'hr',
      icon: '👥',
      label: '人事',
      shortcut: 'H',
      title: '人事異動・採用試験・会計年度任用・職制・政策 (H)',
      tabs: [
        { type: 'hr', label: '👥 人事・採用・臨任', wideDefault: true },
        { type: 'positions', label: '🎖️ 職制・専門職', wideDefault: false },
        { type: 'policy', label: '⚙️ 政策・自動化', wideDefault: false }
      ]
    },
    {
      id: 'archive',
      icon: '📜',
      label: '記録',
      shortcut: 'A',
      title: '改編史・過去組織比較・任期評価・実績',
      tabs: [
        { type: 'archive', label: '📜 改編史・比較', wideDefault: false },
        { type: 'awards', label: '🏆 任期・実績・危機', wideDefault: false }
      ]
    }
  ];

  const MODAL_TYPES = {
    staff_card: true,
    saveload: true,
    newgame: true,
    help: true
  };

  const WINDOW_DEFS = {
    org: { title: '🗂️ 組織図・部署詳細', nav: 'org', wideDefault: true },
    org_editor: { title: '🧭 組織構造エディタ（対照D&D・建制順）', nav: 'org', wideDefault: true },
    reorg: { title: '🛠️ 部署改編・改革案', nav: 'org', wideDefault: false },
    bulk: { title: '🔄 一括組織改編', nav: 'org', wideDefault: false },
    juris: { title: '🗺️ 所掌・権限マップ', nav: 'demand', wideDefault: true },
    map: { title: '🗾 シームレス行政地図', nav: 'map', wideDefault: false },
    parliament: { title: '🏛️ 議会・予算・選挙', nav: 'parliament', wideDefault: false },
    demand: { title: '📊 行政需要・時事イベント', nav: 'demand', wideDefault: false },
    stats: { title: '📈 公会計・予算配分・統計', nav: 'parliament', wideDefault: false },
    hr: { title: '👥 人事・採用試験・名簿・臨任', nav: 'hr', wideDefault: true },
    positions: { title: '🎖️ 職制・役職名・専門職区分', nav: 'hr', wideDefault: false },
    policy: { title: '⚙️ 政策・自動化設定', nav: 'hr', wideDefault: false },
    archive: { title: '📜 組織改編史・年表・過去比較', nav: 'archive', wideDefault: false },
    awards: { title: '🏆 任期評価・実績・危機状況', nav: 'archive', wideDefault: false },
    staff_card: { title: '🪪 職員経歴カード', modal: true },
    help: { title: '❓ 操作ガイド・ショートカット', modal: true },
    saveload: { title: '💾 セーブデータの保存・読込（PCローカル）', modal: true },
    newgame: { title: '🏛️ 新規スタート設定', modal: true }
  };

  function getNavCategoryById(catId) {
    return NAV_CATEGORIES.find((c) => c.id === catId) || NAV_CATEGORIES[0];
  }

  function getNavCategoryForType(type) {
    const def = WINDOW_DEFS[type];
    return (def && def.nav) || 'org';
  }

  function syncLegacyWindowsArray() {
    const list = [];
    if (uiState.activeDrawerTab) {
      const t = uiState.activeDrawerTab;
      const def = WINDOW_DEFS[t] || { title: t };
      list.push({
        id: `win_${t}`,
        type: t,
        title: def.title,
        z: 30,
        minimized: false,
        maximized: Boolean(uiState.drawerWide),
        payload: {}
      });
    }
    if (uiState.activeModal) {
      list.push(uiState.activeModal);
    }
    uiState.windows = list;
    uiState.focusedWinId = uiState.activeModal
      ? uiState.activeModal.id
      : uiState.activeDrawerTab
      ? `win_${uiState.activeDrawerTab}`
      : null;
  }

  function mountDrawerChrome(app) {
    const drawerEl = document.getElementById('slg-drawer');
    if (!drawerEl) return;

    if (!uiState.activeDrawerTab) {
      drawerEl.classList.remove('open', 'wide');
      drawerEl.setAttribute('aria-hidden', 'true');
      drawerEl.innerHTML = '';
      return;
    }

    const activeType = uiState.activeDrawerTab;
    const cat = getNavCategoryById(uiState.activeNavCategory);
    const tabsHtml = (cat.tabs || [])
      .map(
        (tb) => `
          <button type="button" class="slg-drawer-tab ${tb.type === activeType ? 'active' : ''}" data-action="drawer-switch-tab" data-win-type="${esc(tb.type)}">
            ${esc(tb.label)}
          </button>
        `
      )
      .join('');

    drawerEl.classList.add('open');
    drawerEl.classList.toggle('wide', Boolean(uiState.drawerWide));
    drawerEl.setAttribute('aria-hidden', 'false');

    const desiredBodyId = `body-win_${activeType}`;
    const existingBody = document.getElementById(desiredBodyId);
    if (!existingBody || drawerEl.getAttribute('data-cat') !== cat.id || drawerEl.getAttribute('data-tab') !== activeType) {
      drawerEl.setAttribute('data-cat', cat.id);
      drawerEl.setAttribute('data-tab', activeType);
      const bodyCls = activeType === 'org' ? 'win-body org-win-body slg-drawer-body' : 'win-body slg-drawer-body';
      drawerEl.innerHTML = `
        <header class="slg-drawer-header">
          <div class="slg-drawer-tabs" role="tablist">${tabsHtml}</div>
          <div class="slg-drawer-controls">
            <button type="button" class="win-ctrl-btn" data-action="drawer-toggle-wide" title="${uiState.drawerWide ? '標準幅に戻す' : 'ワイド表示へ切替'}">${uiState.drawerWide ? '⤡' : '⤢'}</button>
            <button type="button" class="win-ctrl-btn close" data-action="drawer-close" title="閉じて地図へ戻る (Esc)">✕</button>
          </div>
        </header>
        <div class="${bodyCls}" id="${esc(desiredBodyId)}"></div>
      `;
    } else {
      const wideBtn = drawerEl.querySelector('[data-action="drawer-toggle-wide"]');
      if (wideBtn) {
        wideBtn.textContent = uiState.drawerWide ? '⤡' : '⤢';
        wideBtn.title = uiState.drawerWide ? '標準幅に戻す' : 'ワイド表示へ切替';
      }
    }
  }

  function mountModalChrome(app) {
    const root = document.getElementById('slg-modal-root');
    if (!root) return;
    if (!uiState.activeModal) {
      root.innerHTML = '';
      root.classList.remove('open');
      return;
    }
    const win = uiState.activeModal;
    root.classList.add('open');
    const desiredBodyId = `body-${win.id}`;
    if (!document.getElementById(desiredBodyId) || root.getAttribute('data-modal-id') !== win.id) {
      root.setAttribute('data-modal-id', win.id);
      const sizeCls = win.type === 'newgame' ? 'large' : win.type === 'saveload' ? 'compact' : 'medium';
      root.innerHTML = `
        <div class="slg-modal-backdrop" data-action="modal-close">
          <section class="slg-modal-dialog ${sizeCls}" role="dialog" aria-modal="true" aria-label="${esc(win.title)}" data-stop-modal-close="1">
            <header class="slg-modal-header">
              <span class="slg-modal-title">${esc(win.title)}</span>
              <button type="button" class="win-ctrl-btn close" data-action="modal-close" title="閉じる (Esc)">✕</button>
            </header>
            <div class="win-body slg-modal-body" id="${esc(desiredBodyId)}"></div>
          </section>
        </div>
      `;
    }
  }

  function closeDrawer(app) {
    uiState.activeDrawerTab = null;
    uiState.activeNavCategory = 'map';
    syncLegacyWindowsArray();
    mountDrawerChrome(app);
    renderChrome(app);
    if (GovSim.SeamlessMap) GovSim.SeamlessMap.scheduleRender();
  }

  function closeModal(app) {
    uiState.activeModal = null;
    syncLegacyWindowsArray();
    mountModalChrome(app);
    renderChrome(app);
  }

  function openNavCategory(app, catId) {
    if (catId === 'map') {
      closeDrawer(app);
      uiState.mapDossierCollapsed = false;
      if (GovSim.SeamlessMap) GovSim.SeamlessMap.syncState(app, false);
      return;
    }
    const cat = getNavCategoryById(catId);
    if (!cat || !cat.tabs || cat.tabs.length === 0) return;
    // Clicking the already-open category toggles drawer closed to return cleanly to the map
    if (uiState.activeNavCategory === catId && uiState.activeDrawerTab) {
      closeDrawer(app);
      return;
    }
    const firstTab = cat.tabs[0];
    openWindow(app, firstTab.type);
  }

  function openWindow(app, type, opts) {
    opts = opts || {};
    if (type === 'map') {
      closeDrawer(app);
      uiState.mapDossierCollapsed = false;
      if (GovSim.SeamlessMap) GovSim.SeamlessMap.syncState(app, false);
      return { id: 'win_map', type: 'map', title: WINDOW_DEFS.map.title, z: 10, minimized: false, maximized: true, payload: opts.payload || {} };
    }

    const def = WINDOW_DEFS[type] || { title: opts.title || 'パネル', nav: 'org', wideDefault: false };
    const winId = opts.id || `win_${type}`;

    if (MODAL_TYPES[type] || def.modal) {
      const win = {
        id: winId,
        type,
        title: opts.title || def.title,
        z: 60,
        minimized: false,
        maximized: false,
        payload: opts.payload || {}
      };
      uiState.activeModal = win;
      syncLegacyWindowsArray();
      mountModalChrome(app);
      renderSingleWindow(app, win, false);
      renderChrome(app);
      return win;
    }

    // Drawer-hosted panel
    const navCat = getNavCategoryForType(type);
    const isSameTab = uiState.activeDrawerTab === type;
    uiState.activeNavCategory = navCat;
    uiState.activeDrawerTab = type;
    if (!isSameTab) {
      uiState.drawerWide = Boolean(def.wideDefault);
    }
    syncLegacyWindowsArray();

    // Headless legacy fallback if #slg-drawer is absent (e.g. legacy mock DOM)
    if (typeof document !== 'undefined' && !document.getElementById('slg-drawer') && document.getElementById('desktop-stage')) {
      mountLegacyStageDom(app, uiState.windows[0]);
    } else {
      mountDrawerChrome(app);
    }
    const activeWin = uiState.windows.find((w) => w.type === type) || {
      id: winId,
      type,
      title: opts.title || def.title,
      z: 30,
      minimized: false,
      maximized: Boolean(uiState.drawerWide),
      payload: opts.payload || {}
    };
    renderSingleWindow(app, activeWin, false);
    renderChrome(app);
    return activeWin;
  }

  function closeWindow(app, winId) {
    if (uiState.activeModal && (!winId || uiState.activeModal.id === winId)) {
      closeModal(app);
      return;
    }
    if (uiState.activeDrawerTab && (!winId || `win_${uiState.activeDrawerTab}` === winId)) {
      closeDrawer(app);
      return;
    }
    const el = typeof document !== 'undefined' && document.getElementById(`dom-${winId}`);
    if (el && el.parentNode) el.parentNode.removeChild(el);
    syncLegacyWindowsArray();
    renderChrome(app);
  }

  function focusWindow(winId) {
    uiState.focusedWinId = winId;
  }

  function clampAllWindowsToStage() {
    if (GovSim.SeamlessMap) GovSim.SeamlessMap.scheduleRender();
  }

  function tileWindows(app, mode) {
    uiState.lastTileMode = mode || 'wide';
    uiState.drawerWide = mode === '3col' || mode === 'wide';
    mountDrawerChrome(app);
    if (GovSim.SeamlessMap) GovSim.SeamlessMap.scheduleRender();
  }

  function mountLegacyStageDom(app, win) {
    const stage = document.getElementById('desktop-stage');
    if (!stage || !win) return;
    let el = document.getElementById(`dom-${win.id}`);
    if (!el) {
      el = document.createElement('section');
      el.className = 'slg-window';
      el.id = `dom-${win.id}`;
      el.innerHTML = `<div class="win-body" id="body-${esc(win.id)}"></div>`;
      stage.appendChild(el);
    }
  }

  // ビジュアル組織ツリーピッカー（全庁・部/局・課/所/事務所の2段フィルター対応）
  function renderVisualUnitPicker(org, opts) {
    const excludeSet = {};
    (opts.excludeIds || []).forEach((id) => {
      excludeSet[id] = true;
    });
    const topUnits = Models.getChildrenUnits(org, org.rootUnitId);
    const search = (uiState.vtpSearch || '').trim().toLowerCase();
    const deptFilter = uiState.vtpDeptFilter || 'all';
    let divFilter = uiState.vtpDivFilter || 'all';

    // 選択中の部（または全庁）に含まれる課・室・所・事務所レベルの候補を収集
    const divCandidates = [];
    topUnits.forEach((tu) => {
      if (deptFilter !== 'all' && tu.id !== deptFilter) return;
      const ch = opts.includePlanned && Models.getProjectedChildrenUnits
        ? Models.getProjectedChildrenUnits(org, tu.id)
        : Models.getChildrenUnits(org, tu.id);
      ch.forEach((c) => {
        const subCh = opts.includePlanned && Models.getProjectedChildrenUnits
          ? Models.getProjectedChildrenUnits(org, c.id)
          : Models.getChildrenUnits(org, c.id);
        if (subCh.length > 0 || /課|室|所|事務所|センター|局|事務局/.test(c.unitType)) {
          divCandidates.push({ unit: c, deptName: tu.name });
        }
      });
    });
    if (divFilter !== 'all' && !divCandidates.some((it) => it.unit.id === divFilter)) {
      divFilter = 'all';
      uiState.vtpDivFilter = 'all';
    }

    const deptPills =
      `<button type="button" class="btn btn-sm ${deptFilter === 'all' ? 'btn-primary' : ''}" data-action="vtp-set-dept" data-dept="all">全庁</button>` +
      topUnits
        .map(
          (tu) =>
            `<button type="button" class="btn btn-sm ${deptFilter === tu.id ? 'btn-primary' : ''}" data-action="vtp-set-dept" data-dept="${esc(tu.id)}">${esc(tu.name)}</button>`
        )
        .join('');

    const divFilterHtml =
      deptFilter !== 'all' && divCandidates.length > 0
        ? `
          <div style="display:flex; gap:3px; flex-wrap:wrap; align-items:center; margin-top:3px; padding-top:3px; border-top:1px dashed #cbd5e1;">
            <span style="font-size:0.76rem; color:#475569; font-weight:700;">課・所:</span>
            <button type="button" class="btn btn-sm ${divFilter === 'all' ? 'btn-primary' : ''}" data-action="vtp-set-div" data-div="all">すべて</button>
            ${divCandidates
              .map(
                (it) =>
                  `<button type="button" class="btn btn-sm ${divFilter === it.unit.id ? 'btn-primary' : ''}" data-action="vtp-set-div" data-div="${esc(it.unit.id)}">${esc(it.unit.name)}</button>`
              )
              .join('')}
          </div>
        `
        : '';

    const divSelectHtml =
      divCandidates.length > 0
        ? `
          <select class="form-select vtp-div-select" data-action-change="vtp-set-div" style="max-width:15rem; padding:0.22rem 0.45rem; font-size:0.82rem;">
            <option value="all" ${divFilter === 'all' ? 'selected' : ''}>📂 課・所で絞込（すべて）</option>
            ${divCandidates
              .map(
                (it) =>
                  `<option value="${esc(it.unit.id)}" ${divFilter === it.unit.id ? 'selected' : ''}>${deptFilter === 'all' ? `[${esc(it.deptName)}] ` : ''}${esc(it.unit.name)}</option>`
              )
              .join('')}
          </select>
        `
        : '';

    const rows = [];
    if (opts.includeIdle) {
      const isPicked = opts.pickedId === '__idle__' || opts.pickedId === null;
      rows.push(`
        <div class="vtp-item ${isPicked ? 'picked' : ''}" data-action="${esc(opts.actionName)}" data-unit-id="__idle__">
          <div><span class="lvl-tag" style="background:#f59e0b; color:#fff;">待機</span> <strong>人事待機枠（未配属プール）</strong></div>
          <span style="font-size:0.84rem; color:#64748b;">現在 ${org.idleStaffCount || 0}名</span>
        </div>
      `);
    }

    function walk(uId, depth, topAncestorId, divAncestorId) {
      const u = opts.includePlanned && Models.getProjectedUnitById ? Models.getProjectedUnitById(org, uId) : Models.getUnitById(org, uId);
      if (!u) return;
      if (u.parentId !== null && deptFilter !== 'all' && topAncestorId !== deptFilter) return;

      const passDiv =
        divFilter === 'all' ||
        u.parentId === null ||
        u.id === divFilter ||
        divAncestorId === divFilter;

      if (passDiv && !excludeSet[u.id] && !(opts.disallowRoot && u.parentId === null)) {
        const domNames = (u.domains || [])
          .map((d) => {
            const dm = Data.getAnyDomain ? Data.getAnyDomain(d) : Data.DOMAIN_MAP[d];
            return dm ? dm.shortName : '';
          })
          .filter(Boolean)
          .join('・');
        const matchSearch =
          !search ||
          u.name.toLowerCase().indexOf(search) !== -1 ||
          u.unitType.toLowerCase().indexOf(search) !== -1 ||
          domNames.toLowerCase().indexOf(search) !== -1;

        if (matchSearch) {
          const agg = Models.getUnitAggregate(org, u.id);
          const meta = Data.getUnitTypeMeta(u.unitType);
          const indent = u.parentId === null ? '' : '&nbsp;'.repeat(Math.max(0, depth - 1) * 3) + '└ ';
          const vacancy = (u.quota || 0) - agg.directHeadcount;
          const vacBadge =
            u.parentId === null
              ? ''
              : vacancy > 0
              ? `<span style="color:#059669; font-weight:700;">空き${vacancy}名</span>`
              : `<span style="color:#64748b;">直属${agg.directHeadcount}/${u.quota}名</span>`;

          let fitBadge = '';
          if (opts.staffForFit && u.parentId !== null) {
            const sc = Math.round(Models.scoreStaffForUnit(org, opts.staffForFit, u));
            if (sc < 0) fitBadge = '<span style="color:#dc2626; font-size:0.78rem;">階層不適</span>';
            else if (sc >= 95) fitBadge = '<span style="background:#dcfce7;color:#166534;padding:1px 5px;border-radius:3px;font-size:0.78rem;font-weight:700;">★適性S</span>';
            else if (sc >= 78) fitBadge = '<span style="background:#dbeafe;color:#1e40af;padding:1px 5px;border-radius:3px;font-size:0.78rem;font-weight:700;">適性A</span>';
          }

          const isPicked = opts.pickedId === u.id;
          rows.push(`
            <div class="vtp-item ${isPicked ? 'picked' : ''}" data-action="${esc(opts.actionName)}" data-unit-id="${esc(u.id)}">
              <div style="overflow:hidden; text-overflow:ellipsis;">
                <span style="color:#94a3b8;">${indent}</span>
                <span class="lvl-tag" style="background:${meta.color}; color:#fff;">${esc(u.unitType)}</span>
                <span>${esc(u.name)}</span>
                ${u.isPlanned ? '<span class="planned-new-chip">🆕予定</span>' : ''}
                ${domNames ? `<span style="color:#64748b; font-size:0.8rem; margin-left:4px;">[${esc(domNames)}]</span>` : ''}
              </div>
              <div style="display:flex; align-items:center; gap:6px; flex-shrink:0; font-size:0.84rem;">
                ${fitBadge}
                ${vacBadge}
              </div>
            </div>
          `);
        }
      }

      const ch = opts.includePlanned && Models.getProjectedChildrenUnits ? Models.getProjectedChildrenUnits(org, u.id) : Models.getChildrenUnits(org, u.id);
      for (let i = 0; i < ch.length; i++) {
        const nextTop = u.parentId === null ? ch[i].id : topAncestorId;
        const nextDiv = depth === 1 ? ch[i].id : divAncestorId;
        walk(ch[i].id, depth + 1, nextTop, nextDiv);
      }
    }

    walk(org.rootUnitId, 0, null, null);

    return `
      <div class="visual-tree-picker">
        <div style="display:flex; flex-direction:column; gap:4px; margin-bottom:5px;">
          <div style="display:flex; gap:5px; align-items:center; flex-wrap:wrap;">
            <input type="text" class="form-input vtp-search-input" style="max-width:13rem; padding:0.25rem 0.55rem; font-size:0.84rem;" placeholder="🔍 部署名・業務名検索..." value="${esc(uiState.vtpSearch)}">
            ${divSelectHtml}
          </div>
          <div style="display:flex; gap:3px; flex-wrap:wrap;">${deptPills}</div>
          ${divFilterHtml}
        </div>
        <div class="vtp-list" style="${opts.maxHeight ? `max-height:${opts.maxHeight}px;` : ''}">
          ${rows.join('') || '<div style="padding:10px; color:#64748b; text-align:center;">該当する部署がありません</div>'}
        </div>
      </div>
    `;
  }

  // ====== 上部2段スリムHUD描画（DOM骨格再利用＋差分更新でクリック消失を完全防止） ======
  function ensureChromeSkeleton(chromeEl) {
    if (chromeEl.getAttribute('data-chrome-mounted') === '1') return;
    chromeEl.setAttribute('data-chrome-mounted', '1');
    chromeEl.innerHTML = `
      <header class="top-header">
        <div class="brand-area">
          <span class="brand-title">🏛️ 庁舎の系譜 <small class="brand-ver">v2.0.0</small></span>
          <span class="era-badge" id="chrome-era-badge"></span>
          <button type="button" class="speed-btn paused-active" id="chrome-ev-btn" data-action="open-win" data-win-type="demand" style="display:none;"></button>
        </div>

        <div class="clock-controls">
          <span class="date-display" id="chrome-date-display"></span>
          <button type="button" class="speed-btn" id="chrome-speed-0" data-action="set-speed" data-speed="0" title="停止 (0 / Space)">⏸</button>
          <button type="button" class="speed-btn" id="chrome-speed-1" data-action="set-speed" data-speed="1" title="標準速度 (1)">1x</button>
          <button type="button" class="speed-btn" id="chrome-speed-2" data-action="set-speed" data-speed="2" title="2倍速 (2)">2x</button>
          <button type="button" class="speed-btn" id="chrome-speed-4" data-action="set-speed" data-speed="4" title="4倍速 (3 / 4)">4x</button>
          <button type="button" class="speed-btn" id="chrome-step-once" data-action="step-once" title="1日進める">+1日</button>
        </div>

        <div class="sys-controls">
          <div class="ui-scale-controls" data-tip="文字・UIの表示倍率を調整します（27型WQHDなど高解像度画面で微調整可能）">
            <button type="button" class="sys-btn" data-action="adj-ui-scale" data-delta="-0.1" title="文字を小さく">A-</button>
            <button type="button" class="sys-btn ui-scale-label" id="chrome-scale-label" data-action="reset-ui-scale" title="標準倍率(100%)へ戻す">100%</button>
            <button type="button" class="sys-btn" data-action="adj-ui-scale" data-delta="0.1" title="文字を大きく">A+</button>
          </div>
          <label class="sys-chk-label" title="重大な時事イベント発生時に自動で一時停止">
            <input type="checkbox" id="chrome-pause-event-chk" data-action="toggle-pause-event">有事停止
          </label>
          <button type="button" class="sys-btn" id="chrome-hints-btn" data-action="toggle-hints" title="解説文の表示切替">💬</button>
          <button type="button" class="sys-btn" data-action="open-win" data-win-type="help" title="操作・ショートカットガイド">❓</button>
          <button type="button" class="sys-btn" data-action="open-win" data-win-type="saveload" title="ローカル saves/ 保存・読込">💾 保存</button>
          <button type="button" class="sys-btn" data-action="open-win" data-win-type="newgame" title="新規ゲーム設定">🆕 新規</button>
        </div>
      </header>

      <div class="org-kpi-bar">
        <div class="org-switcher-compact">
          <div class="org-tabs" id="chrome-org-tabs"></div>
          <button type="button" class="sys-btn" id="chrome-ai-toggle" data-action="toggle-org-ai"></button>
        </div>
        <div class="kpi-status-row" id="chrome-kpi-row"></div>
      </div>
      <div class="onboarding-strip" id="chrome-onboarding-bar" style="display:none;"></div>
    `;
  }

  function renderChrome(app) {
    const state = app.state;
    if (!state) return;
    const chromeEl = document.getElementById('chrome-root');
    if (!chromeEl) return;

    ensureChromeSkeleton(chromeEl);

    const org = getActiveOrg(state);
    Models.ensureOrgReorgState(org);
    const era = Data.getEraForYear(state.date.year);
    const rootAgg = Models.getUnitAggregate(org, org.rootUnitId);
    const tips = Data.HELP_TOOLTIPS;
    const nextReorg = Models.getNextReorgDateInfo(state.date, org);
    const gainInfo = org.lastMonthlyReorgGain || (Sim.computeMonthlyReorgPointGain ? Sim.computeMonthlyReorgPointGain(org) : { total: 8 });
    const pendingCount = (org.pendingReorgs || []).length;

    let fulfillSum = 0;
    let shortageDomains = 0;
    Data.DOMAINS.forEach((d) => {
      const ds = org.domainStats[d.id];
      const f = ds ? ds.fulfillment : 100;
      fulfillSum += Math.min(130, f);
      if (f < 85 || (ds && ds.assignedUnits === 0)) shortageDomains++;
    });
    const avgFulfill = Math.round(fulfillSum / Data.DOMAINS.length);
    const bal = org.finance.lastMonthlyBalance || 0;
    const annualScale = (org.finance.lastMonthlyRevenue || org.annualBudgetManYen / 12) * 12;
    const activeEvCount = (state.activeEvents || []).length;
    const scalePct = Math.round((uiState.uiScale || 1.0) * 100);

    // 1段目：既存ノードのテキストとクラスのみ差分更新（クリック消失を完全防止）
    const eraBadge = document.getElementById('chrome-era-badge');
    if (eraBadge) {
      eraBadge.textContent = era.name;
      eraBadge.setAttribute('data-tip', era.summary);
    }
    const evBtn = document.getElementById('chrome-ev-btn');
    if (evBtn) {
      if (activeEvCount > 0) {
        evBtn.style.display = '';
        evBtn.textContent = `🚨 時事進行中 ${activeEvCount}件`;
      } else {
        evBtn.style.display = 'none';
      }
    }
    const dateEl = document.getElementById('chrome-date-display');
    if (dateEl) dateEl.textContent = `📅 ${Models.formatDateFull(state.date)}`;

    const s0 = document.getElementById('chrome-speed-0');
    const s1 = document.getElementById('chrome-speed-1');
    const s2 = document.getElementById('chrome-speed-2');
    const s4 = document.getElementById('chrome-speed-4');
    if (s0) s0.classList.toggle('paused-active', app.speed === 0);
    if (s1) s1.classList.toggle('active', app.speed === 1);
    if (s2) s2.classList.toggle('active', app.speed === 2);
    if (s4) s4.classList.toggle('active', app.speed === 4);

    const scaleLbl = document.getElementById('chrome-scale-label');
    if (scaleLbl) scaleLbl.textContent = `${scalePct}%`;

    const pauseChk = document.getElementById('chrome-pause-event-chk');
    if (pauseChk) pauseChk.checked = Boolean(state.settings && state.settings.pauseOnEvent);

    const hintsBtn = document.getElementById('chrome-hints-btn');
    if (hintsBtn) hintsBtn.classList.toggle('active-toggle', Boolean(uiState.showHints));

    // 2段目：機関タブ ＆ AI委任切替（差分比較して変化時のみDOM更新）
    const orgTabsEl = document.getElementById('chrome-org-tabs');
    if (orgTabsEl) {
      const orgTabsHtml = state.organizations
        .map((o) => {
          const active = o.id === org.id ? 'active' : '';
          return `
            <button type="button" class="org-tab ${active}" data-action="switch-org" data-org-id="${esc(o.id)}">
              <span>${o.icon} ${esc(o.name)}</span>
              <span style="opacity:0.8; font-size:0.82rem;">(${o.staff.length.toLocaleString()}名${o.aiControlled ? '・AI' : ''})</span>
            </button>
          `;
        })
        .join('');
      if (orgTabsEl._lastHtml !== orgTabsHtml) {
        orgTabsEl.innerHTML = orgTabsHtml;
        orgTabsEl._lastHtml = orgTabsHtml;
      }
    }
    const aiToggleEl = document.getElementById('chrome-ai-toggle');
    if (aiToggleEl) {
      const nextAiTxt = org.aiControlled ? '🤖 AI運営（切替）' : '👤 直接指揮（切替）';
      if (aiToggleEl.textContent !== nextAiTxt) aiToggleEl.textContent = nextAiTxt;
    }

    // 2段目右：ラベル付きゲーム風KPIチップ（差分比較で不要な再生成を抑制＋変化時フラッシュ演出）
    const kpiEl = document.getElementById('chrome-kpi-row');
    if (kpiEl) {
      const reorgTip = `${tips.kpi_reorg_pts} 現在: ${org.reorgPoints}/${org.reorgPointsCap}Pt（毎月1日 +${gainInfo.total}Pt回復：基本${gainInfo.base || 5}＋世論${gainInfo.trustBonus || 0}＋総務${gainInfo.adminBonus || 0}${gainInfo.fiscalMod ? `＋財政${gainInfo.fiscalMod}` : ''}）`;
      const curPower = Juris ? Juris.computePower(state, org) : 0;
      const basePower = typeof org.basePower === 'number' ? org.basePower : curPower;
      const powerDiff = curPower - basePower;
      const powerPct = Math.round(((org.finance.lastPowerMult || 1) - 1) * 1000) / 10;
      const powerTip = `${tips.kpi_power || ''} 現在 ${curPower}（開始時 ${basePower}・歳入補正 ${powerPct >= 0 ? '+' : ''}${powerPct}%）`;
      const inboxCount = (state.juriInbox || []).length;
      const diffDef = Juris && Juris.DIFFICULTY_MAP[state.difficulty];
      const parl = Parliament ? Parliament.ensureParliamentState(state, org) : null;
      const parlAlert = Parliament ? Parliament.needsBudgetApprovalSoon(state, org) : false;

      const prevKpi = uiState._kpiPrev[org.id] || null;
      const dissatRounded = Math.round(org.dissatisfaction * 10) / 10;
      const fundRounded = Math.round(org.finance.fund || 0);
      const fulfillFlash = prevKpi && prevKpi.avgFulfill !== avgFulfill ? (avgFulfill > prevKpi.avgFulfill ? 'kpi-flash-up' : 'kpi-flash-down') : '';
      const dissatFlash = prevKpi && prevKpi.dissat !== dissatRounded ? (dissatRounded < prevKpi.dissat ? 'kpi-flash-up' : 'kpi-flash-down') : '';
      const fundFlash = prevKpi && prevKpi.fund !== fundRounded ? (fundRounded > prevKpi.fund ? 'kpi-flash-up' : 'kpi-flash-down') : '';
      const ptFlash = prevKpi && prevKpi.reorgPoints !== org.reorgPoints ? (org.reorgPoints > prevKpi.reorgPoints ? 'kpi-flash-up' : 'kpi-flash-down') : '';
      uiState._kpiPrev[org.id] = {
        avgFulfill,
        dissat: dissatRounded,
        fund: fundRounded,
        reorgPoints: org.reorgPoints
      };

      const diagInfo = GovSim.Campaigns && GovSim.Campaigns.computeCausalDiagnostics ? GovSim.Campaigns.computeCausalDiagnostics(state, org) : { status: 'ok', count: 0, topCauses: [] };
      const diagBtnStyle =
        diagInfo.status === 'critical'
          ? 'background:rgba(220,38,38,0.48); border-color:#f87171;'
          : diagInfo.status === 'warn'
          ? 'background:rgba(217,119,6,0.38); border-color:#fbbf24;'
          : 'background:rgba(16,185,129,0.28); border-color:#34d399;';
      const diagBtnLabel = diagInfo.count > 0 ? `🩺 優先課題 ${diagInfo.count}件` : '🩺 順調';

      const kpiHtml = `
        <div class="kpi-chip kpi-primary ${fundFlash}" data-tip="${esc(tips.kpi_budget)} 年間予算規模: ${esc(Data.formatMoney(annualScale))}">
          <span class="kpi-chip-icon">💰</span>
          <span class="kpi-chip-label">基金</span>
          <strong>${esc(Data.formatMoney(org.finance.fund))}</strong>
          <span class="${bal >= 0 ? 'val-good' : 'val-bad'}">${bal >= 0 ? '▲' : '▼'}${esc(Data.formatMoney(Math.abs(bal)))}</span>
        </div>
        <div class="kpi-chip ${avgFulfill < 80 ? 'kpi-alert' : ''} ${fulfillFlash}" data-tip="${esc(tips.kpi_fulfillment)}">
          <span class="kpi-chip-icon">📊</span>
          <span class="kpi-chip-label">充足</span>
          <strong class="${avgFulfill >= 95 ? 'val-good' : avgFulfill >= 80 ? 'val-warn' : 'val-bad'}">${avgFulfill}%</strong>
          ${shortageDomains > 0 ? `<span class="val-bad">不足${shortageDomains}</span>` : ''}
        </div>
        <div class="kpi-chip ${org.dissatisfaction >= 48 ? 'kpi-alert' : ''} ${dissatFlash}" data-tip="${esc(tips.kpi_dissat)}">
          <span class="kpi-chip-icon">😠</span>
          <span class="kpi-chip-label">不満</span>
          <strong class="${org.dissatisfaction < 22 ? 'val-good' : org.dissatisfaction < 48 ? 'val-warn' : 'val-bad'}">${org.dissatisfaction.toFixed(1)}%</strong>
        </div>
        <div class="kpi-chip" data-tip="${esc(tips.kpi_headcount)}${(org.fiscalStaff && org.fiscalStaff.length > 0) ? ` ／ 定員外の会計年度任用職員 ${org.fiscalStaff.length}名稼働中` : ''}">
          <span class="kpi-chip-icon">👥</span>
          <span class="kpi-chip-label">職員</span>
          <strong>${org.staff.length.toLocaleString()}/${rootAgg.quota.toLocaleString()}</strong>
          ${(org.fiscalStaff && org.fiscalStaff.length > 0) ? `<span style="color:#38bdf8; font-weight:700;">+臨${org.fiscalStaff.length}</span>` : ''}
          ${org.idleStaffCount > 0 ? `<span class="val-warn">待${org.idleStaffCount}</span>` : ''}
        </div>
        <div class="kpi-chip power-chip" data-tip="${esc(powerTip)}" style="cursor:pointer;" data-action="open-win" data-win-type="juris">
          <span class="kpi-chip-icon">👑</span>
          <span class="kpi-chip-label">権限</span>
          <strong style="color:#e9d5ff;">${curPower}</strong>
          ${powerDiff !== 0 ? `<span class="${powerDiff > 0 ? 'val-good' : 'val-warn'}">(${powerDiff > 0 ? '+' : ''}${powerDiff})</span>` : ''}
        </div>
        <div class="kpi-chip ${ptFlash}" data-tip="${esc(reorgTip)}">
          <span class="kpi-chip-icon">⚡</span>
          <span class="kpi-chip-label">行革</span>
          <strong class="${org.reorgPoints >= 20 ? 'val-good' : org.reorgPoints >= 10 ? 'val-warn' : 'val-bad'}">${org.reorgPoints}/${org.reorgPointsCap}</strong>
          <span class="kpi-chip-sub">+${gainInfo.total}</span>
          <button type="button" class="kpi-action-pill" data-action="open-win" data-win-type="reorg" title="次期定期機構改革案を確認・発令">
            📋 ${pendingCount}件(${esc(nextReorg.shortLabel)})
          </button>
        </div>
        <div class="kpi-chip" data-tip="${esc(tips.personnel_ratio)}">
          <span class="kpi-chip-icon">💼</span>
          <span class="kpi-chip-label">人件費</span>
          <strong class="${(org.finance.personnelRatioPct || 18) > 25 ? 'val-bad' : 'val-good'}">${org.finance.personnelRatioPct || 17.5}%</strong>
        </div>
        <button type="button" class="kpi-action-pill ${diagInfo.status === 'critical' ? 'is-urgent' : ''}" style="${diagBtnStyle}" data-action="toggle-causal-panel" title="財政・不満・需要不足・未カバー地域・公営企業の最大原因トップ3と1クリック解決導線を表示">
          ${diagBtnLabel}
        </button>
        ${diffDef ? `<div class="kpi-chip" data-tip="難易度：${esc(diffDef.label)}（${esc(diffDef.tip)}）"><span>${diffDef.icon}</span><span class="kpi-chip-sub">${esc(diffDef.label)}</span></div>` : ''}
        ${org.crisisState && org.crisisState.fiscalReconstruction ? `<button type="button" class="kpi-action-pill is-urgent" style="background:rgba(185,28,28,0.55); border-color:#f87171;" data-action="open-win" data-win-type="awards">🚨 財政再生中</button>` : ''}
        ${org.crisisState && (org.crisisState.highDissatDays || 0) >= 10 ? `<button type="button" class="kpi-action-pill is-urgent" style="background:rgba(234,88,12,0.5); border-color:#fb923c;" data-action="open-win" data-win-type="awards">⚠️ 不信任警戒(${org.crisisState.highDissatDays}/30日)</button>` : ''}
        ${parl && parlAlert ? `<button type="button" class="kpi-action-pill is-urgent" style="background:rgba(220,38,38,0.35); border-color:#f87171;" data-action="open-win" data-win-type="parliament">🏛️ ${parl.provisionalMode ? '暫定予算中' : '予算要承認'}</button>` : ''}
        ${inboxCount > 0 ? `<button type="button" class="kpi-action-pill" style="background:rgba(245,158,11,0.3); border-color:#fbbf24;" data-action="open-win" data-win-type="juris">📨 協議 ${inboxCount}件</button>` : ''}
      `;
      if (kpiEl._lastHtml !== kpiHtml) {
        kpiEl.innerHTML = kpiHtml;
        kpiEl._lastHtml = kpiHtml;
      }

      // 因果診断ポップオーバー（最大原因トップ3＋1クリック解決導線）
      const causalEl = document.getElementById('causal-diag-root');
      if (causalEl) {
        let causalHtml = '';
        if (uiState.causalPopoverOpen) {
          const rowsHtml =
            diagInfo.topCauses.length === 0
              ? '<div style="font-size:0.82rem; color:#86efac; padding:0.45rem 0;">✅ 現在、重大な経営課題やボトルネックは検出されていません。</div>'
              : diagInfo.topCauses
                  .map((c, idx) => {
                    const attrStr = Object.keys(c.attrs || {})
                      .map((k) => `${k}="${esc(c.attrs[k])}"`)
                      .join(' ');
                    return `
                      <div class="causal-item ${c.severity}">
                        <div class="causal-item-top">
                          <strong>#${idx + 1} ${c.icon} ${esc(c.title)}</strong>
                          <span style="color:${c.severity === 'critical' ? '#fca5a5' : '#fde68a'}; font-weight:700; white-space:nowrap;">${esc(c.impactText)}</span>
                        </div>
                        <div style="font-size:0.76rem; color:#cbd5e1; margin:0.22rem 0 0.35rem 0;">${esc(c.detail)}</div>
                        <button type="button" class="btn btn-sm btn-primary" data-action="${esc(c.action)}" ${attrStr}>${esc(c.actionLabel)}</button>
                      </div>
                    `;
                  })
                  .join('');
          causalHtml = `
            <div class="causal-popover">
              <div style="display:flex; justify-content:space-between; align-items:center; gap:0.5rem;">
                <strong style="font-size:0.9rem;">🩺 因果診断：現在の最大原因トップ3</strong>
                <button type="button" class="btn btn-sm" data-action="toggle-causal-panel" style="background:rgba(51,65,85,0.9); color:#e2e8f0; border-color:#475569;">✕ 閉じる</button>
              </div>
              ${rowsHtml}
            </div>
          `;
        }
        if (causalEl._lastHtml !== causalHtml) {
          causalEl.innerHTML = causalHtml;
          causalEl._lastHtml = causalHtml;
        }
      }
    }

    // ドラマ成果カード（機構改革発令・選挙結果・震源イベント・公営企業更新/広域企業団）
    const dramaEl = document.getElementById('drama-card-root');
    if (dramaEl) {
      const queue = Array.isArray(state.dramaQueue) ? state.dramaQueue.slice(0, 2) : [];
      const dramaHtml = queue
        .map((dc) => {
          const attrStr = Object.keys(dc.actionAttrs || {})
            .map((k) => `${k}="${esc(dc.actionAttrs[k])}"`)
            .join(' ');
          return `
            <div class="drama-card" data-drama-id="${esc(dc.id)}">
              <div style="display:flex; justify-content:space-between; align-items:center; gap:0.4rem;">
                <span style="font-size:0.74rem; font-weight:800; color:#7dd3fc;">${esc(dc.badge)} ${dc.dateStr ? `(${esc(dc.dateStr)})` : ''}</span>
                <button type="button" class="btn btn-sm" style="padding:0 5px; font-size:0.72rem; background:rgba(51,65,85,0.8); color:#cbd5e1; border-color:#475569;" data-action="dismiss-drama-card" data-drama-id="${esc(dc.id)}" title="閉じる">✕</button>
              </div>
              <strong style="display:block; font-size:0.88rem; margin-top:2px;">${esc(dc.title)}</strong>
              ${
                dc.before || dc.after
                  ? `<div class="drama-diff-row"><span style="color:#94a3b8;">${esc(dc.before)}</span><span style="color:#38bdf8; font-weight:800;">→</span><strong style="color:#86efac;">${esc(dc.after)}</strong></div>`
                  : ''
              }
              ${dc.detail ? `<div style="font-size:0.75rem; color:#cbd5e1; margin-bottom:0.32rem;">${esc(dc.detail)}</div>` : ''}
              ${
                dc.action && dc.actionLabel
                  ? `<button type="button" class="btn btn-sm btn-primary" data-action="${esc(dc.action)}" ${attrStr}>${esc(dc.actionLabel)}</button>`
                  : ''
              }
            </div>
          `;
        })
        .join('');
      if (dramaEl._lastHtml !== dramaHtml) {
        dramaEl.innerHTML = dramaHtml;
        dramaEl._lastHtml = dramaHtml;
      }
    }

    // 左ナビゲーションレール（6大カテゴリ統合SLGメニュー・差分更新）
    const inboxBadge = (state.juriInbox || []).length;
    const parlNeed = Parliament ? Parliament.needsBudgetApprovalSoon(state, org) : false;
    const achCount = (org.achievements || []).length;
    const uncoveredZonesCount =
      org.spatialSummary && typeof org.spatialSummary.uncoveredZoneCount === 'number'
        ? org.spatialSummary.uncoveredZoneCount
        : 0;
    const navEl = document.getElementById('slg-nav-rail');
    if (navEl) {
      const badgeByCat = {
        map: uncoveredZonesCount > 0 ? { text: String(uncoveredZonesCount), cls: 'danger' } : null,
        org: pendingCount > 0 ? { text: String(pendingCount), cls: 'info' } : null,
        demand: shortageDomains + inboxBadge > 0 ? { text: String(shortageDomains + inboxBadge), cls: 'warn' } : null,
        parliament: parlNeed ? { text: '!', cls: 'danger' } : null,
        hr: org.idleStaffCount > 0 ? { text: String(org.idleStaffCount), cls: 'warn' } : null,
        archive: achCount > 0 ? { text: String(achCount), cls: 'gold' } : null
      };
      const navHtml = NAV_CATEGORIES.map((cat) => {
        const isActive =
          cat.id === 'map'
            ? !uiState.activeDrawerTab
            : uiState.activeNavCategory === cat.id && Boolean(uiState.activeDrawerTab);
        const badge = badgeByCat[cat.id];
        return `
          <button type="button" class="slg-nav-btn ${isActive ? 'active' : ''}" data-action="nav-select" data-nav="${esc(cat.id)}" title="${esc(cat.title)}" aria-pressed="${isActive ? 'true' : 'false'}">
            <span class="slg-nav-icon">${cat.icon}</span>
            <span class="slg-nav-label">${esc(cat.label)}</span>
            <span class="slg-nav-key">${esc(cat.shortcut)}</span>
            ${badge ? `<span class="slg-nav-badge ${badge.cls}">${esc(badge.text)}</span>` : ''}
          </button>
        `;
      }).join('');
      if (navEl._lastHtml !== navHtml) {
        navEl.innerHTML = navHtml;
        navEl._lastHtml = navHtml;
      }
    }

    const obBar = document.getElementById('chrome-onboarding-bar');
    if (obBar) {
      if (GovSim.Campaigns) GovSim.Campaigns.ensureCampaignState(state, org);
      const ob = state.onboarding;
      if (ob && !ob.dismissed && !org.aiControlled) {
        obBar.style.display = 'flex';
        const obHtml = `
          <div class="onboarding-steps">
            <strong>🔰 はじめての3ステップ：</strong>
            <button type="button" class="onboarding-step ${ob.stepInspect ? 'done' : ''}" data-action="open-win" data-win-type="org">${ob.stepInspect ? '✅' : '①'} 組織図・需要で不足部署を確認</button>
            <button type="button" class="onboarding-step ${ob.stepReorgOrFiscal ? 'done' : ''}" data-action="open-win" data-win-type="reorg">${ob.stepReorgOrFiscal ? '✅' : '②'} 改編案登録 または 会計年度任用</button>
            <button type="button" class="onboarding-step ${ob.stepBudgetVote ? 'done' : ''}" data-action="open-win" data-win-type="parliament">${ob.stepBudgetVote ? '✅' : '③'} 議会で予算案を採決</button>
          </div>
          <button type="button" class="btn btn-sm" data-action="dismiss-onboarding" title="ガイドを閉じる">✕ 閉じる</button>
        `;
        if (obBar._lastHtml !== obHtml) {
          obBar.innerHTML = obHtml;
          obBar._lastHtml = obHtml;
        }
      } else {
        obBar.style.display = 'none';
      }
    }
  }

  // ====== [1] 組織図 ＆ 右側「部署の生き物感（分掌・職員・沿革）パネル」 ======
  function renderOrgWindowBody(state, org) {
    Models.ensureOrgReorgState(org);
    ensureSelectedUnit(org);
    const sel = Models.getProjectedUnitById(org, uiState.selectedUnitId) || Models.getUnitById(org, org.rootUnitId);
    const isSelPlanned = Boolean(sel && sel.isPlanned);
    const selAgg = isSelPlanned
      ? { directHeadcount: 0, headcount: 0, quota: sel.quota || 0 }
      : Models.getUnitAggregate(org, sel.id);
    const selDiag = sel.diagnostics || {};
    const dutyInfo = isSelPlanned ? { clauses: [], vibeColor: '#0ea5e9', vibeText: '次期定期機構改革で新設される予定の部署です。このまま傘下に課や係を続けて予約できます。' } : Models.getUnitDutiesAndStatus(org, sel);
    const filterTxt = (uiState.orgTreeFilter || '').trim().toLowerCase();

    const pendingUnitCountMap = {};
    (org.pendingReorgs || []).forEach((p) => {
      if (p.targetUnitId) pendingUnitCountMap[p.targetUnitId] = (pendingUnitCountMap[p.targetUnitId] || 0) + 1;
    });

    const areaFilter = uiState.orgAreaFilter || 'all';
    const allUnitsWithPlanned = org.units.slice();
    const isRegionalNode = (u) => Boolean(u && (u.isRegionalOffice || u.regionId));
    const unitByIdMap = {};
    allUnitsWithPlanned.forEach((u) => {
      unitByIdMap[u.id] = u;
    });
    const topRegionalUnits = org.units
      .filter((u) => isRegionalNode(u) && !isRegionalNode(unitByIdMap[u.parentId]))
      .sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0));
    const supervisedByMap = {};
    org.units.forEach((u) => {
      if (isRegionalNode(u) && u.supervisorUnitId) {
        supervisedByMap[u.supervisorUnitId] = (supervisedByMap[u.supervisorUnitId] || 0) + 1;
      }
    });

    function renderNode(uId, skipRegional) {
      const u = Models.getProjectedUnitById(org, uId);
      if (!u) return '';
      const rawChildren = Models.getProjectedChildrenUnits(org, uId);
      const children = skipRegional ? rawChildren.filter((c) => !isRegionalNode(c)) : rawChildren;
      const agg = u.isPlanned ? { headcount: 0, quota: u.quota || 0 } : Models.getUnitAggregate(org, uId);
      const meta = Data.getUnitTypeMeta(u.unitType);
      const isSel = uiState.selectedUnitId === u.id;
      const isCollapsed = Boolean(uiState.collapsedUnits[u.id]) && !filterTxt;

      if (filterTxt && u.parentId !== null) {
        const matchSelf = u.name.toLowerCase().indexOf(filterTxt) !== -1 || u.unitType.toLowerCase().indexOf(filterTxt) !== -1;
        const anyChildMatch = children.some((c) => c.name.toLowerCase().indexOf(filterTxt) !== -1);
        const subIds = u.isPlanned ? [u.id] : [u.id].concat(Models.getDescendantUnitIds(org, u.id));
        const anyMatch =
          matchSelf ||
          anyChildMatch ||
          subIds.some((id) => {
            const node = Models.getProjectedUnitById(org, id);
            return node && (node.name.toLowerCase().indexOf(filterTxt) !== -1 || node.unitType.toLowerCase().indexOf(filterTxt) !== -1);
          });
        if (!anyMatch) return '';
      }

      const domChips = (u.domains || [])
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
          return `<span class="domain-chip enterprise-dom-chip ${ef < 82 ? 'shortage' : ''}" title="${esc(ed.name)}">${ed.icon}${esc(ed.shortName)} ${ef}%</span>`;
        })
        .join(' ');

      // 課・室・所・部・局など傘下に実働係を持つ部署にも集計充足率％を表示（課まで折りたたんだ状態でも不足が一目瞭然！）
      let subtreeFulfillChip = '';
      if (!u.isPlanned && (!u.domains || u.domains.length === 0) && children.length > 0 && Models.getUnitSubtreeFulfillment) {
        const subF = Models.getUnitSubtreeFulfillment(org, u.id);
        if (subF) {
          const cls = subF.minFulfillment < 80 ? 'shortage' : subF.avgFulfillment < 92 ? 'warn' : 'good';
          const tip = `傘下${subF.domainCount}分野 平均充足率 ${subF.avgFulfillment}% ／ 最低:${subF.worstDomainName} ${subF.minFulfillment}%${subF.shortageCount > 0 ? `（85%未満 ${subF.shortageCount}分野）` : ''}`;
          subtreeFulfillChip = `<span class="subtree-fulfill-chip ${cls}" title="${esc(tip)}">📊 ${subF.avgFulfillment}%${subF.shortageCount > 0 ? ` ⚠最低${subF.minFulfillment}%` : ''}</span>`;
        }
      }

      const plannedChip = u.isPlanned
        ? `<span class="planned-new-chip" title="発令予定の部署（クリックして傘下に課・係を新設できます）">🆕${u.sourceOpType === 'split' ? '分割新設予定' : '新設予定'}</span>`
        : '';
      const pendingBadge = pendingUnitCountMap[u.id]
        ? `<span class="pending-reorg-chip" title="次期定期機構改革案に ${pendingUnitCountMap[u.id]}件登録済み">📝改編予定(${pendingUnitCountMap[u.id]})</span>`
        : '';
      const entBadge = u.isEnterprise ? '<span class="enterprise-chip" title="地方公営企業（特別会計・独立採算）">🏭公営企業</span>' : '';
      let regionBadge = '';
      if (u.regionId && GovSim.GeoMap) {
        const zLayer = GovSim.GeoMap.getMapLayerForOrg(state, org);
        const zObj = zLayer && GovSim.GeoMap.getZoneById(zLayer, u.regionId);
        if (zObj) {
          regionBadge = `<span class="map-region-badge" title="地方機関の所管地域：${esc(zObj.name)}">📍${esc(zObj.name)}</span>`;
        }
      }
      let supervisorBadge = '';
      if (!u.isPlanned && isRegionalNode(u) && u.supervisorUnitId && unitByIdMap[u.supervisorUnitId]) {
        const sup = unitByIdMap[u.supervisorUnitId];
        supervisorBadge = `<button type="button" class="supervisor-chip" data-action="select-unit" data-unit-id="${esc(sup.id)}" title="主務課・主管課「${esc(sup.name)}」へジャンプ">🔗主管:${esc(sup.name)}</button>`;
      } else if (!u.isPlanned && supervisedByMap[u.id]) {
        supervisorBadge = `<span class="supervisor-chip hq" title="この部署が指揮・所管する地方機関 ${supervisedByMap[u.id]}拠点">📍出先${supervisedByMap[u.id]}</span>`;
      }
      const prioBadge =
        !u.isPlanned && u.staffPriority === 'high'
          ? '<span class="prio-chip high" title="自動配属で最優先充足">🔴最優先</span>'
          : !u.isPlanned && u.staffPriority === 'low'
          ? '<span class="prio-chip low" title="自動配属で配置抑制">🔵抑制</span>'
          : '';
      const lockBadge = !u.isPlanned && u.staffLocked ? '<span class="prio-chip lock" title="部署配属ロック中">🔒固定</span>' : '';

      const unitFiscalCnt = !u.isPlanned && Models.getFiscalStaffByUnit ? Models.getFiscalStaffByUnit(org, u.id).length : 0;
      const fiscalBadge = unitFiscalCnt > 0 ? `<span class="fiscal-unit-chip" title="定員外の会計年度任用職員 ${unitFiscalCnt}名所属">🕒臨${unitFiscalCnt}</span>` : '';

      const isManagerUnit = !u.isPlanned && (u.parentId === null || children.length > 0);
      const mgrInfo = !u.isPlanned ? u.managerSummary : null;
      let mgrBadgeHtml = '';
      if (isManagerUnit && mgrInfo) {
        if (mgrInfo.vacant) {
          mgrBadgeHtml = '<span class="mgr-badge vacant" title="管理職が不在です（傘下効率 -12%・疲労増）">⚠管理職不在(-12%)</span>';
        } else if (mgrInfo.topMgrLabel) {
          mgrBadgeHtml = `<span class="mgr-badge ${mgrInfo.understaffed ? 'under' : 'ok'}" title="直属管理職 ${mgrInfo.mgrCount}/${mgrInfo.mgrQuota}名（筆頭：${esc(mgrInfo.topMgrLabel)}）">👔 ${esc(mgrInfo.topMgrLabel)}</span>`;
        }
      }

      const collapseBtn =
        children.length > 0 && u.parentId !== null
          ? `<button class="btn btn-sm" style="padding:0 4px; font-size:0.78rem;" data-action="toggle-collapse-unit" data-unit-id="${esc(u.id)}">${isCollapsed ? `▶(${children.length})` : '▼'}</button>`
          : '';

      const directQuota = u.quota || 3;
      const qClass = u.isPlanned
        ? ''
        : isManagerUnit
        ? agg.directHeadcount === 0
          ? 'empty'
          : agg.directHeadcount < directQuota || agg.headcount < agg.quota * 0.85
          ? 'under'
          : ''
        : agg.quota > 0 && agg.headcount === 0
        ? 'empty'
        : agg.headcount < agg.quota * 0.85
        ? 'under'
        : '';

      const quotaLabel = u.isPlanned
        ? `予定 定員${agg.quota}名`
        : isManagerUnit
        ? `👔直属${agg.directHeadcount}/${directQuota} (計${agg.headcount}/${agg.quota})`
        : `${agg.headcount}/${agg.quota}名`;

      return `
        <div>
          <div class="unit-node-card ${u.isPlanned ? 'planned-unit' : ''} ${isSel ? 'selected' : ''}" style="border-left-color:${meta.color};" data-action="select-unit" data-unit-id="${esc(u.id)}" ${u.isPlanned ? '' : `data-ctx-unit="${esc(u.id)}"`}>
            <div style="display:flex; align-items:center; gap:5px; flex-wrap:wrap;">
              ${collapseBtn}
              <span class="lvl-tag" style="background:${meta.color}; color:#fff;">${esc(u.unitType)}</span>
              <strong>${esc(u.name)}</strong>
              ${entBadge}
              ${regionBadge}
              ${supervisorBadge}
              ${prioBadge}
              ${lockBadge}
              ${mgrBadgeHtml}
              ${fiscalBadge}
              ${plannedChip}
              ${pendingBadge}
              ${domChips}
              ${subtreeFulfillChip}
            </div>
            <span class="quota-pill ${qClass}" title="${isManagerUnit ? `この部・課に直接所属する管理職 ${agg.directHeadcount}/${directQuota}名 ／ 傘下含む全体 ${agg.headcount}/${agg.quota}名` : `所属 ${agg.headcount}名 ／ 定員 ${agg.quota}名`}">${quotaLabel}</span>
          </div>
          ${
            children.length > 0 && !isCollapsed
              ? `<div class="tree-children">${children.map((c) => renderNode(c.id, skipRegional)).join('')}</div>`
              : ''
          }
        </div>
      `;
    }

    // 右ペイン：選択中部署の直属職員（課なら課長・課長補佐、係なら係長・主任・主事！）
    const directStaff = org.staff
      .filter((s) => s.unitId === sel.id)
      .sort((a, b) => {
        const pa = Models.getPositionById(org, a.positionId) || { grade: 1 };
        const pb = Models.getPositionById(org, b.positionId) || { grade: 1 };
        return pb.grade - pa.grade || b.serviceYears - a.serviceYears;
      });

    const staffCardsHtml =
      directStaff.length === 0
        ? '<div style="font-size:0.88rem; color:#64748b; padding:6px 0;">現在この階層に直接籍を置く職員はいません。</div>'
        : directStaff
            .map((st) => {
              const pos = Models.getPositionById(org, st.positionId) || { name: '職員', grade: 1 };
              const jt = Data.getJobTypeInfo ? Data.getJobTypeInfo(st.jobType, org) : Data.JOB_TYPE_MAP[st.jobType] || Data.JOB_TYPE_MAP.admin;
              const ex = Data.EXAM_MAP[st.examCategory || 'upper'];
              const exShort = org.tier === 'ministry' ? ex.shortMinistry : ex.shortLocal;
              return `
                <div style="border:1px solid #e2e8f0; border-radius:5px; padding:5px 8px; background:#fff; display:flex; justify-content:space-between; align-items:center; gap:6px; margin-bottom:4px; font-size:0.88rem;" data-ctx-staff="${esc(st.id)}">
                  <div>
                    <span class="lvl-tag" style="background:#dbeafe; color:#1e40af;">${pos.grade}級 ${esc(pos.name)}</span>
                    <strong><a href="#" data-action="open-staff-card" data-staff-id="${esc(st.id)}" style="color:#0f172a; text-decoration:none;">${esc(st.name)}</a></strong>
                    <span style="color:#64748b;">(${st.age}歳)</span>
                    <div style="font-size:0.8rem; color:#475569; margin-top:2px;">
                      採用:${esc(exShort)} ｜ ${esc(jt.clearLabel)} ｜ 疲労:<strong class="${st.fatigue > 70 ? 'surface-bad' : ''}">${st.fatigue}</strong> ｜ 士気:${st.morale}
                    </div>
                  </div>
                  <button class="btn btn-sm" data-action="open-staff-card" data-staff-id="${esc(st.id)}" title="名刺と詳細を開く">🪪 名刺</button>
                </div>
              `;
            })
            .join('');

    const childSubUnits = Models.getChildrenUnits(org, sel.id);
    const childSummaryHtml =
      childSubUnits.length > 0
        ? `
          <div style="margin-top:10px;">
            <strong style="font-size:0.92rem; display:block; margin-bottom:4px;">📂 傘下の組織（${childSubUnits.length}部署 ― クリックで詳細切替）</strong>
            <div style="display:flex; gap:4px; flex-wrap:wrap;">
              ${childSubUnits
                .map((cu) => {
                  const cAgg = Models.getUnitAggregate(org, cu.id);
                  return `<button class="btn btn-sm" data-action="select-unit" data-unit-id="${esc(cu.id)}" data-ctx-unit="${esc(cu.id)}">[${esc(cu.unitType)}] ${esc(cu.name)} (${cAgg.headcount}/${cAgg.quota}名)</button>`;
                })
                .join('')}
            </div>
          </div>
        `
        : '';

    const dutyListHtml = dutyInfo.clauses
      .map((c, idx) => `<div style="font-size:0.88rem; margin-bottom:3px; color:#1e293b;">(${idx + 1}) ${esc(c)}</div>`)
      .join('');

    const lineageHtml = (sel.lineage || [])
      .slice()
      .reverse()
      .map((l) => `<div style="font-size:0.84rem; color:#475569; margin-bottom:3px;">・<strong style="color:#1d4ed8;">${esc(l.dateStr)}</strong> ${esc(l.text)}</div>`)
      .join('');

    const isSelManagerUnit = !isSelPlanned && (sel.parentId === null || childSubUnits.length > 0);
    const selMgrInfo = !isSelPlanned ? sel.managerSummary : null;
    const shieldPct = sel.mgrFatigueShield ? Math.round((1 - sel.mgrFatigueShield) * 100) : 0;

    // 地方機関の主管課リンク & 本庁主管課の所管出先一覧
    const hqSupervisorOptions = org.units.filter(
      (u) => u.parentId !== null && !isRegionalNode(u) && (!u.domains || u.domains.length === 0)
    );
    const selSupervisedOffices = !isSelPlanned && Models.getSupervisedRegionalOffices ? Models.getSupervisedRegionalOffices(org, sel.id) : [];
    const selSupervisorHtml =
      !isSelPlanned && isRegionalNode(sel)
        ? `
          <div class="hr-prefs-bar" style="margin-top:8px;">
            <div style="display:flex; align-items:center; justify-content:space-between; gap:6px; flex-wrap:wrap;">
              <strong style="font-size:0.84rem; color:#1e3a8a;">🔗 主務課・主管課（統率伝播 ${sel.supervisorCommandPct || 100}%）</strong>
              <div style="display:flex; gap:4px; align-items:center; flex-wrap:wrap;">
                <select class="form-select" style="width:auto; min-width:10rem; padding:2px 6px; font-size:0.82rem;" data-action-change="set-unit-supervisor" data-unit-id="${esc(sel.id)}" ${org.aiControlled ? 'disabled' : ''}>
                  <option value="">（直轄・主管課なし）</option>
                  ${hqSupervisorOptions
                    .map((su) => `<option value="${esc(su.id)}" ${sel.supervisorUnitId === su.id ? 'selected' : ''}>[${esc(su.unitType)}] ${esc(su.name)}</option>`)
                    .join('')}
                </select>
                ${sel.supervisorUnitId ? `<button type="button" class="btn btn-sm" data-action="select-unit" data-unit-id="${esc(sel.supervisorUnitId)}">🏛️ 主管課へ</button>` : ''}
                ${sel.regionId ? `<button type="button" class="btn btn-sm" data-action="focus-region-on-map" data-region-id="${esc(sel.regionId)}">🗺️ 地図表示</button>` : ''}
              </div>
            </div>
          </div>
        `
        : '';

    const selSupervisedListHtml =
      selSupervisedOffices.length > 0
        ? `
          <div class="hr-prefs-bar" style="margin-top:8px;">
            <strong style="font-size:0.84rem; color:#0f766e; display:block; margin-bottom:4px;">📍 この部署が所管する地方機関（${selSupervisedOffices.length}拠点 ― 管理職統率が伝播）</strong>
            <div style="display:flex; gap:4px; flex-wrap:wrap;">
              ${selSupervisedOffices
                .map((ro) => {
                  const rAgg = Models.getUnitAggregate(org, ro.id);
                  return `<button type="button" class="btn btn-sm" data-action="select-unit" data-unit-id="${esc(ro.id)}">📍 ${esc(ro.name)} (${rAgg.headcount}/${rAgg.quota})</button>`;
                })
                .join('')}
            </div>
          </div>
        `
        : '';

    const orgJobs = Data.getJobTypesForOrg ? Data.getJobTypesForOrg(org) : Data.JOB_TYPES || [];
    const curPrio = sel.staffPriority || 'normal';
    const selVacancy = Math.max(0, (sel.quota || 0) - selAgg.directHeadcount);
    const hrPrefsHtml =
      !isSelPlanned && sel.parentId !== null
        ? `
          <div class="hr-prefs-bar" style="margin-top:8px;">
            <div style="display:flex; align-items:center; justify-content:space-between; gap:6px; flex-wrap:wrap;">
              <strong style="font-size:0.84rem; color:#0f172a;">🎯 配属制御（ハイブリッド人事）</strong>
              <button type="button" class="btn btn-sm btn-primary" data-action="quick-reinforce-unit" data-unit-id="${esc(sel.id)}" ${org.aiControlled || selVacancy <= 0 ? 'disabled' : ''} title="待機・余剰部署から適性の高い職員を自動で欠員補充します">⚡ 1クリック適正補充${selVacancy > 0 ? ` (欠${selVacancy})` : ' (満員)'}</button>
            </div>
            <div style="display:flex; align-items:center; gap:5px; flex-wrap:wrap; margin-top:5px;">
              <span style="font-size:0.78rem; color:#475569;">優先度:</span>
              <button type="button" class="btn btn-sm ${curPrio === 'high' ? 'btn-primary' : ''}" data-action="set-unit-priority" data-unit-id="${esc(sel.id)}" data-priority="high" ${org.aiControlled ? 'disabled' : ''}>🔴最優先</button>
              <button type="button" class="btn btn-sm ${curPrio === 'normal' ? 'btn-primary' : ''}" data-action="set-unit-priority" data-unit-id="${esc(sel.id)}" data-priority="normal" ${org.aiControlled ? 'disabled' : ''}>⚪標準</button>
              <button type="button" class="btn btn-sm ${curPrio === 'low' ? 'btn-primary' : ''}" data-action="set-unit-priority" data-unit-id="${esc(sel.id)}" data-priority="low" ${org.aiControlled ? 'disabled' : ''}>🔵抑制</button>
              <select class="form-select" style="width:auto; padding:2px 6px; font-size:0.78rem;" data-action-change="set-unit-pref-job" data-unit-id="${esc(sel.id)}" ${org.aiControlled ? 'disabled' : ''} title="この部署に優先配置したい職種タグ">
                <option value="">希望職種: 自動</option>
                ${orgJobs
                  .map((jt) => `<option value="${esc(jt.id)}" ${sel.preferredJobType === jt.id ? 'selected' : ''}>希望: ${esc(jt.clearLabel || jt.name)}</option>`)
                  .join('')}
              </select>
              <button type="button" class="btn btn-sm ${sel.staffLocked ? 'btn-primary' : ''}" data-action="toggle-unit-staff-lock" data-unit-id="${esc(sel.id)}" ${org.aiControlled ? 'disabled' : ''} title="ONにすると自動配属エンジンはこの部署の所属職員を動かしません">${sel.staffLocked ? '🔒 配属ロック中' : '🔓 配属ロック'}</button>
            </div>
          </div>
        `
        : '';

    const regionalTreeHtml = topRegionalUnits.map((ro) => renderNode(ro.id, false)).join('');

    return `
      <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; margin-bottom:8px; flex-wrap:wrap;">
        <div style="display:flex; gap:5px; align-items:center; flex-wrap:wrap;">
          <input type="text" class="form-input" id="org-tree-search" style="width:13rem; padding:0.25rem 0.55rem; font-size:0.88rem;" placeholder="🔍 部署名で検索..." value="${esc(uiState.orgTreeFilter)}">
          <div style="display:inline-flex; gap:2px; background:#f1f5f9; padding:2px; border-radius:6px; border:1px solid #cbd5e1;">
            <button type="button" class="btn btn-sm ${areaFilter === 'all' ? 'btn-primary' : ''}" data-action="set-org-area-filter" data-area="all">すべて</button>
            <button type="button" class="btn btn-sm ${areaFilter === 'hq' ? 'btn-primary' : ''}" data-action="set-org-area-filter" data-area="hq">🏛️ 本庁</button>
            <button type="button" class="btn btn-sm ${areaFilter === 'regional' ? 'btn-primary' : ''}" data-action="set-org-area-filter" data-area="regional">📍 地方機関(${topRegionalUnits.length})</button>
          </div>
          <button class="btn btn-sm" data-action="collapse-to-divisions" title="課・所まで表示して係を折りたたみます（課・部ごとに傘下充足率％と管理職直属人数を表示）">課・所まで表示</button>
          <button class="btn btn-sm" data-action="expand-all-units">全係を展開</button>
          <button class="btn btn-sm btn-primary" data-action="open-win" data-win-type="org_editor" title="ドラッグ＆ドロップで部の移管や建制順（並び順）を直感的に編集できます">🧭 D&D構造編集</button>
          <button class="btn btn-sm" data-action="open-org-compare" title="現行組織図と改編発令後の予想組織図を左右に並べて比較します">🪞 改編前後を比較</button>
        </div>
        <span style="font-size:0.82rem; color:#64748b;">💡 右クリックまたは右パネルから移管・分割・建制順変更ができます</span>
      </div>

      <div class="org-split-pane">
        <div class="org-tree-scroll" id="org-tree-nodes-root">
          ${areaFilter !== 'regional' ? `<div class="org-area-header">🏛️ 本庁（内部部局）</div>${renderNode(org.rootUnitId, true)}` : ''}
          ${areaFilter !== 'hq' ? `<div class="org-area-header regional">📍 地方機関（出先機関・${topRegionalUnits.length}拠点）</div>${regionalTreeHtml || '<div style="font-size:0.84rem; color:#64748b; padding:6px;">地方機関はまだ設置されていません。</div>'}` : ''}
        </div>

        <div class="org-dossier-scroll">
          <div style="background:#f8fafc; border:1px solid #cbd5e1; border-radius:6px; padding:9px 11px;">
            <div style="font-size:0.84rem; color:#64748b;">${esc(Models.getUnitPathNames(org, sel.id))}</div>
            <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; margin-top:2px; flex-wrap:wrap;">
              <strong style="font-size:1.14rem;"><span class="lvl-tag">${esc(sel.unitType)}</span> ${esc(sel.name)}</strong>
              <span style="font-size:0.84rem; color:#64748b;">設置：${esc(sel.foundedDate)}</span>
            </div>

            <div style="margin-top:6px; padding:6px 8px; border-radius:5px; background:#fff; border-left:4px solid ${dutyInfo.vibeColor}; font-size:0.88rem;">
              ${esc(dutyInfo.vibeText)}
            </div>

            <div style="display:grid; grid-template-columns:repeat(3,1fr); gap:5px; margin-top:8px; text-align:center; font-size:0.84rem;">
              <div style="background:#fff; border:1px solid #e2e8f0; border-radius:4px; padding:4px;" data-tip="${esc(Data.HELP_TOOLTIPS.kpi_headcount)}">
                <div style="color:#64748b;">${isSelManagerUnit ? '👔 直属管理職 / 傘下計' : '直属 / 傘下計'}</div>
                <strong>${selAgg.directHeadcount}/${sel.quota || 0}名 ／ 計${selAgg.headcount}名</strong>
              </div>
              <div style="background:#fff; border:1px solid #e2e8f0; border-radius:4px; padding:4px;" data-tip="${esc(Data.HELP_TOOLTIPS.unit_eff)}">
                <div style="color:#64748b;">部署実効効率</div>
                <strong>${selDiag.efficiencyPct || 100}%</strong>
              </div>
              <div style="background:#fff; border:1px solid #e2e8f0; border-radius:4px; padding:4px;" data-tip="上位の部長・課長による指揮統率・労務負荷軽減補正です。管理職が空席だと効率低下・疲労悪化を招きます。">
                <div style="color:#64748b;">管理職統率${shieldPct !== 0 ? ` (疲労${shieldPct > 0 ? `-${shieldPct}%` : `+${Math.abs(shieldPct)}%`})` : ''}</div>
                <strong class="${selMgrInfo && selMgrInfo.vacant ? 'surface-bad' : ''}">${selDiag.commandPct || 100}%${selMgrInfo && selMgrInfo.vacant ? ' ⚠不在' : ''}</strong>
              </div>
            </div>

            ${selSupervisorHtml}
            ${selSupervisedListHtml}
            ${hrPrefsHtml}

            <div style="display:flex; gap:4px; flex-wrap:wrap; margin-top:8px;">
              ${
                isSelPlanned
                  ? `
                    <button class="btn btn-sm btn-primary" data-action="select-planned-for-create" data-unit-id="${esc(sel.id)}">➕ この予定部署の傘下に課・係を新設</button>
                    <button class="btn btn-sm btn-danger" data-action="cancel-reorg-plan" data-plan-id="${esc(sel.planId)}">✕ この新設予定を取消</button>
                  `
                  : `
                    <button class="btn btn-sm btn-primary" data-action="open-reorg-for" data-reorg-tab="edit">✏️ 編集・分掌追記</button>
                    <button class="btn btn-sm btn-primary" data-action="open-reorg-for" data-reorg-tab="create">➕ 傘下新設</button>
                    <button class="btn btn-sm btn-primary" data-action="open-reorg-for" data-reorg-tab="split" ${sel.parentId === null ? 'disabled' : ''}>✂️ 分割</button>
                    <button class="btn btn-sm btn-primary" data-action="open-reorg-for" data-reorg-tab="move" ${sel.parentId === null ? 'disabled' : ''} title="この部署を別の部・課・所へ移管します">📦 所属移管</button>
                    <button class="btn btn-sm" data-action="open-bulk-for" data-unit-id="${esc(sel.id)}">🔄 傘下一括改編</button>
                    <button class="btn btn-sm" data-action="open-hr-source" data-unit-id="${esc(sel.id)}">👥 異動発令</button>
                    ${sel.parentId !== null ? `
                      <button class="btn btn-sm" data-action="reorder-unit" data-unit-id="${esc(sel.id)}" data-dir="up" ${org.aiControlled ? 'disabled' : ''} title="建制順（並び順）を1つ上へ">⬆️上へ</button>
                      <button class="btn btn-sm" data-action="reorder-unit" data-unit-id="${esc(sel.id)}" data-dir="down" ${org.aiControlled ? 'disabled' : ''} title="建制順（並び順）を1つ下へ">⬇️下へ</button>
                    ` : ''}
                    ${sel.parentId === org.rootUnitId ? `
                      <button class="btn btn-sm" data-action="toggle-enterprise" data-unit-id="${esc(sel.id)}" ${org.aiControlled ? 'disabled' : ''} title="独立採算の地方公営企業（特別会計）と一般会計直営を切替">${sel.isEnterprise ? '🏛️ 直営化' : '🏭 公営企業化'}</button>
                    ` : ''}
                  `
              }
            </div>
          </div>

          <div style="margin-top:10px;">
            <strong style="font-size:0.92rem; display:block; margin-bottom:4px;">📋 事務分掌（所掌している具体業務）</strong>
            <div class="org-duty-box" style="background:#fff; border:1px solid #e2e8f0; border-radius:5px; padding:7px 9px;">
              ${dutyListHtml}
            </div>
          </div>

          <div style="margin-top:10px;">
            <strong style="font-size:0.92rem; display:block; margin-bottom:4px;">
              👥 正規職員（${directStaff.length}名 ／ 定員${sel.quota || 0}名）
            </strong>
            ${staffCardsHtml}
          </div>

          ${!isSelPlanned ? (() => {
            const fList = Models.getFiscalStaffByUnit ? Models.getFiscalStaffByUnit(org, sel.id) : [];
            const canHireHere = !org.aiControlled && sel.parentId !== null;
            const firstDom = (sel.domains && sel.domains[0]) || 'general_affairs';
            const ftPart = (Models.FISCAL_TYPES && Models.FISCAL_TYPES.part_time) || { label: '第1号（パート）', shortLabel: '1号パート', workHours: 29, baseMonthlyWage: 16, outputMult: 0.60, welfareRate: 0.10, color: '#0284c7' };
            const ftFull = (Models.FISCAL_TYPES && Models.FISCAL_TYPES.full_time) || { label: '第2号（フル）', shortLabel: '2号フル', workHours: 38.75, baseMonthlyWage: 24, outputMult: 0.85, welfareRate: 0.14, color: '#0d9488' };
            const wagePartUnit = Models.getFiscalStaffMonthlyWageFor ? Models.getFiscalStaffMonthlyWageFor(org, 'part_time') : (ftPart.baseMonthlyWage || 16);
            const wageFullUnit = Models.getFiscalStaffMonthlyWageFor ? Models.getFiscalStaffMonthlyWageFor(org, 'full_time') : (ftFull.baseMonthlyWage || 24);
            const partOutPct = Math.round((ftPart.outputMult || 0.60) * 100);
            const fullOutPct = Math.round((ftFull.outputMult || 0.85) * 100);
            const partHireFee = Math.max(5, Math.round(wagePartUnit * 0.35));
            const fullHireFee = Math.max(5, Math.round(wageFullUnit * 0.35));
            const fCards =
              fList.length === 0
                ? '<div style="font-size:0.82rem; color:#64748b; padding:4px 0;">所属する会計年度任用職員はいません。</div>'
                : fList
                    .map((fs) => {
                      const ft = (Models.FISCAL_TYPES && Models.FISCAL_TYPES[fs.fiscalType]) || ftPart;
                      const ftColor = ft.color || (fs.fiscalType === 'full_time' ? '#0d9488' : '#0284c7');
                      const jt = Data.JOB_TYPE_MAP[fs.jobType] || { clearLabel: '事務職' };
                      const w = Models.getFiscalStaffMonthlyWageFor ? Models.getFiscalStaffMonthlyWageFor(org, fs.fiscalType) : (ft.baseMonthlyWage || 16);
                      const outPct = Math.round((ft.outputMult || 0.60) * 100);
                      return `
                        <div style="border:1px solid #bae6fd; border-left:3px solid ${ftColor}; border-radius:5px; padding:4px 8px; background:#f0f9ff; display:flex; justify-content:space-between; align-items:center; gap:6px; margin-bottom:4px; font-size:0.84rem;">
                          <div>
                            <span class="lvl-tag" style="background:${ftColor}; color:#fff;">${esc(ft.shortLabel)} ${ft.workHours}h</span>
                            <strong>${esc(fs.name)}</strong>
                            <span style="color:#64748b;">(${fs.age}歳)</span>
                            <div style="font-size:0.76rem; color:#475569; margin-top:1px;">
                              ${esc(jt.clearLabel)} ｜ 報酬 ${esc(Data.formatMoney(w))}/月（処理力${outPct}%） ｜ 任期 〜${fs.termEndYear}年3月末
                            </div>
                          </div>
                          <button type="button" class="btn btn-sm btn-danger" data-action="release-single-fiscal" data-fiscal-id="${esc(fs.id)}" ${org.aiControlled ? 'disabled' : ''}>✕ 解除</button>
                        </div>
                      `;
                    })
                    .join('');
            return `
              <div style="margin-top:10px;">
                <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; flex-wrap:wrap; margin-bottom:4px;">
                  <strong style="font-size:0.9rem; color:#0369a1;">🕒 会計年度任用職員（定員外 ${fList.length}名）</strong>
                  ${canHireHere ? `
                    <div style="display:flex; gap:4px;">
                      <button type="button" class="btn btn-sm" data-action="hire-fiscal-staff" data-domain-id="${esc(firstDom)}" data-unit-id="${esc(sel.id)}" data-fiscal-type="part_time" data-count="1" title="${esc(ftPart.label)}（週${ftPart.workHours}h・報酬${esc(Data.formatMoney(wagePartUnit))}/月・初期費${esc(Data.formatMoney(partHireFee))}・処理力${partOutPct}%）をこの部署へ任用">＋${esc(ftPart.shortLabel)}</button>
                      <button type="button" class="btn btn-sm" data-action="hire-fiscal-staff" data-domain-id="${esc(firstDom)}" data-unit-id="${esc(sel.id)}" data-fiscal-type="full_time" data-count="1" title="${esc(ftFull.label)}（週${ftFull.workHours}h・報酬${esc(Data.formatMoney(wageFullUnit))}/月・初期費${esc(Data.formatMoney(fullHireFee))}・処理力${fullOutPct}%）をこの部署へ任用">＋${esc(ftFull.shortLabel)}</button>
                    </div>
                  ` : ''}
                </div>
                ${fCards}
              </div>
            `;
          })() : ''}

          ${childSummaryHtml}

          <div style="margin-top:10px;">
            <strong style="font-size:0.92rem; display:block; margin-bottom:4px;">📜 この部署の変遷・沿革（誕生〜現在）</strong>
            <div style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:5px; padding:7px 9px; max-height:150px; overflow-y:auto;">
              ${lineageHtml}
            </div>
          </div>
        </div>
      </div>
    `;
  }

  // ====== 共通：行革ポイント ＆ 次期定期機構改革案（予約一斉発令）パネル ======

  // 専門ペイン（reorg / bulk / juris / parliament / demand）は js/ui-*.js に分離して GovSim.UIPanes へ登録

  function renderStatsWindowBody(state, org) {
    const sub = uiState.statsSubTab;
    let content = '';
    if (sub === 'budget') {
      content = `
        <strong style="font-size:0.95rem; display:block; margin-bottom:6px;">💰 一般会計 性質別・目的別歳出グラフ ＆ 事業予算配分</strong>
        ${Charts.renderBudgetBreakdownHtml(state, org)}
        <hr style="border:none; border-top:1px solid #e2e8f0; margin:12px 0;">
        <strong style="font-size:0.95rem; display:block; margin-bottom:6px;">🏢 部局別の人員配置・人件費規模（横棒グラフ）</strong>
        ${Charts.renderDepartmentBarsHtml(org)}
      `;
    } else if (sub === 'enterprise') {
      content = Charts.renderEnterprisesHtml ? Charts.renderEnterprisesHtml(state, org) : '';
    } else if (sub === 'workforce') {
      content = Charts.renderWorkforceStructureHtml(org);
    } else {
      content = Charts.renderMetricsLineChartSvg(org.metricsHistory);
    }
    const entCount = Models.getEnterpriseUnits ? Models.getEnterpriseUnits(org).length : 0;

    return `
      <div class="sub-tabs">
        <button class="btn btn-sm ${sub === 'budget' ? 'btn-primary' : ''}" data-action="set-stats-sub" data-sub="budget">💰 一般会計予算</button>
        <button class="btn btn-sm ${sub === 'enterprise' ? 'btn-primary' : ''}" data-action="set-stats-sub" data-sub="enterprise">🏭 公営企業会計 (${entCount})</button>
        <button class="btn btn-sm ${sub === 'workforce' ? 'btn-primary' : ''}" data-action="set-stats-sub" data-sub="workforce">📐 職員構成グラフ</button>
        <button class="btn btn-sm ${sub === 'trend' ? 'btn-primary' : ''}" data-action="set-stats-sub" data-sub="trend">📉 長期推移</button>
      </div>
      ${content}
    `;
  }

  // ====== [6] 人事異動ボード・全庁名簿ウィンドウ（わかりやすい日本語表記＋採用区分フィルタ！） ======
  function renderHrWindowBody(state, org) {
    const sub = uiState.hrSubTab;
    const canEdit = !org.aiControlled;
    let body = '';

    if (sub === 'board') {
      const srcId = uiState.boardSourceUnitId;
      const srcMembers = org.staff.filter((s) => (srcId === '__idle__' ? s.unitId === null : s.unitId === srcId));
      const checkedIds = Object.keys(uiState.boardSelectedStaffIds).filter((id) => uiState.boardSelectedStaffIds[id]);
      const sampleStaff = checkedIds.length > 0 ? org.staff.find((s) => s.id === checkedIds[0]) : srcMembers[0];

      const memberListHtml = srcMembers
        .slice(0, 100)
        .map((st) => {
          const pos = Models.getPositionById(org, st.positionId);
          const jt = Data.getJobTypeInfo ? Data.getJobTypeInfo(st.jobType, org) : Data.JOB_TYPE_MAP[st.jobType] || Data.JOB_TYPE_MAP.admin;
          const ex = Data.EXAM_MAP[st.examCategory || 'upper'];
          const checked = Boolean(uiState.boardSelectedStaffIds[st.id]);
          return `
            <div style="display:flex; align-items:center; justify-content:space-between; padding:4px 6px; border-bottom:1px solid #f1f5f9; font-size:0.88rem;" data-ctx-staff="${esc(st.id)}">
              <label style="display:flex; align-items:center; gap:5px; cursor:pointer; flex:1;">
                <input type="checkbox" class="board-staff-chk" value="${esc(st.id)}" ${checked ? 'checked' : ''}>
                <strong>${esc(st.name)}</strong>
                <span class="lvl-tag">${pos ? pos.grade + '級:' + esc(pos.name) : ''}</span>
                <span style="color:#64748b;">[${esc(org.tier === 'ministry' ? ex.shortMinistry : ex.shortLocal)}]</span>
                <span style="color:${jt.color}; font-weight:600;">${esc(jt.clearLabel)}</span>
                ${st.lockedUnit ? '<span title="専任ロック中">📌</span>' : ''}
              </label>
              <button class="btn btn-sm" style="padding:1px 5px;" data-action="open-staff-card" data-staff-id="${esc(st.id)}">🪪 名刺</button>
            </div>
          `;
        })
        .join('');

      const destName =
        uiState.boardDestUnitId === '__idle__'
          ? '人事待機枠'
          : uiState.boardDestUnitId
          ? Models.getUnitNameById(org, uiState.boardDestUnitId)
          : '（右ツリーからクリック選択）';

      const macroGenOn = Boolean(org.automation && org.automation.macroGeneralAutoAssign);
      body = `
        <label style="display:flex; align-items:center; justify-content:space-between; gap:8px; padding:6px 9px; margin-bottom:8px; border:1px solid ${macroGenOn ? '#93c5fd' : '#cbd5e1'}; border-radius:6px; background:${macroGenOn ? '#eff6ff' : '#f8fafc'}; cursor:pointer; font-size:0.84rem;">
          <span style="display:flex; align-items:center; gap:6px;">
            <input type="checkbox" data-action="toggle-automation" data-auto-key="macroGeneralAutoAssign" ${macroGenOn ? 'checked' : ''} ${!canEdit ? 'disabled' : ''}>
            <strong>🎯 ハイブリッド人事（幹部5級以上は手動任命 ＋ 一般職員1〜4級は毎月マクロ自動配置）</strong>
          </span>
          <span style="font-size:0.76rem; color:#475569;">優先度・希望職種・ロック厳守</span>
        </label>
        <div class="transfer-board-grid">
          <div>
            <strong style="font-size:0.92rem; display:block; margin-bottom:4px;">① 送り出し元部署をクリック選択</strong>
            ${renderVisualUnitPicker(org, { pickedId: srcId, includeIdle: true, actionName: 'pick-board-source', maxHeight: 160 })}
            <div style="display:flex; justify-content:space-between; align-items:center; margin:7px 0 4px 0;">
              <strong style="font-size:0.88rem;">所属メンバー (${srcMembers.length}名)</strong>
              <div style="display:flex; gap:4px;">
                <button class="btn btn-sm" data-action="board-select-unlocked">未ロック全選択</button>
                <button class="btn btn-sm" data-action="board-clear-selection">選択解除</button>
              </div>
            </div>
            <div style="max-height:190px; overflow-y:auto; border:1px solid #cbd5e1; border-radius:5px; background:#fff;">
              ${memberListHtml || '<div style="padding:12px; color:#64748b; text-align:center;">該当職員なし</div>'}
            </div>
          </div>

          <div>
            <strong style="font-size:0.92rem; display:block; margin-bottom:4px;">② 異動先部署をクリック選択（階層・業務適性表示つき）</strong>
            ${renderVisualUnitPicker(org, { pickedId: uiState.boardDestUnitId, includeIdle: true, actionName: 'pick-board-dest', staffForFit: sampleStaff, maxHeight: 320 })}
            <div style="margin-top:8px; padding:7px 10px; background:#eff6ff; border:1px solid #93c5fd; border-radius:6px; display:flex; justify-content:space-between; align-items:center;">
              <span style="font-size:0.88rem;">選択 <strong>${checkedIds.length}名</strong> ➡️ <strong>${esc(destName)}</strong></span>
              <button class="btn btn-primary" data-action="exec-board-transfer" ${!canEdit || checkedIds.length === 0 || !uiState.boardDestUnitId ? 'disabled' : ''}>➡️ 一括異動を発令</button>
            </div>
          </div>
        </div>
      `;
    } else if (sub === 'ledger') {
      const posMap = {};
      org.positions.forEach((p) => {
        posMap[p.id] = p;
      });
      const q = (uiState.ledgerSearch || '').trim().toLowerCase();

      const filtered = org.staff.filter((st) => {
        if (uiState.ledgerJob !== 'all' && st.jobType !== uiState.ledgerJob) return false;
        if (uiState.ledgerExam !== 'all' && st.examCategory !== uiState.ledgerExam) return false;
        if (q) {
          const uName = st.unitId ? Models.getUnitNameById(org, st.unitId) : '待機';
          const pName = posMap[st.positionId] ? posMap[st.positionId].name : '';
          const hay = `${st.name} ${st.kana || ''} ${uName} ${pName} ${st.education}`.toLowerCase();
          if (hay.indexOf(q) === -1) return false;
        }
        return true;
      });

      filtered.sort((a, b) => {
        const pa = posMap[a.positionId] || { grade: 1 };
        const pb = posMap[b.positionId] || { grade: 1 };
        if (uiState.ledgerSort === 'power') {
          return b.stats.clerical + b.stats.expertise + b.stats.policy - (a.stats.clerical + a.stats.expertise + a.stats.policy);
        }
        if (uiState.ledgerSort === 'fatigue') return b.fatigue - a.fatigue;
        if (uiState.ledgerSort === 'age') return b.age - a.age;
        return pb.grade - pa.grade || b.serviceYears - a.serviceYears;
      });

      const pageSize = 35;
      const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
      uiState.ledgerPage = Models.clamp(uiState.ledgerPage, 1, totalPages);
      const pageItems = filtered.slice((uiState.ledgerPage - 1) * pageSize, uiState.ledgerPage * pageSize);

      const ledgerJobSeen = {};
      const ledgerJobList = [];
      const addLedgerJob = (id) => {
        if (ledgerJobSeen[id]) return;
        const info = Data.getJobTypeInfo ? Data.getJobTypeInfo(id, org) : Data.JOB_TYPE_MAP[id];
        if (info) {
          ledgerJobSeen[id] = true;
          ledgerJobList.push(info);
        }
      };
      if (Models.ensureOrgJobConfig) Models.ensureOrgJobConfig(org).forEach(addLedgerJob);
      org.staff.forEach((s) => addLedgerJob(s.jobType));

      const rows = pageItems
        .map((st) => {
          const pos = posMap[st.positionId] || { name: '職員', grade: 1 };
          const jt = Data.getJobTypeInfo ? Data.getJobTypeInfo(st.jobType, org) : Data.JOB_TYPE_MAP[st.jobType] || Data.JOB_TYPE_MAP.admin;
          const ex = Data.EXAM_MAP[st.examCategory || 'upper'];
          const exLbl = org.tier === 'ministry' ? ex.shortMinistry : ex.shortLocal;
          const uName = st.unitId ? Models.getUnitPathNames(org, st.unitId) : '⚠️ 人事待機枠';
          return `
            <tr data-ctx-staff="${esc(st.id)}">
              <td>
                <strong><a href="#" data-action="open-staff-card" data-staff-id="${esc(st.id)}" style="color:#1d4ed8; text-decoration:none;">${esc(st.name)}</a></strong>
                <span style="color:#64748b;">(${st.age}歳)</span>
              </td>
              <td><span class="lvl-tag">${pos.grade}級 ${esc(pos.name)}</span></td>
              <td><span class="lvl-tag" style="background:#eff6ff; color:${ex.color};">${esc(exLbl)}</span></td>
              <td style="color:${jt.color}; font-weight:700;">${esc(jt.name)}</td>
              <td style="font-size:0.84rem;">${esc(uName)}</td>
              <td style="font-size:0.84rem;">事務${st.stats.clerical} / 企画${st.stats.policy} / 専門${st.stats.expertise}</td>
              <td>
                <button class="btn btn-sm" data-action="toggle-staff-lock" data-staff-id="${esc(st.id)}">${st.lockedUnit ? '📌固定' : '🔓'}</button>
                <button class="btn btn-sm" data-action="open-staff-card" data-staff-id="${esc(st.id)}">🪪 名刺</button>
              </td>
            </tr>
          `;
        })
        .join('');

      body = `
        <div style="display:flex; gap:5px; flex-wrap:wrap; align-items:center; margin-bottom:7px;">
          <input type="text" class="form-input" id="ledger-search-input" style="max-width:14rem;" placeholder="氏名・ふりがな・大学検索..." value="${esc(uiState.ledgerSearch)}">
          <select class="form-select" id="ledger-exam-select" style="max-width:11.5rem;">
            <option value="all">全採用区分</option>
            ${Data.EXAM_CATEGORIES.map((e) => `<option value="${esc(e.id)}" ${uiState.ledgerExam === e.id ? 'selected' : ''}>${esc(org.tier === 'ministry' ? e.labelMinistry : e.labelLocal)}</option>`).join('')}
          </select>
          <select class="form-select" id="ledger-job-select" style="max-width:13rem;">
            <option value="all">全専門職種</option>
            ${ledgerJobList.map((j) => `<option value="${esc(j.id)}" ${uiState.ledgerJob === j.id ? 'selected' : ''}>${esc(j.name)}</option>`).join('')}
          </select>
          <select class="form-select" id="ledger-sort-select" style="max-width:10.5rem;">
            <option value="grade" ${uiState.ledgerSort === 'grade' ? 'selected' : ''}>級・役職順</option>
            <option value="power" ${uiState.ledgerSort === 'power' ? 'selected' : ''}>能力合計順</option>
            <option value="fatigue" ${uiState.ledgerSort === 'fatigue' ? 'selected' : ''}>疲労度順</option>
            <option value="age" ${uiState.ledgerSort === 'age' ? 'selected' : ''}>年齢順</option>
          </select>
          <div style="margin-left:auto; display:flex; align-items:center; gap:4px; font-size:0.88rem;">
            <span>${filtered.length.toLocaleString()}名 (${uiState.ledgerPage}/${totalPages}頁)</span>
            <button class="btn btn-sm" data-action="ledger-page" data-delta="-1" ${uiState.ledgerPage <= 1 ? 'disabled' : ''}>◀</button>
            <button class="btn btn-sm" data-action="ledger-page" data-delta="1" ${uiState.ledgerPage >= totalPages ? 'disabled' : ''}>▶</button>
          </div>
        </div>
        <table class="data-table">
          <thead>
            <tr><th>氏名(年齢)</th><th>級・役職</th><th>採用区分</th><th>専門職種</th><th>所属部署</th><th>主要能力値</th><th>操作</th></tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      `;
    } else if (sub === 'fiscal') {
      Models.ensureFiscalStaffState(org);
      const cap = Models.getFiscalStaffCap(org);
      const curTotal = org.fiscalStaff.length;
      const partCnt = org.fiscalStaff.filter((f) => f.fiscalType !== 'full_time').length;
      const fullCnt = curTotal - partCnt;
      const ftPart = (Models.FISCAL_TYPES && Models.FISCAL_TYPES.part_time) || { label: '第1号（パート）', shortLabel: '1号パート', workHours: 29, baseMonthlyWage: 16, outputMult: 0.60, welfareRate: 0.10 };
      const ftFull = (Models.FISCAL_TYPES && Models.FISCAL_TYPES.full_time) || { label: '第2号（フル）', shortLabel: '2号フル', workHours: 38.75, baseMonthlyWage: 24, outputMult: 0.85, welfareRate: 0.14 };
      const wagePart = Models.getFiscalStaffMonthlyWageFor(org, 'part_time');
      const wageFull = Models.getFiscalStaffMonthlyWageFor(org, 'full_time');
      const partOutPct = Math.round((ftPart.outputMult || 0.60) * 100);
      const fullOutPct = Math.round((ftFull.outputMult || 0.85) * 100);
      const partWelfarePct = Math.round((ftPart.welfareRate || 0.10) * 100);
      const fullWelfarePct = Math.round((ftFull.welfareRate || 0.14) * 100);
      const partHireFee = Math.max(5, Math.round(wagePart * 0.35));
      const fullHireFee = Math.max(5, Math.round(wageFull * 0.35));
      const totalMonthlyWage = partCnt * wagePart + fullCnt * wageFull;
      const totalMonthlyWelfare =
        partCnt * Math.max(1, Math.round(wagePart * (ftPart.welfareRate || 0.10))) +
        fullCnt * Math.max(1, Math.round(wageFull * (ftFull.welfareRate || 0.14)));
      const autoOn = Boolean(org.automation && org.automation.autoFiscalHire);
      const renewOn = Boolean(org.automation && org.automation.autoFiscalRenew);
      const autoType = (org.automation && org.automation.autoFiscalType) || 'part_time';
      const trigPct = (org.automation && org.automation.fiscalTriggerPct) || 88;
      const partTip = `${ftPart.label}（週${ftPart.workHours}h・報酬${Data.formatMoney(wagePart)}/月・初期費${Data.formatMoney(partHireFee)}・処理力${partOutPct}%）`;
      const fullTip = `${ftFull.label}（週${ftFull.workHours}h・報酬${Data.formatMoney(wageFull)}/月・初期費${Data.formatMoney(fullHireFee)}・処理力${fullOutPct}%）`;
      const rowsHtml = Data.DOMAINS.map((d) => {
        const st = org.domainStats[d.id] || { fulfillment: 100, fiscalCount: 0, fiscalPartCount: 0, fiscalFullCount: 0, fiscalOutput: 0 };
        const cnt = Models.getFiscalStaffCountByDomain(org, d.id);
        const icon = (Juris && Juris.DOMAIN_ICONS[d.id]) || '📌';
        return `
          <tr>
            <td><strong>${icon} ${esc(d.shortName)}</strong>${st.eventAddPct > 0 ? ` <span class="mini-pill warn">時事+${st.eventAddPct}%</span>` : ''}</td>
            <td><strong class="${st.fulfillment >= 95 ? 'surface-good' : st.fulfillment >= 80 ? 'surface-warn' : 'surface-bad'}">${st.fulfillment}%</strong></td>
            <td><strong>${cnt}名</strong> <span style="font-size:0.75rem; color:#475569;">(1号${st.fiscalPartCount || 0}・2号${st.fiscalFullCount || 0})</span>${st.fiscalOutput > 0 ? ` <span style="color:#0369a1; font-size:0.76rem;">+${st.fiscalOutput}</span>` : ''}</td>
            <td>
              <div style="display:flex; gap:4px; flex-wrap:wrap;">
                <button type="button" class="btn btn-sm btn-primary" data-action="hire-fiscal-staff" data-domain-id="${esc(d.id)}" data-fiscal-type="part_time" data-count="1" ${!canEdit || curTotal >= cap ? 'disabled' : ''} title="${esc(partTip)}">+1号</button>
                <button type="button" class="btn btn-sm" style="background:#0d9488; color:#fff; border-color:#0f766e;" data-action="hire-fiscal-staff" data-domain-id="${esc(d.id)}" data-fiscal-type="full_time" data-count="1" ${!canEdit || curTotal >= cap ? 'disabled' : ''} title="${esc(fullTip)}">+2号</button>
                <button type="button" class="btn btn-sm btn-danger" data-action="release-fiscal-staff" data-domain-id="${esc(d.id)}" data-count="1" ${!canEdit || cnt === 0 ? 'disabled' : ''}>−1</button>
              </div>
            </td>
          </tr>
        `;
      }).join('');
      body = `
        <div style="background:#f0f9ff; border:1px solid #7dd3fc; border-radius:6px; padding:8px 10px; margin-bottom:8px; font-size:0.84rem;">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:5px;">
            <div>
              <strong>🕒 会計年度任用職員（定員外）：${curTotal} ／ 上限 ${cap}名</strong>
              <span style="color:#475569; margin-left:6px;">報酬計 ${esc(Data.formatMoney(totalMonthlyWage))}/月${totalMonthlyWelfare > 0 ? `＋法定福利 ${esc(Data.formatMoney(totalMonthlyWelfare))}/月` : ''}（${esc(ftPart.shortLabel)} ${partCnt}名 / ${esc(ftFull.shortLabel)} ${fullCnt}名）</span>
            </div>
            <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
              <label style="display:flex; align-items:center; gap:4px; cursor:pointer; font-weight:700; color:#0369a1;">
                <input type="checkbox" data-action="toggle-automation" data-auto-key="autoFiscalHire" ${autoOn ? 'checked' : ''} ${!canEdit ? 'disabled' : ''}>繁忙自動任用
              </label>
              <label style="display:flex; align-items:center; gap:4px; cursor:pointer; font-weight:700; color:#0f766e;" title="ONにすると4月1日に自動再任用して継続雇用します（正職員より人件費を抑える運用が可能）">
                <input type="checkbox" data-action="toggle-automation" data-auto-key="autoFiscalRenew" ${renewOn ? 'checked' : ''} ${!canEdit ? 'disabled' : ''}>年度継続再任用
              </label>
              <button type="button" class="btn btn-sm ${autoType === 'part_time' ? 'btn-primary' : ''}" data-action="set-auto-fiscal-type" data-fiscal-type="part_time" ${!canEdit ? 'disabled' : ''}>自動:1号</button>
              <button type="button" class="btn btn-sm ${autoType === 'full_time' ? 'btn-primary' : ''}" data-action="set-auto-fiscal-type" data-fiscal-type="full_time" ${!canEdit ? 'disabled' : ''}>自動:2号</button>
              <button type="button" class="btn btn-sm" data-action="adj-fiscal-trigger" data-delta="-5" ${!canEdit ? 'disabled' : ''}>-5%</button>
              <strong>${trigPct}%未満</strong>
              <button type="button" class="btn btn-sm" data-action="adj-fiscal-trigger" data-delta="5" ${!canEdit ? 'disabled' : ''}>+5%</button>
            </div>
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap; font-size:0.78rem; color:#334155;">
            <span class="mini-pill" style="background:#e0f2fe; color:#0369a1;">${esc(ftPart.label)}・週${ftPart.workHours}h：報酬 ${esc(Data.formatMoney(wagePart))}/月（法定福利+${partWelfarePct}%・初期費${esc(Data.formatMoney(partHireFee))}）／ 処理力 ${partOutPct}%</span>
            <span class="mini-pill" style="background:#ccfbf1; color:#115e59;">${esc(ftFull.label)}・週${ftFull.workHours}h：報酬 ${esc(Data.formatMoney(wageFull))}/月（法定福利+${fullWelfarePct}%・初期費${esc(Data.formatMoney(fullHireFee))}）／ 処理力 ${fullOutPct}%</span>
          </div>
          <div class="hint-text">各職員は実名で担当係に配属され、組織図の部署パネルから個別に確認・解除できます。第1号・第2号を継続任用することで正職員より人件費を抑える運用も可能です。</div>
        </div>
        <table class="data-table">
          <thead><tr><th>行政分野</th><th>充足率</th><th>任用中（1号・2号・出力）</th><th>任用・解除（0Pt）</th></tr></thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      `;
    } else if (sub === 'policy') {
      const auto = org.automation || {};
      const curYear = state.date.year;
      const reconLocked = Boolean(org.crisisState && org.crisisState.fiscalReconstruction);
      const market = Models.evaluateRecruitmentMarket ? Models.evaluateRecruitmentMarket(state, org) : null;
      const enabledJobs = Models.getEnabledJobTypesForOrg ? Models.getEnabledJobTypesForOrg(org) : Data.JOB_TYPES;
      const plan = Models.ensureRecruitPlan ? Models.ensureRecruitPlan(state, org) : { prLevel: 0, slots: [] };
      const lastRep = org.lastRecruitReport;

      const slotRowsHtml = market
        ? market.slotForecasts
            .map((fc) => {
              const sl = fc.slot;
              const exDef = Data.EXAM_MAP[sl.examCategory] || Data.EXAM_CATEGORIES[0];
              const exLbl = org.tier === 'ministry' ? exDef.shortMinistry : exDef.shortLocal;
              const statusLbl =
                fc.status === 'hot'
                  ? '厳選'
                  : fc.status === 'shortage'
                  ? `⚠割れ-${fc.shortfall}`
                  : fc.status === 'tight'
                  ? '薄氷'
                  : '確保';
              return `
                <tr>
                  <td><strong style="color:${fc.jobInfo.color};">${esc(fc.jobInfo.name)}</strong></td>
                  <td>
                    <span class="lvl-tag" style="background:#eff6ff; color:${exDef.color};">${esc(exLbl)}</span>
                    <span class="lvl-tag" style="background:#f1f5f9; color:#334155;">初任${sl.targetGrade}級</span>
                  </td>
                  <td>
                    <div style="display:flex; align-items:center; gap:4px;">
                      <button type="button" class="btn btn-sm" data-action="adj-recruit-slot" data-slot-id="${esc(sl.id)}" data-delta="-1" ${!canEdit || sl.count <= 0 ? 'disabled' : ''}>-1</button>
                      <strong style="min-width:2.6rem; text-align:center;">${sl.count}名</strong>
                      <button type="button" class="btn btn-sm" data-action="adj-recruit-slot" data-slot-id="${esc(sl.id)}" data-delta="1" ${!canEdit ? 'disabled' : ''}>+1</button>
                    </div>
                  </td>
                  <td>
                    <span class="ratio-pill ${fc.status}">${fc.ratio.toFixed(1)}倍 (${statusLbl})</span>
                    <span style="font-size:0.76rem; color:#475569; margin-left:4px;">応募${fc.applicants}→見込${fc.expectedHires}名</span>
                  </td>
                  <td style="font-size:0.78rem; color:${fc.status === 'shortage' ? '#b91c1c' : '#475569'};">${esc(fc.rivalNote)}</td>
                  <td>
                    <button type="button" class="btn btn-sm btn-danger" data-action="remove-recruit-slot" data-slot-id="${esc(sl.id)}" ${!canEdit ? 'disabled' : ''}>✕</button>
                  </td>
                </tr>
              `;
            })
            .join('')
        : '';

      const lastRepHtml = lastRep
        ? `
          <div style="margin-top:6px; padding:6px 8px; border-radius:5px; background:${lastRep.totalShortfall > 0 ? '#fef2f2' : '#f0fdf4'}; border:1px solid ${lastRep.totalShortfall > 0 ? '#fca5a5' : '#86efac'}; font-size:0.8rem;">
            <strong>📋 ${lastRep.year}年度 採用試験結果：</strong>
            募集 ${lastRep.totalRequested}名 ／ 応募 ${lastRep.totalApplicants}名（平均 <strong>${lastRep.avgRatio.toFixed(1)}倍</strong>）→ 入庁 <strong>${lastRep.totalHired}名</strong>
            ${lastRep.totalShortfall > 0 ? `<span style="color:#b91c1c; font-weight:800;">（⚠️ 採用定員割れ ${lastRep.totalShortfall}名！）</span>` : '<span style="color:#166534; font-weight:700;">（定員充足）</span>'}
          </div>
        `
        : '';

      body = `
        ${reconLocked ? '<div class="notice-banner" style="background:#fef2f2; border-color:#ef4444; color:#991b1b; margin-bottom:8px;"><strong>🚨 財政再生団体指定中：</strong>基金が黒字回復するまで給与水準は95%以下・福利厚生に制限がかかります。</div>' : ''}

        <div class="recruit-market-box">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:6px;">
            <div>
              <strong style="font-size:0.95rem;">🌸 来春の新卒採用予定数・職種別募集計画（合計 ${market ? market.totalRequested : org.hrPolicy.annualRecruitCount}名）</strong>
              <span style="font-size:0.78rem; color:#475569; margin-left:6px;">毎年4月1日に試験倍率・他機関＆民間との競合に応じて入庁</span>
            </div>
            <div style="display:flex; gap:5px; align-items:center; flex-wrap:wrap;">
              <label style="font-size:0.8rem; display:flex; align-items:center; gap:3px; cursor:pointer; color:#1d4ed8; font-weight:700;" title="ON時は4月1日に欠員数に合わせて枠を自動調整します（手動編集すると自動OFF）">
                <input type="checkbox" data-action="toggle-automation" data-auto-key="autoAnnualRecruit" ${auto.autoAnnualRecruit ? 'checked' : ''} ${!canEdit ? 'disabled' : ''}>自動算定
              </label>
              <button type="button" class="btn btn-sm" data-action="apply-recommended-recruit" ${!canEdit ? 'disabled' : ''}>✨ 不足から推奨配分</button>
              <button type="button" class="btn btn-sm" data-action="open-job-config">🧪 専門職の細分化設定</button>
            </div>
          </div>

          ${market ? `
            <div style="display:grid; grid-template-columns:1.1fr 1.2fr 1.1fr; gap:6px; margin-bottom:7px; font-size:0.82rem;">
              <div style="background:#fff; border:1px solid #cbd5e1; border-radius:5px; padding:6px 8px;">
                <div style="color:#64748b; font-size:0.75rem;">🏛️ 機関人気度（志望魅力スコア）</div>
                <strong style="font-size:1.15rem; color:${market.popularity >= 65 ? '#059669' : market.popularity >= 48 ? '#1d4ed8' : '#dc2626'};">${market.popularity} / 100</strong>
                <div style="font-size:0.74rem; color:#475569; margin-top:2px;">
                  給与${market.factors.salaryMod >= 0 ? '+' : ''}${market.factors.salaryMod} / 福利+${market.factors.welfareMod} / 労務${market.factors.worklifeMod >= 0 ? '+' : ''}${market.factors.worklifeMod} / PR+${market.factors.prMod}
                </div>
              </div>
              <div style="background:#fff; border:1px solid #cbd5e1; border-radius:5px; padding:6px 8px;">
                <div style="color:#64748b; font-size:0.75rem;">📊 予想試験倍率 ＆ 入庁見込</div>
                <strong style="font-size:1.15rem; color:${market.totalShortfall > 0 ? '#dc2626' : '#1d4ed8'};">${market.avgRatio.toFixed(1)}倍</strong>
                <span style="font-size:0.8rem; margin-left:4px;">(応募${market.totalApplicants}名 → 見込${market.totalExpectedHires}/${market.totalRequested}名)</span>
                <div style="font-size:0.74rem; color:${market.totalShortfall > 0 ? '#b91c1c' : '#059669'}; font-weight:700; margin-top:2px;">
                  ${market.totalShortfall > 0 ? `⚠️ 採用定員割れ見込：${market.totalShortfall}名（他機関・民間流出）` : '🟢 全募集枠の確保見込み（高倍率枠は優秀人材を厳選）'}
                </div>
              </div>
              <div style="background:#fff; border:1px solid #cbd5e1; border-radius:5px; padding:6px 8px;">
                <div style="color:#64748b; font-size:0.75rem;">📣 採用広報・説明会レベル</div>
                <div style="display:flex; gap:3px; margin-top:4px;">
                  <button type="button" class="btn btn-sm ${plan.prLevel === 0 ? 'btn-primary' : ''}" data-action="set-recruit-pr" data-pr="0" ${!canEdit ? 'disabled' : ''}>通常</button>
                  <button type="button" class="btn btn-sm ${plan.prLevel === 1 ? 'btn-primary' : ''}" data-action="set-recruit-pr" data-pr="1" ${!canEdit ? 'disabled' : ''}>強化(+7)</button>
                  <button type="button" class="btn btn-sm ${plan.prLevel === 2 ? 'btn-primary' : ''}" data-action="set-recruit-pr" data-pr="2" ${!canEdit ? 'disabled' : ''}>全国PR(+13)</button>
                </div>
                <div style="font-size:0.72rem; color:#64748b; margin-top:2px;">広報費: ${esc(Data.formatMoney(market.prMonthlyCost))}/月</div>
              </div>
            </div>
          ` : ''}

          <table class="data-table" style="font-size:0.82rem; margin-bottom:7px;">
            <thead>
              <tr><th>募集職種</th><th>採用区分・初任級</th><th>募集人数</th><th>予想倍率・応募見込</th><th>市場・競合状況</th><th></th></tr>
            </thead>
            <tbody>${slotRowsHtml || '<tr><td colspan="6" style="text-align:center; color:#64748b;">募集枠がありません。下から追加してください。</td></tr>'}</tbody>
          </table>

          <div style="display:flex; gap:5px; flex-wrap:wrap; align-items:center; background:#fff; border:1px dashed #94a3b8; border-radius:5px; padding:5px 7px; font-size:0.82rem;">
            <strong style="color:#0f172a;">➕ 枠追加:</strong>
            <select class="form-select" id="new-rslot-job" style="width:12rem; padding:0.2rem 0.4rem; font-size:0.8rem;" ${!canEdit ? 'disabled' : ''}>
              ${enabledJobs.map((j) => `<option value="${esc(j.id)}">${esc(j.name)}</option>`).join('')}
            </select>
            <select class="form-select" id="new-rslot-exam" style="width:10.5rem; padding:0.2rem 0.4rem; font-size:0.8rem;" ${!canEdit ? 'disabled' : ''}>
              ${Data.EXAM_CATEGORIES.map((e) => `<option value="${esc(e.id)}">${esc(org.tier === 'ministry' ? e.labelMinistry : e.labelLocal)}</option>`).join('')}
            </select>
            <select class="form-select" id="new-rslot-grade" style="width:6.8rem; padding:0.2rem 0.4rem; font-size:0.8rem;" ${!canEdit ? 'disabled' : ''}>
              <option value="1">初任 1級</option>
              <option value="2" selected>初任 2級</option>
              <option value="3">初任 3級</option>
              <option value="4">初任 4級</option>
            </select>
            <input type="number" class="form-input" id="new-rslot-count" value="2" min="1" max="30" style="width:4.2rem; padding:0.2rem 0.4rem; font-size:0.8rem;" ${!canEdit ? 'disabled' : ''}>
            <button type="button" class="btn btn-sm btn-primary" data-action="add-recruit-slot" ${!canEdit ? 'disabled' : ''}>➕ 募集枠を追加</button>
          </div>
          ${lastRepHtml}
        </div>

        <div style="border:1px solid #cbd5e1; border-radius:6px; padding:8px 10px; background:#fff; margin-bottom:9px; display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap;">
          <div>
            <strong style="font-size:0.92rem;">💴 職員給与水準（基準100%）</strong>
            <div style="font-size:0.78rem; color:#64748b;">高いほど士気・採用人気度・試験倍率が上がり、他機関や民間への流出を防ぎます。</div>
          </div>
          <div style="display:flex; align-items:center; gap:6px;">
            <button class="btn btn-sm" data-action="adj-salary" data-delta="-5" ${!canEdit ? 'disabled' : ''}>-5%</button>
            <button class="btn btn-sm" data-action="adj-salary" data-delta="-1" ${!canEdit ? 'disabled' : ''}>-1%</button>
            <strong style="min-width:3.8rem; text-align:center; font-size:1.12rem; color:#1d4ed8;">${org.hrPolicy.salaryIndex}%</strong>
            <button class="btn btn-sm" data-action="adj-salary" data-delta="1" ${!canEdit || (reconLocked && org.hrPolicy.salaryIndex >= 95) ? 'disabled' : ''}>+1%</button>
            <button class="btn btn-sm" data-action="adj-salary" data-delta="5" ${!canEdit || (reconLocked && org.hrPolicy.salaryIndex >= 95) ? 'disabled' : ''}>+5%</button>
          </div>
        </div>

        <strong style="font-size:0.94rem; display:block; margin-bottom:5px;">🏥 福利厚生・職場環境・庁内DX制度（採用人気度・定着率に直結）</strong>
        ${Data.WELFARE_POLICIES.map((p) => {
          const unlocked = curYear >= p.minYear;
          const isOn = Boolean(org.hrPolicy.welfare[p.id]) && unlocked;
          return `
            <div style="border:1px solid ${isOn ? '#3b82f6' : '#cbd5e1'}; background:${isOn ? '#f8fbff' : unlocked ? '#fff' : '#f1f5f9'}; border-radius:5px; padding:5px 9px; display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:4px; font-size:0.86rem;">
              <div><strong>${esc(p.name)}</strong><div style="font-size:0.8rem; color:#475569;">${unlocked ? esc(p.desc) : `🔒 ${p.minYear}年以降解禁`}</div></div>
              <button class="btn btn-sm ${isOn ? 'btn-primary' : ''}" data-action="toggle-welfare" data-welfare-id="${esc(p.id)}" ${!canEdit || !unlocked ? 'disabled' : ''}>${isOn ? '✓ 導入中' : '導入'}</button>
            </div>
          `;
        }).join('')}
      `;
    } else {
      const enabledJobs = Models.getEnabledJobTypesForOrg ? Models.getEnabledJobTypesForOrg(org) : Data.JOB_TYPES;
      body = `
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-bottom:8px;">
          <div class="form-group">
            <label class="form-label">採用する専門職種（この機関で有効な職種）</label>
            <select class="form-select" id="rec-job-select">
              ${enabledJobs.map((j) => `<option value="${esc(j.id)}">${esc(j.name)}</option>`).join('')}
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">採用人数（1〜30名）</label>
            <input type="number" class="form-input" id="rec-count-input" value="4" min="1" max="30">
          </div>
        </div>
        <label class="form-label">初期配属先（未選択なら自動適材配属）</label>
        ${renderVisualUnitPicker(org, { pickedId: uiState.recruitDestUnitId || '__idle__', includeIdle: true, actionName: 'pick-recruit-dest', maxHeight: 240 })}
        <div style="margin-top:8px;">
          <button class="btn btn-primary" data-action="exec-emergency-recruit" ${!canEdit ? 'disabled' : ''}>🎓 経験者・専門職の中途採用を実施</button>
        </div>
      `;
    }

    return `
      <div class="sub-tabs" style="justify-content:space-between; align-items:center;">
        <div style="display:flex; gap:5px; flex-wrap:wrap;">
          <button class="btn btn-sm ${sub === 'board' ? 'btn-primary' : ''}" data-action="set-hr-sub" data-sub="board">🔀 異動ボード</button>
          <button class="btn btn-sm ${sub === 'ledger' ? 'btn-primary' : ''}" data-action="set-hr-sub" data-sub="ledger">📋 職員名簿 (${org.staff.length.toLocaleString()}名)</button>
          <button class="btn btn-sm ${sub === 'policy' ? 'btn-primary' : ''}" data-action="set-hr-sub" data-sub="policy">🌸 採用試験・給与・福利厚生</button>
          <button class="btn btn-sm ${sub === 'fiscal' ? 'btn-primary' : ''}" data-action="set-hr-sub" data-sub="fiscal">🕒 会計年度任用 (${(org.fiscalStaff || []).length}名)</button>
          <button class="btn btn-sm ${sub === 'recruit' ? 'btn-primary' : ''}" data-action="set-hr-sub" data-sub="recruit">🎓 臨時中途採用</button>
        </div>
        <button class="btn btn-sm" data-action="auto-reshuffle-all" ${!canEdit ? 'disabled' : ''}>🔄 全庁適材リバランス</button>
      </div>
      ${body}
    `;
  }

  // ====== [7] 職員名刺 ＆ 詳細人事記録ウィンドウ（Point 8, 9, 10！） ======
  function renderStaffCardWindowBody(state, org, win) {
    const st = org.staff.find((s) => s.id === win.payload.staffId);
    if (!st) return '<div style="padding:16px; color:#64748b;">該当する職員は退職または別機関所属です。</div>';

    const pos = Models.getPositionById(org, st.positionId) || { name: '職員', grade: 1 };
    const jt = Data.getJobTypeInfo ? Data.getJobTypeInfo(st.jobType, org) : Data.JOB_TYPE_MAP[st.jobType] || Data.JOB_TYPE_MAP.admin;
    const ex = Data.EXAM_MAP[st.examCategory || 'upper'];
    const exFull = org.tier === 'ministry' ? ex.labelMinistry : ex.labelLocal;
    const addrInfo = Data.OFFICE_ADDRESSES[org.tier] || Data.OFFICE_ADDRESSES.municipality;
    const canEdit = !org.aiControlled;
    const quals = st.qualifications.map((q) => (Data.QUAL_MAP[q] ? Data.QUAL_MAP[q].name : '')).join(' ／ ') || '保有資格なし';
    const specs = st.specialties.map((d) => (Data.DOMAIN_MAP[d] ? Data.DOMAIN_MAP[d].name : '')).join('・');
    const pickedDest = win.payload.pickedDestUnitId !== undefined ? win.payload.pickedDestUnitId : st.unitId || '__idle__';
    const floorNum = ((parseInt(String(st.id).replace(/\D/g, ''), 10) || 3) % 11) + 2;
    const unitPathSpace = st.unitId ? Models.getUnitPathNames(org, st.unitId).replace(/ › /g, '　') : '人事課付（待機）';
    const tips = Data.HELP_TOOLTIPS;

    const posBtns = org.positions
      .map(
        (p) =>
          `<button class="btn btn-sm ${p.id === st.positionId ? 'btn-primary' : ''}" data-action="appoint-staff-pos" data-win-id="${esc(win.id)}" data-staff-id="${esc(st.id)}" data-pos-id="${esc(p.id)}" ${!canEdit ? 'disabled' : ''}>${p.grade}級:${esc(p.name)}</button>`
      )
      .join(' ');

    function statRow(label, val, color, tipText) {
      return `
        <div style="margin-bottom:5px;" data-tip="${esc(tipText)}">
          <div style="display:flex; justify-content:space-between; font-size:0.88rem; margin-bottom:2px;">
            <span>${esc(label)} <small style="color:#94a3b8;">(マウスで解説)</small></span>
            <strong>${val} / 100</strong>
          </div>
          <div class="progress-track" style="height:7px;">
            <div class="progress-fill" style="width:${val}%; background:${color};"></div>
          </div>
        </div>
      `;
    }

    return `
      <!-- 職員の名刺（Meishi）デザイン -->
      <div class="meishi-card">
        <div class="meishi-org">
          <span>${org.icon} ${esc(org.name)}</span>
          <span style="font-size:0.8rem; font-family:'Yu Gothic UI',sans-serif; color:#64748b;">OFFICIAL BUSINESS CARD</span>
        </div>
        <div class="meishi-dept">${esc(unitPathSpace)}</div>
        <div class="meishi-title">${esc(pos.name)}（行政職 ${pos.grade}級）</div>
        <div class="meishi-name-row">
          <span class="meishi-name">${esc(st.name)}</span>
          <span class="meishi-kana">${esc(st.kana || '')} ／ ${esc(st.romaji || '')}</span>
        </div>
        <div class="meishi-footer">
          <div>${esc(addrInfo.zip)}　${esc(addrInfo.addr)} ${floorNum}階</div>
          <div>TEL: ${esc(addrInfo.telPrefix)}-XXXX（内線: ${esc(st.extension || '3102')}） ｜ 入庁: ${st.joinYear}年（${esc(Data.toWareki(st.joinYear))}・勤続${st.serviceYears}年・${st.age}歳）</div>
        </div>
      </div>

      <!-- 明確なプロフィール欄 -->
      <div style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:6px; padding:8px 10px; margin-bottom:10px; font-size:0.88rem;">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px;">
          <span data-tip="${esc(ex.desc)}"><strong>採用試験区分：</strong><span style="color:${ex.color}; font-weight:700;">${esc(exFull)}</span></span>
          <button class="btn btn-sm ${st.lockedUnit ? 'btn-primary' : ''}" data-action="toggle-staff-lock" data-staff-id="${esc(st.id)}" data-tip="ONにすると、自動人事異動の対象から外れ現在の部署に固定されます。">
            ${st.lockedUnit ? '📌 現部署に専任固定中' : '🔓 自動異動の対象（固定する）'}
          </button>
        </div>
        <div><strong>専門職種区分：</strong><span style="color:${jt.color}; font-weight:700;">${esc(jt.name)}</span></div>
        <div><strong>最終学歴：</strong>${esc(st.education)}</div>
        <div><strong>保有資格：</strong>${esc(quals)}</div>
        <div><strong>得意とする行政分野：</strong>${esc(specs)}</div>
      </div>

      <!-- わかりやすい日本語ラベルの能力・状態バー -->
      <div style="display:grid; grid-template-columns:1fr 1fr; gap:12px; margin-bottom:10px;">
        <div>
          <strong style="font-size:0.92rem; display:block; margin-bottom:5px;">📊 職員の基礎能力（0〜100）</strong>
          ${statRow('事務処理力（実務の速さ）', st.stats.clerical, '#2563eb', tips.stat_clerical)}
          ${statRow('政策企画力（立案・制度設計）', st.stats.policy, '#7c3aed', tips.stat_policy)}
          ${statRow('調整統率力（管理職・折衝適性）', st.stats.coordination, '#0d9488', tips.stat_coord)}
          ${statRow('専門知識（担当分野の深さ）', st.stats.expertise, '#ea580c', tips.stat_expert)}
        </div>
        <div>
          <strong style="font-size:0.92rem; display:block; margin-bottom:5px;">💓 現在のコンディション</strong>
          ${statRow('職場士気（モチベーション）', st.morale, '#059669', tips.stat_morale)}
          ${statRow('蓄積疲労度（70超で過労注意）', st.fatigue, st.fatigue > 70 ? '#dc2626' : '#f59e0b', tips.stat_fatigue)}
          ${statRow('現部署の業務習熟度', st.familiarity, '#0284c7', tips.stat_familiarity)}
        </div>
      </div>

      <div class="form-group">
        <label class="form-label">🎖️ 職名・役職の任命発令（5級以上の管理職に任命すると係から課・部へ昇格配置されます）</label>
        <div style="display:flex; gap:4px; flex-wrap:wrap;">${posBtns}</div>
      </div>

      <div class="form-group">
        <label class="form-label">🔀 異動先部署をクリック発令</label>
        ${renderVisualUnitPicker(org, { pickedId: pickedDest, includeIdle: true, actionName: `staffcard-pick-dest:${win.id}:${st.id}`, staffForFit: st, maxHeight: 150 })}
      </div>

      <strong style="font-size:0.88rem;">📜 入庁以来の異動・任用履歴</strong>
      <div style="font-size:0.84rem; color:#475569; margin-top:4px; max-height:90px; overflow-y:auto; background:#f8fafc; padding:6px; border-radius:4px;">
        ${(st.careerLog || []).slice().reverse().map((c) => `<div>・<strong>${esc(c.dateStr)}</strong> ${esc(c.text)}</div>`).join('')}
      </div>
    `;
  }

  // ====== [8] 職制エディタ・自動化設定・アーカイブ・用語ガイド・保存・新規開始 ======
  function renderPositionsWindowBody(state, org) {
    const canEdit = !org.aiControlled;
    const sub = uiState.posSubTab || 'positions';
    const enabledJobs = Models.ensureOrgJobConfig ? Models.ensureOrgJobConfig(org) : ['admin'];

    const subTabsHtml = `
      <div class="sub-tabs" style="justify-content:space-between; align-items:center; margin-bottom:8px;">
        <div style="display:flex; gap:5px; flex-wrap:wrap;">
          <button type="button" class="btn btn-sm ${sub === 'positions' ? 'btn-primary' : ''}" data-action="set-pos-sub" data-sub="positions">🎖️ 職位・職名（1〜10級）</button>
          <button type="button" class="btn btn-sm ${sub === 'jobs' ? 'btn-primary' : ''}" data-action="set-pos-sub" data-sub="jobs">🧪 専門職の細分化・有無（${enabledJobs.length}職種）</button>
        </div>
        <button type="button" class="btn btn-sm" data-action="open-hr-policy">🌸 採用試験・募集計画へ →</button>
      </div>
    `;

    if (sub === 'jobs') {
      const jobCounts = {};
      org.staff.forEach((s) => {
        jobCounts[s.jobType] = (jobCounts[s.jobType] || 0) + 1;
      });
      const adminCnt = jobCounts.admin || 0;
      const adminPct = org.staff.length > 0 ? Math.round((adminCnt / org.staff.length) * 100) : 0;

      const familyCardsHtml = (Data.JOB_TYPE_FAMILIES || [])
        .map((fam) => {
          const mode = Models.getFamilyModeForOrg ? Models.getFamilyModeForOrg(org, fam.id) : 'combined';
          const items = fam.granularIds.length === 1 && fam.granularIds[0] === fam.combinedId
            ? [fam.combinedId]
            : [fam.combinedId].concat(fam.granularIds);
          const itemChips = items
            .map((jId) => {
              const jInfo = Data.getJobTypeInfo(jId, org);
              if (!jInfo) return '';
              const isOn = enabledJobs.indexOf(jId) !== -1;
              const cnt = jobCounts[jId] || 0;
              return `
                <button type="button" class="btn btn-sm ${isOn ? 'btn-primary' : ''}"
                  style="font-size:0.78rem; padding:3px 7px; ${isOn ? `background:${jInfo.color}; border-color:${jInfo.color};` : ''}"
                  data-action="toggle-org-job" data-job-id="${esc(jId)}" ${!canEdit ? 'disabled' : ''}
                  title="${esc(jInfo.desc || '')}（市場競争度 ${jInfo.marketScarcity}x）">
                  ${isOn ? '✓ ' : '＋ '}${esc(jInfo.name)} (${cnt}名)
                </button>
              `;
            })
            .join('');

          return `
            <div style="border:1px solid #cbd5e1; border-radius:6px; padding:8px 10px; background:#fff; margin-bottom:7px;">
              <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; flex-wrap:wrap; margin-bottom:5px;">
                <div>
                  <strong style="font-size:0.9rem;">${esc(fam.label)}</strong>
                  <span style="font-size:0.76rem; color:#64748b; margin-left:5px;">${esc(fam.note)}</span>
                </div>
                <div style="display:flex; gap:3px;">
                  ${fam.granularIds.length > 1 ? `<button type="button" class="btn btn-sm ${mode === 'granular' ? 'btn-primary' : ''}" data-action="set-job-family-mode" data-family-id="${esc(fam.id)}" data-mode="granular" ${!canEdit ? 'disabled' : ''}>細分化</button>` : ''}
                  <button type="button" class="btn btn-sm ${mode === 'combined' || (fam.granularIds.length === 1 && mode === 'granular') ? 'btn-primary' : ''}" data-action="set-job-family-mode" data-family-id="${esc(fam.id)}" data-mode="combined" ${!canEdit ? 'disabled' : ''}>${fam.granularIds.length === 1 ? '設置する' : '統合職'}</button>
                  <button type="button" class="btn btn-sm ${mode === 'none' ? 'btn-primary' : ''}" data-action="set-job-family-mode" data-family-id="${esc(fam.id)}" data-mode="none" ${!canEdit ? 'disabled' : ''}>設置なし</button>
                </div>
              </div>
              <div style="display:flex; gap:4px; flex-wrap:wrap;">${itemChips}</div>
            </div>
          `;
        })
        .join('');

      const customJobsHtml =
        (org.customJobTypes || []).length > 0
          ? `
            <div style="margin-top:6px; display:flex; gap:5px; flex-wrap:wrap;">
              ${org.customJobTypes
                .map((cj) => {
                  const isOn = enabledJobs.indexOf(cj.id) !== -1;
                  return `
                    <span class="mini-pill" style="background:#f0f9ff; border:1px solid #7dd3fc; color:#0369a1; display:inline-flex; align-items:center; gap:4px;">
                      <strong>${esc(cj.name)}</strong> (${jobCounts[cj.id] || 0}名)
                      <button type="button" class="btn btn-sm" style="padding:0 4px; font-size:0.72rem;" data-action="toggle-org-job" data-job-id="${esc(cj.id)}" ${!canEdit ? 'disabled' : ''}>${isOn ? 'ON' : 'OFF'}</button>
                      <button type="button" class="btn btn-sm btn-danger" style="padding:0 4px; font-size:0.72rem;" data-action="delete-custom-job" data-job-id="${esc(cj.id)}" ${!canEdit ? 'disabled' : ''}>✕</button>
                    </span>
                  `;
                })
                .join('')}
            </div>
          `
          : '';

      return `
        ${subTabsHtml}
        <div class="notice-banner" style="background:#eff6ff; border-color:#93c5fd; color:#1e3a8a; margin-bottom:8px; font-size:0.82rem;">
          <strong>🏛️ ${esc(org.name)} の専門職体系（機関別カスタマイズ）：</strong>
          現在 <strong>一般行政職 ${adminCnt}名（${adminPct}%）</strong> ／ 専門職 ${org.staff.length - adminCnt}名（${100 - adminPct}%）。
          省庁・県・市・公社ごとに専門職を<strong>細分化・統合・廃止（一般行政職で代替）</strong>できます。有効にした職種が採用試験の募集枠に現れます。
        </div>
        ${familyCardsHtml}
        <div style="background:#f8fafc; border:1px solid #cbd5e1; border-radius:6px; padding:8px 10px; margin-top:8px;">
          <strong style="font-size:0.88rem; display:block; margin-bottom:5px;">✨ この機関独自の専門職区分を新設（例：消防職・学芸員・航空管制官・労働基準監督官）</strong>
          <div style="display:grid; grid-template-columns:1.8fr 1.2fr 1.2fr auto; gap:5px; align-items:end;">
            <div><label class="form-label">独自専門職名</label><input type="text" class="form-input" id="new-cjob-name" placeholder="例: 消防・救急職、学芸員"></div>
            <div>
              <label class="form-label">ベース系統</label>
              <select class="form-select" id="new-cjob-group">
                ${Data.JOB_TYPES.filter((j) => j.id !== 'admin').map((j) => `<option value="${esc(j.id)}">${esc(j.name)}</option>`).join('')}
              </select>
            </div>
            <div>
              <label class="form-label">主担当分野</label>
              <select class="form-select" id="new-cjob-domain">
                ${Data.DOMAINS.map((d) => `<option value="${esc(d.id)}">${esc(d.name)}</option>`).join('')}
              </select>
            </div>
            <button type="button" class="btn btn-primary" data-action="add-custom-job" ${!canEdit ? 'disabled' : ''}>＋ 新設</button>
          </div>
          ${customJobsHtml}
        </div>
      `;
    }

    const holderCounts = {};
    org.staff.forEach((s) => {
      holderCounts[s.positionId] = (holderCounts[s.positionId] || 0) + 1;
    });

    const rows = org.positions
      .map(
        (p) => `
          <tr>
            <td><strong>${p.grade}級</strong> <small style="color:#64748b;">${p.grade >= 5 ? '(部課管理)' : '(係・現場)'}</small></td>
            <td><input type="text" class="form-input" style="padding:3px 6px; font-weight:700;" id="pos-name-${esc(p.id)}" value="${esc(p.name)}" ${!canEdit ? 'disabled' : ''}></td>
            <td>
              <select class="form-select" style="padding:3px 5px; font-size:0.84rem;" id="pos-role-${esc(p.id)}" ${!canEdit ? 'disabled' : ''}>
                <option value="line_manager" ${p.roleType === 'line_manager' ? 'selected' : ''}>ライン管理職</option>
                <option value="specialist" ${p.roleType === 'specialist' ? 'selected' : ''}>専門・スタッフ職(+14%)</option>
                <option value="general" ${p.roleType === 'general' ? 'selected' : ''}>一般実務職</option>
              </select>
            </td>
            <td><input type="number" step="0.05" min="0.6" max="3.0" class="form-input" style="width:70px; padding:3px 5px;" id="pos-mult-${esc(p.id)}" value="${p.salaryMult}" ${!canEdit ? 'disabled' : ''}></td>
            <td><strong>${holderCounts[p.id] || 0}名</strong></td>
            <td>
              <button class="btn btn-sm btn-primary" data-action="save-pos-row" data-pos-id="${esc(p.id)}" ${!canEdit ? 'disabled' : ''}>保存</button>
              ${p.isCustom ? `<button class="btn btn-sm btn-danger" data-action="delete-pos-row" data-pos-id="${esc(p.id)}" ${!canEdit ? 'disabled' : ''}>削除</button>` : ''}
            </td>
          </tr>
        `
      )
      .join('');

    return `
      ${subTabsHtml}
      <div style="background:#eff6ff; border:1px solid #bfdbfe; border-radius:6px; padding:8px 10px; margin-bottom:10px;">
        <strong style="font-size:0.92rem; color:#1e40af; display:block; margin-bottom:5px;">✨ 独自職名の新規創設（5級以上＝局・部・課ポスト ／ 4級以下＝係・班ポスト）</strong>
        <div style="display:grid; grid-template-columns:2fr 1fr 1.3fr 1fr auto; gap:5px; align-items:end;">
          <div><label class="form-label">職名</label><input type="text" class="form-input" id="new-pos-name" placeholder="例: DX推進監、総括主査"></div>
          <div><label class="form-label">級(1〜10)</label><input type="number" class="form-input" id="new-pos-grade" value="7" min="1" max="10"></div>
          <div>
            <label class="form-label">職責特性</label>
            <select class="form-select" id="new-pos-role">
              <option value="specialist" selected>専門・スタッフ職</option>
              <option value="line_manager">ライン管理職</option>
              <option value="general">一般実務職</option>
            </select>
          </div>
          <div><label class="form-label">給与倍率</label><input type="number" step="0.05" class="form-input" id="new-pos-mult" value="1.45"></div>
          <button class="btn btn-primary" data-action="create-custom-pos" ${!canEdit ? 'disabled' : ''}>＋ 創設</button>
        </div>
      </div>
      <table class="data-table">
        <thead><tr><th>級・配置階層</th><th>職名</th><th>職責特性</th><th>給与倍率</th><th>在職</th><th>操作</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    `;
  }

  function renderPolicyWindowBody(state, org) {
    Models.ensureOrgReorgState(org);
    const canEdit = !org.aiControlled;
    const auto = org.automation || {};
    const schedule = org.reorgSchedule || 'april_only';

    const autoItems = [
      { key: 'autoStaffAssign', title: '① 職員配置・欠員補充の自動化（管理職は部・課へ、係員は係へ自動配置）', desc: 'ONにすると、組織改編や採用時に階層ルールを守って自動で適材配置します。手動固定したい職員は名刺の「📌専任固定」でロックできます。' },
      { key: 'autoAnnualRecruit', title: '② 毎年4月1日の新卒採用数 自動算定', desc: '定年退職者数と定員の空きから毎春の新卒採用数を自動調整します。' },
      { key: 'autoPromote', title: '③ 年次昇任の自動発令（採用区分の上級・中級・初級スピード反映）', desc: '勤続年数に応じて自動昇任し、5級（課長補佐）以上に昇格した職員は自動的に係から上位の課・部ポストへ異動します。' },
      { key: 'autoQuotaTune', title: '④ 繁忙係の定員枠 自動微調整（3〜7名の範囲で調整）', desc: '極端に忙しい単一業務係の定員を総務課が四半期ごとに微調整します。' },
      { key: 'autoFiscalHire', title: '⑤ 繁忙期の会計年度任用職員（定員外）自動任用', desc: '時事イベントや人員不足（充足率88%未満など）が発生した分野へ定員外の会計年度任用職員を自動配置します。' },
      { key: 'autoFiscalRenew', title: '⑥ 会計年度任用職員の年度継続再任用（人件費抑制運用）', desc: 'ONにすると毎年4月1日に任期満了せず自動再任用します。1号パート/2号フルを継続活用して正職員より人件費を低く抑えられます。' },
      { key: 'macroGeneralAutoAssign', title: '⑦ ハイブリッド人事：幹部(5級以上)は手動任命 ＋ 一般職員(1〜4級)は毎月マクロ自動配置', desc: 'ONにすると課長・部長などの管理職は一切自動異動させず、一般職員（1〜4級）のみ各部署・地方機関の配属優先度・希望職種・ロックを厳守して毎月自動で最適配置します。' }
    ];

    return `
      <div class="notice-banner" style="background:#eff6ff; border-color:#93c5fd; color:#1e3a8a; margin-bottom:10px; display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
        <span>💴 <strong>職員給与水準・来春の新卒採用人数・福利厚生制度</strong>は「👥 人事」ウィンドウでまとめて管理できます。</span>
        <button type="button" class="btn btn-sm btn-primary" data-action="open-hr-policy">👥 人事（採用・給与・福利厚生）を開く →</button>
      </div>

      <div style="border:1px solid #cbd5e1; border-radius:6px; padding:8px 10px; margin-bottom:10px; background:#f8fafc;">
        <strong style="font-size:0.93rem; display:block; margin-bottom:5px;">📅 定期機構改革の発令タイミング</strong>
        <div style="display:flex; gap:6px; flex-wrap:wrap;">
          <button type="button" class="btn btn-sm ${schedule === 'april_only' ? 'btn-primary' : ''}" data-action="set-reorg-schedule" data-schedule="april_only" ${!canEdit ? 'disabled' : ''}>毎年4月1日のみ（年1回・標準）</button>
          <button type="button" class="btn btn-sm ${schedule === 'april_october' ? 'btn-primary' : ''}" data-action="set-reorg-schedule" data-schedule="april_october" ${!canEdit ? 'disabled' : ''}>4月1日 ＆ 10月1日（年2回）</button>
        </div>
      </div>

      <strong style="font-size:0.95rem; display:block; margin-bottom:5px;">🤖 マクロ／ミクロ運営・項目別オートメーション</strong>
      ${autoItems
        .map(
          (it) => `
            <label style="display:flex; align-items:flex-start; gap:8px; padding:6px 8px; border:1px solid #cbd5e1; border-radius:5px; background:${auto[it.key] ? '#eff6ff' : '#fff'}; margin-bottom:5px; cursor:pointer;">
              <input type="checkbox" data-action="toggle-automation" data-auto-key="${esc(it.key)}" ${auto[it.key] ? 'checked' : ''} ${!canEdit ? 'disabled' : ''} style="margin-top:3px;">
              <div><strong style="font-size:0.92rem;">${esc(it.title)}</strong><div style="font-size:0.84rem; color:#475569;">${esc(it.desc)}</div></div>
            </label>
          `
        )
        .join('')}
    `;
  }

  function renderArchiveWindowBody(state, org) {
    const sub = uiState.archiveSubTab;
    let content = '';
    if (sub === 'timeline') {
      const items = org.history.filter((h) => uiState.timelineFilter === 'all' || h.category === uiState.timelineFilter);
      content = `
        <div style="display:flex; justify-content:space-between; gap:5px; flex-wrap:wrap; margin-bottom:8px;">
          <div style="display:flex; gap:4px; flex-wrap:wrap;">
            <button class="btn btn-sm ${uiState.timelineFilter === 'all' ? 'btn-primary' : ''}" data-action="set-tl-filter" data-filter="all">すべて(${org.history.length})</button>
            <button class="btn btn-sm ${uiState.timelineFilter === 'reorg' ? 'btn-primary' : ''}" data-action="set-tl-filter" data-filter="reorg">組織改編・一括改革</button>
            <button class="btn btn-sm ${uiState.timelineFilter === 'hr' ? 'btn-primary' : ''}" data-action="set-tl-filter" data-filter="hr">職制・人事</button>
            <button class="btn btn-sm ${uiState.timelineFilter === 'event' ? 'btn-primary' : ''}" data-action="set-tl-filter" data-filter="event">時代・時事</button>
          </div>
          <button class="btn btn-sm" data-action="manual-snapshot">📸 現組織図を記念保存</button>
        </div>
        <div style="display:flex; flex-direction:column; gap:5px;">
          ${items
            .slice(0, 120)
            .map(
              (h) => `
                <div style="border:1px solid #e2e8f0; border-left:4px solid ${h.category === 'reorg' ? '#2563eb' : h.category === 'hr' ? '#8b5cf6' : '#d97706'}; border-radius:5px; padding:6px 9px; font-size:0.88rem;">
                  <div style="display:flex; justify-content:space-between;"><strong>${esc(h.title)}</strong><span style="color:#64748b;">${esc(h.dateStr)}</span></div>
                  ${h.detail ? `<div style="color:#475569; margin-top:2px;">${esc(h.detail)}</div>` : ''}
                  ${h.memo ? `<div style="color:#1d4ed8; margin-top:2px;">📝 ${esc(h.memo)}</div>` : ''}
                </div>
              `
            )
            .join('')}
        </div>
      `;
    } else if (sub === 'compare') {
      const snaps = org.snapshots || [];
      const oldest = snaps[snaps.length - 1];
      if (!uiState.compareLeftSnapId || !snaps.find((s) => s.id === uiState.compareLeftSnapId)) {
        uiState.compareLeftSnapId = oldest ? oldest.id : null;
      }
      function renderStaticTree(node) {
        if (!node) return '';
        const ch = node.children && node.children.length > 0 ? `<div class="tree-children">${node.children.map((c) => renderStaticTree(c)).join('')}</div>` : '';
        return `<div><div style="border:1px solid #cbd5e1; border-radius:4px; padding:3px 6px; background:#fff; display:flex; justify-content:space-between; font-size:0.84rem;"><span><span class="lvl-tag">${esc(node.unitType)}</span> <strong>${esc(node.name)}</strong></span><span>${node.headcount}/${node.quota}名</span></div>${ch}</div>`;
      }
      const liveSnap = {
        id: '__current__',
        label: `現在（${Models.formatYearMonth(state.date)} 最新）`,
        stats: { staffCount: org.staff.length, dissatisfaction: Math.round(org.dissatisfaction * 10) / 10 },
        tree: (function buildL(uId) {
          const u = Models.getUnitById(org, uId);
          if (!u) return null;
          const agg = Models.getUnitAggregate(org, uId);
          return { name: u.name, unitType: u.unitType, headcount: agg.headcount, quota: agg.quota, children: Models.getChildrenUnits(org, uId).map((c) => buildL(c.id)) };
        })(org.rootUnitId)
      };
      const leftSnap = snaps.find((s) => s.id === uiState.compareLeftSnapId) || oldest || liveSnap;
      const rightSnap = uiState.compareRightSnapId === '__current__' ? liveSnap : snaps.find((s) => s.id === uiState.compareRightSnapId) || liveSnap;

      content = `
        <div class="transfer-board-grid">
          <div style="background:#f8fafc; padding:7px; border-radius:5px; border:1px solid #cbd5e1;">
            <select class="form-select" id="compare-left-select" style="margin-bottom:5px;">
              ${snaps.map((s) => `<option value="${esc(s.id)}" ${leftSnap.id === s.id ? 'selected' : ''}>${esc(s.label)}</option>`).join('')}
            </select>
            <div style="font-size:0.84rem; margin-bottom:5px;">職員: <strong>${leftSnap.stats.staffCount.toLocaleString()}名</strong> ／ 不満度: <strong>${leftSnap.stats.dissatisfaction}%</strong></div>
            ${renderStaticTree(leftSnap.tree)}
          </div>
          <div style="background:#f8fafc; padding:7px; border-radius:5px; border:1px solid #cbd5e1;">
            <select class="form-select" id="compare-right-select" style="margin-bottom:5px;">
              <option value="__current__" ${uiState.compareRightSnapId === '__current__' ? 'selected' : ''}>現在（最新編成）</option>
              ${snaps.map((s) => `<option value="${esc(s.id)}" ${uiState.compareRightSnapId === s.id ? 'selected' : ''}>${esc(s.label)}</option>`).join('')}
            </select>
            <div style="font-size:0.84rem; margin-bottom:5px;">職員: <strong>${rightSnap.stats.staffCount.toLocaleString()}名</strong> ／ 不満度: <strong>${rightSnap.stats.dissatisfaction}%</strong></div>
            ${renderStaticTree(rightSnap.tree)}
          </div>
        </div>
      `;
    } else {
      const ab = org.abolishedUnits || [];
      content =
        ab.length === 0
          ? '<div style="padding:20px; color:#64748b; text-align:center;">廃止・統合された旧部署はまだありません。</div>'
          : ab.map((u) => `<div style="border:1px solid #cbd5e1; border-radius:5px; padding:7px 9px; margin-bottom:5px; font-size:0.88rem;"><strong>旧「${esc(u.name)}」（${esc(u.unitType)}）</strong> <span style="color:#64748b; float:right;">${esc(u.foundedDate)} 〜 ${esc(u.abolishedDate)}</span><div style="color:#475569; margin-top:2px;">事由：${esc(u.abolishedReason || u.successorName)}</div></div>`).join('');
    }

    return `
      <div class="sub-tabs">
        <button class="btn btn-sm ${sub === 'timeline' ? 'btn-primary' : ''}" data-action="set-archive-sub" data-sub="timeline">📖 改編・行政史年表</button>
        <button class="btn btn-sm ${sub === 'compare' ? 'btn-primary' : ''}" data-action="set-archive-sub" data-sub="compare">🕰️ 過去組織図との比較 (${org.snapshots.length})</button>
        <button class="btn btn-sm ${sub === 'abolished' ? 'btn-primary' : ''}" data-action="set-archive-sub" data-sub="abolished">🏛️ 廃止・統合部署記録 (${(org.abolishedUnits || []).length})</button>
      </div>
      ${content}
    `;
  }

  // [9] 用語・パラメータ早見ガイドモーダル (v2.0.0)
  function renderHelpWindowBody() {
    return `
      <div style="font-size:0.9rem; line-height:1.65; color:#1e293b;">
        <h4 style="margin:0 0 0.4rem 0; color:#1d4ed8;">🗾 v2.0.0 シームレス行政地図 ＆ 現代SLGレイアウト</h4>
        <ul style="margin:0 0 0.85rem 0; padding-left:1.3rem;">
          <li><strong>1枚の連続空間シームレス地図</strong>：マウスホイールで <strong>全国（16〜20都道府県）→ 広域（全県の約120〜160市町村）→ 詳細（自市の管内地区）</strong> を途切れなく拡大縮小（LOD自動切替）できます。ドラッグで自由移動、ダブルクリックで対象地域へ拡大します。</li>
          <li><strong>他県・他市町村との比較</strong>：自県以外の都道府県や市町村をクリックすると、右側の地域ドシエに<strong>自県／自市との人口比・高齢化率差・災害リスク差・推定歳出規模</strong>が表示されます。</li>
          <li><strong>左ナビゲーション（6カテゴリ統合ドロワー）</strong>：左のアイコンレール（<code>M</code>地図 / <code>O</code>組織 / <code>D</code>需要 / <code>B</code>財政 / <code>H</code>人事 / <code>A</code>記録）からスライドインで全機能にアクセスでき、<code>Esc</code>でいつでも地図画面へ戻れます。</li>
          <li><strong>基本ショートカット</strong>：<code>Space</code>（停止/再開）、<code>0〜4</code>（速度）、<code>S</code>（予算統計）、<code>/</code>（組織検索）、<code>Esc</code>（モーダル・ドロワーを閉じる）。</li>
        </ul>

        <h4 style="margin:0 0 0.4rem 0; color:#1d4ed8;">🏢 地方機関の必要性 ＆ 現場カバレッジ</h4>
        <ul style="margin:0 0 0.85rem 0; padding-left:1.3rem;">
          <li>本庁から遠い地域ほど土木・防災・医療・福祉などの現場効率が低下し、未カバー地域（斜線表示）が残ると地域放置不満・選挙反発が発生します。</li>
          <li>地図上で地域を選び「🏢 この地域に地方機関を設置予約」→ 職員を配属することで、域内および隣接地域のカバレッジを大幅に改善できます（職員0名の空拠点は効果なし）。</li>
        </ul>

        <h4 style="margin:0 0 0.4rem 0; color:#1d4ed8;">⚡ 行革ポイント・4月定期機構改革 ＆ 議会・予算制約</h4>
        <ul style="margin:0 0 0.85rem 0; padding-left:1.3rem;">
          <li><strong>定例改編</strong>：作成した改編案は「組織 → 改編案」に蓄積され、毎年4月1日に一斉発令されます（定例コスト約半減・緊急時は+100%で臨時即時発令も可）。</li>
          <li><strong>議会と定期選挙</strong>：予算変更には過半数承認が必要（3月末未承認で暫定予算 −12%）。4年ごと（公社は2年ごと）の選挙で5政党の議席が変動します。</li>
          <li><strong>会計年度任用職員（定員外）</strong>：繁忙期や有事に行革Pt不要で即日任用可能（年度末満了・自動任用ONも対応）。</li>
        </ul>

        <h4 style="margin:0 0 0.4rem 0; color:#1d4ed8;">🗺️ 所掌・権限マップ ＆ 管理職・公会計ルール</h4>
        <ul style="margin:0; padding-left:1.3rem;">
          <li><strong>133細目の業務移管</strong>：国・県・市・公社間で業務を移管・引き上げ可能。財源を付けると合意しやすく、業務を抱え込むと経費は増えるが権限👑と歳入補正が高まります。</li>
          <li><strong>1係の適正人数は4〜6名（最大7名）</strong>：5級以上の管理職は「課・室・部・局」に直属配置され傘下の係を統率ブーストします。人件費率は15〜22%前後が健全です。</li>
        </ul>
      </div>
    `;
  }

  function renderSaveLoadWindowBody(app) {
    const isExeHost = Boolean(app.hasLocalDiskApi);
    const diskRows = (uiState.diskSaves || [])
      .map(
        (f) => `
          <div style="display:flex; justify-content:space-between; align-items:center; padding:6px 9px; border-bottom:1px solid #e2e8f0; font-size:0.88rem;">
            <div><strong>📄 ${esc(f.name)}</strong> <span style="color:#64748b; font-size:0.8rem;">${esc(f.updated || '')}</span></div>
            <button type="button" class="btn btn-sm btn-primary" data-action="load-disk-slot" data-slot="${esc(f.name)}">読込</button>
          </div>
        `
      )
      .join('');

    return `
      <div style="background:${isExeHost ? '#ecfdf5' : '#eff6ff'}; border:1px solid ${isExeHost ? '#6ee7b7' : '#bfdbfe'}; border-radius:6px; padding:9px 11px; margin-bottom:10px; font-size:0.85rem; line-height:1.5;">
        ${
          isExeHost
            ? '💻 <strong>PC専用アプリ（庁舎の系譜.exe）ローカル保存モード：</strong> 実行フォルダ直下の <code>saves/</code> に大容量JSON（最大20MB）を直接保存します。GitHub同期やフォルダコピーで別PCでもそのまま再開できます。'
            : '💾 <strong>ローカル・バックアップ保存モード：</strong> <code>庁舎の系譜.exe</code> から起動すると <code>saves/</code> フォルダへの直接スロット保存が有効になります。現在はクイック保存とJSON書き出し・読込を利用できます。'
        }
      </div>
      ${
        isExeHost
          ? `
            <div class="form-group">
              <label class="form-label">💾 ローカル <code>saves/</code> フォルダへ直接保存</label>
              <div style="display:flex; gap:6px;">
                <input type="text" class="form-input" id="disk-save-name" value="slot1">
                <button type="button" class="btn btn-primary" data-action="save-disk-slot">ローカル保存</button>
              </div>
            </div>
            <div style="border:1px solid #cbd5e1; border-radius:5px; max-height:175px; overflow-y:auto; margin-bottom:10px; background:#fff;">
              ${diskRows || '<div style="padding:12px; color:#64748b; text-align:center;">saves/ 内に保存ファイルはありません</div>'}
            </div>
          `
          : ''
      }
      <div style="display:flex; gap:6px; flex-wrap:wrap;">
        <button type="button" class="btn btn-primary" data-action="save-browser">⚡ オートセーブ更新</button>
        <button type="button" class="btn" data-action="export-save">📥 JSONバックアップ出力</button>
        <button type="button" class="btn" data-action="import-save">📤 JSONバックアップ読込</button>
      </div>
    `;
  }

  // [11] 新規ゲーム開始設定（Point 4：命名法則テンプレート選択を追加！）
  function renderNewGameWindowBody(app) {
    const curTier = (app.state && app.state.playerTier) || 'municipality';
    const curMode = (app.state && app.state.gameMode) || 'single_ai';
    const curStyle = (app.state && app.state.namingStyle) || 'functional';
    const curDiff = (app.state && app.state.difficulty && Juris && Juris.DIFFICULTY_MAP[app.state.difficulty]) ? app.state.difficulty : 'normal';
    const curYear = 2025;

    return `
      <div id="newgame-form-box" data-sel-tier="${esc(curTier)}" data-sel-mode="${esc(curMode)}" data-sel-style="${esc(curStyle)}" data-sel-year="${curYear}" data-sel-difficulty="${esc(curDiff)}">
        <div class="form-group">
          <label class="form-label">1. 難易度（開始時の需給バランス）</label>
          <div class="diff-grid" id="ng-diff-grid">
            ${(Juris ? Juris.DIFFICULTIES : []).map(
              (df) => `
                <div class="choice-card ${df.id === curDiff ? 'selected' : ''}" data-action="pick-ng-difficulty" data-difficulty="${esc(df.id)}" data-tip="${esc(df.tip)}">
                  <strong>${df.icon} ${esc(df.label)}</strong>
                  <div style="font-size:0.78rem; color:#475569; margin-top:2px;">${df.id === 'easy' ? '充足 100〜112%' : df.id === 'normal' ? '平均85〜95%・不足2〜4分野' : '充足 70〜86%・人手不足'}</div>
                </div>
              `
            ).join('')}
          </div>
        </div>

        <div class="form-group">
          <label class="form-label">2. 担当機関</label>
          <div class="choice-grid" id="ng-org-grid">
            ${Data.ORG_TEMPLATES.map(
              (tpl) => `
                <div class="choice-card ${tpl.tier === curTier ? 'selected' : ''}" data-action="pick-ng-org" data-tier="${esc(tpl.tier)}" data-tip="${esc(tpl.desc)}">
                  <strong>${tpl.icon} ${esc(tpl.tierLabel)}：${esc(tpl.name)}</strong>
                  <div style="font-size:0.78rem; color:#1d4ed8; font-weight:700;">${esc(tpl.subtitle)}</div>
                </div>
              `
            ).join('')}
          </div>
        </div>

        <div style="display:grid; grid-template-columns:1fr 1.2fr; gap:10px;">
          <div class="form-group">
            <label class="form-label">3. 管理モード</label>
            <div class="choice-grid">
              <div class="choice-card ${curMode === 'single_ai' ? 'selected' : ''}" data-action="pick-ng-mode" data-mode="single_ai" data-tip="選んだ1機関に集中し、他機関はAIが運営します。">
                <strong>👤 単一組織＋AI</strong>
              </div>
              <div class="choice-card ${curMode === 'full_control' ? 'selected' : ''}" data-action="pick-ng-mode" data-mode="full_control" data-tip="国・県・市・公社の4機関すべてを直接指揮します。">
                <strong>🌐 4機関統括</strong>
              </div>
            </div>
          </div>

          <div class="form-group">
            <label class="form-label">4. 命名スタイル</label>
            <div style="display:flex; gap:6px;" id="ng-style-grid">
              ${Data.NAMING_STYLES.map(
                (ns) => `
                  <div class="choice-card ${ns.id === curStyle ? 'selected' : ''}" style="flex:1; padding:6px 8px;" data-action="pick-ng-style" data-style="${esc(ns.id)}" data-tip="${esc(ns.desc)}">
                    <strong style="font-size:0.82rem;">${esc(ns.title)}</strong>
                  </div>
                `
              ).join('')}
            </div>
          </div>
        </div>

        <div style="display:grid; grid-template-columns:1fr 1.6fr; gap:10px; align-items:start;">
          <div class="form-group">
            <label class="form-label">組織名（空欄ならランダム／標準名）</label>
            <div style="display:flex; gap:5px;">
              <input type="text" class="form-input" id="ng-custom-name" placeholder="空欄で自動命名">
              <button type="button" class="btn btn-sm" data-action="roll-random-org-name" title="ランダムな機関名を候補入力">🎲</button>
            </div>
            <label style="display:flex; align-items:center; gap:5px; font-size:0.8rem; color:#334155; margin-top:5px; cursor:pointer;">
              <input type="checkbox" id="ng-randomize-chk" checked>🎲 開始時に省庁名・係名・組織構造をランダム化
            </label>
          </div>
          <div class="form-group">
            <label class="form-label">5. 開始時代</label>
            <div style="display:flex; gap:6px;" id="ng-year-grid">
              ${Data.START_SCENARIOS.map(
                (sc) => `
                  <div class="choice-card ${sc.year === curYear ? 'selected' : ''}" style="flex:1; padding:6px 8px;" data-action="pick-ng-year" data-year="${sc.year}">
                    <strong style="font-size:0.84rem;">${sc.year}年</strong>
                    <div style="font-size:0.76rem; color:#475569;">${esc(sc.badge)}</div>
                  </div>
                `
              ).join('')}
            </div>
          </div>
        </div>

        <div style="text-align:right; margin-top:6px;">
          <button type="button" class="btn btn-primary" data-action="start-newgame-confirm" style="padding:0.55rem 1.4rem; font-size:1rem;">🚀 この設定で行政運営を開始する</button>
        </div>
      </div>
    `;
  }

  function renderSingleWindow(app, win, isBackgroundTick) {
    if (!app.state || !win || win.minimized) return;
    if (win.type === 'map') {
      if (GovSim.SeamlessMap) GovSim.SeamlessMap.syncState(app, isBackgroundTick);
      return;
    }
    const bodyEl = document.getElementById(`body-${win.id}`);
    if (!bodyEl) return;

    if (isBackgroundTick) {
      const active = document.activeElement;
      if (active && bodyEl.contains(active)) {
        const tag = active.tagName;
        if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      }
      const d = app.state.date.day;
      if (
        win.type === 'reorg' ||
        win.type === 'org_editor' ||
        win.type === 'bulk' ||
        win.type === 'newgame' ||
        win.type === 'saveload' ||
        win.type === 'help' ||
        win.type === 'positions' ||
        win.type === 'staff_card' ||
        (win.type === 'org' && d !== 1 && d % 5 !== 0) ||
        (win.type === 'stats' && d !== 1 && d % 5 !== 0) ||
        (win.type === 'hr' && d !== 1) ||
        (win.type === 'policy' && d !== 1) ||
        (win.type === 'archive' && d !== 1) ||
        (win.type === 'juris' && d !== 1) ||
        (win.type === 'parliament' && d !== 1)
      ) {
        return;
      }
    }

    // ドロワー・モーダル本体および内部スクロール領域の位置を完全保持
    const prevBodyTop = bodyEl.scrollTop;
    const prevBodyLeft = bodyEl.scrollLeft;
    const scrollSelectors = [
      '.org-tree-scroll',
      '.org-dossier-scroll',
      '.org-editor-tree-wrap',
      '.org-compare-scroll-left',
      '.org-compare-scroll-right',
      '.juris-matrix-wrap',
      '.vtp-list',
      '.reorg-plan-list',
      '.parl-scroll',
      '.sub-chip-row',
      '.org-duty-box',
      '.map-inspector-scroll',
      '.map-zone-list'
    ];
    const savedScrolls = {};
    scrollSelectors.forEach((sel) => {
      const el = bodyEl.querySelector(sel);
      if (el) savedScrolls[sel] = { top: el.scrollTop, left: el.scrollLeft };
    });

    const org = getActiveOrg(app.state);
    let html = '';
    if (win.type === 'org') html = renderOrgWindowBody(app.state, org);
    else if (win.type === 'org_editor') html = GovSim.UIPanes.renderOrgEditorWindowBody(app.state, org);
    else if (win.type === 'reorg') html = GovSim.UIPanes.renderReorgWindowBody(app.state, org);
    else if (win.type === 'bulk') html = GovSim.UIPanes.renderBulkWindowBody(app.state, org);
    else if (win.type === 'juris') html = GovSim.UIPanes.renderJurisWindowBody(app.state, org);
    else if (win.type === 'parliament') html = GovSim.UIPanes.renderParliamentWindowBody(app.state, org);
    else if (win.type === 'demand') html = GovSim.UIPanes.renderDemandWindowBody(app.state, org);
    else if (win.type === 'stats') html = renderStatsWindowBody(app.state, org);
    else if (win.type === 'hr') html = renderHrWindowBody(app.state, org);
    else if (win.type === 'positions') html = renderPositionsWindowBody(app.state, org);
    else if (win.type === 'policy') html = renderPolicyWindowBody(app.state, org);
    else if (win.type === 'archive') html = renderArchiveWindowBody(app.state, org);
    else if (win.type === 'awards') html = GovSim.UIPanes.renderAwardsWindowBody(app.state, org);
    else if (win.type === 'help') html = renderHelpWindowBody();
    else if (win.type === 'staff_card') html = renderStaffCardWindowBody(app.state, org, win);
    else if (win.type === 'saveload') html = renderSaveLoadWindowBody(app);
    else if (win.type === 'newgame') html = renderNewGameWindowBody(app);

    bodyEl.innerHTML = html;
    bodyEl.scrollTop = prevBodyTop;
    bodyEl.scrollLeft = prevBodyLeft;
    scrollSelectors.forEach((sel) => {
      if (!savedScrolls[sel]) return;
      const el = bodyEl.querySelector(sel);
      if (el) {
        el.scrollTop = savedScrolls[sel].top;
        el.scrollLeft = savedScrolls[sel].left;
      }
    });
  }

  function renderAll(app, isBackgroundTick) {
    renderChrome(app);
    if (GovSim.SeamlessMap) {
      GovSim.SeamlessMap.syncState(app, isBackgroundTick);
    }
    syncLegacyWindowsArray();
    if (uiState.activeDrawerTab) {
      if (typeof document !== 'undefined' && !document.getElementById('slg-drawer') && document.getElementById('desktop-stage')) {
        mountLegacyStageDom(app, uiState.windows[0]);
      } else {
        mountDrawerChrome(app);
      }
      const dWin = uiState.windows.find((w) => w.type === uiState.activeDrawerTab);
      if (dWin) renderSingleWindow(app, dWin, isBackgroundTick);
    } else {
      mountDrawerChrome(app);
    }
    if (uiState.activeModal) {
      mountModalChrome(app);
      renderSingleWindow(app, uiState.activeModal, isBackgroundTick);
    } else {
      mountModalChrome(app);
    }
  }

  function updateOrgTreeSearchOnly(app) {
    const treeEl = document.getElementById('org-tree-nodes-root');
    if (!treeEl || !app || !app.state) return false;
    const org = getActiveOrg(app.state);
    const fullHtml = renderOrgWindowBody(app.state, org);
    const marker = '<div class="org-tree-scroll" id="org-tree-nodes-root">';
    const startIdx = fullHtml.indexOf(marker);
    const endIdx = fullHtml.indexOf('<div class="org-dossier-scroll">', startIdx);
    if (startIdx === -1 || endIdx === -1) return false;
    const innerChunk = fullHtml.slice(startIdx + marker.length, endIdx).replace(/<\/div>\s*$/, '');
    const prevTop = treeEl.scrollTop;
    treeEl.innerHTML = innerChunk;
    treeEl.scrollTop = prevTop;
    return true;
  }

  GovSim.UI = {
    esc,
    uiState,
    NAV_CATEGORIES,
    ensureSelectedUnit,
    renderVisualUnitPicker,
    getActiveOrg,
    showToast,
    openContextMenu,
    closeContextMenu,
    confirmDialog,
    closeConfirmDialog,
    isConfirmDialogOpen,
    updateOrgTreeSearchOnly,
    openNavCategory,
    closeDrawer,
    closeModal,
    openWindow,
    closeWindow,
    focusWindow,
    tileWindows,
    clampAllWindowsToStage,
    renderChrome,
    renderSingleWindow,
    renderAll
  };
})();
