(function () {
  'use strict';

  const GovSim = (window.GovSim = window.GovSim || {});

  // 和暦フォーマット変換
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
      desc: '戸籍・住民票・印鑑登録・各種証明交付や窓口案内。不足すると市民の不満が直ちに高まる。'
    },
    {
      id: 'tax_rev',
      name: '税務・歳入徴収',
      shortName: '税務歳入',
      category: '総務・財政',
      color: '#eab308',
      baseDemand: 44,
      jobTypes: ['finance', 'admin'],
      quals: ['boki', 'zeirishi_sub'],
      desc: '課税計算・収納管理・滞納整理・財源確保。充足率が高いほど自主財源（歳入）が安定する。'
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
      desc: '予算編成・決算・行財政改革・補助金調整。充足すると組織全体の管理経費ロスを抑制する。'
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
      desc: '職員採用・給与支給・研修・健康労務管理。充足すると職員の疲労回復と採用力が向上する。'
    },
    {
      id: 'legal_audit',
      name: '法務・文書・監査',
      shortName: '法務監査',
      category: '総務・財政',
      color: '#6366f1',
      baseDemand: 34,
      jobTypes: ['finance', 'admin'],
      quals: ['gyosei', 'houmu'],
      desc: '法令・条例審査、公文書管理、情報公開、内部監査。不祥事や情報漏洩リスクを抑える。'
    },
    {
      id: 'disaster',
      name: '防災・危機管理',
      shortName: '防災危機',
      category: '都市・防災',
      color: '#ef4444',
      baseDemand: 36,
      jobTypes: ['civil', 'admin'],
      quals: ['bousai', 'gijutsushi'],
      desc: '防災計画・避難体制・水防・有事の危機管理。災害発生時に需要が爆発的に跳ね上がる。'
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
      desc: '道路・橋梁・上下水道・公営住宅・都市計画。高度成長期や老朽化更新期に大きな人員を要する。'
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
      desc: '廃棄物処理・大気水質規制・公害対策・脱炭素推進。公害問題や猛暑衛生悪化時に急増する。'
    },
    {
      id: 'health_infect',
      name: '保健・感染症対策',
      shortName: '保健感染',
      category: '保健・医療',
      color: '#14b8a6',
      baseDemand: 38,
      jobTypes: ['medical', 'welfare'],
      quals: ['hokenshi', 'ishi', 'kango'],
      desc: '感染症予防・疫学調査・予防接種・健康増進。パンデミック発生時には最優先の増強対象となる。'
    },
    {
      id: 'medical_hosp',
      name: '地域医療・病院政策',
      shortName: '地域医療',
      category: '保健・医療',
      color: '#06b6d4',
      baseDemand: 40,
      jobTypes: ['medical', 'admin'],
      quals: ['ishi', 'hokenshi', 'kango'],
      desc: '救急医療体制・公立病院運営・国民健康保険・医療助成。高齢化や感染症流行と連動して増大する。'
    },
    {
      id: 'elder_welfare',
      name: '高齢者・障害福祉',
      shortName: '高齢福祉',
      category: '市民・福祉',
      color: '#ec4899',
      baseDemand: 42,
      jobTypes: ['welfare', 'medical'],
      quals: ['shakai_fukushi', 'care_mgr'],
      desc: '高齢者介護・障害者支援・生活保護・地域包括ケア。時代が進むにつれて構造的に需要が拡大する。'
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
      desc: '保育所運営・児童手当・学童・学校教育支援。人口急増期や待機児童問題で需要が高まる。'
    },
    {
      id: 'industry_tour',
      name: '産業・商工・観光',
      shortName: '商工観光',
      category: '産業・未来',
      color: '#0ea5e9',
      baseDemand: 36,
      jobTypes: ['admin', 'finance'],
      quals: ['chusho', 'boki'],
      desc: '中小企業融資・企業誘致・商店街支援・観光振興。充足すると地域の経済基盤と将来税収が伸びる。'
    },
    {
      id: 'agri_region',
      name: '農林水産・地域振興',
      shortName: '農林地域',
      category: '産業・未来',
      color: '#84cc16',
      baseDemand: 32,
      jobTypes: ['civil', 'admin'],
      quals: ['doboku', 'bousai'],
      desc: '農地整備・一次産業振興・過疎中山間対策・地域自治振興。地方圏の維持に不可欠な業務。'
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
      desc: '広報紙・報道対応・苦情広聴・市民参画。充足率が高いと世間の不満蓄積を和らげる効果がある。'
    },
    {
      id: 'digital_dx',
      name: '情報システム・DX',
      shortName: '情報DX',
      category: '産業・未来',
      color: '#2563eb',
      baseDemand: 26,
      jobTypes: ['it'],
      quals: ['ap_info', 'it_pass'],
      desc: '基幹電算システム運用・オンライン手続・自治体DX・情報セキュリティ。充足すると全庁の事務効率が上がる。'
    }
  ];

  const DOMAIN_MAP = {};
  DOMAINS.forEach((d) => {
    DOMAIN_MAP[d.id] = d;
  });

  // 時代定義（昭和→平成→令和→近未来）
  const ERAS = [
    {
      id: 'showa_growth',
      startYear: 1960,
      endYear: 1979,
      name: '高度経済成長・インフラ整備期',
      summary: '人口急増と都市化が進み、道路・上下水道・窓口戸籍・公害対策の需要が急拡大する時代。電算化はまだ黎明期。',
      recruitmentEase: 1.15,
      multipliers: {
        civil_reg: 1.25,
        infra_urban: 1.45,
        env_sanitation: 1.20,
        child_edu: 1.25,
        elder_welfare: 0.65,
        digital_dx: 0.45,
        health_infect: 0.90,
        industry_tour: 1.15,
        agri_region: 1.20
      }
    },
    {
      id: 'showa_bubble',
      startYear: 1980,
      endYear: 1994,
      name: '安定成長・行革・都市開発期',
      summary: '大規模開発や商工振興が活発化する一方、行政改革（定員抑制）の要請が強まり、事務の電算化が始まる時代。',
      recruitmentEase: 1.0,
      multipliers: {
        civil_reg: 1.10,
        budget_fin: 1.20,
        infra_urban: 1.30,
        industry_tour: 1.30,
        env_sanitation: 1.10,
        elder_welfare: 0.85,
        digital_dx: 0.75
      }
    },
    {
      id: 'heisei_reform',
      startYear: 1995,
      endYear: 2009,
      name: '地方分権・情報公開・介護創設期',
      summary: '地方分権改革と情報公開が進み、介護保険などの高齢者福祉・防災危機管理・庁内IT化の重要性が急上昇する時代。',
      recruitmentEase: 1.05,
      multipliers: {
        legal_audit: 1.20,
        disaster: 1.25,
        elder_welfare: 1.25,
        medical_hosp: 1.15,
        digital_dx: 1.10,
        pr_citizen: 1.15,
        infra_urban: 1.0
      }
    },
    {
      id: 'heisei_late',
      startYear: 2010,
      endYear: 2023,
      name: '少子高齢化・激甚災害・感染症対応期',
      summary: '高齢化による医療福祉需要の増大、待機児童対策、頻発する自然災害や感染症危機への機動的な組織改編が問われる時代。',
      recruitmentEase: 0.92,
      multipliers: {
        elder_welfare: 1.45,
        medical_hosp: 1.35,
        health_infect: 1.30,
        child_edu: 1.25,
        disaster: 1.35,
        budget_fin: 1.20,
        digital_dx: 1.30,
        civil_reg: 0.95
      }
    },
    {
      id: 'reiwa_dx',
      startYear: 2024,
      endYear: 2039,
      name: '令和DX・複合危機・人材争奪期',
      summary: '生産年齢人口の減少で採用難が進む中、基幹システム標準化・DX、感染症・防災、インフラ老朽化対策の両立が求められる現代。',
      recruitmentEase: 0.82,
      multipliers: {
        digital_dx: 1.70,
        elder_welfare: 1.55,
        medical_hosp: 1.40,
        health_infect: 1.25,
        disaster: 1.40,
        infra_urban: 1.25,
        hr_labor: 1.25,
        civil_reg: 0.88
      }
    },
    {
      id: 'near_future',
      startYear: 2040,
      endYear: 2100,
      name: '超高齢ピーク・スマート自律行政期',
      summary: 'AI・オンライン行政の普及で定型窓口が減る一方、超高齢医療福祉、インフラ縮退再編、高度な危機管理に組織の真価が試される近未来。',
      recruitmentEase: 0.74,
      multipliers: {
        digital_dx: 1.95,
        elder_welfare: 1.75,
        medical_hosp: 1.60,
        disaster: 1.50,
        infra_urban: 1.35,
        legal_audit: 1.30,
        civil_reg: 0.70
      }
    }
  ];

  function getEraForYear(year) {
    for (let i = 0; i < ERAS.length; i++) {
      if (year >= ERAS[i].startYear && year <= ERAS[i].endYear) {
        return ERAS[i];
      }
    }
    return ERAS[ERAS.length - 1];
  }

  // 開始年代シナリオ
  const START_SCENARIOS = [
    {
      year: 2025,
      title: '2025年（令和7年）現代・複合危機スタート',
      badge: 'おすすめ・現代日本風',
      desc: '現代の庁舎からスタート。自治体DX、感染症や異常気象、少子高齢化、若手職員の離職防止など現代的な課題に挑み、近未来へと組織を進化させます。'
    },
    {
      year: 1995,
      title: '1995年（平成7年）変革・分権期スタート',
      badge: '中長期・平成〜令和',
      desc: '紙とハンコ中心の時代からスタート。介護福祉の拡大、防災体制の抜本強化、インターネット普及、そして令和のDXまで30年以上の変遷を体験します。'
    },
    {
      year: 1965,
      title: '1965年（昭和40年）高度成長〜通史スタート',
      badge: '大河モード・昭和〜令和',
      desc: '人口急増とインフラ建設ラッシュの昭和からスタート。公害対策課の新設、バブル、行革、高齢化、デジタル化まで半世紀超の組織改編史を築き上げます。'
    }
  ];

  // 職種区分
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

  // 職位階層
  const RANKS = [
    { id: 'staff', name: '主事・技師', level: 1, salaryMult: 0.82 },
    { id: 'senior', name: '主任・主査', level: 2, salaryMult: 1.0 },
    { id: 'chief', name: '係長・主幹', level: 3, salaryMult: 1.18 },
    { id: 'manager', name: '課長・室長級', level: 4, salaryMult: 1.42 },
    { id: 'director', name: '部長・局長級', level: 5, salaryMult: 1.70 }
  ];

  // 資格マスター
  const QUALIFICATIONS = [
    { id: 'gyosei', name: '行政書士', jobTypes: ['admin', 'finance'] },
    { id: 'boki', name: '日商簿記1級', jobTypes: ['finance', 'admin'] },
    { id: 'zeirishi_sub', name: '税法科目合格', jobTypes: ['finance'] },
    { id: 'sharoushi', name: '社会保険労務士', jobTypes: ['admin', 'finance'] },
    { id: 'eisei', name: '第一種衛生管理者', jobTypes: ['admin', 'medical'] },
    { id: 'houmu', name: 'ビジネス実務法務1級', jobTypes: ['finance', 'admin'] },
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

  // 学歴データ
  const SCHOOLS = {
    admin: [
      '国立東都大学 法学部卒',
      '国立青葉大学 経済学部卒',
      '公立ひばり市立大学 地域政策学部卒',
      '私立早稲田館大学 政治経済学部卒',
      '私立明央大学 法学部卒',
      '私立慶應義塾院大学 総合政策学部卒',
      '国立霞ヶ関大学大学院 公共政策専攻修了',
      '県立第一高等学校 普通科卒'
    ],
    finance: [
      '国立東都大学 経済学部卒',
      '国立一ツ橋商科大学 商学部卒',
      '私立明央大学 商学部会計学科卒',
      '公立ひばり市立大学 経済学部卒',
      '国立青葉大学 法学部卒',
      '県立商業高等学校 会計科卒'
    ],
    civil: [
      '国立東都工業大学 工学部土木工学科卒',
      '国立青葉大学 工学部建築学科卒',
      '私立芝浦理工科大学 都市環境学部卒',
      '国立筑波科学大学大学院 環境工学修了',
      '県立工業高等学校 土木科卒',
      '国立高専 建設システム工学科卒'
    ],
    medical: [
      '国立東都医科大学 医学部公衆衛生学卒',
      '県立保健医療大学 看護保健学部卒',
      '国立青葉大学 医学部保健学科卒',
      '市立看護専門学校 看護学科卒',
      '私立聖路加保健大学 看護学部卒'
    ],
    welfare: [
      '日本社会事業福祉大学 社会福祉学部卒',
      '県立保健福祉大学 人間福祉学部卒',
      '私立東洋文化大学 福祉社会学科卒',
      '公立ひばり短期大学 保育科卒',
      '私立白梅学園大学 子ども教育学部卒'
    ],
    it: [
      '国立電気通信科学大学 情報理工学域卒',
      '私立芝浦理工科大学 情報工学部卒',
      '国立筑波科学大学 情報学群卒',
      '私立未来情報大学 データサイエンス学部卒',
      '中央情報処理専門学校 システム科卒'
    ]
  };

  // 自動生成用姓名
  const SURNAMES = [
    '佐藤', '鈴木', '高橋', '田中', '伊藤', '渡辺', '山本', '中村', '小林', '加藤',
    '吉田', '山田', '佐々木', '山口', '松本', '井上', '木村', '林', '斎藤', '清水',
    '山崎', '森', '池田', '橋本', '阿部', '石川', '山下', '中島', '石井', '小川',
    '前田', '岡田', '長谷川', '藤田', '後藤', '近藤', '村上', '遠藤', '青木', '坂本',
    '斉藤', '福田', '太田', '西村', '藤井', '岡本', '松田', '中川', '中野', '原田',
    '小野', '田村', '竹内', '金子', '和田', '中山', '石田', '上田', '森田', '原',
    '柴田', '酒井', '工藤', '横山', '宮崎', '宮本', '内田', '高木', '安藤', '谷口'
  ];

  const GIVEN_NAMES = [
    '健太', '誠', '翔太', '大輔', '拓也', '直樹', '亮', '和也', '達也', '雄一',
    '浩二', '修', '隆', '豊', '哲也', '剛', '学', '慎一', '正樹', '圭介',
    '陽介', '駿', '蓮', '悠真', '颯太', '大樹', '康平', '智也', '淳', '博之',
    '美咲', '愛', '彩', '麻衣', '沙織', '由美', '恵', '裕子', '陽子', '智子',
    '真由美', '久美子', '綾乃', '遥', '結衣', '葵', '凛', '美穂', '千尋', '奈々',
    '佳奈', '未来', '優子', '香織', '明美', '涼子', '詩織', '菜々子', '明日香', '春香'
  ];

  // 福利厚生・職場環境制度
  const WELFARE_POLICIES = [
    {
      id: 'housing',
      name: '職員宿舎・住居手当拡充',
      costPerStaff: 3.2, // 月額・万円換算のゲーム内コスト指数
      minYear: 1960,
      desc: '住居手当と職員宿舎を手厚くし、毎月の士気維持（+4）と離職抑制（離職率-30%）に効果を発揮する。',
      effects: { moraleTargetBonus: 5, quitRateMult: 0.7 }
    },
    {
      id: 'mental_care',
      name: '産業医・メンタルヘルス相談体制',
      costPerStaff: 2.4,
      minYear: 1960,
      desc: '産業医面談と相談窓口を常設。繁忙部署での疲労蓄積を軽減（-22%）し、休職発生を防ぐ。',
      effects: { fatigueGainMult: 0.78 }
    },
    {
      id: 'training_center',
      name: '自治研修所・資格取得助成',
      costPerStaff: 3.0,
      minYear: 1960,
      desc: '体系的な職員研修と資格受験料補助を実施。職員の能力成長速度（+45%）と異動後の習熟速度（+30%）を高める。',
      effects: { skillGrowthMult: 1.45, familiarityGainMult: 1.3 }
    },
    {
      id: 'childcare_balance',
      name: '庁内保育・育児介護両立支援',
      costPerStaff: 2.6,
      minYear: 1975,
      desc: '庁内託児所や時短勤務を整備。士気（+4）と新規採用の応募魅力度（+12%）を高め、中堅職員の定着を促す。',
      effects: { moraleTargetBonus: 4, recruitQualityBonus: 6, quitRateMult: 0.82 }
    },
    {
      id: 'office_it',
      name: 'グループウェア・電子決裁基盤',
      costPerStaff: 3.8,
      minYear: 1985,
      desc: '庁内ネットワークと電子決裁を導入。全係の基礎事務出力（+10%）を高め、縦割り調整ロスを緩和する。',
      effects: { outputMult: 1.10, siloPenaltyMult: 0.85 }
    },
    {
      id: 'flex_telework',
      name: 'フレックス・テレワーク勤務制度',
      costPerStaff: 2.2,
      minYear: 2000,
      desc: '柔軟な勤務時間と在宅勤務を導入。疲労自然回復（+25%）と採用競争力（+8%）が向上する。',
      effects: { fatigueRecoveryMult: 1.25, recruitQualityBonus: 5 }
    },
    {
      id: 'busy_allowance',
      name: '特殊勤務・繁忙対策室手当加算',
      costPerStaff: 2.8,
      minYear: 1960,
      desc: '災害・感染症や窓口繁忙部署へ機動的に手当を支給。高負荷時でも士気低下を防ぎ出力（+7%）を維持する。',
      effects: { outputMult: 1.07, moraleTargetBonus: 3 }
    }
  ];

  // 4種類の組織テンプレート（国・都道府県・市町村・その他団体）
  const ORG_TEMPLATES = [
    {
      tier: 'ministry',
      tierLabel: '国の省庁',
      icon: '🏛️',
      name: '総合内政省',
      subtitle: '中央省庁（制度企画・国家予算・全国危機管理）',
      levels: ['省', '官房・局', '部', '課・室', '係'],
      scale: 1.30,
      baseAnnualGrant: 56000, // 基礎予算規模（万円単位イメージ）
      desc: '国の制度設計・地方交付金・全国防災・感染症基準を統括する中央官庁。大臣官房や各局・部・課・係の5階層構造を持ち、他自治体への波及効果も大きい。',
      domainWeights: {
        budget_fin: 1.40,
        legal_audit: 1.45,
        disaster: 1.30,
        health_infect: 1.25,
        medical_hosp: 1.20,
        digital_dx: 1.30,
        tax_rev: 1.15,
        hr_labor: 1.15,
        infra_urban: 1.10,
        elder_welfare: 1.05,
        child_edu: 1.0,
        industry_tour: 1.05,
        env_sanitation: 0.95,
        agri_region: 0.95,
        pr_citizen: 0.90,
        civil_reg: 0.55
      },
      initialTree: {
        name: '総合内政省',
        levelIndex: 0,
        children: [
          {
            name: '大臣官房',
            levelIndex: 1,
            children: [
              {
                name: '官房総務部',
                levelIndex: 2,
                children: [
                  {
                    name: '秘書人事課',
                    levelIndex: 3,
                    children: [
                      { name: '任用考査係', levelIndex: 4, quota: 5, domains: ['hr_labor'] },
                      { name: '文書法令係', levelIndex: 4, quota: 4, domains: ['legal_audit'] }
                    ]
                  },
                  {
                    name: '会計予算課',
                    levelIndex: 3,
                    children: [
                      { name: '国家予算係', levelIndex: 4, quota: 5, domains: ['budget_fin'] },
                      { name: '広報情報係', levelIndex: 4, quota: 4, domains: ['pr_citizen', 'digital_dx'] }
                    ]
                  }
                ]
              }
            ]
          },
          {
            name: '地方行財政局',
            levelIndex: 1,
            children: [
              {
                name: '自治財政部',
                levelIndex: 2,
                children: [
                  {
                    name: '行政体制課',
                    levelIndex: 3,
                    children: [
                      { name: '地方制度係', levelIndex: 4, quota: 4, domains: ['civil_reg', 'legal_audit'] }
                    ]
                  },
                  {
                    name: '地方税財政課',
                    levelIndex: 3,
                    children: [
                      { name: '交付税係', levelIndex: 4, quota: 5, domains: ['tax_rev', 'budget_fin'] }
                    ]
                  }
                ]
              }
            ]
          },
          {
            name: '社会厚生局',
            levelIndex: 1,
            children: [
              {
                name: '保健福祉部',
                levelIndex: 2,
                children: [
                  {
                    name: '健康防疫課',
                    levelIndex: 3,
                    children: [
                      { name: '感染症対策係', levelIndex: 4, quota: 5, domains: ['health_infect'] },
                      { name: '医療体制係', levelIndex: 4, quota: 5, domains: ['medical_hosp'] }
                    ]
                  },
                  {
                    name: '社会援護課',
                    levelIndex: 3,
                    children: [
                      { name: '高齢福祉基準係', levelIndex: 4, quota: 5, domains: ['elder_welfare'] },
                      { name: '少子化家庭係', levelIndex: 4, quota: 4, domains: ['child_edu'] }
                    ]
                  }
                ]
              }
            ]
          },
          {
            name: '国土防災局',
            levelIndex: 1,
            children: [
              {
                name: '国土整備部',
                levelIndex: 2,
                children: [
                  {
                    name: '都市インフラ課',
                    levelIndex: 3,
                    children: [
                      { name: '幹線整備係', levelIndex: 4, quota: 5, domains: ['infra_urban'] },
                      { name: '環境保全係', levelIndex: 4, quota: 4, domains: ['env_sanitation'] }
                    ]
                  },
                  {
                    name: '危機管理防災課',
                    levelIndex: 3,
                    children: [
                      { name: '広域防災係', levelIndex: 4, quota: 5, domains: ['disaster'] },
                      { name: '地域産業振興係', levelIndex: 4, quota: 4, domains: ['industry_tour', 'agri_region'] }
                    ]
                  }
                ]
              }
            ]
          }
        ]
      }
    },
    {
      tier: 'prefecture',
      tierLabel: '都道府県',
      icon: '🏢',
      name: 'あおば県庁',
      subtitle: '広域自治体（広域医療・河川道路・産業・市町村支援）',
      levels: ['県庁', '部・局', '課・室', '係'],
      scale: 1.12,
      baseAnnualGrant: 46000,
      desc: '国と市町村を結ぶ広域自治体。保健所・医療圏の調整、県道・河川整備、広域防災、産業振興を担うバランスとスケールの大きな組織。',
      domainWeights: {
        medical_hosp: 1.30,
        health_infect: 1.25,
        disaster: 1.25,
        infra_urban: 1.25,
        industry_tour: 1.25,
        agri_region: 1.25,
        env_sanitation: 1.10,
        tax_rev: 1.05,
        budget_fin: 1.05,
        hr_labor: 1.0,
        elder_welfare: 1.0,
        child_edu: 1.0,
        digital_dx: 1.05,
        legal_audit: 1.0,
        pr_citizen: 0.95,
        civil_reg: 0.60
      },
      initialTree: {
        name: 'あおば県庁',
        levelIndex: 0,
        children: [
          {
            name: '総務企画部',
            levelIndex: 1,
            children: [
              {
                name: '人事法制課',
                levelIndex: 2,
                children: [
                  { name: '人事任用係', levelIndex: 3, quota: 5, domains: ['hr_labor'] },
                  { name: '法規文書係', levelIndex: 3, quota: 4, domains: ['legal_audit'] }
                ]
              },
              {
                name: '財政税務課',
                levelIndex: 2,
                children: [
                  { name: '財政予算係', levelIndex: 3, quota: 5, domains: ['budget_fin'] },
                  { name: '県税徴収係', levelIndex: 3, quota: 5, domains: ['tax_rev'] }
                ]
              },
              {
                name: '情報広聴課',
                levelIndex: 2,
                children: [
                  { name: '県民広報係', levelIndex: 3, quota: 4, domains: ['pr_citizen', 'civil_reg'] },
                  { name: '電算統計係', levelIndex: 3, quota: 4, domains: ['digital_dx'] }
                ]
              }
            ]
          },
          {
            name: '健康医療福祉部',
            levelIndex: 1,
            children: [
              {
                name: '薬務感染症課',
                levelIndex: 2,
                children: [
                  { name: '保健防疫係', levelIndex: 3, quota: 5, domains: ['health_infect'] },
                  { name: '地域医療医師係', levelIndex: 3, quota: 5, domains: ['medical_hosp'] }
                ]
              },
              {
                name: '長寿子ども課',
                levelIndex: 2,
                children: [
                  { name: '高齢福祉係', levelIndex: 3, quota: 4, domains: ['elder_welfare'] },
                  { name: '青少年育成係', levelIndex: 3, quota: 4, domains: ['child_edu'] }
                ]
              }
            ]
          },
          {
            name: '県土整備・産業部',
            levelIndex: 1,
            children: [
              {
                name: '道路河川防災課',
                levelIndex: 2,
                children: [
                  { name: '道路都市係', levelIndex: 3, quota: 6, domains: ['infra_urban'] },
                  { name: '危機管理砂防係', levelIndex: 3, quota: 5, domains: ['disaster'] },
                  { name: '環境保全係', levelIndex: 3, quota: 4, domains: ['env_sanitation'] }
                ]
              },
              {
                name: '商工農林課',
                levelIndex: 2,
                children: [
                  { name: '企業誘致観光係', levelIndex: 3, quota: 5, domains: ['industry_tour'] },
                  { name: '農林水産振興係', levelIndex: 3, quota: 4, domains: ['agri_region'] }
                ]
              }
            ]
          }
        ]
      }
    },
    {
      tier: 'municipality',
      tierLabel: '市町村',
      icon: '🏘️',
      name: 'ひばりヶ丘市役所',
      subtitle: '基礎自治体（住民窓口・福祉・ごみ環境・まちづくり）',
      levels: ['市役所', '部', '課・室', '係'],
      scale: 1.0,
      baseAnnualGrant: 39000,
      desc: '住民生活の最前線を担う市役所。戸籍窓口から保育・介護、ごみ衛生、市道管理、保健予防まで全分野の変化がダイレクトに押し寄せる王道ステージ。',
      domainWeights: {
        civil_reg: 1.40,
        elder_welfare: 1.30,
        child_edu: 1.30,
        env_sanitation: 1.25,
        infra_urban: 1.15,
        health_infect: 1.15,
        tax_rev: 1.15,
        pr_citizen: 1.15,
        disaster: 1.10,
        medical_hosp: 1.0,
        digital_dx: 1.05,
        budget_fin: 1.0,
        hr_labor: 1.0,
        industry_tour: 0.95,
        agri_region: 0.90,
        legal_audit: 0.90
      },
      initialTree: {
        name: 'ひばりヶ丘市役所',
        levelIndex: 0,
        children: [
          {
            name: '総務部',
            levelIndex: 1,
            children: [
              {
                name: '総務人事課',
                levelIndex: 2,
                children: [
                  { name: '庶務法制係', levelIndex: 3, quota: 4, domains: ['legal_audit'] },
                  { name: '人事給与係', levelIndex: 3, quota: 4, domains: ['hr_labor'] },
                  { name: '秘書広聴係', levelIndex: 3, quota: 3, domains: ['pr_citizen'] }
                ]
              },
              {
                name: '財政税務課',
                levelIndex: 2,
                children: [
                  { name: '財政予算係', levelIndex: 3, quota: 4, domains: ['budget_fin'] },
                  { name: '市民税収納係', levelIndex: 3, quota: 5, domains: ['tax_rev'] },
                  { name: '電算情報係', levelIndex: 3, quota: 3, domains: ['digital_dx'] }
                ]
              }
            ]
          },
          {
            name: '市民福祉部',
            levelIndex: 1,
            children: [
              {
                name: '市民窓口課',
                levelIndex: 2,
                children: [
                  { name: '戸籍住民係', levelIndex: 3, quota: 6, domains: ['civil_reg'] }
                ]
              },
              {
                name: '福祉子育て課',
                levelIndex: 2,
                children: [
                  { name: '高齢障害福祉係', levelIndex: 3, quota: 5, domains: ['elder_welfare'] },
                  { name: '保育子育て係', levelIndex: 3, quota: 5, domains: ['child_edu'] }
                ]
              },
              {
                name: '健康保険課',
                levelIndex: 2,
                children: [
                  { name: '保健予防係', levelIndex: 3, quota: 4, domains: ['health_infect'] },
                  { name: '国保医療係', levelIndex: 3, quota: 4, domains: ['medical_hosp'] }
                ]
              }
            ]
          },
          {
            name: '都市建設部',
            levelIndex: 1,
            children: [
              {
                name: '建設環境課',
                levelIndex: 2,
                children: [
                  { name: '道路維持係', levelIndex: 3, quota: 5, domains: ['infra_urban'] },
                  { name: '環境清掃係', levelIndex: 3, quota: 5, domains: ['env_sanitation'] },
                  { name: '防災安全係', levelIndex: 3, quota: 4, domains: ['disaster'] }
                ]
              },
              {
                name: '産業振興課',
                levelIndex: 2,
                children: [
                  { name: '商工観光係', levelIndex: 3, quota: 4, domains: ['industry_tour', 'agri_region'] }
                ]
              }
            ]
          }
        ]
      }
    },
    {
      tier: 'agency',
      tierLabel: 'その他団体',
      icon: '🏥',
      name: '地域医療・都市振興公社',
      subtitle: '公社・独立行政法人（病院運営・都市開発・専門事業）',
      levels: ['法人本部', '事業部', '課・室', '係'],
      scale: 0.72,
      baseAnnualGrant: 28000,
      desc: '自治体や国から切り出された専門実働組織（公社・独法）。医療センター運営、都市再開発、産業DX支援など特定事業に強みを持ち、小回りの利く組織改編が可能。',
      domainWeights: {
        medical_hosp: 1.55,
        health_infect: 1.35,
        infra_urban: 1.35,
        industry_tour: 1.30,
        digital_dx: 1.25,
        elder_welfare: 1.20,
        env_sanitation: 1.0,
        disaster: 0.95,
        budget_fin: 0.95,
        hr_labor: 0.95,
        pr_citizen: 0.85,
        legal_audit: 0.80,
        child_edu: 0.75,
        agri_region: 0.80,
        tax_rev: 0.55,
        civil_reg: 0.45
      },
      initialTree: {
        name: '地域医療・都市振興公社',
        levelIndex: 0,
        children: [
          {
            name: '管理本部',
            levelIndex: 1,
            children: [
              {
                name: '総務経理課',
                levelIndex: 2,
                children: [
                  { name: '人事労務係', levelIndex: 3, quota: 4, domains: ['hr_labor', 'legal_audit'] },
                  { name: '財務調達係', levelIndex: 3, quota: 4, domains: ['budget_fin', 'tax_rev'] },
                  { name: '情報広報係', levelIndex: 3, quota: 4, domains: ['digital_dx', 'pr_citizen'] }
                ]
              }
            ]
          },
          {
            name: '医療福祉事業部',
            levelIndex: 1,
            children: [
              {
                name: '総合医療運営課',
                levelIndex: 2,
                children: [
                  { name: '病院救急係', levelIndex: 3, quota: 6, domains: ['medical_hosp'] },
                  { name: '感染予防検診係', levelIndex: 3, quota: 5, domains: ['health_infect'] }
                ]
              },
              {
                name: '地域ケア事業課',
                levelIndex: 2,
                children: [
                  { name: '介護ケア運営係', levelIndex: 3, quota: 5, domains: ['elder_welfare', 'child_edu'] }
                ]
              }
            ]
          },
          {
            name: '都市産業事業部',
            levelIndex: 1,
            children: [
              {
                name: '都市施設整備課',
                levelIndex: 2,
                children: [
                  { name: '施設開発保全係', levelIndex: 3, quota: 5, domains: ['infra_urban', 'disaster'] },
                  { name: '環境資源事業係', levelIndex: 3, quota: 4, domains: ['env_sanitation', 'civil_reg'] }
                ]
              },
              {
                name: '産業プラザ課',
                levelIndex: 2,
                children: [
                  { name: '企業支援交流係', levelIndex: 3, quota: 4, domains: ['industry_tour', 'agri_region'] }
                ]
              }
            ]
          }
        ]
      }
    }
  ];

  // 時代・突発イベント一覧
  const EVENTS = [
    {
      id: 'pandemic_outbreak',
      title: '新型呼吸器感染症の流行拡大',
      severity: 'critical',
      minYear: 1960,
      maxYear: 2100,
      durationDays: 210,
      multipliers: { health_infect: 2.55, medical_hosp: 1.75, pr_citizen: 1.35 },
      desc: '未知の呼吸器感染症が急速に拡大し、発熱相談・疫学調査・病床調整がパンク寸前となっています！',
      hint: '「保健・感染症対策」「地域医療」を担う係・対策室の新設や、保健医療職の集中異動を検討してください。'
    },
    {
      id: 'heavy_rain_flood',
      title: '記録的集中豪雨と河川氾濫危機',
      severity: 'critical',
      minYear: 1960,
      maxYear: 2100,
      durationDays: 120,
      multipliers: { disaster: 2.50, infra_urban: 1.70, elder_welfare: 1.25 },
      desc: '線状降水帯による記録的豪雨が発生。避難所運営、堤防・道路の応急復旧に膨大な行政需要が発生しています。',
      hint: '「防災・危機管理」「都市基盤・土木建築」の人員枠と技術職配置を急ぎ確認してください。'
    },
    {
      id: 'industrial_pollution',
      title: '工場ばい煙・水質汚濁問題の深刻化',
      severity: 'high',
      minYear: 1960,
      maxYear: 1998,
      durationDays: 240,
      multipliers: { env_sanitation: 2.35, health_infect: 1.40, legal_audit: 1.30 },
      desc: '急速な工業化に伴い河川汚濁とぜんそく被害への住民運動が激化。専門の公害規制組織が求められています。',
      hint: '既存の衛生係から独立した「公害対策係／環境課」の新設・昇格が効果的です。'
    },
    {
      id: 'window_congestion',
      title: '春の転出入ピークで窓口3時間待ち炎上',
      severity: 'medium',
      minYear: 1960,
      maxYear: 2045,
      durationDays: 95,
      multipliers: { civil_reg: 2.15, pr_citizen: 1.50, digital_dx: 1.30 },
      desc: '窓口の待ち時間が3時間を超え、新聞・SNSで批判が殺到しています。応援体制かオンライン化が必要です。',
      hint: '「戸籍・窓口サービス」の定員増強や、「情報システム・DX」強化で乗り切りましょう。'
    },
    {
      id: 'dx_standardization',
      title: '基幹業務システムの全国標準化・DX法施行',
      severity: 'high',
      minYear: 2018,
      maxYear: 2100,
      durationDays: 240,
      multipliers: { digital_dx: 2.35, legal_audit: 1.35, budget_fin: 1.25 },
      desc: '国主導の基幹システム標準化とオンライン手続移行期限が迫り、情報部門の業務量が急増しています。',
      hint: '旧来の「電算係」を「DX推進課・室」へ拡充し、情報職を採用・集約する好機です。'
    },
    {
      id: 'care_insurance_wave',
      title: '介護・地域包括ケア需要の急膨張',
      severity: 'high',
      minYear: 1995,
      maxYear: 2100,
      durationDays: 220,
      multipliers: { elder_welfare: 2.05, medical_hosp: 1.45 },
      desc: '要介護認定や高齢者見守り相談が急増し、福祉窓口の審査遅延が深刻化しています。',
      hint: '福祉部門の係を「高齢介護」と「障害・生活支援」に分課・分係すると効率が上がります。'
    },
    {
      id: 'childcare_waitlist',
      title: '待機児童問題と子育て支援拡充要求',
      severity: 'medium',
      minYear: 1970,
      maxYear: 2045,
      durationDays: 180,
      multipliers: { child_edu: 2.15, infra_urban: 1.25 },
      desc: '共働き世帯の増加で保育所入所希望が殺到。「子育て支援の専任組織を作るべきだ」と世論が高まっています。',
      hint: '「子育て・教育支援」担当係の定員増や「こども家庭課」への再編を検討しましょう。'
    },
    {
      id: 'admin_reform_pressure',
      title: '行財政改革・スリム化勧告',
      severity: 'medium',
      minYear: 1978,
      maxYear: 2100,
      durationDays: 180,
      grantMod: 0.93,
      multipliers: { budget_fin: 1.95, hr_labor: 1.45, legal_audit: 1.30 },
      desc: '景気後退を受け、審議会から「部課の乱立抑制と予算査定の厳格化」を求める答申が出されました（期間中交付金-7%）。',
      hint: '遊休化した係の統合や二重行政の解消、「予算・行財政管理」の充実で財政を引き締めましょう。'
    },
    {
      id: 'new_town_boom',
      title: '大規模ニュータウン開発・人口急増',
      severity: 'medium',
      minYear: 1960,
      maxYear: 1995,
      durationDays: 210,
      grantMod: 1.06,
      multipliers: { infra_urban: 1.85, civil_reg: 1.65, child_edu: 1.65 },
      desc: '大型団地の入居が始まり、上下水道・学校整備・転入手続が一気に押し寄せています（税収・交付金+6%）。',
      hint: '土木建築と窓口・教育の定員をバランスよく拡大しましょう。'
    },
    {
      id: 'data_leak_scandal',
      title: '公文書紛失・情報管理インシデント問題',
      severity: 'high',
      minYear: 1988,
      maxYear: 2100,
      durationDays: 140,
      multipliers: { legal_audit: 2.30, digital_dx: 1.65, pr_citizen: 1.55 },
      desc: '委託先での個人情報管理不備が発覚し、全庁の文書監査・セキュリティ総点検と記者会見対応に追われています。',
      hint: '「法務・文書・監査」と「情報システム・DX」の体制手当てで早期鎮静化を図りましょう。'
    },
    {
      id: 'hospital_doctor_shortage',
      title: '救急搬送困難事案の急増と地域医療危機',
      severity: 'high',
      minYear: 1995,
      maxYear: 2100,
      durationDays: 190,
      multipliers: { medical_hosp: 2.25, health_infect: 1.35 },
      desc: '夜間救急の受け入れ先不足が社会問題化し、地域医療連携と公立病院支援の抜本強化が求められています。',
      hint: '「地域医療・病院政策」の専任係強化や医療職の確保を進めましょう。'
    },
    {
      id: 'aging_infra_crisis',
      title: '橋梁・水道管の老朽化陥没トラブル',
      severity: 'high',
      minYear: 2005,
      maxYear: 2100,
      durationDays: 180,
      multipliers: { infra_urban: 2.15, disaster: 1.45, budget_fin: 1.25 },
      desc: '高度成長期に整備された水道管の破裂が相次ぎ、インフラ長寿命化計画と緊急点検が急務となっています。',
      hint: '土木・建築技師を「都市基盤・土木建築」担当係へ重点配置しましょう。'
    },
    {
      id: 'enterprise_invite',
      title: '先端半導体・次世代産業団地の誘致合戦',
      severity: 'medium',
      minYear: 1980,
      maxYear: 2100,
      durationDays: 170,
      grantMod: 1.05,
      multipliers: { industry_tour: 2.20, infra_urban: 1.40, env_sanitation: 1.25 },
      desc: '大型企業拠点の立地検討が始まり、企業誘致・用地整備・環境アセスメントの迅速なワンストップ対応が求められています。',
      hint: '「産業・商工・観光」を充足させると地域の税収成長にも好影響があります。'
    },
    {
      id: 'overwork_assembly',
      title: '職員の長時間残業・休職問題が議会で追及',
      severity: 'medium',
      minYear: 1990,
      maxYear: 2100,
      durationDays: 130,
      multipliers: { hr_labor: 2.15, budget_fin: 1.30 },
      desc: '特定部署への業務偏重による残業過多が報道され、働き方改革と定員再配分が強く求められています。',
      hint: '「人事・組織労務」の強化、福利厚生（メンタルケア等）の導入、過密部署の分割を行いましょう。'
    },
    {
      id: 'heatwave_pest',
      title: '記録的猛暑と衛生・農作物被害の拡大',
      severity: 'medium',
      minYear: 2000,
      maxYear: 2100,
      durationDays: 120,
      multipliers: { env_sanitation: 1.90, agri_region: 1.85, health_infect: 1.35 },
      desc: '異常猛暑により熱中症救急、ごみ収集衛生問題、農作物被害が同時多発しています。',
      hint: '「環境・公害・衛生」と「農林水産・地域振興」の応援体制を整えましょう。'
    },
    {
      id: 'decentralization_transfer',
      title: '国からの大幅権限移譲・法定受託事務の拡大',
      severity: 'high',
      minYear: 1995,
      maxYear: 2100,
      durationDays: 200,
      grantMod: 1.04,
      multipliers: { legal_audit: 1.65, elder_welfare: 1.45, env_sanitation: 1.45, civil_reg: 1.35 },
      desc: '法改正により許認可・福祉・環境基準の事務が一斉に移管され、現場の所掌整理が急務となっています。',
      hint: '1つの係に業務を詰め込みすぎず、必要に応じて係の新設・分掌見直しを行いましょう。'
    }
  ];

  GovSim.Data = {
    toWareki,
    DOMAINS,
    DOMAIN_MAP,
    ERAS,
    getEraForYear,
    START_SCENARIOS,
    JOB_TYPES,
    JOB_TYPE_MAP,
    RANKS,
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
