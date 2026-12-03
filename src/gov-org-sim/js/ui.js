(function () {
  'use strict';

  const GovSim = (window.GovSim = window.GovSim || {});
  const Data = GovSim.Data;
  const Models = GovSim.Models;
  const Sim = GovSim.Sim;
  const Charts = GovSim.Charts;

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
    selectedUnitId: null,
    collapsedUnits: {}, // unitId -> boolean
    orgTreeFilter: '',
    // 部署改編エディタ状態
    reorgTab: 'edit', // 'edit' | 'create' | 'split' | 'move' | 'merge' | 'abolish'
    pickedMoveParentId: null,
    pickedMergeTargetId: null,
    vtpSearch: '',
    vtpDeptFilter: 'all',
    // 人事ボード状態
    hrSubTab: 'board', // 'board' | 'ledger' | 'recruit'
    boardSourceUnitId: '__idle__',
    boardSelectedStaffIds: {},
    boardDestUnitId: null,
    recruitDestUnitId: null,
    ledgerPage: 1,
    ledgerSearch: '',
    ledgerJob: 'all',
    ledgerGrade: 'all',
    ledgerSort: 'grade',
    // 統計・アーカイブ状態
    statsSubTab: 'budget', // 'budget' | 'workforce' | 'trend'
    archiveSubTab: 'timeline', // 'timeline' | 'compare' | 'abolished'
    timelineFilter: 'all',
    compareLeftSnapId: null,
    compareRightSnapId: '__current__',
    // ローカルセーブ一覧キャッシュ
    diskSaves: []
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

  // ====== マルチウィンドウ管理エンジン ======

  const WINDOW_DEFS = {
    org: { title: '🗂️ 組織図・部署編成', w: 660, h: 640, x: 10, y: 10 },
    reorg: { title: '🛠️ 部署改編・分割・新設エディタ', w: 560, h: 600, x: 680, y: 10 },
    demand: { title: '📊 16分野 世間需要・時事分析', w: 680, h: 520, x: 680, y: 10 },
    stats: { title: '📈 予算・人員 統計グラフ分析', w: 680, h: 560, x: 640, y: 40 },
    hr: { title: '👥 人事異動ボード・全庁名簿', w: 820, h: 600, x: 340, y: 30 },
    positions: { title: '🎖️ 10級職制・独自職名エディタ', w: 660, h: 560, x: 380, y: 45 },
    policy: { title: '⚙️ オートメーション・給与・福利厚生', w: 680, h: 580, x: 360, y: 35 },
    archive: { title: '📜 組織改編史・過去比較アーカイブ', w: 800, h: 590, x: 300, y: 35 },
    saveload: { title: '💾 セーブ・ロード管理', w: 540, h: 460, x: 420, y: 70 },
    newgame: { title: '🏛️ 新規運営スタート設定', w: 820, h: 610, x: 260, y: 20 }
  };

  function openWindow(app, type, opts) {
    opts = opts || {};
    const winId = opts.id || `win_${type}`;
    let existing = uiState.windows.find((w) => w.id === winId);
    const stage = document.getElementById('desktop-stage');
    const stageW = stage ? stage.clientWidth : 1360;
    const stageH = stage ? stage.clientHeight : 720;

    if (existing) {
      existing.minimized = false;
      if (opts.payload) existing.payload = Object.assign(existing.payload || {}, opts.payload);
      focusWindow(winId);
      renderSingleWindow(app, existing, false);
      renderChrome(app);
      return existing;
    }

    const def = WINDOW_DEFS[type] || { title: opts.title || 'ウィンドウ', w: 520, h: 500, x: 180, y: 50 };
    const offset = (uiState.windows.length % 5) * 22;
    const w = Math.min(opts.w || def.w, Math.max(320, stageW - 16));
    const h = Math.min(opts.h || def.h, Math.max(240, stageH - 16));
    const x = Models.clamp(opts.x !== undefined ? opts.x : def.x + offset, 6, Math.max(6, stageW - w - 6));
    const y = Models.clamp(opts.y !== undefined ? opts.y : def.y + offset, 6, Math.max(6, stageH - h - 6));

    const win = {
      id: winId,
      type,
      title: opts.title || def.title,
      x,
      y,
      w,
      h,
      z: ++uiState.topZ,
      minimized: false,
      maximized: false,
      payload: opts.payload || {}
    };
    uiState.windows.push(win);
    uiState.focusedWinId = win.id;
    mountWindowDom(app, win);
    syncFocusClasses();
    renderChrome(app);
    return win;
  }

  function closeWindow(app, winId) {
    uiState.windows = uiState.windows.filter((w) => w.id !== winId);
    const el = document.getElementById(`dom-${winId}`);
    if (el && el.parentNode) el.parentNode.removeChild(el);
    if (uiState.focusedWinId === winId) {
      const top = uiState.windows.slice().sort((a, b) => b.z - a.z)[0];
      uiState.focusedWinId = top ? top.id : null;
      syncFocusClasses();
    }
    renderChrome(app);
  }

  function focusWindow(winId) {
    const win = uiState.windows.find((w) => w.id === winId);
    if (!win) return;
    win.z = ++uiState.topZ;
    uiState.focusedWinId = winId;
    const el = document.getElementById(`dom-${winId}`);
    if (el) el.style.zIndex = String(win.z);
    syncFocusClasses();
  }

  function syncFocusClasses() {
    uiState.windows.forEach((w) => {
      const el = document.getElementById(`dom-${w.id}`);
      if (!el) return;
      if (w.id === uiState.focusedWinId) el.classList.add('focused');
      else el.classList.remove('focused');
      if (w.minimized) el.classList.add('minimized');
      else el.classList.remove('minimized');
      if (w.maximized) el.classList.add('maximized');
      else el.classList.remove('maximized');
    });
  }

  // ワンクリック画面タイル整列（2分割・3分割）
  function tileWindows(app, mode) {
    const stage = document.getElementById('desktop-stage');
    if (!stage) return;
    const sw = stage.clientWidth;
    const sh = stage.clientHeight;
    const pad = 6;

    // 最小化されていない表示中ウィンドウを対象（なければ標準セットを開く）
    let visible = uiState.windows.filter((w) => !w.minimized);
    if (visible.length === 0) {
      openWindow(app, 'org');
      openWindow(app, 'demand');
      visible = uiState.windows.filter((w) => !w.minimized);
    }
    visible.sort((a, b) => b.z - a.z);

    if (mode === '2col') {
      if (visible.length === 1) {
        openWindow(app, visible[0].type === 'org' ? 'demand' : 'org');
        visible = uiState.windows.filter((w) => !w.minimized).sort((a, b) => b.z - a.z);
      }
      const halfW = Math.floor((sw - pad * 3) / 2);
      const fullH = sh - pad * 2;
      setWinRect(visible[0], pad, pad, halfW, fullH);
      setWinRect(visible[1], pad * 2 + halfW, pad, halfW, fullH);
    } else if (mode === '3pane') {
      if (visible.length < 2) openWindow(app, 'demand');
      if (visible.length < 3) openWindow(app, 'stats');
      visible = uiState.windows.filter((w) => !w.minimized);
      // 組織図があれば左メインに優先配置
      const orgIdx = visible.findIndex((w) => w.type === 'org');
      if (orgIdx > 0) {
        const tmp = visible[0];
        visible[0] = visible[orgIdx];
        visible[orgIdx] = tmp;
      }
      const leftW = Math.floor((sw - pad * 3) * 0.48);
      const rightW = sw - pad * 3 - leftW;
      const halfH = Math.floor((sh - pad * 3) / 2);
      setWinRect(visible[0], pad, pad, leftW, sh - pad * 2);
      if (visible[1]) setWinRect(visible[1], pad * 2 + leftW, pad, rightW, halfH);
      if (visible[2]) setWinRect(visible[2], pad * 2 + leftW, pad * 2 + halfH, rightW, sh - pad * 3 - halfH);
    }
  }

  function setWinRect(win, x, y, w, h) {
    win.maximized = false;
    win.minimized = false;
    win.x = x;
    win.y = y;
    win.w = w;
    win.h = h;
    const el = document.getElementById(`dom-${win.id}`);
    if (el) {
      el.classList.remove('maximized', 'minimized');
      el.style.left = `${x}px`;
      el.style.top = `${y}px`;
      el.style.width = `${w}px`;
      el.style.height = `${h}px`;
    }
  }

  function mountWindowDom(app, win) {
    const stage = document.getElementById('desktop-stage');
    if (!stage) return;
    let el = document.getElementById(`dom-${win.id}`);
    if (!el) {
      el = document.createElement('section');
      el.className = 'slg-window';
      el.id = `dom-${win.id}`;
      el.setAttribute('data-win-id', win.id);
      el.innerHTML = `
        <header class="win-titlebar" data-drag-win="${esc(win.id)}">
          <span class="win-title-text" id="title-${esc(win.id)}">${esc(win.title)}</span>
          <div class="win-controls">
            <button class="win-ctrl-btn" data-action="win-min" data-win-id="${esc(win.id)}" title="最小化">_</button>
            <button class="win-ctrl-btn" data-action="win-max" data-win-id="${esc(win.id)}" title="最大化/元に戻す">□</button>
            <button class="win-ctrl-btn close" data-action="win-close" data-win-id="${esc(win.id)}" title="閉じる">✕</button>
          </div>
        </header>
        <div class="win-body" id="body-${esc(win.id)}"></div>
        <div class="win-resize-handle" data-resize-win="${esc(win.id)}"></div>
      `;
      stage.appendChild(el);
    }
    el.style.left = `${win.x}px`;
    el.style.top = `${win.y}px`;
    el.style.width = `${win.w}px`;
    el.style.height = `${win.h}px`;
    el.style.zIndex = String(win.z);
    renderSingleWindow(app, win, false);
  }

  // ====== ビジュアル組織ツリーピッカー（プルダウン完全廃止！） ======
  function renderVisualUnitPicker(org, opts) {
    // opts: { pickedId, excludeIds, actionName, includeIdle, staffForFit, maxHeight }
    const excludeSet = {};
    (opts.excludeIds || []).forEach((id) => {
      excludeSet[id] = true;
    });
    const topUnits = Models.getChildrenUnits(org, org.rootUnitId);
    const search = (uiState.vtpSearch || '').trim().toLowerCase();

    const deptPills =
      `<button type="button" class="btn btn-sm ${uiState.vtpDeptFilter === 'all' ? 'btn-primary' : ''}" data-action="vtp-set-dept" data-dept="all">全庁</button>` +
      topUnits
        .map(
          (tu) =>
            `<button type="button" class="btn btn-sm ${uiState.vtpDeptFilter === tu.id ? 'btn-primary' : ''}" data-action="vtp-set-dept" data-dept="${esc(tu.id)}">${esc(tu.name)}</button>`
        )
        .join('');

    const rows = [];
    if (opts.includeIdle) {
      const isPicked = opts.pickedId === '__idle__' || opts.pickedId === null;
      rows.push(`
        <div class="vtp-item ${isPicked ? 'picked' : ''}" data-action="${esc(opts.actionName)}" data-unit-id="__idle__">
          <div><span class="lvl-tag" style="background:#f59e0b; color:#fff;">待機</span> <strong>人事待機枠（未配属プール）</strong></div>
          <span style="font-size:11px; color:#64748b;">現在 ${org.idleStaffCount || 0}名</span>
        </div>
      `);
    }

    function walk(uId, depth, topAncestorId) {
      const u = Models.getUnitById(org, uId);
      if (!u) return;
      if (u.parentId !== null && uiState.vtpDeptFilter !== 'all' && topAncestorId !== uiState.vtpDeptFilter) {
        return;
      }

      if (!excludeSet[u.id] && !(opts.disallowRoot && u.parentId === null)) {
        const domNames = (u.domains || [])
          .map((d) => (Data.DOMAIN_MAP[d] ? Data.DOMAIN_MAP[d].shortName : ''))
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
              ? `<span style="color:#059669; font-weight:700;">空き${vacancy}</span>`
              : `<span style="color:#64748b;">${agg.directHeadcount}/${u.quota}名</span>`;

          let fitBadge = '';
          if (opts.staffForFit && u.parentId !== null) {
            const sc = Math.round(Models.scoreStaffForUnit(org, opts.staffForFit, u));
            if (sc >= 95) fitBadge = '<span style="background:#dcfce7;color:#166534;padding:1px 5px;border-radius:4px;font-size:10.5px;font-weight:700;">★適性S</span>';
            else if (sc >= 78) fitBadge = '<span style="background:#dbeafe;color:#1e40af;padding:1px 5px;border-radius:4px;font-size:10.5px;font-weight:700;">適性A</span>';
          }

          const isPicked = opts.pickedId === u.id;
          rows.push(`
            <div class="vtp-item ${isPicked ? 'picked' : ''}" data-action="${esc(opts.actionName)}" data-unit-id="${esc(u.id)}">
              <div style="overflow:hidden; text-overflow:ellipsis;">
                <span style="color:#94a3b8;">${indent}</span>
                <span class="lvl-tag" style="background:${meta.color}; color:#fff; font-size:10px;">${esc(u.unitType)}</span>
                <span>${esc(u.name)}</span>
                ${domNames ? `<span style="color:#64748b; font-size:11px; margin-left:4px;">[${esc(domNames)}]</span>` : ''}
              </div>
              <div style="display:flex; align-items:center; gap:6px; flex-shrink:0; font-size:11px;">
                ${fitBadge}
                ${vacBadge}
              </div>
            </div>
          `);
        }
      }

      const ch = Models.getChildrenUnits(org, u.id);
      for (let i = 0; i < ch.length; i++) {
        const nextTop = u.parentId === null ? ch[i].id : topAncestorId;
        walk(ch[i].id, depth + 1, nextTop);
      }
    }

    walk(org.rootUnitId, 0, null);

    return `
      <div class="visual-tree-picker">
        <div style="display:flex; gap:6px; align-items:center; margin-bottom:5px; flex-wrap:wrap;">
          <input type="text" class="form-input vtp-search-input" style="max-width:190px; padding:3px 7px; font-size:11.5px;" placeholder="🔍 部署名・業務名で検索..." value="${esc(uiState.vtpSearch)}">
          <div style="display:flex; gap:3px; flex-wrap:wrap;">${deptPills}</div>
        </div>
        <div class="vtp-list" style="${opts.maxHeight ? `max-height:${opts.maxHeight}px;` : ''}">
          ${rows.join('') || '<div style="padding:12px; color:#64748b; text-align:center;">該当する部署がありません</div>'}
        </div>
      </div>
    `;
  }

  // ====== 上部バー・ドック描画 ======
  function renderChrome(app) {
    const state = app.state;
    if (!state) return;
    const chromeEl = document.getElementById('chrome-root');
    if (!chromeEl) return;

    const org = getActiveOrg(state);
    const era = Data.getEraForYear(state.date.year);
    const rootAgg = Models.getUnitAggregate(org, org.rootUnitId);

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

    const orgTabsHtml = state.organizations
      .map((o) => {
        const active = o.id === org.id ? 'active' : '';
        return `
          <button class="org-tab ${active}" data-action="switch-org" data-org-id="${esc(o.id)}">
            <span>${o.icon} ${esc(o.name)}</span>
            <span style="opacity:0.8; font-size:11px;">(${o.staff.length.toLocaleString()}名${o.aiControlled ? '・AI' : ''})</span>
          </button>
        `;
      })
      .join('');

    function isWinOpen(type) {
      return uiState.windows.some((w) => w.type === type && !w.minimized);
    }

    const activeEvCount = (state.activeEvents || []).length;

    chromeEl.innerHTML = `
      <header class="top-header">
        <div class="brand-area">
          <span class="brand-title">🏛️ 庁舎の系譜 v0.2</span>
          <span class="era-badge" title="${esc(era.summary)}">${esc(era.name)}</span>
          ${
            activeEvCount > 0
              ? `<button class="speed-btn paused-active" data-action="open-win" data-win-type="demand">🚨 緊急時事 ${activeEvCount}件進行中！</button>`
              : ''
          }
        </div>

        <div class="clock-controls">
          <span class="date-display">📅 ${esc(Models.formatDateFull(state.date))}</span>
          <button class="speed-btn ${app.speed === 0 ? 'paused-active' : ''}" data-action="set-speed" data-speed="0">⏸ 停止</button>
          <button class="speed-btn ${app.speed === 1 ? 'active' : ''}" data-action="set-speed" data-speed="1">▶ 1x</button>
          <button class="speed-btn ${app.speed === 2 ? 'active' : ''}" data-action="set-speed" data-speed="2">▶▶ 2x</button>
          <button class="speed-btn ${app.speed === 4 ? 'active' : ''}" data-action="set-speed" data-speed="4">⏩ 4x</button>
          <button class="speed-btn" data-action="step-once">＋1日</button>
        </div>

        <div style="display:flex; align-items:center; gap:5px; flex-wrap:wrap;">
          <label style="font-size:11.5px; display:flex; align-items:center; gap:3px; cursor:pointer; color:#cbd5e1;">
            <input type="checkbox" data-action="toggle-pause-event" ${state.settings && state.settings.pauseOnEvent ? 'checked' : ''}>有事停止
          </label>
          <button class="sys-btn" data-action="open-win" data-win-type="saveload">💾 保存・読込</button>
          <button class="sys-btn" data-action="open-win" data-win-type="newgame">🆕 新規開始</button>
        </div>
      </header>

      <div class="sub-bar">
        <div class="org-tabs">${orgTabsHtml}</div>
        <div class="kpi-inline">
          <span>現員/定員: <strong>${org.staff.length.toLocaleString()}</strong>/${rootAgg.quota.toLocaleString()}名 ${org.idleStaffCount > 0 ? `<small class="val-warn">(待機${org.idleStaffCount})</small>` : ''}</span>
          <span>充足率: <strong class="${avgFulfill >= 95 ? 'val-good' : avgFulfill >= 80 ? 'val-warn' : 'val-bad'}">${avgFulfill}%</strong></span>
          <span>不満度: <strong class="${org.dissatisfaction < 22 ? 'val-good' : org.dissatisfaction < 48 ? 'val-warn' : 'val-bad'}">${org.dissatisfaction.toFixed(1)}%</strong></span>
          <span>基金: <strong>${esc(Data.formatMoney(org.finance.fund))}</strong> <small class="${bal >= 0 ? 'val-good' : 'val-bad'}">(${bal >= 0 ? '+' : ''}${esc(Data.formatMoney(bal))}/月)</small></span>
          <button class="sys-btn" data-action="toggle-org-ai">${org.aiControlled ? '🤖 AI運営中(直接指揮へ)' : '👤 直接指揮中(AI委任へ)'}</button>
        </div>
      </div>

      <div class="window-dock">
        <div class="dock-launchers">
          <span style="font-size:11px; color:#64748b; font-weight:700; margin-right:2px;">ウィンドウ同時展開：</span>
          <button class="dock-btn ${isWinOpen('org') ? 'open' : ''}" data-action="open-win" data-win-type="org">🗂️ 組織図</button>
          <button class="dock-btn ${isWinOpen('reorg') ? 'open' : ''}" data-action="open-win" data-win-type="reorg">🛠️ 部署改編・分割</button>
          <button class="dock-btn ${isWinOpen('demand') ? 'open' : ''}" data-action="open-win" data-win-type="demand">
            📊 需要・時事 ${shortageDomains > 0 ? `<span class="badge-count">${shortageDomains}</span>` : ''}
          </button>
          <button class="dock-btn ${isWinOpen('stats') ? 'open' : ''}" data-action="open-win" data-win-type="stats">📈 予算・統計グラフ</button>
          <button class="dock-btn ${isWinOpen('hr') ? 'open' : ''}" data-action="open-win" data-win-type="hr">👥 人事ボード・名簿</button>
          <button class="dock-btn ${isWinOpen('positions') ? 'open' : ''}" data-action="open-win" data-win-type="positions">🎖️ 職制・独自職名</button>
          <button class="dock-btn ${isWinOpen('policy') ? 'open' : ''}" data-action="open-win" data-win-type="policy">⚙️ 自動化・給与・福利</button>
          <button class="dock-btn ${isWinOpen('archive') ? 'open' : ''}" data-action="open-win" data-win-type="archive">📜 組織改編史</button>
        </div>
        <div style="display:flex; gap:5px;">
          <button class="btn btn-sm" data-action="tile-wins" data-mode="2col" title="開いているウィンドウを左右2画面に整列します">📐 左右2分割整列</button>
          <button class="btn btn-sm" data-action="tile-wins" data-mode="3pane" title="左に組織図、右上下に分析・操作画面を3分割整列します">📐 3画面整列</button>
        </div>
      </div>
    `;
  }

  // ====== 各ウィンドウの中身レンダラー ======

  // [1] 組織図ウィンドウ
  function renderOrgWindowBody(state, org) {
    ensureSelectedUnit(org);
    const sel = Models.getUnitById(org, uiState.selectedUnitId) || Models.getUnitById(org, org.rootUnitId);
    const selAgg = Models.getUnitAggregate(org, sel.id);
    const selDiag = sel.diagnostics || {};
    const filterTxt = (uiState.orgTreeFilter || '').trim().toLowerCase();

    function renderNode(uId) {
      const u = Models.getUnitById(org, uId);
      if (!u) return '';
      const children = Models.getChildrenUnits(org, uId);
      const agg = Models.getUnitAggregate(org, uId);
      const meta = Data.getUnitTypeMeta(u.unitType);
      const isSel = uiState.selectedUnitId === u.id;
      const isCollapsed = Boolean(uiState.collapsedUnits[u.id]) && !filterTxt;

      const domChips = (u.domains || [])
        .map((dId) => {
          const d = Data.DOMAIN_MAP[dId];
          if (!d) return '';
          const f = (org.domainStats[dId] && org.domainStats[dId].fulfillment) || 100;
          return `<span class="domain-chip ${f < 82 ? 'shortage' : ''}">${esc(d.shortName)} ${f}%</span>`;
        })
        .join(' ');

      if (filterTxt && u.parentId !== null) {
        const subIds = [u.id].concat(Models.getDescendantUnitIds(org, u.id));
        const anyMatch = subIds.some((id) => {
          const node = Models.getUnitById(org, id);
          return node && (node.name.toLowerCase().indexOf(filterTxt) !== -1 || node.unitType.toLowerCase().indexOf(filterTxt) !== -1);
        });
        if (!anyMatch) return '';
      }

      const collapseBtn =
        children.length > 0 && u.parentId !== null
          ? `<button class="btn btn-sm" style="padding:0 5px; font-size:10px;" data-action="toggle-collapse-unit" data-unit-id="${esc(u.id)}">${isCollapsed ? `▶(${children.length})` : '▼'}</button>`
          : '';

      const qClass = agg.quota > 0 && agg.headcount === 0 ? 'empty' : agg.headcount < agg.quota * 0.85 ? 'under' : '';

      return `
        <div>
          <div class="unit-node-card ${isSel ? 'selected' : ''}" style="border-left-color:${meta.color};" data-action="select-unit" data-unit-id="${esc(u.id)}">
            <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
              ${collapseBtn}
              <span class="lvl-tag" style="background:${meta.color}; color:#fff;">${esc(u.unitType)}</span>
              <strong>${esc(u.name)}</strong>
              ${domChips}
            </div>
            <div style="display:flex; align-items:center; gap:6px;">
              <span class="quota-pill ${qClass}">${agg.headcount.toLocaleString()} / ${agg.quota.toLocaleString()}名</span>
            </div>
          </div>
          ${
            children.length > 0 && !isCollapsed
              ? `<div class="tree-children">${children.map((c) => renderNode(c.id)).join('')}</div>`
              : ''
          }
        </div>
      `;
    }

    return `
      <div style="background:#f8fafc; border:1px solid #cbd5e1; border-radius:6px; padding:8px 10px; margin-bottom:10px;">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
          <div>
            <span style="font-size:11px; color:#64748b;">選択中：${esc(Models.getUnitPathNames(org, sel.id))}</span>
            <div style="font-size:14px; font-weight:700;">
              <span class="lvl-tag">${esc(sel.unitType)}</span> ${esc(sel.name)}
              <span style="font-size:12px; font-weight:600; color:#475569; margin-left:6px;">
                (傘下計 ${selAgg.headcount}/${selAgg.quota}名 ｜ 直属 ${selAgg.directHeadcount}/${sel.quota || 0}名 ｜ 効率 ${selDiag.efficiencyPct || 100}%)
              </span>
            </div>
          </div>
          <div style="display:flex; gap:5px; flex-wrap:wrap;">
            <button class="btn btn-sm btn-primary" data-action="open-reorg-for" data-reorg-tab="edit">✏️ 編集</button>
            <button class="btn btn-sm btn-primary" data-action="open-reorg-for" data-reorg-tab="create">➕ 傘下新設</button>
            <button class="btn btn-sm btn-primary" data-action="open-reorg-for" data-reorg-tab="split" ${sel.parentId === null ? 'disabled' : ''}>✂️ 分割</button>
            <button class="btn btn-sm" data-action="open-reorg-for" data-reorg-tab="move" ${sel.parentId === null ? 'disabled' : ''}>🔀 移管</button>
            <button class="btn btn-sm" data-action="open-reorg-for" data-reorg-tab="merge" ${sel.parentId === null ? 'disabled' : ''}>🔗 統合</button>
            <button class="btn btn-sm" data-action="open-hr-source" data-unit-id="${esc(sel.id)}">👥 所属員・異動</button>
          </div>
        </div>
      </div>

      <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:8px; flex-wrap:wrap;">
        <input type="text" class="form-input" id="org-tree-search" style="max-width:220px; padding:4px 8px; font-size:12px;" placeholder="🔍 部署名・区分名で絞込..." value="${esc(uiState.orgTreeFilter)}">
        <div style="display:flex; gap:5px;">
          <button class="btn btn-sm" data-action="expand-all-units">すべて展開</button>
          <button class="btn btn-sm" data-action="collapse-bureaus">部局単位に折りたたむ</button>
        </div>
      </div>

      <div>${renderNode(org.rootUnitId)}</div>
    `;
  }

  // [2] 部署改編・分割・新設エディタウィンドウ（非モーダル！組織図や需要グラフを見ながら操作可能！）
  function renderReorgWindowBody(state, org) {
    ensureSelectedUnit(org);
    const unit = Models.getUnitById(org, uiState.selectedUnitId) || Models.getUnitById(org, org.rootUnitId);
    const isRoot = unit.parentId === null;
    const canEdit = !org.aiControlled;

    const unitTypeOptions = (selectedVal) =>
      Data.UNIT_TYPES.filter((t) => t.id !== 'root')
        .map((t) => `<option value="${esc(t.label)}" ${selectedVal === t.label ? 'selected' : ''}>${esc(t.label)}</option>`)
        .join('');

    function domainChecks(inputName, selectedList) {
      const set = {};
      (selectedList || []).forEach((d) => {
        set[d] = true;
      });
      return `
        <div class="domain-check-grid">
          ${Data.DOMAINS.map(
            (d) => `
              <label class="domain-check-item">
                <input type="checkbox" name="${esc(inputName)}" value="${esc(d.id)}" ${set[d.id] ? 'checked' : ''}>
                <span>${esc(d.shortName)}</span>
              </label>
            `
          ).join('')}
        </div>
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
              <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">
                <div class="form-group">
                  <label class="form-label">部署区分（部の下に局なども自由）</label>
                  <select class="form-select" id="reorg-edit-type">${unitTypeOptions(unit.unitType)}</select>
                </div>
                <div class="form-group">
                  <label class="form-label">独自区分名（自由入力時はこちら優先）</label>
                  <input type="text" class="form-input" id="reorg-edit-custom-type" value="${isPreset ? '' : esc(unit.unitType)}" placeholder="例: 対策群、院、グループ">
                </div>
              </div>
              <div class="form-group">
                <label class="form-label">直属定員枠（名）</label>
                <input type="number" class="form-input" id="reorg-edit-quota" value="${unit.quota || 0}" min="0" max="250">
              </div>
              <div class="form-group">
                <label class="form-label">所掌業務（1〜2分野に絞ると専任高効率）</label>
                ${domainChecks('reorg-edit-domain', unit.domains)}
              </div>
            `
            : ''
        }
        <div class="form-group">
          <label class="form-label">改編理由メモ（年表・系譜に記録）</label>
          <input type="text" class="form-input" id="reorg-edit-memo" placeholder="例：DX推進体制の強化に伴う改組">
        </div>
        <button class="btn btn-primary" data-action="exec-edit-unit" ${!canEdit ? 'disabled' : ''}>✅ この内容で改編決裁</button>
      `;
    } else if (tab === 'create') {
      formHtml = `
        <p style="margin-top:0; font-size:12px; color:#475569;">
          現在選択中の「<strong>${esc(unit.name)}（${esc(unit.unitType)}）</strong>」の直下に新部署を設置します。部の下に「局」を置くことや、本庁直下に「特命係」を置くことも自由に可能です。
        </p>
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">
          <div class="form-group">
            <label class="form-label">新設部署の区分</label>
            <select class="form-select" id="reorg-create-type">${unitTypeOptions('係')}</select>
          </div>
          <div class="form-group">
            <label class="form-label">または独自区分名を入力</label>
            <input type="text" class="form-input" id="reorg-create-custom-type" placeholder="例: 特命班、対策本部">
          </div>
        </div>
        <div style="display:grid; grid-template-columns:2fr 1fr; gap:8px;">
          <div class="form-group">
            <label class="form-label">新設する部署名</label>
            <input type="text" class="form-input" id="reorg-create-name" placeholder="例: 感染症対策局、税務企画係...">
          </div>
          <div class="form-group">
            <label class="form-label">定員枠（名）</label>
            <input type="number" class="form-input" id="reorg-create-quota" value="14" min="0" max="200">
          </div>
        </div>
        <div class="form-group">
          <label class="form-label">所掌業務（中間管理部局の場合は未選択でもOK）</label>
          ${domainChecks('reorg-create-domain', [])}
        </div>
        <div class="form-group">
          <label class="form-label">改編理由メモ</label>
          <input type="text" class="form-input" id="reorg-create-memo" placeholder="例：時事需要急増に対応する専門部署の新設">
        </div>
        <button class="btn btn-primary" data-action="exec-create-unit" ${!canEdit ? 'disabled' : ''}>➕ 傘下に新部署を発足</button>
      `;
    } else if (tab === 'split') {
      if (isRoot) {
        formHtml = '<div style="color:#64748b; padding:12px;">最上位機関自体は分割できません。組織図から部・局・課・係などを選択してください。</div>';
      } else {
        const curDomains = unit.domains || [];
        const domHalfA = curDomains.length > 1 ? curDomains.slice(0, Math.ceil(curDomains.length / 2)) : curDomains;
        const domHalfB = curDomains.length > 1 ? curDomains.slice(Math.ceil(curDomains.length / 2)) : curDomains;
        const qA = Math.max(1, Math.ceil((unit.quota || 12) / 2));
        const qB = Math.max(1, Math.floor((unit.quota || 12) / 2));
        const childUnits = Models.getChildrenUnits(org, unit.id);

        formHtml = `
          <p style="margin-top:0; font-size:12px; color:#475569;">
            「<strong>${esc(unit.name)}</strong>」（定員${unit.quota}名）を2つの部署に分割し、所属職員を業務適性に合わせて自動振り分けします。
          </p>
          <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
            <div style="border:1px solid #cbd5e1; border-radius:6px; padding:8px; background:#f8fafc;">
              <strong style="color:#1d4ed8; font-size:12px;">🅰️ 存続・改称側</strong>
              <div class="form-group" style="margin-top:6px;">
                <label class="form-label">部署名</label>
                <input type="text" class="form-input" id="split-name-a" value="${esc(unit.name)}">
              </div>
              <div class="form-group">
                <label class="form-label">区分 ／ 定員</label>
                <div style="display:flex; gap:5px;">
                  <select class="form-select" id="split-type-a">${unitTypeOptions(unit.unitType)}</select>
                  <input type="number" class="form-input" id="split-quota-a" value="${qA}" min="0" max="200" style="width:80px;">
                </div>
              </div>
              <label class="form-label">A側の所掌業務</label>
              ${domainChecks('split-dom-a', domHalfA)}
            </div>

            <div style="border:1px solid #93c5fd; border-radius:6px; padding:8px; background:#eff6ff;">
              <strong style="color:#047857; font-size:12px;">🅱️ 分割独立（新設）側</strong>
              <div class="form-group" style="margin-top:6px;">
                <label class="form-label">新部署名</label>
                <input type="text" class="form-input" id="split-name-b" placeholder="例: 第二${esc(unit.name)}">
              </div>
              <div class="form-group">
                <label class="form-label">区分 ／ 定員</label>
                <div style="display:flex; gap:5px;">
                  <select class="form-select" id="split-type-b">${unitTypeOptions(unit.unitType)}</select>
                  <input type="number" class="form-input" id="split-quota-b" value="${qB}" min="0" max="200" style="width:80px;">
                </div>
              </div>
              <label class="form-label">B側の所掌業務</label>
              ${domainChecks('split-dom-b', domHalfB)}
            </div>
          </div>

          ${
            childUnits.length > 0
              ? `
                <div class="form-group" style="margin-top:8px;">
                  <label class="form-label">傘下にある子部署のうち、B側へ移す部署を選択</label>
                  <div style="display:flex; gap:8px; flex-wrap:wrap;">
                    ${childUnits
                      .map(
                        (ch, idx) => `
                          <label class="domain-check-item">
                            <input type="checkbox" name="split-move-child" value="${esc(ch.id)}" ${idx >= Math.ceil(childUnits.length / 2) ? 'checked' : ''}>
                            <span>${esc(ch.name)}</span>
                          </label>
                        `
                      )
                      .join('')}
                  </div>
                </div>
              `
              : ''
          }

          <div class="form-group" style="margin-top:8px;">
            <label style="font-size:12px; cursor:pointer; display:flex; align-items:center; gap:5px;">
              <input type="checkbox" id="split-place-under-a">
              B側を同格並列ではなく、A側の直下（内部組織）として分離設置する
            </label>
          </div>
          <div class="form-group">
            <label class="form-label">分割理由メモ</label>
            <input type="text" class="form-input" id="split-memo" placeholder="例：肥大化した業務の専門分化による効率化">
          </div>
          <button class="btn btn-primary" data-action="exec-split-unit" ${!canEdit ? 'disabled' : ''}>✂️ 2部署へ分割を実行</button>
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
        formHtml = `
          <p style="margin-top:0; font-size:12px; color:#475569;">
            「<strong>${esc(unit.name)}（${esc(unit.unitType)}）</strong>」の新しい移管先（親部署）を下の組織ツリーからクリックして選択してください（階層制限はありません）。
          </p>
          ${renderVisualUnitPicker(org, {
            pickedId: uiState.pickedMoveParentId,
            excludeIds: exclude,
            actionName: 'pick-move-parent',
            maxHeight: 230
          })}
          <div class="form-group" style="margin-top:8px;">
            <label class="form-label">移管理由メモ</label>
            <input type="text" class="form-input" id="reorg-move-memo" placeholder="例：総務部の下に税務局として再配置">
          </div>
          <button class="btn btn-primary" data-action="exec-move-unit" ${!canEdit ? 'disabled' : ''}>🔀 選択した親部署の下へ移管</button>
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
          <p style="margin-top:0; font-size:12px; color:#475569;">
            「<strong>${esc(unit.name)}</strong>」に吸収統合する相手部署を下のツリーからクリックして選択してください。
          </p>
          ${renderVisualUnitPicker(org, {
            pickedId: uiState.pickedMergeTargetId,
            excludeIds: exclude,
            disallowRoot: true,
            actionName: 'pick-merge-target',
            maxHeight: 190
          })}
          <div style="display:grid; grid-template-columns:2fr 1fr; gap:8px; margin-top:8px;">
            <div class="form-group">
              <label class="form-label">統合後の部署名</label>
              <input type="text" class="form-input" id="reorg-merge-name" value="${esc(unit.name)}">
            </div>
            <div class="form-group">
              <label class="form-label">統合後の区分</label>
              <select class="form-select" id="reorg-merge-type">${unitTypeOptions(unit.unitType)}</select>
            </div>
          </div>
          <div class="form-group">
            <label class="form-label">統合理由メモ</label>
            <input type="text" class="form-input" id="reorg-merge-memo" placeholder="例：行革による関連部署のワンストップ統合">
          </div>
          <button class="btn btn-primary" data-action="exec-merge-unit" ${!canEdit || !uiState.pickedMergeTargetId ? 'disabled' : ''}>🔗 2部署を統合する</button>
        `;
      }
    } else if (tab === 'abolish') {
      if (isRoot) {
        formHtml = '<div style="color:#64748b; padding:12px;">最上位機関自体は廃止できません。</div>';
      } else {
        const agg = Models.getUnitAggregate(org, unit.id);
        const subCnt = Models.getDescendantUnitIds(org, unit.id).length;
        const lineageHtml = (unit.lineage || [])
          .map((l) => `<div style="font-size:11.5px;">・<strong>${esc(l.dateStr)}</strong> ${esc(l.text)}</div>`)
          .join('');
        formHtml = `
          <div style="background:#fef2f2; border:1px solid #fca5a5; border-radius:6px; padding:10px; margin-bottom:10px; font-size:12px;">
            <strong>🗑️ 「${esc(unit.name)}」${subCnt > 0 ? `（ほか傘下${subCnt}部署）` : ''}を廃止します</strong>
            <div style="margin-top:4px; color:#475569;">
              所属職員 <strong>${agg.headcount}名</strong> は解雇されず、${org.automation.autoStaffAssign ? '自動配置設定により他部署の欠員へ即時再配置されます。' : '人事待機枠へ移ります。'}
            </div>
          </div>
          <div class="form-group">
            <label class="form-label">廃止理由メモ</label>
            <input type="text" class="form-input" id="reorg-abolish-memo" placeholder="例：緊急対策完了に伴う発展的解消">
          </div>
          <button class="btn btn-danger" data-action="exec-abolish-unit" ${!canEdit ? 'disabled' : ''}>🗑️ この部署を廃止する</button>
          <hr style="border:none; border-top:1px solid #e2e8f0; margin:12px 0;">
          <strong style="font-size:12px;">📜 この部署の系譜履歴</strong>
          <div style="margin-top:5px;">${lineageHtml}</div>
        `;
      }
    }

    return `
      <div style="font-size:12px; margin-bottom:8px; padding:5px 8px; background:#eff6ff; border-radius:5px; border:1px solid #bfdbfe;">
        編集対象：<strong>[${esc(unit.unitType)}] ${esc(Models.getUnitPathNames(org, unit.id))}</strong>
        <span style="color:#64748b; font-size:11px;">（組織図ウィンドウで別部署をクリックすると連動して切り替わります）</span>
      </div>
      <div class="sub-tabs">
        <button class="btn btn-sm ${tab === 'edit' ? 'btn-primary' : ''}" data-action="set-reorg-tab" data-tab="edit">✏️ 編集・区分変更</button>
        <button class="btn btn-sm ${tab === 'create' ? 'btn-primary' : ''}" data-action="set-reorg-tab" data-tab="create">➕ 傘下新設</button>
        <button class="btn btn-sm ${tab === 'split' ? 'btn-primary' : ''}" data-action="set-reorg-tab" data-tab="split">✂️ 2部署へ分割</button>
        <button class="btn btn-sm ${tab === 'move' ? 'btn-primary' : ''}" data-action="set-reorg-tab" data-tab="move">🔀 上位移管</button>
        <button class="btn btn-sm ${tab === 'merge' ? 'btn-primary' : ''}" data-action="set-reorg-tab" data-tab="merge">🔗 統合</button>
        <button class="btn btn-sm ${tab === 'abolish' ? 'btn-primary' : ''}" data-action="set-reorg-tab" data-tab="abolish">🗑️ 廃止・系譜</button>
      </div>
      ${formHtml}
    `;
  }

  // [3] 世間需要・時事分析ウィンドウ
  function renderDemandWindowBody(state, org) {
    const eventsHtml = (state.activeEvents || [])
      .map(
        (ev) => `
          <div style="background:#fef2f2; border:1px solid #fca5a5; border-left:4px solid #dc2626; border-radius:5px; padding:7px 10px; margin-bottom:8px; font-size:12px;">
            <strong>🚨 ${esc(ev.title)}（残り ${ev.remainingDays}日）</strong>
            <div style="color:#475569; margin-top:2px;">${esc(ev.desc)} <strong>💡 ${esc(ev.hint)}</strong></div>
          </div>
        `
      )
      .join('');

    const rows = Data.DOMAINS.map((d) => {
      const st = org.domainStats[d.id] || { demand: 0, capacity: 0, fulfillment: 100, backlog: 0 };
      const f = st.fulfillment;
      const barColor = f >= 98 ? '#059669' : f >= 80 ? '#d97706' : '#dc2626';
      const barWidth = Math.min(100, Math.round((st.capacity / Math.max(1, st.demand * 1.25)) * 100));
      const handling = org.units.filter((u) => u.domains && u.domains.indexOf(d.id) !== -1);
      const unitBtns =
        handling.length > 0
          ? handling
              .slice(0, 3)
              .map(
                (u) =>
                  `<button class="btn btn-sm" style="padding:1px 5px; font-size:10.5px;" data-action="focus-unit-in-org" data-unit-id="${esc(u.id)}">${esc(u.name)}</button>`
              )
              .join(' ') + (handling.length > 3 ? `<small>+${handling.length - 3}</small>` : '')
          : '<span class="surface-bad" style="font-weight:700;">⚠️ 未割当</span>';

      return `
        <tr>
          <td><strong>${esc(d.shortName)}</strong></td>
          <td>${unitBtns}</td>
          <td style="min-width:145px;">
            <div style="display:flex; justify-content:space-between; font-size:11px;">
              <span>供給 ${st.capacity.toLocaleString()}</span>
              <span>需要 ${st.demand.toLocaleString()}</span>
            </div>
            <div class="progress-track">
              <div class="progress-fill" style="width:${barWidth}%; background:${barColor};"></div>
              <div style="position:absolute; top:0; bottom:0; left:80%; width:2px; background:#0f172a;"></div>
            </div>
          </td>
          <td><strong class="${f >= 98 ? 'surface-good' : f >= 80 ? 'surface-warn' : 'surface-bad'}">${f}%</strong></td>
          <td>${st.backlog > 0 ? `<strong class="surface-bad">${st.backlog.toFixed(0)}</strong>` : '0'}</td>
        </tr>
      `;
    }).join('');

    return `
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
        <span style="font-size:12px; color:#475569;">バー黒線＝100%充足ライン。部署名クリックで組織図の該当部署を選択します。</span>
        <button class="btn btn-sm" data-action="force-random-event">🎲 テスト時事発生</button>
      </div>
      ${eventsHtml}
      <table class="data-table">
        <thead>
          <tr><th>業務分野</th><th>所掌部署</th><th>供給能力 ／ 需要</th><th>充足率</th><th>残務</th></tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    `;
  }

  // [4] 予算・人員 統計グラフ分析ウィンドウ（円グラフ・棒グラフ・ピラミッド・折れ線）
  function renderStatsWindowBody(state, org) {
    const sub = uiState.statsSubTab;
    let content = '';
    if (sub === 'budget') {
      content = `
        <strong style="font-size:13px; display:block; margin-bottom:8px;">💰 月次歳出予算構成（円グラフ）</strong>
        ${Charts.renderBudgetBreakdownHtml(state, org)}
        <hr style="border:none; border-top:1px solid #e2e8f0; margin:14px 0;">
        <strong style="font-size:13px; display:block; margin-bottom:8px;">🏢 直轄部局別の人員規模・人件費比較（横棒グラフ）</strong>
        ${Charts.renderDepartmentBarsHtml(org)}
      `;
    } else if (sub === 'workforce') {
      content = Charts.renderWorkforceStructureHtml(org);
    } else {
      content = Charts.renderMetricsLineChartSvg(org.metricsHistory);
    }

    return `
      <div class="sub-tabs">
        <button class="btn btn-sm ${sub === 'budget' ? 'btn-primary' : ''}" data-action="set-stats-sub" data-sub="budget">💰 予算円グラフ・部局別棒グラフ</button>
        <button class="btn btn-sm ${sub === 'workforce' ? 'btn-primary' : ''}" data-action="set-stats-sub" data-sub="workforce">📐 1〜10級ピラミッド・職種・年齢</button>
        <button class="btn btn-sm ${sub === 'trend' ? 'btn-primary' : ''}" data-action="set-stats-sub" data-sub="trend">📉 長期運営推移グラフ</button>
      </div>
      ${content}
    `;
  }

  // [5] 人事異動ボード（2ペイン直感ツリー選択！）＆ 高速ページング名簿ウィンドウ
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
        .slice(0, 120)
        .map((st) => {
          const pos = Models.getPositionById(org, st.positionId);
          const jt = Data.JOB_TYPE_MAP[st.jobType];
          const checked = Boolean(uiState.boardSelectedStaffIds[st.id]);
          return `
            <div style="display:flex; align-items:center; justify-content:space-between; padding:4px 6px; border-bottom:1px solid #f1f5f9; font-size:11.5px;">
              <label style="display:flex; align-items:center; gap:6px; cursor:pointer; flex:1;">
                <input type="checkbox" class="board-staff-chk" value="${esc(st.id)}" ${checked ? 'checked' : ''}>
                <span><strong>${esc(st.name)}</strong> (${st.age})</span>
                <span class="lvl-tag" style="font-size:10px;">${esc(pos ? pos.name : '')}</span>
                <span style="color:${jt.color}; font-weight:700;">${esc(jt.short)}</span>
                ${st.lockedUnit ? '<span title="自動異動ロック中">📌</span>' : ''}
              </label>
              <button class="btn btn-sm" style="padding:1px 5px;" data-action="open-staff-card" data-staff-id="${esc(st.id)}">🪪</button>
            </div>
          `;
        })
        .join('');

      const destName =
        uiState.boardDestUnitId === '__idle__'
          ? '人事待機枠'
          : uiState.boardDestUnitId
          ? Models.getUnitNameById(org, uiState.boardDestUnitId)
          : '（右ツリーから異動先をクリック選択）';

      body = `
        <div class="transfer-board-grid">
          <div>
            <strong style="font-size:12.5px; display:block; margin-bottom:4px;">① 送り出し元部署をクリック選択</strong>
            ${renderVisualUnitPicker(org, {
              pickedId: srcId,
              includeIdle: true,
              disallowRoot: false,
              actionName: 'pick-board-source',
              maxHeight: 165
            })}
            <div style="display:flex; justify-content:space-between; align-items:center; margin:8px 0 4px 0;">
              <strong style="font-size:12px;">所属メンバー (${srcMembers.length}名) ― 異動者をチェック</strong>
              <div style="display:flex; gap:4px;">
                <button class="btn btn-sm" data-action="board-select-unlocked">未ロック全選択</button>
                <button class="btn btn-sm" data-action="board-clear-selection">解除</button>
              </div>
            </div>
            <div style="max-height:195px; overflow-y:auto; border:1px solid #cbd5e1; border-radius:5px; background:#fff;">
              ${memberListHtml || '<div style="padding:14px; color:#64748b; text-align:center;">この枠に職員はいません</div>'}
            </div>
          </div>

          <div>
            <strong style="font-size:12.5px; display:block; margin-bottom:4px;">② 異動先部署をビジュアルツリーから選択（適性表示つき）</strong>
            ${renderVisualUnitPicker(org, {
              pickedId: uiState.boardDestUnitId,
              includeIdle: true,
              actionName: 'pick-board-dest',
              staffForFit: sampleStaff,
              maxHeight: 330
            })}
            <div style="margin-top:10px; padding:8px 10px; background:#eff6ff; border:1px solid #93c5fd; border-radius:6px; display:flex; justify-content:space-between; align-items:center; gap:8px;">
              <div style="font-size:12px;">
                選択中：<strong>${checkedIds.length}名</strong> ➡️ 異動先：<strong>${esc(destName)}</strong>
              </div>
              <button class="btn btn-primary" data-action="exec-board-transfer" ${!canEdit || checkedIds.length === 0 || !uiState.boardDestUnitId ? 'disabled' : ''}>
                ➡️ 一括異動を発令
              </button>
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
        const pos = posMap[st.positionId];
        if (uiState.ledgerGrade !== 'all' && (!pos || String(pos.grade) !== uiState.ledgerGrade)) return false;
        if (q) {
          const uName = st.unitId ? Models.getUnitNameById(org, st.unitId) : '待機';
          const pName = pos ? pos.name : '';
          const hay = `${st.name} ${uName} ${pName} ${st.education}`.toLowerCase();
          if (hay.indexOf(q) === -1) return false;
        }
        return true;
      });

      filtered.sort((a, b) => {
        const pa = posMap[a.positionId] || { grade: 1 };
        const pb = posMap[b.positionId] || { grade: 1 };
        if (uiState.ledgerSort === 'power') {
          return (
            b.stats.clerical + b.stats.expertise + b.stats.policy - (a.stats.clerical + a.stats.expertise + a.stats.policy)
          );
        }
        if (uiState.ledgerSort === 'fatigue') return b.fatigue - a.fatigue;
        if (uiState.ledgerSort === 'age') return b.age - a.age;
        return pb.grade - pa.grade || b.serviceYears - a.serviceYears;
      });

      const pageSize = 40;
      const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
      uiState.ledgerPage = Models.clamp(uiState.ledgerPage, 1, totalPages);
      const startIdx = (uiState.ledgerPage - 1) * pageSize;
      const pageItems = filtered.slice(startIdx, startIdx + pageSize);

      const rows = pageItems
        .map((st) => {
          const pos = posMap[st.positionId] || { name: '職員', grade: 1 };
          const jt = Data.JOB_TYPE_MAP[st.jobType];
          const uName = st.unitId ? Models.getUnitPathNames(org, st.unitId) : '⚠️ 人事待機枠';
          return `
            <tr>
              <td>
                <strong><a href="#" data-action="open-staff-card" data-staff-id="${esc(st.id)}" style="color:#1d4ed8; text-decoration:none;">${esc(st.name)}</a></strong>
                <span style="color:#64748b;">(${st.age}歳)</span>
              </td>
              <td><span class="lvl-tag">${pos.grade}級 ${esc(pos.name)}</span></td>
              <td style="color:${jt.color}; font-weight:700;">${esc(jt.short)}</td>
              <td>${esc(uName)}</td>
              <td>実${st.stats.clerical}/企${st.stats.policy}/専${st.stats.expertise}</td>
              <td>士${st.morale} / 疲<strong class="${st.fatigue > 70 ? 'surface-bad' : ''}">${st.fatigue}</strong></td>
              <td>
                <button class="btn btn-sm" data-action="toggle-staff-lock" data-staff-id="${esc(st.id)}" title="自動異動ロック切替">${st.lockedUnit ? '📌固定中' : '🔓'}</button>
                <button class="btn btn-sm" data-action="open-staff-card" data-staff-id="${esc(st.id)}">🪪 カルテ</button>
              </td>
            </tr>
          `;
        })
        .join('');

      body = `
        <div style="display:flex; gap:6px; flex-wrap:wrap; align-items:center; margin-bottom:8px;">
          <input type="text" class="form-input" id="ledger-search-input" style="max-width:190px;" placeholder="氏名・部署・職名・学歴検索..." value="${esc(uiState.ledgerSearch)}">
          <select class="form-select" id="ledger-job-select" style="max-width:145px;">
            <option value="all">全職種</option>
            ${Data.JOB_TYPES.map((j) => `<option value="${esc(j.id)}" ${uiState.ledgerJob === j.id ? 'selected' : ''}>${esc(j.name)}</option>`).join('')}
          </select>
          <select class="form-select" id="ledger-sort-select" style="max-width:145px;">
            <option value="grade" ${uiState.ledgerSort === 'grade' ? 'selected' : ''}>級・職位順</option>
            <option value="power" ${uiState.ledgerSort === 'power' ? 'selected' : ''}>能力順</option>
            <option value="fatigue" ${uiState.ledgerSort === 'fatigue' ? 'selected' : ''}>疲労順</option>
            <option value="age" ${uiState.ledgerSort === 'age' ? 'selected' : ''}>年齢順</option>
          </select>
          <div style="margin-left:auto; display:flex; align-items:center; gap:5px; font-size:12px;">
            <span>全 ${filtered.length.toLocaleString()}名 (${uiState.ledgerPage}/${totalPages}頁)</span>
            <button class="btn btn-sm" data-action="ledger-page" data-delta="-1" ${uiState.ledgerPage <= 1 ? 'disabled' : ''}>◀ 前頁</button>
            <button class="btn btn-sm" data-action="ledger-page" data-delta="1" ${uiState.ledgerPage >= totalPages ? 'disabled' : ''}>次頁 ▶</button>
          </div>
        </div>
        <table class="data-table">
          <thead>
            <tr><th>氏名(年齢)</th><th>級・職名</th><th>職種</th><th>所属部署</th><th>能力</th><th>状態</th><th>操作</th></tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      `;
    } else {
      body = `
        <p style="margin-top:0; font-size:12px; color:#475569;">
          感染症流行やDX推進など急な体制強化時に、有資格・経験者を1〜50名まとめて中途採用できます（1名あたり採用研修費 260万円 ／ 現在基金：${esc(Data.formatMoney(org.finance.fund))}）。
        </p>
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px; margin-bottom:8px;">
          <div class="form-group">
            <label class="form-label">採用する専門職種</label>
            <select class="form-select" id="rec-job-select">
              ${Data.JOB_TYPES.map((j) => `<option value="${esc(j.id)}">${esc(j.name)}</option>`).join('')}
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">採用人数（1〜50名）</label>
            <input type="number" class="form-input" id="rec-count-input" value="5" min="1" max="50">
          </div>
        </div>
        <label class="form-label">初期配属先（未選択または「待機」なら自動配置設定に従い適材配属）</label>
        ${renderVisualUnitPicker(org, {
          pickedId: uiState.recruitDestUnitId || '__idle__',
          includeIdle: true,
          actionName: 'pick-recruit-dest',
          maxHeight: 210
        })}
        <div style="margin-top:10px;">
          <button class="btn btn-primary" data-action="exec-emergency-recruit" ${!canEdit ? 'disabled' : ''}>🎓 即戦力中途採用を実施</button>
        </div>
      `;
    }

    return `
      <div class="sub-tabs" style="justify-content:space-between; align-items:center;">
        <div style="display:flex; gap:5px; flex-wrap:wrap;">
          <button class="btn btn-sm ${sub === 'board' ? 'btn-primary' : ''}" data-action="set-hr-sub" data-sub="board">🔀 直感2ペイン異動ボード</button>
          <button class="btn btn-sm ${sub === 'ledger' ? 'btn-primary' : ''}" data-action="set-hr-sub" data-sub="ledger">📋 全庁名簿 (${org.staff.length.toLocaleString()}名)</button>
          <button class="btn btn-sm ${sub === 'recruit' ? 'btn-primary' : ''}" data-action="set-hr-sub" data-sub="recruit">🎓 即戦力中途採用</button>
        </div>
        <button class="btn btn-sm" data-action="auto-reshuffle-all" ${!canEdit ? 'disabled' : ''}>🔄 全庁適材リバランス</button>
      </div>
      ${body}
    `;
  }

  // [6] 10級職制・独自職名エディタウィンドウ（Point 1！）
  function renderPositionsWindowBody(state, org) {
    const canEdit = !org.aiControlled;
    const holderCounts = {};
    org.staff.forEach((s) => {
      holderCounts[s.positionId] = (holderCounts[s.positionId] || 0) + 1;
    });

    const rows = org.positions
      .map((p) => {
        const roleLabel =
          p.roleType === 'line_manager'
            ? 'ライン管理職'
            : p.roleType === 'specialist'
            ? '専門・スタッフ職(+14%)'
            : '一般実務職';
        return `
          <tr>
            <td><strong>${p.grade}級</strong></td>
            <td>
              <input type="text" class="form-input" style="padding:3px 6px; font-weight:700;" id="pos-name-${esc(p.id)}" value="${esc(p.name)}" ${!canEdit ? 'disabled' : ''}>
            </td>
            <td>
              <select class="form-select" style="padding:3px 5px; font-size:11.5px;" id="pos-role-${esc(p.id)}" ${!canEdit ? 'disabled' : ''}>
                <option value="line_manager" ${p.roleType === 'line_manager' ? 'selected' : ''}>ライン管理職</option>
                <option value="specialist" ${p.roleType === 'specialist' ? 'selected' : ''}>専門・スタッフ職</option>
                <option value="general" ${p.roleType === 'general' ? 'selected' : ''}>一般実務職</option>
              </select>
            </td>
            <td>
              <input type="number" step="0.05" min="0.6" max="3.0" class="form-input" style="width:74px; padding:3px 5px;" id="pos-mult-${esc(p.id)}" value="${p.salaryMult}" ${!canEdit ? 'disabled' : ''}>
            </td>
            <td><strong>${holderCounts[p.id] || 0}名</strong></td>
            <td>
              <button class="btn btn-sm btn-primary" data-action="save-pos-row" data-pos-id="${esc(p.id)}" ${!canEdit ? 'disabled' : ''}>保存</button>
              ${
                p.isCustom
                  ? `<button class="btn btn-sm btn-danger" data-action="delete-pos-row" data-pos-id="${esc(p.id)}" ${!canEdit ? 'disabled' : ''}>削除</button>`
                  : `<span style="font-size:10.5px; color:#94a3b8; margin-left:3px;" title="${roleLabel}">標準</span>`
              }
            </td>
          </tr>
        `;
      })
      .join('');

    return `
      <div style="background:#eff6ff; border:1px solid #bfdbfe; border-radius:6px; padding:9px 11px; margin-bottom:12px;">
        <strong style="font-size:12.5px; color:#1e40af; display:block; margin-bottom:6px;">✨ プレイヤー独自の職名（役職・専門ポスト）を新規創設</strong>
        <div style="display:grid; grid-template-columns:2fr 1fr 1.3fr 1fr auto; gap:6px; align-items:end;">
          <div>
            <label class="form-label" style="font-size:11px;">新しい職名</label>
            <input type="text" class="form-input" id="new-pos-name" placeholder="例: DX推進監、首席防疫官、上席主査">
          </div>
          <div>
            <label class="form-label" style="font-size:11px;">職位級(1〜10級)</label>
            <input type="number" class="form-input" id="new-pos-grade" value="7" min="1" max="10">
          </div>
          <div>
            <label class="form-label" style="font-size:11px;">職責タイプ</label>
            <select class="form-select" id="new-pos-role">
              <option value="specialist" selected>専門・スタッフ職(+出力)</option>
              <option value="line_manager">ライン管理職(+統率)</option>
              <option value="general">一般実務職</option>
            </select>
          </div>
          <div>
            <label class="form-label" style="font-size:11px;">給与倍率</label>
            <input type="number" step="0.05" class="form-input" id="new-pos-mult" value="1.45" min="0.6" max="3.0">
          </div>
          <button class="btn btn-primary" data-action="create-custom-pos" ${!canEdit ? 'disabled' : ''}>＋ 創設</button>
        </div>
      </div>

      <strong style="font-size:12.5px; display:block; margin-bottom:6px;">📋 現行の職制・職名テーブル（既存の標準職も自由改称可能！）</strong>
      <table class="data-table">
        <thead>
          <tr><th>級</th><th>職名（直接書き換え可）</th><th>職責特性</th><th>給与倍率</th><th>現員</th><th>操作</th></tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    `;
  }

  // [7] オートメーション・給与・福利厚生ウィンドウ（Point 5！）
  function renderPolicyWindowBody(state, org) {
    const canEdit = !org.aiControlled;
    const auto = org.automation || {};
    const curYear = state.date.year;

    const autoItems = [
      {
        key: 'autoStaffAssign',
        title: '① 職員配置・欠員補充の自動化（おすすめ）',
        desc: 'ONにすると、部署の新設・分割・廃止や採用時に自動で適材適所へ異動発令します（📌固定した職員は動きません）。マクロ運営に集中したい時に最適です。'
      },
      {
        key: 'autoAnnualRecruit',
        title: '② 毎年4月1日の新卒採用数 自動算定',
        desc: 'ONにすると、定年退職者数と総定員の空き具合から最適な新卒採用人数を人事課が自動算定します。'
      },
      {
        key: 'autoPromote',
        title: '③ 年次昇任の自動発令（1級〜9級）',
        desc: 'ONにすると、勤続年数と能力に応じて毎年4月に自動で昇級・昇任を行います（独自創設職の任命者は維持されます）。'
      },
      {
        key: 'autoQuotaTune',
        title: '④ 繁忙係の定員枠 自動微調整',
        desc: 'ONにすると、四半期ごとに極端な人手不足・余剰がある単一業務係の定員を総務課が自動で微調整します。'
      }
    ];

    const autoHtml = autoItems
      .map(
        (it) => `
          <label style="display:flex; align-items:flex-start; gap:8px; padding:7px 9px; border:1px solid #cbd5e1; border-radius:6px; background:${auto[it.key] ? '#eff6ff' : '#fff'}; margin-bottom:6px; cursor:pointer;">
            <input type="checkbox" data-action="toggle-automation" data-auto-key="${esc(it.key)}" ${auto[it.key] ? 'checked' : ''} ${!canEdit ? 'disabled' : ''} style="margin-top:3px;">
            <div>
              <strong style="font-size:12.5px;">${esc(it.title)}</strong>
              <div style="font-size:11.5px; color:#475569;">${esc(it.desc)}</div>
            </div>
          </label>
        `
      )
      .join('');

    const welfareHtml = Data.WELFARE_POLICIES.map((p) => {
      const unlocked = curYear >= p.minYear;
      const isOn = Boolean(org.hrPolicy.welfare[p.id]) && unlocked;
      const cost = Math.round(p.costPerStaff * org.staff.length);
      return `
        <div style="border:1px solid ${isOn ? '#3b82f6' : '#cbd5e1'}; background:${isOn ? '#f8fbff' : unlocked ? '#fff' : '#f1f5f9'}; border-radius:6px; padding:8px 10px; display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:6px;">
          <div>
            <strong>${esc(p.name)}</strong> <span style="font-size:11px; color:#64748b;">(${esc(Data.formatMoney(cost))}/月)</span>
            <div style="font-size:11.5px; color:#475569;">${unlocked ? esc(p.desc) : `🔒 ${p.minYear}年以降に解禁`}</div>
          </div>
          <button class="btn btn-sm ${isOn ? 'btn-primary' : ''}" data-action="toggle-welfare" data-welfare-id="${esc(p.id)}" ${!canEdit || !unlocked ? 'disabled' : ''}>
            ${isOn ? '✓ 導入中' : '導入'}
          </button>
        </div>
      `;
    }).join('');

    return `
      <strong style="font-size:13px; display:block; margin-bottom:6px;">🤖 マクロ／ミクロ運営・項目別オートメーション設定</strong>
      ${autoHtml}

      <hr style="border:none; border-top:1px solid #e2e8f0; margin:12px 0;">
      <div style="display:grid; grid-template-columns:1fr 1fr; gap:12px; margin-bottom:12px;">
        <div style="border:1px solid #cbd5e1; border-radius:6px; padding:9px;">
          <strong style="font-size:12.5px;">💴 職員給与水準（ラスパイレス指数）</strong>
          <div style="display:flex; align-items:center; gap:8px; margin-top:8px;">
            <button class="btn btn-sm" data-action="adj-salary" data-delta="-5" ${!canEdit ? 'disabled' : ''}>-5%</button>
            <button class="btn btn-sm" data-action="adj-salary" data-delta="-1" ${!canEdit ? 'disabled' : ''}>-1%</button>
            <strong style="flex:1; text-align:center; font-size:16px; color:#1d4ed8;">${org.hrPolicy.salaryIndex}%</strong>
            <button class="btn btn-sm" data-action="adj-salary" data-delta="1" ${!canEdit ? 'disabled' : ''}>+1%</button>
            <button class="btn btn-sm" data-action="adj-salary" data-delta="5" ${!canEdit ? 'disabled' : ''}>+5%</button>
          </div>
        </div>
        <div style="border:1px solid #cbd5e1; border-radius:6px; padding:9px;">
          <strong style="font-size:12.5px;">🌸 次年度 新卒採用枠（手動設定時）</strong>
          <div style="display:flex; align-items:center; gap:8px; margin-top:8px;">
            <button class="btn btn-sm" data-action="adj-recruit" data-delta="-5" ${!canEdit || auto.autoAnnualRecruit ? 'disabled' : ''}>-5</button>
            <button class="btn btn-sm" data-action="adj-recruit" data-delta="-1" ${!canEdit || auto.autoAnnualRecruit ? 'disabled' : ''}>-1</button>
            <strong style="flex:1; text-align:center; font-size:15px;">${org.hrPolicy.annualRecruitCount}名 ${auto.autoAnnualRecruit ? '(自動)' : ''}</strong>
            <button class="btn btn-sm" data-action="adj-recruit" data-delta="1" ${!canEdit || auto.autoAnnualRecruit ? 'disabled' : ''}>+1</button>
            <button class="btn btn-sm" data-action="adj-recruit" data-delta="5" ${!canEdit || auto.autoAnnualRecruit ? 'disabled' : ''}>+5</button>
          </div>
        </div>
      </div>

      <strong style="font-size:13px; display:block; margin-bottom:6px;">🏥 福利厚生・職場環境・庁内DX制度</strong>
      ${welfareHtml}
    `;
  }

  // [8] 組織改編史・過去比較アーカイブウィンドウ
  function renderArchiveWindowBody(state, org) {
    const sub = uiState.archiveSubTab;
    let content = '';

    if (sub === 'timeline') {
      const items = org.history.filter((h) => uiState.timelineFilter === 'all' || h.category === uiState.timelineFilter);
      content = `
        <div style="display:flex; justify-content:space-between; gap:6px; flex-wrap:wrap; margin-bottom:8px;">
          <div style="display:flex; gap:4px; flex-wrap:wrap;">
            <button class="btn btn-sm ${uiState.timelineFilter === 'all' ? 'btn-primary' : ''}" data-action="set-tl-filter" data-filter="all">すべて(${org.history.length})</button>
            <button class="btn btn-sm ${uiState.timelineFilter === 'reorg' ? 'btn-primary' : ''}" data-action="set-tl-filter" data-filter="reorg">組織改編・分割・統合</button>
            <button class="btn btn-sm ${uiState.timelineFilter === 'hr' ? 'btn-primary' : ''}" data-action="set-tl-filter" data-filter="hr">職制・人事</button>
            <button class="btn btn-sm ${uiState.timelineFilter === 'event' ? 'btn-primary' : ''}" data-action="set-tl-filter" data-filter="event">時代・時事</button>
          </div>
          <button class="btn btn-sm" data-action="manual-snapshot">📸 現組織図を記念保存</button>
        </div>
        <div style="display:flex; flex-direction:column; gap:6px;">
          ${items
            .slice(0, 120)
            .map(
              (h) => `
                <div style="border:1px solid #e2e8f0; border-left:4px solid ${h.category === 'reorg' ? '#2563eb' : h.category === 'hr' ? '#8b5cf6' : '#d97706'}; border-radius:5px; padding:6px 10px; font-size:12px;">
                  <div style="display:flex; justify-content:space-between; gap:8px;">
                    <strong>${esc(h.title)}</strong>
                    <span style="color:#64748b; font-size:11px;">${esc(h.dateStr)}</span>
                  </div>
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
        const ch =
          node.children && node.children.length > 0
            ? `<div class="tree-children">${node.children.map((c) => renderStaticTree(c)).join('')}</div>`
            : '';
        return `
          <div>
            <div style="border:1px solid #cbd5e1; border-radius:4px; padding:3px 7px; background:#fff; display:flex; justify-content:space-between; font-size:11.5px;">
              <span><span class="lvl-tag" style="font-size:9.5px;">${esc(node.unitType)}</span> <strong>${esc(node.name)}</strong></span>
              <span>${node.headcount}/${node.quota}名</span>
            </div>
            ${ch}
          </div>
        `;
      }

      const liveSnap = {
        id: '__current__',
        label: `現在（${Models.formatYearMonth(state.date)} 最新）`,
        stats: {
          staffCount: org.staff.length,
          quotaTotal: Models.getUnitAggregate(org, org.rootUnitId).quota,
          dissatisfaction: Math.round(org.dissatisfaction * 10) / 10
        },
        tree: (function buildL(uId) {
          const u = Models.getUnitById(org, uId);
          if (!u) return null;
          const agg = Models.getUnitAggregate(org, uId);
          return {
            name: u.name,
            unitType: u.unitType,
            headcount: agg.headcount,
            quota: agg.quota,
            children: Models.getChildrenUnits(org, uId).map((c) => buildL(c.id))
          };
        })(org.rootUnitId)
      };

      const leftSnap = snaps.find((s) => s.id === uiState.compareLeftSnapId) || oldest || liveSnap;
      const rightSnap =
        uiState.compareRightSnapId === '__current__'
          ? liveSnap
          : snaps.find((s) => s.id === uiState.compareRightSnapId) || liveSnap;

      content = `
        <div class="transfer-board-grid">
          <div style="background:#f8fafc; padding:8px; border-radius:6px; border:1px solid #cbd5e1;">
            <select class="form-select" id="compare-left-select" style="margin-bottom:6px;">
              ${snaps.map((s) => `<option value="${esc(s.id)}" ${leftSnap.id === s.id ? 'selected' : ''}>${esc(s.label)}</option>`).join('')}
            </select>
            <div style="font-size:11.5px; margin-bottom:6px;">職員: <strong>${leftSnap.stats.staffCount.toLocaleString()}名</strong> ／ 不満度: <strong>${leftSnap.stats.dissatisfaction}%</strong></div>
            ${renderStaticTree(leftSnap.tree)}
          </div>
          <div style="background:#f8fafc; padding:8px; border-radius:6px; border:1px solid #cbd5e1;">
            <select class="form-select" id="compare-right-select" style="margin-bottom:6px;">
              <option value="__current__" ${uiState.compareRightSnapId === '__current__' ? 'selected' : ''}>現在（最新編成）</option>
              ${snaps.map((s) => `<option value="${esc(s.id)}" ${uiState.compareRightSnapId === s.id ? 'selected' : ''}>${esc(s.label)}</option>`).join('')}
            </select>
            <div style="font-size:11.5px; margin-bottom:6px;">職員: <strong>${rightSnap.stats.staffCount.toLocaleString()}名</strong> ／ 不満度: <strong>${rightSnap.stats.dissatisfaction}%</strong></div>
            ${renderStaticTree(rightSnap.tree)}
          </div>
        </div>
      `;
    } else {
      const ab = org.abolishedUnits || [];
      content =
        ab.length === 0
          ? '<div style="padding:20px; color:#64748b; text-align:center;">廃止・統合された旧部署はまだありません。</div>'
          : ab
              .map(
                (u) => `
                  <div style="border:1px solid #cbd5e1; border-radius:5px; padding:8px 10px; margin-bottom:6px; font-size:12px;">
                    <strong>旧「${esc(u.name)}」（${esc(u.unitType)}）</strong>
                    <span style="color:#64748b; float:right;">${esc(u.foundedDate)} 〜 ${esc(u.abolishedDate)}</span>
                    <div style="color:#475569; margin-top:3px;">事由：${esc(u.abolishedReason || u.successorName)}</div>
                  </div>
                `
              )
              .join('');
    }

    return `
      <div class="sub-tabs">
        <button class="btn btn-sm ${sub === 'timeline' ? 'btn-primary' : ''}" data-action="set-archive-sub" data-sub="timeline">📖 改編・行政史年表</button>
        <button class="btn btn-sm ${sub === 'compare' ? 'btn-primary' : ''}" data-action="set-archive-sub" data-sub="compare">🕰️ 過去組織図との新旧比較 (${org.snapshots.length})</button>
        <button class="btn btn-sm ${sub === 'abolished' ? 'btn-primary' : ''}" data-action="set-archive-sub" data-sub="abolished">🏛️ 廃止・統合部署アーカイブ (${(org.abolishedUnits || []).length})</button>
      </div>
      ${content}
    `;
  }

  // [9] 個別職員カルテウィンドウ（複数人同時に並べて比較可能！ビジュアルツリー異動＆職名任命つき！）
  function renderStaffCardWindowBody(state, org, win) {
    const st = org.staff.find((s) => s.id === win.payload.staffId);
    if (!st) return '<div style="padding:16px; color:#64748b;">該当する職員は退職または別機関所属です。</div>';

    const pos = Models.getPositionById(org, st.positionId) || { name: '職員', grade: 1 };
    const jt = Data.JOB_TYPE_MAP[st.jobType];
    const canEdit = !org.aiControlled;
    const quals = st.qualifications.map((q) => (Data.QUAL_MAP[q] ? Data.QUAL_MAP[q].name : '')).join('・') || 'なし';
    const specs = st.specialties.map((d) => (Data.DOMAIN_MAP[d] ? Data.DOMAIN_MAP[d].name : '')).join('・');
    const pickedDest = win.payload.pickedDestUnitId !== undefined ? win.payload.pickedDestUnitId : st.unitId || '__idle__';

    const posBtns = org.positions
      .map(
        (p) =>
          `<button class="btn btn-sm ${p.id === st.positionId ? 'btn-primary' : ''}" data-action="appoint-staff-pos" data-win-id="${esc(win.id)}" data-staff-id="${esc(st.id)}" data-pos-id="${esc(p.id)}" ${!canEdit ? 'disabled' : ''}>${p.grade}級:${esc(p.name)}</button>`
      )
      .join(' ');

    return `
      <div style="display:flex; justify-content:space-between; align-items:center; background:#f8fafc; padding:8px 10px; border-radius:6px; border:1px solid #e2e8f0; margin-bottom:10px;">
        <div>
          <strong style="font-size:14px;">${esc(st.name)}</strong>（${st.age}歳・勤続${st.serviceYears}年）
          <span class="lvl-tag">${pos.grade}級 ${esc(pos.name)}</span>
          <div style="font-size:11.5px; color:#475569; margin-top:2px;">
            職種：<strong>${esc(jt.name)}</strong> ｜ 学歴：${esc(st.education)} ｜ 資格：${esc(quals)}
          </div>
          <div style="font-size:11.5px; color:#475569;">得意分野：${esc(specs)} ｜ 現所属：<strong>${esc(Models.getUnitPathNames(org, st.unitId))}</strong></div>
        </div>
        <button class="btn btn-sm ${st.lockedUnit ? 'btn-primary' : ''}" data-action="toggle-staff-lock" data-staff-id="${esc(st.id)}">
          ${st.lockedUnit ? '📌 専任固定中' : '🔓 自動異動可'}
        </button>
      </div>

      <div style="display:grid; grid-template-columns:repeat(4,1fr); gap:6px; text-align:center; margin-bottom:10px; font-size:11.5px;">
        <div style="background:#f1f5f9; padding:5px; border-radius:4px;">実務 <strong>${st.stats.clerical}</strong></div>
        <div style="background:#f1f5f9; padding:5px; border-radius:4px;">企画 <strong>${st.stats.policy}</strong></div>
        <div style="background:#f1f5f9; padding:5px; border-radius:4px;">統率 <strong>${st.stats.coordination}</strong></div>
        <div style="background:#f1f5f9; padding:5px; border-radius:4px;">専門 <strong>${st.stats.expertise}</strong></div>
      </div>

      <div class="form-group">
        <label class="form-label">🎖️ 職名・役職の任命（独自創設した職名にもワンクリック補職）</label>
        <div style="display:flex; gap:4px; flex-wrap:wrap;">${posBtns}</div>
      </div>

      <div class="form-group">
        <label class="form-label">🔀 異動先をビジュアル組織ツリーからクリック発令</label>
        ${renderVisualUnitPicker(org, {
          pickedId: pickedDest,
          includeIdle: true,
          actionName: `staffcard-pick-dest:${win.id}:${st.id}`,
          staffForFit: st,
          maxHeight: 165
        })}
      </div>

      <strong style="font-size:11.5px;">📜 異動・昇任履歴</strong>
      <div style="font-size:11.5px; color:#475569; margin-top:4px; max-height:95px; overflow-y:auto;">
        ${(st.careerLog || []).slice().reverse().map((c) => `<div>・<strong>${esc(c.dateStr)}</strong> ${esc(c.text)}</div>`).join('')}
      </div>
    `;
  }

  // [10] セーブ・ロード管理ウィンドウ（.exeローカルファイル保存＋JSON入出力対応！）
  function renderSaveLoadWindowBody(app) {
    const isExeHost = Boolean(app.hasLocalDiskApi);
    const diskRows = (uiState.diskSaves || [])
      .map(
        (f) => `
          <div style="display:flex; justify-content:space-between; align-items:center; padding:6px 8px; border-bottom:1px solid #e2e8f0; font-size:12px;">
            <div>
              <strong>📄 ${esc(f.name)}</strong>
              <span style="color:#64748b; font-size:11px; margin-left:6px;">${esc(f.updated || '')}</span>
            </div>
            <button class="btn btn-sm btn-primary" data-action="load-disk-slot" data-slot="${esc(f.name)}">読み込む</button>
          </div>
        `
      )
      .join('');

    return `
      <div style="background:${isExeHost ? '#ecfdf5' : '#f8fafc'}; border:1px solid ${isExeHost ? '#6ee7b7' : '#cbd5e1'}; border-radius:6px; padding:9px 11px; margin-bottom:12px; font-size:12px;">
        ${
          isExeHost
            ? '💻 <strong>実行ファイル（庁舎の系譜.exe）モードで稼働中：</strong> セーブデータはフォルダ内の <code>saves/</code> に直接ファイル保存されるため、GitHub同期やフォルダコピーだけで別PCへそのまま引き継げます！'
            : '🌐 <strong>ブラウザ直開きモードで稼働中：</strong> ブラウザ内保存のほか、JSONファイル出力・読込で別PCへ引き継げます（<code>庁舎の系譜.exe</code> から起動するとフォルダ直保存も利用できます）。'
        }
      </div>

      ${
        isExeHost
          ? `
            <div class="form-group">
              <label class="form-label">💾 ローカル <code>saves/</code> フォルダへ新規・上書き保存</label>
              <div style="display:flex; gap:6px;">
                <input type="text" class="form-input" id="disk-save-name" value="slot1" placeholder="ファイル名（例: slot1, 昭和編データ）">
                <button class="btn btn-primary" data-action="save-disk-slot">ローカル保存</button>
              </div>
            </div>
            <strong style="font-size:12px; display:block; margin-bottom:4px;">📂 保存済みローカルファイル一覧</strong>
            <div style="border:1px solid #cbd5e1; border-radius:5px; max-height:160px; overflow-y:auto; margin-bottom:12px; background:#fff;">
              ${diskRows || '<div style="padding:12px; color:#64748b; text-align:center;">まだsaves/にファイルがありません</div>'}
            </div>
          `
          : ''
      }

      <div style="display:flex; gap:8px; flex-wrap:wrap;">
        <button class="btn btn-primary" data-action="save-browser">💾 クイック保存</button>
        <button class="btn" data-action="export-save">📥 セーブをファイル書き出し(.json)</button>
        <button class="btn" data-action="import-save">📤 ファイルから読み込む(.json)</button>
      </div>
    `;
  }

  // [11] 新規ゲーム開始ウィンドウ
  function renderNewGameWindowBody(app) {
    const curTier = (app.state && app.state.playerTier) || 'municipality';
    const curMode = (app.state && app.state.gameMode) || 'single_ai';
    const curYear = 2025;

    return `
      <div id="newgame-form-box" data-sel-tier="${esc(curTier)}" data-sel-mode="${esc(curMode)}" data-sel-year="${curYear}">
        <div class="form-group">
          <label class="form-label">1. 管理モードを選択</label>
          <div class="choice-grid">
            <div class="choice-card ${curMode === 'single_ai' ? 'selected' : ''}" data-action="pick-ng-mode" data-mode="single_ai">
              <strong>👤 単一組織専任 ＋ 他機関AI運営モード</strong>
              <div style="font-size:11.5px; color:#475569; margin-top:3px;">選んだ1機関に集中し、他の省庁・県・市・公社はAIが自律改編します。</div>
            </div>
            <div class="choice-card ${curMode === 'full_control' ? 'selected' : ''}" data-action="pick-ng-mode" data-mode="full_control">
              <strong>🌐 国〜都道府県〜市町村〜団体 全体統括モード</strong>
              <div style="font-size:11.5px; color:#475569; margin-top:3px;">4機関すべての組織図・職制・人事をプレイヤー自身が横断操作します。</div>
            </div>
          </div>
        </div>

        <div class="form-group">
          <label class="form-label">2. 担当する組織を選択（リアル大規模編成）</label>
          <div class="choice-grid" id="ng-org-grid">
            ${Data.ORG_TEMPLATES.map(
              (tpl) => `
                <div class="choice-card ${tpl.tier === curTier ? 'selected' : ''}" data-action="pick-ng-org" data-tier="${esc(tpl.tier)}">
                  <strong>${tpl.icon} ${esc(tpl.tierLabel)}：${esc(tpl.name)}</strong>
                  <div style="font-size:11px; color:#1d4ed8; font-weight:600;">${esc(tpl.subtitle)}</div>
                  <div style="font-size:11.5px; color:#475569; margin-top:3px;">${esc(tpl.desc)}</div>
                </div>
              `
            ).join('')}
          </div>
        </div>

        <div class="form-group">
          <label class="form-label">組織名の自由変更（空欄なら標準名称）</label>
          <input type="text" class="form-input" id="ng-custom-name" placeholder="例: さくら市役所、内務環境省、みどり県庁...">
        </div>

        <div class="form-group">
          <label class="form-label">3. 開始時代を選択</label>
          <div class="choice-grid" id="ng-year-grid">
            ${Data.START_SCENARIOS.map(
              (sc) => `
                <div class="choice-card ${sc.year === curYear ? 'selected' : ''}" data-action="pick-ng-year" data-year="${sc.year}">
                  <div style="font-size:10.5px; color:#1d4ed8; font-weight:700;">${esc(sc.badge)}</div>
                  <strong>${esc(sc.title)}</strong>
                  <div style="font-size:11.5px; color:#475569; margin-top:2px;">${esc(sc.desc)}</div>
                </div>
              `
            ).join('')}
          </div>
        </div>

        <div style="text-align:right; margin-top:10px;">
          <button class="btn btn-primary" data-action="start-newgame-confirm" style="padding:8px 18px; font-size:13.5px;">🚀 この設定で行政運営を開始する</button>
        </div>
      </div>
    `;
  }

  function renderSingleWindow(app, win, isBackgroundTick) {
    if (!app.state || win.minimized) return;
    const bodyEl = document.getElementById(`body-${win.id}`);
    if (!bodyEl) return;

    // 入力操作中のウィンドウはバックグラウンドティックで上書きしない
    if (isBackgroundTick) {
      const active = document.activeElement;
      if (active && bodyEl.contains(active)) {
        const tag = active.tagName;
        if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      }
      // フォーム系ウィンドウはバックグラウンド日次更新をスキップし快適操作を維持
      if (
        win.type === 'reorg' ||
        win.type === 'newgame' ||
        win.type === 'saveload' ||
        win.type === 'positions' ||
        win.type === 'staff_card' ||
        (win.type === 'hr' && app.state.date.day !== 1) ||
        (win.type === 'policy' && app.state.date.day !== 1) ||
        (win.type === 'archive' && app.state.date.day !== 1)
      ) {
        return;
      }
    }

    const prevScroll = bodyEl.scrollTop;
    const org = getActiveOrg(app.state);

    let html = '';
    if (win.type === 'org') html = renderOrgWindowBody(app.state, org);
    else if (win.type === 'reorg') html = renderReorgWindowBody(app.state, org);
    else if (win.type === 'demand') html = renderDemandWindowBody(app.state, org);
    else if (win.type === 'stats') html = renderStatsWindowBody(app.state, org);
    else if (win.type === 'hr') html = renderHrWindowBody(app.state, org);
    else if (win.type === 'positions') html = renderPositionsWindowBody(app.state, org);
    else if (win.type === 'policy') html = renderPolicyWindowBody(app.state, org);
    else if (win.type === 'archive') html = renderArchiveWindowBody(app.state, org);
    else if (win.type === 'staff_card') html = renderStaffCardWindowBody(app.state, org, win);
    else if (win.type === 'saveload') html = renderSaveLoadWindowBody(app);
    else if (win.type === 'newgame') html = renderNewGameWindowBody(app);

    bodyEl.innerHTML = html;
    bodyEl.scrollTop = prevScroll;
  }

  function renderAll(app, isBackgroundTick) {
    renderChrome(app);
    uiState.windows.forEach((win) => {
      mountWindowDom(app, win);
      renderSingleWindow(app, win, isBackgroundTick);
    });
  }

  GovSim.UI = {
    uiState,
    getActiveOrg,
    showToast,
    openWindow,
    closeWindow,
    focusWindow,
    tileWindows,
    renderChrome,
    renderSingleWindow,
    renderAll
  };
})();
