(function () {
  'use strict';

  const GovSim = (window.GovSim = window.GovSim || {});
  const Data = GovSim.Data;
  const Models = GovSim.Models;
  const Sim = GovSim.Sim;
  const UI = GovSim.UI;
  const Panes = (GovSim.UIPanes = GovSim.UIPanes || {});
  const ActionHandlers = (GovSim.ActionHandlers = GovSim.ActionHandlers || {});
  const esc = UI.esc;

  const SCALE_TABS = [
    { id: 'national', label: '🗾 国土全図', short: '国土' },
    { id: 'prefecture', label: '🗺️ 県域図', short: '県域' },
    { id: 'municipality', label: '🏙️ 市町村域図', short: '市町村' }
  ];

  const LAYER_TABS = [
    { id: 'demand', label: '📊 行政需要' },
    { id: 'population', label: '👥 人口分布' },
    { id: 'coverage', label: '🏢 機関カバレッジ' },
    { id: 'deficit', label: '⚠️ 未カバー・不足' }
  ];

  const KIND_LABELS = {
    capital: '首都圏・中枢',
    metro: '大都市圏',
    core_city: '中核都市',
    suburban: '郊外・ベッドタウン',
    regional_hub: '地方拠点',
    industrial: '産業・港湾',
    agricultural: '農林・田園',
    mountain_rural: '中山間・過疎',
    coastal: '沿岸・漁業',
    central_ward: '中心市街地',
    residential: '住宅地区',
    commercial: '商業・業務地区',
    rural_district: '農村・山間地区',
    port_district: '臨海・工業地区'
  };

  const TERRAIN_LABELS = {
    urban_plain: '都市平野',
    coastal_plain: '沿岸平野',
    basin: '盆地',
    hills: '丘陵地',
    mountain: '山間部',
    island_bay: '湾岸・島嶼'
  };

  function formatPopulation(pop) {
    const n = Math.max(0, Math.round(pop || 0));
    if (n >= 1000000) return `${(n / 10000).toFixed(1)}万人`;
    if (n >= 10000) return `${(n / 10000).toFixed(2)}万人`;
    return `${n.toLocaleString()}人`;
  }

  function formatPopulationShort(pop) {
    const n = Math.max(0, Math.round(pop || 0));
    if (n >= 10000) return `${(n / 10000).toFixed(1)}万`;
    if (n >= 1000) return `${(n / 1000).toFixed(1)}千`;
    return `${n}`;
  }

  function lerpColor(c1, c2, t) {
    const k = Math.max(0, Math.min(1, t));
    const r = Math.round(c1[0] + (c2[0] - c1[0]) * k);
    const g = Math.round(c1[1] + (c2[1] - c1[1]) * k);
    const b = Math.round(c1[2] + (c2[2] - c1[2]) * k);
    return `rgb(${r},${g},${b})`;
  }

  function getChoroplethColor(layerMode, normVal, covPct, isHq, hasEvent) {
    if (layerMode === 'coverage') {
      if (isHq) return '#1d4ed8';
      if (covPct >= 85) return '#059669';
      if (covPct >= 70) return '#34d399';
      if (covPct >= 55) return '#fbbf24';
      if (covPct >= 40) return '#fb923c';
      return '#dc2626';
    }
    if (layerMode === 'deficit') {
      if (hasEvent && covPct < 65) return '#b91c1c';
      if (covPct < 45) return '#dc2626';
      if (covPct < 65) return '#f97316';
      if (covPct < 80) return '#fde047';
      return '#d1fae5';
    }
    if (layerMode === 'population') {
      if (normVal < 0.5) return lerpColor([224, 242, 254], [56, 189, 248], normVal * 2);
      return lerpColor([56, 189, 248], [30, 64, 175], (normVal - 0.5) * 2);
    }
    // 'demand'
    if (normVal < 0.5) return lerpColor([254, 249, 195], [251, 146, 60], normVal * 2);
    return lerpColor([251, 146, 60], [185, 28, 28], (normVal - 0.5) * 2);
  }

  function getCoverageBadgeHtml(status, covPct) {
    if (status === 'hq') return `<span class="map-cov-badge hq">★ 本庁拠点 (${covPct}%)</span>`;
    if (status === 'covered' || covPct >= 80) return `<span class="map-cov-badge good">✅ 良好 (${covPct}%)</span>`;
    if (status === 'partial' || covPct >= 65) return `<span class="map-cov-badge partial">🟡 一部カバー (${covPct}%)</span>`;
    return `<span class="map-cov-badge uncovered">🚨 未カバー (${covPct}%)</span>`;
  }

  function computeZoomPanViewBox(baseBounds, zoom, panX, panY) {
    const bx = baseBounds ? baseBounds.vx : 0;
    const by = baseBounds ? baseBounds.vy : 0;
    const bw = baseBounds ? baseBounds.vw : 800;
    const bh = baseBounds ? baseBounds.vh : 560;
    const z = Math.max(1.0, Math.min(3.0, Number(zoom) || 1.0));
    const vw = Math.round(bw / z);
    const vh = Math.round(bh / z);
    const maxPanX = Math.max(0, bw - vw);
    const maxPanY = Math.max(0, bh - vh);
    const centerVx = bx + (bw - vw) * 0.5 + (Number(panX) || 0);
    const centerVy = by + (bh - vh) * 0.5 + (Number(panY) || 0);
    const vx = Math.round(Math.max(bx - bw * 0.12, Math.min(bx + maxPanX + bw * 0.12, centerVx)));
    const vy = Math.round(Math.max(by - bh * 0.12, Math.min(by + maxPanY + bh * 0.12, centerVy)));
    return { vx, vy, vw, vh, str: `${vx} ${vy} ${vw} ${vh}` };
  }

  function buildMountainIconsSvg(zones) {
    return zones
      .map((z) => {
        if (z.terrain !== 'mountain' && z.terrain !== 'hills') return '';
        const x = Math.round(z.cx || 0);
        const y = Math.round((z.cy || 0) + 21);
        if (z.terrain === 'mountain') {
          return `<g class="map-terrain-mark" opacity="0.45"><path d="M${x - 11},${y + 4} L${x - 5},${y - 5} L${x + 1},${y + 4} M${x - 3},${y + 4} L${x + 4},${y - 7} L${x + 11},${y + 4}" fill="none" stroke="#334155" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></g>`;
        }
        return `<g class="map-terrain-mark" opacity="0.32"><path d="M${x - 9},${y + 3} Q${x - 3},${y - 3} ${x + 3},${y + 3} Q${x + 7},${y - 1} ${x + 11},${y + 3}" fill="none" stroke="#475569" stroke-width="1.2" stroke-linecap="round"/></g>`;
      })
      .join('');
  }

  function buildNeighborBackdropSvg(scale, bounds) {
    if (scale !== 'prefecture') return '';
    // Subtle adjacent-prefecture landmass silhouettes around the border edges for cartographic context
    const minX = bounds.minX;
    const maxX = bounds.maxX;
    const minY = bounds.minY;
    const maxY = bounds.maxY;
    return `
      <g class="map-neighbor-context" opacity="0.38" pointer-events="none">
        <path d="M0,0 L${Math.round(minX + 45)},0 L${Math.round(minX - 18)},${Math.round(minY + 60)} L0,${Math.round(minY + 95)} Z" fill="#cbd5e1" stroke="#94a3b8" stroke-width="1" stroke-dasharray="4,3"/>
        <path d="M800,0 L${Math.round(maxX - 35)},0 L${Math.round(maxX + 16)},${Math.round(minY + 70)} L800,${Math.round(minY + 110)} Z" fill="#cbd5e1" stroke="#94a3b8" stroke-width="1" stroke-dasharray="4,3"/>
        <path d="M0,560 L${Math.round(minX + 55)},560 L${Math.round(minX - 12)},${Math.round(maxY - 45)} L0,${Math.round(maxY - 75)} Z" fill="#cbd5e1" stroke="#94a3b8" stroke-width="1" stroke-dasharray="4,3"/>
      </g>
    `;
  }

  function renderMapWindowBody(state, org, uiStateArg) {
    const uiState = uiStateArg || UI.uiState;
    const GeoMap = GovSim.GeoMap;
    if (!GeoMap) {
      return '<div style="padding:16px; color:#64748b;">地図モジュール（models-map.js）が読み込まれていません。</div>';
    }

    const gm = GeoMap.ensureMapState(state);
    const orgScale = GeoMap.getMapScaleForTier(org.tier);
    const activeScale =
      uiState.mapScale && gm[uiState.mapScale] ? uiState.mapScale : orgScale;
    uiState.mapScale = activeScale;

    const layer = GeoMap.getMapLayer(state, activeScale);
    if (!layer || !Array.isArray(layer.zones) || layer.zones.length === 0) {
      return '<div style="padding:16px; color:#64748b;">地図データの生成に失敗しました。</div>';
    }

    const layerMode = uiState.mapLayer || 'demand';
    const domainFilter = uiState.mapDomainFilter || 'all';
    const zoom = Math.max(1.0, Math.min(3.0, Number(uiState.mapZoom) || 1.0));
    const panX = Number(uiState.mapPanX) || 0;
    const panY = Number(uiState.mapPanY) || 0;

    // 当該スケールに対応する代表機関
    const viewOrg =
      activeScale === orgScale
        ? org
        : state.organizations.find((o) => GeoMap.getMapScaleForTier(o.tier) === activeScale) || org;
    const isSameScaleAsActiveOrg = activeScale === orgScale;

    const spatial =
      viewOrg.spatialSummary && viewOrg.spatialSummary.scale === activeScale
        ? viewOrg.spatialSummary
        : GeoMap.computeSpatialCoverage(state, viewOrg);
    const zoneDemands = GeoMap.computeZoneDemands(layer, viewOrg);

    // 選択中地域の解決
    let selectedZone =
      uiState.mapSelectedRegionId && GeoMap.getZoneById(layer, uiState.mapSelectedRegionId);
    if (!selectedZone) {
      const firstUncoveredId = spatial && spatial.uncoveredZoneIds && spatial.uncoveredZoneIds[0];
      selectedZone =
        (firstUncoveredId && GeoMap.getZoneById(layer, firstUncoveredId)) ||
        layer.zones.find((z) => z.isHq) ||
        layer.zones[0];
      uiState.mapSelectedRegionId = selectedZone ? selectedZone.id : null;
    }

    // 有機的フラクタル境界＆オートフィット viewBox 算出
    const fitted = GeoMap.computeLayerBounds
      ? GeoMap.computeLayerBounds(layer, gm.seed)
      : { vx: 0, vy: 0, vw: 800, vh: 560, viewBox: '0 0 800 560', organic: { byZoneId: {}, bounds: { minX: 0, minY: 0, maxX: 800, maxY: 560 } } };
    const organicByZone = (fitted.organic && fitted.organic.byZoneId) || {};
    const curVb = computeZoomPanViewBox(fitted, zoom, panX, panY);
    const roads = GeoMap.buildTrunkRoads ? GeoMap.buildTrunkRoads(layer) : { primary: [], secondary: [] };

    // 地域別指標レンジ算出
    let maxMetric = 1;
    let minMetric = Infinity;
    const metricByZone = {};
    let totalLayerPop = 0;
    let totalLayerDemand = 0;
    layer.zones.forEach((z) => {
      const zd = zoneDemands[z.id] || { totalDemand: 0, domains: {}, topDomains: [] };
      const demVal =
        domainFilter === 'all'
          ? zd.totalDemand || 0
          : (zd.domains && zd.domains[domainFilter]) || 0;
      totalLayerPop += z.population || 0;
      totalLayerDemand += demVal;
      const val = layerMode === 'population' ? z.population || 0 : demVal;
      metricByZone[z.id] = val;
      if (val > maxMetric) maxMetric = val;
      if (val < minMetric) minMetric = val;
    });
    if (!Number.isFinite(minMetric)) minMetric = 0;
    const metricSpan = Math.max(1, maxMetric - minMetric);

    // 設置済み・予約済み地方機関のゾーン別集計
    const officesByZone = {};
    ((spatial && spatial.offices) || []).forEach((off) => {
      if (!off.regionId) return;
      if (!officesByZone[off.regionId]) officesByZone[off.regionId] = [];
      officesByZone[off.regionId].push(off);
    });
    const plannedByZone = {};
    if (isSameScaleAsActiveOrg && Array.isArray(org.pendingReorgs)) {
      org.pendingReorgs.forEach((p) => {
        (p.createdUnits || []).forEach((cu) => {
          if (cu && cu.regionId) {
            if (!plannedByZone[cu.regionId]) plannedByZone[cu.regionId] = [];
            plannedByZone[cu.regionId].push(cu);
          }
        });
      });
    }

    const blockMap = {};
    (layer.blocks || []).forEach((b) => {
      blockMap[b.id] = b;
    });

    const activeDomDef = domainFilter !== 'all' ? Data.DOMAIN_MAP[domainFilter] : null;

    // 浅瀬の海岸線リング（全ポリゴンの太い水色シルエットを背面に敷くことで自然な沿海帯を表現）
    const coastlineHaloSvg = layer.zones
      .map((z) => {
        const pts = organicByZone[z.id] || z.points;
        return `<polygon points="${esc(pts)}" fill="none" stroke="rgba(56,189,248,0.28)" stroke-width="11" stroke-linejoin="round" />`;
      })
      .join('');

    // SVG ポリゴン・未カバー斜線ハッチング（色覚多様性対応）
    const polygonsSvg = layer.zones
      .map((z) => {
        const zs = (spatial && spatial.zones && spatial.zones[z.id]) || {
          coveragePct: z.isHq ? 100 : 60,
          status: z.isHq ? 'hq' : 'partial',
          isUncovered: false,
          hasActiveEvent: false,
          activeEventTitles: []
        };
        const zd = zoneDemands[z.id] || { totalDemand: 0, domains: {}, topDomains: [] };
        const demVal =
          domainFilter === 'all'
            ? zd.totalDemand || 0
            : (zd.domains && zd.domains[domainFilter]) || 0;
        const normVal = (metricByZone[z.id] - minMetric) / metricSpan;
        const fill = getChoroplethColor(layerMode, normVal, zs.coveragePct, z.isHq, zs.hasActiveEvent);
        const isSel = selectedZone && selectedZone.id === z.id;
        const block = blockMap[z.blockId];
        const zOffices = officesByZone[z.id] || [];
        const effOfficeCount = zOffices.filter((o) => o.isEffective).length;
        const planCnt = (plannedByZone[z.id] || []).length;
        const pts = organicByZone[z.id] || z.points;

        const tipLines = [
          `${z.name}${z.isHq ? '（★本庁所在地）' : ''}${block ? ` [${block.name}]` : ''}`,
          `人口: ${formatPopulation(z.population)} ／ 高齢化率: ${z.agingPct}% ／ 災害リスク: ${Math.round((z.disasterRisk || 0) * 100)}%`,
          `${activeDomDef ? activeDomDef.shortName + '需要' : '行政需要合計'}: ${Math.round(demVal).toLocaleString()}`,
          `機関カバレッジ: ${zs.coveragePct}%${effOfficeCount > 0 ? `（稼働拠点 ${effOfficeCount}所）` : ''}${planCnt > 0 ? `（新設予約 ${planCnt}所）` : ''}`
        ];
        if (zs.isUncovered) tipLines.push('⚠️ 未カバー（斜線）：地方機関の新設・職員配属で改善できます');
        if (zs.hasActiveEvent) tipLines.push(`🚨 時事発生中: ${(zs.activeEventTitles || []).join('・')}`);
        const tipAttr = esc(tipLines.join('\n'));

        const strokeColor = isSel ? '#0f172a' : zs.hasActiveEvent ? '#dc2626' : 'rgba(255,255,255,0.92)';
        const strokeWidth = isSel ? 2.8 : zs.hasActiveEvent ? 2.2 : 1.3;
        const showHatch = zs.isUncovered && (layerMode === 'coverage' || layerMode === 'deficit' || layerMode === 'demand');

        return `
          <g class="map-zone-group ${isSel ? 'selected' : ''} ${zs.isUncovered ? 'uncovered' : ''}" tabindex="0" role="button" aria-label="${esc(z.name)} カバレッジ${zs.coveragePct}%" data-action="map-select-region" data-region-id="${esc(z.id)}" data-tip="${tipAttr}">
            <polygon class="map-zone-poly" points="${esc(pts)}" fill="${fill}" stroke="${strokeColor}" stroke-width="${strokeWidth}" stroke-linejoin="round" />
            ${showHatch ? `<polygon class="map-zone-hatch" points="${esc(pts)}" fill="url(#geo-hatch-uncovered)" pointer-events="none" />` : ''}
          </g>
        `;
      })
      .join('');

    // 幹線道路ネットワーク（本庁中心の放射幹線＋補助路線）
    const roadsSvg = [
      (roads.secondary || [])
        .map((r) => `<line x1="${r.x1}" y1="${r.y1}" x2="${r.x2}" y2="${r.y2}" stroke="rgba(100,116,139,0.28)" stroke-width="1.2" stroke-dasharray="3,3" />`)
        .join(''),
      (roads.primary || [])
        .map((r) => `<path d="M${r.x1},${r.y1} Q${r.qx},${r.qy} ${r.x2},${r.y2}" fill="none" stroke="rgba(255,255,255,0.68)" stroke-width="2.6" stroke-linecap="round" /><path d="M${r.x1},${r.y1} Q${r.qx},${r.qy} ${r.x2},${r.y2}" fill="none" stroke="rgba(180,83,9,0.48)" stroke-width="1.25" stroke-dasharray="5,3" stroke-linecap="round" />`)
        .join('')
    ].join('');

    const terrainSvg = buildMountainIconsSvg(layer.zones);
    const neighborBackdropSvg = buildNeighborBackdropSvg(activeScale, fitted.organic.bounds);

    const labelsSvg = layer.zones
      .map((z) => {
        const zs = (spatial && spatial.zones && spatial.zones[z.id]) || { coveragePct: 60, hasActiveEvent: false };
        const zd = zoneDemands[z.id] || { totalDemand: 0, domains: {} };
        const demVal =
          domainFilter === 'all'
            ? zd.totalDemand || 0
            : (zd.domains && zd.domains[domainFilter]) || 0;
        const zOffices = officesByZone[z.id] || [];
        const effOfficeCount = zOffices.filter((o) => o.isEffective).length;
        const emptyOfficeCount = zOffices.filter((o) => !o.isEffective).length;
        const planCnt = (plannedByZone[z.id] || []).length;

        const subText =
          layerMode === 'population'
            ? formatPopulationShort(z.population)
            : layerMode === 'coverage' || layerMode === 'deficit'
            ? `${zs.coveragePct}%`
            : `${Math.round(demVal)}`;

        const cx = Math.round(z.cx || 0);
        const cy = Math.round(z.cy || 0);
        const isDarkFill =
          (layerMode === 'coverage' && (z.isHq || zs.coveragePct >= 85 || zs.coveragePct < 40)) ||
          (layerMode === 'deficit' && zs.coveragePct < 65) ||
          (layerMode === 'population' && (metricByZone[z.id] - minMetric) / metricSpan > 0.62) ||
          (layerMode === 'demand' && (metricByZone[z.id] - minMetric) / metricSpan > 0.68);
        const textFill = isDarkFill ? '#ffffff' : '#0f172a';
        const haloStroke = isDarkFill ? 'rgba(15,23,42,0.62)' : 'rgba(255,255,255,0.92)';

        let markerSvg = '';
        if (z.isHq) {
          markerSvg += `<circle cx="${cx}" cy="${cy - 18}" r="7.5" fill="#1e3a8a" stroke="#fde047" stroke-width="1.8" /><text x="${cx}" y="${cy - 14.5}" text-anchor="middle" font-size="9.5" fill="#fde047" font-weight="800">★</text>`;
        } else if (effOfficeCount > 0) {
          markerSvg += `<rect x="${cx - 14}" y="${cy - 25}" width="28" height="13" rx="6" fill="#0f766e" stroke="#ffffff" stroke-width="1.2" /><text x="${cx}" y="${cy - 15.5}" text-anchor="middle" font-size="8.5" fill="#ffffff" font-weight="800">🏢${effOfficeCount}</text>`;
        } else if (emptyOfficeCount > 0) {
          markerSvg += `<rect x="${cx - 14}" y="${cy - 25}" width="28" height="13" rx="6" fill="#d97706" stroke="#ffffff" stroke-width="1.2" /><text x="${cx}" y="${cy - 15.5}" text-anchor="middle" font-size="8" fill="#ffffff" font-weight="800">⚠0名</text>`;
        } else if (planCnt > 0) {
          markerSvg += `<rect x="${cx - 15}" y="${cy - 25}" width="30" height="13" rx="6" fill="#0284c7" stroke="#ffffff" stroke-width="1.2" stroke-dasharray="2,1" /><text x="${cx}" y="${cy - 15.5}" text-anchor="middle" font-size="8" fill="#ffffff" font-weight="800">予定${planCnt}</text>`;
        }
        if (zs.hasActiveEvent) {
          markerSvg += `<circle cx="${cx + 18}" cy="${cy - 14}" r="7.5" fill="#dc2626" stroke="#ffffff" stroke-width="1.4" /><text x="${cx + 18}" y="${cy - 10.5}" text-anchor="middle" font-size="9" fill="#ffffff" font-weight="800">!</text>`;
        }

        const shortName = z.name.length > 6 ? z.name.slice(0, 6) + '…' : z.name;
        return `
          <g class="map-zone-label-group" style="pointer-events:none;">
            ${markerSvg}
            <text x="${cx}" y="${cy + 1}" text-anchor="middle" font-size="10.5" font-weight="700" fill="${textFill}" stroke="${haloStroke}" stroke-width="2.6" paint-order="stroke">${esc(shortName)}</text>
            <text x="${cx}" y="${cy + 13.5}" text-anchor="middle" font-size="9" font-weight="700" fill="${textFill}" stroke="${haloStroke}" stroke-width="2.2" paint-order="stroke">${esc(subText)}</text>
          </g>
        `;
      })
      .join('');

    // 右ペイン：選択地域の詳細ドシエ
    const selZ = selectedZone;
    const selStats = (spatial && spatial.zones && spatial.zones[selZ.id]) || {
      coveragePct: selZ.isHq ? 100 : 60,
      status: selZ.isHq ? 'hq' : 'partial',
      isUncovered: false,
      coveringOfficeIds: [],
      primaryOfficeIds: [],
      hasActiveEvent: false,
      activeEventTitles: []
    };
    const selDemand = zoneDemands[selZ.id] || { totalDemand: 0, domains: {}, topDomains: [] };
    const selBlock = blockMap[selZ.blockId];
    const kindLabel = KIND_LABELS[selZ.kind] || selZ.kind || '一般地域';
    const terrainLabel = TERRAIN_LABELS[selZ.terrain] || selZ.terrain || '平地';

    const topDemandRows = (selDemand.topDomains || [])
      .slice(0, 5)
      .map((td) => {
        const dId = td.domainId || td.id;
        const dDef = Data.DOMAIN_MAP[dId];
        if (!dDef) return '';
        const val = Math.round(td.demand || (selDemand.domains && selDemand.domains[dId]) || 0);
        const sens = GeoMap.FIELD_SENSITIVITY && GeoMap.FIELD_SENSITIVITY[dId];
        const sensBadge =
          sens && sens.category === 'field'
            ? '<span class="mini-pill warn" title="現場密着分野：地方機関の配置で距離減衰を大幅に改善できます">現場</span>'
            : sens && sens.category === 'moderate'
            ? '<span class="mini-pill">準現場</span>'
            : '<span class="mini-pill">本庁系</span>';
        const acc = selStats.domainAccess && typeof selStats.domainAccess[dId] === 'number'
          ? Math.round(selStats.domainAccess[dId] * 100)
          : null;
        return `
          <div class="map-demand-row">
            <span>${esc(dDef.shortName)} ${sensBadge}</span>
            <span><strong>${val.toLocaleString()}</strong>${acc !== null ? ` <small style="color:${acc < 92 ? '#b45309' : '#047857'};">(効率${acc}%)</small>` : ''}</span>
          </div>
        `;
      })
      .join('');

    const coveringIds = selStats.coveringOfficeIds || [];
    const coveringOffices = ((spatial && spatial.offices) || []).filter(
      (o) => coveringIds.indexOf(o.unitId) !== -1 || o.regionId === selZ.id
    );
    const coveringHtml =
      coveringOffices.length === 0
        ? '<div style="font-size:0.82rem; color:#64748b;">直接カバーする地方機関がありません（本庁から遠隔対応中）。</div>'
        : coveringOffices
            .map((off) => {
              const effBadge = off.isEffective
                ? `<span class="mini-pill good">稼働 ${off.effectiveStaffCount}名</span>`
                : '<span class="mini-pill danger">⚠職員0名(効果なし)</span>';
              const isDirect = off.regionId === selZ.id;
              return `
                <div class="map-office-row">
                  <div style="min-width:0;">
                    <button type="button" class="link-btn" data-action="focus-unit-in-org" data-unit-id="${esc(off.unitId)}" title="組織図でこの部署を開く">
                      🏢 ${esc(off.name)}
                    </button>
                    <div style="font-size:0.76rem; color:#475569;">${isDirect ? '域内設置' : `隣接拠点（${esc(off.zoneName)}）`}・処理力 ${Math.round(off.output || 0)}</div>
                  </div>
                  ${effBadge}
                </div>
              `;
            })
            .join('');

    let drillDownHtml = '';
    if (activeScale === 'national') {
      const isPlayerPref = Boolean(selZ.isPlayerPrefecture);
      drillDownHtml = `
        <button type="button" class="btn btn-sm ${isPlayerPref ? 'btn-primary' : ''}" data-action="map-drill-down" data-scale="prefecture" style="width:100%; justify-content:center; margin-bottom:6px;">
          🔍 ${isPlayerPref ? `${esc(selZ.name)}の県域図へドリルダウン` : '県域図（管内市町村マップ）を表示'}
        </button>
      `;
    } else if (activeScale === 'prefecture') {
      const isPlayerMuni = Boolean(selZ.isPlayerMunicipality);
      drillDownHtml = `
        <button type="button" class="btn btn-sm ${isPlayerMuni ? 'btn-primary' : ''}" data-action="map-drill-down" data-scale="municipality" style="width:100%; justify-content:center; margin-bottom:6px;">
          🔍 ${isPlayerMuni ? `${esc(selZ.name)}の市町村域図へドリルダウン` : '市町村域図（管内地区マップ）を表示'}
        </button>
      `;
    }

    const preset = isSameScaleAsActiveOrg ? GeoMap.suggestRegionalOfficePreset(org, selZ) : null;
    const presetDomainLabels = preset
      ? (preset.domains || []).map((dId) => (Data.DOMAIN_MAP[dId] ? Data.DOMAIN_MAP[dId].shortName : dId)).join('・')
      : '';
    const canPlaceHere = isSameScaleAsActiveOrg && !org.aiControlled;
    const ctaHtml = isSameScaleAsActiveOrg
      ? `
        <div class="map-cta-box">
          <div style="font-size:0.82rem; font-weight:700; color:#1e3a8a; margin-bottom:3px;">🏢 地方機関（出先機関）の設置</div>
          <div style="font-size:0.78rem; color:#475569; margin-bottom:6px;">
            推奨案：<strong>${esc(preset.name)}</strong>（${esc(preset.unitType)}・定員${preset.quota}名 ／ 所掌:${esc(presetDomainLabels)}）<br>
            ※ 設置後に職員を配属すると、当地域＋隣接地域の現場行政効率が改善し、地域不満・選挙反発を抑えられます。
          </div>
          <button type="button" class="btn btn-primary btn-sm" data-action="map-create-regional-office" data-region-id="${esc(selZ.id)}" ${!canPlaceHere ? 'disabled' : ''} style="width:100%; justify-content:center;">
            🏢 この地域に地方機関を設置予約（定例 7Pt）
          </button>
        </div>
      `
      : `
        <div class="map-cta-box" style="background:#f8fafc; border-color:#cbd5e1;">
          <div style="font-size:0.78rem; color:#475569;">
            現在は別階層（${esc(SCALE_TABS.find((s) => s.id === activeScale).short)}）の参考マップを閲覧中です。操作中の「${esc(org.name)}」に地方機関を設置するには
            <button type="button" class="link-btn" data-action="map-set-scale" data-scale="${esc(orgScale)}">${esc(SCALE_TABS.find((s) => s.id === orgScale).label)}</button>
            へ切り替えてください。
          </div>
        </div>
      `;

    const sortedZones = layer.zones.slice().sort((a, b) => {
      const sa = (spatial && spatial.zones && spatial.zones[a.id]) || { coveragePct: 100 };
      const sb = (spatial && spatial.zones && spatial.zones[b.id]) || { coveragePct: 100 };
      if (layerMode === 'coverage' || layerMode === 'deficit') {
        return sa.coveragePct - sb.coveragePct || b.population - a.population;
      }
      if (layerMode === 'population') return (b.population || 0) - (a.population || 0);
      return (metricByZone[b.id] || 0) - (metricByZone[a.id] || 0);
    });

    const zoneListHtml = sortedZones
      .map((z) => {
        const zs = (spatial && spatial.zones && spatial.zones[z.id]) || { coveragePct: 100, isUncovered: false, hasActiveEvent: false };
        const zd = zoneDemands[z.id] || { totalDemand: 0, domains: {} };
        const demVal = domainFilter === 'all' ? zd.totalDemand : (zd.domains && zd.domains[domainFilter]) || 0;
        const isSel = selZ && selZ.id === z.id;
        return `
          <div class="map-zone-row ${isSel ? 'selected' : ''} ${zs.isUncovered ? 'uncovered' : ''}" data-action="map-select-region" data-region-id="${esc(z.id)}">
            <span class="map-zone-row-name">${z.isHq ? '★' : zs.hasActiveEvent ? '🚨' : '📍'} ${esc(z.name)}</span>
            <span class="map-zone-row-meta">${formatPopulationShort(z.population)}</span>
            <span class="map-zone-row-meta">需要${Math.round(demVal)}</span>
            <span class="map-zone-row-cov ${zs.isUncovered ? 'bad' : zs.coveragePct >= 80 ? 'good' : 'warn'}">${zs.coveragePct}%</span>
          </div>
        `;
      })
      .join('');

    const legendHtml =
      layerMode === 'coverage'
        ? '<span class="map-legend-chip"><i style="background:#1d4ed8;"></i>本庁</span><span class="map-legend-chip"><i style="background:#059669;"></i>85%+</span><span class="map-legend-chip"><i style="background:#fbbf24;"></i>55-69%</span><span class="map-legend-chip"><i style="background:repeating-linear-gradient(45deg,#dc2626,#dc2626 3px,#fca5a5 3px,#fca5a5 6px);"></i>未カバー(斜線)</span>'
        : layerMode === 'deficit'
        ? '<span class="map-legend-chip"><i style="background:#d1fae5;"></i>充足</span><span class="map-legend-chip"><i style="background:#fde047;"></i>注意</span><span class="map-legend-chip"><i style="background:repeating-linear-gradient(45deg,#f97316,#f97316 3px,#fed7aa 3px,#fed7aa 6px);"></i>未カバー</span><span class="map-legend-chip"><i style="background:repeating-linear-gradient(45deg,#dc2626,#dc2626 3px,#fca5a5 3px,#fca5a5 6px);"></i>深刻不足</span>'
        : layerMode === 'population'
        ? '<span class="map-legend-chip"><i style="background:#e0f2fe;"></i>少</span><span class="map-legend-chip"><i style="background:#38bdf8;"></i>中</span><span class="map-legend-chip"><i style="background:#1e40af;"></i>大都市</span>'
        : '<span class="map-legend-chip"><i style="background:#fef9c3;"></i>低需要</span><span class="map-legend-chip"><i style="background:#fb923c;"></i>中需要</span><span class="map-legend-chip"><i style="background:#b91c1c;"></i>高需要</span><span class="map-legend-chip"><i style="background:repeating-linear-gradient(45deg,#991b1b,#991b1b 2px,#fff 2px,#fff 5px);"></i>未カバー斜線</span>';

    const scaleBtns = SCALE_TABS.map(
      (s) => `
        <button type="button" class="btn btn-sm ${activeScale === s.id ? 'btn-primary' : ''}" data-action="map-set-scale" data-scale="${s.id}">
          ${s.label}${s.id === orgScale ? ' ★' : ''}
        </button>
      `
    ).join('');

    const layerBtns = LAYER_TABS.map(
      (l) => `
        <button type="button" class="btn btn-sm ${layerMode === l.id ? 'btn-primary' : ''}" data-action="map-set-layer" data-layer="${l.id}">
          ${l.label}
        </button>
      `
    ).join('');

    const domainOptions = [
      `<option value="all" ${domainFilter === 'all' ? 'selected' : ''}>全17分野（合算需要）</option>`
    ]
      .concat(
        Data.DOMAINS.map((d) => {
          const sens = GeoMap.FIELD_SENSITIVITY && GeoMap.FIELD_SENSITIVITY[d.id];
          const tag = sens && sens.category === 'field' ? '[現場]' : sens && sens.category === 'moderate' ? '[準現場]' : '[本庁]';
          return `<option value="${esc(d.id)}" ${domainFilter === d.id ? 'selected' : ''}>${esc(tag)} ${esc(d.name)}</option>`;
        })
      )
      .join('');

    const avgCov = spatial ? spatial.avgCoveragePct : 100;
    const uncovCnt = spatial ? spatial.uncoveredZoneCount : 0;
    const effOffCnt = spatial ? (spatial.offices || []).filter((o) => o.isEffective && !o.isHqOffice).length : 0;
    const neglectPct = spatial ? Math.round((spatial.regionalNeglectPenalty || 0) * 30 * 10) / 10 : 0;

    return `
      <div class="map-toolbar">
        <div class="map-toolbar-group">${scaleBtns}</div>
        <div class="map-toolbar-group">${layerBtns}</div>
        <div class="map-toolbar-group">
          <select class="form-select map-domain-select" data-map-domain-filter aria-label="分野フィルター">${domainOptions}</select>
          <div class="map-zoom-controls" title="マウスホイールで拡大縮小、ドラッグで移動できます">
            <button type="button" class="btn btn-sm" data-action="map-zoom" data-dir="in" title="拡大">＋</button>
            <button type="button" class="btn btn-sm" data-action="map-zoom" data-dir="out" title="縮小">－</button>
            <button type="button" class="btn btn-sm" data-action="map-zoom" data-dir="reset" title="倍率・位置リセット">100%</button>
          </div>
          <span class="map-toolbar-sep" aria-hidden="true"></span>
          <button type="button" class="btn btn-sm btn-danger-outline" data-action="map-regenerate" title="確認のうえ新しいランダム地形・自治体配置を再生成します">🎲 地形再生成</button>
        </div>
      </div>

      <div class="map-kpi-strip">
        <span class="mini-pill">🗺️ ${esc(layer.title)}（${layer.zones.length}地域・Seed:${esc(gm.seed)}）</span>
        <span class="mini-pill">👥 域内総人口 <strong>${formatPopulation(totalLayerPop)}</strong></span>
        <span class="mini-pill">📊 ${activeDomDef ? esc(activeDomDef.shortName) : '総'}需要 <strong>${Math.round(totalLayerDemand).toLocaleString()}</strong></span>
        <span class="mini-pill ${avgCov >= 80 ? 'good' : avgCov >= 65 ? 'warn' : 'danger'}">🏢 平均カバレッジ <strong>${avgCov}%</strong></span>
        <span class="mini-pill ${uncovCnt > 0 ? 'danger' : 'good'}">⚠️ 未カバー <strong>${uncovCnt}地域</strong></span>
        <span class="mini-pill">📍 稼働地方機関 <strong>${effOffCnt}拠点</strong></span>
        ${neglectPct > 0 ? `<span class="mini-pill warn" title="未カバー地域が残ると住民不満が月間+${neglectPct}%増加し、選挙でも地域・環境派が伸長します">😠 地域放置不満 +${neglectPct}%/月</span>` : ''}
      </div>

      <div class="map-window-layout">
        <div class="map-canvas-col">
          <div class="map-svg-wrap" data-map-viewport="1">
            <svg class="geo-map-svg" viewBox="${esc(curVb.str)}" data-base-vx="${fitted.vx}" data-base-vy="${fitted.vy}" data-base-vw="${fitted.vw}" data-base-vh="${fitted.vh}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="${esc(layer.title)}">
              <defs>
                <linearGradient id="geo-sea-grad" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stop-color="#bae6fd" />
                  <stop offset="55%" stop-color="#e0f2fe" />
                  <stop offset="100%" stop-color="#f0f9ff" />
                </linearGradient>
                <filter id="geo-land-shadow" x="-12%" y="-12%" width="124%" height="124%">
                  <feDropShadow dx="0" dy="3" stdDeviation="3.5" flood-color="#0369a1" flood-opacity="0.24" />
                </filter>
                <pattern id="geo-hatch-uncovered" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                  <line x1="0" y1="0" x2="0" y2="7" stroke="rgba(153,27,27,0.42)" stroke-width="2" />
                </pattern>
              </defs>
              <rect x="0" y="0" width="800" height="560" fill="url(#geo-sea-grad)" />
              <g class="map-grid" stroke="rgba(148,163,184,0.2)" stroke-width="0.9">
                <line x1="200" y1="0" x2="200" y2="560" />
                <line x1="400" y1="0" x2="400" y2="560" />
                <line x1="600" y1="0" x2="600" y2="560" />
                <line x1="0" y1="140" x2="800" y2="140" />
                <line x1="0" y1="280" x2="800" y2="280" />
                <line x1="0" y1="420" x2="800" y2="420" />
              </g>
              ${neighborBackdropSvg}
              <g class="map-coast-halo" style="pointer-events:none;">${coastlineHaloSvg}</g>
              <g class="map-polygons" filter="url(#geo-land-shadow)">${polygonsSvg}</g>
              <g class="map-terrain" style="pointer-events:none;">${terrainSvg}</g>
              <g class="map-roads" style="pointer-events:none;">${roadsSvg}</g>
              <g class="map-labels">${labelsSvg}</g>
            </svg>
          </div>
          <div class="map-legend-bar">
            <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">${legendHtml}</div>
            <div class="map-zoom-status" style="font-size:0.76rem; color:#64748b;">倍率 <span id="map-zoom-pct-label">${Math.round(zoom * 100)}%</span> ／ ドラッグ移動・ホイール拡大縮小対応</div>
          </div>
        </div>

        <div class="map-inspector-col">
          <div class="map-inspector-scroll">
            <div class="map-dossier-head">
              <div style="min-width:0;">
                <div style="font-size:1.02rem; font-weight:800; color:#0f172a;">${selZ.isHq ? '★ ' : '📍 '}${esc(selZ.name)}</div>
                <div style="font-size:0.78rem; color:#475569;">${selBlock ? esc(selBlock.name) + ' ／ ' : ''}${esc(kindLabel)} ／ ${esc(terrainLabel)}</div>
              </div>
              ${getCoverageBadgeHtml(selStats.status, selStats.coveragePct)}
            </div>

            ${
              selStats.hasActiveEvent
                ? `<div class="map-event-alert">🚨 <strong>時事震源・発生地域：</strong>${esc((selStats.activeEventTitles || []).join('・'))}${selStats.epicenterResponseStatus === 'exposed' ? '（未カバーのため対応遅延中！）' : '（拠点対応中）'}</div>`
                : ''
            }

            <div class="map-stat-grid">
              <div class="map-stat-box"><span>人口</span><strong>${formatPopulation(selZ.population)}</strong></div>
              <div class="map-stat-box"><span>高齢化率</span><strong>${selZ.agingPct}%</strong></div>
              <div class="map-stat-box"><span>災害リスク</span><strong>${Math.round((selZ.disasterRisk || 0) * 100)}%</strong></div>
              <div class="map-stat-box"><span>本庁距離</span><strong>${selZ.isHq ? '本庁所在' : `${selZ.distanceFromHq}区分`}</strong></div>
            </div>

            ${drillDownHtml}

            <div class="map-section-title">📊 主な行政需要（地域合計 ${Math.round(selDemand.totalDemand || 0).toLocaleString()}）</div>
            <div class="map-demand-list">${topDemandRows || '<div style="font-size:0.8rem; color:#64748b;">需要データなし</div>'}</div>

            <div class="map-section-title">🏢 この地域をカバーする拠点</div>
            <div class="map-office-list">${coveringHtml}</div>

            ${ctaHtml}

            <div class="map-section-title" style="margin-top:8px;">📋 管内地域一覧（${layer.zones.length}地域）</div>
            <div class="map-zone-list">${zoneListHtml}</div>
          </div>
        </div>
      </div>
    `;
  }

  // 直接SVG viewBoxを更新（パン・ホイールズーム時にinnerHTML再構築なしで60fps描画）
  function applyLiveMapViewBox(svgEl, uiState) {
    if (!svgEl) return;
    const base = {
      vx: Number(svgEl.getAttribute('data-base-vx')) || 0,
      vy: Number(svgEl.getAttribute('data-base-vy')) || 0,
      vw: Number(svgEl.getAttribute('data-base-vw')) || 800,
      vh: Number(svgEl.getAttribute('data-base-vh')) || 560
    };
    const next = computeZoomPanViewBox(base, uiState.mapZoom, uiState.mapPanX, uiState.mapPanY);
    svgEl.setAttribute('viewBox', next.str);
    const pctEl = document.getElementById('map-zoom-pct-label');
    if (pctEl) pctEl.textContent = `${Math.round((Number(uiState.mapZoom) || 1.0) * 100)}%`;
  }

  function executeMapRegenerate(app) {
    if (!GovSim.GeoMap || !app || !app.state) return;
    const newSeed = (Date.now() ^ Math.floor(Math.random() * 0x7fffffff)) >>> 0;
    app.state.geoMap = null;
    GovSim.GeoMap.ensureMapState(app.state, newSeed || 123456);
    app.state.organizations.forEach((o) => {
      const layer = GovSim.GeoMap.getMapLayerForOrg(app.state, o);
      if (!layer || !layer.zones || layer.zones.length === 0) return;
      const hqZ = layer.zones.find((z) => z.isHq) || layer.zones[0];
      const nonHq = layer.zones.filter((z) => !z.isHq);
      let rrIdx = 0;
      o.units.forEach((u) => {
        if (!u.regionId) return;
        if (!GovSim.GeoMap.getZoneById(layer, u.regionId)) {
          if (u.unitType === '所・支所・事務所' && /中央/.test(u.name)) {
            u.regionId = hqZ.id;
          } else if (nonHq.length > 0) {
            u.regionId = nonHq[rrIdx % nonHq.length].id;
            rrIdx++;
          } else {
            u.regionId = hqZ.id;
          }
        }
      });
      Sim.recalculateOrg(app.state, o);
    });
    UI.uiState.mapSelectedRegionId = null;
    UI.uiState.mapZoom = 1.0;
    UI.uiState.mapPanX = 0;
    UI.uiState.mapPanY = 0;
    UI.renderAll(app, false);
    UI.showToast('🗾 ランダム地図を再生成', `新しい国土・県域・市町村マップ（Seed: ${app.state.geoMap.seed}）を生成しました。`, 'info');
  }

  // ====== ActionHandlers 登録（main.js 巨大 switch からの分離） ======
  ActionHandlers['map-set-scale'] = ({ app, target }) => {
    const nextScale = target.getAttribute('data-scale');
    if (nextScale === 'national' || nextScale === 'prefecture' || nextScale === 'municipality') {
      UI.uiState.mapScale = nextScale;
      UI.uiState.mapSelectedRegionId = null;
      UI.uiState.mapZoom = 1.0;
      UI.uiState.mapPanX = 0;
      UI.uiState.mapPanY = 0;
      UI.uiState.windows.forEach((w) => {
        if (w.type === 'map') UI.renderSingleWindow(app, w, false);
      });
    }
  };

  ActionHandlers['map-set-layer'] = ({ app, target }) => {
    const nextLayer = target.getAttribute('data-layer');
    if (nextLayer) {
      UI.uiState.mapLayer = nextLayer;
      UI.uiState.windows.forEach((w) => {
        if (w.type === 'map') UI.renderSingleWindow(app, w, false);
      });
    }
  };

  ActionHandlers['map-zoom'] = ({ app, target }) => {
    const dir = target.getAttribute('data-dir');
    const cur = Number(UI.uiState.mapZoom) || 1.0;
    if (dir === 'in') UI.uiState.mapZoom = Math.min(3.0, Math.round((cur + 0.35) * 100) / 100);
    else if (dir === 'out') UI.uiState.mapZoom = Math.max(1.0, Math.round((cur - 0.35) * 100) / 100);
    else {
      UI.uiState.mapZoom = 1.0;
      UI.uiState.mapPanX = 0;
      UI.uiState.mapPanY = 0;
    }
    const svgEl = document.querySelector('#body-win_map .geo-map-svg');
    if (svgEl) {
      applyLiveMapViewBox(svgEl, UI.uiState);
    } else {
      UI.uiState.windows.forEach((w) => {
        if (w.type === 'map') UI.renderSingleWindow(app, w, false);
      });
    }
  };

  ActionHandlers['map-regenerate'] = ({ app }) => {
    if (!GovSim.GeoMap) return;
    if (typeof UI.confirmDialog === 'function') {
      UI.confirmDialog({
        title: '🗾 地図を再生成しますか？',
        message: '現在の地形と自治体配置が新しいシードで上書きされ、設置済み地方機関の所管地域が再割り当てされます。この操作は元に戻せません。',
        confirmText: '再生成する',
        danger: true
      }).then((ok) => {
        if (ok) executeMapRegenerate(app);
      });
    } else {
      executeMapRegenerate(app);
    }
  };

  ActionHandlers['map-select-region'] = ({ app, target }) => {
    const rId = target.getAttribute('data-region-id');
    if (rId) {
      UI.uiState.mapSelectedRegionId = rId;
      UI.uiState.windows.forEach((w) => {
        if (w.type === 'map') UI.renderSingleWindow(app, w, false);
      });
    }
  };

  ActionHandlers['map-drill-down'] = ({ app, target }) => {
    const toScale = target.getAttribute('data-scale');
    if (toScale === 'prefecture' || toScale === 'municipality') {
      UI.uiState.mapScale = toScale;
      UI.uiState.mapSelectedRegionId = null;
      UI.uiState.mapZoom = 1.0;
      UI.uiState.mapPanX = 0;
      UI.uiState.mapPanY = 0;
      UI.uiState.windows.forEach((w) => {
        if (w.type === 'map') UI.renderSingleWindow(app, w, false);
      });
    }
  };

  ActionHandlers['map-create-regional-office'] = ({ app, org, target }) => {
    if (org.aiControlled) return UI.showToast('操作不可', 'AI委任中の機関には直接設置できません。', 'warn');
    if (!GovSim.GeoMap) return;
    const rId = target.getAttribute('data-region-id');
    const layer = GovSim.GeoMap.getMapLayerForOrg(app.state, org);
    const zone = layer && rId ? GovSim.GeoMap.getZoneById(layer, rId) : null;
    if (!zone) return UI.showToast('地域未選択', '設置対象の地域が見つかりません。', 'warn');
    const preset = GovSim.GeoMap.suggestRegionalOfficePreset(org, zone);
    const res = Models.queueReorgPlanAction(app.state, org, 'create', {
      parentId: preset.parentId || org.rootUnitId,
      unitType: preset.unitType || '所・支所・事務所',
      name: preset.name,
      quota: preset.quota || 5,
      domains: preset.domains || ['civil_reg', 'elder_welfare'],
      regionId: zone.id,
      isRegionalOffice: true,
      memo: `行政地図より「${zone.name}」の現場カバー強化のため地方機関を設置`
    });
    if (!res.ok) return UI.showToast('地方機関の設置予約エラー', res.error, 'warn');
    const nextInfo = Models.getNextReorgDateInfo(app.state.date, org);
    UI.renderAll(app, false);
    UI.showToast(
      '🏢 地方機関の設置を予約しました',
      `${res.plan.summary}（-${res.cost}Pt確保・${nextInfo.shortLabel}一斉発令／「改編案」から即時発令も可）`,
      'info'
    );
  };

  ActionHandlers['focus-unit-in-org'] = ({ app, org, target }) => {
    const uId = target.getAttribute('data-unit-id');
    if (uId) {
      UI.uiState.selectedUnitId = uId;
      let cur = Models.getUnitById(org, uId);
      while (cur && cur.parentId) {
        UI.uiState.collapsedUnits[cur.parentId] = false;
        cur = Models.getUnitById(org, cur.parentId);
      }
      UI.openWindow(app, 'org');
      UI.renderAll(app, false);
    }
  };

  Panes.renderMapWindowBody = renderMapWindowBody;
  Panes.applyLiveMapViewBox = applyLiveMapViewBox;
})();
