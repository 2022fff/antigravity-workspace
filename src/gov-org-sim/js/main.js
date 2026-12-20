(function () {
  'use strict';

  const GovSim = (window.GovSim = window.GovSim || {});
  const Data = GovSim.Data;
  const Models = GovSim.Models;
  const Sim = GovSim.Sim;
  const UI = GovSim.UI;
  const Juris = GovSim.Juris;
  const Parliament = GovSim.Parliament;

  const STORAGE_KEY = 'gov_org_sim_save_v3';

  function migrateLoadedState(parsed) {
    if (!parsed || !Array.isArray(parsed.organizations) || !parsed.date) return null;
    if (!parsed.settings) parsed.settings = { pauseOnEvent: true };
    if (typeof parsed.daysSinceLastEventResolved !== 'number') parsed.daysSinceLastEventResolved = 0;
    parsed.organizations.forEach((org) => {
      const tpl = Data.ORG_TEMPLATES.find((t) => t.tier === org.tier) || Data.ORG_TEMPLATES[2];
      if (!org.positions || org.positions.length === 0) {
        const key = org.tier === 'ministry' ? 'ministry' : org.tier === 'agency' ? 'agency' : 'local';
        org.positions = Data.DEFAULT_POSITIONS_BY_TIER[key].map((p) => Object.assign({}, p));
      }
      if (!org.automation) {
        org.automation = { autoStaffAssign: true, autoAnnualRecruit: true, autoPromote: true, autoQuotaTune: false, macroGeneralAutoAssign: false };
      } else if (org.automation.macroGeneralAutoAssign === undefined) {
        org.automation.macroGeneralAutoAssign = false;
      }
      if (!org.budgetPolicy) {
        org.budgetPolicy = { publicWorksPct: 21, welfareMedPct: 29, industryDxPct: 19 };
      }
      if (!org.annualBudgetManYen) {
        org.annualBudgetManYen = tpl.annualBudgetManYen || 14400000;
      }
      if (!org.personnelBudgetUnitScale) {
        let rawUnits = 0;
        org.staff.forEach((s) => {
          const p = Models.getPositionById(org, s.positionId);
          rawUnits += p ? p.salaryMult : 1.0;
        });
        org.personnelBudgetUnitScale = rawUnits > 0 ? (org.annualBudgetManYen / 12) * 0.162 / rawUnits : 45;
      }
      Models.ensureOrgReorgState(org);
      if (!org.enterpriseSubItems) org.enterpriseSubItems = {};
      org.units.forEach((u) => {
        if (!u.unitType) u.unitType = u.parentId === null ? '本省・本庁' : u.domains && u.domains.length > 0 ? '係' : '課';
        if (!u.overheadTier) u.overheadTier = u.parentId === null ? 'root' : Data.getUnitTypeMeta(u.unitType).overheadTier;
        if (!u.customDuties) u.customDuties = [];
        if (u.regionId === undefined) u.regionId = null;
        if (u.isRegionalOffice === undefined) u.isRegionalOffice = Boolean(u.regionId);
        if (u.supervisorUnitId === undefined) u.supervisorUnitId = null;
        if (!u.staffPriority) u.staffPriority = 'normal';
        if (u.preferredJobType === undefined) u.preferredJobType = null;
        if (u.staffLocked === undefined) u.staffLocked = false;
        if (u.isEnterprise && Models.ensureEnterpriseConfig) Models.ensureEnterpriseConfig(org, u);
      });
      const fallbackPos = org.positions[org.positions.length - 2] || org.positions[0];
      org.staff.forEach((s) => {
        if (!s.positionId) s.positionId = fallbackPos.id;
        if (!s.examCategory) s.examCategory = 'upper';
        if (!s.extension) s.extension = String(Models.randInt(2100, 8999));
      });
    });
    if (!parsed.difficulty) parsed.difficulty = 'legacy';
    Juris.ensureJurisdictionState(parsed);
    if (GovSim.GeoMap) GovSim.GeoMap.ensureMapState(parsed);
    parsed.organizations.forEach((o) => {
      if (o.domainWeights && o.domainWeights.general_affairs === undefined) o.domainWeights.general_affairs = 1.05;
      if (o.domainStats && !o.domainStats.general_affairs) {
        o.domainStats.general_affairs = { demand: 40, capacity: 40, fulfillment: 100, backlog: 0, assignedUnits: 0 };
      }
      if (Models.inferSupervisorUnitId) {
        o.units.forEach((u) => {
          if ((u.isRegionalOffice || u.regionId) && !u.supervisorUnitId) {
            u.supervisorUnitId = Models.inferSupervisorUnitId(o, u);
          }
        });
      }
      if (Parliament) Parliament.ensureParliamentState(parsed, o);
      Models.ensureFiscalStaffState(o);
      Models.ensureUnitSortOrders(o);
      if (GovSim.Campaigns) GovSim.Campaigns.ensureCampaignState(parsed, o);
    });
    if (GovSim.Campaigns) GovSim.Campaigns.ensureCampaignState(parsed, null);
    return parsed;
  }

  // セーブ容量削減：ロード時に完全再計算できる派生キャッシュ（domainBreakdowns / agg / diagnostics / spatialSummary等）を除外
  function serializeStateForSave(state) {
    return JSON.stringify(state, (key, value) => {
      if (
        key === 'domainBreakdowns' ||
        key === 'enterpriseDomainStats' ||
        key === 'budgetConstraints' ||
        key === 'affairsSummary' ||
        key === 'agg' ||
        key === 'diagnostics' ||
        key === 'interGovEffects' ||
        key === 'spatialSummary' ||
        key === 'zoneDemands' ||
        key === 'mapRuntime' ||
        key === 'supervisorCommandPct' ||
        key === 'dramaQueue' ||
        key === 'lastEnterpriseSummary' ||
        key === '_seamless' ||
        key === '_seamlessSig'
      ) {
        return undefined;
      }
      if (key === 'snapshots' && Array.isArray(value) && value.length > 25) {
        return value.slice(-25);
      }
      return value;
    });
  }

  const IDB_NAME = 'gov_org_sim_db';
  const IDB_STORE = 'saves';
  const IDB_KEY = 'autosave';

  const IdbStore = {
    isSupported() {
      return typeof indexedDB !== 'undefined' && indexedDB !== null;
    },
    _open() {
      return new Promise((resolve, reject) => {
        if (!this.isSupported()) return reject(new Error('idb_unsupported'));
        const req = indexedDB.open(IDB_NAME, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(IDB_STORE)) {
            db.createObjectStore(IDB_STORE);
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error || new Error('idb_open_failed'));
      });
    },
    async put(key, val) {
      const db = await this._open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).put(val, key);
        tx.oncomplete = () => { db.close(); resolve(true); };
        tx.onerror = () => { db.close(); reject(tx.error); };
      });
    },
    async get(key) {
      const db = await this._open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const req = tx.objectStore(IDB_STORE).get(key);
        req.onsuccess = () => { const res = req.result; db.close(); resolve(res || null); };
        req.onerror = () => { db.close(); reject(req.error); };
      });
    }
  };

  const app = {
    state: null,
    speed: 0,
    lastSpeedBeforePause: 1,
    timerId: null,
    hasLocalDiskApi: false,

    setSpeed(newSpeed) {
      if (this.speed > 0 && newSpeed === 0) this.lastSpeedBeforePause = this.speed;
      this.speed = newSpeed;
      if (this.timerId) {
        clearInterval(this.timerId);
        this.timerId = null;
      }
      if (newSpeed > 0) {
        const intervalMs = newSpeed === 1 ? 800 : newSpeed === 2 ? 380 : 160;
        this.timerId = setInterval(() => this.tick(), intervalMs);
      }
      UI.renderChrome(this);
    },

    tick() {
      if (!this.state) return;
      const prevMonth = this.state.date.month;
      const notes = Sim.stepDay(this.state);

      let shouldPause = false;
      let hasMajorNote = false;
      notes.forEach((n) => {
        UI.showToast(n.title, n.body, n.severity || (n.type === 'era' ? 'warn' : 'info'));
        if (n.autoPause) shouldPause = true;
        if (n.type === 'event' || n.type === 'resolved' || n.type === 'reorg' || n.type === 'era' || n.type === 'annual') {
          hasMajorNote = true;
        }
      });
      if (shouldPause && this.speed > 0) this.setSpeed(0);

      if (this.state.date.month !== prevMonth) {
        this.saveToStorage(true);
        if (this.hasLocalDiskApi) this.saveToDiskSlot('autosave', true);
      }
      UI.renderAll(this, !hasMajorNote);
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
      const payload = serializeStateForSave(this.state);
      let lsOk = false;
      try {
        localStorage.setItem(STORAGE_KEY, payload);
        lsOk = true;
      } catch (_) {
        lsOk = false;
      }
      if (IdbStore.isSupported()) {
        IdbStore.put(IDB_KEY, payload)
          .then(() => {
            this._storageWarned = false;
            if (!silent) UI.showToast('クイック保存完了', '現在の進行状態を保存しました（IndexedDB対応）。', 'info');
          })
          .catch(() => {
            if (lsOk) {
              this._storageWarned = false;
              if (!silent) UI.showToast('クイック保存完了', '現在の進行状態を保存しました。', 'info');
            } else if (!silent || !this._storageWarned) {
              this._storageWarned = true;
              UI.showToast('⚠️ 保存容量上限エラー', 'ブラウザ保存の上限に達しました。JSONファイル出力またはEXE版ローカル保存をご利用ください。', 'critical');
            }
          });
      } else if (lsOk) {
        this._storageWarned = false;
        if (!silent) UI.showToast('クイック保存完了', '現在の進行状態を保存しました。', 'info');
      } else if (!silent || !this._storageWarned) {
        this._storageWarned = true;
        UI.showToast('⚠️ 保存容量上限エラー', 'ブラウザ保存の上限に達しました。JSONファイル出力またはEXE版ローカル保存をご利用ください。', 'critical');
      }
    },

    async loadFromIdb() {
      if (!IdbStore.isSupported()) return null;
      try {
        const raw = await IdbStore.get(IDB_KEY);
        if (!raw) return null;
        return migrateLoadedState(typeof raw === 'string' ? JSON.parse(raw) : raw);
      } catch (_) {
        return null;
      }
    },

    loadFromStorage() {
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return null;
        return migrateLoadedState(JSON.parse(raw));
      } catch (_) {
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
          body: serializeStateForSave(this.state)
        });
        if (res.ok) {
          await this.refreshDiskSaves();
          if (!silent) {
            UI.showToast('ローカル保存完了', `saves/${cleanSlot}.json に直接保存しました。`, 'info');
            UI.renderAll(this, false);
          }
        }
      } catch (_) {
        if (!silent) UI.showToast('ローカル保存失敗', '書き込みに失敗しました。', 'warn');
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
        UI.showToast('読込完了', `${fileName} を復元しました。`, 'info');
      } catch (_) {
        UI.showToast('読込エラー', 'ファイルの読み込みに失敗しました。', 'critical');
      }
    },

    exportSaveFile() {
      if (!this.state) return;
      const blob = new Blob([serializeStateForSave(this.state)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const d = this.state.date;
      a.href = url;
      a.download = `gov-org-sim_${d.year}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      UI.showToast('JSON出力完了', 'セーブファイルを書き出しました。', 'info');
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
          UI.showToast('読込エラー', '有効なセーブファイルではありません。', 'critical');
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

  const UI_SCALE_STORAGE_KEY = 'gov_org_sim_ui_scale';

  function applyUiScale(scale, save) {
    const clamped = Models.clamp(Math.round((Number(scale) || 1.0) * 10) / 10, 0.8, 1.4);
    UI.uiState.uiScale = clamped;
    document.documentElement.style.setProperty('--ui-scale', String(clamped));
    if (save !== false) {
      try {
        localStorage.setItem(UI_SCALE_STORAGE_KEY, String(clamped));
      } catch (_) {}
    }
    if (app.state) {
      UI.renderChrome(app);
      if (UI.uiState.lastTileMode) {
        UI.tileWindows(app, UI.uiState.lastTileMode);
      } else {
        UI.clampAllWindowsToStage();
      }
    }
  }

  function loadSavedUiScale() {
    try {
      const raw = localStorage.getItem(UI_SCALE_STORAGE_KEY);
      if (raw) {
        const parsed = parseFloat(raw);
        if (!isNaN(parsed)) return Models.clamp(parsed, 0.8, 1.4);
      }
    } catch (_) {}
    return 1.0;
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
    const instance = Sim.createEventInstance(state, chosen);
    const pInfo = Sim.getEventPhaseInfo(instance);
    state.activeEvents.push(instance);
    state.organizations.forEach((org) => {
      Models.addHistory(state, org, { category: 'event', subType: chosen.severity, title: `【時事発生】${chosen.title}`, detail: chosen.desc });
      Sim.recalculateOrg(state, org, { smoothDemand: true });
    });
    if (state.settings && state.settings.pauseOnEvent) app.setSpeed(0);
    UI.renderAll(app, false);
    UI.showToast(
      `時事発生（${pInfo.curveLabel}）：${chosen.title}`,
      `${chosen.desc}\n💡 ${chosen.hint}`,
      chosen.severity
    );
  }

  // ====== ホバー解説ツールチップ制御（実測幅ベースでWQHDでも見切れ防止） ======
  function bindTooltips() {
    const tipEl = document.getElementById('tooltip-root');
    if (!tipEl) return;

    document.addEventListener('mouseover', (e) => {
      const host = e.target.closest('[data-tip]');
      if (!host) {
        tipEl.style.display = 'none';
        return;
      }
      const text = host.getAttribute('data-tip');
      if (!text) return;
      tipEl.textContent = text;
      tipEl.style.display = 'block';
    });

    document.addEventListener('mousemove', (e) => {
      if (tipEl.style.display !== 'block') return;
      const tipW = tipEl.offsetWidth || 320;
      const tipH = tipEl.offsetHeight || 100;
      const x = Math.min(e.clientX + 16, window.innerWidth - tipW - 12);
      const y = Math.min(e.clientY + 18, window.innerHeight - tipH - 12);
      tipEl.style.left = `${Math.max(8, x)}px`;
      tipEl.style.top = `${Math.max(8, y)}px`;
    });

    document.addEventListener('mouseout', (e) => {
      if (e.target.closest('[data-tip]') && (!e.relatedTarget || !e.relatedTarget.closest('[data-tip]'))) {
        tipEl.style.display = 'none';
      }
    });
  }

  // ====== 右クリック・コンテキストメニュー制御（Point 1） ======
  function bindRightClickContextMenu() {
    document.addEventListener('contextmenu', (e) => {
      if (!app.state) return;
      const org = UI.getActiveOrg(app.state);

      const unitHost = e.target.closest('[data-ctx-unit]');
      if (unitHost) {
        e.preventDefault();
        const uId = unitHost.getAttribute('data-ctx-unit');
        const u = Models.getUnitById(org, uId);
        if (!u) return;
        UI.uiState.selectedUnitId = u.id;
        UI.uiState.windows.forEach((w) => {
          if (w.type === 'org' || w.type === 'reorg') UI.renderSingleWindow(app, w, false);
        });
        const isRoot = u.parentId === null;
        const hasChildren = Models.getChildrenUnits(org, u.id).length > 0;

        UI.openContextMenu(e.clientX, e.clientY, `[${u.unitType}] ${u.name}`, [
          { label: '🔍 部署実態・分掌パネルを表示', action: 'focus-unit-in-org', attrs: { 'data-unit-id': u.id } },
          { label: '➕ 傘下に新部署を設置...', action: 'open-reorg-for', attrs: { 'data-reorg-tab': 'create' } },
          { label: '✏️ 名称・区分・定員・業務を編集...', action: 'open-reorg-for', attrs: { 'data-reorg-tab': 'edit' } },
          { label: '✂️ この部署を2つに分割...', action: 'open-reorg-for', attrs: { 'data-reorg-tab': 'split' }, disabled: isRoot },
          { label: '📦 別の部課へ移管（移動）...', action: 'open-reorg-for', attrs: { 'data-reorg-tab': 'move' }, disabled: isRoot },
          { label: '🔗 他部署と統合...', action: 'open-reorg-for', attrs: { 'data-reorg-tab': 'merge' }, disabled: isRoot },
          { label: '🧭 D&D構造エディタで移管・建制順編集...', action: 'open-win', attrs: { 'data-win-type': 'org_editor' } },
          { sep: true },
          { label: '🔄 傘下を一括改編（係→班など）...', action: 'open-bulk-for', attrs: { 'data-unit-id': isRoot ? 'all' : u.id }, disabled: !hasChildren && !isRoot },
          { label: '👥 所属職員・異動ボードを開く', action: 'open-hr-source', attrs: { 'data-unit-id': u.id } },
          { label: '📂 傘下を折りたたむ / 展開', action: 'toggle-collapse-unit', attrs: { 'data-unit-id': u.id }, disabled: !hasChildren || isRoot },
          { label: '⬆️ 建制順を1つ上へ', action: 'reorder-unit', attrs: { 'data-unit-id': u.id, 'data-dir': 'up' }, disabled: isRoot || org.aiControlled },
          { label: '⬇️ 建制順を1つ下へ', action: 'reorder-unit', attrs: { 'data-unit-id': u.id, 'data-dir': 'down' }, disabled: isRoot || org.aiControlled },
          { label: '⏫ 建制順を筆頭（最上位）へ', action: 'reorder-unit', attrs: { 'data-unit-id': u.id, 'data-dir': 'top' }, disabled: isRoot || org.aiControlled },
          { sep: true },
          { label: '🗑️ この部署を廃止...', action: 'open-reorg-for', attrs: { 'data-reorg-tab': 'abolish' }, danger: true, disabled: isRoot }
        ]);
        return;
      }

      const staffHost = e.target.closest('[data-ctx-staff]');
      if (staffHost) {
        e.preventDefault();
        const stId = staffHost.getAttribute('data-ctx-staff');
        const st = org.staff.find((s) => s.id === stId);
        if (!st) return;
        const pos = Models.getPositionById(org, st.positionId);
        UI.openContextMenu(e.clientX, e.clientY, `職員：${st.name}（${pos ? pos.name : ''}）`, [
          { label: '🪪 名刺・人事記録カードを開く', action: 'open-staff-card', attrs: { 'data-staff-id': st.id } },
          { label: '🔀 異動ボードでこの部署を開く', action: 'open-hr-source', attrs: { 'data-unit-id': st.unitId || '__idle__' } },
          { label: st.lockedUnit ? '🔓 専任固定ロックを解除' : '📌 現部署に専任固定ロック', action: 'toggle-staff-lock', attrs: { 'data-staff-id': st.id } }
        ]);
        return;
      }

      const domHost = e.target.closest('[data-ctx-domain]');
      if (domHost) {
        e.preventDefault();
        const dId = domHost.getAttribute('data-ctx-domain');
        const d = Data.DOMAIN_MAP[dId];
        if (!d) return;
        const firstUnit = org.units.find((u) => u.domains && u.domains.indexOf(dId) !== -1);
        UI.openContextMenu(e.clientX, e.clientY, `分野：${d.name}`, [
          {
            label: '🗂️ 担当部署を組織図で表示',
            action: 'focus-unit-in-org',
            attrs: { 'data-unit-id': firstUnit ? firstUnit.id : org.rootUnitId }
          },
          { label: `➕ 「${d.shortName}」担当の新係を設置...`, action: 'ctx-create-domain-unit', attrs: { 'data-domain-id': d.id } }
        ]);
        return;
      }

      if (e.target.closest('#desktop-stage') && !e.target.closest('.slg-window')) {
        e.preventDefault();
        UI.openContextMenu(e.clientX, e.clientY, 'デスクトップ操作メニュー', [
          { label: '📐 ウィンドウを左右2分割に整列', action: 'tile-wins', attrs: { 'data-mode': '2col' } },
          { label: '📐 ワイド3列に整列（WQHD推奨）', action: 'tile-wins', attrs: { 'data-mode': '3col' } },
          { label: '📐 ウィンドウを3画面に整列', action: 'tile-wins', attrs: { 'data-mode': '3pane' } },
          { sep: true },
          { label: '🗂️ 組織図・部署実態を開く', action: 'open-win', attrs: { 'data-win-type': 'org' } },
          { label: '🔄 一括組織改編を開く', action: 'open-win', attrs: { 'data-win-type': 'bulk' } },
          { label: '📈 予算配分・統計グラフを開く', action: 'open-win', attrs: { 'data-win-type': 'stats' } },
          { label: '❓ 用語・パラメータ解説を開く', action: 'open-win', attrs: { 'data-win-type': 'help' } },
          { sep: true },
          {
            label: app.speed > 0 ? '⏸ 時間を一時停止' : '▶ 時間進行を再開 (1x)',
            action: 'set-speed',
            attrs: { 'data-speed': app.speed > 0 ? '0' : '1' }
          }
        ]);
      }
    });
  }

  function bindWindowDragAndResize() {
    let dragInfo = null;

    document.addEventListener('mousedown', (e) => {
      if (!e.target.closest('.ctx-menu')) {
        UI.closeContextMenu();
      }

      const winDom = e.target.closest('.slg-window');
      if (winDom) {
        const wId = winDom.getAttribute('data-win-id');
        if (wId && UI.uiState.focusedWinId !== wId) UI.focusWindow(wId);
      }
      if (e.target.closest('.win-ctrl-btn')) return;

      const dragBar = e.target.closest('[data-drag-win]');
      if (dragBar) {
        const wId = dragBar.getAttribute('data-drag-win');
        const win = UI.uiState.windows.find((w) => w.id === wId);
        if (win && !win.maximized) {
          UI.uiState.lastTileMode = null;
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
          UI.uiState.lastTileMode = null;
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
        dragInfo.win.y = Models.clamp(dragInfo.origY + dy, 0, Math.max(0, sh - 34));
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

  function applyCollapseToDivisions(org) {
    UI.uiState.collapsedUnits = {};
    org.units.forEach((u) => {
      if (u.parentId === null) return;
      const ch = Models.getChildrenUnits(org, u.id);
      if (ch.length > 0 && ch.every((c) => Models.getChildrenUnits(org, c.id).length === 0)) {
        UI.uiState.collapsedUnits[u.id] = true;
      }
    });
  }

  function captureReorgFormDraft() {
    const nameAEl = document.getElementById('split-name-a');
    if (nameAEl) {
      const typeAEl = document.getElementById('split-type-a');
      const typeBEl = document.getElementById('split-type-b');
      const nameBEl = document.getElementById('split-name-b');
      const qAEl = document.getElementById('split-quota-a');
      const qBEl = document.getElementById('split-quota-b');
      const memoEl = document.getElementById('split-memo');
      UI.uiState.splitFormDraft = {
        unitId: UI.uiState.selectedUnitId,
        nameA: nameAEl.value,
        nameB: nameBEl ? nameBEl.value : '',
        typeA: typeAEl ? typeAEl.value : '係',
        typeB: typeBEl ? typeBEl.value : '係',
        quotaA: qAEl ? qAEl.value : '3',
        quotaB: qBEl ? qBEl.value : '3',
        domA: getCheckedValues('split-dom-a'),
        domB: getCheckedValues('split-dom-b'),
        moveChildren: getCheckedValues('split-move-child'),
        memo: memoEl ? memoEl.value : ''
      };
    }
    const moveMemoEl = document.getElementById('reorg-move-memo');
    if (moveMemoEl) {
      UI.uiState.moveFormMemo = moveMemoEl.value;
    }
  }

  function bindOrgEditorDragAndDrop() {
    let activeDrag = null; // { srcId, srcParentId, srcName, srcType, srcRow, startX, startY, lastX, lastY, started, ghostEl, lastDropRow, lastDropMode, rafId }

    function clearDropClasses() {
      if (activeDrag && activeDrag.lastDropRow) {
        activeDrag.lastDropRow.classList.remove('drop-inside', 'drop-before', 'drop-after');
        activeDrag.lastDropRow = null;
      }
      if (activeDrag) activeDrag.lastDropMode = null;
    }

    function cleanupDrag() {
      if (!activeDrag) return;
      if (activeDrag.rafId) cancelAnimationFrame(activeDrag.rafId);
      clearDropClasses();
      if (activeDrag.srcRow) activeDrag.srcRow.classList.remove('dragging');
      if (activeDrag.ghostEl && activeDrag.ghostEl.parentNode) {
        activeDrag.ghostEl.parentNode.removeChild(activeDrag.ghostEl);
      }
      document.body.classList.remove('is-org-dragging');
      activeDrag = null;
    }

    function updateDropTarget(clientX, clientY) {
      if (!activeDrag || !activeDrag.started || !app.state) return;
      if (activeDrag.ghostEl) {
        activeDrag.ghostEl.style.left = `${clientX + 14}px`;
        activeDrag.ghostEl.style.top = `${clientY + 12}px`;
      }

      const elUnder = document.elementFromPoint(clientX, clientY);
      const row = elUnder && elUnder.closest ? elUnder.closest('.org-dnd-row') : null;
      const actionEl = activeDrag.ghostEl ? activeDrag.ghostEl.querySelector('.dnd-ghost-action') : null;

      if (!row) {
        clearDropClasses();
        if (actionEl) actionEl.textContent = 'ホイールや画面上下端でスクロールして移動先を選択…（Escで中断）';
        return;
      }

      const targetId = row.getAttribute('data-dnd-unit-id');
      if (!targetId || targetId === activeDrag.srcId) {
        clearDropClasses();
        if (actionEl) actionEl.textContent = '移動先の部・課・係へカーソルを合わせてください';
        return;
      }

      const org = UI.getActiveOrg(app.state);
      const desc = Models.getProjectedDescendantUnitIds
        ? Models.getProjectedDescendantUnitIds(org, activeDrag.srcId)
        : Models.getDescendantUnitIds(org, activeDrag.srcId);
      if (desc.indexOf(targetId) !== -1) {
        clearDropClasses();
        if (actionEl) actionEl.textContent = '⚠️ 自分の傘下部署へは移管できません';
        return;
      }

      const targetParentId = row.getAttribute('data-dnd-parent-id') || null;
      const targetName = row.getAttribute('data-dnd-unit-name') || '対象部署';
      const isTargetPlanned = row.getAttribute('data-dnd-is-planned') === '1';
      let mode = 'inside';
      if (
        !activeDrag.srcIsPlanned &&
        !isTargetPlanned &&
        activeDrag.srcParentId &&
        targetParentId &&
        activeDrag.srcParentId === targetParentId
      ) {
        const rect = row.getBoundingClientRect();
        const relY = rect.height > 0 ? (clientY - rect.top) / rect.height : 0.5;
        if (relY < 0.28) mode = 'before';
        else if (relY > 0.72) mode = 'after';
        else mode = 'inside';
      }

      if (activeDrag.lastDropRow && activeDrag.lastDropRow !== row) clearDropClasses();
      activeDrag.lastDropRow = row;
      activeDrag.lastDropMode = mode;
      row.classList.toggle('drop-before', mode === 'before');
      row.classList.toggle('drop-after', mode === 'after');
      row.classList.toggle('drop-inside', mode === 'inside');

      if (actionEl) {
        if (mode === 'before') {
          actionEl.textContent = `⬆️ 「${targetName}」の上へ建制順変更（0Pt）`;
        } else if (mode === 'after') {
          actionEl.textContent = `⬇️ 「${targetName}」の下へ建制順変更（0Pt）`;
        } else if (activeDrag.srcIsPlanned) {
          actionEl.textContent = `📦 新設予定の設置先を「${targetName}」傘下へ変更（0Pt）`;
        } else {
          actionEl.textContent = `📦 「${targetName}」の傘下へ所属移管（3Pt）`;
        }
      }
    }

    function getActiveScrollWrap() {
      return document.getElementById('org-editor-compare-right') || document.getElementById('org-editor-tree-wrap');
    }

    function autoScrollLoop() {
      if (!activeDrag || !activeDrag.started) return;
      const wrap = getActiveScrollWrap();
      if (wrap) {
        const rect = wrap.getBoundingClientRect();
        const edge = 72;
        let dy = 0;
        if (activeDrag.lastY >= rect.top - 40 && activeDrag.lastY < rect.top + edge) {
          const ratio = Models.clamp((rect.top + edge - activeDrag.lastY) / edge, 0.15, 1.3);
          dy = -Math.round(4 + ratio * 14);
        } else if (activeDrag.lastY > rect.bottom - edge && activeDrag.lastY <= rect.bottom + 40) {
          const ratio = Models.clamp((activeDrag.lastY - (rect.bottom - edge)) / edge, 0.15, 1.3);
          dy = Math.round(4 + ratio * 14);
        }
        if (dy !== 0) {
          const before = wrap.scrollTop;
          wrap.scrollTop += dy;
          if (wrap.scrollTop !== before) {
            updateDropTarget(activeDrag.lastX, activeDrag.lastY);
          }
        }
      }
      activeDrag.rafId = requestAnimationFrame(autoScrollLoop);
    }

    document.addEventListener('mousedown', (e) => {
      if (e.button !== 0 || !app.state) return;
      if (e.target.closest('button, input, select, textarea, a, label')) return;
      const row = e.target.closest ? e.target.closest('.org-dnd-row[data-dnd-can-drag="1"]') : null;
      if (!row) return;
      const org = UI.getActiveOrg(app.state);
      if (org.aiControlled) return;

      activeDrag = {
        srcId: row.getAttribute('data-dnd-unit-id'),
        srcParentId: row.getAttribute('data-dnd-parent-id') || null,
        srcName: row.getAttribute('data-dnd-unit-name') || '',
        srcType: row.getAttribute('data-dnd-unit-type') || '',
        srcIsPlanned: row.getAttribute('data-dnd-is-planned') === '1',
        srcRow: row,
        startX: e.clientX,
        startY: e.clientY,
        lastX: e.clientX,
        lastY: e.clientY,
        started: false,
        ghostEl: null,
        lastDropRow: null,
        lastDropMode: null,
        rafId: null
      };
    });

    document.addEventListener('mousemove', (e) => {
      if (!activeDrag) return;
      activeDrag.lastX = e.clientX;
      activeDrag.lastY = e.clientY;
      if (!activeDrag.started) {
        const dist = Math.hypot(e.clientX - activeDrag.startX, e.clientY - activeDrag.startY);
        if (dist < 5) return;
        activeDrag.started = true;
        activeDrag.srcRow.classList.add('dragging');
        document.body.classList.add('is-org-dragging');
        const ghost = document.createElement('div');
        ghost.id = 'dnd-ghost-card';
        ghost.className = 'dnd-ghost-card';
        ghost.innerHTML = `
          <div><span class="lvl-tag" style="background:#1d4ed8; color:#fff;">${UI.esc(activeDrag.srcType)}</span> <strong>${UI.esc(activeDrag.srcName)}</strong></div>
          <div class="dnd-ghost-action">移動先を選択（ホイールでスクロール可）</div>
        `;
        document.body.appendChild(ghost);
        activeDrag.ghostEl = ghost;
        activeDrag.rafId = requestAnimationFrame(autoScrollLoop);
      }
      e.preventDefault();
      updateDropTarget(e.clientX, e.clientY);
    });

    // ドラッグ中でもマウスホイールでツリー（対照右ペイン含む）を自由にスクロール可能！
    document.addEventListener(
      'wheel',
      (e) => {
        if (!activeDrag || !activeDrag.started) return;
        const wrap = getActiveScrollWrap();
        if (!wrap) return;
        e.preventDefault();
        wrap.scrollTop += e.deltaY;
        updateDropTarget(activeDrag.lastX, activeDrag.lastY);
      },
      { passive: false }
    );

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && activeDrag) {
        cleanupDrag();
      }
    });

    document.addEventListener('mouseup', () => {
      if (!activeDrag) return;
      if (!activeDrag.started || !activeDrag.lastDropRow || !app.state) {
        cleanupDrag();
        return;
      }

      const srcId = activeDrag.srcId;
      const srcIsPlanned = activeDrag.srcIsPlanned;
      const targetId = activeDrag.lastDropRow.getAttribute('data-dnd-unit-id');
      const mode = activeDrag.lastDropMode || 'inside';
      cleanupDrag();

      if (!targetId || targetId === srcId) return;
      const org = UI.getActiveOrg(app.state);
      if (org.aiControlled) return;

      if (srcIsPlanned && Models.reparentPlannedUnitAction) {
        const rep = Models.reparentPlannedUnitAction(app.state, org, srcId, targetId);
        if (!rep.ok) return UI.showToast('設置先変更エラー', rep.error, 'warn');
        if (!rep.unchanged) {
          UI.renderAll(app, false);
          UI.showToast('📦 新設予定の設置先を変更', `${rep.plan.summary}（追加0Pt）`, 'info');
        }
        return;
      }

      if (mode === 'before' || mode === 'after') {
        const r = Models.reorderUnitToPositionAction(app.state, org, srcId, targetId, mode);
        if (!r.ok) return UI.showToast('建制順変更エラー', r.error, 'warn');
        UI.renderAll(app, false);
        UI.showToast('⬆️⬇️ 建制順を変更（ドラッグ）', `「${r.unit.name}」を同階層内 ${r.newRank}/${r.total}番目へ移動しました（0Pt）。`, 'info');
      } else {
        const srcUnit = Models.getUnitById(org, srcId);
        if (srcUnit && srcUnit.parentId === targetId) return;
        const res = Models.queueReorgPlanAction(app.state, org, 'move', {
          unitId: srcId,
          newParentId: targetId,
          memo: '対照D&D構造エディタからドラッグ移管'
        });
        if (!res.ok) return UI.showToast('所属移管エラー', res.error, 'warn');
        const nextInfo = Models.getNextReorgDateInfo(app.state.date, org);
        UI.renderAll(app, false);
        UI.showToast('📦 所属移管案を登録（ドラッグ）', `${res.plan.summary}（−${res.cost}Pt確保・${nextInfo.shortLabel}発令）`, 'info');
      }
    });
  }

  let suppressMapClickUntil = 0;

  function bindMapPanAndZoom() {
    let panDrag = null;

    document.addEventListener(
      'wheel',
      (e) => {
        const wrap = e.target && e.target.closest ? e.target.closest('.map-svg-wrap[data-map-viewport="1"]') : null;
        if (!wrap || !app.state) return;
        const svgEl = wrap.querySelector('.geo-map-svg');
        if (!svgEl) return;
        e.preventDefault();
        const curZoom = Number(UI.uiState.mapZoom) || 1.0;
        const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
        const nextZoom = Math.max(1.0, Math.min(3.0, Math.round(curZoom * factor * 100) / 100));
        UI.uiState.mapZoom = nextZoom;
        if (nextZoom <= 1.01) {
          UI.uiState.mapPanX = 0;
          UI.uiState.mapPanY = 0;
        }
        if (GovSim.UIPanes && GovSim.UIPanes.applyLiveMapViewBox) {
          GovSim.UIPanes.applyLiveMapViewBox(svgEl, UI.uiState);
        }
      },
      { passive: false }
    );

    document.addEventListener('mousedown', (e) => {
      if (e.button !== 0 || !app.state) return;
      const wrap = e.target && e.target.closest ? e.target.closest('.map-svg-wrap[data-map-viewport="1"]') : null;
      if (!wrap) return;
      const svgEl = wrap.querySelector('.geo-map-svg');
      if (!svgEl) return;
      const rect = svgEl.getBoundingClientRect();
      const baseVw = Number(svgEl.getAttribute('data-base-vw')) || 800;
      const baseVh = Number(svgEl.getAttribute('data-base-vh')) || 560;
      const zoom = Math.max(1.0, Number(UI.uiState.mapZoom) || 1.0);
      panDrag = {
        wrap,
        svgEl,
        startX: e.clientX,
        startY: e.clientY,
        origPanX: Number(UI.uiState.mapPanX) || 0,
        origPanY: Number(UI.uiState.mapPanY) || 0,
        scaleX: (baseVw / zoom) / Math.max(1, rect.width),
        scaleY: (baseVh / zoom) / Math.max(1, rect.height),
        moved: false
      };
    });

    document.addEventListener('mousemove', (e) => {
      if (!panDrag) return;
      const dx = e.clientX - panDrag.startX;
      const dy = e.clientY - panDrag.startY;
      if (!panDrag.moved && Math.hypot(dx, dy) < 5) return;
      panDrag.moved = true;
      panDrag.wrap.classList.add('is-panning');
      UI.uiState.mapPanX = panDrag.origPanX - dx * panDrag.scaleX;
      UI.uiState.mapPanY = panDrag.origPanY - dy * panDrag.scaleY;
      if (GovSim.UIPanes && GovSim.UIPanes.applyLiveMapViewBox) {
        GovSim.UIPanes.applyLiveMapViewBox(panDrag.svgEl, UI.uiState);
      }
    });

    document.addEventListener('mouseup', () => {
      if (!panDrag) return;
      if (panDrag.moved) {
        panDrag.wrap.classList.remove('is-panning');
        suppressMapClickUntil = Date.now() + 180;
      }
      panDrag = null;
    });
  }

  function bindEvents() {
    bindWindowDragAndResize();
    bindTooltips();
    bindRightClickContextMenu();
    bindOrgEditorDragAndDrop();
    bindMapPanAndZoom();

    document.addEventListener('click', (e) => {
      if (e.target && e.target.closest) {
        const okBtn = e.target.closest('[data-confirm-ok="1"]');
        if (okBtn) {
          UI.closeConfirmDialog(true);
          return;
        }
        const cancelBtn = e.target.closest('button[data-confirm-cancel="1"]');
        if (cancelBtn) {
          UI.closeConfirmDialog(false);
          return;
        }
        if (e.target.classList && e.target.classList.contains('confirm-backdrop')) {
          UI.closeConfirmDialog(false);
          return;
        }
      }
      const target = e.target.closest('[data-action]');
      if (!target) return;
      const action = target.getAttribute('data-action');
      if (action === 'map-select-region' && Date.now() < suppressMapClickUntil) return;
      UI.closeContextMenu();
      const tipEl = document.getElementById('tooltip-root');
      if (tipEl) tipEl.style.display = 'none';

      if (action && action.indexOf('staffcard-pick-dest:') === 0) {
        const parts = action.split(':');
        const winId = parts[1];
        const staffId = parts[2];
        const destVal = target.getAttribute('data-unit-id');
        const org = UI.getActiveOrg(app.state);
        if (!org.aiControlled) {
          Models.transferStaffAction(app.state, org, staffId, destVal === '__idle__' ? null : destVal, false);
          const win = UI.uiState.windows.find((w) => w.id === winId);
          if (win) win.payload.pickedDestUnitId = destVal;
          UI.renderAll(app, false);
          UI.showToast('異動発令完了', '指定した部署へ異動させました。', 'info');
        }
        return;
      }

      if (action === 'modal-close') {
        const insideDialog = e.target && e.target.closest && e.target.closest('[data-stop-modal-close="1"]');
        const isCloseBtn = e.target && e.target.closest && e.target.closest('button[data-action="modal-close"]');
        if (insideDialog && !isCloseBtn) return;
        return UI.closeModal(app);
      }
      if (UI.uiState.causalPopoverOpen && action !== 'toggle-causal-panel' && target.closest && target.closest('#causal-diag-root')) {
        UI.uiState.causalPopoverOpen = false;
        UI.renderChrome(app);
      }
      if (action === 'nav-select') {
        const navId = target.getAttribute('data-nav');
        if (navId && UI.openNavCategory) UI.openNavCategory(app, navId);
        return;
      }
      if (action === 'drawer-switch-tab') {
        const tabType = target.getAttribute('data-win-type');
        if (tabType) UI.openWindow(app, tabType);
        return;
      }
      if (action === 'drawer-toggle-wide') {
        UI.uiState.drawerWide = !UI.uiState.drawerWide;
        UI.renderAll(app, false);
        return;
      }
      if (action === 'drawer-close') {
        return UI.closeDrawer(app);
      }

      if (action === 'win-close') return UI.closeWindow(app, target.getAttribute('data-win-id'));
      if (action === 'win-min') {
        return UI.closeWindow(app, target.getAttribute('data-win-id'));
      }
      if (action === 'win-max') {
        UI.uiState.drawerWide = !UI.uiState.drawerWide;
        UI.renderAll(app, false);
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
        UI.renderChrome(app);
        return;
      }
      if (action === 'adj-ui-scale') {
        const delta = parseFloat(target.getAttribute('data-delta')) || 0;
        applyUiScale((UI.uiState.uiScale || 1.0) + delta, true);
        return;
      }
      if (action === 'reset-ui-scale') {
        applyUiScale(1.0, true);
        return;
      }

      // 新規ゲーム選択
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
      if (action === 'pick-ng-style') {
        const box = document.getElementById('newgame-form-box');
        if (box) box.setAttribute('data-sel-style', target.getAttribute('data-style'));
        document.querySelectorAll('#ng-style-grid .choice-card').forEach((c) => c.classList.remove('selected'));
        target.classList.add('selected');
        return;
      }
      if (action === 'pick-ng-difficulty') {
        const box = document.getElementById('newgame-form-box');
        if (box) box.setAttribute('data-sel-difficulty', target.getAttribute('data-difficulty'));
        document.querySelectorAll('#ng-diff-grid .choice-card').forEach((c) => c.classList.remove('selected'));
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
      if (action === 'roll-random-org-name') {
        const box = document.getElementById('newgame-form-box');
        const tier = box ? box.getAttribute('data-sel-tier') : 'municipality';
        const inp = document.getElementById('ng-custom-name');
        if (inp && Data.pickRandomOrgName) {
          let nextName = Data.pickRandomOrgName(tier);
          for (let tries = 0; tries < 5 && nextName === inp.value; tries++) {
            nextName = Data.pickRandomOrgName(tier);
          }
          inp.value = nextName;
        }
        return;
      }
      if (action === 'start-newgame-confirm') {
        const box = document.getElementById('newgame-form-box');
        const customInput = document.getElementById('ng-custom-name');
        const randChk = document.getElementById('ng-randomize-chk');
        const config = {
          gameMode: box ? box.getAttribute('data-sel-mode') : 'single_ai',
          selectedTier: box ? box.getAttribute('data-sel-tier') : 'municipality',
          namingStyle: box ? box.getAttribute('data-sel-style') : 'functional',
          startYear: box ? parseInt(box.getAttribute('data-sel-year'), 10) : 2025,
          difficulty: box ? box.getAttribute('data-sel-difficulty') || 'normal' : 'normal',
          randomizeStart: randChk ? Boolean(randChk.checked) : true,
          customOrgName: customInput ? customInput.value : ''
        };
        const launchNewGame = () => {
          app.setSpeed(0);
          app.state = Sim.createNewGameState(config);
          UI.uiState.selectedUnitId = null;
          UI.uiState.collapsedUnits = {};
          UI.uiState.mapScale = null;
          UI.uiState.mapSelectedRegionId = null;
          UI.uiState.mapDossierCollapsed = false;
          UI.uiState.mapZoom = 1.0;
          UI.uiState.mapPanX = 0;
          UI.uiState.mapPanY = 0;
          UI.uiState._kpiPrev = {};
          UI.closeModal(app);
          UI.closeDrawer(app);
          app.saveToStorage(true);
          if (app.hasLocalDiskApi) app.saveToDiskSlot('autosave', true);
          UI.renderAll(app, false);
          const org = UI.getActiveOrg(app.state);
          if (GovSim.SeamlessMap && GovSim.GeoMap) {
            const sc = GovSim.GeoMap.getMapScaleForTier(org.tier);
            const key = sc === 'national' ? 'national' : sc === 'prefecture' ? 'player_prefecture' : 'player_municipality';
            GovSim.SeamlessMap.flyTo(app, key, null, true);
          }
          UI.showToast(`${org.name}（${org.staff.length.toLocaleString()}名）始動！`, '地図をホイール拡大縮小して全国〜管内地区を視察したり、左メニューから組織・予算を指揮できます。', 'info');
        };
        if (app.state && app.state.totalDays > 0 && typeof UI.confirmDialog === 'function') {
          UI.confirmDialog({
            title: '🆕 新規ゲームを開始しますか？',
            message: '現在進行中のデータ（クイック保存を含む）が新しいデータで上書きされます。よろしいですか？',
            confirmText: '新規開始する',
            danger: true
          }).then((ok) => {
            if (ok) launchNewGame();
          });
        } else {
          launchNewGame();
        }
        return;
      }

      if (!app.state) return;
      const org = UI.getActiveOrg(app.state);

      // 機能別プラグインディスパッチ（ui-map.js 等で登録された ActionHandlers を優先実行）
      const pluginHandler = GovSim.ActionHandlers && GovSim.ActionHandlers[action];
      if (typeof pluginHandler === 'function') {
        pluginHandler({ app, org, target, event: e });
        return;
      }

      switch (action) {
        case 'switch-org': {
          app.state.activeOrgId = target.getAttribute('data-org-id');
          UI.uiState.selectedUnitId = null;
          UI.uiState.boardSelectedStaffIds = {};
          UI.uiState.jurisTargetTier = null;
          UI.uiState.mapScale = null;
          UI.uiState.mapSelectedRegionId = null;
          UI.renderAll(app, false);
          const nextOrg = UI.getActiveOrg(app.state);
          if (GovSim.SeamlessMap && GovSim.GeoMap && nextOrg) {
            const sc = GovSim.GeoMap.getMapScaleForTier(nextOrg.tier);
            const key = sc === 'national' ? 'national' : sc === 'prefecture' ? 'player_prefecture' : 'player_municipality';
            GovSim.SeamlessMap.flyTo(app, key, null, false);
          }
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
          const nextUid = target.getAttribute('data-unit-id');
          UI.uiState.selectedUnitId = nextUid;
          UI.uiState.pickedSplitParentBId = null;
          UI.uiState.splitFormDraft = null;
          UI.uiState.moveFormMemo = '';
          const selNode = Models.getUnitById(org, nextUid);
          if (selNode) {
            const isReg = Boolean(selNode.isRegionalOffice || selNode.regionId);
            if (isReg && UI.uiState.orgAreaFilter === 'hq') UI.uiState.orgAreaFilter = 'all';
            if (!isReg && UI.uiState.orgAreaFilter === 'regional') UI.uiState.orgAreaFilter = 'all';
            let cur = selNode;
            while (cur && cur.parentId) {
              UI.uiState.collapsedUnits[cur.parentId] = false;
              cur = Models.getUnitById(org, cur.parentId);
            }
          }
          if (GovSim.Campaigns && !org.aiControlled) {
            GovSim.Campaigns.markOnboardingStep(app.state, 'stepInspect');
            UI.renderChrome(app);
          }
          UI.uiState.windows.forEach((w) => {
            if (w.type === 'org' || w.type === 'reorg') UI.renderSingleWindow(app, w, false);
          });
          break;
        }
        case 'set-org-area-filter': {
          const area = target.getAttribute('data-area') || 'all';
          UI.uiState.orgAreaFilter = area === 'hq' || area === 'regional' ? area : 'all';
          UI.uiState.windows.forEach((w) => {
            if (w.type === 'org') UI.renderSingleWindow(app, w, false);
          });
          break;
        }
        case 'set-unit-priority': {
          if (org.aiControlled) return UI.showToast('操作不可', 'AI委任中の機関は編集できません。', 'warn');
          const uId = target.getAttribute('data-unit-id');
          const prio = target.getAttribute('data-priority') || 'normal';
          const res = Models.setUnitHrPrefsAction(app.state, org, uId, { staffPriority: prio });
          if (!res.ok) return UI.showToast('設定エラー', res.error, 'warn');
          UI.renderAll(app, false);
          break;
        }
        case 'cycle-unit-priority': {
          if (org.aiControlled) return UI.showToast('操作不可', 'AI委任中の機関は編集できません。', 'warn');
          const uId = target.getAttribute('data-unit-id');
          const u = Models.getUnitById(org, uId);
          if (!u) break;
          const order = ['normal', 'high', 'low'];
          const nextPrio = order[(order.indexOf(u.staffPriority || 'normal') + 1) % order.length];
          const res = Models.setUnitHrPrefsAction(app.state, org, uId, { staffPriority: nextPrio });
          if (!res.ok) return UI.showToast('設定エラー', res.error, 'warn');
          const lbl = nextPrio === 'high' ? '🔴最優先' : nextPrio === 'low' ? '🔵抑制' : '⚪標準';
          UI.renderAll(app, false);
          UI.showToast('配属優先度を変更しました', `${u.name} → ${lbl}`, 'info');
          break;
        }
        case 'toggle-unit-staff-lock': {
          if (org.aiControlled) return UI.showToast('操作不可', 'AI委任中の機関は編集できません。', 'warn');
          const uId = target.getAttribute('data-unit-id');
          const u = Models.getUnitById(org, uId);
          if (!u) break;
          const res = Models.setUnitHrPrefsAction(app.state, org, uId, { staffLocked: !u.staffLocked });
          if (!res.ok) return UI.showToast('設定エラー', res.error, 'warn');
          UI.renderAll(app, false);
          UI.showToast(u.staffLocked ? '🔒 配属ロックを設定' : '🔓 配属ロックを解除', `${u.name}`, 'info');
          break;
        }
        case 'quick-reinforce-unit': {
          if (org.aiControlled) return UI.showToast('操作不可', 'AI委任中の機関は操作できません。', 'warn');
          const uId = target.getAttribute('data-unit-id');
          const res = Models.quickReinforceUnitAction(app.state, org, uId);
          if (!res.ok) return UI.showToast('補充できません', res.error, 'warn');
          Sim.recalculateOrg(app.state, org);
          UI.renderAll(app, false);
          const namesStr = Array.isArray(res.movedNames) && res.movedNames.length > 0 ? `（${res.movedNames.join('・')}）` : '';
          UI.showToast(
            '⚡ 適正職員を補充しました',
            `${res.unit.name} へ ${res.movedCount}名配置${namesStr}`,
            'info'
          );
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
        case 'collapse-to-divisions':
          applyCollapseToDivisions(org);
          UI.renderAll(app, false);
          break;
        case 'open-reorg-for':
          UI.uiState.reorgTab = target.getAttribute('data-reorg-tab') || 'edit';
          UI.openWindow(app, 'reorg');
          break;
        case 'open-bulk-for':
          UI.uiState.bulkScopeId = target.getAttribute('data-unit-id') || 'all';
          UI.openWindow(app, 'bulk');
          break;
        case 'open-hr-source':
          UI.uiState.hrSubTab = 'board';
          UI.uiState.boardSourceUnitId = target.getAttribute('data-unit-id') || '__idle__';
          UI.uiState.boardSelectedStaffIds = {};
          UI.openWindow(app, 'hr');
          break;
        case 'focus-unit-in-org': {
          const uId = target.getAttribute('data-unit-id');
          UI.uiState.selectedUnitId = uId;
          // 親経路を展開
          let cur = Models.getUnitById(org, uId);
          while (cur && cur.parentId) {
            delete UI.uiState.collapsedUnits[cur.parentId];
            cur = Models.getUnitById(org, cur.parentId);
          }
          UI.openWindow(app, 'org');
          UI.renderAll(app, false);
          break;
        }
        case 'ctx-create-domain-unit': {
          const dId = target.getAttribute('data-domain-id');
          const d = Data.getAnyDomain ? Data.getAnyDomain(dId) : Data.DOMAIN_MAP[dId];
          const existing = org.units.find((u) => u.domains && u.domains.indexOf(dId) !== -1);
          const entParent =
            d && d.isEnterpriseDomain && !existing && Models.getEnterpriseUnits
              ? (Models.getEnterpriseUnits(org)[0] || null)
              : null;
          UI.uiState.selectedUnitId =
            existing && existing.parentId ? existing.parentId : entParent ? entParent.id : org.rootUnitId;
          UI.uiState.reorgTab = 'create';
          UI.openWindow(app, 'reorg');
          const nameInp = document.getElementById('reorg-create-name');
          if (nameInp && d) {
            nameInp.value = Models.generateUniqueUnitName
              ? Models.generateUniqueUnitName(org, dId, org.namingStyle === 'team' ? '班' : '係')
              : `${d.shortName}推進係`;
          }
          const chk = document.querySelector(`input[name="reorg-create-domain"][value="${dId}"]`);
          if (chk) chk.checked = true;
          break;
        }

        // 改編・一括改編（行革ポイント消費 ＆ 4月定期機構改革への予約登録）
        case 'set-reorg-tab':
          UI.uiState.reorgTab = target.getAttribute('data-tab');
          UI.uiState.windows.forEach((w) => {
            if (w.type === 'reorg') UI.renderSingleWindow(app, w, false);
          });
          break;
        case 'set-bulk-mode':
          UI.uiState.bulkMode = target.getAttribute('data-mode');
          UI.uiState.windows.forEach((w) => {
            if (w.type === 'bulk') UI.renderSingleWindow(app, w, false);
          });
          break;
        case 'set-reorg-schedule': {
          Models.ensureOrgReorgState(org);
          const sched = target.getAttribute('data-schedule');
          org.reorgSchedule = sched === 'april_october' ? 'april_october' : 'april';
          UI.renderAll(app, false);
          UI.showToast(
            '定期改編サイクルを変更',
            org.reorgSchedule === 'april_october' ? '毎年4月1日・10月1日（年2回）に定期一斉発令します。' : '毎年4月1日（年1回・標準）に定期一斉発令します。',
            'info'
          );
          break;
        }
        case 'cancel-reorg-plan': {
          const planId = target.getAttribute('data-plan-id');
          const res = Models.cancelReorgPlanAction(app.state, org, planId);
          if (!res.ok) return UI.showToast('取消エラー', res.error, 'warn');
          UI.renderAll(app, false);
          const extraMsg = res.cascadedCount ? `（依存する子改編案 ${res.cascadedCount}件も連動取消）` : '';
          UI.showToast('改編案を取り消し', `${res.removed.summary} を取り消し、計 ${res.refunded || res.removed.cost}Pt を返還しました。${extraMsg}`, 'info');
          break;
        }
        case 'clear-reorg-plans': {
          if (!org.pendingReorgs || org.pendingReorgs.length === 0) break;
          const doClear = () => {
            const res = Models.clearPendingReorgsAction(app.state, org);
            UI.renderAll(app, false);
            UI.showToast('改編案を全取消', `${res.count}件の改編案を取り消し、計 ${res.refunded}Pt を返還しました。`, 'info');
          };
          if (typeof UI.confirmDialog === 'function') {
            UI.confirmDialog({
              title: '🗑️ 改編案をすべて取り消しますか？',
              message: `登録中の改編案 ${org.pendingReorgs.length}件をすべて取り消します（確保済みの行革Ptは全額返還されます）。`,
              confirmText: 'すべて取り消す',
              danger: true
            }).then((ok) => {
              if (ok) doClear();
            });
          } else {
            doClear();
          }
          break;
        }
        case 'exec-pending-reorgs': {
          const res = Models.executePendingReorgsAction(app.state, org, 'emergency');
          if (!res.ok) return UI.showToast('発令エラー', res.error, 'warn');
          UI.renderAll(app, false);
          UI.showToast(
            `機構改革 一斉発令完了（${res.executed}件）`,
            res.extraCost > 0
              ? `臨時議会特例（追加 ${res.extraCost}Pt）により ${res.executed}件の組織改編を即時断行しました。`
              : `定期発令日のため追加コスト0で ${res.executed}件の組織改編を一斉発令しました。`,
            'info'
          );
          break;
        }
        // ====== v0.5 所掌・権限マップ（業務移管・権限移譲） ======
        case 'open-juris-sub': {
          UI.uiState.jurisSubId = target.getAttribute('data-sub-id') || null;
          UI.uiState.jurisTargetTier = null;
          UI.openWindow(app, 'juris');
          break;
        }
        case 'select-juris-sub': {
          UI.uiState.jurisSubId = target.getAttribute('data-sub-id') || null;
          UI.uiState.jurisTargetTier = null;
          UI.uiState.windows.forEach((w) => {
            if (w.type === 'juris') UI.renderSingleWindow(app, w, false);
          });
          break;
        }
        case 'set-juris-target': {
          UI.uiState.jurisTargetTier = target.getAttribute('data-tier') || null;
          UI.uiState.windows.forEach((w) => {
            if (w.type === 'juris') UI.renderSingleWindow(app, w, false);
          });
          break;
        }
        case 'toggle-juris-funded': {
          UI.uiState.jurisFunded = !UI.uiState.jurisFunded;
          UI.uiState.windows.forEach((w) => {
            if (w.type === 'juris') UI.renderSingleWindow(app, w, false);
          });
          break;
        }
        case 'propose-transfer': {
          const res = Juris.proposeTransferAction(app.state, org, {
            subId: UI.uiState.jurisSubId,
            toTier: UI.uiState.jurisTargetTier,
            funded: UI.uiState.jurisFunded,
            force: target.getAttribute('data-force') === '1'
          });
          if (!res.ok) return UI.showToast(res.refused ? '協議不調' : '移管エラー', res.error, 'warn');
          UI.uiState.jurisTargetTier = null;
          const nextInfo = Models.getNextReorgDateInfo(app.state.date, org);
          UI.renderAll(app, false);
          UI.showToast('🤝 業務移管で合意', `${res.plan.summary}（−${res.cost}Pt）。${nextInfo.shortLabel}の定期機構改革で発令されます。`, 'info');
          break;
        }
        case 'answer-juris-proposal': {
          const accept = target.getAttribute('data-accept') === '1';
          const res = Juris.respondProposalAction(app.state, org, target.getAttribute('data-proposal-id'), accept);
          if (!res.ok) return UI.showToast('回答エラー', res.error, 'warn');
          UI.renderAll(app, false);
          UI.showToast(accept ? '協議依頼を受諾' : '協議依頼を拒否', accept ? `${res.plan.summary} を次期機構改革の改編案に登録しました（Pt不要）。` : '相手機関との関係が少し悪化しました。', accept ? 'info' : 'warn');
          break;
        }
        case 'toggle-hints': {
          UI.uiState.showHints = !UI.uiState.showHints;
          document.body.classList.toggle('show-hints', UI.uiState.showHints);
          try {
            localStorage.setItem('gov_sim_show_hints', UI.uiState.showHints ? '1' : '0');
          } catch (_) {}
          UI.renderChrome(app);
          break;
        }
        // ====== v0.6 連鎖改編（予定部署の傘下に新設）＆ 議会・予算採決 ======
        case 'select-planned-for-create': {
          const uId = target.getAttribute('data-unit-id');
          if (uId) {
            UI.uiState.selectedUnitId = uId;
            UI.uiState.reorgTab = 'create';
            UI.openWindow(app, 'reorg');
            UI.renderAll(app, false);
          }
          break;
        }
        case 'adj-draft-budget': {
          if (!Parliament) break;
          const key = target.getAttribute('data-key');
          const delta = parseInt(target.getAttribute('data-delta'), 10) || 0;
          Parliament.adjustDraftBudget(app.state, org, key, delta);
          UI.uiState.windows.forEach((w) => {
            if (w.type === 'parliament') UI.renderSingleWindow(app, w, false);
          });
          break;
        }
        case 'accept-party-rider': {
          if (!Parliament) break;
          const res = Parliament.acceptPartyRiderAction(app.state, org, target.getAttribute('data-party-id'));
          if (!res.ok) return UI.showToast('付帯要求合意エラー', res.error, 'warn');
          UI.renderAll(app, false);
          UI.showToast('📜 付帯要求を受け入れ', `${res.party.name}の要求「${res.rider.label}」を予算案へ反映しました（−${res.rider.cost}Pt・合意ボーナス+14）。`, 'info');
          break;
        }
        case 'dismiss-onboarding': {
          if (GovSim.Campaigns) GovSim.Campaigns.ensureCampaignState(app.state, org);
          if (app.state && app.state.onboarding) app.state.onboarding.dismissed = true;
          UI.renderChrome(app);
          break;
        }
        case 'lobby-party': {
          if (!Parliament) break;
          const res = Parliament.lobbyPartyAction(app.state, org, target.getAttribute('data-party-id'));
          if (!res.ok) return UI.showToast('根回しエラー', res.error, 'warn');
          UI.renderAll(app, false);
          UI.showToast('🤝 政策協定を締結', `${res.party.name}と合意形成しました（−${res.cost}Pt・今会期の賛成傾向+16）。`, 'info');
          break;
        }
        case 'submit-budget-vote': {
          if (!Parliament) break;
          const res = Parliament.submitBudgetVoteAction(app.state, org);
          if (GovSim.Campaigns && GovSim.Campaigns.markOnboardingStep(app.state, 'stepBudgetVote')) {
            UI.showToast('🎉 初回ガイド完了！', '基本3ステップをすべて達成しました。自由に行政運営をお楽しみください！', 'info');
          }
          UI.renderAll(app, false);
          if (!res.ok) {
            UI.showToast('🗳️ 予算案が否決されました', res.error, 'warn');
          } else {
            const parl = Parliament.ensureParliamentState(app.state, org);
            UI.showToast(`🗳️ ${parl.assemblyName}で予算成立！`, `賛成 ${res.evalRes.yesSeats} ／ 反対 ${res.evalRes.noSeats} で可決し、新予算配分が発効しました。`, 'info');
          }
          break;
        }
        case 'select-demand-domain': {
          const dId = target.getAttribute('data-domain-id');
          UI.uiState.selectedDemandDomainId = dId || null;
          UI.uiState.windows.forEach((w) => {
            if (w.type === 'demand') UI.renderSingleWindow(app, w, false);
          });
          break;
        }
        case 'exec-bulk-reorg': {
          const scopeUnitId = document.getElementById('bulk-scope-select').value;
          const mode = UI.uiState.bulkMode;
          const memo = document.getElementById('bulk-memo').value;
          const params = { scopeUnitId, mode, memo };
          if (mode === 'convert_type') {
            params.fromType = document.getElementById('bulk-from-type').value;
            params.toType = document.getElementById('bulk-to-type').value;
            params.customToType = document.getElementById('bulk-custom-to-type').value;
            params.replaceSuffix = document.getElementById('bulk-replace-suffix').checked;
          } else if (mode === 'rename_keyword') {
            params.findStr = document.getElementById('bulk-find-str').value;
            params.replaceStr = document.getElementById('bulk-replace-str').value;
          } else {
            params.quotaDelta = parseInt(document.getElementById('bulk-quota-delta').value, 10);
          }
          const res = Models.queueReorgPlanAction(app.state, org, 'bulk', params);
          if (!res.ok) return UI.showToast('改編案登録エラー', res.error, 'warn');
          const nextInfo = Models.getNextReorgDateInfo(app.state.date, org);
          UI.renderAll(app, false);
          UI.showToast('一括改編案を登録', `${res.plan.summary}（-${res.cost}Pt確保・次回 ${nextInfo.shortLabel} に一斉発令）`, 'info');
          break;
        }
        case 'vtp-set-dept':
          captureReorgFormDraft();
          UI.uiState.vtpDeptFilter = target.getAttribute('data-dept');
          UI.uiState.vtpDivFilter = 'all';
          UI.uiState.windows.forEach((w) => {
            if (w.type === 'reorg' || w.type === 'hr' || w.type === 'staff_card') UI.renderSingleWindow(app, w, false);
          });
          break;
        case 'vtp-set-div':
          captureReorgFormDraft();
          UI.uiState.vtpDivFilter = target.getAttribute('data-div') || 'all';
          UI.uiState.windows.forEach((w) => {
            if (w.type === 'reorg' || w.type === 'hr' || w.type === 'staff_card') UI.renderSingleWindow(app, w, false);
          });
          break;
        case 'pick-move-parent':
          captureReorgFormDraft();
          UI.uiState.pickedMoveParentId = target.getAttribute('data-unit-id');
          UI.uiState.windows.forEach((w) => {
            if (w.type === 'reorg') UI.renderSingleWindow(app, w, false);
          });
          break;
        case 'pick-split-parent-b':
          captureReorgFormDraft();
          UI.uiState.pickedSplitParentBId = target.getAttribute('data-unit-id');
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
        case 'open-hr-policy':
          UI.uiState.hrSubTab = 'policy';
          UI.openWindow(app, 'hr');
          break;
        case 'open-reorg-for-unit': {
          const uId = target.getAttribute('data-unit-id');
          if (uId) UI.uiState.selectedUnitId = uId;
          UI.uiState.reorgTab = target.getAttribute('data-reorg-tab') || 'move';
          UI.uiState.splitFormDraft = null;
          UI.uiState.moveFormMemo = '';
          UI.openWindow(app, 'reorg');
          break;
        }
        case 'editor-set-mode':
          UI.uiState.editorMode = target.getAttribute('data-mode') || 'dnd';
          UI.uiState.windows.forEach((w) => {
            if (w.type === 'org_editor') UI.renderSingleWindow(app, w, false);
          });
          break;
        case 'editor-toggle-only-changes':
          UI.uiState.editorCompareOnlyChanges = Boolean(target.checked);
          UI.uiState.windows.forEach((w) => {
            if (w.type === 'org_editor') UI.renderSingleWindow(app, w, false);
          });
          break;
        case 'open-org-compare':
          UI.uiState.editorMode = 'compare';
          UI.openWindow(app, 'org_editor');
          UI.uiState.windows.forEach((w) => {
            if (w.type === 'org_editor') UI.renderSingleWindow(app, w, false);
          });
          break;
        case 'editor-set-dept':
          UI.uiState.editorDeptFilter = target.getAttribute('data-dept') || 'all';
          UI.uiState.editorDivFilter = 'all';
          UI.uiState.windows.forEach((w) => {
            if (w.type === 'org_editor') UI.renderSingleWindow(app, w, false);
          });
          break;
        case 'editor-toggle-collapse': {
          const uId = target.getAttribute('data-unit-id');
          UI.uiState.editorCollapsed[uId] = !UI.uiState.editorCollapsed[uId];
          UI.uiState.windows.forEach((w) => {
            if (w.type === 'org_editor') UI.renderSingleWindow(app, w, false);
          });
          break;
        }
        case 'editor-collapse-divisions': {
          UI.uiState.editorCollapsed = {};
          org.units.forEach((u) => {
            if (u.parentId === null) return;
            const ch = Models.getChildrenUnits(org, u.id);
            if (ch.length > 0 && ch.every((c) => Models.getChildrenUnits(org, c.id).length === 0)) {
              UI.uiState.editorCollapsed[u.id] = true;
            }
          });
          UI.uiState.windows.forEach((w) => {
            if (w.type === 'org_editor') UI.renderSingleWindow(app, w, false);
          });
          break;
        }
        case 'editor-expand-all':
          UI.uiState.editorCollapsed = {};
          UI.uiState.windows.forEach((w) => {
            if (w.type === 'org_editor') UI.renderSingleWindow(app, w, false);
          });
          break;
        case 'apply-reorg-proposal': {
          const idx = parseInt(target.getAttribute('data-prop-idx'), 10);
          const props =
            UI.uiState.cachedProposals && UI.uiState.cachedProposals.length > 0
              ? UI.uiState.cachedProposals
              : Models.generateReorgProposals
              ? Models.generateReorgProposals(app.state, org)
              : [];
          const pr = props[idx];
          if (!pr) break;
          if (pr.actionType === 'open_parliament') {
            UI.openWindow(app, 'parliament');
            break;
          }
          if (pr.actionType === 'hire_fiscal') {
            const r = Models.hireFiscalStaffAction(app.state, org, pr.domainId, pr.count || 2, '現状提案から任用', { fiscalType: pr.fiscalType || 'part_time' });
            if (!r.ok) return UI.showToast('任用エラー', r.error, 'warn');
            UI.renderAll(app, false);
            UI.showToast(
              `🕒 ${r.fiscalTypeLabel}を任用`,
              `「${r.domainName}」へ定員外 ${r.count}名を即日配置しました（月額 ${Data.formatMoney(r.wage * r.count)}／初期費 ${Data.formatMoney(r.hireFee)}・0Pt）。`,
              'info'
            );
            break;
          }
          const res = Models.queueReorgPlanAction(app.state, org, pr.opType, pr.params);
          if (!res.ok) return UI.showToast('提案採用エラー', res.error, 'warn');
          UI.renderAll(app, false);
          UI.showToast('💡 提案を改編案に登録', `${res.plan.summary}（−${res.cost}Pt確保）`, 'info');
          break;
        }
        case 'hire-fiscal-staff': {
          const dId = target.getAttribute('data-domain-id');
          const uId = target.getAttribute('data-unit-id') || null;
          const fType = target.getAttribute('data-fiscal-type') || undefined;
          const cnt = parseInt(target.getAttribute('data-count'), 10) || 1;
          const res = Models.hireFiscalStaffAction(app.state, org, dId, cnt, '手動任用', { unitId: uId, fiscalType: fType });
          if (!res.ok) return UI.showToast('会計年度任用エラー', res.error, 'warn');
          const names = (res.hiredPeople || []).map((x) => x.name).slice(0, 2).join('・');
          UI.renderAll(app, false);
          UI.showToast(
            `🕒 ${res.fiscalTypeLabel}を任用`,
            `${names}${res.count > 2 ? ' ほか' : ''}（${res.count}名）を配置しました（月額 ${Data.formatMoney(res.wage * res.count)}／初期費 ${Data.formatMoney(res.hireFee)}）。`,
            'info'
          );
          break;
        }
        case 'release-single-fiscal': {
          const res = Models.releaseSingleFiscalStaffAction(app.state, org, target.getAttribute('data-fiscal-id'));
          if (!res.ok) return UI.showToast('解除エラー', res.error, 'warn');
          UI.renderAll(app, false);
          UI.showToast('🕒 会計年度任用を解除', `${res.removed.name}の任用を終了しました。`, 'info');
          break;
        }
        case 'set-auto-fiscal-type': {
          Models.ensureFiscalStaffState(org);
          const ft = target.getAttribute('data-fiscal-type');
          if (Models.FISCAL_TYPES && Object.prototype.hasOwnProperty.call(Models.FISCAL_TYPES, ft)) org.automation.autoFiscalType = ft;
          UI.renderAll(app, false);
          break;
        }
        case 'reorder-unit': {
          const res = Models.reorderUnitAction(app.state, org, target.getAttribute('data-unit-id'), target.getAttribute('data-dir'));
          if (!res.ok) return UI.showToast('建制順変更', res.error, 'warn');
          UI.renderAll(app, false);
          UI.showToast('建制順を変更', `「${res.unit.name}」の並び順を ${res.newRank}/${res.total}番目 に変更しました。`, 'info');
          break;
        }
        case 'toggle-enterprise': {
          const res = Models.toggleEnterpriseAction(app.state, org, target.getAttribute('data-unit-id'));
          if (!res.ok) return UI.showToast('公営企業切替エラー', res.error, 'warn');
          UI.renderAll(app, false);
          UI.showToast(res.isEnterprise ? '🏭 地方公営企業化' : '🏛️ 一般会計へ直営化', `「${res.unit.name}」を${res.isEnterprise ? '独立採算の公営企業会計へ移行' : '一般会計直営へ編入'}しました。`, 'info');
          break;
        }
        case 'adj-enterprise-fee': {
          const delta = parseInt(target.getAttribute('data-delta'), 10) || 0;
          const res = Models.adjustEnterpriseFeeAction(app.state, org, target.getAttribute('data-unit-id'), delta);
          if (!res.ok) return UI.showToast('料金改定エラー', res.error, 'warn');
          UI.renderAll(app, false);
          break;
        }
        case 'invest-enterprise-renewal': {
          const res = Models.investEnterpriseRenewalAction(app.state, org, target.getAttribute('data-unit-id'));
          if (!res.ok) return UI.showToast('施設更新エラー', res.error, 'warn');
          UI.uiState.causalPopoverOpen = false;
          UI.renderAll(app, false);
          UI.showToast('🔧 施設更新投資を完了', `${res.unit.name}：老朽化 ${res.beforeAging}% → ${res.afterAging}%（${Data.formatMoney(res.cost)}）`, 'info');
          break;
        }
        case 'set-enterprise-mode': {
          const mode = target.getAttribute('data-mode');
          const res = Models.setEnterpriseManagementModeAction(app.state, org, target.getAttribute('data-unit-id'), mode);
          if (!res.ok) return UI.showToast('経営形態変更エラー', res.error, 'warn');
          UI.renderAll(app, false);
          UI.showToast('🏭 公営企業の経営形態を変更', `${res.unit.name}（-${res.costPt}Pt）`, 'info');
          break;
        }
        case 'toggle-enterprise-subsidy': {
          const res = Models.toggleEnterpriseSubsidyAction(app.state, org, target.getAttribute('data-unit-id'));
          if (!res.ok) return UI.showToast('繰出設定エラー', res.error, 'warn');
          UI.renderAll(app, false);
          UI.showToast(
            res.subsidyMode === 'support' ? '💸 計画繰出をONにしました' : '💸 計画繰出をOFFにしました',
            `${res.unit.name}（${res.subsidyMode === 'support' ? '一般会計支援で老朽化＆不満抑制' : '独立採算厳守'}）`,
            'info'
          );
          break;
        }
        case 'transfer-sub-enterprise': {
          const subId = target.getAttribute('data-sub-id');
          const entId = target.getAttribute('data-unit-id') || null;
          const res = Models.transferSubItemEnterpriseAction(app.state, org, subId, entId);
          if (!res.ok) return UI.showToast('公営企業移管エラー', res.error, 'warn');
          UI.renderAll(app, false);
          UI.showToast(
            res.transferred ? '🏭 公営企業（特別会計）へ移管' : '🏛️ 一般会計直営へ復帰',
            res.transferred ? `「${res.sub.name}」を「${res.enterprise.name}」へ法適用移管しました。` : `「${res.sub.name}」を一般会計直営へ戻しました。`,
            'info'
          );
          break;
        }
        case 'open-enterprise-tab': {
          UI.uiState.causalPopoverOpen = false;
          UI.uiState.statsSubTab = 'enterprise';
          UI.openWindow(app, 'stats');
          UI.renderAll(app, false);
          break;
        }
        case 'toggle-causal-panel': {
          UI.uiState.causalPopoverOpen = !UI.uiState.causalPopoverOpen;
          UI.renderChrome(app);
          break;
        }
        case 'dismiss-drama-card': {
          const drId = target.getAttribute('data-drama-id') || null;
          if (GovSim.Campaigns && GovSim.Campaigns.dismissDramaCard) {
            GovSim.Campaigns.dismissDramaCard(app.state, drId);
          }
          UI.renderChrome(app);
          break;
        }
        case 'toggle-demand-breakdown': {
          e.preventDefault();
          UI.uiState.demandBreakdownOpen = !UI.uiState.demandBreakdownOpen;
          UI.uiState.windows.forEach((w) => {
            if (w.type === 'demand') UI.renderSingleWindow(app, w, false);
          });
          break;
        }
        case 'release-fiscal-staff': {
          const dId = target.getAttribute('data-domain-id');
          const cnt = parseInt(target.getAttribute('data-count'), 10) || 1;
          const res = Models.releaseFiscalStaffAction(app.state, org, dId, cnt);
          if (!res.ok) return UI.showToast('解除エラー', res.error, 'warn');
          UI.renderAll(app, false);
          UI.showToast('🕒 会計年度任用を解除', `${res.removed}名の任用を終了しました。`, 'info');
          break;
        }
        case 'adj-fiscal-trigger': {
          Models.ensureFiscalStaffState(org);
          const delta = parseInt(target.getAttribute('data-delta'), 10) || 0;
          org.automation.fiscalTriggerPct = Models.clamp((org.automation.fiscalTriggerPct || 88) + delta, 65, 100);
          UI.renderAll(app, false);
          break;
        }
        case 'set-juris-cat': {
          UI.uiState.jurisCatFilter = target.getAttribute('data-cat') || 'all';
          UI.uiState.windows.forEach((w) => {
            if (w.type === 'juris') UI.renderSingleWindow(app, w, false);
          });
          break;
        }

        // （v1.5: map-* および focus-unit-in-org は ui-map.js の GovSim.ActionHandlers へ分離済み）
        case 'exec-edit-unit': {
          const uId = UI.uiState.selectedUnitId;
          const name = document.getElementById('reorg-edit-name').value;
          const typeEl = document.getElementById('reorg-edit-type');
          const customTypeEl = document.getElementById('reorg-edit-custom-type');
          const quotaEl = document.getElementById('reorg-edit-quota');
          const regionEl = document.getElementById('reorg-edit-region');
          const dutiesEl = document.getElementById('reorg-edit-duties');
          const memo = document.getElementById('reorg-edit-memo').value;
          const params = { unitId: uId, name, memo, customDutiesText: dutiesEl ? dutiesEl.value : undefined };
          if (typeEl) {
            params.unitType = typeEl.value;
            params.customUnitType = customTypeEl ? customTypeEl.value : '';
            params.quota = parseInt(quotaEl.value, 10);
            params.domains = getCheckedValues('reorg-edit-domain');
          }
          if (regionEl) {
            params.regionId = regionEl.value || null;
            params.isRegionalOffice = Boolean(regionEl.value);
          }
          const res = Models.queueReorgPlanAction(app.state, org, 'edit', params);
          if (!res.ok) return UI.showToast('改編案登録エラー', res.error, 'warn');
          const nextInfo = Models.getNextReorgDateInfo(app.state.date, org);
          UI.renderAll(app, false);
          UI.showToast('改編案を登録', `${res.plan.summary}（-${res.cost}Pt確保・${nextInfo.shortLabel}一斉発令）`, 'info');
          break;
        }
        case 'exec-create-unit': {
          const parentId = UI.uiState.selectedUnitId || org.rootUnitId;
          const uType = document.getElementById('reorg-create-type').value;
          const qVal = parseInt(document.getElementById('reorg-create-quota').value, 10);
          const regionEl = document.getElementById('reorg-create-region');
          UI.uiState.lastCreateUnitType = uType;
          if (!isNaN(qVal)) UI.uiState.lastCreateQuota = qVal;
          const res = Models.queueReorgPlanAction(app.state, org, 'create', {
            parentId,
            unitType: uType,
            customUnitType: document.getElementById('reorg-create-custom-type').value,
            name: document.getElementById('reorg-create-name').value,
            quota: qVal,
            domains: getCheckedValues('reorg-create-domain'),
            regionId: regionEl && regionEl.value ? regionEl.value : null,
            isRegionalOffice: Boolean(regionEl && regionEl.value),
            memo: document.getElementById('reorg-create-memo').value
          });
          if (!res.ok) return UI.showToast('新設案登録エラー', res.error, 'warn');
          UI.renderAll(app, false);
          UI.showToast('新設案を登録', `${res.plan.summary}（-${res.cost}Pt確保）。選んだ区分「${uType}」のまま続けて登録できます。`, 'info');
          break;
        }
        case 'exec-split-unit': {
          const uId = UI.uiState.selectedUnitId;
          const res = Models.queueReorgPlanAction(app.state, org, 'split', {
            unitId: uId,
            nameA: document.getElementById('split-name-a').value,
            unitTypeA: document.getElementById('split-type-a').value,
            quotaA: parseInt(document.getElementById('split-quota-a').value, 10),
            domainsA: getCheckedValues('split-dom-a'),
            nameB: document.getElementById('split-name-b').value,
            unitTypeB: document.getElementById('split-type-b').value,
            quotaB: parseInt(document.getElementById('split-quota-b').value, 10),
            domainsB: getCheckedValues('split-dom-b'),
            moveChildUnitIds: getCheckedValues('split-move-child'),
            parentIdB: UI.uiState.pickedSplitParentBId || undefined,
            placeUnderA: UI.uiState.pickedSplitParentBId === uId,
            memo: document.getElementById('split-memo').value
          });
          if (!res.ok) return UI.showToast('分割案登録エラー', res.error, 'warn');
          UI.uiState.pickedSplitParentBId = null;
          UI.uiState.splitFormDraft = null;
          const nextInfo = Models.getNextReorgDateInfo(app.state.date, org);
          UI.renderAll(app, false);
          UI.showToast('2分割案を登録', `${res.plan.summary}（-${res.cost}Pt確保・${nextInfo.shortLabel}一斉発令）`, 'info');
          break;
        }
        case 'exec-move-unit': {
          const res = Models.queueReorgPlanAction(app.state, org, 'move', {
            unitId: UI.uiState.selectedUnitId,
            newParentId: UI.uiState.pickedMoveParentId,
            memo: document.getElementById('reorg-move-memo').value
          });
          if (!res.ok) return UI.showToast('移管案登録エラー', res.error, 'warn');
          UI.uiState.moveFormMemo = '';
          const nextInfo = Models.getNextReorgDateInfo(app.state.date, org);
          UI.renderAll(app, false);
          UI.showToast('移管案を登録', `${res.plan.summary}（-${res.cost}Pt確保・${nextInfo.shortLabel}一斉発令）`, 'info');
          break;
        }
        case 'exec-merge-unit': {
          const res = Models.queueReorgPlanAction(app.state, org, 'merge', {
            keepUnitId: UI.uiState.selectedUnitId,
            absorbUnitId: UI.uiState.pickedMergeTargetId,
            newName: document.getElementById('reorg-merge-name').value,
            newUnitType: document.getElementById('reorg-merge-type').value,
            memo: document.getElementById('reorg-merge-memo').value
          });
          if (!res.ok) return UI.showToast('統合案登録エラー', res.error, 'warn');
          UI.uiState.pickedMergeTargetId = null;
          const nextInfo = Models.getNextReorgDateInfo(app.state.date, org);
          UI.renderAll(app, false);
          UI.showToast('統合案を登録', `${res.plan.summary}（-${res.cost}Pt確保・${nextInfo.shortLabel}一斉発令）`, 'info');
          break;
        }
        case 'exec-abolish-unit': {
          const res = Models.queueReorgPlanAction(app.state, org, 'abolish', {
            unitId: UI.uiState.selectedUnitId,
            memo: document.getElementById('reorg-abolish-memo').value
          });
          if (!res.ok) return UI.showToast('廃止案登録エラー', res.error, 'warn');
          const nextInfo = Models.getNextReorgDateInfo(app.state.date, org);
          UI.renderAll(app, false);
          UI.showToast('廃止案を登録', `${res.plan.summary}（-${res.cost}Pt確保・${nextInfo.shortLabel}一斉発令）`, 'info');
          break;
        }

        // 予算配分スライダー調整（Point 7）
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
          Models.captureSnapshot(app.state, org, `${Models.formatYearMonth(app.state.date)} 記念保存`, 'manual');
          UI.renderAll(app, false);
          UI.showToast('スナップショット保存', '過去比較ビューアに現在の組織図を保存しました。', 'info');
          break;

        // 人事・名刺・職制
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
        case 'toggle-staff-lock':
          Models.toggleStaffLockAction(org, target.getAttribute('data-staff-id'));
          UI.renderAll(app, false);
          break;
        case 'open-staff-card': {
          e.preventDefault();
          const stId = target.getAttribute('data-staff-id');
          const st = org.staff.find((s) => s.id === stId);
          if (st) {
            UI.openWindow(app, 'staff_card', {
              id: `win_staff_${st.id}`,
              title: `🪪 職員名刺・人事記録：${st.name}`,
              w: 540,
              h: 620,
              payload: { staffId: st.id }
            });
          }
          break;
        }
        case 'appoint-staff-pos': {
          const res = Models.assignStaffPositionAction(app.state, org, target.getAttribute('data-staff-id'), target.getAttribute('data-pos-id'));
          if (res.ok && !res.unchanged) {
            UI.renderAll(app, false);
            UI.showToast('職名任命完了', '新しい役職を発令しました。', 'info');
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
          const cnt = parseInt(document.getElementById('rec-count-input').value, 10) || 4;
          const dest = UI.uiState.recruitDestUnitId === '__idle__' ? null : UI.uiState.recruitDestUnitId;
          const res = Models.emergencyRecruitAction(app.state, org, jt, cnt, dest);
          if (!res.ok) return UI.showToast('採用エラー', res.error, 'warn');
          UI.renderAll(app, false);
          UI.showToast('中途採用を実施', `${res.hired.length}名が入庁しました。`, 'info');
          break;
        }
        case 'auto-reshuffle-all': {
          const res = Models.autoAssignStaffAction(app.state, org, false, false);
          UI.renderAll(app, false);
          UI.showToast('全庁適材リバランス完了', `計 ${res.movedCount}名の配置を最適化しました。`, 'info');
          break;
        }
        case 'create-custom-pos': {
          const res = Models.createPositionAction(app.state, org, {
            name: document.getElementById('new-pos-name').value,
            grade: parseInt(document.getElementById('new-pos-grade').value, 10),
            roleType: document.getElementById('new-pos-role').value,
            salaryMult: parseFloat(document.getElementById('new-pos-mult').value)
          });
          if (!res.ok) return UI.showToast('職制エラー', res.error, 'warn');
          UI.renderAll(app, false);
          UI.showToast('独自職名を創設！', `「${res.position.name}」（${res.position.grade}級）を制定しました。`, 'info');
          break;
        }
        case 'save-pos-row': {
          const pId = target.getAttribute('data-pos-id');
          const res = Models.updatePositionAction(app.state, org, pId, {
            name: document.getElementById(`pos-name-${pId}`).value,
            roleType: document.getElementById(`pos-role-${pId}`).value,
            salaryMult: parseFloat(document.getElementById(`pos-mult-${pId}`).value)
          });
          if (!res.ok) return UI.showToast('職制エラー', res.error, 'warn');
          UI.renderAll(app, false);
          UI.showToast('職制を更新', `「${res.position.name}」を保存しました。`, 'info');
          break;
        }
        case 'delete-pos-row': {
          const res = Models.deletePositionAction(app.state, org, target.getAttribute('data-pos-id'));
          if (!res.ok) return UI.showToast('削除エラー', res.error, 'warn');
          UI.renderAll(app, false);
          break;
        }
        case 'toggle-automation':
          org.automation[target.getAttribute('data-auto-key')] = Boolean(target.checked);
          UI.renderAll(app, false);
          break;
        case 'adj-salary': {
          const delta = parseInt(target.getAttribute('data-delta'), 10) || 0;
          org.hrPolicy.salaryIndex = Models.clamp(org.hrPolicy.salaryIndex + delta, 80, 125);
          Sim.recalculateOrg(app.state, org);
          const fin = Sim.computeMonthlyFinance(app.state, org);
          org.finance.lastMonthlyBalance = fin.balance;
          org.finance.personnelRatioPct = fin.personnelRatioPct;
          UI.renderAll(app, false);
          break;
        }
        case 'adj-recruit':
          org.hrPolicy.annualRecruitCount = Models.clamp(org.hrPolicy.annualRecruitCount + (parseInt(target.getAttribute('data-delta'), 10) || 0), 0, 200);
          UI.renderAll(app, false);
          break;
        case 'toggle-welfare': {
          const wId = target.getAttribute('data-welfare-id');
          org.hrPolicy.welfare[wId] = !org.hrPolicy.welfare[wId];
          Sim.recalculateOrg(app.state, org);
          const fin = Sim.computeMonthlyFinance(app.state, org);
          org.finance.lastMonthlyBalance = fin.balance;
          org.finance.personnelRatioPct = fin.personnelRatioPct;
          UI.renderAll(app, false);
          break;
        }
        case 'editor-pick-quick-parent': {
          const uId = target.getAttribute('data-unit-id');
          if (uId) {
            UI.uiState.quickCreateParentId = uId;
            UI.uiState.windows.forEach((w) => {
              if (w.type === 'org_editor') UI.renderSingleWindow(app, w, false);
            });
            const inp = document.getElementById('editor-quick-name');
            if (inp) inp.focus();
          }
          break;
        }
        case 'editor-quick-create': {
          const parentId = UI.uiState.quickCreateParentId || UI.uiState.selectedUnitId || org.rootUnitId;
          const typeEl = document.getElementById('editor-quick-type');
          const quotaEl = document.getElementById('editor-quick-quota');
          const nameEl = document.getElementById('editor-quick-name');
          const uType = typeEl ? typeEl.value : UI.uiState.lastCreateUnitType || '課';
          const qVal = quotaEl ? parseInt(quotaEl.value, 10) : 3;
          const uName = nameEl ? nameEl.value.trim() : '';
          if (!uName) {
            UI.showToast('入力確認', '新設する部署名を入力してください。', 'warn');
            if (nameEl) nameEl.focus();
            break;
          }
          UI.uiState.lastCreateUnitType = uType;
          if (!isNaN(qVal)) UI.uiState.lastCreateQuota = qVal;
          const res = Models.queueReorgPlanAction(app.state, org, 'create', {
            parentId,
            unitType: uType,
            name: uName,
            quota: isNaN(qVal) ? 3 : qVal,
            domains: [],
            memo: '対照D&D構造エディタから連続新設'
          });
          if (!res.ok) return UI.showToast('新設案登録エラー', res.error, 'warn');
          UI.renderAll(app, false);
          UI.showToast('⚡ 連続新設案を登録', `${res.plan.summary}（-${res.cost}Pt・区分「${uType}」を保持）`, 'info');
          const nextInp = document.getElementById('editor-quick-name');
          if (nextInp) nextInp.focus();
          break;
        }
        case 'editor-quick-abolish': {
          const uId = target.getAttribute('data-unit-id');
          if (!uId) break;
          const res = Models.queueReorgPlanAction(app.state, org, 'abolish', {
            unitId: uId,
            memo: '対照D&D構造エディタから廃止予約'
          });
          if (!res.ok) return UI.showToast('廃止案登録エラー', res.error, 'warn');
          UI.renderAll(app, false);
          UI.showToast('🗑️ 廃止案を登録', `${res.plan.summary}（-${res.cost}Pt確保）`, 'info');
          break;
        }
        case 'adj-recruit-slot': {
          if (!Models.updateRecruitSlotAction) break;
          const res = Models.updateRecruitSlotAction(app.state, org, target.getAttribute('data-slot-id'), {
            delta: parseInt(target.getAttribute('data-delta'), 10) || 0
          });
          if (!res.ok) return UI.showToast('採用枠エラー', res.error, 'warn');
          UI.renderAll(app, false);
          break;
        }
        case 'remove-recruit-slot': {
          if (!Models.removeRecruitSlotAction) break;
          Models.removeRecruitSlotAction(app.state, org, target.getAttribute('data-slot-id'));
          UI.renderAll(app, false);
          break;
        }
        case 'add-recruit-slot': {
          if (!Models.addRecruitSlotAction) break;
          const jobEl = document.getElementById('new-rslot-job');
          const examEl = document.getElementById('new-rslot-exam');
          const gradeEl = document.getElementById('new-rslot-grade');
          const cntEl = document.getElementById('new-rslot-count');
          const res = Models.addRecruitSlotAction(app.state, org, {
            jobType: jobEl ? jobEl.value : 'admin',
            examCategory: examEl ? examEl.value : 'upper',
            targetGrade: gradeEl ? parseInt(gradeEl.value, 10) : 2,
            count: cntEl ? parseInt(cntEl.value, 10) : 2
          });
          if (!res.ok) return UI.showToast('採用枠追加エラー', res.error, 'warn');
          UI.renderAll(app, false);
          UI.showToast('🌸 募集枠を追加', '来春の採用試験募集計画を更新しました。', 'info');
          break;
        }
        case 'set-recruit-pr': {
          if (!Models.setRecruitPrLevelAction) break;
          Models.setRecruitPrLevelAction(app.state, org, parseInt(target.getAttribute('data-pr'), 10) || 0);
          Sim.recalculateOrg(app.state, org);
          UI.renderAll(app, false);
          break;
        }
        case 'apply-recommended-recruit': {
          if (!Models.applyRecommendedRecruitPlanAction) break;
          const res = Models.applyRecommendedRecruitPlanAction(app.state, org);
          UI.renderAll(app, false);
          UI.showToast('✨ 推奨募集枠を編成', `不足分野と一般行政職バランスに基づき計 ${res.total}名分を配分しました。`, 'info');
          break;
        }
        case 'open-job-config':
          UI.uiState.posSubTab = 'jobs';
          UI.openWindow(app, 'positions');
          UI.uiState.windows.forEach((w) => {
            if (w.type === 'positions') UI.renderSingleWindow(app, w, false);
          });
          break;
        case 'set-pos-sub':
          UI.uiState.posSubTab = target.getAttribute('data-sub') || 'positions';
          UI.uiState.windows.forEach((w) => {
            if (w.type === 'positions') UI.renderSingleWindow(app, w, false);
          });
          break;
        case 'toggle-org-job': {
          if (!Models.toggleOrgJobTypeAction) break;
          const res = Models.toggleOrgJobTypeAction(app.state, org, target.getAttribute('data-job-id'));
          if (!res.ok) return UI.showToast('専門職設定エラー', res.error, 'warn');
          UI.renderAll(app, false);
          UI.showToast('🧪 専門職区分を更新', `「${res.job.name}」を${res.enabledNow ? '設置（採用対象化）' : '廃止（一般行政等へ統合）'}しました。`, 'info');
          break;
        }
        case 'set-job-family-mode': {
          if (!Models.setOrgJobFamilyModeAction) break;
          const res = Models.setOrgJobFamilyModeAction(
            app.state,
            org,
            target.getAttribute('data-family-id'),
            target.getAttribute('data-mode')
          );
          if (!res.ok) return UI.showToast('専門職体系エラー', res.error, 'warn');
          UI.renderAll(app, false);
          UI.showToast('🧪 専門職体系を切替', `${res.family.label}の構成を更新しました。`, 'info');
          break;
        }
        case 'add-custom-job': {
          if (!Models.addCustomJobTypeAction) break;
          const nameEl = document.getElementById('new-cjob-name');
          const grpEl = document.getElementById('new-cjob-group');
          const domEl = document.getElementById('new-cjob-domain');
          const res = Models.addCustomJobTypeAction(app.state, org, {
            name: nameEl ? nameEl.value : '',
            baseGroup: grpEl ? grpEl.value : 'civil',
            domains: domEl ? [domEl.value] : []
          });
          if (!res.ok) return UI.showToast('独自専門職エラー', res.error, 'warn');
          UI.renderAll(app, false);
          UI.showToast('✨ 独自専門職を新設', `「${res.job.name}」をこの機関の募集職種に追加しました。`, 'info');
          break;
        }
        case 'delete-custom-job': {
          if (!Models.deleteCustomJobTypeAction) break;
          const jobId = target.getAttribute('data-job-id');
          const doDelete = () => {
            const res = Models.deleteCustomJobTypeAction(app.state, org, jobId);
            if (!res.ok) return UI.showToast('削除エラー', res.error, 'warn');
            UI.renderAll(app, false);
            UI.showToast('独自専門職を削除', '指定した独自専門職区分を削除しました。', 'info');
          };
          if (typeof UI.confirmDialog === 'function') {
            UI.confirmDialog({
              title: '🗑️ 独自専門職区分を削除しますか？',
              message: 'この独自専門職区分を削除すると、今後の採用募集枠から外れます。よろしいですか？',
              confirmText: '削除する',
              danger: true
            }).then((ok) => {
              if (ok) doDelete();
            });
          } else {
            doDelete();
          }
          break;
        }
        default:
          break;
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && e.target && e.target.id === 'editor-quick-name' && !e.isComposing) {
        e.preventDefault();
        const btn = document.querySelector('[data-action="editor-quick-create"]');
        if (btn) btn.click();
      }
      if ((e.key === 'Enter' || e.code === 'Space') && e.target && e.target.classList && e.target.classList.contains('map-zone-group')) {
        e.preventDefault();
        const rId = e.target.getAttribute('data-region-id');
        if (rId && GovSim.ActionHandlers && GovSim.ActionHandlers['map-select-region']) {
          GovSim.ActionHandlers['map-select-region']({ app, org: app.state && UI.getActiveOrg(app.state), target: e.target, event: e });
        }
      }
    });

    document.addEventListener('change', (e) => {
      if (!app.state) return;
      if (e.target.classList.contains('board-staff-chk')) {
        UI.uiState.boardSelectedStaffIds[e.target.value] = e.target.checked;
        UI.uiState.windows.forEach((w) => {
          if (w.type === 'hr') UI.renderSingleWindow(app, w, false);
        });
        return;
      }
      if (e.target.hasAttribute && e.target.hasAttribute('data-map-domain-filter')) {
        UI.uiState.mapDomainFilter = e.target.value || 'all';
        if (GovSim.SeamlessMap) GovSim.SeamlessMap.syncState(app, false);
        return;
      }
      const actionChange = e.target.getAttribute ? e.target.getAttribute('data-action-change') : null;
      if (actionChange === 'remember-create-type') {
        const chosen = e.target.value || '課';
        UI.uiState.lastCreateUnitType = chosen;
        const meta = Data.getUnitTypeMeta(chosen);
        const suggestedQuota = meta.roleLevel === 'section' ? 5 : 3;
        UI.uiState.lastCreateQuota = suggestedQuota;
        const qInp = e.target.id === 'editor-quick-type' ? document.getElementById('editor-quick-quota') : document.getElementById('reorg-create-quota');
        if (qInp) qInp.value = String(suggestedQuota);
        return;
      }
      if (actionChange === 'vtp-set-div') {
        captureReorgFormDraft();
        UI.uiState.vtpDivFilter = e.target.value || 'all';
        UI.uiState.windows.forEach((w) => {
          if (w.type === 'reorg' || w.type === 'hr' || w.type === 'staff_card') UI.renderSingleWindow(app, w, false);
        });
        return;
      }
      if (actionChange === 'editor-set-div') {
        UI.uiState.editorDivFilter = e.target.value || 'all';
        UI.uiState.windows.forEach((w) => {
          if (w.type === 'org_editor') UI.renderSingleWindow(app, w, false);
        });
        return;
      }
      if (actionChange === 'set-unit-supervisor') {
        const orgNow = UI.getActiveOrg(app.state);
        if (!orgNow || orgNow.aiControlled) return;
        const uId = e.target.getAttribute('data-unit-id');
        const supId = e.target.value || null;
        const res = Models.setUnitSupervisorAction(app.state, orgNow, uId, supId);
        if (!res.ok) return UI.showToast('主管課設定エラー', res.error, 'warn');
        Sim.recalculateOrg(app.state, orgNow);
        UI.renderAll(app, false);
        UI.showToast(
          '🔗 主管課を更新しました',
          `${res.unit.name} → ${res.supervisor ? res.supervisor.name : '直轄（主管課なし）'}`,
          'info'
        );
        return;
      }
      if (actionChange === 'set-unit-pref-job') {
        const orgNow = UI.getActiveOrg(app.state);
        if (!orgNow || orgNow.aiControlled) return;
        const uId = e.target.getAttribute('data-unit-id');
        const jobId = e.target.value || null;
        const res = Models.setUnitHrPrefsAction(app.state, orgNow, uId, { preferredJobType: jobId });
        if (!res.ok) return UI.showToast('希望職種エラー', res.error, 'warn');
        UI.renderAll(app, false);
        return;
      }
      const id = e.target.id;
      if (id === 'new-rslot-exam') {
        const gEl = document.getElementById('new-rslot-grade');
        if (gEl) {
          const map = { upper: '2', middle: '1', lower: '1', experienced: '3' };
          gEl.value = map[e.target.value] || '2';
        }
      } else if (id === 'bulk-scope-select') {
        UI.uiState.bulkScopeId = e.target.value;
      } else if (id === 'ledger-job-select') {
        UI.uiState.ledgerJob = e.target.value;
        UI.uiState.ledgerPage = 1;
        UI.renderAll(app, false);
      } else if (id === 'ledger-exam-select') {
        UI.uiState.ledgerExam = e.target.value;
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

    // 日本語IME変換中の再描画による未確定文字列破壊を防止（compositionガード＋デバウンス＋部分DOM更新）
    let imeComposing = false;
    let searchDebounceTimer = null;

    function applySearchInput(targetEl) {
      if (!app.state || !targetEl || imeComposing) return;
      const pos = targetEl.selectionStart;
      if (targetEl.id === 'org-tree-search') {
        UI.uiState.orgTreeFilter = targetEl.value;
        // 検索バーを破棄せずツリー領域のみ部分DOM更新（カーソル・フォーカス完全維持）
        if (!(UI.updateOrgTreeSearchOnly && UI.updateOrgTreeSearchOnly(app))) {
          UI.uiState.windows.forEach((w) => {
            if (w.type === 'org') UI.renderSingleWindow(app, w, false);
          });
          const el = document.getElementById('org-tree-search');
          if (el) { el.focus(); try { el.setSelectionRange(pos, pos); } catch (_) {} }
        }
      } else if (targetEl.id === 'editor-search-input') {
        UI.uiState.editorSearch = targetEl.value;
        UI.uiState.windows.forEach((w) => {
          if (w.type === 'org_editor') UI.renderSingleWindow(app, w, false);
        });
        const el = document.getElementById('editor-search-input');
        if (el) { el.focus(); try { el.setSelectionRange(pos, pos); } catch (_) {} }
      } else if (targetEl.id === 'juris-search-input') {
        UI.uiState.jurisSearch = targetEl.value;
        UI.uiState.windows.forEach((w) => {
          if (w.type === 'juris') UI.renderSingleWindow(app, w, false);
        });
        const el = document.getElementById('juris-search-input');
        if (el) { el.focus(); try { el.setSelectionRange(pos, pos); } catch (_) {} }
      } else if (targetEl.id === 'ledger-search-input') {
        UI.uiState.ledgerSearch = targetEl.value;
        UI.uiState.ledgerPage = 1;
        UI.uiState.windows.forEach((w) => {
          if (w.type === 'hr') UI.renderSingleWindow(app, w, false);
        });
        const el = document.getElementById('ledger-search-input');
        if (el) { el.focus(); try { el.setSelectionRange(pos, pos); } catch (_) {} }
      } else if (targetEl.classList && targetEl.classList.contains('vtp-search-input')) {
        captureReorgFormDraft();
        UI.uiState.vtpSearch = targetEl.value;
        const win = UI.uiState.activeModal || UI.uiState.windows.find((w) => w.type === 'reorg' || w.type === 'hr' || w.type === 'staff_card');
        if (win) {
          UI.renderSingleWindow(app, win, false);
          const restored = document.querySelector(`#body-${win.id} .vtp-search-input`);
          if (restored) { restored.focus(); try { restored.setSelectionRange(pos, pos); } catch (_) {} }
        }
      }
    }

    document.addEventListener('compositionstart', () => {
      imeComposing = true;
    });
    document.addEventListener('compositionend', (e) => {
      imeComposing = false;
      if (e.target) applySearchInput(e.target);
    });
    document.addEventListener('input', (e) => {
      if (!app.state || !e.target || imeComposing || e.isComposing) return;
      const t = e.target;
      const isSearch =
        t.id === 'org-tree-search' ||
        t.id === 'editor-search-input' ||
        t.id === 'juris-search-input' ||
        t.id === 'ledger-search-input' ||
        (t.classList && t.classList.contains('vtp-search-input'));
      if (!isSearch) return;
      if (searchDebounceTimer) clearTimeout(searchDebounceTimer);
      searchDebounceTimer = setTimeout(() => applySearchInput(t), 160);
    });

    document.addEventListener('keydown', (e) => {
      if (e.code === 'Escape') {
        const ctxRoot = document.getElementById('context-menu-root');
        if (ctxRoot && ctxRoot.innerHTML) {
          UI.closeContextMenu();
          return;
        }
        if (UI.isConfirmDialogOpen && UI.isConfirmDialogOpen()) {
          UI.closeConfirmDialog(false);
          return;
        }
        const activeTag = (document.activeElement && document.activeElement.tagName) || '';
        if (activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT') {
          if (document.activeElement.blur) document.activeElement.blur();
          return;
        }
        if (UI.uiState.activeModal) {
          UI.closeModal(app);
          return;
        }
        if (UI.uiState.activeDrawerTab) {
          UI.closeDrawer(app);
          return;
        }
        return;
      }
      if (!app.state || e.ctrlKey || e.altKey || e.metaKey) return;
      if (UI.isConfirmDialogOpen && UI.isConfirmDialogOpen()) return;
      const tag = (e.target && e.target.tagName) || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      const keyLower = String(e.key || '').toLowerCase();
      if (e.key === '/') {
        const searchEl =
          document.getElementById('org-tree-search') ||
          document.getElementById('editor-search-input') ||
          document.getElementById('juris-search-input') ||
          document.getElementById('ledger-search-input');
        if (searchEl) {
          e.preventDefault();
          searchEl.focus();
          return;
        }
      }
      const winHotkeys = { m: 'map', o: 'org', d: 'demand', b: 'parliament', h: 'hr', s: 'stats', a: 'archive' };
      if (winHotkeys[keyLower]) {
        e.preventDefault();
        UI.openWindow(app, winHotkeys[keyLower]);
        UI.renderAll(app, false);
        return;
      }

      if (e.code === 'Space') {
        if (tag === 'BUTTON') return;
        e.preventDefault();
        if (app.speed > 0) app.setSpeed(0);
        else app.setSpeed(app.lastSpeedBeforePause || 1);
      } else if (e.key === '0') {
        app.setSpeed(0);
      } else if (e.key === '1') {
        app.setSpeed(1);
      } else if (e.key === '2') {
        app.setSpeed(2);
      } else if (e.key === '3' || e.key === '4') {
        app.setSpeed(4);
      }
    });
  }

  function bindViewportResize() {
    let resizeTimer = null;
    window.addEventListener('resize', () => {
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        if (!app.state) return;
        if (GovSim.SeamlessMap) GovSim.SeamlessMap.scheduleRender();
      }, 80);
    });
  }

  async function init() {
    try {
      UI.uiState.showHints = localStorage.getItem('gov_sim_show_hints') === '1';
      document.body.classList.toggle('show-hints', UI.uiState.showHints);
    } catch (_) {}
    applyUiScale(loadSavedUiScale(), false);
    bindEvents();
    bindViewportResize();
    await app.probeLocalDiskApi();

    let loaded = null;
    if (app.hasLocalDiskApi && UI.uiState.diskSaves.some((f) => f.name === 'autosave.json')) {
      try {
        const res = await fetch('/api/load?name=autosave.json', { cache: 'no-store' });
        if (res.ok) loaded = migrateLoadedState(await res.json());
      } catch (_) {}
    }
    if (!loaded) {
      loaded = await app.loadFromIdb();
    }
    if (!loaded) {
      loaded = app.loadFromStorage();
    }
    if (loaded) {
      app.state = loaded;
      Sim.computeInterGovEffects(app.state);
      app.state.organizations.forEach((o) => Sim.recalculateOrg(app.state, o));
      UI.closeDrawer(app);
      UI.closeModal(app);
      if (GovSim.SeamlessMap) GovSim.SeamlessMap.mount(app);
      UI.renderAll(app, false);
    } else {
      app.state = Sim.createNewGameState({
        gameMode: 'single_ai',
        selectedTier: 'municipality',
        namingStyle: 'functional',
        startYear: 2025
      });
      UI.closeDrawer(app);
      if (GovSim.SeamlessMap) GovSim.SeamlessMap.mount(app);
      UI.openWindow(app, 'newgame');
      UI.renderAll(app, false);
    }
  }

  window.addEventListener('DOMContentLoaded', init);
  GovSim.App = app;
})();
