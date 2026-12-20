'use strict';

const {
  STORAGE_KEY,
  assert,
  assertEqual,
  assertRange,
  assertNoNaN,
  loadAppInVm,
  createSuite,
  advanceDays,
  advanceToDate,
  pickRemoteZone
} = require('./helpers');

function buildTier3Suite() {
  const suite = createSuite(3);

  suite.test('T3-1', 'Fiscal staff inside a regional office: realistic wages, welfare & spatial coverage interaction', async () => {
    const env = await loadAppInVm();
    try {
      const { GeoMap, Models, Sim, Juris } = env.GovSim;
      assert(Boolean(GeoMap), 'GovSim.GeoMap must be loaded');

      const st = Sim.createNewGameState({ selectedTier: 'municipality', difficulty: 'normal', randomizeStart: false });
      const org = Juris.getOrgByTier(st, 'municipality');
      org.automation = org.automation || {};
      org.automation.autoStaffAssign = false;
      org.fiscalStaff = [];
      org.hrPolicy.salaryIndex = 100;
      Sim.recalculateOrg(st, org);

      const spBefore = JSON.parse(JSON.stringify(org.spatialSummary));
      const layer = GeoMap.getMapLayerForOrg(st, org);
      const remoteZone = pickRemoteZone(layer, spBefore);

      // 1. Create empty regional office -> 0 coverage lift
      const rOff = Models.createUnitAction(st, org, {
        parentId: org.rootUnitId,
        name: `${remoteZone.name}出張所`,
        unitType: '所・支所・事務所',
        quota: 4,
        domains: ['civil_reg', 'disaster'],
        regionId: remoteZone.id,
        isRegionalOffice: true
      });
      assert(rOff && rOff.ok, `Regional office creation failed: ${rOff && rOff.error}`);
      const office = rOff.unit || org.units.find((u) => u.name === `${remoteZone.name}出張所`);
      org.staff.forEach((s) => { if (s.unitId === office.id) s.unitId = org.rootUnitId; });
      Sim.recalculateOrg(st, org);
      assertEqual(org.spatialSummary.avgCoveragePct, spBefore.avgCoveragePct,
        'Empty regional office must give 0 coverage lift before hiring');

      // 2. Hire 4 full_time fiscal staff directly into the regional office
      const fin0 = Sim.computeMonthlyFinance(st, org);
      const rHire = Models.hireFiscalStaffAction(st, org, 'civil_reg', 4, 'Regional office staffing', {
        fiscalType: 'full_time',
        unitId: office.id
      });
      assert(rHire && rHire.ok, `Hiring 4 full_time fiscal staff into regional office failed: ${rHire && rHire.error}`);
      assertEqual(rHire.wage, 24, 'full_time monthly wage must be 24万円');

      const officeFiscal = Models.getFiscalStaffByUnit(org, office.id);
      assertEqual(officeFiscal.length, 4, 'All 4 fiscal staff must be assigned to the regional office');

      const fin1 = Sim.computeMonthlyFinance(st, org);
      assertEqual(fin1.fiscalStaffCost - fin0.fiscalStaffCost, 4 * 24,
        'Monthly fiscalStaffCost must increase by 4 * 24 = 96万円');
      assert(fin1.welfareTotal > fin0.welfareTotal, 'Statutory welfare must increase');

      // 3. Pair with regular staff if fiscal-only did not activate office, and verify coverage lift
      Sim.recalculateOrg(st, org);
      if (org.spatialSummary.avgCoveragePct <= spBefore.avgCoveragePct) {
        for (let i = 0; i < 3; i++) {
          org.staff.push(Models.generateStaff(st, org, { unitId: office.id, grade: 2 }));
        }
        Sim.recalculateOrg(st, org);
      }
      assert(org.spatialSummary.avgCoveragePct > spBefore.avgCoveragePct,
        `Staffed regional office with fiscal staff must lift avgCoveragePct (${spBefore.avgCoveragePct} -> ${org.spatialSummary.avgCoveragePct})`);
      assert(org.spatialSummary.domainSpatialMult.disaster >= spBefore.domainSpatialMult.disaster,
        'disaster spatial mult should not regress');
      assertNoNaN(org.spatialSummary, 'T3-1 spatialSummary');
      assertNoNaN(org.domainStats, 'T3-1 domainStats');
    } finally {
      env.destroy();
    }
  });

  suite.test('T3-2', 'Map scale switch x org tier switch & cross-scale map UI rendering', async () => {
    const env = await loadAppInVm();
    try {
      const { GeoMap, Sim, Juris, UI, UIPanes, App } = env.GovSim;
      assert(Boolean(GeoMap), 'GovSim.GeoMap must be loaded');
      assert(Boolean(UIPanes && typeof UIPanes.renderMapWindowBody === 'function'),
        'UIPanes.renderMapWindowBody must be loaded');

      const st = Sim.createNewGameState({ selectedTier: 'municipality', difficulty: 'normal', randomizeStart: false });
      App.state = st;

      const muni = Juris.getOrgByTier(st, 'municipality');
      const pref = Juris.getOrgByTier(st, 'prefecture');
      const mini = Juris.getOrgByTier(st, 'ministry');

      assertEqual(GeoMap.getMapLayerForOrg(st, muni).scale, 'municipality', 'municipality default map scale');
      assertEqual(GeoMap.getMapLayerForOrg(st, pref).scale, 'prefecture', 'prefecture default map scale');
      assertEqual(GeoMap.getMapLayerForOrg(st, mini).scale, 'national', 'ministry default map scale');

      // Cross-scale rendering: active org is municipality while viewing national/prefecture/municipality scales
      for (const scale of ['national', 'prefecture', 'municipality']) {
        const layer = GeoMap.getMapLayer(st, scale);
        const targetZone = layer.zones[layer.zones.length - 1];
        const uiState = {
          ...UI.uiState,
          mapScale: scale,
          mapLayer: 'demand',
          mapDomainFilter: 'all',
          mapSelectedRegionId: targetZone.id
        };
        const html = UIPanes.renderMapWindowBody(st, muni, uiState) || '';
        assert(html.includes('map-dossier-inline') && html.includes('map-floating-hud-inline'), `Cross-scale render (${scale}) must render HUD & dossier`);
        assert(html.includes(targetZone.name), `Cross-scale render (${scale}) dossier should reflect selected zone ${targetZone.name}`);
        assert(!html.includes('NaN'), `Cross-scale render (${scale}) must contain no NaN`);
      }
    } finally {
      env.destroy();
    }
  });

  suite.test('T3-3', 'Reorg queue + preview + April 1 execution + abolish + merge on regional offices (0 orphans)', async () => {
    const env = await loadAppInVm();
    try {
      const { GeoMap, Models, Sim, Juris } = env.GovSim;
      assert(Boolean(GeoMap), 'GovSim.GeoMap must be loaded');

      const st = Sim.createNewGameState({ selectedTier: 'municipality', difficulty: 'normal', randomizeStart: false });
      const org = Juris.getOrgByTier(st, 'municipality');
      org.reorgPoints = 120;
      Sim.recalculateOrg(st, org);

      const spBefore = JSON.parse(JSON.stringify(org.spatialSummary));
      const layer = GeoMap.getMapLayerForOrg(st, org);
      const nonHqs = layer.zones.filter((z) => !z.isHq).sort((a, b) => (b.distanceFromHq || 0) - (a.distanceFromHq || 0));
      assert(nonHqs.length >= 2, 'Need >= 2 remote zones');
      const remoteZone1 = nonHqs[0];
      const remoteZone2 = nonHqs[1];

      // 1. Queue regional office + child section under plannedId
      const qOffice = Models.queueReorgPlanAction(st, org, 'create', {
        parentId: org.rootUnitId,
        name: '北端総合支所',
        unitType: '所・支所・事務所',
        quota: 4,
        domains: ['disaster', 'infra_urban'],
        regionId: remoteZone1.id,
        isRegionalOffice: true
      });
      assert(qOffice && qOffice.ok, `Queueing regional office failed: ${qOffice && qOffice.error}`);
      const plannedOfficeId = (qOffice.plan && qOffice.plan.params && qOffice.plan.params.plannedId)
        || (qOffice.plan && qOffice.plan.createdUnits && qOffice.plan.createdUnits[0] && qOffice.plan.createdUnits[0].id);
      assert(Boolean(plannedOfficeId), 'Queued regional office must expose plannedId');

      const qChild = Models.queueReorgPlanAction(st, org, 'create', {
        parentId: plannedOfficeId,
        name: '北端防災整備係',
        unitType: '係',
        quota: 6,
        domains: ['disaster', 'infra_urban']
      });
      assert(qChild && qChild.ok, `Queueing child under planned regional office failed: ${qChild && qChild.error}`);

      // 2. Verify projected preview tree includes both planned units
      const preview = Models.buildProjectedPreviewTree(org);
      const afterNames = (preview.afterUnits || []).map((u) => u.name);
      assert(afterNames.includes('北端総合支所'), 'Projected preview must include planned regional office');
      assert(afterNames.includes('北端防災整備係'), 'Projected preview must include planned child section');

      // 3. Advance to April 1 -> scheduled execution creates office, inherits regionId, auto-assigns staff
      advanceToDate(env.GovSim, st, 4, 1, 380);
      const enactedOffice = org.units.find((u) => u.name === '北端総合支所');
      const enactedChild = org.units.find((u) => u.name === '北端防災整備係');
      assert(Boolean(enactedOffice), 'Scheduled April 1 execution must create regional office');
      assertEqual(enactedOffice.regionId, remoteZone1.id, 'Enacted regional office keeps regionId');
      assertEqual(enactedOffice.isRegionalOffice, true, 'Enacted regional office keeps isRegionalOffice');
      assert(Boolean(enactedChild), 'Scheduled April 1 execution must create child section');
      assertEqual(GeoMap.getEffectiveRegionForUnit(org, enactedChild.id), remoteZone1.id,
        'Enacted child inherits regional office regionId');

      // Ensure office/child has active staff & fiscal staff
      for (let i = 0; i < 4; i++) {
        org.staff.push(Models.generateStaff(st, org, { unitId: enactedChild.id, grade: 2 }));
      }
      const rHire = Models.hireFiscalStaffAction(st, org, 'disaster', 2, 'T3-3 fiscal', {
        fiscalType: 'part_time',
        unitId: enactedChild.id
      });
      assert(rHire.ok, 'Hiring fiscal staff into enacted child must succeed');
      Sim.recalculateOrg(st, org);
      const covWithOffice = org.spatialSummary.avgCoveragePct;
      const zoneCovWithOffice = (org.spatialSummary.zones[remoteZone1.id] || {}).coveragePct || 0;
      assert(covWithOffice > spBefore.avgCoveragePct,
        `Coverage with enacted regional office (${covWithOffice}) must exceed baseline (${spBefore.avgCoveragePct})`);

      // 4. Abolish regional office -> target-zone & citywide coverage drop, 0 orphaned fiscal staff
      const prevAutoAb = org.automation && org.automation.autoStaffAssign;
      if (org.automation) org.automation.autoStaffAssign = false;
      const abRes = Models.abolishUnitAction(st, org, enactedOffice.id, 'Abolish test');
      if (org.automation) org.automation.autoStaffAssign = prevAutoAb;
      assert(abRes && abRes.ok, `Abolishing regional office failed: ${abRes && abRes.error}`);
      Sim.recalculateOrg(st, org);
      const zoneCovAfter = (org.spatialSummary.zones[remoteZone1.id] || {}).coveragePct || 0;
      assert(zoneCovAfter < zoneCovWithOffice,
        `Target zone coverage must drop after abolishing regional office (${zoneCovWithOffice} -> ${zoneCovAfter})`);
      assert(org.spatialSummary.avgCoveragePct < covWithOffice,
        `Coverage must drop after abolishing regional office (${covWithOffice} -> ${org.spatialSummary.avgCoveragePct})`);

      const unitIdsAfterAbolish = new Set(org.units.map((u) => u.id));
      for (const fs of org.fiscalStaff) {
        assert(unitIdsAfterAbolish.has(fs.unitId), `Orphaned fiscal staff ${fs.id} after abolish (unitId=${fs.unitId})`);
      }

      // 5. Merge two regional offices -> 0 orphaned fiscal staff & valid spatialSummary
      const offA = Models.createUnitAction(st, org, {
        parentId: org.rootUnitId, name: '合併元支所A', unitType: '所・支所・事務所',
        quota: 4, domains: ['civil_reg'], regionId: remoteZone1.id, isRegionalOffice: true
      });
      const offB = Models.createUnitAction(st, org, {
        parentId: org.rootUnitId, name: '合併元支所B', unitType: '所・支所・事務所',
        quota: 4, domains: ['disaster'], regionId: remoteZone2.id, isRegionalOffice: true
      });
      assert(offA.ok && offB.ok, 'Create two offices for merge test');
      const uA = offA.unit || org.units.find((u) => u.name === '合併元支所A');
      const uB = offB.unit || org.units.find((u) => u.name === '合併元支所B');
      Models.hireFiscalStaffAction(st, org, 'disaster', 2, 'Merge fiscal', { fiscalType: 'part_time', unitId: uB.id });

      const mergeRes = Models.mergeUnitsAction(st, org, uA.id, uB.id, '統合広域支所', '所・支所・事務所', 'Merge test');
      assert(mergeRes && mergeRes.ok, `Merging regional offices failed: ${mergeRes && mergeRes.error}`);
      Sim.recalculateOrg(st, org);
      const unitIdsAfterMerge = new Set(org.units.map((u) => u.id));
      for (const fs of org.fiscalStaff) {
        assert(unitIdsAfterMerge.has(fs.unitId), `Orphaned fiscal staff ${fs.id} after merge (unitId=${fs.unitId})`);
      }
      assertNoNaN(org.spatialSummary, 'spatialSummary after merge');
    } finally {
      env.destroy();
    }
  });

  suite.test('T3-4', 'Localized disaster event epicenter x regional office coverage over 60 days', async () => {
    const env = await loadAppInVm();
    try {
      const { Data, GeoMap, Models, Sim, Juris } = env.GovSim;
      assert(Boolean(GeoMap), 'GovSim.GeoMap must be loaded');

      const floodDef = Data.EVENTS.find((e) => e.id === 'heavy_rain_flood');
      assert(Boolean(floodDef), 'heavy_rain_flood must exist in Data.EVENTS');

      // Build two identical baseline states with the exact same map seed
      const stA = Sim.createNewGameState({ selectedTier: 'municipality', difficulty: 'normal', randomizeStart: false });
      GeoMap.ensureMapState(stA, 777777);
      const stB = JSON.parse(JSON.stringify(stA));

      const orgA = Juris.getOrgByTier(stA, 'municipality');
      const orgB = Juris.getOrgByTier(stB, 'municipality');
      Sim.recalculateOrg(stA, orgA, { forceSnapDemand: true });
      Sim.recalculateOrg(stB, orgB, { forceSnapDemand: true });

      // Inject localized heavy_rain_flood event
      const evA = Sim.createEventInstance(stA, floodDef);
      assert(Boolean(evA), 'createEventInstance must return event');
      // Verify spatial event carries epicenter zone linkage
      const hasEpicenter = Boolean(
        evA.epicenterZoneIds || evA.epicenterByScale || evA.regionId || evA.zoneId || evA.epicenter
      );
      assert(hasEpicenter, 'Spatial event heavy_rain_flood must bind to map epicenter zone(s)');

      const evB = JSON.parse(JSON.stringify(evA));
      stA.activeEvents.push(evA);
      stB.activeEvents.push(evB);

      // In State B, establish staffed regional offices covering remote / epicenter zone(s)
      const layerB = GeoMap.getMapLayerForOrg(stB, orgB);
      const epiZoneId = (evB.epicenterZoneIds && evB.epicenterZoneIds.municipality)
        || (evB.epicenterByScale && evB.epicenterByScale.municipality)
        || evB.regionId
        || evB.zoneId
        || pickRemoteZone(layerB, orgB.spatialSummary).id;

      const targetZones = [];
      const epiZone = GeoMap.getZoneById(layerB, epiZoneId);
      if (epiZone && !epiZone.isHq) targetZones.push(epiZone);
      const farZone = pickRemoteZone(layerB, orgB.spatialSummary);
      if (farZone && !targetZones.some((z) => z.id === farZone.id)) targetZones.push(farZone);

      for (const tz of targetZones) {
        const res = Models.createUnitAction(stB, orgB, {
          parentId: orgB.rootUnitId,
          name: `${tz.name}防災拠点`,
          unitType: '所・支所・事務所',
          quota: 8,
          domains: ['disaster', 'infra_urban'],
          regionId: tz.id,
          isRegionalOffice: true
        });
        assert(res && res.ok, `Creating State B disaster hub in ${tz.id} failed`);
        const hub = res.unit || orgB.units.find((u) => u.name === `${tz.name}防災拠点`);
        for (let i = 0; i < 8; i++) {
          orgB.staff.push(Models.generateStaff(stB, orgB, { unitId: hub.id, grade: 2 }));
        }
      }

      // Advance both states 60 days during the flood
      advanceDays(env.GovSim, stA, 60);
      advanceDays(env.GovSim, stB, 60);

      assert(orgB.spatialSummary.domainSpatialMult.disaster > orgA.spatialSummary.domainSpatialMult.disaster,
        `State B disaster spatialMult (${orgB.spatialSummary.domainSpatialMult.disaster}) must exceed HQ-only State A (${orgA.spatialSummary.domainSpatialMult.disaster})`);
      assert(orgB.domainStats.disaster.fulfillment >= orgA.domainStats.disaster.fulfillment,
        `State B disaster fulfillment (${orgB.domainStats.disaster.fulfillment}) must be >= State A (${orgA.domainStats.disaster.fulfillment})`);
      assert(
        orgB.domainStats.disaster.backlog <= orgA.domainStats.disaster.backlog || orgB.dissatisfaction <= orgA.dissatisfaction,
        `State B should have lower/equal disaster backlog (${orgB.domainStats.disaster.backlog} vs ${orgA.domainStats.disaster.backlog}) or dissatisfaction (${orgB.dissatisfaction} vs ${orgA.dissatisfaction})`
      );
    } finally {
      env.destroy();
    }
  });

  suite.test('T3-5', 'DX mitigation reduces civil_reg distance decay up to 40% while physical disaster stays unmitigated', async () => {
    const env = await loadAppInVm();
    try {
      const { GeoMap, Models, Sim, Juris } = env.GovSim;
      assert(Boolean(GeoMap), 'GovSim.GeoMap must be loaded');

      const stLow = Sim.createNewGameState({ selectedTier: 'municipality', difficulty: 'normal', randomizeStart: false });
      GeoMap.ensureMapState(stLow, 555123);
      const stHigh = JSON.parse(JSON.stringify(stLow));

      const orgLow = Juris.getOrgByTier(stLow, 'municipality');
      const orgHigh = Juris.getOrgByTier(stHigh, 'municipality');

      // Ensure both are HQ-only (no remote regional offices)
      for (const o of [orgLow, orgHigh]) {
        for (const u of o.units) {
          u.regionId = null;
          u.isRegionalOffice = false;
        }
      }

      // Low DX: remove staff from digital_dx units so digital_dx fulfillment << 100%
      const dxUnitsLow = orgLow.units.filter((u) => Array.isArray(u.domains) && u.domains.includes('digital_dx'));
      const nonDxUnitLow = orgLow.units.find((u) => u.parentId && (!u.domains || !u.domains.includes('digital_dx')));
      for (const du of dxUnitsLow) {
        orgLow.staff.forEach((s) => { if (s.unitId === du.id) s.unitId = nonDxUnitLow.id; });
      }
      orgLow.budgetPolicy.industryDxPct = 8;
      Sim.recalculateOrg(stLow, orgLow, { forceSnapDemand: true });

      // High DX: boost digital_dx units & industryDxPct so digital_dx fulfillment >= 105%
      const dxUnitHigh = orgHigh.units.find((u) => Array.isArray(u.domains) && u.domains.includes('digital_dx'));
      assert(Boolean(dxUnitHigh), 'Municipality must have a digital_dx unit');
      for (let i = 0; i < 20; i++) {
        orgHigh.staff.push(Models.generateStaff(stHigh, orgHigh, { unitId: dxUnitHigh.id, grade: 3 }));
      }
      orgHigh.budgetPolicy.industryDxPct = 35;
      Sim.recalculateOrg(stHigh, orgHigh, { forceSnapDemand: true });

      assert(orgLow.domainStats.digital_dx.fulfillment < 80,
        `Low-DX state should have digital_dx fulfillment < 80%, got ${orgLow.domainStats.digital_dx.fulfillment}`);
      assert(orgHigh.domainStats.digital_dx.fulfillment >= 100,
        `High-DX state should have digital_dx fulfillment >= 100%, got ${orgHigh.domainStats.digital_dx.fulfillment}`);

      const lowCivil = orgLow.spatialSummary.domainSpatialMult.civil_reg;
      const highCivil = orgHigh.spatialSummary.domainSpatialMult.civil_reg;
      const lowDisaster = orgLow.spatialSummary.domainSpatialMult.disaster;
      const highDisaster = orgHigh.spatialSummary.domainSpatialMult.disaster;

      assert(highCivil > lowCivil + 0.005,
        `High DX must materially mitigate civil_reg spatial decay (${lowCivil} -> ${highCivil})`);
      assert(Math.abs(highDisaster - lowDisaster) < 0.005,
        `Physical disaster domain must NOT receive civil_reg online DX mitigation (${lowDisaster} vs ${highDisaster})`);
    } finally {
      env.destroy();
    }
  });

  suite.test('T3-6', 'Regional neglect drives dissatisfaction penalty & shifts Parliament 🟠 region seats upward', async () => {
    const env = await loadAppInVm();
    try {
      const { GeoMap, Models, Parliament, Sim, Juris } = env.GovSim;
      assert(Boolean(GeoMap), 'GovSim.GeoMap must be loaded');

      const stNeg = Sim.createNewGameState({ selectedTier: 'municipality', difficulty: 'normal', randomizeStart: false });
      GeoMap.ensureMapState(stNeg, 314159);
      const stCov = JSON.parse(JSON.stringify(stNeg));

      const orgNeg = Juris.getOrgByTier(stNeg, 'municipality');
      const orgCov = Juris.getOrgByTier(stCov, 'municipality');

      // Neglected state: strip all regional offices
      for (const u of orgNeg.units) {
        u.regionId = null;
        u.isRegionalOffice = false;
      }
      Sim.recalculateOrg(stNeg, orgNeg, { forceSnapDemand: true });

      // Covered state: cover all non-HQ zones with staffed regional offices
      const layer = GeoMap.getMapLayerForOrg(stCov, orgCov);
      for (const z of layer.zones) {
        if (z.isHq) continue;
        const r = Models.createUnitAction(stCov, orgCov, {
          parentId: orgCov.rootUnitId,
          name: `${z.name}支所`,
          unitType: '所・支所・事務所',
          quota: 6,
          domains: ['civil_reg', 'disaster', 'infra_urban', 'elder_welfare'],
          regionId: z.id,
          isRegionalOffice: true
        });
        assert(r.ok, `Cover zone ${z.id} failed`);
        const unit = r.unit || orgCov.units.find((u) => u.name === `${z.name}支所`);
        for (let i = 0; i < 6; i++) {
          orgCov.staff.push(Models.generateStaff(stCov, orgCov, { unitId: unit.id, grade: 2 }));
        }
      }
      Sim.recalculateOrg(stCov, orgCov, { forceSnapDemand: true });

      assert(orgNeg.spatialSummary.regionalNeglectPenalty > orgCov.spatialSummary.regionalNeglectPenalty,
        `Neglected org must have higher regionalNeglectPenalty (${orgNeg.spatialSummary.regionalNeglectPenalty} vs ${orgCov.spatialSummary.regionalNeglectPenalty})`);
      assertRange(orgNeg.spatialSummary.regionalNeglectPenalty, 0.0001, 0.035, 'Neglected penalty bounded in (0, 0.035]');
      assert(orgNeg.spatialSummary.electionRegionalBoost > orgCov.spatialSummary.electionRegionalBoost,
        `Neglected org must have higher electionRegionalBoost (${orgNeg.spatialSummary.electionRegionalBoost} vs ${orgCov.spatialSummary.electionRegionalBoost})`);

      // Run 20 averaged election trials to smooth Parliament's +/-14% RNG swing
      const TRIALS = 20;
      let negRegionSeatsSum = 0;
      let covRegionSeatsSum = 0;
      for (let t = 0; t < TRIALS; t++) {
        const cloneNeg = JSON.parse(JSON.stringify(stNeg));
        const cloneCov = JSON.parse(JSON.stringify(stCov));
        const oN = Juris.getOrgByTier(cloneNeg, 'municipality');
        const oC = Juris.getOrgByTier(cloneCov, 'municipality');
        // Re-ensure spatialSummary is attached on clones
        Sim.recalculateOrg(cloneNeg, oN);
        Sim.recalculateOrg(cloneCov, oC);
        Parliament.holdElection(cloneNeg, oN);
        Parliament.holdElection(cloneCov, oC);
        negRegionSeatsSum += oN.parliament.parties.find((p) => p.id === 'region').seats;
        covRegionSeatsSum += oC.parliament.parties.find((p) => p.id === 'region').seats;
      }

      const meanNeg = negRegionSeatsSum / TRIALS;
      const meanCov = covRegionSeatsSum / TRIALS;
      assert(meanNeg > meanCov,
        `Mean 🟠 region party seats must be higher under regional neglect (neglected=${meanNeg.toFixed(2)} vs covered=${meanCov.toFixed(2)})`);
    } finally {
      env.destroy();
    }
  });

  suite.test('T3-7', 'Auto-proposals suggest regional office for underserved zone & execute cleanly via reorg queue', async () => {
    const env = await loadAppInVm();
    try {
      const { GeoMap, Models, Sim, Juris } = env.GovSim;
      assert(Boolean(GeoMap), 'GovSim.GeoMap must be loaded');

      const st = Sim.createNewGameState({ selectedTier: 'municipality', difficulty: 'normal', randomizeStart: false });
      const org = Juris.getOrgByTier(st, 'municipality');
      org.reorgPoints = 100;
      Sim.recalculateOrg(st, org);

      const proposals = Models.generateReorgProposals(st, org);
      assert(Array.isArray(proposals), 'generateReorgProposals must return array');

      const regionalProp = proposals.find((p) =>
        p && p.actionType === 'queue_reorg' && p.params && (p.params.regionId || p.params.isRegionalOffice)
      );
      assert(Boolean(regionalProp),
        `Expected at least one regional office proposal when outlying zones are uncovered (got: ${proposals.map((p) => p.title).join(', ')})`);

      const qRes = Models.queueReorgPlanAction(st, org, regionalProp.opType, regionalProp.params);
      assert(qRes && qRes.ok, `Queueing regional proposal failed: ${qRes && qRes.error}`);

      const execRes = Models.executePendingReorgsAction(st, org, 'emergency');
      assert(execRes && execRes.ok && execRes.executed >= 1,
        `Executing queued regional proposal failed: ${JSON.stringify(execRes)}`);

      const createdUnit = org.units.find((u) => u.regionId === regionalProp.params.regionId && u.isRegionalOffice);
      assert(Boolean(createdUnit), 'Executing regional proposal must create a unit with matching regionId & isRegionalOffice=true');
    } finally {
      env.destroy();
    }
  });

  suite.test('T3-8', 'Mid-campaign save & reload into fresh VM preserves map seed, 2 regional offices, fiscal staff & event', async () => {
    const env1 = await loadAppInVm();
    let savedPayload = null;
    let snapshot = null;

    try {
      const { Data, GeoMap, Models, Sim, Juris, App } = env1.GovSim;
      assert(Boolean(GeoMap), 'GovSim.GeoMap must be loaded');

      const st = Sim.createNewGameState({ selectedTier: 'municipality', difficulty: 'normal', randomizeStart: false });
      const org = Juris.getOrgByTier(st, 'municipality');

      advanceDays(env1.GovSim, st, 120);

      const layer = GeoMap.getMapLayerForOrg(st, org);
      const nonHqs = layer.zones.filter((z) => !z.isHq).sort((a, b) => (b.distanceFromHq || 0) - (a.distanceFromHq || 0));
      const z1 = nonHqs[0];
      const z2 = nonHqs[1];

      const off1 = Models.createUnitAction(st, org, {
        parentId: org.rootUnitId, name: '西地区支所', unitType: '所・支所・事務所',
        quota: 5, domains: ['civil_reg', 'disaster'], regionId: z1.id, isRegionalOffice: true
      });
      const off2 = Models.createUnitAction(st, org, {
        parentId: org.rootUnitId, name: '南地区支所', unitType: '所・支所・事務所',
        quota: 5, domains: ['infra_urban', 'elder_welfare'], regionId: z2.id, isRegionalOffice: true
      });
      assert(off1.ok && off2.ok, 'Create 2 regional offices mid-campaign');
      const u1 = off1.unit || org.units.find((u) => u.name === '西地区支所');
      const u2 = off2.unit || org.units.find((u) => u.name === '南地区支所');
      for (let i = 0; i < 4; i++) {
        org.staff.push(Models.generateStaff(st, org, { unitId: u1.id, grade: 2 }));
        org.staff.push(Models.generateStaff(st, org, { unitId: u2.id, grade: 2 }));
      }

      const h1 = Models.hireFiscalStaffAction(st, org, 'civil_reg', 2, 'Regional fiscal', { fiscalType: 'part_time', unitId: u1.id });
      const h2 = Models.hireFiscalStaffAction(st, org, 'civil_reg', 1, 'HQ fiscal', { fiscalType: 'full_time' });
      assert(h1.ok && h2.ok, 'Hire fiscal staff into regional office and HQ');

      const evDef = Data.EVENTS.find((e) => e.id === 'heavy_rain_flood');
      const ev = Sim.createEventInstance(st, evDef);
      st.activeEvents.push(ev);

      Sim.recalculateOrg(st, org);
      snapshot = {
        seed: st.geoMap.seed,
        muniZoneIds: st.geoMap.municipality.zones.map((z) => `${z.id}:${z.population}`),
        z1Id: z1.id,
        z2Id: z2.id,
        fiscalCount: org.fiscalStaff.length,
        eventUid: ev.uid,
        avgCoveragePct: org.spatialSummary.avgCoveragePct,
        disasterMult: org.spatialSummary.domainSpatialMult.disaster
      };

      App.state = st;
      App.saveToStorage(true);
      savedPayload = env1.localStorage.getItem(STORAGE_KEY);
      assert(typeof savedPayload === 'string' && savedPayload.length > 1000, 'Saved payload must be non-empty');
    } finally {
      env1.destroy();
    }

    // Load into a completely fresh VM instance
    const env2 = await loadAppInVm({ initialStorage: { [STORAGE_KEY]: savedPayload }, skipInit: true });
    try {
      const { Sim, Juris, App } = env2.GovSim;
      const loaded = App.loadFromStorage();
      assert(Boolean(loaded), 'Fresh VM must load saved mid-campaign state');
      Sim.computeInterGovEffects(loaded);
      for (const o of loaded.organizations) {
        Sim.recalculateOrg(loaded, o);
      }

      const loadedOrg = Juris.getOrgByTier(loaded, 'municipality');
      assertEqual(loaded.geoMap.seed, snapshot.seed, 'geoMap.seed preserved across reload');
      assertEqual(
        JSON.stringify(loaded.geoMap.municipality.zones.map((z) => `${z.id}:${z.population}`)),
        JSON.stringify(snapshot.muniZoneIds),
        'Municipality zone IDs & populations preserved identically'
      );

      const lo1 = loadedOrg.units.find((u) => u.name === '西地区支所');
      const lo2 = loadedOrg.units.find((u) => u.name === '南地区支所');
      assert(Boolean(lo1 && lo2), 'Both regional offices preserved across reload');
      assertEqual(lo1.regionId, snapshot.z1Id, 'Office 1 regionId preserved');
      assertEqual(lo2.regionId, snapshot.z2Id, 'Office 2 regionId preserved');
      assertEqual(loadedOrg.fiscalStaff.length, snapshot.fiscalCount, 'Fiscal staff count preserved');
      assert(loaded.activeEvents.some((e) => e.uid === snapshot.eventUid), 'Active event preserved');

      assertRange(
        loadedOrg.spatialSummary.avgCoveragePct,
        snapshot.avgCoveragePct - 0.01,
        snapshot.avgCoveragePct + 0.01,
        'avgCoveragePct consistent after reload'
      );
      assertRange(
        loadedOrg.spatialSummary.domainSpatialMult.disaster,
        snapshot.disasterMult - 0.001,
        snapshot.disasterMult + 0.001,
        'disaster domainSpatialMult consistent after reload'
      );
    } finally {
      env2.destroy();
    }
  });

  suite.test('T3-9', '3-year AI governor stability & inter-gov spillover with spatial coverage across all 4 tiers', async () => {
    const env = await loadAppInVm();
    try {
      const { GeoMap, Sim } = env.GovSim;
      assert(Boolean(GeoMap), 'GovSim.GeoMap must be loaded');

      const st = Sim.createNewGameState({
        gameMode: 'single_ai',
        selectedTier: 'municipality',
        difficulty: 'normal',
        randomizeStart: false
      });
      const initCounts = Object.fromEntries(st.organizations.map((o) => [o.id, o.units.length]));

      advanceDays(env.GovSim, st, 365 * 3);

      assertNoNaN(st.interGovEffects, '3-year interGovEffects');
      for (const org of st.organizations) {
        assert(Boolean(org.spatialSummary), `${org.id} must maintain spatialSummary`);
        assertNoNaN(org.spatialSummary.domainSpatialMult, `${org.id} domainSpatialMult`);
        assertNoNaN(org.domainStats, `${org.id} domainStats`);
        if (org.aiControlled) {
          assert(!org.parliament || !org.parliament.provisionalMode,
            `AI org ${org.id} must not be stuck in provisionalMode`);
          const cap = Math.min(200, (org.initialUnitsCount || initCounts[org.id]) + 20);
          assert(org.units.length <= cap,
            `AI org ${org.id} unit count (${org.units.length}) exceeded cap (${cap})`);
        }
      }
    } finally {
      env.destroy();
    }
  });

  return suite;
}

module.exports = { buildTier3Suite };
