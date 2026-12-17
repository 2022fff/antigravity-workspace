#!/usr/bin/env node
'use strict';

const fs = require('fs');
const vm = require('vm');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const SIM_DIR = path.join(ROOT, 'src/gov-org-sim');

let total = 0;
let fails = 0;

function check(cond, msg) {
  total++;
  if (cond) {
    console.log('OK   ' + msg);
  } else {
    fails++;
    console.error('FAIL ' + msg);
  }
}

function section(title) {
  console.log('\n=== ' + title + ' ===');
}

// Standalone VM loader: loads ONLY data.js, models.js, models-map.js
function loadGeoMapEnv(opts) {
  opts = opts || {};
  const ctx = { console, Math, Date, JSON };
  if (opts.omitWindow) {
    ctx.globalThis = ctx;
  } else {
    ctx.window = ctx;
    ctx.globalThis = ctx;
  }
  vm.createContext(ctx);
  const files = opts.files || ['js/data.js', 'js/models.js', 'js/models-map.js'];
  files.forEach((rel) => {
    const src = fs.readFileSync(path.join(SIM_DIR, rel), 'utf8');
    vm.runInContext(src, ctx, { filename: rel });
  });
  return ctx.GovSim;
}

function createMockState(GovSim, seedOverride) {
  const { Data, Models, GeoMap } = GovSim;
  const state = {
    seq: 100,
    startYear: 2025,
    date: { year: 2025, month: 4, day: 1 },
    activeEvents: [],
    organizations: []
  };
  Data.ORG_TEMPLATES.forEach((tpl) => {
    const org = Models.createOrganization(state, tpl, tpl.tier !== 'municipality', 'functional', { randomize: false });
    state.organizations.push(org);
  });
  if (seedOverride !== undefined) {
    GeoMap.ensureMapState(state, seedOverride);
  }
  return state;
}

function populateDomainStats(GovSim, org, dxFulfillment) {
  const { Data } = GovSim;
  org.domainStats = {};
  Data.DOMAINS.forEach((d, idx) => {
    const dem = 30 + ((idx * 17) % 95);
    org.domainStats[d.id] = {
      demand: dem,
      targetDemand: dem,
      fulfillment: d.id === 'digital_dx' ? (typeof dxFulfillment === 'number' ? dxFulfillment : 70) : 85
    };
  });
}

// =========================================================================
// Strict Polygon Geometry Validators
// =========================================================================
function parsePoints(pointsStr) {
  if (typeof pointsStr !== 'string') return null;
  if (!/^\d+,\d+( \d+,\d+){2,}$/.test(pointsStr)) return null;
  return pointsStr.split(' ').map((pair) => {
    const parts = pair.split(',');
    return [Number(parts[0]), Number(parts[1])];
  });
}

function shoelaceArea(poly) {
  let a2 = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    a2 += p[0] * q[1] - q[0] * p[1];
  }
  return a2 * 0.5;
}

function orient2d(a, b, c) {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}

function properSegmentsIntersect(a, b, c, d) {
  // Returns true only for proper interior crossing (shared endpoints/edges allowed)
  const o1 = orient2d(a, b, c);
  const o2 = orient2d(a, b, d);
  const o3 = orient2d(c, d, a);
  const o4 = orient2d(c, d, b);
  return ((o1 > 0 && o2 < 0) || (o1 < 0 && o2 > 0)) && ((o3 > 0 && o4 < 0) || (o3 < 0 && o4 > 0));
}

function pointOnSegment(p, a, b) {
  if (orient2d(a, b, p) !== 0) return false;
  return (
    p[0] >= Math.min(a[0], b[0]) &&
    p[0] <= Math.max(a[0], b[0]) &&
    p[1] >= Math.min(a[1], b[1]) &&
    p[1] <= Math.max(a[1], b[1])
  );
}

function pointStrictlyInsidePolygon(pt, poly) {
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    if (pointOnSegment(pt, poly[i], poly[(i + 1) % n])) return false;
  }
  let inside = false;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = poly[i][0], yi = poly[i][1];
    const xj = poly[j][0], yj = poly[j][1];
    const intersect = (yi > pt[1]) !== (yj > pt[1]) &&
      pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function validateLayerGeometry(layer) {
  const errs = [];
  const zones = layer.zones || [];
  const polys = [];

  for (let i = 0; i < zones.length; i++) {
    const z = zones[i];
    const poly = parsePoints(z.points);
    if (!poly || poly.length < 3) {
      errs.push(z.id + ': invalid points format');
      continue;
    }
    for (let k = 0; k < poly.length; k++) {
      const [x, y] = poly[k];
      if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || x > 800 || y < 0 || y > 560) {
        errs.push(z.id + ': vertex out of bounds ' + x + ',' + y);
      }
    }
    const area = shoelaceArea(poly);
    if (!(area >= 400)) {
      errs.push(z.id + ': area too small or non-positive (' + area + ')');
    }
    // Self-intersection check
    for (let e1 = 0; e1 < poly.length; e1++) {
      const a = poly[e1];
      const b = poly[(e1 + 1) % poly.length];
      for (let e2 = e1 + 2; e2 < poly.length; e2++) {
        if (e1 === 0 && e2 === poly.length - 1) continue;
        const c = poly[e2];
        const d = poly[(e2 + 1) % poly.length];
        if (properSegmentsIntersect(a, b, c, d)) {
          errs.push(z.id + ': self-intersecting edges');
        }
      }
    }
    // Centroid strictly inside polygon
    if (!pointStrictlyInsidePolygon([z.cx, z.cy], poly)) {
      errs.push(z.id + ': centroid (' + z.cx + ',' + z.cy + ') not strictly inside polygon');
    }
    polys.push({ z, poly });
  }

  // Pairwise cross-polygon edge crossings & vertex-inside-other-polygon
  for (let i = 0; i < polys.length; i++) {
    const pi = polys[i].poly;
    for (let j = i + 1; j < polys.length; j++) {
      const pj = polys[j].poly;
      for (let e1 = 0; e1 < pi.length; e1++) {
        const a = pi[e1];
        const b = pi[(e1 + 1) % pi.length];
        for (let e2 = 0; e2 < pj.length; e2++) {
          const c = pj[e2];
          const d = pj[(e2 + 1) % pj.length];
          if (properSegmentsIntersect(a, b, c, d)) {
            errs.push(polys[i].z.id + ' & ' + polys[j].z.id + ': cross-polygon edge intersection');
          }
        }
      }
      for (let v = 0; v < pi.length; v++) {
        if (pointStrictlyInsidePolygon(pi[v], pj)) {
          errs.push(polys[i].z.id + ' vertex strictly inside ' + polys[j].z.id);
        }
      }
      for (let v = 0; v < pj.length; v++) {
        if (pointStrictlyInsidePolygon(pj[v], pi)) {
          errs.push(polys[j].z.id + ' vertex strictly inside ' + polys[i].z.id);
        }
      }
    }
  }

  return errs;
}

function validateLayerGraph(layer) {
  const errs = [];
  const zones = layer.zones || [];
  const byId = {};
  zones.forEach((z) => { byId[z.id] = z; });

  const hqZones = zones.filter((z) => z.isHq);
  if (hqZones.length !== 1) errs.push('expected 1 isHq, got ' + hqZones.length);

  zones.forEach((z) => {
    if (!Array.isArray(z.neighbors)) {
      errs.push(z.id + ': neighbors not array');
      return;
    }
    z.neighbors.forEach((nbId) => {
      if (nbId === z.id) errs.push(z.id + ': self-loop');
      if (!byId[nbId]) errs.push(z.id + ': invalid neighbor ' + nbId);
      else if (byId[nbId].neighbors.indexOf(z.id) === -1) {
        errs.push(z.id + ' <-> ' + nbId + ': asymmetric neighbor');
      }
    });
  });

  if (hqZones.length === 1) {
    const hq = hqZones[0];
    const dist = {};
    dist[hq.id] = 0;
    const q = [hq.id];
    let head = 0;
    while (head < q.length) {
      const cur = q[head++];
      byId[cur].neighbors.forEach((nb) => {
        if (dist[nb] === undefined) {
          dist[nb] = dist[cur] + 1;
          q.push(nb);
        }
      });
    }
    if (Object.keys(dist).length !== zones.length) {
      errs.push('graph disconnected: reached ' + Object.keys(dist).length + '/' + zones.length);
    }
    zones.forEach((z) => {
      if (dist[z.id] !== z.distanceFromHq) {
        errs.push(z.id + ': distanceFromHq=' + z.distanceFromHq + ' != BFS=' + dist[z.id]);
      }
    });
  }
  return errs;
}

