(function () {
  'use strict';

  // ====== v0.6 議会（国会・県議会・市議会・理事会）・政党・選挙・予算承認・予算制約 ======
  const GovSim = (window.GovSim = window.GovSim || {});
  const Data = GovSim.Data;
  const Models = GovSim.Models;

  const ASSEMBLY_META = {
    ministry: { name: '国会', shortName: '国会', seats: 100, termYears: 4, unit: '議席' },
    prefecture: { name: '県議会', shortName: '県議会', seats: 60, termYears: 4, unit: '議席' },
    municipality: { name: '市議会', shortName: '市議会', seats: 40, termYears: 4, unit: '議席' },
    agency: { name: '評議員会・理事会', shortName: '理事会', seats: 20, termYears: 2, unit: '委員' }
  };

  const PARTY_DEFS = [
    {
      id: 'infra',
      icon: '🔵',
      color: '#2563eb',
      names: { ministry: '自由民政党', prefecture: '県政保守会', municipality: '市政創生会', agency: '経済・建設代表' },
      shortTag: '🏗️公共事業重視',
      focusDesc: '公共事業・防災費（目安24%以上）を重視。インフラ整備が滞ると支持が拡大。',
      ideal: { publicWorksPct: 26, welfareMedPct: 25, industryDxPct: 18 },
      baseWeight: 25
    },
    {
      id: 'welfare',
      icon: '🌸',
      color: '#db2777',
      names: { ministry: '市民共生党', prefecture: '県民福祉ネット', municipality: '市民生活クラブ', agency: '医療・市民代表' },
      shortTag: '🏥福祉医療重視',
      focusDesc: '社会保障・医療・子育て費（目安32%以上）を重視。福祉・医療不足で伸長。',
      ideal: { publicWorksPct: 17, welfareMedPct: 34, industryDxPct: 17 },
      baseWeight: 23
    },
    {
      id: 'reform',
      icon: '🟢',
      color: '#059669',
      names: { ministry: '未来維新の会', prefecture: '改革DXの会', municipality: '行革未来会', agency: '学識・DX代表' },
      shortTag: '💻DX・行革重視',
      focusDesc: '産業・DX費（目安22%以上）と人件費スリム化（20%以下）を強く要求。',
      ideal: { publicWorksPct: 18, welfareMedPct: 25, industryDxPct: 24 },
      baseWeight: 18
    },
    {
      id: 'region',
      icon: '🟠',
      color: '#ea580c',
      names: { ministry: '緑の地域党', prefecture: '農林・地域振興会', municipality: '地域協働の会', agency: '地域団体代表' },
      shortTag: '🌾地域・環境型',
      focusDesc: '農林・環境・バランス型配分を好む。極端な特定分野カットに反対。',
      ideal: { publicWorksPct: 21, welfareMedPct: 28, industryDxPct: 21 },
      baseWeight: 16
    },
    {
      id: 'fiscal',
      icon: '🟣',
      color: '#7c3aed',
      names: { ministry: '公明中道会', prefecture: '健全財政クラブ', municipality: '財政規律の会', agency: '財務・監査代表' },
      shortTag: '💰財政健全重視',
      focusDesc: '単年度黒字と基金維持を重視。赤字予算や放漫歳出に厳しく反対。',
      ideal: { publicWorksPct: 20, welfareMedPct: 28, industryDxPct: 19 },
      baseWeight: 18
    }
  ];

  const PARTY_MAP = {};
  PARTY_DEFS.forEach((p) => {
    PARTY_MAP[p.id] = p;
  });

  const BUDGET_GROUPS = [
    { id: 'public_works', key: 'publicWorksPct', label: '公共事業・防災費', icon: '🏗️', basePct: 21 },
    { id: 'welfare', key: 'welfareMedPct', label: '社会保障・医療費', icon: '🏥', basePct: 29 },
    { id: 'industry_dx', key: 'industryDxPct', label: '産業・環境・DX費', icon: '💻', basePct: 19 }
  ];

  const LOBBY_COST = 4;

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  function allocateSeats(totalSeats, weightsById) {
    const ids = PARTY_DEFS.map((p) => p.id);
    const minEach = totalSeats >= ids.length * 2 ? 1 : 0;
    const pool = Math.max(0, totalSeats - minEach * ids.length);
    let sumW = 0;
    ids.forEach((id) => {
      sumW += Math.max(1, weightsById[id] || 1);
    });
    const seats = {};
    const remainders = [];
    let used = 0;
    ids.forEach((id) => {
      const exact = (Math.max(1, weightsById[id] || 1) / sumW) * pool;
      const fl = Math.floor(exact);
      seats[id] = minEach + fl;
      used += fl;
      remainders.push({ id, rem: exact - fl });
    });
    remainders.sort((a, b) => b.rem - a.rem);
    let left = pool - used;
    for (let i = 0; i < remainders.length && left > 0; i++) {
      seats[remainders[i].id]++;
      left--;
    }
    return seats;
  }

  function ensureParliamentState(state, org) {
    const meta = ASSEMBLY_META[org.tier] || ASSEMBLY_META.municipality;
    const bp = org.budgetPolicy || { publicWorksPct: 21, welfareMedPct: 29, industryDxPct: 19 };
    const startY = (state && state.date && state.date.year) || 2025;
    if (!org.parliament) {
      const initWeights = {};
      PARTY_DEFS.forEach((p) => {
        initWeights[p.id] = p.baseWeight * (0.88 + Math.random() * 0.24);
      });
      // 機関特性に応じて初期議席に自然な偏りを持たせる
      if (org.tier === 'ministry') initWeights.infra += 5;
      if (org.tier === 'municipality') initWeights.welfare += 4;
      if (org.tier === 'agency') initWeights.fiscal += 5;

      const seatMap = allocateSeats(meta.seats, initWeights);
      org.parliament = {
        assemblyName: meta.name,
        shortName: meta.shortName,
        totalSeats: meta.seats,
        termYears: meta.termYears,
        unitLabel: meta.unit,
        nextElectionYear: startY + meta.termYears,
        nextElectionMonth: 4,
        parties: PARTY_DEFS.map((p) => ({
          id: p.id,
          name: p.names[org.tier] || p.names.municipality,
          color: p.color,
          icon: p.icon,
          shortTag: p.shortTag,
          seats: seatMap[p.id] || 1,
          lobbyBonus: 0
        })),
        draftBudget: {
          publicWorksPct: bp.publicWorksPct,
          welfareMedPct: bp.welfareMedPct,
          industryDxPct: bp.industryDxPct
        },
        budgetApprovedYear: startY,
        provisionalMode: false,
        lastVote: null,
        electionHistory: [
          {
            year: startY,
            month: 4,
            summary: `${startY}年 当初構成（${meta.name} ${meta.seats}${meta.unit}）`,
            seatsByParty: seatMap
          }
        ]
      };
    } else {
      if (!org.parliament.draftBudget) {
        org.parliament.draftBudget = {
          publicWorksPct: bp.publicWorksPct,
          welfareMedPct: bp.welfareMedPct,
          industryDxPct: bp.industryDxPct
        };
      }
      if (typeof org.parliament.budgetApprovedYear !== 'number') {
        org.parliament.budgetApprovedYear = startY;
      }
    }
    return org.parliament;
  }

  function getTargetFiscalYear(date) {
    // 11〜12月は翌年度（来年4月〜）の先取り予算、1〜3月は今年4月〜の当初予算、4〜10月は当年度補正
    return date.month >= 11 ? date.year + 1 : date.year;
  }

  function needsBudgetApprovalSoon(state, org) {
    const parl = ensureParliamentState(state, org);
    const d = state.date;
    if (parl.provisionalMode) return true;
    if (d.month >= 1 && d.month <= 3 && parl.budgetApprovedYear < d.year) return true;
    return false;
  }

  // ====== 予算制約（必要事業費 vs 承認済み配分事業費）の算出 ======
  function computeBudgetConstraints(state, org) {
    const parl = ensureParliamentState(state, org);
    const bp = org.budgetPolicy || { publicWorksPct: 21, welfareMedPct: 29, industryDxPct: 19 };
    const provisionalMult = parl.provisionalMode ? 0.88 : 1.0;
    const fundCrisis = Boolean(org.finance && org.finance.fund < 0);
    const fundMult = fundCrisis ? 0.85 : 1.0;
    const dScale = Math.max(0.5, org.demandScale || 1.0);

    // グループごとに「現在の需要合計 / 時代反映済み基準需要合計」から必要予算率を算出（easy初日の誤発動を解消）
    const era = Data.getEraForYear((state && state.date && state.date.year) || 2025);
    const groups = {};
    BUDGET_GROUPS.forEach((bg) => {
      let curDem = 0;
      let refDem = 0;
      Data.DOMAINS.forEach((d) => {
        if (d.budgetGroup !== bg.id) return;
        const st = org.domainStats && org.domainStats[d.id];
        const calib = (org.domainCalib && org.domainCalib[d.id]) || 1.0;
        let baseW = (org.domainWeights && org.domainWeights[d.id]) || 1.0;
        if (GovSim.Juris && GovSim.Juris.SUBS_BY_DOMAIN) {
          let iw = GovSim.Juris.INTERNAL_WEIGHT[d.id] || 0;
          const yr = (state && state.date && state.date.year) || 2025;
          (GovSim.Juris.SUBS_BY_DOMAIN[d.id] || []).forEach((sub) => {
            if (sub.owner === org.tier && (!GovSim.Juris.isSubActiveForYear || GovSim.Juris.isSubActiveForYear(sub, yr))) {
              iw += sub.w;
            }
          });
          baseW = Math.max(0.05, iw);
        }
        const eraM = (era && era.multipliers && era.multipliers[d.id]) || 1.0;
        const baseline = d.baseDemand * baseW * calib * eraM * dScale;
        refDem += baseline;
        curDem += st && st.demand > 0 ? st.demand : baseline;
      });
      const pressureRatio = refDem > 0 ? clamp(curDem / refDem, 0.72, 1.55) : 1.0;
      const yrNow = (state && state.date && state.date.year) || 2025;
      const tModern = clamp((yrNow - 1985) / 25, 0, 1);
      const showaBase = bg.id === 'public_works' ? 28 : bg.id === 'welfare' ? 22 : bg.basePct;
      const eraBasePct = showaBase + (bg.basePct - showaBase) * tModern;
      const requiredPct = Math.round(eraBasePct * pressureRatio * 10) / 10;
      const allocatedPct = bp[bg.key] || bg.basePct;
      const effectivePct = Math.round(allocatedPct * provisionalMult * fundMult * 10) / 10;
      const fundingRatio = Math.round((effectivePct / Math.max(8, requiredPct)) * 1000) / 1000;

      groups[bg.id] = {
        id: bg.id,
        key: bg.key,
        label: bg.label,
        icon: bg.icon,
        allocatedPct,
        effectivePct,
        requiredPct,
        fundingRatio,
        constrained: fundingRatio < 0.96
      };
    });

    return {
      groups,
      provisionalMode: Boolean(parl.provisionalMode),
      fundCrisis,
      execMult: Math.round(provisionalMult * fundMult * 100) / 100
    };
  }

  // ====== 予算案の議会賛否シミュレーション ======
  function evaluateBudgetBill(state, org, draft, opts) {
    const parl = ensureParliamentState(state, org);
    const d = draft || parl.draftBudget;
    const prevPolicy = org.budgetPolicy;
    let projectedFin = null;
    if (GovSim.Sim && GovSim.Sim.computeMonthlyFinance) {
      org.budgetPolicy = Object.assign({}, d);
      try {
        projectedFin = GovSim.Sim.computeMonthlyFinance(state, org);
      } finally {
        org.budgetPolicy = prevPolicy;
      }
    } else {
      projectedFin = { monthlyRevenue: 1, totalExpense: 1, balance: 0, personnelRatioPct: 18 };
    }

    const totalProjPct = (d.publicWorksPct || 0) + (d.welfareMedPct || 0) + (d.industryDxPct || 0);
    const balRatio = projectedFin.monthlyRevenue > 0 ? projectedFin.balance / projectedFin.monthlyRevenue : 0;
    const pRatio = projectedFin.personnelRatioPct || 18;
    const dissat = org.dissatisfaction || 0;
    const majority = Math.floor(parl.totalSeats / 2) + 1;

    let yesSeats = 0;
    let noSeats = 0;
    const partyVotes = parl.parties.map((party) => {
      const def = PARTY_MAP[party.id] || PARTY_DEFS[0];
      let score = 54;
      const reasons = [];
      const add = (label, v) => {
        const val = Math.round(v);
        if (val !== 0) reasons.push({ label, v: val });
        score += val;
      };

      if (party.id === 'infra') {
        add('公共事業費', (d.publicWorksPct - 21) * 3.4);
        if (d.welfareMedPct > 35) add('福祉過多', -(d.welfareMedPct - 35) * 1.8);
      } else if (party.id === 'welfare') {
        add('社会保障費', (d.welfareMedPct - 29) * 3.2);
        if (d.publicWorksPct > 28) add('土木偏重', -(d.publicWorksPct - 28) * 1.8);
      } else if (party.id === 'reform') {
        add('産業DX費', (d.industryDxPct - 19) * 3.4);
        if (pRatio > 21) add('人件費過大', -(pRatio - 21) * 3.5);
        else if (pRatio <= 18.5) add('スリム人件費', 8);
      } else if (party.id === 'region') {
        const spread = Math.abs(d.publicWorksPct - def.ideal.publicWorksPct) +
          Math.abs(d.welfareMedPct - def.ideal.welfareMedPct) +
          Math.abs(d.industryDxPct - def.ideal.industryDxPct);
        add('バランス配分', 14 - spread * 1.15);
      } else if (party.id === 'fiscal') {
        if (balRatio >= 0.01) add('黒字予算', Math.min(20, balRatio * 180 + 8));
        else if (balRatio < -0.02) add('赤字拡大', Math.max(-36, balRatio * 260));
        else add('収支均衡', 6);
      }

      // 共通：極端な赤字予算や放漫歳出には慎重
      if (balRatio < -0.08 && party.id !== 'fiscal') {
        add('財政悪化懸念', Math.max(-18, (balRatio + 0.08) * 140));
      }
      if (totalProjPct > 76) {
        add('歳出膨張', -(totalProjPct - 76) * 2.5);
      }
      if (dissat > 42) {
        add('世論の反発', -Math.min(12, (dissat - 42) * 0.35));
      }
      if (party.lobbyBonus) {
        add('政策協定', party.lobbyBonus);
      }
      if (parl.acceptedRiderPartyId === party.id) {
        add('付帯要求合意', 14);
      }

      score = clamp(Math.round(score), 0, 100);
      const isBorderline = score >= 46 && score <= 54;
      let finalScore = score;
      if (isBorderline && opts && opts.resolveVote) {
        const swing = Math.floor(Math.random() * 9) - 4; // -4..+4 議場ムード揺らぎ
        finalScore = clamp(score + swing, 0, 100);
      }
      const support = finalScore >= 50;
      if (support) yesSeats += party.seats;
      else noSeats += party.seats;

      return {
        id: party.id,
        name: party.name,
        icon: party.icon,
        color: party.color,
        shortTag: party.shortTag,
        seats: party.seats,
        lobbyBonus: party.lobbyBonus || 0,
        score: finalScore,
        baseScore: score,
        isBorderline,
        riderAccepted: parl.acceptedRiderPartyId === party.id,
        support,
        reasons
      };
    });

    return {
      passed: yesSeats >= majority,
      yesSeats,
      noSeats,
      totalSeats: parl.totalSeats,
      majority,
      partyVotes,
      projectedFin,
      totalProjPct
    };
  }

  const PARTY_RIDERS = {
    infra: { label: '公共事業24%以上確保', cost: 2, apply: (d) => { d.publicWorksPct = Math.max(d.publicWorksPct || 21, 24); } },
    welfare: { label: '社会保障32%以上確保', cost: 2, apply: (d) => { d.welfareMedPct = Math.max(d.welfareMedPct || 29, 32); } },
    reform: { label: '産業DX22%以上確保', cost: 2, apply: (d) => { d.industryDxPct = Math.max(d.industryDxPct || 19, 22); } },
    region: { label: '3分野均衡配分へ調整', cost: 2, apply: (d) => { d.publicWorksPct = 21; d.welfareMedPct = 29; d.industryDxPct = 19; } },
    fiscal: { label: '緊縮黒字案(19/27/17%)', cost: 2, apply: (d) => { d.publicWorksPct = Math.min(d.publicWorksPct || 21, 19); d.welfareMedPct = Math.min(d.welfareMedPct || 29, 27); d.industryDxPct = Math.min(d.industryDxPct || 19, 17); } }
  };

  function adjustDraftBudget(state, org, key, delta) {
    const parl = ensureParliamentState(state, org);
    if (!parl.draftBudget || parl.draftBudget[key] === undefined) return { ok: false };
    parl.draftBudget[key] = clamp((parl.draftBudget[key] || 20) + delta, 8, 45);
    return { ok: true, draftBudget: parl.draftBudget };
  }

  function acceptPartyRiderAction(state, org, partyId) {
    Models.ensureOrgReorgState(org);
    const parl = ensureParliamentState(state, org);
    const party = parl.parties.find((p) => p.id === partyId);
    const rider = PARTY_RIDERS[partyId];
    if (!party || !rider) return { ok: false, error: '対象会派の付帯要求が見つかりません。' };
    if (parl.acceptedRiderPartyId === partyId) return { ok: false, error: 'すでにこの会派の付帯要求を受け入れています。' };
    if (org.reorgPoints < rider.cost) {
      return { ok: false, error: `行革ポイントが不足しています（必要: ${rider.cost} Pt ／ 保有: ${org.reorgPoints} Pt）。` };
    }
    org.reorgPoints -= rider.cost;
    rider.apply(parl.draftBudget);
    parl.acceptedRiderPartyId = partyId;
    return { ok: true, party, rider };
  }

  function lobbyPartyAction(state, org, partyId) {
    Models.ensureOrgReorgState(org);
    const parl = ensureParliamentState(state, org);
    const party = parl.parties.find((p) => p.id === partyId);
    if (!party) return { ok: false, error: '対象会派が見つかりません。' };
    if ((party.lobbyBonus || 0) >= 32) return { ok: false, error: 'この会派とは今会期すでに十分な政策協定を結んでいます。' };
    if (org.reorgPoints < LOBBY_COST) {
      return { ok: false, error: `行革ポイントが不足しています（必要: ${LOBBY_COST} Pt ／ 保有: ${org.reorgPoints} Pt）。` };
    }
    org.reorgPoints -= LOBBY_COST;
    party.lobbyBonus = Math.min(32, (party.lobbyBonus || 0) + 16);
    return { ok: true, party, cost: LOBBY_COST };
  }

  function submitBudgetVoteAction(state, org) {
    const parl = ensureParliamentState(state, org);
    const ev = evaluateBudgetBill(state, org, parl.draftBudget, { resolveVote: !org.aiControlled });
    const dateStr = Models.formatDateFull(state.date);
    parl.lastVote = {
      dateStr,
      passed: ev.passed,
      yesSeats: ev.yesSeats,
      noSeats: ev.noSeats,
      totalSeats: ev.totalSeats,
      partyVotes: ev.partyVotes.map((pv) => ({ id: pv.id, name: pv.name, seats: pv.seats, support: pv.support, score: pv.score }))
    };

    if (!ev.passed) {
      org.dissatisfaction = clamp((org.dissatisfaction || 0) + 1.5, 0, 100);
      Models.addHistory(state, org, {
        category: 'event',
        subType: 'parliament',
        title: `【${parl.assemblyName} 予算案否決】賛成 ${ev.yesSeats} ／ 反対 ${ev.noSeats}（過半数 ${ev.majority}）`,
        detail: `公共事業${parl.draftBudget.publicWorksPct}%・社会保障${parl.draftBudget.welfareMedPct}%・産業DX${parl.draftBudget.industryDxPct}%`
      });
      return {
        ok: false,
        rejected: true,
        evalRes: ev,
        error: `${parl.assemblyName}で予算案が否決されました（賛成 ${ev.yesSeats}／過半数 ${ev.majority}）。配分や付帯要求合意を見直してください。`
      };
    }

    // 可決！承認済み予算として発効
    org.budgetPolicy = {
      publicWorksPct: parl.draftBudget.publicWorksPct,
      welfareMedPct: parl.draftBudget.welfareMedPct,
      industryDxPct: parl.draftBudget.industryDxPct
    };
    const approvedFY = getTargetFiscalYear(state.date);
    parl.budgetApprovedYear = Math.max(parl.budgetApprovedYear || 0, approvedFY);
    parl.provisionalMode = false;
    parl.acceptedRiderPartyId = null;
    parl.parties.forEach((p) => {
      p.lobbyBonus = 0;
    });

    if (GovSim.Sim && GovSim.Sim.recalculateOrg) {
      GovSim.Sim.recalculateOrg(state, org);
      const fin = GovSim.Sim.computeMonthlyFinance(state, org);
      org.finance.lastMonthlyBalance = fin.balance;
      org.finance.personnelRatioPct = fin.personnelRatioPct;
    }

    Models.addHistory(state, org, {
      category: 'event',
      subType: 'parliament',
      title: `【${parl.assemblyName} 予算成立】賛成 ${ev.yesSeats} ／ 反対 ${ev.noSeats}`,
      detail: `公共事業 ${org.budgetPolicy.publicWorksPct}% ／ 社会保障 ${org.budgetPolicy.welfareMedPct}% ／ 産業DX ${org.budgetPolicy.industryDxPct}%`
    });

    return { ok: true, evalRes: ev };
  }

  // ====== 定期選挙・改選 ======
  function holdElection(state, org) {
    const parl = ensureParliamentState(state, org);
    const getF = (id) => (org.domainStats && org.domainStats[id] ? org.domainStats[id].fulfillment : 100);
    const shortage = (ids) => {
      let s = 0;
      ids.forEach((id) => {
        s += Math.max(0, 95 - getF(id));
      });
      return s / ids.length;
    };

    const weights = {};
    PARTY_DEFS.forEach((p) => {
      weights[p.id] = p.baseWeight;
    });
    // 世論の不満分野に応じて各党の得票が変化
    weights.infra += shortage(['infra_urban', 'disaster']) * 0.55;
    weights.welfare += shortage(['elder_welfare', 'child_edu', 'medical_hosp', 'health_infect']) * 0.6;
    weights.reform += shortage(['digital_dx', 'industry_tour']) * 0.45 + Math.max(0, (org.finance.personnelRatioPct || 18) - 19) * 2.4;
    weights.region += shortage(['agri_region', 'env_sanitation']) * 0.5 + ((org.spatialSummary && org.spatialSummary.electionRegionalBoost) || 0);
    weights.fiscal += (org.finance && org.finance.fund < 0 ? 16 : 0) + (org.finance && org.finance.lastMonthlyBalance < 0 ? 7 : 0);

    // 緩やかな政治スイング（±14%）
    Object.keys(weights).forEach((k) => {
      weights[k] = Math.max(5, weights[k] * (0.86 + Math.random() * 0.28));
    });

    const newSeats = allocateSeats(parl.totalSeats, weights);
    const diffs = [];
    let topParty = null;
    parl.parties.forEach((p) => {
      const prev = p.seats;
      p.seats = newSeats[p.id] || 1;
      p.lobbyBonus = 0;
      const d = p.seats - prev;
      if (d !== 0) diffs.push(`${p.name}${d > 0 ? '+' : ''}${d}`);
      if (!topParty || p.seats > topParty.seats) topParty = p;
    });

    parl.nextElectionYear = state.date.year + parl.termYears;
    parl.nextElectionMonth = 4;

    const summary = `第1党: ${topParty.name}（${topParty.seats}${parl.unitLabel}）${diffs.length ? ' ／ ' + diffs.slice(0, 3).join('・') : ''}`;
    parl.electionHistory.unshift({
      year: state.date.year,
      month: state.date.month,
      summary,
      seatsByParty: newSeats
    });
    if (parl.electionHistory.length > 20) parl.electionHistory.pop();

    Models.addHistory(state, org, {
      category: 'event',
      subType: 'election',
      title: `【${parl.assemblyName} 改選】${topParty.icon} ${topParty.name}が第1党（${topParty.seats}/${parl.totalSeats}${parl.unitLabel}）`,
      detail: `${topParty.shortTag}が主導権を握りました。${diffs.join('、')}`
    });

    if (GovSim.Campaigns && GovSim.Campaigns.pushDramaCard && !org.aiControlled) {
      GovSim.Campaigns.pushDramaCard(state, {
        kind: 'election',
        badge: `🗳️ ${parl.assemblyName} 改選結果`,
        title: `${topParty.icon} ${topParty.name} が第1党（${topParty.seats}/${parl.totalSeats}${parl.unitLabel}）`,
        before: '改選前の議席勢力',
        after: diffs.length ? diffs.slice(0, 3).join('・') : `${topParty.name} 現状維持`,
        detail: `${topParty.shortTag}が議会主導権を掌握しました。次年度予算審議への影響を確認してください。`,
        action: 'open-win',
        actionLabel: '🏛️ 議会勢力を見る',
        actionAttrs: { 'data-win-type': 'parliament' }
      });
    }

    return { topParty, summary, newSeats };
  }

  // AI機関の予算自動編成＆可決（毎年度3月）
  function runAiBudgetApproval(state, org) {
    if (!org.aiControlled) return;
    const parl = ensureParliamentState(state, org);
    // 議席加重平均の理想配分へ寄せて可決を目指す
    let pw = 0;
    let wm = 0;
    let dx = 0;
    let tot = 0;
    parl.parties.forEach((p) => {
      const def = PARTY_MAP[p.id];
      if (!def) return;
      pw += def.ideal.publicWorksPct * p.seats;
      wm += def.ideal.welfareMedPct * p.seats;
      dx += def.ideal.industryDxPct * p.seats;
      tot += p.seats;
    });
    if (tot > 0) {
      parl.draftBudget = {
        publicWorksPct: clamp(Math.round(pw / tot), 12, 36),
        welfareMedPct: clamp(Math.round(wm / tot), 16, 40),
        industryDxPct: clamp(Math.round(dx / tot), 12, 32)
      };
    }
    const candidates = [
      parl.draftBudget,
      { publicWorksPct: 21, welfareMedPct: 29, industryDxPct: 19 },
      { publicWorksPct: 20, welfareMedPct: 28, industryDxPct: 18 },
      { publicWorksPct: 19, welfareMedPct: 27, industryDxPct: 17 }
    ];
    for (let i = 0; i < candidates.length; i++) {
      parl.draftBudget = Object.assign({}, candidates[i]);
      if (evaluateBudgetBill(state, org, parl.draftBudget).passed) {
        submitBudgetVoteAction(state, org);
        return;
      }
    }
    // どの均衡案も通らない極端な状況でもAIが暫定予算スパイラルで永久破綻しないよう緊縮修正可決
    org.budgetPolicy = { publicWorksPct: 19, welfareMedPct: 27, industryDxPct: 17 };
    parl.budgetApprovedYear = Math.max(parl.budgetApprovedYear || 0, getTargetFiscalYear(state.date));
    parl.provisionalMode = false;
  }

  // ====== 半円議席アークSVG ======
  function renderParliamentArcSvg(parl, evalRes) {
    const seatsList = [];
    const voteMap = {};
    if (evalRes && evalRes.partyVotes) {
      evalRes.partyVotes.forEach((pv) => {
        voteMap[pv.id] = pv;
      });
    }
    parl.parties.forEach((p) => {
      const pv = voteMap[p.id];
      for (let i = 0; i < p.seats; i++) {
        seatsList.push({ color: p.color, support: pv ? pv.support : true, partyName: p.name });
      }
    });

    const n = seatsList.length;
    const rows = n >= 60 ? 4 : n >= 30 ? 3 : 2;
    const cx = 140;
    const cy = 122;
    const rMin = 48;
    const rMax = 104;
    const dots = [];

    // 各列の半径に比例して議席を割り振り
    const radii = [];
    let rSum = 0;
    for (let r = 0; r < rows; r++) {
      const rad = rows === 1 ? rMax : rMin + ((rMax - rMin) * r) / (rows - 1);
      radii.push(rad);
      rSum += rad;
    }
    const counts = radii.map((rad) => Math.max(1, Math.round((rad / rSum) * n)));
    let diff = n - counts.reduce((a, b) => a + b, 0);
    while (diff !== 0) {
      for (let r = rows - 1; r >= 0 && diff !== 0; r--) {
        if (diff > 0) {
          counts[r]++;
          diff--;
        } else if (counts[r] > 1) {
          counts[r]--;
          diff++;
        }
      }
    }

    // 角度順（左→右）に席座標を並べることで政党の塊がくっきり分かれる
    const coords = [];
    for (let r = 0; r < rows; r++) {
      const c = counts[r];
      const rad = radii[r];
      for (let i = 0; i < c; i++) {
        const angle = c === 1 ? Math.PI / 2 : Math.PI - (i / (c - 1)) * Math.PI;
        coords.push({
          angle,
          x: cx + rad * Math.cos(angle),
          y: cy - rad * Math.sin(angle)
        });
      }
    }
    coords.sort((a, b) => b.angle - a.angle);

    const dotR = n >= 80 ? 4.1 : n >= 40 ? 5.2 : 6.8;
    for (let i = 0; i < n && i < coords.length; i++) {
      const s = seatsList[i];
      const pt = coords[i];
      const opacity = s.support ? '1' : '0.32';
      const stroke = s.support ? '#ffffff' : s.color;
      dots.push(`<circle cx="${pt.x.toFixed(1)}" cy="${pt.y.toFixed(1)}" r="${dotR}" fill="${s.color}" fill-opacity="${opacity}" stroke="${stroke}" stroke-width="1.1"><title>${s.partyName}（${s.support ? '賛成' : '反対'}）</title></circle>`);
    }

    const yesTxt = evalRes ? `${evalRes.yesSeats}/${parl.totalSeats}` : `${parl.totalSeats}`;
    const subTxt = evalRes ? (evalRes.passed ? '可決見込' : `あと${evalRes.majority - evalRes.yesSeats}席`) : parl.assemblyName;
    const subColor = evalRes ? (evalRes.passed ? '#059669' : '#dc2626') : '#475569';

    return `
      <svg viewBox="0 0 280 136" style="width:100%; max-width:17.5rem; height:auto; display:block; margin:0 auto;">
        ${dots.join('')}
        <text x="${cx}" y="${cy - 14}" text-anchor="middle" font-size="16" font-weight="800" fill="#0f172a">${yesTxt}</text>
        <text x="${cx}" y="${cy + 3}" text-anchor="middle" font-size="11" font-weight="700" fill="${subColor}">${subTxt}</text>
      </svg>
    `;
  }

  GovSim.Parliament = {
    ASSEMBLY_META,
    PARTY_DEFS,
    PARTY_MAP,
    PARTY_RIDERS,
    BUDGET_GROUPS,
    LOBBY_COST,
    ensureParliamentState,
    getTargetFiscalYear,
    needsBudgetApprovalSoon,
    computeBudgetConstraints,
    evaluateBudgetBill,
    adjustDraftBudget,
    acceptPartyRiderAction,
    lobbyPartyAction,
    submitBudgetVoteAction,
    holdElection,
    runAiBudgetApproval,
    renderParliamentArcSvg
  };
})();
