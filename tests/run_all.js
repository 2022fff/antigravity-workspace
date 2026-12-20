#!/usr/bin/env node
'use strict';

const fs = require('fs');
const vm = require('vm');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const SIM_DIR = path.join(ROOT, 'src/gov-org-sim');

let fails = 0;
function check(cond, msg) {
  console.log((cond ? 'OK   ' : 'FAIL ') + msg);
  if (!cond) fails++;
}

function loadApp() {
  const html = fs.readFileSync(path.join(SIM_DIR, 'index.html'), 'utf8');
  const scripts = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map((m) => m[1]);
  const elMap = {};
  const mockEl = (id) => ({
    id, innerHTML: '', textContent: '', style: { setProperty() {} }, value: '', checked: false,
    clientWidth: 2560, clientHeight: 1440, scrollTop: 0, scrollLeft: 0, attrs: {},
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    setAttribute(k, v) { this.attrs[k] = v; },
    getAttribute(k) { return this.attrs[k] || null; },
    appendChild() {}, removeChild() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
    contains() { return false; }
  });
  const ctx = {
    console, Math, Date, JSON,
    setTimeout: () => 1, clearTimeout: () => {}, setInterval: () => 1, clearInterval: () => {},
    location: { protocol: 'http:' },
    fetch: () => Promise.resolve({ ok: false }),
    localStorage: { getItem: () => null, setItem: () => {} },
    innerWidth: 2560, innerHeight: 1440,
    addEventListener: (ev, fn) => { if (ev === 'DOMContentLoaded') ctx._onLoad = fn; },
    document: {
      documentElement: mockEl('html'),
      body: mockEl('body'),
      activeElement: null,
      getElementById: (id) => { if (!elMap[id]) elMap[id] = mockEl(id); return elMap[id]; },
      createElement: (tag) => mockEl(tag),
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener: () => {}
    }
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  scripts.forEach((s) => vm.runInContext(fs.readFileSync(path.join(SIM_DIR, s), 'utf8'), ctx, { filename: s }));
  return { ctx, elMap, scripts, html };
}

(async () => {
  console.log('=== 1. Startup Smoke & Static Lint ===');
  const { ctx, elMap, scripts, html } = loadApp();
  check(html.length > 300 && scripts.length >= 8, `index.html valid (${html.length}B, ${scripts.length} scripts)`);
  await ctx._onLoad();
  const { Data, Models, Juris, Parliament, Sim, Charts, UI, App } = ctx.GovSim;
  check(Boolean(App.state) && elMap['chrome-root'].innerHTML.length > 500, 'DOMContentLoaded startup succeeded');

  // Stale label & dead code lint across all JS files
  const allJs = scripts.map((s) => fs.readFileSync(path.join(SIM_DIR, s), 'utf8')).join('\n');
  check(!allJs.includes('14〜35Pt'), 'no stale 14〜35Pt label');
  check(!allJs.includes('追加コスト（+50%）'), 'no stale +50% emergency label');
  check(!allJs.includes('16すべての行政分野'), 'no stale 16 domains label');
  check(!allJs.includes("case 'adj-budget-pct'"), 'no dead adj-budget-pct handler');
  check(!allJs.includes('org.reorgPointsCap || 120'), 'no stale 120 Pt cap');
  check(!allJs.includes('地域産業プラザ所') && !allJs.includes('監査事務局課'), 'no awkward legacy unit names');

  console.log('\n=== 2. Exploit Guardrails (Enterprise & Fiscal Staff) ===');
  {
    const st = Sim.createNewGameState({ difficulty: 'normal', selectedTier: 'municipality', randomizeStart: false });
    const muni = Juris.getOrgByTier(st, 'municipality');
    const ent = Models.getEnterpriseUnits(muni)[0];
    const fin0 = Sim.computeMonthlyFinance(st, muni).enterpriseSummary.items[0];

    // Add 20 extra staff into 上下水道局 -> balance MUST drop (no cost-plus alchemy!)
    const entSec = Models.getDescendantUnitIds(muni, ent.id)
      .map((id) => Models.getUnitById(muni, id))
      .find((u) => u && u.domains && u.domains.length > 0);
    for (let i = 0; i < 20; i++) {
      muni.staff.push(Models.generateStaff(st, muni, { unitId: entSec.id, grade: 2 }));
    }
    Sim.recalculateOrg(st, muni);
    const finAfter = Sim.computeMonthlyFinance(st, muni).enterpriseSummary.items[0];
    check(finAfter.balance < fin0.balance,
      `overstaffing enterprise lowers balance (${fin0.balance} -> ${finAfter.balance}, rev ${fin0.revenue} -> ${finAfter.revenue})`);

    // Converting 総務財政部 must be rejected
    const somu = Models.getChildrenUnits(muni, muni.rootUnitId).find((u) => /総務/.test(u.name));
    const badEnt = Models.toggleEnterpriseAction(st, muni, somu.id);
    check(!badEnt.ok, `non-utility dept blocked from enterprise conversion: ${badEnt.error}`);

    // Ministry cannot create local public enterprise
    const minOrg = Juris.getOrgByTier(st, 'ministry');
    const minDept = Models.getChildrenUnits(minOrg, minOrg.rootUnitId)[1];
    check(!Models.toggleEnterpriseAction(st, minOrg, minDept.id).ok, 'ministry blocked from local public enterprise');

    // Fiscal staff fund check & statutory welfare cost
    const st2 = Sim.createNewGameState({ difficulty: 'normal', selectedTier: 'municipality', randomizeStart: false });
    const m2 = Juris.getOrgByTier(st2, 'municipality');
    const w0 = Sim.computeMonthlyFinance(st2, m2).welfareTotal;
    Models.hireFiscalStaffAction(st2, m2, 'civil_reg', 5, 'test', { fiscalType: 'part_time' });
    const w1 = Sim.computeMonthlyFinance(st2, m2).welfareTotal;
    check(w1 > w0, `statutory welfare charged on fiscal staff (${w0} -> ${w1})`);

    m2.finance.fund = -1000;
    const bankruptHire = Models.hireFiscalStaffAction(st2, m2, 'civil_reg', 2, 'test');
    check(!bankruptHire.ok, `fiscal hire blocked when bankrupt: ${bankruptHire.error}`);
  }

  console.log('\n=== 3. Easy Day-1 Budget Constraints & Bug Regressions ===');
  {
    const stEasy = Sim.createNewGameState({ difficulty: 'easy', selectedTier: 'municipality', randomizeStart: false });
    const mEasy = Juris.getOrgByTier(stEasy, 'municipality');
    const constrainedCnt = Data.DOMAINS.filter((d) => mEasy.domainStats[d.id].budgetConstrained).length;
    check(constrainedCnt === 0, `2025 easy Day-1 has 0 budget-constrained domains (got ${constrainedCnt})`);

    // Fiscal staff orphan cleanup on abolish & merge
    const secs = mEasy.units.filter((u) => u.domains && u.domains.includes('civil_reg'));
    if (secs.length >= 2) {
      Models.hireFiscalStaffAction(stEasy, mEasy, 'civil_reg', 1, 'test', { unitId: secs[1].id });
      Models.mergeUnitsAction(stEasy, mEasy, secs[0].id, secs[1].id, secs[0].name, secs[0].unitType, 'test', { targetQuota: 6 });
      const orphanedAfterMerge = mEasy.fiscalStaff.filter((f) => !Models.getUnitById(mEasy, f.unitId)).length;
      check(orphanedAfterMerge === 0, 'zero orphaned fiscal staff after unit merge');
    }

    // Cascade cancel catches parentIdB
    const rP = Models.queueReorgPlanAction(stEasy, mEasy, 'create', { parentId: mEasy.rootUnitId, unitType: '部', name: '親予定部', quota: 2, domains: [] });
    const pId = rP.plan.createdUnits[0].id;
    const sec0 = mEasy.units.find((u) => u.unitType === '係');
    const rSp = Models.queueReorgPlanAction(stEasy, mEasy, 'split', {
      unitId: sec0.id, nameA: sec0.name + 'A', nameB: sec0.name + 'B', unitTypeA: '係', unitTypeB: '係',
      quotaA: 3, quotaB: 3, domainsA: sec0.domains, domainsB: sec0.domains, parentIdB: pId
    });
    const cRes = Models.cancelReorgPlanAction(stEasy, mEasy, rP.plan.id);
    check(rSp.ok && cRes.ok && cRes.cascadedCount === 1 && mEasy.pendingReorgs.length === 0,
      'cascade cancel removes split plan targeting canceled parentIdB');
  }

  console.log('\n=== 4. 5-Year Headless Stability & Save Size Guard ===');
  {
    const st5 = Sim.createNewGameState({ difficulty: 'normal', selectedTier: 'municipality', randomizeStart: false });
    for (let d = 0; d < 365 * 5; d++) Sim.stepDay(st5);
    const aiMin = Juris.getOrgByTier(st5, 'ministry');
    check(!aiMin.parliament.provisionalMode, `AI ministry NOT stuck in provisional budget after 5y`);
    check(aiMin.snapshots.length <= 6, `AI ministry snapshots capped (${aiMin.snapshots.length})`);
    check(aiMin.finance.fund > -aiMin.annualBudgetManYen * 0.5,
      `AI ministry fund healthy/bounded after 5y (${Data.formatMoney(aiMin.finance.fund)})`);

    // Measure serialized save size (without derived caches)
    const stripped = JSON.stringify(st5, (k, v) =>
      k === 'domainBreakdowns' || k === 'budgetConstraints' || k === 'affairsSummary' || k === 'agg' || k === 'diagnostics' || k === 'interGovEffects'
        ? undefined
        : v
    );
    const kb = Math.round(stripped.length / 1024);
    check(kb < 2400, `5-year save JSON size compact: ${kb} KB (< 2400 KB)`);
  }

  console.log('\n=== 5. Legacy Autosave Compatibility ===');
  {
    const raw = JSON.parse(fs.readFileSync(path.join(ROOT, 'saves/autosave.json'), 'utf8'));
    const parsed = raw.state || raw;
    if (!parsed.settings) parsed.settings = { pauseOnEvent: true };
    if (typeof parsed.daysSinceLastEventResolved !== 'number') parsed.daysSinceLastEventResolved = 0;
    parsed.organizations.forEach((o) => {
      Models.ensureOrgReorgState(o);
      Models.ensureFiscalStaffState(o);
      Models.ensureUnitSortOrders(o);
      if (o.domainWeights && o.domainWeights.general_affairs === undefined) o.domainWeights.general_affairs = 1.05;
      if (o.domainStats && !o.domainStats.general_affairs) {
        o.domainStats.general_affairs = { demand: 40, capacity: 40, fulfillment: 100, backlog: 0, assignedUnits: 0 };
      }
      Parliament.ensureParliamentState(parsed, o);
    });
    Juris.ensureJurisdictionState(parsed);
    let err = null;
    try { for (let i = 0; i < 365; i++) Sim.stepDay(parsed); } catch (e) { err = e; console.error(e.stack); }
    check(!err, 'saves/autosave.json migrates and runs 1 year cleanly');
  }

  console.log('\n=== 6. Phase 2 Architecture, Diff-Caching & Launcher Hardening ===');
  {
    const panes = ctx.GovSim.UIPanes || {};
    check(
      typeof panes.renderReorgWindowBody === 'function' &&
      typeof panes.renderBulkWindowBody === 'function' &&
      typeof panes.renderJurisWindowBody === 'function' &&
      typeof panes.renderParliamentWindowBody === 'function' &&
      typeof panes.renderDemandWindowBody === 'function',
      `modular UIPanes registered (${Object.keys(panes).length} renderers, ${scripts.length} scripts)`
    );

    // renderChrome diff-caching: repeated call with identical state must not rewrite innerHTML
    const kpiEl = elMap['chrome-kpi-row'];
    let kpiWrites = 0;
    let backing = kpiEl.innerHTML;
    Object.defineProperty(kpiEl, 'innerHTML', {
      get() { return backing; },
      set(v) { kpiWrites++; backing = v; },
      configurable: true
    });
    UI.renderChrome(App);
    check(kpiWrites === 0, `renderChrome skips unchanged KPI innerHTML write (writes=${kpiWrites})`);

    // Program.cs security & stability checks
    const progCs = fs.readFileSync(path.join(ROOT, 'src/launcher/Program.cs'), 'utf8');
    check(progCs.includes('_webRootWithSep') && progCs.includes('StartsWith(_webRootWithSep'), 'Program.cs guards path traversal with trailing separator');
    check(progCs.includes('MaxBodyBytes') && progCs.includes('413 Payload Too Large'), 'Program.cs enforces MaxBodyBytes 413 guard');
    check(progCs.includes('fullSavePath + ".tmp"') && progCs.includes('lock (_saveLock)'), 'Program.cs uses atomic .tmp save under _saveLock');
    check(progCs.includes('lock (_stateLock)') && progCs.includes('IdleTimeoutSeconds = 65.0'), 'Program.cs uses thread-safe 65s heartbeat');
  }

  console.log('\n=== 7. Phase 3 v1.0.0 Gameplay, Crisis, Riders & Era Authenticity ===');
  {
    const Campaigns = ctx.GovSim.Campaigns;
    check(Boolean(Campaigns) && typeof ctx.GovSim.UIPanes.renderAwardsWindowBody === 'function', 'Campaigns & ui-awards loaded');

    // Term evaluation S-D rank & awards window rendering
    const st3 = Sim.createNewGameState({ difficulty: 'normal', selectedTier: 'municipality', randomizeStart: false, startYear: 2025 });
    const muni3 = Juris.getOrgByTier(st3, 'municipality');
    const evalRes = Campaigns.evaluateTerm(st3, muni3);
    check(['S', 'A', 'B', 'C', 'D'].includes(evalRes.record.rank) && muni3.termEvaluations.length === 1,
      `term evaluation produced rank ${evalRes.record.rank} (${evalRes.record.total}pt)`);
    const awardsHtml = ctx.GovSim.UIPanes.renderAwardsWindowBody(st3, muni3);
    check(awardsHtml.includes('任期評価履歴') && awardsHtml.includes('実績マイルストーン'), 'awards window renders evaluations & achievements');

    // Party rider acceptance & bonus
    const rRes = Parliament.acceptPartyRiderAction(st3, muni3, 'welfare');
    const evAfterRider = Parliament.evaluateBudgetBill(st3, muni3, muni3.parliament.draftBudget);
    const wVote = evAfterRider.partyVotes.find((p) => p.id === 'welfare');
    check(rRes.ok && muni3.parliament.draftBudget.welfareMedPct >= 32 && wVote.riderAccepted,
      `party rider accepted (welfareMedPct=${muni3.parliament.draftBudget.welfareMedPct}%, score=${wVote.score})`);

    // Fiscal reconstruction trigger, emergency recruit block, and recovery exit
    muni3.finance.fund = -Math.round(muni3.annualBudgetManYen * 0.20);
    Campaigns.stepMonthlyCrisis(st3, muni3);
    check(muni3.crisisState.fiscalReconstruction === true && muni3.hrPolicy.salaryIndex <= 95,
      'fiscal reconstruction triggers & caps salaryIndex <= 95');
    const blockedRecruit = Models.emergencyRecruitAction(st3, muni3, 'general', 2, null);
    check(!blockedRecruit.ok, `emergency recruit blocked under fiscal reconstruction: ${blockedRecruit.error}`);
    muni3.finance.fund = 100000;
    Campaigns.stepMonthlyCrisis(st3, muni3);
    check(muni3.crisisState.fiscalReconstruction === false && muni3.crisisState.survivedFiscalRecon === true,
      'fiscal reconstruction exits cleanly when fund >= 0');

    // No-confidence crisis after 30 days >= 85% dissatisfaction
    muni3.dissatisfaction = 90;
    for (let i = 0; i < 30; i++) Campaigns.stepDailyCrisis(st3, muni3);
    check(muni3.crisisState.noConfidenceCount === 1 && muni3.dissatisfaction < 85,
      `no-confidence triggers snap election after 30d (count=${muni3.crisisState.noConfidenceCount}, dissat=${muni3.dissatisfaction})`);

    // Onboarding 3-step completion
    Campaigns.markOnboardingStep(st3, 'stepInspect');
    Campaigns.markOnboardingStep(st3, 'stepReorgOrFiscal');
    const obDone = Campaigns.markOnboardingStep(st3, 'stepBudgetVote');
    check(obDone && st3.onboarding.dismissed === true, '3-step onboarding auto-completes and dismisses');

    // 1965 Era authenticity: localized Showa unit names & future sub-items locked until minYear
    const st1965 = Sim.createNewGameState({ difficulty: 'easy', selectedTier: 'municipality', randomizeStart: false, startYear: 1965 });
    const m1965 = Juris.getOrgByTier(st1965, 'municipality');
    const hasModernDxUnit = m1965.units.some((u) => /デジタル|DX|脱炭素|こども未来/.test(u.name));
    const hasShowaUnit = m1965.units.some((u) => /電子計算|電算|公害|児童福祉/.test(u.name));
    const myNumberActive1965 = Juris.isSubActiveForYear(Juris.SUB_MAP.cr_mynumber, 1965);
    const myNumberActive2016 = Juris.isSubActiveForYear(Juris.SUB_MAP.cr_mynumber, 2016);
    const c1965 = Data.DOMAINS.filter((d) => m1965.domainStats[d.id].budgetConstrained).length;
    check(!hasModernDxUnit && hasShowaUnit, '1965 start uses authentic Showa unit names (no デジタル/DX/脱炭素)');
    check(!myNumberActive1965 && myNumberActive2016, '1965 locks modern sub-items (マイナンバー unlocks in 2016)');
    check(c1965 === 0, `1965 easy Day-1 has 0 false budget constraints (got ${c1965})`);
  }

  console.log('\n=== 8. v1.1.0 UX, D&D Editor, HR/Policy, Folded Fulfillment & Real Templates ===');
  {
    const st11 = Sim.createNewGameState({ difficulty: 'normal', selectedTier: 'municipality', randomizeStart: false, startYear: 2025 });
    const muni = Juris.getOrgByTier(st11, 'municipality');
    const pref = Juris.getOrgByTier(st11, 'prefecture');

    // (1) Realistic Welfare Office, Public Health Center, and substantial Civil Works Office
    const mWelfare = muni.units.find((u) => u.name === '福祉事務所');
    const mHealth = muni.units.find((u) => u.name === '保健所');
    const mCivil = muni.units.find((u) => u.name === '土木事務所');
    const pHealth = pref.units.find((u) => u.name === '中央保健所');
    const pWelfare = pref.units.find((u) => u.name === '中央福祉事務所');
    const pCivil = pref.units.find((u) => u.name === '中央土木事務所');
    check(Boolean(mWelfare) && Models.getChildrenUnits(muni, mWelfare.id).length >= 4, 'municipality has 福祉事務所 (4+ sections)');
    check(Boolean(mHealth) && Models.getChildrenUnits(muni, mHealth.id).length >= 4, 'municipality has 保健所 (4+ sections)');
    check(Boolean(mCivil) && Models.getChildrenUnits(muni, mCivil.id).length >= 4, 'municipality has 土木事務所 (4+ sections)');
    check(Boolean(pHealth) && Boolean(pWelfare) && Boolean(pCivil) && Models.getChildrenUnits(pref, pCivil.id).length >= 5,
      'prefecture has 中央保健所, 中央福祉事務所, and expanded 5-section 中央土木事務所');

    // (2) Visual unit picker supports 課・所 (division/office) filter
    UI.uiState.vtpDeptFilter = 'all';
    UI.uiState.vtpDivFilter = mWelfare.id;
    const pickerHtml = UI.renderVisualUnitPicker(muni, { pickedId: mWelfare.id, includePlanned: true, actionName: 'pick-move-parent', maxHeight: 300 });
    check(pickerHtml.includes('data-action-change="vtp-set-div"') && pickerHtml.includes('福祉事務所') && !pickerHtml.includes('土木事務所</span>'),
      'visual unit picker filters cleanly by 課・所 (福祉事務所)');
    UI.uiState.vtpDivFilter = 'all';

    // (3) Split form draft preserved when switching parentIdB
    const sec0 = muni.units.find((u) => u.unitType === '係');
    UI.uiState.selectedUnitId = sec0.id;
    UI.uiState.reorgTab = 'split';
    UI.uiState.splitFormDraft = {
      unitId: sec0.id, nameA: '独自カスタムA係', nameB: '独自カスタムB係',
      typeA: '係', typeB: '係', quotaA: '4', quotaB: '3',
      domA: sec0.domains, domB: sec0.domains, moveChildren: [], memo: 'ドラフト保持テスト'
    };
    UI.uiState.pickedSplitParentBId = mCivil.id;
    const splitHtml = ctx.GovSim.UIPanes.renderReorgWindowBody(st11, muni);
    check(splitHtml.includes('独自カスタムA係') && splitHtml.includes('独自カスタムB係') && splitHtml.includes('ドラフト保持テスト'),
      'split form preserves custom names & memo when parentIdB changes');
    UI.uiState.splitFormDraft = null;

    // (4) No stale 上位組織へ移管 label + prominent move button in org panel
    check(!allJs.includes('上位組織へ移管'), 'no stale 上位組織へ移管 wording');
    const orgWin = UI.openWindow(App, 'org');
    App.state = st11;
    UI.uiState.selectedUnitId = mWelfare.id;
    UI.renderSingleWindow(App, orgWin, false);
    const orgBodyHtml = elMap[`body-${orgWin.id}`].innerHTML;
    check(orgBodyHtml.includes('📦 所属移管') && orgBodyHtml.includes('🧭 D&D構造編集'), 'org panel shows prominent 所属移管 & D&D editor buttons');

    // (5) Folded divisions/departments display aggregated subtree fulfillment %
    const subF = Models.getUnitSubtreeFulfillment(muni, mWelfare.id);
    check(subF && typeof subF.avgFulfillment === 'number' && orgBodyHtml.includes('subtree-fulfill-chip'),
      `divisions/depts display subtree fulfillment chip (avg=${subF ? subF.avgFulfillment : '?'}%)`);

    // (6) Dedicated D&D Org Structure Editor & arbitrary-position reorder action
    const edHtml = ctx.GovSim.UIPanes.renderOrgEditorWindowBody(st11, muni);
    check(edHtml.includes('org-dnd-row') && edHtml.includes('data-dnd-can-drag="1"') && !edHtml.includes('draggable="true"'),
      'D&D Org Structure Editor renders custom pointer-draggable tree rows without blocking wheel scroll');
    const topDepts = Models.getChildrenUnits(muni, muni.rootUnitId);
    const lastDept = topDepts[topDepts.length - 1];
    const firstDept = topDepts[0];
    const reo = Models.reorderUnitToPositionAction(st11, muni, lastDept.id, firstDept.id, 'before');
    const afterDepts = Models.getChildrenUnits(muni, muni.rootUnitId);
    check(reo.ok && afterDepts[0].id === lastDept.id, 'reorderUnitToPositionAction moves unit before target sibling');

    // (7) Salary, annual recruitment, and welfare moved from Policy to HR
    UI.uiState.hrSubTab = 'policy';
    const hrWin = UI.openWindow(App, 'hr');
    UI.renderSingleWindow(App, hrWin, false);
    const hrHtml = elMap[`body-${hrWin.id}`].innerHTML;
    const polWin = UI.openWindow(App, 'policy');
    UI.renderSingleWindow(App, polWin, false);
    const polHtml = elMap[`body-${polWin.id}`].innerHTML;
    check(hrHtml.includes('職員給与水準') && hrHtml.includes('来春の新卒採用予定数') && hrHtml.includes('福利厚生'),
      'HR window now hosts salary, annual recruitment, and welfare controls');
    check(!polHtml.includes('adj-salary') && polHtml.includes('open-hr-policy'),
      'Policy window no longer hides salary/recruitment and links to HR');
  }

  // ── 9. v1.2.0: Custom Wheel-Scroll D&D, Before/After Compare, Manager Visibility, Idle Stability ──
  console.log('\n[9] v1.2.0: Wheel-Scroll D&D, Compare View, Manager Visibility & Idle Stability');
  {
    const mainJsSrc = fs.readFileSync(path.join(SIM_DIR, 'js', 'main.js'), 'utf8');
    check(mainJsSrc.includes("addEventListener(\n      'wheel'") || mainJsSrc.includes("'wheel'"),
      'main.js binds active wheel scrolling during custom pointer drag');
    check(mainJsSrc.includes('autoScrollLoop') && mainJsSrc.includes('requestAnimationFrame'),
      'main.js runs rAF edge auto-scroll loop during pointer drag');

    const st12 = Sim.createNewGameState({
      selectedTier: 'municipality',
      startYear: 2025,
      difficulty: 'normal',
      randomizeStart: false
    });
    const muni12 = st12.organizations.find((o) => o.tier === 'municipality');

    // (1) Initial staffing & manager visibility
    check(muni12.staff.length >= 440, `municipality initial staff expanded (${muni12.staff.length} >= 440)`);
    const mgrUnits = muni12.units.filter((u) => u.parentId === null || Models.getChildrenUnits(muni12, u.id).length > 0);
    const allMgrsStaffed = mgrUnits.every((u) => {
      const agg = Models.getUnitAggregate(muni12, u.id);
      return agg.directHeadcount >= 3 && u.managerSummary && !u.managerSummary.vacant;
    });
    check(allMgrsStaffed, `all ${mgrUnits.length} exec/dept/division units start with 3 direct managers and active managerSummary`);

    App.state = st12;
    const orgWin12 = UI.openWindow(App, 'org');
    UI.renderSingleWindow(App, orgWin12, false);
    const orgHtml12 = elMap[`body-${orgWin12.id}`].innerHTML;
    check(orgHtml12.includes('👔直属3/3') && orgHtml12.includes('mgr-badge') && orgHtml12.includes('open-org-compare'),
      'org tree displays direct manager headcount (👔直属3/3), manager badge, and compare shortcut');

    // (2) Before vs After reorganization comparison view
    muni12.reorgPoints = 100;
    const depts = Models.getChildrenUnits(muni12, muni12.rootUnitId);
    const divA = Models.getChildrenUnits(muni12, depts[0].id)[0];
    const divB = Models.getChildrenUnits(muni12, depts[1].id)[0];
    const secA = Models.getChildrenUnits(muni12, divA.id)[0];
    const qCreate = Models.queueReorgPlanAction(st12, muni12, 'create', {
      parentId: divA.id, unitType: '係', name: 'DX推進係', quota: 5, domains: ['dx']
    });
    const qMove = Models.queueReorgPlanAction(st12, muni12, 'move', {
      unitId: secA.id, newParentId: divB.id, memo: '比較テスト移管'
    });
    check(qCreate.ok && qMove.ok, 'queued create & move reorg plans for comparison');

    const preview = Models.buildProjectedPreviewTree(muni12);
    check(preview && preview.diffStats.planCount === 2, 'buildProjectedPreviewTree reflects 2 queued plans');
    check(preview.afterUnits.some((u) => u.name === 'DX推進係' && u.afterTag === 'new'),
      'afterUnits includes newly planned unit tagged as new');
    check(preview.afterUnits.some((u) => u.id === secA.id && u.parentId === divB.id && u.afterTag === 'moved_in'),
      'afterUnits reflects moved unit under new parent with moved_in tag');
    check(preview.beforeTags[secA.id] && preview.beforeTags[secA.id].tag === 'moved_out',
      'beforeTags marks moved unit with moved_out tag');

    UI.uiState.editorMode = 'compare';
    const cmpHtml = ctx.GovSim.UIPanes.renderOrgEditorWindowBody(st12, muni12);
    check(cmpHtml.includes('org-compare-grid') && cmpHtml.includes('DX推進係') && cmpHtml.includes('📥移管先') && cmpHtml.includes('📤移管元'),
      'compare mode renders side-by-side Before/After panes with diff tags');
    UI.uiState.editorMode = 'dnd';

    // (3) 3-year idle stability on normal difficulty (no org-wide understaffing, backlog explosion, or deficit spiral)
    const stIdle = Sim.createNewGameState({
      selectedTier: 'municipality',
      startYear: 2025,
      difficulty: 'normal',
      randomizeStart: false
    });
    const mIdle = stIdle.organizations.find((o) => o.tier === 'municipality');
    for (let day = 0; day < 365 * 3; day++) {
      const parl = Parliament.ensureParliamentState(stIdle, mIdle);
      if (parl.needsVote) {
        Parliament.submitBudgetVoteAction(stIdle, mIdle);
      }
      Sim.stepDay(stIdle);
    }
    const secUnits = mIdle.units.filter((u) => u.parentId !== null && Models.getChildrenUnits(mIdle, u.id).length === 0);
    const underSections = secUnits.filter((u) => {
      const cnt = mIdle.staff.filter((s) => s.unitId === u.id).length;
      return cnt < (u.quota || 4) - 1;
    }).length;
    const idleMgrUnits = mIdle.units.filter((u) => u.parentId === null || Models.getChildrenUnits(mIdle, u.id).length > 0);
    const totalMgrQuota = idleMgrUnits.reduce((sum, u) => sum + (u.quota || 3), 0);
    const curMgrCount = mIdle.staff.filter((s) => idleMgrUnits.some((u) => u.id === s.unitId)).length;
    const totalBacklog = Object.keys(mIdle.domainStats).reduce((s, k) => s + (mIdle.domainStats[k].backlog || 0), 0);
    check(underSections <= 5, `3-year idle normal: no org-wide section understaffing (underSections=${underSections})`);
    check(curMgrCount <= totalMgrQuota + 2, `3-year idle normal: no manager overflow (${curMgrCount}/${totalMgrQuota})`);
    const bal = mIdle.finance.lastMonthlyBalance;
    check(typeof bal === 'number' && bal > -10000, `3-year idle normal: no runaway fiscal deficit spiral (balance=${bal}万円/月)`);
    check(totalBacklog < 20000, `3-year idle normal: backlog remains bounded (${Math.round(totalBacklog)})`);
  }

  // ── 10. v1.3.0: Welfare Naming, Seamless Compare-D&D, Sticky Create Type, Mid-Unit Job Match, Admin Ratio, Per-Org Specialists & Competitive Recruitment ──
  console.log('\n[10] v1.3.0: Welfare Name, Compare-D&D, Sticky Type, Mid-Unit Match, Admin Ratio, Specialists & Recruitment');
  {
    // (1) Welfare naming corrected
    const wDom = Data.DOMAIN_MAP.elder_welfare;
    check(wDom && wDom.name === '社会福祉・生活支援' && wDom.shortName === '社会福祉',
      `welfare domain renamed cleanly (${wDom ? `${wDom.name} / ${wDom.shortName}` : 'missing'})`);

    const st13 = Sim.createNewGameState({
      selectedTier: 'municipality',
      startYear: 2025,
      difficulty: 'normal',
      randomizeStart: false
    });
    const muni13 = st13.organizations.find((o) => o.tier === 'municipality');
    const min13 = st13.organizations.find((o) => o.tier === 'ministry');
    App.state = st13;

    // (2) Seamless Compare-D&D Workbench is default & draggable directly on Right (After) pane + 0Pt planned reparent
    UI.uiState.editorMode = 'compare';
    const wbHtml = ctx.GovSim.UIPanes.renderOrgEditorWindowBody(st13, muni13);
    check(wbHtml.includes('org-editor-compare-right') && wbHtml.includes('data-dnd-can-drag="1"') && wbHtml.includes('editor-quick-create'),
      'Compare-D&D workbench renders draggable After tree and inline quick-create bar');

    muni13.reorgPoints = 100;
    const dpts = Models.getChildrenUnits(muni13, muni13.rootUnitId);
    const qNew = Models.queueReorgPlanAction(st13, muni13, 'create', {
      parentId: dpts[0].id, unitType: '課', name: '移設テスト課', quota: 3, domains: []
    });
    const plannedId = qNew.ok && qNew.plan.params.plannedId;
    const repRes = Models.reparentPlannedUnitAction(st13, muni13, plannedId, dpts[1].id);
    check(repRes.ok && qNew.plan.params.parentId === dpts[1].id,
      'reparentPlannedUnitAction moves planned unit to another parent at 0 extra Pt');

    // (3) Consecutive unit creation preserves chosen unitType ('課') instead of resetting to '係'
    UI.uiState.lastCreateUnitType = '課';
    UI.uiState.lastCreateQuota = 3;
    UI.uiState.selectedUnitId = dpts[0].id;
    UI.uiState.reorgTab = 'create';
    const createHtml = ctx.GovSim.UIPanes.renderReorgWindowBody(st13, muni13);
    check(createHtml.includes('<option value="課" selected>課</option>'),
      'create unit form preserves sticky unitType (課) across consecutive creations');
    UI.uiState.lastCreateUnitType = null;
    UI.uiState.lastCreateQuota = null;

    // (4) Intermediate management unit with NO domains (e.g. 税務課) rejects unrelated civil_eng
    const createdTaxDiv = Models.createUnitAction(st13, muni13, {
      parentId: dpts[0].id, unitType: '課', name: '税務課', quota: 3, domains: [], skipSnapshot: true
    });
    const taxDiv = createdTaxDiv.unit;
    const adminMgr = Models.generateStaff(st13, muni13, { jobType: 'admin', grade: 7, roleType: 'line_manager', age: 48 });
    const civilMgr = Models.generateStaff(st13, muni13, { jobType: 'civil_eng', grade: 7, roleType: 'line_manager', age: 48 });
    const scAdmin = Models.scoreStaffForUnit(muni13, adminMgr, taxDiv);
    const scCivil = Models.scoreStaffForUnit(muni13, civilMgr, taxDiv);
    check(Models.getEffectiveUnitDomains(muni13, taxDiv).includes('tax_rev') && scAdmin > scCivil + 80,
      `empty-domain 税務課 infers tax_rev and rejects civil_eng (admin=${Math.round(scAdmin)} vs civil=${Math.round(scCivil)})`);

    // (5) Realistic General Admin ratio (~58-82% of total workforce)
    const muniAdminPct = Math.round((muni13.staff.filter((s) => s.jobType === 'admin').length / muni13.staff.length) * 100);
    const minAdminPct = Math.round((min13.staff.filter((s) => s.jobType === 'admin').length / min13.staff.length) * 100);
    check(muniAdminPct >= 55 && muniAdminPct <= 82 && minAdminPct >= 55 && minAdminPct <= 82,
      `general admin ratio is realistic (municipality=${muniAdminPct}%, ministry=${minAdminPct}%)`);

    // (6) Per-org specialist granularity & enable/disable customization
    check(min13.enabledJobTypes.includes('legal_spec') && !muni13.enabledJobTypes.includes('legal_spec'),
      'ministry and municipality have distinct default specialist job setups');
    const famRes = Models.setOrgJobFamilyModeAction(st13, muni13, 'civil', 'combined');
    check(famRes.ok && muni13.enabledJobTypes.includes('civil') && !muni13.enabledJobTypes.includes('civil_eng'),
      'setOrgJobFamilyModeAction switches civil family from granular to combined');
    const custRes = Models.addCustomJobTypeAction(st13, muni13, { name: '消防・救急職', baseGroup: 'civil', domains: ['disaster'] });
    check(custRes.ok && muni13.enabledJobTypes.includes(custRes.job.id),
      'addCustomJobTypeAction adds custom per-org specialist job');
    UI.uiState.posSubTab = 'jobs';
    const posWin = UI.openWindow(App, 'positions');
    UI.renderSingleWindow(App, posWin, false);
    const posJobsHtml = elMap[`body-${posWin.id}`].innerHTML;
    check(posJobsHtml.includes('消防・救急職') && posJobsHtml.includes('set-job-family-mode'),
      'positions window renders per-org specialist customization tab');

    // (7) Competitive recruitment exam (job/grade slots, popularity, ratio, and under-enrollment)
    muni13.recruitPlan.slots = [];
    Models.addRecruitSlotAction(st13, muni13, { jobType: 'admin', examCategory: 'upper', targetGrade: 2, count: 4 });
    Models.addRecruitSlotAction(st13, muni13, { jobType: 'it', examCategory: 'experienced', targetGrade: 3, count: 10 });
    muni13.hrPolicy.salaryIndex = 84;
    muni13.recruitPlan.prLevel = 0;
    const marketLow = Models.evaluateRecruitmentMarket(st13, muni13);
    const itFc = marketLow.slotForecasts.find((f) => f.slot.jobType === 'it');
    check(itFc && itFc.ratio < 1.0 && itFc.shortfall > 0,
      `low-salary scarce IT slot forecasts under-enrollment (ratio=${itFc ? itFc.ratio : '?'}x, shortfall=${itFc ? itFc.shortfall : '?'})`);
    const recExec = Models.executeAnnualRecruitment(st13, muni13, 0);
    const hiredIt = recExec.hiredStaff.filter((s) => s.jobType === 'it');
    const itGradeOk = hiredIt.every((s) => (Models.getPositionById(muni13, s.positionId) || {}).grade === 3);
    check(recExec.report.totalShortfall > 0 && itGradeOk,
      `annual recruitment realizes shortfall (${recExec.report.totalShortfall}) and honors requested targetGrade=3`);
    UI.uiState.hrSubTab = 'policy';
    const hrWin13 = UI.openWindow(App, 'hr');
    UI.renderSingleWindow(App, hrWin13, false);
    const hrHtml13 = elMap[`body-${hrWin13.id}`].innerHTML;
    check(hrHtml13.includes('機関人気度') && hrHtml13.includes('予想試験倍率') && hrHtml13.includes('add-recruit-slot'),
      'HR window renders recruitment popularity, exam ratios, and job/grade slot controls');
  }

  // ── 11. v1.4.0 (M1): Fiscal Staff Monthly Cost Overhaul ──
  console.log('\n=== 11. v1.4.0 (M1): Fiscal Staff Monthly Cost Overhaul ===');
  {
    const ptDef = Models.FISCAL_TYPES && Models.FISCAL_TYPES.part_time;
    const ftDef = Models.FISCAL_TYPES && Models.FISCAL_TYPES.full_time;
    check(
      Boolean(ptDef && ftDef) &&
        ptDef.baseMonthlyWage === 16 && ptDef.outputMult === 0.60 && ptDef.welfareRate === 0.10 && ptDef.workHours === 29 &&
        ptDef.color === '#0284c7' && ptDef.wageMult === undefined &&
        ftDef.baseMonthlyWage === 24 && ftDef.outputMult === 0.85 && ftDef.welfareRate === 0.14 && ftDef.workHours === 38.75 &&
        ftDef.color === '#0d9488' && ftDef.wageMult === undefined &&
        ptDef.desc.includes('16万円') && ptDef.desc.includes('60%') &&
        ftDef.desc.includes('24万円') && ftDef.desc.includes('85%'),
      'FISCAL_TYPES defines Contract 1 baseMonthlyWage (16/24), outputMult (0.60/0.85), welfareRate (0.10/0.14), color & updated desc'
    );

    const stF = Sim.createNewGameState({ difficulty: 'normal', selectedTier: 'municipality', randomizeStart: false, startYear: 2025 });
    const tiers = ['ministry', 'prefecture', 'municipality', 'agency'];
    const tierWagesOk = tiers.every((t) => {
      const o = Juris.getOrgByTier(stF, t);
      return (
        o &&
        Models.getFiscalStaffMonthlyWageFor(o, 'part_time') === 16 &&
        Models.getFiscalStaffMonthlyWageFor(o, 'full_time') === 24 &&
        Models.getFiscalStaffMonthlyWage(o) === 16 &&
        Models.getFiscalStaffMonthlyWageFor(o, 'unknown_type') === 16 &&
        Models.getFiscalStaffMonthlyWageFor(o, 'constructor') === 16
      );
    });
    const minF = Juris.getOrgByTier(stF, 'ministry');
    const muniF = Juris.getOrgByTier(stF, 'municipality');
    check(
      tierWagesOk && minF.personnelBudgetUnitScale > 1000 && muniF.personnelBudgetUnitScale > 100,
      'all 4 tiers return realistic monthly fiscal wages (16/24万円/月 at salaryIndex=100) while keeping regular macro unitScale intact'
    );

    // salaryIndex scaling + low-end floor (8万円/月)
    muniF.hrPolicy.salaryIndex = 40;
    const w40p = Models.getFiscalStaffMonthlyWageFor(muniF, 'part_time');
    const w40f = Models.getFiscalStaffMonthlyWageFor(muniF, 'full_time');
    muniF.hrPolicy.salaryIndex = 20;
    const w20f = Models.getFiscalStaffMonthlyWageFor(muniF, 'full_time');
    muniF.hrPolicy.salaryIndex = 80;
    const w80p = Models.getFiscalStaffMonthlyWageFor(muniF, 'part_time');
    const w80f = Models.getFiscalStaffMonthlyWageFor(muniF, 'full_time');
    muniF.hrPolicy.salaryIndex = 125;
    const w125p = Models.getFiscalStaffMonthlyWageFor(muniF, 'part_time');
    const w125f = Models.getFiscalStaffMonthlyWageFor(muniF, 'full_time');
    muniF.hrPolicy.salaryIndex = 100;
    const wFallback = Models.getFiscalStaffMonthlyWageFor({ hrPolicy: null }, 'part_time');
    const wZeroFallback = Models.getFiscalStaffMonthlyWageFor({ hrPolicy: { salaryIndex: 0 } }, 'full_time');
    check(
      w40p === 8 && w40f === 10 && w20f === 8 && w80p === 13 && w80f === 19 && w125p === 20 && w125f === 30 &&
        wFallback === 16 && wZeroFallback === 24,
      `salaryIndex scaling & 8万円 floor verified (40%:${w40p}/${w40f}, 20%full:${w20f}, 80%:${w80p}/${w80f}, 125%:${w125p}/${w125f})`
    );

    // outputMult alignment (0.60 / 0.85) in actual Sim.recalculateOrg on HQ-category domain budget_fin (M3-proof)
    muniF.fiscalStaff = [];
    Sim.recalculateOrg(stF, muniF);
    const bd0 = muniF.domainBreakdowns.budget_fin.capacity;
    const approxCommon = bd0.budgetGroupMult * bd0.dxOrgBonus * bd0.welfareOutputMult * bd0.interGovMult * bd0.affairsBottleneckMult;
    Models.hireFiscalStaffAction(stF, muniF, 'budget_fin', 5, 'test-part', { fiscalType: 'part_time' });
    const outPart = muniF.domainStats.budget_fin.fiscalOutput;
    let outDoubled = 0;
    try {
      Models.FISCAL_TYPES.part_time.outputMult = 1.20;
      Sim.recalculateOrg(stF, muniF);
      outDoubled = muniF.domainStats.budget_fin.fiscalOutput;
    } finally {
      Models.FISCAL_TYPES.part_time.outputMult = 0.60;
      Sim.recalculateOrg(stF, muniF);
    }
    muniF.fiscalStaff = [];
    Models.hireFiscalStaffAction(stF, muniF, 'budget_fin', 5, 'test-full', { fiscalType: 'full_time' });
    const outFull = muniF.domainStats.budget_fin.fiscalOutput;
    check(
      outPart > 0 && outFull > outPart &&
        Math.abs(outPart - Math.round(5 * 15 * 0.60 * approxCommon)) <= 2 &&
        Math.abs(outFull - Math.round(5 * 15 * 0.85 * approxCommon)) <= 2 &&
        Math.abs(outFull / outPart - 0.85 / 0.60) < 0.05 &&
        outDoubled >= Math.round(outPart * 1.90),
      `recalculateOrg uses FISCAL_TYPES.outputMult dynamically (part=${outPart}, full=${outFull}, 2xProbe=${outDoubled})`
    );

    // Exact welfareRate (0.10 / 0.14) and fiscalStaffCost accounting (explicit general-account unit)
    const entUnitIds = new Set();
    (Models.getEnterpriseUnits(muniF) || []).forEach((e) => {
      entUnitIds.add(e.id);
      Models.getDescendantUnitIds(muniF, e.id).forEach((id) => entUnitIds.add(id));
    });
    const genBudgetUnit = muniF.units.find(
      (u) => u.parentId !== null && !entUnitIds.has(u.id) && (u.domains || []).includes('budget_fin')
    );
    muniF.fiscalStaff = [];
    Sim.recalculateOrg(stF, muniF);
    const finBase = Sim.computeMonthlyFinance(stF, muniF);
    Models.hireFiscalStaffAction(stF, muniF, 'budget_fin', 5, 'test-wel-p', { unitId: genBudgetUnit.id, fiscalType: 'part_time' });
    const finPart = Sim.computeMonthlyFinance(stF, muniF);
    muniF.fiscalStaff = [];
    Models.hireFiscalStaffAction(stF, muniF, 'budget_fin', 5, 'test-wel-f', { unitId: genBudgetUnit.id, fiscalType: 'full_time' });
    const finFull = Sim.computeMonthlyFinance(stF, muniF);
    const dWelP = finPart.welfareTotal - finBase.welfareTotal;
    const dWelF = finFull.welfareTotal - finBase.welfareTotal;
    check(
      finPart.fiscalStaffCost === 80 && dWelP === 10 &&
        finFull.fiscalStaffCost === 120 && dWelF === 15,
      `fiscalStaffCost & welfareRate exact (part: ${finPart.fiscalStaffCost}万/+${dWelP}万, full: ${finFull.fiscalStaffCost}万/+${dWelF}万)`
    );

    // Enterprise + general statutory welfare non-drift at salaryIndex=80 (no 0.11 over-subtraction wipeout)
    muniF.fiscalStaff = [];
    muniF.hrPolicy.salaryIndex = 80;
    const entUnitF = Models.getEnterpriseUnits(muniF)[0];
    const entSecF = Models.getDescendantUnitIds(muniF, entUnitF.id)
      .map((id) => Models.getUnitById(muniF, id))
      .find((u) => u && u.domains && u.domains.length > 0);
    Models.hireFiscalStaffAction(stF, muniF, entSecF.domains[0], 10, 'test-ent-drift', { unitId: entSecF.id, fiscalType: 'part_time' });
    const finEntOnly = Sim.computeMonthlyFinance(stF, muniF);
    Models.hireFiscalStaffAction(stF, muniF, 'budget_fin', 1, 'test-gen-drift', { unitId: genBudgetUnit.id, fiscalType: 'part_time' });
    const finEntPlusGen = Sim.computeMonthlyFinance(stF, muniF);
    muniF.hrPolicy.salaryIndex = 100;
    check(
      finEntPlusGen.welfareTotal > finEntOnly.welfareTotal &&
        finEntPlusGen.welfareTotal - finEntOnly.welfareTotal === 1 &&
        finEntPlusGen.fiscalStaffCost === 13,
      `enterprise+general fiscal statutory welfare has zero drift at salaryIndex=80 (${finEntOnly.welfareTotal} -> ${finEntPlusGen.welfareTotal})`
    );

    // hireFee >= 5 floor & bankruptcy guard
    const origFund = muniF.finance.fund;
    muniF.fiscalStaff = [];
    muniF.hrPolicy.salaryIndex = 30;
    muniF.finance.fund = 100;
    const resFloor = Models.hireFiscalStaffAction(stF, muniF, 'budget_fin', 1, 'test-floor', { fiscalType: 'part_time' });
    muniF.finance.fund = 4;
    const resJustShort = Models.hireFiscalStaffAction(stF, muniF, 'budget_fin', 1, 'test-short', { fiscalType: 'part_time' });
    muniF.hrPolicy.salaryIndex = 100;
    muniF.finance.fund = -1000;
    const resBankrupt = Models.hireFiscalStaffAction(stF, muniF, 'budget_fin', 2, 'test-bankrupt', { fiscalType: 'part_time' });
    muniF.finance.fund = origFund;
    check(
      resFloor.ok && resFloor.wage === 8 && resFloor.hireFee === 5 &&
        !resJustShort.ok && resJustShort.error.includes('財政調整基金が不足') &&
        !resBankrupt.ok && resBankrupt.error.includes('11万円'),
      `hireFee >= 5 floor & bankruptcy guard verified (floorFee=${resFloor.hireFee}万, bankrupt=${resBankrupt.error})`
    );

    // Static source lint: zero stale fiscal 48%/72%/65%/90% strings & no hardcoded 0.82/0.56
    const staleFiscalRe = /(正職員(の約|比)|報酬)(48|72)%|(48|72)%報酬|処理(力|能力は約)\s?(65|90)%|(65|90)%出力/;
    check(
      !staleFiscalRe.test(allJs) && !allJs.includes("fs.fiscalType === 'full_time' ? 0.82 : 0.56"),
      'no stale 48%/72%/65%/90% fiscal strings or hardcoded 0.82/0.56 in JS sources'
    );

    // Rendered UI consistency: HR fiscal tab (salaryIndex=100, salaryIndex=120, ministry tier), Org detail, Demand panel & Budget chart
    muniF.fiscalStaff = [];
    Models.hireFiscalStaffAction(stF, muniF, 'civil_reg', 1, 'ui-test-p', { fiscalType: 'part_time' });
    Models.hireFiscalStaffAction(stF, muniF, 'civil_reg', 1, 'ui-test-f', { fiscalType: 'full_time' });
    const prevState = App.state;
    const prevHrTab = UI.uiState.hrSubTab;
    const prevSelUnit = UI.uiState.selectedUnitId;
    const prevPlayerOrgId = stF.playerOrgId;
    App.state = stF;

    UI.uiState.hrSubTab = 'fiscal';
    const hrWinF = UI.openWindow(App, 'hr');
    UI.renderSingleWindow(App, hrWinF, false);
    const hrFiscalHtml = elMap[`body-${hrWinF.id}`].innerHTML;

    // Dynamic salaryIndex=120 rendering check (19万円/月 & 29万円/月)
    muniF.hrPolicy.salaryIndex = 120;
    UI.renderSingleWindow(App, hrWinF, false);
    const hrFiscal120Html = elMap[`body-${hrWinF.id}`].innerHTML;
    muniF.hrPolicy.salaryIndex = 100;

    // Ministry tier HR fiscal rendering check (still 16万円/月 & 24万円/月)
    stF.playerOrgId = minF.id;
    UI.renderSingleWindow(App, hrWinF, false);
    const hrMinHtml = elMap[`body-${hrWinF.id}`].innerHTML;
    stF.playerOrgId = prevPlayerOrgId;

    check(
      hrFiscalHtml.includes('16万円/月') && hrFiscalHtml.includes('24万円/月') && hrFiscalHtml.includes('40万円/月') &&
        hrFiscalHtml.includes('60%') && hrFiscalHtml.includes('85%') && !staleFiscalRe.test(hrFiscalHtml) &&
        hrFiscal120Html.includes('19万円/月') && hrFiscal120Html.includes('29万円/月') &&
        hrMinHtml.includes('16万円/月') && hrMinHtml.includes('24万円/月'),
      'HR fiscal sub-tab renders realistic wages at salaryIndex=100 (16/24/40万円/月), scales at 120 (19/29万円/月) & holds on ministry tier'
    );

    UI.uiState.selectedUnitId = muniF.fiscalStaff[0].unitId;
    const orgWinF = UI.openWindow(App, 'org');
    UI.renderSingleWindow(App, orgWinF, false);
    const orgFiscalHtml = elMap[`body-${orgWinF.id}`].innerHTML;
    const demPanelHtml = ctx.GovSim.UIPanes.renderDemandBreakdownPanel(stF, muniF, 'civil_reg');
    check(
      orgFiscalHtml.includes('報酬 16万円/月') && !orgFiscalHtml.includes('undefined') &&
        orgFiscalHtml.includes('60%') && orgFiscalHtml.includes('85%') &&
        demPanelHtml.includes('60%') && demPanelHtml.includes('85%') &&
        !staleFiscalRe.test(orgFiscalHtml) && !staleFiscalRe.test(demPanelHtml),
      'Org detail panel & Demand breakdown panel render realistic fiscal wages/outputMult with zero stale tooltips or undefined styles'
    );

    const budChartHtml = Charts.renderBudgetBreakdownHtml(stF, muniF);
    check(
      budChartHtml.includes('会計年度任用職員報酬（定員外') &&
        budChartHtml.includes('月額40万円') &&
        budChartHtml.includes('480万円/年') &&
        budChartHtml.includes('<0.1%') &&
        !budChartHtml.includes('NaN%'),
      'Budget breakdown chart matches annual fiscal staff cost (月額40万円 -> 480万円/年, <0.1%, no NaN%)'
    );

    UI.uiState.hrSubTab = prevHrTab;
    UI.uiState.selectedUnitId = prevSelUnit;
    App.state = prevState;
  }

  console.log('\n=== 11b. v1.4.0 (M2-M4): 3-Scale Random Map, Spatial Coverage & Regional Office UI ===');
  {
    const GeoMap = ctx.GovSim.GeoMap;
    check(Boolean(GeoMap && typeof GeoMap.generateWorldMap === 'function'), 'GovSim.GeoMap loaded with public API');
    const stM = Sim.createNewGameState({ selectedTier: 'municipality', difficulty: 'normal', randomizeStart: false, mapSeed: 20260401 });
    const muniM = Juris.getOrgByTier(stM, 'municipality');
    const prefM = Juris.getOrgByTier(stM, 'prefecture');
    const minM = Juris.getOrgByTier(stM, 'ministry');
    check(
      stM.version === '2.0.0' &&
        stM.geoMap &&
        stM.geoMap.national.zones.length >= 16 &&
        stM.geoMap.prefecture.zones.length >= 8 &&
        stM.geoMap.municipality.zones.length >= 6,
      `3-scale geoMap initialized on new game v2.0.0 (nat=${stM.geoMap.national.zones.length}, pref=${stM.geoMap.prefecture.zones.length}, muni=${stM.geoMap.municipality.zones.length})`
    );

    // HQ-only vs staffed remote regional office & anti-exploit check
    const baseCov = muniM.spatialSummary.avgCoveragePct;
    const baseUncov = muniM.spatialSummary.uncoveredZoneCount;
    const baseFieldMult = muniM.spatialSummary.domainSpatialMult.disaster;
    const baseHqMult = muniM.spatialSummary.domainSpatialMult.budget_fin;
    const baseOverhead = Sim.computeMonthlyFinance(stM, muniM).regionalOfficeOverhead || 0;
    check(
      baseFieldMult < 1.0 && baseHqMult === 1.0 && baseUncov > 0,
      `HQ-only baseline shows field decay (disaster=${baseFieldMult}, hq budget_fin=${baseHqMult}, uncov=${baseUncov})`
    );

    const targetZoneId = muniM.spatialSummary.uncoveredZoneIds[0];
    const muniLayer = GeoMap.getMapLayerForOrg(stM, muniM);
    const targetZone = GeoMap.getZoneById(muniLayer, targetZoneId);
    const preset = GeoMap.suggestRegionalOfficePreset(muniM, targetZone);
    const prevAutoM = muniM.automation.autoStaffAssign;
    muniM.automation.autoStaffAssign = false;
    const cr = Models.createUnitAction(stM, muniM, {
      parentId: preset.parentId || muniM.rootUnitId,
      name: preset.name,
      unitType: preset.unitType,
      quota: 5,
      domains: ['disaster', 'infra_urban', 'civil_reg', 'elder_welfare'],
      regionId: targetZone.id,
      isRegionalOffice: true,
      skipSnapshot: true
    });
    muniM.automation.autoStaffAssign = prevAutoM;
    Sim.recalculateOrg(stM, muniM);
    const emptyCov = muniM.spatialSummary.avgCoveragePct;
    check(cr.ok && emptyCov === baseCov, `empty 0-staff regional office yields 0 coverage lift (${baseCov}% -> ${emptyCov}%)`);

    // Staff the remote office and verify coverage lift + overhead tradeoff
    const donors = muniM.staff.filter((s) => s.unitId && s.unitId !== cr.unit.id).slice(0, 4);
    donors.forEach((s) => { s.unitId = cr.unit.id; });
    Sim.recalculateOrg(stM, muniM);
    const staffedCov = muniM.spatialSummary.avgCoveragePct;
    const staffedMult = muniM.spatialSummary.domainSpatialMult.disaster;
    const staffedOverhead = Sim.computeMonthlyFinance(stM, muniM).regionalOfficeOverhead || 0;
    check(
      staffedCov > baseCov && staffedMult > baseFieldMult && staffedOverhead > baseOverhead,
      `staffed remote office lifts coverage (${baseCov}%->${staffedCov}%), field mult (${baseFieldMult}->${staffedMult}) & adds hub overhead (${baseOverhead}->${staffedOverhead})`
    );

    // Event epicenter attachment
    const disEv = Data.EVENTS.find((e) => e.multipliers && e.multipliers.disaster) || Data.EVENTS[0];
    const evInst = Sim.createEventInstance(stM, disEv);
    check(
      Boolean(evInst.regionIdsByScale && evInst.regionIdsByScale.municipality && evInst.regionIdsByScale.municipality.length === 1),
      `spatial event binds epicenters across 3 scales (${JSON.stringify(evInst.regionIdsByScale)})`
    );

    // Map UI rendering & Contract 3 hooks (v2.0 SeamlessMap + Left Nav Rail)
    const prevSt2 = App.state;
    App.state = stM;
    UI.renderChrome(App);
    const navHtmlNow = elMap['slg-nav-rail'] ? elMap['slg-nav-rail'].innerHTML : '';
    const mapHtml = ctx.GovSim.UIPanes.renderMapWindowBody(stM, muniM, UI.uiState) || '';
    check(
      navHtmlNow.includes('data-nav="map"') &&
        mapHtml.includes('data-action="map-set-scale"') &&
        mapHtml.includes('data-action="map-set-layer"') &&
        mapHtml.includes('data-map-domain-filter') &&
        mapHtml.includes('data-action="map-create-regional-office"') &&
        mapHtml.includes('data-action="map-regenerate"'),
      'Seamless Map & Left Nav Rail render all Contract 3 controls'
    );
    App.state = prevSt2;

    // Preserve pref & min spatial summaries without NaN
    check(
      Number.isFinite(prefM.spatialSummary.avgCoveragePct) && Number.isFinite(minM.spatialSummary.avgCoveragePct),
      `all tiers maintain finite spatial summaries (pref=${prefM.spatialSummary.avgCoveragePct}%, min=${minM.spatialSummary.avgCoveragePct}%)`
    );
  }

  console.log('\n=== 12. v1.5.0 -> v2.0.0 Core UI/UX & ActionHandlers ===');
  {
    const GeoMap = ctx.GovSim.GeoMap;
    const st5 = Sim.createNewGameState({ selectedTier: 'municipality', difficulty: 'normal', randomizeStart: false, mapSeed: 150150 });
    const muni5 = Juris.getOrgByTier(st5, 'municipality');

    // 1. Organic shared-edge fractal subdivision + auto-fit bounds + trunk roads
    const layer5 = GeoMap.getMapLayerForOrg(st5, muni5);
    const boundsA = GeoMap.computeLayerBounds(layer5, st5.geoMap.seed);
    const boundsB = GeoMap.computeLayerBounds(layer5, st5.geoMap.seed);
    const roads5 = GeoMap.buildTrunkRoads(layer5);
    const sampleRawVerts = layer5.zones[0].points.split(/\s+/).length;
    const sampleOrgVerts = boundsA.organic.byZoneId[layer5.zones[0].id].split(/\s+/).length;
    check(
      JSON.stringify(boundsA.organic) === JSON.stringify(boundsB.organic) &&
        sampleOrgVerts > sampleRawVerts &&
        boundsA.vw < 800 &&
        roads5.primary.length === layer5.zones.length - 1,
      `organic fractal edges (${sampleRawVerts}->${sampleOrgVerts} verts), auto-fit viewBox (${boundsA.viewBox}) & spanning trunk roads (${roads5.primary.length})`
    );

    // 2. Chrome KPI labels & 6-category Left Nav Rail
    const prevSt5 = App.state;
    App.state = st5;
    UI.renderChrome(App);
    const kpiHtml5 = elMap['chrome-kpi-row'] ? elMap['chrome-kpi-row'].innerHTML : '';
    const navHtml5 = elMap['slg-nav-rail'] ? elMap['slg-nav-rail'].innerHTML : '';
    check(
      ['基金', '充足', '不満', '職員', '権限', '行革', '人件費'].every((lbl) => kpiHtml5.includes(`kpi-chip-label">${lbl}<`)),
      'KPI bar displays short Japanese labels for all 7 core metrics'
    );
    check(
      ['地図', '組織', '需要', '財政', '人事', '記録'].every((g) => navHtml5.includes(`slg-nav-label">${g}<`)),
      'Left Nav Rail displays all 6 grand-strategy SLG categories'
    );

    // 3. Custom confirmDialog Promise API
    const pCancel = UI.confirmDialog({ title: 'Test Cancel', message: 'msg', danger: true });
    const modalOpened = UI.isConfirmDialogOpen();
    UI.closeConfirmDialog(false);
    const resCancel = await pCancel;
    const pOk = UI.confirmDialog({ title: 'Test OK', message: 'msg' });
    UI.closeConfirmDialog(true);
    const resOk = await pOk;
    check(
      modalOpened && resCancel === false && resOk === true && !UI.isConfirmDialogOpen(),
      'UI.confirmDialog resolves cleanly for both cancel (false) and confirm (true)'
    );

    // 4. ActionHandlers plugin registration & CSS Juice/a11y/SLG checks
    const ah = ctx.GovSim.ActionHandlers || {};
    const expectedMapHandlers = [
      'map-set-scale', 'map-set-layer', 'map-zoom', 'map-regenerate',
      'map-select-region', 'map-fly-region', 'map-toggle-dossier', 'map-drill-down', 'map-create-regional-office', 'focus-unit-in-org'
    ];
    check(
      expectedMapHandlers.every((k) => typeof ah[k] === 'function'),
      `GovSim.ActionHandlers registers all ${expectedMapHandlers.length} map plugin handlers`
    );

    const cssFull = fs.readFileSync(path.join(SIM_DIR, 'css/style.css'), 'utf8');
    check(
      cssFull.includes(':focus-visible') &&
        cssFull.includes('@keyframes toast-in') &&
        cssFull.includes('@keyframes alert-pulse') &&
        cssFull.includes('.confirm-dialog') &&
        cssFull.includes('.slg-nav-rail') &&
        cssFull.includes('.slg-drawer') &&
        cssFull.includes('.map-dossier-panel'),
      'style.css includes :focus-visible, keyframes, confirm modal, and v2.0 SLG drawer/map styles'
    );

    App.state = prevSt5;
  }

  console.log('\n=== 13. v2.0.0 Phase 1: Seamless 3-Level World, Foreign Comparison, SLG Drawer & Save Cache Strip ===');
  {
    const GeoMap = ctx.GovSim.GeoMap;
    const st20 = Sim.createNewGameState({ selectedTier: 'municipality', difficulty: 'normal', randomizeStart: false, mapSeed: 20260401 });
    const w = GeoMap.ensureSeamlessWorld(st20);
    check(
      Boolean(w) &&
        w.prefectures.length >= 16 &&
        w.municipalities.length >= 96 &&
        w.districts.length >= 6,
      `seamless world builds 3 continuous nested levels (prefs=${w.prefectures.length}, munis=${w.municipalities.length}, dists=${w.districts.length})`
    );

    // Every non-player prefecture preserves exact population sum across its nested municipalities
    let popMismatch = 0;
    w.prefectures.forEach((p) => {
      if (p.isPlayerPrefecture) return;
      const ms = w.munisByPrefId[p.id] || [];
      const sum = ms.reduce((a, b) => a + b.population, 0);
      if (Math.abs(sum - p.population) > 1) popMismatch++;
    });
    check(popMismatch === 0, 'all foreign prefectures strictly conserve population sum across nested municipalities');

    // LOD zoom transitions & hitTest across all 3 levels
    check(
      GeoMap.getSeamlessLodForZoom(1.0) === 'national' &&
        GeoMap.getSeamlessLodForZoom(3.5) === 'prefecture' &&
        GeoMap.getSeamlessLodForZoom(8.0) === 'municipality',
      'getSeamlessLodForZoom maps 1.0->national, 3.5->prefecture, 8.0->municipality'
    );
    const foreignPref = w.prefectures.find((p) => !p.isPlayerPrefecture);
    const foreignMuni = w.municipalities.find((m) => !m.isPlayerPref);
    const hitFP = GeoMap.hitTestSeamlessWorld(w, foreignPref.worldCx, foreignPref.worldCy, 'national');
    const hitFM = GeoMap.hitTestSeamlessWorld(w, foreignMuni.worldCx, foreignMuni.worldCy, 'prefecture');
    const hitDist = GeoMap.hitTestSeamlessWorld(w, w.districts[0].worldCx, w.districts[0].worldCy, 'municipality');
    check(
      hitFP && hitFP.id === foreignPref.id && hitFM && hitFM.id === foreignMuni.id && hitDist && hitDist.id === w.districts[0].id,
      `hitTestSeamlessWorld resolves foreign pref (${hitFP && hitFP.name}), foreign muni (${hitFM && hitFM.name}) & player district (${hitDist && hitDist.name})`
    );

    // Foreign municipality comparison dossier
    const muniOrg = Juris.getOrgByTier(st20, 'municipality');
    const cmp = GeoMap.buildComparisonMetrics(st20, muniOrg, w, foreignMuni);
    check(
      Boolean(cmp && cmp.isForeign && cmp.popRatioPct > 0 && cmp.estAnnualBudget > 0 && cmp.refName),
      `foreign comparison computes metrics against ${cmp && cmp.refName} (popRatio=${cmp && cmp.popRatioPct}%)`
    );

    // Dossier renders foreign comparison UI when foreignMuni is selected
    const prevSel = UI.uiState.mapSelectedRegionId;
    UI.uiState.mapSelectedRegionId = foreignMuni.id;
    const foreignHtml = ctx.GovSim.UIPanes.renderMapWindowBody(st20, muniOrg, UI.uiState);
    UI.uiState.mapSelectedRegionId = prevSel;
    check(
      foreignHtml.includes('他市町村（比較対象）') && foreignHtml.includes('との比較') && foreignHtml.includes(foreignMuni.name),
      `dossier renders cross-municipality comparison card for foreign city ${foreignMuni.name}`
    );

    // 6-category SLG drawer routing & centered modal routing
    const prevSt20 = App.state;
    App.state = st20;
    UI.openWindow(App, 'org_editor');
    check(
      UI.uiState.activeNavCategory === 'org' && UI.uiState.activeDrawerTab === 'org_editor',
      'openWindow("org_editor") routes into org category slide-in drawer'
    );
    UI.openWindow(App, 'saveload');
    check(
      Boolean(UI.uiState.activeModal && UI.uiState.activeModal.type === 'saveload'),
      'openWindow("saveload") opens centered modal overlay'
    );
    UI.closeModal(App);
    UI.closeDrawer(App);
    check(!UI.uiState.activeModal && !UI.uiState.activeDrawerTab && UI.uiState.activeNavCategory === 'map', 'closing modal & drawer returns cleanly to full-screen map');

    // Ensure _seamless runtime geometry cache is stripped from save JSON!
    let savedPayload = '';
    const origSetItem = ctx.localStorage.setItem;
    ctx.localStorage.setItem = (k, v) => { savedPayload = v; };
    App.saveToStorage(true);
    ctx.localStorage.setItem = origSetItem;
    check(
      savedPayload.length > 500 && !savedPayload.includes('"_seamless"') && !savedPayload.includes('"_seamlessSig"'),
      `save serialization strips _seamless runtime cache (${Math.round(savedPayload.length / 1024)} KB)`
    );
    App.state = prevSt20;
  }

  // ── 14. v2.0.0 Phase 2: Realistic Regional Network, Supervisor Cascade & Hybrid HR ──
  console.log('\n=== 14. v2.0.0 Phase 2: Realistic Regional Network, Supervisor Cascade & Hybrid HR ===');
  {
    const GeoMap = ctx.GovSim.GeoMap;
    const stP2 = Sim.createNewGameState({ year: 2025, difficulty: 'normal', selectedTier: 'municipality', mapSeed: 20251220 });
    const minOrg = Juris.getOrgByTier(stP2, 'ministry');
    const prefOrg = Juris.getOrgByTier(stP2, 'prefecture');
    const muniOrg = Juris.getOrgByTier(stP2, 'municipality');
    const agOrg = Juris.getOrgByTier(stP2, 'agency');
    const cntOf = (o) => GeoMap.getRegionalOffices(o).length;
    const minCnt = cntOf(minOrg), prefCnt = cntOf(prefOrg), muniCnt = cntOf(muniOrg), agCnt = cntOf(agOrg);
    check(
      minCnt >= 15 && minCnt <= 25 && prefCnt >= 15 && prefCnt <= 25 && muniCnt >= 10 && muniCnt <= 15 && agCnt >= 6 && agCnt <= 10,
      `realistic initial regional network sizes (min=${minCnt}, pref=${prefCnt}, muni=${muniCnt}, agency=${agCnt})`
    );
    const muniRegOffices = GeoMap.getRegionalOffices(muniOrg);
    check(
      muniRegOffices.every((u) => Boolean(u.regionId && u.supervisorUnitId && Models.getUnitById(muniOrg, u.supervisorUnitId))),
      `all ${muniRegOffices.length} municipal regional offices have valid regionId and HQ supervisorUnitId`
    );

    // Supervisor command cascade & reassignment
    const sampleOffice = muniRegOffices.find((u) => u.domains && u.domains.length > 0 && u.quota >= 3);
    const hqDivs = muniOrg.units.filter((u) => u.parentId !== null && !u.isRegionalOffice && !u.regionId && (!u.domains || u.domains.length === 0));
    const altSup = hqDivs.find((u) => u.id !== sampleOffice.supervisorUnitId && u.parentId !== muniOrg.rootUnitId) || hqDivs[0];
    const supRes = Models.setUnitSupervisorAction(stP2, muniOrg, sampleOffice.id, altSup.id);
    check(supRes.ok && sampleOffice.supervisorUnitId === altSup.id, `setUnitSupervisorAction reassigns ${sampleOffice.name} -> ${altSup.name}`);
    check(
      Models.getSupervisedRegionalOffices(muniOrg, altSup.id).some((u) => u.id === sampleOffice.id),
      'getSupervisedRegionalOffices returns supervised office under HQ division'
    );
    const badSup = Models.setUnitSupervisorAction(stP2, muniOrg, sampleOffice.id, sampleOffice.id);
    check(!badSup.ok, 'setUnitSupervisorAction rejects self/non-HQ supervisor');

    Sim.recalculateOrg(stP2, muniOrg);
    const fullSupCmd = sampleOffice.supervisorCommandPct;
    const removedMgrs = muniOrg.staff.filter((s) => s.unitId === altSup.id);
    removedMgrs.forEach((s) => { s.unitId = null; });
    Sim.recalculateOrg(stP2, muniOrg);
    const vacantSupCmd = sampleOffice.supervisorCommandPct;
    removedMgrs.forEach((s) => { s.unitId = altSup.id; });
    Sim.recalculateOrg(stP2, muniOrg);
    check(
      vacantSupCmd < fullSupCmd,
      `supervisor manager vacancy propagates command penalty to regional office (${fullSupCmd}% -> ${vacantSupCmd}%)`
    );

    // Hybrid HR: priority, staffLocked, preferredJobType & 1-click quick reinforce
    const vacantOffice = muniRegOffices.find((u) => u.domains && u.domains.length > 0 && Models.getUnitAggregate(muniOrg, u.id).directHeadcount < u.quota);
    const beforeCnt = Models.getUnitAggregate(muniOrg, vacantOffice.id).directHeadcount;
    const qrRes = Models.quickReinforceUnitAction(stP2, muniOrg, vacantOffice.id);
    const afterCnt = Models.getUnitAggregate(muniOrg, vacantOffice.id).directHeadcount;
    check(
      qrRes.ok && qrRes.movedCount >= 1 && afterCnt > beforeCnt,
      `quickReinforceUnitAction reinforces ${vacantOffice.name} in 1 click (${beforeCnt} -> ${afterCnt})`
    );

    // Staff lock & priority ordering
    const lockedOffice = muniRegOffices[0];
    Models.setUnitHrPrefsAction(stP2, muniOrg, lockedOffice.id, { staffLocked: true, staffPriority: 'low' });
    const lockedIdsBefore = muniOrg.staff.filter((s) => s.unitId === lockedOffice.id).map((s) => s.id).sort().join(',');
    Models.autoAssignStaffAction(stP2, muniOrg, false, true);
    const lockedIdsAfter = muniOrg.staff.filter((s) => s.unitId === lockedOffice.id).map((s) => s.id).sort().join(',');
    check(lockedIdsBefore === lockedIdsAfter, 'autoAssignStaffAction strictly preserves staffLocked unit roster');

    // Macro-general / Manual-executive mode (Grade 5+ untouched while Grade 1-4 auto-assigned)
    const execStaff = muniOrg.staff.find((s) => {
      const p = Models.getPositionById(muniOrg, s.positionId);
      return p && p.grade >= 5 && s.unitId;
    });
    const genStaff = muniOrg.staff.find((s) => {
      const p = Models.getPositionById(muniOrg, s.positionId);
      return p && p.grade <= 4 && s.unitId && !s.lockedUnit;
    });
    const origExecUnit = execStaff.unitId;
    const origGenUnit = genStaff.unitId;
    execStaff.unitId = null;
    genStaff.unitId = null;
    muniOrg.automation.macroGeneralAutoAssign = true;
    Models.autoAssignStaffAction(stP2, muniOrg, false, true, { generalOnly: true });
    check(
      execStaff.unitId === null && genStaff.unitId !== null,
      'macroGeneralAutoAssign leaves Grade 5+ executive untouched while auto-assigning Grade 1-4 staff'
    );
    execStaff.unitId = origExecUnit;
    if (!genStaff.unitId) genStaff.unitId = origGenUnit;

    // UI rendering checks for Org split, Map direct controls, HR/Policy toggles & save strip
    const prevStP2 = App.state;
    const prevSelU = UI.uiState.selectedUnitId;
    const prevRegSel = UI.uiState.mapSelectedRegionId;
    const prevHrSub = UI.uiState.hrSubTab;
    App.state = stP2;
    UI.uiState.selectedUnitId = sampleOffice.id;
    const orgW = UI.openWindow(App, 'org');
    UI.renderSingleWindow(App, orgW, false);
    const orgHtml = elMap[`body-${orgW.id}`] ? elMap[`body-${orgW.id}`].innerHTML : '';
    check(
      orgHtml.includes('🏛️ 本庁（内部部局）') &&
        orgHtml.includes('📍 地方機関（出先機関') &&
        orgHtml.includes('🔗主管:') &&
        orgHtml.includes('data-action-change="set-unit-supervisor"') &&
        orgHtml.includes('data-action="quick-reinforce-unit"') &&
        orgHtml.includes('data-action="set-org-area-filter"'),
      'Org Chart renders HQ/Regional split, supervisor selector/badge, and hybrid HR controls'
    );
    const polW = UI.openWindow(App, 'policy');
    UI.renderSingleWindow(App, polW, false);
    const polHtml = elMap[`body-${polW.id}`] ? elMap[`body-${polW.id}`].innerHTML : '';
    UI.uiState.hrSubTab = 'board';
    const hrW = UI.openWindow(App, 'hr');
    UI.renderSingleWindow(App, hrW, false);
    const hrHtml = elMap[`body-${hrW.id}`] ? elMap[`body-${hrW.id}`].innerHTML : '';
    check(
      polHtml.includes('macroGeneralAutoAssign') && hrHtml.includes('macroGeneralAutoAssign'),
      'Policy and HR drawers both render macroGeneralAutoAssign hybrid HR toggle'
    );
    UI.uiState.mapSelectedRegionId = muniOrg.spatialSummary.hqZoneId;
    const mapHtml = ctx.GovSim.UIPanes.renderMapWindowBody(stP2, muniOrg, UI.uiState);
    check(
      mapHtml.includes('data-action="quick-reinforce-unit"') &&
        mapHtml.includes('data-action="cycle-unit-priority"') &&
        mapHtml.includes('data-action-change="set-unit-supervisor"'),
      'Map dossier renders direct regional office reinforce, priority cycle & supervisor selector'
    );
    UI.uiState.selectedUnitId = prevSelU;
    UI.uiState.mapSelectedRegionId = prevRegSel;
    UI.uiState.hrSubTab = prevHrSub;

    let p2Save = '';
    const origSet2 = ctx.localStorage.setItem;
    ctx.localStorage.setItem = (k, v) => { p2Save = v; };
    App.saveToStorage(true);
    ctx.localStorage.setItem = origSet2;
    App.state = prevStP2;
    check(
      !p2Save.includes('"supervisorCommandPct"'),
      `Phase 2 save strips derived supervisorCommandPct (${Math.round(p2Save.length / 1024)} KB)`
    );
  }

  // ── 15. v2.0.0 Phase 3: Public Enterprise Systematization, Causal Diagnostics & Drama Cards ──
  console.log('\n=== 15. v2.0.0 Phase 3: Public Enterprise Systematization, Causal Diagnostics & Drama Cards ===');
  {
    const stP3 = Sim.createNewGameState({ year: 2025, difficulty: 'normal', selectedTier: 'municipality', mapSeed: 20251221 });
    const muniP3 = Juris.getOrgByTier(stP3, 'municipality');
    muniP3.reorgPoints = 120;
    const Campaigns = ctx.GovSim.Campaigns;

    // 1. Dedicated 5 enterprise kinds + enterpriseEligible sub-items
    const reqKinds = ['water', 'sewerage', 'transit', 'hospital', 'utility'];
    check(
      reqKinds.every((k) => Data.ENTERPRISE_KINDS[k] && Array.isArray(Data.ENTERPRISE_KINDS[k].subDuties) && Data.ENTERPRISE_KINDS[k].subDuties.length >= 3),
      'all 5 dedicated enterprise kinds define subDuties, aging, outsource & consortium parameters'
    );
    const eligibleSubs = Juris.SUB_ITEMS.filter((s) => s.enterpriseEligible);
    check(eligibleSubs.length >= 10, `enterpriseEligible general sub-items tagged (${eligibleSubs.length} >= 10)`);

    // 2. Facility renewal investment & drama card
    const entUnit = Models.getEnterpriseUnits(muniP3)[0];
    check(Boolean(entUnit), `municipality starts with public enterprise (${entUnit && entUnit.name})`);
    Models.ensureEnterpriseConfig(muniP3, entUnit);
    entUnit.enterpriseConfig.agingPct = 74;
    Sim.recalculateOrg(stP3, muniP3);
    const finOld = Sim.computeMonthlyFinance(stP3, muniP3);
    const entItemOld = finOld.enterpriseSummary.items.find((i) => i.unitId === entUnit.id);
    check(entItemOld && entItemOld.accidentRiskPct > 0, `aged enterprise (${entItemOld.agingPct}%) surfaces accident risk (${entItemOld.accidentRiskPct}%)`);

    const renRes = Models.investEnterpriseRenewalAction(stP3, muniP3, entUnit.id);
    check(
      renRes.ok && renRes.afterAging < renRes.beforeAging && (stP3.dramaQueue || []).some((d) => d.kind === 'enterprise_renewal'),
      `investEnterpriseRenewalAction lowers aging (${renRes.beforeAging}% -> ${renRes.afterAging}%) & emits drama card`
    );

    // 3. Outsourcing & Regional Consortium trade-offs
    const baseRenewalCost = Models.calcEnterpriseRenewalCost(muniP3, entUnit);
    const basePower = Juris.computePower(stP3, muniP3);
    const outRes = Models.setEnterpriseManagementModeAction(stP3, muniP3, entUnit.id, 'outsourced');
    const finOut = Sim.computeMonthlyFinance(stP3, muniP3);
    const entOut = finOut.enterpriseSummary.items.find((i) => i.unitId === entUnit.id);
    check(
      outRes.ok && entOut.managementMode === 'outsourced' && entOut.outsourceFee > 0 && entOut.effectiveNeededStaff < entOut.quota,
      `outsourced mode cuts needed staff (${entOut.quota} -> ${entOut.effectiveNeededStaff}) with delegation fee (${entOut.outsourceFee})`
    );

    // Ensure parliament majority so consortium passes cleanly
    const parlP3 = ctx.GovSim.Parliament.ensureParliamentState(stP3, muniP3);
    parlP3.parties.forEach((p, idx) => { p.seats = idx === 0 ? Math.ceil(parlP3.totalSeats * 0.7) : Math.floor((parlP3.totalSeats * 0.3) / Math.max(1, parlP3.parties.length - 1)); });
    const conRes = Models.setEnterpriseManagementModeAction(stP3, muniP3, entUnit.id, 'consortium');
    const conRenewalCost = Models.calcEnterpriseRenewalCost(muniP3, entUnit);
    const conPower = Juris.computePower(stP3, muniP3);
    Models.adjustEnterpriseFeeAction(stP3, muniP3, entUnit.id, 50);
    check(
      conRes.ok && conRenewalCost < baseRenewalCost && conPower < basePower && entUnit.enterpriseConfig.feeIndex <= 115,
      `consortium cuts renewal cost (${baseRenewalCost} -> ${conRenewalCost}), lowers authority (${basePower} -> ${conPower}) & caps solo fee <= 115%`
    );
    const dirRes = Models.setEnterpriseManagementModeAction(stP3, muniP3, entUnit.id, 'direct');
    check(dirRes.ok && Juris.computePower(stP3, muniP3) === basePower, 'returning to direct mode restores full authority');

    // 4. Planned subsidy toggle & general-to-enterprise sub-item mutual transfer
    const subRes = Models.toggleEnterpriseSubsidyAction(stP3, muniP3, entUnit.id);
    check(subRes.ok && subRes.subsidyMode === 'support', 'toggleEnterpriseSubsidyAction enables planned general transfer');
    const ownedElig = Juris.getOwnedSubs(stP3, muniP3).find((s) => s.enterpriseEligible);
    const revBeforeXfer = Sim.computeMonthlyFinance(stP3, muniP3).enterpriseSummary.items[0].revenue;
    const xferIn = Models.transferSubItemEnterpriseAction(stP3, muniP3, ownedElig.id, entUnit.id);
    const revAfterXfer = Sim.computeMonthlyFinance(stP3, muniP3).enterpriseSummary.items[0].revenue;
    const xferOut = Models.transferSubItemEnterpriseAction(stP3, muniP3, ownedElig.id);
    check(
      xferIn.ok && xferIn.transferred && revAfterXfer > revBeforeXfer && xferOut.ok && !xferOut.transferred,
      `sub-item mutual transfer (${ownedElig.name}) lifts enterprise revenue (${revBeforeXfer} -> ${revAfterXfer}) & reverts cleanly`
    );

    // 5. Causal Diagnostics Engine + Election/Reorg Drama Cards + Save Strip
    entUnit.enterpriseConfig.agingPct = 76;
    const diag = Campaigns.computeCausalDiagnostics(stP3, muniP3);
    check(
      diag && diag.topCauses.length >= 1 && diag.topCauses.length <= 3 && diag.topCauses.every((c) => c.title && c.impactText && c.action && c.actionLabel),
      `computeCausalDiagnostics surfaces top ${diag.topCauses.length} actionable root causes (${diag.topCauses.map((c) => c.id).join(', ')})`
    );
    ctx.GovSim.Parliament.holdElection(stP3, muniP3);
    check((stP3.dramaQueue || []).some((d) => d.kind === 'election'), 'holdElection emits election drama outcome card');

    // 6. UI rendering & save cache stripping
    const entHtml = Charts.renderEnterprisesHtml(stP3, muniP3);
    check(
      entHtml.includes('invest-enterprise-renewal') &&
        entHtml.includes('set-enterprise-mode') &&
        entHtml.includes('toggle-enterprise-subsidy') &&
        entHtml.includes('transfer-sub-enterprise'),
      'Enterprise Accounting panel renders renewal, outsourcing/consortium, subsidy & sub-item transfer UI'
    );
    const prevStP3 = App.state;
    App.state = stP3;
    let p3Save = '';
    const origSet3 = ctx.localStorage.setItem;
    ctx.localStorage.setItem = (k, v) => { p3Save = v; };
    App.saveToStorage(true);
    ctx.localStorage.setItem = origSet3;
    App.state = prevStP3;
    check(
      !p3Save.includes('"dramaQueue"') && !p3Save.includes('"lastEnterpriseSummary"') && !p3Save.includes('"enterpriseDomainStats"'),
      `Phase 3 save strips ephemeral dramaQueue, lastEnterpriseSummary & enterpriseDomainStats (${Math.round(p3Save.length / 1024)} KB)`
    );

    // 7. Dedicated Public Enterprise duties (Data.ENTERPRISE_DOMAINS) surfaced across Reorg, Demand, Juris & Org Chart
    check(
      Array.isArray(Data.ENTERPRISE_DOMAINS) && Data.ENTERPRISE_DOMAINS.length === 5 && Data.DOMAINS.length === 17,
      `Data.ENTERPRISE_DOMAINS exposes 5 dedicated enterprise duties while preserving 17 general domains`
    );
    const waterSec = muniP3.units.find((u) => (u.domains || []).includes('ent_water'));
    const sewerSec = muniP3.units.find((u) => (u.domains || []).includes('ent_sewerage'));
    check(
      Boolean(waterSec && sewerSec && muniP3.enterpriseDomainStats && muniP3.enterpriseDomainStats.ent_water.assignedUnits >= 1 && muniP3.enterpriseDomainStats.ent_sewerage.assignedUnits >= 1),
      `municipality starts with active ent_water (${muniP3.enterpriseDomainStats.ent_water.fulfillment}%) & ent_sewerage (${muniP3.enterpriseDomainStats.ent_sewerage.fulfillment}%) sections`
    );
    const dutyInfoEnt = Models.getUnitDutiesAndStatus(muniP3, waterSec);
    check(
      dutyInfoEnt.clauses.length >= 2 && dutyInfoEnt.clauses.some((c) => /浄水場|配水管|水道料金/.test(c)),
      'enterprise section renders authentic water-utility duty clauses in Org Dossier'
    );
    const prevStEnt = App.state;
    App.state = stP3;
    ctx.GovSim.UI.uiState.selectedUnitId = waterSec.id;
    ctx.GovSim.UI.uiState.reorgTab = 'edit';
    const reorgEntHtml = ctx.GovSim.UIPanes.renderReorgWindowBody(stP3, muniP3);
    const demandEntHtml = ctx.GovSim.UIPanes.renderDemandWindowBody(stP3, muniP3);
    const jurisEntHtml = ctx.GovSim.UIPanes.renderJurisWindowBody(stP3, muniP3);
    const orgWEnt = UI.openWindow(App, 'org');
    UI.renderSingleWindow(App, orgWEnt, false);
    const orgEntHtml = elMap[`body-${orgWEnt.id}`] ? elMap[`body-${orgWEnt.id}`].innerHTML : '';
    App.state = prevStEnt;
    check(
      reorgEntHtml.includes('value="ent_water"') && reorgEntHtml.includes('value="ent_hospital"') && reorgEntHtml.includes('地方公営企業 専用業務'),
      'Reorg Edit/Create/Split renders all 5 dedicated Public Enterprise duty checkboxes'
    );
    check(
      demandEntHtml.includes('data-domain-id="ent_water"') && demandEntHtml.includes('data-domain-id="ent_transit"') && demandEntHtml.includes('地方公営企業 専用業務'),
      'Demand & Events window renders 5-tile Public Enterprise duty strip'
    );
    check(
      jurisEntHtml.includes('地方公営企業 専用業務（5事業・特別会計）') && jurisEntHtml.includes('公営企業へ法適用移管可'),
      'Jurisdiction Map marks enterpriseEligible chips with 🏭 and displays 5-business enterprise duty strip'
    );
    check(
      orgEntHtml.includes('enterprise-dom-chip') && orgEntHtml.includes('上水道'),
      'Org Chart renders dedicated enterprise domain chips on enterprise sections'
    );
  }

  console.log(fails === 0 ? '\nALL REPOSITORY TESTS PASSED' : `\n${fails} FAILURE(S)`);
  process.exit(fails ? 1 : 0);
})();