// Helper: pick greedy well-spaced remote hub zones for testing staffed regional coverage
function pickRemoteHubZones(layer, count) {
  const zones = layer.zones;
  const hq = zones.find((z) => z.isHq);
  const nonHq = zones.filter((z) => !z.isHq);
  const picked = [];
  const covered = new Set(hq ? [hq.id] : []);

  for (let k = 0; k < count && picked.length < nonHq.length; k++) {
    let best = null;
    let bestScore = -1;
    for (let i = 0; i < nonHq.length; i++) {
      const z = nonHq[i];
      if (picked.indexOf(z) !== -1) continue;
      let gain = covered.has(z.id) ? 0 : z.population;
      z.neighbors.forEach((nbId) => {
        if (!covered.has(nbId)) {
          const nb = zones.find((zz) => zz.id === nbId);
          if (nb) gain += nb.population * 0.85;
        }
      });
      const score = gain * (1 + 0.15 * z.distanceFromHq);
      if (score > bestScore) {
        bestScore = score;
        best = z;
      }
    }
    if (!best) break;
    picked.push(best);
    covered.add(best.id);
    best.neighbors.forEach((nbId) => covered.add(nbId));
  }
  return picked;
}

function addStaffedRegionalOffice(org, zone, idSuffix, domains, staffCount) {
  const unitId = 'u_reg_' + idSuffix;
  org.units.push({
    id: unitId,
    name: zone.name + '支所' + idSuffix,
    parentId: org.rootUnitId,
    unitType: '所・支所・事務所',
    overheadTier: 'medium',
    quota: Math.max(4, staffCount),
    domains: domains.slice(),
    regionId: zone.id,
    isRegionalOffice: true
  });
  for (let i = 0; i < staffCount; i++) {
    org.staff.push({
      id: 'st_' + idSuffix + '_' + i,
      name: '地域職員' + i,
      jobType: 'admin',
      positionId: 'pos_l2a',
      unitId,
      stats: { admin: 72, policy: 68, specialty: 70, coord: 68 }
    });
  }
  return unitId;
}

