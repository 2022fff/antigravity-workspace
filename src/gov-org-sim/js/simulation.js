(function () {
  'use strict';

  const GovSim = (window.GovSim = window.GovSim || {});
  const Data = GovSim.Data;
  const Models = GovSim.Models;

  // 福利厚生の総合補正集計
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

  // 国・都道府県・市町村・団体間の相互波及効果を計算
  function computeInterGovEffects(state) {
    const effects = {
      nationalGrantMult: 1.0,
      nationalPolicyEff: 1.0,
      prefRegionalSupport: 1.0,
      localSpillover: {} // domainId -> extra multiplier
    };
    if (!state.organizations || state.organizations.length === 0) return effects;

    const ministry = state.organizations.find((o) => o.tier === 'ministry');
    const pref = state.organizations.find((o) => o.tier === 'prefecture');
    const muni = state.organizations.find((o) => o.tier === 'municipality');

    if (ministry && ministry.domainStats) {
      const finF = (ministry.domainStats.budget_fin && ministry.domainStats.budget_fin.fulfillment) || 100;
      const dxF = (ministry.domainStats.digital_dx && ministry.domainStats.digital_dx.fulfillment) || 100;
      // 国の行財政・DXが充実していると地方への交付金・標準化支援が向上
      effects.nationalGrantMult = Models.clamp(0.92 + (finF / 100) * 0.10, 0.88, 1.06);
      effects.nationalPolicyEff = Models.clamp(0.96 + (dxF / 100) * 0.06, 0.94, 1.05);
    }

    if (pref && pref.domainStats) {
      const medF = (pref.domainStats.medical_hosp && pref.domainStats.medical_hosp.fulfillment) || 100;
      const disF = (pref.domainStats.disaster && pref.domainStats.disaster.fulfillment) || 100;
      effects.prefRegionalSupport = Models.clamp(0.95 + ((medF + disF) / 200) * 0.08, 0.92, 1.06);
    }

    // 基礎自治体が特定分野で深刻な残務を抱えると、県や公社・国へ広域応援需要が波及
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

  // 1組織の需要・供給能力・部署診断の再計算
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

    const yearsElapsed = Math.max(0, year - state.startYear);
    const organicGrowth = 1 + Math.min(0.35, yearsElapsed * 0.008);

    // 1. 各分野の現在需要を算出
    const demands = {};
    Data.DOMAINS.forEach((d) => {
      const tierWeight = org.domainWeights[d.id] || 1.0;
      const eraMult = (era.multipliers && era.multipliers[d.id]) || 1.0;
      let eventMult = 1.0;
      (state.activeEvents || []).forEach((ev) => {
        if (ev.multipliers && ev.multipliers[d.id]) {
          eventMult *= ev.multipliers[d.id];
        }
      });
      const spillover =
        org.tier !== 'municipality' && interGov.localSpillover[d.id] ? interGov.localSpillover[d.id] : 1.0;

      const rawDemand = d.baseDemand * tierWeight * eraMult * eventMult * org.scale * organicGrowth * spillover;
      demands[d.id] = Math.max(8, Math.round(rawDemand));
    });

    // 2. 組織全体の構造補正（縦割り・DX・中間管理職比率）
    const middleUnits = org.units.filter((u) => u.parentId !== null && Models.getChildrenUnits(org, u.id).length > 0);
    const opUnits = org.units.filter((u) => Models.isOperationalUnit(org, u));

    // 実働係に対して中間管理部署（部・課）が多すぎると屋上屋（縦割り）ペナルティ
    let siloMult = 1.0;
    if (opUnits.length > 0 && middleUnits.length > opUnits.length * 0.85) {
      const excess = middleUnits.length - opUnits.length * 0.85;
      const rawPenalty = Math.min(0.18, excess * 0.025) * welfareEff.siloPenaltyMult;
      siloMult = 1.0 - rawPenalty;
    }

    // 前回のDX充足による全庁事務効率ボーナス
    const prevDxFulfill =
      (org.domainStats && org.domainStats.digital_dx && org.domainStats.digital_dx.fulfillment) || 95;
    const dxOrgBonus = Models.clamp(0.94 + Math.min(130, prevDxFulfill) * 0.0012, 0.92, 1.12);

    // 各ドメインを何部署が重複して所掌しているかカウント（二重行政チェック）
    const domainUnitCount = {};
    Data.DOMAINS.forEach((d) => {
      domainUnitCount[d.id] = 0;
    });
    opUnits.forEach((u) => {
      (u.domains || []).forEach((dId) => {
        if (domainUnitCount[dId] !== undefined) {
          domainUnitCount[dId]++;
        }
      });
    });

    // 職員を所属部署ごとにグルーピング
    const staffByUnit = {};
    org.staff.forEach((s) => {
      const key = s.unitId || '__idle__';
      if (!staffByUnit[key]) staffByUnit[key] = [];
      staffByUnit[key].push(s);
    });

    const capacities = {};
    Data.DOMAINS.forEach((d) => {
      capacities[d.id] = 0;
    });

    // 3. 各部署の出力・診断値を計算
    org.units.forEach((u) => {
      const directStaff = staffByUnit[u.id] || [];
      const uDomains = u.domains || [];
      const isOp = Models.isOperationalUnit(org, u);

      // 多重所掌補正（1係1業務なら専任ボーナス+8%、3業務以上で分散低下）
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

      // 1つの係に人数を詰め込みすぎた場合の過密調整ロス（9名超から緩やかに減衰）
      let spanMult = 1.0;
      if (directStaff.length > 9) {
        spanMult = Math.max(0.78, 1.0 - (directStaff.length - 9) * 0.03);
      }

      // 係長級以上のリーダー有無ボーナス
      const hasLeader = directStaff.some((s) => s.rankIndex >= 2);
      const leaderMult = directStaff.length > 0 ? (hasLeader ? 1.05 : 0.93) : 1.0;

      let avgFamiliarity = 0;
      let avgFatigue = 0;
      if (directStaff.length > 0) {
        directStaff.forEach((s) => {
          avgFamiliarity += s.familiarity;
          avgFatigue += s.fatigue;
        });
        avgFamiliarity = Math.round(avgFamiliarity / directStaff.length);
        avgFatigue = Math.round(avgFatigue / directStaff.length);
      }

      let unitTotalOutput = 0;

      if (isOp && uDomains.length > 0 && directStaff.length > 0) {
        // 需要比率に応じて係内のエフォート配分を決定
        let domDemandSum = 0;
        uDomains.forEach((dId) => {
          domDemandSum += demands[dId] || 30;
        });

        uDomains.forEach((dId) => {
          const domDef = Data.DOMAIN_MAP[dId];
          if (!domDef) return;
          const share = domDemandSum > 0 ? (demands[dId] || 30) / domDemandSum : 1 / uDomains.length;

          // 二重行政（重複所掌）補正
          const dupCount = domainUnitCount[dId] || 1;
          const dupMult = dupCount === 1 ? 1.0 : dupCount === 2 ? 0.92 : Math.max(0.75, 1.0 - (dupCount - 1) * 0.09);

          let domainOut = 0;
          directStaff.forEach((st) => {
            const rawStat =
              st.stats.clerical * 0.34 +
              st.stats.expertise * 0.32 +
              st.stats.policy * 0.18 +
              st.stats.coordination * 0.16;
            let individual = rawStat / 4.85; // 1人あたり基礎出力 約11〜16

            // 職種・得意分野・資格の一致ボーナス
            if (domDef.jobTypes.indexOf(st.jobType) !== -1) individual *= 1.24;
            if (st.specialties.indexOf(dId) !== -1) individual *= 1.14;
            let qualMatched = false;
            for (let q = 0; q < st.qualifications.length; q++) {
              if (domDef.quals.indexOf(st.qualifications[q]) !== -1) {
                qualMatched = true;
                break;
              }
            }
            if (qualMatched) individual *= 1.16;

            // 習熟度・士気・疲労補正
            const famMult = 0.68 + (st.familiarity / 100) * 0.37;
            const moraleMult = 0.82 + (st.morale / 100) * 0.26;
            const fatigueMult = st.fatigue > 70 ? Math.max(0.62, 1.0 - (st.fatigue - 70) * 0.012) : 1.0;

            domainOut += individual * famMult * moraleMult * fatigueMult;
          });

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

    // 4. ドメイン統計更新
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

  // 月次財政収支プレビュー＆決済計算
  function computeMonthlyFinance(state, org) {
    const year = state.date.year;
    const welfareEff = getWelfareEffects(org, year);
    const interGov = state.interGovEffects || { nationalGrantMult: 1.0 };

    // 税務充足率による歳入補正
    const taxF = (org.domainStats.tax_rev && org.domainStats.tax_rev.fulfillment) || 100;
    const taxFactor = Models.clamp(0.82 + Math.min(120, taxF) * 0.0022, 0.80, 1.09);

    // 予算・行財政管理による間接経費削減補正
    const budF = (org.domainStats.budget_fin && org.domainStats.budget_fin.fulfillment) || 100;
    const overheadSave = Models.clamp(1.16 - Math.min(125, budF) * 0.0022, 0.86, 1.16);

    // イベント補正
    let eventGrantMod = 1.0;
    (state.activeEvents || []).forEach((ev) => {
      if (ev.grantMod) eventGrantMod *= ev.grantMod;
    });

    const yearsElapsed = Math.max(0, year - state.startYear);
    const scaleGrowth = 1 + Math.min(0.35, yearsElapsed * 0.008) + (org.finance.economyGrowthBonus || 0);

    const monthlyRevenue = Math.round(
      (org.baseAnnualGrant / 12) * taxFactor * interGov.nationalGrantMult * eventGrantMod * scaleGrowth
    );

    // 給与支出（基礎単価 35万円/月 × 職位倍率 × 給与指数）
    const salaryRatio = (org.hrPolicy.salaryIndex || 100) / 100;
    let salaryTotal = 0;
    org.staff.forEach((s) => {
      const rank = Data.RANKS[s.rankIndex] || Data.RANKS[0];
      salaryTotal += 34 * rank.salaryMult * salaryRatio;
    });
    salaryTotal = Math.round(salaryTotal);

    // 福利厚生費
    const welfareTotal = Math.round(org.staff.length * welfareEff.monthlyCostPerStaff);

    // 組織維持・管理間接費（部・課・係の数に応じて発生）
    let highDeptCount = 0;
    let midDeptCount = 0;
    let leafCount = 0;
    org.units.forEach((u) => {
      if (u.parentId === null) return;
      const children = Models.getChildrenUnits(org, u.id);
      if (children.length > 0 && u.levelIndex <= 1) highDeptCount++;
      else if (children.length > 0) midDeptCount++;
      else leafCount++;
    });

    const rawOverhead = 160 * org.scale + highDeptCount * 42 + midDeptCount * 20 + leafCount * 7;
    const overheadTotal = Math.round(rawOverhead * overheadSave);

    const balance = monthlyRevenue - (salaryTotal + welfareTotal + overheadTotal);

    return {
      monthlyRevenue,
      salaryTotal,
      welfareTotal,
      overheadTotal,
      balance
    };
  }

  // AI自律運営ロジック（単一組織専任モード時の他組織、またはAI委任組織用）
  function runAiGovernor(state, org) {
    if (!org.aiControlled) return;

    // 1. 所掌部署がゼロになってしまっている空白業務があれば既存係に追加または新設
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

    // 2. 充足率が著しく低い（72%未満）最逼迫ドメインへの対応
    let worstDomain = null;
    let worstFulfill = 72;
    Data.DOMAINS.forEach((d) => {
      const st = org.domainStats[d.id];
      if (st && st.fulfillment < worstFulfill) {
        worstFulfill = st.fulfillment;
        worstDomain = d;
      }
    });

    if (worstDomain) {
      const handlingUnits = org.units.filter(
        (u) => u.domains && u.domains.indexOf(worstDomain.id) !== -1
      );
      if (handlingUnits.length > 0) {
        const target = handlingUnits[0];
        // もし複数業務を抱えてパンクしていれば、専門係を分離新設！
        if (target.domains.length >= 2 && org.units.length < 36 && org.finance.fund > 2500) {
          const remaining = target.domains.filter((id) => id !== worstDomain.id);
          Models.updateUnitAction(state, org, target.id, {
            domains: remaining,
            quota: Math.max(3, target.quota - 1),
            memo: 'AI自動改編：繁忙業務の分離独立'
          });
          Models.createUnitAction(state, org, {
            parentId: target.parentId || org.rootUnitId,
            name: `${worstDomain.shortName}対策係`,
            levelIndex: target.levelIndex,
            quota: 5,
            domains: [worstDomain.id],
            autoFillIdle: true,
            memo: `AI自動改編：「${worstDomain.name}」需要急増への専門対応`
          });
        } else if (target.quota < 9) {
          Models.updateUnitAction(state, org, target.id, {
            quota: target.quota + 2,
            memo: `AI自動改編：「${worstDomain.name}」繁忙に伴う定員増`
          });
        }
      }

      // 財政に余裕があり人員不足なら専門職を1〜2名中途採用
      if (org.finance.fund > 5500 && org.staff.length < 95) {
        const prefJob = worstDomain.jobTypes[0] || 'admin';
        Models.emergencyRecruitAction(state, org, prefJob, 1, null);
      }
    }

    // 3. 財政赤字が続き基金が減っている場合、過剰定員のスリム化
    if (org.finance.lastMonthlyBalance < -180 && org.finance.fund < 6000) {
      const surplusUnit = org.units.find((u) => {
        if (!u.domains || u.domains.length !== 1 || u.quota <= 3) return false;
        const st = org.domainStats[u.domains[0]];
        return st && st.fulfillment > 145;
      });
      if (surplusUnit) {
        Models.updateUnitAction(state, org, surplusUnit.id, {
          quota: surplusUnit.quota - 1,
          memo: 'AI行革査定：余剰定員の適正化'
        });
      }
    }

    // 4. 待機職員がいれば自動配属
    if (org.idleStaffCount > 0) {
      Models.autoAssignStaffAction(state, org, true);
    }
  }

  // 月次処理（毎月1日）
  function processMonthlyOrg(state, org) {
    const year = state.date.year;
    const welfareEff = getWelfareEffects(org, year);

    // 人事労務の充足度による疲労回復支援
    const hrFulfill = (org.domainStats.hr_labor && org.domainStats.hr_labor.fulfillment) || 100;
    const hrCareBonus = Models.clamp(hrFulfill / 100, 0.75, 1.2);

    // 商工観光の充足による長期税収基盤の微成長
    const indFulfill = (org.domainStats.industry_tour && org.domainStats.industry_tour.fulfillment) || 100;
    if (indFulfill >= 102) {
      org.finance.economyGrowthBonus = Math.min(0.25, (org.finance.economyGrowthBonus || 0) + 0.0015);
    }

    // 各職員のコンディション・成長更新
    org.staff.forEach((st) => {
      st.tenureMonths = (st.tenureMonths || 0) + 1;
      const unit = st.unitId ? Models.getUnitById(org, st.unitId) : null;

      // 習熟度上昇
      if (unit) {
        const famGain = Math.round(7.5 * welfareEff.familiarityGainMult);
        st.familiarity = Models.clamp(st.familiarity + famGain, 0, 100);
      }

      // 部署の繁忙度計算
      let workloadRatio = 0.85;
      if (unit && unit.domains && unit.domains.length > 0) {
        let sumLoad = 0;
        unit.domains.forEach((dId) => {
          const ds = org.domainStats[dId];
          if (ds && ds.capacity > 0) {
            sumLoad += ds.demand / ds.capacity;
          } else {
            sumLoad += 1.5;
          }
        });
        workloadRatio = sumLoad / unit.domains.length;
      } else if (!unit) {
        workloadRatio = 0.4;
      }

      // 疲労増減（過負荷なら蓄積、適正以下なら回復）
      if (workloadRatio > 1.08) {
        const gain = (workloadRatio - 1.0) * 16 * welfareEff.fatigueGainMult;
        st.fatigue = Models.clamp(Math.round(st.fatigue + gain), 0, 100);
      } else {
        const recov = (6.5 + (1.08 - workloadRatio) * 6) * welfareEff.fatigueRecoveryMult * hrCareBonus;
        st.fatigue = Models.clamp(Math.round(st.fatigue - recov), 0, 100);
      }

      // 士気目標値への収束（給与水準・福利厚生・疲労度で決定）
      const salaryBonus = ((org.hrPolicy.salaryIndex || 100) - 100) * 0.55;
      const fatigueDrag = st.fatigue > 55 ? (st.fatigue - 55) * 0.45 : 0;
      const moraleTarget = Models.clamp(75 + salaryBonus + welfareEff.moraleTargetBonus - fatigueDrag, 25, 98);
      st.morale = Models.clamp(Math.round(st.morale + (moraleTarget - st.morale) * 0.28), 15, 100);

      // 実務を通じた緩やかな能力成長
      if (Math.random() < 0.26 * welfareEff.skillGrowthMult) {
        const statKeys = ['clerical', 'policy', 'coordination', 'expertise'];
        const key = Models.pick(statKeys);
        if (st.stats[key] < 97) {
          st.stats[key] += 1;
        }
      }
    });

    // 財政決済
    const fin = computeMonthlyFinance(state, org);
    org.finance.fund += fin.balance;
    org.finance.lastMonthlyRevenue = fin.monthlyRevenue;
    org.finance.lastMonthlySalary = fin.salaryTotal;
    org.finance.lastMonthlyWelfare = fin.welfareTotal;
    org.finance.lastMonthlyOverhead = fin.overheadTotal;
    org.finance.lastMonthlyBalance = fin.balance;

    // 統計履歴保存（最大120ヶ月＝10年分ローリング＋年次保持）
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
      balance: fin.balance
    });
    if (org.metricsHistory.length > 180) {
      org.metricsHistory.shift();
    }

    // AI担当組織なら偶数月または緊急イベント発生中にAI判断を実行
    if (org.aiControlled && (state.date.month % 2 === 0 || (state.activeEvents && state.activeEvents.length > 0))) {
      runAiGovernor(state, org);
    }
  }

  // 年度替わり処理（毎年4月1日：定年退職・離職・昇任・新規採用・年次スナップショット）
  function processAnnualAprilFirst(state, org) {
    const year = state.date.year;
    const era = Data.getEraForYear(year);
    const welfareEff = getWelfareEffects(org, year);
    const retirementAge = year >= 2023 ? 63 : year >= 1998 ? 61 : 60;

    let retiredCount = 0;
    let quitCount = 0;
    const survivors = [];

    org.staff.forEach((st) => {
      st.age += 1;
      st.serviceYears += 1;

      // 定年退職判定
      if (st.age >= retirementAge) {
        retiredCount++;
        return;
      }

      // 自己都合退職判定（低士気・低給与・高疲労で上昇）
      let quitProb = 0.018 * welfareEff.quitRateMult;
      if (org.hrPolicy.salaryIndex < 95) {
        quitProb += (95 - org.hrPolicy.salaryIndex) * 0.003;
      }
      if (st.morale < 55) {
        quitProb += (55 - st.morale) * 0.0025;
      }
      if (st.fatigue > 80) {
        quitProb += 0.04;
      }
      if (Math.random() < quitProb && org.staff.length > 15) {
        quitCount++;
        return;
      }

      // 年次昇任判定
      if (st.rankIndex === 0 && st.serviceYears >= 5 && st.stats.clerical >= 52) {
        st.rankIndex = 1;
      } else if (st.rankIndex === 1 && st.serviceYears >= 10 && st.stats.coordination >= 58 && Math.random() < 0.45) {
        st.rankIndex = 2;
      } else if (st.rankIndex === 2 && st.serviceYears >= 17 && st.stats.coordination >= 66 && Math.random() < 0.30) {
        st.rankIndex = 3;
      } else if (st.rankIndex === 3 && st.serviceYears >= 24 && st.stats.policy >= 70 && Math.random() < 0.20) {
        st.rankIndex = 4;
      }

      survivors.push(st);
    });
    org.staff = survivors;

    // 4月1日 新規採用
    let plannedRecruits = org.hrPolicy.annualRecruitCount;
    if (org.aiControlled) {
      // AI組織は退職補充＋定員比で自動決定
      const rootAgg = Models.getUnitAggregate(org, org.rootUnitId);
      const shortage = Math.max(0, rootAgg.quota - org.staff.length);
      plannedRecruits = Models.clamp(retiredCount + quitCount + Math.ceil(shortage * 0.5), 1, 10);
    }

    const salaryQ = ((org.hrPolicy.salaryIndex || 100) - 100) * 0.5;
    const recruitQuality = Math.round(salaryQ + welfareEff.recruitQualityBonus + (era.recruitmentEase - 1) * 14);
    const focusJob = org.hrPolicy.recruitFocusJob || 'auto';

    let hiredCount = 0;
    for (let i = 0; i < plannedRecruits; i++) {
      let jt = focusJob;
      if (jt === 'auto') {
        // 現在もっとも充足率が低い分野に合う職種を優先採用
        let lowestD = Data.DOMAINS[0];
        let lowestVal = 999;
        Data.DOMAINS.forEach((d) => {
          const f = (org.domainStats[d.id] && org.domainStats[d.id].fulfillment) || 100;
          if (f < lowestVal) {
            lowestVal = f;
            lowestD = d;
          }
        });
        jt = Math.random() < 0.65 ? lowestD.jobTypes[0] : Models.pick(Data.JOB_TYPES).id;
      }
      const newSt = Models.generateStaff(state, org, {
        jobType: jt,
        isNewGrad: true,
        qualityBonus: recruitQuality,
        unitId: null
      });
      org.staff.push(newSt);
      hiredCount++;
    }

    // 新人を空き定員部署へ自動初期配属
    if (hiredCount > 0) {
      Models.autoAssignStaffAction(state, org, true);
    }

    Models.addHistory(state, org, {
      category: 'hr',
      subType: 'annual',
      title: `【${Data.toWareki(year)}度 定期人事】新卒 ${hiredCount}名入庁 ／ 定年退職 ${retiredCount}名・離職 ${quitCount}名`,
      detail: `年度当初の総職員数：${org.staff.length}名`
    });

    recalculateOrg(state, org);
    Models.captureSnapshot(state, org, `${year}年（${Data.toWareki(year)}）4月 当初体制`, 'annual');
  }

  // イベント発生抽選
  function maybeTriggerEvent(state) {
    state.daysSinceLastEvent = (state.daysSinceLastEvent || 0) + 1;
    if ((state.activeEvents || []).length >= 2) return null;
    if (state.daysSinceLastEvent < 45) return null;

    // 45日経過後、毎日約1.8%の確率でイベント発生（平均約100日間隔）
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

    // 全組織の年表に記録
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

  // 日付を1日進める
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

  // 1日分のメインシミュレーションステップ
  function stepDay(state) {
    const notifications = [];
    advanceCalendarOneDay(state.date);
    state.totalDays = (state.totalDays || 0) + 1;

    // 1. 時代の切り替わりチェック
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

    // 2. 進行中イベントの残り日数更新
    const stillActive = [];
    (state.activeEvents || []).forEach((ev) => {
      ev.remainingDays -= 1;
      if (ev.remainingDays <= 0) {
        state.organizations.forEach((org) => {
          Models.addHistory(state, org, {
            category: 'event',
            subType: 'resolved',
            title: `【事態収束】「${ev.title}」の緊急局面が収束`,
            detail: '臨時増強した組織の恒久化または整理統合を検討できます。'
          });
        });
        notifications.push({
          type: 'resolved',
          title: `事態収束：${ev.title}`,
          body: '急増していた一時的需要が平常水準へ戻りました。不要となった臨時部署の統合・見直しも検討してみましょう。',
          autoPause: false
        });
      } else {
        stillActive.push(ev);
      }
    });
    state.activeEvents = stillActive;

    // 3. 新規イベント抽選
    const triggeredEvent = maybeTriggerEvent(state);
    if (triggeredEvent) {
      notifications.push({
        type: 'event',
        severity: triggeredEvent.severity,
        title: `緊急時事：${triggeredEvent.title}`,
        body: `${triggeredEvent.desc}\n💡 対策ヒント：${triggeredEvent.hint}`,
        autoPause: Boolean(state.settings && state.settings.pauseOnEvent)
      });
    }

    // 4. 機関間波及と全組織の再計算
    computeInterGovEffects(state);
    state.organizations.forEach((org) => {
      recalculateOrg(state, org);
    });

    // 5. 日次の残務（バックログ）と世間の不満度変動
    state.organizations.forEach((org) => {
      let weightedShortage = 0;
      let surplusCount = 0;
      let totalBacklog = 0;

      // 広報広聴の充足による不満緩和係数
      const prF = (org.domainStats.pr_citizen && org.domainStats.pr_citizen.fulfillment) || 100;
      const prCushion = Models.clamp(1.18 - Math.min(130, prF) * 0.0022, 0.85, 1.18);

      Data.DOMAINS.forEach((d) => {
        const st = org.domainStats[d.id];
        const gap = st.demand - st.capacity;

        // イベント対象分野は世間の注目度が高い
        let attentionWeight = 1.0;
        (state.activeEvents || []).forEach((ev) => {
          if (ev.multipliers && ev.multipliers[d.id]) {
            attentionWeight = 1.65;
          }
        });

        if (gap > 0) {
          st.backlog = Math.min(999, Math.round((st.backlog + gap * 0.14) * 10) / 10);
          weightedShortage += (gap / Math.max(20, st.demand)) * attentionWeight;
        } else {
          const clearSpeed = Math.max(1.2, (st.capacity - st.demand) * 0.25);
          st.backlog = Math.max(0, Math.round((st.backlog - clearSpeed) * 10) / 10);
          surplusCount++;
        }
        totalBacklog += st.backlog;
      });

      // 不満度の増減（0〜100）
      let deltaDissat = 0;
      if (weightedShortage > 0.35) {
        deltaDissat = (weightedShortage - 0.25) * 0.11 * prCushion;
      } else {
        // 全体的に充足していれば不満度が徐々に鎮静化
        deltaDissat = -(0.07 + (surplusCount / 16) * 0.09);
      }

      // 財政枯渇（基金マイナス）時は行政サービス停滞で不満度ペナルティ
      if (org.finance.fund < 0) {
        deltaDissat += 0.12;
      }

      org.dissatisfaction = Models.clamp(org.dissatisfaction + deltaDissat, 0, 100);
      org.trustRating = Models.clamp(100 - org.dissatisfaction * 0.85 - Math.min(15, totalBacklog * 0.02), 5, 99);
    });

    // 6. 年度初日（4月1日）処理
    if (state.date.month === 4 && state.date.day === 1) {
      state.organizations.forEach((org) => {
        processAnnualAprilFirst(state, org);
      });
      notifications.push({
        type: 'annual',
        title: `${state.date.year}年（${Data.toWareki(state.date.year)}）4月1日 ― 新年度開始`,
        body: '定年退職・新規採用および年次組織図スナップショットの記録が完了しました。組織改編や人事配置を見直す好機です。',
        autoPause: false
      });
    }

    // 7. 月初（毎月1日）処理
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

  // 新規ゲーム状態の生成
  function createNewGameState(config) {
    config = config || {};
    const startYear = parseInt(config.startYear, 10) || 2025;
    const gameMode = config.gameMode === 'full_control' ? 'full_control' : 'single_ai';
    const selectedTier = config.selectedTier || 'municipality';
    const customName = (config.customOrgName || '').trim();

    const era = Data.getEraForYear(startYear);

    const state = {
      version: '0.1.0',
      seq: 100,
      startYear,
      date: { year: startYear, month: 4, day: 1 },
      totalDays: 0,
      currentEraId: era.id,
      gameMode, // 'single_ai' または 'full_control'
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
