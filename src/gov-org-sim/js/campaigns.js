(function () {
  'use strict';

  // ====== v1.0 任期評価（S〜D）・実績・危機システム・オンボーディング ======
  const GovSim = (window.GovSim = window.GovSim || {});
  const Data = GovSim.Data;
  const Models = GovSim.Models;
  const Juris = GovSim.Juris;
  const Parliament = GovSim.Parliament;

  const ACHIEVEMENT_DEFS = [
    {
      id: 'first_reform',
      icon: '🛠️',
      title: '初陣の機構改革',
      desc: '定期または臨時の組織改編を実施した。'
    },
    {
      id: 'full_fulfill',
      icon: '✨',
      title: '全方位行政サービス',
      desc: '全17分野で充足率90%以上を同時達成した。'
    },
    {
      id: 'fiscal_surplus_year',
      icon: '💰',
      title: '堅実財政の模範',
      desc: '基金プラスかつ単月黒字を12か月連続で維持した。'
    },
    {
      id: 'enterprise_profit',
      icon: '🏭',
      title: '公営企業黒字経営',
      desc: '地方公営企業（特別会計）で月次黒字を達成した。'
    },
    {
      id: 'power_expansion',
      icon: '👑',
      title: '権限拡大の立役者',
      desc: '開始時より権力スコアを +15 以上拡大した。'
    },
    {
      id: 'parliament_master',
      icon: '🏛️',
      title: '議会合意の達人',
      desc: '議会・理事会で本予算案を可決成立させた。'
    },
    {
      id: 'crisis_survivor',
      icon: '🛡️',
      title: '危機からの再建',
      desc: '財政再生団体指定または不信任危機を乗り越えた。'
    },
    {
      id: 'term_rank_s',
      icon: '🏆',
      title: '名首長・名官僚',
      desc: '任期評価で最高位「Sランク」を獲得した。'
    }
  ];

  const ACHIEVEMENT_MAP = {};
  ACHIEVEMENT_DEFS.forEach((a) => {
    ACHIEVEMENT_MAP[a.id] = a;
  });

  function ensureCampaignState(state, org) {
    if (state && !state.onboarding) {
      state.onboarding = {
        dismissed: false,
        stepInspect: false,
        stepReorgOrFiscal: false,
        stepBudgetVote: false
      };
    }
    if (!org) return null;
    if (!Array.isArray(org.termEvaluations)) org.termEvaluations = [];
    if (!Array.isArray(org.achievements)) org.achievements = [];
    if (!org.crisisState) {
      org.crisisState = {
        highDissatDays: 0,
        noConfidenceCount: 0,
        fiscalReconstruction: false,
        fiscalReconSince: null,
        survivedFiscalRecon: false,
        survivedNoConfidence: false,
        consecutiveSurplusMonths: 0
      };
    }
    return org.crisisState;
  }

  function unlockAchievement(state, org, achId) {
    ensureCampaignState(state, org);
    if (!ACHIEVEMENT_MAP[achId]) return null;
    if (org.achievements.some((a) => a.id === achId)) return null;
    const def = ACHIEVEMENT_MAP[achId];
    const rec = {
      id: def.id,
      title: def.title,
      icon: def.icon,
      dateStr: Models.formatYearMonth(state.date)
    };
    org.achievements.push(rec);
    Models.addHistory(state, org, {
      category: 'event',
      subType: 'achievement',
      title: `【実績解除】${def.icon} ${def.title}`,
      detail: def.desc
    });
    return def;
  }

  function computeTermScore(state, org) {
    ensureCampaignState(state, org);
    let fSum = 0;
    let shortage = 0;
    Data.DOMAINS.forEach((d) => {
      const f = org.domainStats && org.domainStats[d.id] ? org.domainStats[d.id].fulfillment : 100;
      fSum += Math.min(115, f);
      if (f < 85) shortage++;
    });
    const avgFulfill = fSum / Data.DOMAINS.length;
    const fulfillScore = Math.round(Models.clamp((avgFulfill - 55) * 0.72, 0, 35));

    const trust = Math.max(0, 100 - (org.dissatisfaction || 0));
    const trustScore = Math.round(Models.clamp(trust * 0.25, 0, 25));

    let fiscalScore = 14;
    if (org.finance) {
      if (org.finance.fund >= 0) fiscalScore += 6;
      else fiscalScore -= 8;
      if ((org.finance.lastMonthlyBalance || 0) >= 0) fiscalScore += 5;
      else fiscalScore -= 4;
    }
    if (org.crisisState.fiscalReconstruction) fiscalScore = Math.min(fiscalScore, 4);
    fiscalScore = Math.round(Models.clamp(fiscalScore, 0, 25));

    const curPower = Juris ? Juris.computePower(state, org) : 0;
    const basePower = typeof org.basePower === 'number' ? org.basePower : curPower;
    const powerDelta = curPower - basePower;
    const reorgCount = (org.history || []).filter((h) => h.category === 'reorg').length;
    const govScore = Math.round(Models.clamp(6 + powerDelta * 0.45 + Math.min(5, reorgCount * 0.8), 0, 15));

    const total = Math.round(Models.clamp(fulfillScore + trustScore + fiscalScore + govScore, 0, 100));
    let rank = 'D';
    let title = '行政停滞・要抜本改革';
    let comment = '住民不満や財政悪化が深刻化しています。早急に不足分野への再配置と予算再編が必要です。';
    let bonusPt = 0;
    if (total >= 88) {
      rank = 'S';
      title = '模範的行政経営・名首長';
      comment = '高いサービス充足率・健全財政・組織刷新をすべて両立させた歴史的な任期でした。';
      bonusPt = 15;
    } else if (total >= 76) {
      rank = 'A';
      title = '堅実かつ高評価の行政運営';
      comment = '主要分野のバランスが良好で、議会・住民双方から安定した信任を得ています。';
      bonusPt = 10;
    } else if (total >= 62) {
      rank = 'B';
      title = '概ね安定した任期運営';
      comment = '大きな破綻なく任期を全うしました。残る不足分野への重点配分でさらなる飛躍が可能です。';
      bonusPt = 5;
    } else if (total >= 48) {
      rank = 'C';
      title = '課題山積の苦戦任期';
      comment = '人手不足や財政圧力への対応が後手に回りました。次期は機構改革と予算交渉の立て直しが急務です。';
      bonusPt = 0;
    }

    return {
      total,
      rank,
      title,
      comment,
      bonusPt,
      avgFulfill: Math.round(avgFulfill),
      shortage,
      dissat: Math.round((org.dissatisfaction || 0) * 10) / 10,
      powerDelta,
      breakdown: { fulfillScore, trustScore, fiscalScore, govScore }
    };
  }

  function evaluateTerm(state, org) {
    ensureCampaignState(state, org);
    const sc = computeTermScore(state, org);
    const parl = Parliament ? Parliament.ensureParliamentState(state, org) : { termYears: 4 };
    const record = {
      termNo: org.termEvaluations.length + 1,
      year: state.date.year,
      month: state.date.month,
      termYears: parl.termYears || 4,
      rank: sc.rank,
      total: sc.total,
      title: sc.title,
      comment: sc.comment,
      avgFulfill: sc.avgFulfill,
      dissat: sc.dissat,
      powerDelta: sc.powerDelta,
      fund: org.finance ? org.finance.fund : 0,
      breakdown: sc.breakdown
    };
    org.termEvaluations.unshift(record);
    if (org.termEvaluations.length > 20) org.termEvaluations.pop();

    if (sc.bonusPt > 0) {
      Models.ensureOrgReorgState(org);
      org.reorgPoints = Math.min(org.reorgPointsCap || 150, (org.reorgPoints || 0) + sc.bonusPt);
    }

    Models.addHistory(state, org, {
      category: 'event',
      subType: 'term_eval',
      title: `【第${record.termNo}期 任期評価】ランク ${record.rank}（${record.total}点）― ${record.title}`,
      detail: `${record.comment}${sc.bonusPt > 0 ? `（信任ボーナス +${sc.bonusPt}Pt）` : ''}`
    });

    if (record.rank === 'S') {
      unlockAchievement(state, org, 'term_rank_s');
    }
    return { record, bonusPt: sc.bonusPt };
  }

  function checkAchievements(state, org) {
    ensureCampaignState(state, org);
    const newly = [];
    const tryUnlock = (id) => {
      const def = unlockAchievement(state, org, id);
      if (def) newly.push(def);
    };

    if ((org.history || []).some((h) => h.category === 'reorg')) {
      tryUnlock('first_reform');
    }

    const allAbove90 = Data.DOMAINS.every((d) => {
      const st = org.domainStats && org.domainStats[d.id];
      return st && st.fulfillment >= 90;
    });
    if (allAbove90) tryUnlock('full_fulfill');

    if ((org.crisisState.consecutiveSurplusMonths || 0) >= 12) {
      tryUnlock('fiscal_surplus_year');
    }

    const entItems = (org.finance && org.finance.lastEnterpriseSummary && org.finance.lastEnterpriseSummary.items) || [];
    if (entItems.some((e) => e.balance > 0)) {
      tryUnlock('enterprise_profit');
    }

    const curPower = Juris ? Juris.computePower(state, org) : 0;
    const basePower = typeof org.basePower === 'number' ? org.basePower : curPower;
    if (curPower - basePower >= 15) {
      tryUnlock('power_expansion');
    }

    const parl = Parliament ? Parliament.ensureParliamentState(state, org) : null;
    if (parl && parl.lastVote && parl.lastVote.passed) {
      tryUnlock('parliament_master');
    }

    if (org.crisisState.survivedFiscalRecon || org.crisisState.survivedNoConfidence) {
      tryUnlock('crisis_survivor');
    }

    return newly;
  }

  // 日次危機チェック：不信任決議・リコール危機（不満度85%超が30日継続）
  function stepDailyCrisis(state, org) {
    const crisis = ensureCampaignState(state, org);
    const notes = [];
    if ((org.dissatisfaction || 0) >= 85) {
      crisis.highDissatDays = (crisis.highDissatDays || 0) + 1;
      if (crisis.highDissatDays === 15 && !org.aiControlled) {
        notes.push({
          type: 'crisis',
          severity: 'warn',
          title: `⚠️ ${org.name} 不信任案提出の動き！`,
          body: '不満度85%超が15日継続しています。あと15日続くと不信任決議・強制改選に突入します！',
          autoPause: false
        });
      }
      if (crisis.highDissatDays >= 30) {
        crisis.highDissatDays = 0;
        crisis.noConfidenceCount = (crisis.noConfidenceCount || 0) + 1;
        crisis.survivedNoConfidence = true;
        Models.ensureOrgReorgState(org);
        org.reorgPoints = Math.max(0, (org.reorgPoints || 0) - 20);
        org.dissatisfaction = Math.max(35, (org.dissatisfaction || 85) - 18);
        if (Parliament) {
          Parliament.holdElection(state, org);
        }
        Models.addHistory(state, org, {
          category: 'event',
          subType: 'crisis',
          title: `【不信任決議・緊急改選】${org.name}で不信任案が可決（通算${crisis.noConfidenceCount}回目）`,
          detail: '不満度85%超が30日間継続し、議会解散・出直し選挙となりました（行革Pt -20）。'
        });
        if (!org.aiControlled) {
          notes.push({
            type: 'crisis',
            severity: 'critical',
            title: `🚨 ${org.name} 不信任決議が可決！緊急改選へ`,
            body: '不満度85%超が30日続いたため議会解散・出直し選挙となりました（行革Pt -20）。体制と予算を早急に立て直してください。',
            autoPause: Boolean(state.settings && state.settings.pauseOnEvent)
          });
        }
      }
    } else if (crisis.highDissatDays > 0) {
      crisis.highDissatDays = Math.max(0, crisis.highDissatDays - 2);
    }
    return notes;
  }

  // 月次危機チェック：財政再生団体指定 ＆ 連続黒字カウント
  function stepMonthlyCrisis(state, org) {
    const crisis = ensureCampaignState(state, org);
    const notes = [];
    const annualBudget = org.annualBudgetManYen || 10000000;
    const redLine = -Math.round(annualBudget * 0.15);

    if (org.finance && org.finance.fund >= 0 && (org.finance.lastMonthlyBalance || 0) >= 0) {
      crisis.consecutiveSurplusMonths = (crisis.consecutiveSurplusMonths || 0) + 1;
    } else {
      crisis.consecutiveSurplusMonths = 0;
    }

    if (!crisis.fiscalReconstruction && org.finance && org.finance.fund < redLine) {
      crisis.fiscalReconstruction = true;
      crisis.fiscalReconSince = Models.formatYearMonth(state.date);
      if (org.hrPolicy) {
        if ((org.hrPolicy.salaryIndex || 100) > 95) org.hrPolicy.salaryIndex = 95;
        if ((org.hrPolicy.welfareLevel || 2) > 1) org.hrPolicy.welfareLevel = 1;
      }
      Models.addHistory(state, org, {
        category: 'event',
        subType: 'crisis',
        title: `【財政再生団体指定】${org.name}が国の管理下へ移行`,
        detail: `基金赤字が年間予算の15%を超過。基金が黒字回復するまで給与上限95%・緊急採用停止・事業費緊縮が強制適用されます。`
      });
      if (!org.aiControlled) {
        notes.push({
          type: 'crisis',
          severity: 'critical',
          title: `🚨 ${org.name}「財政再生団体」に指定されました！`,
          body: '基金赤字が年間予算の15%を超えました。基金がプラスに回復するまで給与上限95%・福利水準1・緊急採用停止が適用されます。',
          autoPause: Boolean(state.settings && state.settings.pauseOnEvent)
        });
      }
    } else if (crisis.fiscalReconstruction) {
      // 指定中は給与・福利水準の上限を維持
      if (org.hrPolicy) {
        if ((org.hrPolicy.salaryIndex || 100) > 95) org.hrPolicy.salaryIndex = 95;
        if ((org.hrPolicy.welfareLevel || 2) > 1) org.hrPolicy.welfareLevel = 1;
      }
      if (org.finance && org.finance.fund >= 0) {
        crisis.fiscalReconstruction = false;
        crisis.survivedFiscalRecon = true;
        Models.addHistory(state, org, {
          category: 'event',
          subType: 'resolved',
          title: `【財政再建完了】${org.name}の財政再生団体指定が解除`,
          detail: '基金がプラスへ回復し、自主的な給与・採用・予算運営が解禁されました。'
        });
        if (!org.aiControlled) {
          notes.push({
            type: 'resolved',
            severity: 'info',
            title: `🎉 ${org.name} 財政再生団体指定が解除されました！`,
            body: '財政再建を達成し、給与・緊急採用の制限が解除されました。',
            autoPause: false
          });
        }
      }
    }

    return notes;
  }

  function markOnboardingStep(state, stepKey) {
    if (!state) return false;
    ensureCampaignState(state, null);
    const ob = state.onboarding;
    if (!ob || ob.dismissed) return false;
    if (ob[stepKey]) return false;
    ob[stepKey] = true;
    if (ob.stepInspect && ob.stepReorgOrFiscal && ob.stepBudgetVote) {
      ob.dismissed = true;
      return true; // just completed all 3 steps!
    }
    return false;
  }

  GovSim.Campaigns = {
    ACHIEVEMENT_DEFS,
    ACHIEVEMENT_MAP,
    ensureCampaignState,
    computeTermScore,
    evaluateTerm,
    checkAchievements,
    stepDailyCrisis,
    stepMonthlyCrisis,
    markOnboardingStep
  };
})();
