(function () {
  'use strict';

  const root =
    typeof window !== 'undefined'
      ? window
      : typeof globalThis !== 'undefined'
      ? globalThis
      : this;
  const GovSim = (root.GovSim = root.GovSim || {});

  function getData() {
    return GovSim.Data || null;
  }

  function getModels() {
    return GovSim.Models || null;
  }

  // =========================================================================
  // Constants & 17-Domain Field Sensitivity Classification
  // =========================================================================
  const MAP_W = 800;
  const MAP_H = 560;
  const MAP_PAD = 24;
  const VIEW_BOX = '0 0 800 560';
  const UNCOVERED_THRESHOLD_PCT = 65;

  const FIELD_SENSITIVITY = {
    // 'field' (9 domains, weight 1.0)
    civil_reg:       { category: 'field',    weight: 1.0,  dxMitigable: true,  maxDxMitigation: 0.40, label: '現場密着（DX緩和可）' },
    disaster:        { category: 'field',    weight: 1.0,  dxMitigable: false, maxDxMitigation: 0.0,  label: '現場密着' },
    infra_urban:     { category: 'field',    weight: 1.0,  dxMitigable: false, maxDxMitigation: 0.0,  label: '現場密着' },
    env_sanitation:  { category: 'field',    weight: 1.0,  dxMitigable: false, maxDxMitigation: 0.0,  label: '現場密着' },
    health_infect:   { category: 'field',    weight: 1.0,  dxMitigable: false, maxDxMitigation: 0.0,  label: '現場密着' },
    medical_hosp:    { category: 'field',    weight: 1.0,  dxMitigable: false, maxDxMitigation: 0.0,  label: '現場密着' },
    elder_welfare:   { category: 'field',    weight: 1.0,  dxMitigable: false, maxDxMitigation: 0.0,  label: '現場密着' },
    child_edu:       { category: 'field',    weight: 1.0,  dxMitigable: false, maxDxMitigation: 0.0,  label: '現場密着' },
    agri_region:     { category: 'field',    weight: 1.0,  dxMitigable: false, maxDxMitigation: 0.0,  label: '現場密着' },
    // 'moderate' (3 domains, weight 0.45)
    tax_rev:         { category: 'moderate', weight: 0.45, dxMitigable: false, maxDxMitigation: 0.0,  label: '準現場型' },
    industry_tour:   { category: 'moderate', weight: 0.45, dxMitigable: false, maxDxMitigation: 0.0,  label: '準現場型' },
    pr_citizen:      { category: 'moderate', weight: 0.45, dxMitigable: false, maxDxMitigation: 0.0,  label: '準現場型' },
    // 'hq' (5 domains, weight 0.0)
    budget_fin:      { category: 'hq',       weight: 0.0,  dxMitigable: false, maxDxMitigation: 0.0,  label: '本庁集約型' },
    hr_labor:        { category: 'hq',       weight: 0.0,  dxMitigable: false, maxDxMitigation: 0.0,  label: '本庁集約型' },
    legal_audit:     { category: 'hq',       weight: 0.0,  dxMitigable: false, maxDxMitigation: 0.0,  label: '本庁集約型' },
    digital_dx:      { category: 'hq',       weight: 0.0,  dxMitigable: false, maxDxMitigation: 0.0,  label: '本庁集約型' },
    general_affairs: { category: 'hq',       weight: 0.0,  dxMitigable: false, maxDxMitigation: 0.0,  label: '本庁集約型' }
  };

  const FALLBACK_DOMAINS = [
    { id: 'civil_reg',       name: '戸籍・窓口サービス',   shortName: '戸籍窓口', budgetGroup: 'welfare',      baseDemand: 48 },
    { id: 'tax_rev',         name: '税務・歳入徴収',       shortName: '税務歳入', budgetGroup: 'admin',        baseDemand: 45 },
    { id: 'budget_fin',      name: '予算・行財政管理',     shortName: '予算行革', budgetGroup: 'admin',        baseDemand: 42 },
    { id: 'hr_labor',        name: '人事・組織労務',       shortName: '人事労務', budgetGroup: 'admin',        baseDemand: 38 },
    { id: 'legal_audit',     name: '法務・文書・監査',     shortName: '法務監査', budgetGroup: 'admin',        baseDemand: 35 },
    { id: 'disaster',        name: '防災・危機管理',       shortName: '防災危機', budgetGroup: 'public_works', baseDemand: 38 },
    { id: 'infra_urban',     name: '都市基盤・土木建築',   shortName: '都市土木', budgetGroup: 'public_works', baseDemand: 52 },
    { id: 'env_sanitation',  name: '環境・公害・衛生',     shortName: '環境衛生', budgetGroup: 'industry_dx',  baseDemand: 40 },
    { id: 'health_infect',   name: '保健・感染症対策',     shortName: '保健感染', budgetGroup: 'welfare',      baseDemand: 40 },
    { id: 'medical_hosp',    name: '地域医療・病院政策',   shortName: '地域医療', budgetGroup: 'welfare',      baseDemand: 42 },
    { id: 'elder_welfare',   name: '社会福祉・生活支援',   shortName: '社会福祉', budgetGroup: 'welfare',      baseDemand: 45 },
    { id: 'child_edu',       name: '子育て・教育支援',     shortName: '子育教育', budgetGroup: 'welfare',      baseDemand: 44 },
    { id: 'industry_tour',   name: '産業・商工・観光',     shortName: '商工観光', budgetGroup: 'industry_dx',  baseDemand: 38 },
    { id: 'agri_region',     name: '農林水産・地域振興',   shortName: '農林地域', budgetGroup: 'industry_dx',  baseDemand: 34 },
    { id: 'pr_citizen',      name: '広報・広聴・市民協働', shortName: '広報広聴', budgetGroup: 'admin',        baseDemand: 30 },
    { id: 'digital_dx',      name: '情報システム・DX',     shortName: '情報DX',   budgetGroup: 'industry_dx',  baseDemand: 32 },
    { id: 'general_affairs', name: '庶務・契約・経理',     shortName: '庶務経理', budgetGroup: 'admin',        baseDemand: 36 }
  ];

  const ALL_DOMAIN_IDS = FALLBACK_DOMAINS.map((d) => d.id);
  const FIELD_DOMAIN_IDS = ALL_DOMAIN_IDS.filter((id) => FIELD_SENSITIVITY[id].category === 'field');

  function getDomains() {
    const Data = getData();
    return Data && Array.isArray(Data.DOMAINS) && Data.DOMAINS.length > 0 ? Data.DOMAINS : FALLBACK_DOMAINS;
  }

  function getDomainMap() {
    const Data = getData();
    if (Data && Data.DOMAIN_MAP) return Data.DOMAIN_MAP;
    const map = {};
    FALLBACK_DOMAINS.forEach((d) => { map[d.id] = d; });
    return map;
  }

  function getFieldSensitivity(domainId) {
    return FIELD_SENSITIVITY[domainId] || { category: 'hq', weight: 0.0, dxMitigable: false, maxDxMitigation: 0.0, label: '本庁集約型' };
  }

  // =========================================================================
  // Math & PRNG Utilities
  // =========================================================================
  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function round1(v) {
    return Math.round(v * 10) / 10;
  }

  function round2(v) {
    return Math.round(v * 100) / 100;
  }

  function round3(v) {
    return Math.round(v * 1000) / 1000;
  }

  function normalizeSeed(seed) {
    if (seed === null || seed === undefined || (typeof seed === 'number' && !Number.isFinite(seed))) {
      return ((((Math.random() * 0x100000000) >>> 0) ^ ((Date.now() & 0xffffffff) >>> 0)) >>> 0) || 1;
    }
    if (typeof seed === 'number' && Number.isInteger(seed)) {
      return seed >>> 0;
    }
    const str = String(seed);
    let h = 2166136261 >>> 0;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h >>> 0;
  }

  function createPRNG(seed) {
    let a = normalizeSeed(seed);
    const next = function () {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    next.seed = a;
    return next;
  }

  function shuffleCopy(arr, rng) {
    const out = arr.slice();
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = out[i];
      out[i] = out[j];
      out[j] = tmp;
    }
    return out;
  }

  // =========================================================================
  // Name Normalization & Cartographic Pools
  // =========================================================================
  const BLOCK_COLORS = [
    '#3b82f6', '#0ea5e9', '#10b981', '#84cc16',
    '#f59e0b', '#f97316', '#8b5cf6', '#ec4899'
  ];

  const NAT_CAPITAL_POOL = ['東都', '中央都', '京東都', '新都'];
  const NAT_NORTH_POOL = ['北嶺道', '白樺道', '雪見県', '奥羽県', 'みちのく県', '北上県', '出羽野県'];
  const NAT_EAST_POOL = ['常総県', '総武県', '彩野県', '富士見県', '信越県', '北陸野県', '東海野県', '美濃野県', '濃尾県', '湖国県', 'アルプス県'];
  const NAT_WEST_POOL = ['畿内県', '浪速府', '平安府', '播州県', '紀州県', '山陰県', '瀬戸内県', '吉備県', '芸州県'];
  const NAT_SOUTH_POOL = ['防長県', '南国県', '黒潮県', '筑紫県', '有明県', '阿蘇野県', '南洲県', '珊瑚県'];
  const NAT_ALL_PREF_POOL = NAT_NORTH_POOL.concat(NAT_EAST_POOL, NAT_WEST_POOL, NAT_SOUTH_POOL);
  const NAT_BLOCK_NAMES = [
    '北方地方', '東北地方', '北信越地方', '中部東海地方',
    '関西近畿地方', '中国・瀬戸内地方', '九州・南島地方', '南西諸島地方'
  ];

  const PREF_CAPITAL_POOL = ['青葉市', '県央市', '大手市', '城北市', '本城市', '瑞穂市'];
  const PREF_CITY_POOL = [
    '新川市', '光ヶ丘市', '松風市', '白浜市', '高台市', '桜川市', '東雲市', '富士見市',
    '港南市', '若葉台市', '旭ヶ丘市', '清流市', '緑野市', '星見市', '大淀市', '鶴見野市'
  ];
  const PREF_TOWN_POOL = [
    '稲穂町', '潮見町', '川辺町', '里見町', '松原町', '穂波町',
    '湯ノ沢町', '風見町', '美浜町', '豊野町', '長閑町', '早苗町'
  ];
  const PREF_VILLAGE_POOL = [
    '奥山村', '杉並村', '渓谷村', '白雲村', '木漏れ日村',
    '星降村', '高嶺村', '清滝村', '山吹村', '霧ヶ峰村'
  ];
  const PREF_BLOCK_COMPASS = {
    north: ['北部高原圏', '北麓広域圏'],
    east:  ['東部沿岸圏', '東央広域圏'],
    south: ['南部臨海圏', '南陽広域圏'],
    west:  ['西部山麓圏', '西野広域圏']
  };
  const PREF_BLOCK_FALLBACK = ['北部広域圏', '東部広域圏', '南部広域圏', '西部広域圏', '北東広域圏', '南西広域圏'];

  const MUNI_DISTRICT_POOLS = {
    metro:          ['駅前商業地区', '中央商店街地区', '旧城下地区', '新都心地区'],
    suburban:       ['新興住宅地区', '学園台地区', 'みどり台地区', '丘陵ニュータウン地区', 'さつき野地区'],
    industrial:     ['臨海工業地区', '港湾物流地区', 'テクノパーク地区', '湾岸流通地区'],
    coastal:        ['臨海漁港地区', '海浜観光地区', '湾岸みなと地区', '潮風地区'],
    agricultural:   ['北部農村地区', '水田平野地区', '果樹園芸地区', '旧稲穂村地区', '河川敷農園地区'],
    mountain_rural: ['山間過疎地区', '旧奥山村地区', '渓流温泉地区', '高嶺林業地区', '旧杉里村地区']
  };
  const MUNI_BLOCK_COMPASS = {
    north: ['北部エリア', '北丘エリア'],
    east:  ['東部エリア', '東岸エリア'],
    south: ['南部エリア', '南陽エリア'],
    west:  ['西部エリア', '西山エリア']
  };
  const MUNI_BLOCK_FALLBACK = ['北部エリア', '東部エリア', '南部エリア', '西部エリア', '北東エリア', '南西エリア'];

  const KIND_POP_WEIGHT = {
    capital: 3.0,
    metro: 1.5,
    industrial: 1.25,
    suburban: 1.15,
    coastal: 0.90,
    agricultural: 0.65,
    mountain_rural: 0.35
  };

  const KIND_AGING_BASE = {
    capital: 23.5,
    metro: 25.5,
    suburban: 22.8,
    industrial: 27.5,
    coastal: 33.5,
    agricultural: 37.0,
    mountain_rural: 44.5
  };

  const TERRAIN_RISK_BASE = {
    urban_plain: 0.35,
    hills: 0.30,
    basin: 0.58,
    coastal: 0.72,
    mountain: 0.70
  };

  const ARCHETYPE_DOMAIN_MODS = {
    capital:        { civil_reg: 1.18, tax_rev: 1.25, budget_fin: 1.35, hr_labor: 1.25, legal_audit: 1.35, digital_dx: 1.30, pr_citizen: 1.25, general_affairs: 1.20, industry_tour: 1.15, agri_region: 0.65 },
    metro:          { civil_reg: 1.28, tax_rev: 1.22, health_infect: 1.20, medical_hosp: 1.15, infra_urban: 1.18, industry_tour: 1.22, env_sanitation: 1.15, pr_citizen: 1.15, digital_dx: 1.15, agri_region: 0.70 },
    suburban:       { civil_reg: 1.32, child_edu: 1.42, infra_urban: 1.15, env_sanitation: 1.12, pr_citizen: 1.12, health_infect: 1.08, elder_welfare: 0.92, agri_region: 0.78 },
    industrial:     { industry_tour: 1.38, infra_urban: 1.32, env_sanitation: 1.35, tax_rev: 1.25, disaster: 1.15, digital_dx: 1.10, agri_region: 0.72 },
    coastal:        { disaster: 1.32, agri_region: 1.22, industry_tour: 1.22, infra_urban: 1.18, env_sanitation: 1.10, elder_welfare: 1.12 },
    agricultural:   { agri_region: 1.48, elder_welfare: 1.22, medical_hosp: 1.12, infra_urban: 1.10, disaster: 1.10, child_edu: 0.88, digital_dx: 0.85 },
    mountain_rural: { agri_region: 1.45, elder_welfare: 1.42, medical_hosp: 1.32, disaster: 1.35, infra_urban: 1.20, health_infect: 1.10, civil_reg: 0.85, child_edu: 0.78, industry_tour: 0.80, digital_dx: 0.80 }
  };

  function normalizePrefectureName(raw) {
    const s = String(raw || '').trim();
    if (!s) return 'あおば県';
    const stripped = s.replace(/庁$/, '');
    return stripped || s;
  }

  function normalizeMunicipalityName(raw) {
    const s = String(raw || '').trim();
    if (!s) return 'ひばりヶ丘市';
    const stripped = s.replace(/(役所|役場)$/, '');
    return stripped || s;
  }

  // =========================================================================
  // Sea-Site Masked Voronoi Geometry Engine
  // =========================================================================
  function polyMetrics(poly) {
    const n = poly.length;
    if (n < 3) return { area: 0, cx: 0, cy: 0 };
    let a2 = 0;
    let cx = 0;
    let cy = 0;
    for (let i = 0; i < n; i++) {
      const p = poly[i];
      const q = poly[(i + 1) % n];
      const cr = p[0] * q[1] - q[0] * p[1];
      a2 += cr;
      cx += (p[0] + q[0]) * cr;
      cy += (p[1] + q[1]) * cr;
    }
    const area = a2 * 0.5;
    if (Math.abs(area) < 1e-6) return { area: 0, cx: 0, cy: 0 };
    return { area, cx: cx / (6 * area), cy: cy / (6 * area) };
  }

  function clipPolyHalfPlane(poly, ax, ay, bx, by) {
    const n = poly.length;
    if (n === 0) return [];
    const mx = (ax + bx) * 0.5;
    const my = (ay + by) * 0.5;
    const nx = ax - bx;
    const ny = ay - by;
    const out = [];
    for (let i = 0; i < n; i++) {
      const s = poly[i];
      const e = poly[(i + 1) % n];
      const dS = (s[0] - mx) * nx + (s[1] - my) * ny;
      const dE = (e[0] - mx) * nx + (e[1] - my) * ny;
      const inS = dS >= -1e-9;
      const inE = dE >= -1e-9;
      if (inS && inE) {
        out.push(e);
      } else if (inS && !inE) {
        const denom = dS - dE;
        if (Math.abs(denom) > 1e-12) {
          const t = dS / denom;
          out.push([s[0] + t * (e[0] - s[0]), s[1] + t * (e[1] - s[1])]);
        }
      } else if (!inS && inE) {
        const denom = dS - dE;
        if (Math.abs(denom) > 1e-12) {
          const t = dS / denom;
          out.push([s[0] + t * (e[0] - s[0]), s[1] + t * (e[1] - s[1])]);
        }
        out.push(e);
      }
    }
    return out;
  }

  function computeVoronoiCells(landSites, seaSites) {
    const allSites = landSites.concat(seaSites);
    const nLand = landSites.length;
    const nAll = allSites.length;
    const baseBox = [
      [MAP_PAD, MAP_PAD],
      [MAP_W - MAP_PAD, MAP_PAD],
      [MAP_W - MAP_PAD, MAP_H - MAP_PAD],
      [MAP_PAD, MAP_H - MAP_PAD]
    ];
    const cells = [];
    const coastalFlags = new Array(nLand).fill(false);

    for (let i = 0; i < nLand; i++) {
      const ax = landSites[i][0];
      const ay = landSites[i][1];
      let poly = baseBox;
      for (let j = 0; j < nAll; j++) {
        if (j === i) continue;
        const bx = allSites[j][0];
        const by = allSites[j][1];
        const prevLen = poly.length;
        const nextPoly = clipPolyHalfPlane(poly, ax, ay, bx, by);
        if (j >= nLand && nextPoly.length > 0) {
          // Detect whether sea site clipped this land cell
          if (nextPoly.length !== prevLen) {
            coastalFlags[i] = true;
          } else {
            for (let k = 0; k < nextPoly.length; k++) {
              if (Math.abs(nextPoly[k][0] - poly[k][0]) > 0.1 || Math.abs(nextPoly[k][1] - poly[k][1]) > 0.1) {
                coastalFlags[i] = true;
                break;
              }
            }
          }
        }
        poly = nextPoly;
        if (poly.length < 3) break;
      }
      cells.push(poly);
    }
    return { cells, coastalFlags };
  }

  function relaxAndBuildCells(landSites, seaSites) {
    const land = landSites.map((p) => [p[0], p[1]]);
    for (let iter = 0; iter < 2; iter++) {
      const { cells } = computeVoronoiCells(land, seaSites);
      for (let i = 0; i < land.length; i++) {
        const m = polyMetrics(cells[i]);
        if (m.area > 10) {
          land[i][0] = clamp(land[i][0] * 0.2 + m.cx * 0.8, MAP_PAD + 14, MAP_W - MAP_PAD - 14);
          land[i][1] = clamp(land[i][1] * 0.2 + m.cy * 0.8, MAP_PAD + 14, MAP_H - MAP_PAD - 14);
        }
      }
    }
    return computeVoronoiCells(land, seaSites);
  }

  function edgesMatch(a1, a2, b1, b2) {
    const d1 = Math.hypot(a1[0] - b2[0], a1[1] - b2[1]);
    const d2 = Math.hypot(a2[0] - b1[0], a2[1] - b1[1]);
    if (d1 < 0.5 && d2 < 0.5) return true;
    const d3 = Math.hypot(a1[0] - b1[0], a1[1] - b1[1]);
    const d4 = Math.hypot(a2[0] - b2[0], a2[1] - b2[1]);
    return d3 < 0.5 && d4 < 0.5;
  }

  function buildSharedEdgeAdjacency(cells) {
    const n = cells.length;
    const adj = Array.from({ length: n }, () => new Set());
    const centroids = cells.map((c) => polyMetrics(c));

    // 1. Exact pre-rounding shared-edge detection
    for (let i = 0; i < n; i++) {
      const ci = cells[i];
      const li = ci.length;
      if (li < 3) continue;
      for (let j = i + 1; j < n; j++) {
        const cj = cells[j];
        const lj = cj.length;
        if (lj < 3) continue;
        let shared = false;
        for (let ei = 0; ei < li && !shared; ei++) {
          const a1 = ci[ei];
          const a2 = ci[(ei + 1) % li];
          if (Math.hypot(a2[0] - a1[0], a2[1] - a1[1]) < 2.0) continue;
          for (let ej = 0; ej < lj; ej++) {
            const b1 = cj[ej];
            const b2 = cj[(ej + 1) % lj];
            if (Math.hypot(b2[0] - b1[0], b2[1] - b1[1]) < 2.0) continue;
            if (edgesMatch(a1, a2, b1, b2)) {
              shared = true;
              break;
            }
          }
        }
        if (shared) {
          adj[i].add(j);
          adj[j].add(i);
        }
      }
    }

    // 2. Guaranteed connected graph via minimum centroid-distance component bridging
    function labelComponents() {
      const comp = new Array(n).fill(-1);
      let numComp = 0;
      for (let i = 0; i < n; i++) {
        if (comp[i] !== -1) continue;
        const queue = [i];
        comp[i] = numComp;
        let head = 0;
        while (head < queue.length) {
          const u = queue[head++];
          adj[u].forEach((v) => {
            if (comp[v] === -1) {
              comp[v] = numComp;
              queue.push(v);
            }
          });
        }
        numComp++;
      }
      return { comp, numComp };
    }

    let cc = labelComponents();
    while (cc.numComp > 1) {
      let bestU = -1;
      let bestV = -1;
      let bestDist = Infinity;
      for (let i = 0; i < n; i++) {
        for (let j = i + 1; j < n; j++) {
          if (cc.comp[i] === cc.comp[j]) continue;
          const d = Math.hypot(centroids[i].cx - centroids[j].cx, centroids[i].cy - centroids[j].cy);
          if (d < bestDist) {
            bestDist = d;
            bestU = i;
            bestV = j;
          }
        }
      }
      if (bestU === -1 || bestV === -1) break;
      adj[bestU].add(bestV);
      adj[bestV].add(bestU);
      cc = labelComponents();
    }

    return adj;
  }

  function snapAndCleanPolygons(cells) {
    const canon = [];
    function snapVertex(x, y) {
      for (let i = 0; i < canon.length; i++) {
        const c = canon[i];
        if (Math.hypot(c.fx - x, c.fy - y) < 0.8) {
          return c.iv;
        }
      }
      const iv = [clamp(Math.round(x), 0, MAP_W), clamp(Math.round(y), 0, MAP_H)];
      canon.push({ fx: x, fy: y, iv });
      return iv;
    }

    return cells.map((cell) => {
      const snapped = [];
      for (let i = 0; i < cell.length; i++) {
        const v = snapVertex(cell[i][0], cell[i][1]);
        if (snapped.length === 0 || snapped[snapped.length - 1][0] !== v[0] || snapped[snapped.length - 1][1] !== v[1]) {
          snapped.push(v);
        }
      }
      if (snapped.length > 1 && snapped[0][0] === snapped[snapped.length - 1][0] && snapped[0][1] === snapped[snapped.length - 1][1]) {
        snapped.pop();
      }

      // Remove strictly collinear consecutive triples
      let cleaned = snapped.slice();
      let changed = true;
      while (changed && cleaned.length > 3) {
        changed = false;
        const next = [];
        const len = cleaned.length;
        for (let i = 0; i < len; i++) {
          const prev = cleaned[(i - 1 + len) % len];
          const curr = cleaned[i];
          const nxt = cleaned[(i + 1) % len];
          const cross = (curr[0] - prev[0]) * (nxt[1] - curr[1]) - (curr[1] - prev[1]) * (nxt[0] - curr[0]);
          if (cross === 0 && (len - (len - next.length) > 3)) {
            changed = true;
          } else {
            next.push(curr);
          }
        }
        if (next.length >= 3) {
          cleaned = next;
        } else {
          break;
        }
      }
      if (cleaned.length < 3) cleaned = snapped;

      const m = polyMetrics(cleaned);
      return {
        poly: cleaned,
        points: cleaned.map((v) => v[0] + ',' + v[1]).join(' '),
        cx: clamp(Math.round(m.cx), 1, MAP_W - 1),
        cy: clamp(Math.round(m.cy), 1, MAP_H - 1),
        area: m.area
      };
    });
  }

  function computeBfsDistances(adj, startIdx) {
    const n = adj.length;
    const dist = new Array(n).fill(Infinity);
    dist[startIdx] = 0;
    const queue = [startIdx];
    let head = 0;
    while (head < queue.length) {
      const u = queue[head++];
      adj[u].forEach((v) => {
        if (dist[v] === Infinity) {
          dist[v] = dist[u] + 1;
          queue.push(v);
        }
      });
    }
    return dist;
  }

  // =========================================================================
  // Scale-Specific Silhouettes & Site Placement
  // =========================================================================
  function repulseSites(sites, minDist, iters, xMin, xMax, yMin, yMax) {
    const n = sites.length;
    for (let it = 0; it < iters; it++) {
      for (let i = 0; i < n; i++) {
        for (let j = i + 1; j < n; j++) {
          const dx = sites[j][0] - sites[i][0];
          const dy = sites[j][1] - sites[i][1];
          const d = Math.hypot(dx, dy);
          if (d < minDist) {
            const ux = d > 1e-6 ? dx / d : 1;
            const uy = d > 1e-6 ? dy / d : 0;
            const push = (minDist - d) * 0.52;
            sites[i][0] = clamp(sites[i][0] - ux * push, xMin, xMax);
            sites[i][1] = clamp(sites[i][1] - uy * push, yMin, yMax);
            sites[j][0] = clamp(sites[j][0] + ux * push, xMin, xMax);
            sites[j][1] = clamp(sites[j][1] + uy * push, yMin, yMax);
          }
        }
      }
    }
  }

  function minDistToSites(x, y, sites) {
    let best = Infinity;
    for (let i = 0; i < sites.length; i++) {
      const d = Math.hypot(x - sites[i][0], y - sites[i][1]);
      if (d < best) best = d;
    }
    return best;
  }

  function samplePolyline(pts, t) {
    const segs = [];
    let total = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const len = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
      segs.push({ a: pts[i], b: pts[i + 1], len });
      total += len;
    }
    let target = clamp(t, 0, 1) * total;
    for (let i = 0; i < segs.length; i++) {
      const s = segs[i];
      if (target <= s.len || i === segs.length - 1) {
        const u = s.len > 1e-6 ? clamp(target / s.len, 0, 1) : 0;
        const x = s.a[0] + (s.b[0] - s.a[0]) * u;
        const y = s.a[1] + (s.b[1] - s.a[1]) * u;
        const tx = (s.b[0] - s.a[0]) / (s.len || 1);
        const ty = (s.b[1] - s.a[1]) / (s.len || 1);
        return { x, y, nx: -ty, ny: tx };
      }
      target -= s.len;
    }
    const last = pts[pts.length - 1];
    return { x: last[0], y: last[1], nx: 0, ny: -1 };
  }

  function generateNationalSites(rng, zoneCount) {
    const jx = (r) => (rng() - 0.5) * 2 * r;
    const shiftX = jx(12);
    const shiftY = jx(10);

    const nNorth = zoneCount >= 19 ? 3 : 2;
    const nShikoku = 2;
    const nKyushu = zoneCount >= 18 ? 3 : 2;
    const nMain = zoneCount - nNorth - nShikoku - nKyushu;

    const landSites = [];
    const islandIds = [];

    // Island 0: North (Hokkaido-like, NE)
    const northCx = 655 + 0.6 * shiftX;
    const northCy = 104 + 0.6 * shiftY;
    for (let i = 0; i < nNorth; i++) {
      const frac = nNorth === 1 ? 0 : (i / (nNorth - 1)) * 2 - 1;
      const x = northCx + frac * (nNorth === 3 ? 40 : 36) + jx(12);
      const y = northCy + (i % 2 === 0 ? -1 : 1) * 13 + jx(10);
      landSites.push([clamp(x, 62, 738), clamp(y, 58, 502)]);
      islandIds.push(0);
    }

    // Island 1: Main (Honshu-like curved spine)
    const spine = [
      [590 + shiftX, 205 + shiftY],
      [545 + shiftX, 275 + shiftY],
      [475 + shiftX, 318 + shiftY],
      [385 + shiftX, 326 + shiftY],
      [290 + shiftX, 336 + shiftY],
      [215 + shiftX, 355 + shiftY]
    ];
    for (let i = 0; i < nMain; i++) {
      const t = (i + 0.5) / nMain;
      const sp = samplePolyline(spine, t);
      const perpAmp = t > 0.15 && t < 0.85 ? 24 : 10;
      const side = i % 2 === 0 ? 1 : -1;
      const x = sp.x + sp.nx * perpAmp * side + jx(14);
      const y = sp.y + sp.ny * perpAmp * side + jx(10);
      landSites.push([clamp(x, 62, 738), clamp(y, 58, 502)]);
      islandIds.push(1);
    }

    // Island 2: Shikoku-like (South of West Honshu)
    const shiCx = 315 + 0.7 * shiftX;
    const shiCy = 448 + 0.6 * shiftY;
    for (let i = 0; i < nShikoku; i++) {
      const side = i === 0 ? -1 : 1;
      const x = shiCx + side * 31 + jx(8);
      const y = shiCy + side * 6 + jx(8);
      landSites.push([clamp(x, 62, 738), clamp(y, 58, 502)]);
      islandIds.push(2);
    }

    // Island 3: Kyushu-like (SW)
    const kyuCx = 132 + 0.5 * shiftX;
    const kyuCy = 442 + 0.6 * shiftY;
    for (let i = 0; i < nKyushu; i++) {
      const ang = -0.7 * Math.PI + (nKyushu === 1 ? 0.5 : i / (nKyushu - 1)) * 1.1 * Math.PI;
      const x = clamp(kyuCx + Math.cos(ang) * 34 + jx(8), 68, 200);
      const y = clamp(kyuCy + Math.sin(ang) * 36 + jx(8), 385, 495);
      landSites.push([x, y]);
      islandIds.push(3);
    }

    repulseSites(landSites, 50, 8, 62, 738, 58, 502);

    // Sea sites: explicit straits + background ocean grid
    const seaSites = [];
    const straits = [
      [612 + 0.5 * shiftX, 160 + 0.5 * shiftY],
      [668 + 0.5 * shiftX, 178 + 0.5 * shiftY],
      [305 + 0.5 * shiftX, 396 + 0.5 * shiftY],
      [365 + 0.5 * shiftX, 405 + 0.5 * shiftY],
      [225 + 0.5 * shiftX, 430 + 0.5 * shiftY],
      [182 + 0.5 * shiftX, 390 + 0.5 * shiftY]
    ];
    for (let i = 0; i < straits.length; i++) {
      const sx = straits[i][0];
      const sy = straits[i][1];
      if (minDistToSites(sx, sy, landSites) >= 36) {
        seaSites.push([sx, sy]);
      }
    }
    for (let gx = 32; gx <= 768; gx += 58) {
      for (let gy = 32; gy <= 528; gy += 56) {
        const sx = clamp(gx + jx(12), 16, MAP_W - 16);
        const sy = clamp(gy + jx(12), 16, MAP_H - 16);
        if (minDistToSites(sx, sy, landSites) >= 68) {
          seaSites.push([sx, sy]);
        }
      }
    }

    return {
      landSites,
      seaSites,
      islandIds,
      hubTarget: [495 + shiftX, 315 + shiftY]
    };
  }

  function generateOrganicSites(rng, zoneCount, rx, ry, minLandDist, seaGap) {
    const jx = (r) => (rng() - 0.5) * 2 * r;
    const cx = 400 + jx(10);
    const cy = 280 + jx(8);
    const rot = jx(0.35);
    const cosR = Math.cos(rot);
    const sinR = Math.sin(rot);
    const a2 = 0.08 + rng() * 0.12;
    const a3 = 0.05 + rng() * 0.09;
    const p2 = rng() * Math.PI * 2;
    const p3 = rng() * Math.PI * 2;

    function radialScale(theta) {
      return 1 + a2 * Math.cos(2 * theta + p2) + a3 * Math.cos(3 * theta + p3);
    }

    function toXY(theta, rMult) {
      const rm = radialScale(theta) * rMult;
      const lx = Math.cos(theta) * rx * rm;
      const ly = Math.sin(theta) * ry * rm;
      return [
        cx + lx * cosR - ly * sinR,
        cy + lx * sinR + ly * cosR
      ];
    }

    const landSites = [];
    // Site 0: central HQ candidate
    landSites.push([clamp(cx + jx(14), 70, 730), clamp(cy + jx(12), 64, 496)]);

    const outer = zoneCount - 1;
    const startAng = rng() * Math.PI * 2;
    for (let i = 0; i < outer; i++) {
      const ang = startAng + (i / outer) * Math.PI * 2 + jx(0.175);
      const isInner = i % 3 === 0 && outer >= 8;
      const rMult = isInner ? (0.48 + rng() * 0.18) : (0.62 + rng() * 0.25);
      const pt = toXY(ang, rMult);
      landSites.push([clamp(pt[0], 70, 730), clamp(pt[1], 64, 496)]);
    }

    repulseSites(landSites, minLandDist, 10, 70, 730, 64, 496);

    const seaSites = [];
    // 26 perimeter sea sites at r(theta) * 1.18
    for (let i = 0; i < 26; i++) {
      const ang = (i / 26) * Math.PI * 2;
      const pt = toXY(ang, 1.18);
      if (minDistToSites(pt[0], pt[1], landSites) >= seaGap) {
        seaSites.push(pt);
      }
    }
    // 16 outer safety-ring sea sites
    for (let i = 0; i < 16; i++) {
      const ang = (i / 16) * Math.PI * 2;
      const sx = cx + Math.cos(ang) * 430;
      const sy = cy + Math.sin(ang) * 310;
      if (minDistToSites(sx, sy, landSites) >= seaGap) {
        seaSites.push([sx, sy]);
      }
    }

    return {
      landSites,
      seaSites,
      islandIds: null,
      hubTarget: [cx, cy]
    };
  }

  // =========================================================================
  // Spatially Contiguous Block Clustering
  // =========================================================================
  function clusterBlocks(geoms, adj, blockCount, seed0Idx) {
    const n = geoms.length;
    const k = clamp(blockCount, 1, n);
    const seeds = [seed0Idx];
    const isSeed = new Set(seeds);

    // Farthest-point sampling for remaining seeds
    while (seeds.length < k) {
      let bestIdx = -1;
      let bestMinDist = -1;
      for (let i = 0; i < n; i++) {
        if (isSeed.has(i)) continue;
        let minD = Infinity;
        for (let s = 0; s < seeds.length; s++) {
          const si = seeds[s];
          const d = Math.hypot(geoms[i].cx - geoms[si].cx, geoms[i].cy - geoms[si].cy);
          if (d < minD) minD = d;
        }
        if (minD > bestMinDist) {
          bestMinDist = minD;
          bestIdx = i;
        }
      }
      if (bestIdx === -1) break;
      seeds.push(bestIdx);
      isSeed.add(bestIdx);
    }

    // Balanced multi-source graph-BFS region growing
    const owner = new Array(n).fill(-1);
    const members = Array.from({ length: seeds.length }, () => []);
    for (let b = 0; b < seeds.length; b++) {
      owner[seeds[b]] = b;
      members[b].push(seeds[b]);
    }

    let assigned = seeds.length;
    while (assigned < n) {
      // Find block with fewest members that has at least one unassigned neighbor
      let chosenB = -1;
      let chosenCandidate = -1;
      let chosenSize = Infinity;
      let chosenDist = Infinity;

      for (let b = 0; b < seeds.length; b++) {
        const bSize = members[b].length;
        if (bSize > chosenSize) continue;
        const seedGeom = geoms[seeds[b]];
        let localCand = -1;
        let localDist = Infinity;
        for (let mi = 0; mi < members[b].length; mi++) {
          const u = members[b][mi];
          adj[u].forEach((v) => {
            if (owner[v] === -1) {
              const d = Math.hypot(geoms[v].cx - seedGeom.cx, geoms[v].cy - seedGeom.cy);
              if (d < localDist) {
                localDist = d;
                localCand = v;
              }
            }
          });
        }
        if (localCand !== -1) {
          if (bSize < chosenSize || (bSize === chosenSize && localDist < chosenDist)) {
            chosenB = b;
            chosenCandidate = localCand;
            chosenSize = bSize;
            chosenDist = localDist;
          }
        }
      }

      if (chosenB !== -1 && chosenCandidate !== -1) {
        owner[chosenCandidate] = chosenB;
        members[chosenB].push(chosenCandidate);
        assigned++;
      } else {
        // Fallback: assign any remaining unassigned zone to nearest seed
        let fallbackIdx = -1;
        for (let i = 0; i < n; i++) {
          if (owner[i] === -1) {
            fallbackIdx = i;
            break;
          }
        }
        if (fallbackIdx === -1) break;
        let bestB = 0;
        let bestD = Infinity;
        for (let b = 0; b < seeds.length; b++) {
          const d = Math.hypot(geoms[fallbackIdx].cx - geoms[seeds[b]].cx, geoms[fallbackIdx].cy - geoms[seeds[b]].cy);
          if (d < bestD) {
            bestD = d;
            bestB = b;
          }
        }
        owner[fallbackIdx] = bestB;
        members[bestB].push(fallbackIdx);
        assigned++;
      }
    }

    return { owner, members, seeds };
  }

  // =========================================================================
  // Naming, Demographics, Terrain & 17-Domain Weights Assignment
  // =========================================================================
  function pickUnused(pool, usedSet) {
    for (let i = 0; i < pool.length; i++) {
      if (!usedSet.has(pool[i])) {
        usedSet.add(pool[i]);
        return pool[i];
      }
    }
    return null;
  }

  function assignCompassBlockNames(members, geoms, hqIdx, hqBlockName, compassPools, fallbackPool) {
    const hq = geoms[hqIdx];
    const used = new Set();
    const names = new Array(members.length);

    // Find block containing HQ
    let hqBlockIdx = -1;
    for (let b = 0; b < members.length; b++) {
      if (members[b].indexOf(hqIdx) !== -1) {
        hqBlockIdx = b;
        break;
      }
    }
    if (hqBlockIdx !== -1) {
      names[hqBlockIdx] = hqBlockName;
      used.add(hqBlockName);
    }

    for (let b = 0; b < members.length; b++) {
      if (b === hqBlockIdx) continue;
      let sx = 0;
      let sy = 0;
      for (let i = 0; i < members[b].length; i++) {
        sx += geoms[members[b][i]].cx;
        sy += geoms[members[b][i]].cy;
      }
      const bcx = sx / Math.max(1, members[b].length);
      const bcy = sy / Math.max(1, members[b].length);
      const deg = (Math.atan2(bcy - hq.cy, bcx - hq.cx) * 180) / Math.PI;
      let dir = 'west';
      if (deg >= -135 && deg < -45) dir = 'north';
      else if (deg >= -45 && deg < 45) dir = 'east';
      else if (deg >= 45 && deg < 135) dir = 'south';

      let nm = pickUnused(compassPools[dir], used);
      if (!nm) nm = pickUnused(fallbackPool, used);
      if (!nm) {
        nm = '第' + (b + 1) + '圏域';
        used.add(nm);
      }
      names[b] = nm;
    }
    return names;
  }

  function generateLayer(scale, rng, opts) {
    const idPrefix = scale === 'national' ? 'nat' : scale === 'prefecture' ? 'pref' : 'muni';
    const prefName = normalizePrefectureName(opts && opts.prefectureName);
    const muniName = normalizeMunicipalityName(opts && opts.municipalityName);

    let zoneCount;
    let blockCount;
    let title;
    let siteData;

    if (scale === 'national') {
      zoneCount = 16 + Math.floor(rng() * 5); // 16..20
      blockCount = 6 + Math.floor(rng() * 3); // 6..8
      title = '国土全図';
      siteData = generateNationalSites(rng, zoneCount);
    } else if (scale === 'prefecture') {
      zoneCount = 8 + Math.floor(rng() * 5);  // 8..12
      blockCount = 4 + Math.floor(rng() * 2); // 4..5
      title = '県域図（' + prefName + '）';
      siteData = generateOrganicSites(rng, zoneCount, 245, 178, 86, 62);
    } else {
      zoneCount = 6 + Math.floor(rng() * 4);  // 6..9
      blockCount = 3 + Math.floor(rng() * 2); // 3..4
      title = '市町村域図（' + muniName + '）';
      siteData = generateOrganicSites(rng, zoneCount, 232, 174, 96, 66);
    }

    // Build Voronoi cells (2 damped Lloyd iterations on land sites only)
    const { cells, coastalFlags } = relaxAndBuildCells(siteData.landSites, siteData.seaSites);
    const adj = buildSharedEdgeAdjacency(cells);
    const geoms = snapAndCleanPolygons(cells);

    // Choose HQ zone
    let hqIdx = 0;
    let bestHqDist = Infinity;
    for (let i = 0; i < zoneCount; i++) {
      if (scale === 'national' && siteData.islandIds && siteData.islandIds[i] !== 1) continue;
      const d = Math.hypot(geoms[i].cx - siteData.hubTarget[0], geoms[i].cy - siteData.hubTarget[1]);
      if (d < bestHqDist) {
        bestHqDist = d;
        hqIdx = i;
      }
    }

    const hops = computeBfsDistances(adj, hqIdx);

    // Choose player prefecture / municipality zone (distinct from HQ)
    let playerIdx = -1;
    if (scale === 'national') {
      const cands = [];
      for (let i = 0; i < zoneCount; i++) {
        if (i === hqIdx) continue;
        if (siteData.islandIds && siteData.islandIds[i] === 1 && (hops[i] === 1 || hops[i] === 2)) {
          cands.push(i);
        }
      }
      const fallbackCands = [];
      for (let i = 0; i < zoneCount; i++) {
        if (i !== hqIdx) fallbackCands.push(i);
      }
      const pool = cands.length > 0 ? cands : fallbackCands;
      playerIdx = pool[Math.floor(rng() * pool.length)];
    } else if (scale === 'prefecture') {
      const cands = [];
      for (let i = 0; i < zoneCount; i++) {
        if (i === hqIdx) continue;
        if (hops[i] === 1) cands.push(i);
      }
      const pool = cands.length > 0 ? cands : Array.from({ length: zoneCount }, (_, i) => i).filter((i) => i !== hqIdx);
      pool.sort((a, b) => {
        const da = Math.hypot(geoms[a].cx - geoms[hqIdx].cx, geoms[a].cy - geoms[hqIdx].cy);
        const db = Math.hypot(geoms[b].cx - geoms[hqIdx].cx, geoms[b].cy - geoms[hqIdx].cy);
        return da - db;
      });
      const pickTop = Math.min(3, pool.length);
      playerIdx = pool[Math.floor(rng() * pickTop)];
    }

    // Block clustering
    let blockSeed0 = hqIdx;
    if (scale === 'national') {
      let bestScore = -Infinity;
      for (let i = 0; i < zoneCount; i++) {
        const sc = geoms[i].cx - geoms[i].cy;
        if (sc > bestScore) {
          bestScore = sc;
          blockSeed0 = i;
        }
      }
    }
    const { owner, members } = clusterBlocks(geoms, adj, blockCount, blockSeed0);

    // Block naming
    let blockNames;
    if (scale === 'national') {
      // Sort blocks NE -> SW by centroid (cx - cy descending)
      const order = Array.from({ length: members.length }, (_, b) => {
        let sx = 0;
        let sy = 0;
        for (let i = 0; i < members[b].length; i++) {
          sx += geoms[members[b][i]].cx;
          sy += geoms[members[b][i]].cy;
        }
        return { b, score: (sx - sy) / Math.max(1, members[b].length), hasHq: members[b].indexOf(hqIdx) !== -1 };
      });
      order.sort((a, b) => b.score - a.score);
      blockNames = new Array(members.length);
      const usedB = new Set();
      let namePtr = 0;
      for (let i = 0; i < order.length; i++) {
        const item = order[i];
        if (item.hasHq && !usedB.has('首都圏地方')) {
          blockNames[item.b] = '首都圏地方';
          usedB.add('首都圏地方');
        } else {
          let nm = null;
          while (namePtr < NAT_BLOCK_NAMES.length && !nm) {
            const cand = NAT_BLOCK_NAMES[namePtr++];
            if (!usedB.has(cand)) nm = cand;
          }
          if (!nm) nm = '第' + (item.b + 1) + '地方';
          blockNames[item.b] = nm;
          usedB.add(nm);
        }
      }
    } else if (scale === 'prefecture') {
      blockNames = assignCompassBlockNames(members, geoms, hqIdx, '中央広域圏', PREF_BLOCK_COMPASS, PREF_BLOCK_FALLBACK);
    } else {
      blockNames = assignCompassBlockNames(members, geoms, hqIdx, '中央エリア', MUNI_BLOCK_COMPASS, MUNI_BLOCK_FALLBACK);
    }

    const blocks = members.map((_, b) => ({
      id: idPrefix + '_b' + b,
      name: blockNames[b],
      color: BLOCK_COLORS[b % BLOCK_COLORS.length]
    }));

    // Assign kind & terrain
    const kinds = new Array(zoneCount);
    const terrains = new Array(zoneCount);
    kinds[hqIdx] = 'capital';
    terrains[hqIdx] = scale === 'national' ? 'coastal' : 'urban_plain';

    if (playerIdx !== -1) {
      kinds[playerIdx] = rng() < 0.55 ? 'metro' : 'suburban';
      terrains[playerIdx] = rng() < 0.4 ? 'coastal' : 'urban_plain';
    }

    const otherIdxs = [];
    for (let i = 0; i < zoneCount; i++) {
      if (i !== hqIdx && i !== playerIdx) otherIdxs.push(i);
    }
    otherIdxs.sort((a, b) => {
      if (hops[a] !== hops[b]) return hops[a] - hops[b];
      const da = Math.hypot(geoms[a].cx - geoms[hqIdx].cx, geoms[a].cy - geoms[hqIdx].cy);
      const db = Math.hypot(geoms[b].cx - geoms[hqIdx].cx, geoms[b].cy - geoms[hqIdx].cy);
      return da - db;
    });

    const innerSplit = Math.max(1, Math.floor(otherIdxs.length * 0.4));
    const innerPool = shuffleCopy(['metro', 'suburban', 'industrial', 'coastal'], rng);
    const outerPool = shuffleCopy(['agricultural', 'mountain_rural', 'coastal', 'suburban', 'industrial'], rng);
    let hasAgri = false;
    let hasMountain = false;

    for (let k = 0; k < otherIdxs.length; k++) {
      const idx = otherIdxs[k];
      let kd;
      if (k < innerSplit) {
        kd = innerPool[k % innerPool.length];
      } else {
        // Ensure at least 1 agricultural and 1 mountain_rural exist on every scale
        if (k === otherIdxs.length - 2 && !hasAgri) {
          kd = 'agricultural';
        } else if (k === otherIdxs.length - 1 && !hasMountain) {
          kd = 'mountain_rural';
        } else {
          kd = outerPool[(k - innerSplit) % outerPool.length];
        }
      }
      if (kd === 'agricultural') hasAgri = true;
      if (kd === 'mountain_rural') hasMountain = true;
      kinds[idx] = kd;

      const r = rng();
      const coastBias = coastalFlags[idx] ? 0.15 : 0;
      if (kd === 'metro') {
        terrains[idx] = r < (0.30 + coastBias) ? 'coastal' : 'urban_plain';
      } else if (kd === 'suburban') {
        terrains[idx] = r < 0.50 ? 'hills' : r < 0.80 ? 'urban_plain' : 'basin';
      } else if (kd === 'industrial') {
        terrains[idx] = r < (0.65 + coastBias) ? 'coastal' : 'urban_plain';
      } else if (kd === 'coastal') {
        terrains[idx] = 'coastal';
      } else if (kd === 'agricultural') {
        terrains[idx] = r < 0.55 ? 'basin' : 'hills';
      } else {
        terrains[idx] = 'mountain';
      }
    }

    // Zipf population allocation
    let targetTotal;
    let zipfAlpha;
    let popStep;
    let popFloor;
    if (scale === 'national') {
      targetTotal = 105000000 + Math.floor(rng() * 20000000);
      zipfAlpha = 0.82;
      popStep = 1000;
      popFloor = 500000;
    } else if (scale === 'prefecture') {
      targetTotal = 1800000 + Math.floor(rng() * 2200000);
      zipfAlpha = 0.78;
      popStep = 100;
      popFloor = 15000;
    } else {
      targetTotal = 160000 + Math.floor(rng() * 240000);
      zipfAlpha = 0.72;
      popStep = 100;
      popFloor = 4000;
    }
    targetTotal = Math.round(targetTotal / popStep) * popStep;

    const popRanks = [];
    for (let i = 0; i < zoneCount; i++) {
      let prio;
      if (i === hqIdx) {
        prio = 1000;
      } else if (i === playerIdx) {
        prio = 2.0 + rng() * 0.4;
      } else {
        prio = ((KIND_POP_WEIGHT[kinds[i]] || 1.0) / (1 + 0.35 * hops[i])) * (0.82 + 0.36 * rng());
      }
      popRanks.push({ idx: i, prio });
    }
    popRanks.sort((a, b) => b.prio - a.prio);

    const rawWeights = new Array(zoneCount);
    let sumRawW = 0;
    for (let r = 0; r < popRanks.length; r++) {
      const w = 1 / Math.pow(r + 1, zipfAlpha);
      rawWeights[popRanks[r].idx] = w;
      sumRawW += w;
    }

    const populations = new Array(zoneCount);
    let sumPop = 0;
    for (let i = 0; i < zoneCount; i++) {
      const p = Math.max(popFloor, Math.round((targetTotal * (rawWeights[i] / sumRawW)) / popStep) * popStep);
      populations[i] = p;
      sumPop += p;
    }
    populations[hqIdx] = Math.max(popFloor, populations[hqIdx] + (targetTotal - sumPop));

    // Authentic collision-free Japanese zone names
    const names = new Array(zoneCount);
    const usedNames = new Set();

    if (scale === 'national') {
      if (playerIdx !== -1) {
        names[playerIdx] = prefName;
        usedNames.add(prefName);
      }
      const capPool = shuffleCopy(NAT_CAPITAL_POOL, rng);
      names[hqIdx] = pickUnused(capPool, usedNames) || '東都';

      const remaining = [];
      for (let i = 0; i < zoneCount; i++) {
        if (i !== hqIdx && i !== playerIdx) remaining.push(i);
      }
      // Sort NE -> SW by (cx - cy) descending
      remaining.sort((a, b) => (geoms[b].cx - geoms[b].cy) - (geoms[a].cx - geoms[a].cy));
      const northShuf = shuffleCopy(NAT_NORTH_POOL, rng);
      const eastShuf = shuffleCopy(NAT_EAST_POOL, rng);
      const westShuf = shuffleCopy(NAT_WEST_POOL, rng);
      const southShuf = shuffleCopy(NAT_SOUTH_POOL, rng);
      const allShuf = shuffleCopy(NAT_ALL_PREF_POOL, rng);

      for (let k = 0; k < remaining.length; k++) {
        const idx = remaining[k];
        const frac = remaining.length <= 1 ? 0.5 : k / (remaining.length - 1);
        let pool = frac < 0.20 ? northShuf : frac < 0.55 ? eastShuf : frac < 0.80 ? westShuf : southShuf;
        let nm = pickUnused(pool, usedNames);
        if (!nm) nm = pickUnused(allShuf, usedNames);
        if (!nm) {
          nm = '新州' + (idx + 1) + '県';
          usedNames.add(nm);
        }
        names[idx] = nm;
      }
    } else if (scale === 'prefecture') {
      if (playerIdx !== -1) {
        names[playerIdx] = muniName;
        usedNames.add(muniName);
      }
      if (prefName === 'あおば県' && !usedNames.has('青葉市')) {
        names[hqIdx] = '青葉市';
        usedNames.add('青葉市');
      } else {
        const capPool = shuffleCopy(PREF_CAPITAL_POOL, rng);
        names[hqIdx] = pickUnused(capPool, usedNames) || '県央市';
      }

      const cityShuf = shuffleCopy(PREF_CITY_POOL, rng);
      const townShuf = shuffleCopy(PREF_TOWN_POOL, rng);
      const villageShuf = shuffleCopy(PREF_VILLAGE_POOL, rng);
      const allMuni = cityShuf.concat(townShuf, villageShuf);

      for (let i = 0; i < zoneCount; i++) {
        if (i === hqIdx || i === playerIdx) continue;
        const kd = kinds[i];
        let primaryPool;
        if (kd === 'mountain_rural') {
          primaryPool = villageShuf;
        } else if (kd === 'agricultural' || (kd === 'coastal' && populations[i] < targetTotal * 0.08)) {
          primaryPool = townShuf;
        } else {
          primaryPool = cityShuf;
        }
        let nm = pickUnused(primaryPool, usedNames);
        if (!nm) nm = pickUnused(allMuni, usedNames);
        if (!nm) {
          nm = '新里' + (i + 1) + '町';
          usedNames.add(nm);
        }
        names[i] = nm;
      }
    } else {
      names[hqIdx] = '本庁地区';
      usedNames.add('本庁地区');
      const shuffledPools = {};
      Object.keys(MUNI_DISTRICT_POOLS).forEach((kd) => {
        shuffledPools[kd] = shuffleCopy(MUNI_DISTRICT_POOLS[kd], rng);
      });
      const flatPool = [];
      Object.keys(shuffledPools).forEach((kd) => {
        shuffledPools[kd].forEach((n) => flatPool.push(n));
      });
      for (let i = 0; i < zoneCount; i++) {
        if (i === hqIdx) continue;
        const kd = kinds[i];
        let nm = pickUnused(shuffledPools[kd] || flatPool, usedNames);
        if (!nm) nm = pickUnused(flatPool, usedNames);
        if (!nm) {
          nm = '第' + (i + 1) + '地区';
          usedNames.add(nm);
        }
        names[i] = nm;
      }
    }

    // Build final compact zone objects
    const zones = [];
    for (let i = 0; i < zoneCount; i++) {
      const kd = kinds[i];
      const tr = terrains[i];
      const hop = hops[i];

      const rawAging = (KIND_AGING_BASE[kd] || 28.0) + Math.min(4.0, hop * 1.1) + (rng() - 0.5) * 4.0;
      const agingPct = round1(clamp(rawAging, 18.0, 52.0));

      const rawRisk = (TERRAIN_RISK_BASE[tr] || 0.45) + (rng() - 0.5) * 0.22;
      const disasterRisk = round2(clamp(rawRisk, 0.20, 0.95));

      // 17-domain weights
      const domainWeights = {};
      const mods = ARCHETYPE_DOMAIN_MODS[kd] || {};
      const agingDelta = (agingPct - 28) / 20;
      const riskDelta = disasterRisk - 0.50;

      for (let d = 0; d < ALL_DOMAIN_IDS.length; d++) {
        const dId = ALL_DOMAIN_IDS[d];
        let w = typeof mods[dId] === 'number' ? mods[dId] : 1.0;
        if (dId === 'elder_welfare') w += agingDelta * 0.25;
        else if (dId === 'medical_hosp') w += agingDelta * 0.20;
        else if (dId === 'health_infect') w += agingDelta * 0.10;
        else if (dId === 'child_edu') w -= agingDelta * 0.20;
        else if (dId === 'disaster') w += riskDelta * 0.40;
        else if (dId === 'infra_urban') w += riskDelta * 0.15;

        w *= 0.93 + rng() * 0.14;
        domainWeights[dId] = round2(clamp(w, 0.55, 1.75));
      }

      const neighborIds = Array.from(adj[i])
        .sort((a, b) => a - b)
        .map((ni) => idPrefix + '_' + ni);

      const zoneObj = {
        id: idPrefix + '_' + i,
        name: names[i],
        blockId: blocks[owner[i]].id,
        kind: kd,
        terrain: tr,
        isHq: i === hqIdx,
        cx: geoms[i].cx,
        cy: geoms[i].cy,
        points: geoms[i].points,
        neighbors: neighborIds,
        distanceFromHq: hop,
        population: populations[i],
        agingPct,
        disasterRisk,
        domainWeights
      };

      if (scale === 'national' && i === playerIdx) {
        zoneObj.isPlayerPrefecture = true;
      }
      if (scale === 'prefecture' && i === playerIdx) {
        zoneObj.isPlayerMunicipality = true;
      }

      zones.push(zoneObj);
    }

    return {
      scale,
      title,
      viewBox: VIEW_BOX,
      blocks,
      zones
    };
  }

  function generateWorldMap(seed, opts) {
    const resolvedSeed = normalizeSeed(seed);
    const options = opts && typeof opts === 'object' ? opts : {};

    const rngNat = createPRNG((resolvedSeed ^ 0x9E3779B9) >>> 0);
    const rngPref = createPRNG((resolvedSeed ^ 0x85EBCA6B) >>> 0);
    const rngMuni = createPRNG((resolvedSeed ^ 0xC2B2AE35) >>> 0);

    return {
      seed: resolvedSeed,
      national: generateLayer('national', rngNat, options),
      prefecture: generateLayer('prefecture', rngPref, options),
      municipality: generateLayer('municipality', rngMuni, options)
    };
  }

  // =========================================================================
  // State Management, Sync & Lookup Helpers
  // =========================================================================
  function isValidLayer(layer, scale) {
    return Boolean(
      layer &&
      typeof layer === 'object' &&
      layer.scale === scale &&
      Array.isArray(layer.zones) &&
      layer.zones.length > 0 &&
      Array.isArray(layer.blocks) &&
      layer.blocks.length > 0
    );
  }

  function isValidGeoMap(gm) {
    return Boolean(
      gm &&
      typeof gm === 'object' &&
      typeof gm.seed === 'number' &&
      Number.isFinite(gm.seed) &&
      isValidLayer(gm.national, 'national') &&
      isValidLayer(gm.prefecture, 'prefecture') &&
      isValidLayer(gm.municipality, 'municipality')
    );
  }

  function extractOrgNames(state) {
    const res = {};
    if (!state || !Array.isArray(state.organizations)) return res;
    const prefOrg = state.organizations.find((o) => o && o.tier === 'prefecture');
    const muniOrg = state.organizations.find((o) => o && o.tier === 'municipality');
    if (prefOrg && prefOrg.name) res.prefectureName = normalizePrefectureName(prefOrg.name);
    if (muniOrg && muniOrg.name) res.municipalityName = normalizeMunicipalityName(muniOrg.name);
    return res;
  }

  function resolvePlayerZoneNameCollision(zones, playerZone, desiredName, fallbackPrefix) {
    const used = new Set();
    zones.forEach((z) => {
      if (z && z !== playerZone) used.add(z.name);
    });
    if (used.has(desiredName)) {
      zones.forEach((z) => {
        if (!z || z === playerZone || z.name !== desiredName) return;
        let alt = fallbackPrefix + z.name;
        let k = 2;
        while (alt === desiredName || used.has(alt)) {
          alt = z.name + '（' + k + '）';
          k++;
        }
        z.name = alt;
        used.add(alt);
      });
    }
    playerZone.name = desiredName;
  }

  function syncPlayerZoneNames(geoMap, state) {
    if (!geoMap || !state || !Array.isArray(state.organizations)) return;
    const prefOrg = state.organizations.find((o) => o && o.tier === 'prefecture');
    const muniOrg = state.organizations.find((o) => o && o.tier === 'municipality');

    if (prefOrg && prefOrg.name) {
      const prefName = normalizePrefectureName(prefOrg.name);
      if (geoMap.national && Array.isArray(geoMap.national.zones)) {
        const pz = geoMap.national.zones.find((z) => z && z.isPlayerPrefecture === true);
        if (pz) resolvePlayerZoneNameCollision(geoMap.national.zones, pz, prefName, '新');
      }
      if (geoMap.prefecture) {
        geoMap.prefecture.title = '県域図（' + prefName + '）';
      }
    }

    if (muniOrg && muniOrg.name) {
      const muniName = normalizeMunicipalityName(muniOrg.name);
      if (geoMap.prefecture && Array.isArray(geoMap.prefecture.zones)) {
        const mz = geoMap.prefecture.zones.find((z) => z && z.isPlayerMunicipality === true);
        if (mz) resolvePlayerZoneNameCollision(geoMap.prefecture.zones, mz, muniName, '新');
      }
      if (geoMap.municipality) {
        geoMap.municipality.title = '市町村域図（' + muniName + '）';
      }
    }
  }

  function ensureMapState(state, seedOverride) {
    if (!state || typeof state !== 'object') {
      return generateWorldMap(seedOverride, {});
    }

    const orgNames = extractOrgNames(state);

    if (seedOverride !== undefined && seedOverride !== null) {
      const targetSeed = normalizeSeed(seedOverride);
      if (!isValidGeoMap(state.geoMap) || state.geoMap.seed !== targetSeed) {
        state.geoMap = generateWorldMap(targetSeed, orgNames);
      }
    } else if (!isValidGeoMap(state.geoMap)) {
      const existingSeed =
        state.geoMap && typeof state.geoMap.seed === 'number' && Number.isFinite(state.geoMap.seed)
          ? normalizeSeed(state.geoMap.seed)
          : undefined;
      state.geoMap = generateWorldMap(existingSeed, orgNames);
    }

    syncPlayerZoneNames(state.geoMap, state);
    return state.geoMap;
  }

  function getMapScaleForTier(tier) {
    if (tier === 'ministry') return 'national';
    if (tier === 'prefecture' || tier === 'agency') return 'prefecture';
    if (tier === 'municipality') return 'municipality';
    return 'municipality';
  }

  function getMapLayer(state, scale) {
    if (!state || typeof state !== 'object') return null;
    if (scale !== 'national' && scale !== 'prefecture' && scale !== 'municipality') return null;
    const gm = isValidGeoMap(state) ? state : ensureMapState(state);
    return (gm && gm[scale]) || null;
  }

  function getMapLayerForOrg(state, org) {
    if (!state || typeof state !== 'object') return null;
    const scale = getMapScaleForTier(org && org.tier);
    return getMapLayer(state, scale);
  }

  function getZoneById(layer, zoneId) {
    if (!layer || !Array.isArray(layer.zones) || !zoneId) return null;
    for (let i = 0; i < layer.zones.length; i++) {
      const z = layer.zones[i];
      if (z && z.id === zoneId) return z;
    }
    return null;
  }

  // =========================================================================
  // Organization Hierarchy & Regional Office Helpers
  // =========================================================================
  function findUnitById(org, unitId) {
    if (!org || !Array.isArray(org.units) || !unitId) return null;
    for (let i = 0; i < org.units.length; i++) {
      const u = org.units[i];
      if (u && u.id === unitId) return u;
    }
    return null;
  }

  function hasNonEmptyRegionId(unit) {
    return Boolean(unit && typeof unit.regionId === 'string' && unit.regionId.trim().length > 0);
  }

  function getEffectiveRegionForUnit(org, unitId) {
    if (!org || !Array.isArray(org.units) || !unitId) return null;
    let cur = findUnitById(org, unitId);
    const visited = {};
    let guard = 0;
    while (cur && guard++ < 32) {
      if (visited[cur.id]) return null;
      visited[cur.id] = true;
      if (hasNonEmptyRegionId(cur)) {
        return cur.regionId.trim();
      }
      if (!cur.parentId) return null;
      cur = findUnitById(org, cur.parentId);
    }
    return null;
  }

  function getRegionalOffices(org) {
    if (!org || !Array.isArray(org.units)) return [];
    return org.units.filter((u) => {
      if (!u || u.parentId === null || u.id === org.rootUnitId) return false;
      if (u.abolishedDate) return false;
      return Boolean(u.isRegionalOffice) || hasNonEmptyRegionId(u);
    });
  }

  function getRegionalOfficeRootForUnit(org, unitId) {
    if (!org || !Array.isArray(org.units) || !unitId) return null;
    let cur = findUnitById(org, unitId);
    const visited = {};
    let guard = 0;
    while (cur && guard++ < 32) {
      if (visited[cur.id]) return null;
      visited[cur.id] = true;
      if (
        cur.parentId !== null &&
        cur.id !== org.rootUnitId &&
        !cur.abolishedDate &&
        (Boolean(cur.isRegionalOffice) || hasNonEmptyRegionId(cur))
      ) {
        return cur;
      }
      if (!cur.parentId) return null;
      cur = findUnitById(org, cur.parentId);
    }
    return null;
  }

  // =========================================================================
  // Zone Demand Distribution (Exact Largest-Remainder Conservation in 0.01)
  // =========================================================================
  function resolveOrgDomainDemand(org, domain) {
    const dId = domain.id;
    if (org && org.domainStats && org.domainStats[dId]) {
      const ds = org.domainStats[dId];
      if (typeof ds.demand === 'number' && Number.isFinite(ds.demand) && ds.demand > 0) {
        return ds.demand;
      }
      if (typeof ds.targetDemand === 'number' && Number.isFinite(ds.targetDemand) && ds.targetDemand > 0) {
        return ds.targetDemand;
      }
    }
    const base = typeof domain.baseDemand === 'number' ? domain.baseDemand : 40;
    const tw = org && org.domainWeights && typeof org.domainWeights[dId] === 'number' ? org.domainWeights[dId] : 1.0;
    const calib = org && org.domainCalib && typeof org.domainCalib[dId] === 'number' ? org.domainCalib[dId] : 1.0;
    const scale = org && typeof org.demandScale === 'number' && org.demandScale > 0 ? org.demandScale : 1.0;
    return Math.max(10, Math.round(base * tw * calib * scale));
  }

  function computeZoneDemands(layer, org) {
    if (!layer || !Array.isArray(layer.zones) || layer.zones.length === 0) return {};
    const domains = getDomains();
    const zones = layer.zones;
    const nZones = zones.length;
    const result = {};

    for (let i = 0; i < nZones; i++) {
      const z = zones[i];
      result[z.id] = {
        zoneId: z.id,
        totalDemand: 0,
        domains: {},
        topDomains: []
      };
    }

    for (let di = 0; di < domains.length; di++) {
      const d = domains[di];
      const orgDem = resolveOrgDomainDemand(org, d);
      const targetCents = Math.round(orgDem * 100);

      const weights = new Array(nZones);
      let sumW = 0;
      for (let i = 0; i < nZones; i++) {
        const z = zones[i];
        const pop = Math.max(1, typeof z.population === 'number' && Number.isFinite(z.population) ? z.population : 1);
        const dw =
          z.domainWeights && typeof z.domainWeights[d.id] === 'number' && Number.isFinite(z.domainWeights[d.id])
            ? Math.max(0.05, z.domainWeights[d.id])
            : 1.0;
        const w = pop * dw;
        weights[i] = w;
        sumW += w;
      }

      const floors = new Array(nZones);
      const rems = new Array(nZones);
      let sumFloor = 0;
      for (let i = 0; i < nZones; i++) {
        const exact = sumW > 0 ? targetCents * (weights[i] / sumW) : targetCents / nZones;
        const fl = Math.floor(exact);
        floors[i] = fl;
        rems[i] = { idx: i, rem: exact - fl };
        sumFloor += fl;
      }

      const leftover = targetCents - sumFloor;
      if (leftover > 0) {
        rems.sort((a, b) => (b.rem !== a.rem ? b.rem - a.rem : a.idx - b.idx));
        for (let k = 0; k < leftover && k < nZones; k++) {
          floors[rems[k].idx] += 1;
        }
      }

      for (let i = 0; i < nZones; i++) {
        result[zones[i].id].domains[d.id] = floors[i] / 100;
      }
    }

    for (let i = 0; i < nZones; i++) {
      const z = zones[i];
      const entry = result[z.id];
      let totalCents = 0;
      const ranked = [];
      for (let di = 0; di < domains.length; di++) {
        const d = domains[di];
        const val = entry.domains[d.id] || 0;
        totalCents += Math.round(val * 100);
        ranked.push({ d, di, val });
      }
      entry.totalDemand = totalCents / 100;
      ranked.sort((a, b) => (b.val !== a.val ? b.val - a.val : a.di - b.di));
      entry.topDomains = ranked.slice(0, 3).map((item) => ({
        id: item.d.id,
        domainId: item.d.id,
        name: item.d.name,
        shortName: item.d.shortName || item.d.name,
        demand: item.val,
        sharePct: entry.totalDemand > 0 ? Math.round((item.val / entry.totalDemand) * 100) : 0
      }));
    }

    return result;
  }

  // =========================================================================
  // Spatial Coverage, Distance Decay, Anti-Exploit & Event Epicenters
  // =========================================================================
  function buildNeutralSpatialResult(scale) {
    const domains = getDomains();
    const domainSpatialMult = {};
    for (let i = 0; i < domains.length; i++) {
      domainSpatialMult[domains[i].id] = 1.0;
    }
    return {
      scale: scale || 'municipality',
      hqZoneId: null,
      avgCoveragePct: 100,
      uncoveredZoneCount: 0,
      uncoveredZoneIds: [],
      regionalNeglectPenalty: 0,
      electionRegionalBoost: 0,
      dxFulfillment: 0,
      civilRegDxMitigation: 0,
      domainSpatialMult,
      zones: {},
      offices: [],
      epicenters: []
    };
  }

  function estimateRegularStaffOutput(staffList) {
    let total = 0;
    for (let i = 0; i < staffList.length; i++) {
      const s = staffList[i];
      if (s && s.stats && typeof s.stats === 'object') {
        const vals = [s.stats.admin, s.stats.policy, s.stats.specialty, s.stats.coord].filter(
          (v) => typeof v === 'number' && Number.isFinite(v)
        );
        const avg = vals.length > 0 ? vals.reduce((a, b) => a + b, 0) / vals.length : 65;
        total += avg / 5.45;
      } else {
        total += 12.0;
      }
    }
    return total;
  }

  function resolveUnitMetrics(u, regStaffList, fiscalStaffList, unitOutputsByUnitId) {
    const actualRegCount = regStaffList.length;
    const actualFiscalCount = fiscalStaffList.length;
    const uDomains = Array.isArray(u.domains) ? u.domains : [];
    const entry = unitOutputsByUnitId && Object.prototype.hasOwnProperty.call(unitOutputsByUnitId, u.id)
      ? unitOutputsByUnitId[u.id]
      : undefined;

    if (typeof entry === 'number') {
      const out = Number.isFinite(entry) ? Math.max(0, entry) : 0;
      const byDom = {};
      if (uDomains.length > 0 && out > 0) {
        const perDom = out / uDomains.length;
        for (let i = 0; i < uDomains.length; i++) byDom[uDomains[i]] = perDom;
      }
      return {
        staffCount: actualRegCount + actualFiscalCount,
        regCount: actualRegCount,
        fiscalCount: actualFiscalCount,
        output: out,
        domainOutputs: byDom
      };
    }

    if (entry && typeof entry === 'object') {
      const hasStaffOverride = typeof entry.effectiveStaffCount === 'number' || typeof entry.staffCount === 'number';
      const staffCount =
        typeof entry.effectiveStaffCount === 'number' && Number.isFinite(entry.effectiveStaffCount)
          ? Math.max(0, entry.effectiveStaffCount)
          : typeof entry.staffCount === 'number' && Number.isFinite(entry.staffCount)
          ? Math.max(0, entry.staffCount)
          : actualRegCount + actualFiscalCount;

      // Support either { output, byDomain } OR direct { [domainId]: number } map
      let byDomSrc = entry.byDomain || entry.domains || null;
      if (!byDomSrc && !('output' in entry) && !('totalOutput' in entry) && !hasStaffOverride) {
        byDomSrc = entry;
      }

      const byDom = {};
      let sumByDom = 0;
      if (byDomSrc && typeof byDomSrc === 'object') {
        const keys = Object.keys(byDomSrc);
        for (let i = 0; i < keys.length; i++) {
          const k = keys[i];
          const v = byDomSrc[k];
          if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
            byDom[k] = v;
            sumByDom += v;
          }
        }
      }

      const out =
        typeof entry.output === 'number' && Number.isFinite(entry.output)
          ? Math.max(0, entry.output)
          : typeof entry.totalOutput === 'number' && Number.isFinite(entry.totalOutput)
          ? Math.max(0, entry.totalOutput)
          : sumByDom;

      if (Object.keys(byDom).length === 0 && uDomains.length > 0 && out > 0) {
        const perDom = out / uDomains.length;
        for (let i = 0; i < uDomains.length; i++) byDom[uDomains[i]] = perDom;
      }

      return {
        staffCount,
        regCount: actualRegCount,
        fiscalCount: actualFiscalCount,
        output: out,
        domainOutputs: byDom
      };
    }

    // Fallback when unitOutputsByUnitId is omitted or lacks this unit
    const staffCount = actualRegCount + actualFiscalCount;
    if (staffCount === 0) {
      // Strict anti-exploit: never trust stale diagnostics when 0 staff are present
      return {
        staffCount: 0,
        regCount: 0,
        fiscalCount: 0,
        output: 0,
        domainOutputs: {}
      };
    }

    let regOut = 0;
    if (actualRegCount > 0) {
      if (u.diagnostics && typeof u.diagnostics.unitTotalOutput === 'number' && u.diagnostics.unitTotalOutput > 0) {
        regOut = u.diagnostics.unitTotalOutput;
      } else {
        regOut = estimateRegularStaffOutput(regStaffList);
      }
    }

    const byDom = {};
    if (regOut > 0 && uDomains.length > 0) {
      const perDom = regOut / uDomains.length;
      for (let i = 0; i < uDomains.length; i++) byDom[uDomains[i]] = (byDom[uDomains[i]] || 0) + perDom;
    }

    const Models = getModels();
    const fiscalTypes = Models && Models.FISCAL_TYPES ? Models.FISCAL_TYPES : null;
    let fiscalOut = 0;
    for (let i = 0; i < fiscalStaffList.length; i++) {
      const f = fiscalStaffList[i];
      const fType = f && f.fiscalType;
      const mult =
        fiscalTypes && fiscalTypes[fType] && typeof fiscalTypes[fType].outputMult === 'number'
          ? fiscalTypes[fType].outputMult
          : fType === 'full_time'
          ? 0.85
          : 0.60;
      const fVal = 15.0 * mult;
      fiscalOut += fVal;
      if (f && f.domainId) {
        byDom[f.domainId] = (byDom[f.domainId] || 0) + fVal;
      } else if (uDomains.length > 0) {
        const perDom = fVal / uDomains.length;
        for (let k = 0; k < uDomains.length; k++) byDom[uDomains[k]] = (byDom[uDomains[k]] || 0) + perDom;
      }
    }

    return {
      staffCount,
      regCount: actualRegCount,
      fiscalCount: actualFiscalCount,
      output: regOut + fiscalOut,
      domainOutputs: byDom
    };
  }

  function computeTerrainPenalty(terrain) {
    const t = String(terrain || '');
    if (/mountain|island|山間|離島/i.test(t)) return 0.04;
    if (/rural|agri|農村|農山村|過疎/i.test(t)) return 0.02;
    return 0.0;
  }

  function extractEventZoneIds(ev, layer) {
    if (!ev || typeof ev !== 'object') return [];
    const found = [];
    const seen = {};

    function addIfValid(zId) {
      if (typeof zId !== 'string' || !zId || seen[zId]) return;
      if (getZoneById(layer, zId)) {
        seen[zId] = true;
        found.push(zId);
      }
    }

    if (ev.regionIdsByScale && ev.regionIdsByScale[layer.scale]) {
      const byScale = ev.regionIdsByScale[layer.scale];
      if (Array.isArray(byScale)) {
        byScale.forEach(addIfValid);
      } else if (typeof byScale === 'string') {
        addIfValid(byScale);
      }
    }
    if (found.length === 0 && Array.isArray(ev.targetZoneIds) && ev.targetZoneIds.length > 0) {
      ev.targetZoneIds.forEach(addIfValid);
    }
    if (found.length === 0 && typeof ev.regionId === 'string') {
      addIfValid(ev.regionId);
    }
    return found;
  }

  function computeSpatialCoverage(state, org, unitOutputsByUnitId) {
    const scale = getMapScaleForTier(org && org.tier);
    if (!state || !org) return buildNeutralSpatialResult(scale);
    const layer = getMapLayerForOrg(state, org);
    if (!layer || !Array.isArray(layer.zones) || layer.zones.length === 0) {
      return buildNeutralSpatialResult(scale);
    }

    const domains = getDomains();
    const domainMap = getDomainMap();
    const zones = layer.zones;
    const zoneById = {};
    let hqZone = null;
    for (let i = 0; i < zones.length; i++) {
      const z = zones[i];
      zoneById[z.id] = z;
      if (z.isHq && !hqZone) hqZone = z;
    }
    if (!hqZone) hqZone = zones[0];
    const hqZoneId = hqZone ? hqZone.id : null;

    // 1. Zone demands
    const zoneDemands = computeZoneDemands(layer, org);

    // 2. Index staff by unitId
    const regStaffByUnit = {};
    const fiscalStaffByUnit = {};
    if (Array.isArray(org.staff)) {
      for (let i = 0; i < org.staff.length; i++) {
        const s = org.staff[i];
        if (s && s.unitId) {
          if (!regStaffByUnit[s.unitId]) regStaffByUnit[s.unitId] = [];
          regStaffByUnit[s.unitId].push(s);
        }
      }
    }
    if (Array.isArray(org.fiscalStaff)) {
      for (let i = 0; i < org.fiscalStaff.length; i++) {
        const f = org.fiscalStaff[i];
        if (f && f.unitId) {
          if (!fiscalStaffByUnit[f.unitId]) fiscalStaffByUnit[f.unitId] = [];
          fiscalStaffByUnit[f.unitId].push(f);
        }
      }
    }

    // 3. Partition units under owning regional offices (prevents double-counting)
    const officesRaw = getRegionalOffices(org);
    const ownedUnits = {};
    for (let i = 0; i < officesRaw.length; i++) {
      ownedUnits[officesRaw[i].id] = [];
    }
    if (Array.isArray(org.units)) {
      for (let i = 0; i < org.units.length; i++) {
        const u = org.units[i];
        if (!u) continue;
        const ownerOffice = getRegionalOfficeRootForUnit(org, u.id);
        if (ownerOffice && ownedUnits[ownerOffice.id]) {
          ownedUnits[ownerOffice.id].push(u);
        }
      }
    }

    // 4. Aggregate each regional office + hard anti-exploit gate
    const offices = [];
    const effectiveOffices = [];

    for (let i = 0; i < officesRaw.length; i++) {
      const off = officesRaw[i];
      const owned = ownedUnits[off.id] || [off];
      let effectiveStaffCount = 0;
      let regularStaffCount = 0;
      let fiscalStaffCount = 0;
      let totalOutput = 0;
      const domainOutputs = {};
      const domainSet = {};

      for (let k = 0; k < owned.length; k++) {
        const u = owned[k];
        const rList = regStaffByUnit[u.id] || [];
        const fList = fiscalStaffByUnit[u.id] || [];
        const metrics = resolveUnitMetrics(u, rList, fList, unitOutputsByUnitId);
        effectiveStaffCount += metrics.staffCount;
        regularStaffCount += metrics.regCount;
        fiscalStaffCount += metrics.fiscalCount;
        totalOutput += metrics.output;

        const domKeys = Object.keys(metrics.domainOutputs);
        for (let dk = 0; dk < domKeys.length; dk++) {
          const dId = domKeys[dk];
          domainOutputs[dId] = (domainOutputs[dId] || 0) + metrics.domainOutputs[dId];
        }
        if (Array.isArray(u.domains)) {
          for (let dk = 0; dk < u.domains.length; dk++) {
            if (u.domains[dk]) domainSet[u.domains[dk]] = true;
          }
        }
        for (let fk = 0; fk < fList.length; fk++) {
          if (fList[fk] && fList[fk].domainId) domainSet[fList[fk].domainId] = true;
        }
      }

      const offDomains = Object.keys(domainSet);
      const output = round1(totalOutput);
      const resolvedRegionId = hasNonEmptyRegionId(off) ? off.regionId.trim() : hqZoneId;
      const zoneObj = resolvedRegionId ? zoneById[resolvedRegionId] || null : null;
      const zoneValid = Boolean(zoneObj);
      const isHqOffice = zoneValid && zoneObj.id === hqZoneId;

      // HARD ANTI-EXPLOIT GATE
      const isEffective = zoneValid && effectiveStaffCount > 0 && output > 0;

      // Precompute 1-hop & 2-hop neighbors for effective non-HQ offices
      const n1Set = new Set();
      const n2Set = new Set();
      const coveredZoneIds = [];
      let summaryAdequacy = 0;

      if (isEffective) {
        const staffFactor = clamp(0.32 + Math.min(4, effectiveStaffCount) * 0.17, 0, 1.0);
        const avgDomOut = output / Math.max(1, Math.min(2, offDomains.length || 1));
        const outFactor = clamp(avgDomOut / 24, 0.35, 1.0);
        summaryAdequacy = round2(clamp(staffFactor * 0.55 + outFactor * 0.45, 0.35, 1.0));

        coveredZoneIds.push(zoneObj.id);
        if (!isHqOffice && Array.isArray(zoneObj.neighbors)) {
          for (let ni = 0; ni < zoneObj.neighbors.length; ni++) {
            const nbId = zoneObj.neighbors[ni];
            if (nbId && nbId !== zoneObj.id && zoneById[nbId]) {
              n1Set.add(nbId);
              coveredZoneIds.push(nbId);
            }
          }
          n1Set.forEach((nbId) => {
            const nbZ = zoneById[nbId];
            if (nbZ && Array.isArray(nbZ.neighbors)) {
              for (let ni = 0; ni < nbZ.neighbors.length; ni++) {
                const nb2 = nbZ.neighbors[ni];
                if (nb2 && nb2 !== zoneObj.id && !n1Set.has(nb2) && zoneById[nb2]) {
                  n2Set.add(nb2);
                }
              }
            }
          });
        }
      }

      // Precompute office budget groups for related-domain matching (using budgetGroup, NOT category)
      const officeBudgetGroups = new Set();
      for (let dk = 0; dk < offDomains.length; dk++) {
        const dm = domainMap[offDomains[dk]];
        if (dm && dm.budgetGroup) officeBudgetGroups.add(dm.budgetGroup);
      }

      const officeSummary = {
        unitId: off.id,
        name: off.name || '',
        unitType: off.unitType || '所・支所・事務所',
        regionId: resolvedRegionId,
        zoneName: zoneObj ? zoneObj.name : '',
        zoneValid,
        isHqOffice,
        domains: offDomains,
        effectiveStaffCount,
        regularStaffCount,
        fiscalStaffCount,
        output,
        adequacy: summaryAdequacy,
        isEffective,
        coveredZoneIds
      };
      offices.push(officeSummary);

      if (isEffective) {
        effectiveOffices.push({
          summary: officeSummary,
          zoneId: zoneObj.id,
          isHqOffice,
          domains: offDomains,
          domainSet,
          budgetGroups: officeBudgetGroups,
          domainOutputs,
          output,
          effectiveStaffCount,
          n1Set,
          n2Set
        });
      }
    }

    // 5. HQ Baseline Coverage with smooth BFS + Euclidean normalized distance
    let maxRawDist = 0;
    let maxEuclid = 0;
    const hqHasCoords = hqZone && typeof hqZone.cx === 'number' && typeof hqZone.cy === 'number';
    for (let i = 0; i < zones.length; i++) {
      const z = zones[i];
      if (!z.isHq) {
        const rd = typeof z.distanceFromHq === 'number' && Number.isFinite(z.distanceFromHq) ? z.distanceFromHq : 0;
        if (rd > maxRawDist) maxRawDist = rd;
        if (hqHasCoords && typeof z.cx === 'number' && typeof z.cy === 'number') {
          const ed = Math.hypot(z.cx - hqZone.cx, z.cy - hqZone.cy);
          if (ed > maxEuclid) maxEuclid = ed;
        }
      }
    }

    const hqNeighborSet = new Set(hqZone && Array.isArray(hqZone.neighbors) ? hqZone.neighbors : []);
    const hqCovByZone = {};
    for (let i = 0; i < zones.length; i++) {
      const z = zones[i];
      if (z.id === hqZoneId) {
        hqCovByZone[z.id] = 1.0;
        continue;
      }
      const rawDist = typeof z.distanceFromHq === 'number' && Number.isFinite(z.distanceFromHq) ? z.distanceFromHq : 0;
      let hopNorm;
      if (maxRawDist > 1.05) {
        hopNorm = clamp(rawDist / maxRawDist, 0, 1);
      } else {
        hopNorm = clamp(rawDist, 0, 1);
      }

      let normDist = hopNorm;
      if (hqHasCoords && maxEuclid > 1 && typeof z.cx === 'number' && typeof z.cy === 'number') {
        const euclidNorm = clamp(Math.hypot(z.cx - hqZone.cx, z.cy - hqZone.cy) / maxEuclid, 0, 1);
        if (maxRawDist <= 1.05) {
          // Small maps where all non-HQ zones are 1 hop from HQ: weight Euclidean distance higher
          normDist = 0.35 * hopNorm + 0.65 * euclidNorm;
        } else {
          // Multi-hop maps: concave blend of BFS hops & Euclidean distance so near-HQ zones still incur travel decay
          normDist = Math.pow(0.55 * hopNorm + 0.45 * euclidNorm, 0.78);
        }
      }

      const adjBonus = hqNeighborSet.has(z.id) ? 0.04 : 0.0;
      const tPen = computeTerrainPenalty(z.terrain);
      hqCovByZone[z.id] = clamp(0.765 - 0.41 * normDist + adjBonus - 1.5 * tPen, 0.24, 0.80);
    }

    // 6. DX mitigation (strictly 0 when digital_dx.fulfillment < 100; civil_reg ONLY)
    const dxFulfillment =
      org && org.domainStats && org.domainStats.digital_dx && typeof org.domainStats.digital_dx.fulfillment === 'number'
        ? org.domainStats.digital_dx.fulfillment
        : 0;
    const civilRegDxMitigation =
      dxFulfillment >= 100
        ? clamp(0.25 + ((dxFulfillment - 100) / 20) * 0.15, 0.25, 0.40)
        : 0;

    // 7. Helper: office adequacy & domain match for a domain
    function getOfficeStrength(effOff, dId) {
      const staffFactor = clamp(0.32 + Math.min(4, effOff.effectiveStaffCount) * 0.17, 0, 1.0);
      const avgDomOut = effOff.output / Math.max(1, Math.min(2, effOff.domains.length || 1));
      const domOut = Math.max(effOff.domainOutputs[dId] || 0, avgDomOut);
      const outFactor = clamp(domOut / 24, 0.35, 1.0);
      const adequacy = clamp(staffFactor * 0.55 + outFactor * 0.45, 0.35, 1.0);

      let matchMult;
      if (effOff.domains.length === 0) {
        matchMult = 0.85;
      } else if (effOff.domainSet[dId]) {
        matchMult = 1.0;
      } else if (effOff.domains.length >= 3) {
        matchMult = 0.45;
      } else {
        const dm = domainMap[dId];
        if (dm && dm.budgetGroup && effOff.budgetGroups.has(dm.budgetGroup)) {
          matchMult = 0.35;
        } else {
          matchMult = 0.15;
        }
      }
      return adequacy * matchMult;
    }

    // 8. Active event epicenter lookup (state.activeEvents + optional org.activeEvents)
    const rawEvents = []
      .concat(state && Array.isArray(state.activeEvents) ? state.activeEvents : [])
      .concat(org && Array.isArray(org.activeEvents) ? org.activeEvents : []);
    const eventsByZone = {};
    const epicenterDomainMap = {}; // zoneId -> Set(domainId)

    for (let i = 0; i < rawEvents.length; i++) {
      const ev = rawEvents[i];
      const zIds = extractEventZoneIds(ev, layer);
      if (zIds.length === 0) continue;
      const multKeys = ev.multipliers && typeof ev.multipliers === 'object' ? Object.keys(ev.multipliers) : [];
      const affDomains = multKeys.filter((dId) => Boolean(FIELD_SENSITIVITY[dId]));
      for (let zi = 0; zi < zIds.length; zi++) {
        const zId = zIds[zi];
        if (!eventsByZone[zId]) eventsByZone[zId] = [];
        eventsByZone[zId].push({ ev, affDomains });
        if (!epicenterDomainMap[zId]) epicenterDomainMap[zId] = new Set();
        for (let di = 0; di < affDomains.length; di++) {
          epicenterDomainMap[zId].add(affDomains[di]);
        }
      }
    }

    // 9. Compute bestCov(z, d), bestBonus(z, d), zoneDomainAccess(z, d)
    const bestCovByZoneDom = {};
    const zoneDomainAccess = {};
    for (let i = 0; i < zones.length; i++) {
      bestCovByZoneDom[zones[i].id] = {};
      zoneDomainAccess[zones[i].id] = {};
    }

    const domainSpatialMult = {};

    for (let di = 0; di < domains.length; di++) {
      const d = domains[di];
      const dId = d.id;
      const sens = getFieldSensitivity(dId);

      if (sens.weight === 0) {
        domainSpatialMult[dId] = 1.0;
        for (let i = 0; i < zones.length; i++) {
          const z = zones[i];
          bestCovByZoneDom[z.id][dId] = hqCovByZone[z.id];
          zoneDomainAccess[z.id][dId] = 1.0;
        }
        continue;
      }

      const dxMit = sens.dxMitigable ? Math.min(sens.maxDxMitigation || 0.40, civilRegDxMitigation) : 0;
      let weightedSum = 0;
      let totalWeight = 0;

      for (let i = 0; i < zones.length; i++) {
        const z = zones[i];
        const baseHqCov = hqCovByZone[z.id];
        let bestCov = baseHqCov;
        let bestBonus = 0.0;
        let coveringNonHqCount = 0;

        for (let oi = 0; oi < effectiveOffices.length; oi++) {
          const effOff = effectiveOffices[oi];
          const effStr = getOfficeStrength(effOff, dId);
          if (effOff.isHqOffice) {
            if (z.id === hqZoneId) {
              bestBonus = Math.max(bestBonus, 0.015 * effStr);
            }
          } else {
            let candCov = baseHqCov;
            let candBonus = 0.0;
            if (z.id === effOff.zoneId) {
              candCov = clamp(baseHqCov + (1.0 - baseHqCov) * effStr, 0, 1.0);
              candBonus = 0.075 * effStr;
              coveringNonHqCount++;
            } else if (effOff.n1Set.has(z.id)) {
              candCov = clamp(baseHqCov + Math.max(0, 0.95 - baseHqCov) * (0.90 * effStr), 0, 0.96);
              candBonus = 0.045 * effStr;
              coveringNonHqCount++;
            } else if (effOff.n2Set.has(z.id)) {
              candCov = clamp(baseHqCov + Math.max(0, 0.80 - baseHqCov) * (0.50 * effStr), 0, 0.82);
              candBonus = 0.015 * effStr;
            }
            if (candCov > bestCov) bestCov = candCov;
            if (candBonus > bestBonus) bestBonus = candBonus;
          }
        }

        if (coveringNonHqCount >= 2) {
          bestBonus = Math.min(0.08, bestBonus + 0.005);
        }

        bestCovByZoneDom[z.id][dId] = bestCov;

        const baseAccess = 0.62 + 0.38 * bestCov;
        const decay = Math.max(0, 1.0 - baseAccess);
        const fieldAccess = clamp(1.0 - decay * (1.0 - dxMit) + bestBonus, 0.70, 1.08);
        const zAccess = 1.0 + (fieldAccess - 1.0) * sens.weight;
        zoneDomainAccess[z.id][dId] = round3(zAccess);

        const zdEntry = zoneDemands[z.id];
        const qVal = zdEntry && zdEntry.domains && zdEntry.domains[dId] > 0 ? zdEntry.domains[dId] : Math.max(1, z.population || 1);
        const isEpi = epicenterDomainMap[z.id] && epicenterDomainMap[z.id].has(dId);
        const w = qVal * (isEpi ? 1.35 : 1.0);
        weightedSum += w * zAccess;
        totalWeight += w;
      }

      const agg = totalWeight > 0 ? weightedSum / totalWeight : 1.0;
      domainSpatialMult[dId] = round3(clamp(agg, 0.80, 1.08));
    }

    // 10. Per-zone coverage summaries & epicenters
    const zonesSummary = {};
    const epicenters = [];
    const uncoveredList = [];
    let popWeightedCovSum = 0;
    let totalPop = 0;
    let uncoveredPop = 0;

    for (let i = 0; i < zones.length; i++) {
      const z = zones[i];
      const zd = zoneDemands[z.id] || { totalDemand: 0, domains: {}, topDomains: [] };

      let covNum = 0;
      let covDen = 0;
      for (let fi = 0; fi < FIELD_DOMAIN_IDS.length; fi++) {
        const dId = FIELD_DOMAIN_IDS[fi];
        const q = zd.domains && zd.domains[dId] > 0 ? zd.domains[dId] : 1;
        covNum += q * (bestCovByZoneDom[z.id][dId] !== undefined ? bestCovByZoneDom[z.id][dId] : hqCovByZone[z.id]);
        covDen += q;
      }
      const zoneCov = covDen > 0 ? covNum / covDen : hqCovByZone[z.id];
      const coveragePct = Math.round(clamp(zoneCov, 0, 1) * 100);
      const isUncovered = coveragePct < UNCOVERED_THRESHOLD_PCT;
      const status = z.isHq ? 'hq' : coveragePct >= 80 ? 'covered' : coveragePct >= UNCOVERED_THRESHOLD_PCT ? 'partial' : 'uncovered';

      const primaryOfficeIds = [];
      const coveringOfficeIds = [];
      for (let oi = 0; oi < effectiveOffices.length; oi++) {
        const effOff = effectiveOffices[oi];
        if (effOff.zoneId === z.id) {
          primaryOfficeIds.push(effOff.summary.unitId);
        }
        if (effOff.isHqOffice) {
          if (z.id === hqZoneId) coveringOfficeIds.push(effOff.summary.unitId);
        } else if (effOff.zoneId === z.id || effOff.n1Set.has(z.id)) {
          coveringOfficeIds.push(effOff.summary.unitId);
        }
      }

      // Localized event epicenters on this zone
      const zEvents = eventsByZone[z.id] || [];
      const hasActiveEvent = zEvents.length > 0;
      const activeEventIds = [];
      const activeEventTitles = [];
      let zoneEpiCovPct = null;
      let zoneEpiStatus = null;
      let zoneEpiSurgeMult = 1.0;

      if (hasActiveEvent) {
        let worstCov = Infinity;
        let worstStatus = 'covered';
        let worstSurge = 1.0;
        for (let ei = 0; ei < zEvents.length; ei++) {
          const item = zEvents[ei];
          const ev = item.ev;
          const affDomains = item.affDomains;
          activeEventIds.push(ev.id || ev.uid || ('ev_' + ei));
          if (ev.title) activeEventTitles.push(ev.title);

          let evCov = zoneCov;
          if (affDomains.length > 0) {
            let sumC = 0;
            for (let ai = 0; ai < affDomains.length; ai++) {
              const dId = affDomains[ai];
              sumC += bestCovByZoneDom[z.id][dId] !== undefined ? bestCovByZoneDom[z.id][dId] : zoneCov;
            }
            evCov = sumC / affDomains.length;
          }

          const evCovPct = Math.round(clamp(evCov, 0, 1) * 100);
          let evStatus;
          let evSurge;
          if (evCov >= 0.80) {
            evStatus = 'covered';
            evSurge = round3(clamp(1.0 - (evCov - 0.70) * 0.45, 0.84, 1.0));
          } else if (evCov < 0.65) {
            evStatus = 'exposed';
            evSurge = round3(clamp(1.0 + (0.65 - evCov) * 0.30, 1.0, 1.12));
          } else {
            evStatus = 'partial';
            evSurge = 1.0;
          }

          epicenters.push({
            eventUid: ev.uid || ev.id || ('ev_' + ei),
            eventId: ev.id || ev.uid || ('ev_' + ei),
            title: ev.title || '',
            zoneId: z.id,
            zoneName: z.name,
            coveragePct: evCovPct,
            status: evStatus,
            surgeMult: evSurge,
            affectedDomains: affDomains
          });

          if (evCov < worstCov) {
            worstCov = evCov;
            worstStatus = evStatus;
            worstSurge = evSurge;
          }
        }
        zoneEpiCovPct = Math.round(clamp(worstCov, 0, 1) * 100);
        zoneEpiStatus = worstStatus;
        zoneEpiSurgeMult = worstSurge;
      }

      const pop = Math.max(1, z.population || 1);
      totalPop += pop;
      popWeightedCovSum += pop * coveragePct;
      if (isUncovered) {
        uncoveredPop += pop;
        uncoveredList.push({ id: z.id, coveragePct, population: pop });
      }

      zonesSummary[z.id] = {
        zoneId: z.id,
        name: z.name,
        isHq: Boolean(z.isHq),
        population: z.population || 0,
        distanceFromHq: z.distanceFromHq || 0,
        coveragePct,
        isUncovered,
        status,
        coveringOfficeIds,
        primaryOfficeIds,
        totalDemand: zd.totalDemand,
        topDomains: zd.topDomains,
        domainAccess: zoneDomainAccess[z.id],
        hasActiveEvent,
        activeEventIds,
        activeEventTitles,
        epicenterCoveragePct: zoneEpiCovPct,
        epicenterResponseStatus: zoneEpiStatus,
        epicenterSurgeMult: zoneEpiSurgeMult
      };
    }

    uncoveredList.sort((a, b) => (a.coveragePct !== b.coveragePct ? a.coveragePct - b.coveragePct : b.population - a.population));
    const uncoveredZoneIds = uncoveredList.map((u) => u.id);
    const uncoveredZoneCount = uncoveredZoneIds.length;
    const avgCoveragePct = totalPop > 0 ? Math.round(clamp(popWeightedCovSum / totalPop, 0, 100)) : 100;

    // 11. Regional neglect penalty & election boost (strictly bounded)
    const uncoveredPopShare = totalPop > 0 ? uncoveredPop / totalPop : 0;
    const avgDeficit = Math.max(0, (75 - avgCoveragePct) / 100);
    let exposedEpicenterCount = 0;
    for (let i = 0; i < epicenters.length; i++) {
      if (epicenters[i].status === 'exposed') exposedEpicenterCount++;
    }

    const rawNeglect =
      uncoveredZoneCount === 0
        ? 0
        : uncoveredPopShare * 0.036 + avgDeficit * 0.045 + exposedEpicenterCount * 0.004;
    const regionalNeglectPenalty = Math.round(clamp(rawNeglect, 0, 0.035) * 10000) / 10000;

    const rawElectionBoost =
      uncoveredZoneCount === 0
        ? 0
        : uncoveredPopShare * 4.5 + avgDeficit * 6.0 + exposedEpicenterCount * 0.6;
    const electionRegionalBoost = round2(clamp(rawElectionBoost, 0, 4.0));

    return {
      scale: layer.scale,
      hqZoneId,
      avgCoveragePct,
      uncoveredZoneCount,
      uncoveredZoneIds,
      regionalNeglectPenalty,
      electionRegionalBoost,
      dxFulfillment,
      civilRegDxMitigation: round2(civilRegDxMitigation),
      domainSpatialMult,
      zones: zonesSummary,
      offices,
      epicenters
    };
  }

  // =========================================================================
  // Regional Office Preset Suggester
  // =========================================================================
  function collectSubtreeUnits(org, rootId) {
    const out = [];
    if (!org || !Array.isArray(org.units) || !rootId) return out;
    const stack = [rootId];
    const visited = {};
    while (stack.length > 0) {
      const curId = stack.pop();
      if (visited[curId]) continue;
      visited[curId] = true;
      for (let i = 0; i < org.units.length; i++) {
        const u = org.units[i];
        if (!u) continue;
        if (u.id === curId) out.push(u);
        if (u.parentId === curId && !visited[u.id]) stack.push(u.id);
      }
    }
    return out;
  }

  function suggestRegionalOfficePreset(org, zone) {
    const tier = (org && org.tier) || 'municipality';
    const domainMap = getDomainMap();

    // 1. Pick top 2 distinct valid 'field' domains derived from zone traits & weights
    let selectedDomains;
    if (zone && zone.domainWeights && typeof zone.domainWeights === 'object') {
      const scored = FIELD_DOMAIN_IDS.filter((dId) => Boolean(domainMap[dId])).map((dId, idx) => {
        let sc = typeof zone.domainWeights[dId] === 'number' ? zone.domainWeights[dId] : 1.0;
        if (org && org.domainWeights && typeof org.domainWeights[dId] === 'number') {
          sc *= 0.85 + 0.15 * org.domainWeights[dId];
        }
        if (typeof zone.agingPct === 'number' && zone.agingPct >= 34 && dId === 'elder_welfare') sc += 0.18;
        if (typeof zone.disasterRisk === 'number' && zone.disasterRisk >= 0.65 && (dId === 'disaster' || dId === 'infra_urban')) sc += 0.16;
        if ((zone.terrain === 'mountain' || zone.kind === 'mountain_rural' || zone.kind === 'agricultural') && dId === 'agri_region') sc += 0.12;
        if ((zone.terrain === 'urban_plain' || zone.kind === 'metro' || zone.kind === 'suburban') && (dId === 'civil_reg' || dId === 'child_edu')) sc += 0.10;
        return { dId, idx, sc };
      });
      scored.sort((a, b) => (b.sc !== a.sc ? b.sc - a.sc : a.idx - b.idx));
      selectedDomains = scored.slice(0, 2).map((item) => item.dId);
    } else {
      selectedDomains = ['civil_reg', 'elder_welfare'];
    }
    if (selectedDomains.length === 0) selectedDomains = ['civil_reg', 'elder_welfare'];

    // 2. Find best valid parentId (depth-1 non-enterprise dept/bureau matching selected domains)
    let parentId = null;
    if (org && Array.isArray(org.units) && org.units.length > 0) {
      const rootUnit = findUnitById(org, org.rootUnitId) || org.units.find((u) => u && u.parentId === null) || org.units[0];
      const rootId = rootUnit ? rootUnit.id : null;
      const topDepts = org.units.filter((u) => u && u.parentId === rootId && !u.isEnterprise && !u.abolishedDate);

      if (topDepts.length > 0) {
        let bestDept = null;
        let bestScore = -1;
        const d0 = selectedDomains[0];
        const d1 = selectedDomains[1];

        for (let i = 0; i < topDepts.length; i++) {
          const dept = topDepts[i];
          const subtree = collectSubtreeUnits(org, dept.id);
          let score = 0;
          for (let j = 0; j < subtree.length; j++) {
            const su = subtree[j];
            if (!Array.isArray(su.domains)) continue;
            if (d0 && su.domains.indexOf(d0) !== -1) score += 3;
            if (d1 && su.domains.indexOf(d1) !== -1) score += 1;
          }
          if (score > bestScore) {
            bestScore = score;
            bestDept = dept;
          }
        }

        if (bestScore > 0 && bestDept) {
          parentId = bestDept.id;
        } else {
          const matched = topDepts.find((u) => /地方|市民|地域|健康|都市|国土|事業|総務/.test(u.name || ''));
          parentId = (matched || topDepts[0]).id;
        }
      } else {
        parentId = rootId;
      }
    }

    // 3. Tier-appropriate Japanese name with collision avoidance
    const place = String((zone && zone.name) || '地域').trim().replace(/庁$/, '') || '地域';
    const d0 = selectedDomains[0];
    let baseName;
    if (tier === 'ministry') {
      if (d0 === 'infra_urban' || d0 === 'disaster') baseName = place + '地方整備事務所';
      else if (d0 === 'health_infect' || d0 === 'medical_hosp' || d0 === 'elder_welfare' || d0 === 'child_edu') baseName = place + '地方厚生事務所';
      else if (d0 === 'agri_region') baseName = place + '地方農政事務所';
      else if (d0 === 'env_sanitation') baseName = place + '地方環境事務所';
      else baseName = place + '総合地方事務所';
    } else if (tier === 'prefecture') {
      if (d0 === 'infra_urban' || d0 === 'disaster') baseName = place + '土木事務所';
      else if (d0 === 'health_infect' || d0 === 'medical_hosp') baseName = place + '保健所';
      else if (d0 === 'elder_welfare' || d0 === 'child_edu') baseName = place + '福祉事務所';
      else if (d0 === 'agri_region') baseName = place + '農林振興事務所';
      else baseName = place + '地域振興事務所';
    } else if (tier === 'agency') {
      if (d0 === 'medical_hosp' || d0 === 'health_infect') baseName = place + '医療・保健分所';
      else if (d0 === 'infra_urban' || d0 === 'disaster') baseName = place + '施設管理事務所';
      else baseName = place + '地域事業所';
    } else {
      if (d0 === 'infra_urban' || d0 === 'disaster') baseName = place + '土木出張所';
      else if (d0 === 'health_infect' || d0 === 'medical_hosp') baseName = place + '保健福祉支所';
      else if (d0 === 'civil_reg' || d0 === 'elder_welfare' || d0 === 'child_edu') baseName = place + '総合支所';
      else baseName = place + '支所';
    }

    const existingNames = new Set();
    if (org && Array.isArray(org.units)) {
      org.units.forEach((u) => {
        if (u && u.name) existingNames.add(u.name);
      });
    }
    if (org && Array.isArray(org.pendingReorgs)) {
      org.pendingReorgs.forEach((pr) => {
        if (pr && pr.payload && pr.payload.name) existingNames.add(pr.payload.name);
        if (pr && Array.isArray(pr.createdUnits)) {
          pr.createdUnits.forEach((cu) => {
            if (cu && cu.name) existingNames.add(cu.name);
          });
        }
      });
    }

    let finalName = baseName;
    if (existingNames.has(finalName)) {
      const candidates = [baseName + '（分所）', baseName + '第二'];
      let picked = null;
      for (let i = 0; i < candidates.length; i++) {
        if (!existingNames.has(candidates[i])) {
          picked = candidates[i];
          break;
        }
      }
      let num = 2;
      while (!picked) {
        const cand = baseName + '（' + num + '）';
        if (!existingNames.has(cand)) picked = cand;
        num++;
      }
      finalName = picked;
    }

    return {
      name: finalName,
      unitType: '所・支所・事務所',
      parentId,
      quota: 5,
      domains: selectedDomains,
      regionId: zone && zone.id ? zone.id : null,
      isRegionalOffice: true
    };
  }

  // =========================================================================
  // Organic Shared-Edge Fractal Borders, Auto-Fit Bounds & Trunk Roads (v1.5)
  // =========================================================================
  function parseZonePoints(pointsStr) {
    if (!pointsStr || typeof pointsStr !== 'string') return [];
    const tokens = pointsStr.trim().split(/\s+/);
    const pts = [];
    for (let i = 0; i < tokens.length; i++) {
      const parts = tokens[i].split(',');
      if (parts.length !== 2) continue;
      const x = Number(parts[0]);
      const y = Number(parts[1]);
      if (Number.isFinite(x) && Number.isFinite(y)) pts.push([x, y]);
    }
    return pts;
  }

  function canonicalEdgeKey(p1, p2) {
    const swapped = p1[0] > p2[0] || (p1[0] === p2[0] && p1[1] > p2[1]);
    const a = swapped ? p2 : p1;
    const b = swapped ? p1 : p2;
    return `${Math.round(a[0])},${Math.round(a[1])}|${Math.round(b[0])},${Math.round(b[1])}`;
  }

  function jitterSharedEdge(p1, p2, seed, depth, roughness) {
    const swapped = p1[0] > p2[0] || (p1[0] === p2[0] && p1[1] > p2[1]);
    const a = swapped ? p2 : p1;
    const b = swapped ? p1 : p2;
    const edgeHash =
      (Math.imul(Math.round(a[0] * 10), 73856093) ^
        Math.imul(Math.round(a[1] * 10), 19349663) ^
        Math.imul(Math.round(b[0] * 10), 83492791) ^
        Math.imul(Math.round(b[1] * 10), 2971215073) ^
        (seed || 1)) >>> 0;
    const localRng = createPRNG(edgeHash || 1);

    function subdivide(ptA, ptB, d, amp) {
      if (d <= 0) return [ptA];
      const dx = ptB[0] - ptA[0];
      const dy = ptB[1] - ptA[1];
      const len = Math.hypot(dx, dy);
      if (len < 14) return [ptA];
      const mx = (ptA[0] + ptB[0]) * 0.5;
      const my = (ptA[1] + ptB[1]) * 0.5;
      const nx = -dy / len;
      const ny = dx / len;
      const maxShift = Math.min(13, len * amp);
      const offset = (localRng() - 0.5) * 2 * maxShift;
      const mid = [
        clamp(Math.round((mx + nx * offset) * 10) / 10, 2, MAP_W - 2),
        clamp(Math.round((my + ny * offset) * 10) / 10, 2, MAP_H - 2)
      ];
      return subdivide(ptA, mid, d - 1, amp * 0.56).concat(subdivide(mid, ptB, d - 1, amp * 0.56));
    }

    const pts = subdivide(a, b, depth, roughness).concat([b]);
    return swapped ? pts.reverse() : pts;
  }

  function buildOrganicPolygons(layer, seed) {
    const byZoneId = {};
    const zones = (layer && Array.isArray(layer.zones)) ? layer.zones : [];
    const parsedByZone = {};
    const edgeCounts = {};

    for (let i = 0; i < zones.length; i++) {
      const z = zones[i];
      const pts = parseZonePoints(z.points);
      parsedByZone[z.id] = pts;
      for (let k = 0; k < pts.length; k++) {
        const p1 = pts[k];
        const p2 = pts[(k + 1) % pts.length];
        const key = canonicalEdgeKey(p1, p2);
        edgeCounts[key] = (edgeCounts[key] || 0) + 1;
      }
    }

    let minX = MAP_W;
    let minY = MAP_H;
    let maxX = 0;
    let maxY = 0;
    const baseSeed = Number(seed) || 1337;

    for (let i = 0; i < zones.length; i++) {
      const z = zones[i];
      const pts = parsedByZone[z.id];
      if (!pts || pts.length < 3) {
        byZoneId[z.id] = z.points || '';
        continue;
      }
      const out = [];
      for (let k = 0; k < pts.length; k++) {
        const p1 = pts[k];
        const p2 = pts[(k + 1) % pts.length];
        const key = canonicalEdgeKey(p1, p2);
        const isCoast = (edgeCounts[key] || 1) === 1;
        const seg = jitterSharedEdge(p1, p2, baseSeed, 2, isCoast ? 0.145 : 0.085);
        // Append all except last point (next edge starts at p2)
        for (let s = 0; s < seg.length - 1; s++) {
          const pt = seg[s];
          out.push(pt);
          if (pt[0] < minX) minX = pt[0];
          if (pt[1] < minY) minY = pt[1];
          if (pt[0] > maxX) maxX = pt[0];
          if (pt[1] > maxY) maxY = pt[1];
        }
      }
      byZoneId[z.id] = out.map((v) => `${v[0]},${v[1]}`).join(' ');
    }

    if (minX >= maxX || minY >= maxY) {
      minX = 0; minY = 0; maxX = MAP_W; maxY = MAP_H;
    }

    return {
      byZoneId,
      bounds: { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY }
    };
  }

  function computeLayerBounds(layer, seed) {
    const org = buildOrganicPolygons(layer, seed);
    const b = org.bounds;
    const padX = Math.max(26, b.width * 0.08);
    const padY = Math.max(22, b.height * 0.09);
    let vx = Math.max(0, b.minX - padX);
    let vy = Math.max(0, b.minY - padY);
    let vw = Math.min(MAP_W - vx, b.width + padX * 2);
    let vh = Math.min(MAP_H - vy, b.height + padY * 2);

    // Maintain natural 800:560 aspect ratio around land center
    const targetAspect = MAP_W / MAP_H;
    const curAspect = vw / Math.max(1, vh);
    if (curAspect < targetAspect) {
      const nextW = Math.min(MAP_W, vh * targetAspect);
      vx = clamp(vx - (nextW - vw) * 0.5, 0, Math.max(0, MAP_W - nextW));
      vw = nextW;
    } else if (curAspect > targetAspect) {
      const nextH = Math.min(MAP_H, vw / targetAspect);
      vy = clamp(vy - (nextH - vh) * 0.5, 0, Math.max(0, MAP_H - nextH));
      vh = nextH;
    }

    return {
      vx: Math.round(vx),
      vy: Math.round(vy),
      vw: Math.max(120, Math.round(vw)),
      vh: Math.max(84, Math.round(vh)),
      viewBox: `${Math.round(vx)} ${Math.round(vy)} ${Math.max(120, Math.round(vw))} ${Math.max(84, Math.round(vh))}`,
      organic: org
    };
  }

  function buildTrunkRoads(layer) {
    const zones = (layer && Array.isArray(layer.zones)) ? layer.zones : [];
    const byId = {};
    let hq = null;
    for (let i = 0; i < zones.length; i++) {
      byId[zones[i].id] = zones[i];
      if (zones[i].isHq) hq = zones[i];
    }
    if (!hq && zones.length > 0) hq = zones[0];
    if (!hq) return { primary: [], secondary: [] };

    const visited = {};
    visited[hq.id] = true;
    const queue = [hq.id];
    const primary = [];
    const treeEdges = {};

    while (queue.length > 0) {
      const curId = queue.shift();
      const cur = byId[curId];
      if (!cur || !Array.isArray(cur.neighbors)) continue;
      // Sort neighbors by population descending so main arteries serve populous corridors first
      const nbs = cur.neighbors
        .map((id) => byId[id])
        .filter(Boolean)
        .sort((a, b) => (b.population || 0) - (a.population || 0));
      for (let i = 0; i < nbs.length; i++) {
        const nb = nbs[i];
        if (visited[nb.id]) continue;
        visited[nb.id] = true;
        queue.push(nb.id);
        const ek = cur.id < nb.id ? `${cur.id}|${nb.id}` : `${nb.id}|${cur.id}`;
        treeEdges[ek] = true;
        const mx = (cur.cx + nb.cx) * 0.5;
        const my = (cur.cy + nb.cy) * 0.5;
        const dx = nb.cx - cur.cx;
        const dy = nb.cy - cur.cy;
        const bend = ((cur.cx + nb.cy) % 2 === 0 ? 1 : -1) * 0.09;
        primary.push({
          x1: cur.cx,
          y1: cur.cy,
          qx: Math.round(mx - dy * bend),
          qy: Math.round(my + dx * bend),
          x2: nb.cx,
          y2: nb.cy
        });
      }
    }

    // Add a small number of secondary ring/corridor links between populous adjacent zones
    const secondary = [];
    const seenSec = {};
    for (let i = 0; i < zones.length; i++) {
      const z = zones[i];
      if (!Array.isArray(z.neighbors)) continue;
      for (let k = 0; k < z.neighbors.length; k++) {
        const nb = byId[z.neighbors[k]];
        if (!nb) continue;
        const ek = z.id < nb.id ? `${z.id}|${nb.id}` : `${nb.id}|${z.id}`;
        if (treeEdges[ek] || seenSec[ek]) continue;
        if (Math.hypot(z.cx - nb.cx, z.cy - nb.cy) < 170 && secondary.length < Math.ceil(zones.length * 0.45)) {
          seenSec[ek] = true;
          secondary.push({ x1: z.cx, y1: z.cy, x2: nb.cx, y2: nb.cy });
        }
      }
    }

    return { primary, secondary };
  }

  // =========================================================================
  // v2.0 Phase 1: Seamless 3-Level Nested Continuous World Engine
  // (Nation -> 16-20 Prefectures -> ALL 120-160 Municipalities -> Player Districts)
  // =========================================================================
  const OTHER_MUNI_PREFIXES = [
    '北', '南', '東', '西', '中', '新', '大', '小', '上', '下', '高', '広', '清', '青', '白', '赤',
    '黒', '緑', '松', '桜', '杉', '楓', '富士', '朝日', '夕陽', '星', '月', '海', '山', '川', '森', '野'
  ];
  const OTHER_MUNI_STEMS = [
    '原', '川', '山', '浜', '岡', '谷', '田', '林', '島', '浦', '崎', '坂', '沢', '野', '丘', '里',
    '見', '津', '城', '宮', '橋', '井', '沼', '峰', '滝', '平', '郷', '森', '港', '台', '園', '岬'
  ];

  function pointInPoly2D(px, py, poly) {
    if (!poly || poly.length < 3) return false;
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const xi = poly[i][0], yi = poly[i][1];
      const xj = poly[j][0], yj = poly[j][1];
      const intersect = ((yi > py) !== (yj > py)) &&
        (px < ((xj - xi) * (py - yi)) / ((yj - yi) || 1e-12) + xi);
      if (intersect) inside = !inside;
    }
    return inside;
  }

  function polyBounds2D(poly) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let i = 0; i < poly.length; i++) {
      const x = poly[i][0], y = poly[i][1];
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
    return { minX, minY, maxX, maxY, width: Math.max(0.1, maxX - minX), height: Math.max(0.1, maxY - minY) };
  }

  function sampleSitesInsideConvexPoly(poly, count, rng) {
    const m = polyMetrics(poly);
    const sites = [[m.cx, m.cy]];
    if (count <= 1) return sites;
    const n = poly.length;
    const needed = count - 1;
    const startAng = rng() * Math.PI * 2;
    for (let i = 0; i < needed; i++) {
      const tVert = ((i + 0.5) / needed) * n;
      const vIdx = Math.floor(tVert) % n;
      const nxtIdx = (vIdx + 1) % n;
      const frac = tVert - Math.floor(tVert);
      const bx = poly[vIdx][0] + (poly[nxtIdx][0] - poly[vIdx][0]) * frac;
      const by = poly[vIdx][1] + (poly[nxtIdx][1] - poly[vIdx][1]) * frac;
      const r = 0.42 + rng() * 0.34;
      const sx = m.cx + (bx - m.cx) * r + Math.cos(startAng + i) * 0.35;
      const sy = m.cy + (by - m.cy) * r + Math.sin(startAng + i) * 0.35;
      sites.push(pointInPoly2D(sx, sy, poly) ? [sx, sy] : [m.cx + (bx - m.cx) * 0.45, m.cy + (by - m.cy) * 0.45]);
    }
    return sites;
  }

  function subdivideConvexPolyVoronoi(parentPoly, count, rng) {
    if (!parentPoly || parentPoly.length < 3) return [];
    const targetCount = Math.max(2, count);
    let sites = sampleSitesInsideConvexPoly(parentPoly, targetCount, rng);

    function computeCells(curSites) {
      const cells = [];
      for (let i = 0; i < curSites.length; i++) {
        let cell = parentPoly.slice();
        const ax = curSites[i][0], ay = curSites[i][1];
        for (let j = 0; j < curSites.length; j++) {
          if (j === i) continue;
          cell = clipPolyHalfPlane(cell, ax, ay, curSites[j][0], curSites[j][1]);
          if (cell.length < 3) break;
        }
        cells.push(cell);
      }
      return cells;
    }

    // 2 rounds of Lloyd relaxation inside parentPoly for balanced municipal shapes
    for (let iter = 0; iter < 2; iter++) {
      const cells = computeCells(sites);
      for (let i = 0; i < sites.length; i++) {
        if (cells[i] && cells[i].length >= 3) {
          const cm = polyMetrics(cells[i]);
          if (Math.abs(cm.area) > 1e-4) {
            sites[i] = [cm.cx, cm.cy];
          }
        }
      }
    }

    const finalCells = computeCells(sites);
    const out = [];
    for (let i = 0; i < finalCells.length; i++) {
      const raw = finalCells[i];
      if (!raw || raw.length < 3) continue;
      const cleaned = [];
      for (let k = 0; k < raw.length; k++) {
        const vx = Math.round(raw[k][0] * 100) / 100;
        const vy = Math.round(raw[k][1] * 100) / 100;
        const prev = cleaned[cleaned.length - 1];
        if (!prev || Math.hypot(prev[0] - vx, prev[1] - vy) > 0.08) {
          cleaned.push([vx, vy]);
        }
      }
      if (cleaned.length > 1 && Math.hypot(cleaned[0][0] - cleaned[cleaned.length - 1][0], cleaned[0][1] - cleaned[cleaned.length - 1][1]) <= 0.08) {
        cleaned.pop();
      }
      if (cleaned.length >= 3) {
        const cm = polyMetrics(cleaned);
        if (Math.abs(cm.area) > 0.5) {
          out.push({ poly: cleaned, cx: cm.cx, cy: cm.cy, area: Math.abs(cm.area) });
        }
      }
    }
    return out;
  }

  function insertTJunctions(poly, candidatePoints) {
    if (!poly || poly.length < 3 || !candidatePoints || candidatePoints.length === 0) return poly;
    const out = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      out.push(a);
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const lenSq = dx * dx + dy * dy;
      if (lenSq < 1e-4) continue;
      const len = Math.sqrt(lenSq);
      const splits = [];
      for (let k = 0; k < candidatePoints.length; k++) {
        const p = candidatePoints[k];
        const t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lenSq;
        if (t <= 0.015 || t >= 0.985) continue;
        const px = a[0] + t * dx;
        const py = a[1] + t * dy;
        if (Math.hypot(p[0] - px, p[1] - py) < 0.35 && len * t > 0.25 && len * (1 - t) > 0.25) {
          splits.push({ t, pt: p });
        }
      }
      if (splits.length > 0) {
        splits.sort((u, v) => u.t - v.t);
        for (let s = 0; s < splits.length; s++) {
          const prev = out[out.length - 1];
          if (Math.hypot(prev[0] - splits[s].pt[0], prev[1] - splits[s].pt[1]) > 0.15) {
            out.push(splits[s].pt);
          }
        }
      }
    }
    return out;
  }

  function jitterSubEdgeWorld(p1, p2, seed, depth, roughness) {
    const swapped = p1[0] > p2[0] || (p1[0] === p2[0] && p1[1] > p2[1]);
    const a = swapped ? p2 : p1;
    const b = swapped ? p1 : p2;
    const edgeHash =
      (Math.imul(Math.round(a[0] * 100), 73856093) ^
        Math.imul(Math.round(a[1] * 100), 19349663) ^
        Math.imul(Math.round(b[0] * 100), 83492791) ^
        Math.imul(Math.round(b[1] * 100), 2971215073) ^
        (seed || 1)) >>> 0;
    const localRng = createPRNG(edgeHash || 1);

    function subdivide(ptA, ptB, d, amp) {
      if (d <= 0) return [ptA];
      const dx = ptB[0] - ptA[0];
      const dy = ptB[1] - ptA[1];
      const len = Math.hypot(dx, dy);
      if (len < 1.8) return [ptA];
      const mx = (ptA[0] + ptB[0]) * 0.5;
      const my = (ptA[1] + ptB[1]) * 0.5;
      const nx = -dy / len;
      const ny = dx / len;
      const maxShift = Math.min(8.5, len * amp);
      const offset = (localRng() - 0.5) * 2 * maxShift;
      const mid = [
        Math.round((mx + nx * offset) * 100) / 100,
        Math.round((my + ny * offset) * 100) / 100
      ];
      return subdivide(ptA, mid, d - 1, amp * 0.55).concat(subdivide(mid, ptB, d - 1, amp * 0.55));
    }

    const pts = subdivide(a, b, depth, roughness).concat([b]);
    return swapped ? pts.reverse() : pts;
  }

  function organicizeWorldPolygon(poly, seed, depth, roughness) {
    if (!poly || poly.length < 3) return poly || [];
    const out = [];
    for (let i = 0; i < poly.length; i++) {
      const p1 = poly[i];
      const p2 = poly[(i + 1) % poly.length];
      const seg = jitterSubEdgeWorld(p1, p2, seed, depth, roughness);
      for (let s = 0; s < seg.length - 1; s++) out.push(seg[s]);
    }
    return out;
  }

  function buildSeamlessWorld(state) {
    const gm = ensureMapState(state);
    if (!gm || !gm.national || !Array.isArray(gm.national.zones)) return null;

    const seed = Number(gm.seed) || 1337;
    const natZones = gm.national.zones;
    const prefLayerZones = (gm.prefecture && gm.prefecture.zones) || [];
    const muniLayerZones = (gm.municipality && gm.municipality.zones) || [];

    const playerPrefZone = natZones.find((z) => z.isPlayerPrefecture) || natZones[0];
    const playerMuniZone = prefLayerZones.find((z) => z.isPlayerMunicipality) || prefLayerZones[0];

    const prefectures = [];
    const prefById = {};
    const municipalities = [];
    const muniById = {};
    const munisByPrefId = {};
    const districts = [];
    const distById = {};

    const usedOtherMuniNames = new Set();
    prefLayerZones.forEach((z) => { if (z && z.name) usedOtherMuniNames.add(z.name); });

    const natEdgeCounts = {};
    const parsedNatPolys = {};
    for (let i = 0; i < natZones.length; i++) {
      const z = natZones[i];
      const pts = parseZonePoints(z.points);
      parsedNatPolys[z.id] = pts;
      for (let k = 0; k < pts.length; k++) {
        const key = canonicalEdgeKey(pts[k], pts[(k + 1) % pts.length]);
        natEdgeCounts[key] = (natEdgeCounts[key] || 0) + 1;
      }
    }

    // 1. Subdivide EVERY prefecture into nested municipalities strictly inside its convex polygon
    let playerMuniNested = null;
    for (let i = 0; i < natZones.length; i++) {
      const pz = natZones[i];
      const pPoly = parsedNatPolys[pz.id];
      if (!pPoly || pPoly.length < 3) continue;
      const isPlayerPref = Boolean(playerPrefZone && pz.id === playerPrefZone.id);
      const localRng = createPRNG((seed ^ Math.imul(i + 17, 2654435761)) >>> 0);
      const targetMuniCount = isPlayerPref ? Math.max(4, prefLayerZones.length) : (6 + Math.floor(localRng() * 3));
      let rawSubCells = subdivideConvexPolyVoronoi(pPoly, targetMuniCount, localRng);
      // Fallback if rare degenerate clipping gave fewer than target for player prefecture
      if (isPlayerPref && rawSubCells.length < prefLayerZones.length) {
        rawSubCells = subdivideConvexPolyVoronoi(pPoly, prefLayerZones.length + 2, createPRNG((seed + 9991) >>> 0));
      }

      // Sort sub-cells by distance from prefecture centroid so index 0 is central capital city
      const pm = polyMetrics(pPoly);
      rawSubCells.sort((a, b) => Math.hypot(a.cx - pm.cx, a.cy - pm.cy) - Math.hypot(b.cx - pm.cx, b.cy - pm.cy));

      const prefMuniList = [];
      const boundaryPts = [];

      if (isPlayerPref) {
        // Order player prefecture's official zones: HQ first, then by distanceFromHq ascending
        const orderedPrefZones = prefLayerZones.slice().sort((a, b) => {
          if (a.isHq && !b.isHq) return -1;
          if (!a.isHq && b.isHq) return 1;
          return (a.distanceFromHq || 0) - (b.distanceFromHq || 0);
        });
        for (let k = 0; k < orderedPrefZones.length; k++) {
          const mz = orderedPrefZones[k];
          const cell = rawSubCells[Math.min(k, rawSubCells.length - 1)];
          if (!cell) continue;
          cell.poly.forEach((pt) => boundaryPts.push(pt));
          const mObj = {
            id: mz.id,
            level: 'prefecture',
            name: mz.name,
            parentPrefId: pz.id,
            parentPrefName: pz.name,
            isPlayerPref: true,
            isPlayerMunicipality: Boolean(mz.isPlayerMunicipality),
            isHq: Boolean(mz.isHq),
            kind: mz.kind,
            terrain: mz.terrain,
            population: mz.population || 0,
            agingPct: mz.agingPct || 28,
            disasterRisk: mz.disasterRisk || 0.4,
            distanceFromHq: mz.distanceFromHq || 0,
            domainWeights: mz.domainWeights || {},
            rawPoly: cell.poly,
            worldCx: cell.cx,
            worldCy: cell.cy,
            bounds: polyBounds2D(cell.poly),
            zoneRef: mz
          };
          prefMuniList.push(mObj);
          municipalities.push(mObj);
          muniById[mObj.id] = mObj;
          if (mObj.isPlayerMunicipality) playerMuniNested = mObj;
        }
      } else {
        // Other prefectures: generate rich realistic municipalities whose populations sum strictly to pz.population
        const kinds = ['capital', 'metro', 'suburban', 'industrial', 'coastal', 'agricultural', 'mountain_rural'];
        const terrains = ['urban_plain', 'coastal_plain', 'basin', 'hills', 'mountain'];
        const rawPopWeights = [];
        let wSum = 0;
        for (let k = 0; k < rawSubCells.length; k++) {
          const w = (k === 0 ? 2.6 : 1.0 / Math.pow(k + 0.85, 0.72)) * (0.85 + localRng() * 0.3);
          rawPopWeights.push(w);
          wSum += w;
        }
        const prefTotalPop = Math.max(50000, pz.population || 500000);
        let popAssigned = 0;
        for (let k = 0; k < rawSubCells.length; k++) {
          const cell = rawSubCells[k];
          cell.poly.forEach((pt) => boundaryPts.push(pt));
          const pop = k === rawSubCells.length - 1
            ? Math.max(3000, prefTotalPop - popAssigned)
            : Math.max(4000, Math.round((prefTotalPop * rawPopWeights[k]) / Math.max(0.01, wSum)));
          popAssigned += pop;

          const suffix = k === 0 || pop >= 65000 ? '市' : pop >= 18000 ? '町' : '村';
          let mName = '';
          for (let tries = 0; tries < 24; tries++) {
            const pre = OTHER_MUNI_PREFIXES[Math.floor(localRng() * OTHER_MUNI_PREFIXES.length)];
            const stem = OTHER_MUNI_STEMS[Math.floor(localRng() * OTHER_MUNI_STEMS.length)];
            if (pre === stem) continue;
            const cand = `${pre}${stem}${suffix}`;
            if (!usedOtherMuniNames.has(cand)) {
              mName = cand;
              break;
            }
          }
          if (!mName) mName = `${pz.name.replace(/(都|道|府|県)$/, '')}${k + 1}${suffix}`;
          usedOtherMuniNames.add(mName);

          const mKind = k === 0 ? 'core_city' : kinds[Math.min(kinds.length - 1, Math.floor(1 + (k / rawSubCells.length) * (kinds.length - 1)))];
          const mTerrain = k === 0 ? 'urban_plain' : terrains[Math.floor(localRng() * terrains.length)];
          const agingPct = clamp(Math.round(((pz.agingPct || 29) + (k === 0 ? -4.5 : (k - 1) * 2.2) + (localRng() - 0.5) * 4) * 10) / 10, 17, 52);
          const disasterRisk = clamp(Math.round(((pz.disasterRisk || 0.45) + (localRng() - 0.5) * 0.28) * 100) / 100, 0.15, 0.92);
          const mId = `nm_${pz.id}_${k}`;
          const mObj = {
            id: mId,
            level: 'prefecture',
            name: mName,
            parentPrefId: pz.id,
            parentPrefName: pz.name,
            isPlayerPref: false,
            isPlayerMunicipality: false,
            isHq: k === 0,
            kind: mKind,
            terrain: mTerrain,
            population: pop,
            agingPct,
            disasterRisk,
            distanceFromHq: k === 0 ? 0 : Math.min(3, Math.ceil(k / 2)),
            domainWeights: Object.assign({}, pz.domainWeights || {}),
            rawPoly: cell.poly,
            worldCx: cell.cx,
            worldCy: cell.cy,
            bounds: polyBounds2D(cell.poly),
            zoneRef: null
          };
          prefMuniList.push(mObj);
          municipalities.push(mObj);
          muniById[mObj.id] = mObj;
        }
      }

      munisByPrefId[pz.id] = prefMuniList;

      // Insert T-junction vertices from child municipalities onto prefecture polygon so borders match 100%
      const prefPolyWithT = insertTJunctions(pPoly, boundaryPts);
      const organicPrefPoly = organicizeWorldPolygon(prefPolyWithT, seed, 2, 0.11);
      const pObj = {
        id: pz.id,
        level: 'national',
        name: pz.name,
        blockId: pz.blockId,
        isPlayerPrefecture: isPlayerPref,
        isHq: Boolean(pz.isHq),
        kind: pz.kind,
        terrain: pz.terrain,
        population: pz.population || 0,
        agingPct: pz.agingPct || 28,
        disasterRisk: pz.disasterRisk || 0.45,
        distanceFromHq: pz.distanceFromHq || 0,
        neighbors: pz.neighbors || [],
        domainWeights: pz.domainWeights || {},
        rawPoly: prefPolyWithT,
        organicPoly: organicPrefPoly,
        worldCx: pm.cx,
        worldCy: pm.cy,
        bounds: polyBounds2D(organicPrefPoly),
        zoneRef: pz
      };
      prefectures.push(pObj);
      prefById[pObj.id] = pObj;
    }

    // 2. Subdivide Player Municipality into nested Districts strictly inside playerMuniNested
    if (!playerMuniNested && playerPrefZone && munisByPrefId[playerPrefZone.id] && munisByPrefId[playerPrefZone.id].length > 0) {
      playerMuniNested = munisByPrefId[playerPrefZone.id][0];
    }
    const distBoundaryPts = [];
    if (playerMuniNested && playerMuniNested.rawPoly && playerMuniNested.rawPoly.length >= 3 && muniLayerZones.length > 0) {
      const dRng = createPRNG((seed ^ 0x51f29a3b) >>> 0);
      let rawDistCells = subdivideConvexPolyVoronoi(playerMuniNested.rawPoly, muniLayerZones.length, dRng);
      if (rawDistCells.length < muniLayerZones.length) {
        rawDistCells = subdivideConvexPolyVoronoi(playerMuniNested.rawPoly, muniLayerZones.length + 2, createPRNG((seed + 4242) >>> 0));
      }
      rawDistCells.sort(
        (a, b) =>
          Math.hypot(a.cx - playerMuniNested.worldCx, a.cy - playerMuniNested.worldCy) -
          Math.hypot(b.cx - playerMuniNested.worldCx, b.cy - playerMuniNested.worldCy)
      );
      const orderedDistZones = muniLayerZones.slice().sort((a, b) => {
        if (a.isHq && !b.isHq) return -1;
        if (!a.isHq && b.isHq) return 1;
        return (a.distanceFromHq || 0) - (b.distanceFromHq || 0);
      });
      for (let k = 0; k < orderedDistZones.length; k++) {
        const dz = orderedDistZones[k];
        const cell = rawDistCells[Math.min(k, rawDistCells.length - 1)];
        if (!cell) continue;
        cell.poly.forEach((pt) => distBoundaryPts.push(pt));
        const organicDist = organicizeWorldPolygon(cell.poly, seed, 2, 0.11);
        const dObj = {
          id: dz.id,
          level: 'municipality',
          name: dz.name,
          parentMuniId: playerMuniNested.id,
          parentMuniName: playerMuniNested.name,
          parentPrefId: playerMuniNested.parentPrefId,
          parentPrefName: playerMuniNested.parentPrefName,
          isPlayerMunicipality: true,
          isHq: Boolean(dz.isHq),
          kind: dz.kind,
          terrain: dz.terrain,
          population: dz.population || 0,
          agingPct: dz.agingPct || 28,
          disasterRisk: dz.disasterRisk || 0.4,
          distanceFromHq: dz.distanceFromHq || 0,
          domainWeights: dz.domainWeights || {},
          rawPoly: cell.poly,
          organicPoly: organicDist,
          worldCx: cell.cx,
          worldCy: cell.cy,
          bounds: polyBounds2D(organicDist),
          zoneRef: dz
        };
        districts.push(dObj);
        distById[dObj.id] = dObj;
      }
    }

    // 3. Apply T-junctions on playerMuniNested (for districts) and organicize ALL municipalities with exact same seed!
    for (let i = 0; i < municipalities.length; i++) {
      const m = municipalities[i];
      let basePoly = m.rawPoly;
      if (playerMuniNested && m.id === playerMuniNested.id && distBoundaryPts.length > 0) {
        basePoly = insertTJunctions(basePoly, distBoundaryPts);
      }
      m.organicPoly = organicizeWorldPolygon(basePoly, seed, 2, 0.11);
      m.bounds = polyBounds2D(m.organicPoly);
    }

    // Compute overall national land bounds
    let minX = MAP_W, minY = MAP_H, maxX = 0, maxY = 0;
    for (let i = 0; i < prefectures.length; i++) {
      const b = prefectures[i].bounds;
      if (b.minX < minX) minX = b.minX;
      if (b.minY < minY) minY = b.minY;
      if (b.maxX > maxX) maxX = b.maxX;
      if (b.maxY > maxY) maxY = b.maxY;
    }
    if (minX >= maxX || minY >= maxY) {
      minX = 0; minY = 0; maxX = MAP_W; maxY = MAP_H;
    }

    const natRoads = buildTrunkRoads(gm.national);
    // Build player prefecture municipal roads in world space
    const prefRoads = [];
    if (playerPrefZone && munisByPrefId[playerPrefZone.id]) {
      const list = munisByPrefId[playerPrefZone.id];
      const hqM = list.find((m) => m.isHq) || list[0];
      if (hqM) {
        for (let i = 0; i < list.length; i++) {
          if (list[i].id === hqM.id) continue;
          prefRoads.push({ x1: hqM.worldCx, y1: hqM.worldCy, x2: list[i].worldCx, y2: list[i].worldCy });
        }
      }
    }

    const world = {
      seed,
      bounds: { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY },
      prefectures,
      prefById,
      municipalities,
      muniById,
      munisByPrefId,
      districts,
      distById,
      playerPrefId: playerPrefZone ? playerPrefZone.id : null,
      playerMuniId: playerMuniNested ? playerMuniNested.id : (playerMuniZone ? playerMuniZone.id : null),
      natRoads,
      prefRoads
    };
    return world;
  }

  function ensureSeamlessWorld(state) {
    const gm = ensureMapState(state);
    if (!gm) return null;
    const playerPref = gm.national && gm.national.zones.find((z) => z.isPlayerPrefecture);
    const playerMuni = gm.prefecture && gm.prefecture.zones.find((z) => z.isPlayerMunicipality);
    const sig = `${gm.seed}|${playerPref ? playerPref.name : ''}|${playerMuni ? playerMuni.name : ''}`;
    if (gm._seamless && gm._seamlessSig === sig) return gm._seamless;
    const built = buildSeamlessWorld(state);
    if (built) {
      gm._seamless = built;
      gm._seamlessSig = sig;
    }
    return built;
  }

  function getSeamlessLodForZoom(zoom) {
    const z = Number(zoom) || 1.0;
    if (z >= 6.5) return 'municipality';
    if (z >= 2.15) return 'prefecture';
    return 'national';
  }

  function hitTestSeamlessWorld(world, wx, wy, lod) {
    if (!world) return null;
    if (lod === 'municipality' && world.districts && world.districts.length > 0) {
      for (let i = 0; i < world.districts.length; i++) {
        const d = world.districts[i];
        const b = d.bounds;
        if (wx >= b.minX && wx <= b.maxX && wy >= b.minY && wy <= b.maxY && pointInPoly2D(wx, wy, d.organicPoly)) {
          return d;
        }
      }
    }
    if (lod === 'prefecture' || lod === 'municipality') {
      for (let i = 0; i < world.municipalities.length; i++) {
        const m = world.municipalities[i];
        const b = m.bounds;
        if (wx >= b.minX && wx <= b.maxX && wy >= b.minY && wy <= b.maxY && pointInPoly2D(wx, wy, m.organicPoly)) {
          return m;
        }
      }
    }
    for (let i = 0; i < world.prefectures.length; i++) {
      const p = world.prefectures[i];
      const b = p.bounds;
      if (wx >= b.minX && wx <= b.maxX && wy >= b.minY && wy <= b.maxY && pointInPoly2D(wx, wy, p.organicPoly)) {
        return p;
      }
    }
    return null;
  }

  function getCameraTargetFor(world, targetKey, specificId) {
    if (!world) return { cx: 400, cy: 280, zoom: 1.0 };
    const nb = world.bounds;
    const natSpanW = Math.max(120, nb.width * 1.16);
    const natSpanH = Math.max(90, nb.height * 1.16);

    function targetFromBounds(b, padMult, minZ, maxZ) {
      const spanW = Math.max(8, b.width * padMult);
      const spanH = Math.max(6, b.height * padMult);
      const z = clamp(Math.min(natSpanW / spanW, natSpanH / spanH), minZ, maxZ);
      return {
        cx: (b.minX + b.maxX) * 0.5,
        cy: (b.minY + b.maxY) * 0.5,
        zoom: Math.round(z * 100) / 100
      };
    }

    if (targetKey === 'national') {
      return { cx: (nb.minX + nb.maxX) * 0.5, cy: (nb.minY + nb.maxY) * 0.5, zoom: 1.0 };
    }
    if (targetKey === 'prefecture' || targetKey === 'player_prefecture') {
      const p = (specificId && world.prefById[specificId]) || world.prefById[world.playerPrefId] || world.prefectures[0];
      return p ? targetFromBounds(p.bounds, 1.38, 2.6, 5.8) : { cx: 400, cy: 280, zoom: 3.2 };
    }
    if (targetKey === 'municipality' || targetKey === 'player_municipality') {
      const m = (specificId && world.muniById[specificId]) || world.muniById[world.playerMuniId] || world.municipalities[0];
      return m ? targetFromBounds(m.bounds, 1.45, 7.2, 16.0) : { cx: 400, cy: 280, zoom: 8.5 };
    }
    if (specificId) {
      const item = world.distById[specificId] || world.muniById[specificId] || world.prefById[specificId];
      if (item) {
        const minZ = item.level === 'municipality' ? 10.0 : item.level === 'prefecture' ? 7.2 : 2.8;
        const maxZ = item.level === 'municipality' ? 18.0 : item.level === 'prefecture' ? 15.0 : 5.8;
        return targetFromBounds(item.bounds, 1.45, minZ, maxZ);
      }
    }
    return { cx: (nb.minX + nb.maxX) * 0.5, cy: (nb.minY + nb.maxY) * 0.5, zoom: 1.0 };
  }

  function buildComparisonMetrics(state, org, world, item) {
    if (!world || !item) return null;
    const isForeignPref = item.level === 'national' && !item.isPlayerPrefecture;
    const isForeignMuni = item.level === 'prefecture' && !item.isPlayerMunicipality;
    if (!isForeignPref && !isForeignMuni) return null;

    const refItem = isForeignPref
      ? world.prefById[world.playerPrefId]
      : world.muniById[world.playerMuniId];
    if (!refItem) return null;

    const refPop = Math.max(1, refItem.population || 1);
    const targetPop = Math.max(1, item.population || 1);
    const popRatioPct = Math.round((targetPop / refPop) * 100);
    const agingDiff = Math.round(((item.agingPct || 28) - (refItem.agingPct || 28)) * 10) / 10;
    const riskDiffPct = Math.round(((item.disasterRisk || 0.4) - (refItem.disasterRisk || 0.4)) * 100);
    // Estimate administrative demand & annual budget scale relative to player org of matching tier
    const refOrg = (state && state.organizations)
      ? state.organizations.find((o) => o.tier === (isForeignPref ? 'prefecture' : 'municipality')) || org
      : org;
    const refBudget = (refOrg && refOrg.annualBudgetManYen) || (isForeignPref ? 84000000 : 14400000);
    const estAnnualBudget = Math.round(refBudget * clamp(Math.pow(targetPop / refPop, 0.85), 0.25, 3.8));

    return {
      isForeign: true,
      refLevel: isForeignPref ? '自県' : '自市町村',
      refName: refItem.name,
      refPop,
      refAging: refItem.agingPct || 28,
      popRatioPct,
      agingDiff,
      riskDiffPct,
      estAnnualBudget
    };
  }

  // =========================================================================
  // Phase 2: Realistic Initial Regional Office Network Seeding (10–25 hubs)
  // =========================================================================
  const INITIAL_REGIONAL_ARCHETYPES = {
    ministry: [
      { suffix: '地方整備局', domains: ['infra_urban', 'disaster'], jobType: 'civil_eng' },
      { suffix: '地方厚生局', domains: ['elder_welfare', 'medical_hosp'], jobType: 'welfare' },
      { suffix: '財務局', domains: ['budget_fin', 'tax_rev'], jobType: 'admin' },
      { suffix: '国税局', domains: ['tax_rev'], jobType: 'admin' },
      { suffix: '地方農政局', domains: ['agri_forest'], jobType: 'civil_eng' },
      { suffix: '地方環境事務所', domains: ['env_energy'], jobType: 'civil_eng' },
      { suffix: '地方運輸局', domains: ['infra_urban', 'industry_tour'], jobType: 'admin' },
      { suffix: '管区行政評価局', domains: ['legal_audit', 'general_affairs'], jobType: 'admin' }
    ],
    prefecture: [
      { suffix: '地域振興局', domains: ['industry_tour', 'general_affairs'], jobType: 'admin' },
      { suffix: '土木事務所', domains: ['infra_urban', 'disaster'], jobType: 'civil_eng' },
      { suffix: '保健所', domains: ['health_infect', 'medical_hosp'], jobType: 'medical' },
      { suffix: '福祉事務所', domains: ['elder_welfare', 'child_edu'], jobType: 'welfare' },
      { suffix: '農林振興事務所', domains: ['agri_forest', 'env_energy'], jobType: 'civil_eng' },
      { suffix: '県税事務所', domains: ['tax_rev'], jobType: 'admin' },
      { suffix: '教育事務所', domains: ['child_edu'], jobType: 'admin' }
    ],
    municipality: [
      { suffix: '総合支所', domains: ['civil_reg', 'elder_welfare'], jobType: 'admin' },
      { suffix: '市民サービスセンター', domains: ['civil_reg', 'pr_citizen'], jobType: 'admin' },
      { suffix: '地域福祉事務所', domains: ['elder_welfare', 'child_edu'], jobType: 'welfare' },
      { suffix: '保健センター', domains: ['health_infect', 'medical_hosp'], jobType: 'medical' },
      { suffix: '土木管理事務所', domains: ['infra_urban', 'disaster'], jobType: 'civil_eng' },
      { suffix: '出張所', domains: ['civil_reg', 'tax_rev'], jobType: 'admin' },
      { suffix: '地域防災センター', domains: ['disaster', 'police_fire'], jobType: 'admin' }
    ],
    agency: [
      { suffix: '地域管理センター', domains: ['infra_urban', 'general_affairs'], jobType: 'admin' },
      { suffix: '広域施設事務所', domains: ['infra_urban', 'env_energy'], jobType: 'civil_eng' },
      { suffix: '医療支援センター', domains: ['medical_hosp', 'health_infect'], jobType: 'medical' },
      { suffix: '設備保全事務所', domains: ['disaster', 'digital_dx'], jobType: 'it' }
    ]
  };

  function seedInitialRegionalNetwork(state, org) {
    if (!state || !org || !Array.isArray(org.units)) return 0;
    const Models = getModels();
    const layer = getMapLayerForOrg(state, org);
    if (!layer || !Array.isArray(layer.zones) || layer.zones.length === 0) return 0;

    const hqZone = layer.zones.find((z) => z.isHq) || layer.zones[0];
    // 1. Ensure existing template offices have regionId & supervisorUnitId
    org.units.forEach((u) => {
      if (u.parentId === null) return;
      if (u.unitType === '所・支所・事務所' && !u.regionId) {
        u.regionId = hqZone.id;
        u.isRegionalOffice = true;
      }
      if ((u.isRegionalOffice || u.regionId) && !u.supervisorUnitId && Models && Models.inferSupervisorUnitId) {
        u.supervisorUnitId = Models.inferSupervisorUnitId(org, u);
      }
    });

    const targetTotal =
      org.tier === 'ministry' ? 18 :
      org.tier === 'prefecture' ? 17 :
      org.tier === 'municipality' ? 11 : 7;

    const existingOffices = getRegionalOffices(org);
    const needed = Math.max(0, targetTotal - existingOffices.length);
    if (needed === 0) return 0;

    const archetypes = INITIAL_REGIONAL_ARCHETYPES[org.tier] || INITIAL_REGIONAL_ARCHETYPES.municipality;
    const usedNames = new Set(org.units.map((u) => u.name));

    // Reserve outer ~55% of remote zones as uncovered frontier so Day-1 spatial expansion remains meaningful
    const sortedZones = layer.zones.slice().sort((a, b) => (a.distanceFromHq || 0) - (b.distanceFromHq || 0) || (b.population || 0) - (a.population || 0));
    const maxNonHqHubZones =
      org.tier === 'municipality' ? Math.max(1, Math.min(2, Math.floor((sortedZones.length - 1) * 0.30))) :
      org.tier === 'prefecture' ? Math.max(2, Math.min(4, Math.floor((sortedZones.length - 1) * 0.38))) :
      Math.max(3, Math.min(6, Math.floor((sortedZones.length - 1) * 0.38)));
    const eligibleZones = [hqZone].concat(sortedZones.filter((z) => z.id !== hqZone.id).slice(0, maxNonHqHubZones));

    // Prefer placing offices under root so HQ/Regional org split stays clean while supervisorUnitId links to HQ division
    const foundedStr = Models && Models.formatYearMonth ? Models.formatYearMonth(state.date) : `${state.date.year}年4月`;
    let created = 0;

    for (let i = 0; i < needed; i++) {
      const arch = archetypes[i % archetypes.length];
      // First ~40% of generated offices reinforce HQ/core zone; remainder spread across inner regional hub zones
      const zIdx = i < Math.ceil(needed * 0.38) ? 0 : 1 + ((i - Math.ceil(needed * 0.38)) % Math.max(1, eligibleZones.length - 1));
      const zone = eligibleZones[Math.min(zIdx, eligibleZones.length - 1)] || hqZone;
      const zShort = zone.name.replace(/(地区|市|町|村|県|府|都)$/, '') || zone.name;

      let baseName = `${zShort}${arch.suffix}`;
      if (usedNames.has(baseName)) {
        const dirs = ['東', '西', '南', '北', '中央', '第2', '第3'];
        for (let d = 0; d < dirs.length; d++) {
          const cand = `${zShort}${dirs[d]}${arch.suffix}`;
          if (!usedNames.has(cand)) { baseName = cand; break; }
        }
      }
      if (usedNames.has(baseName)) baseName = `${zShort}${arch.suffix}（${i + 1}）`;
      usedNames.add(baseName);

      const uId = Models && Models.nextId ? Models.nextId(state, 'u') : `u_reg_${org.tier}_${i}`;
      const newUnit = {
        id: uId,
        name: baseName,
        parentId: org.rootUnitId,
        unitType: '所・支所・事務所',
        overheadTier: 'small',
        sortOrder: 500 + i * 10,
        isEnterprise: false,
        enterpriseConfig: null,
        regionId: zone.id,
        isRegionalOffice: true,
        supervisorUnitId: null,
        staffPriority: 'normal',
        preferredJobType: null,
        staffLocked: false,
        quota: 3,
        domains: arch.domains.slice(),
        customDuties: [`${zone.name}管内における${arch.suffix}の現地窓口・現場対応に関すること。`],
        foundedDate: foundedStr,
        lineage: [{ dateStr: foundedStr, type: 'init', text: `発足時の地方機関網として${zone.name}に設置` }]
      };
      if (Models && Models.inferSupervisorUnitId) {
        newUnit.supervisorUnitId = Models.inferSupervisorUnitId(org, newUnit);
      }
      org.units.push(newUnit);

      // Compact initial staffing (2 staff per office, leaving 1 vacancy for player reinforcement)
      if (Models && Models.generateStaff) {
        const enabledJobs = Models.ensureOrgJobConfig ? Models.ensureOrgJobConfig(org) : ['admin'];
        const pickJob = enabledJobs.indexOf(arch.jobType) !== -1 ? arch.jobType : 'admin';
        for (let k = 0; k < 2; k++) {
          org.staff.push(Models.generateStaff(state, org, {
            unitId: newUnit.id,
            grade: k === 0 ? 4 : 2,
            jobType: k === 0 ? pickJob : 'admin',
            domains: newUnit.domains
          }));
        }
      }
      created++;
    }
    return created;
  }

  // =========================================================================
  // Public Contract 2 Exports (13 core + v1.5 organic + v2.0 seamless LOD & network)
  // =========================================================================
  GovSim.GeoMap = {
    FIELD_SENSITIVITY,
    createPRNG,
    generateWorldMap,
    ensureMapState,
    getMapScaleForTier,
    getMapLayer,
    getMapLayerForOrg,
    getZoneById,
    getEffectiveRegionForUnit,
    getRegionalOffices,
    computeZoneDemands,
    computeSpatialCoverage,
    suggestRegionalOfficePreset,
    jitterSharedEdge,
    buildOrganicPolygons,
    computeLayerBounds,
    buildTrunkRoads,
    ensureSeamlessWorld,
    getSeamlessLodForZoom,
    hitTestSeamlessWorld,
    getCameraTargetFor,
    buildComparisonMetrics,
    seedInitialRegionalNetwork
  };
})();


