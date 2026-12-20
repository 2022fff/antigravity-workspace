'use strict';

const {
  STORAGE_KEY,
  FIELD_DOMAINS,
  HQ_DOMAINS,
  assert,
  assertEqual,
  assertRange,
  assertFinite,
  assertNoNaN,
  loadAppInVm,
  createSuite,
  advanceDays,
  advanceToDate,
  pickRemoteZone
} = require('./helpers');

function buildTier2Suite() {
  const suite = createSuite(2);

  /* =========================================================
     Area A: Fiscal Staff Boundaries & Negative Cases
     ========================================================= */

  suite.test('T2-F1', 'Extreme salaryIndex bounds, 8万円/月 floor, fallback on 0/NaN/undefined & floor welfare >= 1', async () => {
    const env = await loadAppInVm();
    try {
      const { Models, Sim, Juris } = env.GovSim;
      const st = Sim.createNewGameState({ selectedTier: 'municipality', difficulty: 'normal', randomizeStart: false });
      const org = Juris.getOrgByTier(st, 'municipality');

      // Low / negative bounds hit floor 8万円/月
      for (const idx of [-50, 20, 40]) {
        org.hrPolicy.salaryIndex = idx;
        assertEqual(Models.getFiscalStaffMonthlyWageFor(org, 'part_time'), 8, `part_time floor at salaryIndex=${idx}`);
        if (idx <= 20) {
          assertEqual(Models.getFiscalStaffMonthlyWageFor(org, 'full_time'), 8, `full_time floor at salaryIndex=${idx}`);
        } else {
          assert(Models.getFiscalStaffMonthlyWageFor(org, 'full_time') >= 8, `full_time >= 8 at salaryIndex=${idx}`);
        }
      }

      // 50 => 8 and 12
      org.hrPolicy.salaryIndex = 50;
      assertEqual(Models.getFiscalStaffMonthlyWageFor(org, 'part_time'), 8, 'part_time at salaryIndex=50');
      assertEqual(Models.getFiscalStaffMonthlyWageFor(org, 'full_time'), 12, 'full_time at salaryIndex=50');

      // 200 => 32 and 48
      org.hrPolicy.salaryIndex = 200;
      assertEqual(Models.getFiscalStaffMonthlyWageFor(org, 'part_time'), 32, 'part_time at salaryIndex=200');
      assertEqual(Models.getFiscalStaffMonthlyWageFor(org, 'full_time'), 48, 'full_time at salaryIndex=200');

      // Falsy / NaN / undefined fallback to 100
      for (const badIdx of [0, NaN, undefined]) {
        org.hrPolicy.salaryIndex = badIdx;
        const p = Models.getFiscalStaffMonthlyWageFor(org, 'part_time');
        const f = Models.getFiscalStaffMonthlyWageFor(org, 'full_time');
        assertFinite(p, `part_time wage finite for salaryIndex=${badIdx}`);
        assertFinite(f, `full_time wage finite for salaryIndex=${badIdx}`);
        assertEqual(p, 16, `part_time fallback to 16 for salaryIndex=${badIdx}`);
        assertEqual(f, 24, `full_time fallback to 24 for salaryIndex=${badIdx}`);
      }

      // Statutory welfare > 0 even at floor wage = 8
      org.hrPolicy.salaryIndex = 20;
      org.fiscalStaff = [];
      Sim.recalculateOrg(st, org);
      const fin0 = Sim.computeMonthlyFinance(st, org);
      const res = Models.hireFiscalStaffAction(st, org, 'civil_reg', 1, 'Floor welfare test', { fiscalType: 'part_time' });
      assert(res && res.ok, 'Hiring at floor wage must succeed');
      assertEqual(res.wage, 8, 'Wage at floor must be 8');
      const fin1 = Sim.computeMonthlyFinance(st, org);
      assert(fin1.welfareTotal > fin0.welfareTotal,
        `Statutory welfare must rise even at floor 8万円/月 (${fin0.welfareTotal} -> ${fin1.welfareTotal})`);
    } finally {
      env.destroy();
    }
  });

  suite.test('T2-F2', 'Bankruptcy / insufficient fund rejects hiring & blocks runAutoFiscalStaff', async () => {
    const env = await loadAppInVm();
    try {
      const { Models, Sim, Juris } = env.GovSim;
      const st = Sim.createNewGameState({ selectedTier: 'municipality', difficulty: 'normal', randomizeStart: false });
      const org = Juris.getOrgByTier(st, 'municipality');
      org.fiscalStaff = [];

      // Fund = 4 (below minimum hireFee = 5)
      org.finance.fund = 4;
      const rLow = Models.hireFiscalStaffAction(st, org, 'civil_reg', 1, 'Low fund', { fiscalType: 'part_time' });
      assert(rLow && rLow.ok === false, 'Hiring with fund=4 (< min hireFee 5) must fail');
      assertEqual(org.fiscalStaff.length, 0, 'fiscalStaff must remain empty after rejected hire');

      // Deep negative fund
      org.finance.fund = -50000;
      const rNeg = Models.hireFiscalStaffAction(st, org, 'civil_reg', 1, 'Negative fund', { fiscalType: 'full_time' });
      assert(rNeg && rNeg.ok === false, 'Hiring with negative fund must fail');
      assertEqual(org.fiscalStaff.length, 0, 'fiscalStaff must remain empty on negative fund');

      // Auto-hire must hire 0 when fund < 0
      org.automation = org.automation || {};
      org.automation.autoFiscalHire = true;
      org.automation.autoFiscalTriggerPct = 200; // would trigger if solvent
      const autoRes = Models.runAutoFiscalStaff(st, org, true);
      assertEqual(autoRes.hired, 0, 'runAutoFiscalStaff must hire 0 when fund < 0');
    } finally {
      env.destroy();
    }
  });

  suite.test('T2-F3', 'Headcount cap saturation & count clamping [1, 20]', async () => {
    const env = await loadAppInVm();
    try {
      const { Models, Sim, Juris } = env.GovSim;
      const st = Sim.createNewGameState({ selectedTier: 'municipality', difficulty: 'normal', randomizeStart: false });
      const org = Juris.getOrgByTier(st, 'municipality');
      org.fiscalStaff = [];
      org.finance.fund = 5000000;

      const cap = Models.getFiscalStaffCap(org);
      assert(cap >= 18, `Cap must be >= 18, got ${cap}`);

      // Large count clamped to <= 20
      const rBig = Models.hireFiscalStaffAction(st, org, 'civil_reg', 999, 'Clamp high', { fiscalType: 'part_time' });
      assert(rBig && rBig.ok, 'Hire with count=999 should clamp and succeed');
      assert(rBig.count <= 20 && rBig.count >= 1, `count=999 must clamp to [1, 20], got ${rBig.count}`);

      // Negative / NaN count clamped to >= 1
      const rNeg = Models.hireFiscalStaffAction(st, org, 'civil_reg', -5, 'Clamp neg', { fiscalType: 'part_time' });
      assert(rNeg && rNeg.ok && rNeg.count === 1, `count=-5 must clamp to 1, got ${rNeg && rNeg.count}`);

      const rStr = Models.hireFiscalStaffAction(st, org, 'civil_reg', 'abc', 'Clamp NaN', { fiscalType: 'part_time' });
      assert(rStr && rStr.ok && rStr.count === 1, `count="abc" must clamp to 1, got ${rStr && rStr.count}`);

      // Saturate cap
      let guard = 0;
      while (org.fiscalStaff.length < cap && guard++ < 50) {
        const res = Models.hireFiscalStaffAction(st, org, 'civil_reg', 20, 'Fill cap', { fiscalType: 'part_time' });
        if (!res.ok) break;
      }
      assertEqual(org.fiscalStaff.length, cap, 'Should reach exact fiscalStaff cap');

      const rOver = Models.hireFiscalStaffAction(st, org, 'civil_reg', 1, 'Over cap', { fiscalType: 'part_time' });
      assert(rOver && rOver.ok === false, 'Hiring beyond fiscalStaff cap must return ok=false');
      assertEqual(org.fiscalStaff.length, cap, 'fiscalStaff length must stay at cap');
    } finally {
      env.destroy();
    }
  });

  suite.test('T2-F4', 'Invalid fiscalType, invalid unitId, and releasing from empty/bad IDs fail safely', async () => {
    const env = await loadAppInVm();
    try {
      const { Models, Sim, Juris } = env.GovSim;
      const st = Sim.createNewGameState({ selectedTier: 'municipality', difficulty: 'normal', randomizeStart: false });
      const org = Juris.getOrgByTier(st, 'municipality');
      org.fiscalStaff = [];

      // Release from empty
      const relEmpty = Models.releaseFiscalStaffAction(st, org, 'civil_reg', 1);
      assert(relEmpty && relEmpty.ok === false, 'Releasing from empty fiscalStaff must return ok=false');

      const relBadId = Models.releaseSingleFiscalStaffAction(st, org, 'fs_does_not_exist');
      assert(relBadId && relBadId.ok === false, 'Releasing nonexistent fiscalId must return ok=false');

      // Invalid fiscalType falls back to part_time cleanly
      const rBadType = Models.hireFiscalStaffAction(st, org, 'civil_reg', 1, 'Bad type', {
        fiscalType: 'nonexistent_type',
        unitId: 'u_does_not_exist'
      });
      assert(rBadType && rBadType.ok, 'Hire with unknown fiscalType & invalid unitId should safely fall back');
      assertEqual(rBadType.wage, 16, 'Unknown fiscalType must fall back to part_time wage (16)');
      const hired = org.fiscalStaff[0];
      assert(Boolean(Models.getUnitById(org, hired.unitId)), 'Invalid unitId must fall back to a valid existing unit');

      Sim.recalculateOrg(st, org);
      assertNoNaN(org.domainStats, 'domainStats after fallback hire');
    } finally {
      env.destroy();
    }
  });

  suite.test('T2-F5', 'April 1 fiscal term expiration (autoFiscalRenew=false) vs auto-renewal (true, age <= 68)', async () => {
    const env = await loadAppInVm();
    try {
      const { Models, Sim, Juris } = env.GovSim;

      // Case 1: autoFiscalRenew = false -> expires on April 1
      const st1 = Sim.createNewGameState({ selectedTier: 'municipality', difficulty: 'normal', randomizeStart: false });
      const org1 = Juris.getOrgByTier(st1, 'municipality');
      org1.fiscalStaff = [];
      org1.automation.autoFiscalHire = false;
      org1.automation.autoFiscalRenew = false;
      const h1 = Models.hireFiscalStaffAction(st1, org1, 'civil_reg', 3, 'Expire test', { fiscalType: 'part_time' });
      assert(h1.ok, 'Hire for expiration test must succeed');
      advanceToDate(env.GovSim, st1, 4, 1, 380);
      assertEqual(org1.fiscalStaff.length, 0, 'With autoFiscalRenew=false, all fiscal staff must expire on April 1');

      // Case 2: autoFiscalRenew = true -> retained, termEndYear incremented, age capped <= 68
      const st2 = Sim.createNewGameState({ selectedTier: 'municipality', difficulty: 'normal', randomizeStart: false });
      const org2 = Juris.getOrgByTier(st2, 'municipality');
      org2.fiscalStaff = [];
      org2.automation.autoFiscalHire = false;
      org2.automation.autoFiscalRenew = true;
      const h2 = Models.hireFiscalStaffAction(st2, org2, 'civil_reg', 3, 'Renew test', { fiscalType: 'full_time' });
      assert(h2.ok, 'Hire for renewal test must succeed');
      org2.fiscalStaff[0].age = 68;
      const prevTermYear = org2.fiscalStaff[0].termEndYear;
      advanceToDate(env.GovSim, st2, 4, 1, 380);
      assertEqual(org2.fiscalStaff.length, 3, 'With autoFiscalRenew=true, all 3 fiscal staff must be renewed on April 1');
      assert(org2.fiscalStaff[0].age <= 68, `Renewed fiscal staff age must be capped <= 68, got ${org2.fiscalStaff[0].age}`);
      assert(org2.fiscalStaff[0].termEndYear > prevTermYear,
        `Renewed termEndYear must advance (${prevTermYear} -> ${org2.fiscalStaff[0].termEndYear})`);
    } finally {
      env.destroy();
    }
  });

  /* =========================================================
     Area B: Procedural Map Edge Cases & Fuzzing
     ========================================================= */

  suite.test('T2-M1', 'Extreme seed values produce valid 3-scale maps with zero NaN coordinates', async () => {
    const env = await loadAppInVm();
    try {
      const { GeoMap } = env.GovSim;
      assert(Boolean(GeoMap), 'GovSim.GeoMap must be loaded');
      const intPointsRe = /^-?\d+,-?\d+(\s+-?\d+,-?\d+){2,}$/;

      for (const seed of [0, -1, -999999999, 2147483647, 4294967295, NaN, undefined, 'abc']) {
        const gm = GeoMap.generateWorldMap(seed);
        assert(gm && gm.national && gm.prefecture && gm.municipality,
          `generateWorldMap(${String(seed)}) must produce all 3 layers`);
        assertNoNaN(gm, `geoMap(seed=${String(seed)})`);
        for (const [scale, minZ, maxZ] of [['national', 16, 20], ['prefecture', 8, 12], ['municipality', 6, 9]]) {
          const layer = gm[scale];
          assertRange(layer.zones.length, minZ, maxZ, `seed=${String(seed)} ${scale} zone count`);
          for (const z of layer.zones) {
            assert(intPointsRe.test(String(z.points).trim()),
              `seed=${String(seed)} ${scale}.${z.id} invalid points: ${z.points}`);
          }
        }
      }
    } finally {
      env.destroy();
    }
  });

  suite.test('T2-M2', '30-seed procedural fuzzing: counts, single HQ, connectivity & < 35 KB compactness', async () => {
    const env = await loadAppInVm();
    try {
      const { GeoMap } = env.GovSim;
      assert(Boolean(GeoMap), 'GovSim.GeoMap must be loaded');

      for (let s = 1; s <= 30; s++) {
        const seed = s * 7919 + 13;
        const gm = GeoMap.generateWorldMap(seed);
        const bytes = Buffer.byteLength(JSON.stringify(gm), 'utf8');
        assert(bytes < 35 * 1024, `Seed ${seed} geoMap JSON size ${bytes}B exceeds 35 KB limit`);

        for (const [scale, minZ, maxZ] of [['national', 16, 20], ['prefecture', 8, 12], ['municipality', 6, 9]]) {
          const layer = gm[scale];
          assertRange(layer.zones.length, minZ, maxZ, `Seed ${seed} ${scale} zone count`);
          const hqs = layer.zones.filter((z) => z.isHq);
          assertEqual(hqs.length, 1, `Seed ${seed} ${scale} single HQ`);

          const byId = new Map(layer.zones.map((z) => [z.id, z]));
          const visited = new Set([hqs[0].id]);
          const q = [hqs[0].id];
          while (q.length > 0) {
            const cur = byId.get(q.shift());
            assert(cur.population > 0, `Seed ${seed} ${scale}.${cur.id} population > 0`);
            assert(cur.distanceFromHq >= 0, `Seed ${seed} ${scale}.${cur.id} distanceFromHq >= 0`);
            for (const nb of cur.neighbors) {
              if (!visited.has(nb)) {
                visited.add(nb);
                q.push(nb);
              }
            }
          }
          assertEqual(visited.size, layer.zones.length, `Seed ${seed} ${scale} graph must be 100% connected`);
        }
      }
    } finally {
      env.destroy();
    }
  });

  suite.test('T2-M3', 'Invalid scale, invalid zoneId, and null layer lookups degrade gracefully', async () => {
    const env = await loadAppInVm();
    try {
      const { GeoMap, Sim } = env.GovSim;
      assert(Boolean(GeoMap), 'GovSim.GeoMap must be loaded');
      const st = Sim.createNewGameState({ selectedTier: 'municipality', difficulty: 'normal', randomizeStart: false });
      GeoMap.ensureMapState(st);

      const fallbackLayer = GeoMap.getMapLayer(st, 'invalid_scale_xyz');
      // Either null/undefined or a valid fallback layer — must NOT throw
      if (fallbackLayer) {
        assert(Array.isArray(fallbackLayer.zones), 'Fallback layer must have zones array if non-null');
      }

      const validLayer = GeoMap.getMapLayer(st, 'municipality');
      const missingZone = GeoMap.getZoneById(validLayer, 'nonexistent_zone_999');
      assert(missingZone === null || missingZone === undefined, 'getZoneById on missing ID must return null/undefined');

      const nullLayerZone = GeoMap.getZoneById(null, 'z1');
      assert(nullLayerZone === null || nullLayerZone === undefined, 'getZoneById(null, ...) must return null/undefined');
    } finally {
      env.destroy();
    }
  });

  suite.test('T2-M4', 'Domain filter edge cases across all 17 domains, bogus filter & zero/missing domainStats', async () => {
    const env = await loadAppInVm();
    try {
      const { Data, GeoMap, UI, UIPanes, Sim, Juris } = env.GovSim;
      assert(Boolean(GeoMap), 'GovSim.GeoMap must be loaded');
      assert(Boolean(UIPanes && typeof UIPanes.renderMapWindowBody === 'function'),
        'UIPanes.renderMapWindowBody must be loaded');

      const st = Sim.createNewGameState({ selectedTier: 'municipality', difficulty: 'normal', randomizeStart: false });
      const org = Juris.getOrgByTier(st, 'municipality');
      const layer = GeoMap.getMapLayerForOrg(st, org);

      // Zero/missing domain in org.domainStats
      const savedStat = org.domainStats.general_affairs;
      delete org.domainStats.general_affairs;
      const zd = GeoMap.computeZoneDemands(layer, org);
      assertNoNaN(zd, 'computeZoneDemands with missing general_affairs');
      org.domainStats.general_affairs = savedStat;

      const filters = ['all', ...Data.DOMAINS.map((d) => d.id), 'bogus_domain'];
      for (const flt of filters) {
        const uiStateCopy = { ...UI.uiState, mapDomainFilter: flt, mapScale: 'municipality', mapLayer: 'demand' };
        const html = UIPanes.renderMapWindowBody(st, org, uiStateCopy) || '';
        assert(html.includes('map-floating-hud-inline') && html.includes('data-map-domain-filter'), `Filter ${flt} must render valid map HUD`);
        assert(!html.includes('NaN'), `Filter ${flt} HTML must not contain NaN`);
        assert(!html.includes('undefined'), `Filter ${flt} HTML must not contain literal undefined`);
      }
    } finally {
      env.destroy();
    }
  });

  suite.test('T2-M5', 'Compact geoMap serialization budget (< 40 KB) across all 4 player tiers and multiple seeds', async () => {
    const env = await loadAppInVm();
    try {
      const { GeoMap, Sim } = env.GovSim;
      assert(Boolean(GeoMap), 'GovSim.GeoMap must be loaded');

      for (const tier of ['ministry', 'prefecture', 'municipality', 'agency']) {
        const st = Sim.createNewGameState({ selectedTier: tier, difficulty: 'normal', randomizeStart: false });
        for (const seed of [101, 20260401, 987654321]) {
          const gm = GeoMap.ensureMapState(st, seed);
          const bytes = Buffer.byteLength(JSON.stringify(gm), 'utf8');
          assert(bytes < 40 * 1024, `${tier} seed=${seed} geoMap size ${bytes}B exceeds 40 KB`);
        }
      }
    } finally {
      env.destroy();
    }
  });

  /* =========================================================
     Area C: Regional Office & Spatial Coverage Anti-Exploit / Corner Cases
     ========================================================= */

  suite.test('T2-R1', 'Empty-branch anti-exploit: 0-staff regional office yields 0 coverage lift', async () => {
    const env = await loadAppInVm();
    try {
      const { GeoMap, Models, Sim, Juris } = env.GovSim;
      assert(Boolean(GeoMap), 'GovSim.GeoMap must be loaded');
      const st = Sim.createNewGameState({ selectedTier: 'municipality', difficulty: 'normal', randomizeStart: false });
      const org = Juris.getOrgByTier(st, 'municipality');
      org.automation = org.automation || {};
      org.automation.autoStaffAssign = false;
      Sim.recalculateOrg(st, org);

      const before = JSON.parse(JSON.stringify(org.spatialSummary));
      const layer = GeoMap.getMapLayerForOrg(st, org);
      const remoteZone = pickRemoteZone(layer, before);

      const res = Models.createUnitAction(st, org, {
        parentId: org.rootUnitId,
        name: '無人幽霊支所',
        unitType: '所・支所・事務所',
        quota: 0,
        domains: ['disaster', 'infra_urban', 'civil_reg'],
        regionId: remoteZone.id,
        isRegionalOffice: true
      });
      assert(res && res.ok, `Creating empty regional office failed: ${res && res.error}`);
      const emptyOffice = res.unit || org.units.find((u) => u.name === '無人幽霊支所');
      // Ensure zero staff assigned to it
      org.staff.forEach((s) => { if (s.unitId === emptyOffice.id) s.unitId = org.rootUnitId; });

      Sim.recalculateOrg(st, org);
      const after = org.spatialSummary;

      const officeEntry = (after.offices || []).find((o) => o.unitId === emptyOffice.id || o.id === emptyOffice.id);
      assert(Boolean(officeEntry), 'Empty regional office must appear in spatialSummary.offices');
      assertEqual(officeEntry.isEffective, false, 'Empty regional office isEffective must be false');
      assertEqual(officeEntry.effectiveStaffCount, 0, 'Empty regional office effectiveStaffCount must be 0');
      assertEqual(after.avgCoveragePct, before.avgCoveragePct, 'Empty office must not increase avgCoveragePct');
      assertEqual(after.uncoveredZoneCount, before.uncoveredZoneCount, 'Empty office must not decrease uncoveredZoneCount');
      for (const dId of FIELD_DOMAINS) {
        assertEqual(after.domainSpatialMult[dId], before.domainSpatialMult[dId],
          `Empty office must not change domainSpatialMult.${dId}`);
      }
    } finally {
      env.destroy();
    }
  });

  suite.test('T2-R2', 'Invalid / stale / deleted regionId on a unit degrades safely without NaN or crash', async () => {
    const env = await loadAppInVm();
    try {
      const { GeoMap, Models, Sim, Juris } = env.GovSim;
      assert(Boolean(GeoMap), 'GovSim.GeoMap must be loaded');
      const st = Sim.createNewGameState({ selectedTier: 'municipality', difficulty: 'normal', randomizeStart: false });
      const org = Juris.getOrgByTier(st, 'municipality');

      const res = Models.createUnitAction(st, org, {
        parentId: org.rootUnitId,
        name: '廃止区域支所',
        unitType: '所・支所・事務所',
        quota: 4,
        domains: ['disaster'],
        regionId: 'zone_deleted_999',
        isRegionalOffice: true
      });
      assert(res && res.ok, 'Creating unit with stale regionId should not throw');
      const u = res.unit || org.units.find((x) => x.name === '廃止区域支所');
      u.regionId = 'zone_deleted_999';
      org.staff.push(Models.generateStaff(st, org, { unitId: u.id, grade: 2 }));

      Sim.recalculateOrg(st, org);
      assert(Boolean(org.spatialSummary), 'spatialSummary must still compute');
      assertNoNaN(org.spatialSummary, 'spatialSummary with stale regionId');
      assertNoNaN(org.domainStats, 'domainStats with stale regionId');
      assertRange(org.spatialSummary.avgCoveragePct, 0, 100, 'avgCoveragePct bounded');
    } finally {
      env.destroy();
    }
  });

  suite.test('T2-R3', 'Deep hierarchy regionId inheritance & closer-ancestor override', async () => {
    const env = await loadAppInVm();
    try {
      const { GeoMap, Models, Sim, Juris } = env.GovSim;
      assert(Boolean(GeoMap), 'GovSim.GeoMap must be loaded');
      const st = Sim.createNewGameState({ selectedTier: 'municipality', difficulty: 'normal', randomizeStart: false });
      const org = Juris.getOrgByTier(st, 'municipality');
      const layer = GeoMap.getMapLayerForOrg(st, org);
      const nonHqs = layer.zones.filter((z) => !z.isHq);
      assert(nonHqs.length >= 2, 'Need at least 2 non-HQ zones for inheritance/override test');
      const zone1 = nonHqs[0];
      const zone2 = nonHqs[1];

      const aRes = Models.createUnitAction(st, org, {
        parentId: org.rootUnitId, name: '支所A', unitType: '所・支所・事務所', quota: 2,
        domains: ['disaster'], regionId: zone1.id, isRegionalOffice: true
      });
      assert(aRes.ok, 'Create Branch A');
      const uA = aRes.unit || org.units.find((u) => u.name === '支所A');

      const bRes = Models.createUnitAction(st, org, {
        parentId: uA.id, name: '分室B', unitType: '課・室', quota: 2, domains: ['disaster']
      });
      assert(bRes.ok, 'Create Sub-Division B');
      const uB = bRes.unit || org.units.find((u) => u.name === '分室B');
      uB.regionId = null;

      const cRes = Models.createUnitAction(st, org, {
        parentId: uB.id, name: '係C', unitType: '係', quota: 2, domains: ['disaster']
      });
      assert(cRes.ok, 'Create Section C');
      const uC = cRes.unit || org.units.find((u) => u.name === '係C');
      uC.regionId = null;

      const dRes = Models.createUnitAction(st, org, {
        parentId: uC.id, name: '班D', unitType: '係', quota: 2,
        domains: ['disaster'], regionId: zone2.id, isRegionalOffice: true
      });
      assert(dRes.ok, 'Create Sub-Team D');
      const uD = dRes.unit || org.units.find((u) => u.name === '班D');

      assertEqual(GeoMap.getEffectiveRegionForUnit(org, uA.id), zone1.id, 'Branch A regionId');
      assertEqual(GeoMap.getEffectiveRegionForUnit(org, uB.id), zone1.id, 'Sub-Division B inherits zone1');
      assertEqual(GeoMap.getEffectiveRegionForUnit(org, uC.id), zone1.id, 'Section C inherits zone1 through B');
      assertEqual(GeoMap.getEffectiveRegionForUnit(org, uD.id), zone2.id, 'Sub-Team D overrides with zone2');
    } finally {
      env.destroy();
    }
  });

  suite.test('T2-R4', 'Hard clamps: domainSpatialMult in [0.80, 1.08] and regionalNeglectPenalty in [0, 0.035]', async () => {
    const env = await loadAppInVm();
    try {
      const { GeoMap, Models, Sim, Juris } = env.GovSim;
      assert(Boolean(GeoMap), 'GovSim.GeoMap must be loaded');

      // Extreme 1: Saturate EVERY zone with heavily staffed regional offices
      const stSat = Sim.createNewGameState({ selectedTier: 'municipality', difficulty: 'normal', randomizeStart: false });
      const orgSat = Juris.getOrgByTier(stSat, 'municipality');
      const layerSat = GeoMap.getMapLayerForOrg(stSat, orgSat);
      for (const z of layerSat.zones) {
        if (z.isHq) continue;
        const r = Models.createUnitAction(stSat, orgSat, {
          parentId: orgSat.rootUnitId,
          name: `${z.name}総合センター`,
          unitType: '所・支所・事務所',
          quota: 12,
          domains: FIELD_DOMAINS.slice(),
          regionId: z.id,
          isRegionalOffice: true
        });
        assert(r.ok, `Saturate office in ${z.id} failed`);
        const unit = r.unit || orgSat.units.find((u) => u.regionId === z.id && u.name === `${z.name}総合センター`);
        for (let i = 0; i < 12; i++) {
          orgSat.staff.push(Models.generateStaff(stSat, orgSat, { unitId: unit.id, grade: 3 }));
        }
      }
      Sim.recalculateOrg(stSat, orgSat);
      const spSat = orgSat.spatialSummary;
      assertRange(spSat.regionalNeglectPenalty, 0, 0.0001, 'Saturated map must have ~0 regionalNeglectPenalty');
      for (const [dId, mult] of Object.entries(spSat.domainSpatialMult)) {
        assertRange(mult, 0.80, 1.08, `Saturated domainSpatialMult.${dId} upper clamp`);
      }
      for (const dId of HQ_DOMAINS) {
        assertRange(spSat.domainSpatialMult[dId], 0.999999, 1.000001, `Saturated HQ domain ${dId} stays 1.00`);
      }

      // Extreme 2: Starve all remote offices & strip regionIds
      const stStarve = Sim.createNewGameState({ selectedTier: 'municipality', difficulty: 'normal', randomizeStart: false });
      const orgStarve = Juris.getOrgByTier(stStarve, 'municipality');
      for (const u of orgStarve.units) {
        u.regionId = null;
        u.isRegionalOffice = false;
      }
      Sim.recalculateOrg(stStarve, orgStarve);
      const spStarve = orgStarve.spatialSummary;
      assertRange(spStarve.regionalNeglectPenalty, 0, 0.035, 'Starved regionalNeglectPenalty clamp <= 0.035');
      for (const [dId, mult] of Object.entries(spStarve.domainSpatialMult)) {
        assertRange(mult, 0.80, 1.08, `Starved domainSpatialMult.${dId} lower clamp`);
      }
    } finally {
      env.destroy();
    }
  });

  suite.test('T2-R5', '3-year idle stability with spatial coverage enabled (no NaN, bounded backlog & dissatisfaction)', async () => {
    const env = await loadAppInVm();
    try {
      const { GeoMap, Sim, Juris } = env.GovSim;
      assert(Boolean(GeoMap), 'GovSim.GeoMap must be loaded');
      const st = Sim.createNewGameState({ selectedTier: 'municipality', difficulty: 'normal', randomizeStart: false });
      advanceDays(env.GovSim, st, 365 * 3);

      const muni = Juris.getOrgByTier(st, 'municipality');
      assert(Boolean(muni.spatialSummary), 'spatialSummary must exist after 3-year run');
      assertNoNaN(muni.domainStats, '3-year idle domainStats');
      assertNoNaN(muni.spatialSummary.domainSpatialMult, '3-year idle domainSpatialMult');
      assert(muni.dissatisfaction < 99.5, `3-year idle dissatisfaction should not hit runaway 100 (${muni.dissatisfaction})`);

      const totalBacklog = Object.values(muni.domainStats).reduce((s, d) => s + (d.backlog || 0), 0);
      assert(totalBacklog < 20000, `3-year idle totalBacklog must be < 20000, got ${totalBacklog}`);
      assert(muni.finance.fund > 0, `3-year idle fund must stay positive, got ${muni.finance.fund}`);
      const hasRecessionShock = (st.activeEvents || []).some((e) => e.grantMod && e.grantMod < 1.0);
      const minBal = hasRecessionShock ? -65000 : -10000;
      assert(muni.finance.lastMonthlyBalance > minBal,
        `3-year idle lastMonthlyBalance should stay > ${minBal}, got ${muni.finance.lastMonthlyBalance}`);
    } finally {
      env.destroy();
    }
  });

  /* =========================================================
     Area D: Persistence & Scale Guardrails
     ========================================================= */

  suite.test('T2-P1', '5-year save size guardrail (< 2400 KB) & derived spatial cache strip', async () => {
    const env = await loadAppInVm();
    try {
      const { GeoMap, Models, Sim, Juris, App } = env.GovSim;
      assert(Boolean(GeoMap), 'GovSim.GeoMap must be loaded');
      const st = Sim.createNewGameState({ selectedTier: 'municipality', difficulty: 'normal', randomizeStart: false });
      const muni = Juris.getOrgByTier(st, 'municipality');

      // Establish a regional office and hire fiscal staff to make the 5-year save realistic
      const layer = GeoMap.getMapLayerForOrg(st, muni);
      const remoteZone = pickRemoteZone(layer, muni.spatialSummary);
      const rOff = Models.createUnitAction(st, muni, {
        parentId: muni.rootUnitId, name: '東部総合支所', unitType: '所・支所・事務所',
        quota: 6, domains: ['civil_reg', 'disaster', 'infra_urban'],
        regionId: remoteZone.id, isRegionalOffice: true
      });
      assert(rOff.ok, 'Create regional office for 5-year save test');
      Models.hireFiscalStaffAction(st, muni, 'civil_reg', 3, '5y save', { fiscalType: 'part_time' });

      advanceDays(env.GovSim, st, 365 * 5);

      App.state = st;
      App.saveToStorage(true);
      const raw = env.localStorage.getItem(STORAGE_KEY);
      assert(typeof raw === 'string' && raw.length > 0, '5-year save payload must exist');

      const sizeKB = Buffer.byteLength(raw, 'utf8') / 1024;
      assert(sizeKB < 2400, `5-year save size ${sizeKB.toFixed(1)} KB exceeds 2400 KB guardrail`);

      const parsed = JSON.parse(raw);
      assert(parsed.mapRuntime === undefined, '5-year save must strip mapRuntime');
      for (const o of parsed.organizations) {
        assert(o.spatialSummary === undefined, `${o.id} must strip spatialSummary`);
        assert(o.zoneDemands === undefined, `${o.id} must strip zoneDemands`);
        assert(o.mapRuntime === undefined, `${o.id} must strip mapRuntime`);
      }
    } finally {
      env.destroy();
    }
  });

  suite.test('T2-P2', 'Corrupt/partial saves return null safely & synthetic v1.3.0 save migrates cleanly', async () => {
    const env = await loadAppInVm();
    try {
      const { GeoMap, Sim, App } = env.GovSim;
      assert(Boolean(GeoMap), 'GovSim.GeoMap must be loaded');

      for (const bad of ['not-valid-json{{{', '{}', '{"organizations":null}', '{"organizations":[]}']) {
        env.localStorage.setItem(STORAGE_KEY, bad);
        const res = App.loadFromStorage();
        assertEqual(res, null, `Corrupt save (${bad}) must return null`);
      }

      // Synthetic v1.3.0-shaped save missing geoMap, fiscalStaff, pendingReorgs, parliament, general_affairs
      const st = Sim.createNewGameState({ selectedTier: 'municipality', difficulty: 'normal', randomizeStart: false });
      st.version = '1.3.0';
      delete st.geoMap;
      for (const o of st.organizations) {
        delete o.fiscalStaff;
        delete o.pendingReorgs;
        delete o.parliament;
        delete o.spatialSummary;
        if (o.domainStats) delete o.domainStats.general_affairs;
      }
      env.localStorage.setItem(STORAGE_KEY, JSON.stringify(st));

      const migrated = App.loadFromStorage();
      assert(Boolean(migrated), 'Synthetic v1.3.0 save must migrate cleanly');
      assert(Boolean(migrated.geoMap && migrated.geoMap.national && migrated.geoMap.prefecture && migrated.geoMap.municipality),
        'Migration must lazily restore geoMap');
      for (const o of migrated.organizations) {
        assert(Array.isArray(o.fiscalStaff), `${o.id} fiscalStaff backfilled`);
        assert(Array.isArray(o.pendingReorgs), `${o.id} pendingReorgs backfilled`);
        assert(Boolean(o.parliament && Array.isArray(o.parliament.parties)), `${o.id} parliament backfilled`);
        assert(Boolean(o.domainStats && o.domainStats.general_affairs), `${o.id} general_affairs backfilled`);
      }
    } finally {
      env.destroy();
    }
  });

  suite.test('T2-P3', '1965 Showa & 1995 Heisei starts initialize geoMap, preserve 1965 Day-1 balance & run 1 year', async () => {
    const env = await loadAppInVm();
    try {
      const { GeoMap, Sim, Juris } = env.GovSim;
      assert(Boolean(GeoMap), 'GovSim.GeoMap must be loaded');

      const st65 = Sim.createNewGameState({ startYear: 1965, selectedTier: 'municipality', difficulty: 'easy', randomizeStart: false });
      assert(Boolean(st65.geoMap && st65.geoMap.municipality), '1965 game must initialize geoMap');
      const muni65 = Juris.getOrgByTier(st65, 'municipality');
      const constrained65 = Object.values(muni65.domainStats).filter((d) => d.budgetConstrained).length;
      assertEqual(constrained65, 0, '1965 easy Day-1 must have 0 budget-constrained domains');
      advanceDays(env.GovSim, st65, 365);
      assertNoNaN(muni65.domainStats, '1965 1-year domainStats');

      const st95 = Sim.createNewGameState({ startYear: 1995, selectedTier: 'prefecture', difficulty: 'normal', randomizeStart: false });
      assert(Boolean(st95.geoMap && st95.geoMap.prefecture), '1995 game must initialize geoMap');
      advanceDays(env.GovSim, st95, 365);
      assertNoNaN(Juris.getOrgByTier(st95, 'prefecture').domainStats, '1995 1-year domainStats');
    } finally {
      env.destroy();
    }
  });

  suite.test('T2-P4', 'Full-control mode across all 4 tiers computes spatial coverage without cross-tier collisions', async () => {
    const env = await loadAppInVm();
    try {
      const { GeoMap, Sim } = env.GovSim;
      assert(Boolean(GeoMap), 'GovSim.GeoMap must be loaded');
      const st = Sim.createNewGameState({ gameMode: 'full_control', selectedTier: 'municipality', difficulty: 'normal', randomizeStart: false });

      for (const org of st.organizations) {
        Sim.recalculateOrg(st, org);
        const scale = GeoMap.getMapScaleForTier(org.tier);
        assert(['national', 'prefecture', 'municipality'].includes(scale), `Valid scale for ${org.tier}: ${scale}`);
        assert(Boolean(org.spatialSummary), `spatialSummary missing on ${org.tier}`);
        assertEqual(org.spatialSummary.scale, scale, `${org.tier} spatialSummary.scale`);
        assertRange(org.spatialSummary.avgCoveragePct, 0, 100, `${org.tier} avgCoveragePct`);
        assertNoNaN(org.spatialSummary.domainSpatialMult, `${org.tier} domainSpatialMult`);
      }
    } finally {
      env.destroy();
    }
  });

  suite.test('T2-P5', 'Reorg plan validation edge cases with regionId (empty name, bad parent, depth >= 8, 0 Pt)', async () => {
    const env = await loadAppInVm();
    try {
      const { GeoMap, Models, Sim, Juris } = env.GovSim;
      assert(Boolean(GeoMap), 'GovSim.GeoMap must be loaded');
      const st = Sim.createNewGameState({ selectedTier: 'municipality', difficulty: 'normal', randomizeStart: false });
      const org = Juris.getOrgByTier(st, 'municipality');
      const layer = GeoMap.getMapLayerForOrg(st, org);
      const remoteZone = pickRemoteZone(layer, org.spatialSummary);
      const initPending = org.pendingReorgs.length;
      const initUnits = org.units.length;

      // Empty name
      const rEmpty = Models.queueReorgPlanAction(st, org, 'create', {
        parentId: org.rootUnitId, name: '   ', unitType: '所・支所・事務所',
        quota: 4, domains: ['disaster'], regionId: remoteZone.id, isRegionalOffice: true
      });
      assert(rEmpty && rEmpty.ok === false, 'Empty name reorg plan must be rejected');

      // Invalid parentId
      const rBadParent = Models.queueReorgPlanAction(st, org, 'create', {
        parentId: 'u_nonexistent_parent', name: '北支所', unitType: '所・支所・事務所',
        quota: 4, domains: ['disaster'], regionId: remoteZone.id, isRegionalOffice: true
      });
      assert(rBadParent && rBadParent.ok === false, 'Invalid parentId reorg plan must be rejected');

      // Zero reorgPoints
      const savedPts = org.reorgPoints;
      org.reorgPoints = 0;
      const rNoPts = Models.queueReorgPlanAction(st, org, 'create', {
        parentId: org.rootUnitId, name: '北支所', unitType: '所・支所・事務所',
        quota: 4, domains: ['disaster'], regionId: remoteZone.id, isRegionalOffice: true
      });
      assert(rNoPts && rNoPts.ok === false, 'Insufficient reorgPoints must reject plan');
      org.reorgPoints = savedPts;

      assertEqual(org.pendingReorgs.length, initPending, 'Rejected plans must not mutate pendingReorgs');
      assertEqual(org.units.length, initUnits, 'Rejected plans must not mutate units');

      // Depth >= 8 guard
      let parentId = org.rootUnitId;
      for (let d = 1; d <= 7; d++) {
        const step = Models.createUnitAction(st, org, {
          parentId, name: `階層テスト${d}`, unitType: '係', quota: 1, domains: ['general_affairs']
        });
        if (!step.ok) break;
        parentId = (step.unit && step.unit.id) || org.units[org.units.length - 1].id;
      }
      const rTooDeep = Models.queueReorgPlanAction(st, org, 'create', {
        parentId, name: '深すぎ支所', unitType: '所・支所・事務所',
        quota: 2, domains: ['disaster'], regionId: remoteZone.id, isRegionalOffice: true
      });
      assert(rTooDeep && rTooDeep.ok === false, 'Creating regional office at depth >= 8 must be rejected');
    } finally {
      env.destroy();
    }
  });

  return suite;
}

module.exports = { buildTier2Suite };
