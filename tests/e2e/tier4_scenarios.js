'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  E2E_DIR,
  STORAGE_KEY,
  assert,
  assertEqual,
  assertRange,
  assertNoNaN,
  loadAppInVm,
  runBrowserSuite,
  createSuite,
  advanceDays,
  pickRemoteZone
} = require('./helpers');

const BROWSER_SCENARIO_IDS = ['T4-S1', 'T4-S2', 'T4-S3', 'T4-S4', 'T4-S5', 'T4-S6B'];

async function runFiveYearCampaignAndSerialize(tmpSavePath) {
  const env = await loadAppInVm();
  try {
    const { GeoMap, Models, Sim, Juris, App } = env.GovSim;
    assert(Boolean(GeoMap), 'GovSim.GeoMap must be loaded (models-map.js)');

    // Create two identical baseline states with the same deterministic map seed
    const stA = Sim.createNewGameState({ selectedTier: 'municipality', difficulty: 'normal', randomizeStart: false });
    GeoMap.ensureMapState(stA, 20250401);
    const stB = JSON.parse(JSON.stringify(stA));

    const orgA = Juris.getOrgByTier(stA, 'municipality');
    const orgB = Juris.getOrgByTier(stB, 'municipality');

    // Strategy A: HQ-only neglect (remove any regional flags)
    for (const u of orgA.units) {
      u.regionId = null;
      u.isRegionalOffice = false;
    }
    Sim.recalculateOrg(stA, orgA, { forceSnapDemand: true });

    // Verify anti-exploit on Strategy B first: empty regional office yields 0 coverage lift
    orgB.automation = orgB.automation || {};
    orgB.automation.autoStaffAssign = false;
    Sim.recalculateOrg(stB, orgB, { forceSnapDemand: true });
    const covInitB = orgB.spatialSummary.avgCoveragePct;
    const layerB = GeoMap.getMapLayerForOrg(stB, orgB);
    const remoteZones = layerB.zones
      .filter((z) => !z.isHq)
      .sort((a, b) => (b.distanceFromHq || 0) - (a.distanceFromHq || 0));
    assert(remoteZones.length >= 2, 'Municipality map must have at least 2 outlying zones');

    const emptyRes = Models.createUnitAction(stB, orgB, {
      parentId: orgB.rootUnitId,
      name: `${remoteZones[0].name}支所`,
      unitType: '所・支所・事務所',
      quota: 6,
      domains: ['civil_reg', 'disaster', 'infra_urban', 'elder_welfare'],
      regionId: remoteZones[0].id,
      isRegionalOffice: true
    });
    assert(emptyRes && emptyRes.ok, `Creating Strategy B regional office 1 failed: ${emptyRes && emptyRes.error}`);
    const office1 = emptyRes.unit || orgB.units.find((u) => u.name === `${remoteZones[0].name}支所`);
    orgB.staff.forEach((s) => { if (s.unitId === office1.id) s.unitId = orgB.rootUnitId; });
    Sim.recalculateOrg(stB, orgB);
    assertEqual(orgB.spatialSummary.avgCoveragePct, covInitB,
      'Anti-exploit: 0-staff regional office in Strategy B must give 0 coverage lift');

    // Strategy B: Staff regional offices in top 3 outlying zones + hire balanced fiscal staff
    const targets = remoteZones.slice(0, Math.min(3, remoteZones.length));
    for (let idx = 0; idx < targets.length; idx++) {
      const z = targets[idx];
      let office = idx === 0 ? office1 : null;
      if (!office) {
        const res = Models.createUnitAction(stB, orgB, {
          parentId: orgB.rootUnitId,
          name: `${z.name}支所`,
          unitType: '所・支所・事務所',
          quota: 6,
          domains: ['civil_reg', 'disaster', 'infra_urban', 'elder_welfare'],
          regionId: z.id,
          isRegionalOffice: true
        });
        assert(res && res.ok, `Creating Strategy B regional office in ${z.id} failed`);
        office = res.unit || orgB.units.find((u) => u.name === `${z.name}支所`);
      }
      for (let i = 0; i < 6; i++) {
        orgB.staff.push(Models.generateStaff(stB, orgB, { unitId: office.id, grade: 2 }));
      }
    }
    orgB.automation.autoStaffAssign = true;
    orgB.automation.autoFiscalRenew = true;

    const rHireP = Models.hireFiscalStaffAction(stB, orgB, 'civil_reg', 3, 'Strategy B part_time', { fiscalType: 'part_time' });
    const rHireF = Models.hireFiscalStaffAction(stB, orgB, 'disaster', 2, 'Strategy B full_time', { fiscalType: 'full_time' });
    assert(rHireP.ok && rHireF.ok, 'Strategy B fiscal staff hiring must succeed');
    assertEqual(rHireP.wage, 16, 'Strategy B part_time wage == 16万円');
    assertEqual(rHireF.wage, 24, 'Strategy B full_time wage == 24万円');

    // Run parallel 3-year (1,095 days) campaigns
    let dissatSumA = 0;
    let dissatSumB = 0;
    const sampleInterval = 30;
    const total3y = 365 * 3;
    for (let d = 0; d < total3y; d += sampleInterval) {
      const step = Math.min(sampleInterval, total3y - d);
      advanceDays(env.GovSim, stA, step);
      advanceDays(env.GovSim, stB, step);
      dissatSumA += orgA.dissatisfaction;
      dissatSumB += orgB.dissatisfaction;
    }

    // Strategy B must measurably outperform Strategy A on spatial coverage & field spatial multipliers
    const spA = orgA.spatialSummary;
    const spB = orgB.spatialSummary;
    assert(spB.avgCoveragePct > spA.avgCoveragePct,
      `Strategy B avgCoveragePct (${spB.avgCoveragePct}) must exceed HQ-only Strategy A (${spA.avgCoveragePct})`);
    assert(spB.domainSpatialMult.disaster > spA.domainSpatialMult.disaster,
      `Strategy B disaster spatialMult (${spB.domainSpatialMult.disaster}) must exceed Strategy A (${spA.domainSpatialMult.disaster})`);
    assert(spB.regionalNeglectPenalty < spA.regionalNeglectPenalty,
      `Strategy B regionalNeglectPenalty (${spB.regionalNeglectPenalty}) must be lower than Strategy A (${spA.regionalNeglectPenalty})`);
    assert(spB.electionRegionalBoost < spA.electionRegionalBoost,
      `Strategy B electionRegionalBoost (${spB.electionRegionalBoost}) must be lower than Strategy A (${spA.electionRegionalBoost})`);
    assert(dissatSumB <= dissatSumA + 50,
      `Strategy B cumulative dissatisfaction (${dissatSumB.toFixed(1)}) should not substantially exceed Strategy A (${dissatSumA.toFixed(1)})`);

    // Strategy A must still remain bounded (no NaN, bounded penalty)
    assertRange(spA.regionalNeglectPenalty, 0, 0.035, 'Strategy A regionalNeglectPenalty bounded');
    assertNoNaN(orgA.domainStats, 'Strategy A 3-year domainStats');
    assertNoNaN(orgB.domainStats, 'Strategy B 3-year domainStats');

    // Advance Strategy B 2 more years -> full 5-year (1,825 days) campaign
    advanceDays(env.GovSim, stB, 365 * 2);
    assert(stB.date.year >= stB.startYear + 5,
      `Expected 5-year date >= ${stB.startYear + 5}, got ${stB.date.year}/${stB.date.month}/${stB.date.day}`);

    // Serialize via real App.saveToStorage(true) and enforce < 2,400 KB guardrail
    App.state = stB;
    App.saveToStorage(true);
    const raw5y = env.localStorage.getItem(STORAGE_KEY);
    assert(typeof raw5y === 'string' && raw5y.length > 1000, '5-year serialized payload missing');
    const sizeKB = Buffer.byteLength(raw5y, 'utf8') / 1024;
    assert(sizeKB < 2400, `5-year campaign save size ${sizeKB.toFixed(1)} KB exceeds 2400 KB guardrail`);

    // Verify clean round-trip via App.loadFromStorage()
    const reloaded = App.loadFromStorage();
    assert(Boolean(reloaded && reloaded.geoMap && reloaded.geoMap.seed === stB.geoMap.seed),
      '5-year campaign save must reload cleanly with identical geoMap.seed');

    if (tmpSavePath) {
      fs.writeFileSync(tmpSavePath, raw5y, 'utf8');
    }
    return { sizeKB };
  } finally {
    env.destroy();
  }
}

