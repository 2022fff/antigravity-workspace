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

  // 兆・億・万円に対応した金額フォーマット
  function formatMoney(manYen) {
    const rounded = Math.round(manYen || 0);
    const sign = rounded < 0 ? '-' : '';
    const abs = Math.abs(rounded);
    if (abs >= 100000000) {
      const cho = Math.floor(abs / 100000000);
      const oku = Math.floor((abs % 100000000) / 10000);
      if (oku === 0) return `${sign}${cho.toLocaleString()}兆円`;
      return `${sign}${cho.toLocaleString()}兆${oku.toLocaleString()}億円`;
    }
    if (abs >= 10000) {
      const oku = Math.floor(abs / 10000);
      const man = abs % 10000;
      if (oku >= 100 || man === 0) return `${sign}${oku.toLocaleString()}億円`;
      return `${sign}${oku.toLocaleString()}億${man.toLocaleString()}万円`;
    }
    return `${sign}${abs.toLocaleString()}万円`;
  }

  // 部署種別プリセット（親子順序の制限なし）
  const UNIT_TYPES = [
    { id: 'root', label: '本省・本庁', overheadTier: 'root', roleLevel: 'top', color: '#0f172a' },
    { id: 'agency_ext', label: '外局・庁', overheadTier: 'large', roleLevel: 'bureau', color: '#7c2d12' },
    { id: 'commission', label: '委員会・事務局', overheadTier: 'large', roleLevel: 'bureau', color: '#581c87' },
    { id: 'hq', label: '本部・公室', overheadTier: 'large', roleLevel: 'bureau', color: '#991b1b' },
    { id: 'secretariat', label: '官房', overheadTier: 'large', roleLevel: 'bureau', color: '#1e3a8a' },
    { id: 'bureau', label: '局', overheadTier: 'large', roleLevel: 'bureau', color: '#1d4ed8' },
    { id: 'enterprise', label: '公営企業局', overheadTier: 'large', roleLevel: 'bureau', color: '#0d9488', isEnterprise: true },
    { id: 'department', label: '部', overheadTier: 'large', roleLevel: 'dept', color: '#0369a1' },
    { id: 'center', label: 'センター・部門', overheadTier: 'medium', roleLevel: 'division', color: '#0e7490' },
    { id: 'division', label: '課', overheadTier: 'medium', roleLevel: 'division', color: '#0f766e' },
    { id: 'office', label: '室', overheadTier: 'medium', roleLevel: 'division', color: '#047857' },
    { id: 'branch', label: '所・支所・事務所', overheadTier: 'medium', roleLevel: 'division', color: '#4d7c0f' },
    { id: 'section', label: '係', overheadTier: 'small', roleLevel: 'section', color: '#334155' },
    { id: 'team', label: '班', overheadTier: 'small', roleLevel: 'section', color: '#475569' },
    { id: 'group', label: 'グループ', overheadTier: 'small', roleLevel: 'section', color: '#0284c7' },
    { id: 'charge', label: '担当', overheadTier: 'small', roleLevel: 'section', color: '#6d28d9' }
  ];

  // 地方公営企業（独立採算制・公営企業会計）の専用事業種別（v2.0 Phase 3）
  const ENTERPRISE_KINDS = {
    water: {
      id: 'water',
      label: '上水道事業',
      icon: '💧',
      feeLabel: '水道料金',
      baseMargin: 1.05,
      relatedDomain: 'infra_urban',
      subDuties: ['浄水場運転・水質検査', '配水管網維持・老朽管更新', '給水契約・水道料金徴収'],
      agingRate: 0.42,
      renewalCostMult: 1.8,
      accidentThreshold: 68,
      outsourceStaffSave: 0.45,
      outsourceFeeRatio: 0.24,
      consortiumCostSave: 0.25,
      consortiumPowerDelta: -5
    },
    sewerage: {
      id: 'sewerage',
      label: '下水道事業',
      icon: '🚰',
      feeLabel: '下水道使用料',
      baseMargin: 1.02,
      relatedDomain: 'env_sanitation',
      subDuties: ['終末処理場運転・放流水管理', '雨水・汚水管渠の点検更生', '受益者負担金・使用料徴収'],
      agingRate: 0.46,
      renewalCostMult: 1.9,
      accidentThreshold: 66,
      outsourceStaffSave: 0.48,
      outsourceFeeRatio: 0.25,
      consortiumCostSave: 0.27,
      consortiumPowerDelta: -5
    },
    transit: {
      id: 'transit',
      label: '公営交通事業',
      icon: '🚌',
      feeLabel: '運賃収入',
      baseMargin: 1.01,
      relatedDomain: 'infra_urban',
      subDuties: ['市営バス・軌道線の運行管理', '車両整備・停留所/駅施設保全', '路線ダイヤ編成・定期券販売'],
      agingRate: 0.50,
      renewalCostMult: 1.7,
      accidentThreshold: 65,
      outsourceStaffSave: 0.55,
      outsourceFeeRatio: 0.28,
      consortiumCostSave: 0.22,
      consortiumPowerDelta: -4
    },
    hospital: {
      id: 'hospital',
      label: '公立病院事業',
      icon: '🏥',
      feeLabel: '診療・病床収益',
      baseMargin: 0.99,
      relatedDomain: 'medical_hosp',
      subDuties: ['地域中核病院・救急医療の運営', '病棟看護・高度医療機器管理', '診療報酬請求・地域医療連携'],
      agingRate: 0.40,
      renewalCostMult: 2.0,
      accidentThreshold: 70,
      outsourceStaffSave: 0.40,
      outsourceFeeRatio: 0.26,
      consortiumCostSave: 0.24,
      consortiumPowerDelta: -6
    },
    utility: {
      id: 'utility',
      label: '工業用水・公営電気/ガス事業',
      icon: '⚡',
      feeLabel: '供給料金',
      baseMargin: 1.07,
      relatedDomain: 'industry_tour',
      subDuties: ['県営水力発電・売電設備運営', '工業用水道・導水路維持管理', '大口需要家契約・供給安定制御'],
      agingRate: 0.38,
      renewalCostMult: 1.85,
      accidentThreshold: 68,
      outsourceStaffSave: 0.46,
      outsourceFeeRatio: 0.24,
      consortiumCostSave: 0.28,
      consortiumPowerDelta: -5
    },
    general: {
      id: 'general',
      label: 'その他公営事業',
      icon: '🏭',
      feeLabel: '使用料・手数料',
      baseMargin: 1.03,
      relatedDomain: 'env_sanitation',
      subDuties: ['公営市場・港湾・廃棄物施設運営', '公営住宅・観光施設の独立採算管理', '施設利用料徴収・修繕積立'],
      agingRate: 0.40,
      renewalCostMult: 1.6,
      accidentThreshold: 70,
      outsourceStaffSave: 0.50,
      outsourceFeeRatio: 0.24,
      consortiumCostSave: 0.22,
      consortiumPowerDelta: -4
    }
  };

  // 地方公営企業 専用業務（一般会計17分野とは別に特別会計・独立採算の所掌業務として係に割当可能）
  const ENTERPRISE_DOMAINS = [
    {
      id: 'ent_water',
      kind: 'water',
      icon: '💧',
      name: '上水道事業（公営企業）',
      shortName: '上水道',
      category: '公営企業',
      relatedDomain: 'infra_urban',
      budgetGroup: 'public_works',
      jobTypes: ['civil', 'admin'],
      quals: ['civil_eng', 'surveyor'],
      baseDemand: 36,
      isEnterpriseDomain: true,
      desc: '浄水場・配水管網の維持管理、水質検査、水道料金の徴収（地方公営企業法・特別会計）。',
      dutyClauses: [
        '浄水場・配水池の運転管理及び給水の水質安全検査に関すること。',
        '配水管・給水管の耐震化、老朽管路更新計画及び漏水修繕に関すること。',
        '給水契約、水道メータ検針及び水道料金の調定・徴収に関すること。'
      ]
    },
    {
      id: 'ent_sewerage',
      kind: 'sewerage',
      icon: '🚰',
      name: '下水道事業（公営企業）',
      shortName: '下水道',
      category: '公営企業',
      relatedDomain: 'env_sanitation',
      budgetGroup: 'public_works',
      jobTypes: ['civil', 'env', 'admin'],
      quals: ['civil_eng', 'env_meas'],
      baseDemand: 14,
      isEnterpriseDomain: true,
      desc: '終末処理場・汚水/雨水管渠の整備管理、浸水対策、下水道使用料徴収（特別会計）。',
      dutyClauses: [
        '終末処理場・ポンプ場の運転維持及び放流水の水質監視に関すること。',
        '汚水管・雨水管渠の布設、老朽管更生及び内水浸水対策に関すること。',
        '下水道使用料・受益者負担金の賦課徴収及び水洗化普及に関すること。'
      ]
    },
    {
      id: 'ent_transit',
      kind: 'transit',
      icon: '🚌',
      name: '公営交通事業（公営企業）',
      shortName: '公営交通',
      category: '公営企業',
      relatedDomain: 'infra_urban',
      budgetGroup: 'public_works',
      jobTypes: ['civil', 'admin'],
      quals: ['civil_eng'],
      baseDemand: 16,
      isEnterpriseDomain: true,
      desc: '市営バス・軌道線・地下鉄の運行管理、車両整備、ダイヤ編成、運賃徴収（特別会計）。',
      dutyClauses: [
        '公営バス・軌道線の安全運行管理、乗務員運用及びダイヤ編成に関すること。',
        '車両整備、停留所・駅舎設備の保全更新及びバリアフリー化に関すること。',
        '旅客運賃・定期券収入の管理、IC乗車券運用及び地域交通維持に関すること。'
      ]
    },
    {
      id: 'ent_hospital',
      kind: 'hospital',
      icon: '🏥',
      name: '公立病院事業（公営企業）',
      shortName: '公立病院',
      category: '公営企業',
      relatedDomain: 'medical_hosp',
      budgetGroup: 'welfare',
      jobTypes: ['medical', 'nurse', 'admin'],
      quals: ['doctor', 'nurse_lic', 'pharmacist'],
      baseDemand: 18,
      isEnterpriseDomain: true,
      desc: '地域中核病院・救急医療・病棟運営・高度医療機器管理・診療報酬請求（特別会計）。',
      dutyClauses: [
        '地域中核病院の外来・入院診療、救急医療及び周産期・小児医療の運営に関すること。',
        '病棟看護体制、医療安全管理及び高度医療機器の整備更新に関すること。',
        '診療報酬（レセプト）請求、医事会計及び地域医療機関との連携に関すること。'
      ]
    },
    {
      id: 'ent_utility',
      kind: 'utility',
      icon: '⚡',
      name: '工業用水・公営電気ガス（公営企業）',
      shortName: '公営電気/工水',
      category: '公営企業',
      relatedDomain: 'industry_tour',
      budgetGroup: 'industry_dx',
      jobTypes: ['civil', 'env', 'admin'],
      quals: ['civil_eng', 'env_meas'],
      baseDemand: 24,
      isEnterpriseDomain: true,
      desc: '県営水力発電・売電事業、工業用水道、公営ガス供給網の維持管理（特別会計）。',
      dutyClauses: [
        '公営水力発電所・再生可能エネルギー設備の運転保守及び売電契約に関すること。',
        '工業用水道・導水路・沈砂池の維持管理及び工場団地への安定給水に関すること。',
        '公営ガス・エネルギー供給網の保安管理及び大口需要家料金徴収に関すること。'
      ]
    }
  ];

  const ENTERPRISE_DOMAIN_MAP = {};
  ENTERPRISE_DOMAINS.forEach((ed) => {
    ENTERPRISE_DOMAIN_MAP[ed.id] = ed;
  });

  const UNIT_TYPE_MAP = {};
  UNIT_TYPES.forEach((ut) => {
    UNIT_TYPE_MAP[ut.label] = ut;
    UNIT_TYPE_MAP[ut.id] = ut;
  });

  function getUnitTypeMeta(typeLabel) {
    if (UNIT_TYPE_MAP[typeLabel]) return UNIT_TYPE_MAP[typeLabel];
    return { id: 'custom', label: typeLabel || '部署', overheadTier: 'small', roleLevel: 'section', color: '#4338ca' };
  }

  // 初期組織の命名法則（ネーミングスタイル）選択肢
  const NAMING_STYLES = [
    {
      id: 'functional',
      title: '具体的業務名スタイル（現代自治体・機能明示型）',
      badge: 'おすすめ・業務が一目瞭然',
      desc: '「道路計画係」「橋梁維持係」「予防接種係」のように、各係が担当する具体的な業務名を冠するわかりやすい命名法則です。'
    },
    {
      id: 'numbered',
      title: '連番・伝統官庁スタイル（第一係・第二係重視型）',
      badge: '霞が関・伝統県庁風',
      desc: '「総括係」「予算第一係」「予算第二係」「審査第一係」「審査第二係」のように、総括＋美しい連番ペアで構成する重厚な官庁命名法則です。'
    },
    {
      id: 'team',
      title: '班・グループ制スタイル（フラット機構改革型）',
      badge: '現代行革・班制',
      desc: '従来の「係」を廃し、「企画総括班」「医療支援第一班」「医療支援第二班」のように班単位で編成するフラット型スタイルです。'
    }
  ];

  // 採用試験区分（Point 10）
  const EXAM_CATEGORIES = [
    {
      id: 'upper',
      labelMinistry: 'Ⅰ種・総合職（上級）',
      labelLocal: '上級（大卒程度）',
      shortMinistry: 'Ⅰ種総合',
      shortLocal: '上級',
      color: '#1d4ed8',
      promoSpeed: 1.35,
      desc: '幹部候補・政策企画の基幹となる採用区分。政策企画力・調整統率力が高く、課長・部長級への昇進が早い。'
    },
    {
      id: 'middle',
      labelMinistry: 'Ⅱ種・一般職（大卒）',
      labelLocal: '中級（短大・高専等）',
      shortMinistry: 'Ⅱ種一般',
      shortLocal: '中級',
      color: '#0f766e',
      promoSpeed: 1.02,
      desc: '行政実務と現場監督の中核を担う採用区分。事務処理力と専門知識のバランスに優れる。'
    },
    {
      id: 'lower',
      labelMinistry: 'Ⅲ種・一般職（高卒）',
      labelLocal: '初級（高卒程度）',
      shortMinistry: 'Ⅲ種初級',
      shortLocal: '初級',
      color: '#b45309',
      promoSpeed: 0.88,
      desc: '高校卒業後に若くして入庁し現場実務を支える区分。勤続年数が長く現場の事務習熟度に強みを持つ。'
    },
    {
      id: 'experienced',
      labelMinistry: '経験者・専門職採用',
      labelLocal: '社会人経験・専門枠',
      shortMinistry: '経験専門',
      shortLocal: '経験枠',
      color: '#7c3aed',
      promoSpeed: 1.12,
      desc: '民間企業経験者や医師・保健師・建築士・IT技術者などの有資格即戦力区分。専門知識が特に高い。'
    }
  ];

  const EXAM_MAP = {};
  EXAM_CATEGORIES.forEach((e) => {
    EXAM_MAP[e.id] = e;
  });

  // 職責ロール区分
  const POSITION_ROLE_TYPES = [
    { id: 'line_manager', name: 'ライン管理・監督職', desc: '部局・課・係の長として組織を統率する職。配置された部・課の傘下全体の効率を高める。' },
    { id: 'specialist', name: '専門・スタッフ職', desc: '参事官・主幹・専門官・主査など特定分野を極める職。本人の専門・企画出力が+15%向上する。' },
    { id: 'general', name: '一般実務職', desc: '現場実務を担う標準職（主任・主事・技師・事務官など）。係の定常処理を支える。' }
  ];

  // 1〜10級 細分化職制（Grade 5以上は部局・課・室に配置される管理・スタッフ職、Grade 1〜4は係・班に配置される係長以下！）
  const DEFAULT_POSITIONS_BY_TIER = {
    ministry: [
      { id: 'pos_m10a', name: '事務次官', grade: 10, roleType: 'line_manager', salaryMult: 2.30, isCustom: false },
      { id: 'pos_m10b', name: '官房長・局長', grade: 10, roleType: 'line_manager', salaryMult: 2.05, isCustom: false },
      { id: 'pos_m9a', name: '総括審議官・部長', grade: 9, roleType: 'line_manager', salaryMult: 1.82, isCustom: false },
      { id: 'pos_m8a', name: '課長', grade: 8, roleType: 'line_manager', salaryMult: 1.60, isCustom: false },
      { id: 'pos_m8b', name: '参事官', grade: 8, roleType: 'specialist', salaryMult: 1.56, isCustom: false },
      { id: 'pos_m7a', name: '室長', grade: 7, roleType: 'line_manager', salaryMult: 1.42, isCustom: false },
      { id: 'pos_m7b', name: '企画官・調査官', grade: 7, roleType: 'specialist', salaryMult: 1.38, isCustom: false },
      { id: 'pos_m6a', name: '課長補佐', grade: 6, roleType: 'line_manager', salaryMult: 1.25, isCustom: false },
      { id: 'pos_m5a', name: '専門官', grade: 5, roleType: 'specialist', salaryMult: 1.15, isCustom: false },
      { id: 'pos_m4a', name: '係長', grade: 4, roleType: 'line_manager', salaryMult: 1.07, isCustom: false },
      { id: 'pos_m4b', name: '主査', grade: 4, roleType: 'specialist', salaryMult: 1.04, isCustom: false },
      { id: 'pos_m3a', name: '主任', grade: 3, roleType: 'general', salaryMult: 0.95, isCustom: false },
      { id: 'pos_m2a', name: '係員（事務官・技官）', grade: 2, roleType: 'general', salaryMult: 0.86, isCustom: false },
      { id: 'pos_m1a', name: '初任事務官・技官補', grade: 1, roleType: 'general', salaryMult: 0.76, isCustom: false }
    ],
    local: [
      { id: 'pos_l10a', name: '副首長級・技監', grade: 10, roleType: 'line_manager', salaryMult: 2.15, isCustom: false },
      { id: 'pos_l9a', name: '部長・局長', grade: 9, roleType: 'line_manager', salaryMult: 1.82, isCustom: false },
      { id: 'pos_l8a', name: '部次長', grade: 8, roleType: 'line_manager', salaryMult: 1.62, isCustom: false },
      { id: 'pos_l8b', name: '参事・理事', grade: 8, roleType: 'specialist', salaryMult: 1.58, isCustom: false },
      { id: 'pos_l7a', name: '課長', grade: 7, roleType: 'line_manager', salaryMult: 1.46, isCustom: false },
      { id: 'pos_l6a', name: '室長・所長', grade: 6, roleType: 'line_manager', salaryMult: 1.34, isCustom: false },
      { id: 'pos_l6b', name: '主幹・担当課長', grade: 6, roleType: 'specialist', salaryMult: 1.31, isCustom: false },
      { id: 'pos_l5a', name: '課長補佐', grade: 5, roleType: 'line_manager', salaryMult: 1.20, isCustom: false },
      { id: 'pos_l5b', name: '副主幹・専門員', grade: 5, roleType: 'specialist', salaryMult: 1.17, isCustom: false },
      { id: 'pos_l4a', name: '係長・班長', grade: 4, roleType: 'line_manager', salaryMult: 1.08, isCustom: false },
      { id: 'pos_l4b', name: '主査', grade: 4, roleType: 'specialist', salaryMult: 1.05, isCustom: false },
      { id: 'pos_l3a', name: '主任・副主査', grade: 3, roleType: 'general', salaryMult: 0.96, isCustom: false },
      { id: 'pos_l2a', name: '主事・技師', grade: 2, roleType: 'general', salaryMult: 0.86, isCustom: false },
      { id: 'pos_l1a', name: '主事補・技師補', grade: 1, roleType: 'general', salaryMult: 0.76, isCustom: false }
    ],
    agency: [
      { id: 'pos_a10a', name: '理事長・専務理事', grade: 10, roleType: 'line_manager', salaryMult: 2.08, isCustom: false },
      { id: 'pos_a9a', name: '事業局長・病院長', grade: 9, roleType: 'line_manager', salaryMult: 1.84, isCustom: false },
      { id: 'pos_a8a', name: '部長・副院長', grade: 8, roleType: 'line_manager', salaryMult: 1.64, isCustom: false },
      { id: 'pos_a7a', name: '課長・医長', grade: 7, roleType: 'line_manager', salaryMult: 1.46, isCustom: false },
      { id: 'pos_a6a', name: 'センター長・室長', grade: 6, roleType: 'line_manager', salaryMult: 1.34, isCustom: false },
      { id: 'pos_a5a', name: '課長代理・上席専門役', grade: 5, roleType: 'specialist', salaryMult: 1.18, isCustom: false },
      { id: 'pos_a4a', name: '係長・主任技師', grade: 4, roleType: 'line_manager', salaryMult: 1.07, isCustom: false },
      { id: 'pos_a4b', name: '主査', grade: 4, roleType: 'specialist', salaryMult: 1.04, isCustom: false },
      { id: 'pos_a3a', name: '主任', grade: 3, roleType: 'general', salaryMult: 0.95, isCustom: false },
      { id: 'pos_a2a', name: '主事・技師', grade: 2, roleType: 'general', salaryMult: 0.86, isCustom: false },
      { id: 'pos_a1a', name: '主事補・研究員補', grade: 1, roleType: 'general', salaryMult: 0.76, isCustom: false }
    ]
  };

  // 16の行政需要分野 ＋ 各号列記の具体的な事務分掌条文（Point 5：生き物感の演出！）
  const DOMAINS = [
    {
      id: 'civil_reg',
      name: '戸籍・窓口サービス',
      shortName: '戸籍窓口',
      category: '市民・福祉',
      budgetGroup: 'welfare',
      color: '#3b82f6',
      baseDemand: 48,
      jobTypes: ['admin'],
      quals: ['gyosei', 'boki'],
      desc: '戸籍・住民票・印鑑証明・マイナンバー交付や窓口案内。不足すると住民の不満が直ちに高まる。',
      dutyClauses: [
        '戸籍、住民基本台帳及び印鑑登録の記載・記録並びに諸証明の交付に関すること。',
        '転入、転出、転居その他の住民異動届の審査及び受理に関すること。',
        '個人番号カード（マイナンバーカード）の交付及び公的個人認証サービスに関すること。',
        '旅券（パスポート）の申請受付、埋火葬許可及び総合窓口案内に関すること。'
      ]
    },
    {
      id: 'tax_rev',
      name: '税務・歳入徴収',
      shortName: '税務歳入',
      category: '総務・財政',
      budgetGroup: 'admin',
      color: '#eab308',
      baseDemand: 45,
      jobTypes: ['finance', 'admin'],
      quals: ['boki', 'zeirishi_sub'],
      desc: '課税調査・収納管理・滞納整理・交付税算定。充足率が高いほど自主財源（歳入）が増加する。',
      dutyClauses: [
        '個人・法人住民税、固定資産税その他の諸税の賦課及び課税調査に関すること。',
        '土地及び家屋の評価並びに固定資産課税台帳の縦覧・管理に関すること。',
        '税金の収納消込、口座振替及び納税証明書の発行に関すること。',
        '滞納処分の執行、納税相談及び地方交付税・譲与税の算定に関すること。'
      ]
    },
    {
      id: 'budget_fin',
      name: '予算・行財政管理',
      shortName: '予算行革',
      category: '総務・財政',
      budgetGroup: 'admin',
      color: '#f59e0b',
      baseDemand: 42,
      jobTypes: ['finance', 'admin'],
      quals: ['boki', 'zeirishi_sub'],
      desc: '予算編成・決算・財政計画・公有財産管理。充足すると庁舎・部局維持費の無駄を抑制する。',
      dutyClauses: [
        '当初予算及び補正予算の編成、査定並びに予算執行の統制に関すること。',
        '中長期財政計画の策定、起債（公債）の発行管理及び基金の運用に関すること。',
        '行政改革大綱の推進、事務事業評価及び補助金等の適正化に関すること。',
        '庁舎・公有財産の維持管理及び物品調達・工事請負契約の入札に関すること。'
      ]
    },
    {
      id: 'hr_labor',
      name: '人事・組織労務',
      shortName: '人事労務',
      category: '総務・財政',
      budgetGroup: 'admin',
      color: '#8b5cf6',
      baseDemand: 38,
      jobTypes: ['admin', 'finance'],
      quals: ['eisei', 'sharoushi'],
      desc: '職員任用・定員管理・給与支給・研修厚生。充足すると職員の疲労回復と採用力が向上する。',
      dutyClauses: [
        '職員の任免、分限、懲戒、服務及び人事評価並びに組織定数の管理に関すること。',
        '職員採用試験の企画実施及び人材育成基本方針・職員研修に関すること。',
        '給与、諸手当及び退職手当の支給並びに共済組合・福利厚生に関すること。',
        '安全衛生委員会、産業医面談及び長時間労働是正・公務災害補償に関すること。'
      ]
    },
    {
      id: 'legal_audit',
      name: '法務・文書・監査',
      shortName: '法務監査',
      category: '総務・財政',
      budgetGroup: 'admin',
      color: '#6366f1',
      baseDemand: 35,
      jobTypes: ['finance', 'admin'],
      quals: ['gyosei', 'houmu'],
      desc: '法令・条例審査、公文書管理、情報公開、内部監査。不祥事や訴訟リスクを抑える。',
      dutyClauses: [
        '条例、規則、政省令及び訓令案の法制審査並びに例規集の編さんに関すること。',
        '行政不服審査、訴訟・和解等の争訟事務及びコンプライアンス推進に関すること。',
        '公文書の収受、発送、保存及び情報公開請求・個人情報保護開示に関すること。',
        '定期財務監査、行政監査及び外部委託先の適正履行検査に関すること。'
      ]
    },
    {
      id: 'disaster',
      name: '防災・危機管理',
      shortName: '防災危機',
      category: '都市・防災',
      budgetGroup: 'public_works',
      color: '#ef4444',
      baseDemand: 38,
      jobTypes: ['civil', 'admin'],
      quals: ['bousai', 'gijutsushi'],
      desc: '地域防災計画・避難所運営・水防・国民保護。大規模災害発生時に需要が急膨張する。',
      dutyClauses: [
        '地域防災計画・業務継続計画（BCP）の策定及び災害対策本部の運営に関すること。',
        '避難指示等の発令判断、指定避難所の開設運営及び防災備蓄物資の管理に関すること。',
        '防災行政無線・緊急速報メールの運用及び自主防災組織・消防団との連携に関すること。',
        '国民保護措置、危機事案の情報集約及び広域緊急援助隊の受援調整に関すること。'
      ]
    },
    {
      id: 'infra_urban',
      name: '都市基盤・土木建築',
      shortName: '都市土木',
      category: '都市・防災',
      budgetGroup: 'public_works',
      color: '#f97316',
      baseDemand: 52,
      jobTypes: ['civil'],
      quals: ['kenchiku', 'gijutsushi', 'doboku'],
      desc: '道路・橋梁・河川・上下水道・建築住宅・都市計画。公共事業予算の配分と連動して出力が伸びる。',
      dutyClauses: [
        '道路、橋梁及びトンネルの新設改良工事並びに維持修繕パトロールに関すること。',
        '河川改修、砂防・治水施設の整備及び水防工法・占用許可に関すること。',
        '都市計画マスタープラン、土地区画整理及び市街地再開発事業に関すること。',
        '建築確認審査、公営住宅の建設管理及び上下水道管路の耐震更新に関すること。'
      ]
    },
    {
      id: 'env_sanitation',
      name: '環境・公害・衛生',
      shortName: '環境衛生',
      category: '都市・防災',
      budgetGroup: 'industry_dx',
      color: '#10b981',
      baseDemand: 40,
      jobTypes: ['civil', 'medical'],
      quals: ['kogai', 'eisei'],
      desc: '廃棄物収集・大気水質規制・公害防止・脱炭素推進。公害問題や猛暑衛生悪化時に急増。',
      dutyClauses: [
        '一般廃棄物・資源ごみの収集運搬計画及び清掃工場の運転管理に関すること。',
        '大気汚染、水質汚濁、騒音・振動及び悪臭に係る公害規制・立入検査に関すること。',
        '産業廃棄物処理業の許認可及び不法投棄の監視・行政指導に関すること。',
        '地球温暖化対策実行計画、再生可能エネルギー導入及び自然環境保全に関すること。'
      ]
    },
    {
      id: 'health_infect',
      name: '保健・感染症対策',
      shortName: '保健感染',
      category: '保健・医療',
      budgetGroup: 'welfare',
      color: '#14b8a6',
      baseDemand: 40,
      jobTypes: ['medical', 'welfare'],
      quals: ['hokenshi', 'ishi', 'kango'],
      desc: '感染症疫学調査・予防接種・健康増進・食品衛生。パンデミック発生時の最前線となる。',
      dutyClauses: [
        '一類〜五類感染症及び新型感染症の発生動向調査並びに積極的疫学調査に関すること。',
        '定期予防接種・臨時予防接種の実施体制整備及び副反応相談に関すること。',
        '特定健康診査、がん検診、母子保健及び精神保健福祉相談に関すること。',
        '飲食店等の食品衛生監視、生活衛生営業の許可及び狂犬病予防に関すること。'
      ]
    },
    {
      id: 'medical_hosp',
      name: '地域医療・病院政策',
      shortName: '地域医療',
      category: '保健・医療',
      budgetGroup: 'welfare',
      color: '#06b6d4',
      baseDemand: 42,
      jobTypes: ['medical', 'admin'],
      quals: ['ishi', 'hokenshi', 'kango'],
      desc: '地域医療構想・救急医療・公立病院・国保医療助成。高齢化や感染症流行と連動して増大。',
      dutyClauses: [
        '地域医療計画の推進、病床機能調整及び医師・看護師確保対策に関すること。',
        '休日夜間急患センター、二次・三次救急輪番制及びドクターヘリ連携に関すること。',
        '病院・診療所・薬局の開設許可並びに医療安全監視に関すること。',
        '国民健康保険・後期高齢者医療の給付管理及び子ども・重度医療費助成に関すること。'
      ]
    },
    {
      id: 'elder_welfare',
      name: '社会福祉・生活支援',
      shortName: '社会福祉',
      category: '市民・福祉',
      budgetGroup: 'welfare',
      color: '#ec4899',
      baseDemand: 45,
      jobTypes: ['welfare', 'medical'],
      quals: ['shakai_fukushi', 'care_mgr'],
      desc: '生活保護・母子/生活困窮支援・障害者福祉・介護保険・地域包括ケア。社会保障予算の手厚さとケースワーカー・専門職配置が鍵。',
      dutyClauses: [
        '生活保護の相談・決定・ケースワーク、母子/父子家庭援護及び生活困窮者自立支援に関すること。',
        '身体・知的・精神障害者手帳の交付及び障害福祉サービスの支給決定に関すること。',
        '介護保険の要介護認定審査、介護給付及び地域包括支援センターの運営に関すること。',
        '特別養護老人ホーム等の福祉基盤整備及び地域見守りネットワークに関すること。'
      ]
    },
    {
      id: 'child_edu',
      name: '子育て・教育支援',
      shortName: '子育教育',
      category: '市民・福祉',
      budgetGroup: 'welfare',
      color: '#f43f5e',
      baseDemand: 44,
      jobTypes: ['welfare', 'admin'],
      quals: ['hoiku', 'shakai_fukushi'],
      desc: '保育所・児童手当・児童相談・学校教育環境。人口急増期や待機児童問題で需要が高まる。',
      dutyClauses: [
        '認可保育所・認定こども園の入所調整、待機児童解消及び施設指導監査に関すること。',
        '児童手当・児童扶養手当の支給並びに児童虐待防止・家庭児童相談に関すること。',
        '放課後児童クラブ（学童保育）の運営及び青少年健全育成に関すること。',
        '公立小中学校の施設整備、教育課程支援及び学校給食・就学援助に関すること。'
      ]
    },
    {
      id: 'industry_tour',
      name: '産業・商工・観光',
      shortName: '商工観光',
      category: '産業・未来',
      budgetGroup: 'industry_dx',
      color: '#0ea5e9',
      baseDemand: 38,
      jobTypes: ['admin', 'finance'],
      quals: ['chusho', 'boki'],
      desc: '中小企業融資・企業誘致・観光プロモーション。充足すると地域の将来税収基盤が成長する。',
      dutyClauses: [
        '中小企業向けの制度融資、経営革新支援及び商店街活性化補助に関すること。',
        '工業団地の造成・企業誘致助成及びスタートアップ創業支援に関すること。',
        '観光資源の開発、イベント誘致及び国内外インバウンド広報に関すること。',
        '雇用対策、労働相談及び地場産品の販路開拓・物産振興に関すること。'
      ]
    },
    {
      id: 'agri_region',
      name: '農林水産・地域振興',
      shortName: '農林地域',
      category: '産業・未来',
      budgetGroup: 'industry_dx',
      color: '#84cc16',
      baseDemand: 34,
      jobTypes: ['civil', 'admin'],
      quals: ['doboku', 'bousai'],
      desc: '農業農村整備・林業水産振興・過疎対策・移住定住促進。地方圏の維持に不可欠。',
      dutyClauses: [
        '認定農業者・新規就農者の育成支援及び農地法に基づく転用許認可に関すること。',
        'ほ場整備、農業用用排水路・ため池の改修及び鳥獣被害対策に関すること。',
        '森林整備、治山林道事業及び漁港・水産資源の保護育成に関すること。',
        '過疎・中山間地域の振興、移住定住促進及び地域公共交通の維持に関すること。'
      ]
    },
    {
      id: 'pr_citizen',
      name: '広報・広聴・市民協働',
      shortName: '広報広聴',
      category: '市民・福祉',
      budgetGroup: 'admin',
      color: '#a855f7',
      baseDemand: 30,
      jobTypes: ['admin', 'it'],
      quals: ['gyosei', 'it_pass'],
      desc: '記者クラブ対応・広報紙・苦情広聴・市民参画。充足率が高いと世間の不満蓄積を緩和する。',
      dutyClauses: [
        '首長定例記者会見、報道発表（プレスリリース）及び広報紙・公式SNS編集に関すること。',
        '住民からの陳情・要望・苦情広聴の受付及び関係部局への処理照会に関すること。',
        'パブリックコメント（意見公募手続）及び審議会等の市民公募に関すること。',
        '町内会・自治会、NPO法人との協働事業及び男女共同参画・国際交流に関すること。'
      ]
    },
    {
      id: 'digital_dx',
      name: '情報システム・DX',
      shortName: '情報DX',
      category: '産業・未来',
      budgetGroup: 'industry_dx',
      color: '#2563eb',
      baseDemand: 32,
      jobTypes: ['it'],
      quals: ['ap_info', 'it_pass'],
      desc: '基幹系システム標準化・オンライン手続・情報セキュリティ。充足すると全庁の事務効率が上昇。',
      dutyClauses: [
        '基幹系業務システムの運用保守、ガバメントクラウド移行及び標準化対応に関すること。',
        '行政手続のオンライン化、書かない窓口及び業務プロセス改革（BPR）に関すること。',
        '庁内ネットワーク基盤、業務用端末の整備及び生成AI・RPA利活用に関すること。',
        '情報セキュリティポリシーの運用、CSIRT監視及びサイバー攻撃対策に関すること。'
      ]
    },
    {
      id: 'general_affairs',
      name: '庶務・契約・経理',
      shortName: '庶務経理',
      category: '総務・財政',
      budgetGroup: 'admin',
      color: '#64748b',
      baseDemand: 36,
      jobTypes: ['admin', 'finance'],
      quals: ['boki', 'gyosei'],
      desc: '各部署の事業遂行に伴う庶務・物品調達・入札契約・出納経理。管理部門へ集中管理すれば効率化（+18%）、事業部局へ分散配置すれば現場出力を底上げ（+7%）。不足すると全庁の執行が滞る。',
      dutyClauses: [
        '各課・現場の庶務、旅費・消耗品調達、文書収受及び庁舎・車両の維持管理に関すること。',
        '工事請負・業務委託・物品購入の入札執行、予定価格管理及び契約締結に関すること。',
        '支出負担行為の確認、請求書審査、出納会計及び決算書類の作成に関すること。',
        '全庁の庶務集中管理（シェアードサービス）又は部局内事務支援の連絡調整に関すること。'
      ]
    }
  ];

  const DOMAIN_MAP = {};
  DOMAINS.forEach((d) => {
    DOMAIN_MAP[d.id] = d;
  });

  // 時代定義（高度成長期は公共事業比重が高く、令和は福祉・DX比重が高い）
  const ERAS = [
    {
      id: 'showa_growth', startYear: 1960, endYear: 1979,
      name: '高度経済成長・インフラ整備期',
      summary: '人口急増と都市化が進み、道路・上下水道・窓口戸籍・公害対策の需要が急拡大する時代。',
      recruitmentEase: 1.15,
      multipliers: { civil_reg: 1.25, infra_urban: 1.45, env_sanitation: 1.20, child_edu: 1.25, elder_welfare: 0.65, digital_dx: 0.45, health_infect: 0.90, industry_tour: 1.15, agri_region: 1.20 }
    },
    {
      id: 'showa_bubble', startYear: 1980, endYear: 1994,
      name: '安定成長・行革・都市開発期',
      summary: '大規模開発や商工振興が活発化する一方、行政改革（定員抑制）の要請が強まりOA化が始まる時代。',
      recruitmentEase: 1.0,
      multipliers: { civil_reg: 1.10, budget_fin: 1.20, infra_urban: 1.30, industry_tour: 1.30, env_sanitation: 1.10, elder_welfare: 0.85, digital_dx: 0.75 }
    },
    {
      id: 'heisei_reform', startYear: 1995, endYear: 2009,
      name: '地方分権・情報公開・介護創設期',
      summary: '地方分権と情報公開が進み、介護保険などの高齢者福祉・防災危機管理・庁内IT化の重要性が急上昇する時代。',
      recruitmentEase: 1.05,
      multipliers: { legal_audit: 1.20, disaster: 1.25, elder_welfare: 1.25, medical_hosp: 1.15, digital_dx: 1.10, pr_citizen: 1.15, infra_urban: 1.0 }
    },
    {
      id: 'heisei_late', startYear: 2010, endYear: 2023,
      name: '少子高齢化・激甚災害・感染症対応期',
      summary: '高齢化による医療福祉需要の増大、待機児童対策、頻発する自然災害や感染症危機への機動的な改編が問われる時代。',
      recruitmentEase: 0.92,
      multipliers: { elder_welfare: 1.45, medical_hosp: 1.35, health_infect: 1.30, child_edu: 1.25, disaster: 1.35, budget_fin: 1.20, digital_dx: 1.30, civil_reg: 0.95 }
    },
    {
      id: 'reiwa_dx', startYear: 2024, endYear: 2039,
      name: '令和DX・複合危機・人材争奪期',
      summary: '生産年齢人口の減少で採用難が進む中、基幹システム標準化・DX、感染症・防災、インフラ老朽化対策の両立が求められる現代。',
      recruitmentEase: 0.84,
      multipliers: { digital_dx: 1.65, elder_welfare: 1.50, medical_hosp: 1.38, health_infect: 1.25, disaster: 1.38, infra_urban: 1.25, hr_labor: 1.22, civil_reg: 0.90 }
    },
    {
      id: 'near_future', startYear: 2040, endYear: 2100,
      name: '超高齢ピーク・スマート自律行政期',
      summary: 'AI・オンライン行政の普及で定型窓口が減る一方、超高齢医療福祉、インフラ集約再編、高度な危機管理に真価が試される近未来。',
      recruitmentEase: 0.76,
      multipliers: { digital_dx: 1.90, elder_welfare: 1.72, medical_hosp: 1.55, disaster: 1.48, infra_urban: 1.35, legal_audit: 1.30, civil_reg: 0.72 }
    }
  ];

  function getEraForYear(year) {
    for (let i = 0; i < ERAS.length; i++) {
      if (year >= ERAS[i].startYear && year <= ERAS[i].endYear) return ERAS[i];
    }
    return ERAS[ERAS.length - 1];
  }

  const START_SCENARIOS = [
    { year: 2025, title: '2025年（令和7年）現代スタート', badge: 'おすすめ・現代日本風', desc: '自治体DX、感染症・豪雨災害、少子高齢化、若手離職対策など現代のリアル課題に挑みます。' },
    { year: 1995, title: '1995年（平成7年）分権・変革期スタート', badge: '中長期・平成〜令和', desc: '介護保険創設、危機管理強化、庁内LAN導入から令和DXまで30年超の変遷を体験します。' },
    { year: 1965, title: '1965年（昭和40年）高度成長〜通史スタート', badge: '大河モード・昭和〜令和', desc: '公共事業ラッシュと公害問題からバブル、行革、少子高齢化まで半世紀超の組織史を築きます。' }
  ];

  // 基本6系統職種（後方互換用ベースグループ）
  const JOB_TYPES = [
    { id: 'admin', name: '一般行政職', clearLabel: '職種:一般行政', color: '#2563eb', baseGroup: 'admin', isGranular: false, marketScarcity: 1.0, domains: ['civil_reg', 'hr_labor', 'pr_citizen', 'general_affairs', 'industry_tour', 'tax_rev', 'budget_fin', 'legal_audit', 'disaster', 'child_edu', 'agri_region'], desc: '企画・総務・窓口・予算・調整など行政全般の基幹を担う一般事務職。' },
    { id: 'finance', name: '財務・法務専門職', clearLabel: '職種:財務法務', color: '#ca8a04', baseGroup: 'finance', isGranular: false, marketScarcity: 1.25, domains: ['tax_rev', 'budget_fin', 'legal_audit', 'general_affairs', 'industry_tour'], desc: '税務・会計・法制・監査を横断担当する統合専門職。' },
    { id: 'civil', name: '土木・建築技術職', clearLabel: '職種:土木建築', color: '#ea580c', baseGroup: 'civil', isGranular: false, marketScarcity: 1.48, domains: ['infra_urban', 'disaster', 'env_sanitation', 'agri_region'], desc: 'インフラ整備・建築・防災・農村整備を担う総合技術職。' },
    { id: 'medical', name: '保健・医療技術職', clearLabel: '職種:保健医療', color: '#0d9488', baseGroup: 'medical', isGranular: false, marketScarcity: 1.52, domains: ['health_infect', 'medical_hosp', 'env_sanitation'], desc: '公衆衛生・感染症・地域医療を担う保健医療系統合職。' },
    { id: 'welfare', name: '社会福祉・心理職', clearLabel: '職種:福祉心理', color: '#db2777', baseGroup: 'welfare', isGranular: false, marketScarcity: 1.32, domains: ['elder_welfare', 'child_edu', 'health_infect'], desc: '生活保護・障害・介護・児童福祉を担う福祉系統合職。' },
    { id: 'it', name: '情報・デジタル職', clearLabel: '職種:情報DX', color: '#4f46e5', baseGroup: 'it', isGranular: true, marketScarcity: 1.85, domains: ['digital_dx', 'pr_citizen'], desc: 'システム標準化・セキュリティ・DX推進を担うIT専門職（民間との獲得競争が最も激しい）。' }
  ];

  // v1.3 細分化専門職カタログ（省庁・県・市・公社ごとに細分化や設置有無を自由に選択可能！）
  const SPECIALIST_JOB_CATALOG = [
    { id: 'tax_spec', name: '税務・財務専門官', clearLabel: '職種:税務財務', color: '#b45309', baseGroup: 'finance', isGranular: true, marketScarcity: 1.28, domains: ['tax_rev', 'budget_fin', 'general_affairs'], desc: '国税・地方税調査、予算査定、公会計監査に特化した財務専門官。' },
    { id: 'legal_spec', name: '法務・法制専門職', clearLabel: '職種:法務法制', color: '#6366f1', baseGroup: 'finance', isGranular: true, marketScarcity: 1.42, domains: ['legal_audit', 'hr_labor'], desc: '法令・条例審査、争訟、行政監察に特化した法制専門職。' },
    { id: 'civil_eng', name: '土木職（土木技師）', clearLabel: '職種:土木技師', color: '#ea580c', baseGroup: 'civil', isGranular: true, marketScarcity: 1.58, domains: ['infra_urban', 'disaster'], desc: '道路・橋梁・河川・上下水道・災害復旧を担う土木技術職。' },
    { id: 'arch_eng', name: '建築職（建築技師）', clearLabel: '職種:建築技師', color: '#d97706', baseGroup: 'civil', isGranular: true, marketScarcity: 1.62, domains: ['infra_urban'], desc: '建築確認審査・公共施設営繕・都市計画を担う建築技術職。' },
    { id: 'agri_eng', name: '農林水産技術職', clearLabel: '職種:農林水産', color: '#65a30d', baseGroup: 'civil', isGranular: true, marketScarcity: 1.30, domains: ['agri_region', 'env_sanitation'], desc: '農業土木・林業普及・水産振興を担う農林水産系技術職。' },
    { id: 'env_eng', name: '環境・化学技術職', clearLabel: '職種:環境化学', color: '#059669', baseGroup: 'civil', isGranular: true, marketScarcity: 1.38, domains: ['env_sanitation', 'health_infect'], desc: '公害検査・水質大気分析・廃棄物・脱炭素を担う理化学技術職。' },
    { id: 'health_nurse', name: '保健師・看護師', clearLabel: '職種:保健師等', color: '#0d9488', baseGroup: 'medical', isGranular: true, marketScarcity: 1.48, domains: ['health_infect', 'medical_hosp', 'elder_welfare'], desc: '保健所・母子保健・感染症疫学・地域看護の最前線を担う専門職。' },
    { id: 'doctor_vet', name: '医師・獣医師・薬剤師', clearLabel: '職種:医系技官', color: '#0891b2', baseGroup: 'medical', isGranular: true, marketScarcity: 1.95, domains: ['medical_hosp', 'health_infect', 'env_sanitation'], desc: '公衆衛生医・食品衛生監視（獣医師）・薬事監視を担う高度医系専門職。' },
    { id: 'social_worker', name: '社会福祉職（CW）', clearLabel: '職種:社会福祉', color: '#db2777', baseGroup: 'welfare', isGranular: true, marketScarcity: 1.34, domains: ['elder_welfare', 'child_edu'], desc: '生活保護ケースワーク・障害福祉・母子自立支援を担う社会福祉専門職。' },
    { id: 'childcare_psych', name: '保育士・児童心理職', clearLabel: '職種:保育心理', color: '#f43f5e', baseGroup: 'welfare', isGranular: true, marketScarcity: 1.44, domains: ['child_edu', 'elder_welfare'], desc: '公立保育・児童相談・発達心理支援を担う児童専門職。' }
  ];

  const ALL_JOB_TYPES = JOB_TYPES.concat(SPECIALIST_JOB_CATALOG);

  // 系統ごとの「統合型 vs 細分化型」定義（省庁・自治体ごとに切替可能）
  const JOB_TYPE_FAMILIES = [
    { id: 'finance', label: '財務・法務系', combinedId: 'finance', granularIds: ['tax_spec', 'legal_spec'], note: '設置なしの場合は一般行政職が担当します' },
    { id: 'civil', label: '土木・建築・農林・環境系', combinedId: 'civil', granularIds: ['civil_eng', 'arch_eng', 'agri_eng', 'env_eng'], note: '市町村等では統合型または土木・建築のみ設置が一般的です' },
    { id: 'medical', label: '保健・医療系', combinedId: 'medical', granularIds: ['health_nurse', 'doctor_vet'], note: '保健所を持たない組織では医師・獣医師を置かない構成も可能です' },
    { id: 'welfare', label: '社会福祉・保育心理系', combinedId: 'welfare', granularIds: ['social_worker', 'childcare_psych'], note: '福祉事務所・児相の体制に応じて細分化できます' },
    { id: 'it', label: '情報・デジタル系', combinedId: 'it', granularIds: ['it'], note: 'DX専門枠の設置有無を切り替えられます' }
  ];

  // 機関階層ごとの初期専門職プリセット（リアリティある細分化・有無の差異！）
  const DEFAULT_ORG_JOB_PRESETS = {
    ministry: ['admin', 'tax_spec', 'legal_spec', 'civil_eng', 'arch_eng', 'agri_eng', 'env_eng', 'doctor_vet', 'social_worker', 'it'],
    prefecture: ['admin', 'finance', 'civil_eng', 'arch_eng', 'agri_eng', 'env_eng', 'health_nurse', 'doctor_vet', 'social_worker', 'it'],
    municipality: ['admin', 'civil_eng', 'arch_eng', 'health_nurse', 'social_worker', 'childcare_psych', 'it'],
    agency: ['admin', 'finance', 'civil', 'health_nurse', 'it']
  };

  const JOB_TYPE_MAP = {};
  ALL_JOB_TYPES.forEach((j) => {
    JOB_TYPE_MAP[j.id] = j;
  });

  function getJobBaseGroup(jobId, org) {
    if (JOB_TYPE_MAP[jobId]) return JOB_TYPE_MAP[jobId].baseGroup || jobId;
    if (org && Array.isArray(org.customJobTypes)) {
      const custom = org.customJobTypes.find((c) => c.id === jobId);
      if (custom) return custom.baseGroup || 'admin';
    }
    return 'admin';
  }

  function getJobTypeInfo(jobId, org) {
    if (JOB_TYPE_MAP[jobId]) return JOB_TYPE_MAP[jobId];
    if (org && Array.isArray(org.customJobTypes)) {
      const custom = org.customJobTypes.find((c) => c.id === jobId);
      if (custom) return custom;
    }
    return JOB_TYPE_MAP.admin;
  }

  const QUALIFICATIONS = [
    { id: 'gyosei', name: '行政書士資格', jobTypes: ['admin', 'finance'] },
    { id: 'boki', name: '日商簿記1級', jobTypes: ['finance', 'admin'] },
    { id: 'zeirishi_sub', name: '税理士試験科目合格', jobTypes: ['finance'] },
    { id: 'sharoushi', name: '社会保険労務士', jobTypes: ['admin', 'finance'] },
    { id: 'eisei', name: '第一種衛生管理者', jobTypes: ['admin', 'medical'] },
    { id: 'houmu', name: '法科大学院修了・法務1級', jobTypes: ['finance', 'admin'] },
    { id: 'bousai', name: '防災士・危機管理士', jobTypes: ['civil', 'admin'] },
    { id: 'gijutsushi', name: '技術士（建設部門）', jobTypes: ['civil'] },
    { id: 'kenchiku', name: '一級建築士', jobTypes: ['civil'] },
    { id: 'doboku', name: '1級土木施工管理技士', jobTypes: ['civil'] },
    { id: 'kogai', name: '公害防止管理者（水質・大気）', jobTypes: ['civil', 'medical'] },
    { id: 'ishi', name: '医師免許（公衆衛生医）', jobTypes: ['medical'] },
    { id: 'hokenshi', name: '保健師免許', jobTypes: ['medical', 'welfare'] },
    { id: 'kango', name: '看護師免許', jobTypes: ['medical'] },
    { id: 'shakai_fukushi', name: '社会福祉士', jobTypes: ['welfare'] },
    { id: 'care_mgr', name: '介護支援専門員（ケアマネ）', jobTypes: ['welfare', 'medical'] },
    { id: 'hoiku', name: '保育士資格', jobTypes: ['welfare'] },
    { id: 'chusho', name: '中小企業診断士', jobTypes: ['admin', 'finance'] },
    { id: 'ap_info', name: '応用情報技術者', jobTypes: ['it'] },
    { id: 'it_pass', name: '情報処理安全確保支援士', jobTypes: ['it', 'admin'] }
  ];

  const QUAL_MAP = {};
  QUALIFICATIONS.forEach((q) => {
    QUAL_MAP[q.id] = q;
  });

  // 大増量：全国モデル115校以上の学歴マスター（採用区分：上級=大卒・院卒 / 中級=短大・高専・専門 / 初級=高卒 に完全連動！）
  const SCHOOLS_BY_EXAM = {
    upper: {
      admin: [
        '国立東京帝国記念大学 法学部第1類（公法）卒', '国立京都洛北大学 法学部政治学科卒', '国立東北青葉大学 法学部卒',
        '国立九州筑紫大学 法学部卒', '国立北海道楡陵大学 法学部卒', '国立名古屋名城大学 法学部卒',
        '国立大阪浪速大学 法学部国際公共政策学科卒', '国立一橋商科大学 社会学部卒', '国立神戸六甲大学 法学部卒',
        '国立筑波総合大学 社会・国際学群卒', '国立千葉総武大学 法政経学部卒', '国立岡山吉備大学 法学部卒',
        '国立広島安芸大学 法学部卒', '国立金沢兼六大学 人間社会学域法学類卒', '国立新潟越後大学 法学部卒',
        '国立熊本肥後大学 法学部卒', '公立東京都立大学 法学部政治学コース卒', '公立大阪市立総合大学 法学部卒',
        '公立横浜市立大学 国際教養学部卒', '私立早稲田館大学 政治経済学部政治学科卒', '私立慶應義塾院大学 法学部政治学科卒',
        '私立中央法科大学 法学部法律学科卒', '私立明治駿河台大学 政治経済学部卒', '私立上智紀尾井大学 法学部卒',
        '私立同志社今出川大学 政策学部卒', '私立関西千里大学 法学部卒', '私立立命館衣笠大学 政策科学部卒',
        '私立学習院目白大学 法学部政治学科卒', '私立青山渋谷大学 総合文化政策学部卒', '私立立教池袋大学 法学部卒',
        '私立南山八事大学 総合政策学部卒', '私立西南百道大学 法学部卒', '国立東京帝国記念大学大学院 公共政策学教育部修了'
      ],
      finance: [
        '国立一橋商科大学 経済学部卒', '国立東京帝国記念大学 経済学部経済学科卒', '国立京都洛北大学 経済学部卒',
        '国立神戸六甲大学 経営学部卒', '国立大阪浪速大学 経済学部卒', '国立東北青葉大学 経済学部卒',
        '国立横浜国立商大 経済学部卒', '国立滋賀彦根大学 経済学部財政学科卒', '国立小樽商科大学 商学部卒',
        '公立兵庫県立大学 経済学部卒', '公立名古屋市立大学 経済学部卒', '私立慶應義塾院大学 経済学部卒',
        '私立早稲田館大学 商学部卒', '私立中央法科大学 商学部会計学科卒', '私立明治駿河台大学 商学部卒',
        '私立関西学院西宮大学 経済学部卒', '私立法政市ヶ谷大学 経済学部卒', '私立東洋白山大学 経済学部卒',
        '私立駒澤深沢大学 経済学部卒', '私立専修神田大学 商学部会計学科卒', '国立一橋商科大学大学院 国際企業戦略修了'
      ],
      civil: [
        '国立東京工業科学大学 環境・社会理工学院卒', '国立東京帝国記念大学 工学部社会基盤学科卒',
        '国立京都洛北大学 工学部地球工学科卒', '国立東北青葉大学 工学部土木環境工学科卒',
        '国立九州筑紫大学 工学部土木都市工学科卒', '国立北海道楡陵大学 工学部環境社会工学科卒',
        '国立名古屋名城大学 工学部環境土木・建築学科卒', '国立室蘭工業大学 創造工学科都市環境コース卒',
        '国立長岡技術科学大学大学院 建設工学専攻修了', '国立岐阜長良大学 工学部社会基盤工学科卒',
        '国立山口常盤大学 工学部感性デザイン・建築学科卒', '公立東京都立大学 都市環境学部都市基盤環境学科卒',
        '私立早稲田館大学 創造理工学部社会環境工学科卒', '私立東京理科神楽坂大学 理工学部土木工学科卒',
        '私立芝浦豊洲工業大学 建築学部都市デザイン学科卒', '私立日本駿河理工大学 理工学部土木工学科卒',
        '私立東京都市世田谷大学 建築都市デザイン学部卒', '私立近畿東大阪大学 建築学部卒', '私立福岡七隈大学 工学部社会デザイン工学科卒'
      ],
      medical: [
        '国立東京医科歯科総合大学 医学部医学科卒', '国立東北青葉大学 医学部保健学科卒',
        '国立千葉総武大学 看護学部卒', '国立金沢兼六大学 医薬保健学域保健学類卒',
        '国立長崎出島大学 医学部公衆衛生学専攻卒', '国立岡山吉備大学 医学部保健学科卒',
        '公立神奈川県立保健福祉大学 保健福祉学部看護学科卒', '公立札幌医科大学 保健医療学部卒',
        '公立福岡県立大学 看護学部卒', '私立自治地域医科大学 医学部医学科卒',
        '私立北里相模原大学 医療衛生学部公衆衛生学科卒', '私立聖路加築地国際大学 看護学部卒',
        '私立東京薬科八王子大学 薬学部衛生薬学科卒'
      ],
      welfare: [
        '日本社会事業清瀬大学 社会福祉学部福祉計画学科卒', '国立筑波総合大学 人間学群心理学類卒',
        '国立お茶の水文京大学 生活科学部人間生活学科卒', '公立大阪府立総合大学 地域保健学域教育福祉学類卒',
        '公立埼玉県立大学 保健医療福祉学部社会福祉子ども学科卒', '公立長野県立大学 健康発達学部こども学科卒',
        '私立東洋白山大学 福祉社会デザイン学部社会福祉学科卒', '私立日本福祉美浜大学 社会福祉学部卒',
        '私立東北福祉仙台大学 総合福祉学部社会福祉学科卒', '私立淑徳千葉大学 総合福祉学部卒',
        '私立同志社今出川大学 社会学部社会福祉学科卒', '私立ルーテル三鷹学院大学 総合人間学部社会福祉学科卒'
      ],
      it: [
        '国立電気通信調布大学 情報理工学域卒', '国立筑波総合大学 情報学群情報科学類卒',
        '国立東京工業科学大学 情報理工学院卒', '国立九州工業飯塚大学 情報工学部知能情報工学科卒',
        '国立奈良先端科学技術大学院大学 情報科学領域修了', '国立会津コンピュータ大学 コンピュータ理工学部卒',
        '公立公立はこだて未来大学 システム情報科学部卒', '私立慶應義塾院大学 環境情報学部（SFC）卒',
        '私立早稲田館大学 基幹理工学部情報理工学科卒', '私立東京理科神楽坂大学 工学部情報工学科卒',
        '私立芝浦豊洲工業大学 システム理工学部電子情報システム学科卒', '私立東京電機北千住大学 システムデザイン工学部卒'
      ]
    },
    middle: {
      admin: ['公立ひばり短期大学 現代ビジネス・行政実務科卒', '私立青山女子短期大学 現代教養学科卒', '中央法律行政専門学校 公務員上級・行政学科卒', '大原公務員法科専門学校 行政実務コース卒'],
      finance: ['私立商科短期大学 経営会計科卒', '東京会計法律専門学校 税務会計学科卒', '県立経理専門学校 財務情報科卒'],
      civil: ['国立仙台高等専門学校 建築デザインコース卒', '国立明石高等専門学校 都市システム工学科卒', '国立呉高等専門学校 環境都市工学科卒', '中央工科デザイン専門学校 土木測量科卒'],
      medical: ['県立総合衛生学院 保健看護学科卒', '市立看護医療専門学校 第一看護学科卒', '国立病院機構付属看護学校 専門課程卒'],
      welfare: ['公立ひばり短期大学 幼児教育・保育科卒', '県立保育福祉専門学校 社会福祉専攻科卒', '白梅保育福祉短期大学 保育科卒'],
      it: ['国立木更津高等専門学校 情報工学科卒', '国立久留米高等専門学校 制御情報工学科卒', 'HAL先端情報処理専門学校 高度情報処理学科卒', '神戸電子情報専門学校 ソフトウエア開発学科卒']
    },
    lower: {
      admin: ['県立第一高等学校 普通科卒', '県立青葉中央高等学校 普通科文理コース卒', '県立ひばりヶ丘東高等学校 普通科卒', '市立橘高等学校 総合学科卒', '県立桜ヶ丘高等学校 普通科卒'],
      finance: ['県立第一商業高等学校 会計ビジネス科卒', '市立商業高等学校 情報経理科卒', '県立中央商業高等学校 総合ビジネス科卒'],
      civil: ['県立工業高等学校 土木工学科卒', '県立総合工科高等学校 建築システム科卒', '県立農林高等学校 農業土木科卒'],
      medical: ['県立衛生看護高等学校 衛生看護科卒', '県立南高等学校 医療福祉コース卒'],
      welfare: ['県立福祉高等学校 福祉教養科卒', '市立総合高等学校 保育福祉系列卒'],
      it: ['県立情報科学高等学校 情報システム科卒', '県立工業高等学校 電子情報科卒', '市立科学技術高等学校 情報工学科卒']
    }
  };

  // 大増量：苗字マスター（漢字・かな・ローマ字ペア 180種超）
  const SURNAME_ENTRIES = [
    ['佐藤','さとう','Sato'],['鈴木','すずき','Suzuki'],['高橋','たかはし','Takahashi'],['田中','たなか','Tanaka'],
    ['伊藤','いとう','Ito'],['渡辺','わたなべ','Watanabe'],['山本','やまもと','Yamamoto'],['中村','なかむら','Nakamura'],
    ['小林','こばやし','Kobayashi'],['加藤','かとう','Kato'],['吉田','よしだ','Yoshida'],['山田','やまだ','Yamada'],
    ['佐々木','ささき','Sasaki'],['山口','やまぐち','Yamaguchi'],['松本','まつもと','Matsumoto'],['井上','いのうえ','Inoue'],
    ['木村','きむら','Kimura'],['林','はやし','Hayashi'],['斎藤','さいとう','Saito'],['清水','しみず','Shimizu'],
    ['山崎','やまざき','Yamazaki'],['森','もり','Mori'],['池田','いけだ','Ikeda'],['橋本','はしもと','Hashimoto'],
    ['阿部','あべ','Abe'],['石川','いしかわ','Ishikawa'],['山下','やました','Yamashita'],['中島','なかじま','Nakajima'],
    ['石井','いしい','Ishii'],['小川','おがわ','Ogawa'],['前田','まえだ','Maeda'],['岡田','おかだ','Okada'],
    ['長谷川','はせがわ','Hasegawa'],['藤田','ふじた','Fujita'],['後藤','ごとう','Goto'],['近藤','こんどう','Kondo'],
    ['村上','むらかみ','Murakami'],['遠藤','えんどう','Endo'],['青木','あおき','Aoki'],['坂本','さかもと','Sakamoto'],
    ['福田','ふくだ','Fukuda'],['太田','おおた','Ota'],['西村','にしむら','Nishimura'],['藤井','ふじい','Fujii'],
    ['岡本','おかもと','Okamoto'],['松田','まつだ','Matsuda'],['中川','なかがわ','Nakagawa'],['中野','なかの','Nakano'],
    ['原田','はらだ','Harada'],['小野','おの','Ono'],['田村','たむら','Tamura'],['竹内','たけうち','Takeuchi'],
    ['金子','かねこ','Kaneko'],['和田','わだ','Wada'],['中山','なかやま','Nakayama'],['石田','いしだ','Ishida'],
    ['上田','うえだ','Ueda'],['森田','もりた','Morita'],['柴田','しばた','Shibata'],['酒井','さかい','Sakai'],
    ['工藤','くどう','Kudo'],['横山','よこやま','Yokoyama'],['宮崎','みやざき','Miyazaki'],['宮本','みやもと','Miyamoto'],
    ['内田','うちだ','Uchida'],['高木','たかぎ','Takagi'],['安藤','あんどう','Ando'],['谷口','たにぐち','Taniguchi'],
    ['大野','おおの','Ono'],['丸山','まるやま','Maruyama'],['今井','いまい','Imai'],['河野','こうの','Kono'],
    ['藤本','ふじもと','Fujimoto'],['村田','むらた','Murata'],['武田','たけだ','Takeda'],['上野','うえの','Ueno'],
    ['杉山','すぎやま','Sugiyama'],['増田','ますだ','Masuda'],['小山','こやま','Koyama'],['大塚','おおつか','Otsuka'],
    ['平野','ひらの','Hirano'],['菅原','すがわら','Sugawara'],['久保','くぼ','Kubo'],['松井','まつい','Matsui'],
    ['千葉','ちば','Chiba'],['岩崎','いわさき','Iwasaki'],['桜井','さくらい','Sakurai'],['木下','きのした','Kinoshita'],
    ['野口','のぐち','Noguchi'],['松尾','まつお','Matsuo'],['菊池','きくち','Kikuchi'],['野村','のむら','Nomura'],
    ['新井','あらい','Arai'],['渡部','わたべ','Watabe'],['佐野','さの','Sano'],['杉本','すぎもと','Sugimoto'],
    ['大西','おおにし','Onishi'],['古川','ふるかわ','Furukawa'],['浜田','はまだ','Hamada'],['市川','いちかわ','Ichikawa'],
    ['小松','こまつ','Komatsu'],['高野','たかの','Takano'],['水野','みずの','Mizuno'],['吉川','よしかわ','Yoshikawa'],
    ['山内','やまうち','Yamauchi'],['西田','にしだ','Nishida'],['北村','きたむら','Kitamura'],['五十嵐','いがらし','Igarashi'],
    ['安田','やすだ','Yasuda'],['中田','なかた','Nakata'],['川口','かわぐち','Kawaguchi'],['平田','ひらた','Hirata'],
    ['川崎','かわさき','Kawasaki'],['飯田','いいだ','Iida'],['吉岡','よしおか','Yoshioka'],['本田','ほんだ','Honda'],
    ['沢田','さわだ','Sawada'],['辻','つじ','Tsuji'],['関','せき','Seki'],['土屋','つちや','Tsuchiya'],
    ['樋口','ひぐち','Higuchi'],['永井','ながい','Nagai'],['田口','たぐち','Taguchi'],['山中','やまなか','Yamanaka'],
    ['黒田','くろだ','Kuroda'],['秋山','あきやま','Akiyama'],['細川','ほそかわ','Hosokawa'],['榊原','さかきばら','Sakakibara'],
    ['伊達','だて','Date'],['宇都宮','うつのみや','Utsunomiya'],['二階堂','にかいどう','Nikaido'],['柳田','やなぎだ','Yanagida'],
    ['穂積','ほづみ','Hozumi'],['宗像','むなかた','Munakata'],['小早川','こばやかわ','Kobayakawa'],['清原','きよはら','Kiyohara'],
    ['鍋島','なべしま','Nabeshima'],['島津','しまづ','Shimazu'],['真田','さなだ','Sanada'],['立花','たちばな','Tachibana'],
    ['白石','しらいし','Shiraishi'],['黒木','くろき','Kuroki'],['神谷','かみや','Kamiya'],['望月','もちづき','Mochizuki'],
    ['服部','はっとり','Hattori'],['片山','かたやま','Katayama'],['松岡','まつおか','Matsuoka'],['小嶋','こじま','Kojima'],
    ['桐山','きりやま','Kiriyama'],['椎名','しいな','Shiina'],['相沢','あいざわ','Aizawa'],['篠原','しのはら','Shinohara'],
    ['朝倉','あさくら','Asakura'],['成瀬','なるせ','Naruse'],['氷室','ひむろ','Himuro'],['芳賀','はが','Haga'],
    ['大久保','おおくぼ','Okubo'],['熊谷','くまがい','Kumagai'],['内藤','ないとう','Naito'],['松原','まつばら','Matsubara'],
    ['堀内','ほりうち','Horiuchi'],['広瀬','ひろせ','Hirose'],['石黒','いしぐろ','Ishiguro'],['黒沢','くろさわ','Kurosawa']
  ];

  // 世代別（ベテラン世代・中堅世代・若手世代）の名前マスター（漢字・かな・ローマ字）
  const GIVEN_NAME_POOLS = {
    senior: [
      ['憲一','けんいち','Kenichi'],['勝彦','かつひこ','Katsuhiko'],['正雄','まさお','Masao'],['茂','しげる','Shigeru'],
      ['隆司','たかし','Takashi'],['義弘','よしひろ','Yoshihiro'],['博','ひろし','Hiroshi'],['浩一','こういち','Koichi'],
      ['誠一','せいいち','Seiichi'],['忠男','ただお','Tadao'],['敏夫','としお','Toshio'],['和夫','かずお','Kazuo'],
      ['幸雄','ゆきお','Yukio'],['光男','みつお','Mitsuo'],['信行','のぶゆき','Nobuyuki'],['清','きよし','Kiyoshi'],
      ['正治','まさはる','Masaharu'],['秀夫','ひでお','Hideo'],['康夫','やすお','Yasuo'],['泰弘','やすひろ','Yasuhiro'],
      ['洋子','ようこ','Yoko'],['久美子','くみこ','Kumiko'],['恵子','けいこ','Keiko'],['京子','きょうこ','Kyoko'],
      ['幸子','さちこ','Sachiko'],['裕子','ゆうこ','Yuko'],['明美','あけみ','Akemi'],['由美子','ゆみこ','Yumiko'],
      ['和子','かずこ','Kazuko'],['節子','せつこ','Setsuko'],['悦子','えつこ','Etsuko'],['典子','のりこ','Noriko']
    ],
    mid: [
      ['健太','けんた','Kenta'],['大輔','だいすけ','Daisuke'],['拓也','たくや','Takuya'],['直樹','なおき','Naoki'],
      ['和也','かずや','Kazuya'],['達也','たつや','Tatsuya'],['哲也','てつや','Tetsuya'],['慎一','しんいち','Shinichi'],
      ['正樹','まさき','Masaki'],['圭介','けいすけ','Keisuke'],['康平','こうへい','Kohei'],['智也','ともや','Tomoya'],
      ['淳','じゅん','Jun'],['博之','ひろゆき','Hiroyuki'],['雅彦','まさひこ','Masahiko'],['秀樹','ひでき','Hideki'],
      ['聡','さとし','Satoshi'],['剛','つよし','Tsuyoshi'],['亮','りょう','Ryo'],['雄一','ゆういち','Yuichi'],
      ['美咲','みさき','Misaki'],['麻衣','まい','Mai'],['沙織','さおり','Saori'],['由美','ゆみ','Yumi'],
      ['陽子','ようこ','Yoko'],['智子','ともこ','Tomoko'],['真由美','まゆみ','Mayumi'],['美穂','みほ','Miho'],
      ['千尋','ちひろ','Chihiro'],['香織','かおり','Kaori'],['優子','ゆうこ','Yuko'],['明日香','あすか','Asuka'],
      ['奈々','なな','Nana'],['佳奈','かな','Kana'],['涼子','りょうこ','Ryoko'],['彩','あや','Aya']
    ],
    young: [
      ['蓮','れん','Ren'],['陽翔','はると','Haruto'],['悠真','ゆうま','Yuma'],['颯太','そうた','Sota'],
      ['大樹','だいき','Daiki'],['駿','しゅん','Shun'],['翔太','しょうた','Shota'],['陽介','ようすけ','Yosuke'],
      ['慶太','けいた','Keita'],['航','わたる','Wataru'],['陸','りく','Riku'],['海斗','かいと','Kaito'],
      ['奏太','かなた','Kanata'],['優斗','ゆうと','Yuto'],['樹','いつき','Itsuki'],['大和','やまと','Yamato'],
      ['葵','あおい','Aoi'],['結衣','ゆい','Yui'],['凛','りん','Rin'],['遥','はるか','Haruka'],
      ['綾乃','あやの','Ayano'],['詩織','しおり','Shiori'],['菜々子','ななこ','Nanako'],['春香','はるか','Haruka'],
      ['美桜','みお','Mio'],['結菜','ゆいな','Yuina'],['莉子','りこ','Riko'],['琴音','ことね','Kotone'],
      ['日菜','ひな','Hina'],['楓','かえで','Kaede'],['咲良','さくら','Sakura'],['愛','あい','Ai']
    ]
  };

  // 名刺用の架空庁舎所在地マスター
  const OFFICE_ADDRESSES = {
    ministry: { zip: '〒100-8901', addr: '東京都千代田区霞が関二丁目1番2号 中央合同庁舎', telPrefix: '03-5253' },
    prefecture: { zip: '〒980-8570', addr: 'あおば県青葉市大手町三丁目8番1号 県庁行政棟', telPrefix: '022-211' },
    municipality: { zip: '〒270-0192', addr: 'あおば県ひばりヶ丘市中央一丁目1番1号 市役所本庁舎', telPrefix: '047-715' },
    agency: { zip: '〒980-0014', addr: 'あおば県青葉市栄町二丁目5番10号 公社総合ビル', telPrefix: '022-298' }
  };

  // 福利厚生制度
  const WELFARE_POLICIES = [
    { id: 'housing', name: '職員宿舎・住居手当拡充', costPerStaff: 2.8, minYear: 1960, desc: '住居手当と宿舎を手厚くし、毎月の士気維持（+5）と離職抑制（離職率-30%）に効果を発揮する。', effects: { moraleTargetBonus: 5, quitRateMult: 0.7 } },
    { id: 'mental_care', name: '産業医・メンタルヘルス相談室', costPerStaff: 2.0, minYear: 1960, desc: '産業医面談と健康相談窓口を常設。繁忙部署での疲労蓄積を軽減（-22%）する。', effects: { fatigueGainMult: 0.78 } },
    { id: 'training_center', name: '自治大学校・研修所・資格助成', costPerStaff: 2.5, minYear: 1960, desc: '体系的研修と資格受験補助を実施。能力成長速度（+45%）と異動後の習熟速度（+30%）を高める。', effects: { skillGrowthMult: 1.45, familiarityGainMult: 1.3 } },
    { id: 'childcare_balance', name: '庁内保育・育児介護両立制度', costPerStaff: 2.2, minYear: 1975, desc: '庁内託児所や時短勤務を整備。士気（+4）と新規採用者の質を高め、中堅職員の定着を促す。', effects: { moraleTargetBonus: 4, recruitQualityBonus: 6, quitRateMult: 0.82 } },
    { id: 'office_it', name: '全庁グループウェア・電子決裁基盤', costPerStaff: 3.2, minYear: 1985, desc: '庁内LANと電子決裁を導入。全係の基礎事務出力（+10%）を高め、縦割り調整ロスを緩和する。', effects: { outputMult: 1.10, siloPenaltyMult: 0.85 } },
    { id: 'flex_telework', name: 'フレックス・テレワーク勤務制', costPerStaff: 1.8, minYear: 2000, desc: '柔軟な勤務時間と在宅執務を導入。疲労回復（+25%）と採用競争力が向上する。', effects: { fatigueRecoveryMult: 1.25, recruitQualityBonus: 5 } },
    { id: 'busy_allowance', name: '特殊勤務・繁忙対策手当加算', costPerStaff: 2.4, minYear: 1960, desc: '危機対策や繁忙窓口へ機動的に手当を支給。高負荷時でも士気低下を防ぎ出力（+7%）を維持する。', effects: { outputMult: 1.07, moraleTargetBonus: 3 } }
  ];

  // ====== 命名法則3種対応・1係4〜6名・連番整合100%の初期ツリービルダー ======
  // 各課（divSpec）に { name, unitType, numPrefix, sections: [[fnName, quota, domains], ...] } を定義。
  // 1) functional: fnName + '係'（例：道路計画係、橋梁維持係、河川改修係、水防管理係）
  // 2) numbered: 3係以上なら先頭を「総括係」（または2係なら第一・第二ペア）、残りを必ず「〇〇第一係」「〇〇第二係」（「〇〇第三係」…）として連番欠けをゼロにする！
  // 3) team: unitType='班' とし、先頭を「〇〇総括班」、残りを「〇〇第一班」「〇〇第二班」または業務班名で編成！
  const KANJI_NUMS = ['第一', '第二', '第三', '第四', '第五', '第六'];

  function divSpec(name, unitType, numPrefix, sections) {
    return { isDivSpec: true, name, unitType: unitType || '課', numPrefix, sections };
  }
  function grpNode(name, unitType, children, extra) {
    return Object.assign({ isDivSpec: false, name, unitType, children }, extra || {});
  }

  // 開始時ランダム生成用：機関名プール ＆ 部局・係名の言い換え辞書
  const ORG_NAME_POOLS = {
    ministry: [
      '総合内政省', '国土厚生省', '地方創生・内務省', '行政基盤省',
      '国民生活省', '地域統括省', '総務国土省', '内政企画省'
    ],
    prefecture: [
      'あおば県庁', 'みどり県庁', 'わかば県庁', 'さくら県庁', 'ひかり県庁',
      'かすみ県庁', 'あさひ県庁', 'もみじ県庁', 'みなと県庁', 'やまと県庁'
    ],
    municipality: [
      'ひばりヶ丘市役所', 'けやき台市役所', 'あじさい市役所', 'かえで野市役所', 'みずき市役所',
      'はるかぜ市役所', 'さくらぎ市役所', 'こもれび市役所', 'つばき市役所', 'あかね市役所'
    ],
    agency: [
      '地域医療・都市振興公社', '県域インフラ・福祉事業団', '広域病院・まちづくり公社',
      '公共施設・医療運営機構', '都市再生・保健事業団', '地域基盤サービス公社'
    ]
  };

  function pickRandomOrgName(tier) {
    const pool = ORG_NAME_POOLS[tier] || ORG_NAME_POOLS.municipality;
    return pool[Math.floor(Math.random() * pool.length)];
  }

  const DEPT_SYNONYMS = {
    '総務財政部': ['総務財政部', '総務企画部', '行財政管理部', '総務部'],
    '保健福祉部': ['保健福祉部', '健康福祉部', '市民厚生部', '福祉保健部'],
    '都市整備部': ['都市整備部', '建設都市部', 'まちづくり整備部', '都市基盤部'],
    '産業環境部': ['産業環境部', '経済環境部', '産業振興・環境部'],
    '社会厚生局': ['社会厚生局', '保健福祉局', '国民厚生局'],
    '国土環境局': ['国土環境局', '社会基盤・環境局', '国土整備局'],
    '産業デジタル振興局': ['産業デジタル振興局', '経済DX推進局', '産業未来局'],
    '危機管理・防災庁': ['危機管理・防災庁', '防災危機管理庁', '安全危機対策局'],
    '法人管理本部': ['法人管理本部', '経営統括本部', '総務企画本部']
  };

  const SEC_STEM_SWAPS = [
    ['企画', ['企画', '計画', '政策', '総合調整']],
    ['推進', ['推進', '振興', '促進', '展開']],
    ['対策', ['対策', '対応', '支援', '強化']],
    ['整備', ['整備', '保全', '施設', '建設']],
    ['管理', ['管理', '運営', '総括', '調整']]
  ];

  function maybeVaryName(baseName, usedSet, isDept) {
    if (isDept && DEPT_SYNONYMS[baseName]) {
      const cands = DEPT_SYNONYMS[baseName];
      const pick = cands[Math.floor(Math.random() * cands.length)];
      if (!usedSet[pick]) {
        usedSet[pick] = true;
        return pick;
      }
    }
    if (!isDept && Math.random() < 0.35) {
      for (let i = 0; i < SEC_STEM_SWAPS.length; i++) {
        const [kw, alts] = SEC_STEM_SWAPS[i];
        if (baseName.indexOf(kw) !== -1) {
          const alt = alts[Math.floor(Math.random() * alts.length)];
          const cand = baseName.replace(kw, alt);
          if (!usedSet[cand]) {
            usedSet[cand] = true;
            return cand;
          }
          break;
        }
      }
    }
    usedSet[baseName] = true;
    return baseName;
  }

  function expandTreeWithNamingStyle(specNode, namingStyle, options) {
    const style = namingStyle || 'functional';
    const opts = options || {};
    const doRand = Boolean(opts.randomize);
    const usedNames = opts._usedNames || {};
    const innerOpts = { randomize: doRand, _usedNames: usedNames, _isRoot: false };

    if (specNode.isDivSpec) {
      const unitLabel = style === 'team' ? '班' : '係';
      const secs = specNode.sections || [];
      const expandedChildren = [];

      if (style === 'functional') {
        for (let i = 0; i < secs.length; i++) {
          const rawStem = doRand ? maybeVaryName(secs[i][0], usedNames, false) : secs[i][0];
          const qDelta = doRand && Math.random() < 0.3 ? (Math.random() < 0.5 ? -1 : 1) : 0;
          expandedChildren.push({
            name: `${rawStem}係`,
            unitType: '係',
            quota: Math.max(4, Math.min(6, secs[i][1] + qDelta)),
            domains: secs[i][2].slice()
          });
        }
      } else if (style === 'numbered') {
        if (secs.length === 2) {
          expandedChildren.push({ name: `${specNode.numPrefix}第一係`, unitType: '係', quota: secs[0][1], domains: secs[0][2].slice() });
          expandedChildren.push({ name: `${specNode.numPrefix}第二係`, unitType: '係', quota: secs[1][1], domains: secs[1][2].slice() });
        } else if (secs.length >= 3) {
          expandedChildren.push({ name: `${specNode.numPrefix}総括係`, unitType: '係', quota: secs[0][1], domains: secs[0][2].slice() });
          for (let i = 1; i < secs.length; i++) {
            const kNum = KANJI_NUMS[i - 1] || `第${i}`;
            expandedChildren.push({
              name: `${specNode.numPrefix}${kNum}係`,
              unitType: '係',
              quota: secs[i][1],
              domains: secs[i][2].slice()
            });
          }
        } else if (secs.length === 1) {
          expandedChildren.push({ name: `${secs[0][0]}係`, unitType: '係', quota: secs[0][1], domains: secs[0][2].slice() });
        }
      } else {
        // 'team'（班・グループ制）
        if (secs.length === 2) {
          expandedChildren.push({ name: `${secs[0][0]}${unitLabel}`, unitType: unitLabel, quota: secs[0][1], domains: secs[0][2].slice() });
          expandedChildren.push({ name: `${secs[1][0]}${unitLabel}`, unitType: unitLabel, quota: secs[1][1], domains: secs[1][2].slice() });
        } else if (secs.length >= 3) {
          expandedChildren.push({ name: `${specNode.numPrefix}総括${unitLabel}`, unitType: unitLabel, quota: secs[0][1], domains: secs[0][2].slice() });
          for (let i = 1; i < secs.length; i++) {
            const kNum = KANJI_NUMS[i - 1] || `第${i}`;
            expandedChildren.push({
              name: `${specNode.numPrefix}${kNum}${unitLabel}`,
              unitType: unitLabel,
              quota: secs[i][1],
              domains: secs[i][2].slice()
            });
          }
        } else if (secs.length === 1) {
          expandedChildren.push({ name: `${secs[0][0]}${unitLabel}`, unitType: unitLabel, quota: secs[0][1], domains: secs[0][2].slice() });
        }
      }

      return {
        name: specNode.name,
        unitType: specNode.unitType,
        quota: specNode.quota,
        domains: [],
        children: expandedChildren
      };
    }

    const isRoot = opts._isRoot !== false && specNode.unitType === '本省・本庁';
    const nodeName = doRand && !isRoot ? maybeVaryName(specNode.name, usedNames, true) : specNode.name;
    const children = (specNode.children || []).map((c) => expandTreeWithNamingStyle(c, style, innerOpts));

    // ランダム構造ゆらぎ：50%の確率で特命室を1つ追加、45%の確率で事業部局に現場庶務係を1つ分散配置
    if (doRand && isRoot && children.length >= 2) {
      if (Math.random() < 0.55) {
        const specials = [
          { div: '特命DX推進室', sec: '業務改革班', dom: 'digital_dx' },
          { div: '広域連携推進室', sec: '広域調整係', dom: 'pr_citizen' },
          { div: '地域未来プロジェクト室', sec: '創生企画係', dom: 'agri_region' },
          { div: '危機対応調整室', sec: '初動連絡係', dom: 'disaster' }
        ];
        const sp = specials[Math.floor(Math.random() * specials.length)];
        const hostDept = children[0];
        if (hostDept && hostDept.children) {
          hostDept.children.push({
            name: sp.div,
            unitType: '室',
            quota: 2,
            domains: [],
            children: [{ name: sp.sec, unitType: style === 'team' ? '班' : '係', quota: 4, domains: [sp.dom] }]
          });
        }
      }
      if (Math.random() < 0.45) {
        // 事業部局（総務・官房以外）の先頭課に現場庶務係を1つ配置してハイブリッド構造にする
        const lineDepts = children.filter((d) => !/官房|総務|管理|経営/.test(d.name));
        if (lineDepts.length > 0) {
          const pickedDept = lineDepts[Math.floor(Math.random() * lineDepts.length)];
          const firstDiv = pickedDept.children && pickedDept.children[0];
          if (firstDiv && firstDiv.children) {
            firstDiv.children.push({
              name: style === 'team' ? '部局庶務班' : '部局庶務経理係',
              unitType: style === 'team' ? '班' : '係',
              quota: 4,
              domains: ['general_affairs']
            });
          }
        }
      }
    }

    return {
      name: nodeName,
      unitType: specNode.unitType,
      quota: specNode.quota,
      domains: (specNode.domains || []).slice(),
      isEnterprise: Boolean(specNode.isEnterprise),
      enterpriseKind: specNode.enterpriseKind || null,
      children
    };
  }

  // 4種類のリアル組織テンプレート（1係すべて4〜6名！公会計予算も兆円・千億円規模！）
  const ORG_TEMPLATES = [
    {
      tier: 'ministry',
      tierLabel: '国の省庁',
      positionPreset: 'ministry',
      icon: '🏛️',
      name: '総合内政省',
      subtitle: '中央省庁（約950名・約145係・年間予算 約3兆6,000億円規模）',
      annualBudgetManYen: 360000000, // 3兆6,000億円
      desc: '国家予算・地方行財政・社会保障・国土インフラ・危機管理を所管する中央官庁。1係5〜6名の緻密な係編成と、官房・局・部・課・室の重層的な管理職ラインを備えます。',
      domainWeights: {
        budget_fin: 1.40, legal_audit: 1.45, disaster: 1.30, health_infect: 1.25,
        medical_hosp: 1.20, digital_dx: 1.30, tax_rev: 1.15, hr_labor: 1.15,
        infra_urban: 1.10, elder_welfare: 1.05, child_edu: 1.0, industry_tour: 1.05,
        env_sanitation: 0.95, agri_region: 0.95, pr_citizen: 0.90, civil_reg: 0.65, general_affairs: 1.10
      },
      treeSpec: grpNode('総合内政省', '本省・本庁', [
        grpNode('大臣官房', '官房', [
          divSpec('秘書課', '課', '秘書', [
            ['庶務栄典', 5, ['general_affairs']], ['任用服務', 6, ['hr_labor']], ['企画連絡', 5, ['pr_citizen']]
          ]),
          divSpec('人事課', '課', '人事', [
            ['任用考査', 6, ['hr_labor']], ['給与能率', 6, ['hr_labor']], ['研修育成', 5, ['hr_labor']], ['福利共済', 5, ['hr_labor']]
          ]),
          divSpec('総務法制課', '課', '法制', [
            ['国会連絡', 5, ['legal_audit']], ['法令審査', 6, ['legal_audit']], ['文書情報公開', 6, ['legal_audit']], ['行政監察', 5, ['legal_audit']]
          ]),
          divSpec('会計予算課', '課', '予算', [
            ['総括決算', 5, ['budget_fin']], ['歳出予算', 6, ['budget_fin']], ['監査契約', 6, ['general_affairs']], ['国有施設', 5, ['general_affairs']]
          ]),
          divSpec('広報情報統括室', '室', '広報情報', [
            ['報道広報', 5, ['pr_citizen']], ['国民広聴', 5, ['pr_citizen']], ['統計解析', 5, ['digital_dx']]
          ])
        ]),
        grpNode('地方行財政局', '局', [
          grpNode('行政体制部', '部', [
            divSpec('地方制度課', '課', '地方制度', [
              ['自治体組織', 6, ['legal_audit']], ['広域連携', 5, ['legal_audit']], ['分権推進', 5, ['budget_fin']]
            ]),
            divSpec('住民台帳窓口課', '課', '住民制度', [
              ['戸籍台帳基準', 6, ['civil_reg']], ['本人確認番号', 6, ['civil_reg']], ['窓口標準化', 6, ['civil_reg']], ['住居表示', 5, ['civil_reg']]
            ]),
            divSpec('地方公務員課', '課', '公務員', [
              ['定員給与指導', 5, ['hr_labor']], ['公平福利基準', 5, ['hr_labor']]
            ])
          ]),
          grpNode('自治財政部', '部', [
            divSpec('地方財政課', '課', '地方財政', [
              ['財政計画', 6, ['budget_fin']], ['地方債管理', 6, ['budget_fin']], ['公営企業財務', 5, ['budget_fin']]
            ]),
            divSpec('交付税課', '課', '交付税', [
              ['普通交付税', 6, ['tax_rev']], ['特別交付税', 6, ['tax_rev']], ['財政力算定', 5, ['tax_rev']]
            ]),
            divSpec('地方税制課', '課', '税制', [
              ['都道府県税', 6, ['tax_rev']], ['市町村税', 6, ['tax_rev']], ['固定資産税制', 6, ['tax_rev']], ['収納標準', 5, ['tax_rev']]
            ])
          ])
        ]),
        grpNode('社会厚生局', '局', [
          grpNode('保健医療部', '部', [
            divSpec('医療政策課', '課', '医療', [
              ['医療計画', 6, ['medical_hosp']], ['医師確保', 6, ['medical_hosp']], ['救急周産期', 6, ['medical_hosp']], ['医療保険財務', 5, ['medical_hosp']]
            ]),
            divSpec('感染症対策課', '課', '防疫', [
              ['防疫企画', 6, ['health_infect']], ['疫学監視', 6, ['health_infect']], ['予防接種', 6, ['health_infect']], ['検疫医療調整', 6, ['health_infect']]
            ]),
            divSpec('地域保健衛生課', '課', '地域保健', [
              ['健康増進', 5, ['health_infect']], ['食品生活衛生', 5, ['env_sanitation']], ['保健所支援', 5, ['health_infect']]
            ])
          ]),
          grpNode('福祉家庭部', '部', [
            divSpec('高齢介護課', '課', '介護', [
              ['介護保険企画', 6, ['elder_welfare']], ['施設基盤整備', 6, ['elder_welfare']], ['地域包括ケア', 6, ['elder_welfare']], ['認知症施策', 5, ['elder_welfare']]
            ]),
            divSpec('社会援護・障害課', '課', '援護', [
              ['生活保護基準', 6, ['elder_welfare']], ['自立支援給付', 5, ['elder_welfare']], ['障害福祉計画', 5, ['elder_welfare']]
            ]),
            divSpec('こども家庭課', '課', '児童家庭', [
              ['少子化企画', 6, ['child_edu']], ['保育所基盤', 6, ['child_edu']], ['児童家庭相談', 6, ['child_edu']], ['教育就学連携', 6, ['child_edu']]
            ])
          ])
        ]),
        grpNode('国土環境局', '局', [
          grpNode('国土整備部', '部', [
            divSpec('都市計画課', '課', '都市', [
              ['都市計画基準', 6, ['infra_urban']], ['市街地再開発', 6, ['infra_urban']], ['住宅建築指導', 6, ['infra_urban']]
            ]),
            divSpec('道路交通整備課', '課', '道路', [
              ['幹線道路企画', 6, ['infra_urban']], ['橋梁保全更新', 6, ['infra_urban']], ['街路交通', 5, ['infra_urban']]
            ]),
            divSpec('河川流域課', '課', '治水', [
              ['流域治水計画', 6, ['infra_urban']], ['砂防海岸整備', 6, ['infra_urban']], ['上下水道施設', 5, ['infra_urban']]
            ])
          ]),
          grpNode('環境衛生部', '部', [
            divSpec('環境保全課', '課', '環境', [
              ['大気水質規制', 6, ['env_sanitation']], ['公害審査指導', 6, ['env_sanitation']], ['脱炭素温暖化', 5, ['env_sanitation']]
            ]),
            divSpec('循環資源課', '課', '循環資源', [
              ['一般廃棄物', 6, ['env_sanitation']], ['産業廃棄物対策', 6, ['env_sanitation']], ['再資源化推進', 5, ['env_sanitation']]
            ])
          ])
        ]),
        grpNode('産業デジタル振興局', '局', [
          divSpec('商工産業課', '課', '商工', [
            ['産業立地誘致', 6, ['industry_tour']], ['中小企業金融', 6, ['industry_tour']], ['商業流通支援', 5, ['industry_tour']]
          ]),
          divSpec('観光・地域経済室', '室', '観光経済', [
            ['観光振興', 5, ['industry_tour']], ['国際誘客推進', 5, ['industry_tour']], ['地場産業', 5, ['industry_tour']]
          ]),
          divSpec('農林水産地域課', '課', '農林地域', [
            ['農政構造改善', 6, ['agri_region']], ['農村振興整備', 5, ['agri_region']], ['森林水産資源', 5, ['agri_region']], ['過疎定住対策', 5, ['agri_region']]
          ]),
          divSpec('行政デジタル推進課', '課', '情報基盤', [
            ['基幹標準化', 6, ['digital_dx']], ['オンライン行政', 6, ['digital_dx']], ['情報保全CSIRT', 6, ['digital_dx']], ['自治体DX支援', 6, ['digital_dx']]
          ])
        ]),
        grpNode('危機管理・防災庁', '外局・庁', [
          divSpec('防災計画課', '課', '防災計画', [
            ['国家防災計画', 6, ['disaster']], ['震災津波対策', 6, ['disaster']], ['風水害火山対策', 6, ['disaster']]
          ]),
          divSpec('応急対策・国民保護課', '課', '応急保護', [
            ['緊急対策本部', 6, ['disaster']], ['広域応援受援', 6, ['disaster']], ['国民保護消防', 5, ['disaster']], ['災害広報連絡', 5, ['pr_citizen']]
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
      subtitle: '広域自治体（約680名・約115係・年間予算 約8,400億円規模）',
      annualBudgetManYen: 84000000, // 8,400億円
      desc: '広域医療・河川県道・産業振興を担う県庁。「総務部の下に税務局」を持つ実在県庁らしい構造と、1係5〜6名のリアルな人員編成を備えます。',
      domainWeights: {
        medical_hosp: 1.30, health_infect: 1.25, disaster: 1.25, infra_urban: 1.25,
        industry_tour: 1.25, agri_region: 1.25, env_sanitation: 1.10, tax_rev: 1.10,
        budget_fin: 1.05, hr_labor: 1.0, elder_welfare: 1.05, child_edu: 1.0,
        digital_dx: 1.05, legal_audit: 1.0, pr_citizen: 0.95, civil_reg: 0.65, general_affairs: 1.05
      },
      treeSpec: grpNode('あおば県庁', '本省・本庁', [
        grpNode('知事公室', '本部・公室', [
          divSpec('秘書広聴課', '課', '秘書広報', [
            ['秘書栄典', 5, ['pr_citizen']], ['県政報道', 5, ['pr_citizen']], ['県民広聴相談', 5, ['pr_citizen']]
          ]),
          divSpec('危機管理防災課', '課', '防災危機', [
            ['危機管理企画', 6, ['disaster']], ['災害対策運営', 6, ['disaster']], ['消防保安指導', 5, ['disaster']], ['防災通信備蓄', 5, ['disaster']]
          ])
        ]),
        grpNode('総務部', '部', [
          divSpec('人事課', '課', '人事', [
            ['任用配置', 6, ['hr_labor']], ['給与定数', 5, ['hr_labor']], ['職員研修厚生', 5, ['hr_labor']]
          ]),
          divSpec('財政課', '課', '財政', [
            ['予算編成', 6, ['budget_fin']], ['財政計画起債', 6, ['budget_fin']], ['市町村行財政', 5, ['budget_fin']]
          ]),
          divSpec('法務文書課', '課', '法務文書', [
            ['条例法規審査', 5, ['legal_audit']], ['公文書情報公開', 5, ['legal_audit']], ['管財契約入札', 5, ['general_affairs']], ['庁舎庶務経理', 5, ['general_affairs']]
          ]),
          divSpec('デジタル推進室', '室', '情報DX', [
            ['情報企画DX', 6, ['digital_dx']], ['基幹ネット運用', 5, ['digital_dx']], ['情報セキュリティ', 5, ['digital_dx']]
          ]),
          grpNode('税務局', '局', [
            divSpec('税政企画課', '課', '県税企画', [
              ['税制企画管理', 5, ['tax_rev']], ['法人事業税', 6, ['tax_rev']], ['自動車不動産税', 5, ['tax_rev']]
            ]),
            divSpec('徴収対策課', '課', '徴収', [
              ['収納管理', 5, ['tax_rev']], ['広域滞納整理', 6, ['tax_rev']]
            ])
          ])
        ]),
        grpNode('環境生活部', '部', [
          divSpec('県民生活課', '課', '県民窓口', [
            ['旅券証明窓口', 6, ['civil_reg']], ['戸籍住民指導', 5, ['civil_reg']], ['消費生活協働', 5, ['civil_reg']]
          ]),
          divSpec('環境政策課', '課', '環境保全', [
            ['環境計画脱炭素', 5, ['env_sanitation']], ['大気水質規制', 6, ['env_sanitation']], ['自然公園保全', 5, ['env_sanitation']]
          ]),
          divSpec('資源循環推進課', '課', '廃棄物', [
            ['一般廃棄物支援', 5, ['env_sanitation']], ['産業廃棄物監視', 6, ['env_sanitation']]
          ])
        ]),
        grpNode('健康福祉部', '部', [
          divSpec('医務薬務課', '課', '医務', [
            ['地域医療構想', 6, ['medical_hosp']], ['医師看護確保', 6, ['medical_hosp']], ['救急医療薬務', 6, ['medical_hosp']], ['国保医療指導', 5, ['medical_hosp']]
          ]),
          divSpec('感染症保健課', '課', '保健防疫', [
            ['感染症企画', 5, ['health_infect']], ['予防接種健康', 5, ['health_infect']]
          ]),
          divSpec('中央保健所', '所・支所・事務所', '保健所', [
            ['感染症疫学調査', 6, ['health_infect']], ['食品生活衛生監視', 6, ['health_infect']], ['地域保健予防', 5, ['health_infect']]
          ]),
          divSpec('長寿介護課', '課', '長寿福祉', [
            ['介護保険指導', 6, ['elder_welfare']], ['高齢者施設整備', 6, ['elder_welfare']]
          ]),
          divSpec('中央福祉事務所', '所・支所・事務所', '福祉事務所', [
            ['生活保護査察指導', 6, ['elder_welfare']], ['障害保健福祉支援', 5, ['elder_welfare']], ['広域福祉相談', 5, ['elder_welfare']]
          ]),
          divSpec('こども家庭課', '課', '児童子育て', [
            ['子育て支援企画', 6, ['child_edu']], ['保育認定施設', 6, ['child_edu']], ['児童相談保護', 5, ['child_edu']]
          ])
        ]),
        grpNode('商工農林部', '部', [
          divSpec('商工観光課', '課', '商工観光', [
            ['中小企業金融', 6, ['industry_tour']], ['企業誘致立地', 6, ['industry_tour']], ['観光物産振興', 6, ['industry_tour']]
          ]),
          divSpec('農業振興課', '課', '農政', [
            ['農業経営支援', 5, ['agri_region']], ['農村整備水利', 6, ['agri_region']], ['畜産園芸流通', 5, ['agri_region']]
          ]),
          divSpec('林業水産課', '課', '林業水産', [
            ['森林治山整備', 5, ['agri_region']], ['水産漁港振興', 5, ['agri_region']]
          ])
        ]),
        grpNode('県土整備部', '部', [
          divSpec('建設企画課', '課', '建設管理', [
            ['建設業入札指導', 5, ['legal_audit']], ['都市計画住宅', 6, ['infra_urban']], ['建築指導審査', 5, ['infra_urban']]
          ]),
          divSpec('道路都市課', '課', '道路', [
            ['道路計画改良', 6, ['infra_urban']], ['高速街路整備', 5, ['infra_urban']]
          ]),
          divSpec('河川砂防課', '課', '河川砂防', [
            ['河川改修治水', 6, ['infra_urban']], ['砂防急傾斜対策', 6, ['infra_urban']]
          ]),
          divSpec('中央土木事務所', '所・支所・事務所', '土木工務', [
            ['総務用地許認可', 5, ['general_affairs']], ['道路建設改良', 6, ['infra_urban']], ['道路橋梁維持', 6, ['infra_urban']], ['河川砂防工務', 6, ['infra_urban']], ['建築宅地指導', 5, ['infra_urban']]
          ])
        ]),
        grpNode('県営企業局', '公営企業局', [
          divSpec('企業総務課', '課', '企業経営', [
            ['公営企業経理', 5, ['general_affairs']], ['広域水道業務', 5, ['ent_water']]
          ]),
          divSpec('電気・水道施設課', '課', '施設運営', [
            ['水力発電・売電', 5, ['ent_utility']], ['工業用水供給', 5, ['ent_utility']]
          ])
        ], { isEnterprise: true, enterpriseKind: 'utility' }),
        grpNode('教育・監査委員会事務局', '委員会・事務局', [
          divSpec('教育総務課', '課', '教育', [
            ['学校教育支援', 6, ['child_edu']], ['教職員施設管理', 5, ['child_edu']]
          ]),
          divSpec('監査総務課', '課', '監査', [
            ['財務行政監査', 5, ['legal_audit']], ['人事公平審査', 5, ['hr_labor']]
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
      subtitle: '中核市役所（約520名・約88係・年間予算 約1,440億円規模）',
      annualBudgetManYen: 14400000, // 1,440億円
      desc: '住民生活の最前線を担う中核市役所。福祉事務所・保健所・土木事務所・上下水道局を備えたリアルな係体制と、1,400億円規模の自治体一般会計予算を運営します。',
      domainWeights: {
        civil_reg: 1.40, elder_welfare: 1.30, child_edu: 1.30, env_sanitation: 1.25,
        infra_urban: 1.15, health_infect: 1.15, tax_rev: 1.15, pr_citizen: 1.15,
        disaster: 1.10, medical_hosp: 1.0, digital_dx: 1.05, budget_fin: 1.0,
        hr_labor: 1.0, industry_tour: 0.95, agri_region: 0.90, legal_audit: 0.90, general_affairs: 1.05
      },
      treeSpec: grpNode('ひばりヶ丘市役所', '本省・本庁', [
        grpNode('市長公室', '本部・公室', [
          divSpec('秘書広報課', '課', '広報広聴', [
            ['秘書儀式', 4, ['pr_citizen']], ['広報シティプロ', 5, ['pr_citizen']], ['市民広聴相談', 5, ['pr_citizen']]
          ]),
          divSpec('危機管理防災室', '室', '防災', [
            ['防災危機計画', 5, ['disaster']], ['災害避難対策', 5, ['disaster']], ['防犯交通安全', 5, ['disaster']]
          ])
        ]),
        grpNode('総務財政部', '部', [
          divSpec('総務法制課', '課', '総務法制', [
            ['文書例規審査', 5, ['legal_audit']], ['情報公開監査', 4, ['legal_audit']], ['契約入札検査', 5, ['general_affairs']], ['庁舎庶務出納', 5, ['general_affairs']]
          ]),
          divSpec('人事厚生課', '課', '人事', [
            ['人事任用研修', 5, ['hr_labor']], ['給与厚生衛生', 5, ['hr_labor']], ['組織定数行革', 4, ['hr_labor']]
          ]),
          divSpec('財政課', '課', '財政', [
            ['予算編成査定', 5, ['budget_fin']], ['起債基金運用', 5, ['budget_fin']], ['庁舎財産管理', 4, ['budget_fin']]
          ]),
          divSpec('市民税課', '課', '課税', [
            ['個人市民税', 5, ['tax_rev']], ['固定資産土地', 5, ['tax_rev']], ['固定資産家屋', 5, ['tax_rev']]
          ]),
          divSpec('納税収納課', '課', '収納', [
            ['収納管理証明', 5, ['tax_rev']], ['納税相談整理', 5, ['tax_rev']]
          ]),
          divSpec('情報システム推進課', '課', '情報DX', [
            ['基幹標準化', 5, ['digital_dx']], ['自治体DX窓口', 5, ['digital_dx']], ['庁内ネット保全', 5, ['digital_dx']]
          ])
        ]),
        grpNode('市民環境部', '部', [
          divSpec('市民窓口課', '課', '窓口', [
            ['戸籍届出審査', 6, ['civil_reg']], ['住民異動登録', 6, ['civil_reg']], ['証明交付', 6, ['civil_reg']], ['総合窓口案内', 5, ['civil_reg']]
          ]),
          divSpec('地域協働課', '課', '地域協働', [
            ['自治会市民活動', 4, ['pr_citizen']], ['支所・旅券', 5, ['civil_reg']]
          ]),
          divSpec('環境清掃課', '課', '環境清掃', [
            ['環境政策脱炭素', 5, ['env_sanitation']], ['ごみ減量収集', 6, ['env_sanitation']], ['清掃施設管理', 5, ['env_sanitation']], ['生活衛生公害', 5, ['env_sanitation']]
          ])
        ]),
        grpNode('健康福祉部', '部', [
          divSpec('福祉事務所', '所・支所・事務所', '福祉事務所', [
            ['地域福祉総務', 5, ['elder_welfare']], ['生活保護第一', 6, ['elder_welfare']], ['生活保護第二', 5, ['elder_welfare']], ['障害福祉支援', 6, ['elder_welfare']]
          ]),
          divSpec('高齢介護課', '課', '高齢介護', [
            ['介護保険認定', 6, ['elder_welfare']], ['介護給付指導', 5, ['elder_welfare']], ['地域包括ケア', 5, ['elder_welfare']]
          ]),
          divSpec('保健所', '所・支所・事務所', '保健所', [
            ['感染症予防対策', 6, ['health_infect']], ['保健予防健診', 5, ['health_infect']], ['生活衛生食品監視', 5, ['health_infect']], ['母子精神保健', 5, ['health_infect']]
          ]),
          divSpec('国保医療課', '課', '国保医療', [
            ['国民健康保険', 5, ['medical_hosp']], ['後期高齢医療助成', 5, ['medical_hosp']], ['地域医療救急連携', 5, ['medical_hosp']]
          ])
        ]),
        grpNode('こども未来部', '部', [
          divSpec('子育て支援課', '課', '子育て', [
            ['児童手当助成', 5, ['child_edu']], ['家庭児童相談', 6, ['child_edu']], ['母子ひとり親支援', 5, ['child_edu']]
          ]),
          divSpec('保育幼稚園課', '課', '保育', [
            ['保育入所調整', 6, ['child_edu']], ['保育施設指導', 5, ['child_edu']]
          ])
        ]),
        grpNode('都市経済部', '部', [
          divSpec('商工農政課', '課', '産業農政', [
            ['商工融資誘致', 5, ['industry_tour']], ['観光プロモーション', 5, ['industry_tour']], ['農業振興農地', 5, ['agri_region']], ['農村林業整備', 4, ['agri_region']]
          ]),
          divSpec('都市計画建築課', '課', '都市建築', [
            ['都市計画開発', 5, ['infra_urban']], ['建築住宅指導', 5, ['infra_urban']], ['公園緑地整備', 5, ['infra_urban']]
          ]),
          divSpec('土木事務所', '所・支所・事務所', '土木工務', [
            ['道路建設改良', 6, ['infra_urban']], ['道路橋梁維持', 6, ['infra_urban']], ['河川水路管理', 5, ['infra_urban']], ['用地管理庶務', 4, ['general_affairs']]
          ])
        ]),
        grpNode('上下水道局', '公営企業局', [
          divSpec('上下水道経営課', '課', '水道経営', [
            ['水道料金経理', 5, ['ent_water']], ['給水排水サービス', 5, ['ent_water']]
          ]),
          divSpec('水道工務施設課', '課', '水道工務', [
            ['上水道管路更新', 5, ['ent_water']], ['下水道処理施設', 5, ['ent_sewerage']]
          ])
        ], { isEnterprise: true, enterpriseKind: 'water' }),
        grpNode('教育委員会事務局', '委員会・事務局', [
          divSpec('学校教育課', '課', '学校教育', [
            ['学務教職員支援', 5, ['child_edu']], ['学校施設給食', 5, ['child_edu']]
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
      subtitle: '独立行政法人・公社（約200名・約34係・年間予算 約280億円規模）',
      annualBudgetManYen: 2800000, // 280億円
      desc: '公立医療センター群や都市再開発、産業支援プラザを運営する専門法人。1係4〜6名の機動的かつ専門性の高い組織編成を行えます。',
      domainWeights: {
        medical_hosp: 1.55, health_infect: 1.35, infra_urban: 1.35, industry_tour: 1.30,
        digital_dx: 1.25, elder_welfare: 1.20, env_sanitation: 1.0, disaster: 0.95,
        budget_fin: 0.95, hr_labor: 0.95, pr_citizen: 0.85, legal_audit: 0.80,
        child_edu: 0.75, agri_region: 0.80, tax_rev: 0.60, civil_reg: 0.50, general_affairs: 0.95
      },
      treeSpec: grpNode('地域医療・都市振興公社', '本省・本庁', [
        grpNode('法人管理本部', '本部・公室', [
          divSpec('総務人事課', '課', '総務人事', [
            ['人事労務採用', 5, ['hr_labor']], ['法務内部監査', 4, ['legal_audit']], ['広報渉外連携', 4, ['pr_citizen']], ['庶務契約出納', 4, ['general_affairs']]
          ]),
          divSpec('財務経営課', '課', '財務', [
            ['予算決算管理', 5, ['budget_fin']], ['事業収益調達', 5, ['tax_rev']]
          ]),
          divSpec('医療都市DX室', '室', '情報システム', [
            ['電子カルテ基盤', 5, ['digital_dx']], ['情報保全システム', 5, ['digital_dx']]
          ])
        ]),
        grpNode('総合医療センター局', '局', [
          divSpec('病院医事運営課', '課', '医事', [
            ['外来入院窓口', 5, ['civil_reg']], ['診療報酬医事', 6, ['medical_hosp']], ['地域医療連携', 6, ['medical_hosp']], ['医療安全資材', 5, ['medical_hosp']]
          ]),
          divSpec('救急・感染症センター', 'センター・部門', '救急防疫', [
            ['救命救急運営', 6, ['medical_hosp']], ['感染症病棟管理', 6, ['health_infect']], ['疫学検査予防', 6, ['health_infect']], ['健診人間ドック', 5, ['health_infect']]
          ])
        ]),
        grpNode('地域包括ケア事業部', '部', [
          divSpec('介護ケア運営課', '課', '介護事業', [
            ['介護老人施設', 6, ['elder_welfare']], ['訪問在宅ケア', 5, ['elder_welfare']], ['リハビリ福祉用具', 5, ['elder_welfare']]
          ]),
          divSpec('こども療育支援室', '室', '療育保育', [
            ['病児院内保育', 5, ['child_edu']], ['発達療育相談', 4, ['child_edu']]
          ])
        ]),
        grpNode('都市施設・産業事業部', '部', [
          divSpec('都市開発施設課', '課', '都市施設', [
            ['市街地再開発', 6, ['infra_urban']], ['公共施設保全', 6, ['infra_urban']], ['防災施設公園', 5, ['disaster']], ['環境熱供給施設', 5, ['env_sanitation']]
          ]),
          divSpec('地域産業支援センター', 'センター・部門', '産業支援', [
            ['中小創業支援', 5, ['industry_tour']], ['展示商談交流', 5, ['industry_tour']], ['特産農商工連携', 5, ['agri_region']]
          ])
        ])
      ])
    }
  ];

  // 時事イベント一覧（curveType: 'acute'=突発危機型 / 'wave'=流行波型 / 'gradual'=構造・制度型 で滑らかに推移）
  const EVENTS = [
    {
      id: 'pandemic_outbreak',
      title: '新型呼吸器感染症の流行拡大',
      severity: 'critical',
      curveType: 'wave',
      minYear: 1960,
      maxYear: 2100,
      durationDays: 240,
      multipliers: { health_infect: 1.62, medical_hosp: 1.36, pr_citizen: 1.18 },
      desc: '新たな呼吸器感染症の流行兆候が確認され、数週間から数ヶ月かけて疫学調査・発熱相談・病床調整の業務が徐々に膨らんでいきます。',
      hint: '立ち上がり期のうちに「感染症対策」係の増設・分割や、保健医療職の応援異動を進めましょう。'
    },
    {
      id: 'heavy_rain_flood',
      title: '記録的集中豪雨と河川氾濫危機',
      severity: 'critical',
      curveType: 'acute',
      preferredMonths: [6, 7, 8, 9, 10],
      minYear: 1960,
      maxYear: 2100,
      durationDays: 135,
      multipliers: { disaster: 1.65, infra_urban: 1.34, elder_welfare: 1.15 },
      desc: '線状降水帯による記録的豪雨が発生。避難所運営から道路・河川の応急復旧へと、段階的に現場の対応負荷が高まります。',
      hint: '「防災・危機管理」「都市基盤・土木建築」の係増強や公共事業予算の引き上げが有効です。'
    },
    {
      id: 'industrial_pollution',
      title: '工場ばい煙・水質汚濁問題の深刻化',
      severity: 'high',
      curveType: 'gradual',
      minYear: 1960,
      maxYear: 1998,
      durationDays: 260,
      multipliers: { env_sanitation: 1.48, health_infect: 1.20, legal_audit: 1.16 },
      desc: '工業化に伴い河川汚濁や大気汚染への苦情・調査要請がじわじわ増加。公害規制の専門体制整備が求められています。',
      hint: '環境部門に「公害対策課・係」を新設または分割独立させると高効率です。'
    },
    {
      id: 'window_congestion',
      title: '春の転出入ピークに伴う窓口混雑',
      severity: 'medium',
      curveType: 'acute',
      preferredMonths: [2, 3, 4],
      minYear: 1960,
      maxYear: 2045,
      durationDays: 75,
      multipliers: { civil_reg: 1.45, pr_citizen: 1.22, digital_dx: 1.15 },
      desc: '年度替わりの異動シーズンに入り、住民票・転出入届の窓口待ち時間が日を追って増加しています。',
      hint: '「戸籍・窓口サービス」への一時応援異動や、「情報システム・DX」強化で乗り切りましょう。'
    },
    {
      id: 'dx_standardization',
      title: '基幹業務システムの全国標準化・DX法施行',
      severity: 'high',
      curveType: 'gradual',
      minYear: 2018,
      maxYear: 2100,
      durationDays: 270,
      multipliers: { digital_dx: 1.48, legal_audit: 1.18, budget_fin: 1.14 },
      desc: '基幹システム標準化とオンライン移行の工程が進み、移行期限に向けて情報・法務部門の業務量が徐々に高まっていきます。',
      hint: '情報課の「局・部」への格上げや、独自職「DX推進監」の創設、一括改編でのDX化が好機です。'
    },
    {
      id: 'care_insurance_wave',
      title: '介護・地域包括ケア需要の拡大',
      severity: 'high',
      curveType: 'gradual',
      minYear: 1995,
      maxYear: 2100,
      durationDays: 250,
      multipliers: { elder_welfare: 1.42, medical_hosp: 1.22 },
      desc: '団塊世代の後期高齢化等により、要介護認定や見守り相談が数ヶ月単位で着実に増えています。',
      hint: '福祉部門の係増設や社会保障予算配分の引き上げを計画的に進めましょう。'
    },
    {
      id: 'childcare_waitlist',
      title: '待機児童対策と子育て支援拡充要求',
      severity: 'medium',
      curveType: 'gradual',
      minYear: 1970,
      maxYear: 2045,
      durationDays: 210,
      multipliers: { child_edu: 1.42, infra_urban: 1.12 },
      desc: '保育所入所希望や子育て給付の申請が増え続け、こども家庭部門の体制強化が議会・住民から求められています。',
      hint: '「子育て・教育支援」担当係の増設や福祉職の中途採用を検討しましょう。'
    },
    {
      id: 'admin_reform_pressure',
      title: '行財政改革・スリム化勧告',
      severity: 'medium',
      curveType: 'gradual',
      minYear: 1978,
      maxYear: 2100,
      durationDays: 210,
      grantMod: 0.95,
      multipliers: { budget_fin: 1.38, hr_labor: 1.22, legal_audit: 1.15 },
      desc: '行革審から「部課の整理統合と予算査定の厳格化」を求める答申が出され、査定・定数見直し業務が段階的に増えます（ピーク時歳入-5%）。',
      hint: '余裕のある係の統合や、「一括組織改編」での班制・フラット化も検討してみましょう。'
    },
    {
      id: 'aging_infra_crisis',
      title: '橋梁・水道管の老朽化点検・長寿命化計画',
      severity: 'high',
      curveType: 'gradual',
      minYear: 2005,
      maxYear: 2100,
      durationDays: 210,
      multipliers: { infra_urban: 1.44, disaster: 1.22, budget_fin: 1.12 },
      desc: '老朽インフラの劣化事案を受け、橋梁・上下水道の一斉点検と長寿命化工事の計画策定が段階的に進みます。',
      hint: '公共事業費（普通建設事業費）の予算配分を引き上げ、土木技術職を重点配置しましょう。'
    },
    {
      id: 'enterprise_invite',
      title: '先端半導体・次世代産業拠点の誘致合戦',
      severity: 'medium',
      curveType: 'gradual',
      minYear: 1980,
      maxYear: 2100,
      durationDays: 200,
      grantMod: 1.04,
      multipliers: { industry_tour: 1.45, infra_urban: 1.20, env_sanitation: 1.14 },
      desc: '大型工場の立地検討が進み、誘致交渉・工業用水・環境アセスメント対応が数ヶ月かけて本格化します（ピーク時歳入+4%）。',
      hint: '「産業・商工・観光」を充足させると将来の自主財源（税収）も成長します。'
    }
  ];

  // ゲーム内用語・パラメータの親切解説辞書（Point 8：ホバーツールチップ＆早見ガイド用）
  const HELP_TOOLTIPS = {
    kpi_headcount: '【現員 ／ 総定員】現在在籍している職員数と、各部署に設定された定員枠の合計です。1つの「係・班」は4〜6名（最大7名程度）が最も効率よく機能します。',
    kpi_fulfillment: '【平均需要充足率】17すべての行政分野における「世間の需要」に対する「役所の処理能力」の達成度です。100%以上なら残務が減り、85%を下回ると不満度が上がります。',
    kpi_dissat: '【世間の不満度】行政サービスの遅れ（未処理残務）や予算破綻により蓄積する住民・国民の不満（0〜100%）です。0%に近いほど優秀な行政運営です。',
    kpi_budget: '【財政基金 ＆ 月次収支】自治体の貯金にあたる「財政調整基金」の残高と、毎月の歳入−歳出の収支です。公共事業費や人件費のバランスを「予算・統計」画面で調整できます。',
    stat_clerical: '【事務処理力（0〜100）】窓口手続、書類審査、定型業務を正確かつ迅速にさばく基礎能力です。初級・中級からの叩き上げ職員も高い数値を持ちます。',
    stat_policy: '【政策企画力（0〜100）】制度設計、条例立案、新規事業の企画力です。上級（Ⅰ種）採用者や企画官・課長以上に特に重要となります。',
    stat_coord: '【調整統率力（0〜100）】部下のマネジメントや他部局・外部との折衝力です。局長・部長・課長・係長などの管理監督職に就いた際、傘下全体の効率を引き上げます。',
    stat_expert: '【専門知識（0〜100）】医療、福祉、土木建築、税務、ITなど特定分野の専門性です。担当業務と保有資格・専門職種が一致すると大きなボーナスを生みます。',
    stat_morale: '【職場士気（0〜100）】働く意欲です。給与水準や福利厚生で向上し、過労が続くと低下します。高いほど業務スピードが上がり離職を防ぎます。',
    stat_fatigue: '【疲労度（0〜100）】残業や人手不足で蓄積する疲れです。70を超えると処理能力が落ち休職・離職リスクが急増します。人員補充や産業医制度で回復します。',
    stat_familiarity: '【現部署の業務習熟度（0〜100%）】異動直後は一時的に下がりますが、数ヶ月勤務すると100%に近づき本来の能力をフル発揮できるようになります。',
    unit_eff: '【部署の実効効率】「1係1業務の専任ボーナス(+8%)」「上位の課長・部長による統率ボーナス」「全庁DX効果」などを掛け合わせた、この部署の現在の働きやすさ指数です。',
    personnel_ratio: '【人件費率】歳出予算全体に占める人件費（給与＋福利厚生）の割合です。現実の官公庁と同様、15〜22%前後が健全目安で、26%を超えると公共事業や福祉予算を圧迫（財政硬直化）します。',
    kpi_reorg_pts: '【行革ポイント（改編Pt）】議会承認・条例改正・庁内調整に要する組織改編リソースです。毎月1日に自動回復し、世間の不満度が低いほど・総務部門（予算/人事/法務）が充実しているほど多く回復します。',
    kpi_power: '【権限（所掌パワー）】自機関が抱えている業務細目の権限合計です。業務を抱え込むと経費と需要が増えますが、権限が増して歳入（補助金配分・許認可）と他機関への交渉影響力が強まります。'
  };

  // 開始年代・現在年に合わせた時代考証ネーミング変換（1965年昭和〜1995年平成〜2025年令和）
  function localizeUnitNameForYear(name, year) {
    if (!name || !year || year >= 2010) return name;
    let out = String(name);
    if (year < 1990) {
      const showaMap = [
        ['行政デジタル推進', '行政事務機械化'],
        ['デジタル推進', '電子計算'],
        ['情報システム推進', '電子計算'],
        ['情報システム', '電子計算'],
        ['デジタル基盤', '電算処理'],
        ['デジタル統括', '電算統計'],
        ['デジタル', '電算'],
        ['DX推進', '事務機械化'],
        ['DX', '電算'],
        ['脱炭素', '公害対策'],
        ['ゼロカーボン', '公害防止'],
        ['こども未来', '児童福祉'],
        ['こども家庭', '児童福祉'],
        ['こども政策', '児童対策'],
        ['子育て支援', '児童福祉'],
        ['地域包括ケア', '老人福祉'],
        ['介護保険', '老人福祉'],
        ['インバウンド', '観光振興'],
        ['シティプロ', '広報公聴'],
        ['危機管理防災', '防災対策'],
        ['危機管理', '防災対策'],
        ['マイナンバー', '住民登録'],
        ['空き家対策', '住宅管理'],
        ['クラウド', '電算']
      ];
      for (let i = 0; i < showaMap.length; i++) {
        out = out.split(showaMap[i][0]).join(showaMap[i][1]);
      }
    } else {
      const heiseiMap = [
        ['行政デジタル推進', '電子自治体推進'],
        ['デジタル推進', 'IT推進'],
        ['デジタル', '情報化'],
        ['DX', 'IT推進'],
        ['脱炭素', '地球環境'],
        ['ゼロカーボン', '温暖化対策'],
        ['マイナンバー', '住基ネット'],
        ['こども未来', '子育て支援'],
        ['インバウンド', '広域観光']
      ];
      for (let i = 0; i < heiseiMap.length; i++) {
        out = out.split(heiseiMap[i][0]).join(heiseiMap[i][1]);
      }
    }
    return out;
  }

  function getAnyDomain(id) {
    return DOMAIN_MAP[id] || ENTERPRISE_DOMAIN_MAP[id] || null;
  }

  GovSim.Data = {
    toWareki,
    formatMoney,
    localizeUnitNameForYear,
    UNIT_TYPES,
    ENTERPRISE_KINDS,
    ENTERPRISE_DOMAINS,
    ENTERPRISE_DOMAIN_MAP,
    getAnyDomain,
    UNIT_TYPE_MAP,
    getUnitTypeMeta,
    NAMING_STYLES,
    EXAM_CATEGORIES,
    EXAM_MAP,
    POSITION_ROLE_TYPES,
    DEFAULT_POSITIONS_BY_TIER,
    DOMAINS,
    DOMAIN_MAP,
    ERAS,
    getEraForYear,
    START_SCENARIOS,
    JOB_TYPES,
    SPECIALIST_JOB_CATALOG,
    ALL_JOB_TYPES,
    JOB_TYPE_FAMILIES,
    DEFAULT_ORG_JOB_PRESETS,
    JOB_TYPE_MAP,
    getJobBaseGroup,
    getJobTypeInfo,
    QUALIFICATIONS,
    QUAL_MAP,
    SCHOOLS_BY_EXAM,
    SURNAME_ENTRIES,
    GIVEN_NAME_POOLS,
    OFFICE_ADDRESSES,
    WELFARE_POLICIES,
    ORG_NAME_POOLS,
    pickRandomOrgName,
    expandTreeWithNamingStyle,
    ORG_TEMPLATES,
    EVENTS,
    HELP_TOOLTIPS
  };
})();