try {
  const GovSim = loadGeoMapEnv();
  const { Data, Models, GeoMap } = GovSim;

  // =========================================================================
  // Section 1: Module Exports, globalThis Fallback & FIELD_SENSITIVITY Parity
  // =========================================================================
  section('Section 1 — Module Exports, globalThis Fallback & FIELD_SENSITIVITY Parity');

  const REQUIRED_EXPORTS = [
    'FIELD_SENSITIVITY',
    'createPRNG',
    'generateWorldMap',
    'ensureMapState',
    'getMapScaleForTier',
    'getMapLayer',
    'getMapLayerForOrg',
    'getZoneById',
    'getEffectiveRegionForUnit',
    'getRegionalOffices',
    'computeZoneDemands',
    'computeSpatialCoverage',
    'suggestRegionalOfficePreset'
  ];

  const missingExports = REQUIRED_EXPORTS.filter((k) => GeoMap[k] === undefined);
  check(missingExports.length === 0, 'All 13 Contract 2 exports present on GovSim.GeoMap (missing: ' + missingExports.join(',') + ')');

  // Test globalThis fallback without window (Explorer 1 requirement)
  const GovSimNoWin = loadGeoMapEnv({ omitWindow: true, files: ['js/models-map.js'] });
  check(
    Boolean(GovSimNoWin && GovSimNoWin.GeoMap && typeof GovSimNoWin.GeoMap.generateWorldMap === 'function'),
    'models-map.js loads cleanly with omitWindow: true (globalThis fallback) and no sibling scripts'
  );
  const standaloneMap = GovSimNoWin.GeoMap.generateWorldMap(777);
  check(
    standaloneMap && standaloneMap.national.zones.length >= 16 && standaloneMap.municipality.zones.length >= 6,
    'Standalone globalThis GeoMap.generateWorldMap works without Data/Models loaded'
  );

  // FIELD_SENSITIVITY 17-domain parity
  const sensKeys = Object.keys(GeoMap.FIELD_SENSITIVITY);
  const dataDomIds = Data.DOMAINS.map((d) => d.id);
  check(sensKeys.length === 17 && dataDomIds.length === 17, 'FIELD_SENSITIVITY has exact 17 domains matching Data.DOMAINS');
  const missingInSens = dataDomIds.filter((id) => !GeoMap.FIELD_SENSITIVITY[id]);
  const extraInSens = sensKeys.filter((id) => !Data.DOMAIN_MAP[id]);
  check(missingInSens.length === 0 && extraInSens.length === 0, 'FIELD_SENSITIVITY matches Data.DOMAINS 1-to-1 (0 missing, 0 extra)');

  const fieldDoms = sensKeys.filter((id) => GeoMap.FIELD_SENSITIVITY[id].category === 'field');
  const modDoms = sensKeys.filter((id) => GeoMap.FIELD_SENSITIVITY[id].category === 'moderate');
  const hqDoms = sensKeys.filter((id) => GeoMap.FIELD_SENSITIVITY[id].category === 'hq');
  check(
    fieldDoms.length === 9 && fieldDoms.every((id) => GeoMap.FIELD_SENSITIVITY[id].weight === 1.0),
    '9 field domains with weight === 1.0'
  );
  check(
    modDoms.length === 3 && modDoms.every((id) => GeoMap.FIELD_SENSITIVITY[id].weight === 0.45),
    '3 moderate domains with weight === 0.45'
  );
  check(
    hqDoms.length === 5 && hqDoms.every((id) => GeoMap.FIELD_SENSITIVITY[id].weight === 0.0),
    '5 hq domains with weight === 0.0'
  );
  const dxMitDoms = sensKeys.filter((id) => GeoMap.FIELD_SENSITIVITY[id].dxMitigable === true);
  check(
    dxMitDoms.length === 1 && dxMitDoms[0] === 'civil_reg' && GeoMap.FIELD_SENSITIVITY.civil_reg.maxDxMitigation === 0.40,
    'civil_reg is the ONLY dxMitigable domain (maxDxMitigation === 0.40)'
  );

  // =========================================================================
  // Section 2: Seeded PRNG Determinism & Edge Seeds
  // =========================================================================
  section('Section 2 — Seeded PRNG Determinism & Edge Seeds');

  const r1 = GeoMap.createPRNG(12345);
  const r2 = GeoMap.createPRNG(12345);
  const seq1 = Array.from({ length: 100 }, () => r1());
  const seq2 = Array.from({ length: 100 }, () => r2());
  check(seq1.every((v, i) => v === seq2[i]), 'Identical seed (12345) yields identical 100-value sequence');

  const r3 = GeoMap.createPRNG(12346);
  const seq3 = Array.from({ length: 10 }, () => r3());
  check(seq3.some((v, i) => v !== seq1[i]), 'Distinct seeds (12345 vs 12346) diverge on first 10 draws');

  const edgeSeeds = [0, -1, 4294967295, 'abc', '', undefined, null, NaN, Infinity, 3.14159];
  const edgeOk = edgeSeeds.every((s) => {
    const pr = GeoMap.createPRNG(s);
    for (let i = 0; i < 10; i++) {
      const v = pr();
      if (!(typeof v === 'number' && Number.isFinite(v) && v >= 0 && v < 1)) return false;
    }
    return true;
  });
  check(edgeOk, 'Edge seeds (0, -1, 2^32-1, strings, undefined, null, NaN, Infinity, float) all yield finite values in [0, 1)');

  const rDist = GeoMap.createPRNG(987654321);
  let sum = 0, minV = 1, maxV = 0;
  for (let i = 0; i < 1000; i++) {
    const v = rDist();
    sum += v;
    if (v < minV) minV = v;
    if (v > maxV) maxV = v;
  }
  const meanV = sum / 1000;
  check(
    meanV >= 0.42 && meanV <= 0.58 && minV < 0.05 && maxV > 0.95,
    '1,000-sample distribution uniform (mean=' + meanV.toFixed(3) + ', min=' + minV.toFixed(4) + ', max=' + maxV.toFixed(4) + ')'
  );

  // =========================================================================
  // Section 3: 3-Scale World Map Generation, Geometry & < 35 KB Serialization
  // =========================================================================
  section('Section 3 — 3-Scale World Map Generation, Geometry & < 35 KB Serialization');

  const mapA = GeoMap.generateWorldMap(20250401);
  const mapB = GeoMap.generateWorldMap(20250401);
  const mapC = GeoMap.generateWorldMap(20250402);
  const jsonA = JSON.stringify(mapA);
  const jsonB = JSON.stringify(mapB);
  const jsonC = JSON.stringify(mapC);
  check(jsonA === jsonB, 'generateWorldMap(20250401) produces byte-identical JSON on replay');
  check(jsonA !== jsonC, 'Different seeds (20250401 vs 20250402) produce distinct maps');

  const byteLenA = Buffer.byteLength(jsonA, 'utf8');
  check(
    jsonA.length < 35000 && byteLenA < 35 * 1024,
    'Serialized geoMap strictly < 35 KB (chars=' + jsonA.length + ', utf8Bytes=' + byteLenA + ')'
  );

  const scaleSpecs = [
    { scale: 'national', minZ: 16, maxZ: 20, minB: 6, maxB: 8 },
    { scale: 'prefecture', minZ: 8, maxZ: 12, minB: 4, maxB: 5 },
    { scale: 'municipality', minZ: 6, maxZ: 9, minB: 3, maxB: 4 }
  ];

  scaleSpecs.forEach((spec) => {
    const layer = mapA[spec.scale];
    check(
      layer.scale === spec.scale && layer.viewBox === '0 0 800 560' &&
      layer.zones.length >= spec.minZ && layer.zones.length <= spec.maxZ &&
      layer.blocks.length >= spec.minB && layer.blocks.length <= spec.maxB,
      spec.scale + ': valid viewBox & counts (zones=' + layer.zones.length + ', blocks=' + layer.blocks.length + ')'
    );
    const zIds = new Set(layer.zones.map((z) => z.id));
    const zNames = new Set(layer.zones.map((z) => z.name));
    const bIds = new Set(layer.blocks.map((b) => b.id));
    const bNames = new Set(layer.blocks.map((b) => b.name));
    const allBlockValid = layer.zones.every((z) => bIds.has(z.blockId));
    check(
      zIds.size === layer.zones.length && zNames.size === layer.zones.length &&
      bIds.size === layer.blocks.length && bNames.size === layer.blocks.length && allBlockValid,
      spec.scale + ': unique IDs, unique Japanese names, all blockIds valid'
    );
    const geomErrs = validateLayerGeometry(layer);
    check(geomErrs.length === 0, spec.scale + ': 0 polygon geometry errors (' + geomErrs.slice(0, 2).join('; ') + ')');
    const graphErrs = validateLayerGraph(layer);
    check(graphErrs.length === 0, spec.scale + ': 0 graph/BFS connectivity errors (' + graphErrs.slice(0, 2).join('; ') + ')');
  });

  const natPlayerZones = mapA.national.zones.filter((z) => z.isPlayerPrefecture === true);
  const prefPlayerZones = mapA.prefecture.zones.filter((z) => z.isPlayerMunicipality === true);
  const muniHqZone = mapA.municipality.zones.find((z) => z.isHq);
  check(natPlayerZones.length === 1 && !natPlayerZones[0].isHq, 'national has exactly 1 distinct isPlayerPrefecture !== isHq');
  check(prefPlayerZones.length === 1 && !prefPlayerZones[0].isHq, 'prefecture has exactly 1 distinct isPlayerMunicipality !== isHq');
  check(muniHqZone && muniHqZone.name === '本庁地区', 'municipality HQ zone is named 本庁地区');

  // =========================================================================
  // Section 4: Demographics, ensureMapState & Tier/Lookup Helpers
  // =========================================================================
  section('Section 4 — Demographics, ensureMapState & Tier/Lookup Helpers');

  const popNat = mapA.national.zones.reduce((s, z) => s + z.population, 0);
  const popPref = mapA.prefecture.zones.reduce((s, z) => s + z.population, 0);
  const popMuni = mapA.municipality.zones.reduce((s, z) => s + z.population, 0);
  check(
    popNat >= 100000000 && popNat <= 130000000 &&
    popPref >= 1500000 && popPref <= 4500000 &&
    popMuni >= 120000 && popMuni <= 450000 &&
    popNat > popPref && popPref > popMuni,
    'Population totals strictly in target Zipf bands (nat=' + popNat + ', pref=' + popPref + ', muni=' + popMuni + ')'
  );

  const demoOk = ['national', 'prefecture', 'municipality'].every((sc) => {
    const zs = mapA[sc].zones;
    const pops = zs.map((z) => z.population);
    if (Math.max(...pops) <= Math.min(...pops)) return false;
    return zs.every((z) => {
      if (!(z.population > 0 && z.agingPct >= 18 && z.agingPct <= 52 && z.disasterRisk >= 0.20 && z.disasterRisk <= 0.95)) return false;
      return dataDomIds.every((dId) => typeof z.domainWeights[dId] === 'number' && z.domainWeights[dId] >= 0.55 && z.domainWeights[dId] <= 1.75);
    });
  });
  check(demoOk, 'All zones across all 3 scales have valid population spread, agingPct, disasterRisk & all 17 domainWeights');

  // ensureMapState lifecycle & edge cases
  const mockState = createMockState(GovSim);
  check(mockState.geoMap === undefined, 'Legacy mock state starts without geoMap');
  const gm1 = GeoMap.ensureMapState(mockState);
  check(Boolean(gm1 && mockState.geoMap === gm1), 'ensureMapState lazily creates state.geoMap');
  const seed1 = gm1.seed;
  const gm2 = GeoMap.ensureMapState(mockState);
  check(gm2 === gm1 && gm2.seed === seed1, 'ensureMapState preserves existing valid geoMap when seedOverride omitted');
  const gm3 = GeoMap.ensureMapState(mockState, 55555);
  check(gm3.seed === 55555 && mockState.geoMap === gm3, 'ensureMapState regenerates when seedOverride differs');

  // Corrupted/partial geoMap recovery
  mockState.geoMap = { seed: 4242, national: null };
  const gmRecovered = GeoMap.ensureMapState(mockState);
  check(gmRecovered.seed === 4242 && gmRecovered.national.zones.length >= 16, 'ensureMapState recovers partial/corrupted geoMap preserving seed');

  // Null state safety
  const gmNull = GeoMap.ensureMapState(null, 999);
  check(gmNull && gmNull.seed === 999 && gmNull.municipality.zones.length >= 6, 'ensureMapState(null, 999) returns standalone valid geoMap without throwing');

  // Live player name sync + collision resolution
  const prefOrg = mockState.organizations.find((o) => o.tier === 'prefecture');
  const muniOrg = mockState.organizations.find((o) => o.tier === 'municipality');
  const existingOtherNatZone = mockState.geoMap.national.zones.find((z) => !z.isPlayerPrefecture && !z.isHq);
  const collidingPrefName = existingOtherNatZone.name;
  prefOrg.name = collidingPrefName + '庁';
  muniOrg.name = '新ひばり市役所';
  GeoMap.ensureMapState(mockState);
  const syncedPrefZone = mockState.geoMap.national.zones.find((z) => z.isPlayerPrefecture);
  const syncedMuniZone = mockState.geoMap.prefecture.zones.find((z) => z.isPlayerMunicipality);
  const natNamesAfterSync = new Set(mockState.geoMap.national.zones.map((z) => z.name));
  check(
    syncedPrefZone.name === collidingPrefName && natNamesAfterSync.size === mockState.geoMap.national.zones.length,
    'ensureMapState syncs renamed prefecture org and resolves name collision cleanly'
  );
  check(
    syncedMuniZone.name === '新ひばり市' && mockState.geoMap.municipality.title.indexOf('新ひばり市') !== -1,
    'ensureMapState syncs renamed municipality org and updates layer title'
  );

  // Tier & lookup helpers
  check(
    GeoMap.getMapScaleForTier('ministry') === 'national' &&
    GeoMap.getMapScaleForTier('prefecture') === 'prefecture' &&
    GeoMap.getMapScaleForTier('agency') === 'prefecture' &&
    GeoMap.getMapScaleForTier('municipality') === 'municipality' &&
    GeoMap.getMapScaleForTier('unknown') === 'municipality' &&
    GeoMap.getMapScaleForTier(null) === 'municipality',
    'getMapScaleForTier maps all 4 tiers + unknown/null fallback accurately'
  );
  const layerNat = GeoMap.getMapLayer(mockState, 'national');
  const layerPref = GeoMap.getMapLayerForOrg(mockState, prefOrg);
  check(
    layerNat === mockState.geoMap.national &&
    layerPref === mockState.geoMap.prefecture &&
    GeoMap.getMapLayer(mockState, 'invalid') === null &&
    GeoMap.getMapLayer(null, 'national') === null,
    'getMapLayer & getMapLayerForOrg return exact layers and null on invalid inputs'
  );
  const sampleZ = layerNat.zones[0];
  check(
    GeoMap.getZoneById(layerNat, sampleZ.id) === sampleZ &&
    GeoMap.getZoneById(layerNat, 'missing_id') === null &&
    GeoMap.getZoneById(null, sampleZ.id) === null,
    'getZoneById returns hit, miss=null, and null-safe on missing layer'
  );

  // =========================================================================
  // Section 5: computeZoneDemands Exact Conservation & Fallbacks
  // =========================================================================
  section('Section 5 — computeZoneDemands Exact Conservation & Fallbacks');

  const demState = createMockState(GovSim, 20250401);
  const demOrg = demState.organizations.find((o) => o.tier === 'prefecture');
  const demLayer = GeoMap.getMapLayerForOrg(demState, demOrg);
  populateDomainStats(GovSim, demOrg, 70);

  const zd = GeoMap.computeZoneDemands(demLayer, demOrg);
  let maxDomErr = 0;
  let totalOrgDem = 0;
  Data.DOMAINS.forEach((d) => {
    const orgD = demOrg.domainStats[d.id].demand;
    totalOrgDem += orgD;
    let sumZ = 0;
    demLayer.zones.forEach((z) => { sumZ += zd[z.id].domains[d.id]; });
    const err = Math.abs(sumZ - orgD);
    if (err > maxDomErr) maxDomErr = err;
  });
  const totalZoneDem = demLayer.zones.reduce((s, z) => s + zd[z.id].totalDemand, 0);
  check(maxDomErr < 1e-6, 'Per-domain demand conservation exact across all 17 domains (maxErr=' + maxDomErr.toExponential(2) + ')');
  check(Math.abs(totalZoneDem - totalOrgDem) < 1e-5, 'Total demand sum conserved across all zones');

  const topDomsOk = demLayer.zones.every((z) => {
    const e = zd[z.id];
    if (!(e.totalDemand > 0 && Array.isArray(e.topDomains) && e.topDomains.length === 3)) return false;
    return e.topDomains.every((t, i) => t.id === t.domainId && (i === 0 || e.topDomains[i - 1].demand >= t.demand));
  });
  check(topDomsOk, 'Every zone has positive totalDemand and 3 sorted topDomains with both id & domainId');

  // Weight monotonicity
  const testZone = demLayer.zones[1];
  const origShare = zd[testZone.id].domains.disaster;
  const origW = testZone.domainWeights.disaster;
  testZone.domainWeights.disaster = origW * 2.0;
  const zd2 = GeoMap.computeZoneDemands(demLayer, demOrg);
  testZone.domainWeights.disaster = origW;
  check(zd2[testZone.id].domains.disaster > origShare, 'Doubling zone domainWeight strictly increases zone demand share');

  // Pre-recalculateOrg fallback (org.domainStats = {})
  const freshOrg = demState.organizations.find((o) => o.tier === 'municipality');
  freshOrg.domainStats = {};
  const zdFresh = GeoMap.computeZoneDemands(GeoMap.getMapLayerForOrg(demState, freshOrg), freshOrg);
  const freshOk = Object.keys(zdFresh).length === demState.geoMap.municipality.zones.length &&
    Object.values(zdFresh).every((e) => e.totalDemand > 0);
  check(freshOk, 'computeZoneDemands works gracefully when org.domainStats is empty (pre-recalculateOrg fallback)');
  check(
    Object.keys(GeoMap.computeZoneDemands(null, demOrg)).length === 0 &&
    Object.keys(GeoMap.computeZoneDemands({ zones: [] }, demOrg)).length === 0,
    'computeZoneDemands returns {} on null/empty layer'
  );

  // =========================================================================
  // Section 6: Region Inheritance & getRegionalOffices
  // =========================================================================
  section('Section 6 — Region Inheritance (getEffectiveRegionForUnit) & getRegionalOffices');

  const hierOrg = {
    rootUnitId: 'u_root',
    units: [
      { id: 'u_root', name: '本庁', parentId: null, domains: [] },
      { id: 'u_dept', name: '総務部', parentId: 'u_root', domains: [] },
      { id: 'u_offA', name: '北部支所', parentId: 'u_dept', regionId: 'z_a', isRegionalOffice: true, domains: ['civil_reg'] },
      { id: 'u_childA', name: '北部窓口係', parentId: 'u_offA', domains: ['civil_reg'] },
      { id: 'u_grandA', name: '北部証明書班', parentId: 'u_childA', regionId: '', domains: ['civil_reg'] },
      { id: 'u_subB', name: '北部東出張所', parentId: 'u_offA', regionId: 'z_b', isRegionalOffice: true, domains: ['disaster'] },
      { id: 'u_subB_child', name: '東防災係', parentId: 'u_subB', domains: ['disaster'] },
      { id: 'u_flagOnly', name: '中央保健所', parentId: 'u_dept', isRegionalOffice: true, domains: ['health_infect'] },
      { id: 'u_emptyReg', name: '一般課', parentId: 'u_dept', regionId: '   ', isRegionalOffice: false, domains: ['tax_rev'] },
      { id: 'u_cyc1', name: '循環1', parentId: 'u_cyc2', domains: [] },
      { id: 'u_cyc2', name: '循環2', parentId: 'u_cyc1', domains: [] },
      { id: 'u_self', name: '自己循環', parentId: 'u_self', domains: [] },
      { id: 'u_abol', name: '旧支所', parentId: 'u_dept', regionId: 'z_a', isRegionalOffice: true, abolishedDate: '2025-05-01' }
    ],
    abolishedUnits: [
      { id: 'u_arch', name: '廃止済支所', parentId: 'u_dept', regionId: 'z_a', isRegionalOffice: true }
    ]
  };

  check(GeoMap.getEffectiveRegionForUnit(hierOrg, 'u_root') === null && GeoMap.getEffectiveRegionForUnit(hierOrg, 'u_dept') === null, 'Root & normal HQ units return null');
  check(
    GeoMap.getEffectiveRegionForUnit(hierOrg, 'u_offA') === 'z_a' &&
    GeoMap.getEffectiveRegionForUnit(hierOrg, 'u_childA') === 'z_a' &&
    GeoMap.getEffectiveRegionForUnit(hierOrg, 'u_grandA') === 'z_a',
    'Direct office, child & grandchild inherit ancestor regionId z_a'
  );
  check(
    GeoMap.getEffectiveRegionForUnit(hierOrg, 'u_subB') === 'z_b' &&
    GeoMap.getEffectiveRegionForUnit(hierOrg, 'u_subB_child') === 'z_b' &&
    GeoMap.getEffectiveRegionForUnit(hierOrg, 'u_offA') === 'z_a',
    'Nested sub-office overrides regionId to z_b for itself & child without affecting parent'
  );
  check(
    GeoMap.getEffectiveRegionForUnit(hierOrg, 'u_cyc1') === null &&
    GeoMap.getEffectiveRegionForUnit(hierOrg, 'u_self') === null &&
    GeoMap.getEffectiveRegionForUnit(hierOrg, 'missing') === null &&
    GeoMap.getEffectiveRegionForUnit(null, 'u_offA') === null,
    '2-node cycle, self-loop, missing unit & null org terminate cleanly returning null'
  );

  const regIds = GeoMap.getRegionalOffices(hierOrg).map((u) => u.id).sort();
  check(
    JSON.stringify(regIds) === JSON.stringify(['u_flagOnly', 'u_offA', 'u_subB']),
    'getRegionalOffices returns exactly active regional offices excluding root, whitespace regionId & abolished units (' + regIds.join(',') + ')'
  );

  // =========================================================================
  // Section 7: Spatial Coverage Math — HQ-Only vs Staffed Regional Offices (All 3 Scales)
  // =========================================================================
  section('Section 7 — Spatial Coverage Math: HQ-Only vs Staffed Regional Offices (All 3 Scales)');

  const scaleHubPlan = [
    { tier: 'municipality', scale: 'municipality', hubCount: 2 },
    { tier: 'prefecture', scale: 'prefecture', hubCount: 3 },
    { tier: 'ministry', scale: 'national', hubCount: 5 }
  ];

  scaleHubPlan.forEach((plan) => {
    const st = createMockState(GovSim, 20250401);
    const org = st.organizations.find((o) => o.tier === plan.tier);
    populateDomainStats(GovSim, org, 70);
    const layer = GeoMap.getMapLayerForOrg(st, org);

    const hqRes = GeoMap.computeSpatialCoverage(st, org);
    const hqFieldVals = fieldDoms.map((id) => hqRes.domainSpatialMult[id]);
    const hqFieldAvg = hqFieldVals.reduce((a, b) => a + b, 0) / hqFieldVals.length;
    const hqModAvg = modDoms.reduce((a, id) => a + hqRes.domainSpatialMult[id], 0) / modDoms.length;
    const hqAllOne = hqDoms.every((id) => hqRes.domainSpatialMult[id] === 1.0);
    const fieldBoundsOk = hqFieldVals.every((v) => v >= 0.80 && v <= 0.91);

    check(
      hqAllOne && hqFieldAvg >= 0.83 && hqFieldAvg <= 0.89 && fieldBoundsOk && hqModAvg >= 0.92 && hqModAvg <= 0.96,
      plan.scale + ' HQ-only multipliers calibrated (fieldAvg=' + hqFieldAvg.toFixed(3) + ', modAvg=' + hqModAvg.toFixed(3) + ', hq=1.0)'
    );
    check(
      hqRes.zones[hqRes.hqZoneId].coveragePct === 100 &&
      hqRes.uncoveredZoneCount >= 1 &&
      hqRes.regionalNeglectPenalty > 0 && hqRes.regionalNeglectPenalty <= 0.035 &&
      hqRes.electionRegionalBoost > 0 && hqRes.electionRegionalBoost <= 4.0,
      plan.scale + ' HQ-only coverage & penalties bounded (avgCov=' + hqRes.avgCoveragePct + '%, uncov=' + hqRes.uncoveredZoneCount + ', neglect=' + hqRes.regionalNeglectPenalty + ', elect=' + hqRes.electionRegionalBoost + ')'
    );

    // Place staffed multi-domain hubs at greedy remote zones
    const hubs = pickRemoteHubZones(layer, plan.hubCount);
    hubs.forEach((hz, idx) => {
      addStaffedRegionalOffice(org, hz, plan.scale + '_' + idx, fieldDoms, 5);
    });

    const hubRes = GeoMap.computeSpatialCoverage(st, org);
    const hubFieldVals = fieldDoms.map((id) => hubRes.domainSpatialMult[id]);
    const hubFieldAvg = hubFieldVals.reduce((a, b) => a + b, 0) / hubFieldVals.length;
    const allInBounds = dataDomIds.every((id) => hubRes.domainSpatialMult[id] >= 0.80 && hubRes.domainSpatialMult[id] <= 1.08);
    const primaryCovOk = hubs.every((hz) => hubRes.zones[hz.id].coveragePct >= 95);

    check(
      primaryCovOk &&
      hubRes.avgCoveragePct > hqRes.avgCoveragePct &&
      hubRes.uncoveredZoneCount < hqRes.uncoveredZoneCount &&
      hubFieldAvg >= 1.00 && hubFieldAvg <= 1.06 &&
      allInBounds &&
      hqDoms.every((id) => hubRes.domainSpatialMult[id] === 1.0),
      plan.scale + ' staffed hubs lift coverage & field mult (avgCov=' + hubRes.avgCoveragePct + '%, uncov=' + hubRes.uncoveredZoneCount + ', fieldAvg=' + hubFieldAvg.toFixed(3) + ')'
    );
    check(
      hubRes.regionalNeglectPenalty < hqRes.regionalNeglectPenalty &&
      hubRes.electionRegionalBoost < hqRes.electionRegionalBoost &&
      (hubRes.uncoveredZoneCount > 0 || (hubRes.regionalNeglectPenalty === 0 && hubRes.electionRegionalBoost === 0)),
      plan.scale + ' staffed hubs reduce neglect & election boost (neglect=' + hubRes.regionalNeglectPenalty + ', elect=' + hubRes.electionRegionalBoost + ')'
    );
  });

  // Domain-specialized vs unrelated + budgetGroup matching + all 4 unitOutputsByUnitId modes
  const specState = createMockState(GovSim, 20250401);
  const specOrg = specState.organizations.find((o) => o.tier === 'municipality');
  populateDomainStats(GovSim, specOrg, 70);
  const specLayer = GeoMap.getMapLayerForOrg(specState, specOrg);
  const farZone = specLayer.zones.filter((z) => !z.isHq).sort((a, b) => b.distanceFromHq - a.distanceFromHq || b.population - a.population)[0];
  const baseCovSpec = GeoMap.computeSpatialCoverage(specState, specOrg);
  const specUnitId = addStaffedRegionalOffice(specOrg, farZone, 'spec', ['infra_urban'], 5);

  const covOmitted = GeoMap.computeSpatialCoverage(specState, specOrg);
  const deltaInfra = covOmitted.domainSpatialMult.infra_urban - baseCovSpec.domainSpatialMult.infra_urban;
  const deltaDisaster = covOmitted.domainSpatialMult.disaster - baseCovSpec.domainSpatialMult.disaster; // same budgetGroup ('public_works')
  const deltaElder = covOmitted.domainSpatialMult.elder_welfare - baseCovSpec.domainSpatialMult.elder_welfare; // different budgetGroup ('welfare')
  check(
    deltaInfra > deltaDisaster && deltaDisaster > deltaElder,
    'Domain matching uses exact > same budgetGroup > unrelated (infra=' + deltaInfra.toFixed(3) + ', disaster=' + deltaDisaster.toFixed(3) + ', elder=' + deltaElder.toFixed(3) + ')'
  );

  const covNumeric = GeoMap.computeSpatialCoverage(specState, specOrg, { [specUnitId]: 80 });
  const covRich = GeoMap.computeSpatialCoverage(specState, specOrg, { [specUnitId]: { output: 80, effectiveStaffCount: 5, byDomain: { infra_urban: 80 } } });
  const covPartial = GeoMap.computeSpatialCoverage(specState, specOrg, { some_other_unit: 50 });
  check(
    covNumeric.zones[farZone.id].coveragePct > baseCovSpec.zones[farZone.id].coveragePct &&
    covRich.zones[farZone.id].coveragePct > baseCovSpec.zones[farZone.id].coveragePct &&
    covPartial.zones[farZone.id].coveragePct > baseCovSpec.zones[farZone.id].coveragePct,
    'All 4 unitOutputsByUnitId modes (omitted, numeric, rich object, partial) execute cleanly'
  );

  // =========================================================================
  // Section 8: Anti-Exploit Mechanics
  // =========================================================================
  section('Section 8 — Anti-Exploit Mechanics');

  const aeState = createMockState(GovSim, 20250401);
  const aeOrg = aeState.organizations.find((o) => o.tier === 'municipality');
  populateDomainStats(GovSim, aeOrg, 70);
  const aeLayer = GeoMap.getMapLayerForOrg(aeState, aeOrg);
  const aeZone = aeLayer.zones.filter((z) => !z.isHq).sort((a, b) => b.distanceFromHq - a.distanceFromHq)[0];
  const aeBase = GeoMap.computeSpatialCoverage(aeState, aeOrg);

  // 1. Empty shell regional office (0 staff, stale diagnostics)
  const emptyId = 'u_empty_shell';
  aeOrg.units.push({
    id: emptyId,
    name: '空箱支所',
    parentId: aeOrg.rootUnitId,
    unitType: '所・支所・事務所',
    quota: 5,
    domains: ['civil_reg', 'disaster'],
    regionId: aeZone.id,
    isRegionalOffice: true,
    diagnostics: { unitTotalOutput: 999 } // stale diagnostics must be ignored!
  });
  const aeEmpty = GeoMap.computeSpatialCoverage(aeState, aeOrg);
  const emptyOffSummary = aeEmpty.offices.find((o) => o.unitId === emptyId);
  check(
    emptyOffSummary && emptyOffSummary.effectiveStaffCount === 0 && emptyOffSummary.isEffective === false &&
    emptyOffSummary.coveredZoneIds.length === 0 &&
    JSON.stringify(aeEmpty.domainSpatialMult) === JSON.stringify(aeBase.domainSpatialMult) &&
    aeEmpty.avgCoveragePct === aeBase.avgCoveragePct &&
    aeEmpty.uncoveredZoneCount === aeBase.uncoveredZoneCount &&
    aeEmpty.regionalNeglectPenalty === aeBase.regionalNeglectPenalty,
    'Empty regional office (0 staff, even with stale diagnostics) has isEffective=false and ZERO coverage delta'
  );

  // 2. Zero-output override & zero-staff override
  const aeZeroOut1 = GeoMap.computeSpatialCoverage(aeState, aeOrg, { [emptyId]: 0 });
  const aeZeroOut2 = GeoMap.computeSpatialCoverage(aeState, aeOrg, { [emptyId]: { output: 0, effectiveStaffCount: 5 } });
  const aeZeroStaff = GeoMap.computeSpatialCoverage(aeState, aeOrg, { [emptyId]: { output: 100, effectiveStaffCount: 0 } });
  check(
    aeZeroOut1.offices.find((o) => o.unitId === emptyId).isEffective === false &&
    aeZeroOut2.offices.find((o) => o.unitId === emptyId).isEffective === false &&
    aeZeroStaff.offices.find((o) => o.unitId === emptyId).isEffective === false &&
    aeZeroOut2.avgCoveragePct === aeBase.avgCoveragePct &&
    aeZeroStaff.avgCoveragePct === aeBase.avgCoveragePct,
    'Zero-output and zero-staff overrides enforce isEffective=false with 0% coverage delta'
  );

  // 3. Descendant staffing (0 direct staff on office, 4 staff on child section)
  const childSecId = 'u_empty_shell_sec';
  aeOrg.units.push({
    id: childSecId,
    name: '現場担当係',
    parentId: emptyId,
    unitType: '係',
    quota: 4,
    domains: ['civil_reg', 'disaster']
  });
  for (let i = 0; i < 4; i++) {
    aeOrg.staff.push({
      id: 'st_desc_' + i,
      name: '傘下職員' + i,
      unitId: childSecId,
      stats: { admin: 70, policy: 70, specialty: 70, coord: 70 }
    });
  }
  const aeDesc = GeoMap.computeSpatialCoverage(aeState, aeOrg);
  const descOffSummary = aeDesc.offices.find((o) => o.unitId === emptyId);
  check(
    descOffSummary.effectiveStaffCount === 4 && descOffSummary.isEffective === true &&
    aeDesc.zones[aeZone.id].coveragePct > aeBase.zones[aeZone.id].coveragePct,
    'Descendant staffing counts toward parent regional office (effectiveStaffCount=4, isEffective=true)'
  );

  // 4. Fiscal-only staffing (0 regular staff + 3 fiscalStaff)
  const fiscalOffId = 'u_fiscal_only_off';
  const aeZone2 = aeLayer.zones.filter((z) => !z.isHq && z.id !== aeZone.id)[0];
  aeOrg.units.push({
    id: fiscalOffId,
    name: '会計年度支所',
    parentId: aeOrg.rootUnitId,
    unitType: '所・支所・事務所',
    quota: 3,
    domains: ['civil_reg'],
    regionId: aeZone2.id,
    isRegionalOffice: true
  });
  aeOrg.fiscalStaff = aeOrg.fiscalStaff || [];
  for (let i = 0; i < 3; i++) {
    aeOrg.fiscalStaff.push({
      id: 'fs_off_' + i,
      name: '会計年度職員' + i,
      fiscalType: 'full_time',
      unitId: fiscalOffId,
      domainId: 'civil_reg'
    });
  }
  const aeFiscal = GeoMap.computeSpatialCoverage(aeState, aeOrg);
  const fiscSummary = aeFiscal.offices.find((o) => o.unitId === fiscalOffId);
  check(
    fiscSummary && fiscSummary.effectiveStaffCount === 3 && fiscSummary.fiscalStaffCount === 3 && fiscSummary.isEffective === true,
    'Fiscal-only staffing (3 fiscalStaff) makes regional office effective'
  );

  // 5. 1-staff vs 5-staff anti-1-person-shell adequacy scaling
  const sc1State = createMockState(GovSim, 20250401);
  const sc1Org = sc1State.organizations.find((o) => o.tier === 'municipality');
  populateDomainStats(GovSim, sc1Org, 70);
  const sc1Zone = GeoMap.getMapLayerForOrg(sc1State, sc1Org).zones.find((z) => !z.isHq);
  const u1Id = addStaffedRegionalOffice(sc1Org, sc1Zone, 'one', fieldDoms, 1);
  const res1Staff = GeoMap.computeSpatialCoverage(sc1State, sc1Org);

  const sc5State = createMockState(GovSim, 20250401);
  const sc5Org = sc5State.organizations.find((o) => o.tier === 'municipality');
  populateDomainStats(GovSim, sc5Org, 70);
  const u5Id = addStaffedRegionalOffice(sc5Org, sc1Zone, 'five', fieldDoms, 5);
  const res5Staff = GeoMap.computeSpatialCoverage(sc5State, sc5Org);
  const adeq1 = res1Staff.offices.find((o) => o.unitId === u1Id).adequacy;
  const adeq5 = res5Staff.offices.find((o) => o.unitId === u5Id).adequacy;
  check(
    adeq1 < adeq5 && res1Staff.zones[sc1Zone.id].coveragePct < res5Staff.zones[sc1Zone.id].coveragePct,
    '1-staff office has strictly lower adequacy & coverage than 5-staff office (adeq ' + adeq1 + ' < ' + adeq5 + ', cov ' + res1Staff.zones[sc1Zone.id].coveragePct + '% < ' + res5Staff.zones[sc1Zone.id].coveragePct + '%)'
  );

  // 6. HQ-bound office does NOT reduce remote uncoveredZoneCount & stale regionId handled cleanly
  const hqOffState = createMockState(GovSim, 20250401);
  const hqOffOrg = hqOffState.organizations.find((o) => o.tier === 'municipality');
  populateDomainStats(GovSim, hqOffOrg, 70);
  const hqOffLayer = GeoMap.getMapLayerForOrg(hqOffState, hqOffOrg);
  const hqZ = hqOffLayer.zones.find((z) => z.isHq);
  const hqOffBase = GeoMap.computeSpatialCoverage(hqOffState, hqOffOrg);
  addStaffedRegionalOffice(hqOffOrg, hqZ, 'hq_bound', fieldDoms, 5);
  hqOffOrg.units.push({
    id: 'u_stale_zone',
    name: '無効地域支所',
    parentId: hqOffOrg.rootUnitId,
    unitType: '所・支所・事務所',
    quota: 5,
    domains: ['civil_reg'],
    regionId: 'nonexistent_zone',
    isRegionalOffice: true
  });
  hqOffOrg.staff.push({ id: 'st_stale', name: '職員', unitId: 'u_stale_zone', stats: { admin: 70, policy: 70, specialty: 70, coord: 70 } });
  const hqOffAfter = GeoMap.computeSpatialCoverage(hqOffState, hqOffOrg);
  const staleSum = hqOffAfter.offices.find((o) => o.unitId === 'u_stale_zone');
  check(
    hqOffAfter.uncoveredZoneCount === hqOffBase.uncoveredZoneCount &&
    staleSum && staleSum.zoneValid === false && staleSum.isEffective === false,
    'HQ-bound office does not reduce remote uncoveredZoneCount; invalid regionId has zoneValid=false & isEffective=false'
  );

  // =========================================================================
  // Section 9: DX Mitigation (civil_reg Only), Event Epicenters & Preset Suggester
  // =========================================================================
  section('Section 9 — DX Mitigation (civil_reg Only), Event Epicenters & Preset Suggester');

  const dxState = createMockState(GovSim, 20250401);
  const dxOrg = dxState.organizations.find((o) => o.tier === 'prefecture');
  populateDomainStats(GovSim, dxOrg, 70);
  const covDx70 = GeoMap.computeSpatialCoverage(dxState, dxOrg);
  dxOrg.domainStats.digital_dx.fulfillment = 100;
  const covDx100 = GeoMap.computeSpatialCoverage(dxState, dxOrg);
  dxOrg.domainStats.digital_dx.fulfillment = 120;
  const covDx120 = GeoMap.computeSpatialCoverage(dxState, dxOrg);
  dxOrg.domainStats.digital_dx.fulfillment = 150;
  const covDx150 = GeoMap.computeSpatialCoverage(dxState, dxOrg);

  const decay70 = 1 - covDx70.domainSpatialMult.civil_reg;
  const decay120 = 1 - covDx120.domainSpatialMult.civil_reg;
  const reductionPct = decay70 > 0 ? (1 - decay120 / decay70) * 100 : 0;
  const physUnchanged = ['disaster', 'infra_urban', 'health_infect', 'medical_hosp', 'elder_welfare', 'child_edu', 'env_sanitation', 'agri_region']
    .every((id) => covDx70.domainSpatialMult[id] === covDx120.domainSpatialMult[id]);

  check(
    covDx70.civilRegDxMitigation === 0 &&
    covDx100.civilRegDxMitigation === 0.25 &&
    covDx100.domainSpatialMult.civil_reg > covDx70.domainSpatialMult.civil_reg &&
    covDx120.civilRegDxMitigation === 0.40 &&
    reductionPct >= 38 && reductionPct <= 42 &&
    covDx150.civilRegDxMitigation === 0.40 &&
    covDx150.domainSpatialMult.civil_reg === covDx120.domainSpatialMult.civil_reg,
    'civil_reg DX mitigation ramps 0 -> 0.25 (@100%) -> 0.40 cap (@120%+) (decay reduced ' + reductionPct.toFixed(1) + '%)'
  );
  check(physUnchanged, 'All 8 physical field domains strictly identical between digital_dx 70% and 120%');

  // Localized event epicenter
  const epiState = createMockState(GovSim, 20250401);
  const epiOrg = epiState.organizations.find((o) => o.tier === 'prefecture');
  populateDomainStats(GovSim, epiOrg, 70);
  const epiLayer = GeoMap.getMapLayerForOrg(epiState, epiOrg);
  const epiZone = epiLayer.zones.filter((z) => !z.isHq).sort((a, b) => b.distanceFromHq - a.distanceFromHq)[0];
  epiState.activeEvents.push({
    uid: 'ev_rain_1',
    id: 'heavy_rain_flood',
    title: '集中豪雨・河川氾濫',
    regionId: epiZone.id,
    multipliers: { disaster: 1.6, infra_urban: 1.4 }
  });
  const epiBefore = GeoMap.computeSpatialCoverage(epiState, epiOrg);
  const zEpiBefore = epiBefore.zones[epiZone.id];
  check(
    zEpiBefore.hasActiveEvent === true &&
    zEpiBefore.epicenterResponseStatus === 'exposed' &&
    zEpiBefore.epicenterSurgeMult > 1.0 &&
    epiBefore.epicenters.length === 1,
    'Uncovered epicenter reports exposed status & surgeMult > 1.0 (surgeMult=' + zEpiBefore.epicenterSurgeMult + ')'
  );

  addStaffedRegionalOffice(epiOrg, epiZone, 'disaster_hub', ['disaster', 'infra_urban'], 5);
  const epiAfter = GeoMap.computeSpatialCoverage(epiState, epiOrg);
  const zEpiAfter = epiAfter.zones[epiZone.id];
  check(
    zEpiAfter.epicenterResponseStatus === 'covered' &&
    zEpiAfter.epicenterSurgeMult < 1.0 &&
    epiAfter.epicenters[0].coveragePct >= 80,
    'Staffed disaster/infra office at epicenter flips status to covered & surgeMult < 1.0 (cov=' + epiAfter.epicenters[0].coveragePct + '%, surgeMult=' + zEpiAfter.epicenterSurgeMult + ')'
  );

  // suggestRegionalOfficePreset across all 4 tiers + collision avoidance
  const presetState = createMockState(GovSim, 20250401);
  const forbiddenNames = ['地域産業プラザ所', '監査事務局課'];
  presetState.organizations.forEach((org) => {
    const layer = GeoMap.getMapLayerForOrg(presetState, org);
    const targetZ = layer.zones.find((z) => !z.isHq);
    const preset1 = GeoMap.suggestRegionalOfficePreset(org, targetZ);
    const validParent = Boolean(org.units.find((u) => u.id === preset1.parentId));
    const validDomains = Array.isArray(preset1.domains) && preset1.domains.length === 2 &&
      preset1.domains.every((dId) => Data.DOMAIN_MAP[dId] && GeoMap.FIELD_SENSITIVITY[dId].category === 'field');
    const noForbidden = forbiddenNames.indexOf(preset1.name) === -1;

    // Add preset1's name to org.units to verify collision avoidance on second call
    org.units.push({ id: 'u_dup_test_' + org.tier, name: preset1.name, parentId: preset1.parentId, domains: [] });
    const preset2 = GeoMap.suggestRegionalOfficePreset(org, targetZ);

    check(
      preset1.unitType === '所・支所・事務所' &&
      preset1.regionId === targetZ.id &&
      preset1.isRegionalOffice === true &&
      preset1.quota === 5 &&
      validParent &&
      validDomains &&
      noForbidden &&
      preset1.name.length > 0 &&
      preset2.name !== preset1.name,
      'suggestRegionalOfficePreset valid for tier=' + org.tier + ' (' + preset1.name + ' / dup->' + preset2.name + ', domains=' + preset1.domains.join(',') + ')'
    );
  });

  // =========================================================================
  // Section 10: 50-Seed Property-Based Stress Suite (All 3 Scales)
  // =========================================================================
  section('Section 10 — 50-Seed Property-Based Stress Suite (All 3 Scales)');

  const stats = {
    maxJsonChars: 0,
    maxUtf8Bytes: 0,
    maxDemErr: 0,
    geomFailures: 0,
    graphFailures: 0,
    countFailures: 0,
    popFailures: 0,
    hqCalibFailures: 0,
    hubLiftFailures: 0,
    nanFailures: 0,
    hqFieldAvgMin: Infinity,
    hqFieldAvgMax: -Infinity,
    hqFieldIndMin: Infinity,
    hqFieldIndMax: -Infinity,
    hqModAvgMin: Infinity,
    hqModAvgMax: -Infinity,
    hubFieldAvgMin: Infinity,
    hubFieldAvgMax: -Infinity
  };

  const baseStateTemplate = createMockState(GovSim, 1000);
  const stressScales = [
    { tier: 'ministry', scale: 'national', minZ: 16, maxZ: 20, minB: 6, maxB: 8, popMin: 100000000, popMax: 130000000, hubs: 5 },
    { tier: 'prefecture', scale: 'prefecture', minZ: 8, maxZ: 12, minB: 4, maxB: 5, popMin: 1500000, popMax: 4500000, hubs: 3 },
    { tier: 'municipality', scale: 'municipality', minZ: 6, maxZ: 9, minB: 3, maxB: 4, popMin: 120000, popMax: 450000, hubs: 2 }
  ];

  const calibFailureSamples = [];
  const hubFailureSamples = [];

  for (let i = 0; i < 50; i++) {
    const seed = 1000 + i * 7919;
    const gm = GeoMap.generateWorldMap(seed);
    const jsonStr = JSON.stringify(gm);
    const utf8Bytes = Buffer.byteLength(jsonStr, 'utf8');
    if (jsonStr.length > stats.maxJsonChars) stats.maxJsonChars = jsonStr.length;
    if (utf8Bytes > stats.maxUtf8Bytes) stats.maxUtf8Bytes = utf8Bytes;

    for (let sIdx = 0; sIdx < stressScales.length; sIdx++) {
      const sp = stressScales[sIdx];
      const layer = gm[sp.scale];

      if (
        layer.zones.length < sp.minZ || layer.zones.length > sp.maxZ ||
        layer.blocks.length < sp.minB || layer.blocks.length > sp.maxB
      ) {
        stats.countFailures++;
      }

      const popSum = layer.zones.reduce((a, z) => a + z.population, 0);
      if (popSum < sp.popMin || popSum > sp.popMax) stats.popFailures++;

      if (validateLayerGeometry(layer).length > 0) stats.geomFailures++;
      if (validateLayerGraph(layer).length > 0) stats.graphFailures++;

      // Clone lightweight org for demand & coverage check
      const tplOrg = baseStateTemplate.organizations.find((o) => o.tier === sp.tier);
      const org = {
        tier: tplOrg.tier,
        rootUnitId: tplOrg.rootUnitId,
        units: [{ id: tplOrg.rootUnitId, name: '本庁', parentId: null, domains: [] }],
        staff: [],
        fiscalStaff: [],
        domainWeights: tplOrg.domainWeights,
        demandScale: tplOrg.demandScale
      };
      populateDomainStats(GovSim, org, 70);

      // Demand conservation check
      const zDem = GeoMap.computeZoneDemands(layer, org);
      for (let di = 0; di < Data.DOMAINS.length; di++) {
        const dId = Data.DOMAINS[di].id;
        let sumD = 0;
        for (let zi = 0; zi < layer.zones.length; zi++) sumD += zDem[layer.zones[zi].id].domains[dId];
        const err = Math.abs(sumD - org.domainStats[dId].demand);
        if (err > stats.maxDemErr) stats.maxDemErr = err;
      }

      // HQ-only spatial coverage check
      const stWrap = { geoMap: gm, activeEvents: [] };
      const hqCov = GeoMap.computeSpatialCoverage(stWrap, org);

      const fVals = fieldDoms.map((id) => hqCov.domainSpatialMult[id]);
      const fAvg = fVals.reduce((a, b) => a + b, 0) / fVals.length;
      const mAvg = modDoms.reduce((a, id) => a + hqCov.domainSpatialMult[id], 0) / modDoms.length;
      if (fAvg < stats.hqFieldAvgMin) stats.hqFieldAvgMin = fAvg;
      if (fAvg > stats.hqFieldAvgMax) stats.hqFieldAvgMax = fAvg;
      fVals.forEach((v) => {
        if (v < stats.hqFieldIndMin) stats.hqFieldIndMin = v;
        if (v > stats.hqFieldIndMax) stats.hqFieldIndMax = v;
      });
      if (mAvg < stats.hqModAvgMin) stats.hqModAvgMin = mAvg;
      if (mAvg > stats.hqModAvgMax) stats.hqModAvgMax = mAvg;

      const hqCalibOk =
        hqDoms.every((id) => hqCov.domainSpatialMult[id] === 1.0) &&
        fAvg >= 0.83 && fAvg <= 0.89 &&
        fVals.every((v) => v >= 0.80 && v <= 0.91) &&
        mAvg >= 0.92 && mAvg <= 0.96 &&
        hqCov.uncoveredZoneCount >= 1 &&
        hqCov.regionalNeglectPenalty > 0 && hqCov.regionalNeglectPenalty <= 0.035 &&
        hqCov.electionRegionalBoost > 0 && hqCov.electionRegionalBoost <= 4.0;
      if (!hqCalibOk) {
        stats.hqCalibFailures++;
        if (calibFailureSamples.length < 5) {
          calibFailureSamples.push(
            'seed=' + seed + ' ' + sp.scale + ' fAvg=' + fAvg.toFixed(3) +
            ' fMin=' + Math.min(...fVals).toFixed(3) + ' fMax=' + Math.max(...fVals).toFixed(3) +
            ' mAvg=' + mAvg.toFixed(3) + ' uncov=' + hqCov.uncoveredZoneCount +
            ' neg=' + hqCov.regionalNeglectPenalty + ' el=' + hqCov.electionRegionalBoost
          );
        }
      }

      // Staffed remote hubs check
      const hubZones = pickRemoteHubZones(layer, sp.hubs);
      hubZones.forEach((hz, hIdx) => {
        addStaffedRegionalOffice(org, hz, i + '_' + sp.scale + '_' + hIdx, fieldDoms, 5);
      });
      const hubCov = GeoMap.computeSpatialCoverage(stWrap, org);
      const hfVals = fieldDoms.map((id) => hubCov.domainSpatialMult[id]);
      const hfAvg = hfVals.reduce((a, b) => a + b, 0) / hfVals.length;
      if (hfAvg < stats.hubFieldAvgMin) stats.hubFieldAvgMin = hfAvg;
      if (hfAvg > stats.hubFieldAvgMax) stats.hubFieldAvgMax = hfAvg;

      const allFiniteAndClamped = dataDomIds.every((id) => {
        const v = hubCov.domainSpatialMult[id];
        return typeof v === 'number' && Number.isFinite(v) && v >= 0.80 && v <= 1.08;
      });
      if (!allFiniteAndClamped || !Number.isFinite(hubCov.regionalNeglectPenalty) || !Number.isFinite(hubCov.electionRegionalBoost)) {
        stats.nanFailures++;
      }

      const hubOk =
        hubCov.avgCoveragePct > hqCov.avgCoveragePct &&
        hfAvg >= 1.00 && hfAvg <= 1.06 &&
        hubZones.every((hz) => hubCov.zones[hz.id].coveragePct >= 95) &&
        hubCov.regionalNeglectPenalty <= hqCov.regionalNeglectPenalty &&
        (hubCov.uncoveredZoneCount > 0 || (hubCov.regionalNeglectPenalty === 0 && hubCov.electionRegionalBoost === 0));
      if (!hubOk) {
        stats.hubLiftFailures++;
        if (hubFailureSamples.length < 5) {
          hubFailureSamples.push(
            'seed=' + seed + ' ' + sp.scale + ' hfAvg=' + hfAvg.toFixed(3) +
            ' avgCov=' + hqCov.avgCoveragePct + '->' + hubCov.avgCoveragePct +
            ' uncov=' + hubCov.uncoveredZoneCount
          );
        }
      }
    }
  }

  console.log(
    'INFO 50-seed diagnostics: maxJsonChars=' + stats.maxJsonChars +
    ', maxUtf8Bytes=' + stats.maxUtf8Bytes +
    ', maxDemErr=' + stats.maxDemErr.toExponential(2) +
    ', HQ fieldAvg=[' + stats.hqFieldAvgMin.toFixed(3) + ',' + stats.hqFieldAvgMax.toFixed(3) + ']' +
    ', HQ fieldInd=[' + stats.hqFieldIndMin.toFixed(3) + ',' + stats.hqFieldIndMax.toFixed(3) + ']' +
    ', HQ modAvg=[' + stats.hqModAvgMin.toFixed(3) + ',' + stats.hqModAvgMax.toFixed(3) + ']' +
    ', Hub fieldAvg=[' + stats.hubFieldAvgMin.toFixed(3) + ',' + stats.hubFieldAvgMax.toFixed(3) + ']'
  );

  check(stats.maxJsonChars < 35000 && stats.maxUtf8Bytes < 35 * 1024, '50-seed serialization strictly < 35 KB (maxChars=' + stats.maxJsonChars + ', maxBytes=' + stats.maxUtf8Bytes + ')');
  check(stats.countFailures === 0 && stats.popFailures === 0, '50-seed zone/block counts & Zipf populations 100% in range');
  check(stats.geomFailures === 0 && stats.graphFailures === 0, '50-seed (150 maps) 0 polygon geometry errors & 0 graph connectivity errors');
  check(stats.maxDemErr < 1e-5, '50-seed x 3 scales x 17 domains (2,550 checks) demand conservation maxErr < 1e-5');
  check(stats.hqCalibFailures === 0, '50-seed HQ-only spatial coverage calibration 100% in target bounds' + (calibFailureSamples.length ? ' [' + calibFailureSamples.join(' | ') + ']' : ''));
  check(stats.hubLiftFailures === 0 && stats.nanFailures === 0, '50-seed staffed remote hubs 100% lift coverage & field mult into [1.00, 1.06] with 0 NaN' + (hubFailureSamples.length ? ' [' + hubFailureSamples.join(' | ') + ']' : ''));

  console.log('\n========================================');
  console.log('SUMMARY: ' + (total - fails) + '/' + total + ' passed, ' + fails + ' failed');
  console.log('========================================');
  process.exit(fails > 0 ? 1 : 0);
} catch (err) {
  console.error('UNCAUGHT ERROR:', err && err.stack ? err.stack : err);
  process.exit(1);
}
