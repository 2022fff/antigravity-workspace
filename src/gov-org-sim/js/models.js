(function () {
  'use strict';

  const GovSim = (window.GovSim = window.GovSim || {});
  const Data = GovSim.Data;

  function nextId(state, prefix) {
    state.seq = (state.seq || 100) + 1;
    return `${prefix}_${state.seq}`;
  }

  function pick(arr) {
    return arr[Math.floor(Math.random() * arr.length)];
  }

  function randInt(min, max) {
    return Math.floor(Math.random() * (max - min + 1)) + min;
  }

  function clamp(val, min, max) {
    return Math.max(min, Math.min(max, val));
  }

  function formatDateFull(date) {
    return `${date.year}年（${Data.toWareki(date.year)}）${date.month}月${date.day}日`;
  }

  function formatYearMonth(date) {
    return `${date.year}年（${Data.toWareki(date.year)}）${date.month}月`;
  }

  function formatDateShort(date) {
    const m = String(date.month).padStart(2, '0');
    const d = String(date.day).padStart(2, '0');
    return `${date.year}/${m}/${d}`;
  }

  // 職員1名の自動生成
  function generateStaff(state, org, opts) {
    opts = opts || {};
    const year = state.date.year;
    const jobType = opts.jobType || pick(Data.JOB_TYPES).id;
    const isNewGrad = Boolean(opts.isNewGrad);
    const qualityBonus = opts.qualityBonus || 0;

    const surname = pick(Data.SURNAMES);
    const given = pick(Data.GIVEN_NAMES);
    const name = `${surname} ${given}`;

    const educationList = Data.SCHOOLS[jobType] || Data.SCHOOLS.admin;
    const education = pick(educationList);
    const isHighSchool = education.indexOf('高等学校') !== -1;
    const isGradSchool = education.indexOf('大学院') !== -1;

    let age;
    if (isNewGrad) {
      age = isHighSchool ? 18 : isGradSchool ? 24 : 22;
    } else if (typeof opts.age === 'number') {
      age = opts.age;
    } else {
      age = randInt(22, 57);
    }

    const baseJoinAge = isHighSchool ? 18 : isGradSchool ? 24 : 22;
    const maxCareer = Math.max(0, age - baseJoinAge);
    const serviceYears = isNewGrad ? 0 : opts.midCareer ? randInt(0, Math.min(4, maxCareer)) : maxCareer;
    const joinYear = year - serviceYears;

    // 職位決定
    let rankIndex = 0;
    if (typeof opts.rankIndex === 'number') {
      rankIndex = opts.rankIndex;
    } else if (age >= 52 && serviceYears >= 20) {
      rankIndex = Math.random() < 0.35 ? 4 : 3;
    } else if (age >= 43 && serviceYears >= 14) {
      rankIndex = Math.random() < 0.55 ? 3 : 2;
    } else if (age >= 34 && serviceYears >= 8) {
      rankIndex = Math.random() < 0.65 ? 2 : 1;
    } else if (age >= 27 && serviceYears >= 4) {
      rankIndex = 1;
    }

    // 得意分野（職種に合う分野を優先して1〜2個）
    const matchingDomains = Data.DOMAINS.filter((d) => d.jobTypes.indexOf(jobType) !== -1);
    const otherDomains = Data.DOMAINS.filter((d) => d.jobTypes.indexOf(jobType) === -1);
    const specialties = [];
    if (matchingDomains.length > 0) {
      specialties.push(pick(matchingDomains).id);
    } else {
      specialties.push(pick(Data.DOMAINS).id);
    }
    if (Math.random() < 0.65) {
      const pool = Math.random() < 0.7 && matchingDomains.length > 1 ? matchingDomains : otherDomains;
      const second = pick(pool).id;
      if (specialties.indexOf(second) === -1) {
        specialties.push(second);
      }
    }

    // 資格付与
    const candidateQuals = Data.QUALIFICATIONS.filter((q) => q.jobTypes.indexOf(jobType) !== -1);
    const qualifications = [];
    const qualChance = (jobType === 'medical' || jobType === 'welfare' || jobType === 'civil' ? 0.72 : 0.42) + (isGradSchool ? 0.15 : 0);
    if (candidateQuals.length > 0 && Math.random() < qualChance) {
      qualifications.push(pick(candidateQuals).id);
      if (age >= 30 && candidateQuals.length > 1 && Math.random() < 0.28) {
        const q2 = pick(candidateQuals).id;
        if (qualifications.indexOf(q2) === -1) qualifications.push(q2);
      }
    }

    // 経験年数・学歴・採用補正を加味した基礎能力
    const expBoost = Math.min(18, Math.floor(serviceYears * 0.65));
    const gradBoost = isGradSchool ? 5 : 0;
    const baseMin = 42 + Math.floor(qualityBonus * 0.5);
    const baseMax = 72 + Math.floor(qualityBonus * 0.7);

    const clerical = clamp(randInt(baseMin, baseMax) + expBoost, 32, 96);
    const policy = clamp(randInt(baseMin - 4, baseMax) + gradBoost + Math.floor(expBoost * 0.8), 28, 96);
    const coordination = clamp(randInt(baseMin - 5, baseMax - 2) + expBoost + rankIndex * 3, 28, 96);
    const expertise = clamp(
      randInt(baseMin, baseMax + 4) + qualifications.length * 6 + gradBoost + Math.floor(expBoost * 0.7),
      35,
      98
    );

    const id = nextId(state, 'st');
    const unitId = opts.unitId || null;
    const unitName = unitId ? getUnitNameById(org, unitId) : '人事待機枠';

    const careerLog = [];
    if (!isNewGrad && joinYear < year) {
      careerLog.push({
        dateStr: `${joinYear}年4月`,
        text: `${org.name}に入庁（${Data.JOB_TYPE_MAP[jobType].name}）`
      });
    }
    careerLog.push({
      dateStr: `${year}年${state.date.month}月`,
      text: isNewGrad
        ? `新規採用・${unitName}へ配属`
        : opts.midCareer
        ? `中途専門採用・${unitName}へ配属`
        : `${unitName}在籍`
    });

    return {
      id,
      name,
      age,
      joinYear,
      serviceYears,
      jobType,
      rankIndex,
      education,
      qualifications,
      specialties,
      stats: {
        clerical,
        policy,
        coordination,
        expertise
      },
      morale: randInt(72, 88),
      fatigue: isNewGrad ? randInt(5, 14) : randInt(10, 24),
      familiarity: isNewGrad || opts.midCareer ? 45 : randInt(74, 95),
      tenureMonths: isNewGrad || opts.midCareer ? 0 : randInt(6, 42),
      unitId,
      careerLog
    };
  }

  function getUnitById(org, unitId) {
    if (!unitId) return null;
    for (let i = 0; i < org.units.length; i++) {
      if (org.units[i].id === unitId) return org.units[i];
    }
    return null;
  }

  function getUnitNameById(org, unitId) {
    const u = getUnitById(org, unitId);
    return u ? u.name : '人事待機枠';
  }

  function getUnitPathNames(org, unitId) {
    const names = [];
    let cur = getUnitById(org, unitId);
    let guard = 0;
    while (cur && guard < 12) {
      if (cur.parentId !== null) {
        names.unshift(cur.name);
      }
      cur = getUnitById(org, cur.parentId);
      guard++;
    }
    return names.length > 0 ? names.join(' › ') : org.name;
  }

  function getChildrenUnits(org, parentId) {
    return org.units.filter((u) => u.parentId === parentId);
  }

  function getDescendantUnitIds(org, rootUnitId) {
    const result = [];
    const stack = [rootUnitId];
    while (stack.length > 0) {
      const current = stack.pop();
      const children = getChildrenUnits(org, current);
      for (let i = 0; i < children.length; i++) {
        result.push(children[i].id);
        stack.push(children[i].id);
      }
    }
    return result;
  }

  // 実働部署（所掌業務を持つ部署、または最下層係）かどうか
  function isOperationalUnit(org, unit) {
    if (!unit || unit.parentId === null) return false;
    const children = getChildrenUnits(org, unit.id);
    return children.length === 0 || (unit.domains && unit.domains.length > 0);
  }

  // 部署（傘下含む）の集計ステータスを取得
  function getUnitAggregate(org, unitId) {
    const unit = getUnitById(org, unitId);
    if (!unit) return { headcount: 0, quota: 0, directHeadcount: 0 };
    const descIds = [unitId].concat(getDescendantUnitIds(org, unitId));
    const idSet = {};
    descIds.forEach((id) => {
      idSet[id] = true;
    });

    let headcount = 0;
    let directHeadcount = 0;
    for (let i = 0; i < org.staff.length; i++) {
      const uid = org.staff[i].unitId;
      if (uid && idSet[uid]) {
        headcount++;
        if (uid === unitId) directHeadcount++;
      }
    }

    let quota = 0;
    for (let i = 0; i < descIds.length; i++) {
      const u = getUnitById(org, descIds[i]);
      if (u && getChildrenUnits(org, u.id).length === 0) {
        quota += u.quota || 0;
      } else if (u && u.domains && u.domains.length > 0 && u.quota) {
        quota += u.quota || 0;
      }
    }

    return {
      headcount,
      quota,
      directHeadcount
    };
  }

  // 初期ツリー再帰展開
  function buildInitialUnits(state, org, node, parentId) {
    const id = nextId(state, 'u');
    const hasChildren = node.children && node.children.length > 0;
    const unit = {
      id,
      name: node.name,
      parentId: parentId || null,
      levelIndex: node.levelIndex || 0,
      quota: hasChildren ? 0 : node.quota || 4,
      domains: node.domains ? node.domains.slice() : [],
      foundedDate: formatYearMonth(state.date),
      lineage: [
        {
          dateStr: formatYearMonth(state.date),
          type: 'create',
          text:
            parentId === null
              ? `${node.name} 初期編成`
              : `初期設置（定員${hasChildren ? '傘下合算' : (node.quota || 4) + '名'}）`
        }
      ]
    };
    org.units.push(unit);

    if (hasChildren) {
      for (let i = 0; i < node.children.length; i++) {
        buildInitialUnits(state, org, node.children[i], id);
      }
    }
    return id;
  }

  // 履歴記録追加
  function addHistory(state, org, entry) {
    org.history.unshift({
      id: nextId(state, 'hist'),
      dateStr: formatDateFull(state.date),
      shortDate: formatDateShort(state.date),
      year: state.date.year,
      month: state.date.month,
      category: entry.category || 'reorg',
      subType: entry.subType || 'general',
      title: entry.title,
      detail: entry.detail || '',
      memo: entry.memo || ''
    });
    if (org.history.length > 300) {
      org.history.length = 300;
    }
  }

  // 組織図スナップショット保存（過去時点との比較用）
  function captureSnapshot(state, org, label, triggerType) {
    function serializeNode(unitId) {
      const u = getUnitById(org, unitId);
      if (!u) return null;
      const agg = getUnitAggregate(org, unitId);
      const children = getChildrenUnits(org, unitId)
        .map((c) => serializeNode(c.id))
        .filter(Boolean);
      return {
        id: u.id,
        name: u.name,
        levelLabel: org.levels[u.levelIndex] || '部署',
        levelIndex: u.levelIndex,
        headcount: agg.headcount,
        quota: agg.quota,
        domains: (u.domains || []).slice(),
        children
      };
    }

    const rootTree = serializeNode(org.rootUnitId);
    const totalQuota = rootTree ? rootTree.quota : 0;
    const staffCount = org.staff.length;
    const activeOperationalCount = org.units.filter((u) => u.parentId !== null && getChildrenUnits(org, u.id).length === 0).length;
    const middleDeptCount = org.units.filter((u) => u.parentId !== null && getChildrenUnits(org, u.id).length > 0).length;

    let fulfillmentSum = 0;
    Data.DOMAINS.forEach((d) => {
      const st = org.domainStats && org.domainStats[d.id];
      fulfillmentSum += st ? Math.min(130, st.fulfillment) : 100;
    });
    const fulfillmentAvg = Math.round(fulfillmentSum / Data.DOMAINS.length);

    const snap = {
      id: nextId(state, 'snap'),
      label: label || `${formatYearMonth(state.date)} 編成`,
      dateStr: formatDateFull(state.date),
      shortDate: formatDateShort(state.date),
      year: state.date.year,
      month: state.date.month,
      day: state.date.day,
      trigger: triggerType || 'auto',
      stats: {
        staffCount,
        quotaTotal: totalQuota,
        sectionCount: activeOperationalCount,
        deptCount: middleDeptCount,
        dissatisfaction: Math.round(org.dissatisfaction * 10) / 10,
        fulfillmentAvg,
        fund: Math.round(org.finance.fund),
        monthlyBalance: Math.round(org.finance.lastMonthlyBalance || 0)
      },
      tree: rootTree
    };

    // 同日かつ両方reorgの場合は最新状態に上書きしてスナップショット肥大化を防ぐ
    if (
      org.snapshots.length > 0 &&
      triggerType === 'reorg' &&
      org.snapshots[0].trigger === 'reorg' &&
      org.snapshots[0].year === state.date.year &&
      org.snapshots[0].month === state.date.month &&
      org.snapshots[0].day === state.date.day
    ) {
      snap.id = org.snapshots[0].id;
      org.snapshots[0] = snap;
    } else {
      org.snapshots.unshift(snap);
      if (org.snapshots.length > 90) {
        // 最初の初期スナップショットは必ず残す
        const oldest = org.snapshots[org.snapshots.length - 1];
        org.snapshots.length = 89;
        org.snapshots.push(oldest);
      }
    }
    return snap;
  }

  // テンプレートから1つの組織（Organization）を生成
  function createOrganization(state, template, aiControlled) {
    const org = {
      id: `org_${template.tier}`,
      tier: template.tier,
      tierLabel: template.tierLabel,
      icon: template.icon,
      name: template.name,
      subtitle: template.subtitle,
      desc: template.desc,
      levels: template.levels.slice(),
      scale: template.scale,
      baseAnnualGrant: template.baseAnnualGrant,
      domainWeights: Object.assign({}, template.domainWeights),
      aiControlled: Boolean(aiControlled),
      rootUnitId: null,
      units: [],
      abolishedUnits: [],
      staff: [],
      hrPolicy: {
        salaryIndex: 100, // 80〜125（基準100）
        annualRecruitCount: Math.max(3, Math.round(4 * template.scale)),
        recruitFocusJob: 'auto', // 'auto' または職種ID
        welfare: {
          housing: false,
          mental_care: false,
          training_center: state.date.year >= 1980,
          childcare_balance: false,
          office_it: state.date.year >= 2010,
          flex_telework: false,
          busy_allowance: false
        }
      },
      finance: {
        fund: Math.round(template.baseAnnualGrant * 0.48),
        lastMonthlyRevenue: 0,
        lastMonthlySalary: 0,
        lastMonthlyWelfare: 0,
        lastMonthlyOverhead: 0,
        lastMonthlyBalance: 0,
        economyGrowthBonus: 0
      },
      dissatisfaction: 12.0, // 0〜100（世間の不満度）
      trustRating: 74.0, // 行政信頼度
      domainStats: {},
      metricsHistory: [], // 長期推移グラフ用
      history: [],
      snapshots: []
    };

    // 初期ツリー生成
    org.rootUnitId = buildInitialUnits(state, org, template.initialTree, null);

    // 各末端係に初期職員を定員の約92〜100%配置
    const leafUnits = org.units.filter((u) => u.parentId !== null && getChildrenUnits(org, u.id).length === 0);
    for (let i = 0; i < leafUnits.length; i++) {
      const leaf = leafUnits[i];
      const primaryDomainId = leaf.domains[0] || 'civil_reg';
      const domainDef = Data.DOMAIN_MAP[primaryDomainId] || Data.DOMAINS[0];
      const count = Math.max(2, leaf.quota - (Math.random() < 0.25 ? 1 : 0));

      for (let c = 0; c < count; c++) {
        const preferredJob = c === 0 ? domainDef.jobTypes[0] : pick(domainDef.jobTypes);
        const rankIdx = c === 0 ? 2 : undefined; // 最低1名は係長級
        const st = generateStaff(state, org, {
          jobType: preferredJob,
          unitId: leaf.id,
          rankIndex: rankIdx
        });
        // 第一担当分野を得意分野に含めやすくする
        if (st.specialties.indexOf(primaryDomainId) === -1 && Math.random() < 0.7) {
          st.specialties[0] = primaryDomainId;
        }
        org.staff.push(st);
      }
    }

    // ドメイン統計初期化
    Data.DOMAINS.forEach((d) => {
      org.domainStats[d.id] = {
        demand: Math.round(d.baseDemand * (org.domainWeights[d.id] || 1) * org.scale),
        capacity: Math.round(d.baseDemand * (org.domainWeights[d.id] || 1) * org.scale),
        fulfillment: 100,
        backlog: 0,
        assignedUnits: 1
      };
    });

    addHistory(state, org, {
      category: 'event',
      subType: 'founding',
      title: `${org.name} 運営開始（${Data.getEraForYear(state.date.year).name}）`,
      detail: `初期職員数 ${org.staff.length}名・実働 ${leafUnits.length}係体制で行政運営を開始しました。`
    });

    return org;
  }

  // ====== 組織改編アクション群 ======

  // 1. 部署の新設
  function createUnitAction(state, org, params) {
    const parent = getUnitById(org, params.parentId);
    if (!parent) return { ok: false, error: '上位部署が見つかりません。' };
    const name = (params.name || '').trim();
    if (!name) return { ok: false, error: '部署名を入力してください。' };

    const maxLevel = org.levels.length - 1;
    const levelIndex = clamp(
      typeof params.levelIndex === 'number' ? params.levelIndex : Math.min(maxLevel, parent.levelIndex + 1),
      1,
      maxLevel
    );
    const quota = clamp(parseInt(params.quota, 10) || 4, 0, 30);
    const domains = Array.isArray(params.domains) ? params.domains.slice() : [];
    const memo = (params.memo || '').trim();

    const newUnit = {
      id: nextId(state, 'u'),
      name,
      parentId: parent.id,
      levelIndex,
      quota,
      domains,
      foundedDate: formatYearMonth(state.date),
      lineage: [
        {
          dateStr: formatYearMonth(state.date),
          type: 'create',
          text: `「${parent.name}」傘下に新設（階層:${org.levels[levelIndex]} / 定員:${quota}名）${memo ? ' ― ' + memo : ''}`
        }
      ]
    };
    org.units.push(newUnit);

    const domainNames = domains.map((id) => (Data.DOMAIN_MAP[id] ? Data.DOMAIN_MAP[id].shortName : id)).join('・');
    addHistory(state, org, {
      category: 'reorg',
      subType: 'create',
      title: `【新設】${parent.name}に「${name}」（${org.levels[levelIndex]}）を設置`,
      detail: `定員 ${quota}名${domainNames ? ' ／ 所掌：' + domainNames : '（統括・中間部署）'}`,
      memo
    });

    // 待機職員の自動初期配属オプション
    if (params.autoFillIdle && quota > 0) {
      const idleStaff = org.staff.filter((s) => s.unitId === null);
      const moveCount = Math.min(quota, idleStaff.length);
      for (let i = 0; i < moveCount; i++) {
        transferStaffAction(state, org, idleStaff[i].id, newUnit.id, true);
      }
    }

    if (GovSim.Sim && GovSim.Sim.recalculateOrg) {
      GovSim.Sim.recalculateOrg(state, org);
    }
    captureSnapshot(state, org, `「${name}」新設`, 'reorg');
    return { ok: true, unit: newUnit };
  }

  // 2. 部署の編集（名称変更・定員変更・所掌業務変更）
  function updateUnitAction(state, org, unitId, params) {
    const unit = getUnitById(org, unitId);
    if (!unit) return { ok: false, error: '対象の部署が見つかりません。' };

    const oldName = unit.name;
    const newName = params.name !== undefined ? String(params.name).trim() : unit.name;
    if (!newName) return { ok: false, error: '部署名を空にはできません。' };

    const changes = [];
    if (newName !== oldName) {
      unit.name = newName;
      changes.push(`名称を「${oldName}」→「${newName}」へ改称`);
    }

    if (unit.parentId !== null) {
      if (params.quota !== undefined) {
        const newQuota = clamp(parseInt(params.quota, 10) || 0, 0, 40);
        if (newQuota !== unit.quota) {
          changes.push(`定員を ${unit.quota}名 → ${newQuota}名へ改定`);
          unit.quota = newQuota;
        }
      }
      if (Array.isArray(params.domains)) {
        const oldKey = (unit.domains || []).slice().sort().join(',');
        const newDomains = params.domains.slice();
        const newKey = newDomains.slice().sort().join(',');
        if (oldKey !== newKey) {
          unit.domains = newDomains;
          const label = newDomains.length
            ? newDomains.map((d) => (Data.DOMAIN_MAP[d] ? Data.DOMAIN_MAP[d].shortName : d)).join('・')
            : '所掌なし';
          changes.push(`所掌業務を［${label}］へ改編`);
          // 業務構成が変わると少し習熟調整が発生
          org.staff.forEach((s) => {
            if (s.unitId === unit.id) {
              s.familiarity = Math.max(48, Math.round(s.familiarity * 0.88));
            }
          });
        }
      }
    }

    if (changes.length === 0) {
      return { ok: true, unchanged: true, unit };
    }

    const memo = (params.memo || '').trim();
    const changeText = changes.join(' ／ ');
    unit.lineage.push({
      dateStr: formatYearMonth(state.date),
      type: newName !== oldName ? 'rename' : 'edit',
      text: `${changeText}${memo ? ' ― ' + memo : ''}`
    });

    addHistory(state, org, {
      category: 'reorg',
      subType: newName !== oldName ? 'rename' : 'update',
      title:
        newName !== oldName
          ? `【改称・改定】「${oldName}」を「${newName}」へ改編`
          : `【定数・分掌改定】「${unit.name}」の編成を見直し`,
      detail: changeText,
      memo
    });

    if (GovSim.Sim && GovSim.Sim.recalculateOrg) {
      GovSim.Sim.recalculateOrg(state, org);
    }
    captureSnapshot(state, org, `「${unit.name}」改編`, 'reorg');
    return { ok: true, unit };
  }

  // 3. 部署の移管（親部署の変更）
  function moveUnitAction(state, org, unitId, newParentId, memo) {
    const unit = getUnitById(org, unitId);
    const newParent = getUnitById(org, newParentId);
    if (!unit || !newParent) return { ok: false, error: '移動元または移動先部署が見つかりません。' };
    if (unit.parentId === null) return { ok: false, error: '最上位機関自体は移管できません。' };
    if (unit.id === newParent.id) return { ok: false, error: '自分自身の下には移管できません。' };

    const desc = getDescendantUnitIds(org, unit.id);
    if (desc.indexOf(newParent.id) !== -1) {
      return { ok: false, error: '自身の傘下にある部署の下へは移管できません。' };
    }
    if (unit.parentId === newParent.id) {
      return { ok: false, error: 'すでにその上位部署の傘下にあります。' };
    }

    const oldParent = getUnitById(org, unit.parentId);
    const oldParentName = oldParent ? oldParent.name : org.name;
    unit.parentId = newParent.id;

    // 親の階層より浅い・同じ場合は1段下へ自動調整
    const maxLevel = org.levels.length - 1;
    if (unit.levelIndex <= newParent.levelIndex) {
      unit.levelIndex = Math.min(maxLevel, newParent.levelIndex + 1);
    }

    const cleanMemo = (memo || '').trim();
    unit.lineage.push({
      dateStr: formatYearMonth(state.date),
      type: 'move',
      text: `上位組織を「${oldParentName}」から「${newParent.name}」へ移管${cleanMemo ? ' ― ' + cleanMemo : ''}`
    });

    addHistory(state, org, {
      category: 'reorg',
      subType: 'move',
      title: `【移管】「${unit.name}」を${oldParentName}から${newParent.name}へ移管`,
      detail: `新所属経路：${getUnitPathNames(org, unit.id)}`,
      memo: cleanMemo
    });

    if (GovSim.Sim && GovSim.Sim.recalculateOrg) {
      GovSim.Sim.recalculateOrg(state, org);
    }
    captureSnapshot(state, org, `「${unit.name}」移管`, 'reorg');
    return { ok: true, unit };
  }

  // 4. 部署の昇格・降格（例：係 → 課・室へ格上げ、課 → 部へ格上げ）
  function changeUnitLevelAction(state, org, unitId, direction, newName, memo) {
    const unit = getUnitById(org, unitId);
    if (!unit || unit.parentId === null) {
      return { ok: false, error: 'この部署の階層は変更できません。' };
    }
    const maxLevel = org.levels.length - 1;
    // direction: 'promote' (levelIndex - 1) または 'demote' (levelIndex + 1)
    const targetLevel = direction === 'promote' ? unit.levelIndex - 1 : unit.levelIndex + 1;
    if (targetLevel < 1 || targetLevel > maxLevel) {
      return { ok: false, error: 'これ以上階層を上げ下げすることはできません。' };
    }

    const oldLevelLabel = org.levels[unit.levelIndex];
    const newLevelLabel = org.levels[targetLevel];
    const oldName = unit.name;
    const currentParent = getUnitById(org, unit.parentId);

    // 昇格時に親と同階層になる場合、1つ上の親（祖父母）の直下へ引き上げる
    if (direction === 'promote' && currentParent && targetLevel <= currentParent.levelIndex && currentParent.parentId) {
      unit.parentId = currentParent.parentId;
    }

    unit.levelIndex = targetLevel;
    if (newName && String(newName).trim()) {
      unit.name = String(newName).trim();
    }

    const actionWord = direction === 'promote' ? '昇格' : '格下げ再編';
    const cleanMemo = (memo || '').trim();
    unit.lineage.push({
      dateStr: formatYearMonth(state.date),
      type: direction,
      text: `${oldLevelLabel}から${newLevelLabel}へ${actionWord}${unit.name !== oldName ? `（「${oldName}」→「${unit.name}」）` : ''}${cleanMemo ? ' ― ' + cleanMemo : ''}`
    });

    addHistory(state, org, {
      category: 'reorg',
      subType: direction,
      title: `【${actionWord}】「${oldName}」を${newLevelLabel}「${unit.name}」へ改組`,
      detail: `${oldLevelLabel} → ${newLevelLabel}（上位：${getUnitNameById(org, unit.parentId)}）`,
      memo: cleanMemo
    });

    if (GovSim.Sim && GovSim.Sim.recalculateOrg) {
      GovSim.Sim.recalculateOrg(state, org);
    }
    captureSnapshot(state, org, `「${unit.name}」${actionWord}`, 'reorg');
    return { ok: true, unit };
  }

  // 5. 2部署の統合（合併）
  function mergeUnitsAction(state, org, primaryUnitId, secondaryUnitId, newName, memo) {
    if (primaryUnitId === secondaryUnitId) {
      return { ok: false, error: '同じ部署同士は統合できません。' };
    }
    const unitA = getUnitById(org, primaryUnitId);
    const unitB = getUnitById(org, secondaryUnitId);
    if (!unitA || !unitB) {
      return { ok: false, error: '統合対象の部署が見つかりません。' };
    }
    if (unitA.parentId === null || unitB.parentId === null) {
      return { ok: false, error: '最上位機関自体は統合できません。' };
    }
    const descA = getDescendantUnitIds(org, unitA.id);
    const descB = getDescendantUnitIds(org, unitB.id);
    if (descA.indexOf(unitB.id) !== -1 || descB.indexOf(unitA.id) !== -1) {
      return { ok: false, error: '親子関係にある部署同士の統合には「廃止」または「昇格・移管」を使用してください。' };
    }

    const oldNameA = unitA.name;
    const oldNameB = unitB.name;
    const finalName = (newName || '').trim() || oldNameA;
    const cleanMemo = (memo || '').trim();

    // 所掌業務のユニーク結合
    const mergedDomains = (unitA.domains || []).slice();
    (unitB.domains || []).forEach((d) => {
      if (mergedDomains.indexOf(d) === -1) mergedDomains.push(d);
    });

    unitA.name = finalName;
    unitA.domains = mergedDomains;
    unitA.quota = clamp((unitA.quota || 0) + (unitB.quota || 0), 0, 45);
    unitA.levelIndex = Math.min(unitA.levelIndex, unitB.levelIndex);

    // unitBの子部署をunitAへ引き継ぎ
    const childrenB = getChildrenUnits(org, unitB.id);
    childrenB.forEach((child) => {
      child.parentId = unitA.id;
      child.lineage.push({
        dateStr: formatYearMonth(state.date),
        type: 'move',
        text: `「${oldNameB}」の統合に伴い「${finalName}」傘下へ編入`
      });
    });

    // unitBの所属職員をunitAへ引き継ぎ
    let movedStaffCount = 0;
    org.staff.forEach((s) => {
      if (s.unitId === unitB.id) {
        s.unitId = unitA.id;
        s.familiarity = Math.max(52, Math.round(s.familiarity * 0.85));
        s.careerLog.push({
          dateStr: formatYearMonth(state.date),
          text: `組織統合により「${oldNameB}」から「${finalName}」へ配置換`
        });
        movedStaffCount++;
      } else if (s.unitId === unitA.id && finalName !== oldNameA) {
        s.careerLog.push({
          dateStr: formatYearMonth(state.date),
          text: `組織統合により所属部署が「${finalName}」に改組`
        });
      }
    });

    // 系譜に両者の統合を刻む
    unitA.lineage.push({
      dateStr: formatYearMonth(state.date),
      type: 'merge',
      text: `「${oldNameA}」と「${oldNameB}」（旧設:${unitB.foundedDate}）を統合し「${finalName}」へ再編${cleanMemo ? ' ― ' + cleanMemo : ''}`
    });

    // unitBを廃止アーカイブへ保存
    const archivedB = Object.assign({}, unitB, {
      abolishedDate: formatYearMonth(state.date),
      abolishedReason: `「${oldNameA}」と統合し「${finalName}」へ発展的解消`,
      successorName: finalName
    });
    archivedB.lineage = unitB.lineage.concat([
      {
        dateStr: formatYearMonth(state.date),
        type: 'abolish',
        text: `「${finalName}」への統合により廃止・継承`
      }
    ]);
    org.abolishedUnits.unshift(archivedB);
    org.units = org.units.filter((u) => u.id !== unitB.id);

    addHistory(state, org, {
      category: 'reorg',
      subType: 'merge',
      title: `【統合】「${oldNameA}」と「${oldNameB}」を統合し「${finalName}」を発足`,
      detail: `職員${movedStaffCount}名・傘下${childrenB.length}部署を継承（新定員 ${unitA.quota}名）`,
      memo: cleanMemo
    });

    if (GovSim.Sim && GovSim.Sim.recalculateOrg) {
      GovSim.Sim.recalculateOrg(state, org);
    }
    captureSnapshot(state, org, `「${finalName}」統合発足`, 'reorg');
    return { ok: true, unit: unitA };
  }

  // 6. 部署の廃止（傘下も含め廃止し、所属職員は人事待機枠へ移動）
  function abolishUnitAction(state, org, unitId, memo) {
    const unit = getUnitById(org, unitId);
    if (!unit) return { ok: false, error: '対象の部署が見つかりません。' };
    if (unit.parentId === null) return { ok: false, error: '最上位機関自体は廃止できません。' };

    const targetIds = [unit.id].concat(getDescendantUnitIds(org, unit.id));
    const idSet = {};
    targetIds.forEach((id) => {
      idSet[id] = true;
    });

    // 最後の1部署になるのを防ぐ
    const remainingUnits = org.units.filter((u) => !idSet[u.id]);
    if (remainingUnits.length <= 1) {
      return { ok: false, error: 'すべての実働部署を廃止することはできません。' };
    }

    let releasedStaff = 0;
    org.staff.forEach((s) => {
      if (s.unitId && idSet[s.unitId]) {
        const prevName = getUnitNameById(org, s.unitId);
        s.unitId = null;
        s.tenureMonths = 0;
        s.careerLog.push({
          dateStr: formatYearMonth(state.date),
          text: `「${prevName}」廃止に伴い人事待機枠へ異動`
        });
        releasedStaff++;
      }
    });

    const cleanMemo = (memo || '').trim();
    targetIds.forEach((id) => {
      const u = getUnitById(org, id);
      if (u) {
        const archived = Object.assign({}, u, {
          abolishedDate: formatYearMonth(state.date),
          abolishedReason: id === unit.id ? cleanMemo || '組織スリム化・改編による廃止' : `上位「${unit.name}」廃止に伴う廃止`,
          successorName: '（廃止・人事待機移管）'
        });
        archived.lineage = u.lineage.concat([
          {
            dateStr: formatYearMonth(state.date),
            type: 'abolish',
            text: `廃止（所属職員は人事待機枠へ移管）${cleanMemo ? ' ― ' + cleanMemo : ''}`
          }
        ]);
        org.abolishedUnits.unshift(archived);
      }
    });

    org.units = remainingUnits;

    addHistory(state, org, {
      category: 'reorg',
      subType: 'abolish',
      title: `【廃止】「${unit.name}」${targetIds.length > 1 ? `（ほか傘下${targetIds.length - 1}部署）` : ''}を廃止`,
      detail: `所属職員 ${releasedStaff}名を人事待機枠へ移管しました。`,
      memo: cleanMemo
    });

    if (GovSim.Sim && GovSim.Sim.recalculateOrg) {
      GovSim.Sim.recalculateOrg(state, org);
    }
    captureSnapshot(state, org, `「${unit.name}」廃止`, 'reorg');
    return { ok: true, releasedStaff };
  }

  // ====== 人事・採用アクション群 ======

  // 個別職員の異動
  function transferStaffAction(state, org, staffId, targetUnitId, silent) {
    const staff = org.staff.find((s) => s.id === staffId);
    if (!staff) return { ok: false, error: '職員が見つかりません。' };
    if (staff.unitId === targetUnitId) return { ok: true, unchanged: true };

    const oldUnitName = getUnitNameById(org, staff.unitId);
    const newUnit = targetUnitId ? getUnitById(org, targetUnitId) : null;
    if (targetUnitId && !newUnit) return { ok: false, error: '異動先部署が見つかりません。' };

    staff.unitId = targetUnitId || null;
    staff.tenureMonths = 0;
    staff.familiarity = targetUnitId ? Math.max(42, Math.round(staff.familiarity * 0.62)) : staff.familiarity;

    const newUnitName = newUnit ? newUnit.name : '人事待機枠';
    staff.careerLog.push({
      dateStr: formatYearMonth(state.date),
      text: `「${oldUnitName}」から「${newUnitName}」へ異動`
    });

    if (!silent) {
      addHistory(state, org, {
        category: 'hr',
        subType: 'transfer',
        title: `【人事異動】${staff.name}（${Data.JOB_TYPE_MAP[staff.jobType].short}）を「${newUnitName}」へ発令`,
        detail: `旧所属：${oldUnitName}`
      });
      if (GovSim.Sim && GovSim.Sim.recalculateOrg) {
        GovSim.Sim.recalculateOrg(state, org);
      }
    }
    return { ok: true, staff };
  }

  // 職員と部署の適性スコア算出
  function scoreStaffForUnit(org, staff, unit) {
    const domains = unit.domains || [];
    if (domains.length === 0) {
      return staff.stats.coordination * 0.6 + staff.stats.clerical * 0.4;
    }
    let best = 0;
    for (let i = 0; i < domains.length; i++) {
      const dom = Data.DOMAIN_MAP[domains[i]];
      if (!dom) continue;
      let sc = (staff.stats.clerical + staff.stats.expertise) * 0.5;
      if (dom.jobTypes.indexOf(staff.jobType) !== -1) sc += 32;
      if (staff.specialties.indexOf(dom.id) !== -1) sc += 20;
      for (let q = 0; q < staff.qualifications.length; q++) {
        if (dom.quals.indexOf(staff.qualifications[q]) !== -1) sc += 18;
      }
      if (sc > best) best = sc;
    }
    return best;
  }

  // 自動適材適所配属（待機職員のみ or 全庁定期異動）
  function autoAssignStaffAction(state, org, onlyIdle) {
    const opUnits = org.units.filter((u) => isOperationalUnit(org, u) && (u.quota > 0 || (u.domains && u.domains.length > 0)));
    if (opUnits.length === 0) {
      return { ok: false, error: '配属先となる実働部署（定員または所掌業務のある係・課）がありません。' };
    }

    let movedCount = 0;
    if (onlyIdle) {
      const idleList = org.staff.filter((s) => s.unitId === null);
      if (idleList.length === 0) {
        return { ok: false, error: '現在、人事待機枠に未配属の職員はいません。' };
      }
      idleList.forEach((st) => {
        // 不足度と適性が高い部署を選ぶ
        let bestUnit = null;
        let bestPriority = -9999;
        opUnits.forEach((u) => {
          const currentCount = org.staff.filter((x) => x.unitId === u.id).length;
          const vacancy = (u.quota || 4) - currentCount;
          let urgency = 0;
          (u.domains || []).forEach((dId) => {
            const ds = org.domainStats && org.domainStats[dId];
            if (ds && ds.fulfillment < 100) urgency += 100 - ds.fulfillment;
          });
          const fit = scoreStaffForUnit(org, st, u);
          const priority = vacancy * 28 + urgency * 0.8 + fit;
          if (priority > bestPriority) {
            bestPriority = priority;
            bestUnit = u;
          }
        });
        if (bestUnit) {
          transferStaffAction(state, org, st.id, bestUnit.id, true);
          movedCount++;
        }
      });

      addHistory(state, org, {
        category: 'hr',
        subType: 'auto_idle',
        title: `【待機職員配属】人事待機中の職員 ${movedCount}名を各部署へ適材配置`,
        detail: '定員の空き状況および専門適性に基づき発令しました。'
      });
    } else {
      // 全庁最適化：各部署の優先枠に対して最も適性の高い職員を割り当て
      const pool = org.staff.slice();
      const assignments = {}; // staffId -> unitId
      const unitCounts = {};
      opUnits.forEach((u) => {
        unitCounts[u.id] = 0;
      });

      // 各部署の緊急度順スロットを作成
      const slots = [];
      opUnits.forEach((u) => {
        const targetCount = Math.max(1, u.quota || 3);
        let urgency = 0;
        (u.domains || []).forEach((dId) => {
          const ds = org.domainStats && org.domainStats[dId];
          if (ds && ds.fulfillment < 105) urgency += 110 - ds.fulfillment;
        });
        for (let idx = 0; idx < targetCount; idx++) {
          slots.push({
            unit: u,
            slotOrder: idx,
            priority: (idx === 0 ? 500 : Math.max(0, 200 - idx * 30)) + urgency
          });
        }
      });
      slots.sort((a, b) => b.priority - a.priority);

      const assignedSet = {};
      for (let i = 0; i < slots.length && Object.keys(assignedSet).length < pool.length; i++) {
        const u = slots[i].unit;
        let bestStaff = null;
        let bestScore = -9999;
        for (let p = 0; p < pool.length; p++) {
          const st = pool[p];
          if (assignedSet[st.id]) continue;
          // 現所属維持ボーナスを入れて不要なシャッフルを抑える
          const stayBonus = st.unitId === u.id ? 18 : 0;
          const rankBonus = slots[i].slotOrder === 0 && st.rankIndex >= 2 ? 16 : 0;
          const sc = scoreStaffForUnit(org, st, u) + stayBonus + rankBonus;
          if (sc > bestScore) {
            bestScore = sc;
            bestStaff = st;
          }
        }
        if (bestStaff) {
          assignedSet[bestStaff.id] = true;
          assignments[bestStaff.id] = u.id;
          unitCounts[u.id]++;
        }
      }

      // 定員より職員が多い場合も余り職員を最も需要逼迫・適性の高い部署へ配属
      pool.forEach((st) => {
        if (!assignedSet[st.id]) {
          let bestU = opUnits[0];
          let bestSc = -9999;
          opUnits.forEach((u) => {
            const sc = scoreStaffForUnit(org, st, u) - unitCounts[u.id] * 6;
            if (sc > bestSc) {
              bestSc = sc;
              bestU = u;
            }
          });
          assignments[st.id] = bestU.id;
          unitCounts[bestU.id]++;
        }
      });

      pool.forEach((st) => {
        const targetId = assignments[st.id];
        if (targetId && st.unitId !== targetId) {
          transferStaffAction(state, org, st.id, targetId, true);
          movedCount++;
        }
      });

      addHistory(state, org, {
        category: 'hr',
        subType: 'reshuffle',
        title: `【全庁適材適所異動】計 ${movedCount}名の配置転換を発令`,
        detail: '保有資格・職種・需要逼迫度に基づき全庁の人員配置を最適化しました。'
      });
    }

    if (GovSim.Sim && GovSim.Sim.recalculateOrg) {
      GovSim.Sim.recalculateOrg(state, org);
    }
    return { ok: true, movedCount };
  }

  // 緊急中途・専門職採用
  function emergencyRecruitAction(state, org, jobType, count, targetUnitId) {
    const num = clamp(parseInt(count, 10) || 1, 1, 10);
    const costPerHead = 280; // 採用・研修費 280万円/人
    const totalCost = num * costPerHead;
    if (org.finance.fund < totalCost) {
      return { ok: false, error: `財政基金が不足しています（必要: ${totalCost.toLocaleString()}万円）。` };
    }

    org.finance.fund -= totalCost;
    const era = Data.getEraForYear(state.date.year);
    const salaryQuality = (org.hrPolicy.salaryIndex - 100) * 0.45;
    const qualityBonus = Math.round(salaryQuality + (era.recruitmentEase - 1) * 15);

    const hired = [];
    for (let i = 0; i < num; i++) {
      const jt = jobType === 'auto' || !jobType ? pick(Data.JOB_TYPES).id : jobType;
      const st = generateStaff(state, org, {
        jobType: jt,
        age: randInt(25, 42),
        midCareer: true,
        qualityBonus,
        unitId: targetUnitId || null
      });
      org.staff.push(st);
      hired.push(st);
    }

    const jtLabel = jobType && Data.JOB_TYPE_MAP[jobType] ? Data.JOB_TYPE_MAP[jobType].name : '総合職種';
    const destLabel = targetUnitId ? getUnitNameById(org, targetUnitId) : '人事待機枠';
    addHistory(state, org, {
      category: 'hr',
      subType: 'recruit',
      title: `【中途・即戦力採用】${jtLabel} ${num}名を緊急採用（配属：${destLabel}）`,
      detail: `採用経費 ${totalCost.toLocaleString()}万円を支出（代表：${hired[0].name} ほか）`
    });

    if (GovSim.Sim && GovSim.Sim.recalculateOrg) {
      GovSim.Sim.recalculateOrg(state, org);
    }
    return { ok: true, hired, totalCost };
  }

  GovSim.Models = {
    nextId,
    pick,
    randInt,
    clamp,
    formatDateFull,
    formatYearMonth,
    formatDateShort,
    generateStaff,
    getUnitById,
    getUnitNameById,
    getUnitPathNames,
    getChildrenUnits,
    getDescendantUnitIds,
    isOperationalUnit,
    getUnitAggregate,
    addHistory,
    captureSnapshot,
    createOrganization,
    createUnitAction,
    updateUnitAction,
    moveUnitAction,
    changeUnitLevelAction,
    mergeUnitsAction,
    abolishUnitAction,
    transferStaffAction,
    scoreStaffForUnit,
    autoAssignStaffAction,
    emergencyRecruitAction
  };
})();
