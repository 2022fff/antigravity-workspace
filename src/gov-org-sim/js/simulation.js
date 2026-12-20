(function () {
  'use strict';

  const GovSim = (window.GovSim = window.GovSim || {});
  const Data = GovSim.Data;
  const Models = GovSim.Models;
  const Juris = GovSim.Juris;
  const Parliament = GovSim.Parliament;

  function getWelfareEffects(org, currentYear) {
    const eff = {
      outputMult: 1.0,
      moraleTargetBonus: 0,
      fatigueGainMult: 1.0,
      fatigueRecoveryMult: 1.0,
      skillGrowthMult: 1.0,
      familiarityGainMult: 1.0,
      recruitQualityBonus: 0,
      quitRateMult: 1.0,
      siloPenaltyMult: 1.0,
      welfarePctAdd: 0
    };

    const enabled = (org.hrPolicy && org.hrPolicy.welfare) || {};
    Data.WELFARE_POLICIES.forEach((p) => {
      if (enabled[p.id] && currentYear >= p.minYear) {
        eff.welfarePctAdd += p.costPerStaff * 0.032; // 人件費に対する付加率
        const e = p.effects;
        if (e.outputMult) eff.outputMult *= e.outputMult;
        if (e.moraleTargetBonus) eff.moraleTargetBonus += e.moraleTargetBonus;
        if (e.fatigueGainMult) eff.fatigueGainMult *= e.fatigueGainMult;
        if (e.fatigueRecoveryMult) eff.fatigueRecoveryMult *= e.fatigueRecoveryMult;
        if (e.skillGrowthMult) eff.skillGrowthMult *= e.skillGrowthMult;
        if (e.familiarityGainMult) eff.familiarityGainMult *= e.familiarityGainMult;
        if (e.recruitQualityBonus) eff.recruitQualityBonus += e.recruitQualityBonus;
        if (e.quitRateMult) eff.quitRateMult *= e.quitRateMult;
        if (e.siloPenaltyMult) eff.siloPenaltyMult *= e.siloPenaltyMult;
      }
    });
    return eff;
  }

  function computeInterGovEffects(state) {
    const effects = {
      nationalGrantMult: 1.0,
      nationalPolicyEff: 1.0,
      prefRegionalSupport: 1.0,
      localSpillover: {}
    };
    if (!state.organizations || state.organizations.length === 0) return effects;

    const ministry = state.organizations.find((o) => o.tier === 'ministry');
    const pref = state.organizations.find((o) => o.tier === 'prefecture');
    const muni = state.organizations.find((o) => o.tier === 'municipality');

    if (ministry && ministry.domainStats) {
      const finF = (ministry.domainStats.budget_fin && ministry.domainStats.budget_fin.fulfillment) || 100;
      const dxF = (ministry.domainStats.digital_dx && ministry.domainStats.digital_dx.fulfillment) || 100;
      effects.nationalGrantMult = Models.clamp(0.92 + (finF / 100) * 0.10, 0.88, 1.06);
      effects.nationalPolicyEff = Models.clamp(0.96 + (dxF / 100) * 0.06, 0.94, 1.05);
    }

    if (pref && pref.domainStats) {
      const medF = (pref.domainStats.medical_hosp && pref.domainStats.medical_hosp.fulfillment) || 100;
      const disF = (pref.domainStats.disaster && pref.domainStats.disaster.fulfillment) || 100;
      effects.prefRegionalSupport = Models.clamp(0.95 + ((medF + disF) / 200) * 0.08, 0.92, 1.06);
    }

    if (muni && muni.domainStats) {
      Data.DOMAINS.forEach((d) => {
        const st = muni.domainStats[d.id];
        if (st && st.fulfillment < 75) {
          effects.localSpillover[d.id] = 1 + Math.min(0.18, (75 - st.fulfillment) * 0.003);
        }
      });
    }

    state.interGovEffects = effects;
    return effects;
  }

  const EVENT_CURVE_PROFILES = {
    acute: { rampRatio: 0.14, peakRatio: 0.36, startFloor: 0.20, label: '突発危機型' },
    wave: { rampRatio: 0.28, peakRatio: 0.32, startFloor: 0.12, label: '流行波型' },
    gradual: { rampRatio: 0.32, peakRatio: 0.36, startFloor: 0.08, label: '段階進行型' }
  };

  function smoothstep(t) {
    const x = Models.clamp(t, 0, 1);
    return x * x * (3 - 2 * x);
  }

  // 時事イベントの経過日数に応じた実効強度（0〜1）と進行フェーズを算出（急変せず滑らかに推移）
  function getEventPhaseInfo(ev) {
    const totalDays = Math.max(1, (ev && ev.totalDays) || 180);
    const rem = ev && ev.remainingDays !== undefined ? ev.remainingDays : totalDays;
    const elapsed = Models.clamp(totalDays - rem, 0, totalDays);
    const progress = elapsed / totalDays;
    const curveKey = (ev && ev.curveType) || (ev && ev.severity === 'critical' ? 'acute' : 'gradual');
    const profile = EVENT_CURVE_PROFILES[curveKey] || EVENT_CURVE_PROFILES.gradual;

    const rampEnd = profile.rampRatio;
    const peakEnd = profile.rampRatio + profile.peakRatio;
    let intensity = 1.0;
    let phase = 'peak';
    let phaseLabel = 'ピーク期';
    let trendArrow = '━';

    if (progress < rampEnd) {
      const t = rampEnd > 0 ? progress / rampEnd : 1;
      intensity = profile.startFloor + (1 - profile.startFloor) * smoothstep(t);
      phase = 'rising';
      phaseLabel = '立ち上がり期';
      trendArrow = '↗';
    } else if (progress <= peakEnd) {
      intensity = 1.0;
      phase = 'peak';
      phaseLabel = 'ピーク期';
      trendArrow = '━';
    } else {
      const decaySpan = Math.max(0.01, 1 - peakEnd);
      const t = (progress - peakEnd) / decaySpan;
      intensity = Math.max(0, (1 - smoothstep(t)) * 0.96);
      phase = 'subsiding';
      phaseLabel = '収束期';
      trendArrow = '↘';
    }

    return {
      intensity,
      intensityPct: Math.round(intensity * 100),
      phase,
      phaseLabel,
      trendArrow,
      curveLabel: profile.label,
      progressPct: Math.round(progress * 100)
    };
  }

  function pickEventEpicenters(state, chosen) {
    if (!GovSim.GeoMap) return null;
    const gm = GovSim.GeoMap.ensureMapState(state);
    if (!gm) return null;
    const multKeys = chosen && chosen.multipliers ? Object.keys(chosen.multipliers) : [];
    const hasSpatialDomain = multKeys.some((dId) => {
      const s = GovSim.GeoMap.FIELD_SENSITIVITY && GovSim.GeoMap.FIELD_SENSITIVITY[dId];
      return s && s.weight > 0;
    });
    if (!hasSpatialDomain) return null;
    const isDisaster = Boolean(chosen && chosen.multipliers && (chosen.multipliers.disaster || chosen.multipliers.infra_urban));
    const isHealth = Boolean(chosen && chosen.multipliers && (chosen.multipliers.health_infect || chosen.multipliers.medical_hosp));
    const out = {};
    ['national', 'prefecture', 'municipality'].forEach((scale) => {
      const layer = gm[scale];
      if (!layer || !Array.isArray(layer.zones) || layer.zones.length === 0) return;
      const nonHq = layer.zones.filter((z) => !z.isHq);
      const pool = nonHq.length > 0 ? nonHq : layer.zones;
      const scored = pool.map((z) => {
        let score = 0.4 + Math.random() * 0.6;
        if (isDisaster) score += (z.disasterRisk || 0.5) * 1.1;
        else if (isHealth) score += (z.agingPct || 28) / 45 + (z.population > 0 ? 0.25 : 0);
        else {
          let wSum = 0;
          multKeys.forEach((dId) => {
            if (z.domainWeights && z.domainWeights[dId]) wSum += z.domainWeights[dId];
          });
          score += wSum / Math.max(1, multKeys.length);
        }
        return { id: z.id, score };
      });
      scored.sort((a, b) => b.score - a.score);
      out[scale] = [scored[0].id];
    });
    return Object.keys(out).length > 0 ? out : null;
  }

  function createEventInstance(state, chosen) {
    const regionIdsByScale = pickEventEpicenters(state, chosen);
    let epicenterZoneIds = undefined;
    if (regionIdsByScale) {
      epicenterZoneIds = {};
      Object.keys(regionIdsByScale).forEach((sc) => {
        if (Array.isArray(regionIdsByScale[sc]) && regionIdsByScale[sc].length > 0) {
          epicenterZoneIds[sc] = regionIdsByScale[sc][0];
        }
      });
    }
    return {
      uid: Models.nextId(state, 'ev'),
      id: chosen.id,
      title: chosen.title,
      severity: chosen.severity,
      curveType: chosen.curveType || (chosen.severity === 'critical' ? 'acute' : 'gradual'),
      desc: chosen.desc,
      hint: chosen.hint,
      multipliers: Object.assign({}, chosen.multipliers),
      grantMod: chosen.grantMod || 1.0,
      regionIdsByScale: regionIdsByScale || undefined,
      epicenterZoneIds,
      startedDate: Models.formatDateFull(state.date),
      remainingDays: chosen.durationDays,
      totalDays: chosen.durationDays
    };
  }

  // 時代区分ごとの需要倍率を境界前後2年で滑らかに補間（年替わり時の需要ジャンプを防止）
  function getInterpolatedEraMultiplier(date, domainId) {
    const yearFloat = date.year + ((date.month || 1) - 1) / 12 + ((date.day || 1) - 1) / 365;
    let idx = Data.ERAS.length - 1;
    for (let i = 0; i < Data.ERAS.length; i++) {
      if (date.year >= Data.ERAS[i].startYear && date.year <= Data.ERAS[i].endYear) {
        idx = i;
        break;
      }
    }
    const curEra = Data.ERAS[idx];
    const curVal = (curEra.multipliers && curEra.multipliers[domainId]) || 1.0;
    const transitionYears = 2.0;

    if (idx > 0 && yearFloat < curEra.startYear + transitionYears) {
      const prevEra = Data.ERAS[idx - 1];
      const prevVal = (prevEra.multipliers && prevEra.multipliers[domainId]) || 1.0;
      const t = smoothstep((yearFloat - curEra.startYear) / transitionYears);
      return prevVal + (curVal - prevVal) * t;
    }
    return curVal;
  }

  // 1組織の高速一括再計算（O(U + N) 管理職統率効果＋公会計人件費集計＋空間カバレッジ連動つき）
  function recalculateOrg(state, org, options) {
    options = options || {};
    if (GovSim.GeoMap) GovSim.GeoMap.ensureMapState(state);
    const year = state.date.year;
    const era = Data.getEraForYear(year);
    const welfareEff = getWelfareEffects(org, year);
    const interGov = state.interGovEffects || {
      nationalGrantMult: 1.0,
      nationalPolicyEff: 1.0,
      prefRegionalSupport: 1.0,
      localSpillover: {}
    };

    const posMap = {};
    org.positions.forEach((p) => {
      posMap[p.id] = p;
    });

    const unitMap = {};
    const childrenMap = {};
    org.units.forEach((u) => {
      unitMap[u.id] = u;
      childrenMap[u.id] = [];
    });
    org.units.forEach((u) => {
      if (u.parentId && childrenMap[u.parentId]) {
        childrenMap[u.parentId].push(u);
      }
    });

    const staffByUnit = {};
    const salaryRatio = ((org.hrPolicy && org.hrPolicy.salaryIndex) || 100) / 100;
    const unitScale = org.personnelBudgetUnitScale || 45;

    org.staff.forEach((s) => {
      const key = s.unitId || '__idle__';
      if (!staffByUnit[key]) staffByUnit[key] = [];
      staffByUnit[key].push(s);
    });

    // 1. ボトムアップで各部署の人数・定員・公会計ベース人件費を集計
    function computeAgg(unitId) {
      const u = unitMap[unitId];
      if (!u) return { directHeadcount: 0, headcount: 0, quota: 0, directSalaryCost: 0, totalSalaryCost: 0 };
      const directList = staffByUnit[u.id] || [];
      let directSalary = 0;
      for (let i = 0; i < directList.length; i++) {
        const pos = posMap[directList[i].positionId] || org.positions[org.positions.length - 1];
        directSalary += unitScale * (pos ? pos.salaryMult : 0.9) * salaryRatio;
      }
      let headcount = directList.length;
      let quota = u.quota || 0;
      let totalSalary = directSalary;

      const ch = childrenMap[u.id] || [];
      for (let i = 0; i < ch.length; i++) {
        const subAgg = computeAgg(ch[i].id);
        headcount += subAgg.headcount;
        quota += subAgg.quota;
        totalSalary += subAgg.totalSalaryCost;
      }

      u.agg = {
        directHeadcount: directList.length,
        headcount,
        directQuota: u.quota || 0,
        quota,
        directSalaryCost: Math.round(directSalary),
        totalSalaryCost: Math.round(totalSalary)
      };
      return u.agg;
    }
    computeAgg(org.rootUnitId);

    // 2. トップダウンで局長・部長・課長の指揮統率ボーナス（commandMult）＆ 負荷緩和を傘下係へ伝播！
    function propagateCommand(unitId, inheritedMult, inheritedShield) {
      const u = unitMap[unitId];
      if (!u) return;
      const ch = childrenMap[u.id] || [];
      const directList = staffByUnit[u.id] || [];
      let localMult = 1.0;
      let localShield = 1.0;

      if (u.parentId === null || ch.length > 0) {
        // 管理部署（本庁・局・部・課・室・所）：直属管理職（5級以上）の陣容・統率力が傘下全体を強化、空席なら停滞ペナルティ！
        let bestMgrScore = 0;
        let mgrCount = 0;
        let topMgr = null;
        let topMgrGrade = -1;
        for (let i = 0; i < directList.length; i++) {
          const st = directList[i];
          const p = posMap[st.positionId];
          if (p && p.grade >= 5) {
            mgrCount++;
            const sc = st.stats.coordination * 0.55 + st.stats.policy * 0.45;
            if (sc > bestMgrScore) bestMgrScore = sc;
            if (p.grade > topMgrGrade) {
              topMgrGrade = p.grade;
              topMgr = { name: st.name, posName: p.name, grade: p.grade };
            }
          }
        }
        const mgrQuota = Math.max(1, u.quota || 3);
        const fillRatio = Math.min(1.0, mgrCount / mgrQuota);
        u.managerSummary = {
          mgrCount,
          mgrQuota,
          topMgrLabel: topMgr ? `${topMgr.posName}:${topMgr.name.split(' ')[0]}` : null,
          vacant: mgrCount === 0,
          understaffed: mgrCount < mgrQuota
        };
        if (u.parentId !== null) {
          if (mgrCount === 0) {
            localMult = 0.88; // 管理職不在による決裁停滞 (-12%)
            localShield = 1.12; // 調整不在で現場疲労増 (+12%)
          } else {
            localMult = 0.96 + (bestMgrScore / 100) * 0.10 + fillRatio * 0.04;
            localShield = 1.0 - fillRatio * 0.12; // 管理職が揃うと業務調整で現場の疲労負荷軽減
          }
        }
      } else {
        u.managerSummary = null;
      }

      const combined = Models.clamp(inheritedMult * localMult, 0.78, 1.24);
      const combinedShield = Models.clamp(inheritedShield * localShield, 0.80, 1.20);
      u.commandMult = combined;
      u.mgrFatigueShield = combinedShield;
      for (let i = 0; i < ch.length; i++) {
        propagateCommand(ch[i].id, combined, combinedShield);
      }
    }
    propagateCommand(org.rootUnitId, 1.0, 1.0);

    // Phase 2: 主務課・主管課（supervisorUnitId）の統率力を所管の地方機関およびその傘下へ連動伝播
    function applySupervisorCascade(unitId, supMult, supShield) {
      const target = unitMap[unitId];
      if (!target) return;
      target.commandMult = Models.clamp(target.commandMult * 0.45 + supMult * 0.55, 0.78, 1.24);
      target.mgrFatigueShield = Models.clamp((target.mgrFatigueShield || 1.0) * 0.5 + supShield * 0.5, 0.80, 1.20);
      const ch = childrenMap[unitId] || [];
      for (let i = 0; i < ch.length; i++) applySupervisorCascade(ch[i].id, supMult, supShield);
    }
    org.units.forEach((u) => {
      if ((u.isRegionalOffice || u.regionId) && u.supervisorUnitId && unitMap[u.supervisorUnitId]) {
        const sup = unitMap[u.supervisorUnitId];
        u.supervisorCommandPct = Math.round((sup.commandMult || 1.0) * 100);
        applySupervisorCascade(u.id, sup.commandMult || 1.0, sup.mgrFatigueShield || 1.0);
      } else {
        u.supervisorCommandPct = null;
      }
    });

    const yearsElapsed = Math.max(0, year - state.startYear + ((state.date.month || 1) - 1) / 12);
    const organicGrowth = 1 + Math.min(0.35, yearsElapsed * 0.008);
    const dScale = org.demandScale || 1.0;

    // 各部署の直轄トップ部局IDを特定（庶務集中管理 vs 部課分散配置の判定用）
    const topDeptOf = {};
    const centralDeptSet = {};
    function markTopDept(uId, topId) {
      const ch = childrenMap[uId] || [];
      for (let i = 0; i < ch.length; i++) {
        const nextTop = uId === org.rootUnitId ? ch[i].id : topId;
        topDeptOf[ch[i].id] = nextTop;
        if (uId === org.rootUnitId && /官房|総務|管理|経営|契約|庶務/.test(ch[i].name)) {
          centralDeptSet[ch[i].id] = true;
        }
        markTopDept(ch[i].id, nextTop);
      }
    }
    markTopDept(org.rootUnitId, null);

    const allOpUnitsCount = org.units.filter(
      (u) =>
        u.parentId !== null &&
        ((u.domains && u.domains.length > 0) || (childrenMap[u.id] || []).length === 0) &&
        ((u.agg && u.agg.headcount > 0) || (u.quota || 0) > 0)
    ).length;
    if (!org.initialOpUnitsCount) org.initialOpUnitsCount = Math.max(10, allOpUnitsCount);
    // 実働係が増えるほど庶務・入札・経理の業務量も比例増加する
    const affairsScaleMult = Models.clamp(0.85 + (allOpUnitsCount / org.initialOpUnitsCount) * 0.15, 0.85, 1.45);

    const demands = {};
    const targetDemands = {};
    const eventMetaByDomain = {};
    const demandBreakdowns = {};
    const activeEventPhases = (state.activeEvents || []).map((ev) => ({
      ev,
      phaseInfo: getEventPhaseInfo(ev)
    }));

    Data.DOMAINS.forEach((d) => {
      const tierWeight = Juris ? Juris.getOrgDomainWeight(state, org, d.id) : org.domainWeights[d.id] || 1.0;
      const regionCalib = (org.domainCalib && org.domainCalib[d.id]) || 1.0;
      const eraMult = getInterpolatedEraMultiplier(state.date, d.id);
      let eventAdd = 0;
      let dominantTrend = '';
      let dominantAdd = 0;
      const eventDetails = [];

      activeEventPhases.forEach(({ ev, phaseInfo }) => {
        if (ev.multipliers && ev.multipliers[d.id]) {
          let peakMult = ev.multipliers[d.id];
          // 旧セーブの過大倍率（1.75倍超）が読み込まれた場合も現実的な水準へ緩やかに正規化
          if (peakMult > 1.75) {
            peakMult = 1 + (peakMult - 1) * 0.55;
          }
          const add = Math.max(0, (peakMult - 1) * phaseInfo.intensity);
          eventAdd += add;
          eventDetails.push({
            title: ev.title,
            curPct: Math.round(add * 100),
            peakPct: Math.round(Math.max(0, peakMult - 1) * 100),
            phaseLabel: phaseInfo.phaseLabel,
            trendArrow: phaseInfo.trendArrow
          });
          if (add > dominantAdd) {
            dominantAdd = add;
            dominantTrend = phaseInfo.trendArrow;
          }
        }
      });

      // 複数イベント重複時も異常なスパイクを防ぎ最大 +80%（1.80倍）以内に抑制
      const cappedAdd = Math.min(0.80, eventAdd);
      const eventMult = 1 + cappedAdd;
      const spillover =
        org.tier !== 'municipality' && interGov.localSpillover[d.id] ? interGov.localSpillover[d.id] : 1.0;

      const affairsExtra = d.id === 'general_affairs' ? affairsScaleMult : 1.0;
      const rawDemand = d.baseDemand * tierWeight * regionCalib * affairsExtra * eraMult * eventMult * dScale * organicGrowth * spillover;
      const target = Math.max(10, Math.round(rawDemand));
      targetDemands[d.id] = target;

      const prevStat = org.domainStats && org.domainStats[d.id];
      const hasPrev = prevStat && typeof prevStat.demand === 'number' && prevStat.demand > 0;
      if (options.smoothDemand && hasPrev) {
        const prevDem = prevStat.demand;
        const diff = target - prevDem;
        if (Math.abs(diff) <= 1) {
          demands[d.id] = target;
        } else {
          // 1日あたりの需要変動を最大 ±3.5%（かつ差分の16%）に抑え、急激な跳ね上がりを防ぐ
          const maxDailyStep = Math.max(1, Math.round(prevDem * 0.035));
          const desiredStep = Math.max(1, Math.round(Math.abs(diff) * 0.16));
          const step = Math.min(maxDailyStep, desiredStep, Math.abs(diff));
          demands[d.id] = prevDem + (diff > 0 ? step : -step);
        }
      } else if (hasPrev && !options.forceSnapDemand) {
        // 日次進行以外の再計算（人事・改編操作等）では既存の実効需要を維持して不自然な飛びを防ぐ
        demands[d.id] = prevStat.demand;
      } else {
        demands[d.id] = target;
      }

      eventMetaByDomain[d.id] = {
        eventAddPct: Math.round(cappedAdd * 100),
        eventTrend: cappedAdd >= 0.01 ? dominantTrend : ''
      };

      demandBreakdowns[d.id] = {
        baseDemand: d.baseDemand,
        tierWeight: Math.round(tierWeight * 100) / 100,
        regionCalib: Math.round(regionCalib * 100) / 100,
        eraName: era.name,
        eraMult: Math.round(eraMult * 100) / 100,
        organicGrowth: Math.round(organicGrowth * 1000) / 1000,
        demandScale: Math.round(dScale * 100) / 100,
        eventMult: Math.round(eventMult * 100) / 100,
        eventAddPct: Math.round(cappedAdd * 100),
        eventDetails,
        spillover: Math.round(spillover * 100) / 100,
        targetDemand: target,
        currentDemand: demands[d.id]
      };
    });

    const middleUnits = org.units.filter((u) => u.parentId !== null && (childrenMap[u.id] || []).length > 0);
    const opUnits = org.units.filter(
      (u) => u.parentId !== null && ((u.domains && u.domains.length > 0) || (childrenMap[u.id] || []).length === 0)
    );

    const activeOpCount = opUnits.filter((u) => (u.agg && u.agg.headcount > 0) || (u.quota || 0) > 0).length;
    let siloMult = 1.0;
    if (activeOpCount > 0 && middleUnits.length > activeOpCount * 0.65) {
      const excess = middleUnits.length - activeOpCount * 0.65;
      siloMult = 1.0 - Math.min(0.18, excess * 0.015) * welfareEff.siloPenaltyMult;
    }

    const prevDxFulfill =
      (org.domainStats && org.domainStats.digital_dx && org.domainStats.digital_dx.fulfillment) || 96;
    // 予算制約（必要事業費 vs 議会承認済み配分）を算出
    const budgetConstraints = Parliament ? Parliament.computeBudgetConstraints(state, org) : null;
    org.budgetConstraints = budgetConstraints;

    let dxOrgBonus = Models.clamp(0.94 + Math.min(130, prevDxFulfill) * 0.0012, 0.92, 1.12);
    // 産業・DX費の予算が不足していると、いくら人員がいても業務効率化（DXボーナス）が伸びない！
    const dxFunding = budgetConstraints && budgetConstraints.groups.industry_dx ? budgetConstraints.groups.industry_dx.fundingRatio : 1.0;
    if (dxFunding < 1.0) {
      dxOrgBonus = Math.min(dxOrgBonus, Models.clamp(0.90 + dxFunding * 0.10, 0.90, 1.0));
    }

    // 庶務・契約・経理の体制判定（集中管理 vs 部課分散配置）＆ ボトルネック補正
    let centralAffairsUnits = 0;
    let localAffairsUnits = 0;
    const localAffairsDeptSet = {};
    opUnits.forEach((u) => {
      if (!u.domains || u.domains.indexOf('general_affairs') === -1) return;
      const topId = topDeptOf[u.id];
      if (!topId || centralDeptSet[topId]) {
        centralAffairsUnits++;
      } else {
        localAffairsUnits++;
        localAffairsDeptSet[topId] = true;
      }
    });
    const affairsRegime =
      centralAffairsUnits > 0 && localAffairsUnits > 0
        ? 'hybrid'
        : centralAffairsUnits > 0
        ? 'centralized'
        : localAffairsUnits > 0
        ? 'decentralized'
        : 'none';
    const prevGaFulfill =
      (org.domainStats && org.domainStats.general_affairs && org.domainStats.general_affairs.fulfillment) || 96;
    const affairsBottleneckMult =
      prevGaFulfill < 92
        ? Models.clamp(0.76 + (prevGaFulfill / 92) * 0.24, 0.76, 1.0)
        : Models.clamp(1.0 + Math.min(0.04, (prevGaFulfill - 100) * 0.001), 1.0, 1.04);
    org.affairsSummary = {
      regime: affairsRegime,
      centralUnits: centralAffairsUnits,
      localUnits: localAffairsUnits,
      boostedDepts: Object.keys(localAffairsDeptSet).length,
      bottleneckMult: Math.round(affairsBottleneckMult * 100) / 100
    };

    // 政策予算配分（余剰予算は緩やかな効率増、不足は後段で厳格な予算上限キャップを適用）
    const bp = org.budgetPolicy || { publicWorksPct: 21, welfareMedPct: 29, industryDxPct: 19 };
    const getGroupBonusMult = (groupId) => {
      const g = budgetConstraints && budgetConstraints.groups[groupId];
      if (!g) return 1.0;
      if (g.fundingRatio >= 1.0) return Models.clamp(1.0 + (g.fundingRatio - 1.0) * 0.26, 1.0, 1.12);
      return 1.0;
    };
    const budgetGroupMult = {
      public_works: getGroupBonusMult('public_works'),
      welfare: getGroupBonusMult('welfare'),
      industry_dx: getGroupBonusMult('industry_dx'),
      admin: 1.0
    };

    const domainUnitCount = {};
    Data.DOMAINS.forEach((d) => {
      domainUnitCount[d.id] = 0;
    });
    opUnits.forEach((u) => {
      (u.domains || []).forEach((dId) => {
        if (domainUnitCount[dId] !== undefined) domainUnitCount[dId]++;
      });
    });

    const capacities = {};
    const enterpriseCapacities = {};
    const capacityUnitContribs = {};
    Data.DOMAINS.forEach((d) => {
      capacities[d.id] = 0;
      enterpriseCapacities[d.id] = 0;
      capacityUnitContribs[d.id] = [];
    });
    const entDemands = {};
    const entCaps = {};
    const entUnitCount = {};
    const entCapUnitContribs = {};
    (Data.ENTERPRISE_DOMAINS || []).forEach((ed) => {
      const relW = (org.domainWeights && org.domainWeights[ed.relatedDomain]) || 1.0;
      const eraM = getInterpolatedEraMultiplier(state.date, ed.relatedDomain);
      const tierEntScale = org.tier === 'prefecture' && ed.id === 'ent_water' ? 0.36 : 1.0;
      entDemands[ed.id] = Math.max(12, Math.round(ed.baseDemand * relW * eraM * dScale * organicGrowth * tierEntScale));
      entCaps[ed.id] = 0;
      entUnitCount[ed.id] = 0;
      entCapUnitContribs[ed.id] = [];
    });
    opUnits.forEach((u) => {
      (u.domains || []).forEach((dId) => {
        if (entUnitCount[dId] !== undefined) entUnitCount[dId]++;
      });
    });
    const unitEntMap = {};
    org.units.forEach((u) => {
      const er = Models.getEnterpriseRootForUnit ? Models.getEnterpriseRootForUnit(org, u.id) : null;
      if (er) unitEntMap[u.id] = er;
    });

    const budgetGroupLabels = {
      public_works: { name: '公共事業・防災費', pct: bp.publicWorksPct },
      welfare: { name: '社会保障・医療費', pct: bp.welfareMedPct },
      industry_dx: { name: '産業・環境・DX費', pct: bp.industryDxPct },
      admin: { name: '一般行政経費（定常）', pct: null }
    };

    const interGovEffMult =
      interGov.nationalPolicyEff * (org.tier === 'municipality' || org.tier === 'agency' ? interGov.prefRegionalSupport : 1.0);

    // 各部署の出力・診断値算出
    org.units.forEach((u) => {
      const directStaff = staffByUnit[u.id] || [];
      const uDomains = u.domains || [];
      const isOp = u.parentId !== null && (uDomains.length > 0 || (childrenMap[u.id] || []).length === 0);

      let focusMult = 1.0;
      let focusTag = '標準';
      if (uDomains.length === 1) {
        focusMult = 1.08;
        focusTag = '専任特化 (+8%)';
      } else if (uDomains.length === 2) {
        focusMult = 0.96;
        focusTag = '2業務兼務 (-4%)';
      } else if (uDomains.length === 3) {
        focusMult = 0.84;
        focusTag = '多業務分散 (-16%)';
      } else if (uDomains.length >= 4) {
        focusMult = 0.70;
        focusTag = '業務過多 (-30%)';
      }

      // 1係は3〜7名が適正！8名以上詰め込むと過密ロス発生（係の分割・増設を促す）
      let spanMult = 1.0;
      if (isOp && directStaff.length > 7) {
        spanMult = Math.max(0.68, 1.0 - (directStaff.length - 7) * 0.045);
      }

      const minLeaderGrade = isOp ? 4 : 6;
      let hasLeader = false;
      let leaderStaff = null;
      let avgFamiliarity = 0;
      let avgFatigue = 0;
      for (let i = 0; i < directStaff.length; i++) {
        const s = directStaff[i];
        const p = posMap[s.positionId];
        if (p && p.grade >= minLeaderGrade) {
          hasLeader = true;
          if (!leaderStaff || p.grade > (posMap[leaderStaff.positionId] ? posMap[leaderStaff.positionId].grade : 0)) {
            leaderStaff = s;
          }
        }
        avgFamiliarity += s.familiarity;
        avgFatigue += s.fatigue;
      }
      if (directStaff.length > 0) {
        avgFamiliarity = Math.round(avgFamiliarity / directStaff.length);
        avgFatigue = Math.round(avgFatigue / directStaff.length);
      }
      const leaderMult = directStaff.length > 0 ? (hasLeader ? 1.04 : 0.91) : 1.0;
      const cmdMult = u.commandMult || 1.0;

      let unitTotalOutput = 0;

      if (isOp && uDomains.length > 0 && directStaff.length > 0) {
        let domDemandSum = 0;
        uDomains.forEach((dId) => {
          domDemandSum += demands[dId] || entDemands[dId] || 30;
        });

        uDomains.forEach((dId) => {
          const domDef = Data.getAnyDomain ? Data.getAnyDomain(dId) : Data.DOMAIN_MAP[dId];
          if (!domDef) return;
          const isEntDom = Boolean(domDef.isEnterpriseDomain);
          const curDem = isEntDom ? entDemands[dId] || 30 : demands[dId] || 30;
          const share = domDemandSum > 0 ? curDem / domDemandSum : 1 / uDomains.length;
          const bGroupMult = isEntDom ? 1.0 : budgetGroupMult[domDef.budgetGroup || 'admin'] || 1.0;

          let domainOut = 0;
          let matchedJobCount = 0;
          let matchedQualCount = 0;
          for (let i = 0; i < directStaff.length; i++) {
            const st = directStaff[i];
            const pos = posMap[st.positionId];
            const rawStat =
              st.stats.clerical * 0.35 +
              st.stats.expertise * 0.32 +
              st.stats.policy * 0.18 +
              st.stats.coordination * 0.15;
            let individual = rawStat / 5.45;

            if (pos && pos.roleType === 'specialist') individual *= 1.14;
            const jobMatch = Models.getJobDomainMatchLevel
              ? Models.getJobDomainMatchLevel(org, st.jobType, dId)
              : domDef.jobTypes.indexOf(st.jobType) !== -1
              ? 'exact'
              : st.jobType === 'admin'
              ? 'admin_support'
              : 'mismatch';
            if (jobMatch === 'exact') {
              individual *= 1.28;
              matchedJobCount++;
            } else if (jobMatch === 'group' || jobMatch === 'admin_fit') {
              individual *= 1.22;
              matchedJobCount++;
            } else if (jobMatch === 'admin_support') {
              individual *= 1.05;
            } else {
              individual *= 0.85;
            }
            if (st.specialties.indexOf(dId) !== -1 || (isEntDom && domDef.relatedDomain && st.specialties.indexOf(domDef.relatedDomain) !== -1)) {
              individual *= 1.13;
            }
            for (let q = 0; q < st.qualifications.length; q++) {
              if (domDef.quals && domDef.quals.indexOf(st.qualifications[q]) !== -1) {
                individual *= 1.15;
                matchedQualCount++;
                break;
              }
            }

            const famMult = 0.72 + (st.familiarity / 100) * 0.33;
            const moraleMult = 0.83 + (st.morale / 100) * 0.25;
            const fatigueMult = st.fatigue > 70 ? Math.max(0.78, 1.0 - (st.fatigue - 70) * 0.008) : 1.0;

            domainOut += individual * famMult * moraleMult * fatigueMult;
          }

          const unitTopDept = topDeptOf[u.id];
          // 庶務集中管理（総務・官房等）なら庶務効率 +18%、事業部局内の分散庶務なら同部局の事業係へ +7%
          const affairsPlaceMult =
            dId === 'general_affairs'
              ? !unitTopDept || centralDeptSet[unitTopDept]
                ? 1.18
                : 1.0
              : unitTopDept && localAffairsDeptSet[unitTopDept]
              ? 1.07
              : 1.0;
          const gaFlowMult = dId === 'general_affairs' ? 1.0 : affairsBottleneckMult;

          const effectiveOut =
            domainOut *
            share *
            focusMult *
            spanMult *
            leaderMult *
            cmdMult *
            bGroupMult *
            siloMult *
            dxOrgBonus *
            welfareEff.outputMult *
            interGovEffMult *
            affairsPlaceMult *
            gaFlowMult;

          unitTotalOutput += effectiveOut;
          const contribRow = {
            unitId: u.id,
            unitName: u.name,
            unitType: u.unitType,
            staffCount: directStaff.length,
            quota: u.quota || 0,
            matchedJobCount,
            matchedQualCount,
            rawStaffPower: Math.round(domainOut * 10) / 10,
            sharePct: Math.round(share * 100),
            focusTag,
            focusMult: Math.round(focusMult * 100) / 100,
            spanMult: Math.round(spanMult * 100) / 100,
            leaderMult: Math.round(leaderMult * 100) / 100,
            hasLeader,
            commandMult: Math.round(cmdMult * 100) / 100,
            avgFatigue,
            output: Math.round(effectiveOut)
          };
          if (isEntDom) {
            entCaps[dId] = (entCaps[dId] || 0) + effectiveOut;
            if (entCapUnitContribs[dId]) entCapUnitContribs[dId].push(contribRow);
          } else {
            capacities[dId] += effectiveOut;
            if (unitEntMap[u.id]) enterpriseCapacities[dId] += effectiveOut;
            capacityUnitContribs[dId].push(contribRow);
          }
        });
      }

      const efficiencyPct = Math.round(
        focusMult * spanMult * leaderMult * cmdMult * siloMult * dxOrgBonus * welfareEff.outputMult * 100
      );

      u.diagnostics = {
        directCount: directStaff.length,
        hasLeader,
        leaderName: leaderStaff ? leaderStaff.name : null,
        leaderTitle: leaderStaff && posMap[leaderStaff.positionId] ? posMap[leaderStaff.positionId].name : null,
        avgFamiliarity,
        avgFatigue,
        focusTag,
        commandPct: Math.round(cmdMult * 100),
        efficiencyPct,
        unitTotalOutput: Math.round(unitTotalOutput * 10) / 10
      };
    });

    // 第1号(パート)・第2号(フル)会計年度任用職員による分野別処理力の加算（正規比率低下時のノウハウ劣化＋公営企業帰属反映）
    Models.ensureFiscalStaffState(org);
    const regStaffByDomain = {};
    opUnits.forEach((u) => {
      const cnt = (staffByUnit[u.id] || []).length;
      (u.domains || []).forEach((dId) => {
        regStaffByDomain[dId] = (regStaffByDomain[dId] || 0) + cnt / Math.max(1, u.domains.length);
      });
    });
    const orgFiscalRatio = org.staff.length > 0 ? (org.fiscalStaff || []).length / org.staff.length : 0;
    const orgFiscalDrag = orgFiscalRatio > 0.18 ? Models.clamp(1.0 - (orgFiscalRatio - 0.18) * 0.9, 0.82, 1.0) : 1.0;

    const fiscalTypes = Models.FISCAL_TYPES || {};
    const defaultFiscalType = fiscalTypes.part_time || { outputMult: 0.60, welfareRate: 0.10 };
    const fiscalByDomain = {};
    (org.fiscalStaff || []).forEach((fs) => {
      if (!fiscalByDomain[fs.domainId]) fiscalByDomain[fs.domainId] = { count: 0, partCount: 0, fullCount: 0, rawPower: 0, entRawPower: 0 };
      const bucket = fiscalByDomain[fs.domainId];
      const ft = Object.prototype.hasOwnProperty.call(fiscalTypes, fs.fiscalType) ? fiscalTypes[fs.fiscalType] : defaultFiscalType;
      const baseMult = typeof ft.outputMult === 'number' ? ft.outputMult : 0.60;
      const pwr = 15.0 * baseMult;
      bucket.count++;
      if (fs.fiscalType === 'full_time') bucket.fullCount++;
      else bucket.partCount++;
      bucket.rawPower += pwr;
      if (unitEntMap[fs.unitId]) bucket.entRawPower += pwr;
    });

    // 空間カバレッジ算出前に本庁系分野 digital_dx の最新充足率を反映（同tick内のDX増強を即座に窓口距離減衰緩和へ反映）
    if (Data.DOMAIN_MAP && Data.DOMAIN_MAP.digital_dx) {
      const dxD = Data.DOMAIN_MAP.digital_dx;
      const dxDem = demands.digital_dx || 0;
      const dxBucket = fiscalByDomain.digital_dx || { count: 0, rawPower: 0, entRawPower: 0 };
      const dxBgKey = dxD.budgetGroup || 'industry_dx';
      const dxBMult = budgetGroupMult[dxBgKey] || 1.0;
      const dxReg = regStaffByDomain.digital_dx || 0;
      const dxFiscalEff =
        dxBucket.count > Math.max(2, dxReg * 0.35)
          ? Models.clamp(1.0 - (dxBucket.count - Math.max(2, dxReg * 0.35)) * 0.045, 0.72, 1.0)
          : 1.0;
      const dxCommon = dxBMult * dxOrgBonus * welfareEff.outputMult * interGovEffMult * affairsBottleneckMult * orgFiscalDrag * dxFiscalEff;
      const dxFiscalOut = dxBucket.count > 0 ? Math.round(dxBucket.rawPower * dxCommon) : 0;
      let dxCapNow = Math.round((capacities.digital_dx || 0) + dxFiscalOut);
      const dxGCon = budgetConstraints && budgetConstraints.groups[dxBgKey];
      if (dxGCon && dxGCon.constrained && dxCapNow > 0) {
        const dxLimit = Math.max(8, Math.round(dxDem * Models.clamp(dxGCon.fundingRatio * 1.0, 0.3, 1.0) + dxCapNow * 0.12));
        if (dxCapNow > dxLimit) dxCapNow = dxLimit;
      }
      const dxFreshFulfill = dxDem > 0 ? Math.round((dxCapNow / dxDem) * 100) : 100;
      if (!org.domainStats.digital_dx) org.domainStats.digital_dx = { backlog: 0 };
      org.domainStats.digital_dx.fulfillment = dxFreshFulfill;
    }

    // 空間カバレッジ算出（地方機関の配置と配置職員・処理力に基づく距離減衰・カバレッジ補正）
    const unitOutputsByUnitId = {};
    org.units.forEach((u) => {
      unitOutputsByUnitId[u.id] = u.diagnostics ? u.diagnostics.unitTotalOutput || 0 : 0;
    });
    const spatialSummary = GovSim.GeoMap
      ? GovSim.GeoMap.computeSpatialCoverage(state, org, unitOutputsByUnitId)
      : null;
    org.spatialSummary = spatialSummary;

    org.domainBreakdowns = {};
    Data.DOMAINS.forEach((d) => {
      const prev = org.domainStats[d.id] || { backlog: 0 };
      const dem = demands[d.id];
      const fBucket = fiscalByDomain[d.id] || { count: 0, partCount: 0, fullCount: 0, rawPower: 0, entRawPower: 0 };
      const fiscalCount = fBucket.count;
      const gaFlow = d.id === 'general_affairs' ? 1.0 : affairsBottleneckMult;
      const bMult = budgetGroupMult[d.budgetGroup || 'admin'] || 1.0;
      const regInDom = regStaffByDomain[d.id] || 0;
      // 正規職員に対して臨任が多すぎると指導・ノウハウ共有が追いつかず出力が漸減
      const domFiscalEff =
        fiscalCount > Math.max(2, regInDom * 0.35)
          ? Models.clamp(1.0 - (fiscalCount - Math.max(2, regInDom * 0.35)) * 0.045, 0.72, 1.0)
          : 1.0;
      const commonMult = bMult * dxOrgBonus * welfareEff.outputMult * interGovEffMult * gaFlow * orgFiscalDrag * domFiscalEff;
      const fiscalOutput = fiscalCount > 0 ? Math.round(fBucket.rawPower * commonMult) : 0;
      const entFiscalOutput = fBucket.entRawPower > 0 ? Math.round(fBucket.entRawPower * commonMult) : 0;
      const spatialMult =
        spatialSummary && spatialSummary.domainSpatialMult && typeof spatialSummary.domainSpatialMult[d.id] === 'number'
          ? spatialSummary.domainSpatialMult[d.id]
          : 1.0;
      const staffCap = Math.round((capacities[d.id] + fiscalOutput) * spatialMult);
      const entCap = Math.round(((enterpriseCapacities[d.id] || 0) + entFiscalOutput) * spatialMult);
      const bgKey = d.budgetGroup || 'admin';
      const gConstraint = budgetConstraints && budgetConstraints.groups[bgKey];

      // 予算上限キャップ：「人は足りているが金がなく取り組めない」ジレンマ（公営企業会計分の出力は独立採算のため対象外！）
      let cap = staffCap;
      let budgetCap = null;
      let budgetConstrained = false;
      const fundingRatio = gConstraint ? gConstraint.fundingRatio : 1.0;
      const generalStaffCap = Math.max(0, staffCap - entCap);
      if (gConstraint && gConstraint.constrained && generalStaffCap > 0) {
        const generalCapLimit = Math.max(8, Math.round(dem * Models.clamp(fundingRatio * 1.0, 0.3, 1.0) + generalStaffCap * 0.12));
        budgetCap = generalCapLimit + entCap;
        if (staffCap > budgetCap) {
          cap = budgetCap;
          budgetConstrained = true;
        }
      }

      const fulfillment = dem > 0 ? Math.round((cap / dem) * 100) : 100;
      const evMeta = eventMetaByDomain[d.id] || { eventAddPct: 0, eventTrend: '' };
      org.domainStats[d.id] = {
        demand: dem,
        targetDemand: targetDemands[d.id],
        eventAddPct: evMeta.eventAddPct,
        eventTrend: evMeta.eventTrend,
        capacity: cap,
        staffCapacity: staffCap,
        spatialMult: Math.round(spatialMult * 100) / 100,
        fiscalCount,
        fiscalPartCount: fBucket.partCount,
        fiscalFullCount: fBucket.fullCount,
        fiscalOutput,
        budgetCap,
        budgetConstrained,
        fundingRatio,
        fulfillment,
        backlog: prev.backlog || 0,
        assignedUnits: domainUnitCount[d.id] || 0
      };

      const bgInfo = budgetGroupLabels[bgKey] || budgetGroupLabels.admin;
      const unitContribs = (capacityUnitContribs[d.id] || []).sort((a, b) => b.output - a.output);
      org.domainBreakdowns[d.id] = {
        demand: demandBreakdowns[d.id],
        capacity: {
          totalCapacity: cap,
          staffCapacity: staffCap,
          spatialMult: Math.round(spatialMult * 100) / 100,
          fiscalCount,
          fiscalPartCount: fBucket.partCount,
          fiscalFullCount: fBucket.fullCount,
          fiscalOutput,
          budgetCap,
          budgetConstrained,
          fundingRatio,
          budgetGroupName: bgInfo.name,
          budgetGroupPct: bgInfo.pct,
          budgetGroupMult: Math.round((budgetGroupMult[bgKey] || 1.0) * 100) / 100,
          siloMult: Math.round(siloMult * 100) / 100,
          dxOrgBonus: Math.round(dxOrgBonus * 100) / 100,
          welfareOutputMult: Math.round(welfareEff.outputMult * 100) / 100,
          interGovMult: Math.round(interGovEffMult * 100) / 100,
          affairsBottleneckMult: d.id === 'general_affairs' ? 1.0 : Math.round(affairsBottleneckMult * 100) / 100,
          affairsRegime,
          units: unitContribs
        }
      };
    });

    org.enterpriseDomainStats = {};
    (Data.ENTERPRISE_DOMAINS || []).forEach((ed) => {
      const dem = entDemands[ed.id] || ed.baseDemand;
      const cap = Math.round(entCaps[ed.id] || 0);
      const assigned = entUnitCount[ed.id] || 0;
      const fulfillment = assigned > 0 && dem > 0 ? Math.round((cap / dem) * 100) : 0;
      org.enterpriseDomainStats[ed.id] = {
        id: ed.id,
        kind: ed.kind,
        relatedDomain: ed.relatedDomain,
        demand: dem,
        capacity: cap,
        fulfillment,
        assignedUnits: assigned,
        units: (entCapUnitContribs[ed.id] || []).sort((a, b) => b.output - a.output)
      };
    });

    org.siloMult = siloMult;
    org.dxOrgBonus = dxOrgBonus;
    org.idleStaffCount = (staffByUnit.__idle__ || []).length;
  }

  // リアル公会計月次収支計算（兆円・千億円規模、公共事業・社会保障・産業DX・人件費・公債維持費：Point 7）
  // 地方公営企業（特別会計・独立採算制）の月次収支算出
  function computeEnterprisesFinance(state, org) {
    const entUnits = Models.getEnterpriseUnits ? Models.getEnterpriseUnits(org) : [];
    const items = [];
    let totalEntSalary = 0;
    let totalEntFiscalCost = 0;
    let totalEntFiscalWelfare = 0;
    let netGeneralTransfer = 0;
    let feeDissatDelta = 0;
    const fiscalTypes = Models.FISCAL_TYPES || {};
    const defaultFiscalType = fiscalTypes.part_time || { outputMult: 0.60, welfareRate: 0.10 };

    entUnits.forEach((ent) => {
      const cfg = Models.ensureEnterpriseConfig
        ? Models.ensureEnterpriseConfig(org, ent)
        : (ent.enterpriseConfig = ent.enterpriseConfig || {
            kind: 'general',
            feeIndex: 100,
            reserveFund: 0,
            agingPct: 28,
            managementMode: 'direct',
            subsidyMode: 'auto',
            incidentCount: 0,
            accidentRiskPct: 0,
            lastRevenue: 0,
            lastExpense: 0,
            lastBalance: 0,
            lastTransferToGeneral: 0
          });
      const kindDef = (Data.ENTERPRISE_KINDS && Data.ENTERPRISE_KINDS[cfg.kind]) || {
        label: '公営事業',
        icon: '🏭',
        feeLabel: '料金',
        baseMargin: 1.03,
        subDuties: [],
        agingRate: 0.4,
        accidentThreshold: 70,
        outsourceStaffSave: 0.45,
        outsourceFeeRatio: 0.24,
        consortiumCostSave: 0.25
      };
      const descIds = [ent.id].concat(Models.getDescendantUnitIds(org, ent.id));
      const descSet = {};
      descIds.forEach((id) => {
        descSet[id] = true;
      });

      const agg = Models.getUnitAggregate(org, ent.id);
      const headcount = agg ? agg.headcount : 0;
      const quota = agg ? agg.quota : 0;
      const regSalary = agg ? agg.totalSalaryCost : 0;
      let entFiscalCost = 0;
      let entFiscalWelfare = 0;
      let entFiscalCount = 0;
      (org.fiscalStaff || []).forEach((f) => {
        if (descSet[f.unitId]) {
          entFiscalCount++;
          const ft = Object.prototype.hasOwnProperty.call(fiscalTypes, f.fiscalType) ? fiscalTypes[f.fiscalType] : defaultFiscalType;
          const w = Models.getFiscalStaffMonthlyWageFor(org, f.fiscalType);
          const rate = typeof ft.welfareRate === 'number' ? ft.welfareRate : 0.10;
          entFiscalCost += w;
          entFiscalWelfare += Math.max(1, Math.round(w * rate));
        }
      });

      // 需要ベース収益モデル（利用者規模×料金×満足度）：過剰人員を増やしても売上は増えず赤字になる！
      const totalUnitsByDom = {};
      (org.units || []).forEach((u) => {
        (u.domains || []).forEach((dId) => {
          totalUnitsByDom[dId] = (totalUnitsByDom[dId] || 0) + 1;
        });
      });
      const entUnitsByDom = {};
      let domFulfillSum = 0;
      let domCnt = 0;
      descIds.forEach((id) => {
        const u = Models.getUnitById(org, id);
        (u && u.domains ? u.domains : []).forEach((dId) => {
          entUnitsByDom[dId] = (entUnitsByDom[dId] || 0) + 1;
          const ds =
            (org.domainStats && org.domainStats[dId]) ||
            (org.enterpriseDomainStats && org.enterpriseDomainStats[dId]);
          domFulfillSum += ds ? ds.fulfillment : 100;
          domCnt++;
        });
      });
      let entDemandShare = 0;
      let totalOrgDemand = 0;
      Data.DOMAINS.forEach((d) => {
        const dem = (org.domainStats && org.domainStats[d.id] && org.domainStats[d.id].demand) || d.baseDemand;
        totalOrgDemand += dem;
        if (entUnitsByDom[d.id]) {
          const share = entUnitsByDom[d.id] / Math.max(1, totalUnitsByDom[d.id] || 1);
          entDemandShare += dem * share;
        }
      });
      (Data.ENTERPRISE_DOMAINS || []).forEach((ed) => {
        const dem =
          (org.enterpriseDomainStats && org.enterpriseDomainStats[ed.id] && org.enterpriseDomainStats[ed.id].demand) ||
          ed.baseDemand;
        if (entUnitsByDom[ed.id]) {
          const share = entUnitsByDom[ed.id] / Math.max(1, totalUnitsByDom[ed.id] || 1);
          entDemandShare += dem * share * 1.65;
        }
      });
      // 一般会計から法適用移管された細目の需要分を特別会計収益基盤へ加算
      const transferredSubIds = Models.getEnterpriseSubItems ? Models.getEnterpriseSubItems(org, ent.id) : [];
      transferredSubIds.forEach((subId) => {
        const sub = Juris && Juris.SUB_MAP ? Juris.SUB_MAP[subId] : null;
        if (!sub) return;
        const dStat = org.domainStats && org.domainStats[sub.domainId];
        const dem = (dStat && dStat.demand) || 100;
        entDemandShare += dem * Math.min(0.45, (sub.w || 0.3) * 0.55);
      });

      const demandFrac = totalOrgDemand > 0 ? entDemandShare / totalOrgDemand : 0;
      const monthlyOrgBudget = (org.annualBudgetManYen || 14400000) / 12;
      const marketBase = monthlyOrgBudget * 0.275 * demandFrac;
      const feeIndex = cfg.feeIndex || 100;
      const feeFactor = feeIndex / 100;
      const agingPct = Models.clamp(typeof cfg.agingPct === 'number' ? cfg.agingPct : 28, 0, 100);
      const mode = cfg.managementMode || 'direct';
      const subsidyMode = cfg.subsidyMode || 'auto';

      const entWelfareCost = Math.round(regSalary * 0.06) + entFiscalWelfare;
      const agingMaintMult = 1 + Math.max(0, (agingPct - 50) * 0.004);
      const consortiumMult = mode === 'consortium' ? 1 - (kindDef.consortiumCostSave || 0.25) : 1.0;
      const baseMaintRate = mode === 'outsourced' ? 0.36 : 0.55;
      const facilityMaint = Math.round((regSalary + entFiscalCost) * baseMaintRate * agingMaintMult * consortiumMult);
      const outsourceFee = mode === 'outsourced' ? Math.round(marketBase * (kindDef.outsourceFeeRatio || 0.24)) : 0;
      const totalExpense = Math.max(100, regSalary + entFiscalCost + entWelfareCost + facilityMaint + outsourceFee);

      const effectiveNeededStaff = Math.max(1, Math.round((quota || 4) * (mode === 'outsourced' ? 1 - (kindDef.outsourceStaffSave || 0.45) : 1)));
      const effectiveStaff = headcount + entFiscalCount * 0.7;
      const staffRatio = Models.clamp(effectiveStaff / effectiveNeededStaff, 0.2, 1.2);
      const baseFulfill = domCnt > 0 ? domFulfillSum / domCnt : Math.round(staffRatio * 100);
      const agingPenalty = Math.max(0, (agingPct - 60) * 0.35);
      const fulfillmentPct = Math.round(Models.clamp((baseFulfill * 0.65 + staffRatio * 100 * 0.35) - agingPenalty, 20, 120));
      const serviceFactor = Models.clamp(0.75 + Math.min(115, fulfillmentPct) * 0.0025, 0.75, 1.04);
      // 料金値上げによる需要弾力性（110%超から利用離れがじわり発生）
      const elasticity = feeIndex > 110 ? Math.max(0.82, 1.0 - (feeIndex - 110) * 0.006) : 1.0;

      const revenue = Math.round(marketBase * (kindDef.baseMargin || 1.03) * feeFactor * serviceFactor * elasticity);
      const plannedSubsidy = subsidyMode === 'support' ? Math.round(totalExpense * 0.12) : 0;
      const balance = revenue + plannedSubsidy - totalExpense;
      let transferToGeneral = -plannedSubsidy;
      if (balance > 0) {
        transferToGeneral += Math.round(balance * 0.35); // 黒字の35%を一般会計へ繰出
      } else if (balance < 0) {
        const deficit = -balance;
        const fromReserve = Math.min(cfg.reserveFund || 0, deficit);
        transferToGeneral -= deficit - fromReserve; // 留保金で賄えない赤字は一般会計から繰出補填
      }

      const accThresh = kindDef.accidentThreshold || 68;
      const underSupervised = mode === 'outsourced' && headcount < 2;
      const accidentRiskPct =
        agingPct >= accThresh || underSupervised
          ? Math.round(Models.clamp(Math.max(0, agingPct - accThresh) * 1.2 + (underSupervised ? 8 : 0), 0, 48))
          : 0;
      cfg.accidentRiskPct = accidentRiskPct;

      if (feeIndex > 105) feeDissatDelta += (feeIndex - 105) * (mode === 'outsourced' ? 0.0028 : 0.0022);
      else if (feeIndex < 95) feeDissatDelta -= (95 - feeIndex) * 0.0015;
      if (subsidyMode === 'support') feeDissatDelta -= 0.004;

      totalEntSalary += regSalary;
      totalEntFiscalCost += entFiscalCost;
      totalEntFiscalWelfare += entFiscalWelfare;
      netGeneralTransfer += transferToGeneral;

      const renewalCost = Models.calcEnterpriseRenewalCost ? Models.calcEnterpriseRenewalCost(org, ent) : 1500;
      items.push({
        unitId: ent.id,
        name: ent.name,
        kind: cfg.kind,
        kindLabel: kindDef.label,
        icon: kindDef.icon,
        feeLabel: kindDef.feeLabel,
        feeIndex,
        headcount,
        quota,
        effectiveNeededStaff,
        fiscalCount: entFiscalCount,
        revenue,
        expense: totalExpense,
        outsourceFee,
        plannedSubsidy,
        balance,
        reserveFund: cfg.reserveFund || 0,
        transferToGeneral,
        agingPct: Math.round(agingPct * 10) / 10,
        accidentRiskPct,
        incidentCount: cfg.incidentCount || 0,
        renewalCost,
        managementMode: mode,
        subsidyMode,
        fulfillmentPct,
        demand: Math.round(entDemandShare),
        capacity: Math.round(entDemandShare * (fulfillmentPct / 100)),
        subDuties: kindDef.subDuties || [],
        transferredSubIds,
        underSupervised
      });
    });

    return { items, totalEntSalary, totalEntFiscalCost, totalEntFiscalWelfare, netGeneralTransfer, feeDissatDelta };
  }

  function computeMonthlyFinance(state, org) {
    const year = state.date.year;
    const welfareEff = getWelfareEffects(org, year);
    const interGov = state.interGovEffects || { nationalGrantMult: 1.0 };

    const taxF = (org.domainStats.tax_rev && org.domainStats.tax_rev.fulfillment) || 100;
    // 税務分野の充足率による徴収効率（充足100%で1.06、不足すると滞納増で最低0.94）
    const taxFactor = Models.clamp(1.06 + (Math.min(115, taxF) - 100) * 0.002, 0.94, 1.09);

    const budF = (org.domainStats.budget_fin && org.domainStats.budget_fin.fulfillment) || 100;
    const overheadSave = Models.clamp(1.16 - Math.min(125, budF) * 0.0022, 0.85, 1.16);

    let eventGrantMod = 1.0;
    (state.activeEvents || []).forEach((ev) => {
      if (ev.grantMod && ev.grantMod !== 1.0) {
        const intensity = getEventPhaseInfo(ev).intensity;
        eventGrantMod *= 1 + (ev.grantMod - 1) * intensity;
      }
    });

    const yearsElapsed = Math.max(0, year - state.startYear);
    const scaleGrowth = 1 + Math.min(0.35, yearsElapsed * 0.008) + (org.finance.economyGrowthBonus || 0);

    const baseMonthly = (org.annualBudgetManYen || 14400000) / 12;
    const juris = Juris
      ? Juris.computeJurisdictionFinance(state, org)
      : { extraCost: 0, grantsIn: 0, grantsOut: 0, powerMult: 1, relationMult: 1 };
    const taxRevenue = Math.round(
      baseMonthly * taxFactor * interGov.nationalGrantMult * eventGrantMod * scaleGrowth * juris.powerMult * juris.relationMult
    );
    const monthlyRevenue = taxRevenue + juris.grantsIn;

    // 1. 人件費・共済福利費（全体の約15〜22%前後）
    const rootU = Models.getUnitById(org, org.rootUnitId);
    let salaryTotal = rootU && rootU.agg ? rootU.agg.totalSalaryCost : 0;
    const salaryRatio = ((org.hrPolicy && org.hrPolicy.salaryIndex) || 100) / 100;
    const unitScale = org.personnelBudgetUnitScale || 45;
    org.staff.forEach((s) => {
      if (!s.unitId) {
        const pos = Models.getPositionById(org, s.positionId);
        salaryTotal += Math.round(unitScale * (pos ? pos.salaryMult : 0.85) * salaryRatio);
      }
    });
    // 地方公営企業（特別会計）の収支を分離算出
    const entFin = computeEnterprisesFinance(state, org);
    salaryTotal = Math.max(0, salaryTotal - entFin.totalEntSalary);

    const fiscalTypes = Models.FISCAL_TYPES || {};
    const defaultFiscalType = fiscalTypes.part_time || { outputMult: 0.60, welfareRate: 0.10 };
    let allFiscalCost = 0;
    let allFiscalWelfare = 0;
    (org.fiscalStaff || []).forEach((f) => {
      const ft = Object.prototype.hasOwnProperty.call(fiscalTypes, f.fiscalType) ? fiscalTypes[f.fiscalType] : defaultFiscalType;
      const w = Models.getFiscalStaffMonthlyWageFor(org, f.fiscalType);
      const rate = typeof ft.welfareRate === 'number' ? ft.welfareRate : 0.10;
      allFiscalCost += w;
      allFiscalWelfare += Math.max(1, Math.round(w * rate));
    });
    const fiscalStaffCost = Math.max(0, allFiscalCost - entFin.totalEntFiscalCost);
    const fiscalWelfareCost = Math.max(0, allFiscalWelfare - (entFin.totalEntFiscalWelfare || 0));
    const welfareTotal = Math.round(salaryTotal * (0.06 + welfareEff.welfarePctAdd)) + fiscalWelfareCost;

    // 2. 政策事業予算3本柱（公共事業費 ／ 社会保障・医療扶助費 ／ 産業・環境・DX推進費）
    const bp = org.budgetPolicy || { publicWorksPct: 21, welfareMedPct: 29, industryDxPct: 19 };
    const reconAusterity = org.crisisState && org.crisisState.fiscalReconstruction ? 0.94 : 1.0;
    const publicWorksTotal = Math.round(taxRevenue * (bp.publicWorksPct / 100) * reconAusterity);
    const socialWelfareTotal = Math.round(taxRevenue * (bp.welfareMedPct / 100));
    const industryDxTotal = Math.round(taxRevenue * (bp.industryDxPct / 100) * reconAusterity);
    // 所掌業務の増減に伴う事業費差分 ＋ 他機関への交付金
    const jurisdictionTotal = Math.round(juris.extraCost + juris.grantsOut);

    // 3. 公債費・庁舎部局維持費（約11%ベース＋部局数比例＋地方機関の拠点維持費）
    let largeCount = 0;
    let mediumCount = 0;
    let remoteOfficeCount = 0;
    const hqZoneIdNow = org.spatialSummary ? org.spatialSummary.hqZoneId : null;
    org.units.forEach((u) => {
      if (u.parentId === null) return;
      if (u.overheadTier === 'large') largeCount++;
      else if (u.overheadTier === 'medium') mediumCount++;
      if ((u.isRegionalOffice || u.regionId) && u.regionId && u.regionId !== hqZoneIdNow) {
        remoteOfficeCount++;
      }
    });
    const deptFactor = 0.079 + largeCount * 0.0022 + mediumCount * 0.0007;
    const prLvl = (org.recruitPlan && org.recruitPlan.prLevel) || 0;
    const recruitPrCost = prLvl === 2 ? Math.round(unitScale * 2.2) : prLvl === 1 ? Math.round(unitScale * 0.9) : 0;
    const regionalOfficeOverhead = remoteOfficeCount > 0 ? Math.round(baseMonthly * remoteOfficeCount * 0.00035 * overheadSave) : 0;
    const overheadTotal = Math.round(baseMonthly * deptFactor * overheadSave) + recruitPrCost + regionalOfficeOverhead;

    const enterpriseSubsidyOut = entFin.netGeneralTransfer < 0 ? -entFin.netGeneralTransfer : 0;
    const enterpriseProfitIn = entFin.netGeneralTransfer > 0 ? entFin.netGeneralTransfer : 0;
    const totalRevenueWithEnt = monthlyRevenue + enterpriseProfitIn;
    const totalExpense =
      salaryTotal +
      fiscalStaffCost +
      welfareTotal +
      publicWorksTotal +
      socialWelfareTotal +
      industryDxTotal +
      overheadTotal +
      jurisdictionTotal +
      enterpriseSubsidyOut;
    const balance = totalRevenueWithEnt - totalExpense;
    const personnelRatioPct =
      totalExpense > 0 ? Math.round(((salaryTotal + fiscalStaffCost + welfareTotal) / totalExpense) * 1000) / 10 : 17.5;

    return {
      monthlyRevenue: totalRevenueWithEnt,
      salaryTotal,
      fiscalStaffCost,
      welfareTotal,
      publicWorksTotal,
      socialWelfareTotal,
      industryDxTotal,
      overheadTotal,
      regionalOfficeOverhead,
      jurisdictionTotal,
      jurisdictionExtraCost: Math.round(juris.extraCost),
      grantsIn: juris.grantsIn,
      grantsOut: juris.grantsOut,
      powerMult: juris.powerMult,
      relationMult: juris.relationMult,
      enterpriseSummary: entFin,
      enterpriseTransfer: entFin.netGeneralTransfer,
      totalExpense,
      balance,
      personnelRatioPct
    };
  }

  // AI自律運営ロジック
  function runAiGovernor(state, org) {
    if (!org.aiControlled) return;

    let worstDomain = null;
    let worstFulfill = 84;
    Data.DOMAINS.forEach((d) => {
      const st = org.domainStats[d.id];
      if (st && st.fulfillment < worstFulfill) {
        worstFulfill = st.fulfillment;
        worstDomain = d;
      }
    });

    if (!org.initialUnitsCount) org.initialUnitsCount = org.units.length;
    const aiUnitCap = Math.min(200, org.initialUnitsCount + 12);
    const aiFundHealthy = org.finance.fund > org.annualBudgetManYen * 0.08 && (org.finance.personnelRatioPct || 18) < 22.0;

    if (worstDomain && aiFundHealthy) {
      const handlingSecs = org.units.filter((u) => u.domains && u.domains.indexOf(worstDomain.id) !== -1);
      if (handlingSecs.length > 0 && org.units.length < aiUnitCap) {
        const sampleSec = handlingSecs[0];
        if (sampleSec.quota < 6) {
          Models.updateUnitAction(state, org, sampleSec.id, {
            quota: 6,
            skipSnapshot: true,
            memo: `AI定員改定：「${worstDomain.name}」繁忙対応`
          });
        } else if (org.reorgPoints >= 4) {
          org.reorgPoints -= 4;
          Models.createUnitAction(state, org, {
            parentId: sampleSec.parentId || org.rootUnitId,
            name: Models.generateUniqueUnitName(org, worstDomain.id, sampleSec.unitType || '係'),
            unitType: sampleSec.unitType || '係',
            quota: 5,
            domains: [worstDomain.id],
            skipSnapshot: true,
            memo: `AI自動増設：「${worstDomain.name}」需要急増への対応`
          });
        }
      }
      if (org.finance.fund > org.annualBudgetManYen * 0.1 && (org.finance.personnelRatioPct || 18) < 21.5) {
        const recruitN = Models.clamp(Math.round(org.staff.length * 0.006), 2, 5);
        Models.emergencyRecruitAction(state, org, worstDomain.jobTypes[0] || 'admin', recruitN, null);
      }
    }

    if (org.idleStaffCount > 0) {
      Models.autoAssignStaffAction(state, org, true, true);
    }
  }

  function processMonthlyOrg(state, org) {
    const year = state.date.year;
    const welfareEff = getWelfareEffects(org, year);

    const hrFulfill = (org.domainStats.hr_labor && org.domainStats.hr_labor.fulfillment) || 100;
    const hrCareBonus = Models.clamp(hrFulfill / 100, 0.75, 1.2);

    const indFulfill = (org.domainStats.industry_tour && org.domainStats.industry_tour.fulfillment) || 100;
    if (indFulfill >= 102) {
      org.finance.economyGrowthBonus = Math.min(0.30, (org.finance.economyGrowthBonus || 0) + 0.0015);
    }

    const unitMap = {};
    org.units.forEach((u) => {
      unitMap[u.id] = u;
    });
    const salaryBonus = ((org.hrPolicy.salaryIndex || 100) - 100) * 0.55;

    for (let i = 0; i < org.staff.length; i++) {
      const st = org.staff[i];
      st.tenureMonths = (st.tenureMonths || 0) + 1;
      const unit = st.unitId ? unitMap[st.unitId] : null;

      if (unit) {
        const famGain = Math.round(7.5 * welfareEff.familiarityGainMult);
        st.familiarity = Models.clamp(st.familiarity + famGain, 0, 100);
      }

      let workloadRatio = 0.85;
      if (unit && unit.domains && unit.domains.length > 0) {
        let sumLoad = 0;
        for (let d = 0; d < unit.domains.length; d++) {
          const ds = org.domainStats[unit.domains[d]];
          sumLoad += ds && ds.capacity > 0 ? ds.demand / ds.capacity : 1.4;
        }
        workloadRatio = sumLoad / unit.domains.length;
      } else if (!unit) {
        workloadRatio = 0.4;
      }

      const mgrShield = unit && typeof unit.mgrFatigueShield === 'number' ? unit.mgrFatigueShield : 1.0;
      if (workloadRatio > 1.14) {
        // 充足率約87.5%未満の本格過負荷でのみ疲労蓄積（管理職の業務調整で軽減、上限+5/月）
        const gain = Math.min(5, (workloadRatio - 1.14) * 11 + 0.4) * welfareEff.fatigueGainMult * mgrShield;
        st.fatigue = Models.clamp(Math.round(st.fatigue + gain), 0, 100);
      } else {
        const recov = (7.0 + Math.max(0, 1.14 - workloadRatio) * 6) * welfareEff.fatigueRecoveryMult * hrCareBonus;
        st.fatigue = Models.clamp(Math.round(st.fatigue - recov), 0, 100);
      }

      const fatigueDrag = st.fatigue > 58 ? (st.fatigue - 58) * 0.42 : 0;
      const moraleTarget = Models.clamp(76 + salaryBonus + welfareEff.moraleTargetBonus - fatigueDrag, 28, 98);
      st.morale = Models.clamp(Math.round(st.morale + (moraleTarget - st.morale) * 0.28), 15, 100);

      if (Math.random() < 0.24 * welfareEff.skillGrowthMult) {
        const statKeys = ['clerical', 'policy', 'coordination', 'expertise'];
        const key = Models.pick(statKeys);
        if (st.stats[key] < 97) st.stats[key] += 1;
      }
    }

    if (!org.aiControlled && org.automation) {
      if (org.automation.autoQuotaTune && state.date.month % 3 === 0) {
        org.units.forEach((u) => {
          if (!u.domains || u.domains.length !== 1) return;
          const ds = org.domainStats[u.domains[0]];
          if (ds && ds.fulfillment < 78 && u.quota < 7) u.quota += 1;
          else if (ds && ds.fulfillment > 140 && u.quota > 3) u.quota -= 1;
        });
      }
      if (org.automation.macroGeneralAutoAssign) {
        // ハイブリッド省力モード：幹部(5級以上)はプレイヤー手動固定のまま、一般職員(1〜4級)を毎月自動最適配置
        Models.autoAssignStaffAction(state, org, false, true, { generalOnly: true });
      } else if (org.automation.autoStaffAssign) {
        if (org.idleStaffCount > 0) {
          Models.autoAssignStaffAction(state, org, true, true);
        } else if (state.date.month === 4 || state.date.month === 10) {
          Models.autoAssignStaffAction(state, org, false, true);
        }
      }
    }

    const fin = computeMonthlyFinance(state, org);
    org.finance.fund += fin.balance;
    if (fin.enterpriseSummary && fin.enterpriseSummary.items) {
      org.finance.lastEnterpriseSummary = fin.enterpriseSummary;
      fin.enterpriseSummary.items.forEach((it) => {
        const u = Models.getUnitById(org, it.unitId);
        if (!u || !u.enterpriseConfig) return;
        const cfg = u.enterpriseConfig;
        if (it.balance >= 0) {
          cfg.reserveFund = (cfg.reserveFund || 0) + (it.balance - Math.max(0, it.transferToGeneral));
        } else {
          const deficit = -it.balance;
          const used = Math.min(cfg.reserveFund || 0, deficit);
          cfg.reserveFund = Math.max(0, (cfg.reserveFund || 0) - used);
        }
        cfg.lastRevenue = it.revenue;
        cfg.lastExpense = it.expense;
        cfg.lastBalance = it.balance;
        cfg.lastTransferToGeneral = it.transferToGeneral;
        // 施設老朽化の月次進行と老朽放置時の突発漏水・設備障害リスク
        const kd = (Data.ENTERPRISE_KINDS && Data.ENTERPRISE_KINDS[cfg.kind]) || { agingRate: 0.42, accidentThreshold: 68 };
        const agingStep =
          (kd.agingRate || 0.42) *
          (cfg.subsidyMode === 'support' ? 0.55 : 1.0) *
          (cfg.managementMode === 'consortium' ? 0.85 : 1.0);
        cfg.agingPct = Math.min(100, Math.round(((cfg.agingPct || 28) + agingStep) * 10) / 10);
        if (it.accidentRiskPct > 0 && Math.random() * 100 < it.accidentRiskPct * 0.25) {
          const repairCost = Math.max(300, Math.round((it.renewalCost || 1500) * 0.3));
          const fromRes = Math.min(cfg.reserveFund || 0, repairCost);
          cfg.reserveFund = Math.max(0, (cfg.reserveFund || 0) - fromRes);
          if (repairCost > fromRes) org.finance.fund -= repairCost - fromRes;
          org.dissatisfaction = Models.clamp((org.dissatisfaction || 0) + 2.2, 0, 100);
          cfg.incidentCount = (cfg.incidentCount || 0) + 1;
          Models.addHistory(state, org, {
            category: 'event',
            subType: 'enterprise_incident',
            title: `【設備障害】「${u.name}」で老朽化による漏水・運行障害が発生`,
            detail: `老朽化度 ${Math.round(cfg.agingPct)}% ／ 緊急修繕費 ${Data.formatMoney(repairCost)}・住民不満 +2.2pt`
          });
          if (GovSim.Campaigns && GovSim.Campaigns.pushDramaCard && !org.aiControlled) {
            GovSim.Campaigns.pushDramaCard(state, {
              kind: 'enterprise_incident',
              badge: '🚨 老朽施設トラブル',
              title: `${u.name} で突発設備障害が発生`,
              before: `老朽化 ${Math.round(cfg.agingPct)}%（更新先送り）`,
              after: `緊急修繕 ${Data.formatMoney(repairCost)} ／ 不満 +2.2pt`,
              detail: '老朽施設の更新投資を先送りしたことで事故が発生しました。公営企業会計から更新投資を検討してください。',
              action: 'open-enterprise-tab',
              actionLabel: '🔧 公営企業会計で更新投資'
            });
          }
        }
      });
    }
    org.finance.lastMonthlyRevenue = fin.monthlyRevenue;
    org.finance.lastMonthlySalary = fin.salaryTotal;
    org.finance.lastMonthlyWelfare = fin.welfareTotal;
    org.finance.lastMonthlyPublicWorks = fin.publicWorksTotal;
    org.finance.lastMonthlySocialWelfare = fin.socialWelfareTotal;
    org.finance.lastMonthlyIndustryDx = fin.industryDxTotal;
    org.finance.lastMonthlyOverhead = fin.overheadTotal;
    org.finance.lastMonthlyJurisdiction = fin.jurisdictionTotal;
    org.finance.lastMonthlyGrantsIn = fin.grantsIn;
    org.finance.lastMonthlyGrantsOut = fin.grantsOut;
    org.finance.lastPowerMult = fin.powerMult;
    org.finance.lastMonthlyBalance = fin.balance;
    org.finance.personnelRatioPct = fin.personnelRatioPct;

    // 会計年度任用職員の月次自動任用・自動解除
    Models.runAutoFiscalStaff(state, org, false);

    // 行革ポイント（組織改編リソース）の月次回復
    Models.ensureOrgReorgState(org);
    const reorgGain = computeMonthlyReorgPointGain(org);
    org.lastMonthlyReorgGain = reorgGain;
    org.reorgPoints = Models.clamp(org.reorgPoints + reorgGain.total, 0, org.reorgPointsCap || 150);

    let avgF = 0;
    Data.DOMAINS.forEach((d) => {
      avgF += Math.min(130, (org.domainStats[d.id] && org.domainStats[d.id].fulfillment) || 100);
    });
    avgF = Math.round(avgF / Data.DOMAINS.length);

    org.metricsHistory.push({
      label: `${state.date.year}/${String(state.date.month).padStart(2, '0')}`,
      year: state.date.year,
      month: state.date.month,
      staffCount: org.staff.length,
      dissatisfaction: Math.round(org.dissatisfaction * 10) / 10,
      fulfillment: avgF,
      fund: Math.round(org.finance.fund),
      revenue: fin.monthlyRevenue,
      expense: fin.totalExpense,
      balance: fin.balance
    });
    if (org.metricsHistory.length > 180) org.metricsHistory.shift();

    if (org.aiControlled && (state.date.month % 2 === 0 || (state.activeEvents && state.activeEvents.length > 0))) {
      runAiGovernor(state, org);
    }
  }

  // 年度初日処理（管理職ポスト空き枠に連動した昇任 ＆ 現場係不足を確実に補う新卒採用！）
  function processAnnualAprilFirst(state, org) {
    const year = state.date.year;
    Models.expireFiscalStaffOnAprilFirst(state, org);
    const era = Data.getEraForYear(year);
    const welfareEff = getWelfareEffects(org, year);
    const retirementAge = year >= 2023 ? 63 : year >= 1998 ? 61 : 60;

    let retiredCount = 0;
    let quitCount = 0;
    let promotedCount = 0;
    const survivors = [];
    const autoPromote = org.aiControlled || (org.automation && org.automation.autoPromote);

    // 1. まず定年退職・離職を確定してから、管理職ポストの空き枠を正確に算出する
    for (let i = 0; i < org.staff.length; i++) {
      const st = org.staff[i];
      st.age += 1;
      st.serviceYears += 1;

      if (st.age >= retirementAge) {
        retiredCount++;
        continue;
      }

      let quitProb = 0.012 * welfareEff.quitRateMult;
      if (org.hrPolicy.salaryIndex < 95) quitProb += (95 - org.hrPolicy.salaryIndex) * 0.0025;
      if (st.morale < 55) quitProb += (55 - st.morale) * 0.0020;
      if (st.fatigue > 82) quitProb += 0.030;
      if (Math.random() < quitProb && org.staff.length > 40) {
        quitCount++;
        continue;
      }
      survivors.push(st);
    }

    // 管理職ポスト（本庁・局・部・課・室・所）の総定員 vs 現在の5級以上管理職数から昇任空き枠を算出
    let totalMgrQuota = 0;
    let totalSectionQuota = 0;
    org.units.forEach((u) => {
      const roleLvl = Models.getUnitRoleLevel(org, u);
      if (roleLvl === 'section') totalSectionQuota += u.quota || 0;
      else totalMgrQuota += u.quota || 0;
    });
    let curMgrCount = 0;
    survivors.forEach((st) => {
      const p = Models.getPositionById(org, st.positionId);
      if (p && p.grade >= 5) curMgrCount++;
    });
    let mgrVacancy = Math.max(0, totalMgrQuota - curMgrCount);

    // 2. 昇任発令（4級→5級の管理職登用は管理職ポストに空きがある場合のみ！現場係の大量引き抜き・定員割れを完全防止）
    if (autoPromote) {
      for (let i = 0; i < survivors.length; i++) {
        const st = survivors[i];
        const curPos = Models.getPositionById(org, st.positionId);
        const examDef = Data.EXAM_MAP[st.examCategory] || Data.EXAM_CATEGORIES[1];
        const maxGradeCap = st.examCategory === 'upper' ? 10 : st.examCategory === 'lower' ? 7 : 8;
        if (!curPos || curPos.isCustom || curPos.grade >= maxGradeCap) continue;

        const nextGrade = curPos.grade + 1;
        // 4級→5級の管理職昇任は空き枠の範囲内に厳密制限
        if (curPos.grade === 4 && nextGrade === 5 && mgrVacancy <= 0) continue;

        const reqYears = ((curPos.grade + 1) * 2.9) / examDef.promoSpeed;
        const promoChance = curPos.grade === 4 ? 0.35 * examDef.promoSpeed : 0.22 * examDef.promoSpeed;
        if (st.serviceYears >= reqYears && Math.random() < promoChance) {
          const nextPos = Models.findDefaultPositionForGrade(org, nextGrade, nextGrade >= 6 ? 'line_manager' : curPos.roleType);
          if (nextPos && nextPos.id !== curPos.id) {
            st.positionId = nextPos.id;
            promotedCount++;
            if (curPos.grade === 4 && nextGrade === 5) {
              mgrVacancy = Math.max(0, mgrVacancy - 1);
            }
            if (nextGrade >= 5 && st.unitId && !st.lockedUnit) {
              const curU = Models.getUnitById(org, st.unitId);
              if (curU && Models.getUnitRoleLevel(org, curU) === 'section' && curU.parentId) {
                st.unitId = curU.parentId;
                st.careerLog.push({
                  dateStr: `${year}年4月`,
                  text: `${nextPos.name}へ昇任し「${Models.getUnitNameById(org, curU.parentId)}」へ異動`
                });
              }
            }
          }
        }
      }
    }
    org.staff = survivors;

    // 3. 新規採用計画の執行：自動算定時は現場欠員に合わせて枠を自動編成し、競争倍率・人気度・他機関競合で入庁者を確定！
    if (Models.ensureRecruitPlan) Models.ensureRecruitPlan(state, org);
    let plannedRecruits = Models.getRecruitPlanTotal ? Models.getRecruitPlanTotal(org) : org.hrPolicy.annualRecruitCount;
    if (org.aiControlled || (org.automation && org.automation.autoAnnualRecruit)) {
      let curSectionStaff = 0;
      org.staff.forEach((st) => {
        const p = Models.getPositionById(org, st.positionId);
        if (!p || p.grade <= 4) curSectionStaff++;
      });
      const rootAgg = Models.getUnitAggregate(org, org.rootUnitId);
      const sectionShortage = Math.max(0, totalSectionQuota - curSectionStaff);
      const totalShortage = Math.max(0, rootAgg.quota - org.staff.length);
      const desired = Math.max(sectionShortage, totalShortage, Math.round((retiredCount + quitCount) * 0.95));
      plannedRecruits = Models.clamp(
        desired,
        2,
        Math.max(24, Math.round(rootAgg.quota * 0.12))
      );
      if (Models.syncRecruitPlanWithAuto) {
        Models.syncRecruitPlanWithAuto(state, org, plannedRecruits);
      } else {
        org.hrPolicy.annualRecruitCount = plannedRecruits;
      }
    }

    const salaryQ = ((org.hrPolicy.salaryIndex || 100) - 100) * 0.5;
    const recruitQuality = Math.round(salaryQ + welfareEff.recruitQualityBonus + (era.recruitmentEase - 1) * 14);
    let actualHiredCount = 0;
    let recruitDetailExtra = '';

    if (Models.executeAnnualRecruitment) {
      const recRes = Models.executeAnnualRecruitment(state, org, recruitQuality);
      actualHiredCount = recRes.report.totalHired;
      const rep = recRes.report;
      recruitDetailExtra = `（募集${rep.totalRequested}名・応募${rep.totalApplicants}名・平均倍率${rep.avgRatio.toFixed(1)}倍${rep.totalShortfall > 0 ? `・⚠️採用定員割れ${rep.totalShortfall}名` : ''}）`;
    } else {
      for (let i = 0; i < plannedRecruits; i++) {
        org.staff.push(
          Models.generateStaff(state, org, {
            jobType: 'admin',
            isNewGrad: true,
            qualityBonus: recruitQuality,
            unitId: null
          })
        );
      }
      actualHiredCount = plannedRecruits;
    }

    if (org.aiControlled || (org.automation && org.automation.autoStaffAssign)) {
      Models.autoAssignStaffAction(state, org, false, true);
    }

    Models.addHistory(state, org, {
      category: 'hr',
      subType: 'annual',
      title: `【${Data.toWareki(year)}度 定期人事】新規 ${actualHiredCount}名入庁 ／ 定年退職 ${retiredCount}名・離職 ${quitCount}名・昇任 ${promotedCount}名`,
      detail: `年度当初の総職員数：${org.staff.length.toLocaleString()}名 ${recruitDetailExtra}`
    });

    recalculateOrg(state, org);
    Models.captureSnapshot(state, org, `${year}年（${Data.toWareki(year)}）4月 当初体制`, 'annual');
    if (org.aiControlled && org.snapshots && org.snapshots.length > 5) {
      org.snapshots = org.snapshots.slice(-5);
    }
  }

  function computeMonthlyReorgPointGain(org) {
    const base = 7;
    const dissat = org.dissatisfaction || 0;
    let trustBonus = 0;
    if (dissat < 15) trustBonus = 4;
    else if (dissat < 30) trustBonus = 3;
    else if (dissat < 45) trustBonus = 1;
    else if (dissat >= 65) trustBonus = -2;
    else if (dissat >= 52) trustBonus = -1;

    const budF = (org.domainStats && org.domainStats.budget_fin && org.domainStats.budget_fin.fulfillment) || 100;
    const hrF = (org.domainStats && org.domainStats.hr_labor && org.domainStats.hr_labor.fulfillment) || 100;
    const legF = (org.domainStats && org.domainStats.legal_audit && org.domainStats.legal_audit.fulfillment) || 100;
    const adminAvg = (budF + hrF + legF) / 3;
    let adminBonus = 0;
    if (adminAvg >= 98) adminBonus = 3;
    else if (adminAvg >= 85) adminBonus = 1;
    else if (adminAvg < 68) adminBonus = -1;

    const fiscalMod = org.finance && org.finance.fund < 0 ? -2 : 0;
    const total = Models.clamp(base + trustBonus + adminBonus + fiscalMod, 3, 14);
    return { total, base, trustBonus, adminBonus, fiscalMod };
  }

  function maybeTriggerEvent(state) {
    state.daysSinceLastEvent = (state.daysSinceLastEvent || 0) + 1;
    if ((state.activeEvents || []).length > 0) {
      state.daysSinceLastEventResolved = 0;
      return null; // 自然発生は原則同時1件まで（頻繁すぎる連続発生を防止）
    }
    state.daysSinceLastEventResolved = (state.daysSinceLastEventResolved || 0) + 1;

    // 前回発生から最低240日 ＆ 前回収束から最低90日の平穏期間を確保し、おおむね1年〜1年半に1回の自然な発生ペースにする
    if (state.daysSinceLastEvent < 240) return null;
    if (state.daysSinceLastEventResolved < 90) return null;
    if (Math.random() > 0.0045) return null;

    const year = state.date.year;
    const month = state.date.month;
    const activeIds = (state.activeEvents || []).map((e) => e.id);
    const candidates = Data.EVENTS.filter((ev) => {
      if (year < ev.minYear || year > ev.maxYear) return false;
      if (activeIds.indexOf(ev.id) !== -1) return false;
      if (Array.isArray(ev.preferredMonths) && ev.preferredMonths.indexOf(month) === -1) return false;
      return true;
    });
    if (candidates.length === 0) return null;

    const chosen = Models.pick(candidates);
    const instance = createEventInstance(state, chosen);

    state.activeEvents.push(instance);
    state.daysSinceLastEvent = 0;
    state.daysSinceLastEventResolved = 0;

    state.organizations.forEach((org) => {
      Models.addHistory(state, org, { category: 'event', subType: chosen.severity, title: `【時事発生】${chosen.title}`, detail: chosen.desc });
    });
    if (GovSim.Campaigns && GovSim.Campaigns.pushDramaCard) {
      const actOrg = (state.organizations || []).find((o) => o.id === state.activeOrgId) || (state.organizations || [])[0];
      if (actOrg && !actOrg.aiControlled) {
        const sc = GovSim.GeoMap ? GovSim.GeoMap.getMapScaleForTier(actOrg.tier) : 'municipality';
        const epiId = instance.epicenterZoneIds && instance.epicenterZoneIds[sc];
        const zLayer = epiId && GovSim.GeoMap ? GovSim.GeoMap.getMapLayerForOrg(state, actOrg) : null;
        const zObj = zLayer && epiId ? GovSim.GeoMap.getZoneById(zLayer, epiId) : null;
        const zCov = zObj && actOrg.spatialSummary && actOrg.spatialSummary.zones && actOrg.spatialSummary.zones[epiId]
          ? actOrg.spatialSummary.zones[epiId].coveragePct
          : null;
        GovSim.Campaigns.pushDramaCard(state, {
          kind: 'event_epicenter',
          badge: chosen.severity === 'critical' ? '🚨 緊急時事発生' : '📰 時事イベント発生',
          title: chosen.title,
          before: zObj ? `震源：${zObj.name}${zCov !== null ? `（カバー率 ${zCov}%）` : ''}` : '平常業務体制',
          after: `${chosen.durationDays || 120}日間の需要変動フェーズ開始`,
          detail: chosen.desc || '',
          action: epiId ? 'focus-region-on-map' : 'open-win',
          actionLabel: epiId ? `🗺️ 震源「${zObj ? zObj.name : epiId}」へ移動` : '📊 需要・時事を確認',
          actionAttrs: epiId ? { 'data-region-id': epiId } : { 'data-win-type': 'demand' }
        });
      }
    }

    return instance;
  }

  function advanceCalendarOneDay(date) {
    const daysInMonth = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    const isLeap = (date.year % 4 === 0 && date.year % 100 !== 0) || date.year % 400 === 0;
    if (isLeap) daysInMonth[1] = 29;

    date.day += 1;
    if (date.day > daysInMonth[date.month - 1]) {
      date.day = 1;
      date.month += 1;
      if (date.month > 12) {
        date.month = 1;
        date.year += 1;
      }
    }
  }

  function stepDay(state) {
    const notifications = [];
    if (GovSim.GeoMap) GovSim.GeoMap.ensureMapState(state);
    advanceCalendarOneDay(state.date);
    state.totalDays = (state.totalDays || 0) + 1;

    const era = Data.getEraForYear(state.date.year);
    if (era.id !== state.currentEraId) {
      state.currentEraId = era.id;
      state.organizations.forEach((org) => {
        Models.addHistory(state, org, { category: 'event', subType: 'era', title: `【時代転換】「${era.name}」へ突入`, detail: era.summary });
      });
      notifications.push({ type: 'era', title: `時代が「${era.name}」へ移り変わりました`, body: era.summary, autoPause: true });
    }

    const stillActive = [];
    (state.activeEvents || []).forEach((ev) => {
      ev.remainingDays -= 1;
      if (ev.remainingDays <= 0) {
        state.organizations.forEach((org) => {
          Models.addHistory(state, org, { category: 'event', subType: 'resolved', title: `【事態収束】「${ev.title}」が収束`, detail: '臨時体制の整理統合を検討できます。' });
        });
        notifications.push({ type: 'resolved', title: `事態収束：${ev.title}`, body: '時事イベントに伴う追加需要が平常水準へ戻りました。', autoPause: false });
      } else {
        stillActive.push(ev);
      }
    });
    state.activeEvents = stillActive;

    const triggeredEvent = maybeTriggerEvent(state);
    if (triggeredEvent) {
      const pInfo = getEventPhaseInfo(triggeredEvent);
      notifications.push({
        type: 'event',
        severity: triggeredEvent.severity,
        title: `時事発生（${pInfo.curveLabel}）：${triggeredEvent.title}`,
        body: `${triggeredEvent.desc}\n💡 ${triggeredEvent.hint}`,
        autoPause: Boolean(state.settings && state.settings.pauseOnEvent)
      });
      state.organizations.forEach((org) => {
        const res = Models.runAutoFiscalStaff(state, org, true);
        if (res.hired > 0 && !org.aiControlled) {
          notifications.push({
            type: 'hr',
            title: `🕒 ${org.name} 会計年度任用職員 ${res.hired}名を自動任用`,
            body: `時事発生に伴い、繁忙分野へ定員外の応援人員を自動配置しました。`,
            autoPause: false
          });
        }
      });
    }

    // 定期機構改革日（4月1日 ／ または年2回設定時の10月1日）に予約改編案を一斉発令！
    state.organizations.forEach((org) => {
      Models.ensureOrgReorgState(org);
      if (org.pendingReorgs.length > 0 && Models.isScheduledReorgDay(state.date, org)) {
        const batchRes = Models.executePendingReorgsAction(state, org, 'scheduled');
        if (batchRes && batchRes.ok && batchRes.executed > 0) {
          notifications.push({
            type: 'reorg',
            title: `🏛️ ${org.name} ${state.date.month}月定期機構改革を一斉発令！`,
            body: `予定していた計 ${batchRes.executed}件の組織改編をまとめて実施しました。${batchRes.skipped > 0 ? `（競合スキップ ${batchRes.skipped}件・${batchRes.refunded}Pt返還）` : ''}`,
            autoPause: false
          });
        }
      }
    });

    computeInterGovEffects(state);
    state.organizations.forEach((org) => recalculateOrg(state, org, { smoothDemand: true }));

    state.organizations.forEach((org) => {
      let weightedShortage = 0;
      let surplusCount = 0;
      let totalBacklog = 0;
      const dScale = Math.max(1, org.demandScale || 1);

      const prF = (org.domainStats.pr_citizen && org.domainStats.pr_citizen.fulfillment) || 100;
      const prCushion = Models.clamp(1.18 - Math.min(130, prF) * 0.0022, 0.85, 1.18);

      Data.DOMAINS.forEach((d) => {
        const st = org.domainStats[d.id];
        const gap = st.demand - st.capacity;
        let maxIntensity = 0;
        (state.activeEvents || []).forEach((ev) => {
          if (ev.multipliers && ev.multipliers[d.id]) {
            const inten = getEventPhaseInfo(ev).intensity;
            if (inten > maxIntensity) maxIntensity = inten;
          }
        });
        const attentionWeight = 1.0 + 0.45 * maxIntensity;

        const deficitRatio = st.demand > 0 ? gap / st.demand : 0;
        if (deficitRatio > 0.10) {
          // 充足率90%未満の明確な不足分野でのみ残務が蓄積（平常運転90%以上での青天井膨張を防止）
          const excessGap = gap - st.demand * 0.10;
          st.backlog = Math.min(2500, Math.round((st.backlog + (excessGap / dScale) * 0.08) * 10) / 10);
          weightedShortage += Math.max(0, deficitRatio - 0.10) * attentionWeight;
        } else {
          const clearSpeed = Math.max(1.4, ((st.capacity - st.demand * 0.90) / dScale) * 0.24);
          st.backlog = Math.max(0, Math.round((st.backlog - clearSpeed) * 10) / 10);
          if (deficitRatio <= 0.04) surplusCount++;
        }
        totalBacklog += st.backlog;
      });

      let deltaDissat =
        weightedShortage > 0.4 ? (weightedShortage - 0.4) * 0.045 * prCushion : -(0.06 + (surplusCount / Data.DOMAINS.length) * 0.07);
      if (org.finance.fund < 0) deltaDissat += 0.12;
      if (org.spatialSummary && typeof org.spatialSummary.regionalNeglectPenalty === 'number' && org.spatialSummary.regionalNeglectPenalty > 0) {
        deltaDissat += org.spatialSummary.regionalNeglectPenalty;
      }
      const entUnitsNow = Models.getEnterpriseUnits ? Models.getEnterpriseUnits(org) : [];
      entUnitsNow.forEach((eu) => {
        const fi = (eu.enterpriseConfig && eu.enterpriseConfig.feeIndex) || 100;
        if (fi > 105) deltaDissat += (fi - 105) * 0.0022;
        else if (fi < 95) deltaDissat -= (95 - fi) * 0.0015;
      });

      org.dissatisfaction = Models.clamp(org.dissatisfaction + deltaDissat, 0, 100);
      org.trustRating = Models.clamp(100 - org.dissatisfaction * 0.85 - Math.min(15, totalBacklog * 0.02), 5, 99);
      if (GovSim.Campaigns) {
        GovSim.Campaigns.stepDailyCrisis(state, org).forEach((n) => notifications.push(n));
      }
    });

    // 1月1日：年代解禁の所掌事務チェック（1965/1995開始時の時代進行ドラマ）
    if (state.date.month === 1 && state.date.day === 1 && Juris && Juris.getNewlyUnlockedSubsForYear) {
      const unlocked = Juris.getNewlyUnlockedSubsForYear(state.date.year);
      if (unlocked.length > 0) {
        const names = unlocked.slice(0, 3).map((s) => `「${s.name}」`).join('・');
        const extra = unlocked.length > 3 ? ` ほか${unlocked.length - 3}件` : '';
        state.organizations.forEach((org) => {
          Models.addHistory(state, org, {
            category: 'event',
            subType: 'era',
            title: `【制度新設・時代解禁】${state.date.year}年 新事務 ${names}${extra}`,
            detail: '時代の進展に伴い、新たな法定・行政事務が所掌マップへ追加されました。'
          });
        });
        notifications.push({
          type: 'era',
          title: `📜 ${state.date.year}年 新制度解禁（${unlocked.length}件）`,
          body: `${names}${extra}が所掌マップへ追加されました。体制の見直しを検討してください。`,
          autoPause: false
        });
      }
    }

    if (Parliament && state.date.month === 2 && state.date.day === 1) {
      state.organizations.forEach((org) => {
        if (!org.aiControlled && Parliament.needsBudgetApprovalSoon(state, org)) {
          const parl = Parliament.ensureParliamentState(state, org);
          notifications.push({
            type: 'parliament',
            title: `🏛️ ${org.name} ${parl.assemblyName}・予算審議の時期です`,
            body: `3月末までに${state.date.year}年度予算案を可決しないと、4月から暫定予算（事業費−12%）になります。`,
            autoPause: false
          });
        }
      });
    }

    if (Parliament && state.date.month === 3 && state.date.day === 15) {
      state.organizations.forEach((org) => {
        if (org.aiControlled) Parliament.runAiBudgetApproval(state, org);
      });
    }

    if (state.date.month === 4 && state.date.day === 1) {
      if (Parliament) {
        state.organizations.forEach((org) => {
          const parl = Parliament.ensureParliamentState(state, org);
          if (parl.budgetApprovedYear < state.date.year) {
            parl.provisionalMode = true;
            if (!org.aiControlled) {
              notifications.push({
                type: 'parliament',
                severity: 'warn',
                title: `⚠️ ${org.name} 暫定予算で新年度入り（事業費−12%）`,
                body: `${parl.assemblyName}での予算承認が間に合いませんでした。議会ウィンドウから予算案を成立させてください。`,
                autoPause: false
              });
            }
          }
          if (state.date.year >= parl.nextElectionYear && state.date.month === parl.nextElectionMonth) {
            const evalRes = GovSim.Campaigns ? GovSim.Campaigns.evaluateTerm(state, org) : null;
            const elRes = Parliament.holdElection(state, org);
            if (!org.aiControlled) {
              if (evalRes && evalRes.record) {
                notifications.push({
                  type: 'election',
                  severity: evalRes.record.rank === 'D' ? 'warn' : 'info',
                  title: `🏆 ${org.name} 第${evalRes.record.termNo}期 任期評価【ランク ${evalRes.record.rank}】（${evalRes.record.total}点）`,
                  body: `${evalRes.record.title} ― ${evalRes.record.comment}${evalRes.bonusPt > 0 ? `（信任ボーナス +${evalRes.bonusPt}Pt）` : ''}`,
                  autoPause: false
                });
              }
              notifications.push({
                type: 'election',
                title: `🗳️ ${org.name} ${parl.assemblyName} 改選結果！`,
                body: `${elRes.summary}（次回の予算審議から新議席が反映されます）`,
                autoPause: false
              });
            }
          }
        });
      }
      state.organizations.forEach((org) => processAnnualAprilFirst(state, org));
      const activeOrgNow = state.organizations.find((o) => o.id === state.activeOrgId) || state.organizations[0];
      const repNow = activeOrgNow && activeOrgNow.lastRecruitReport;
      const recMsg = repNow
        ? repNow.totalShortfall > 0
          ? `【採用試験】募集${repNow.totalRequested}名→入庁${repNow.totalHired}名（平均${repNow.avgRatio.toFixed(1)}倍・⚠️定員割れ${repNow.totalShortfall}名！他機関・民間との競合に注意）`
          : `【採用試験】募集${repNow.totalRequested}名→全員確保（応募${repNow.totalApplicants}名・平均倍率${repNow.avgRatio.toFixed(1)}倍）`
        : '定期採用・定年退職・昇任発令および年次スナップショット記録が完了しました。';
      notifications.push({
        type: 'annual',
        severity: repNow && repNow.totalShortfall > 0 ? 'warn' : 'info',
        title: `${state.date.year}年（${Data.toWareki(state.date.year)}）4月1日 ― 新年度発足`,
        body: recMsg,
        autoPause: false
      });
    }

    if (state.date.day === 1) {
      if (Juris) {
        Juris.monthlyRelationDrift(state);
        Juris.maybeGenerateAiProposals(state).forEach((c) => {
          notifications.push({
            type: 'juris',
            title: `📨 ${c.ai.name}から業務移管の協議依頼`,
            body: `「${c.sub.name}」を引き取ってほしいとの依頼です${c.prop.funded ? '（財源付き）' : '（財源なし）'}。所掌・権限マップで回答してください。`,
            autoPause: false
          });
        });
      }
      state.organizations.forEach((org) => processMonthlyOrg(state, org));
      computeInterGovEffects(state);
      state.organizations.forEach((org) => {
        recalculateOrg(state, org);
        if (GovSim.Campaigns) {
          GovSim.Campaigns.stepMonthlyCrisis(state, org).forEach((n) => notifications.push(n));
          const unlockedAch = GovSim.Campaigns.checkAchievements(state, org);
          if (!org.aiControlled) {
            unlockedAch.forEach((ach) => {
              notifications.push({
                type: 'achievement',
                title: `🏅 実績解除：${ach.icon} ${ach.title}`,
                body: ach.desc,
                autoPause: false
              });
            });
          }
        }
      });
    }

    return notifications;
  }

  function createNewGameState(config) {
    config = config || {};
    const startYear = parseInt(config.startYear, 10) || 2025;
    const gameMode = config.gameMode === 'full_control' ? 'full_control' : 'single_ai';
    const selectedTier = config.selectedTier || 'municipality';
    const namingStyle = config.namingStyle || 'functional';
    const customName = String(config.customOrgName || '').trim();

    const era = Data.getEraForYear(startYear);

    const state = {
      version: '2.0.0',
      difficulty: Juris && Juris.DIFFICULTY_MAP[config.difficulty] ? config.difficulty : 'normal',
      seq: 100,
      startYear,
      date: { year: startYear, month: 4, day: 1 },
      totalDays: 0,
      currentEraId: era.id,
      gameMode,
      playerTier: selectedTier,
      namingStyle,
      activeOrgId: `org_${selectedTier}`,
      activeEvents: [],
      daysSinceLastEvent: 60,
      daysSinceLastEventResolved: 0,
      interGovEffects: {},
      settings: {
        pauseOnEvent: true
      },
      organizations: []
    };

    Data.ORG_TEMPLATES.forEach((tpl) => {
      const isAi = gameMode === 'single_ai' ? tpl.tier !== selectedTier : false;
      const org = Models.createOrganization(state, tpl, isAi, namingStyle, { randomize: config.randomizeStart !== false });
      if (tpl.tier === selectedTier && customName) {
        org.name = customName;
        const root = Models.getUnitById(org, org.rootUnitId);
        if (root) root.name = customName;
      }
      state.organizations.push(org);
    });

    if (Juris) Juris.ensureJurisdictionState(state);
    if (GovSim.GeoMap) {
      GovSim.GeoMap.ensureMapState(state, config.mapSeed);
      state.organizations.forEach((org) => {
        if (GovSim.GeoMap.seedInitialRegionalNetwork) {
          GovSim.GeoMap.seedInitialRegionalNetwork(state, org);
          let rawSalaryUnits = 0;
          org.staff.forEach((s) => {
            const p = Models.getPositionById(org, s.positionId);
            rawSalaryUnits += p ? p.salaryMult : 1.0;
          });
          if (rawSalaryUnits > 0) {
            org.personnelBudgetUnitScale = ((org.annualBudgetManYen / 12) * 0.162) / rawSalaryUnits;
          }
          org.initialStaffCount = org.staff.length;
        }
      });
    }
    if (Parliament) state.organizations.forEach((org) => Parliament.ensureParliamentState(state, org));
    computeInterGovEffects(state);
    state.organizations.forEach((org) => {
      recalculateOrg(state, org, { forceSnapDemand: true });
      if (Juris) {
        // 全庁DX補正などが前回充足率に依存するため、3回反復して目標充足率へ収束させる
        const seedTargets = {};
        for (let it = 0; it < 3; it++) {
          Juris.calibrateDifficulty(state, org, state.difficulty, seedTargets);
          recalculateOrg(state, org, { forceSnapDemand: true });
        }
        for (let settle = 0; settle < 4; settle++) {
          const pDx = org.domainStats.digital_dx ? org.domainStats.digital_dx.fulfillment : 0;
          const pGa = org.domainStats.general_affairs ? org.domainStats.general_affairs.fulfillment : 0;
          recalculateOrg(state, org, { forceSnapDemand: true });
          const nDx = org.domainStats.digital_dx ? org.domainStats.digital_dx.fulfillment : 0;
          const nGa = org.domainStats.general_affairs ? org.domainStats.general_affairs.fulfillment : 0;
          if (nDx === pDx && nGa === pGa) break;
        }
        org.basePower = Juris.computePower(state, org);
      }
      org.lastMonthlyReorgGain = computeMonthlyReorgPointGain(org);
      const fin = computeMonthlyFinance(state, org);
      org.finance.lastMonthlyRevenue = fin.monthlyRevenue;
      org.finance.lastMonthlySalary = fin.salaryTotal;
      org.finance.lastMonthlyWelfare = fin.welfareTotal;
      org.finance.lastMonthlyPublicWorks = fin.publicWorksTotal;
      org.finance.lastMonthlySocialWelfare = fin.socialWelfareTotal;
      org.finance.lastMonthlyIndustryDx = fin.industryDxTotal;
      org.finance.lastMonthlyOverhead = fin.overheadTotal;
      org.finance.lastMonthlyBalance = fin.balance;
      org.finance.personnelRatioPct = fin.personnelRatioPct;

      org.metricsHistory.push({
        label: `${startYear}/04`,
        year: startYear,
        month: 4,
        staffCount: org.staff.length,
        dissatisfaction: org.dissatisfaction,
        fulfillment: 100,
        fund: org.finance.fund,
        revenue: fin.monthlyRevenue,
        expense: fin.totalExpense,
        balance: fin.balance
      });
      Models.captureSnapshot(state, org, `${startYear}年（${Data.toWareki(startYear)}）4月 発足時編成`, 'initial');
    });

    return state;
  }

  GovSim.Sim = {
    getWelfareEffects,
    computeInterGovEffects,
    getEventPhaseInfo,
    createEventInstance,
    computeMonthlyReorgPointGain,
    recalculateOrg,
    computeMonthlyFinance,
    runAiGovernor,
    stepDay,
    createNewGameState
  };
})();
