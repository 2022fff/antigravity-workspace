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

  console.log(fails === 0 ? '\nALL REPOSITORY TESTS PASSED' : `\n${fails} FAILURE(S)`);
  process.exit(fails ? 1 : 0);
})();