function buildTier4Runner() {
  return {
    async run(options = {}) {
      const filter = options.filter ? String(options.filter) : '';
      const filterLower = filter.toLowerCase();
      const onResult = typeof options.onResult === 'function' ? options.onResult : null;

      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'govsim-e2e-t4-'));
      const tmpSavePath = path.join(tmpDir, 'five_year_save.json');

      try {
        const vmSuite = createSuite(4);
        vmSuite.test(
          'T4-S6A',
          'Multi-year strategic campaign (3y HQ-only vs staffed regional offices + anti-exploit + 5y save < 2400 KB)',
          async () => {
            await runFiveYearCampaignAndSerialize(tmpSavePath);
          }
        );

        const vmResults = await vmSuite.run({ filter, onResult });

        // Determine if any browser scenarios match the filter
        const shouldRunBrowser = !filterLower || BROWSER_SCENARIO_IDS.some((id) => {
          // Match loosely so substring filters against scenario names also pass through to tier4_browser.py
          return id.toLowerCase().includes(filterLower) || !filterLower.startsWith('t4-s6a');
        });

        // If user filtered specifically for T4-S6B without running T4-S6A, best-effort generate the 5y save artifact
        if (shouldRunBrowser && vmResults.length === 0 && (!filterLower || 't4-s6b'.includes(filterLower) || filterLower.includes('5-year'))) {
          try {
            await runFiveYearCampaignAndSerialize(tmpSavePath);
          } catch (_) {
            // T4-S6B will report cleanly if T4-S6A prerequisites are not yet implemented
          }
        }

        let browserResults = [];
        if (shouldRunBrowser) {
          const extraArgs = fs.existsSync(tmpSavePath) ? ['--five-year-save', tmpSavePath] : [];
          const bw = await runBrowserSuite(path.join(E2E_DIR, 'tier4_browser.py'), {
            filter: filter || undefined,
            extraArgs,
            tier: 4,
            timeoutMs: 180_000,
            fallbackId: 'T4-BROWSER',
            fallbackName: 'Tier 4 Playwright browser suite'
          });
          browserResults = bw.results || [];
          if (onResult) {
            for (const r of browserResults) onResult(r);
          }
        }

        // Order consistently: S1..S5, S6A, S6B
        const orderKey = (id) => {
          const idx = ['T4-S1', 'T4-S2', 'T4-S3', 'T4-S4', 'T4-S5', 'T4-S6A', 'T4-S6B'].indexOf(id);
          return idx === -1 ? 99 : idx;
        };
        const combined = [...browserResults, ...vmResults];
        combined.sort((a, b) => orderKey(a.id) - orderKey(b.id));
        return combined;
      } finally {
        try {
          fs.rmSync(tmpDir, { recursive: true, force: true });
        } catch (_) {
          // ignore cleanup failure
        }
      }
    }
  };
}

module.exports = { buildTier4Runner };
