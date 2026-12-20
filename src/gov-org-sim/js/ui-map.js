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
    { id: 'national', label: '🗾 全国', fullLabel: '🗾 国土全図', short: '全国' },
    { id: 'prefecture', label: '🗺️ 自県', fullLabel: '🗺️ 県域図', short: '県域' },
    { id: 'municipality', label: '🏙️ 自市', fullLabel: '🏙️ 市町村域図', short: '市域' }
  ];

  const LAYER_TABS = [
    { id: 'demand', label: '📊 需要' },
    { id: 'population', label: '👥 人口' },
    { id: 'coverage', label: '🏢 カバー' },
    { id: 'deficit', label: '⚠️ 不足' }
  ];

  const LOD_LABELS = {
    national: '全国（都道府県）',
    prefecture: '広域（全市町村）',
    municipality: '詳細（管内地区）'
  };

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

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function formatPopulation(pop) {
    const n = Math.max(0, Math.round(pop || 0));
    if (n >= 1000000) return `${(n / 10000).toFixed(1)}万人`;
    if (n >= 10000) return `${(n / 10000).toFixed(2)}万人`;
    return `${n.toLocaleString()}人`;
  }

  function formatPopulationShort(pop) {
    const n = Math.max(0, Math.round(pop || 0));
    if (n >= 1000000) return `${(n / 10000).toFixed(0)}万`;
    if (n >= 10000) return `${(n / 10000).toFixed(1)}万`;
    if (n >= 1000) return `${(n / 1000).toFixed(1)}千`;
    return `${n}`;
  }

  function formatBudgetOku(manYen) {
    const oku = (Number(manYen) || 0) / 10000;
    if (oku >= 10000) return `${(oku / 10000).toFixed(2)}兆円`;
    if (oku >= 100) return `${Math.round(oku).toLocaleString()}億円`;
    return `${oku.toFixed(1)}億円`;
  }

  function lerpColor(c1, c2, t) {
    const k = clamp(t, 0, 1);
    const r = Math.round(c1[0] + (c2[0] - c1[0]) * k);
    const g = Math.round(c1[1] + (c2[1] - c1[1]) * k);
    const b = Math.round(c1[2] + (c2[2] - c1[2]) * k);
    return `rgb(${r},${g},${b})`;
  }

  function getChoroplethColor(layerMode, normVal, covPct, isHq, hasEvent, isMutedForeign) {
    if (isMutedForeign) {
      if (layerMode === 'population') {
        return lerpColor([203, 213, 225], [100, 116, 139], clamp(normVal, 0, 1));
      }
      if (layerMode === 'demand') {
        return lerpColor([226, 232, 240], [148, 163, 184], clamp(normVal, 0, 1));
      }
      return lerpColor([214, 222, 234], [160, 174, 192], clamp(normVal * 0.7 + 0.15, 0, 1));
    }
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
      return '#bbf7d0';
    }
    if (layerMode === 'population') {
      if (normVal < 0.5) return lerpColor([224, 242, 254], [56, 189, 248], normVal * 2);
      return lerpColor([56, 189, 248], [30, 64, 175], (normVal - 0.5) * 2);
    }
    if (normVal < 0.5) return lerpColor([254, 249, 195], [251, 146, 60], normVal * 2);
    return lerpColor([251, 146, 60], [185, 28, 28], (normVal - 0.5) * 2);
  }

  function getCoverageBadgeHtml(status, covPct) {
    if (status === 'hq') return `<span class="map-cov-badge hq">★ 本庁拠点 (${covPct}%)</span>`;
    if (status === 'covered' || covPct >= 80) return `<span class="map-cov-badge good">✅ 良好 (${covPct}%)</span>`;
    if (status === 'partial' || covPct >= 65) return `<span class="map-cov-badge partial">🟡 一部カバー (${covPct}%)</span>`;
    return `<span class="map-cov-badge uncovered">🚨 未カバー (${covPct}%)</span>`;
  }

  // =========================================================================
  // Live Seamless Canvas 2D Map Controller (60fps HiDPI + Auto-LOD + Glide)
  // =========================================================================
  const camera = {
    cx: 400,
    cy: 280,
    zoom: 1.0,
    initializedSeed: null,
    anim: null,
    cssW: 960,
    cssH: 640,
    dpr: 1,
    hoveredId: null,
    hoveredLevel: null,
    isDragging: false,
    dragMoved: false,
    dragStartX: 0,
    dragStartY: 0,
    dragCamStartX: 0,
    dragCamStartY: 0
  };

  let _appRef = null;
  let _canvasEl = null;
  let _rafId = null;
  let _needsRedraw = true;
  let _hatchPattern = null;
  let _lastHudSig = '';
  let _lastDossierSig = '';
  let _lastBottomSig = '';
  let _resizeObserver = null;
  let _boundCanvas = null;

  function getOrgForScale(state, activeOrg, scale) {
    const GeoMap = GovSim.GeoMap;
    if (!state || !Array.isArray(state.organizations)) return activeOrg;
    if (activeOrg && GeoMap.getMapScaleForTier(activeOrg.tier) === scale) return activeOrg;
    return state.organizations.find((o) => GeoMap.getMapScaleForTier(o.tier) === scale) || activeOrg;
  }

  function computeScaleContext(state, activeOrg, world, uiState) {
    const GeoMap = GovSim.GeoMap;
    const layerMode = uiState.mapLayer || 'demand';
    const domainFilter = uiState.mapDomainFilter || 'all';
    const activeOrgScale = activeOrg ? GeoMap.getMapScaleForTier(activeOrg.tier) : 'municipality';

    const byScale = {};
    ['national', 'prefecture', 'municipality'].forEach((sc) => {
      const layer = GeoMap.getMapLayer(state, sc);
      const repOrg = getOrgForScale(state, activeOrg, sc);
      const spatial =
        repOrg && repOrg.spatialSummary && repOrg.spatialSummary.scale === sc
          ? repOrg.spatialSummary
          : repOrg
          ? GeoMap.computeSpatialCoverage(state, repOrg)
          : null;
      const demands = layer && repOrg ? GeoMap.computeZoneDemands(layer, repOrg) : {};

      const officesByZone = {};
      ((spatial && spatial.offices) || []).forEach((off) => {
        if (!off.regionId) return;
        if (!officesByZone[off.regionId]) officesByZone[off.regionId] = [];
        officesByZone[off.regionId].push(off);
      });

      const plannedByZone = {};
      if (repOrg && Array.isArray(repOrg.pendingReorgs)) {
        repOrg.pendingReorgs.forEach((p) => {
          (p.createdUnits || []).forEach((cu) => {
            if (cu && cu.regionId) {
              if (!plannedByZone[cu.regionId]) plannedByZone[cu.regionId] = [];
              plannedByZone[cu.regionId].push(cu);
            }
          });
        });
      }

      let minM = Infinity;
      let maxM = 1;
      const metricByZone = {};
      let totalPop = 0;
      let totalDem = 0;
      ((layer && layer.zones) || []).forEach((z) => {
        const zd = demands[z.id] || { totalDemand: 0, domains: {} };
        const demVal = domainFilter === 'all' ? zd.totalDemand || 0 : (zd.domains && zd.domains[domainFilter]) || 0;
        totalPop += z.population || 0;
        totalDem += demVal;
        const val = layerMode === 'population' ? z.population || 0 : demVal;
        metricByZone[z.id] = val;
        if (val > maxM) maxM = val;
        if (val < minM) minM = val;
      });
      if (!Number.isFinite(minM)) minM = 0;

      byScale[sc] = {
        scale: sc,
        layer,
        org: repOrg,
        spatial,
        demands,
        officesByZone,
        plannedByZone,
        metricByZone,
        minMetric: minM,
        metricSpan: Math.max(1, maxM - minM),
        totalPop,
        totalDem
      };
    });

    // Global population range across ALL municipalities for foreign choropleth tinting
    let minAllMuniPop = Infinity;
    let maxAllMuniPop = 1;
    (world.municipalities || []).forEach((m) => {
      const p = m.population || 0;
      if (p < minAllMuniPop) minAllMuniPop = p;
      if (p > maxAllMuniPop) maxAllMuniPop = p;
    });
    if (!Number.isFinite(minAllMuniPop)) minAllMuniPop = 0;

    return {
      activeOrgScale,
      layerMode,
      domainFilter,
      byScale,
      minAllMuniPop,
      spanAllMuniPop: Math.max(1, maxAllMuniPop - minAllMuniPop)
    };
  }

  function getBaseFitScale(world, cssW, cssH) {
    const nb = world && world.bounds ? world.bounds : { minX: 0, minY: 0, width: 800, height: 560 };
    const spanW = Math.max(160, nb.width * 1.18);
    const spanH = Math.max(120, nb.height * 1.24);
    const usableW = Math.max(260, cssW - 40);
    const usableH = Math.max(220, cssH - 96);
    return Math.min(usableW / spanW, usableH / spanH);
  }

  function worldToScreen(wx, wy, world) {
    const base = getBaseFitScale(world, camera.cssW, camera.cssH);
    const sc = base * camera.zoom;
    return [
      camera.cssW * 0.5 + (wx - camera.cx) * sc,
      camera.cssH * 0.5 + (wy - camera.cy) * sc
    ];
  }

  function screenToWorld(sx, sy, world) {
    const base = getBaseFitScale(world, camera.cssW, camera.cssH);
    const sc = Math.max(0.0001, base * camera.zoom);
    return [
      camera.cx + (sx - camera.cssW * 0.5) / sc,
      camera.cy + (sy - camera.cssH * 0.5) / sc
    ];
  }

  function clampCamera(world) {
    if (!world || !world.bounds) return;
    camera.zoom = clamp(camera.zoom, 0.95, 18.0);
    const b = world.bounds;
    const padX = b.width * 0.45;
    const padY = b.height * 0.45;
    camera.cx = clamp(camera.cx, b.minX - padX, b.maxX + padX);
    camera.cy = clamp(camera.cy, b.minY - padY, b.maxY + padY);
  }

  function ensureHatchPattern(ctx) {
    if (_hatchPattern) return _hatchPattern;
    if (typeof document === 'undefined' || !ctx || typeof ctx.createPattern !== 'function') return null;
    try {
      const pCanvas = document.createElement('canvas');
      pCanvas.width = 10;
      pCanvas.height = 10;
      const pctx = pCanvas.getContext('2d');
      if (!pctx) return null;
      pctx.strokeStyle = 'rgba(153, 27, 27, 0.44)';
      pctx.lineWidth = 2;
      pctx.beginPath();
      pctx.moveTo(0, 10);
      pctx.lineTo(10, 0);
      pctx.moveTo(-2, 2);
      pctx.lineTo(2, -2);
      pctx.moveTo(8, 12);
      pctx.lineTo(12, 8);
      pctx.stroke();
      _hatchPattern = ctx.createPattern(pCanvas, 'repeat');
    } catch (_) {
      _hatchPattern = null;
    }
    return _hatchPattern;
  }

  function traceWorldPoly(ctx, pts, cx, cy, sc, halfW, halfH) {
    if (!pts || pts.length < 3) return;
    ctx.beginPath();
    ctx.moveTo(halfW + (pts[0][0] - cx) * sc, halfH + (pts[0][1] - cy) * sc);
    for (let i = 1; i < pts.length; i++) {
      ctx.lineTo(halfW + (pts[i][0] - cx) * sc, halfH + (pts[i][1] - cy) * sc);
    }
    ctx.closePath();
  }

  function isBoundsVisible(b, visMinX, visMaxX, visMinY, visMaxY) {
    return b && b.maxX >= visMinX && b.minX <= visMaxX && b.maxY >= visMinY && b.minY <= visMaxY;
  }

  function drawZonePin(ctx, sx, sy, opts) {
    const { isHq, effOfficeCount, emptyOfficeCount, planCnt, hasActiveEvent, compact } = opts;
    const py = sy - (compact ? 13 : 17);
    if (isHq) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(sx, py, compact ? 6.5 : 8, 0, Math.PI * 2);
      ctx.fillStyle = '#1e3a8a';
      ctx.fill();
      ctx.lineWidth = 1.8;
      ctx.strokeStyle = '#fde047';
      ctx.stroke();
      ctx.fillStyle = '#fde047';
      ctx.font = `800 ${compact ? 8.5 : 10}px "Segoe UI", "Yu Gothic UI", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('★', sx, py + 0.5);
      ctx.restore();
    } else if (effOfficeCount > 0 || emptyOfficeCount > 0 || planCnt > 0) {
      const text = effOfficeCount > 0 ? `🏢${effOfficeCount}` : emptyOfficeCount > 0 ? '⚠0名' : `予定${planCnt}`;
      const bg = effOfficeCount > 0 ? '#0f766e' : emptyOfficeCount > 0 ? '#d97706' : '#0284c7';
      const w = compact ? 26 : 30;
      const h = compact ? 13 : 14;
      ctx.save();
      ctx.fillStyle = bg;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(sx - w * 0.5, py - h * 0.5, w, h, 6);
      else ctx.rect(sx - w * 0.5, py - h * 0.5, w, h);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.font = `800 ${compact ? 8 : 8.5}px "Segoe UI", "Yu Gothic UI", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, sx, py + 0.5);
      ctx.restore();
    }

    if (hasActiveEvent) {
      const ex = sx + (compact ? 15 : 19);
      const ey = py + 2;
      ctx.save();
      ctx.beginPath();
      ctx.arc(ex, ey, 11, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(220, 38, 38, 0.24)';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(ex, ey, 7, 0, Math.PI * 2);
      ctx.fillStyle = '#dc2626';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.font = '800 9px "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('!', ex, ey + 0.5);
      ctx.restore();
    }
  }

  function drawCanvasFrame(app) {
    if (!app || !app.state || !_canvasEl || !_canvasEl.getContext) return;
    const GeoMap = GovSim.GeoMap;
    if (!GeoMap) return;

    const ctx = _canvasEl.getContext('2d');
    if (!ctx) return;

    const state = app.state;
    const org = UI.getActiveOrg(state);
    const world = GeoMap.ensureSeamlessWorld(state);
    if (!world) return;

    // First-time camera init for this map seed -> fit active org cleanly
    if (camera.initializedSeed !== world.seed) {
      camera.initializedSeed = world.seed;
      const orgScale = GeoMap.getMapScaleForTier(org.tier);
      const targetKey = orgScale === 'national' ? 'national' : orgScale === 'prefecture' ? 'player_prefecture' : 'player_municipality';
      const tgt = GeoMap.getCameraTargetFor(world, targetKey);
      camera.cx = tgt.cx;
      camera.cy = tgt.cy;
      camera.zoom = tgt.zoom;
      UI.uiState.mapZoom = tgt.zoom;
      UI.uiState.mapScale = GeoMap.getSeamlessLodForZoom(tgt.zoom);
    }

    // Update canvas backing buffer if viewport resized
    const rect = _canvasEl.getBoundingClientRect ? _canvasEl.getBoundingClientRect() : { width: 960, height: 640 };
    const cssW = Math.max(320, Math.round(rect.width || 960));
    const cssH = Math.max(240, Math.round(rect.height || 640));
    const dpr = Math.min(2, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);
    if (camera.cssW !== cssW || camera.cssH !== cssH || camera.dpr !== dpr || _canvasEl.width !== Math.round(cssW * dpr)) {
      camera.cssW = cssW;
      camera.cssH = cssH;
      camera.dpr = dpr;
      _canvasEl.width = Math.round(cssW * dpr);
      _canvasEl.height = Math.round(cssH * dpr);
    }

    clampCamera(world);
    const lod = GeoMap.getSeamlessLodForZoom(camera.zoom);
    UI.uiState.mapZoom = Math.round(camera.zoom * 100) / 100;
    UI.uiState.mapScale = lod;

    const scCtx = computeScaleContext(state, org, world, UI.uiState);
    const baseFit = getBaseFitScale(world, cssW, cssH);
    const sc = baseFit * camera.zoom;
    const halfW = cssW * 0.5;
    const halfH = cssH * 0.5;
    const cx = camera.cx;
    const cy = camera.cy;

    const visMinX = cx - halfW / sc - 40;
    const visMaxX = cx + halfW / sc + 40;
    const visMinY = cy - halfH / sc - 40;
    const visMaxY = cy + halfH / sc + 40;

    ctx.save();
    ctx.scale(dpr, dpr);

    // 1. Maritime deep-chart ocean background
    const seaGrad = ctx.createLinearGradient(0, 0, cssW, cssH);
    seaGrad.addColorStop(0, '#0c2340');
    seaGrad.addColorStop(0.5, '#123456');
    seaGrad.addColorStop(1, '#1a456b');
    ctx.fillStyle = seaGrad;
    ctx.fillRect(0, 0, cssW, cssH);

    // Subtle nautical graticule grid
    const gridStepWorld = camera.zoom >= 6.5 ? 25 : camera.zoom >= 2.15 ? 50 : 100;
    const startGX = Math.floor(visMinX / gridStepWorld) * gridStepWorld;
    const startGY = Math.floor(visMinY / gridStepWorld) * gridStepWorld;
    ctx.strokeStyle = 'rgba(148, 197, 238, 0.09)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let gx = startGX; gx <= visMaxX; gx += gridStepWorld) {
      const sx = halfW + (gx - cx) * sc;
      ctx.moveTo(sx, 0);
      ctx.lineTo(sx, cssH);
    }
    for (let gy = startGY; gy <= visMaxY; gy += gridStepWorld) {
      const sy = halfH + (gy - cy) * sc;
      ctx.moveTo(0, sy);
      ctx.lineTo(cssW, sy);
    }
    ctx.stroke();

    // 2. Coastal shallow-water halo & landmass drop shadow
    ctx.save();
    ctx.lineJoin = 'round';
    for (let i = 0; i < world.prefectures.length; i++) {
      const p = world.prefectures[i];
      if (!isBoundsVisible(p.bounds, visMinX, visMaxX, visMinY, visMaxY)) continue;
      traceWorldPoly(ctx, p.organicPoly, cx, cy, sc, halfW, halfH);
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.22)';
      ctx.lineWidth = Math.min(22, 10 + camera.zoom * 1.1);
      ctx.stroke();
    }
    ctx.restore();

    const hatchPat = ensureHatchPattern(ctx);
    const selId = UI.uiState.mapSelectedRegionId;
    const hovId = camera.hoveredId;

    // 3. Draw Level 0 (National Prefectures) OR Level 1 (All Municipalities across ALL Prefectures)
    const natCtx = scCtx.byScale.national;
    const prefCtx = scCtx.byScale.prefecture;
    const muniCtx = scCtx.byScale.municipality;

    if (lod === 'national') {
      // Draw Prefectures with full choropleth
      for (let i = 0; i < world.prefectures.length; i++) {
        const p = world.prefectures[i];
        if (!isBoundsVisible(p.bounds, visMinX, visMaxX, visMinY, visMaxY)) continue;
        const zs = (natCtx.spatial && natCtx.spatial.zones && natCtx.spatial.zones[p.id]) || { coveragePct: 70, isUncovered: false, hasActiveEvent: false };
        const normVal = ((natCtx.metricByZone[p.id] || 0) - natCtx.minMetric) / natCtx.metricSpan;
        const fill = getChoroplethColor(scCtx.layerMode, normVal, zs.coveragePct, p.isHq, zs.hasActiveEvent, false);

        traceWorldPoly(ctx, p.organicPoly, cx, cy, sc, halfW, halfH);
        ctx.fillStyle = fill;
        ctx.fill();

        if (zs.isUncovered && hatchPat && (scCtx.layerMode === 'coverage' || scCtx.layerMode === 'deficit' || scCtx.layerMode === 'demand')) {
          ctx.fillStyle = hatchPat;
          ctx.fill();
        }

        const isSel = selId === p.id;
        const isHov = hovId === p.id;
        ctx.lineJoin = 'round';
        ctx.strokeStyle = isSel ? '#facc15' : isHov ? '#ffffff' : p.isPlayerPrefecture ? '#38bdf8' : 'rgba(15, 23, 42, 0.55)';
        ctx.lineWidth = isSel ? 3.2 : isHov ? 2.4 : p.isPlayerPrefecture ? 2.6 : 1.3;
        ctx.stroke();
      }

      // Trunk roads at national LOD
      if (world.natRoads && Array.isArray(world.natRoads.primary)) {
        ctx.save();
        ctx.lineCap = 'round';
        world.natRoads.primary.forEach((r) => {
          const [x1, y1] = worldToScreen(r.x1, r.y1, world);
          const [qx, qy] = worldToScreen(r.qx, r.qy, world);
          const [x2, y2] = worldToScreen(r.x2, r.y2, world);
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.quadraticCurveTo(qx, qy, x2, y2);
          ctx.strokeStyle = 'rgba(255,255,255,0.5)';
          ctx.lineWidth = 2.4;
          ctx.stroke();
          ctx.setLineDash([5, 4]);
          ctx.strokeStyle = 'rgba(180,83,9,0.58)';
          ctx.lineWidth = 1.2;
          ctx.stroke();
          ctx.setLineDash([]);
        });
        ctx.restore();
      }

      // Labels & pins for prefectures
      for (let i = 0; i < world.prefectures.length; i++) {
        const p = world.prefectures[i];
        if (!isBoundsVisible(p.bounds, visMinX, visMaxX, visMinY, visMaxY)) continue;
        const [sx, sy] = worldToScreen(p.worldCx, p.worldCy, world);
        const zs = (natCtx.spatial && natCtx.spatial.zones && natCtx.spatial.zones[p.id]) || { coveragePct: 70, hasActiveEvent: false };
        const zOff = natCtx.officesByZone[p.id] || [];
        const effCnt = zOff.filter((o) => o.isEffective).length;
        const emptyCnt = zOff.filter((o) => !o.isEffective).length;
        const planCnt = (natCtx.plannedByZone[p.id] || []).length;

        drawZonePin(ctx, sx, sy, {
          isHq: p.isHq,
          effOfficeCount: effCnt,
          emptyOfficeCount: emptyCnt,
          planCnt,
          hasActiveEvent: zs.hasActiveEvent,
          compact: false
        });

        const zd = natCtx.demands[p.id] || { totalDemand: 0, domains: {} };
        const demVal = scCtx.domainFilter === 'all' ? zd.totalDemand : (zd.domains && zd.domains[scCtx.domainFilter]) || 0;
        const subText =
          scCtx.layerMode === 'population'
            ? formatPopulationShort(p.population)
            : scCtx.layerMode === 'coverage' || scCtx.layerMode === 'deficit'
            ? `${zs.coveragePct}%`
            : `${Math.round(demVal)}`;

        const title = p.isPlayerPrefecture ? `★${p.name}` : p.name;
        ctx.save();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = `${p.isPlayerPrefecture ? '800' : '700'} 11.5px "Segoe UI", "Yu Gothic UI", sans-serif`;
        ctx.lineWidth = 3.2;
        ctx.strokeStyle = 'rgba(15, 23, 42, 0.82)';
        ctx.strokeText(title, sx, sy + 1);
        ctx.fillStyle = p.isPlayerPrefecture ? '#fef08a' : '#ffffff';
        ctx.fillText(title, sx, sy + 1);

        ctx.font = '700 9.5px "Segoe UI", "Yu Gothic UI", sans-serif';
        ctx.lineWidth = 2.6;
        ctx.strokeText(subText, sx, sy + 14);
        ctx.fillStyle = '#e2e8f0';
        ctx.fillText(subText, sx, sy + 14);
        ctx.restore();
      }
    } else {
      // LOD = 'prefecture' or 'municipality': render ALL ~120-160 municipalities across ALL visible prefectures!
      for (let i = 0; i < world.municipalities.length; i++) {
        const m = world.municipalities[i];
        if (!isBoundsVisible(m.bounds, visMinX, visMaxX, visMinY, visMaxY)) continue;

        let fill;
        let showHatch = false;
        if (m.isPlayerPref) {
          const zs = (prefCtx.spatial && prefCtx.spatial.zones && prefCtx.spatial.zones[m.id]) || { coveragePct: 70, isUncovered: false, hasActiveEvent: false };
          const normVal = ((prefCtx.metricByZone[m.id] || 0) - prefCtx.minMetric) / prefCtx.metricSpan;
          // At municipality LOD, lightly mute sibling municipalities inside player prefecture so districts pop
          const dimSibling = lod === 'municipality' && !m.isPlayerMunicipality;
          fill = getChoroplethColor(scCtx.layerMode, normVal, zs.coveragePct, m.isHq, zs.hasActiveEvent, dimSibling);
          showHatch = !dimSibling && zs.isUncovered && (scCtx.layerMode === 'coverage' || scCtx.layerMode === 'deficit' || scCtx.layerMode === 'demand');
        } else {
          // Foreign municipality: tasteful muted cartographic choropleth by population so player can visually compare density across prefectures!
          const normForeign = ((m.population || 0) - scCtx.minAllMuniPop) / scCtx.spanAllMuniPop;
          fill = getChoroplethColor(scCtx.layerMode, normForeign, 70, false, false, true);
        }

        traceWorldPoly(ctx, m.organicPoly, cx, cy, sc, halfW, halfH);
        ctx.fillStyle = fill;
        ctx.fill();
        if (showHatch && hatchPat) {
          ctx.fillStyle = hatchPat;
          ctx.fill();
        }

        const isSel = selId === m.id;
        const isHov = hovId === m.id;
        ctx.lineJoin = 'round';
        ctx.strokeStyle = isSel
          ? '#facc15'
          : isHov
          ? '#ffffff'
          : m.isPlayerMunicipality
          ? '#38bdf8'
          : m.isPlayerPref
          ? 'rgba(255, 255, 255, 0.88)'
          : 'rgba(15, 23, 42, 0.32)';
        ctx.lineWidth = isSel ? 3.0 : isHov ? 2.2 : m.isPlayerMunicipality ? 2.4 : m.isPlayerPref ? 1.4 : 0.9;
        ctx.stroke();
      }

      // Draw Level 2 Districts strictly inside Player Municipality when zoomed in (lod === 'municipality')
      if (lod === 'municipality' && world.districts && world.districts.length > 0) {
        for (let i = 0; i < world.districts.length; i++) {
          const d = world.districts[i];
          if (!isBoundsVisible(d.bounds, visMinX, visMaxX, visMinY, visMaxY)) continue;
          const zs = (muniCtx.spatial && muniCtx.spatial.zones && muniCtx.spatial.zones[d.id]) || { coveragePct: 70, isUncovered: false, hasActiveEvent: false };
          const normVal = ((muniCtx.metricByZone[d.id] || 0) - muniCtx.minMetric) / muniCtx.metricSpan;
          const fill = getChoroplethColor(scCtx.layerMode, normVal, zs.coveragePct, d.isHq, zs.hasActiveEvent, false);

          traceWorldPoly(ctx, d.organicPoly, cx, cy, sc, halfW, halfH);
          ctx.fillStyle = fill;
          ctx.fill();
          if (zs.isUncovered && hatchPat && (scCtx.layerMode === 'coverage' || scCtx.layerMode === 'deficit' || scCtx.layerMode === 'demand')) {
            ctx.fillStyle = hatchPat;
            ctx.fill();
          }

          const isSel = selId === d.id;
          const isHov = hovId === d.id;
          ctx.lineJoin = 'round';
          ctx.strokeStyle = isSel ? '#facc15' : isHov ? '#ffffff' : 'rgba(255, 255, 255, 0.92)';
          ctx.lineWidth = isSel ? 3.0 : isHov ? 2.2 : 1.4;
          ctx.stroke();
        }
      }

      // Bold outer prefecture boundaries so prefecture groupings remain crystal clear at municipal/district LOD
      for (let i = 0; i < world.prefectures.length; i++) {
        const p = world.prefectures[i];
        if (!isBoundsVisible(p.bounds, visMinX, visMaxX, visMinY, visMaxY)) continue;
        traceWorldPoly(ctx, p.organicPoly, cx, cy, sc, halfW, halfH);
        ctx.lineJoin = 'round';
        ctx.strokeStyle = p.isPlayerPrefecture ? '#0ea5e9' : 'rgba(15, 23, 42, 0.72)';
        ctx.lineWidth = p.isPlayerPrefecture ? 3.2 : 2.1;
        ctx.stroke();
      }

      // Player prefecture internal roads
      if (world.prefRoads && world.prefRoads.length > 0 && lod === 'prefecture') {
        ctx.save();
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
        ctx.lineWidth = 1.4;
        world.prefRoads.forEach((r) => {
          const [x1, y1] = worldToScreen(r.x1, r.y1, world);
          const [x2, y2] = worldToScreen(r.x2, r.y2, world);
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.stroke();
        });
        ctx.restore();
      }

      // Labels & pins for visible municipalities
      for (let i = 0; i < world.municipalities.length; i++) {
        const m = world.municipalities[i];
        if (!isBoundsVisible(m.bounds, visMinX, visMaxX, visMinY, visMaxY)) continue;
        // Hide player municipality label at district LOD (district labels occupy it!)
        if (lod === 'municipality' && m.isPlayerMunicipality) continue;

        const pixW = (m.bounds.maxX - m.bounds.minX) * sc;
        const pixH = (m.bounds.maxY - m.bounds.minY) * sc;
        if (pixW < 34 || pixH < 20) continue;

        const [sx, sy] = worldToScreen(m.worldCx, m.worldCy, world);
        if (m.isPlayerPref) {
          const zs = (prefCtx.spatial && prefCtx.spatial.zones && prefCtx.spatial.zones[m.id]) || { coveragePct: 70, hasActiveEvent: false };
          const zOff = prefCtx.officesByZone[m.id] || [];
          const effCnt = zOff.filter((o) => o.isEffective).length;
          const emptyCnt = zOff.filter((o) => !o.isEffective).length;
          const planCnt = (prefCtx.plannedByZone[m.id] || []).length;
          if (lod === 'prefecture') {
            drawZonePin(ctx, sx, sy, {
              isHq: m.isHq,
              effOfficeCount: effCnt,
              emptyOfficeCount: emptyCnt,
              planCnt,
              hasActiveEvent: zs.hasActiveEvent,
              compact: pixW < 70
            });
          }
          const zd = prefCtx.demands[m.id] || { totalDemand: 0, domains: {} };
          const demVal = scCtx.domainFilter === 'all' ? zd.totalDemand : (zd.domains && zd.domains[scCtx.domainFilter]) || 0;
          const subText =
            scCtx.layerMode === 'population'
              ? formatPopulationShort(m.population)
              : scCtx.layerMode === 'coverage' || scCtx.layerMode === 'deficit'
              ? `${zs.coveragePct}%`
              : `${Math.round(demVal)}`;
          const title = m.isPlayerMunicipality ? `★${m.name}` : m.name;

          ctx.save();
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.font = `${m.isPlayerMunicipality ? '800' : '700'} ${pixW > 95 ? 11.5 : 10}px "Segoe UI", "Yu Gothic UI", sans-serif`;
          ctx.lineWidth = 3;
          ctx.strokeStyle = 'rgba(15, 23, 42, 0.85)';
          ctx.strokeText(title, sx, sy + 1);
          ctx.fillStyle = m.isPlayerMunicipality ? '#fef08a' : '#ffffff';
          ctx.fillText(title, sx, sy + 1);
          if (pixH >= 36) {
            ctx.font = '700 9px "Segoe UI", sans-serif';
            ctx.lineWidth = 2.4;
            ctx.strokeText(subText, sx, sy + 13);
            ctx.fillStyle = '#e2e8f0';
            ctx.fillText(subText, sx, sy + 13);
          }
          ctx.restore();
        } else if (pixW >= 46) {
          // Foreign municipality label (clean, subtle, readable so player sees rival cities!)
          ctx.save();
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.font = `600 ${pixW > 95 ? 10.5 : 9}px "Segoe UI", "Yu Gothic UI", sans-serif`;
          ctx.lineWidth = 2.4;
          ctx.strokeStyle = 'rgba(15, 23, 42, 0.72)';
          ctx.strokeText(m.name, sx, sy);
          ctx.fillStyle = 'rgba(226, 232, 240, 0.92)';
          ctx.fillText(m.name, sx, sy);
          if (pixH >= 40) {
            ctx.font = '600 8.5px "Segoe UI", sans-serif';
            ctx.strokeText(formatPopulationShort(m.population), sx, sy + 11.5);
            ctx.fillStyle = 'rgba(148, 163, 184, 0.95)';
            ctx.fillText(formatPopulationShort(m.population), sx, sy + 11.5);
          }
          ctx.restore();
        }
      }

      // Labels & pins for Player Municipality Districts at LOD === 'municipality'
      if (lod === 'municipality' && world.districts && world.districts.length > 0) {
        for (let i = 0; i < world.districts.length; i++) {
          const d = world.districts[i];
          if (!isBoundsVisible(d.bounds, visMinX, visMaxX, visMinY, visMaxY)) continue;
          const [sx, sy] = worldToScreen(d.worldCx, d.worldCy, world);
          const zs = (muniCtx.spatial && muniCtx.spatial.zones && muniCtx.spatial.zones[d.id]) || { coveragePct: 70, hasActiveEvent: false };
          const zOff = muniCtx.officesByZone[d.id] || [];
          const effCnt = zOff.filter((o) => o.isEffective).length;
          const emptyCnt = zOff.filter((o) => !o.isEffective).length;
          const planCnt = (muniCtx.plannedByZone[d.id] || []).length;

          drawZonePin(ctx, sx, sy, {
            isHq: d.isHq,
            effOfficeCount: effCnt,
            emptyOfficeCount: emptyCnt,
            planCnt,
            hasActiveEvent: zs.hasActiveEvent,
            compact: false
          });

          const zd = muniCtx.demands[d.id] || { totalDemand: 0, domains: {} };
          const demVal = scCtx.domainFilter === 'all' ? zd.totalDemand : (zd.domains && zd.domains[scCtx.domainFilter]) || 0;
          const subText =
            scCtx.layerMode === 'population'
              ? formatPopulationShort(d.population)
              : scCtx.layerMode === 'coverage' || scCtx.layerMode === 'deficit'
              ? `${zs.coveragePct}%`
              : `${Math.round(demVal)}`;

          ctx.save();
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.font = '800 11.5px "Segoe UI", "Yu Gothic UI", sans-serif';
          ctx.lineWidth = 3.2;
          ctx.strokeStyle = 'rgba(15, 23, 42, 0.88)';
          ctx.strokeText(d.name, sx, sy + 1);
          ctx.fillStyle = d.isHq ? '#fef08a' : '#ffffff';
          ctx.fillText(d.name, sx, sy + 1);
          ctx.font = '700 9.5px "Segoe UI", sans-serif';
          ctx.lineWidth = 2.6;
          ctx.strokeText(subText, sx, sy + 14);
          ctx.fillStyle = '#e2e8f0';
          ctx.fillText(subText, sx, sy + 14);
          ctx.restore();
        }
      }
    }

    ctx.restore();

    // Update live zoom/LOD HUD pill text without rebuilding DOM
    const lodEl = typeof document !== 'undefined' && document.getElementById('map-lod-badge');
    if (lodEl) lodEl.textContent = `LOD: ${LOD_LABELS[lod] || lod} (${camera.zoom.toFixed(1)}x)`;
    const zoomEl = typeof document !== 'undefined' && document.getElementById('map-zoom-pct-label');
    if (zoomEl) zoomEl.textContent = `${Math.round(camera.zoom * 100)}%`;
  }

  function scheduleRender() {
    _needsRedraw = true;
    if (typeof requestAnimationFrame !== 'function') {
      if (_appRef) drawCanvasFrame(_appRef);
      return;
    }
    if (_rafId !== null) return;
    _rafId = requestAnimationFrame(stepAnimationFrame);
  }

  function stepAnimationFrame(ts) {
    _rafId = null;
    let animating = false;
    if (camera.anim) {
      const elapsed = Math.max(0, ts - camera.anim.startTime);
      const t = clamp(elapsed / camera.anim.duration, 0, 1);
      const ease = 1 - Math.pow(1 - t, 3);
      camera.cx = camera.anim.startCx + (camera.anim.endCx - camera.anim.startCx) * ease;
      camera.cy = camera.anim.startCy + (camera.anim.endCy - camera.anim.startCy) * ease;
      camera.zoom = camera.anim.startZoom + (camera.anim.endZoom - camera.anim.startZoom) * ease;
      _needsRedraw = true;
      if (t < 1) {
        animating = true;
      } else {
        camera.anim = null;
        if (_appRef) updateOverlayPanels(_appRef, false);
      }
    }
    if (_needsRedraw && _appRef) {
      _needsRedraw = false;
      drawCanvasFrame(_appRef);
    }
    if (animating) {
      _rafId = requestAnimationFrame(stepAnimationFrame);
    }
  }

  function flyTo(app, targetKey, specificId, instant) {
    if (!app || !app.state || !GovSim.GeoMap) return;
    _appRef = app;
    const world = GovSim.GeoMap.ensureSeamlessWorld(app.state);
    if (!world) return;
    const tgt = GovSim.GeoMap.getCameraTargetFor(world, targetKey, specificId);
    if (instant || typeof performance === 'undefined' || typeof requestAnimationFrame !== 'function') {
      camera.anim = null;
      camera.cx = tgt.cx;
      camera.cy = tgt.cy;
      camera.zoom = tgt.zoom;
      UI.uiState.mapZoom = tgt.zoom;
      UI.uiState.mapScale = GovSim.GeoMap.getSeamlessLodForZoom(tgt.zoom);
      scheduleRender();
      updateOverlayPanels(app, false);
      return;
    }
    camera.anim = {
      startCx: camera.cx,
      startCy: camera.cy,
      startZoom: camera.zoom,
      endCx: tgt.cx,
      endCy: tgt.cy,
      endZoom: tgt.zoom,
      startTime: performance.now(),
      duration: 420
    };
    scheduleRender();
  }

  function resolveSelectedItem(world, org, uiState) {
    const selId = uiState.mapSelectedRegionId;
    if (selId) {
      const hit = world.distById[selId] || world.muniById[selId] || world.prefById[selId];
      if (hit) return hit;
    }
    const orgScale = GovSim.GeoMap.getMapScaleForTier(org.tier);
    if (orgScale === 'municipality' && world.districts.length > 0) {
      return world.districts.find((d) => d.isHq) || world.districts[0];
    }
    if (orgScale === 'prefecture') {
      const list = world.munisByPrefId[world.playerPrefId] || [];
      return list.find((m) => m.isPlayerMunicipality) || list.find((m) => m.isHq) || list[0] || world.prefectures[0];
    }
    return world.prefById[world.playerPrefId] || world.prefectures[0];
  }

  function buildFloatingHudHtml(state, org, world, uiState) {
    const lod = GovSim.GeoMap.getSeamlessLodForZoom(camera.zoom);
    const layerMode = uiState.mapLayer || 'demand';
    const domainFilter = uiState.mapDomainFilter || 'all';
    const orgScale = GovSim.GeoMap.getMapScaleForTier(org.tier);

    const scaleBtns = SCALE_TABS.map(
      (s) => `
        <button type="button" class="btn btn-sm map-hud-btn ${lod === s.id ? 'active' : ''}" data-action="map-set-scale" data-scale="${s.id}" title="${esc(s.fullLabel)}へカメラ移動">
          ${s.label}${s.id === orgScale ? '★' : ''}
        </button>
      `
    ).join('');

    const layerBtns = LAYER_TABS.map(
      (l) => `
        <button type="button" class="btn btn-sm map-hud-btn ${layerMode === l.id ? 'active' : ''}" data-action="map-set-layer" data-layer="${l.id}">
          ${l.label}
        </button>
      `
    ).join('');

    const domainOptions = [
      `<option value="all" ${domainFilter === 'all' ? 'selected' : ''}>全17分野</option>`
    ]
      .concat(
        Data.DOMAINS.map((d) => {
          const sens = GovSim.GeoMap.FIELD_SENSITIVITY && GovSim.GeoMap.FIELD_SENSITIVITY[d.id];
          const tag = sens && sens.category === 'field' ? '[現場]' : sens && sens.category === 'moderate' ? '[準]' : '[本]';
          return `<option value="${esc(d.id)}" ${domainFilter === d.id ? 'selected' : ''}>${esc(tag)}${esc(d.shortName)}</option>`;
        })
      )
      .join('');

    return `
      <div class="map-hud-group">${scaleBtns}</div>
      <span class="map-hud-pill" id="map-lod-badge" title="マウスホイールで全国→全市町村→管内地区へ自動シームレス切替">LOD: ${esc(LOD_LABELS[lod] || lod)} (${camera.zoom.toFixed(1)}x)</span>
      <div class="map-hud-group">${layerBtns}</div>
      <select class="form-select map-domain-select" data-map-domain-filter aria-label="分野フィルター">${domainOptions}</select>
      <div class="map-hud-group map-zoom-controls" title="マウスホイールでカーソル中心ズーム、ドラッグで移動">
        <button type="button" class="btn btn-sm map-hud-btn" data-action="map-zoom" data-dir="in" title="拡大">＋</button>
        <button type="button" class="btn btn-sm map-hud-btn" data-action="map-zoom" data-dir="out" title="縮小">－</button>
        <button type="button" class="btn btn-sm map-hud-btn" data-action="map-zoom" data-dir="reset" title="全国全体へリセット">全体</button>
      </div>
      <button type="button" class="btn btn-sm map-hud-btn danger" data-action="map-regenerate" title="新しいランダム国土・県域・市町村を再生成">🎲 地形再生成</button>
    `;
  }

  function buildBottomBarHtml(state, org, world, scCtx) {
    const activeSc = scCtx.byScale[scCtx.activeOrgScale] || scCtx.byScale.municipality;
    const spatial = activeSc && activeSc.spatial;
    const avgCov = spatial ? spatial.avgCoveragePct : 100;
    const uncovCnt = spatial ? spatial.uncoveredZoneCount : 0;
    const effOffCnt = spatial ? (spatial.offices || []).filter((o) => o.isEffective && !o.isHqOffice).length : 0;
    const neglectPct = spatial ? Math.round((spatial.regionalNeglectPenalty || 0) * 30 * 10) / 10 : 0;
    const layerMode = scCtx.layerMode;

    const legendHtml =
      layerMode === 'coverage'
        ? '<span class="map-legend-chip"><i style="background:#1d4ed8;"></i>本庁</span><span class="map-legend-chip"><i style="background:#059669;"></i>85%+</span><span class="map-legend-chip"><i style="background:#fbbf24;"></i>55-69%</span><span class="map-legend-chip"><i style="background:repeating-linear-gradient(45deg,#dc2626,#dc2626 3px,#fca5a5 3px,#fca5a5 6px);"></i>未カバー</span>'
        : layerMode === 'deficit'
        ? '<span class="map-legend-chip"><i style="background:#bbf7d0;"></i>充足</span><span class="map-legend-chip"><i style="background:#fde047;"></i>注意</span><span class="map-legend-chip"><i style="background:repeating-linear-gradient(45deg,#dc2626,#dc2626 3px,#fca5a5 3px,#fca5a5 6px);"></i>深刻不足</span>'
        : layerMode === 'population'
        ? '<span class="map-legend-chip"><i style="background:#e0f2fe;"></i>少</span><span class="map-legend-chip"><i style="background:#38bdf8;"></i>中</span><span class="map-legend-chip"><i style="background:#1e40af;"></i>大都市</span>'
        : '<span class="map-legend-chip"><i style="background:#fef9c3;"></i>低需要</span><span class="map-legend-chip"><i style="background:#fb923c;"></i>中需要</span><span class="map-legend-chip"><i style="background:#b91c1c;"></i>高需要</span>';

    return `
      <div class="map-bottom-kpis">
        <span class="map-bottom-chip">🗺️ <strong>${esc(org.name)}</strong>（Seed:${esc(world.seed)}）</span>
        <span class="map-bottom-chip ${avgCov >= 80 ? 'good' : avgCov >= 65 ? 'warn' : 'danger'}">🏢 カバー <strong>${avgCov}%</strong></span>
        <span class="map-bottom-chip ${uncovCnt > 0 ? 'danger' : 'good'}">⚠️ 未カバー <strong>${uncovCnt}</strong></span>
        <span class="map-bottom-chip">📍 地方拠点 <strong>${effOffCnt}</strong></span>
        ${neglectPct > 0 ? `<span class="map-bottom-chip warn">😠 地域放置 +${neglectPct}%/月</span>` : ''}
      </div>
      <div class="map-bottom-legend">
        ${legendHtml}
        <span class="map-bottom-hint">倍率 <strong id="map-zoom-pct-label">${Math.round(camera.zoom * 100)}%</strong> ｜ ホイール拡大縮小・ドラッグ移動・クリックで詳細/他自治体比較</span>
      </div>
    `;
  }

  function buildDossierHtml(state, org, world, scCtx, uiState) {
    const GeoMap = GovSim.GeoMap;
    const item = resolveSelectedItem(world, org, uiState);
    if (!item) return '<div style="padding:14px; color:#94a3b8;">地図上の地域をクリックしてください。</div>';
    uiState.mapSelectedRegionId = item.id;

    const collapsed = Boolean(uiState.mapDossierCollapsed);
    const toggleBtn = `<button type="button" class="btn btn-sm map-dossier-toggle" data-action="map-toggle-dossier" title="${collapsed ? '地域ドシエを開く' : '地域ドシエを折りたたむ'}">${collapsed ? '◀ 地域詳細' : '▶'}</button>`;
    if (collapsed) {
      return `<div class="map-dossier-collapsed-bar">${toggleBtn}</div>`;
    }

    const kindLabel = KIND_LABELS[item.kind] || item.kind || '一般地域';
    const terrainLabel = TERRAIN_LABELS[item.terrain] || item.terrain || '平地';
    const isOwnZone = Boolean(item.zoneRef);
    const cmp = GeoMap.buildComparisonMetrics(state, org, world, item);

    // Foreign Prefecture OR Foreign Municipality Comparison Dossier!
    if (!isOwnZone || (cmp && item.level !== scCtx.activeOrgScale && !item.isPlayerPrefecture && !item.isPlayerMunicipality)) {
      const levelBadge = item.level === 'national' ? '🌐 他県（比較対象）' : '🌐 他市町村（比較対象）';
      const parentLine = item.parentPrefName ? `${item.parentPrefName} ／ ` : '';
      const childMunis = item.level === 'national' ? (world.munisByPrefId[item.id] || []) : [];

      const cmpCardHtml = cmp
        ? `
          <div class="map-compare-card">
            <div class="map-compare-title">📊 ${esc(cmp.refLevel)}「${esc(cmp.refName)}」との比較</div>
            <div class="map-compare-row">
              <span>人口規模比</span>
              <strong>${cmp.popRatioPct}% <small>(自:${formatPopulationShort(cmp.refPop)})</small></strong>
            </div>
            <div class="map-compare-bar-track">
              <div class="map-compare-bar-fill" style="width:${clamp(Math.round(cmp.popRatioPct / 2), 6, 100)}%;"></div>
            </div>
            <div class="map-compare-row">
              <span>高齢化率の差</span>
              <strong style="color:${cmp.agingDiff > 0 ? '#f59e0b' : '#34d399'};">${cmp.agingDiff >= 0 ? '+' : ''}${cmp.agingDiff.toFixed(1)}pt</strong>
            </div>
            <div class="map-compare-row">
              <span>災害リスクの差</span>
              <strong style="color:${cmp.riskDiffPct > 0 ? '#f87171' : '#34d399'};">${cmp.riskDiffPct >= 0 ? '+' : ''}${cmp.riskDiffPct}pt</strong>
            </div>
            <div class="map-compare-row">
              <span>推定年間歳出規模</span>
              <strong>約${formatBudgetOku(cmp.estAnnualBudget)}</strong>
            </div>
          </div>
        `
        : '';

      const childListHtml =
        childMunis.length > 0
          ? `
            <div class="map-section-title">🏘️ ${esc(item.name)}の管内市町村（${childMunis.length}自治体）</div>
            <div class="map-zone-list">
              ${childMunis
                .map(
                  (cm) => `
                  <div class="map-zone-row" data-action="map-select-region" data-region-id="${esc(cm.id)}" data-fly="1">
                    <span class="map-zone-row-name">${cm.isHq ? '★' : '📍'} ${esc(cm.name)}</span>
                    <span class="map-zone-row-meta">${formatPopulationShort(cm.population)}</span>
                    <span class="map-zone-row-meta">高齢${cm.agingPct}%</span>
                  </div>
                `
                )
                .join('')}
            </div>
          `
          : '';

      return `
        <div class="map-dossier-head">
          <div style="min-width:0;">
            <div class="map-dossier-kicker">${levelBadge}</div>
            <div class="map-dossier-name">${item.isHq ? '★ ' : '📍 '}${esc(item.name)}</div>
            <div class="map-dossier-sub">${esc(parentLine)}${esc(kindLabel)} ／ ${esc(terrainLabel)}</div>
          </div>
          ${toggleBtn}
        </div>

        <div class="map-stat-grid">
          <div class="map-stat-box"><span>人口</span><strong>${formatPopulation(item.population)}</strong></div>
          <div class="map-stat-box"><span>高齢化率</span><strong>${item.agingPct}%</strong></div>
          <div class="map-stat-box"><span>災害リスク</span><strong>${Math.round((item.disasterRisk || 0) * 100)}%</strong></div>
          <div class="map-stat-box"><span>区分</span><strong>${item.isHq ? '県庁所在' : item.level === 'national' ? '他都道府県' : '他市町村'}</strong></div>
        </div>

        ${cmpCardHtml}

        <div style="display:flex; gap:6px; margin-bottom:8px;">
          <button type="button" class="btn btn-sm btn-primary" data-action="map-fly-region" data-region-id="${esc(item.id)}" style="flex:1; justify-content:center;">🔍 この地域へ拡大</button>
          <button type="button" class="btn btn-sm" data-action="map-set-scale" data-scale="${esc(scCtx.activeOrgScale)}" style="flex:1; justify-content:center;">🏠 自管轄へ戻る</button>
        </div>

        ${childListHtml}
      `;
    }

    // Own-jurisdiction or tracked layer zone (with full spatial coverage, demands, offices & placement CTA)
    const itemScale = item.level;
    const scData = scCtx.byScale[itemScale] || scCtx.byScale[scCtx.activeOrgScale];
    const spatial = scData && scData.spatial;
    const zoneDemands = (scData && scData.demands) || {};
    const selZ = item.zoneRef || item;
    const selStats = (spatial && spatial.zones && spatial.zones[selZ.id]) || {
      coveragePct: selZ.isHq ? 100 : 60,
      status: selZ.isHq ? 'hq' : 'partial',
      isUncovered: false,
      coveringOfficeIds: [],
      hasActiveEvent: false,
      activeEventTitles: []
    };
    const selDemand = zoneDemands[selZ.id] || { totalDemand: 0, domains: {}, topDomains: [] };
    const isSameScaleAsActiveOrg = itemScale === scCtx.activeOrgScale;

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
            ? '<span class="mini-pill warn">現場</span>'
            : sens && sens.category === 'moderate'
            ? '<span class="mini-pill">準現場</span>'
            : '<span class="mini-pill">本庁系</span>';
        const acc = selStats.domainAccess && typeof selStats.domainAccess[dId] === 'number'
          ? Math.round(selStats.domainAccess[dId] * 100)
          : null;
        return `
          <div class="map-demand-row">
            <span>${esc(dDef.shortName)} ${sensBadge}</span>
            <span><strong>${val.toLocaleString()}</strong>${acc !== null ? ` <small style="color:${acc < 92 ? '#f59e0b' : '#34d399'};">(${acc}%)</small>` : ''}</span>
          </div>
        `;
      })
      .join('');

    const coveringIds = selStats.coveringOfficeIds || [];
    const coveringOffices = ((spatial && spatial.offices) || []).filter(
      (o) => coveringIds.indexOf(o.unitId) !== -1 || o.regionId === selZ.id
    );
    const hqSupOptions = org.units.filter(
      (u) => u.parentId !== null && !u.isRegionalOffice && !u.regionId && (!u.domains || u.domains.length === 0)
    );
    const coveringHtml =
      coveringOffices.length === 0
        ? '<div style="font-size:0.78rem; color:#94a3b8;">直接カバーする地方機関がありません（本庁から遠隔対応中）。</div>'
        : coveringOffices
            .map((off) => {
              const uObj = Models.getUnitById(org, off.unitId);
              const uAgg = uObj ? Models.getUnitAggregate(org, uObj.id) : null;
              const uDirectQuota = uObj ? uObj.quota || 0 : 0;
              const uTotalQuota = uAgg ? uAgg.quota : uDirectQuota;
              const uVacancy = uObj && uAgg ? Math.max(0, uDirectQuota - uAgg.directHeadcount) : 0;
              const supObj = uObj && uObj.supervisorUnitId ? Models.getUnitById(org, uObj.supervisorUnitId) : null;
              const prio = (uObj && uObj.staffPriority) || 'normal';
              const prioLabel = prio === 'high' ? '🔴最優先' : prio === 'low' ? '🔵抑制' : '⚪標準';
              const effBadge = off.isEffective
                ? `<span class="mini-pill good">稼働 ${off.effectiveStaffCount}${uTotalQuota > 0 ? '/' + uTotalQuota : ''}名</span>`
                : '<span class="mini-pill danger">⚠職員0名</span>';
              const isDirect = off.regionId === selZ.id;
              const canOperate = isSameScaleAsActiveOrg && !org.aiControlled && Boolean(uObj);
              return `
                <div class="map-office-row stacked">
                  <div class="map-office-head">
                    <div style="min-width:0;">
                      <button type="button" class="link-btn" data-action="focus-unit-in-org" data-unit-id="${esc(off.unitId)}">🏢 ${esc(off.name)}</button>
                      <div style="font-size:0.72rem; color:#94a3b8;">
                        ${isDirect ? '域内設置' : `隣接(${esc(off.zoneName)})`}・処理力${Math.round(off.output || 0)}${
                          supObj ? `・<button type="button" class="link-btn" style="font-size:0.72rem;" data-action="focus-unit-in-org" data-unit-id="${esc(supObj.id)}">🔗${esc(supObj.name)}</button>` : ''
                        }
                      </div>
                    </div>
                    ${effBadge}
                  </div>
                  ${
                    canOperate
                      ? `
                        <div class="map-office-actions">
                          <button type="button" class="btn btn-sm" data-action="quick-reinforce-unit" data-unit-id="${esc(off.unitId)}" ${uVacancy <= 0 ? 'disabled' : ''} title="待機・余剰部署から適正職員を1クリック補充">⚡補充${uVacancy > 0 ? `(${uVacancy})` : ''}</button>
                          <button type="button" class="btn btn-sm" data-action="cycle-unit-priority" data-unit-id="${esc(off.unitId)}" title="クリックで配属優先度を切替（最優先→標準→抑制）">${prioLabel}</button>
                          <button type="button" class="btn btn-sm" data-action="open-reorg-for-unit" data-unit-id="${esc(off.unitId)}" data-reorg-tab="edit" title="この地方機関の名称・所掌・定員を改編">🛠️改編</button>
                          <select class="map-sup-select" data-action-change="set-unit-supervisor" data-unit-id="${esc(off.unitId)}" title="主務課・主管課を変更">
                            <option value="">主管:直轄</option>
                            ${hqSupOptions
                              .map((su) => `<option value="${esc(su.id)}" ${uObj.supervisorUnitId === su.id ? 'selected' : ''}>主管:${esc(su.name)}</option>`)
                              .join('')}
                          </select>
                        </div>
                      `
                      : ''
                  }
                </div>
              `;
            })
            .join('');

    const preset = isSameScaleAsActiveOrg ? GeoMap.suggestRegionalOfficePreset(org, selZ) : null;
    const presetDomainLabels = preset
      ? (preset.domains || []).map((dId) => (Data.DOMAIN_MAP[dId] ? Data.DOMAIN_MAP[dId].shortName : dId)).join('・')
      : '';
    const canPlaceHere = isSameScaleAsActiveOrg && !org.aiControlled;

    const ctaHtml = isSameScaleAsActiveOrg
      ? `
        <div class="map-cta-box">
          <div style="font-size:0.8rem; font-weight:700; color:#93c5fd; margin-bottom:3px;">🏢 地方機関（出先機関）の設置</div>
          <div style="font-size:0.74rem; color:#cbd5e1; margin-bottom:6px; line-height:1.45;">
            推奨：<strong>${esc(preset.name)}</strong>（定員${preset.quota}名／${esc(presetDomainLabels)}）
          </div>
          <button type="button" class="btn btn-primary btn-sm" data-action="map-create-regional-office" data-region-id="${esc(selZ.id)}" ${!canPlaceHere ? 'disabled' : ''} style="width:100%; justify-content:center;">
            🏢 この地域に地方機関を設置予約（定例 7Pt）
          </button>
        </div>
      `
      : `
        <div class="map-cta-box muted">
          <div style="font-size:0.75rem; color:#cbd5e1;">
            操作中の「${esc(org.name)}」に地方機関を設置するには
            <button type="button" class="link-btn" data-action="map-set-scale" data-scale="${esc(scCtx.activeOrgScale)}">自管轄へズーム</button>
            してください。
          </div>
        </div>
      `;

    const drillBtnHtml =
      item.isPlayerPrefecture
        ? `<button type="button" class="btn btn-sm btn-primary" data-action="map-set-scale" data-scale="prefecture" style="width:100%; justify-content:center; margin-bottom:6px;">🔍 ${esc(item.name)}の市町村へシームレス拡大</button>`
        : item.isPlayerMunicipality
        ? `<button type="button" class="btn btn-sm btn-primary" data-action="map-set-scale" data-scale="municipality" style="width:100%; justify-content:center; margin-bottom:6px;">🔍 ${esc(item.name)}の管内地区へシームレス拡大</button>`
        : '';

    const activeZones = (scData && scData.layer && scData.layer.zones) || [];
    const sortedZones = activeZones.slice().sort((a, b) => {
      const sa = (spatial && spatial.zones && spatial.zones[a.id]) || { coveragePct: 100 };
      const sb = (spatial && spatial.zones && spatial.zones[b.id]) || { coveragePct: 100 };
      if (scCtx.layerMode === 'coverage' || scCtx.layerMode === 'deficit') {
        return sa.coveragePct - sb.coveragePct || (b.population || 0) - (a.population || 0);
      }
      if (scCtx.layerMode === 'population') return (b.population || 0) - (a.population || 0);
      return ((scData.metricByZone && scData.metricByZone[b.id]) || 0) - ((scData.metricByZone && scData.metricByZone[a.id]) || 0);
    });

    const zoneListHtml = sortedZones
      .map((z) => {
        const zs = (spatial && spatial.zones && spatial.zones[z.id]) || { coveragePct: 100, isUncovered: false, hasActiveEvent: false };
        const isSel = selZ.id === z.id;
        return `
          <div class="map-zone-row ${isSel ? 'selected' : ''} ${zs.isUncovered ? 'uncovered' : ''}" data-action="map-select-region" data-region-id="${esc(z.id)}" data-fly="1">
            <span class="map-zone-row-name">${z.isHq ? '★' : zs.hasActiveEvent ? '🚨' : '📍'} ${esc(z.name)}</span>
            <span class="map-zone-row-meta">${formatPopulationShort(z.population)}</span>
            <span class="map-zone-row-cov ${zs.isUncovered ? 'bad' : zs.coveragePct >= 80 ? 'good' : 'warn'}">${zs.coveragePct}%</span>
          </div>
        `;
      })
      .join('');

    return `
      <div class="map-dossier-head">
        <div style="min-width:0;">
          <div class="map-dossier-name">${selZ.isHq ? '★ ' : '📍 '}${esc(selZ.name)}</div>
          <div class="map-dossier-sub">${esc(kindLabel)} ／ ${esc(terrainLabel)}</div>
        </div>
        <div style="display:flex; align-items:center; gap:5px;">
          ${getCoverageBadgeHtml(selStats.status, selStats.coveragePct)}
          ${toggleBtn}
        </div>
      </div>

      ${
        selStats.hasActiveEvent
          ? `<div class="map-event-alert">🚨 <strong>時事震源：</strong>${esc((selStats.activeEventTitles || []).join('・'))}</div>`
          : ''
      }

      <div class="map-stat-grid">
        <div class="map-stat-box"><span>人口</span><strong>${formatPopulation(selZ.population)}</strong></div>
        <div class="map-stat-box"><span>高齢化率</span><strong>${selZ.agingPct}%</strong></div>
        <div class="map-stat-box"><span>災害リスク</span><strong>${Math.round((selZ.disasterRisk || 0) * 100)}%</strong></div>
        <div class="map-stat-box"><span>本庁距離</span><strong>${selZ.isHq ? '本庁所在' : `${selZ.distanceFromHq}区分`}</strong></div>
      </div>

      ${drillBtnHtml}
      ${cmp ? `<div class="map-compare-mini">📊 ${esc(cmp.refLevel)}「${esc(cmp.refName)}」比：人口 <strong>${cmp.popRatioPct}%</strong> ／ 高齢化 <strong>${cmp.agingDiff >= 0 ? '+' : ''}${cmp.agingDiff.toFixed(1)}pt</strong></div>` : ''}

      <div class="map-section-title">📊 主な行政需要（合計 ${Math.round(selDemand.totalDemand || 0).toLocaleString()}）</div>
      <div class="map-demand-list">${topDemandRows || '<div style="font-size:0.78rem; color:#94a3b8;">需要データなし</div>'}</div>

      <div class="map-section-title">🏢 カバーする地方機関</div>
      <div class="map-office-list">${coveringHtml}</div>

      ${ctaHtml}

      <details class="map-zone-details" ${!uiState.mapZoneListClosed ? 'open' : ''}>
        <summary class="map-section-title" style="cursor:pointer;">📋 管内地域一覧（${activeZones.length}地域）</summary>
        <div class="map-zone-list">${zoneListHtml}</div>
      </details>
    `;
  }

  function updateOverlayPanels(app, isBackgroundTick) {
    if (!app || !app.state || typeof document === 'undefined' || !GovSim.GeoMap) return;
    const state = app.state;
    const org = UI.getActiveOrg(state);
    const world = GovSim.GeoMap.ensureSeamlessWorld(state);
    if (!world) return;
    const scCtx = computeScaleContext(state, org, world, UI.uiState);

    const hudEl = document.getElementById('map-floating-hud');
    if (hudEl) {
      const lod = GovSim.GeoMap.getSeamlessLodForZoom(camera.zoom);
      const hudSig = `${lod}|${UI.uiState.mapLayer}|${UI.uiState.mapDomainFilter}|${org.id}`;
      if (!isBackgroundTick || hudSig !== _lastHudSig) {
        _lastHudSig = hudSig;
        hudEl.innerHTML = buildFloatingHudHtml(state, org, world, UI.uiState);
      }
    }

    const bottomEl = document.getElementById('map-bottom-bar');
    if (bottomEl) {
      const bHtml = buildBottomBarHtml(state, org, world, scCtx);
      if (bHtml !== _lastBottomSig) {
        _lastBottomSig = bHtml;
        bottomEl.innerHTML = bHtml;
      }
    }

    const dossierEl = document.getElementById('map-dossier-panel');
    if (dossierEl) {
      dossierEl.classList.toggle('collapsed', Boolean(UI.uiState.mapDossierCollapsed));
      const dHtml = buildDossierHtml(state, org, world, scCtx, UI.uiState);
      if (!isBackgroundTick || dHtml !== _lastDossierSig) {
        _lastDossierSig = dHtml;
        const prevScroll = dossierEl.scrollTop;
        dossierEl.innerHTML = dHtml;
        dossierEl.scrollTop = prevScroll;
      }
    }
  }

  function bindCanvasEvents(canvas) {
    if (!canvas || _boundCanvas === canvas || typeof canvas.addEventListener !== 'function') return;
    _boundCanvas = canvas;

    canvas.addEventListener(
      'wheel',
      (e) => {
        if (!_appRef || !_appRef.state || !GovSim.GeoMap) return;
        e.preventDefault();
        camera.anim = null;
        const world = GovSim.GeoMap.ensureSeamlessWorld(_appRef.state);
        if (!world) return;
        const rect = canvas.getBoundingClientRect();
        const mx = e.clientX - rect.left;
        const my = e.clientY - rect.top;
        const [wxBefore, wyBefore] = screenToWorld(mx, my, world);

        const prevLod = GovSim.GeoMap.getSeamlessLodForZoom(camera.zoom);
        const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
        camera.zoom = clamp(camera.zoom * factor, 0.95, 18.0);

        const base = getBaseFitScale(world, camera.cssW, camera.cssH);
        const newSc = base * camera.zoom;
        camera.cx = wxBefore - (mx - camera.cssW * 0.5) / newSc;
        camera.cy = wyBefore - (my - camera.cssH * 0.5) / newSc;
        clampCamera(world);

        const nextLod = GovSim.GeoMap.getSeamlessLodForZoom(camera.zoom);
        scheduleRender();
        if (nextLod !== prevLod) updateOverlayPanels(_appRef, false);
      },
      { passive: false }
    );

    canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      camera.anim = null;
      camera.isDragging = true;
      camera.dragMoved = false;
      camera.dragStartX = e.clientX;
      camera.dragStartY = e.clientY;
      camera.dragCamStartX = camera.cx;
      camera.dragCamStartY = camera.cy;
      canvas.style.cursor = 'grabbing';
      if (canvas.setPointerCapture) {
        try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
      }
    });

    canvas.addEventListener('pointermove', (e) => {
      if (!_appRef || !_appRef.state || !GovSim.GeoMap) return;
      const world = GovSim.GeoMap.ensureSeamlessWorld(_appRef.state);
      if (!world) return;
      const rect = canvas.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;

      if (camera.isDragging) {
        const dx = e.clientX - camera.dragStartX;
        const dy = e.clientY - camera.dragStartY;
        if (Math.hypot(dx, dy) > 4) camera.dragMoved = true;
        const base = getBaseFitScale(world, camera.cssW, camera.cssH);
        const sc = Math.max(0.0001, base * camera.zoom);
        camera.cx = camera.dragCamStartX - dx / sc;
        camera.cy = camera.dragCamStartY - dy / sc;
        clampCamera(world);
        scheduleRender();
        return;
      }

      const [wx, wy] = screenToWorld(mx, my, world);
      const lod = GovSim.GeoMap.getSeamlessLodForZoom(camera.zoom);
      const hit = GovSim.GeoMap.hitTestSeamlessWorld(world, wx, wy, lod);
      const nextHovId = hit ? hit.id : null;
      if (nextHovId !== camera.hoveredId) {
        camera.hoveredId = nextHovId;
        camera.hoveredLevel = hit ? hit.level : null;
        canvas.style.cursor = hit ? 'pointer' : 'grab';
        scheduleRender();
      }
      const tipRoot = document.getElementById('tooltip-root');
      if (tipRoot) {
        if (hit) {
          const parentTxt = hit.parentPrefName ? ` [${hit.parentPrefName}]` : '';
          const foreignTag = !hit.zoneRef ? ' 🌐クリックで自自治体と比較' : '';
          tipRoot.textContent = `${hit.name}${parentTxt}\n人口: ${formatPopulation(hit.population)} ／ 高齢化率: ${hit.agingPct}%${foreignTag}`;
          tipRoot.style.display = 'block';
          tipRoot.style.left = `${Math.min(window.innerWidth - 280, e.clientX + 14)}px`;
          tipRoot.style.top = `${Math.min(window.innerHeight - 90, e.clientY + 14)}px`;
        } else {
          tipRoot.style.display = 'none';
        }
      }
    });

    canvas.addEventListener('pointerup', (e) => {
      if (!camera.isDragging) return;
      camera.isDragging = false;
      canvas.style.cursor = camera.hoveredId ? 'pointer' : 'grab';
      if (canvas.releasePointerCapture) {
        try { canvas.releasePointerCapture(e.pointerId); } catch (_) {}
      }
      if (!camera.dragMoved && _appRef && _appRef.state && GovSim.GeoMap) {
        const world = GovSim.GeoMap.ensureSeamlessWorld(_appRef.state);
        if (!world) return;
        const rect = canvas.getBoundingClientRect();
        const [wx, wy] = screenToWorld(e.clientX - rect.left, e.clientY - rect.top, world);
        const lod = GovSim.GeoMap.getSeamlessLodForZoom(camera.zoom);
        const hit = GovSim.GeoMap.hitTestSeamlessWorld(world, wx, wy, lod);
        if (hit) {
          UI.uiState.mapSelectedRegionId = hit.id;
          UI.uiState.mapDossierCollapsed = false;
          scheduleRender();
          updateOverlayPanels(_appRef, false);
        }
      }
    });

    canvas.addEventListener('pointerleave', () => {
      camera.hoveredId = null;
      const tipRoot = document.getElementById('tooltip-root');
      if (tipRoot) tipRoot.style.display = 'none';
      scheduleRender();
    });

    canvas.addEventListener('dblclick', (e) => {
      if (!_appRef || !_appRef.state || !GovSim.GeoMap) return;
      const world = GovSim.GeoMap.ensureSeamlessWorld(_appRef.state);
      if (!world) return;
      const rect = canvas.getBoundingClientRect();
      const [wx, wy] = screenToWorld(e.clientX - rect.left, e.clientY - rect.top, world);
      const lod = GovSim.GeoMap.getSeamlessLodForZoom(camera.zoom);
      const hit = GovSim.GeoMap.hitTestSeamlessWorld(world, wx, wy, lod);
      if (hit) {
        UI.uiState.mapSelectedRegionId = hit.id;
        UI.uiState.mapDossierCollapsed = false;
        flyTo(_appRef, null, hit.id, false);
      }
    });
  }

  function mountSeamlessMap(app) {
    _appRef = app;
    if (typeof document === 'undefined') return;
    const host = document.getElementById('seamless-map-host');
    if (!host) return;
    let canvas = document.getElementById('seamless-map-canvas');
    if (!canvas) {
      host.innerHTML = `
        <canvas id="seamless-map-canvas" class="seamless-map-canvas" role="img" aria-label="シームレス行政地図"></canvas>
        <div id="map-floating-hud" class="map-floating-hud"></div>
        <div id="map-bottom-bar" class="map-bottom-bar"></div>
        <aside id="map-dossier-panel" class="map-dossier-panel" aria-label="地域詳細・比較ドシエ"></aside>
      `;
      canvas = document.getElementById('seamless-map-canvas');
    }
    _canvasEl = canvas;
    bindCanvasEvents(canvas);
    if (typeof ResizeObserver === 'function' && !_resizeObserver) {
      _resizeObserver = new ResizeObserver(() => scheduleRender());
      _resizeObserver.observe(host);
    }
    updateOverlayPanels(app, false);
    scheduleRender();
  }

  function syncState(app, isBackgroundTick) {
    _appRef = app;
    if (typeof document === 'undefined') return;
    if (!_canvasEl || !document.getElementById('seamless-map-canvas')) {
      mountSeamlessMap(app);
      return;
    }
    updateOverlayPanels(app, Boolean(isBackgroundTick));
    scheduleRender();
  }

  // Backward-compatible semantic HTML summary renderer (used by headless VM checks & legacy callers)
  function renderMapWindowBody(state, org, uiStateArg) {
    const uiState = uiStateArg || UI.uiState;
    const GeoMap = GovSim.GeoMap;
    if (!GeoMap) {
      return '<div style="padding:16px; color:#64748b;">地図モジュール（models-map.js）が読み込まれていません。</div>';
    }
    const world = GeoMap.ensureSeamlessWorld(state);
    if (!world) return '<div style="padding:16px; color:#64748b;">地図データの生成に失敗しました。</div>';
    const scCtx = computeScaleContext(state, org, world, uiState);
    return `
      <div class="seamless-map-fallback">
        <div class="map-floating-hud-inline">${buildFloatingHudHtml(state, org, world, uiState)}</div>
        <div class="map-dossier-inline">${buildDossierHtml(state, org, world, scCtx, uiState)}</div>
        <div class="map-bottom-inline">${buildBottomBarHtml(state, org, world, scCtx)}</div>
      </div>
    `;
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
    camera.initializedSeed = null;
    UI.uiState.mapSelectedRegionId = null;
    _lastHudSig = '';
    _lastDossierSig = '';
    _lastBottomSig = '';
    UI.renderAll(app, false);
    UI.showToast('🗾 ランダム地図を再生成', `新しいシームレス国土・全市町村マップ（Seed: ${app.state.geoMap.seed}）を生成しました。`, 'info');
  }

  // ====== ActionHandlers 登録 ======
  ActionHandlers['map-set-scale'] = ({ app, target }) => {
    const nextScale = target.getAttribute('data-scale');
    if (nextScale === 'national' || nextScale === 'prefecture' || nextScale === 'municipality') {
      UI.uiState.mapScale = nextScale;
      const tgtKey = nextScale === 'national' ? 'national' : nextScale === 'prefecture' ? 'player_prefecture' : 'player_municipality';
      flyTo(app, tgtKey, null, false);
    }
  };

  ActionHandlers['map-set-layer'] = ({ app, target }) => {
    const nextLayer = target.getAttribute('data-layer');
    if (nextLayer) {
      UI.uiState.mapLayer = nextLayer;
      _lastHudSig = '';
      _lastDossierSig = '';
      _lastBottomSig = '';
      syncState(app, false);
    }
  };

  ActionHandlers['map-zoom'] = ({ app, target }) => {
    const dir = target.getAttribute('data-dir');
    camera.anim = null;
    if (dir === 'in') {
      camera.zoom = clamp(camera.zoom * 1.45, 0.95, 18.0);
      scheduleRender();
      updateOverlayPanels(app, false);
    } else if (dir === 'out') {
      camera.zoom = clamp(camera.zoom / 1.45, 0.95, 18.0);
      scheduleRender();
      updateOverlayPanels(app, false);
    } else {
      flyTo(app, 'national', null, false);
    }
  };

  ActionHandlers['map-regenerate'] = ({ app }) => {
    if (!GovSim.GeoMap) return;
    if (typeof UI.confirmDialog === 'function') {
      UI.confirmDialog({
        title: '🗾 地図を再生成しますか？',
        message: '現在の地形と全国・市町村配置が新しいシードで上書きされ、設置済み地方機関の所管地域が再割り当てされます。この操作は元に戻せません。',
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
      UI.uiState.mapDossierCollapsed = false;
      if (target.getAttribute('data-fly') === '1') {
        flyTo(app, null, rId, false);
      } else {
        scheduleRender();
        updateOverlayPanels(app, false);
      }
    }
  };

  ActionHandlers['map-fly-region'] = ({ app, target }) => {
    const rId = target.getAttribute('data-region-id');
    if (rId) flyTo(app, null, rId, false);
  };

  ActionHandlers['map-toggle-dossier'] = ({ app }) => {
    UI.uiState.mapDossierCollapsed = !UI.uiState.mapDossierCollapsed;
    _lastDossierSig = '';
    updateOverlayPanels(app, false);
  };

  ActionHandlers['map-drill-down'] = ({ app, target }) => {
    const toScale = target.getAttribute('data-scale');
    if (toScale === 'prefecture' || toScale === 'municipality') {
      const tgtKey = toScale === 'prefecture' ? 'player_prefecture' : 'player_municipality';
      flyTo(app, tgtKey, null, false);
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
      if (cur) {
        const isReg = Boolean(cur.isRegionalOffice || cur.regionId);
        if (isReg && UI.uiState.orgAreaFilter === 'hq') UI.uiState.orgAreaFilter = 'all';
        if (!isReg && UI.uiState.orgAreaFilter === 'regional') UI.uiState.orgAreaFilter = 'all';
      }
      while (cur && cur.parentId) {
        UI.uiState.collapsedUnits[cur.parentId] = false;
        cur = Models.getUnitById(org, cur.parentId);
      }
      UI.openWindow(app, 'org');
      UI.renderAll(app, false);
    }
  };

  ActionHandlers['focus-region-on-map'] = ({ app, target }) => {
    const rId = target.getAttribute('data-region-id');
    if (rId) {
      UI.uiState.mapSelectedRegionId = rId;
      UI.uiState.mapDossierCollapsed = false;
      if (typeof UI.closeDrawer === 'function') UI.closeDrawer(app);
      flyTo(app, null, rId, false);
    }
  };

  GovSim.SeamlessMap = {
    mount: mountSeamlessMap,
    syncState,
    scheduleRender,
    flyTo,
    getCamera: () => ({
      cx: camera.cx,
      cy: camera.cy,
      zoom: camera.zoom,
      lod: GovSim.GeoMap ? GovSim.GeoMap.getSeamlessLodForZoom(camera.zoom) : 'national'
    }),
    setCameraForTest: (app, cx, cy, zoom) => {
      camera.anim = null;
      camera.cx = cx;
      camera.cy = cy;
      camera.zoom = clamp(zoom, 0.95, 18.0);
      if (app) {
        _appRef = app;
        drawCanvasFrame(app);
        updateOverlayPanels(app, false);
      }
    },
    worldToScreenForTest: (app, wx, wy) => {
      if (!app || !app.state || !GovSim.GeoMap) return null;
      const world = GovSim.GeoMap.ensureSeamlessWorld(app.state);
      return worldToScreen(wx, wy, world);
    }
  };

  Panes.renderMapWindowBody = renderMapWindowBody;
  Panes.applyLiveMapViewBox = () => scheduleRender();
})();
