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
    reorgTab: 'edit',
    pickedMoveParentId: null,
    pickedSplitParentBId: null,
    pickedMergeTargetId: null,
    vtpSearch: '',
    vtpDeptFilter: 'all',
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

  // ====== マルチウィンドウ管理 ======
  const WINDOW_DEFS = {
    org: { title: '🗂️ 組織図・部署', w: 880, h: 660, x: 8, y: 8 },
    reorg: { title: '🛠️ 部署改編・改革案', w: 600, h: 630, x: 640, y: 20 },
    bulk: { title: '🔄 一括組織改編', w: 600, h: 540, x: 460, y: 40 },
    juris: { title: '🗺️ 所掌・権限マップ', w: 980, h: 660, x: 160, y: 18 },
    parliament: { title: '🏛️ 議会・予算・選挙', w: 880, h: 650, x: 210, y: 20 },
    demand: { title: '📊 需要・時事', w: 680, h: 560, x: 876, y: 8 },
    stats: { title: '📈 予算・統計', w: 700, h: 600, x: 836, y: 30 },
    hr: { title: '👥 人事・名簿', w: 920, h: 640, x: 320, y: 28 },
    positions: { title: '🎖️ 職制・職名', w: 720, h: 590, x: 380, y: 40 },
    policy: { title: '⚙️ 政策・自動化', w: 720, h: 610, x: 350, y: 35 },
    archive: { title: '📜 改編史', w: 860, h: 620, x: 290, y: 32 },
    help: { title: '❓ ガイド', w: 680, h: 600, x: 380, y: 40 },
    saveload: { title: '💾 保存・読込', w: 560, h: 480, x: 420, y: 70 },
    newgame: { title: '🏛️ 新規スタート', w: 900, h: 660, x: 240, y: 14 }
  };

  function getViewportWindowScale(stageW) {
    const base = stageW >= 2200 ? 1.28 : stageW >= 1800 ? 1.14 : 1.0;
    return base * Math.max(0.9, uiState.uiScale || 1.0);
  }

  function openWindow(app, type, opts) {
    opts = opts || {};
    const winId = opts.id || `win_${type}`;
    let existing = uiState.windows.find((w) => w.id === winId);
    const stage = document.getElementById('desktop-stage');
    const stageW = stage ? stage.clientWidth : 1400;
    const stageH = stage ? stage.clientHeight : 720;

    if (existing) {
      existing.minimized = false;
      if (opts.payload) existing.payload = Object.assign(existing.payload || {}, opts.payload);
      focusWindow(winId);
      renderSingleWindow(app, existing, false);
      renderChrome(app);
      return existing;
    }

    const def = WINDOW_DEFS[type] || { title: opts.title || 'ウィンドウ', w: 560, h: 540, x: 180, y: 40 };
    const winScale = getViewportWindowScale(stageW);
    const desiredW = Math.round((opts.w || def.w) * winScale);
    const desiredH = Math.round((opts.h || def.h) * winScale);
    const offset = (uiState.windows.length % 5) * 24;
    const w = Math.min(desiredW, Math.max(360, stageW - 18));
    const h = Math.min(desiredH, Math.max(240, stageH - 18));
    const defaultX = type === 'newgame' ? Math.round((stageW - w) / 2) : def.x + offset;
    const defaultY = type === 'newgame' ? Math.max(12, Math.round((stageH - h) / 2)) : def.y + offset;
    const x = Models.clamp(opts.x !== undefined ? opts.x : defaultX, 6, Math.max(6, stageW - w - 6));
    const y = Models.clamp(opts.y !== undefined ? opts.y : defaultY, 6, Math.max(6, stageH - h - 6));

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
      el.classList.toggle('focused', w.id === uiState.focusedWinId);
      el.classList.toggle('minimized', Boolean(w.minimized));
      el.classList.toggle('maximized', Boolean(w.maximized));
    });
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

  function clampAllWindowsToStage() {
    const stage = document.getElementById('desktop-stage');
    if (!stage) return;
    const sw = stage.clientWidth;
    const sh = stage.clientHeight;
    uiState.windows.forEach((win) => {
      if (win.maximized) return;
      win.w = Math.min(win.w, Math.max(360, sw - 12));
      win.h = Math.min(win.h, Math.max(220, sh - 12));
      win.x = Models.clamp(win.x, 4, Math.max(4, sw - win.w - 4));
      win.y = Models.clamp(win.y, 4, Math.max(4, sh - win.h - 4));
      const el = document.getElementById(`dom-${win.id}`);
      if (el) {
        el.style.left = `${win.x}px`;
        el.style.top = `${win.y}px`;
        el.style.width = `${win.w}px`;
        el.style.height = `${win.h}px`;
      }
    });
  }

  function tileWindows(app, mode) {
    const stage = document.getElementById('desktop-stage');
    if (!stage) return;
    const sw = stage.clientWidth;
    const sh = stage.clientHeight;
    const pad = sw >= 2000 ? 10 : 6;

    const actualMode = mode === 'auto' ? (sw >= 1850 ? '3col' : '3pane') : mode;
    uiState.lastTileMode = actualMode;

    let visible = uiState.windows.filter((w) => !w.minimized && w.type !== 'newgame');
    if (visible.length === 0) {
      openWindow(app, 'org');
      openWindow(app, 'demand');
      openWindow(app, 'stats');
      visible = uiState.windows.filter((w) => !w.minimized && w.type !== 'newgame');
    }
    visible.sort((a, b) => b.z - a.z);

    // 組織図があれば先頭（左主ペイン）に配置し、需要・統計を見やすい順に整える
    const priorityOrder = { org: 0, demand: 1, stats: 2 };
    visible.sort((a, b) => {
      const pa = priorityOrder[a.type] !== undefined ? priorityOrder[a.type] : 10;
      const pb = priorityOrder[b.type] !== undefined ? priorityOrder[b.type] : 10;
      if (pa !== pb) return pa - pb;
      return b.z - a.z;
    });

    if (actualMode === '2col') {
      if (visible.length === 1) {
        openWindow(app, visible[0].type === 'org' ? 'stats' : 'org');
        visible = uiState.windows.filter((w) => !w.minimized && w.type !== 'newgame');
      }
      const leftW = Math.floor((sw - pad * 3) * 0.54);
      const rightW = sw - pad * 3 - leftW;
      const fullH = sh - pad * 2;
      setWinRect(visible[0], pad, pad, leftW, fullH);
      setWinRect(visible[1], pad * 2 + leftW, pad, rightW, fullH);
    } else if (actualMode === '3col') {
      // WQHD(2560x1440)など広画面向け：横3列フル高さ整列（組織図46% / 需要27% / 統計27%）
      if (visible.length < 2) openWindow(app, 'demand');
      if (visible.length < 3) openWindow(app, 'stats');
      visible = uiState.windows.filter((w) => !w.minimized && w.type !== 'newgame');
      visible.sort((a, b) => {
        const pa = priorityOrder[a.type] !== undefined ? priorityOrder[a.type] : 10;
        const pb = priorityOrder[b.type] !== undefined ? priorityOrder[b.type] : 10;
        if (pa !== pb) return pa - pb;
        return b.z - a.z;
      });
      const usableW = sw - pad * 4;
      const col1W = Math.floor(usableW * 0.44);
      const col2W = Math.floor(usableW * 0.28);
      const col3W = usableW - col1W - col2W;
      const fullH = sh - pad * 2;
      setWinRect(visible[0], pad, pad, col1W, fullH);
      if (visible[1]) setWinRect(visible[1], pad * 2 + col1W, pad, col2W, fullH);
      if (visible[2]) setWinRect(visible[2], pad * 3 + col1W + col2W, pad, col3W, fullH);
    } else if (actualMode === '3pane') {
      if (visible.length < 2) openWindow(app, 'demand');
      if (visible.length < 3) openWindow(app, 'stats');
      visible = uiState.windows.filter((w) => !w.minimized && w.type !== 'newgame');
      visible.sort((a, b) => {
        const pa = priorityOrder[a.type] !== undefined ? priorityOrder[a.type] : 10;
        const pb = priorityOrder[b.type] !== undefined ? priorityOrder[b.type] : 10;
        if (pa !== pb) return pa - pb;
        return b.z - a.z;
      });
      const leftW = Math.floor((sw - pad * 3) * 0.54);
      const rightW = sw - pad * 3 - leftW;
      const halfH = Math.floor((sh - pad * 3) / 2);
      setWinRect(visible[0], pad, pad, leftW, sh - pad * 2);
      if (visible[1]) setWinRect(visible[1], pad * 2 + leftW, pad, rightW, halfH);
      if (visible[2]) setWinRect(visible[2], pad * 2 + leftW, pad * 2 + halfH, rightW, sh - pad * 3 - halfH);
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
      const bodyCls = win.type === 'org' ? 'win-body org-win-body' : 'win-body';
      el.innerHTML = `
        <header class="win-titlebar" data-drag-win="${esc(win.id)}">
          <span class="win-title-text" id="title-${esc(win.id)}">${esc(win.title)}</span>
          <div class="win-controls">
            <button class="win-ctrl-btn" data-action="win-min" data-win-id="${esc(win.id)}" title="最小化">_</button>
            <button class="win-ctrl-btn" data-action="win-max" data-win-id="${esc(win.id)}" title="最大化/元に戻す">□</button>
            <button class="win-ctrl-btn close" data-action="win-close" data-win-id="${esc(win.id)}" title="閉じる">✕</button>
          </div>
        </header>
        <div class="${bodyCls}" id="body-${esc(win.id)}"></div>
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

  // ビジュアル組織ツリーピッカー
  function renderVisualUnitPicker(org, opts) {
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
          <span style="font-size:0.84rem; color:#64748b;">現在 ${org.idleStaffCount || 0}名</span>
        </div>
      `);
    }

    function walk(uId, depth, topAncestorId) {
      const u = opts.includePlanned && Models.getProjectedUnitById ? Models.getProjectedUnitById(org, uId) : Models.getUnitById(org, uId);
      if (!u) return;
      if (u.parentId !== null && uiState.vtpDeptFilter !== 'all' && topAncestorId !== uiState.vtpDeptFilter) return;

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
        walk(ch[i].id, depth + 1, u.parentId === null ? ch[i].id : topAncestorId);
      }
    }

    walk(org.rootUnitId, 0, null);

    return `
      <div class="visual-tree-picker">
        <div style="display:flex; gap:5px; align-items:center; margin-bottom:4px; flex-wrap:wrap;">
          <input type="text" class="form-input vtp-search-input" style="max-width:14rem; padding:0.25rem 0.55rem; font-size:0.84rem;" placeholder="🔍 部署名・業務名検索..." value="${esc(uiState.vtpSearch)}">
          <div style="display:flex; gap:3px; flex-wrap:wrap;">${deptPills}</div>
        </div>
        <div class="vtp-list" style="${opts.maxHeight ? `max-height:${opts.maxHeight}px;` : ''}">
          ${rows.join('') || '<div style="padding:10px; color:#64748b; text-align:center;">該当する部署がありません</div>'}
        </div>
      </div>
    `;
  }

  // ====== 上部4段固定バー描画（DOM骨格再利用＋差分更新で速度切替クリックの消失を完全防止） ======
  function ensureChromeSkeleton(chromeEl) {
    if (chromeEl.getAttribute('data-chrome-mounted') === '1') return;
    chromeEl.setAttribute('data-chrome-mounted', '1');
    chromeEl.innerHTML = `
      <header class="top-header">
        <div class="brand-area">
          <span class="brand-title">🏛️ 庁舎の系譜 v0.8</span>
          <span class="era-badge" id="chrome-era-badge"></span>
          <button class="speed-btn paused-active" id="chrome-ev-btn" data-action="open-win" data-win-type="demand" style="display:none;"></button>
        </div>

        <div class="clock-controls">
          <span class="date-display" id="chrome-date-display"></span>
          <button type="button" class="speed-btn" id="chrome-speed-0" data-action="set-speed" data-speed="0" title="停止 (0 / Space)">⏸ 停止</button>
          <button type="button" class="speed-btn" id="chrome-speed-1" data-action="set-speed" data-speed="1" title="標準速度 (1)">▶ 1x</button>
          <button type="button" class="speed-btn" id="chrome-speed-2" data-action="set-speed" data-speed="2" title="2倍速 (2)">▶▶ 2x</button>
          <button type="button" class="speed-btn" id="chrome-speed-4" data-action="set-speed" data-speed="4" title="4倍速 (3 / 4)">⏩ 4x</button>
          <button type="button" class="speed-btn" id="chrome-step-once" data-action="step-once">＋1日</button>
        </div>

        <div style="display:flex; align-items:center; gap:0.45rem; flex-shrink:0;">
          <div class="ui-scale-controls" data-tip="文字・UIの表示倍率を調整します（27型WQHDなど高解像度画面で自動最適化された基準からさらに微調整できます）">
            <button type="button" class="sys-btn" data-action="adj-ui-scale" data-delta="-0.1" title="文字を小さく">A-</button>
            <button type="button" class="sys-btn ui-scale-label" id="chrome-scale-label" data-action="reset-ui-scale" title="標準倍率(100%)へ戻す">100%</button>
            <button type="button" class="sys-btn" data-action="adj-ui-scale" data-delta="0.1" title="文字を大きく">A+</button>
          </div>
          <label style="font-size:0.82rem; display:flex; align-items:center; gap:0.25rem; cursor:pointer; color:#cbd5e1; white-space:nowrap;">
            <input type="checkbox" id="chrome-pause-event-chk" data-action="toggle-pause-event">有事停止
          </label>
          <button type="button" class="sys-btn" id="chrome-hints-btn" data-action="toggle-hints" title="画面内の説明文の表示/非表示を切替">💬 解説</button>
          <button type="button" class="sys-btn" data-action="open-win" data-win-type="help" title="操作・ルール早見表">❓</button>
          <button type="button" class="sys-btn" data-action="open-win" data-win-type="saveload">💾 保存</button>
          <button type="button" class="sys-btn" data-action="open-win" data-win-type="newgame">🆕 新規</button>
        </div>
      </header>

      <div class="org-switcher-row">
        <div class="org-tabs" id="chrome-org-tabs"></div>
        <button type="button" class="sys-btn" id="chrome-ai-toggle" data-action="toggle-org-ai"></button>
      </div>

      <div class="kpi-status-row" id="chrome-kpi-row"></div>

      <div class="window-dock">
        <div class="dock-launchers" id="chrome-dock-launchers"></div>
        <div style="display:flex; gap:0.3rem; flex-shrink:0;" id="chrome-tile-btns">
          <button type="button" class="btn btn-sm" id="chrome-tile-2col" data-action="tile-wins" data-mode="2col">📐 左右2分割</button>
          <button type="button" class="btn btn-sm" id="chrome-tile-3col" data-action="tile-wins" data-mode="3col" title="27型WQHDなど広画面におすすめの横3列フル高さ整列">📐 ワイド3列</button>
          <button type="button" class="btn btn-sm" id="chrome-tile-3pane" data-action="tile-wins" data-mode="3pane">📐 3画面整列</button>
        </div>
      </div>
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

    // 2段目：機関タブ ＆ AI委任切替
    const orgTabsEl = document.getElementById('chrome-org-tabs');
    if (orgTabsEl) {
      orgTabsEl.innerHTML = state.organizations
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
    }
    const aiToggleEl = document.getElementById('chrome-ai-toggle');
    if (aiToggleEl) {
      aiToggleEl.textContent = org.aiControlled ? '🤖 AI運営（切替）' : '👤 直接指揮（切替）';
    }

    // 3段目：アイコン＋数値のゲーム風KPIチップ（詳細説明はホバーへ）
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

      kpiEl.innerHTML = `
        <div class="kpi-chip" data-tip="${esc(tips.kpi_headcount)}${(org.fiscalStaff && org.fiscalStaff.length > 0) ? ` ／ 定員外の会計年度任用職員 ${org.fiscalStaff.length}名稼働中` : ''}">
          <span class="kpi-chip-icon">👥</span>
          <strong>${org.staff.length.toLocaleString()}/${rootAgg.quota.toLocaleString()}</strong>
          ${(org.fiscalStaff && org.fiscalStaff.length > 0) ? `<span style="color:#38bdf8; font-weight:700;">+臨${org.fiscalStaff.length}</span>` : ''}
          ${org.idleStaffCount > 0 ? `<span class="val-warn">待${org.idleStaffCount}</span>` : ''}
        </div>
        <div class="kpi-chip" data-tip="${esc(tips.kpi_fulfillment)}">
          <span class="kpi-chip-icon">📊</span>
          <strong class="${avgFulfill >= 95 ? 'val-good' : avgFulfill >= 80 ? 'val-warn' : 'val-bad'}">${avgFulfill}%</strong>
          ${shortageDomains > 0 ? `<span class="val-bad">不足${shortageDomains}</span>` : ''}
        </div>
        <div class="kpi-chip" data-tip="${esc(tips.kpi_dissat)}">
          <span class="kpi-chip-icon">😠</span>
          <strong class="${org.dissatisfaction < 22 ? 'val-good' : org.dissatisfaction < 48 ? 'val-warn' : 'val-bad'}">${org.dissatisfaction.toFixed(1)}%</strong>
        </div>
        <div class="kpi-chip power-chip" data-tip="${esc(powerTip)}" style="cursor:pointer;" data-action="open-win" data-win-type="juris">
          <span class="kpi-chip-icon">👑</span>
          <strong style="color:#e9d5ff;">${curPower}</strong>
          ${powerDiff !== 0 ? `<span class="${powerDiff > 0 ? 'val-good' : 'val-warn'}">(${powerDiff > 0 ? '+' : ''}${powerDiff})</span>` : ''}
        </div>
        <div class="kpi-chip" data-tip="${esc(reorgTip)}">
          <span class="kpi-chip-icon">⚡</span>
          <strong class="${org.reorgPoints >= 20 ? 'val-good' : org.reorgPoints >= 10 ? 'val-warn' : 'val-bad'}">${org.reorgPoints}/${org.reorgPointsCap}</strong>
          <span class="kpi-chip-sub">+${gainInfo.total}</span>
          <button type="button" class="kpi-action-pill" data-action="open-win" data-win-type="reorg" title="次期定期機構改革案を確認・発令">
            📋 ${pendingCount}件(${esc(nextReorg.shortLabel)})
          </button>
        </div>
        <div class="kpi-chip" data-tip="${esc(tips.kpi_budget)} 年間予算規模: ${esc(Data.formatMoney(annualScale))}">
          <span class="kpi-chip-icon">💰</span>
          <strong>${esc(Data.formatMoney(org.finance.fund))}</strong>
          <span class="${bal >= 0 ? 'val-good' : 'val-bad'}">(${bal >= 0 ? '+' : ''}${esc(Data.formatMoney(bal))})</span>
        </div>
        <div class="kpi-chip" data-tip="${esc(tips.personnel_ratio)}">
          <span class="kpi-chip-icon">💼</span>
          <strong class="${(org.finance.personnelRatioPct || 18) > 25 ? 'val-bad' : 'val-good'}">${org.finance.personnelRatioPct || 17.5}%</strong>
        </div>
        ${diffDef ? `<div class="kpi-chip" data-tip="難易度：${esc(diffDef.label)}（${esc(diffDef.tip)}）"><span>${diffDef.icon}</span><span class="kpi-chip-sub">${esc(diffDef.label)}</span></div>` : ''}
        ${parl && parlAlert ? `<button type="button" class="kpi-action-pill" style="background:rgba(220,38,38,0.35); border-color:#f87171;" data-action="open-win" data-win-type="parliament">🏛️ ${parl.provisionalMode ? '暫定予算中' : '予算要承認'}</button>` : ''}
        ${inboxCount > 0 ? `<button type="button" class="kpi-action-pill" style="background:rgba(245,158,11,0.3); border-color:#fbbf24;" data-action="open-win" data-win-type="juris">📨 協議 ${inboxCount}件</button>` : ''}
      `;
    }

    // 4段目：すっきりしたウィンドウランチャー＆整列ボタン
    function isWinOpen(type) {
      return uiState.windows.some((w) => w.type === type && !w.minimized);
    }
    const inboxBadge = (state.juriInbox || []).length;
    const parlNeed = Parliament ? Parliament.needsBudgetApprovalSoon(state, org) : false;
    const parlShort = Parliament ? Parliament.ensureParliamentState(state, org).shortName : '議会';
    const dockEl = document.getElementById('chrome-dock-launchers');
    if (dockEl) {
      dockEl.innerHTML = `
        <button type="button" class="dock-btn ${isWinOpen('org') ? 'open' : ''}" data-action="open-win" data-win-type="org">🗂️ 組織図</button>
        <button type="button" class="dock-btn ${isWinOpen('juris') ? 'open' : ''}" data-action="open-win" data-win-type="juris">
          🗺️ 所掌・権限 ${inboxBadge > 0 ? `<span class="badge-count" style="background:#d97706;">${inboxBadge}</span>` : ''}
        </button>
        <button type="button" class="dock-btn ${isWinOpen('reorg') ? 'open' : ''}" data-action="open-win" data-win-type="reorg">
          🛠️ 改編案 ${pendingCount > 0 ? `<span class="badge-count" style="background:#2563eb;">${pendingCount}</span>` : ''}
        </button>
        <button type="button" class="dock-btn ${isWinOpen('bulk') ? 'open' : ''}" data-action="open-win" data-win-type="bulk">🔄 一括改編</button>
        <button type="button" class="dock-btn ${isWinOpen('demand') ? 'open' : ''}" data-action="open-win" data-win-type="demand">
          📊 需要・時事 ${shortageDomains > 0 ? `<span class="badge-count">${shortageDomains}</span>` : ''}
        </button>
        <button type="button" class="dock-btn ${isWinOpen('parliament') ? 'open' : ''}" data-action="open-win" data-win-type="parliament">
          🏛️ ${esc(parlShort)}・予算 ${parlNeed ? '<span class="badge-count" style="background:#dc2626;">!</span>' : ''}
        </button>
        <button type="button" class="dock-btn ${isWinOpen('stats') ? 'open' : ''}" data-action="open-win" data-win-type="stats">📈 予算・統計</button>
        <button type="button" class="dock-btn ${isWinOpen('hr') ? 'open' : ''}" data-action="open-win" data-win-type="hr">👥 人事</button>
        <button type="button" class="dock-btn ${isWinOpen('positions') ? 'open' : ''}" data-action="open-win" data-win-type="positions">🎖️ 職制</button>
        <button type="button" class="dock-btn ${isWinOpen('policy') ? 'open' : ''}" data-action="open-win" data-win-type="policy">⚙️ 政策</button>
        <button type="button" class="dock-btn ${isWinOpen('archive') ? 'open' : ''}" data-action="open-win" data-win-type="archive">📜 改編史</button>
      `;
    }
    const t2 = document.getElementById('chrome-tile-2col');
    const t3c = document.getElementById('chrome-tile-3col');
    const t3p = document.getElementById('chrome-tile-3pane');
    if (t2) t2.classList.toggle('btn-primary', uiState.lastTileMode === '2col');
    if (t3c) t3c.classList.toggle('btn-primary', uiState.lastTileMode === '3col');
    if (t3p) t3p.classList.toggle('btn-primary', uiState.lastTileMode === '3pane');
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

    function renderNode(uId) {
      const u = Models.getProjectedUnitById(org, uId);
      if (!u) return '';
      const children = Models.getProjectedChildrenUnits(org, uId);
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
          if (!d) return '';
          const f = (org.domainStats[dId] && org.domainStats[dId].fulfillment) || 100;
          return `<span class="domain-chip ${f < 82 ? 'shortage' : ''}">${esc(d.shortName)} ${f}%</span>`;
        })
        .join(' ');

      const plannedChip = u.isPlanned
        ? `<span class="planned-new-chip" title="発令予定の部署（クリックして傘下に課・係を新設できます）">🆕${u.sourceOpType === 'split' ? '分割新設予定' : '新設予定'}</span>`
        : '';
      const pendingBadge = pendingUnitCountMap[u.id]
        ? `<span class="pending-reorg-chip" title="次期定期機構改革案に ${pendingUnitCountMap[u.id]}件登録済み">📝改編予定(${pendingUnitCountMap[u.id]})</span>`
        : '';
      const entBadge = u.isEnterprise ? '<span class="enterprise-chip" title="地方公営企業（特別会計・独立採算）">🏭公営企業</span>' : '';
      const unitFiscalCnt = !u.isPlanned && Models.getFiscalStaffByUnit ? Models.getFiscalStaffByUnit(org, u.id).length : 0;
      const fiscalBadge = unitFiscalCnt > 0 ? `<span class="fiscal-unit-chip" title="定員外の会計年度任用職員 ${unitFiscalCnt}名所属">🕒臨${unitFiscalCnt}</span>` : '';

      const collapseBtn =
        children.length > 0 && u.parentId !== null
          ? `<button class="btn btn-sm" style="padding:0 4px; font-size:0.78rem;" data-action="toggle-collapse-unit" data-unit-id="${esc(u.id)}">${isCollapsed ? `▶(${children.length})` : '▼'}</button>`
          : '';

      const qClass = u.isPlanned ? '' : agg.quota > 0 && agg.headcount === 0 ? 'empty' : agg.headcount < agg.quota * 0.85 ? 'under' : '';

      return `
        <div>
          <div class="unit-node-card ${u.isPlanned ? 'planned-unit' : ''} ${isSel ? 'selected' : ''}" style="border-left-color:${meta.color};" data-action="select-unit" data-unit-id="${esc(u.id)}" ${u.isPlanned ? '' : `data-ctx-unit="${esc(u.id)}"`}>
            <div style="display:flex; align-items:center; gap:5px; flex-wrap:wrap;">
              ${collapseBtn}
              <span class="lvl-tag" style="background:${meta.color}; color:#fff;">${esc(u.unitType)}</span>
              <strong>${esc(u.name)}</strong>
              ${entBadge}
              ${fiscalBadge}
              ${plannedChip}
              ${pendingBadge}
              ${domChips}
            </div>
            <span class="quota-pill ${qClass}">${u.isPlanned ? `予定 定員${agg.quota}名` : `${agg.headcount}/${agg.quota}名`}</span>
          </div>
          ${
            children.length > 0 && !isCollapsed
              ? `<div class="tree-children">${children.map((c) => renderNode(c.id)).join('')}</div>`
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
              const jt = Data.JOB_TYPE_MAP[st.jobType];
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

    return `
      <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; margin-bottom:8px; flex-wrap:wrap;">
        <div style="display:flex; gap:5px; align-items:center;">
          <input type="text" class="form-input" id="org-tree-search" style="width:15rem; padding:0.25rem 0.55rem; font-size:0.88rem;" placeholder="🔍 部署名で検索..." value="${esc(uiState.orgTreeFilter)}">
          <button class="btn btn-sm" data-action="collapse-to-divisions" title="課・室まで表示して係を折りたたみます">課まで表示</button>
          <button class="btn btn-sm" data-action="expand-all-units">全係を展開</button>
        </div>
        <span style="font-size:0.84rem; color:#64748b;">💡 部署や職員を<strong>右クリック</strong>すると即座に操作メニューが開きます</span>
      </div>

      <div class="org-split-pane">
        <div class="org-tree-scroll">
          ${renderNode(org.rootUnitId)}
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
                <div style="color:#64748b;">直属 / 傘下計</div>
                <strong>${selAgg.directHeadcount}名 / 計${selAgg.headcount}名</strong>
              </div>
              <div style="background:#fff; border:1px solid #e2e8f0; border-radius:4px; padding:4px;" data-tip="${esc(Data.HELP_TOOLTIPS.unit_eff)}">
                <div style="color:#64748b;">部署実効効率</div>
                <strong>${selDiag.efficiencyPct || 100}%</strong>
              </div>
              <div style="background:#fff; border:1px solid #e2e8f0; border-radius:4px; padding:4px;" data-tip="上位の部長・課長による指揮統率補正です。課長や部長が空席だと100%未満に低下します。">
                <div style="color:#64748b;">管理職統率補正</div>
                <strong>${selDiag.commandPct || 100}%</strong>
              </div>
            </div>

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
            const fCards =
              fList.length === 0
                ? '<div style="font-size:0.82rem; color:#64748b; padding:4px 0;">所属する会計年度任用職員はいません。</div>'
                : fList
                    .map((fs) => {
                      const ft = (Models.FISCAL_TYPES && Models.FISCAL_TYPES[fs.fiscalType]) || { shortLabel: '1号パート', workHours: 29, color: '#0284c7' };
                      const jt = Data.JOB_TYPE_MAP[fs.jobType] || { clearLabel: '事務職' };
                      const w = Models.getFiscalStaffMonthlyWageFor ? Models.getFiscalStaffMonthlyWageFor(org, fs.fiscalType) : 25;
                      return `
                        <div style="border:1px solid #bae6fd; border-left:3px solid ${ft.color}; border-radius:5px; padding:4px 8px; background:#f0f9ff; display:flex; justify-content:space-between; align-items:center; gap:6px; margin-bottom:4px; font-size:0.84rem;">
                          <div>
                            <span class="lvl-tag" style="background:${ft.color}; color:#fff;">${esc(ft.shortLabel)} ${ft.workHours}h</span>
                            <strong>${esc(fs.name)}</strong>
                            <span style="color:#64748b;">(${fs.age}歳)</span>
                            <div style="font-size:0.76rem; color:#475569; margin-top:1px;">
                              ${esc(jt.clearLabel)} ｜ 報酬 ${esc(Data.formatMoney(w))}/月 ｜ 任期 〜${fs.termEndYear}年3月末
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
                      <button type="button" class="btn btn-sm" data-action="hire-fiscal-staff" data-domain-id="${esc(firstDom)}" data-unit-id="${esc(sel.id)}" data-fiscal-type="part_time" data-count="1" title="第1号（パート・週29h・報酬48%/処理力65%）をこの部署へ任用">＋1号パート</button>
                      <button type="button" class="btn btn-sm" data-action="hire-fiscal-staff" data-domain-id="${esc(firstDom)}" data-unit-id="${esc(sel.id)}" data-fiscal-type="full_time" data-count="1" title="第2号（フル・週38.75h・報酬72%/処理力90%）をこの部署へ任用">＋2号フル</button>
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
      formHtml = `
        <p class="hint-text">
          「<strong>${esc(unit.name)}（${esc(unit.unitType)}）</strong>」の直下に新部署を設置する案を登録します（定例消費：係・班 4Pt ／ 課・室 7Pt ／ 局・部 10Pt）。
        </p>
        <div style="display:grid; grid-template-columns:1fr 1fr 90px; gap:6px;">
          <div class="form-group">
            <label class="form-label">新設区分</label>
            <select class="form-select" id="reorg-create-type">${unitTypeOptions('係')}</select>
          </div>
          <div class="form-group">
            <label class="form-label">独自区分名（任意）</label>
            <input type="text" class="form-input" id="reorg-create-custom-type" placeholder="例: 特命チーム">
          </div>
          <div class="form-group">
            <label class="form-label">定員(名)</label>
            <input type="number" class="form-input" id="reorg-create-quota" value="5" min="0" max="30">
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

        formHtml = `
          <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">
            <div style="border:1px solid #cbd5e1; border-radius:6px; padding:7px; background:#f8fafc;">
              <strong style="color:#1d4ed8; font-size:0.88rem;">🅰️ 分割後A（存続・改称側）</strong>
              <input type="text" class="form-input" id="split-name-a" value="${esc(baseClean + '第一' + unit.unitType)}" style="margin:4px 0;">
              <div style="display:flex; gap:4px; margin-bottom:5px;">
                <select class="form-select" id="split-type-a">${unitTypeOptions(unit.unitType)}</select>
                <input type="number" class="form-input" id="split-quota-a" value="${qA}" min="1" max="30" style="width:70px;">
              </div>
              ${domainChecks('split-dom-a', domHalfA)}
            </div>

            <div style="border:1px solid #93c5fd; border-radius:6px; padding:7px; background:#eff6ff;">
              <strong style="color:#047857; font-size:0.88rem;">🅱️ 分割後B（分離新設側）</strong>
              <input type="text" class="form-input" id="split-name-b" value="${esc(baseClean + '第二' + unit.unitType)}" style="margin:4px 0;">
              <div style="display:flex; gap:4px; margin-bottom:5px;">
                <select class="form-select" id="split-type-b">${unitTypeOptions(unit.unitType)}</select>
                <input type="number" class="form-input" id="split-quota-b" value="${qB}" min="1" max="30" style="width:70px;">
              </div>
              ${domainChecks('split-dom-b', domHalfB)}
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
                        (ch, idx) =>
                          `<label class="domain-check-item"><input type="checkbox" name="split-move-child" value="${esc(ch.id)}" ${idx >= Math.ceil(childUnits.length / 2) ? 'checked' : ''}><span>${esc(ch.name)}</span></label>`
                      )
                      .join('')}
                  </div>
                </div>
              `
              : ''
          }
          <div class="form-group" style="margin-top:8px;">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; flex-wrap:wrap; margin-bottom:4px;">
              <label class="form-label" style="margin:0;">🅱️ 分割後B側の設置先（別組織への直接移管可）</label>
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
              maxHeight: 135
            })}
          </div>
          <input type="text" class="form-input" id="split-memo" placeholder="分割理由メモ（任意）" style="margin-bottom:8px;">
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
        formHtml = `
          ${renderVisualUnitPicker(org, { pickedId: uiState.pickedMoveParentId, excludeIds: exclude, includePlanned: true, actionName: 'pick-move-parent', maxHeight: 220 })}
          <input type="text" class="form-input" id="reorg-move-memo" placeholder="移管理由メモ（任意）" style="margin:8px 0;">
          <button class="btn btn-primary" data-action="exec-move-unit" ${!canEdit ? 'disabled' : ''}>📋 移管案を登録（定例 3Pt）</button>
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
          ${renderVisualUnitPicker(org, { pickedId: uiState.pickedMergeTargetId, excludeIds: exclude, disallowRoot: true, actionName: 'pick-merge-target', maxHeight: 190 })}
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
        <button class="btn btn-sm ${tab === 'move' ? 'btn-primary' : ''}" data-action="set-reorg-tab" data-tab="move" ${isPlanned ? 'disabled' : ''}>🔀 移管(3Pt)</button>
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
          例：全庁または特定部局のすべての<strong>「係」を「班」や「グループ」に一括改組</strong>する案を登録します（消費：規模に応じ 14〜35Pt）。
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
        <button class="btn btn-primary" data-action="exec-bulk-reorg" ${!canEdit ? 'disabled' : ''}>📋 一括改組案を定期改編に登録（14〜35Pt）</button>
      `;
    } else if (mode === 'rename_keyword') {
      bodyHtml = `
        <p class="hint-text">
          対象範囲内の部署名に含まれるキーワードを一括置換する案を登録します（例：「電算」→「デジタル」、「情報」→「DX」等／消費 14〜35Pt）。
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
        <button class="btn btn-primary" data-action="exec-bulk-reorg" ${!canEdit ? 'disabled' : ''}>📋 一括改称案を定期改編に登録（14〜35Pt）</button>
      `;
    } else {
      bodyHtml = `
        <p class="hint-text">
          対象範囲内のすべての実働部署（係・班など）の定員枠を一律増減査定する案を登録します（下限2名〜上限15名／消費 14〜35Pt）。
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
        <button class="btn btn-primary" data-action="exec-bulk-reorg" ${!canEdit ? 'disabled' : ''}>📋 一括定数査定案を定期改編に登録（14〜35Pt）</button>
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
  function renderJurisWindowBody(state, org) {
    if (!Juris) return '<div>所掌データが読み込まれていません。</div>';
    Juris.ensureJurisdictionState(state);

    const curPower = Juris.computePower(state, org);
    const basePower = typeof org.basePower === 'number' ? org.basePower : curPower;
    const powerDiff = curPower - basePower;
    const jFin = Juris.computeJurisdictionFinance(state, org);
    const powerPct = Math.round((jFin.powerMult - 1) * 1000) / 10;

    // 他機関との関係チップ
    const relPills = state.organizations
      .filter((o) => o.id !== org.id)
      .map((o) => {
        const rel = Math.round(Juris.getRelation(state, org.id, o.id));
        const cls = rel >= 70 ? 'good' : rel <= 45 ? 'bad' : '';
        const meta = Juris.TIER_META[o.tier];
        return `<span class="rel-pill ${cls}" data-tip="${esc(o.name)}との協力関係（0〜100）。高いほど業務移管に合意しやすく、上位機関との関係は歳入にも影響します。"><span class="tier-tag ${o.tier}">${meta.short}</span> ${esc(o.name)} <strong>🤝${rel}</strong></span>`;
      })
      .join('');

    // AI機関からの協議依頼
    const inbox = (state.juriInbox || []).filter((p) => p.toTier === org.tier);
    const inboxHtml =
      inbox.length > 0
        ? `
          <div class="inbox-box">
            <strong style="color:#92400e; font-size:0.86rem;">📨 他機関からの業務移管 協議依頼（${inbox.length}件）</strong>
            ${inbox
              .map((prop) => {
                const sub = Juris.SUB_MAP[prop.subId];
                const fromOrg = Juris.getOrgByTier(state, prop.fromTier);
                if (!sub || !fromOrg) return '';
                const remDays = Math.max(0, prop.expiresAt - state.totalDays);
                return `
                  <div class="inbox-item">
                    <div>
                      <span class="tier-tag ${prop.fromTier}">${Juris.TIER_META[prop.fromTier].short}</span>
                      <strong>${esc(fromOrg.name)}</strong> → <strong>「${esc(sub.name)}」</strong>
                      <span class="mini-pill purple">👑+${sub.power}</span>
                      ${prop.funded ? `<span class="mini-pill good">💰財源付 +${esc(Data.formatMoney(prop.grantAmount))}/月</span>` : '<span class="mini-pill danger">💸財源なし</span>'}
                      <span style="font-size:0.76rem; color:#64748b;">(あと${remDays}日)</span>
                    </div>
                    <div style="display:flex; gap:0.35rem;">
                      <button type="button" class="btn btn-sm btn-primary" data-action="answer-juris-proposal" data-proposal-id="${esc(prop.id)}" data-accept="1">✅ 受諾(0Pt)</button>
                      <button type="button" class="btn btn-sm btn-danger" data-action="answer-juris-proposal" data-proposal-id="${esc(prop.id)}" data-accept="0">❌ 拒否</button>
                    </div>
                  </div>
                `;
              })
              .join('')}
          </div>
        `
        : '';

    // 選択中の細目を確定
    if (!uiState.jurisSubId || !Juris.SUB_MAP[uiState.jurisSubId]) {
      const ownFirst = Juris.getOwnedSubs(state, org)[0];
      uiState.jurisSubId = ownFirst ? ownFirst.id : Juris.SUB_ITEMS[0].id;
    }

    // 16分野 × 4機関マトリクス
    const headerCols = Juris.TIERS.map((t) => {
      const o = Juris.getOrgByTier(state, t);
      const m = Juris.TIER_META[t];
      const pw = o ? Juris.computePower(state, o) : 0;
      const isAct = t === org.tier;
      return `<th class="${isAct ? 'active-col' : ''}"><span class="tier-tag ${t}">${m.short}</span> ${esc(m.label)} <span style="color:#7c3aed; font-size:0.75rem;">👑${pw}</span></th>`;
    }).join('');

    const jSearch = (uiState.jurisSearch || '').trim().toLowerCase();
    const jCat = uiState.jurisCatFilter || 'all';
    const catList = ['all', '総務・財政', '都市・防災', '保健・医療', '市民・福祉', '産業・未来'];
    const jurisFilterBar = `
      <div style="display:flex; justify-content:space-between; align-items:center; gap:0.4rem; margin-bottom:0.45rem; flex-wrap:wrap;">
        <div style="display:flex; gap:0.25rem; flex-wrap:wrap;">
          ${catList
            .map((cat) => `<button type="button" class="btn btn-sm ${jCat === cat ? 'btn-primary' : ''}" data-action="set-juris-cat" data-cat="${esc(cat)}">${cat === 'all' ? `全分野 (${Juris.SUB_ITEMS.length}細目)` : esc(cat)}</button>`)
            .join('')}
        </div>
        <input type="text" class="form-input" id="juris-search-input" style="max-width:14rem; padding:0.22rem 0.5rem; font-size:0.82rem;" placeholder="🔍 細目名で絞り込み..." value="${esc(uiState.jurisSearch)}">
      </div>
    `;

    const matrixRows = Data.DOMAINS.filter((d) => jCat === 'all' || d.category === jCat)
      .map((d) => {
      const subs = (Juris.SUBS_BY_DOMAIN[d.id] || []).filter(
        (sub) => !jSearch || sub.name.toLowerCase().indexOf(jSearch) !== -1 || d.name.toLowerCase().indexOf(jSearch) !== -1
      );
      if (jSearch && subs.length === 0) return '';
      const icon = Juris.DOMAIN_ICONS[d.id] || '📌';
      const cells = Juris.TIERS.map((t) => {
        const list = subs.filter((sub) => Juris.getOwnerTier(state, sub.id) === t);
        const chips = list
          .map((sub) => {
            const isSel = uiState.jurisSubId === sub.id;
            const isMine = t === org.tier;
            const pending = Juris.isSubPending(state, sub.id);
            const allowStr = sub.allowed.map((x) => Juris.TIER_META[x].short).join('・');
            return `
              <button type="button" class="juris-chip ${isMine ? 'mine' : ''} ${isSel ? 'selected' : ''} ${pending ? 'pending' : ''}" data-action="select-juris-sub" data-sub-id="${esc(sub.id)}" data-tip="業務量 ${sub.w.toFixed(2)} ／ 権限 ★${sub.power} ／ 移管可能先: ${allowStr}">
                <span>${esc(sub.name)}</span>
                <span class="juris-stars">★${sub.power}</span>
                ${pending ? '<span>📋</span>' : ''}
              </button>
            `;
          })
          .join('');
        return `<td class="${t === org.tier ? 'active-col' : ''}">${chips || '<span style="color:#cbd5e1;">—</span>'}</td>`;
      }).join('');
      return `<tr><td class="juris-domain-cell">${icon} ${esc(d.shortName)}</td>${cells}</tr>`;
    }).join('');

    // 右ペイン：選択細目の移管協議パネル
    const selSub = Juris.SUB_MAP[uiState.jurisSubId];
    const ownerTier = selSub ? Juris.getOwnerTier(state, selSub.id) : null;
    const ownerOrg = ownerTier ? Juris.getOrgByTier(state, ownerTier) : null;
    const domDef = selSub ? Data.DOMAIN_MAP[selSub.domainId] : null;
    const isPending = selSub ? Juris.isSubPending(state, selSub.id) : false;

    // 選択可能な移管先（自機関が関わる移管のみ）
    const candidateTiers = selSub
      ? selSub.allowed.filter((t) => t !== ownerTier && (ownerTier === org.tier || t === org.tier))
      : [];
    if (uiState.jurisTargetTier && candidateTiers.indexOf(uiState.jurisTargetTier) === -1) {
      uiState.jurisTargetTier = null;
    }
    if (!uiState.jurisTargetTier && candidateTiers.length > 0) {
      uiState.jurisTargetTier = candidateTiers[0];
    }

    let detailHtml = '';
    if (selSub && ownerOrg) {
      const targetBtns =
        candidateTiers.length > 0
          ? candidateTiers
              .map((t) => {
                const toO = Juris.getOrgByTier(state, t);
                const meta = Juris.TIER_META[t];
                const act = uiState.jurisTargetTier === t ? 'btn-primary' : '';
                const dir = ownerTier === org.tier ? 'へ移譲' : 'へ引き上げ';
                return `<button type="button" class="btn btn-sm ${act}" data-action="set-juris-target" data-tier="${esc(t)}"><span class="tier-tag ${t}">${meta.short}</span> ${esc(toO ? toO.name : meta.label)}${dir}</button>`;
              })
              .join('')
          : `<div style="font-size:0.8rem; color:#64748b;">※ 自機関（${esc(org.name)}）はこの業務の所掌範囲外です（可能先: ${selSub.allowed.map((x) => Juris.TIER_META[x].short).join('・')}）。</div>`;

      let negoHtml = '';
      if (isPending) {
        negoHtml = `<div style="margin-top:0.55rem; padding:0.45rem 0.6rem; background:#dbeafe; border-radius:0.36rem; color:#1e40af; font-weight:700; font-size:0.82rem;">📋 この業務は次期定期機構改革の改編案に予約済みです。</div>`;
      } else if (uiState.jurisTargetTier) {
        const ev = Juris.evaluateTransfer(state, org, selSub.id, uiState.jurisTargetTier, uiState.jurisFunded);
        if (ev.ok) {
          const barColor = ev.score >= 50 ? '#059669' : ev.canForce ? '#d97706' : '#dc2626';
          const factorsHtml = ev.factors
            .map((f) => `<span class="mini-pill ${f.v > 0 ? 'good' : 'danger'}">${esc(f.label)} ${f.v > 0 ? '+' : ''}${f.v}</span>`)
            .join(' ');
          const myCostDelta = ev.giving ? -ev.fromCost + ev.grantAmount : ev.toCost - ev.grantAmount;
          const nextInfo = Models.getNextReorgDateInfo(state.date, org);
          const canAct = !org.aiControlled;

          let actionBtn = '';
          if (!canAct) {
            actionBtn = `<button type="button" class="btn btn-sm" disabled>🤖 AI運営中のため操作不可</button>`;
          } else if (ev.accepted) {
            actionBtn = `<button type="button" class="btn btn-primary" style="width:100%;" data-action="propose-transfer" data-force="0">🤝 合意・改編案に登録（−${ev.cost}Pt ／ ${esc(nextInfo.shortLabel)}発令）</button>`;
          } else if (ev.canForce) {
            actionBtn = `<button type="button" class="btn btn-danger" style="width:100%;" data-action="propose-transfer" data-force="1">⚡ 法令で義務付け・強行（−${ev.forceCost}Pt ／ 関係−20）</button>`;
          } else {
            actionBtn = `<button type="button" class="btn" style="width:100%;" disabled>❌ 協議不調（スコア ${ev.score}/50・財源付与や関係改善が必要）</button>`;
          }

          negoHtml = `
            <div style="margin-top:0.55rem; padding-top:0.5rem; border-top:1px dashed #cbd5e1;">
              <div style="display:flex; justify-content:space-between; align-items:center; gap:0.4rem; margin-bottom:0.45rem;">
                <span style="font-weight:700; font-size:0.82rem;">財源（交付金）の扱い</span>
                <button type="button" class="btn btn-sm ${uiState.jurisFunded ? 'btn-primary' : ''}" data-action="toggle-juris-funded">
                  ${uiState.jurisFunded ? `💰 財源付き（${esc(Data.formatMoney(ev.grantAmount))}/月）` : '💸 財源なし（0円）'}
                </button>
              </div>

              <div style="display:flex; justify-content:space-between; align-items:center; font-size:0.82rem;">
                <strong>🤝 相手の合意スコア</strong>
                <strong style="color:${barColor}; font-size:0.95rem;">${ev.score} / 100 <span style="font-size:0.76rem; color:#64748b;">(合意ライン 50)</span></strong>
              </div>
              <div class="score-gauge-track">
                <div class="score-gauge-fill" style="width:${ev.score}%; background:${barColor};"></div>
                <div class="score-gauge-threshold"></div>
              </div>
              <div style="display:flex; flex-wrap:wrap; gap:0.25rem; margin:0.35rem 0 0.55rem 0;">${factorsHtml}</div>

              <div style="display:grid; grid-template-columns:1fr 1fr; gap:0.35rem; margin-bottom:0.6rem; font-size:0.8rem;">
                <div style="background:#fff; border:1px solid #e2e8f0; border-radius:0.32rem; padding:0.32rem 0.48rem;">
                  <div style="color:#64748b; font-size:0.74rem;">自機関の権限変化</div>
                  <strong style="color:${ev.powerDelta > 0 ? '#7c3aed' : '#b45309'};">👑 ${ev.powerDelta > 0 ? '+' : ''}${ev.powerDelta}</strong>
                </div>
                <div style="background:#fff; border:1px solid #e2e8f0; border-radius:0.32rem; padding:0.32rem 0.48rem;">
                  <div style="color:#64748b; font-size:0.74rem;">自機関の月次収支変化</div>
                  <strong style="color:${myCostDelta <= 0 ? '#059669' : '#dc2626'};">${myCostDelta <= 0 ? '+' : '−'}${esc(Data.formatMoney(Math.abs(myCostDelta)))}/月</strong>
                </div>
              </div>

              ${actionBtn}
            </div>
          `;
        }
      }

      detailHtml = `
        <div class="juris-detail-card">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:0.4rem;">
            <span class="mini-pill">${Juris.DOMAIN_ICONS[selSub.domainId] || ''} ${esc(domDef ? domDef.shortName : '')}</span>
            <span class="mini-pill purple">👑 権限 ★${selSub.power}</span>
          </div>
          <div style="font-size:1.02rem; font-weight:800; color:#0f172a; margin:0.32rem 0;">${esc(selSub.name)}</div>
          <div style="display:flex; flex-wrap:wrap; gap:0.35rem; font-size:0.8rem; margin-bottom:0.55rem;">
            <span class="mini-pill">現所掌: <span class="tier-tag ${ownerTier}" style="margin-left:0.2rem;">${Juris.TIER_META[ownerTier].short}</span> ${esc(ownerOrg.name)}</span>
            <span class="mini-pill">業務量 ${selSub.w.toFixed(2)}</span>
            <span class="mini-pill">事業費 ${esc(Data.formatMoney(Juris.subMonthlyCost(ownerOrg, selSub)))}/月</span>
          </div>
          <div style="font-weight:700; font-size:0.8rem; color:#334155; margin-bottom:0.3rem;">移管先を選択</div>
          <div style="display:flex; flex-wrap:wrap; gap:0.35rem;">${targetBtns}</div>
          ${negoHtml}
        </div>
      `;
    }

    return `
      <div class="juris-topbar">
        <div style="display:flex; align-items:center; gap:0.55rem; flex-wrap:wrap;">
          <strong style="font-size:0.95rem;"><span class="tier-tag ${org.tier}">${Juris.TIER_META[org.tier].short}</span> ${esc(org.name)}</strong>
          <span class="mini-pill purple" data-tip="${esc(Data.HELP_TOOLTIPS.kpi_power || '')}">👑 権限 ${curPower}（基準${basePower} / ${powerDiff >= 0 ? '+' : ''}${powerDiff}・歳入 ${powerPct >= 0 ? '+' : ''}${powerPct}%）</span>
        </div>
        <div class="rel-pill-row">${relPills}</div>
      </div>
      <div class="hint-text">業務細目をクリックして移管・引き上げを協議できます。財源付きなら合意しやすく、業務を抱え込むほど権限👑が増して歳入と影響力が強まります。</div>
      ${inboxHtml}
      ${jurisFilterBar}
      <div class="juris-layout">
        <div class="juris-matrix-wrap">
          <table class="juris-matrix">
            <thead>
              <tr><th>分野</th>${headerCols}</tr>
            </thead>
            <tbody>${matrixRows}</tbody>
          </table>
        </div>
        <div>${detailHtml}</div>
      </div>
    `;
  }

  // ====== [3.8] 議会・予算・選挙ウィンドウ（国会・県議会・市議会・理事会） ======
  function renderParliamentWindowBody(state, org) {
    if (!Parliament) return '<div>議会モジュールが読み込まれていません。</div>';
    Models.ensureOrgReorgState(org);
    const parl = Parliament.ensureParliamentState(state, org);
    const ev = Parliament.evaluateBudgetBill(state, org, parl.draftBudget);
    const bc = org.budgetConstraints || Parliament.computeBudgetConstraints(state, org);
    const canEdit = !org.aiControlled;
    const fy = state.date.month >= 1 && state.date.month <= 3 ? state.date.year : state.date.year;
    const isApproved = !parl.provisionalMode && parl.budgetApprovedYear >= fy;

    const statusBadge = parl.provisionalMode
      ? '<span class="mini-pill danger">🚨 暫定予算中（事業費 −12%）</span>'
      : isApproved
      ? `<span class="mini-pill good">✅ ${fy}年度 予算承認済</span>`
      : `<span class="mini-pill warn">📋 ${fy}年度 予算未承認（3月末期限）</span>`;

    const draftRowsHtml = Parliament.BUDGET_GROUPS.map((bg) => {
      const curVal = parl.draftBudget[bg.key] || bg.basePct;
      const approvedVal = (org.budgetPolicy && org.budgetPolicy[bg.key]) || bg.basePct;
      const g = bc.groups[bg.id];
      const reqPct = g ? g.requiredPct : bg.basePct;
      const ratio = Math.round(((curVal * bc.execMult) / Math.max(8, reqPct)) * 100);
      const col = ratio < 96 ? '#dc2626' : ratio >= 100 ? '#059669' : '#d97706';
      const fillW = Math.min(100, Math.round((curVal / Math.max(1, reqPct * 1.25)) * 100));
      return `
        <div style="border:1px solid ${ratio < 96 ? '#fca5a5' : '#e2e8f0'}; border-radius:0.42rem; padding:0.5rem 0.6rem; margin-bottom:0.48rem; background:#f8fafc;">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:0.4rem;">
            <strong style="font-size:0.86rem;">${bg.icon} ${esc(bg.label)}</strong>
            <div style="display:flex; align-items:center; gap:0.28rem;">
              <button type="button" class="btn btn-sm" data-action="adj-draft-budget" data-key="${esc(bg.key)}" data-delta="-2" ${!canEdit ? 'disabled' : ''}>−2%</button>
              <strong style="min-width:2.8rem; text-align:center; font-size:0.95rem; color:${col};">${curVal}%</strong>
              <button type="button" class="btn btn-sm" data-action="adj-draft-budget" data-key="${esc(bg.key)}" data-delta="2" ${!canEdit ? 'disabled' : ''}>＋2%</button>
            </div>
          </div>
          <div class="progress-track" style="height:0.36rem; margin:0.3rem 0;">
            <div class="progress-fill" style="width:${fillW}%; background:${col};"></div>
            <div style="position:absolute; top:0; bottom:0; left:80%; width:2px; background:#0f172a;"></div>
          </div>
          <div style="display:flex; justify-content:space-between; font-size:0.75rem; color:#64748b;">
            <span>現行承認 ${approvedVal}% ／ 必要目安 ${reqPct}%</span>
            <strong style="color:${col};">${ratio < 96 ? `💸予算不足(${ratio}%)` : `充足見込 ${ratio}%`}</strong>
          </div>
        </div>
      `;
    }).join('');

    const partyRowsHtml = ev.partyVotes
      .map((pv) => {
        const def = Parliament.PARTY_MAP[pv.id];
        const reasonPills = pv.reasons
          .map((r) => `<span class="mini-pill ${r.v > 0 ? 'good' : 'danger'}">${esc(r.label)} ${r.v > 0 ? '+' : ''}${r.v}</span>`)
          .join(' ');
        const canLobby = canEdit && pv.lobbyBonus < 32 && org.reorgPoints >= Parliament.LOBBY_COST;
        return `
          <div class="party-row" style="border-left-color:${pv.color};" data-tip="${esc(def ? def.focusDesc : '')}">
            <div class="party-row-top">
              <div>
                <span>${pv.icon}</span>
                <strong>${esc(pv.name)}</strong>
                <span class="mini-pill">${pv.seats}${esc(parl.unitLabel)}</span>
                <span class="mini-pill" style="background:#eef2ff; color:#3730a3;">${esc(pv.shortTag)}</span>
              </div>
              <div style="display:flex; align-items:center; gap:0.3rem;">
                <span class="mini-pill ${pv.support ? 'good' : 'danger'}">${pv.support ? '⭕ 賛成' : '❌ 反対'} (${pv.score})</span>
                <button type="button" class="btn btn-sm" data-action="lobby-party" data-party-id="${esc(pv.id)}" ${!canLobby ? 'disabled' : ''} title="行革${Parliament.LOBBY_COST}Ptで今会期の賛成傾向を+16します">🤝 根回し(${Parliament.LOBBY_COST}Pt)</button>
              </div>
            </div>
            ${reasonPills ? `<div style="display:flex; flex-wrap:wrap; gap:0.22rem; margin-top:0.28rem;">${reasonPills}</div>` : ''}
          </div>
        `;
      })
      .join('');

    const projBal = ev.projectedFin.balance || 0;
    const projPR = ev.projectedFin.personnelRatioPct || 18;
    const electionRows = (parl.electionHistory || [])
      .map((h) => `<div style="font-size:0.8rem; padding:0.22rem 0; border-bottom:1px dashed #e2e8f0;"><strong>${h.year}年${h.month}月</strong>：${esc(h.summary)}</div>`)
      .join('');

    return `
      <div class="parl-topbar">
        <div style="display:flex; align-items:center; gap:0.5rem; flex-wrap:wrap;">
          <strong style="font-size:1rem;">🏛️ ${esc(org.name)} ${esc(parl.assemblyName)}</strong>
          ${statusBadge}
        </div>
        <div style="display:flex; align-items:center; gap:0.4rem; flex-wrap:wrap; font-size:0.82rem;">
          <span class="mini-pill">定数 ${parl.totalSeats}${esc(parl.unitLabel)}（過半数 ${ev.majority}）</span>
          <span class="mini-pill purple">🗳️ 次回改選 ${parl.nextElectionYear}年${parl.nextElectionMonth}月</span>
        </div>
      </div>

      <div class="hint-text">各政党・会派は重視する予算が異なります。事業費を削ると「人はいるが金がない」予算制約がかかり、増やしすぎると赤字で財政規律派が反対します。毎年3月末までに過半数で予算を成立させてください。</div>

      <div class="parl-layout">
        <div class="parl-card">
          <strong style="font-size:0.9rem; display:block; margin-bottom:0.45rem;">📝 予算案編成（歳入に対する事業費配分）</strong>
          ${draftRowsHtml}

          <div style="display:grid; grid-template-columns:1fr 1fr; gap:0.4rem; margin:0.55rem 0; font-size:0.8rem;">
            <div style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:0.35rem; padding:0.36rem 0.5rem;">
              <div style="color:#64748b; font-size:0.74rem;">予算案の月次収支見込</div>
              <strong style="color:${projBal >= 0 ? '#059669' : '#dc2626'};">${projBal >= 0 ? '+' : ''}${esc(Data.formatMoney(projBal))}/月</strong>
            </div>
            <div style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:0.35rem; padding:0.36rem 0.5rem;">
              <div style="color:#64748b; font-size:0.74rem;">人件費率 ／ 事業費計</div>
              <strong style="color:${projPR > 22 ? '#dc2626' : '#0f172a'};">${projPR}% ／ 計${ev.totalProjPct}%</strong>
            </div>
          </div>

          <button type="button" class="btn ${ev.passed ? 'btn-primary' : 'btn-danger'}" style="width:100%; padding:0.5rem;" data-action="submit-budget-vote" ${!canEdit ? 'disabled' : ''}>
            🗳️ ${esc(parl.assemblyName)}で予算案を採決（賛成 ${ev.yesSeats} ／ 過半数 ${ev.majority}）
          </button>
        </div>

        <div class="parl-card">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:0.25rem;">
            <strong style="font-size:0.9rem;">🪑 議席構成 ＆ 賛否見込み</strong>
            <span style="font-size:0.78rem; color:#64748b;">保有 ⚡${org.reorgPoints}Pt</span>
          </div>
          ${Parliament.renderParliamentArcSvg(parl, ev)}
          <div class="parl-scroll" style="max-height:20rem; overflow-y:auto; margin-top:0.4rem;">
            ${partyRowsHtml}
          </div>
          <details class="game-details">
            <summary><span>🗳️ 選挙・改選履歴</span><span style="font-size:0.74rem; color:#64748b;">${(parl.electionHistory || []).length}件</span></summary>
            <div class="game-details-body">${electionRows || '履歴なし'}</div>
          </details>
        </div>
      </div>
    `;
  }

  // ====== [4] 需要・時事分析ウィンドウ（ゲーム風17タイル ＋ 所掌細目 ＋ 予算制約 ＋ 折りたたみ内訳） ======
  function renderDemandBreakdownPanel(state, org, domainId) {
    if (!domainId) return '';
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

    return `
      <div class="breakdown-panel">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:0.4rem; flex-wrap:wrap;">
          <div style="display:flex; align-items:center; gap:0.45rem; flex-wrap:wrap;">
            <strong style="font-size:0.95rem; color:#0f172a;">${icon} ${esc(domDef.name)}</strong>
            <span class="mini-pill ${st.fulfillment >= 98 ? 'good' : st.fulfillment >= 80 ? 'warn' : 'danger'}">充足 ${st.fulfillment}%</span>
            <span class="mini-pill">処理 ${st.capacity.toLocaleString()} ／ 需要 ${st.demand.toLocaleString()}</span>
          </div>
          <div style="display:flex; gap:0.3rem; flex-wrap:wrap;">
            <button type="button" class="btn btn-sm" data-action="hire-fiscal-staff" data-domain-id="${esc(domainId)}" data-fiscal-type="part_time" data-count="1" ${org.aiControlled ? 'disabled' : ''} title="第1号(パート・29h・48%報酬/65%出力)">🕒+1号</button><button type="button" class="btn btn-sm" data-action="hire-fiscal-staff" data-domain-id="${esc(domainId)}" data-fiscal-type="full_time" data-count="1" ${org.aiControlled ? 'disabled' : ''} title="第2号(フル・38.75h・72%報酬/90%出力)">🕒+2号</button>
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
      ${renderDemandBreakdownPanel(state, org, uiState.selectedDemandDomainId)}
    `;
  }

  // ====== [5] 予算配分・統計グラフウィンドウ ======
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
          const jt = Data.JOB_TYPE_MAP[st.jobType];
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

      body = `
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

      const rows = pageItems
        .map((st) => {
          const pos = posMap[st.positionId] || { name: '職員', grade: 1 };
          const jt = Data.JOB_TYPE_MAP[st.jobType];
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
          <select class="form-select" id="ledger-job-select" style="max-width:12rem;">
            <option value="all">全専門職種</option>
            ${Data.JOB_TYPES.map((j) => `<option value="${esc(j.id)}" ${uiState.ledgerJob === j.id ? 'selected' : ''}>${esc(j.name)}</option>`).join('')}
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
      const wagePart = Models.getFiscalStaffMonthlyWageFor(org, 'part_time');
      const wageFull = Models.getFiscalStaffMonthlyWageFor(org, 'full_time');
      const totalMonthlyWage = partCnt * wagePart + fullCnt * wageFull;
      const autoOn = Boolean(org.automation && org.automation.autoFiscalHire);
      const renewOn = Boolean(org.automation && org.automation.autoFiscalRenew);
      const autoType = (org.automation && org.automation.autoFiscalType) || 'part_time';
      const trigPct = (org.automation && org.automation.fiscalTriggerPct) || 88;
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
                <button type="button" class="btn btn-sm btn-primary" data-action="hire-fiscal-staff" data-domain-id="${esc(d.id)}" data-fiscal-type="part_time" data-count="1" ${!canEdit || curTotal >= cap ? 'disabled' : ''}>+1号</button>
                <button type="button" class="btn btn-sm" style="background:#0d9488; color:#fff; border-color:#0f766e;" data-action="hire-fiscal-staff" data-domain-id="${esc(d.id)}" data-fiscal-type="full_time" data-count="1" ${!canEdit || curTotal >= cap ? 'disabled' : ''}>+2号</button>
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
              <span style="color:#475569; margin-left:6px;">計 ${esc(Data.formatMoney(totalMonthlyWage))}/月（1号パート ${partCnt}名 / 2号フル ${fullCnt}名）</span>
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
            <span class="mini-pill" style="background:#e0f2fe; color:#0369a1;">第1号(パート・週29h)：報酬 ${esc(Data.formatMoney(wagePart))}/月（正職員比48%）／ 処理力 65%</span>
            <span class="mini-pill" style="background:#ccfbf1; color:#115e59;">第2号(フル・週38.75h)：報酬 ${esc(Data.formatMoney(wageFull))}/月（正職員比72%）／ 処理力 90%</span>
          </div>
          <div class="hint-text">各職員は実名で担当係に配属され、組織図の部署パネルから個別に確認・解除できます。第1号・第2号を継続任用することで正職員より人件費を抑える運用も可能です。</div>
        </div>
        <table class="data-table">
          <thead><tr><th>行政分野</th><th>充足率</th><th>任用中（1号・2号・出力）</th><th>任用・解除（0Pt）</th></tr></thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      `;
    } else {
      body = `
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-bottom:8px;">
          <div class="form-group">
            <label class="form-label">採用する専門職種（経験者・有資格枠）</label>
            <select class="form-select" id="rec-job-select">
              ${Data.JOB_TYPES.map((j) => `<option value="${esc(j.id)}">${esc(j.name)}</option>`).join('')}
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">採用人数（1〜30名）</label>
            <input type="number" class="form-input" id="rec-count-input" value="4" min="1" max="30">
          </div>
        </div>
        <label class="form-label">初期配属先（未選択なら自動適材配属）</label>
        ${renderVisualUnitPicker(org, { pickedId: uiState.recruitDestUnitId || '__idle__', includeIdle: true, actionName: 'pick-recruit-dest', maxHeight: 205 })}
        <div style="margin-top:8px;">
          <button class="btn btn-primary" data-action="exec-emergency-recruit" ${!canEdit ? 'disabled' : ''}>🎓 経験者・専門職の中途採用を実施</button>
        </div>
      `;
    }

    return `
      <div class="sub-tabs" style="justify-content:space-between; align-items:center;">
        <div style="display:flex; gap:5px; flex-wrap:wrap;">
          <button class="btn btn-sm ${sub === 'board' ? 'btn-primary' : ''}" data-action="set-hr-sub" data-sub="board">🔀 直感2ペイン異動ボード</button>
          <button class="btn btn-sm ${sub === 'ledger' ? 'btn-primary' : ''}" data-action="set-hr-sub" data-sub="ledger">📋 全庁職員名簿 (${org.staff.length.toLocaleString()}名)</button>
          <button class="btn btn-sm ${sub === 'fiscal' ? 'btn-primary' : ''}" data-action="set-hr-sub" data-sub="fiscal">🕒 会計年度任用 (${(org.fiscalStaff || []).length}名)</button>
          <button class="btn btn-sm ${sub === 'recruit' ? 'btn-primary' : ''}" data-action="set-hr-sub" data-sub="recruit">🎓 経験者中途採用</button>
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
    const jt = Data.JOB_TYPE_MAP[st.jobType];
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
    const canEdit = !org.aiControlled;
    const auto = org.automation || {};
    const curYear = state.date.year;

    const autoItems = [
      { key: 'autoStaffAssign', title: '① 職員配置・欠員補充の自動化（管理職は部・課へ、係員は係へ自動配置）', desc: 'ONにすると、組織改編や採用時に階層ルールを守って自動で適材配置します。手動固定したい職員は名刺の「📌専任固定」でロックできます。' },
      { key: 'autoAnnualRecruit', title: '② 毎年4月1日の新卒採用数 自動算定', desc: '定年退職者数と定員の空きから毎春の新卒採用数を自動調整します。' },
      { key: 'autoPromote', title: '③ 年次昇任の自動発令（採用区分の上級・中級・初級スピード反映）', desc: '勤続年数に応じて自動昇任し、5級（課長補佐）以上に昇格した職員は自動的に係から上位の課・部ポストへ異動します。' },
      { key: 'autoQuotaTune', title: '④ 繁忙係の定員枠 自動微調整（3〜7名の範囲で調整）', desc: '極端に忙しい単一業務係の定員を総務課が四半期ごとに微調整します。' },
      { key: 'autoFiscalHire', title: '⑤ 繁忙期の会計年度任用職員（定員外）自動任用', desc: '時事イベントや人員不足（充足率88%未満など）が発生した分野へ定員外の会計年度任用職員を自動配置します。' },
      { key: 'autoFiscalRenew', title: '⑥ 会計年度任用職員の年度継続再任用（人件費抑制運用）', desc: 'ONにすると毎年4月1日に任期満了せず自動再任用します。1号パート/2号フルを継続活用して正職員より人件費を低く抑えられます。' }
    ];

    return `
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

      <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px; margin:10px 0;">
        <div style="border:1px solid #cbd5e1; border-radius:5px; padding:8px;">
          <strong style="font-size:0.92rem;">💴 職員給与水準（基準100%）</strong>
          <div style="display:flex; align-items:center; gap:6px; margin-top:6px;">
            <button class="btn btn-sm" data-action="adj-salary" data-delta="-5" ${!canEdit ? 'disabled' : ''}>-5%</button>
            <button class="btn btn-sm" data-action="adj-salary" data-delta="-1" ${!canEdit ? 'disabled' : ''}>-1%</button>
            <strong style="flex:1; text-align:center; font-size:1.14rem; color:#1d4ed8;">${org.hrPolicy.salaryIndex}%</strong>
            <button class="btn btn-sm" data-action="adj-salary" data-delta="1" ${!canEdit ? 'disabled' : ''}>+1%</button>
            <button class="btn btn-sm" data-action="adj-salary" data-delta="5" ${!canEdit ? 'disabled' : ''}>+5%</button>
          </div>
        </div>
        <div style="border:1px solid #cbd5e1; border-radius:5px; padding:8px;">
          <strong style="font-size:0.92rem;">🌸 来春の新卒採用予定数</strong>
          <div style="display:flex; align-items:center; gap:6px; margin-top:6px;">
            <button class="btn btn-sm" data-action="adj-recruit" data-delta="-5" ${!canEdit || auto.autoAnnualRecruit ? 'disabled' : ''}>-5</button>
            <strong style="flex:1; text-align:center; font-size:1.06rem;">${org.hrPolicy.annualRecruitCount}名 ${auto.autoAnnualRecruit ? '(自動)' : ''}</strong>
            <button class="btn btn-sm" data-action="adj-recruit" data-delta="5" ${!canEdit || auto.autoAnnualRecruit ? 'disabled' : ''}>+5</button>
          </div>
        </div>
      </div>

      <strong style="font-size:0.95rem; display:block; margin-bottom:5px;">🏥 福利厚生・職場環境・庁内DX制度</strong>
      ${Data.WELFARE_POLICIES.map((p) => {
        const unlocked = curYear >= p.minYear;
        const isOn = Boolean(org.hrPolicy.welfare[p.id]) && unlocked;
        return `
          <div style="border:1px solid ${isOn ? '#3b82f6' : '#cbd5e1'}; background:${isOn ? '#f8fbff' : unlocked ? '#fff' : '#f1f5f9'}; border-radius:5px; padding:6px 9px; display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:5px; font-size:0.88rem;">
            <div><strong>${esc(p.name)}</strong><div style="font-size:0.84rem; color:#475569;">${unlocked ? esc(p.desc) : `🔒 ${p.minYear}年以降解禁`}</div></div>
            <button class="btn btn-sm ${isOn ? 'btn-primary' : ''}" data-action="toggle-welfare" data-welfare-id="${esc(p.id)}" ${!canEdit || !unlocked ? 'disabled' : ''}>${isOn ? '✓ 導入中' : '導入'}</button>
          </div>
        `;
      }).join('')}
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

  // [9] 用語・パラメータ早見ガイドウィンドウ
  function renderHelpWindowBody() {
    return `
      <div style="font-size:0.92rem; line-height:1.65; color:#1e293b;">
        <h4 style="margin:0 0 0.4rem 0; color:#1d4ed8;">🖱️ 便利な基本操作（右クリック・マルチウィンドウ・高解像度対応）</h4>
        <ul style="margin:0 0 0.85rem 0; padding-left:1.3rem;">
          <li><strong>右クリックメニュー</strong>：組織図の部署、職員名、需要テーブルの行、背景のどこでも右クリックで即座に操作できます。</li>
          <li><strong>速度ショートカット</strong>：<code>Space</code>（停止/再開）、<code>0</code>（停止）、<code>1</code>（1x）、<code>2</code>（2x）、<code>3</code>または<code>4</code>（4x）。</li>
          <li><strong>WQHDなど広画面向け表示</strong>：画面解像度に合わせて文字サイズが自動最適化されます。右上の<strong>「A- / 100% / A+」</strong>で好みの倍率へ微調整でき、ドック右の<strong>「📐 ワイド3列」</strong>で組織図・需要・予算統計を横3列フル高さに整頓できます。</li>
        </ul>

        <h4 style="margin:0 0 0.4rem 0; color:#1d4ed8;">✨ v0.7 の新機能（会計年度任用・現状提案・分割移管・細目133種）</h4>
        <ul style="margin:0 0 0.85rem 0; padding-left:1.3rem;">
          <li><strong>定例改編のポイント減額</strong>：4月（・10月）定例改編のコストを約半減（係新設4Pt・編集2Pt・分割5Pt等）。臨時即時発令は+100%割増になります。</li>
          <li><strong>分割＋別組織への直接移管</strong>：2分割エディタでB側の設置先に別の課・部・予定部署を指定できます。</li>
          <li><strong>💡 現状提案機能</strong>：改編ウィンドウの「💡 現状提案」タブから、過密・不足・庶務滞り・余剰に合わせたおすすめ改編案をワンクリック採用できます。</li>
          <li><strong>🕒 会計年度任用職員（定員外）</strong>：繁忙期や時事イベント時に行革Pt不要で即日任用可能（年度末満了）。自動任用ONで人手不足の分野へ自動配置・回復後自動解除できます。</li>
          <li><strong>所掌細目133項目＆ランダム開始</strong>：所掌・権限マップが133項目へ拡充（検索・カテゴリ絞込対応）。新規開始時に省庁名・係名・組織構造が毎回変化します。</li>
        </ul>

        <h4 style="margin:0 0 0.4rem 0; color:#1d4ed8;">🏛️ 議会・選挙・予算制約 ＆ 庶務経理（v0.6）</h4>
        <ul style="margin:0 0 0.85rem 0; padding-left:1.3rem;">
          <li><strong>予算制約ジレンマ</strong>：公共事業・社会保障・産業DXの配分予算が不足すると、職員が足りていても処理力が予算上限で頭打ち（<code>💸予算</code>）になり、DX効率化も伸びません。</li>
          <li><strong>議会と定期選挙</strong>：予算変更には国会・県議会・市議会・理事会の過半数承認が必要です（3月末までに未承認だと暫定予算 −12%）。4年ごと（公社は2年ごと）の選挙で、不足分野や財政状況に応じて5政党の議席が変動します。</li>
          <li><strong>庶務・契約・経理（集中 vs 分散）</strong>：管理部門（総務・官房等）に集約すると庶務効率 <strong>+18%</strong>、事業部局へ分散配置するとその部局の事業係に <strong>+7%</strong> の支援効果が付きます。</li>
          <li><strong>連鎖改編</strong>：新設・2分割の予定部署が組織図に <code>🆕新設予定</code> として表示され、そのまま傘下に課や係を連続予約できます。</li>
        </ul>

        <h4 style="margin:0 0 0.4rem 0; color:#1d4ed8;">🗺️ 所掌・権限マップと業務移管（v0.5）</h4>
        <ul style="margin:0 0 0.85rem 0; padding-left:1.3rem;">
          <li><strong>業務細目の役割分担</strong>：16分野それぞれに4つの業務細目があり、国・県・市・公社のいずれかが所掌しています。</li>
          <li><strong>業務移管・権限移譲</strong>：やりたくない／経費を抑えたい業務は下位機関へ移管でき、逆に他機関の業務を引き上げることもできます。<strong>財源（交付金）</strong>を付けると合意しやすく、財源なしの押し付けは関係が悪化します。上位機関なら追加Ptで「法令による義務付け（強行）」も可能です。</li>
          <li><strong>権限👑のメリット</strong>：業務を抱え込むと経費と需要が増えますが、権限が増して歳入（補助金配分・許認可）と交渉影響力が強まります。</li>
        </ul>

        <h4 style="margin:0 0 0.4rem 0; color:#1d4ed8;">⚡ 行革ポイント（改編Pt）と 4月定期機構改革（一斉改編）</h4>
        <ul style="margin:0 0 0.85rem 0; padding-left:1.3rem;">
          <li><strong>行革ポイントの消費と回復</strong>：新設・改定・2分割・移管・統合・廃止・一括改編には行革ポイントが必要です。毎月1日に自動回復し、世間の不満度が低く総務部門（予算・人事・法務）が充実しているほど多く回復します。</li>
          <li><strong>定期機構改革での一斉発令</strong>：作成した改編案は「次期定期機構改革案」に蓄積され、<strong>毎年4月1日</strong>（年2回設定時は4月・10月1日）にまとめて一斉発令されます。発令前なら何度でも取り消し（ポイント全額返還）が可能です。</li>
          <li><strong>緊急時の臨時即時発令</strong>：災害・感染症などで4月まで待てない場合は、追加コスト（+50%）を支払って「⚡ 臨時即時一斉発令」することも可能です（定期発令日当日は追加コスト0）。</li>
        </ul>

        <h4 style="margin:0 0 0.4rem 0; color:#1d4ed8;">📊 需要・処理力の算出根拠と時事イベント</h4>
        <ul style="margin:0 0 0.85rem 0; padding-left:1.3rem;">
          <li><strong>算出内訳の確認</strong>：「📊 需要・時事」ウィンドウで<strong>各行政分野の行をクリック</strong>すると、需要の計算式（基礎需要×機関比重×時代係数×規模×時事補正）と、処理力の担当係別内訳・全庁補正が一目で確認できます。</li>
          <li><strong>段階的な時事推移</strong>：時事イベントはおおむね1年〜1年半に1回のペースで発生し、<strong>「立ち上がり期 ↗」→「ピーク期 ━」→「収束期 ↘」</strong>と滑らかに推移します。</li>
        </ul>

        <h4 style="margin:0 0 0.4rem 0; color:#1d4ed8;">🏛️ リアルな組織階層と管理職・係のルール</h4>
        <ul style="margin:0 0 0.85rem 0; padding-left:1.3rem;">
          <li><strong>1係の適正人数は 4〜6名（最大7名）</strong>：1つの係に8人以上詰め込むと過密で効率が落ちます。忙しい時は「係の新設」または「✂️ 第一係・第二係への2分割」を次期改編案に組み込みましょう。</li>
          <li><strong>管理職の配置場所</strong>：5級以上（課長補佐・課長・参事・部長・局長）は係ではなく<strong>「課・室・部・局」に直接配置</strong>され、傘下の全係の効率を統率ブーストします（空席だと決裁停滞ペナルティが発生します）。</li>
        </ul>

        <h4 style="margin:0 0 0.4rem 0; color:#1d4ed8;">💰 公会計予算と公共事業費・人件費率</h4>
        <ul style="margin:0; padding-left:1.3rem;">
          <li>歳出予算は<strong>「社会保障・医療扶助費」「公共事業・防災整備費」「産業・環境・DX事業費」「人件費」「公債・施設維持費」</strong>で構成されます。</li>
          <li>「📈 予算配分・統計」ウィンドウで公共事業費などの割合を増やすと該当分野の処理力が上がります。人件費率は <strong>15〜22%前後</strong> が健全で、増員しすぎて25%を超えると財政硬直化を招きます。</li>
        </ul>
      </div>
    `;
  }

  function renderSaveLoadWindowBody(app) {
    const isExeHost = Boolean(app.hasLocalDiskApi);
    const diskRows = (uiState.diskSaves || [])
      .map(
        (f) => `
          <div style="display:flex; justify-content:space-between; align-items:center; padding:5px 8px; border-bottom:1px solid #e2e8f0; font-size:0.9rem;">
            <div><strong>📄 ${esc(f.name)}</strong> <span style="color:#64748b; font-size:0.82rem;">${esc(f.updated || '')}</span></div>
            <button class="btn btn-sm btn-primary" data-action="load-disk-slot" data-slot="${esc(f.name)}">読込</button>
          </div>
        `
      )
      .join('');

    return `
      <div style="background:${isExeHost ? '#ecfdf5' : '#f8fafc'}; border:1px solid ${isExeHost ? '#6ee7b7' : '#cbd5e1'}; border-radius:6px; padding:8px 10px; margin-bottom:10px; font-size:0.86rem;">
        ${
          isExeHost
            ? '💻 <strong>実行ファイル（庁舎の系譜.exe）で稼働中：</strong> フォルダ内の <code>saves/</code> に直接保存されるため、GitHub同期やフォルダ移動で別PCでもそのまま再開できます。'
            : '🌐 <strong>ブラウザモード：</strong> クイック保存またはJSONファイル書き出し・読込を利用できます。'
        }
      </div>
      ${
        isExeHost
          ? `
            <div class="form-group">
              <label class="form-label">💾 ローカル <code>saves/</code> へ保存</label>
              <div style="display:flex; gap:6px;">
                <input type="text" class="form-input" id="disk-save-name" value="slot1">
                <button class="btn btn-primary" data-action="save-disk-slot">ローカル保存</button>
              </div>
            </div>
            <div style="border:1px solid #cbd5e1; border-radius:5px; max-height:150px; overflow-y:auto; margin-bottom:10px; background:#fff;">
              ${diskRows || '<div style="padding:10px; color:#64748b; text-align:center;">保存ファイルなし</div>'}
            </div>
          `
          : ''
      }
      <div style="display:flex; gap:6px; flex-wrap:wrap;">
        <button class="btn btn-primary" data-action="save-browser">💾 クイック保存</button>
        <button class="btn" data-action="export-save">📥 JSONファイル出力</button>
        <button class="btn" data-action="import-save">📤 JSONファイル読込</button>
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
          <button class="btn btn-primary" data-action="start-newgame-confirm" style="padding:0.55rem 1.4rem; font-size:1rem;">🚀 この設定で行政運営を開始する</button>
        </div>
      </div>
    `;
  }

  function renderSingleWindow(app, win, isBackgroundTick) {
    if (!app.state || win.minimized) return;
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

    // ウィンドウ本体および内部スクロール領域（所掌マップ・組織図・ピッカー・議会等）のスクロール位置を完全保持
    const prevBodyTop = bodyEl.scrollTop;
    const prevBodyLeft = bodyEl.scrollLeft;
    const scrollSelectors = [
      '.org-tree-scroll',
      '.org-dossier-scroll',
      '.juris-matrix-wrap',
      '.vtp-list',
      '.reorg-plan-list',
      '.parl-scroll',
      '.sub-chip-row',
      '.org-duty-box'
    ];
    const savedScrolls = {};
    scrollSelectors.forEach((sel) => {
      const el = bodyEl.querySelector(sel);
      if (el) savedScrolls[sel] = { top: el.scrollTop, left: el.scrollLeft };
    });

    const org = getActiveOrg(app.state);
    let html = '';
    if (win.type === 'org') html = renderOrgWindowBody(app.state, org);
    else if (win.type === 'reorg') html = renderReorgWindowBody(app.state, org);
    else if (win.type === 'bulk') html = renderBulkWindowBody(app.state, org);
    else if (win.type === 'juris') html = renderJurisWindowBody(app.state, org);
    else if (win.type === 'parliament') html = renderParliamentWindowBody(app.state, org);
    else if (win.type === 'demand') html = renderDemandWindowBody(app.state, org);
    else if (win.type === 'stats') html = renderStatsWindowBody(app.state, org);
    else if (win.type === 'hr') html = renderHrWindowBody(app.state, org);
    else if (win.type === 'positions') html = renderPositionsWindowBody(app.state, org);
    else if (win.type === 'policy') html = renderPolicyWindowBody(app.state, org);
    else if (win.type === 'archive') html = renderArchiveWindowBody(app.state, org);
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
    uiState.windows.forEach((win) => {
      if (!document.getElementById(`dom-${win.id}`)) {
        mountWindowDom(app, win);
      } else {
        renderSingleWindow(app, win, isBackgroundTick);
      }
    });
  }

  GovSim.UI = {
    uiState,
    getActiveOrg,
    showToast,
    openContextMenu,
    closeContextMenu,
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
