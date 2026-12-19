'use strict';

const fs = require('fs');
const path = require('path');
const {
  ROOT,
  SIM_DIR,
  SAVES_DIR,
  STORAGE_KEY,
  STALE_FISCAL_REGEX,
  FIELD_DOMAINS,
  MODERATE_DOMAINS,
  HQ_DOMAINS,
  assert,
  assertEqual,
  assertRange,
  assertIncludes,
  assertNotIncludes,
  assertFinite,
  assertNoNaN,
  normalizeFieldSensitivityEntry,
  loadAppInVm,
  createSuite,
  advanceDays,
  pickRemoteZone
} = require('./helpers');

function buildTier1Suite() {
  const suite = createSuite(1);

  /* =========================================================
     Area A: Fiscal-Year Staff Realistic Wages & UI/Chart Consistency (F1, F2)
     ========================================================= */

  suite.test('T1-F1-1', 'Fiscal staff base monthly wages are realistic (16/24 万円/月) across all 4 tiers', async () => {
    const env = await loadAppInVm();
    try {
      const { Models, Sim, Juris } = env.GovSim;
      assert(Models.FISCAL_TYPES && Models.FISCAL_TYPES.part_time && Models.FISCAL_TYPES.full_time,
        'Models.FISCAL_TYPES must define part_time and full_time');
      assertEqual(Models.FISCAL_TYPES.part_time.baseMonthlyWage, 16, 'part_time.baseMonthlyWage');
      assertEqual(Models.FISCAL_TYPES.full_time.baseMonthlyWage, 24, 'full_time.baseMonthlyWage');
      assertEqual(Models.FISCAL_TYPES.part_time.welfareRate, 0.10, 'part_time.welfareRate');
      assertEqual(Models.FISCAL_TYPES.full_time.welfareRate, 0.14, 'full_time.welfareRate');

      const st = Sim.createNewGameState({ selectedTier: 'municipality', difficulty: 'normal', randomizeStart: false });
      for (const tier of ['ministry', 'prefecture', 'municipality', 'agency']) {
        const org = Juris.getOrgByTier(st, tier);
        assert(Boolean(org), `Org for tier ${tier} must exist`);
        org.hrPolicy.salaryIndex = 100;
        const partWage = Models.getFiscalStaffMonthlyWageFor(org, 'part_time');
        const fullWage = Models.getFiscalStaffMonthlyWageFor(org, 'full_time');
        const defaultWage = Models.getFiscalStaffMonthlyWage(org);
        assertEqual(partWage, 16, `${tier} part_time monthly wage at salaryIndex=100`);
        assertEqual(fullWage, 24, `${tier} full_time monthly wage at salaryIndex=100`);
        assertEqual(defaultWage, 16, `${tier} default getFiscalStaffMonthlyWage`);
      }
    } finally {
      env.destroy();
    }
  });

  suite.test('T1-F1-2', 'Fiscal staff monthly wages scale proportionally with org.hrPolicy.salaryIndex', async () => {
    const env = await loadAppInVm();
    try {
      const { Models, Sim, Juris } = env.GovSim;
      const st = Sim.createNewGameState({ selectedTier: 'municipality', difficulty: 'normal', randomizeStart: false });
      const org = Juris.getOrgByTier(st, 'municipality');

      org.hrPolicy.salaryIndex = 125;
      assertEqual(Models.getFiscalStaffMonthlyWageFor(org, 'part_time'), 20, 'part_time wage at salaryIndex=125');
      assertEqual(Models.getFiscalStaffMonthlyWageFor(org, 'full_time'), 30, 'full_time wage at salaryIndex=125');

      org.hrPolicy.salaryIndex = 75;
      assertEqual(Models.getFiscalStaffMonthlyWageFor(org, 'part_time'), 12, 'part_time wage at salaryIndex=75');
      assertEqual(Models.getFiscalStaffMonthlyWageFor(org, 'full_time'), 18, 'full_time wage at salaryIndex=75');
    } finally {
      env.destroy();
    }
  });

  suite.test('T1-F1-3', 'Hiring fiscal staff deducts hireFee >= 5, increases fiscalStaffCost and statutory welfare', async () => {
    const env = await loadAppInVm();
    try {
      const { Models, Sim, Juris } = env.GovSim;
      const st = Sim.createNewGameState({ selectedTier: 'municipality', difficulty: 'normal', randomizeStart: false });
      const org = Juris.getOrgByTier(st, 'municipality');
      org.hrPolicy.salaryIndex = 100;
      org.fiscalStaff = [];
      Sim.recalculateOrg(st, org);

      const fund0 = org.finance.fund;
      const fin0 = Sim.computeMonthlyFinance(st, org);

      const r1 = Models.hireFiscalStaffAction(st, org, 'civil_reg', 3, 'E2E test part_time', { fiscalType: 'part_time' });
      assert(r1 && r1.ok, `Hiring 3 part_time should succeed: ${r1 && r1.error}`);
      assert(r1.hireFee >= 5, `hireFee must be >= 5, got ${r1.hireFee}`);
      assertEqual(r1.wage, 16, 'Returned part_time wage');

      const r2 = Models.hireFiscalStaffAction(st, org, 'civil_reg', 2, 'E2E test full_time', { fiscalType: 'full_time' });
      assert(r2 && r2.ok, `Hiring 2 full_time should succeed: ${r2 && r2.error}`);
      assert(r2.hireFee >= 5, `hireFee must be >= 5, got ${r2.hireFee}`);
      assertEqual(r2.wage, 24, 'Returned full_time wage');

      assertEqual(org.finance.fund, fund0 - r1.hireFee - r2.hireFee, 'Fund deducted by exact hireFees');

      const fin1 = Sim.computeMonthlyFinance(st, org);
      const expectedWageDelta = 3 * 16 + 2 * 24;
      const expectedWelfareDelta = 3 * Math.round(16 * 0.10) + 2 * Math.round(24 * 0.14);

      assertEqual(fin1.fiscalStaffCost - fin0.fiscalStaffCost, expectedWageDelta,
        'Monthly fiscalStaffCost delta matches 3*16 + 2*24');
      assert(fin1.welfareTotal > fin0.welfareTotal,
        `Statutory welfare must increase after hiring fiscal staff (${fin0.welfareTotal} -> ${fin1.welfareTotal})`);
      assertEqual(fin1.welfareTotal - fin0.welfareTotal, expectedWelfareDelta,
        'Statutory welfare delta matches welfareRate (0.10 / 0.14)');
    } finally {
      env.destroy();
    }
  });

  suite.test('T1-F2-1', 'Unified FISCAL_TYPES.outputMult (0.60 / 0.85) drives simulation capacity ratio', async () => {
    const env = await loadAppInVm();
    try {
      const { Models, Sim, Juris } = env.GovSim;
      assertEqual(Models.FISCAL_TYPES.part_time.outputMult, 0.60, 'FISCAL_TYPES.part_time.outputMult');
      assertEqual(Models.FISCAL_TYPES.full_time.outputMult, 0.85, 'FISCAL_TYPES.full_time.outputMult');

      const stA = Sim.createNewGameState({ selectedTier: 'municipality', difficulty: 'normal', randomizeStart: false });
      const stB = JSON.parse(JSON.stringify(stA));
      const orgA = Juris.getOrgByTier(stA, 'municipality');
      const orgB = Juris.getOrgByTier(stB, 'municipality');
      orgA.fiscalStaff = [];
      orgB.fiscalStaff = [];

      const targetUnitA = orgA.units.find((u) => Array.isArray(u.domains) && u.domains.includes('civil_reg') && !u.isEnterprise);
      const targetUnitB = orgB.units.find((u) => u.id === targetUnitA.id);
      assert(Boolean(targetUnitA && targetUnitB), 'Matching civil_reg general-account units must exist');

      const rA = Models.hireFiscalStaffAction(stA, orgA, 'civil_reg', 3, 'T1-F2-1 part', { fiscalType: 'part_time', unitId: targetUnitA.id });
      const rB = Models.hireFiscalStaffAction(stB, orgB, 'civil_reg', 3, 'T1-F2-1 full', { fiscalType: 'full_time', unitId: targetUnitB.id });
      assert(rA.ok && rB.ok, 'Both hires must succeed');

      Sim.recalculateOrg(stA, orgA);
      Sim.recalculateOrg(stB, orgB);

      const partOut = orgA.domainStats.civil_reg.fiscalOutput;
      const fullOut = orgB.domainStats.civil_reg.fiscalOutput;
      assert(partOut > 0 && fullOut > 0, `Both fiscalOutput must be > 0 (part=${partOut}, full=${fullOut})`);
      assert(fullOut > partOut, `full_time fiscalOutput (${fullOut}) must exceed part_time (${partOut})`);

      const actualRatio = fullOut / partOut;
      const expectedRatio = 0.85 / 0.60;
      assertRange(actualRatio, expectedRatio - 0.08, expectedRatio + 0.08,
        `full_time/part_time fiscalOutput ratio (${actualRatio.toFixed(3)} vs ${expectedRatio.toFixed(3)})`);
    } finally {
      env.destroy();
    }
  });

  suite.test('T1-F2-2', 'UI & Chart fiscal displays match realistic wages with zero stale percentage strings', async () => {
    const env = await loadAppInVm();
    try {
      const { Models, Sim, Juris, Charts, UI, UIPanes, App } = env.GovSim;
      const st = Sim.createNewGameState({ selectedTier: 'municipality', difficulty: 'normal', randomizeStart: false });
      const org = Juris.getOrgByTier(st, 'municipality');
      org.hrPolicy.salaryIndex = 100;
      App.state = st;

      const r1 = Models.hireFiscalStaffAction(st, org, 'civil_reg', 1, 'UI check', { fiscalType: 'part_time' });
      const r2 = Models.hireFiscalStaffAction(st, org, 'civil_reg', 1, 'UI check', { fiscalType: 'full_time' });
      assert(r1.ok && r2.ok, 'Hires for UI check must succeed');
      Sim.recalculateOrg(st, org);

      // Render HR fiscal sub-tab
      UI.uiState.hrSubTab = 'fiscal';
      UI.openWindow(App, 'hr');
      const hrHtml = env.elMap['body-win_hr'].innerHTML || '';
      assert(hrHtml.length > 100, 'HR fiscal tab HTML must render');
      assert(hrHtml.includes('16万円') || hrHtml.includes('16万'), 'HR fiscal tab must show 16万円 wage');
      assert(hrHtml.includes('24万円') || hrHtml.includes('24万'), 'HR fiscal tab must show 24万円 wage');
      assert(!STALE_FISCAL_REGEX.test(hrHtml), `HR fiscal HTML contains stale fiscal string: ${hrHtml.match(STALE_FISCAL_REGEX)}`);

      // Render Demand breakdown panel
      const demandHtml = UIPanes.renderDemandBreakdownPanel(st, org, 'civil_reg') || '';
      assert(demandHtml.length > 100, 'Demand breakdown HTML must render');
      assert(!STALE_FISCAL_REGEX.test(demandHtml), `Demand breakdown HTML contains stale fiscal string: ${demandHtml.match(STALE_FISCAL_REGEX)}`);

      // Render Org window dossier for unit containing hired fiscal staff
      const hiredUnitId = org.fiscalStaff[0].unitId;
      UI.uiState.selectedUnitId = hiredUnitId;
      UI.openWindow(App, 'org');
      const orgHtml = env.elMap['body-win_org'].innerHTML || '';
      assert(!STALE_FISCAL_REGEX.test(orgHtml), `Org dossier HTML contains stale fiscal string: ${orgHtml.match(STALE_FISCAL_REGEX)}`);

      // Render Budget donut chart
      const budgetHtml = Charts.renderBudgetBreakdownHtml(st, org) || '';
      assertIncludes(budgetHtml, '会計年度任用職員報酬', 'Budget chart must include fiscal staff slice');
      assertIncludes(budgetHtml, '定員外', 'Budget chart fiscal slice must note 定員外');
      assert(!STALE_FISCAL_REGEX.test(budgetHtml), 'Budget chart HTML must not contain stale fiscal strings');

      // Source-level check across fiscal-relevant JS files (precise regex avoids false positives)
      for (const rel of ['js/models-fiscal.js', 'js/ui.js', 'js/ui-demand.js', 'js/charts.js', 'js/main.js']) {
        const src = fs.readFileSync(path.join(SIM_DIR, rel), 'utf8');
        const match = src.match(STALE_FISCAL_REGEX);
        assert(!match, `${rel} contains stale fiscal string: ${match && match[0]}`);
      }
    } finally {
      env.destroy();
    }
  });

  /* =========================================================
     Area B: 3-Scale Procedural Map & Demand Model (F3, F4, F9)
     ========================================================= */

  suite.test('T1-M1', 'GeoMap deterministic PRNG and seeded world map generation', async () => {
    const env = await loadAppInVm();
    try {
      const { GeoMap } = env.GovSim;
      assert(Boolean(GeoMap), 'GovSim.GeoMap must be loaded (models-map.js)');
      assert(typeof GeoMap.createPRNG === 'function', 'GeoMap.createPRNG must be a function');
      assert(typeof GeoMap.generateWorldMap === 'function', 'GeoMap.generateWorldMap must be a function');

      const rng1 = GeoMap.createPRNG(424242);
      const rng2 = GeoMap.createPRNG(424242);
      for (let i = 0; i < 20; i++) {
        const a = rng1();
        const b = rng2();
        assertRange(a, 0, 1 - 1e-12, `PRNG sample ${i}`);
        assertEqual(a, b, `PRNG determinism at step ${i}`);
      }

      const map1 = GeoMap.generateWorldMap(424242);
      const map2 = GeoMap.generateWorldMap(424242);
      const mapOther = GeoMap.generateWorldMap(999999);

      assertEqual(JSON.stringify(map1), JSON.stringify(map2), 'Same seed must yield identical geoMap');
      assert(JSON.stringify(map1) !== JSON.stringify(mapOther), 'Different seeds must produce distinct geoMaps');
    } finally {
      env.destroy();
    }
  });

  suite.test('T1-M2', '3-scale map structural invariants: zone/block counts, HQ, integer points, connected graph', async () => {
    const env = await loadAppInVm();
    try {
      const { GeoMap } = env.GovSim;
      assert(Boolean(GeoMap), 'GovSim.GeoMap must be loaded');
      const geoMap = GeoMap.generateWorldMap(12345);
      assert(geoMap && geoMap.national && geoMap.prefecture && geoMap.municipality,
        'geoMap must contain national, prefecture, and municipality layers');

      const expected = {
        national: { minZ: 16, maxZ: 20, minB: 6, maxB: 8 },
        prefecture: { minZ: 8, maxZ: 12, minB: 4, maxB: 5 },
        municipality: { minZ: 6, maxZ: 9, minB: 3, maxB: 4 }
      };

      const intPointsRe = /^-?\d+,-?\d+(\s+-?\d+,-?\d+){2,}$/;

      for (const [scale, spec] of Object.entries(expected)) {
        const layer = geoMap[scale];
        assertEqual(layer.scale, scale, `${scale}.scale`);
        assertEqual(layer.viewBox, '0 0 800 560', `${scale}.viewBox`);
        assert(Array.isArray(layer.blocks), `${scale}.blocks must be an array`);
        assert(Array.isArray(layer.zones), `${scale}.zones must be an array`);
        assertRange(layer.blocks.length, spec.minB, spec.maxB, `${scale} block count`);
        assertRange(layer.zones.length, spec.minZ, spec.maxZ, `${scale} zone count`);

        const zoneById = new Map(layer.zones.map((z) => [z.id, z]));
        assertEqual(zoneById.size, layer.zones.length, `${scale} zone IDs must be unique`);

        const hqs = layer.zones.filter((z) => z.isHq);
        assertEqual(hqs.length, 1, `${scale} must have exactly 1 HQ zone`);
        assertEqual(hqs[0].distanceFromHq, 0, `${scale} HQ distanceFromHq must be 0`);

        for (const z of layer.zones) {
          assert(typeof z.name === 'string' && z.name.length > 0, `${scale}.${z.id} must have name`);
          assertRange(z.cx, 0, 800, `${scale}.${z.id}.cx`);
          assertRange(z.cy, 0, 560, `${scale}.${z.id}.cy`);
          assert(typeof z.points === 'string' && intPointsRe.test(z.points.trim()),
            `${scale}.${z.id}.points must be integer SVG polygon points, got ${JSON.stringify(z.points)}`);
          assert(typeof z.distanceFromHq === 'number' && z.distanceFromHq >= 0, `${scale}.${z.id}.distanceFromHq >= 0`);
          assert(Array.isArray(z.neighbors) && z.neighbors.length > 0, `${scale}.${z.id} must have >=1 neighbor`);
          for (const nbId of z.neighbors) {
            const nb = zoneById.get(nbId);
            assert(Boolean(nb), `${scale}.${z.id} references valid neighbor ${nbId}`);
            assert(nb.neighbors.includes(z.id), `${scale} neighbor relation ${z.id} <-> ${nbId} must be symmetric`);
          }
        }

        // BFS connectivity from HQ
        const visited = new Set([hqs[0].id]);
        const queue = [hqs[0].id];
        while (queue.length > 0) {
          const cur = zoneById.get(queue.shift());
          for (const nbId of cur.neighbors) {
            if (!visited.has(nbId)) {
              visited.add(nbId);
              queue.push(nbId);
            }
          }
        }
        assertEqual(visited.size, layer.zones.length, `${scale} map graph must be fully connected from HQ`);
      }
    } finally {
      env.destroy();
    }
  });

  suite.test('T1-M3', 'Zipf population, demographic/terrain traits & player org name sync', async () => {
    const env = await loadAppInVm();
    try {
      const { GeoMap, Sim, Juris } = env.GovSim;
      assert(Boolean(GeoMap), 'GovSim.GeoMap must be loaded');
      const st = Sim.createNewGameState({ selectedTier: 'municipality', difficulty: 'normal', randomizeStart: false });
      const geoMap = GeoMap.ensureMapState(st);
      assert(Boolean(geoMap), 'ensureMapState must return geoMap');

      for (const scale of ['national', 'prefecture', 'municipality']) {
        const layer = geoMap[scale];
        const pops = layer.zones.map((z) => z.population);
        for (const z of layer.zones) {
          assert(typeof z.population === 'number' && z.population > 0, `${scale}.${z.id} population > 0`);
          assertRange(z.agingPct, 10, 65, `${scale}.${z.id} agingPct`);
          assert(typeof z.disasterRisk === 'number' && z.disasterRisk >= 0, `${scale}.${z.id} disasterRisk >= 0`);
          assert(typeof z.terrain === 'string' && z.terrain.length > 0, `${scale}.${z.id} terrain`);
        }
        const maxPop = Math.max(...pops);
        const minPop = Math.min(...pops);
        assert(maxPop > 2 * minPop, `${scale} population must be Zipf-skewed (max=${maxPop}, min=${minPop})`);
      }

      // Check player org name synchronization
      const prefOrg = Juris.getOrgByTier(st, 'prefecture');
      const muniOrg = Juris.getOrgByTier(st, 'municipality');
      const playerPrefZone = geoMap.national.zones.find((z) => z.isPlayerPrefecture);
      const playerMuniZone = geoMap.prefecture.zones.find((z) => z.isPlayerMunicipality);
      assert(Boolean(playerPrefZone), 'national layer must flag an isPlayerPrefecture zone');
      assert(Boolean(playerMuniZone), 'prefecture layer must flag an isPlayerMunicipality zone');

      // Base stem check (e.g. あおば県庁 -> あおば県 / あおば県庁, ひばりヶ丘市役所 -> ひばりヶ丘市 / ひばりヶ丘市役所)
      const prefStem = prefOrg.name.replace(/庁$/, '');
      const muniStem = muniOrg.name.replace(/役所$/, '');
      assert(playerPrefZone.name.includes(prefStem) || prefOrg.name.includes(playerPrefZone.name),
        `isPlayerPrefecture zone name (${playerPrefZone.name}) must sync with prefecture org (${prefOrg.name})`);
      assert(playerMuniZone.name.includes(muniStem) || muniOrg.name.includes(playerMuniZone.name),
        `isPlayerMunicipality zone name (${playerMuniZone.name}) must sync with municipality org (${muniOrg.name})`);
    } finally {
      env.destroy();
    }
  });

  suite.test('T1-M4', 'Per-zone 17-domain demand allocation across municipality, prefecture & ministry', async () => {
    const env = await loadAppInVm();
    try {
      const { Data, GeoMap, Sim, Juris } = env.GovSim;
      assert(Boolean(GeoMap), 'GovSim.GeoMap must be loaded');
      assert(typeof GeoMap.computeZoneDemands === 'function', 'GeoMap.computeZoneDemands must exist');

      const st = Sim.createNewGameState({ selectedTier: 'municipality', difficulty: 'normal', randomizeStart: false });
      const domainIds = Data.DOMAINS.map((d) => d.id);
      assertEqual(domainIds.length, 17, 'Data.DOMAINS must have 17 entries');

      for (const tier of ['municipality', 'prefecture', 'ministry']) {
        const org = Juris.getOrgByTier(st, tier);
        const layer = GeoMap.getMapLayerForOrg(st, org);
        assert(Boolean(layer && layer.zones), `getMapLayerForOrg must return layer for ${tier}`);
        const zd = GeoMap.computeZoneDemands(layer, org);
        assert(zd && typeof zd === 'object', `computeZoneDemands must return map for ${tier}`);

        for (const z of layer.zones) {
          const entry = zd[z.id];
          assert(Boolean(entry), `${tier} computeZoneDemands missing zone ${z.id}`);
          assert(entry.totalDemand > 0, `${tier}.${z.id} totalDemand must be > 0, got ${entry.totalDemand}`);
          assert(entry.domains && typeof entry.domains === 'object', `${tier}.${z.id} domains map required`);
          for (const dId of domainIds) {
            assertFinite(entry.domains[dId], `${tier}.${z.id}.domains.${dId}`);
            assert(entry.domains[dId] >= 0, `${tier}.${z.id}.domains.${dId} >= 0`);
          }
          assert(Array.isArray(entry.topDomains) && entry.topDomains.length > 0,
            `${tier}.${z.id}.topDomains must be non-empty`);
          for (let i = 1; i < entry.topDomains.length; i++) {
            const prevVal = typeof entry.topDomains[i - 1] === 'object'
              ? (entry.topDomains[i - 1].demand ?? entry.topDomains[i - 1].value ?? entry.domains[entry.topDomains[i - 1].id])
              : entry.domains[entry.topDomains[i - 1]];
            const curVal = typeof entry.topDomains[i] === 'object'
              ? (entry.topDomains[i].demand ?? entry.topDomains[i].value ?? entry.domains[entry.topDomains[i].id])
              : entry.domains[entry.topDomains[i]];
            assert(prevVal >= curVal - 1e-6, `${tier}.${z.id}.topDomains must be sorted descending`);
          }
        }
      }
    } finally {
      env.destroy();
    }
  });

  suite.test('T1-M5', 'Map UI window, dock launcher, Contract 3 data-* hooks, scrollSelectors & throttling', async () => {
    const env = await loadAppInVm();
    try {
      const { UI, UIPanes, Sim, Juris, App } = env.GovSim;
      assert(Boolean(UIPanes && typeof UIPanes.renderMapWindowBody === 'function'),
        'GovSim.UIPanes.renderMapWindowBody must be registered (ui-map.js)');

      const st = Sim.createNewGameState({ selectedTier: 'municipality', difficulty: 'normal', randomizeStart: false });
      const org = Juris.getOrgByTier(st, 'municipality');
      App.state = st;
      UI.renderChrome(App);

      const navHtml = (env.elMap['slg-nav-rail'] && env.elMap['slg-nav-rail'].innerHTML) || '';
      assertIncludes(navHtml, 'data-nav="map"', 'Left Nav Rail must contain map button (data-nav="map")');

      const win = UI.openWindow(App, 'map');
      assert(Boolean(win), 'UI.openWindow(App, "map") must return map descriptor');
      assertIncludes(win.title, '行政地図', `Map title expected to include 行政地図, got ${win.title}`);

      const mapHtml = UIPanes.renderMapWindowBody(st, org, UI.uiState) || '';
      assertIncludes(mapHtml, 'seamless-map-fallback', 'Map fallback HTML must render');
      for (const hook of [
        'data-action="map-set-scale"',
        'data-action="map-set-layer"',
        'data-map-domain-filter',
        'data-action="map-zoom"',
        'data-action="map-regenerate"',
        'data-action="map-select-region"'
      ]) {
        assertIncludes(mapHtml, hook, `Map window HTML must expose Contract 3 hook ${hook}`);
      }

      // Check Contract 3 scrollSelectors & tick throttling in ui.js
      const uiSrc = fs.readFileSync(path.join(SIM_DIR, 'js/ui.js'), 'utf8');
      assertIncludes(uiSrc, '.map-inspector-scroll', 'ui.js scrollSelectors must register .map-inspector-scroll');
      assertIncludes(uiSrc, '.map-zone-list', 'ui.js scrollSelectors must register .map-zone-list');
      assert(/win\.type\s*===\s*['"]map['"]/.test(uiSrc), 'ui.js must handle/throttle map window');
    } finally {
      env.destroy();
    }
  });

  /* =========================================================
     Area C: Regional Offices & Spatial Coverage Engine (F5, F6, F7)
     ========================================================= */

  suite.test('T1-R1', 'GeoMap.FIELD_SENSITIVITY classifies all 17 domains (9 field, 3 moderate, 5 hq)', async () => {
    const env = await loadAppInVm();
    try {
      const { GeoMap } = env.GovSim;
      assert(Boolean(GeoMap && GeoMap.FIELD_SENSITIVITY), 'GeoMap.FIELD_SENSITIVITY must be defined');
      const keys = Object.keys(GeoMap.FIELD_SENSITIVITY);
      assertEqual(keys.length, 17, 'FIELD_SENSITIVITY must cover all 17 domains');

      for (const dId of FIELD_DOMAINS) {
        const norm = normalizeFieldSensitivityEntry(GeoMap.FIELD_SENSITIVITY[dId]);
        assertEqual(norm.category, 'field', `Domain ${dId} category`);
        if (norm.weight !== undefined) assertEqual(norm.weight, 1.0, `Domain ${dId} weight`);
      }
      for (const dId of MODERATE_DOMAINS) {
        const norm = normalizeFieldSensitivityEntry(GeoMap.FIELD_SENSITIVITY[dId]);
        assertEqual(norm.category, 'moderate', `Domain ${dId} category`);
        if (norm.weight !== undefined) assertEqual(norm.weight, 0.45, `Domain ${dId} weight`);
      }
      for (const dId of HQ_DOMAINS) {
        const norm = normalizeFieldSensitivityEntry(GeoMap.FIELD_SENSITIVITY[dId]);
        assertEqual(norm.category, 'hq', `Domain ${dId} category`);
        if (norm.weight !== undefined) assertEqual(norm.weight, 0.0, `Domain ${dId} weight`);
      }
    } finally {
      env.destroy();
    }
  });

  suite.test('T1-R2', 'HQ-only deployment causes field distance decay while HQ-category domains stay 1.00', async () => {
    const env = await loadAppInVm();
    try {
      const { GeoMap, Sim, Juris } = env.GovSim;
      assert(Boolean(GeoMap), 'GovSim.GeoMap must be loaded');
      const st = Sim.createNewGameState({ selectedTier: 'municipality', difficulty: 'normal', randomizeStart: false });
      const org = Juris.getOrgByTier(st, 'municipality');
      Sim.recalculateOrg(st, org);

      const sp = org.spatialSummary;
      assert(Boolean(sp && sp.domainSpatialMult), 'org.spatialSummary.domainSpatialMult must be computed');
      assert(sp.uncoveredZoneCount > 0, `Fresh HQ-only municipality should have uncovered zones, got ${sp.uncoveredZoneCount}`);
      assertRange(sp.regionalNeglectPenalty, 0, 0.035, 'regionalNeglectPenalty in [0, 0.035]');

      for (const dId of HQ_DOMAINS) {
        const mult = sp.domainSpatialMult[dId];
        assertRange(mult, 0.999999, 1.000001, `HQ-category domain ${dId} spatial mult must be 1.00`);
      }

      let decayedFieldCount = 0;
      for (const dId of FIELD_DOMAINS) {
        const mult = sp.domainSpatialMult[dId];
        assertRange(mult, 0.80, 1.08, `Field domain ${dId} spatial mult bounds`);
        if (mult < 1.0) decayedFieldCount++;
      }
      assert(decayedFieldCount >= 7, `Expected field domains to decay under HQ-only deployment, only ${decayedFieldCount}/9 < 1.0`);
    } finally {
      env.destroy();
    }
  });

  suite.test('T1-R3', 'Staffed regional office lifts coverage, cuts uncovered zones & boosts field spatial mult', async () => {
    const env = await loadAppInVm();
    try {
      const { GeoMap, Models, Sim, Juris } = env.GovSim;
      assert(Boolean(GeoMap), 'GovSim.GeoMap must be loaded');
      const st = Sim.createNewGameState({ selectedTier: 'municipality', difficulty: 'normal', randomizeStart: false });
      const org = Juris.getOrgByTier(st, 'municipality');
      Sim.recalculateOrg(st, org);

      const before = JSON.parse(JSON.stringify(org.spatialSummary));
      const layer = GeoMap.getMapLayerForOrg(st, org);
      const remoteZone = pickRemoteZone(layer, before);

      const preset = GeoMap.suggestRegionalOfficePreset(org, remoteZone);
      assert(Boolean(preset && preset.regionId === remoteZone.id && preset.isRegionalOffice === true),
        'suggestRegionalOfficePreset must return valid preset for remote zone');

      const createdOffice = Models.createUnitAction(st, org, {
        parentId: preset.parentId || org.rootUnitId,
        name: preset.name,
        unitType: preset.unitType || '所・支所・事務所',
        quota: 4,
        domains: ['disaster', 'infra_urban', 'civil_reg'],
        regionId: remoteZone.id,
        isRegionalOffice: true
      });
      assert(createdOffice && createdOffice.ok, `Creating regional office failed: ${createdOffice && createdOffice.error}`);
      const officeUnit = createdOffice.unit || org.units.find((u) => u.regionId === remoteZone.id && u.name === preset.name);
      assert(Boolean(officeUnit), 'Created regional office unit must exist in org.units');

      // Create a child operational section without explicit regionId -> must inherit office's regionId
      const createdChild = Models.createUnitAction(st, org, {
        parentId: officeUnit.id,
        name: `${remoteZone.name}防災土木係`,
        unitType: '係',
        quota: 6,
        domains: ['disaster', 'infra_urban']
      });
      assert(createdChild && createdChild.ok, `Creating child section failed: ${createdChild && createdChild.error}`);
      const childUnit = createdChild.unit || org.units.find((u) => u.parentId === officeUnit.id);
      assertEqual(GeoMap.getEffectiveRegionForUnit(org, childUnit.id), remoteZone.id,
        'Child unit must inherit ancestor regional office regionId');

      // Staff the child section with 5 regular staff
      for (let i = 0; i < 5; i++) {
        org.staff.push(Models.generateStaff(st, org, { unitId: childUnit.id, grade: 2 }));
      }
      Sim.recalculateOrg(st, org);

      const after = org.spatialSummary;
      assert(after.avgCoveragePct > before.avgCoveragePct,
        `avgCoveragePct must rise (${before.avgCoveragePct} -> ${after.avgCoveragePct})`);
      assert(after.uncoveredZoneCount < before.uncoveredZoneCount,
        `uncoveredZoneCount must drop (${before.uncoveredZoneCount} -> ${after.uncoveredZoneCount})`);
      assert(after.domainSpatialMult.disaster > before.domainSpatialMult.disaster,
        `disaster spatial mult must rise (${before.domainSpatialMult.disaster} -> ${after.domainSpatialMult.disaster})`);
    } finally {
      env.destroy();
    }
  });

  suite.test('T1-R4', 'Establishing a regional office increases monthly facility overhead (fiscal tradeoff)', async () => {
    const env = await loadAppInVm();
    try {
      const { GeoMap, Models, Sim, Juris } = env.GovSim;
      assert(Boolean(GeoMap), 'GovSim.GeoMap must be loaded');
      const st = Sim.createNewGameState({ selectedTier: 'municipality', difficulty: 'normal', randomizeStart: false });
      const org = Juris.getOrgByTier(st, 'municipality');
      Sim.recalculateOrg(st, org);

      const finBefore = Sim.computeMonthlyFinance(st, org);
      const layer = GeoMap.getMapLayerForOrg(st, org);
      const remoteZone = pickRemoteZone(layer, org.spatialSummary);
      const preset = GeoMap.suggestRegionalOfficePreset(org, remoteZone);

      const res = Models.createUnitAction(st, org, {
        parentId: preset.parentId || org.rootUnitId,
        name: preset.name,
        unitType: '所・支所・事務所',
        quota: 4,
        domains: preset.domains || ['civil_reg', 'disaster'],
        regionId: remoteZone.id,
        isRegionalOffice: true
      });
      assert(res && res.ok, `Creating regional office failed: ${res && res.error}`);
      Sim.recalculateOrg(st, org);

      const finAfter = Sim.computeMonthlyFinance(st, org);
      assert(finAfter.overheadTotal > finBefore.overheadTotal,
        `Regional office must add operating overhead (${finBefore.overheadTotal} -> ${finAfter.overheadTotal})`);
    } finally {
      env.destroy();
    }
  });

  suite.test('T1-R5', 'Regional office preset contract & preservation of existing template office names', async () => {
    const env = await loadAppInVm();
    try {
      const { GeoMap, Sim, Juris } = env.GovSim;
      assert(Boolean(GeoMap), 'GovSim.GeoMap must be loaded');
      const st = Sim.createNewGameState({ selectedTier: 'municipality', difficulty: 'normal', randomizeStart: false });
      const muni = Juris.getOrgByTier(st, 'municipality');
      const pref = Juris.getOrgByTier(st, 'prefecture');

      // Preserve Sec 8 existing template office names
      const muniNames = muni.units.map((u) => u.name);
      for (const reqName of ['福祉事務所', '保健所', '土木事務所']) {
        assertIncludes(muniNames, reqName, `Municipality must preserve template office ${reqName}`);
      }
      const prefNames = pref.units.map((u) => u.name);
      for (const reqName of ['中央保健所', '中央福祉事務所', '中央土木事務所']) {
        assertIncludes(prefNames, reqName, `Prefecture must preserve template office ${reqName}`);
      }

      // Check suggestRegionalOfficePreset shape across tiers
      const layer = GeoMap.getMapLayerForOrg(st, muni);
      const zone = layer.zones.find((z) => !z.isHq) || layer.zones[0];
      const preset = GeoMap.suggestRegionalOfficePreset(muni, zone);
      assert(typeof preset.name === 'string' && preset.name.length > 0, 'preset.name required');
      assertEqual(preset.unitType, '所・支所・事務所', 'preset.unitType');
      assert(typeof preset.parentId === 'string' && preset.parentId.length > 0, 'preset.parentId required');
      assert(Array.isArray(preset.domains) && preset.domains.length > 0, 'preset.domains non-empty');
      assertEqual(preset.regionId, zone.id, 'preset.regionId');
      assertEqual(preset.isRegionalOffice, true, 'preset.isRegionalOffice');
    } finally {
      env.destroy();
    }
  });

  /* =========================================================
     Area D: Persistence, Migration, Docs & Version (F8, F11)
     ========================================================= */

  suite.test('T1-P1', 'Round-trip App.saveToStorage & App.loadFromStorage strips derived caches and restores v1.4 state', async () => {
    const env = await loadAppInVm();
    try {
      const { GeoMap, Models, Sim, Juris, App } = env.GovSim;
      assert(Boolean(GeoMap), 'GovSim.GeoMap must be loaded');
      const st = Sim.createNewGameState({ selectedTier: 'municipality', difficulty: 'normal', randomizeStart: false });
      const org = Juris.getOrgByTier(st, 'municipality');
      const seedBefore = st.geoMap && st.geoMap.seed;
      assert(seedBefore !== undefined && seedBefore !== null, 'state.geoMap.seed must exist on new game');

      const layer = GeoMap.getMapLayerForOrg(st, org);
      const remoteZone = pickRemoteZone(layer, org.spatialSummary);
      const resOffice = Models.createUnitAction(st, org, {
        parentId: org.rootUnitId,
        name: '北地区総合支所',
        unitType: '所・支所・事務所',
        quota: 4,
        domains: ['civil_reg', 'disaster'],
        regionId: remoteZone.id,
        isRegionalOffice: true
      });
      assert(resOffice && resOffice.ok, 'Creating regional office for persistence test failed');
      const resHire = Models.hireFiscalStaffAction(st, org, 'civil_reg', 2, 'Persistence test', { fiscalType: 'full_time' });
      assert(resHire && resHire.ok, 'Hiring fiscal staff for persistence test failed');

      Sim.recalculateOrg(st, org);
      App.state = st;
      App.saveToStorage(true);

      const raw = env.localStorage.getItem(STORAGE_KEY);
      assert(typeof raw === 'string' && raw.length > 1000, 'saveToStorage must persist JSON string to localStorage');
      const parsed = JSON.parse(raw);
      assert(Boolean(parsed.geoMap && parsed.geoMap.seed === seedBefore), 'Serialized save must contain geoMap with seed');
      assert(parsed.mapRuntime === undefined, 'Serialized save must strip top-level mapRuntime');

      for (const savedOrg of parsed.organizations) {
        assert(savedOrg.spatialSummary === undefined, `${savedOrg.id} must strip spatialSummary`);
        assert(savedOrg.zoneDemands === undefined, `${savedOrg.id} must strip zoneDemands`);
        assert(savedOrg.mapRuntime === undefined, `${savedOrg.id} must strip mapRuntime`);
        assert(savedOrg.domainBreakdowns === undefined, `${savedOrg.id} must strip domainBreakdowns`);
        for (const u of savedOrg.units) {
          assert(u.agg === undefined, `unit ${u.id} must strip agg`);
          assert(u.diagnostics === undefined, `unit ${u.id} must strip diagnostics`);
        }
      }

      const loaded = App.loadFromStorage();
      assert(Boolean(loaded), 'App.loadFromStorage must return migrated state');
      assertEqual(loaded.geoMap.seed, seedBefore, 'Loaded geoMap.seed matches saved seed');
      const loadedMuni = Juris.getOrgByTier(loaded, 'municipality');
      const loadedOffice = loadedMuni.units.find((u) => u.name === '北地区総合支所');
      assert(Boolean(loadedOffice), 'Regional office must survive save/load');
      assertEqual(loadedOffice.regionId, remoteZone.id, 'Regional office regionId restored');
      assertEqual(loadedOffice.isRegionalOffice, true, 'Regional office isRegionalOffice restored');
      assertEqual(loadedMuni.fiscalStaff.length, 2, 'Hired fiscalStaff count restored');
    } finally {
      env.destroy();
    }
  });

  suite.test('T1-P2', 'Lazy GeoMap.ensureMapState regenerates missing state.geoMap on recalculateOrg & stepDay', async () => {
    const env = await loadAppInVm();
    try {
      const { GeoMap, Sim, Juris } = env.GovSim;
      assert(Boolean(GeoMap), 'GovSim.GeoMap must be loaded');
      const st = Sim.createNewGameState({ selectedTier: 'municipality', difficulty: 'normal', randomizeStart: false });
      const org = Juris.getOrgByTier(st, 'municipality');

      delete st.geoMap;
      Sim.recalculateOrg(st, org);
      assert(Boolean(st.geoMap && st.geoMap.national && st.geoMap.prefecture && st.geoMap.municipality),
        'Sim.recalculateOrg must lazily regenerate state.geoMap');

      delete st.geoMap;
      Sim.stepDay(st);
      assert(Boolean(st.geoMap && st.geoMap.national && st.geoMap.prefecture && st.geoMap.municipality),
        'Sim.stepDay must lazily regenerate state.geoMap');
    } finally {
      env.destroy();
    }
  });

  suite.test('T1-P3', 'Real legacy saves/autosave.json (v0.3.0) migrates cleanly with lazy geoMap & 30-day sim', async () => {
    const env = await loadAppInVm();
    try {
      const { GeoMap, Sim, App } = env.GovSim;
      assert(Boolean(GeoMap), 'GovSim.GeoMap must be loaded');
      const raw = fs.readFileSync(path.join(SAVES_DIR, 'autosave.json'), 'utf8');
      env.localStorage.setItem(STORAGE_KEY, raw);

      const loaded = App.loadFromStorage();
      assert(Boolean(loaded && Array.isArray(loaded.organizations) && loaded.organizations.length === 4),
        'v0.3.0 autosave.json must load and migrate cleanly');
      assert(Boolean(loaded.geoMap && loaded.geoMap.national && loaded.geoMap.prefecture && loaded.geoMap.municipality),
        'migrateLoadedState must lazily initialize geoMap on legacy v0.3.0 save');

      Sim.computeInterGovEffects(loaded);
      for (const o of loaded.organizations) {
        Sim.recalculateOrg(loaded, o, { forceSnapDemand: true });
      }
      advanceDays(env.GovSim, loaded, 30);

      for (const o of loaded.organizations) {
        assert(Boolean(o.spatialSummary), `Migrated org ${o.id} must have spatialSummary`);
        assertNoNaN(o.domainStats, `migrated.${o.id}.domainStats`);
        assertNoNaN(o.spatialSummary.domainSpatialMult, `migrated.${o.id}.domainSpatialMult`);
      }
    } finally {
      env.destroy();
    }
  });

  suite.test('T1-P4', 'Version v2.0.0 consistency, index.html script load order & zero-dependency hygiene', async () => {
    const env = await loadAppInVm();
    try {
      const { Sim } = env.GovSim;
      const st = Sim.createNewGameState({ selectedTier: 'municipality', difficulty: 'normal', randomizeStart: false });
      assertEqual(st.version, '2.0.0', 'createNewGameState().version must be 2.0.0');

      const indexHtml = fs.readFileSync(path.join(SIM_DIR, 'index.html'), 'utf8');
      assertIncludes(indexHtml, 'v2.0.0', 'index.html <title> must include v2.0.0');
      assertIncludes(indexHtml, 'id="slg-nav-rail"', 'index.html must include v2.0 Left Nav Rail');
      assertIncludes(indexHtml, 'id="seamless-map-host"', 'index.html must include v2.0 Seamless Map Host');
      assertNotIncludes(indexHtml, 'v1.3.0', 'index.html must not contain stale v1.3.0');

      const uiSrc = fs.readFileSync(path.join(SIM_DIR, 'js/ui.js'), 'utf8');
      assertIncludes(uiSrc, 'v2.0.0', 'ui.js brand-title must include v2.0.0');
      assertNotIncludes(uiSrc, '庁舎の系譜 v1.3.0', 'ui.js must not contain stale v1.3.0 brand-title');

      const cssSrc = fs.readFileSync(path.join(SIM_DIR, 'css/style.css'), 'utf8');
      assertIncludes(cssSrc.slice(0, 300), 'v2.0.0', 'style.css header must include v2.0.0');
      assertIncludes(cssSrc, 'pre-line', 'style.css .floating-tooltip must support white-space: pre-line');

      // Script load order
      const idxRecruit = env.scripts.indexOf('js/models-recruit.js');
      const idxMap = env.scripts.indexOf('js/models-map.js');
      const idxSim = env.scripts.indexOf('js/simulation.js');
      const idxUi = env.scripts.indexOf('js/ui.js');
      const idxUiMap = env.scripts.indexOf('js/ui-map.js');
      const idxMain = env.scripts.indexOf('js/main.js');
      assert(idxMap > idxRecruit && idxMap < idxSim,
        `js/models-map.js must load after models-recruit.js and before simulation.js (indices: ${idxRecruit}, ${idxMap}, ${idxSim})`);
      assert(idxUiMap > idxUi && idxUiMap < idxMain,
        `js/ui-map.js must load after ui.js and before main.js (indices: ${idxUi}, ${idxUiMap}, ${idxMain})`);

      // Zero ES module runtime hygiene (v2.0 PC .exe authorizes Canvas 2D for seamless LOD map)
      for (const s of env.scripts) {
        const code = fs.readFileSync(path.join(SIM_DIR, s), 'utf8');
        assert(!/^\s*(import|export)\s+/m.test(code), `${s} must not use ES module syntax`);
      }
      const uiMapCode = fs.readFileSync(path.join(SIM_DIR, 'js/ui-map.js'), 'utf8');
      assertIncludes(uiMapCode, "getContext('2d')", 'v2.0 ui-map.js must use Canvas 2D for 60fps seamless LOD rendering');
    } finally {
      env.destroy();
    }
  });

  suite.test('T1-P6', 'v2.0.0 Seamless 3-level nested world, foreign municipality comparison & save cache strip', async () => {
    const env = await loadAppInVm();
    try {
      const { Sim, GeoMap, Juris, App } = env.GovSim;
      const st = Sim.createNewGameState({ selectedTier: 'municipality', difficulty: 'normal', randomizeStart: false, mapSeed: 20260401 });
      const w = GeoMap.ensureSeamlessWorld(st);
      assert(Boolean(w) && w.prefectures.length >= 16 && w.municipalities.length >= 96 && w.districts.length >= 6,
        `Seamless world must build 3 continuous nested levels (prefs=${w.prefectures.length}, munis=${w.municipalities.length}, dists=${w.districts.length})`);
      const foreignMuni = w.municipalities.find((m) => !m.isPlayerPref);
      assert(Boolean(foreignMuni), 'Foreign municipality outside player prefecture must exist');
      const hit = GeoMap.hitTestSeamlessWorld(w, foreignMuni.worldCx, foreignMuni.worldCy, 'prefecture');
      assertEqual(hit && hit.id, foreignMuni.id, 'hitTestSeamlessWorld must hit foreign municipality');
      const muniOrg = Juris.getOrgByTier(st, 'municipality');
      const cmp = GeoMap.buildComparisonMetrics(st, muniOrg, w, foreignMuni);
      assert(Boolean(cmp && cmp.isForeign && cmp.popRatioPct > 0 && cmp.estAnnualBudget > 0),
        'buildComparisonMetrics must compute foreign vs player municipality comparison');
      App.state = st;
      App.saveToStorage(true);
      const raw = env.localStorage.getItem(STORAGE_KEY) || '';
      assertNotIncludes(raw, '"_seamless"', 'Serialized save must strip _seamless runtime geometry cache');
    } finally {
      env.destroy();
    }
  });

  suite.test('T1-P5', 'v1.4.0 documentation presence and completeness per AGENTS.md', async () => {
    const designPath = path.join(ROOT, 'docs/design-v1.4-map-regional-fiscal.md');
    assert(fs.existsSync(designPath), 'docs/design-v1.4-map-regional-fiscal.md must exist');
    const designDoc = fs.readFileSync(designPath, 'utf8');
    assert(Buffer.byteLength(designDoc, 'utf8') > 1500, 'docs/design-v1.4-map-regional-fiscal.md must be substantive (>1500B)');
    assert(designDoc.includes('会計年度任用職員'), 'Design doc must cover 会計年度任用職員');
    assert(designDoc.includes('国土全図') && designDoc.includes('県域図') && designDoc.includes('市町村域図'),
      'Design doc must cover all 3 map scales (国土全図, 県域図, 市町村域図)');
    assert(designDoc.includes('地方機関') || designDoc.includes('出先機関'), 'Design doc must cover regional offices');

    const gameDesign = fs.readFileSync(path.join(ROOT, 'docs/game-design.md'), 'utf8');
    assertIncludes(gameDesign, 'v1.4.0', 'docs/game-design.md must reference v1.4.0');
    assertIncludes(gameDesign, 'models-map.js', 'docs/game-design.md must list models-map.js');
    assertIncludes(gameDesign, 'ui-map.js', 'docs/game-design.md must list ui-map.js');

    const howToPlay = fs.readFileSync(path.join(ROOT, 'docs/how-to-play.md'), 'utf8');
    assertIncludes(howToPlay, 'v1.4.0', 'docs/how-to-play.md must reference v1.4.0');
    assert(howToPlay.includes('地図') && (howToPlay.includes('地方機関') || howToPlay.includes('出先機関')),
      'docs/how-to-play.md must guide players on map and regional offices');

    const docsReadme = fs.readFileSync(path.join(ROOT, 'docs/README.md'), 'utf8');
    assertIncludes(docsReadme, 'design-v1.4-map-regional-fiscal.md', 'docs/README.md must index v1.4 design doc');

    const rootReadme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
    assertIncludes(rootReadme, 'v1.4.0', 'README.md must be updated to v1.4.0');

    const handover = fs.readFileSync(path.join(ROOT, 'HANDOVER.md'), 'utf8');
    assertIncludes(handover, 'v1.4.0', 'HANDOVER.md must reflect v1.4.0');
  });

  return suite;
}

module.exports = { buildTier1Suite };
