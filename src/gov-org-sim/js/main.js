(function () {
  'use strict';

  const GovSim = (window.GovSim = window.GovSim || {});
  const Data = GovSim.Data;
  const Models = GovSim.Models;
  const Sim = GovSim.Sim;
  const UI = GovSim.UI;

  const STORAGE_KEY = 'gov_org_sim_save_v1';

  const app = {
    state: null,
    speed: 0, // 0=停止, 1=1x, 2=2x, 4=4x
    lastSpeedBeforePause: 1,
    timerId: null,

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
        const intervalMs = newSpeed === 1 ? 850 : newSpeed === 2 ? 420 : 180;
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

      // 月替わりごとにオートセーブ
      if (this.state.date.month !== prevMonth) {
        this.saveToStorage(true);
      }

      UI.renderAll(this, true);
    },

    advanceDays(days) {
      this.setSpeed(0);
      for (let i = 0; i < days; i++) {
        const notes = Sim.stepDay(this.state);
        notes.forEach((n) => {
          UI.showToast(n.title, n.body, n.severity || 'info');
        });
      }
      UI.renderAll(this, false);
    },

    saveToStorage(silent) {
      if (!this.state) return;
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
        if (!silent) {
          UI.showToast('セーブ完了', '現在の進行状況をブラウザに保存しました。', 'info');
        }
      } catch (err) {
        if (!silent) {
          UI.showToast('保存エラー', '保存容量の上限に達した可能性があります。「ファイル出力」をご利用ください。', 'warn');
        }
      }
    },

    loadFromStorage() {
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (parsed && parsed.organizations && parsed.date) {
          return parsed;
        }
      } catch (err) {
        return null;
      }
      return null;
    },

    exportSaveFile() {
      if (!this.state) return;
      const json = JSON.stringify(this.state, null, 2);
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
      UI.showToast('ファイル出力完了', 'セーブデータ(.json)をダウンロードしました。別PCでも「読込」から再開できます。', 'info');
    },

    importSaveFile(file) {
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (ev) => {
        try {
          const parsed = JSON.parse(ev.target.result);
          if (!parsed || !Array.isArray(parsed.organizations) || !parsed.date) {
            throw new Error('Invalid format');
          }
          this.setSpeed(0);
          this.state = parsed;
          Sim.computeInterGovEffects(this.state);
          this.state.organizations.forEach((o) => Sim.recalculateOrg(this.state, o));
          UI.uiState.selectedUnitId = null;
          this.saveToStorage(true);
          UI.closeModal();
          UI.renderAll(this, false);
          UI.showToast('セーブデータ読込完了', `${Models.formatDateFull(this.state.date)} のデータを復元しました。`, 'info');
        } catch (err) {
          UI.showToast('読込エラー', '有効なセーブデータ(.json)ではありませんでした。', 'critical');
        }
      };
      reader.readAsText(file, 'utf-8');
    }
  };

  function getCheckedDomains() {
    const boxes = document.querySelectorAll('input[name="modal-domain"]:checked');
    const arr = [];
    boxes.forEach((b) => arr.push(b.value));
    return arr;
  }

  function forceTriggerOneEvent() {
    const state = app.state;
    if ((state.activeEvents || []).length >= 3) {
      UI.showToast('イベント上限', 'すでに3件の時事イベントが同時進行中です。', 'warn');
      return;
    }
    const year = state.date.year;
    const activeIds = (state.activeEvents || []).map((e) => e.id);
    const candidates = Data.EVENTS.filter(
      (ev) => year >= ev.minYear && year <= ev.maxYear && activeIds.indexOf(ev.id) === -1
    );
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
      Models.addHistory(state, org, {
        category: 'event',
        subType: chosen.severity,
        title: `【時事発生】${chosen.title}`,
        detail: chosen.desc
      });
      Sim.recalculateOrg(state, org);
    });
    if (state.settings && state.settings.pauseOnEvent) {
      app.setSpeed(0);
    }
    UI.renderAll(app, false);
    UI.showToast(`緊急時事：${chosen.title}`, `${chosen.desc}\n💡 ${chosen.hint}`, chosen.severity);
  }

  function bindEvents() {
    // クリックイベント委譲
    document.addEventListener('click', (e) => {
      const target = e.target.closest('[data-action]');
      if (!target) return;
      const action = target.getAttribute('data-action');

      if (action === 'open-staff-modal') {
        e.preventDefault();
        UI.openStaffDetailModal(app, target.getAttribute('data-staff-id'));
        return;
      }

      if (action === 'close-modal') {
        UI.closeModal();
        return;
      }

      // 新規ゲームモーダル選択操作
      if (action === 'pick-ng-mode') {
        const box = document.getElementById('newgame-form-box');
        const mode = target.getAttribute('data-mode');
        if (box) box.setAttribute('data-sel-mode', mode);
        target.parentElement.querySelectorAll('.choice-card').forEach((c) => c.classList.remove('selected'));
        target.classList.add('selected');
        return;
      }
      if (action === 'pick-ng-org') {
        const box = document.getElementById('newgame-form-box');
        const tier = target.getAttribute('data-tier');
        if (box) box.setAttribute('data-sel-tier', tier);
        document.querySelectorAll('#ng-org-grid .choice-card').forEach((c) => c.classList.remove('selected'));
        target.classList.add('selected');
        return;
      }
      if (action === 'pick-ng-year') {
        const box = document.getElementById('newgame-form-box');
        const yr = target.getAttribute('data-year');
        if (box) box.setAttribute('data-sel-year', yr);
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
        UI.uiState.activeTab = 'org';
        UI.uiState.selectedUnitId = null;
        app.saveToStorage(true);
        UI.closeModal();
        UI.renderAll(app, false);
        const org = UI.getActiveOrg(app.state);
        UI.showToast(
          `${org.name} の運営を開始しました！`,
          'まずは組織図を確認し、画面上部の「▶ 1x」ボタンを押して時間を進めてみましょう。',
          'info'
        );
        return;
      }

      if (!app.state) return;
      const org = UI.getActiveOrg(app.state);

      switch (action) {
        case 'switch-org': {
          app.state.activeOrgId = target.getAttribute('data-org-id');
          UI.uiState.selectedUnitId = null;
          UI.renderAll(app, false);
          break;
        }
        case 'set-speed': {
          app.setSpeed(parseInt(target.getAttribute('data-speed'), 10) || 0);
          break;
        }
        case 'step-once': {
          app.advanceDays(1);
          break;
        }
        case 'toggle-pause-event': {
          app.state.settings.pauseOnEvent = Boolean(target.checked);
          break;
        }
        case 'save-browser': {
          app.saveToStorage(false);
          break;
        }
        case 'export-save': {
          app.exportSaveFile();
          break;
        }
        case 'import-save': {
          const inp = document.getElementById('save-file-input');
          if (inp) {
            inp.value = '';
            inp.click();
          }
          break;
        }
        case 'open-newgame': {
          app.setSpeed(0);
          UI.openNewGameModal(app, true);
          break;
        }
        case 'toggle-org-ai': {
          org.aiControlled = !org.aiControlled;
          UI.showToast(
            org.aiControlled ? `${org.name} をAI自動運営に委任しました` : `${org.name} をプレイヤー直接指揮に切り替えました`,
            org.aiControlled ? 'AIが時世や需要を見て定期的に定員・組織を自動調整します。' : '組織図や人事・給与をすべて手動で操作できます。',
            'info'
          );
          UI.renderAll(app, false);
          break;
        }
        case 'goto-tab': {
          UI.uiState.activeTab = target.getAttribute('data-tab');
          UI.renderAll(app, false);
          break;
        }
        case 'select-unit': {
          UI.uiState.selectedUnitId = target.getAttribute('data-unit-id');
          UI.renderWorkspace(app, false);
          break;
        }
        case 'jump-to-unit': {
          UI.uiState.selectedUnitId = target.getAttribute('data-unit-id');
          UI.uiState.activeTab = 'org';
          UI.renderAll(app, false);
          break;
        }
        case 'goto-idle-staff': {
          UI.uiState.activeTab = 'staff';
          UI.uiState.staffFilterUnit = '__idle__';
          UI.renderAll(app, false);
          break;
        }
        case 'auto-assign-idle': {
          const res = Models.autoAssignStaffAction(app.state, org, true);
          if (!res.ok) UI.showToast('配属できません', res.error, 'warn');
          else UI.showToast('待機職員を配属しました', `${res.movedCount}名の職員を各部署へ配置しました。`, 'info');
          UI.renderAll(app, false);
          break;
        }
        case 'auto-reshuffle-all': {
          const res = Models.autoAssignStaffAction(app.state, org, false);
          if (!res.ok) UI.showToast('異動できません', res.error, 'warn');
          else UI.showToast('全庁適材適所異動を実施', `計 ${res.movedCount}名の配置転換を発令しました。`, 'info');
          UI.renderAll(app, false);
          break;
        }
        case 'force-random-event': {
          forceTriggerOneEvent();
          break;
        }
        // 組織改編モーダル起動
        case 'modal-create-unit':
          UI.openCreateUnitModal(app);
          break;
        case 'modal-edit-unit':
          UI.openEditUnitModal(app);
          break;
        case 'modal-level-unit':
          UI.openLevelUnitModal(app, target.getAttribute('data-dir'));
          break;
        case 'modal-move-unit':
          UI.openMoveUnitModal(app);
          break;
        case 'modal-merge-unit':
          UI.openMergeUnitModal(app);
          break;
        case 'modal-abolish-unit':
          UI.openAbolishUnitModal(app);
          break;
        case 'modal-assign-here':
          UI.openAssignHereModal(app);
          break;
        case 'modal-emergency-recruit':
          UI.openEmergencyRecruitModal(app);
          break;

        // モーダル確定アクション
        case 'confirm-create-unit': {
          const parentId = target.getAttribute('data-parent-id');
          const levelIndex = parseInt(document.getElementById('modal-unit-level').value, 10);
          const name = document.getElementById('modal-unit-name').value;
          const quota = parseInt(document.getElementById('modal-unit-quota').value, 10);
          const domains = getCheckedDomains();
          const autoFillIdle = document.getElementById('modal-autofill-idle').checked;
          const memo = document.getElementById('modal-unit-memo').value;

          const res = Models.createUnitAction(app.state, org, {
            parentId,
            levelIndex,
            name,
            quota,
            domains,
            autoFillIdle,
            memo
          });
          if (!res.ok) {
            UI.showToast('新設エラー', res.error, 'warn');
            return;
          }
          UI.uiState.selectedUnitId = res.unit.id;
          UI.closeModal();
          UI.renderAll(app, false);
          UI.showToast('新部署を設置しました', `「${res.unit.name}」を発足させ、組織改編史に記録しました。`, 'info');
          break;
        }
        case 'confirm-edit-unit': {
          const unitId = target.getAttribute('data-unit-id');
          const name = document.getElementById('modal-edit-name').value;
          const quotaEl = document.getElementById('modal-edit-quota');
          const memo = document.getElementById('modal-edit-memo').value;
          const params = { name, memo };
          if (quotaEl) {
            params.quota = parseInt(quotaEl.value, 10);
            params.domains = getCheckedDomains();
          }
          const res = Models.updateUnitAction(app.state, org, unitId, params);
          if (!res.ok) {
            UI.showToast('編集エラー', res.error, 'warn');
            return;
          }
          if (unitId === org.rootUnitId && res.unit) {
            org.name = res.unit.name;
          }
          UI.closeModal();
          UI.renderAll(app, false);
          if (!res.unchanged) {
            UI.showToast('編成変更を決裁しました', `「${res.unit.name}」の改定を反映しました。`, 'info');
          }
          break;
        }
        case 'confirm-level-unit': {
          const unitId = target.getAttribute('data-unit-id');
          const dir = target.getAttribute('data-dir');
          const newName = document.getElementById('modal-lvl-name').value;
          const memo = document.getElementById('modal-lvl-memo').value;
          const res = Models.changeUnitLevelAction(app.state, org, unitId, dir, newName, memo);
          if (!res.ok) {
            UI.showToast('階層変更エラー', res.error, 'warn');
            return;
          }
          UI.closeModal();
          UI.renderAll(app, false);
          UI.showToast('階層改組を実施しました', `「${res.unit.name}」の階層変更を組織改編史に記録しました。`, 'info');
          break;
        }
        case 'confirm-move-unit': {
          const unitId = target.getAttribute('data-unit-id');
          const newParentId = document.getElementById('modal-move-parent').value;
          const memo = document.getElementById('modal-move-memo').value;
          const res = Models.moveUnitAction(app.state, org, unitId, newParentId, memo);
          if (!res.ok) {
            UI.showToast('移管エラー', res.error, 'warn');
            return;
          }
          UI.closeModal();
          UI.renderAll(app, false);
          UI.showToast('部署移管を実施しました', `「${res.unit.name}」の所属変更を記録しました。`, 'info');
          break;
        }
        case 'confirm-merge-unit': {
          const unitId = target.getAttribute('data-unit-id');
          const secId = document.getElementById('modal-merge-target').value;
          const newName = document.getElementById('modal-merge-name').value;
          const memo = document.getElementById('modal-merge-memo').value;
          const res = Models.mergeUnitsAction(app.state, org, unitId, secId, newName, memo);
          if (!res.ok) {
            UI.showToast('統合エラー', res.error, 'warn');
            return;
          }
          UI.uiState.selectedUnitId = res.unit.id;
          UI.closeModal();
          UI.renderAll(app, false);
          UI.showToast('2部署の統合が完了しました', `「${res.unit.name}」へ統合し、旧部署の系譜をアーカイブしました。`, 'info');
          break;
        }
        case 'confirm-abolish-unit': {
          const unitId = target.getAttribute('data-unit-id');
          const memo = document.getElementById('modal-abolish-memo').value;
          const res = Models.abolishUnitAction(app.state, org, unitId, memo);
          if (!res.ok) {
            UI.showToast('廃止エラー', res.error, 'warn');
            return;
          }
          UI.uiState.selectedUnitId = org.rootUnitId;
          UI.closeModal();
          UI.renderAll(app, false);
          UI.showToast('部署を廃止しました', `所属職員 ${res.releasedStaff}名を人事待機枠へ移管しました。`, 'info');
          break;
        }
        case 'quick-pull-staff': {
          const stId = target.getAttribute('data-staff-id');
          const destId = target.getAttribute('data-target-unit');
          Models.transferStaffAction(app.state, org, stId, destId, false);
          UI.renderAll(app, false);
          UI.openAssignHereModal(app);
          break;
        }
        case 'confirm-transfer-staff': {
          const stId = target.getAttribute('data-staff-id');
          const destVal = document.getElementById('modal-staff-dest').value || null;
          Models.transferStaffAction(app.state, org, stId, destVal, false);
          UI.closeModal();
          UI.renderAll(app, false);
          UI.showToast('人事異動を発令しました', '職員の所属および個人履歴を更新しました。', 'info');
          break;
        }
        case 'confirm-emergency-recruit': {
          const jt = document.getElementById('modal-rec-job').value;
          const cnt = parseInt(document.getElementById('modal-rec-count').value, 10) || 1;
          const dest = document.getElementById('modal-rec-unit').value || null;
          const res = Models.emergencyRecruitAction(app.state, org, jt, cnt, dest);
          if (!res.ok) {
            UI.showToast('採用エラー', res.error, 'warn');
            return;
          }
          UI.closeModal();
          UI.renderAll(app, false);
          UI.showToast('中途採用を実施しました', `${res.hired.length}名の専門人材が入庁しました（費用:${res.totalCost}万円）。`, 'info');
          break;
        }

        // 給与・福利厚生操作
        case 'adj-salary': {
          const delta = parseInt(target.getAttribute('data-delta'), 10) || 0;
          const prev = org.hrPolicy.salaryIndex;
          org.hrPolicy.salaryIndex = Models.clamp(prev + delta, 80, 125);
          if (org.hrPolicy.salaryIndex !== prev) {
            Models.addHistory(app.state, org, {
              category: 'hr',
              subType: 'salary',
              title: `【給与改定】職員給与水準を対基準比 ${prev}% → ${org.hrPolicy.salaryIndex}% へ改定`,
              detail: '次月給与支給分より適用されます。'
            });
            Sim.recalculateOrg(app.state, org);
            UI.renderAll(app, false);
          }
          break;
        }
        case 'adj-recruit': {
          const delta = parseInt(target.getAttribute('data-delta'), 10) || 0;
          org.hrPolicy.annualRecruitCount = Models.clamp(org.hrPolicy.annualRecruitCount + delta, 0, 15);
          UI.renderWorkspace(app, false);
          break;
        }
        case 'toggle-welfare': {
          const wId = target.getAttribute('data-welfare-id');
          const pol = Data.WELFARE_POLICIES.find((p) => p.id === wId);
          if (!pol) break;
          org.hrPolicy.welfare[wId] = !org.hrPolicy.welfare[wId];
          Models.addHistory(app.state, org, {
            category: 'hr',
            subType: 'welfare',
            title: `【制度${org.hrPolicy.welfare[wId] ? '導入' : '廃止'}】「${pol.name}」を${org.hrPolicy.welfare[wId] ? '開始' : '終了'}`,
            detail: pol.desc
          });
          Sim.recalculateOrg(app.state, org);
          UI.renderAll(app, false);
          break;
        }

        // アーカイブ操作
        case 'set-archive-sub': {
          UI.uiState.archiveSubTab = target.getAttribute('data-sub');
          UI.renderWorkspace(app, false);
          break;
        }
        case 'set-tl-filter': {
          UI.uiState.timelineFilter = target.getAttribute('data-filter');
          UI.renderWorkspace(app, false);
          break;
        }
        case 'manual-snapshot': {
          Models.captureSnapshot(app.state, org, `${Models.formatYearMonth(app.state.date)} 記念保存`, 'manual');
          UI.showToast('スナップショット保存', '現時点の組織図を「過去組織図との新旧比較」に記録しました。', 'info');
          UI.renderWorkspace(app, false);
          break;
        }
        default:
          break;
      }
    });

    // フォーム変更イベント委譲
    document.addEventListener('change', (e) => {
      if (!app.state) return;
      const org = UI.getActiveOrg(app.state);
      const id = e.target.id;

      if (id === 'staff-filter-unit') {
        UI.uiState.staffFilterUnit = e.target.value;
        UI.renderWorkspace(app, false);
      } else if (id === 'staff-filter-job') {
        UI.uiState.staffFilterJob = e.target.value;
        UI.renderWorkspace(app, false);
      } else if (id === 'staff-sort-select') {
        UI.uiState.staffSort = e.target.value;
        UI.renderWorkspace(app, false);
      } else if (id === 'recruit-focus-select') {
        org.hrPolicy.recruitFocusJob = e.target.value;
      } else if (id === 'compare-left-select') {
        UI.uiState.compareLeftSnapId = e.target.value;
        UI.renderWorkspace(app, false);
      } else if (id === 'compare-right-select') {
        UI.uiState.compareRightSnapId = e.target.value;
        UI.renderWorkspace(app, false);
      } else if (id === 'save-file-input') {
        if (e.target.files && e.target.files[0]) {
          app.importSaveFile(e.target.files[0]);
        }
      }
    });

    // 名簿検索ボックス入力（カーソル位置を維持してリアルタイム絞り込み）
    document.addEventListener('input', (e) => {
      if (e.target && e.target.id === 'staff-search-input') {
        const pos = e.target.selectionStart;
        UI.uiState.staffSearch = e.target.value;
        UI.renderWorkspace(app, false);
        const restored = document.getElementById('staff-search-input');
        if (restored) {
          restored.focus();
          try {
            restored.setSelectionRange(pos, pos);
          } catch (_) {}
        }
      }
    });

    // スペースキーで一時停止 / 再開ショートカット
    document.addEventListener('keydown', (e) => {
      if (e.code !== 'Space') return;
      const tag = (e.target && e.target.tagName) || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON') return;
      if (document.getElementById('modal-root').innerHTML.trim() !== '') return;
      e.preventDefault();
      if (app.speed > 0) {
        app.setSpeed(0);
      } else {
        app.setSpeed(app.lastSpeedBeforePause || 1);
      }
    });
  }

  function init() {
    bindEvents();
    const saved = app.loadFromStorage();
    if (saved) {
      app.state = saved;
      Sim.computeInterGovEffects(app.state);
      app.state.organizations.forEach((o) => Sim.recalculateOrg(app.state, o));
      UI.renderAll(app, false);
      UI.showToast(
        '前回のデータを自動読込しました',
        '続きから再開できます。最初から遊びたい場合は右上の「🆕 新規開始」を押してください。',
        'info'
      );
    } else {
      // 初回起動時は背景に標準初期状態を描画した上で新規設定モーダルを開く
      app.state = Sim.createNewGameState({
        gameMode: 'single_ai',
        selectedTier: 'municipality',
        startYear: 2025
      });
      UI.renderAll(app, false);
      UI.openNewGameModal(app, true);
    }
  }

  window.addEventListener('DOMContentLoaded', init);
  GovSim.App = app;
})();
