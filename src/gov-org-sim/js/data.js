(function () {
  'use strict';

  const GovSim = (window.GovSim = window.GovSim || {});

  function toWareki(year) {
    if (year < 1989) {
      const y = year - 1925;
      return `昭和${y === 1 ? '元' : y}年`;
    }
    if (year < 2019) {
      const y = year - 1988;
      return `平成${y === 1 ? '元' : y}年`;
    }
    const y = year - 2018;
    return `令和${y === 1 ? '元' : y}年`;
  }

  // 金額（万円単位）を「〇億〇,〇〇〇万円」表記に整形
  function formatMoney(manYen) {
    const rounded = Math.round(manYen || 0);
    const sign = rounded < 0 ? '-' : '';
    const abs = Math.abs(rounded);
    if (abs >= 10000) {
      const oku = Math.floor(abs / 10000);
      const man = abs % 10000;
      if (man === 0) return `${sign}${oku.toLocaleString()}億円`;
      return `${sign}${oku.toLocaleString()}億${man.toLocaleString()}万円`;
    }
    return `${sign}${abs.toLocaleString()}万円`;
  }

  // 自由階層用の部署種別プリセット（親子関係に制限なし！部の下に局なども自由自在）
  const UNIT_TYPES = [
    { id: 'root', label: '本省・本庁', overheadTier: 'root', color: '#0f172a' },
    { id: 'agency_ext', label: '外局・庁', overheadTier: 'large', color: '#7c2d12' },
    { id: 'commission', label: '委員会・事務局', overheadTier: 'large', color: '#581c87' },
    { id: 'hq', label: '本部・公室', overheadTier: 'large', color: '#991b1b' },
    { id: 'secretariat', label: '官房', overheadTier: 'large', color: '#1e3a8a' },
    { id: 'bureau', label: '局', overheadTier: 'large', color: '#1d4ed8' },
    { id: 'department', label: '部', overheadTier: 'large', color: '#0369a1' },
    { id: 'center', label: 'センター・部門', overheadTier: 'medium', color: '#0e7490' },
    { id: 'division', label: '課', overheadTier: 'medium', color: '#0f766e' },
    { id: 'office', label: '室', overheadTier: 'medium', color: '#047857' },
    { id: 'branch', label: '所・支所・事務所', overheadTier: 'medium', color: '#4d7c0f' },
    { id: 'section', label: '係', overheadTier: 'small', color: '#334155' },
    { id: 'team', label: '班・チーム', overheadTier: 'small', color: '#475569' },
    { id: 'charge', label: '担当・特命', overheadTier: 'small', color: '#6d28d9' }
  ];

  const UNIT_TYPE_MAP = {};
  UNIT_TYPES.forEach((ut) => {
    UNIT_TYPE_MAP[ut.label] = ut;
    UNIT_TYPE_MAP[ut.id] = ut;
  });

  function getUnitTypeMeta(typeLabel) {
    if (UNIT_TYPE_MAP[typeLabel]) return UNIT_TYPE_MAP[typeLabel];
    return { id: 'custom', label: typeLabel || '部署', overheadTier: 'medium', color: '#4338ca' };
  }

  // 職責ロール区分
  const POSITION_ROLE_TYPES = [
    {
      id: 'line_manager',
      name: 'ライン管理・監督職',
      desc: '部下を束ねる統括ポスト。所属部署の統率効率を高め、管理職不在ペナルティを解消する。'
    },
    {
      id: 'specialist',
      name: '専門・スタッフ職',
      desc: '特定領域の高度専門ポスト（参事官・主幹・専門官・主査等）。個人の専門・企画出力が+14%向上する。'
    },
    {
      id: 'general',
      name: '一般実務職',
      desc: '現場実務を支える標準ポスト（主任・主事・技師・事務官等）。実務出力が安定する。'
    }
  ];

  // 組織種別ごとの細分化デフォルト職制（1級〜10級、プレイヤーが後から自由に改称・追加創設可能）
  const DEFAULT_POSITIONS_BY_TIER = {
    ministry: [
      { id: 'pos_m10a', name: '事務次官', grade: 10, roleType: 'line_manager', salaryMult: 2.25, isCustom: false },
      { id: 'pos_m10b', name: '官房長・局長', grade: 10, roleType: 'line_manager', salaryMult: 2.02, isCustom: false },
      { id: 'pos_m9a', name: '総括審議官・部長', grade: 9, roleType: 'line_manager', salaryMult: 1.80, isCustom: false },
      { id: 'pos_m8a', name: '課長', grade: 8, roleType: 'line_manager', salaryMult: 1.58, isCustom: false },
      { id: 'pos_m8b', name: '参事官', grade: 8, roleType: 'specialist', salaryMult: 1.55, isCustom: false },
      { id: 'pos_m7a', name: '室長', grade: 7, roleType: 'line_manager', salaryMult: 1.40, isCustom: false },
      { id: 'pos_m7b', name: '企画官・調査官', grade: 7, roleType: 'specialist', salaryMult: 1.38, isCustom: false },
      { id: 'pos_m6a', name: '課長補佐', grade: 6, roleType: 'line_manager', salaryMult: 1.24, isCustom: false },
      { id: 'pos_m5a', name: '専門官・主査', grade: 5, roleType: 'specialist', salaryMult: 1.14, isCustom: false },
      { id: 'pos_m4a', name: '係長', grade: 4, roleType: 'line_manager', salaryMult: 1.06, isCustom: false },
      { id: 'pos_m3a', name: '主任', grade: 3, roleType: 'general', salaryMult: 0.96, isCustom: false },
      { id: 'pos_m2a', name: '主事・技官', grade: 2, roleType: 'general', salaryMult: 0.86, isCustom: false },
      { id: 'pos_m1a', name: '事務官補・技官補', grade: 1, roleType: 'general', salaryMult: 0.76, isCustom: false }
    ],
    local: [
      { id: 'pos_l10a', name: '副首長級・技監', grade: 10, roleType: 'line_manager', salaryMult: 2.12, isCustom: false },
      { id: 'pos_l9a', name: '部長・局長', grade: 9, roleType: 'line_manager', salaryMult: 1.80, isCustom: false },
      { id: 'pos_l8a', name: '部次長', grade: 8, roleType: 'line_manager', salaryMult: 1.60, isCustom: false },
      { id: 'pos_l8b', name: '参事・理事', grade: 8, roleType: 'specialist', salaryMult: 1.58, isCustom: false },
      { id: 'pos_l7a', name: '課長', grade: 7, roleType: 'line_manager', salaryMult: 1.45, isCustom: false },
      { id: 'pos_l6a', name: '室長・所長', grade: 6, roleType: 'line_manager', salaryMult: 1.33, isCustom: false },
      { id: 'pos_l6b', name: '主幹・担当課長', grade: 6, roleType: 'specialist', salaryMult: 1.31, isCustom: false },
      { id: 'pos_l5a', name: '課長補佐', grade: 5, roleType: 'line_manager', salaryMult: 1.20, isCustom: false },
      { id: 'pos_l5b', name: '副主幹・専門員', grade: 5, roleType: 'specialist', salaryMult: 1.17, isCustom: false },
      { id: 'pos_l4a', name: '係長', grade: 4, roleType: 'line_manager', salaryMult: 1.08, isCustom: false },
      { id: 'pos_l4b', name: '主査', grade: 4, roleType: 'specialist', salaryMult: 1.05, isCustom: false },
      { id: 'pos_l3a', name: '主任・副主査', grade: 3, roleType: 'general', salaryMult: 0.96, isCustom: false },
      { id: 'pos_l2a', name: '主事・技師', grade: 2, roleType: 'general', salaryMult: 0.86, isCustom: false },
      { id: 'pos_l1a', name: '主事補・技師補', grade: 1, roleType: 'general', salaryMult: 0.76, isCustom: false }
    ],
    agency: [
      { id: 'pos_a10a', name: '理事長・専務理事', grade: 10, roleType: 'line_manager', salaryMult: 2.05, isCustom: false },
      { id: 'pos_a9a', name: '事業局長・病院長', grade: 9, roleType: 'line_manager', salaryMult: 1.82, isCustom: false },
      { id: 'pos_a8a', name: '部長・副院長', grade: 8, roleType: 'line_manager', salaryMult: 1.62, isCustom: false },
      { id: 'pos_a7a', name: '課長・医長', grade: 7, roleType: 'line_manager', salaryMult: 1.45, isCustom: false },
      { id: 'pos_a6a', name: 'センター長・室長', grade: 6, roleType: 'line_manager', salaryMult: 1.33, isCustom: false },
      { id: 'pos_a6b', name: '上席専門役・主幹', grade: 6, roleType: 'specialist', salaryMult: 1.30, isCustom: false },
      { id: 'pos_a5a', name: '課長代理', grade: 5, roleType: 'line_manager', salaryMult: 1.18, isCustom: false },
      { id: 'pos_a4a', name: '係長・主任技師', grade: 4, roleType: 'line_manager', salaryMult: 1.07, isCustom: false },
      { id: 'pos_a4b', name: '主査', grade: 4, roleType: 'specialist', salaryMult: 1.04, isCustom: false },
      { id: 'pos_a3a', name: '主任', grade: 3, roleType: 'general', salaryMult: 0.95, isCustom: false },
      { id: 'pos_a2a', name: '主事・技師', grade: 2, roleType: 'general', salaryMult: 0.86, isCustom: false },
      { id: 'pos_a1a', name: '主事補・研究員補', grade: 1, roleType: 'general', salaryMult: 0.76, isCustom: false }
    ]
  };

  // 16の行政需要分野
  const DOMAINS = [
    {
      id: 'civil_reg',
      name: '戸籍・窓口サービス',
      shortName: '戸籍窓口',
      category: '市民・福祉',
      color: '#3b82f6',
      baseDemand: 48,
      jobTypes: ['admin'],
      quals: ['gyosei', 'boki'],
      desc: '戸籍・住民票・印鑑証明や窓口案内。不足すると住民の不満が直ちに高まる。'
    },
    {
      id: 'tax_rev',
      name: '税務・歳入徴収',
      shortName: '税務歳入',
      category: '総務・財政',
      color: '#eab308',
      baseDemand: 45,
      jobTypes: ['finance', 'admin'],
      quals: ['boki', 'zeirishi_sub'],
      desc: '課税・収納・滞納整理・税制運営。充足率が高いほど自主財源（歳入）が増加する。'
    },
    {
      id: 'budget_fin',
      name: '予算・行財政管理',
      shortName: '予算行革',
      category: '総務・財政',
      color: '#f59e0b',
      baseDemand: 42,
      jobTypes: ['finance', 'admin'],
      quals: ['boki', 'zeirishi_sub'],
      desc: '予算査定・決算・行革・交付金調整。充足すると組織維持管理費のロスを抑制する。'
    },
    {
      id: 'hr_labor',
      name: '人事・組織労務',
      shortName: '人事労務',
      category: '総務・財政',
      color: '#8b5cf6',
      baseDemand: 38,
      jobTypes: ['admin', 'finance'],
      quals: ['eisei', 'sharoushi'],
      desc: '任用・給与・研修・健康労務管理。充足すると職員の疲労回復と採用力が向上する。'
    },
    {
      id: 'legal_audit',
      name: '法務・文書・監査',
      shortName: '法務監査',
      category: '総務・財政',
      color: '#6366f1',
      baseDemand: 35,
      jobTypes: ['finance', 'admin'],
      quals: ['gyosei', 'houmu'],
      desc: '法令・条例審査、公文書管理、情報公開、内部監査。コンプライアンスを支える。'
    },
    {
      id: 'disaster',
      name: '防災・危機管理',
      shortName: '防災危機',
      category: '都市・防災',
      color: '#ef4444',
      baseDemand: 38,
      jobTypes: ['civil', 'admin'],
      quals: ['bousai', 'gijutsushi'],
      desc: '防災計画・避難運営・水防・国民保護。大規模災害発生時に需要が急膨張する。'
    },
    {
      id: 'infra_urban',
      name: '都市基盤・土木建築',
      shortName: '都市土木',
      category: '都市・防災',
      color: '#f97316',
      baseDemand: 52,
      jobTypes: ['civil'],
      quals: ['kenchiku', 'gijutsushi', 'doboku'],
      desc: '道路・河川・上下水道・建築住宅・都市計画。インフラ整備期や老朽更新期に重要。'
    },
    {
      id: 'env_sanitation',
      name: '環境・公害・衛生',
      shortName: '環境衛生',
      category: '都市・防災',
      color: '#10b981',
      baseDemand: 40,
      jobTypes: ['civil', 'medical'],
      quals: ['kogai', 'eisei'],
      desc: '廃棄物清掃・水質大気規制・公害対策・脱炭素推進。公害や猛暑衛生悪化時に急増。'
    },
    {
      id: 'health_infect',
      name: '保健・感染症対策',
      shortName: '保健感染',
      category: '保健・医療',
      color: '#14b8a6',
      baseDemand: 40,
      jobTypes: ['medical', 'welfare'],
      quals: ['hokenshi', 'ishi', 'kango'],
      desc: '防疫・疫学調査・予防接種・保健所業務。感染症パンデミック時の最前線となる。'
    },
    {
      id: 'medical_hosp',
      name: '地域医療・病院政策',
      shortName: '地域医療',
      category: '保健・医療',
      color: '#06b6d4',
      baseDemand: 42,
      jobTypes: ['medical', 'admin'],
      quals: ['ishi', 'hokenshi', 'kango'],
      desc: '救急医療圏・公立病院・国保医療助成。高齢化や感染症流行と連動して増大する。'
    },
    {
      id: 'elder_welfare',
      name: '高齢者・障害福祉',
      shortName: '高齢福祉',
      category: '市民・福祉',
      color: '#ec4899',
      baseDemand: 45,
      jobTypes: ['welfare', 'medical'],
      quals: ['shakai_fukushi', 'care_mgr'],
      desc: '介護保険・障害者支援・生活保護・地域包括ケア。時代とともに構造的に増大する。'
    },
    {
      id: 'child_edu',
      name: '子育て・教育支援',
      shortName: '子育教育',
      category: '市民・福祉',
      color: '#f43f5e',
      baseDemand: 44,
      jobTypes: ['welfare', 'admin'],
      quals: ['hoiku', 'shakai_fukushi'],
      desc: '保育所・児童家庭支援・学校教育環境。人口急増期や待機児童問題で需要が高まる。'
    },
    {
      id: 'industry_tour',
      name: '産業・商工・観光',
      shortName: '商工観光',
      category: '産業・未来',
      color: '#0ea5e9',
      baseDemand: 38,
      jobTypes: ['admin', 'finance'],
      quals: ['chusho', 'boki'],
      desc: '中小企業支援・企業誘致・観光振興。充足すると地域の将来税収基盤が成長する。'
    },
    {
      id: 'agri_region',
      name: '農林水産・地域振興',
      shortName: '農林地域',
      category: '産業・未来',
      color: '#84cc16',
      baseDemand: 34,
      jobTypes: ['civil', 'admin'],
      quals: ['doboku', 'bousai'],
      desc: '農地林業水産振興・過疎対策・地域コミュニティ支援。地方圏の維持に不可欠。'
    },
    {
      id: 'pr_citizen',
      name: '広報・広聴・市民協働',
      shortName: '広報広聴',
      category: '市民・福祉',
      color: '#a855f7',
      baseDemand: 30,
      jobTypes: ['admin', 'it'],
      quals: ['gyosei', 'it_pass'],
      desc: '報道広報・広聴苦情対応・市民協働。充足率が高いと世間の不満蓄積を緩和する。'
    },
    {
      id: 'digital_dx',
      name: '情報システム・DX',
      shortName: '情報DX',
      category: '産業・未来',
      color: '#2563eb',
      baseDemand: 32,
      jobTypes: ['it'],
      quals: ['ap_info', 'it_pass'],
      desc: '基幹系システム・オンライン行政・DX・情報保全。充足すると全庁の事務効率が上昇。'
    }
  ];

  const DOMAIN_MAP = {};
  DOMAINS.forEach((d) => {
    DOMAIN_MAP[d.id] = d;
  });

  // 時代定義
  const ERAS = [
    {
      id: 'showa_growth',
      startYear: 1960,
      endYear: 1979,
      name: '高度経済成長・インフラ整備期',
      summary: '人口急増と都市化が進み、道路・上下水道・窓口戸籍・公害対策の需要が急拡大する時代。',
      recruitmentEase: 1.15,
      multipliers: {
        civil_reg: 1.25, infra_urban: 1.45, env_sanitation: 1.20, child_edu: 1.25,
        elder_welfare: 0.65, digital_dx: 0.45, health_infect: 0.90, industry_tour: 1.15, agri_region: 1.20
      }
    },
    {
      id: 'showa_bubble',
      startYear: 1980,
      endYear: 1994,
      name: '安定成長・行革・都市開発期',
      summary: '大規模開発や商工振興が活発化する一方、行政改革（定員抑制）の要請が強まり電算化が始まる時代。',
      recruitmentEase: 1.0,
      multipliers: {
        civil_reg: 1.10, budget_fin: 1.20, infra_urban: 1.30, industry_tour: 1.30,
        env_sanitation: 1.10, elder_welfare: 0.85, digital_dx: 0.75
      }
    },
    {
      id: 'heisei_reform',
      startYear: 1995,
      endYear: 2009,
      name: '地方分権・情報公開・介護創設期',
      summary: '地方分権と情報公開が進み、介護保険などの高齢者福祉・防災危機管理・庁内IT化の重要性が急上昇する時代。',
      recruitmentEase: 1.05,
      multipliers: {
        legal_audit: 1.20, disaster: 1.25, elder_welfare: 1.25, medical_hosp: 1.15,
        digital_dx: 1.10, pr_citizen: 1.15, infra_urban: 1.0
      }
    },
    {
      id: 'heisei_late',
      startYear: 2010,
      endYear: 2023,
      name: '少子高齢化・激甚災害・感染症対応期',
      summary: '高齢化による医療福祉需要の増大、待機児童対策、頻発する自然災害や感染症危機への機動的な改編が問われる時代。',
      recruitmentEase: 0.92,
      multipliers: {
        elder_welfare: 1.45, medical_hosp: 1.35, health_infect: 1.30, child_edu: 1.25,
        disaster: 1.35, budget_fin: 1.20, digital_dx: 1.30, civil_reg: 0.95
      }
    },
    {
      id: 'reiwa_dx',
      startYear: 2024,
      endYear: 2039,
      name: '令和DX・複合危機・人材争奪期',
      summary: '生産年齢人口の減少で採用難が進む中、基幹システム標準化・DX、感染症・防災、インフラ老朽化対策の両立が求められる現代。',
      recruitmentEase: 0.84,
      multipliers: {
        digital_dx: 1.65, elder_welfare: 1.50, medical_hosp: 1.38, health_infect: 1.25,
        disaster: 1.38, infra_urban: 1.25, hr_labor: 1.22, civil_reg: 0.90
      }
    },
    {
      id: 'near_future',
      startYear: 2040,
      endYear: 2100,
      name: '超高齢ピーク・スマート自律行政期',
      summary: 'AI・オンライン行政の普及で定型窓口が減る一方、超高齢医療福祉、インフラ集約再編、高度な危機管理に組織の真価が試される近未来。',
      recruitmentEase: 0.76,
      multipliers: {
        digital_dx: 1.90, elder_welfare: 1.72, medical_hosp: 1.55, disaster: 1.48,
        infra_urban: 1.35, legal_audit: 1.30, civil_reg: 0.72
      }
    }
  ];

  function getEraForYear(year) {
    for (let i = 0; i < ERAS.length; i++) {
      if (year >= ERAS[i].startYear && year <= ERAS[i].endYear) return ERAS[i];
    }
    return ERAS[ERAS.length - 1];
  }

  const START_SCENARIOS = [
    {
      year: 2025,
      title: '2025年（令和7年）現代・複合危機スタート',
      badge: 'おすすめ・現代日本風',
      desc: '現代の大規模庁舎から開始。自治体DX、感染症や異常気象、少子高齢化、人材確保難などの課題に挑みます。'
    },
    {
      year: 1995,
      title: '1995年（平成7年）変革・分権期スタート',
      badge: '中長期・平成〜令和',
      desc: '介護制度創設、防災体制強化、OA・IT化、平成の大合併・行革から令和DXまで30年以上の変遷を体験します。'
    },
    {
      year: 1965,
      title: '1965年（昭和40年）高度成長〜通史スタート',
      badge: '大河モード・昭和〜令和',
      desc: '人口急増と建設ラッシュの昭和から開始。公害部局の創設、バブル、行革、高齢化まで半世紀超の組織史を築きます。'
    }
  ];

  const JOB_TYPES = [
    { id: 'admin', name: '一般行政職', short: '行政', color: '#3b82f6' },
    { id: 'finance', name: '財務・法務職', short: '財務法務', color: '#eab308' },
    { id: 'civil', name: '土木・建築技師', short: '技術土木', color: '#f97316' },
    { id: 'medical', name: '保健・医療職', short: '保健医療', color: '#14b8a6' },
    { id: 'welfare', name: '福祉・心理職', short: '社会福祉', color: '#ec4899' },
    { id: 'it', name: '情報・デジタル職', short: '情報DX', color: '#6366f1' }
  ];

  const JOB_TYPE_MAP = {};
  JOB_TYPES.forEach((j) => {
    JOB_TYPE_MAP[j.id] = j;
  });

  const QUALIFICATIONS = [
    { id: 'gyosei', name: '行政書士', jobTypes: ['admin', 'finance'] },
    { id: 'boki', name: '日商簿記1級', jobTypes: ['finance', 'admin'] },
    { id: 'zeirishi_sub', name: '税法科目合格', jobTypes: ['finance'] },
    { id: 'sharoushi', name: '社会保険労務士', jobTypes: ['admin', 'finance'] },
    { id: 'eisei', name: '第一種衛生管理者', jobTypes: ['admin', 'medical'] },
    { id: 'houmu', name: '法務検定1級・法科修了', jobTypes: ['finance', 'admin'] },
    { id: 'bousai', name: '防災士・危機管理士', jobTypes: ['civil', 'admin'] },
    { id: 'gijutsushi', name: '技術士（建設部門）', jobTypes: ['civil'] },
    { id: 'kenchiku', name: '一級建築士', jobTypes: ['civil'] },
    { id: 'doboku', name: '1級土木施工管理技士', jobTypes: ['civil'] },
    { id: 'kogai', name: '公害防止管理者', jobTypes: ['civil', 'medical'] },
    { id: 'ishi', name: '医師（公衆衛生）', jobTypes: ['medical'] },
    { id: 'hokenshi', name: '保健師免許', jobTypes: ['medical', 'welfare'] },
    { id: 'kango', name: '看護師免許', jobTypes: ['medical'] },
    { id: 'shakai_fukushi', name: '社会福祉士', jobTypes: ['welfare'] },
    { id: 'care_mgr', name: '介護支援専門員', jobTypes: ['welfare', 'medical'] },
    { id: 'hoiku', name: '保育士資格', jobTypes: ['welfare'] },
    { id: 'chusho', name: '中小企業診断士', jobTypes: ['admin', 'finance'] },
    { id: 'ap_info', name: '応用情報技術者', jobTypes: ['it'] },
    { id: 'it_pass', name: '情報処理安全確保支援士', jobTypes: ['it', 'admin'] }
  ];

  const QUAL_MAP = {};
  QUALIFICATIONS.forEach((q) => {
    QUAL_MAP[q.id] = q;
  });

  const SCHOOLS = {
    admin: [
      '国立東都大学 法学部卒', '国立青葉大学 経済学部卒', '公立ひばり市立大学 地域政策学部卒',
      '私立早稲田館大学 政治経済学部卒', '私立明央大学 法学部卒', '私立慶應院大学 総合政策学部卒',
      '国立霞ヶ関大学大学院 公共政策修了', '県立第一高等学校 普通科卒'
    ],
    finance: [
      '国立東都大学 経済学部卒', '国立一ツ橋商科大学 商学部卒', '私立明央大学 商学部会計学科卒',
      '公立ひばり市立大学 経済学部卒', '国立青葉大学 法学部卒', '県立商業高等学校 会計科卒'
    ],
    civil: [
      '国立東都工業大学 工学部土木工学科卒', '国立青葉大学 工学部建築学科卒', '私立芝浦理工科大学 都市環境学部卒',
      '国立筑波科学大学大学院 環境工学修了', '県立工業高等学校 土木科卒', '国立高専 建設システム工学科卒'
    ],
    medical: [
      '国立東都医科大学 医学部公衆衛生学卒', '県立保健医療大学 看護保健学部卒', '国立青葉大学 医学部保健学科卒',
      '市立看護専門学校 看護学科卒', '私立聖路加保健大学 看護学部卒'
    ],
    welfare: [
      '日本社会事業福祉大学 社会福祉学部卒', '県立保健福祉大学 人間福祉学部卒', '私立東洋文化大学 福祉社会学科卒',
      '公立ひばり短期大学 保育科卒', '私立白梅学園大学 子ども教育学部卒'
    ],
    it: [
      '国立電気通信科学大学 情報理工学域卒', '私立芝浦理工科大学 情報工学部卒', '国立筑波科学大学 情報学群卒',
      '私立未来情報大学 データサイエンス学部卒', '中央情報処理専門学校 システム科卒'
    ]
  };

  const SURNAMES = [
    '佐藤', '鈴木', '高橋', '田中', '伊藤', '渡辺', '山本', '中村', '小林', '加藤',
    '吉田', '山田', '佐々木', '山口', '松本', '井上', '木村', '林', '斎藤', '清水',
    '山崎', '森', '池田', '橋本', '阿部', '石川', '山下', '中島', '石井', '小川',
    '前田', '岡田', '長谷川', '藤田', '後藤', '近藤', '村上', '遠藤', '青木', '坂本',
    '福田', '太田', '西村', '藤井', '岡本', '松田', '中川', '中野', '原田', '小野',
    '田村', '竹内', '金子', '和田', '中山', '石田', '上田', '森田', '柴田', '酒井',
    '工藤', '横山', '宮崎', '宮本', '内田', '高木', '安藤', '谷口', '大野', '丸山',
    '今井', '河野', '藤本', '村田', '武田', '上野', '杉山', '増田', '小山', '大塚'
  ];

  const GIVEN_NAMES = [
    '健太', '誠', '翔太', '大輔', '拓也', '直樹', '亮', '和也', '達也', '雄一',
    '浩二', '修', '隆', '豊', '哲也', '剛', '学', '慎一', '正樹', '圭介',
    '陽介', '駿', '蓮', '悠真', '颯太', '大樹', '康平', '智也', '淳', '博之',
    '憲一', '雅彦', '光男', '秀樹', '勝', '進', '稔', '聡', '慶太', '航',
    '美咲', '愛', '彩', '麻衣', '沙織', '由美', '恵', '裕子', '陽子', '智子',
    '真由美', '久美子', '綾乃', '遥', '結衣', '葵', '凛', '美穂', '千尋', '奈々',
    '佳奈', '未来', '優子', '香織', '明美', '涼子', '詩織', '菜々子', '明日香', '春香'
  ];

  const WELFARE_POLICIES = [
    {
      id: 'housing',
      name: '職員宿舎・住居手当拡充',
      costPerStaff: 2.8,
      minYear: 1960,
      desc: '住居手当と宿舎を手厚くし、毎月の士気維持（+5）と離職抑制（離職率-30%）に効果を発揮する。',
      effects: { moraleTargetBonus: 5, quitRateMult: 0.7 }
    },
    {
      id: 'mental_care',
      name: '産業医・メンタルヘルス相談室',
      costPerStaff: 2.0,
      minYear: 1960,
      desc: '産業医面談と健康管理室を常設。繁忙部署での疲労蓄積を軽減（-22%）する。',
      effects: { fatigueGainMult: 0.78 }
    },
    {
      id: 'training_center',
      name: '自治大学校・研修所・資格助成',
      costPerStaff: 2.5,
      minYear: 1960,
      desc: '体系的研修と資格補助を実施。能力成長速度（+45%）と異動後の習熟速度（+30%）を高める。',
      effects: { skillGrowthMult: 1.45, familiarityGainMult: 1.3 }
    },
    {
      id: 'childcare_balance',
      name: '庁内保育・育児介護両立制度',
      costPerStaff: 2.2,
      minYear: 1975,
      desc: '庁内託児所や時短制度を整備。士気（+4）と新規採用の応募質を高め、中堅職員の定着を促す。',
      effects: { moraleTargetBonus: 4, recruitQualityBonus: 6, quitRateMult: 0.82 }
    },
    {
      id: 'office_it',
      name: '全庁グループウェア・電子決裁基盤',
      costPerStaff: 3.2,
      minYear: 1985,
      desc: '庁内LANと電子決裁を導入。全係の基礎事務出力（+10%）を高め、縦割り調整ロスを緩和する。',
      effects: { outputMult: 1.10, siloPenaltyMult: 0.85 }
    },
    {
      id: 'flex_telework',
      name: 'フレックス・テレワーク勤務制',
      costPerStaff: 1.8,
      minYear: 2000,
      desc: '柔軟な勤務時間とリモート執務を導入。疲労回復（+25%）と採用競争力が向上する。',
      effects: { fatigueRecoveryMult: 1.25, recruitQualityBonus: 5 }
    },
    {
      id: 'busy_allowance',
      name: '特殊勤務・繁忙対策手当加算',
      costPerStaff: 2.4,
      minYear: 1960,
      desc: '危機対策や繁忙窓口へ機動的に手当を支給。高負荷時でも士気低下を防ぎ出力（+7%）を維持する。',
      effects: { outputMult: 1.07, moraleTargetBonus: 3 }
    }
  ];

  // ツリー構築ヘルパー
  function node(name, unitType, children) {
    return { name, unitType, children: children || [] };
  }
  function sec(name, quota, domains, unitType) {
    return { name, unitType: unitType || '係', quota, domains };
  }

  // 4種類のリアル規模組織テンプレート（省庁 ~1,450名 / 県庁 ~1,020名 / 市役所 ~640名 / 公社 ~245名）
  const ORG_TEMPLATES = [
    {
      tier: 'ministry',
      tierLabel: '国の省庁',
      positionPreset: 'ministry',
      icon: '🏛️',
      name: '総合内政省',
      subtitle: '中央省庁（初期約1,450名規模・大臣官房＋4局＋外局）',
      desc: '国家予算・地方制度・医療福祉・国土インフラ・危機管理を所管する大規模中央官庁。官房・局・部・外局（庁）・課・室・係が織りなす本格的な霞が関組織を運営します。',
      domainWeights: {
        budget_fin: 1.40, legal_audit: 1.45, disaster: 1.30, health_infect: 1.25,
        medical_hosp: 1.20, digital_dx: 1.30, tax_rev: 1.15, hr_labor: 1.15,
        infra_urban: 1.10, elder_welfare: 1.05, child_edu: 1.0, industry_tour: 1.05,
        env_sanitation: 0.95, agri_region: 0.95, pr_citizen: 0.90, civil_reg: 0.65
      },
      initialTree: node('総合内政省', '本省・本庁', [
        node('大臣官房', '官房', [
          node('秘書人事課', '課', [
            sec('任用考査係', 22, ['hr_labor']),
            sec('給与能率係', 20, ['hr_labor']),
            sec('研修厚生係', 18, ['hr_labor'])
          ]),
          node('総務法制課', '課', [
            sec('法令審査第一係', 22, ['legal_audit']),
            sec('公文書監察係', 20, ['legal_audit']),
            sec('国会連絡係', 16, ['pr_citizen'])
          ]),
          node('会計予算課', '課', [
            sec('国家予算総括係', 26, ['budget_fin']),
            sec('決算監査係', 20, ['budget_fin']),
            sec('施設用度係', 16, ['budget_fin'])
          ]),
          node('広報デジタル統括室', '室', [
            sec('報道広聴係', 20, ['pr_citizen']),
            sec('行政情報基盤係', 24, ['digital_dx']),
            sec('情報セキュリティ係', 22, ['digital_dx'])
          ])
        ]),
        node('地方行財政局', '局', [
          node('行政体制部', '部', [
            node('地方制度課', '課', [
              sec('自治体組織係', 20, ['legal_audit']),
              sec('住民基本台帳基準係', 22, ['civil_reg']),
              sec('窓口手続標準係', 20, ['civil_reg'])
            ]),
            node('公務員制度課', '課', [
              sec('地方人事制度係', 20, ['hr_labor']),
              sec('定員給与指導係', 18, ['budget_fin'])
            ])
          ]),
          node('自治財政部', '部', [
            node('地方財政課', '課', [
              sec('地方債・財政計画係', 24, ['budget_fin']),
              sec('交付税算定係', 24, ['tax_rev'])
            ]),
            node('地方税制課', '課', [
              sec('固定資産・住民税係', 24, ['tax_rev']),
              sec('国税連携収納係', 24, ['tax_rev'])
            ])
          ])
        ]),
        node('社会厚生局', '局', [
          node('保健医療部', '部', [
            node('医療政策課', '課', [
              sec('医療提供体制係', 26, ['medical_hosp']),
              sec('救急・医師確保係', 24, ['medical_hosp']),
              sec('医療保険財政係', 20, ['medical_hosp'])
            ]),
            node('感染症対策課', '課', [
              sec('防疫企画係', 26, ['health_infect']),
              sec('疫学サーベイランス係', 24, ['health_infect']),
              sec('予防接種推進係', 22, ['health_infect'])
            ])
          ]),
          node('福祉家庭部', '部', [
            node('高齢介護課', '課', [
              sec('介護保険基準係', 26, ['elder_welfare']),
              sec('地域包括ケア係', 24, ['elder_welfare'])
            ]),
            node('社会援護・障害課', '課', [
              sec('生活保護基準係', 20, ['elder_welfare']),
              sec('障害保健福祉係', 20, ['elder_welfare'])
            ]),
            node('こども家庭課', '課', [
              sec('保育制度係', 26, ['child_edu']),
              sec('児童家庭支援係', 24, ['child_edu']),
              sec('教育連携推進係', 20, ['child_edu'])
            ])
          ])
        ]),
        node('国土環境局', '局', [
          node('国土整備部', '部', [
            node('都市計画課', '課', [
              sec('都市再開発係', 26, ['infra_urban']),
              sec('住宅建築基準係', 24, ['infra_urban'])
            ]),
            node('道路河川課', '課', [
              sec('幹線道路整備係', 26, ['infra_urban']),
              sec('治水流域管理係', 24, ['infra_urban'])
            ])
          ]),
          node('環境衛生部', '部', [
            node('環境政策課', '課', [
              sec('大気水質規制係', 24, ['env_sanitation']),
              sec('脱炭素地球環境係', 22, ['env_sanitation'])
            ]),
            node('循環資源衛生課', '課', [
              sec('廃棄物リサイクル係', 24, ['env_sanitation'])
            ])
          ])
        ]),
        node('産業地域振興局', '局', [
          node('商工経済課', '課', [
            sec('産業立地支援係', 24, ['industry_tour']),
            sec('中小企業金融係', 22, ['industry_tour']),
            sec('観光インバウンド係', 20, ['industry_tour'])
          ]),
          node('農林水産地域課', '課', [
            sec('農政構造改善係', 22, ['agri_region']),
            sec('森林水産振興係', 20, ['agri_region']),
            sec('過疎中山間対策係', 18, ['agri_region'])
          ])
        ]),
        node('危機管理・防災庁', '外局・庁', [
          node('防災計画課', '課', [
            sec('国家防災計画係', 26, ['disaster']),
            sec('震災津波対策係', 24, ['disaster'])
          ]),
          node('応急対策・国民保護室', '室', [
            sec('緊急災害対策派遣係', 26, ['disaster']),
            sec('広域応援調整係', 20, ['pr_citizen'])
          ])
        ])
      ])
    },
    {
      tier: 'prefecture',
      tierLabel: '都道府県',
      positionPreset: 'local',
      icon: '🏢',
      name: 'あおば県庁',
      subtitle: '広域自治体（初期約1,020名規模・知事公室＋5部＋部内税務局＋事務局）',
      desc: '広域医療・河川道路・産業振興を担う県庁。「総務部の下に税務局を置く」など特色ある階層構造も備え、国と市町村の結節点として機能します。',
      domainWeights: {
        medical_hosp: 1.30, health_infect: 1.25, disaster: 1.25, infra_urban: 1.25,
        industry_tour: 1.25, agri_region: 1.25, env_sanitation: 1.10, tax_rev: 1.10,
        budget_fin: 1.05, hr_labor: 1.0, elder_welfare: 1.05, child_edu: 1.0,
        digital_dx: 1.05, legal_audit: 1.0, pr_citizen: 0.95, civil_reg: 0.65
      },
      initialTree: node('あおば県庁', '本省・本庁', [
        node('知事公室', '本部・公室', [
          node('秘書広報課', '課', [
            sec('報道広報係', 16, ['pr_citizen']),
            sec('県民広聴相談係', 16, ['pr_citizen'])
          ]),
          node('危機管理防災課', '課', [
            sec('防災危機企画係', 20, ['disaster']),
            sec('災害対策本部係', 20, ['disaster']),
            sec('消防保安係', 16, ['disaster'])
          ])
        ]),
        node('総務部', '部', [
          node('人事課', '課', [
            sec('任用配置係', 18, ['hr_labor']),
            sec('給与福利係', 18, ['hr_labor'])
          ]),
          node('財政課', '課', [
            sec('予算第一係', 20, ['budget_fin']),
            sec('市町村行財政係', 18, ['budget_fin'])
          ]),
          node('法務文書課', '課', [
            sec('条例法規係', 16, ['legal_audit']),
            sec('情報公開文書係', 14, ['legal_audit'])
          ]),
          node('デジタル戦略室', '室', [
            sec('県庁DX推進係', 18, ['digital_dx']),
            sec('自治体システム支援係', 18, ['digital_dx'])
          ]),
          // 部の下に局を置く実例！
          node('税務局', '局', [
            node('税政企画課', '課', [
              sec('県税企画係', 20, ['tax_rev']),
              sec('課税審査係', 18, ['tax_rev'])
            ]),
            node('徴収対策課', '課', [
              sec('広域滞納整理係', 20, ['tax_rev'])
            ])
          ])
        ]),
        node('環境生活部', '部', [
          node('県民生活課', '課', [
            sec('旅券・生活窓口係', 20, ['civil_reg']),
            sec('消費生活・協働係', 16, ['civil_reg'])
          ]),
          node('環境政策課', '課', [
            sec('大気水質保全係', 20, ['env_sanitation']),
            sec('自然環境・脱炭素係', 18, ['env_sanitation'])
          ]),
          node('循環社会推進課', '課', [
            sec('産業廃棄物指導係', 20, ['env_sanitation'])
          ])
        ]),
        node('健康福祉部', '部', [
          node('医務薬務課', '課', [
            sec('地域医療構想係', 22, ['medical_hosp']),
            sec('救急周産期医療係', 20, ['medical_hosp']),
            sec('薬務衛生係', 18, ['medical_hosp'])
          ]),
          node('感染症対策課', '課', [
            sec('感染症予防係', 22, ['health_infect']),
            sec('保健所統括疫学係', 22, ['health_infect'])
          ]),
          node('長寿介護課', '課', [
            sec('介護基盤整備係', 20, ['elder_welfare']),
            sec('地域福祉援護係', 20, ['elder_welfare'])
          ]),
          node('こども家庭課', '課', [
            sec('少子化子育て係', 20, ['child_edu']),
            sec('青少年・私学振興係', 18, ['child_edu'])
          ])
        ]),
        node('商工農林部', '部', [
          node('商工観光課', '課', [
            sec('地域産業支援係', 20, ['industry_tour']),
            sec('観光プロモーション係', 18, ['industry_tour'])
          ]),
          node('企業誘致推進室', '室', [
            sec('産業団地立地係', 18, ['industry_tour'])
          ]),
          node('農業農村振興課', '課', [
            sec('農業経営支援係', 20, ['agri_region']),
            sec('農地整備保全係', 18, ['agri_region'])
          ]),
          node('林業水産課', '課', [
            sec('森林水産振興係', 18, ['agri_region'])
          ])
        ]),
        node('県土整備部', '部', [
          node('建設管理課', '課', [
            sec('建設業指導入札係', 18, ['budget_fin']),
            sec('都市計画建築係', 22, ['infra_urban'])
          ]),
          node('道路河川課', '課', [
            sec('県道整備維持係', 24, ['infra_urban']),
            sec('河川砂防海岸係', 22, ['infra_urban'])
          ]),
          node('中央土木事務所', '所・支所・事務所', [
            sec('工務維持第一係', 20, ['infra_urban']),
            sec('用地管理係', 16, ['infra_urban'])
          ])
        ]),
        node('監査・人事委員会事務局', '委員会・事務局', [
          node('監査事務局課', '課', [
            sec('財務行政監査係', 16, ['legal_audit']),
            sec('公平審査任用係', 16, ['hr_labor'])
          ])
        ])
      ])
    },
    {
      tier: 'municipality',
      tierLabel: '市町村',
      positionPreset: 'local',
      icon: '🏘️',
      name: 'ひばりヶ丘市役所',
      subtitle: '中核市役所（初期約650名規模・公室＋5部＋上下水道局＋教育事務局）',
      desc: '住民生活の最前線を担う市役所。戸籍窓口、子育て、高齢介護、ごみ環境、市道維持、上下水道まで市民の暮らしに直結する組織運営を体験できます。',
      domainWeights: {
        civil_reg: 1.40, elder_welfare: 1.30, child_edu: 1.30, env_sanitation: 1.25,
        infra_urban: 1.15, health_infect: 1.15, tax_rev: 1.15, pr_citizen: 1.15,
        disaster: 1.10, medical_hosp: 1.0, digital_dx: 1.05, budget_fin: 1.0,
        hr_labor: 1.0, industry_tour: 0.95, agri_region: 0.90, legal_audit: 0.90
      },
      initialTree: node('ひばりヶ丘市役所', '本省・本庁', [
        node('市長公室', '本部・公室', [
          node('秘書広報課', '課', [
            sec('秘書報道係', 10, ['pr_citizen']),
            sec('市民広聴係', 12, ['pr_citizen'])
          ]),
          node('危機管理防災室', '室', [
            sec('防災安全係', 14, ['disaster']),
            sec('地域防犯水防係', 12, ['disaster'])
          ])
        ]),
        node('総務財政部', '部', [
          node('総務法制課', '課', [
            sec('文書法制係', 12, ['legal_audit']),
            sec('契約検査係', 10, ['legal_audit'])
          ]),
          node('人事厚生課', '課', [
            sec('人事研修係', 12, ['hr_labor']),
            sec('給与福利係', 12, ['hr_labor'])
          ]),
          node('財政課', '課', [
            sec('財政予算係', 14, ['budget_fin']),
            sec('管財庁舎係', 10, ['budget_fin'])
          ]),
          node('税務収納課', '課', [
            sec('市民税係', 16, ['tax_rev']),
            sec('資産税・納税係', 16, ['tax_rev'])
          ]),
          node('情報システム推進課', '課', [
            sec('基幹システム係', 12, ['digital_dx']),
            sec('自治体DX推進係', 12, ['digital_dx'])
          ])
        ]),
        node('市民環境部', '部', [
          node('市民窓口課', '課', [
            sec('戸籍住民登録係', 20, ['civil_reg']),
            sec('証明交付マイナンバー係', 18, ['civil_reg']),
            sec('支所窓口連絡係', 14, ['civil_reg'])
          ]),
          node('環境清掃課', '課', [
            sec('ごみ減量収集係', 18, ['env_sanitation']),
            sec('環境衛生公害係', 16, ['env_sanitation'])
          ])
        ]),
        node('健康福祉部', '部', [
          node('地域福祉課', '課', [
            sec('生活支援保護係', 16, ['elder_welfare']),
            sec('障害者福祉係', 16, ['elder_welfare'])
          ]),
          node('高齢介護課', '課', [
            sec('介護保険認定係', 18, ['elder_welfare']),
            sec('地域包括ケア係', 14, ['elder_welfare'])
          ]),
          node('保健予防センター', 'センター・部門', [
            sec('感染症予防接種係', 16, ['health_infect']),
            sec('母子成人健診係', 14, ['health_infect'])
          ]),
          node('国保医療課', '課', [
            sec('国民健康保険係', 14, ['medical_hosp']),
            sec('地域医療連携係', 12, ['medical_hosp'])
          ])
        ]),
        node('こども・教育部', '部', [
          node('子育て支援課', '課', [
            sec('児童手当・家庭相談係', 16, ['child_edu']),
            sec('保育所入所運営係', 18, ['child_edu'])
          ]),
          node('教育委員会事務局', '委員会・事務局', [
            sec('学校教育施設係', 14, ['child_edu'])
          ])
        ]),
        node('都市経済部', '部', [
          node('商工農政課', '課', [
            sec('商工観光振興係', 14, ['industry_tour']),
            sec('農業振興係', 14, ['agri_region'])
          ]),
          node('都市建設課', '課', [
            sec('都市計画住宅係', 16, ['infra_urban']),
            sec('道路橋梁維持係', 18, ['infra_urban'])
          ])
        ]),
        node('上下水道局', '局', [
          node('水道工務課', '課', [
            sec('給水配水施設係', 16, ['infra_urban']),
            sec('下水道整備係', 14, ['env_sanitation'])
          ])
        ])
      ])
    },
    {
      tier: 'agency',
      tierLabel: 'その他団体',
      positionPreset: 'agency',
      icon: '🏥',
      name: '地域医療・都市振興公社',
      subtitle: '独立行政法人・公社（初期約245名規模・医療局＋ケア部＋都市部）',
      desc: '公立病院群や都市再開発、産業支援センターを運営する専門法人。比較的小回りが利き、専門職中心のシャープな組織改編を楽しめます。',
      domainWeights: {
        medical_hosp: 1.55, health_infect: 1.35, infra_urban: 1.35, industry_tour: 1.30,
        digital_dx: 1.25, elder_welfare: 1.20, env_sanitation: 1.0, disaster: 0.95,
        budget_fin: 0.95, hr_labor: 0.95, pr_citizen: 0.85, legal_audit: 0.80,
        child_edu: 0.75, agri_region: 0.80, tax_rev: 0.60, civil_reg: 0.50
      },
      initialTree: node('地域医療・都市振興公社', '本省・本庁', [
        node('法人管理本部', '本部・公室', [
          node('総務人事課', '課', [
            sec('人事労務係', 10, ['hr_labor']),
            sec('法務コンプライアンス係', 8, ['legal_audit']),
            sec('広報渉外係', 8, ['pr_citizen'])
          ]),
          node('財務経営課', '課', [
            sec('経理予算係', 10, ['budget_fin']),
            sec('事業収益管理係', 8, ['tax_rev'])
          ]),
          node('医療都市DX推進室', '室', [
            sec('電子カルテ・基盤係', 12, ['digital_dx'])
          ])
        ]),
        node('総合医療センター局', '局', [
          node('病院医事運営課', '課', [
            sec('医事入院窓口係', 12, ['medical_hosp', 'civil_reg']),
            sec('地域医療連携係', 14, ['medical_hosp'])
          ]),
          node('救急・感染症医療センター', 'センター・部門', [
            sec('救命救急運営係', 16, ['medical_hosp']),
            sec('感染症病棟・疫学係', 16, ['health_infect']),
            sec('予防健診ドック係', 12, ['health_infect'])
          ])
        ]),
        node('地域ケア福祉事業部', '部', [
          node('介護ケア運営課', '課', [
            sec('介護施設事業係', 16, ['elder_welfare']),
            sec('在宅包括支援係', 12, ['elder_welfare'])
          ]),
          node('こども地域支援室', '室', [
            sec('病児保育・療育係', 10, ['child_edu'])
          ])
        ]),
        node('都市施設・産業振興部', '部', [
          node('都市施設整備課', '課', [
            sec('再開発・公営施設係', 16, ['infra_urban']),
            sec('防災備蓄施設係', 12, ['disaster']),
            sec('環境エネルギー事業係', 12, ['env_sanitation'])
          ]),
          node('地域産業プラザ所', '所・支所・事務所', [
            sec('創業・企業支援係', 14, ['industry_tour']),
            sec('地域特産交流係', 10, ['agri_region'])
          ])
        ])
      ])
    }
  ];

  // 時事イベント一覧
  const EVENTS = [
    {
      id: 'pandemic_outbreak',
      title: '新型呼吸器感染症の流行拡大',
      severity: 'critical',
      minYear: 1960, maxYear: 2100, durationDays: 210,
      multipliers: { health_infect: 2.45, medical_hosp: 1.70, pr_citizen: 1.30 },
      desc: '未知の呼吸器感染症が急速に拡大し、疫学調査・発熱相談・病床調整がパンク寸前となっています！',
      hint: '「保健・感染症対策」担当部署の分割・新設や定員増、保健医療職の集中配置が有効です。'
    },
    {
      id: 'heavy_rain_flood',
      title: '記録的集中豪雨と河川氾濫危機',
      severity: 'critical',
      minYear: 1960, maxYear: 2100, durationDays: 120,
      multipliers: { disaster: 2.45, infra_urban: 1.65, elder_welfare: 1.25 },
      desc: '線状降水帯による記録的豪雨が発生。避難所運営と堤防・道路の応急復旧に膨大な需要が発生しています。',
      hint: '「防災・危機管理」「都市基盤・土木建築」の体制強化や危機管理本部の拡充を検討してください。'
    },
    {
      id: 'industrial_pollution',
      title: '工場ばい煙・水質汚濁問題の深刻化',
      severity: 'high',
      minYear: 1960, maxYear: 1998, durationDays: 240,
      multipliers: { env_sanitation: 2.30, health_infect: 1.35, legal_audit: 1.30 },
      desc: '急速な工業化に伴い河川汚濁と公害被害への住民運動が激化。専門の公害規制局・課が求められています。',
      hint: '既存の環境・衛生部署を「分割」して専門の公害対策部署を立ち上げると高効率です。'
    },
    {
      id: 'window_congestion',
      title: '転出入ピークで窓口3時間待ち炎上',
      severity: 'medium',
      minYear: 1960, maxYear: 2045, durationDays: 95,
      multipliers: { civil_reg: 2.10, pr_citizen: 1.45, digital_dx: 1.30 },
      desc: '春の異動期に窓口待ち時間が3時間を超え、世論の批判が殺到しています。',
      hint: '「戸籍・窓口サービス」への応援異動や、「情報システム・DX」強化で乗り切りましょう。'
    },
    {
      id: 'dx_standardization',
      title: '基幹業務システムの全国標準化・DX法施行',
      severity: 'high',
      minYear: 2018, maxYear: 2100, durationDays: 240,
      multipliers: { digital_dx: 2.30, legal_audit: 1.30, budget_fin: 1.20 },
      desc: '基幹システム標準化とオンライン移行期限が迫り、情報部門の業務量が急増しています。',
      hint: '「DX推進局」や独自職「最高デジタル責任者・DX推進監」を創設して情報職を集約する好機です。'
    },
    {
      id: 'care_insurance_wave',
      title: '介護・地域包括ケア需要の急膨張',
      severity: 'high',
      minYear: 1995, maxYear: 2100, durationDays: 220,
      multipliers: { elder_welfare: 2.00, medical_hosp: 1.40 },
      desc: '要介護認定や高齢者見守り相談が急増し、福祉現場の審査遅延が深刻化しています。',
      hint: '福祉部門の拡充や社会福祉職の増員を進めましょう。'
    },
    {
      id: 'childcare_waitlist',
      title: '待機児童問題と子育て支援拡充要求',
      severity: 'medium',
      minYear: 1970, maxYear: 2045, durationDays: 180,
      multipliers: { child_edu: 2.10, infra_urban: 1.20 },
      desc: '保育所入所希望が殺到し、「こども家庭局・部」への抜本強化を求める声が高まっています。',
      hint: '「子育て・教育支援」担当部署の格上げや定員増を検討しましょう。'
    },
    {
      id: 'admin_reform_pressure',
      title: '行財政改革・スリム化勧告',
      severity: 'medium',
      minYear: 1978, maxYear: 2100, durationDays: 180,
      grantMod: 0.94,
      multipliers: { budget_fin: 1.90, hr_labor: 1.40, legal_audit: 1.25 },
      desc: '行革審から「部局の整理統合と予算査定の厳格化」を求める答申が出されました（期間中交付金-6%）。',
      hint: '余裕のある部署の「統合」や「予算・行財政管理」の充実で乗り切りましょう。'
    },
    {
      id: 'new_town_boom',
      title: '大規模ニュータウン開発・人口急増',
      severity: 'medium',
      minYear: 1960, maxYear: 1995, durationDays: 210,
      grantMod: 1.06,
      multipliers: { infra_urban: 1.80, civil_reg: 1.60, child_edu: 1.60 },
      desc: '大型団地の街開きにより、上下水道・学校整備・転入手続が一気に押し寄せています（税収+6%）。',
      hint: '土木建築と窓口・教育の定員を拡大しましょう。'
    },
    {
      id: 'data_leak_scandal',
      title: '公文書管理不備・情報セキュリティ事案',
      severity: 'high',
      minYear: 1988, maxYear: 2100, durationDays: 140,
      multipliers: { legal_audit: 2.25, digital_dx: 1.60, pr_citizen: 1.50 },
      desc: '委託先での情報管理不備が発覚し、全庁の文書監査・セキュリティ総点検に追われています。',
      hint: '「法務・文書・監査」と「情報システム・DX」の体制手当てを急ぎましょう。'
    },
    {
      id: 'hospital_doctor_shortage',
      title: '救急搬送困難事案の急増と地域医療危機',
      severity: 'high',
      minYear: 1995, maxYear: 2100, durationDays: 190,
      multipliers: { medical_hosp: 2.20, health_infect: 1.30 },
      desc: '夜間救急の受け入れ先不足が深刻化し、地域医療連携の抜本強化が求められています。',
      hint: '「地域医療・病院政策」の強化や医療職の中途採用が有効です。'
    },
    {
      id: 'aging_infra_crisis',
      title: '橋梁・水道管の老朽化陥没トラブル',
      severity: 'high',
      minYear: 2005, maxYear: 2100, durationDays: 180,
      multipliers: { infra_urban: 2.10, disaster: 1.40, budget_fin: 1.25 },
      desc: '老朽インフラの破損が相次ぎ、緊急点検と長寿命化工事が急務となっています。',
      hint: '土木・建築技師を「都市基盤・土木建築」担当部署へ重点配置しましょう。'
    },
    {
      id: 'enterprise_invite',
      title: '先端半導体・次世代産業拠点の誘致合戦',
      severity: 'medium',
      minYear: 1980, maxYear: 2100, durationDays: 170,
      grantMod: 1.05,
      multipliers: { industry_tour: 2.15, infra_urban: 1.35, env_sanitation: 1.25 },
      desc: '大型工場の立地検討が始まり、企業誘致・工業用水・環境審査のワンストップ対応が求められています。',
      hint: '特命の「企業誘致推進局・室」の設置で迅速に対応すると将来税収も伸びます。'
    },
    {
      id: 'overwork_assembly',
      title: '職員の長時間残業問題が議会で追及',
      severity: 'medium',
      minYear: 1990, maxYear: 2100, durationDays: 130,
      multipliers: { hr_labor: 2.10, budget_fin: 1.25 },
      desc: '特定部署への業務集中による残業過多が報道され、働き方改革と組織分割・定員再配分が求められています。',
      hint: '多業務を抱える過密部署の「分割」やメンタルヘルス制度の導入を行いましょう。'
    }
  ];

  GovSim.Data = {
    toWareki,
    formatMoney,
    UNIT_TYPES,
    UNIT_TYPE_MAP,
    getUnitTypeMeta,
    POSITION_ROLE_TYPES,
    DEFAULT_POSITIONS_BY_TIER,
    DOMAINS,
    DOMAIN_MAP,
    ERAS,
    getEraForYear,
    START_SCENARIOS,
    JOB_TYPES,
    JOB_TYPE_MAP,
    QUALIFICATIONS,
    QUAL_MAP,
    SCHOOLS,
    SURNAMES,
    GIVEN_NAMES,
    WELFARE_POLICIES,
    ORG_TEMPLATES,
    EVENTS
  };
})();
