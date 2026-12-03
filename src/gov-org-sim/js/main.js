(function () {
  'use strict';

  const GovSim = (window.GovSim = window.GovSim || {});
  const Data = GovSim.Data;
  const Models = GovSim.Models;
  const Sim = GovSim.Sim;
  const UI = GovSim.UI;

  const STORAGE_KEY = 'gov_org_sim_save_v2';

  function migrateLoadedState(parsed) {
    if (!parsed || !Array.isArray(parsed.organizations) || !parsed.date) return null;
    parsed.organizations.forEach((org) => {
      if (!org.positions || org.positions.length === 0) {
        const key = org.tier === 'ministry' ? 'ministry' : org.tier === 'agency' ? 'agency' : 'local';
        org.positions = Data.DEFAULT_POSITIONS_BY_TIER[key].map((p) => Object.assign({}, p));
      }
      if (!org.automation) {
        org.automation = { autoStaffAssign: true, autoAnnualRecruit: true, autoPromote: true, autoQuotaTune: false };
      }
      if (!org.demandScale) {
        org.demandScale = Math.max(1, Math.round((org.staff.length / 56) * 100) / 100);
      }
      org.units.forEach((u) => {
        if (!u.unitType) {
          u.unitType = u.parentId === null ? '本省・本庁' : (u.domains && u.domains.length > 0 ? '係' : '課');
        }
        if (!u.overheadTier) {
          u.overheadTier = u.parentId === null ? 'root' : Data.getUnitTypeMeta(u.unitType).overheadTier;
        }
      });
      const fallbackPos = org.positions[org.positions.length - 2] || org.positions[0];
      org.staff.forEach((s) => {
        if (!s.positionId) s.positionId = fallbackPos.id;
      });
    });
    return parsed;
  }

  const app = {
    state: null,
    speed: 0,
    lastSpeedBeforePause: 1,
    timerId: null,
    hasLocalDiskApi: false,

    setSpeed(newSpeed) {
      if (this.speed > 0 && newSpeed === 0) {
        this.lastSpeedBeforePause = this.speed;
      }
      this.speed = newSpeed;
      if (this.timerId) {
        clearInterval(this.timerId);
        this.timerId = null;
      }
      if (newSpeed > 0) {
        const intervalMs = newSpeed === 1 ? 800 : newSpeed === 2 ? 380 : 160;
        this.timerId = setInterval(() => {
          this.tick();
        }, intervalMs);
      }
      UI.renderChrome(this);
    },

    tick() {
      if (!this.state) return;
      const prevMonth = this.state.date.month;
      const notes = Sim.stepDay(this.state);

      let shouldPause = false;
      notes.forEach((n) => {
        UI.showToast(n.title, n.body, n.severity || (n.type === 'era' ? 'warn' : 'info'));
        if (n.autoPause) shouldPause = true;
      });

      if (shouldPause && this.speed > 0) {
        this.setSpeed(0);
      }

      if (this.state.date.month !== prevMonth) {
        this.saveToStorage(true);
        if (this.hasLocalDiskApi) {
          this.saveToDiskSlot('autosave', true);
        }
      }

      UI.renderAll(this, true);
    },

    advanceDays(days) {
      this.setSpeed(0);
      for (let i = 0; i < days; i++) {
        const notes = Sim.stepDay(this.state);
        notes.forEach((n) => UI.showToast(n.title, n.body, n.severity || 'info'));
      }
      UI.renderAll(this, false);
    },

    saveToStorage(silent) {
      if (!this.state) return;
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
        if (!silent) UI.showToast('クイック保存完了', '現在の進行状態を保存しました。', 'info');
      } catch (err) {
        if (!silent) UI.showToast('ブラウザ保存容量超過', '大規模データのため「ファイル書き出し」またはローカル保存をご利用ください。', 'warn');
      }
    },

    loadFromStorage() {
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return null;
        return migrateLoadedState(JSON.parse(raw));
      } catch (err) {
        return null;
      }
    },

    async probeLocalDiskApi() {
      if (window.location.protocol !== 'http:' && window.location.protocol !== 'https:') return;
      try {
        const res = await fetch('/api/ping', { cache: 'no-store' });
        if (res.ok) {
          this.hasLocalDiskApi = true;
          await this.refreshDiskSaves();
          setInterval(() => {
            fetch('/api/heartbeat', { method: 'POST' }).catch(() => {});
          }, 4000);
        }
      } catch (_) {
        this.hasLocalDiskApi = false;
      }
    },

    async refreshDiskSaves() {
      if (!this.hasLocalDiskApi) return;
      try {
        const res = await fetch('/api/saves', { cache: 'no-store' });
        if (res.ok) {
          const data = await res.json();
          UI.uiState.diskSaves = data.files || [];
        }
      } catch (_) {}
    },

    async saveToDiskSlot(slotName, silent) {
      if (!this.hasLocalDiskApi || !this.state) return;
      const cleanSlot = String(slotName || 'slot1').replace(/[\\/:*?"<>|]/g, '_').trim() || 'slot1';
      try {
        const res = await fetch(`/api/save?name=${encodeURIComponent(cleanSlot)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(this.state)
        });
        if (res.ok) {
          await this.refreshDiskSaves();
          if (!silent) {
            UI.showToast('ローカル保存完了', `saves/${cleanSlot}.json に直接保存しました。`, 'info');
            UI.renderAll(this, false);
          }
        }
      } catch (_) {
        if (!silent) UI.showToast('ローカル保存失敗', 'ファイル書き込みに失敗しました。', 'warn');
      }
    },

    async loadFromDiskSlot(fileName) {
      if (!this.hasLocalDiskApi) return;
      try {
        const res = await fetch(`/api/load?name=${encodeURIComponent(fileName)}`, { cache: 'no-store' });
        if (!res.ok) throw new Error('load failed');
        const parsed = migrateLoadedState(await res.json());
        if (!parsed) throw new Error('invalid');
        this.setSpeed(0);
        this.state = parsed;
        Sim.computeInterGovEffects(this.state);
        this.state.organizations.forEach((o) => Sim.recalculateOrg(this.state, o));
        UI.uiState.selectedUnitId = null;
        UI.renderAll(this, false);
        UI.showToast('ローカルデータ読込完了', `${fileName} を復元しました。`, 'info');
      } catch (_) {
        UI.showToast('読込エラー', '指定されたセーブデータの読み込みに失敗しました。', 'critical');
      }
    },

    exportSaveFile() {
      if (!this.state) return;
      const json = JSON.stringify(this.state);
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const d = this.state.date;
      a.href = url;
      a.download = `gov-org-sim_${d.year}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      UI.showToast('ファイル出力完了', 'セーブデータ(.json)を書き出しました。', 'info');
    },

    importSaveFile(file) {
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (ev) => {
        try {
          const parsed = migrateLoadedState(JSON.parse(ev.target.result));
          if (!parsed) throw new Error('Invalid');
          this.setSpeed(0);
          this.state = parsed;
          Sim.computeInterGovEffects(this.state);
          this.state.organizations.forEach((o) => Sim.recalculateOrg(this.state, o));
          UI.uiState.selectedUnitId = null;
          this.saveToStorage(true);
          UI.renderAll(this, false);
          UI.showToast('読込完了', `${Models.formatDateFull(this.state.date)} のデータを復元しました。`, 'info');
        } catch (_) {
          UI.showToast('読込エラー', '有効なセーブファイル(.json)ではありません。', 'critical');
        }
      };
      reader.readAsText(file, 'utf-8');
    }
  };

  function getCheckedValues(name) {
    const arr = [];
    document.querySelectorAll(`input[name="${name}"]:checked`).forEach((el) => arr.push(el.value));
    return arr;
  }

  function forceTriggerOneEvent() {
    const state = app.state;
    if ((state.activeEvents || []).length >= 3) {
      UI.showToast('イベント上限', 'すでに3件の時事イベントが進行中です。', 'warn');
      return;
    }
    const year = state.date.year;
    const activeIds = (state.activeEvents || []).map((e) => e.id);
    const candidates = Data.EVENTS.filter((ev) => year >= ev.minYear && year <= ev.maxYear && activeIds.indexOf(ev.id) === -1);
    if (candidates.length === 0) return;
    const chosen = Models.pick(candidates);
    const inst = {
      uid: Models.nextId(state, 'ev'),
      id: chosen.id,
      title: chosen.title,
      severity: chosen.severity,
      desc: chosen.desc,
      hint: chosen.hint,
      multipliers: Object.assign({}, chosen.multipliers),
      grantMod: chosen.grantMod || 1.0,
      startedDate: Models.formatDateFull(state.date),
      remainingDays: chosen.durationDays,
      totalDays: chosen.durationDays
    };
    state.activeEvents.push(inst);
    state.organizations.forEach((org) => {
      Models.addHistory(state, org, { category: 'event', subType: chosen.severity, title: `【時事発生】${chosen.title}`, detail: chosen.desc });
      Sim.recalculateOrg(state, org);
    });
    if (state.settings && state.settings.pauseOnEvent) app.setSpeed(0);
    UI.renderAll(app, false);
    UI.showToast(`緊急時事：${chosen.title}`, `${chosen.desc}\n💡 ${chosen.hint}`, chosen.severity);
  }

  // ====== ウィンドウのドラッグ移動＆リサイズ処理 ======
  function bindWindowDragAndResize() {
    let dragInfo = null;

    document.addEventListener('mousedown', (e) => {
      const winDom = e.target.closest('.slg-window');
      if (winDom) {
        const wId = winDom.getAttribute('data-win-id');
        if (wId && UI.uiState.focusedWinId !== wId) {
          UI.focusWindow(wId);
        }
      }

      if (e.target.closest('.win-ctrl-btn')) return;

      const dragBar = e.target.closest('[data-drag-win]');
      if (dragBar) {
        const wId = dragBar.getAttribute('data-drag-win');
        const win = UI.uiState.windows.find((w) => w.id === wId);
        if (win && !win.maximized) {
          dragInfo = { mode: 'move', win, startX: e.clientX, startY: e.clientY, origX: win.x, origY: win.y };
          e.preventDefault();
        }
        return;
      }

      const resizeHandle = e.target.closest('[data-resize-win]');
      if (resizeHandle) {
        const wId = resizeHandle.getAttribute('data-resize-win');
        const win = UI.uiState.windows.find((w) => w.id === wId);
        if (win && !win.maximized && !win.minimized) {
          dragInfo = { mode: 'resize', win, startX: e.clientX, startY: e.clientY, origW: win.w, origH: win.h };
          e.preventDefault();
        }
      }
    });

    document.addEventListener('mousemove', (e) => {
      if (!dragInfo) return;
      const stage = document.getElementById('desktop-stage');
      const sw = stage ? stage.clientWidth : 1400;
      const sh = stage ? stage.clientHeight : 800;
      const el = document.getElementById(`dom-${dragInfo.win.id}`);
      if (!el) return;

      const dx = e.clientX - dragInfo.startX;
      const dy = e.clientY - dragInfo.startY;
      if (dragInfo.mode === 'move') {
        dragInfo.win.x = Models.clamp(dragInfo.origX + dx, 0, Math.max(0, sw - 120));
        dragInfo.win.y = Models.clamp(dragInfo.origY + dy, 0, Math.max(0, sh - 36));
        el.style.left = `${dragInfo.win.x}px`;
        el.style.top = `${dragInfo.win.y}px`;
      } else {
        dragInfo.win.w = Models.clamp(dragInfo.origW + dx, 310, sw - dragInfo.win.x);
        dragInfo.win.h = Models.clamp(dragInfo.origH + dy, 190, sh - dragInfo.win.y);
        el.style.width = `${dragInfo.win.w}px`;
        el.style.height = `${dragInfo.win.h}px`;
      }
    });

    document.addEventListener('mouseup', () => {
      dragInfo = null;
    });

    document.addEventListener('dblclick', (e) => {
      const dragBar = e.target.closest('[data-drag-win]');
      if (!dragBar || e.target.closest('.win-ctrl-btn')) return;
      const wId = dragBar.getAttribute('data-drag-win');
      const win = UI.uiState.windows.find((w) => w.id === wId);
      if (win) {
        win.maximized = !win.maximized;
        win.minimized = false;
        UI.focusWindow(wId);
      }
    });
  }

  function bindEvents() {
    bindWindowDragAndResize();

    document.addEventListener('click', (e) => {
      const target = e.target.closest('[data-action]');
      if (!target) return;
      const action = target.getAttribute('data-action');

      // 職員カルテ内ビジュアルツリー異動の動的アクション
      if (action && action.indexOf('staffcard-pick-dest:') === 0) {
        const parts = action.split(':');
        const winId = parts[1];
        const staffId = parts[2];
        const destVal = target.getAttribute('data-unit-id');
        const org = UI.getActiveOrg(app.state);
        if (!org.aiControlled) {
          const normDest = destVal === '__idle__' ? null : destVal;
          Models.transferStaffAction(app.state, org, staffId, normDest, false);
          const win = UI.uiState.windows.find((w) => w.id === winId);
          if (win) win.payload.pickedDestUnitId = destVal;
          UI.renderAll(app, false);
          UI.showToast('異動発令完了', 'ビジュアルツリーから選択した部署へ異動させました。', 'info');
        }
        return;
      }

      // ウィンドウ基本ボタン
      if (action === 'win-close') {
        UI.closeWindow(app, target.getAttribute('data-win-id'));
        return;
      }
      if (action === 'win-min') {
        const w = UI.uiState.windows.find((x) => x.id === target.getAttribute('data-win-id'));
        if (w) {
          w.minimized = !w.minimized;
          w.maximized = false;
          UI.focusWindow(w.id);
          if (!w.minimized) UI.renderSingleWindow(app, w, false);
          UI.renderChrome(app);
        }
        return;
      }
      if (action === 'win-max') {
        const w = UI.uiState.windows.find((x) => x.id === target.getAttribute('data-win-id'));
        if (w) {
          w.maximized = !w.maximized;
          w.minimized = false;
          UI.focusWindow(w.id);
        }
        return;
      }
      if (action === 'open-win') {
        const t = target.getAttribute('data-win-type');
        if (t === 'saveload') app.refreshDiskSaves().then(() => UI.openWindow(app, t));
        else UI.openWindow(app, t);
        return;
      }
      if (action === 'tile-wins') {
        UI.tileWindows(app, target.getAttribute('data-mode'));
        return;
      }

      // 新規ゲームウィンドウ操作
      if (action === 'pick-ng-mode') {
        const box = document.getElementById('newgame-form-box');
        if (box) box.setAttribute('data-sel-mode', target.getAttribute('data-mode'));
        target.parentElement.querySelectorAll('.choice-card').forEach((c) => c.classList.remove('selected'));
        target.classList.add('selected');
        return;
      }
      if (action === 'pick-ng-org') {
        const box = document.getElementById('newgame-form-box');
        if (box) box.setAttribute('data-sel-tier', target.getAttribute('data-tier'));
        document.querySelectorAll('#ng-org-grid .choice-card').forEach((c) => c.classList.remove('selected'));
        target.classList.add('selected');
        return;
      }
      if (action === 'pick-ng-year') {
        const box = document.getElementById('newgame-form-box');
        if (box) box.setAttribute('data-sel-year', target.getAttribute('data-year'));
        document.querySelectorAll('#ng-year-grid .choice-card').forEach((c) => c.classList.remove('selected'));
        target.classList.add('selected');
        return;
      }
      if (action === 'start-newgame-confirm') {
        const box = document.getElementById('newgame-form-box');
        const customInput = document.getElementById('ng-custom-name');
        const config = {
          gameMode: box ? box.getAttribute('data-sel-mode') : 'single_ai',
          selectedTier: box ? box.getAttribute('data-sel-tier') : 'municipality',
          startYear: box ? parseInt(box.getAttribute('data-sel-year'), 10) : 2025,
          customOrgName: customInput ? customInput.value : ''
        };
        app.setSpeed(0);
        app.state = Sim.createNewGameState(config);
        UI.uiState.selectedUnitId = null;
        UI.uiState.collapsedUnits = {};
        UI.closeWindow(app, 'win_newgame');
        app.saveToStorage(true);
        if (app.hasLocalDiskApi) app.saveToDiskSlot('autosave', true);
        UI.openWindow(app, 'org');
        UI.openWindow(app, 'demand');
        UI.openWindow(app, 'stats');
        UI.tileWindows(app, '3pane');
        UI.renderAll(app, false);
        const org = UI.getActiveOrg(app.state);
        UI.showToast(`${org.name}（${org.staff.length.toLocaleString()}名体制）始動！`, '複数ウィンドウを並べたまま自由に組織改編・分割・独自職名創設を行えます。', 'info');
        return;
      }

      if (!app.state) return;
      const org = UI.getActiveOrg(app.state);

      switch (action) {
        case 'switch-org': {
          app.state.activeOrgId = target.getAttribute('data-org-id');
          UI.uiState.selectedUnitId = null;
          UI.uiState.boardSelectedStaffIds = {};
          UI.renderAll(app, false);
          break;
        }
        case 'set-speed':
          app.setSpeed(parseInt(target.getAttribute('data-speed'), 10) || 0);
          break;
        case 'step-once':
          app.advanceDays(1);
          break;
        case 'toggle-pause-event':
          app.state.settings.pauseOnEvent = Boolean(target.checked);
          break;
        case 'toggle-org-ai':
          org.aiControlled = !org.aiControlled;
          UI.renderAll(app, false);
          break;
        case 'save-browser':
          app.saveToStorage(false);
          break;
        case 'save-disk-slot': {
          const inp = document.getElementById('disk-save-name');
          app.saveToDiskSlot(inp ? inp.value : 'slot1', false);
          break;
        }
        case 'load-disk-slot':
          app.loadFromDiskSlot(target.getAttribute('data-slot'));
          break;
        case 'export-save':
          app.exportSaveFile();
          break;
        case 'import-save': {
          const inp = document.getElementById('save-file-input');
          if (inp) {
            inp.value = '';
            inp.click();
          }
          break;
        }

        // 組織図操作
        case 'select-unit': {
          UI.uiState.selectedUnitId = target.getAttribute('data-unit-id');
          UI.uiState.windows.forEach((w) => {
            if (w.type === 'org' || w.type === 'reorg') UI.renderSingleWindow(app, w, false);
          });
          break;
        }
        case 'toggle-collapse-unit': {
          e.stopPropagation();
          const uId = target.getAttribute('data-unit-id');
          UI.uiState.collapsedUnits[uId] = !UI.uiState.collapsedUnits[uId];
          UI.uiState.windows.forEach((w) => {
            if (w.type === 'org') UI.renderSingleWindow(app, w, false);
          });
          break;
        }
        case 'expand-all-units':
          UI.uiState.collapsedUnits = {};
          UI.renderAll(app, false);
          break;
        case 'collapse-bureaus': {
          UI.uiState.collapsedUnits = {};
          const topList = Models.getChildrenUnits(org, org.rootUnitId);
          topList.forEach((tu) => {
            Models.getChildrenUnits(org, tu.id).forEach((sub) => {
              UI.uiState.collapsedUnits[sub.id] = true;
            });
          });
          UI.renderAll(app, false);
          break;
        }
        case 'open-reorg-for': {
          UI.uiState.reorgTab = target.getAttribute('data-reorg-tab') || 'edit';
          UI.openWindow(app, 'reorg');
          break;
        }
        case 'open-hr-source': {
          UI.uiState.hrSubTab = 'board';
          UI.uiState.boardSourceUnitId = target.getAttribute('data-unit-id');
          UI.uiState.boardSelectedStaffIds = {};
          UI.openWindow(app, 'hr');
          break;
        }
        case 'focus-unit-in-org': {
          UI.uiState.selectedUnitId = target.getAttribute('data-unit-id');
          UI.uiState.collapsedUnits = {};
          UI.openWindow(app, 'org');
          UI.renderAll(app, false);
          break;
        }

        // 部署改編エディタ操作
        case 'set-reorg-tab':
          UI.uiState.reorgTab = target.getAttribute('data-tab');
          UI.uiState.windows.forEach((w) => {
            if (w.type === 'reorg') UI.renderSingleWindow(app, w, false);
          });
          break;
        case 'vtp-set-dept':
          UI.uiState.vtpDeptFilter = target.getAttribute('data-dept');
          UI.uiState.windows.forEach((w) => {
            if (w.type === 'reorg' || w.type === 'hr' || w.type === 'staff_card') UI.renderSingleWindow(app, w, false);
          });
          break;
        case 'pick-move-parent':
          UI.uiState.pickedMoveParentId = target.getAttribute('data-unit-id');
          UI.uiState.windows.forEach((w) => {
            if (w.type === 'reorg') UI.renderSingleWindow(app, w, false);
          });
          break;
        case 'pick-merge-target':
          UI.uiState.pickedMergeTargetId = target.getAttribute('data-unit-id');
          UI.uiState.windows.forEach((w) => {
            if (w.type === 'reorg') UI.renderSingleWindow(app, w, false);
          });
          break;

        case 'exec-edit-unit': {
          const uId = UI.uiState.selectedUnitId;
          const name = document.getElementById('reorg-edit-name').value;
          const typeEl = document.getElementById('reorg-edit-type');
          const customTypeEl = document.getElementById('reorg-edit-custom-type');
          const quotaEl = document.getElementById('reorg-edit-quota');
          const memo = document.getElementById('reorg-edit-memo').value;
          const params = { name, memo };
          if (typeEl) {
            params.unitType = typeEl.value;
            params.customUnitType = customTypeEl ? customTypeEl.value : '';
            params.quota = parseInt(quotaEl.value, 10);
            params.domains = getCheckedValues('reorg-edit-domain');
          }
          const res = Models.updateUnitAction(app.state, org, uId, params);
          if (!res.ok) return UI.showToast('改編エラー', res.error, 'warn');
          UI.renderAll(app, false);
          UI.showToast('編成変更を決裁', `「${res.unit.name}」（${res.unit.unitType}）を更新しました。`, 'info');
          break;
        }
        case 'exec-create-unit': {
          const parentId = UI.uiState.selectedUnitId || org.rootUnitId;
          const res = Models.createUnitAction(app.state, org, {
            parentId,
            unitType: document.getElementById('reorg-create-type').value,
            customUnitType: document.getElementById('reorg-create-custom-type').value,
            name: document.getElementById('reorg-create-name').value,
            quota: parseInt(document.getElementById('reorg-create-quota').value, 10),
            domains: getCheckedValues('reorg-create-domain'),
            memo: document.getElementById('reorg-create-memo').value
          });
          if (!res.ok) return UI.showToast('新設エラー', res.error, 'warn');
          UI.uiState.selectedUnitId = res.unit.id;
          UI.uiState.reorgTab = 'edit';
          UI.renderAll(app, false);
          UI.showToast('新部署を設置', `「${res.unit.name}」（${res.unit.unitType}）を発足させました。`, 'info');
          break;
        }
        case 'exec-split-unit': {
          const uId = UI.uiState.selectedUnitId;
          const res = Models.splitUnitAction(app.state, org, uId, {
            nameA: document.getElementById('split-name-a').value,
            unitTypeA: document.getElementById('split-type-a').value,
            quotaA: parseInt(document.getElementById('split-quota-a').value, 10),
            domainsA: getCheckedValues('split-dom-a'),
            nameB: document.getElementById('split-name-b').value,
            unitTypeB: document.getElementById('split-type-b').value,
            quotaB: parseInt(document.getElementById('split-quota-b').value, 10),
            domainsB: getCheckedValues('split-dom-b'),
            moveChildUnitIds: getCheckedValues('split-move-child'),
            placeUnderA: document.getElementById('split-place-under-a').checked,
            memo: document.getElementById('split-memo').value
          });
          if (!res.ok) return UI.showToast('分割エラー', res.error, 'warn');
          UI.uiState.selectedUnitId = res.unitB.id;
          UI.uiState.reorgTab = 'edit';
          UI.renderAll(app, false);
          UI.showToast('組織分割を実行', `「${res.unitA.name}」と「${res.unitB.name}」への分割が完了しました！`, 'info');
          break;
        }
        case 'exec-move-unit': {
          const uId = UI.uiState.selectedUnitId;
          const memo = document.getElementById('reorg-move-memo').value;
          const res = Models.moveUnitAction(app.state, org, uId, UI.uiState.pickedMoveParentId, memo);
          if (!res.ok) return UI.showToast('移管エラー', res.error, 'warn');
          UI.renderAll(app, false);
          UI.showToast('部署移管を完了', `新しい上位組織へ移管しました。`, 'info');
          break;
        }
        case 'exec-merge-unit': {
          const uId = UI.uiState.selectedUnitId;
          const res = Models.mergeUnitsAction(
            app.state,
            org,
            uId,
            UI.uiState.pickedMergeTargetId,
            document.getElementById('reorg-merge-name').value,
            document.getElementById('reorg-merge-type').value,
            document.getElementById('reorg-merge-memo').value
          );
          if (!res.ok) return UI.showToast('統合エラー', res.error, 'warn');
          UI.uiState.pickedMergeTargetId = null;
          UI.renderAll(app, false);
          UI.showToast('統合完了', `「${res.unit.name}」へ統合しました。`, 'info');
          break;
        }
        case 'exec-abolish-unit': {
          const uId = UI.uiState.selectedUnitId;
          const memo = document.getElementById('reorg-abolish-memo').value;
          const res = Models.abolishUnitAction(app.state, org, uId, memo);
          if (!res.ok) return UI.showToast('廃止エラー', res.error, 'warn');
          UI.uiState.selectedUnitId = org.rootUnitId;
          UI.uiState.reorgTab = 'edit';
          UI.renderAll(app, false);
          UI.showToast('部署廃止完了', `旧所属職員 ${res.releasedStaff}名を再配置対象へ移しました。`, 'info');
          break;
        }

        // 需要・統計・アーカイブサブタブ
        case 'force-random-event':
          forceTriggerOneEvent();
          break;
        case 'set-stats-sub':
          UI.uiState.statsSubTab = target.getAttribute('data-sub');
          UI.renderAll(app, false);
          break;
        case 'set-archive-sub':
          UI.uiState.archiveSubTab = target.getAttribute('data-sub');
          UI.renderAll(app, false);
          break;
        case 'set-tl-filter':
          UI.uiState.timelineFilter = target.getAttribute('data-filter');
          UI.renderAll(app, false);
          break;
        case 'manual-snapshot':
          Models.captureSnapshot(app.state, org, `${Models.formatYearMonth(app.state.date)} 手動記録`, 'manual');
          UI.renderAll(app, false);
          UI.showToast('組織図スナップショット保存', '過去比較ビューアに現時点の組織図を保存しました。', 'info');
          break;

        // 人事ボード・カルテ・職制
        case 'set-hr-sub':
          UI.uiState.hrSubTab = target.getAttribute('data-sub');
          UI.renderAll(app, false);
          break;
        case 'pick-board-source':
          UI.uiState.boardSourceUnitId = target.getAttribute('data-unit-id');
          UI.uiState.boardSelectedStaffIds = {};
          UI.uiState.windows.forEach((w) => {
            if (w.type === 'hr') UI.renderSingleWindow(app, w, false);
          });
          break;
        case 'pick-board-dest':
          UI.uiState.boardDestUnitId = target.getAttribute('data-unit-id');
          UI.uiState.windows.forEach((w) => {
            if (w.type === 'hr') UI.renderSingleWindow(app, w, false);
          });
          break;
        case 'board-select-unlocked': {
          const srcId = UI.uiState.boardSourceUnitId;
          org.staff.forEach((s) => {
            const match = srcId === '__idle__' ? s.unitId === null : s.unitId === srcId;
            if (match && !s.lockedUnit) UI.uiState.boardSelectedStaffIds[s.id] = true;
          });
          UI.uiState.windows.forEach((w) => {
            if (w.type === 'hr') UI.renderSingleWindow(app, w, false);
          });
          break;
        }
        case 'board-clear-selection':
          UI.uiState.boardSelectedStaffIds = {};
          UI.uiState.windows.forEach((w) => {
            if (w.type === 'hr') UI.renderSingleWindow(app, w, false);
          });
          break;
        case 'exec-board-transfer': {
          const ids = Object.keys(UI.uiState.boardSelectedStaffIds).filter((k) => UI.uiState.boardSelectedStaffIds[k]);
          const dest = UI.uiState.boardDestUnitId === '__idle__' ? null : UI.uiState.boardDestUnitId;
          const res = Models.transferMultipleStaffAction(app.state, org, ids, dest);
          if (!res.ok) return UI.showToast('異動エラー', res.error, 'warn');
          UI.uiState.boardSelectedStaffIds = {};
          UI.renderAll(app, false);
          UI.showToast('一括異動完了', `${res.movedCount}名の異動を発令しました。`, 'info');
          break;
        }
        case 'ledger-page':
          UI.uiState.ledgerPage += parseInt(target.getAttribute('data-delta'), 10) || 0;
          UI.uiState.windows.forEach((w) => {
            if (w.type === 'hr') UI.renderSingleWindow(app, w, false);
          });
          break;
        case 'toggle-staff-lock': {
          const res = Models.toggleStaffLockAction(org, target.getAttribute('data-staff-id'));
          if (res.ok) {
            UI.renderAll(app, false);
          }
          break;
        }
        case 'open-staff-card': {
          e.preventDefault();
          const stId = target.getAttribute('data-staff-id');
          const st = org.staff.find((s) => s.id === stId);
          if (st) {
            UI.openWindow(app, 'staff_card', {
              id: `win_staff_${st.id}`,
              title: `🪪 職員カルテ：${st.name}`,
              w: 500,
              h: 530,
              payload: { staffId: st.id }
            });
          }
          break;
        }
        case 'appoint-staff-pos': {
          const stId = target.getAttribute('data-staff-id');
          const posId = target.getAttribute('data-pos-id');
          const res = Models.assignStaffPositionAction(app.state, org, stId, posId);
          if (res.ok && !res.unchanged) {
            UI.renderAll(app, false);
            UI.showToast('職名任命完了', '新しい職名を発令しました。', 'info');
          }
          break;
        }
        case 'pick-recruit-dest':
          UI.uiState.recruitDestUnitId = target.getAttribute('data-unit-id');
          UI.uiState.windows.forEach((w) => {
            if (w.type === 'hr') UI.renderSingleWindow(app, w, false);
          });
          break;
        case 'exec-emergency-recruit': {
          const jt = document.getElementById('rec-job-select').value;
          const cnt = parseInt(document.getElementById('rec-count-input').value, 10) || 5;
          const dest = UI.uiState.recruitDestUnitId === '__idle__' ? null : UI.uiState.recruitDestUnitId;
          const res = Models.emergencyRecruitAction(app.state, org, jt, cnt, dest);
          if (!res.ok) return UI.showToast('採用エラー', res.error, 'warn');
          UI.renderAll(app, false);
          UI.showToast('即戦力中途採用を実施', `${res.hired.length}名が入庁しました（経費:${Data.formatMoney(res.totalCost)}）。`, 'info');
          break;
        }
        case 'auto-reshuffle-all': {
          const res = Models.autoAssignStaffAction(app.state, org, false, false);
          UI.renderAll(app, false);
          UI.showToast('全庁適材リバランス完了', `計 ${res.movedCount}名の配置を最適化しました。`, 'info');
          break;
        }

        // 職制創設・編集
        case 'create-custom-pos': {
          const res = Models.createPositionAction(app.state, org, {
            name: document.getElementById('new-pos-name').value,
            grade: parseInt(document.getElementById('new-pos-grade').value, 10),
            roleType: document.getElementById('new-pos-role').value,
            salaryMult: parseFloat(document.getElementById('new-pos-mult').value)
          });
          if (!res.ok) return UI.showToast('職制エラー', res.error, 'warn');
          UI.renderAll(app, false);
          UI.showToast('独自職名を創設しました！', `「${res.position.name}」（${res.position.grade}級）を制定しました。`, 'info');
          break;
        }
        case 'save-pos-row': {
          const pId = target.getAttribute('data-pos-id');
          const res = Models.updatePositionAction(app.state, org, pId, {
            name: document.getElementById(`pos-name-${pId}`).value,
            roleType: document.getElementById(`pos-role-${pId}`).value,
            salaryMult: parseFloat(document.getElementById(`pos-mult-${pId}`).value)
          });
          if (!res.ok) return UI.showToast('職制変更エラー', res.error, 'warn');
          UI.renderAll(app, false);
          UI.showToast('職制を更新', `「${res.position.name}」の設定を反映しました。`, 'info');
          break;
        }
        case 'delete-pos-row': {
          const res = Models.deletePositionAction(app.state, org, target.getAttribute('data-pos-id'));
          if (!res.ok) return UI.showToast('削除エラー', res.error, 'warn');
          UI.renderAll(app, false);
          break;
        }

        // オートメーション・給与・福利厚生
        case 'toggle-automation': {
          const key = target.getAttribute('data-auto-key');
          org.automation[key] = Boolean(target.checked);
          UI.renderAll(app, false);
          break;
        }
        case 'adj-salary': {
          const delta = parseInt(target.getAttribute('data-delta'), 10) || 0;
          org.hrPolicy.salaryIndex = Models.clamp(org.hrPolicy.salaryIndex + delta, 80, 125);
          Sim.recalculateOrg(app.state, org);
          UI.renderAll(app, false);
          break;
        }
        case 'adj-recruit': {
          const delta = parseInt(target.getAttribute('data-delta'), 10) || 0;
          org.hrPolicy.annualRecruitCount = Models.clamp(org.hrPolicy.annualRecruitCount + delta, 0, 200);
          UI.renderAll(app, false);
          break;
        }
        case 'toggle-welfare': {
          const wId = target.getAttribute('data-welfare-id');
          org.hrPolicy.welfare[wId] = !org.hrPolicy.welfare[wId];
          Sim.recalculateOrg(app.state, org);
          UI.renderAll(app, false);
          break;
        }
        default:
          break;
      }
    });

    // チェックボックス・セレクト変更
    document.addEventListener('change', (e) => {
      if (!app.state) return;
      if (e.target.classList.contains('board-staff-chk')) {
        UI.uiState.boardSelectedStaffIds[e.target.value] = e.target.checked;
        UI.uiState.windows.forEach((w) => {
          if (w.type === 'hr') UI.renderSingleWindow(app, w, false);
        });
        return;
      }
      const id = e.target.id;
      if (id === 'ledger-job-select') {
        UI.uiState.ledgerJob = e.target.value;
        UI.uiState.ledgerPage = 1;
        UI.renderAll(app, false);
      } else if (id === 'ledger-sort-select') {
        UI.uiState.ledgerSort = e.target.value;
        UI.renderAll(app, false);
      } else if (id === 'compare-left-select') {
        UI.uiState.compareLeftSnapId = e.target.value;
        UI.renderAll(app, false);
      } else if (id === 'compare-right-select') {
        UI.uiState.compareRightSnapId = e.target.value;
        UI.renderAll(app, false);
      } else if (id === 'save-file-input') {
        if (e.target.files && e.target.files[0]) app.importSaveFile(e.target.files[0]);
      }
    });

    // 検索入力（フォーカス・カーソル位置維持）
    document.addEventListener('input', (e) => {
      if (!app.state || !e.target) return;
      const pos = e.target.selectionStart;
      if (e.target.id === 'org-tree-search') {
        UI.uiState.orgTreeFilter = e.target.value;
        UI.uiState.windows.forEach((w) => {
          if (w.type === 'org') UI.renderSingleWindow(app, w, false);
        });
        const el = document.getElementById('org-tree-search');
        if (el) { el.focus(); try { el.setSelectionRange(pos, pos); } catch (_) {} }
      } else if (e.target.id === 'ledger-search-input') {
        UI.uiState.ledgerSearch = e.target.value;
        UI.uiState.ledgerPage = 1;
        UI.uiState.windows.forEach((w) => {
          if (w.type === 'hr') UI.renderSingleWindow(app, w, false);
        });
        const el = document.getElementById('ledger-search-input');
        if (el) { el.focus(); try { el.setSelectionRange(pos, pos); } catch (_) {} }
      } else if (e.target.classList.contains('vtp-search-input')) {
        UI.uiState.vtpSearch = e.target.value;
        const winDom = e.target.closest('.slg-window');
        const wId = winDom ? winDom.getAttribute('data-win-id') : null;
        const win = UI.uiState.windows.find((w) => w.id === wId);
        if (win) {
          UI.renderSingleWindow(app, win, false);
          const restored = document.querySelector(`#dom-${win.id} .vtp-search-input`);
          if (restored) { restored.focus(); try { restored.setSelectionRange(pos, pos); } catch (_) {} }
        }
      }
    });

    // Spaceキーで一時停止 / 再開
    document.addEventListener('keydown', (e) => {
      if (e.code !== 'Space') return;
      const tag = (e.target && e.target.tagName) || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON') return;
      e.preventDefault();
      if (app.speed > 0) app.setSpeed(0);
      else app.setSpeed(app.lastSpeedBeforePause || 1);
    });
  }

  async function init() {
    bindEvents();
    await app.probeLocalDiskApi();

    let loaded = null;
    // .exe起動時はsaves/autosave.jsonがあれば優先確認
    if (app.hasLocalDiskApi && UI.uiState.diskSaves.some((f) => f.name === 'autosave.json')) {
      try {
        const res = await fetch('/api/load?name=autosave.json', { cache: 'no-store' });
        if (res.ok) loaded = migrateLoadedState(await res.json());
      } catch (_) {}
    }
    if (!loaded) {
      loaded = app.loadFromStorage();
    }

    if (loaded) {
      app.state = loaded;
      Sim.computeInterGovEffects(app.state);
      app.state.organizations.forEach((o) => Sim.recalculateOrg(app.state, o));
      UI.openWindow(app, 'org');
      UI.openWindow(app, 'demand');
      UI.openWindow(app, 'stats');
      UI.tileWindows(app, '3pane');
      UI.renderAll(app, false);
      UI.showToast('前回のセーブデータを読み込みました', '複数ウィンドウを並べた状態で再開できます。', 'info');
    } else {
      app.state = Sim.createNewGameState({ gameMode: 'single_ai', selectedTier: 'municipality', startYear: 2025 });
      UI.openWindow(app, 'org');
      UI.openWindow(app, 'demand');
      UI.openWindow(app, 'stats');
      UI.tileWindows(app, '3pane');
      UI.openWindow(app, 'newgame');
      UI.renderAll(app, false);
    }
  }

  window.addEventListener('DOMContentLoaded', init);
  GovSim.App = app;
})();
