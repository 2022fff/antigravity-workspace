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
    lastTileMode: null,
    uiScale: 1.0,
    selectedUnitId: null,
    collapsedUnits: {},
    orgTreeFilter: '',
    reorgTab: 'edit',
    pickedMoveParentId: null,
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
    org: { title: '🗂️ 組織図 ＆ 部署実態・分掌パネル（右クリック対応）', w: 880, h: 660, x: 8, y: 8 },
    reorg: { title: '🛠️ 部署改編・分割・新設エディタ', w: 600, h: 630, x: 640, y: 20 },
    bulk: { title: '🔄 一括組織改編（係→班・一括改称・定数査定）', w: 600, h: 540, x: 460, y: 40 },
    demand: { title: '📊 16分野 世間需要・時事分析', w: 660, h: 540, x: 876, y: 8 },
    stats: { title: '📈 公会計予算配分・統計グラフ分析', w: 700, h: 600, x: 836, y: 30 },
    hr: { title: '👥 人事異動ボード・全庁名簿', w: 920, h: 640, x: 320, y: 28 },
    positions: { title: '🎖️ 10級職制・独自職名エディタ', w: 720, h: 590, x: 380, y: 40 },
    policy: { title: '⚙️ 自動化設定・給与・福利厚生', w: 720, h: 610, x: 350, y: 35 },
    archive: { title: '📜 組織改編史・過去比較アーカイブ', w: 860, h: 620, x: 290, y: 32 },
    help: { title: '❓ 用語・パラメータ解説＆操作ガイド', w: 680, h: 600, x: 380, y: 40 },
    saveload: { title: '💾 セーブ・ロード管理', w: 560, h: 480, x: 420, y: 70 },
    newgame: { title: '🏛️ 新規運営スタート設定（命名法則・時代選択）', w: 920, h: 680, x: 240, y: 14 }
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
      const u = Models.getUnitById(org, uId);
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

      const ch = Models.getChildrenUnits(org, u.id);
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
          <span class="brand-title">🏛️ 庁舎の系譜 v0.4</span>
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
          <button type="button" class="sys-btn" data-action="open-win" data-win-type="help">❓ 用語解説</button>
          <button type="button" class="sys-btn" data-action="open-win" data-win-type="saveload">💾 保存・読込</button>
          <button type="button" class="sys-btn" data-action="open-win" data-win-type="newgame">🆕 新規開始</button>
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
      aiToggleEl.textContent = org.aiControlled
        ? '🤖 AI自律運営中（クリックで直接指揮へ）'
        : '👤 プレイヤー直接指揮中（クリックでAI委任へ）';
    }

    // 3段目：主要指標（KPI）＆ 行革ポイント・定期改編案
    const kpiEl = document.getElementById('chrome-kpi-row');
    if (kpiEl) {
      const reorgTip = `${tips.kpi_reorg_pts} 現在: ${org.reorgPoints}/${org.reorgPointsCap}Pt（毎月1日 +${gainInfo.total}Pt回復：基本${gainInfo.base || 5}＋世論${gainInfo.trustBonus || 0}＋総務${gainInfo.adminBonus || 0}${gainInfo.fiscalMod ? `＋財政${gainInfo.fiscalMod}` : ''}）`;
      kpiEl.innerHTML = `
        <div class="kpi-cell" data-tip="${esc(tips.kpi_headcount)}">
          <span class="kpi-cell-label">現員／総定員:</span>
          <strong>${org.staff.length.toLocaleString()} ／ ${rootAgg.quota.toLocaleString()}名</strong>
          ${org.idleStaffCount > 0 ? `<span class="val-warn">(待機${org.idleStaffCount}名)</span>` : ''}
        </div>
        <div class="kpi-cell" data-tip="${esc(tips.kpi_fulfillment)}">
          <span class="kpi-cell-label">平均需要充足率:</span>
          <strong class="${avgFulfill >= 95 ? 'val-good' : avgFulfill >= 80 ? 'val-warn' : 'val-bad'}">${avgFulfill}%</strong>
        </div>
        <div class="kpi-cell" data-tip="${esc(tips.kpi_dissat)}">
          <span class="kpi-cell-label">世間の不満度:</span>
          <strong class="${org.dissatisfaction < 22 ? 'val-good' : org.dissatisfaction < 48 ? 'val-warn' : 'val-bad'}">${org.dissatisfaction.toFixed(1)}%</strong>
        </div>
        <div class="kpi-cell" data-tip="${esc(reorgTip)}">
          <span class="kpi-cell-label">行革Pt:</span>
          <strong class="${org.reorgPoints >= 20 ? 'val-good' : org.reorgPoints >= 10 ? 'val-warn' : 'val-bad'}">${org.reorgPoints}/${org.reorgPointsCap}</strong>
          <span style="font-size:0.78rem; color:#94a3b8;">(+${gainInfo.total}/月)</span>
          <button type="button" class="kpi-action-pill" data-action="open-win" data-win-type="reorg" title="次期定期機構改革案を確認・発令">
            📋 改編案 ${pendingCount}件（次期 ${esc(nextReorg.shortLabel)}）
          </button>
        </div>
        <div class="kpi-cell" data-tip="${esc(tips.kpi_budget)}">
          <span class="kpi-cell-label">年間予算規模:</span>
          <strong>${esc(Data.formatMoney(annualScale))}</strong>
        </div>
        <div class="kpi-cell" data-tip="${esc(tips.kpi_budget)}">
          <span class="kpi-cell-label">財政調整基金:</span>
          <strong>${esc(Data.formatMoney(org.finance.fund))}</strong>
          <span class="${bal >= 0 ? 'val-good' : 'val-bad'}">(月次 ${bal >= 0 ? '+' : ''}${esc(Data.formatMoney(bal))})</span>
        </div>
        <div class="kpi-cell" data-tip="${esc(tips.personnel_ratio)}">
          <span class="kpi-cell-label">人件費率:</span>
          <strong class="${(org.finance.personnelRatioPct || 18) > 25 ? 'val-bad' : 'val-good'}">${org.finance.personnelRatioPct || 17.5}%</strong>
        </div>
      `;
    }

    // 4段目：ウィンドウランチャー＆整列ボタン
    function isWinOpen(type) {
      return uiState.windows.some((w) => w.type === type && !w.minimized);
    }
    const dockEl = document.getElementById('chrome-dock-launchers');
    if (dockEl) {
      dockEl.innerHTML = `
        <button type="button" class="dock-btn ${isWinOpen('org') ? 'open' : ''}" data-action="open-win" data-win-type="org">🗂️ 組織図・部署実態</button>
        <button type="button" class="dock-btn ${isWinOpen('reorg') ? 'open' : ''}" data-action="open-win" data-win-type="reorg">
          🛠️ 部署改編・改革案 ${pendingCount > 0 ? `<span class="badge-count" style="background:#2563eb;">${pendingCount}</span>` : ''}
        </button>
        <button type="button" class="dock-btn ${isWinOpen('bulk') ? 'open' : ''}" data-action="open-win" data-win-type="bulk">🔄 一括組織改編</button>
        <button type="button" class="dock-btn ${isWinOpen('demand') ? 'open' : ''}" data-action="open-win" data-win-type="demand">
          📊 需要・時事 ${shortageDomains > 0 ? `<span class="badge-count">${shortageDomains}</span>` : ''}
        </button>
        <button type="button" class="dock-btn ${isWinOpen('stats') ? 'open' : ''}" data-action="open-win" data-win-type="stats">📈 予算配分・統計</button>
        <button type="button" class="dock-btn ${isWinOpen('hr') ? 'open' : ''}" data-action="open-win" data-win-type="hr">👥 人事ボード・名簿</button>
        <button type="button" class="dock-btn ${isWinOpen('positions') ? 'open' : ''}" data-action="open-win" data-win-type="positions">🎖️ 職制・独自職名</button>
        <button type="button" class="dock-btn ${isWinOpen('policy') ? 'open' : ''}" data-action="open-win" data-win-type="policy">⚙️ 自動化・給与・福利</button>
        <button type="button" class="dock-btn ${isWinOpen('archive') ? 'open' : ''}" data-action="open-win" data-win-type="archive">📜 組織改編史</button>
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
    const sel = Models.getUnitById(org, uiState.selectedUnitId) || Models.getUnitById(org, org.rootUnitId);
    const selAgg = Models.getUnitAggregate(org, sel.id);
    const selDiag = sel.diagnostics || {};
    const dutyInfo = Models.getUnitDutiesAndStatus(org, sel);
    const filterTxt = (uiState.orgTreeFilter || '').trim().toLowerCase();

    const pendingUnitCountMap = {};
    (org.pendingReorgs || []).forEach((p) => {
      if (p.targetUnitId) pendingUnitCountMap[p.targetUnitId] = (pendingUnitCountMap[p.targetUnitId] || 0) + 1;
    });

    function renderNode(uId) {
      const u = Models.getUnitById(org, uId);
      if (!u) return '';
      const children = Models.getChildrenUnits(org, uId);
      const agg = Models.getUnitAggregate(org, uId);
      const meta = Data.getUnitTypeMeta(u.unitType);
      const isSel = uiState.selectedUnitId === u.id;
      const isCollapsed = Boolean(uiState.collapsedUnits[u.id]) && !filterTxt;

      if (filterTxt && u.parentId !== null) {
        const subIds = [u.id].concat(Models.getDescendantUnitIds(org, u.id));
        const anyMatch = subIds.some((id) => {
          const node = Models.getUnitById(org, id);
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

      const pendingBadge = pendingUnitCountMap[u.id]
        ? `<span class="pending-reorg-chip" title="次期定期機構改革案に ${pendingUnitCountMap[u.id]}件登録済み">📝改編予定(${pendingUnitCountMap[u.id]})</span>`
        : '';

      const collapseBtn =
        children.length > 0 && u.parentId !== null
          ? `<button class="btn btn-sm" style="padding:0 4px; font-size:0.78rem;" data-action="toggle-collapse-unit" data-unit-id="${esc(u.id)}">${isCollapsed ? `▶(${children.length})` : '▼'}</button>`
          : '';

      const qClass = agg.quota > 0 && agg.headcount === 0 ? 'empty' : agg.headcount < agg.quota * 0.85 ? 'under' : '';

      return `
        <div>
          <div class="unit-node-card ${isSel ? 'selected' : ''}" style="border-left-color:${meta.color};" data-action="select-unit" data-unit-id="${esc(u.id)}" data-ctx-unit="${esc(u.id)}">
            <div style="display:flex; align-items:center; gap:5px; flex-wrap:wrap;">
              ${collapseBtn}
              <span class="lvl-tag" style="background:${meta.color}; color:#fff;">${esc(u.unitType)}</span>
              <strong>${esc(u.name)}</strong>
              ${pendingBadge}
              ${domChips}
            </div>
            <span class="quota-pill ${qClass}">${agg.headcount}/${agg.quota}名</span>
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
              <button class="btn btn-sm btn-primary" data-action="open-reorg-for" data-reorg-tab="edit">✏️ 編集・分掌追記</button>
              <button class="btn btn-sm btn-primary" data-action="open-reorg-for" data-reorg-tab="create">➕ 傘下新設</button>
              <button class="btn btn-sm btn-primary" data-action="open-reorg-for" data-reorg-tab="split" ${sel.parentId === null ? 'disabled' : ''}>✂️ 分割</button>
              <button class="btn btn-sm" data-action="open-bulk-for" data-unit-id="${esc(sel.id)}">🔄 傘下一括改編</button>
              <button class="btn btn-sm" data-action="open-hr-source" data-unit-id="${esc(sel.id)}">👥 異動発令</button>
            </div>
          </div>

          <div style="margin-top:10px;">
            <strong style="font-size:0.92rem; display:block; margin-bottom:4px;">📋 事務分掌（所掌している具体業務）</strong>
            <div style="background:#fff; border:1px solid #e2e8f0; border-radius:5px; padding:7px 9px;">
              ${dutyListHtml}
            </div>
          </div>

          <div style="margin-top:10px;">
            <strong style="font-size:0.92rem; display:block; margin-bottom:4px;">
              👥 直属配置ポストの職員（${directStaff.length}名 ／ 定員${sel.quota || 0}名）
            </strong>
            ${staffCardsHtml}
          </div>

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
    const emergencyExtra = nextInfo.isToday ? 0 : Math.ceil(totalPlannedCost * 0.5);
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
                  <button type="button" class="btn btn-sm btn-danger" data-action="cancel-reorg-plan" data-plan-id="${esc(p.id)}" ${!canEdit ? 'disabled' : ''} title="取り消して行革ポイントを返還">✕ 取消</button>
                </div>
              `
            )
            .join('')}</div>`;

    const execBtnHtml =
      plans.length > 0
        ? nextInfo.isToday
          ? `<button type="button" class="btn btn-sm btn-primary" data-action="exec-pending-reorgs" ${!canEdit ? 'disabled' : ''}>🏛️ 本日の定期機構改革を一斉発令（追加 0Pt）</button>`
          : `<button type="button" class="btn btn-sm btn-primary" data-action="exec-pending-reorgs" ${!canEdit || org.reorgPoints < emergencyExtra ? 'disabled' : ''} title="定期発令日まで待たず臨時議会特例で今すぐ一斉発令します（追加コスト +50%）">⚡ 臨時即時一斉発令（追加 ${emergencyExtra}Pt）</button>`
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
        <button class="btn btn-primary" data-action="exec-edit-unit" ${!canEdit ? 'disabled' : ''}>📋 改編案に登録（消費 5Pt ／ 分掌のみ 2Pt）</button>
      `;
    } else if (tab === 'create') {
      formHtml = `
        <p style="margin-top:0; font-size:0.88rem; color:#475569;">
          「<strong>${esc(unit.name)}（${esc(unit.unitType)}）</strong>」の直下に新部署を設置する案を登録します（消費：係・班 10Pt ／ 課・室 15Pt ／ 局・部 20Pt）。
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
        <button class="btn btn-primary" data-action="exec-create-unit" ${!canEdit ? 'disabled' : ''}>📋 新設案を登録（消費 10〜20Pt）</button>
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
          <label style="font-size:0.88rem; display:flex; align-items:center; gap:5px; margin:6px 0;">
            <input type="checkbox" id="split-place-under-a">B側をA側の直下（内部組織）として設置する
          </label>
          <input type="text" class="form-input" id="split-memo" placeholder="分割理由メモ（任意）" style="margin-bottom:8px;">
          <button class="btn btn-primary" data-action="exec-split-unit" ${!canEdit ? 'disabled' : ''}>📋 2分割案を登録（消費 12Pt）</button>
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
          ${renderVisualUnitPicker(org, { pickedId: uiState.pickedMoveParentId, excludeIds: exclude, actionName: 'pick-move-parent', maxHeight: 220 })}
          <input type="text" class="form-input" id="reorg-move-memo" placeholder="移管理由メモ（任意）" style="margin:8px 0;">
          <button class="btn btn-primary" data-action="exec-move-unit" ${!canEdit ? 'disabled' : ''}>📋 移管案を登録（消費 8Pt）</button>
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
          <button class="btn btn-primary" data-action="exec-merge-unit" ${!canEdit || !uiState.pickedMergeTargetId ? 'disabled' : ''}>📋 統合案を登録（消費 10Pt）</button>
        `;
      }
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
          <button class="btn btn-danger" data-action="exec-abolish-unit" ${!canEdit ? 'disabled' : ''}>📋 廃止案を登録（消費 6Pt）</button>
        `;
      }
    }

    return `
      ${renderPendingReorgsPanel(state, org)}
      <div style="font-size:0.88rem; margin-bottom:7px; padding:5px 8px; background:#eff6ff; border-radius:5px; border:1px solid #bfdbfe;">
        対象：<strong>[${esc(unit.unitType)}] ${esc(Models.getUnitPathNames(org, unit.id))}</strong>
      </div>
      <div class="sub-tabs">
        <button class="btn btn-sm ${tab === 'edit' ? 'btn-primary' : ''}" data-action="set-reorg-tab" data-tab="edit">✏️ 編集・分掌 (5Pt)</button>
        <button class="btn btn-sm ${tab === 'create' ? 'btn-primary' : ''}" data-action="set-reorg-tab" data-tab="create">➕ 傘下新設 (10〜20Pt)</button>
        <button class="btn btn-sm ${tab === 'split' ? 'btn-primary' : ''}" data-action="set-reorg-tab" data-tab="split">✂️ 2分割 (12Pt)</button>
        <button class="btn btn-sm ${tab === 'move' ? 'btn-primary' : ''}" data-action="set-reorg-tab" data-tab="move">🔀 移管 (8Pt)</button>
        <button class="btn btn-sm ${tab === 'merge' ? 'btn-primary' : ''}" data-action="set-reorg-tab" data-tab="merge">🔗 統合 (10Pt)</button>
        <button class="btn btn-sm ${tab === 'abolish' ? 'btn-primary' : ''}" data-action="set-reorg-tab" data-tab="abolish">🗑️ 廃止 (6Pt)</button>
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
        <p style="font-size:0.92rem; color:#475569; margin-top:0;">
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
        <p style="font-size:0.92rem; color:#475569; margin-top:0;">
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
        <p style="font-size:0.92rem; color:#475569; margin-top:0;">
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

  // ====== [4] 需要・時事分析ウィンドウ（需要・処理力の算出内訳パネルつき） ======
  function renderDemandBreakdownPanel(org, domainId) {
    if (!domainId) return '';
    const domDef = Data.DOMAIN_MAP[domainId];
    if (!domDef) return '';
    const st = org.domainStats[domainId] || { demand: 0, capacity: 0, fulfillment: 100 };
    const bd = org.domainBreakdowns && org.domainBreakdowns[domainId];
    if (!bd) return '';

    const dem = bd.demand;
    const cap = bd.capacity;
    const jobNames = (domDef.jobTypes || [])
      .map((jt) => (Data.JOB_TYPE_MAP[jt] ? Data.JOB_TYPE_MAP[jt].name : jt))
      .join('・');
    const qualNames = (domDef.quals || [])
      .map((q) => (Data.QUAL_MAP[q] ? Data.QUAL_MAP[q].name : q))
      .join('・');

    const evDetailHtml =
      dem.eventDetails && dem.eventDetails.length > 0
        ? dem.eventDetails
            .map(
              (ed) =>
                `<div style="font-size:0.8rem; color:#b45309;">・${esc(ed.title)}（${esc(ed.phaseLabel)} ${ed.trendArrow}）：現在 <strong>+${ed.curPct}%</strong>（ピーク時 +${ed.peakPct}%）</div>`
            )
            .join('')
        : '<div style="font-size:0.8rem; color:#64748b;">・現在この分野に影響している時事イベントはありません（×1.00）。</div>';

    const maxUnitOut = Math.max(1, ...(cap.units || []).map((u) => u.output));
    const unitRowsHtml =
      !cap.units || cap.units.length === 0
        ? '<div style="color:#dc2626; font-weight:700; font-size:0.84rem; padding:0.35rem 0;">⚠️ 担当している係・班がありません！右クリックまたは改編エディタから担当係を新設してください。</div>'
        : cap.units
            .map((u) => {
              const barW = Math.min(100, Math.round((u.output / maxUnitOut) * 100));
              const sharePctOfCap = cap.totalCapacity > 0 ? Math.round((u.output / cap.totalCapacity) * 100) : 0;
              return `
                <div style="margin-bottom:0.42rem;">
                  <div style="display:flex; justify-content:space-between; align-items:center; gap:0.4rem; font-size:0.8rem; flex-wrap:wrap;">
                    <div>
                      <button type="button" class="btn btn-sm" style="padding:0.08rem 0.38rem; font-size:0.78rem;" data-action="focus-unit-in-org" data-unit-id="${esc(u.unitId)}">[${esc(u.unitType)}] ${esc(u.unitName)}</button>
                      <span style="color:#475569;">${u.staffCount}名（適性職種${u.matchedJobCount}名・資格${u.matchedQualCount}名）</span>
                    </div>
                    <strong style="font-variant-numeric:tabular-nums;">処理力 ${u.output.toLocaleString()} <span style="color:#64748b; font-weight:400;">(${sharePctOfCap}%)</span></strong>
                  </div>
                  <div style="font-size:0.75rem; color:#64748b; margin:0.12rem 0 0.18rem 0;">
                    職員基礎力合計 ${u.rawStaffPower} × 配分${u.sharePct}% × ${esc(u.focusTag)} × ${u.hasLeader ? '係長あり(×1.04)' : '係長不在(×0.91)'} × 上位統率(×${u.commandMult.toFixed(2)})${u.spanMult < 1 ? ` × 過密ロス(×${u.spanMult.toFixed(2)})` : ''}
                  </div>
                  <div class="progress-track" style="height:0.38rem;">
                    <div class="progress-fill" style="width:${barW}%; background:#2563eb;"></div>
                  </div>
                </div>
              `;
            })
            .join('');

    return `
      <div class="breakdown-panel">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:0.5rem; flex-wrap:wrap;">
          <div>
            <strong style="font-size:0.96rem; color:#1e3a8a;">📐 「${esc(domDef.name)}」の需要 ＆ 処理力 算出内訳</strong>
            <span style="font-size:0.82rem; color:#475569; margin-left:0.4rem;">現在：処理力 <strong>${st.capacity.toLocaleString()}</strong> ／ 需要 <strong>${st.demand.toLocaleString()}</strong>（充足率 <strong>${st.fulfillment}%</strong>）</span>
          </div>
          <button type="button" class="btn btn-sm" data-action="select-demand-domain" data-domain-id="">✕ 閉じる</button>
        </div>

        <div class="breakdown-grid">
          <div class="breakdown-card">
            <strong style="color:#b45309; font-size:0.88rem;">📈 世間需要（${st.demand.toLocaleString()}）はどこから生まれているか</strong>
            <div class="formula-pill-row">
              <span class="formula-pill">基礎需要 <strong>${dem.baseDemand}</strong></span>
              <span>×</span>
              <span class="formula-pill">機関比重 <strong>×${dem.tierWeight.toFixed(2)}</strong></span>
              <span>×</span>
              <span class="formula-pill">時代(${esc(dem.eraName.slice(0, 6))}…) <strong>×${dem.eraMult.toFixed(2)}</strong></span>
              <span>×</span>
              <span class="formula-pill">組織規模 <strong>×${dem.demandScale.toFixed(2)}</strong></span>
              <span>×</span>
              <span class="formula-pill">経年成長 <strong>×${dem.organicGrowth.toFixed(2)}</strong></span>
              ${dem.eventAddPct > 0 ? `<span>×</span><span class="formula-pill warn">時事補正 <strong>×${dem.eventMult.toFixed(2)} (+${dem.eventAddPct}%)</strong></span>` : ''}
              ${dem.spillover > 1.005 ? `<span>×</span><span class="formula-pill warn">自治体波及 <strong>×${dem.spillover.toFixed(2)}</strong></span>` : ''}
              <span>＝</span>
              <span class="formula-pill highlight">目標 ${dem.targetDemand.toLocaleString()} → 現在 ${dem.currentDemand.toLocaleString()}</span>
            </div>
            <div style="font-size:0.8rem; color:#475569; line-height:1.5;">
              <div>・<strong>基礎需要 × 機関比重 × 組織規模</strong>：省庁・県・市・公社の役割と管轄規模に応じた定常業務量です。</div>
              <div>・<strong>時代係数 ＆ 経年成長</strong>：時代（${esc(dem.eraName)}）の社会変化と年数経過に伴い緩やかに推移します。</div>
              ${evDetailHtml}
              ${dem.targetDemand !== dem.currentDemand ? `<div style="color:#1d4ed8;">・<strong>滑らか追従中</strong>：急激なスパイクを防ぐため、現在需要(${dem.currentDemand})は目標需要(${dem.targetDemand})へ日次で少しずつ近づきます。</div>` : ''}
            </div>
          </div>

          <div class="breakdown-card">
            <strong style="color:#1d4ed8; font-size:0.88rem;">⚙️ 処理能力（${st.capacity.toLocaleString()}）はどう算出されているか</strong>
            <div class="formula-pill-row">
              <span class="formula-pill">${esc(cap.budgetGroupName)}${cap.budgetGroupPct !== null ? `(${cap.budgetGroupPct}%)` : ''} <strong>×${cap.budgetGroupMult.toFixed(2)}</strong></span>
              <span class="formula-pill">全庁DX <strong>×${cap.dxOrgBonus.toFixed(2)}</strong></span>
              <span class="formula-pill">福利厚生 <strong>×${cap.welfareOutputMult.toFixed(2)}</strong></span>
              ${cap.siloMult < 0.995 ? `<span class="formula-pill warn">縦割りロス <strong>×${cap.siloMult.toFixed(2)}</strong></span>` : ''}
              ${cap.interGovMult !== 1 ? `<span class="formula-pill">広域連携 <strong>×${cap.interGovMult.toFixed(2)}</strong></span>` : ''}
            </div>
            <div style="font-size:0.78rem; color:#475569; margin-bottom:0.45rem; background:#f8fafc; padding:0.35rem 0.5rem; border-radius:0.3rem;">
              <strong>職員1名の基礎出力</strong>＝(事務35%＋専門32%＋企画18%＋統率15%) ÷ 5.45 に、<strong>適性職種［${esc(jobNames)}］(×1.24)</strong>・<strong>関連資格［${esc(qualNames)}］(×1.15)</strong>・得意分野(×1.13)・習熟度・士気・疲労を乗算して各係で合算します。
            </div>
            <div style="max-height:11rem; overflow-y:auto; padding-right:0.2rem;">
              ${unitRowsHtml}
            </div>
          </div>
        </div>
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
            const peakPct = Math.round(Math.max(0, peakMult - 1) * 100);
            return `<span class="domain-chip">${esc(dDef.shortName)} <strong>+${curPct}%</strong><small style="color:#64748b;">(最大+${peakPct}%)</small></span>`;
          })
          .filter(Boolean)
          .join(' ');

        return `
          <div class="event-card ${ev.severity === 'medium' ? 'medium' : ''}">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:0.5rem; flex-wrap:wrap;">
              <strong>🚨 ${esc(ev.title)}</strong>
              <div style="display:flex; align-items:center; gap:0.4rem; flex-wrap:wrap;">
                <span class="event-phase-pill ${pInfo.phase}">${pInfo.trendArrow} ${esc(pInfo.phaseLabel)}（現在負荷 ${pInfo.intensityPct}%）</span>
                <span style="font-size:0.8rem; color:#475569;">${esc(pInfo.curveLabel)}・残り ${ev.remainingDays}日</span>
              </div>
            </div>
            <div style="color:#475569; margin-top:0.28rem;">${esc(ev.desc)} <strong>💡 ${esc(ev.hint)}</strong></div>
            <div style="display:flex; gap:0.3rem; flex-wrap:wrap; margin-top:0.38rem;">${multItems}</div>
            <div class="progress-track" style="height:0.38rem; margin-top:0.4rem;" title="イベント進行度 ${pInfo.progressPct}%">
              <div class="progress-fill" style="width:${pInfo.progressPct}%; background:${pInfo.phase === 'peak' ? '#dc2626' : pInfo.phase === 'rising' ? '#d97706' : '#059669'};"></div>
            </div>
          </div>
        `;
      })
      .join('');

    const rows = Data.DOMAINS.map((d) => {
      const st = org.domainStats[d.id] || { demand: 0, capacity: 0, fulfillment: 100, backlog: 0, eventAddPct: 0, eventTrend: '' };
      const f = st.fulfillment;
      const barColor = f >= 98 ? '#059669' : f >= 80 ? '#d97706' : '#dc2626';
      const barWidth = Math.min(100, Math.round((st.capacity / Math.max(1, st.demand * 1.25)) * 100));
      const handling = org.units.filter((u) => u.domains && u.domains.indexOf(d.id) !== -1);
      const unitBtns =
        handling.length > 0
          ? handling
              .slice(0, 2)
              .map(
                (u) =>
                  `<button type="button" class="btn btn-sm" style="padding:0.12rem 0.38rem; font-size:0.78rem;" data-action="focus-unit-in-org" data-unit-id="${esc(u.id)}">${esc(u.name)}</button>`
              )
              .join(' ') + (handling.length > 2 ? ` <small style="color:#64748b;">ほか${handling.length - 2}係</small>` : '')
          : '<span class="surface-bad" style="font-weight:700;">⚠️ 担当0部署</span>';

      const evBadge =
        st.eventAddPct > 0
          ? `<span class="demand-ev-tag ${st.eventAddPct >= 30 ? 'high' : ''}">時事+${st.eventAddPct}% ${esc(st.eventTrend || '')}</span>`
          : '';
      const isSelected = uiState.selectedDemandDomainId === d.id;

      return `
        <tr class="demand-row-clickable ${isSelected ? 'demand-row-selected' : ''}" data-action="select-demand-domain" data-domain-id="${esc(d.id)}" data-ctx-domain="${esc(d.id)}" data-tip="${esc(d.desc)}（クリックで下の算出内訳パネルに表示）">
          <td>
            <strong>${isSelected ? '▶ ' : ''}${esc(d.name)}</strong>${evBadge}
          </td>
          <td>${unitBtns}</td>
          <td style="min-width:10.5rem;">
            <div style="display:flex; justify-content:space-between; font-size:0.8rem;">
              <span>処理力 ${st.capacity.toLocaleString()}</span>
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
      <div style="display:flex; justify-content:space-between; align-items:center; gap:0.5rem; margin-bottom:0.6rem; flex-wrap:wrap;">
        <span style="font-size:0.86rem; color:#475569;">各行を<strong>クリック</strong>すると需要・処理力の詳しい算出内訳を下部に表示します（右クリックで係新設）。</span>
        <button type="button" class="btn btn-sm" data-action="force-random-event">🎲 テスト時事発生</button>
      </div>
      ${eventsHtml}
      <table class="data-table">
        <thead>
          <tr><th>行政分野（クリックで内訳）</th><th>主な担当係</th><th>処理能力 ／ 世間需要</th><th>充足率</th><th>残務</th></tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
      ${renderDemandBreakdownPanel(org, uiState.selectedDemandDomainId)}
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
    } else if (sub === 'workforce') {
      content = Charts.renderWorkforceStructureHtml(org);
    } else {
      content = Charts.renderMetricsLineChartSvg(org.metricsHistory);
    }

    return `
      <div class="sub-tabs">
        <button class="btn btn-sm ${sub === 'budget' ? 'btn-primary' : ''}" data-action="set-stats-sub" data-sub="budget">💰 公会計予算・公共事業配分</button>
        <button class="btn btn-sm ${sub === 'workforce' ? 'btn-primary' : ''}" data-action="set-stats-sub" data-sub="workforce">📐 職位級・職種・採用区分グラフ</button>
        <button class="btn btn-sm ${sub === 'trend' ? 'btn-primary' : ''}" data-action="set-stats-sub" data-sub="trend">📉 長期推移グラフ</button>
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
      { key: 'autoQuotaTune', title: '④ 繁忙係の定員枠 自動微調整（3〜7名の範囲で調整）', desc: '極端に忙しい単一業務係の定員を総務課が四半期ごとに微調整します。' }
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
    const curYear = 2025;

    return `
      <div id="newgame-form-box" data-sel-tier="${esc(curTier)}" data-sel-mode="${esc(curMode)}" data-sel-style="${esc(curStyle)}" data-sel-year="${curYear}">
        <div class="form-group">
          <label class="form-label">1. 管理モードを選択</label>
          <div class="choice-grid">
            <div class="choice-card ${curMode === 'single_ai' ? 'selected' : ''}" data-action="pick-ng-mode" data-mode="single_ai">
              <strong>👤 単一組織専任 ＋ 他機関AI運営モード</strong>
              <div style="font-size:0.84rem; color:#475569; margin-top:2px;">選んだ1機関に集中し、他の省庁・県・市・公社はAIが自動運営します。</div>
            </div>
            <div class="choice-card ${curMode === 'full_control' ? 'selected' : ''}" data-action="pick-ng-mode" data-mode="full_control">
              <strong>🌐 国〜都道府県〜市町村〜団体 全体統括モード</strong>
              <div style="font-size:0.84rem; color:#475569; margin-top:2px;">4機関すべての組織・予算・人事をプレイヤーが直接運営します。</div>
            </div>
          </div>
        </div>

        <div class="form-group">
          <label class="form-label">2. 担当する機関を選択（1係4〜6名のリアル編成 ＆ 実規模予算）</label>
          <div class="choice-grid" id="ng-org-grid">
            ${Data.ORG_TEMPLATES.map(
              (tpl) => `
                <div class="choice-card ${tpl.tier === curTier ? 'selected' : ''}" data-action="pick-ng-org" data-tier="${esc(tpl.tier)}">
                  <strong>${tpl.icon} ${esc(tpl.tierLabel)}：${esc(tpl.name)}</strong>
                  <div style="font-size:0.8rem; color:#1d4ed8; font-weight:700;">${esc(tpl.subtitle)}</div>
                  <div style="font-size:0.82rem; color:#475569; margin-top:2px;">${esc(tpl.desc)}</div>
                </div>
              `
            ).join('')}
          </div>
        </div>

        <div class="form-group">
          <label class="form-label">3. 初期組織の命名法則（ネーミングスタイル）を選択</label>
          <div class="choice-grid" id="ng-style-grid">
            ${Data.NAMING_STYLES.map(
              (ns) => `
                <div class="choice-card ${ns.id === curStyle ? 'selected' : ''}" data-action="pick-ng-style" data-style="${esc(ns.id)}">
                  <div style="font-size:0.78rem; color:#047857; font-weight:700;">${esc(ns.badge)}</div>
                  <strong>${esc(ns.title)}</strong>
                  <div style="font-size:0.82rem; color:#475569; margin-top:2px;">${esc(ns.desc)}</div>
                </div>
              `
            ).join('')}
          </div>
        </div>

        <div style="display:grid; grid-template-columns:1fr 1.6fr; gap:10px; align-items:start;">
          <div class="form-group">
            <label class="form-label">組織名の自由変更（空欄で標準名）</label>
            <input type="text" class="form-input" id="ng-custom-name" placeholder="例: さくら市役所、内務環境省...">
          </div>
          <div class="form-group">
            <label class="form-label">4. 開始時代を選択</label>
            <div style="display:flex; gap:6px;" id="ng-year-grid">
              ${Data.START_SCENARIOS.map(
                (sc) => `
                  <div class="choice-card ${sc.year === curYear ? 'selected' : ''}" style="flex:1; padding:6px 8px;" data-action="pick-ng-year" data-year="${sc.year}">
                    <strong style="font-size:0.86rem;">${sc.year}年開始</strong>
                    <div style="font-size:0.78rem; color:#475569;">${esc(sc.badge)}</div>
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
        (win.type === 'archive' && d !== 1)
      ) {
        return;
      }
    }

    // 組織図のスプリットペインは左右それぞれのスクロール位置を保持！
    const prevBodyScroll = bodyEl.scrollTop;
    const treeScrollEl = bodyEl.querySelector('.org-tree-scroll');
    const dossierScrollEl = bodyEl.querySelector('.org-dossier-scroll');
    const prevTreeScroll = treeScrollEl ? treeScrollEl.scrollTop : 0;
    const prevDossierScroll = dossierScrollEl ? dossierScrollEl.scrollTop : 0;

    const org = getActiveOrg(app.state);
    let html = '';
    if (win.type === 'org') html = renderOrgWindowBody(app.state, org);
    else if (win.type === 'reorg') html = renderReorgWindowBody(app.state, org);
    else if (win.type === 'bulk') html = renderBulkWindowBody(app.state, org);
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
    bodyEl.scrollTop = prevBodyScroll;
    const newTreeScrollEl = bodyEl.querySelector('.org-tree-scroll');
    const newDossierScrollEl = bodyEl.querySelector('.org-dossier-scroll');
    if (newTreeScrollEl) newTreeScrollEl.scrollTop = prevTreeScroll;
    if (newDossierScrollEl) newDossierScrollEl.scrollTop = prevDossierScroll;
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
