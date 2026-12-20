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
    elder_welfare: '🤝',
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
  // 17分野 × 7〜8細目（計130細目：旧IDをすべて維持しつつ国・県・市・公社の実務分担を細分化）
  const RAW_SUBS = [
    ['civil_reg', 0.18, [
      ['cr_system', '戸籍・住民台帳制度', M, [M, P], 0.25, 3],
      ['cr_nationality', '国籍・帰化・在外戸籍調整', M, [M, P], 0.2, 3],
      ['cr_passport', '旅券（パスポート）発給', P, [P, C], 0.28, 2],
      ['cr_resident_net', '県域住基ネット運用・本人確認支援', P, [M, P, C], 0.18, 2],
      ['cr_window', '住民票・戸籍届出窓口', C, [C, A], 0.4, 1],
      ['cr_mynumber', 'マイナンバーカード交付', C, [M, C, A], 0.3, 1],
      ['cr_seal_cert', '印鑑登録・埋火葬許可・住居表示', C, [C, A], 0.28, 1],
      ['cr_branch_desk', '出張所・サービスコーナー窓口運営', A, [C, A], 0.24, 1]
    ]],
    ['tax_rev', 0.35, [
      ['tx_national', '国税・地方交付税算定', M, [M, P], 0.42, 5],
      ['tx_local_tax_law', '地方税制企画・非課税特例審査', M, [M, P], 0.32, 4],
      ['tx_pref', '県税（自動車税・事業税）賦課徴収', P, [P, C], 0.4, 3],
      ['tx_pref_delinq', '広域滞納整理・県税犯則調査', P, [P, C], 0.3, 3],
      ['tx_muni', '市町村税（住民税）賦課・滞納整理', C, [P, C, A], 0.42, 3],
      ['tx_fixed_asset', '固定資産評価・土地家屋台帳管理', C, [P, C], 0.34, 3],
      ['tx_fee', '使用料・手数料の徴収代行', A, [C, A], 0.16, 1],
      ['tx_callcenter', '納税コールセンター・口座振替受付', A, [C, A], 0.12, 1]
    ]],
    ['budget_fin', 0.72, [
      ['bf_localfin', '地方財政計画・地方債許可', M, [M, P], 0.34, 5],
      ['bf_national_grant', '国庫補助・交付金配分査定', M, [M, P], 0.28, 5],
      ['bf_subsidy', '市町村財政支援・県補助金審査', P, [M, P], 0.18, 4],
      ['bf_pref_debt', '県債発行・公営企業財務指導', P, [M, P], 0.14, 3],
      ['bf_facility', '公共施設マネジメント・長寿命化', C, [P, C, A], 0.16, 2],
      ['bf_ppp', 'PPP/PFI・指定管理者制度運用', C, [P, C, A], 0.14, 2],
      ['bf_trust', '基金・公有資産運用受託', A, [P, C, A], 0.14, 1]
    ]],
    ['hr_labor', 0.82, [
      ['hr_standard', '公務員制度・定員給与基準', M, [M, P], 0.18, 4],
      ['hr_pension', '共済年金・国家公務員倫理制度', M, [M, P], 0.12, 3],
      ['hr_labor_office', '労働相談・職業訓練校運営', P, [M, P, C], 0.12, 2],
      ['hr_personnel_comm', '人事委員会・公平審査・給与勧告', P, [P, C], 0.1, 3],
      ['hr_employment', '地域就労支援・シルバー人材連携', C, [P, C, A], 0.1, 1],
      ['hr_health_safety', '職員安全衛生・メンタルケア推進', C, [P, C, A], 0.08, 1],
      ['hr_dispatch', '研修センター・職員派遣受託', A, [P, C, A], 0.1, 1]
    ]],
    ['legal_audit', 0.62, [
      ['la_legislation', '法律案立案・法令解釈通知', M, [M, P], 0.42, 5],
      ['la_eval', '行政評価・独立行政法人監督', M, [M, P], 0.32, 4],
      ['la_appeal', '行政不服審査・市町村指導監督', P, [M, P], 0.2, 4],
      ['la_election_comm', '選挙管理・政治資金収支監視', P, [M, P, C], 0.16, 3],
      ['la_bylaw', '例規整備・議会提出議案審査', C, [P, C], 0.14, 2],
      ['la_info_open', '情報公開・個人情報保護審査', C, [P, C, A], 0.14, 2],
      ['la_compliance', '受託事業の内部監査・コンプラ', A, [C, A], 0.14, 1]
    ]],
    ['disaster', 0.2, [
      ['ds_national', '国家防災計画・広域応援調整', M, [M, P], 0.56, 5],
      ['ds_civil_protect', '国民保護・緊急警報(Jアラート)運用', M, [M, P], 0.48, 5],
      ['ds_river', '河川砂防・広域災害対策本部', P, [M, P, C], 0.54, 4],
      ['ds_fire_coord', '広域消防応援・防災ヘリ運航', P, [M, P, C], 0.46, 4],
      ['ds_shelter', '避難所運営・常備消防・消防団', C, [P, C, A], 0.48, 2],
      ['ds_hazard_map', 'ハザードマップ・罹災証明発行', C, [P, C, A], 0.38, 2],
      ['ds_stockpile', '防災備蓄倉庫・物資拠点の運営', A, [P, C, A], 0.42, 1],
      ['ds_drill_center', '防災体験施設・地域訓練支援', A, [C, A], 0.28, 1]
    ]],
    ['infra_urban', 0.12, [
      ['iu_national_road', '直轄国道・一級河川整備', M, [M, P], 0.52, 5],
      ['iu_port_rail', '港湾・空港・幹線鉄道計画', M, [M, P], 0.44, 5],
      ['iu_city_plan', '県道・広域都市計画決定', P, [M, P, C], 0.58, 4],
      ['iu_land_permit', '開発許可・盛土規制・県営住宅', P, [M, P, C], 0.52, 4],
      ['iu_local_road', '市道・橋梁保全・建築確認', C, [P, C, A], 0.52, 3],
      ['iu_waterworks', '上下水道整備・給水管理', C, [P, C, A], 0.48, 3],
      ['iu_housing', '公営住宅・都市公園の管理運営', A, [P, C, A], 0.65, 1],
      ['iu_redevelop', '市街地再開発・区画整理事業受託', A, [P, C, A], 0.52, 2]
    ]],
    ['env_sanitation', 0.12, [
      ['es_standard', '環境基準・脱炭素ロードマップ', M, [M, P], 0.44, 4],
      ['es_nature_park', '国立公園・生物多様性保全', M, [M, P], 0.36, 4],
      ['es_industrial', '産業廃棄物許可・工場公害規制', P, [M, P, C], 0.52, 4],
      ['es_water_air', '大気水質常時監視・土壌汚染指導', P, [M, P, C], 0.44, 3],
      ['es_garbage', '家庭ごみ収集・一般廃棄物処理', C, [C, A], 0.6, 2],
      ['es_recycle', '資源回収・フードロス・ゼロカーボン', C, [P, C, A], 0.48, 2],
      ['es_plant', '清掃工場・最終処分場の運営', A, [C, A], 0.48, 1],
      ['es_crematorium', '斎場・公営霊園の管理運営', A, [C, A], 0.36, 1]
    ]],
    ['health_infect', 0.12, [
      ['hi_crisis', '感染症危機管理・水際検疫', M, [M, P], 0.58, 5],
      ['hi_pharma', 'ワクチン承認・医薬品供給確保', M, [M, P], 0.52, 5],
      ['hi_hc_center', '保健所・感染症疫学調査', P, [M, P, C], 0.6, 4],
      ['hi_food_hygiene', '食品衛生営業許可・生活衛生監視', P, [M, P, C], 0.5, 3],
      ['hi_vaccine', '定期予防接種・集団接種会場運営', C, [P, C, A], 0.54, 2],
      ['hi_maternal', '母子保健・特定健診・がん検診', C, [P, C, A], 0.46, 2],
      ['hi_checkup', '総合検診センター・衛生検査所運営', A, [C, A], 0.68, 1],
      ['hi_health_promo', '健康づくり施設・栄養相談受託', A, [C, A], 0.5, 1]
    ]],
    ['medical_hosp', 0.1, [
      ['mh_insurance', '診療報酬改定・医療保険制度', M, [M, P], 0.58, 5],
      ['mh_doctor_policy', '医師偏在対策・高度医療拠点指定', M, [M, P], 0.52, 5],
      ['mh_plan', '地域医療構想・病床規制', P, [M, P], 0.65, 5],
      ['mh_ems_net', '三次救急・周産期医療ネットワーク', P, [M, P, C], 0.55, 4],
      ['mh_emergency', '夜間休日診療所・初期救急体制', C, [P, C, A], 0.48, 2],
      ['mh_home_med', '在宅医療連携・かかりつけ医支援', C, [P, C, A], 0.42, 2],
      ['mh_hospital', '公立総合病院の経営・診療運営', A, [P, C, A], 0.85, 2],
      ['mh_clinic_net', 'へき地診療所・訪問看護拠点運営', A, [P, C, A], 0.58, 1]
    ]],
    ['elder_welfare', 0.1, [
      ['ew_system', '介護保険・障害者総合支援制度', M, [M, P], 0.5, 4],
      ['ew_livelihood_std', '生活保護基準・社会福祉法人制度', M, [M, P], 0.45, 4],
      ['ew_guidance', '介護施設指定・指導監査', P, [M, P, C], 0.52, 4],
      ['ew_care_worker', '介護人材確保・広域福祉計画', P, [M, P, C], 0.43, 3],
      ['ew_care_cert', '要介護認定・地域包括支援センター', C, [P, C, A], 0.65, 2],
      ['ew_livelihood', '生活保護ケースワーク・障害者給付', C, [P, C], 0.55, 2],
      ['ew_facility', '特養・デイサービス施設の運営', A, [C, A], 0.62, 1],
      ['ew_dementia_care', '認知症カフェ・配食見守り受託', A, [C, A], 0.48, 1]
    ]],
    ['child_edu', 0.1, [
      ['ce_policy', 'こども政策・学習指導要領', M, [M, P], 0.48, 4],
      ['ce_univ_aid', '高等教育無償化・児童手当制度', M, [M, P], 0.42, 4],
      ['ce_consult', '児童相談所・虐待一時保護', P, [M, P, C], 0.48, 4],
      ['ce_teacher_hr', '県立高校・公立教員人事配置', P, [M, P, C], 0.44, 4],
      ['ce_school', '公立小中学校・給食・就学援助', C, [P, C, A], 0.62, 2],
      ['ce_nursery', '保育所入所調整・認定こども園支援', C, [P, C, A], 0.58, 2],
      ['ce_support', '児童館・子育て支援拠点の運営', A, [C, A], 0.36, 1],
      ['ce_afterschool', '放課後児童クラブ・図書館運営受託', A, [C, A], 0.3, 1]
    ]],
    ['industry_tour', 0.1, [
      ['it_policy', '産業競争力・通商・エネルギー政策', M, [M, P], 0.5, 5],
      ['it_startup', 'スタートアップ・先端技術補助金', M, [M, P], 0.45, 4],
      ['it_invest', '企業誘致・工業団地・中小企業融資', P, [M, P, C], 0.62, 4],
      ['it_inbound', '広域DMO・インバウンド観光戦略', P, [M, P, C], 0.53, 3],
      ['it_local', '商店街振興・創業相談・地域商品券', C, [P, C, A], 0.46, 2],
      ['it_event_tour', '祭り・観光案内・フィルムコミッション', C, [P, C, A], 0.4, 2],
      ['it_facility', 'コンベンション・展示場運営', A, [P, C, A], 0.65, 1],
      ['it_incubator', '創業インキュベーション・物産館運営', A, [C, A], 0.52, 1]
    ]],
    ['agri_region', 0.1, [
      ['ag_policy', '食料安全保障・農政基本計画', M, [M, P], 0.46, 5],
      ['ag_forestry_nat', '国有林野・水産資源管理枠', M, [M, P], 0.4, 4],
      ['ag_permit', '農地転用許可・農業改良普及', P, [M, P, C], 0.62, 4],
      ['ag_land_improve', '土地改良事業・漁港林道整備', P, [M, P, C], 0.52, 3],
      ['ag_revital', '移住定住・地域おこし協力隊', C, [P, C, A], 0.44, 2],
      ['ag_wildlife', '有害鳥獣対策・耕作放棄地再生', C, [P, C, A], 0.36, 2],
      ['ag_market', '道の駅・農産物直売所の運営', A, [C, A], 0.4, 1],
      ['ag_brand', '地場産品ブランド化・交流施設運営', A, [C, A], 0.32, 1]
    ]],
    ['pr_citizen', 0.5, [
      ['pr_national', '政府広報・世論調査・白書編纂', M, [M, P], 0.2, 2],
      ['pr_petition', '国会請願・パブリックコメント統括', M, [M, P], 0.16, 2],
      ['pr_pref', '県政広報・記者クラブ・広域PR', P, [P, C], 0.22, 2],
      ['pr_consumer', '消費生活センター・県民相談窓口', P, [P, C, A], 0.2, 2],
      ['pr_community', '市民協働・町内会自治会支援', C, [P, C, A], 0.32, 2],
      ['pr_paper_sns', '市報発行・公式SNS・市長への手紙', C, [P, C, A], 0.28, 1],
      ['pr_service', '文化ホール・市民会館の利用者対応', A, [C, A], 0.2, 1],
      ['pr_volunteer', '市民活動センター・ボランティア仲介', A, [C, A], 0.14, 1]
    ]],
    ['digital_dx', 0.48, [
      ['dx_standard', '自治体システム標準化・ガバクラ基盤', M, [M, P], 0.42, 5],
      ['dx_cyber', '政府CSIRT・重要インフラ防衛基準', M, [M, P], 0.34, 5],
      ['dx_pref_net', '県域LGWAN・市町村共同調達支援', P, [M, P, C], 0.28, 3],
      ['dx_opendata', '広域オープンデータ・GIS整備', P, [M, P, C], 0.24, 3],
      ['dx_online', '行政手続オンライン化・書かない窓口', C, [P, C, A], 0.28, 2],
      ['dx_ai_rpa', '庁内RPA・生成AI導入・BPR推進', C, [P, C, A], 0.24, 2],
      ['dx_facility', '施設予約システム・キャッシュレス運用', A, [C, A], 0.38, 1],
      ['dx_helpdesk', '庁内ヘルプデスク・デジタル相談員', A, [C, A], 0.32, 1]
    ]],
    ['general_affairs', 0.55, [
      ['ga_gov_procure', '政府調達・官庁営繕基準', M, [M, P], 0.26, 3],
      ['ga_archive_nat', '国立公文書館・庁舎管理基準', M, [M, P], 0.2, 3],
      ['ga_pref_bid', '県有工事入札・業者格付監視', P, [M, P, C], 0.24, 2],
      ['ga_pref_acct', '県出納審査・公有財産台帳管理', P, [M, P, C], 0.2, 2],
      ['ga_muni_shared', '庶務集中管理・旅費給与出納', C, [P, C, A], 0.24, 2],
      ['ga_muni_contract', '市発注契約検査・庁舎車両管理', C, [P, C, A], 0.2, 2],
      ['ga_agency_procure', '施設備品一括調達・出納受託', A, [C, A], 0.18, 1],
      ['ga_mail_supply', '文書収受・印刷消耗品管理受託', A, [C, A], 0.14, 1]
    ]]
  ];

  // 一般会計から地方公営企業（特別会計）へ法適用・移管可能な事業細目マップ（v2.0 Phase 3）
  const ENTERPRISE_ELIGIBLE_SUB_KINDS = {
    iu_waterworks: 'water',
    es_plant: 'sewerage',
    es_crematorium: 'general',
    iu_housing: 'general',
    iu_port_rail: 'transit',
    iu_redevelop: 'general',
    mh_hospital: 'hospital',
    mh_emergency: 'hospital',
    mh_clinic_net: 'hospital',
    ew_facility: 'general',
    it_facility: 'general',
    it_event_tour: 'general',
    ag_market: 'general',
    pr_service: 'general'
  };

  const SUB_ITEMS = [];
  const SUB_MAP = {};
  const SUBS_BY_DOMAIN = {};
  const INTERNAL_WEIGHT = {};
  RAW_SUBS.forEach(([domainId, internalW, list]) => {
    INTERNAL_WEIGHT[domainId] = internalW;
    SUBS_BY_DOMAIN[domainId] = [];
    list.forEach(([id, name, owner, allowed, w, power]) => {
      const enterpriseKind = ENTERPRISE_ELIGIBLE_SUB_KINDS[id] || null;
      const sub = { id, domainId, name, owner, allowed, w, power, enterpriseEligible: Boolean(enterpriseKind), enterpriseKind };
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

  // 時代考証：近代・現代に創設された制度細目の解禁年（2025年開始時は全130細目が有効）
  const SUB_MIN_YEARS = {
    cr_resident_net: 2002,
    cr_mynumber: 2016,
    bf_ppp: 1999,
    la_info_open: 1999,
    ds_civil_protect: 2004,
    es_recycle: 1995,
    ew_system: 2000,
    ew_care_cert: 2000,
    ew_dementia_care: 2012,
    ce_policy: 2015,
    it_startup: 2005,
    it_inbound: 2008,
    dx_standard: 2020,
    dx_cyber: 2010,
    dx_pref_net: 2001,
    dx_opendata: 2012,
    dx_online: 2005,
    dx_ai_rpa: 2022,
    dx_facility: 2008,
    ga_muni_shared: 1995
  };

  function isSubActiveForYear(sub, year) {
    if (!sub) return false;
    const minY = SUB_MIN_YEARS[sub.id];
    if (!minY) return true;
    return (year || 2025) >= minY;
  }

  function getSubMinYear(subId) {
    return SUB_MIN_YEARS[subId] || 1965;
  }

  function getNewlyUnlockedSubsForYear(year) {
    return SUB_ITEMS.filter((s) => SUB_MIN_YEARS[s.id] === year);
  }

  function getOwnedSubs(state, org, domainId) {
    const list = domainId ? SUBS_BY_DOMAIN[domainId] || [] : SUB_ITEMS;
    const yr = (state && state.date && state.date.year) || 2025;
    return list.filter((s) => isSubActiveForYear(s, yr) && getOwnerTier(state, s.id) === org.tier);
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
    // 広域企業団（共同運営）へ参加中の公営企業は単独権限がやや低下するトレードオフ
    (org && org.units ? org.units : []).forEach((u) => {
      if (u.isEnterprise && u.enterpriseConfig && u.enterpriseConfig.managementMode === 'consortium') {
        const kd = Data.ENTERPRISE_KINDS && Data.ENTERPRISE_KINDS[u.enterpriseConfig.kind];
        p += kd && typeof kd.consortiumPowerDelta === 'number' ? kd.consortiumPowerDelta : -5;
      }
    });
    return Math.max(0, p);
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
    const powerMult = clamp(1 + (power - basePower) * 0.0022, 0.92, 1.1);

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
    const cost = 4 + sub.power;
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
      forceCost: cost + 6,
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
    SUB_MIN_YEARS,
    INTERNAL_WEIGHT,
    DIFFICULTIES,
    DIFFICULTY_MAP,
    ensureJurisdictionState,
    getOrgByTier,
    getOwnerTier,
    isSubActiveForYear,
    getSubMinYear,
    getNewlyUnlockedSubsForYear,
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
