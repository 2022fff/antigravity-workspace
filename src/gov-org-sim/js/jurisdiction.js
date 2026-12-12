(function () {
  'use strict';

  // ====== v0.5 所掌（業務細目）・権限・機関間関係・業務移管 ======
  const GovSim = (window.GovSim = window.GovSim || {});
  const Data = GovSim.Data;

  const TIERS = ['ministry', 'prefecture', 'municipality', 'agency'];
  const TIER_META = {
    ministry: { rank: 0, short: '国', label: '中央省庁', icon: '🏛️', color: '#7c3aed' },
    prefecture: { rank: 1, short: '県', label: '県庁', icon: '🏢', color: '#2563eb' },
    municipality: { rank: 2, short: '市', label: '市役所', icon: '🏫', color: '#059669' },
    agency: { rank: 3, short: '公', label: '公社', icon: '🏥', color: '#d97706' }
  };

  const DOMAIN_ICONS = {
    civil_reg: '🪪',
    tax_rev: '💴',
    budget_fin: '📒',
    hr_labor: '👔',
    legal_audit: '⚖️',
    disaster: '🚒',
    infra_urban: '🏗️',
    env_sanitation: '♻️',
    health_infect: '🦠',
    medical_hosp: '🏥',
    elder_welfare: '🧓',
    child_edu: '🧒',
    industry_tour: '🏭',
    agri_region: '🌾',
    pr_citizen: '📣',
    digital_dx: '💻',
    general_affairs: '📎'
  };

  const M = 'ministry';
  const P = 'prefecture';
  const C = 'municipality';
  const A = 'agency';

  // [分野ID, 庁内業務の業務量, [ [細目ID, 名称, 初期所掌, 所掌可能範囲, 業務量w, 権限power], ... ] ]
  const RAW_SUBS = [
    ['civil_reg', 0.2, [
      ['cr_system', '戸籍・住民台帳制度', M, [M, P], 0.45, 3],
      ['cr_passport', '旅券（パスポート）発給', P, [P, C], 0.45, 2],
      ['cr_window', '住民票・戸籍届出窓口', C, [C, A], 0.7, 1],
      ['cr_mynumber', 'マイナンバーカード交付', C, [M, C, A], 0.5, 1]
    ]],
    ['tax_rev', 0.4, [
      ['tx_national', '国税・地方交付税算定', M, [M, P], 0.75, 5],
      ['tx_pref', '県税（自動車税等）賦課徴収', P, [P, C], 0.7, 3],
      ['tx_muni', '市町村税賦課・滞納整理', C, [P, C, A], 0.75, 3],
      ['tx_fee', '使用料・料金徴収代行', A, [C, A], 0.2, 1]
    ]],
    ['budget_fin', 0.8, [
      ['bf_localfin', '地方財政計画・地方債許可', M, [M, P], 0.6, 5],
      ['bf_subsidy', '市町村財政支援・補助金審査', P, [M, P], 0.25, 4],
      ['bf_facility', '公共施設マネジメント', C, [P, C, A], 0.2, 1],
      ['bf_trust', '基金・資産運用受託', A, [P, C, A], 0.15, 1]
    ]],
    ['hr_labor', 0.9, [
      ['hr_standard', '公務員制度・定員給与基準', M, [M, P], 0.25, 4],
      ['hr_labor_office', '労働相談・職業訓練', P, [M, P, C], 0.1, 2],
      ['hr_employment', '就労支援・シルバー人材', C, [P, C, A], 0.1, 1],
      ['hr_dispatch', '職員派遣・研修受託', A, [P, C, A], 0.05, 1]
    ]],
    ['legal_audit', 0.7, [
      ['la_legislation', '法令立案・解釈', M, [M, P], 0.75, 5],
      ['la_appeal', '行政不服審査・市町村指導監督', P, [M, P], 0.3, 4],
      ['la_bylaw', '例規整備・公文書管理', C, [P, C], 0.2, 1],
      ['la_compliance', '受託事業の監査・コンプラ', A, [C, A], 0.1, 1]
    ]],
    ['disaster', 0.25, [
      ['ds_national', '国家防災計画・広域応援調整', M, [M, P], 1.05, 5],
      ['ds_river', '河川砂防・広域災害対策', P, [M, P, C], 1.0, 4],
      ['ds_shelter', '避難所運営・消防団', C, [P, C, A], 0.85, 2],
      ['ds_stockpile', '防災施設・備蓄倉庫の運営', A, [P, C, A], 0.7, 1]
    ]],
    ['infra_urban', 0.15, [
      ['iu_national_road', '国道・一級河川整備', M, [M, P], 0.95, 5],
      ['iu_city_plan', '県道・都市計画決定', P, [M, P, C], 1.1, 4],
      ['iu_local_road', '市道・上下水道・建築確認', C, [P, C, A], 1.0, 3],
      ['iu_housing', '公営住宅・公園の管理運営', A, [P, C, A], 1.2, 1]
    ]],
    ['env_sanitation', 0.15, [
      ['es_standard', '環境基準・温暖化対策', M, [M, P], 0.8, 4],
      ['es_industrial', '産業廃棄物・公害規制', P, [M, P, C], 0.95, 4],
      ['es_garbage', 'ごみ収集・一般廃棄物', C, [C, A], 1.1, 2],
      ['es_plant', '清掃工場・斎場の運営', A, [C, A], 0.85, 1]
    ]],
    ['health_infect', 0.15, [
      ['hi_crisis', '感染症危機管理・検疫', M, [M, P], 1.1, 5],
      ['hi_hc_center', '保健所・感染症調査', P, [M, P, C], 1.1, 4],
      ['hi_vaccine', '予防接種・健康診断', C, [P, C, A], 1.0, 2],
      ['hi_checkup', '検診センター運営', A, [C, A], 1.2, 1]
    ]],
    ['medical_hosp', 0.1, [
      ['mh_insurance', '診療報酬・医療保険制度', M, [M, P], 1.1, 5],
      ['mh_plan', '医療計画・病床規制', P, [M, P], 1.2, 5],
      ['mh_emergency', '救急・休日診療所', C, [P, C, A], 0.9, 2],
      ['mh_hospital', '公立病院運営', A, [P, C, A], 1.45, 2]
    ]],
    ['elder_welfare', 0.1, [
      ['ew_system', '介護保険・障害福祉制度', M, [M, P], 0.95, 4],
      ['ew_guidance', '生活保護・施設指導監督', P, [M, P, C], 0.95, 4],
      ['ew_care_cert', '介護認定・障害者支援', C, [P, C, A], 1.2, 2],
      ['ew_facility', '福祉施設・デイサービス運営', A, [C, A], 1.1, 1]
    ]],
    ['child_edu', 0.1, [
      ['ce_policy', '子ども政策・教育制度', M, [M, P], 0.9, 4],
      ['ce_consult', '児童相談所・教員人事', P, [M, P, C], 0.9, 4],
      ['ce_school', '保育所・小中学校運営', C, [P, C, A], 1.2, 2],
      ['ce_support', '子育て支援施設運営', A, [C, A], 0.65, 1]
    ]],
    ['industry_tour', 0.1, [
      ['it_policy', '産業政策・通商', M, [M, P], 0.95, 5],
      ['it_invest', '企業誘致・中小企業融資', P, [M, P, C], 1.15, 4],
      ['it_local', '商店街・地域観光振興', C, [P, C, A], 0.85, 2],
      ['it_facility', '観光施設・コンベンション運営', A, [P, C, A], 1.2, 1]
    ]],
    ['agri_region', 0.1, [
      ['ag_policy', '農政・食料安全保障', M, [M, P], 0.85, 5],
      ['ag_permit', '農地転用許可・林業水産', P, [M, P, C], 1.15, 4],
      ['ag_revital', '地域おこし・移住定住', C, [P, C, A], 0.8, 2],
      ['ag_market', '直売所・地域交流施設運営', A, [C, A], 0.7, 1]
    ]],
    ['pr_citizen', 0.55, [
      ['pr_national', '国民向け政策広報', M, [M, P], 0.35, 2],
      ['pr_pref', '県政広報・広域観光PR', P, [P, C], 0.4, 2],
      ['pr_community', '市民協働・自治会支援', C, [P, C, A], 0.6, 2],
      ['pr_service', '施設利用者サービス', A, [C, A], 0.3, 1]
    ]],
    ['digital_dx', 0.55, [
      ['dx_standard', '自治体システム標準化・マイナ基盤', M, [M, P], 0.75, 5],
      ['dx_pref_net', '県域ネットワーク・市町村DX支援', P, [M, P, C], 0.5, 3],
      ['dx_online', '行政手続オンライン化', C, [P, C, A], 0.5, 2],
      ['dx_facility', '施設予約・公社DX', A, [C, A], 0.7, 1]
    ]],
    ['general_affairs', 0.65, [
      ['ga_gov_procure', '政府調達・官庁営繕基準', M, [M, P], 0.45, 3],
      ['ga_pref_bid', '県有契約・入札監視事務', P, [M, P, C], 0.4, 2],
      ['ga_muni_shared', '庶務集中・庁舎契約出納', C, [P, C, A], 0.4, 2],
      ['ga_agency_procure', '施設備品調達・出納受託', A, [C, A], 0.3, 1]
    ]]
  ];

  const SUB_ITEMS = [];
  const SUB_MAP = {};
  const SUBS_BY_DOMAIN = {};
  const INTERNAL_WEIGHT = {};
  RAW_SUBS.forEach(([domainId, internalW, list]) => {
    INTERNAL_WEIGHT[domainId] = internalW;
    SUBS_BY_DOMAIN[domainId] = [];
    list.forEach(([id, name, owner, allowed, w, power]) => {
      const sub = { id, domainId, name, owner, allowed, w, power };
      SUB_ITEMS.push(sub);
      SUB_MAP[id] = sub;
      SUBS_BY_DOMAIN[domainId].push(sub);
    });
  });

  const DIFFICULTIES = [
    {
      id: 'easy',
      icon: '🌱',
      label: 'やさしい',
      tip: '全分野がほぼ充足（100〜112%）した状態から始まります。じっくり組織いじりを楽しみたい方向け。',
      base: [100, 112],
      pressureCount: [0, 0],
      pressure: [100, 100]
    },
    {
      id: 'normal',
      icon: '⚖️',
      label: 'ふつう',
      tip: '大半の分野は85〜100%、2〜4分野が62〜75%の人手不足。改編や業務移管をしないと不満が溜まっていきます。',
      base: [85, 100],
      pressureCount: [2, 4],
      pressure: [62, 75]
    },
    {
      id: 'hard',
      icon: '🔥',
      label: 'むずかしい',
      tip: '全分野が70〜86%の慢性的な人手不足。業務の押し付け合いと大胆な機構改革が必須です。',
      base: [70, 86],
      pressureCount: [2, 3],
      pressure: [58, 65]
    }
  ];
  const DIFFICULTY_MAP = {};
  DIFFICULTIES.forEach((d) => {
    DIFFICULTY_MAP[d.id] = d;
  });

  const COST_RATE = 0.03; // 細目の業務量1あたり、月額予算の3%を事業費として要する
  const DEFAULT_RELATION = 60;

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }
  function rand(lo, hi) {
    return lo + Math.random() * (hi - lo);
  }

  // ====== 状態初期化 ======
  function ensureJurisdictionState(state) {
    if (!state.jurisdiction) state.jurisdiction = {};
    SUB_ITEMS.forEach((s) => {
      if (!state.jurisdiction[s.id]) state.jurisdiction[s.id] = s.owner;
    });
    if (!state.relations) state.relations = {};
    if (!Array.isArray(state.grants)) state.grants = [];
    if (!Array.isArray(state.juriInbox)) state.juriInbox = [];
    (state.organizations || []).forEach((org) => {
      if (!org.domainCalib) org.domainCalib = {};
      if (typeof org.basePower !== 'number') org.basePower = computePower(state, org);
    });
  }

  function getOrgByTier(state, tier) {
    return (state.organizations || []).find((o) => o.tier === tier) || null;
  }

  function getOwnerTier(state, subId) {
    return (state.jurisdiction && state.jurisdiction[subId]) || (SUB_MAP[subId] && SUB_MAP[subId].owner);
  }

  function getOwnedSubs(state, org, domainId) {
    const list = domainId ? SUBS_BY_DOMAIN[domainId] || [] : SUB_ITEMS;
    return list.filter((s) => getOwnerTier(state, s.id) === org.tier);
  }

  function getOrgDomainWeight(state, org, domainId) {
    let w = INTERNAL_WEIGHT[domainId] || 0;
    getOwnedSubs(state, org, domainId).forEach((s) => {
      w += s.w;
    });
    return Math.max(0.05, w);
  }

  function computePower(state, org) {
    let p = 0;
    getOwnedSubs(state, org).forEach((s) => {
      p += s.power;
    });
    return p;
  }

  function relKey(a, b) {
    return a < b ? `${a}|${b}` : `${b}|${a}`;
  }
  function getRelation(state, orgIdA, orgIdB) {
    if (!state.relations) state.relations = {};
    const k = relKey(orgIdA, orgIdB);
    return typeof state.relations[k] === 'number' ? state.relations[k] : DEFAULT_RELATION;
  }
  function changeRelation(state, orgIdA, orgIdB, delta) {
    if (orgIdA === orgIdB) return;
    const k = relKey(orgIdA, orgIdB);
    state.relations[k] = clamp(Math.round((getRelation(state, orgIdA, orgIdB) + delta) * 10) / 10, 0, 100);
  }

  function subMonthlyCost(org, sub) {
    return Math.round(((org.annualBudgetManYen || 14400000) / 12) * sub.w * COST_RATE);
  }

  // ====== 財政への影響（事業費差分・交付金・権限による歳入補正） ======
  function computeJurisdictionFinance(state, org) {
    ensureJurisdictionState(state);
    let extraCost = 0;
    SUB_ITEMS.forEach((s) => {
      const owner = getOwnerTier(state, s.id);
      if (owner === org.tier && s.owner !== org.tier) extraCost += subMonthlyCost(org, s);
      else if (owner !== org.tier && s.owner === org.tier) extraCost -= subMonthlyCost(org, s);
    });
    let grantsIn = 0;
    let grantsOut = 0;
    state.grants.forEach((g) => {
      if (g.toOrgId === org.id) grantsIn += g.amount;
      if (g.fromOrgId === org.id) grantsOut += g.amount;
    });
    const power = computePower(state, org);
    const basePower = typeof org.basePower === 'number' ? org.basePower : power;
    const powerMult = clamp(1 + (power - basePower) * 0.004, 0.92, 1.1);

    // 上位機関との関係（補助金の付きやすさ）
    let relSum = 0;
    let relCnt = 0;
    (state.organizations || []).forEach((o) => {
      if (o.id === org.id) return;
      if (TIER_META[o.tier] && TIER_META[org.tier] && TIER_META[o.tier].rank < TIER_META[org.tier].rank) {
        relSum += getRelation(state, org.id, o.id);
        relCnt++;
      }
    });
    const relationMult = relCnt > 0 ? clamp(1 + (relSum / relCnt - DEFAULT_RELATION) * 0.001, 0.96, 1.04) : 1.0;

    return { extraCost, grantsIn, grantsOut, power, basePower, powerMult, relationMult };
  }

  // ====== 難易度キャリブレーション（地域特性係数） ======
  // targets: 反復呼び出し時に同じ目標値を使うための保持オブジェクト（初回に抽選して格納）
  function calibrateDifficulty(state, org, difficultyId, targets) {
    const diff = DIFFICULTY_MAP[difficultyId] || DIFFICULTY_MAP.normal;
    const ids = Data.DOMAINS.map((d) => d.id);
    targets = targets || {};
    if (Object.keys(targets).length === 0) {
      const pressureN = Math.round(rand(diff.pressureCount[0], diff.pressureCount[1]));
      const shuffled = ids.slice().sort(() => Math.random() - 0.5);
      const pressureSet = {};
      shuffled.slice(0, pressureN).forEach((id) => {
        pressureSet[id] = true;
      });
      ids.forEach((id) => {
        const range = pressureSet[id] ? diff.pressure : diff.base;
        targets[id] = rand(range[0], range[1]);
      });
    }
    org.domainCalib = org.domainCalib || {};
    ids.forEach((id) => {
      const st = org.domainStats[id];
      const curCalib = org.domainCalib[id] || 1;
      if (!st || st.demand <= 0) return;
      const curF = (st.capacity / st.demand) * 100;
      org.domainCalib[id] = Math.round(clamp((curCalib * curF) / targets[id], 0.4, 4.5) * 1000) / 1000;
    });
    org.difficulty = diff.id;
  }

  // ====== 業務移管の評価（合意スコア） ======
  function evaluateTransfer(state, proposer, subId, toTier, funded) {
    ensureJurisdictionState(state);
    const sub = SUB_MAP[subId];
    if (!sub) return { ok: false, error: '業務細目が見つかりません。' };
    const fromTier = getOwnerTier(state, subId);
    if (fromTier === toTier) return { ok: false, error: 'すでにその機関の所掌です。' };
    if (sub.allowed.indexOf(toTier) === -1) {
      return { ok: false, error: `「${sub.name}」は${TIER_META[toTier].label}へは移管できません（法令上の所掌範囲外）。` };
    }
    if (fromTier !== proposer.tier && toTier !== proposer.tier) {
      return { ok: false, error: '自機関が関わる移管のみ協議できます。' };
    }
    const fromOrg = getOrgByTier(state, fromTier);
    const toOrg = getOrgByTier(state, toTier);
    if (!fromOrg || !toOrg) return { ok: false, error: '相手機関が存在しません。' };

    const giving = fromTier === proposer.tier;
    const counter = giving ? toOrg : fromOrg;
    const propRank = TIER_META[proposer.tier].rank;
    const counterRank = TIER_META[counter.tier].rank;
    const proposerHigher = propRank < counterRank;
    const factors = [];
    const add = (label, v) => {
      const val = Math.round(v);
      if (val !== 0) factors.push({ label, v: val });
      return val;
    };

    let score = 50;
    const rel = getRelation(state, proposer.id, counter.id);
    score += add('関係', (rel - DEFAULT_RELATION) * 0.5);

    const pp = computePower(state, proposer);
    const cp = computePower(state, counter);
    score += add('影響力', clamp((pp - cp) * 0.25, -12, 12));

    const dStat = counter.domainStats && counter.domainStats[sub.domainId];
    const cf = dStat ? dStat.fulfillment : 100;

    if (giving) {
      score += add(proposerHigher ? '上位機関の指導' : '下からの押し付け', proposerHigher ? 12 : -8);
      score += add(funded ? '財源付き' : '財源なし', funded ? 22 : -18);
      score += add('相手の負荷', cf < 85 ? -15 : cf < 100 ? -5 : cf >= 115 ? 8 : 0);
      if (counter.finance && counter.finance.fund < 0) score += add('相手が赤字', -15);
      score += add('権限が増える', sub.power * 2);
      const curW = getOrgDomainWeight(state, counter, sub.domainId);
      score += add('業務量増', -Math.min(20, (sub.w / curW) * 10));
    } else {
      score += add(proposerHigher ? '上位機関の引き上げ' : '分権要求', proposerHigher ? 10 : -5);
      score += add('権限を失う', -sub.power * 4);
      score += add('相手の負担軽減', cf < 85 ? 18 : cf < 100 ? 6 : cf >= 115 ? -8 : 0);
      if (funded) score += add('財源も要求', -12);
    }
    score = clamp(Math.round(score), 0, 100);

    const fromCost = subMonthlyCost(fromOrg, sub);
    const toCost = subMonthlyCost(toOrg, sub);
    const grantAmount = funded ? Math.min(fromCost, Math.round(toCost * 1.5)) : 0;
    const cost = 8 + sub.power;
    const canForce = proposerHigher && score < 50;

    return {
      ok: true,
      sub,
      fromTier,
      toTier,
      fromOrg,
      toOrg,
      counter,
      giving,
      funded: Boolean(funded),
      score,
      accepted: score >= 50,
      canForce,
      factors,
      fromCost,
      toCost,
      grantAmount,
      cost,
      forceCost: cost + 10,
      powerDelta: giving ? -sub.power : sub.power
    };
  }

  function isSubPending(state, subId) {
    return (state.organizations || []).some((o) => (o.pendingReorgs || []).some((p) => p.opType === 'transfer' && p.params.subId === subId));
  }

  function proposeTransferAction(state, proposer, params) {
    const GM = GovSim.Models;
    GM.ensureOrgReorgState(proposer);
    const ev = evaluateTransfer(state, proposer, params.subId, params.toTier, params.funded);
    if (!ev.ok) return ev;
    if (isSubPending(state, ev.sub.id)) return { ok: false, error: 'この業務細目はすでに移管案が予約されています。' };
    const forced = Boolean(params.force);
    const free = Boolean(params.free);
    if (!ev.accepted && !forced) {
      return { ok: false, error: `${ev.counter.name}が協議に応じませんでした（合意スコア ${ev.score}／50）。`, refused: true, ev };
    }
    if (forced && !ev.canForce && !ev.accepted) return { ok: false, error: '強行（法令による義務付け）は上位機関のみ可能です。' };
    const cost = free ? 0 : forced && !ev.accepted ? ev.forceCost : ev.cost;
    if (proposer.reorgPoints < cost) {
      return { ok: false, error: `行革ポイントが不足しています（必要: ${cost} Pt ／ 保有: ${proposer.reorgPoints} Pt）。` };
    }
    proposer.reorgPoints -= cost;
    const arrow = `${TIER_META[ev.fromTier].short}→${TIER_META[ev.toTier].short}`;
    const plan = {
      id: GM.nextId(state, 'plan'),
      opType: 'transfer',
      targetUnitId: null,
      targetUnitName: '',
      params: {
        subId: ev.sub.id,
        fromTier: ev.fromTier,
        toTier: ev.toTier,
        funded: ev.funded,
        forced: forced && !ev.accepted,
        grantAmount: ev.grantAmount,
        requested: Boolean(params.requested)
      },
      summary: `🤝 業務移管（${arrow}）：「${ev.sub.name}」${ev.funded ? '・財源付き' : ''}${forced && !ev.accepted ? '・法令で義務付け' : ''}`,
      cost,
      createdDate: GM.formatDateFull(state.date)
    };
    proposer.pendingReorgs.push(plan);
    return { ok: true, plan, cost, ev };
  }

  // 4月1日の定期機構改革で実行
  function executeTransfer(state, params) {
    ensureJurisdictionState(state);
    const sub = SUB_MAP[params.subId];
    if (!sub) return { ok: false };
    if (getOwnerTier(state, sub.id) !== params.fromTier) return { ok: false };
    const fromOrg = getOrgByTier(state, params.fromTier);
    const toOrg = getOrgByTier(state, params.toTier);
    if (!fromOrg || !toOrg) return { ok: false };

    state.jurisdiction[sub.id] = params.toTier;
    state.grants = state.grants.filter((g) => g.subId !== sub.id);
    if (params.funded && params.grantAmount > 0) {
      state.grants.push({ subId: sub.id, fromOrgId: fromOrg.id, toOrgId: toOrg.id, amount: params.grantAmount });
    }

    const downward = TIER_META[params.toTier].rank > TIER_META[params.fromTier].rank;
    let relDelta;
    if (params.requested) relDelta = 6;
    else if (downward) relDelta = params.funded ? 4 : -12;
    else relDelta = params.funded ? 2 : -6;
    if (params.forced) relDelta -= 20;
    changeRelation(state, fromOrg.id, toOrg.id, relDelta);

    const GM = GovSim.Models;
    const arrow = `${fromOrg.name} → ${toOrg.name}`;
    [fromOrg, toOrg].forEach((o) => {
      GM.addHistory(state, o, {
        category: 'reorg',
        subType: 'transfer',
        title: `【業務移管】「${sub.name}」（${arrow}）${params.funded ? '・財源付き' : ''}${params.forced ? '・法令で義務付け' : ''}`,
        detail: `権限 ${o.id === toOrg.id ? '+' : '−'}${sub.power} ／ 関係 ${relDelta >= 0 ? '+' : ''}${relDelta}`
      });
    });
    if (GovSim.Sim && GovSim.Sim.recalculateOrg) {
      GovSim.Sim.recalculateOrg(state, fromOrg);
      GovSim.Sim.recalculateOrg(state, toOrg);
    }
    return { ok: true };
  }

  // ====== AI機関からの協議依頼 ======
  function maybeGenerateAiProposals(state) {
    ensureJurisdictionState(state);
    if (state.gameMode !== 'single_ai') return [];
    const player = (state.organizations || []).find((o) => !o.aiControlled);
    if (!player) return [];
    // 期限切れ
    state.juriInbox = state.juriInbox.filter((p) => {
      if (state.totalDays > p.expiresAt) {
        changeRelation(state, p.fromOrgId, player.id, -2);
        return false;
      }
      return true;
    });
    if (state.juriInbox.length >= 2) return [];
    const created = [];
    state.organizations.forEach((ai) => {
      if (!ai.aiControlled || Math.random() > 0.1) return;
      // 最も逼迫している分野で、プレイヤー機関へ移管可能な自所掌細目を探す
      let best = null;
      getOwnedSubs(state, ai).forEach((s) => {
        if (s.allowed.indexOf(player.tier) === -1 || isSubPending(state, s.id)) return;
        if (state.juriInbox.some((p) => p.subId === s.id)) return;
        const f = (ai.domainStats[s.domainId] && ai.domainStats[s.domainId].fulfillment) || 100;
        if (f < 88 && (!best || f < best.f)) best = { s, f };
      });
      if (!best) return;
      const funded = Math.random() < 0.55;
      const fromCost = subMonthlyCost(ai, best.s);
      const toCost = subMonthlyCost(player, best.s);
      const prop = {
        id: `jp_${state.totalDays}_${best.s.id}`,
        fromOrgId: ai.id,
        subId: best.s.id,
        fromTier: ai.tier,
        toTier: player.tier,
        funded,
        grantAmount: funded ? Math.min(fromCost, Math.round(toCost * 1.5)) : 0,
        expiresAt: state.totalDays + 90
      };
      state.juriInbox.push(prop);
      created.push({ prop, ai, sub: best.s });
    });
    return created;
  }

  function respondProposalAction(state, player, proposalId, accept) {
    ensureJurisdictionState(state);
    const idx = state.juriInbox.findIndex((p) => p.id === proposalId);
    if (idx === -1) return { ok: false, error: '協議依頼が見つかりません。' };
    const prop = state.juriInbox.splice(idx, 1)[0];
    if (!accept) {
      changeRelation(state, prop.fromOrgId, player.id, -4);
      return { ok: true, declined: true, prop };
    }
    if (getOwnerTier(state, prop.subId) !== prop.fromTier) return { ok: false, error: 'すでに所掌が変わっています。' };
    const GM = GovSim.Models;
    GM.ensureOrgReorgState(player);
    const sub = SUB_MAP[prop.subId];
    const plan = {
      id: GM.nextId(state, 'plan'),
      opType: 'transfer',
      targetUnitId: null,
      targetUnitName: '',
      params: {
        subId: prop.subId,
        fromTier: prop.fromTier,
        toTier: prop.toTier,
        funded: prop.funded,
        forced: false,
        grantAmount: prop.grantAmount,
        requested: true
      },
      summary: `🤝 業務移管（${TIER_META[prop.fromTier].short}→${TIER_META[prop.toTier].short}・依頼受諾）：「${sub.name}」${prop.funded ? '・財源付き' : ''}`,
      cost: 0,
      createdDate: GM.formatDateFull(state.date)
    };
    player.pendingReorgs.push(plan);
    return { ok: true, plan, prop };
  }

  function monthlyRelationDrift(state) {
    if (!state.relations) return;
    Object.keys(state.relations).forEach((k) => {
      const v = state.relations[k];
      if (v > DEFAULT_RELATION) state.relations[k] = Math.max(DEFAULT_RELATION, v - 0.5);
      else if (v < DEFAULT_RELATION) state.relations[k] = Math.min(DEFAULT_RELATION, v + 0.5);
    });
  }

  GovSim.Juris = {
    TIERS,
    TIER_META,
    DOMAIN_ICONS,
    SUB_ITEMS,
    SUB_MAP,
    SUBS_BY_DOMAIN,
    INTERNAL_WEIGHT,
    DIFFICULTIES,
    DIFFICULTY_MAP,
    ensureJurisdictionState,
    getOrgByTier,
    getOwnerTier,
    getOwnedSubs,
    getOrgDomainWeight,
    computePower,
    getRelation,
    changeRelation,
    subMonthlyCost,
    computeJurisdictionFinance,
    calibrateDifficulty,
    evaluateTransfer,
    isSubPending,
    proposeTransferAction,
    executeTransfer,
    maybeGenerateAiProposals,
    respondProposalAction,
    monthlyRelationDrift
  };
})();
