(function () {
  'use strict';

  const GovSim = (window.GovSim = window.GovSim || {});
  const Data = GovSim.Data;
  const Models = GovSim.Models;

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
      monthlyCostPerStaff: 0
    };

    const enabled = (org.hrPolicy && org.hrPolicy.welfare) || {};
    Data.WELFARE_POLICIES.forEach((p) => {
      if (enabled[p.id] && currentYear >= p.minYear) {
        eff.monthlyCostPerStaff += p.costPerStaff;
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

  // 1組織の高速一括再計算（O(U + N) ツリー集計キャッシュ付き）
  function recalculateOrg(state, org) {
    const year = state.date.year;
    const era = Data.getEraForYear(year);
    const welfareEff = getWelfareEffects(org, year);
    const interGov = state.interGovEffects || {
      nationalGrantMult: 1.0,
      nationalPolicyEff: 1.0,
      prefRegionalSupport: 1.0,
      localSpillover: {}
    };

    // 高速参照用の職制マップと子部署マップを作成
    const posMap = {};
    org.positions.forEach((p) => {
      posMap[p.id] = p;
    });

    const childrenMap = {};
    org.units.forEach((u) => {
      childrenMap[u.id] = [];
    });
    org.units.forEach((u) => {
      if (u.parentId && childrenMap[u.parentId]) {
        childrenMap[u.parentId].push(u);
      }
    });

    const staffByUnit = {};
    const salaryRatio = ((org.hrPolicy && org.hrPolicy.salaryIndex) || 100) / 100;
    org.staff.forEach((s) => {
      const key = s.unitId || '__idle__';
      if (!staffByUnit[key]) staffByUnit[key] = [];
      staffByUnit[key].push(s);
    });

    // ボトムアップ再帰で各部署の現員・定員・人件費をO(U+N)で集計キャッシュ
    function computeAgg(unitId) {
      const u = Models.getUnitById(org, unitId);
      if (!u) return { directHeadcount: 0, headcount: 0, quota: 0, directSalaryCost: 0, totalSalaryCost: 0 };
      const directList = staffByUnit[u.id] || [];
      let directSalary = 0;
      for (let i = 0; i < directList.length; i++) {
        const pos = posMap[directList[i].positionId] || org.positions[org.positions.length - 1];
        directSalary += 35 * (pos ? pos.salaryMult : 0.9) * salaryRatio;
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

    const yearsElapsed = Math.max(0, year - state.startYear);
    const organicGrowth = 1 + Math.min(0.35, yearsElapsed * 0.008);
    const dScale = org.demandScale || 1.0;

    // 1. 各分野の現在需要算出
    const demands = {};
    Data.DOMAINS.forEach((d) => {
      const tierWeight = org.domainWeights[d.id] || 1.0;
      const eraMult = (era.multipliers && era.multipliers[d.id]) || 1.0;
      let eventMult = 1.0;
      (state.activeEvents || []).forEach((ev) => {
        if (ev.multipliers && ev.multipliers[d.id]) eventMult *= ev.multipliers[d.id];
      });
      const spillover =
        org.tier !== 'municipality' && interGov.localSpillover[d.id] ? interGov.localSpillover[d.id] : 1.0;

      const rawDemand = d.baseDemand * tierWeight * eraMult * eventMult * dScale * organicGrowth * spillover;
      demands[d.id] = Math.max(10, Math.round(rawDemand));
    });

    // 2. 組織全体の縦割り・DX補正
    const middleUnits = org.units.filter((u) => u.parentId !== null && (childrenMap[u.id] || []).length > 0);
    const opUnits = org.units.filter((u) => u.parentId !== null && ((u.domains && u.domains.length > 0) || (childrenMap[u.id] || []).length === 0));

    let siloMult = 1.0;
    if (opUnits.length > 0 && middleUnits.length > opUnits.length * 0.85) {
      const excess = middleUnits.length - opUnits.length * 0.85;
      siloMult = 1.0 - Math.min(0.18, excess * 0.02) * welfareEff.siloPenaltyMult;
    }

    const prevDxFulfill =
      (org.domainStats && org.domainStats.digital_dx && org.domainStats.digital_dx.fulfillment) || 96;
    const dxOrgBonus = Models.clamp(0.94 + Math.min(130, prevDxFulfill) * 0.0012, 0.92, 1.12);

    // 同一業務を抱える部署数（標準3〜4係までは専門分担として適正、過度に細分化・乱立すると二重行政ロス）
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
    Data.DOMAINS.forEach((d) => {
      capacities[d.id] = 0;
    });

    // 3. 各部署の出力・診断値算出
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
        focusMult = 0.97;
        focusTag = '2業務兼務 (-3%)';
      } else if (uDomains.length === 3) {
        focusMult = 0.85;
        focusTag = '多業務分散 (-15%)';
      } else if (uDomains.length >= 4) {
        focusMult = 0.72;
        focusTag = '業務過多混乱 (-28%)';
      }

      // 大規模対応：1つの末端部署が32名を超えるとスパン・オブ・コントロール過密減衰（分割を促す）
      let spanMult = 1.0;
      if (directStaff.length > 32) {
        spanMult = Math.max(0.75, 1.0 - (directStaff.length - 32) * 0.012);
      }

      // ライン管理職または4級（係長級）以上がいれば統率ボーナス
      let hasLeader = false;
      let avgFamiliarity = 0;
      let avgFatigue = 0;
      for (let i = 0; i < directStaff.length; i++) {
        const s = directStaff[i];
        const p = posMap[s.positionId];
        if (p && (p.roleType === 'line_manager' || p.grade >= 4)) hasLeader = true;
        avgFamiliarity += s.familiarity;
        avgFatigue += s.fatigue;
      }
      if (directStaff.length > 0) {
        avgFamiliarity = Math.round(avgFamiliarity / directStaff.length);
        avgFatigue = Math.round(avgFatigue / directStaff.length);
      }
      const leaderMult = directStaff.length > 0 ? (hasLeader ? 1.05 : 0.92) : 1.0;

      let unitTotalOutput = 0;

      if (isOp && uDomains.length > 0 && directStaff.length > 0) {
        let domDemandSum = 0;
        uDomains.forEach((dId) => {
          domDemandSum += demands[dId] || 30;
        });

        uDomains.forEach((dId) => {
          const domDef = Data.DOMAIN_MAP[dId];
          if (!domDef) return;
          const share = domDemandSum > 0 ? (demands[dId] || 30) / domDemandSum : 1 / uDomains.length;

          // 大規模省庁では1分野を3〜5係（企画係・基準係・監査係など）で分担するのが自然なため、6部署以上乱立時から重複調整ロス発生
          const dupCount = domainUnitCount[dId] || 1;
          const dupMult = dupCount <= 5 ? 1.0 : Math.max(0.76, 1.0 - (dupCount - 5) * 0.05);

          let domainOut = 0;
          for (let i = 0; i < directStaff.length; i++) {
            const st = directStaff[i];
            const pos = posMap[st.positionId];
            const rawStat =
              st.stats.clerical * 0.34 +
              st.stats.expertise * 0.32 +
              st.stats.policy * 0.18 +
              st.stats.coordination * 0.16;
            let individual = rawStat / 5.15;

            // 専門スタッフ職（参事官・主幹・専門官・独自専門職）ボーナス
            if (pos && pos.roleType === 'specialist') {
              individual *= 1.14;
            } else if (pos && pos.grade >= 6) {
              individual *= 1.06;
            }

            if (domDef.jobTypes.indexOf(st.jobType) !== -1) individual *= 1.24;
            if (st.specialties.indexOf(dId) !== -1) individual *= 1.14;
            let qualMatched = false;
            for (let q = 0; q < st.qualifications.length; q++) {
              if (domDef.quals.indexOf(st.qualifications[q]) !== -1) {
                qualMatched = true;
                break;
              }
            }
            if (qualMatched) individual *= 1.15;

            const famMult = 0.70 + (st.familiarity / 100) * 0.35;
            const moraleMult = 0.82 + (st.morale / 100) * 0.26;
            const fatigueMult = st.fatigue > 70 ? Math.max(0.62, 1.0 - (st.fatigue - 70) * 0.012) : 1.0;

            domainOut += individual * famMult * moraleMult * fatigueMult;
          }

          const effectiveOut =
            domainOut *
            share *
            focusMult *
            spanMult *
            leaderMult *
            dupMult *
            siloMult *
            dxOrgBonus *
            welfareEff.outputMult *
            interGov.nationalPolicyEff *
            (org.tier === 'municipality' || org.tier === 'agency' ? interGov.prefRegionalSupport : 1.0);

          capacities[dId] += effectiveOut;
          unitTotalOutput += effectiveOut;
        });
      }

      const efficiencyPct = Math.round(
        focusMult * spanMult * leaderMult * siloMult * dxOrgBonus * welfareEff.outputMult * 100
      );

      u.diagnostics = {
        directCount: directStaff.length,
        hasLeader,
        avgFamiliarity,
        avgFatigue,
        focusTag,
        efficiencyPct,
        unitTotalOutput: Math.round(unitTotalOutput * 10) / 10
      };
    });

    Data.DOMAINS.forEach((d) => {
      const prev = org.domainStats[d.id] || { backlog: 0 };
      const dem = demands[d.id];
      const cap = Math.round(capacities[d.id]);
      const fulfillment = dem > 0 ? Math.round((cap / dem) * 100) : 100;
      org.domainStats[d.id] = {
        demand: dem,
        capacity: cap,
        fulfillment,
        backlog: prev.backlog || 0,
        assignedUnits: domainUnitCount[d.id] || 0
      };
    });

    org.siloMult = siloMult;
    org.dxOrgBonus = dxOrgBonus;
    org.idleStaffCount = (staffByUnit.__idle__ || []).length;
  }

  // 月次財政収支計算（円グラフ用の5項目内訳も同時に返却）
  function computeMonthlyFinance(state, org) {
    const year = state.date.year;
    const welfareEff = getWelfareEffects(org, year);
    const interGov = state.interGovEffects || { nationalGrantMult: 1.0 };

    const taxF = (org.domainStats.tax_rev && org.domainStats.tax_rev.fulfillment) || 100;
    const taxFactor = Models.clamp(0.82 + Math.min(120, taxF) * 0.0022, 0.80, 1.09);

    const budF = (org.domainStats.budget_fin && org.domainStats.budget_fin.fulfillment) || 100;
    const overheadSave = Models.clamp(1.16 - Math.min(125, budF) * 0.0022, 0.86, 1.16);

    let eventGrantMod = 1.0;
    (state.activeEvents || []).forEach((ev) => {
      if (ev.grantMod) eventGrantMod *= ev.grantMod;
    });

    const yearsElapsed = Math.max(0, year - state.startYear);
    const scaleGrowth = 1 + Math.min(0.35, yearsElapsed * 0.008) + (org.finance.economyGrowthBonus || 0);

    const monthlyRevenue = Math.round(
      (org.baseAnnualGrant / 12) * taxFactor * interGov.nationalGrantMult * eventGrantMod * scaleGrowth
    );

    // 1. 給与人件費（rootのagg.totalSalaryCost + 待機職員分）
    const rootU = Models.getUnitById(org, org.rootUnitId);
    let salaryTotal = rootU && rootU.agg ? rootU.agg.totalSalaryCost : 0;
    const salaryRatio = ((org.hrPolicy && org.hrPolicy.salaryIndex) || 100) / 100;
    org.staff.forEach((s) => {
      if (!s.unitId) {
        const pos = Models.getPositionById(org, s.positionId);
        salaryTotal += Math.round(35 * (pos ? pos.salaryMult : 0.85) * salaryRatio);
      }
    });

    // 2. 福利厚生費
    const welfareTotal = Math.round(org.staff.length * welfareEff.monthlyCostPerStaff);

    // 3. 行政事業運営費（各分野の供給活動に伴う直接事業費）
    let totalDemandScale = 0;
    Data.DOMAINS.forEach((d) => {
      totalDemandScale += (org.domainStats[d.id] && org.domainStats[d.id].demand) || 0;
    });
    const operationsTotal = Math.round(totalDemandScale * 0.145 * overheadSave);

    // 4. 部局・庁舎維持管理費
    let largeCount = 0;
    let mediumCount = 0;
    let smallCount = 0;
    org.units.forEach((u) => {
      if (u.parentId === null) return;
      if (u.overheadTier === 'large') largeCount++;
      else if (u.overheadTier === 'medium') mediumCount++;
      else smallCount++;
    });
    const rawOverhead = org.staff.length * 4.2 + largeCount * 95 + mediumCount * 38 + smallCount * 12;
    const overheadTotal = Math.round(rawOverhead * overheadSave);

    const totalExpense = salaryTotal + welfareTotal + operationsTotal + overheadTotal;
    const balance = monthlyRevenue - totalExpense;

    return {
      monthlyRevenue,
      salaryTotal,
      welfareTotal,
      operationsTotal,
      overheadTotal,
      totalExpense,
      balance
    };
  }

  // AI自律運営ロジック（他機関AI運営用）
  function runAiGovernor(state, org) {
    if (!org.aiControlled) return;

    const unassignedDomains = Data.DOMAINS.filter(
      (d) => !org.domainStats[d.id] || org.domainStats[d.id].assignedUnits === 0
    );
    const opUnits = org.units.filter((u) => Models.isOperationalUnit(org, u));

    unassignedDomains.forEach((d) => {
      const lightUnit = opUnits.find((u) => (u.domains || []).length <= 1);
      if (lightUnit) {
        Models.updateUnitAction(state, org, lightUnit.id, {
          domains: (lightUnit.domains || []).concat([d.id]),
          memo: 'AI自動編成：空白業務の所掌割当'
        });
      }
    });

    let worstDomain = null;
    let worstFulfill = 74;
    Data.DOMAINS.forEach((d) => {
      const st = org.domainStats[d.id];
      if (st && st.fulfillment < worstFulfill) {
        worstFulfill = st.fulfillment;
        worstDomain = d;
      }
    });

    if (worstDomain) {
      const handlingUnits = org.units.filter((u) => u.domains && u.domains.indexOf(worstDomain.id) !== -1);
      if (handlingUnits.length > 0) {
        const target = handlingUnits[0];
        const stepSize = Math.max(2, Math.round(org.staff.length * 0.012));
        if (target.domains.length >= 2 && org.units.length < 130) {
          // 多業務部署ならAIが「分割」機能を使って専門係を独立させる！
          const otherDomains = target.domains.filter((id) => id !== worstDomain.id);
          Models.splitUnitAction(state, org, target.id, {
            nameA: target.name,
            unitTypeA: target.unitType,
            domainsA: otherDomains,
            quotaA: Math.max(6, Math.round(target.quota * 0.55)),
            nameB: `${worstDomain.shortName}対策係`,
            unitTypeB: '係',
            domainsB: [worstDomain.id],
            quotaB: Math.max(8, Math.round(target.quota * 0.65)),
            memo: `AI自動分割：「${worstDomain.name}」需要急増への専門対応`
          });
        } else {
          Models.updateUnitAction(state, org, target.id, {
            quota: target.quota + stepSize,
            memo: `AI定員改定：「${worstDomain.name}」繁忙に伴う増員`
          });
        }
      }

      if (org.finance.fund > org.baseAnnualGrant * 0.15) {
        const hireNum = Math.max(1, Math.round(org.staff.length * 0.008));
        Models.emergencyRecruitAction(state, org, worstDomain.jobTypes[0] || 'admin', hireNum, null);
      }
    }

    if (org.idleStaffCount > 0) {
      Models.autoAssignStaffAction(state, org, true, true);
    }
  }

  // 月次処理（毎月1日）
  function processMonthlyOrg(state, org) {
    const year = state.date.year;
    const welfareEff = getWelfareEffects(org, year);

    const hrFulfill = (org.domainStats.hr_labor && org.domainStats.hr_labor.fulfillment) || 100;
    const hrCareBonus = Models.clamp(hrFulfill / 100, 0.75, 1.2);

    const indFulfill = (org.domainStats.industry_tour && org.domainStats.industry_tour.fulfillment) || 100;
    if (indFulfill >= 102) {
      org.finance.economyGrowthBonus = Math.min(0.28, (org.finance.economyGrowthBonus || 0) + 0.0015);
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

      if (workloadRatio > 1.08) {
        const gain = (workloadRatio - 1.0) * 15 * welfareEff.fatigueGainMult;
        st.fatigue = Models.clamp(Math.round(st.fatigue + gain), 0, 100);
      } else {
        const recov = (6.5 + (1.08 - workloadRatio) * 6) * welfareEff.fatigueRecoveryMult * hrCareBonus;
        st.fatigue = Models.clamp(Math.round(st.fatigue - recov), 0, 100);
      }

      const fatigueDrag = st.fatigue > 55 ? (st.fatigue - 55) * 0.45 : 0;
      const moraleTarget = Models.clamp(75 + salaryBonus + welfareEff.moraleTargetBonus - fatigueDrag, 25, 98);
      st.morale = Models.clamp(Math.round(st.morale + (moraleTarget - st.morale) * 0.28), 15, 100);

      if (Math.random() < 0.24 * welfareEff.skillGrowthMult) {
        const statKeys = ['clerical', 'policy', 'coordination', 'expertise'];
        const key = Models.pick(statKeys);
        if (st.stats[key] < 97) st.stats[key] += 1;
      }
    }

    // プレイヤー組織の個別オートメーション実行
    if (!org.aiControlled && org.automation) {
      if (org.automation.autoQuotaTune && state.date.month % 3 === 0) {
        org.units.forEach((u) => {
          if (!u.domains || u.domains.length !== 1) return;
          const ds = org.domainStats[u.domains[0]];
          if (ds && ds.fulfillment < 78 && u.quota < 40) u.quota += 2;
          else if (ds && ds.fulfillment > 140 && u.quota > 6) u.quota -= 1;
        });
      }
      if (org.automation.autoStaffAssign) {
        if (org.idleStaffCount > 0) {
          Models.autoAssignStaffAction(state, org, true, true);
        } else if (state.date.month === 4 || state.date.month === 10) {
          // 春・秋の年2回、欠員・過員の緩やかな自動補充を実行
          Models.autoAssignStaffAction(state, org, false, true);
        }
      }
    }

    const fin = computeMonthlyFinance(state, org);
    org.finance.fund += fin.balance;
    org.finance.lastMonthlyRevenue = fin.monthlyRevenue;
    org.finance.lastMonthlySalary = fin.salaryTotal;
    org.finance.lastMonthlyWelfare = fin.welfareTotal;
    org.finance.lastMonthlyOperations = fin.operationsTotal;
    org.finance.lastMonthlyOverhead = fin.overheadTotal;
    org.finance.lastMonthlyBalance = fin.balance;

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

  // 年度初日処理（毎年4月1日）
  function processAnnualAprilFirst(state, org) {
    const year = state.date.year;
    const era = Data.getEraForYear(year);
    const welfareEff = getWelfareEffects(org, year);
    const retirementAge = year >= 2023 ? 63 : year >= 1998 ? 61 : 60;

    let retiredCount = 0;
    let quitCount = 0;
    let promotedCount = 0;
    const survivors = [];
    const autoPromote = org.aiControlled || (org.automation && org.automation.autoPromote);

    for (let i = 0; i < org.staff.length; i++) {
      const st = org.staff[i];
      st.age += 1;
      st.serviceYears += 1;

      if (st.age >= retirementAge) {
        retiredCount++;
        continue;
      }

      let quitProb = 0.016 * welfareEff.quitRateMult;
      if (org.hrPolicy.salaryIndex < 95) quitProb += (95 - org.hrPolicy.salaryIndex) * 0.0028;
      if (st.morale < 55) quitProb += (55 - st.morale) * 0.0022;
      if (st.fatigue > 80) quitProb += 0.035;
      if (Math.random() < quitProb && org.staff.length > 40) {
        quitCount++;
        continue;
      }

      // 自動年次昇任（1級〜9級まで経験年数と能力に応じて昇格、独自創設職のスタッフは勝手に上書きしない配慮付き！）
      if (autoPromote) {
        const curPos = Models.getPositionById(org, st.positionId);
        if (curPos && !curPos.isCustom && curPos.grade < 9) {
          const minYearsForNext = (curPos.grade + 1) * 2.8;
          if (st.serviceYears >= minYearsForNext && Math.random() < 0.24) {
            const nextPos = Models.findDefaultPositionForGrade(org, curPos.grade + 1, curPos.roleType);
            if (nextPos && nextPos.id !== curPos.id) {
              st.positionId = nextPos.id;
              promotedCount++;
            }
          }
        }
      }

      survivors.push(st);
    }
    org.staff = survivors;

    // 新規採用数の決定（自動算定ONなら退職補充＋定員比で算出）
    let plannedRecruits = org.hrPolicy.annualRecruitCount;
    if (org.aiControlled || (org.automation && org.automation.autoAnnualRecruit)) {
      const rootAgg = Models.getUnitAggregate(org, org.rootUnitId);
      const shortage = rootAgg.quota - org.staff.length;
      plannedRecruits = Models.clamp(
        Math.round((retiredCount + quitCount) * 0.9 + Math.max(0, shortage * 0.45)),
        2,
        Math.max(20, Math.round(rootAgg.quota * 0.09))
      );
      org.hrPolicy.annualRecruitCount = plannedRecruits;
    }

    const salaryQ = ((org.hrPolicy.salaryIndex || 100) - 100) * 0.5;
    const recruitQuality = Math.round(salaryQ + welfareEff.recruitQualityBonus + (era.recruitmentEase - 1) * 14);
    const focusJob = org.hrPolicy.recruitFocusJob || 'auto';

    let lowestDomain = Data.DOMAINS[0];
    let lowestVal = 999;
    Data.DOMAINS.forEach((d) => {
      const f = (org.domainStats[d.id] && org.domainStats[d.id].fulfillment) || 100;
      if (f < lowestVal) {
        lowestVal = f;
        lowestDomain = d;
      }
    });

    for (let i = 0; i < plannedRecruits; i++) {
      let jt = focusJob;
      if (jt === 'auto') {
        jt = i % 3 === 0 ? lowestDomain.jobTypes[0] : Models.pick(Data.JOB_TYPES).id;
      }
      org.staff.push(
        Models.generateStaff(state, org, {
          jobType: jt,
          isNewGrad: true,
          qualityBonus: recruitQuality,
          unitId: null
        })
      );
    }

    if (org.aiControlled || (org.automation && org.automation.autoStaffAssign)) {
      Models.autoAssignStaffAction(state, org, true, true);
    }

    Models.addHistory(state, org, {
      category: 'hr',
      subType: 'annual',
      title: `【${Data.toWareki(year)}度 定期人事】新卒 ${plannedRecruits}名入庁 ／ 定年退職 ${retiredCount}名・離職 ${quitCount}名${promotedCount > 0 ? `・昇任 ${promotedCount}名` : ''}`,
      detail: `年度当初の総職員数：${org.staff.length.toLocaleString()}名`
    });

    recalculateOrg(state, org);
    Models.captureSnapshot(state, org, `${year}年（${Data.toWareki(year)}）4月 当初体制`, 'annual');
  }

  function maybeTriggerEvent(state) {
    state.daysSinceLastEvent = (state.daysSinceLastEvent || 0) + 1;
    if ((state.activeEvents || []).length >= 2) return null;
    if (state.daysSinceLastEvent < 45) return null;
    if (Math.random() > 0.018) return null;

    const year = state.date.year;
    const activeIds = (state.activeEvents || []).map((e) => e.id);
    const candidates = Data.EVENTS.filter(
      (ev) => year >= ev.minYear && year <= ev.maxYear && activeIds.indexOf(ev.id) === -1
    );
    if (candidates.length === 0) return null;

    const chosen = Models.pick(candidates);
    const instance = {
      uid: Models.nextId(state, 'ev'),
      id: chosen.id,
      title: chosen.title,
      severity: chosen.severity,
      desc: chosen.desc,
      hint: chosen.hint,
      multipliers: Object.assign({}, chosen.multipliers),
      grantMod: chosen.grantMod || 1.0,
      startedDate: Models.formatDateFull(state.date),
      remainingDays: chosen.durationDays,
      totalDays: chosen.durationDays
    };

    state.activeEvents.push(instance);
    state.daysSinceLastEvent = 0;

    state.organizations.forEach((org) => {
      Models.addHistory(state, org, {
        category: 'event',
        subType: chosen.severity,
        title: `【時事発生】${chosen.title}`,
        detail: chosen.desc
      });
    });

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
    advanceCalendarOneDay(state.date);
    state.totalDays = (state.totalDays || 0) + 1;

    const era = Data.getEraForYear(state.date.year);
    if (era.id !== state.currentEraId) {
      state.currentEraId = era.id;
      state.organizations.forEach((org) => {
        Models.addHistory(state, org, {
          category: 'event',
          subType: 'era',
          title: `【時代転換】「${era.name}」へ突入`,
          detail: era.summary
        });
      });
      notifications.push({
        type: 'era',
        title: `時代が「${era.name}」へ移り変わりました`,
        body: era.summary,
        autoPause: true
      });
    }

    const stillActive = [];
    (state.activeEvents || []).forEach((ev) => {
      ev.remainingDays -= 1;
      if (ev.remainingDays <= 0) {
        state.organizations.forEach((org) => {
          Models.addHistory(state, org, {
            category: 'event',
            subType: 'resolved',
            title: `【事態収束】「${ev.title}」の緊急局面が収束`,
            detail: '臨時増設した部署の統合・見直しを検討できます。'
          });
        });
        notifications.push({
          type: 'resolved',
          title: `事態収束：${ev.title}`,
          body: '急増していた緊急需要が平常水準へ戻りました。',
          autoPause: false
        });
      } else {
        stillActive.push(ev);
      }
    });
    state.activeEvents = stillActive;

    const triggeredEvent = maybeTriggerEvent(state);
    if (triggeredEvent) {
      notifications.push({
        type: 'event',
        severity: triggeredEvent.severity,
        title: `緊急時事：${triggeredEvent.title}`,
        body: `${triggeredEvent.desc}\n💡 ${triggeredEvent.hint}`,
        autoPause: Boolean(state.settings && state.settings.pauseOnEvent)
      });
    }

    computeInterGovEffects(state);
    state.organizations.forEach((org) => {
      recalculateOrg(state, org);
    });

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
        let attentionWeight = 1.0;
        (state.activeEvents || []).forEach((ev) => {
          if (ev.multipliers && ev.multipliers[d.id]) attentionWeight = 1.65;
        });

        if (gap > 0) {
          st.backlog = Math.min(9999, Math.round((st.backlog + (gap / dScale) * 0.14) * 10) / 10);
          weightedShortage += (gap / Math.max(20, st.demand)) * attentionWeight;
        } else {
          const clearSpeed = Math.max(1.2, ((st.capacity - st.demand) / dScale) * 0.25);
          st.backlog = Math.max(0, Math.round((st.backlog - clearSpeed) * 10) / 10);
          surplusCount++;
        }
        totalBacklog += st.backlog;
      });

      let deltaDissat = 0;
      if (weightedShortage > 0.35) {
        deltaDissat = (weightedShortage - 0.25) * 0.11 * prCushion;
      } else {
        deltaDissat = -(0.07 + (surplusCount / 16) * 0.09);
      }
      if (org.finance.fund < 0) deltaDissat += 0.12;

      org.dissatisfaction = Models.clamp(org.dissatisfaction + deltaDissat, 0, 100);
      org.trustRating = Models.clamp(100 - org.dissatisfaction * 0.85 - Math.min(15, totalBacklog * 0.02), 5, 99);
    });

    if (state.date.month === 4 && state.date.day === 1) {
      state.organizations.forEach((org) => {
        processAnnualAprilFirst(state, org);
      });
      notifications.push({
        type: 'annual',
        title: `${state.date.year}年（${Data.toWareki(state.date.year)}）4月1日 ― 新年度発足`,
        body: '定年退職・新規採用・年次昇任および組織図スナップショット保存が完了しました。',
        autoPause: false
      });
    }

    if (state.date.day === 1) {
      state.organizations.forEach((org) => {
        processMonthlyOrg(state, org);
      });
      computeInterGovEffects(state);
      state.organizations.forEach((org) => {
        recalculateOrg(state, org);
      });
    }

    return notifications;
  }

  function createNewGameState(config) {
    config = config || {};
    const startYear = parseInt(config.startYear, 10) || 2025;
    const gameMode = config.gameMode === 'full_control' ? 'full_control' : 'single_ai';
    const selectedTier = config.selectedTier || 'municipality';
    const customName = String(config.customOrgName || '').trim();

    const era = Data.getEraForYear(startYear);

    const state = {
      version: '0.2.0',
      seq: 100,
      startYear,
      date: { year: startYear, month: 4, day: 1 },
      totalDays: 0,
      currentEraId: era.id,
      gameMode,
      playerTier: selectedTier,
      activeOrgId: `org_${selectedTier}`,
      activeEvents: [],
      daysSinceLastEvent: 20,
      interGovEffects: {},
      settings: {
        pauseOnEvent: true
      },
      organizations: []
    };

    Data.ORG_TEMPLATES.forEach((tpl) => {
      const isAi = gameMode === 'single_ai' ? tpl.tier !== selectedTier : false;
      const org = Models.createOrganization(state, tpl, isAi);
      if (tpl.tier === selectedTier && customName) {
        org.name = customName;
        const root = Models.getUnitById(org, org.rootUnitId);
        if (root) root.name = customName;
      }
      state.organizations.push(org);
    });

    computeInterGovEffects(state);
    state.organizations.forEach((org) => {
      recalculateOrg(state, org);
      const fin = computeMonthlyFinance(state, org);
      org.finance.lastMonthlyRevenue = fin.monthlyRevenue;
      org.finance.lastMonthlySalary = fin.salaryTotal;
      org.finance.lastMonthlyWelfare = fin.welfareTotal;
      org.finance.lastMonthlyOperations = fin.operationsTotal;
      org.finance.lastMonthlyOverhead = fin.overheadTotal;
      org.finance.lastMonthlyBalance = fin.balance;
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
    recalculateOrg,
    computeMonthlyFinance,
    runAiGovernor,
    stepDay,
    createNewGameState
  };
})();
