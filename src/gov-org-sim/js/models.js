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

  // ====== 職制（Position / 独自職名）ヘルパー ======

  function sortPositions(org) {
    org.positions.sort((a, b) => b.grade - a.grade || b.salaryMult - a.salaryMult);
  }

  function getPositionById(org, posId) {
    if (!org || !org.positions) return null;
    for (let i = 0; i < org.positions.length; i++) {
      if (org.positions[i].id === posId) return org.positions[i];
    }
    return org.positions[org.positions.length - 1] || null;
  }

  function findDefaultPositionForGrade(org, targetGrade, preferredRole) {
    const g = clamp(targetGrade, 1, 10);
    let best = null;
    let bestDiff = 999;
    for (let i = 0; i < org.positions.length; i++) {
      const p = org.positions[i];
      const diff = Math.abs(p.grade - g) * 10 + (preferredRole && p.roleType === preferredRole ? 0 : 2) + (p.isCustom ? 1 : 0);
      if (diff < bestDiff) {
        bestDiff = diff;
        best = p;
      }
    }
    return best || org.positions[org.positions.length - 1];
  }

  // 独自職名の新規創設
  function createPositionAction(state, org, params) {
    const name = String(params.name || '').trim();
    if (!name) return { ok: false, error: '職名を入力してください。' };
    if (org.positions.some((p) => p.name === name)) {
      return { ok: false, error: '同名の職がすでに存在します。' };
    }
    const grade = clamp(parseInt(params.grade, 10) || 5, 1, 10);
    const roleType = ['line_manager', 'specialist', 'general'].indexOf(params.roleType) !== -1 ? params.roleType : 'specialist';
    const defaultMult = Number((0.68 + grade * 0.135).toFixed(2));
    const salaryMult = clamp(parseFloat(params.salaryMult) || defaultMult, 0.60, 3.00);

    const newPos = {
      id: nextId(state, 'pos'),
      name,
      grade,
      roleType,
      salaryMult: Math.round(salaryMult * 100) / 100,
      isCustom: true
    };
    org.positions.push(newPos);
    sortPositions(org);

    const roleLabel =
      roleType === 'line_manager' ? 'ライン管理職' : roleType === 'specialist' ? '専門・スタッフ職' : '一般実務職';
    addHistory(state, org, {
      category: 'hr',
      subType: 'position_create',
      title: `【職制創設】新職名「${name}」（${grade}級・${roleLabel}・給与倍率×${newPos.salaryMult}）を制定`,
      detail: '職員カルテおよび人事ボードから職員をこの職に任命できるようになりました。'
    });

    if (GovSim.Sim && GovSim.Sim.recalculateOrg) GovSim.Sim.recalculateOrg(state, org);
    return { ok: true, position: newPos };
  }

  // 既存職名の改称・級・倍率変更
  function updatePositionAction(state, org, posId, params) {
    const pos = getPositionById(org, posId);
    if (!pos) return { ok: false, error: '対象の職が見つかりません。' };
    const newName = params.name !== undefined ? String(params.name).trim() : pos.name;
    if (!newName) return { ok: false, error: '職名を空にはできません。' };

    const oldName = pos.name;
    pos.name = newName;
    if (params.grade !== undefined) pos.grade = clamp(parseInt(params.grade, 10) || pos.grade, 1, 10);
    if (params.roleType && ['line_manager', 'specialist', 'general'].indexOf(params.roleType) !== -1) {
      pos.roleType = params.roleType;
    }
    if (params.salaryMult !== undefined) {
      pos.salaryMult = Math.round(clamp(parseFloat(params.salaryMult) || pos.salaryMult, 0.60, 3.00) * 100) / 100;
    }
    sortPositions(org);

    addHistory(state, org, {
      category: 'hr',
      subType: 'position_update',
      title:
        oldName !== newName
          ? `【職名改称】「${oldName}」を「${newName}」（${pos.grade}級）へ改定`
          : `【職制改定】「${pos.name}」の処遇・級（${pos.grade}級・×${pos.salaryMult}）を改定`,
      detail: ''
    });

    if (GovSim.Sim && GovSim.Sim.recalculateOrg) GovSim.Sim.recalculateOrg(state, org);
    return { ok: true, position: pos };
  }

  // 独自創設職の廃止
  function deletePositionAction(state, org, posId) {
    const pos = getPositionById(org, posId);
    if (!pos || !pos.isCustom) {
      return { ok: false, error: '基本標準職は削除できません（名称変更は可能です）。' };
    }
    if (org.positions.length <= 3) {
      return { ok: false, error: 'これ以上職制を減らすことはできません。' };
    }
    org.positions = org.positions.filter((p) => p.id !== posId);
    const fallback = findDefaultPositionForGrade(org, pos.grade, 'general');
    let reassigned = 0;
    org.staff.forEach((st) => {
      if (st.positionId === posId) {
        st.positionId = fallback.id;
        reassigned++;
      }
    });

    addHistory(state, org, {
      category: 'hr',
      subType: 'position_delete',
      title: `【職制廃止】独自職「${pos.name}」を廃止`,
      detail: reassigned > 0 ? `在職者 ${reassigned}名を「${fallback.name}」へ移行しました。` : ''
    });

    if (GovSim.Sim && GovSim.Sim.recalculateOrg) GovSim.Sim.recalculateOrg(state, org);
    return { ok: true };
  }

  // 個別職員への職名任命（補職・昇格・降格発令）
  function assignStaffPositionAction(state, org, staffId, positionId) {
    const st = org.staff.find((s) => s.id === staffId);
    const pos = getPositionById(org, positionId);
    if (!st || !pos) return { ok: false, error: '職員または職名が見つかりません。' };
    if (st.positionId === pos.id) return { ok: true, unchanged: true };

    const oldPos = getPositionById(org, st.positionId);
    st.positionId = pos.id;
    st.careerLog.push({
      dateStr: formatYearMonth(state.date),
      text: `職名を「${oldPos ? oldPos.name : '旧職'}」から「${pos.name}」（${pos.grade}級）へ発令`
    });

    addHistory(state, org, {
      category: 'hr',
      subType: 'appoint',
      title: `【補職発令】${st.name} を「${pos.name}」（${pos.grade}級）に任命`,
      detail: `所属：${getUnitNameById(org, st.unitId)}`
    });

    if (GovSim.Sim && GovSim.Sim.recalculateOrg) GovSim.Sim.recalculateOrg(state, org);
    return { ok: true, staff: st };
  }

  // ====== 部署・ツリー操作ヘルパー ======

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
    while (cur && guard < 16) {
      if (cur.parentId !== null) names.unshift(cur.name);
      cur = getUnitById(org, cur.parentId);
      guard++;
    }
    return names.length > 0 ? names.join(' › ') : org.name;
  }

  function getUnitDepth(org, unitId) {
    let d = 0;
    let cur = getUnitById(org, unitId);
    while (cur && cur.parentId !== null && d < 15) {
      d++;
      cur = getUnitById(org, cur.parentId);
    }
    return d;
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

  function isOperationalUnit(org, unit) {
    if (!unit || unit.parentId === null) return false;
    if (unit.domains && unit.domains.length > 0) return true;
    const children = getChildrenUnits(org, unit.id);
    return children.length === 0;
  }

  // 高速集計参照（recalculateOrgでキャッシュ済みの場合はO(1)で返却）
  function getUnitAggregate(org, unitId) {
    const u = getUnitById(org, unitId);
    if (!u) return { headcount: 0, quota: 0, directHeadcount: 0, totalSalaryCost: 0 };
    if (u.agg) return u.agg;

    // キャッシュ未生成時のフォールバック
    const descIds = [unitId].concat(getDescendantUnitIds(org, unitId));
    const idSet = {};
    descIds.forEach((id) => {
      idSet[id] = true;
    });
    let headcount = 0;
    let directHeadcount = 0;
    org.staff.forEach((s) => {
      if (s.unitId && idSet[s.unitId]) {
        headcount++;
        if (s.unitId === unitId) directHeadcount++;
      }
    });
    let quota = 0;
    descIds.forEach((id) => {
      const node = getUnitById(org, id);
      if (node && isOperationalUnit(org, node)) {
        quota += node.quota || 0;
      } else if (node && node.quota > 0) {
        quota += node.quota;
      }
    });
    return { headcount, quota, directHeadcount, totalSalaryCost: 0 };
  }

  // ====== 職員生成 ======
  function generateStaff(state, org, opts) {
    opts = opts || {};
    const year = state.date.year;
    const jobType = opts.jobType || pick(Data.JOB_TYPES).id;
    const isNewGrad = Boolean(opts.isNewGrad);
    const qualityBonus = opts.qualityBonus || 0;

    const name = `${pick(Data.SURNAMES)} ${pick(Data.GIVEN_NAMES)}`;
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
      age = randInt(21, 58);
    }

    const baseJoinAge = isHighSchool ? 18 : isGradSchool ? 24 : 22;
    const maxCareer = Math.max(0, age - baseJoinAge);
    const serviceYears = isNewGrad ? 0 : opts.midCareer ? randInt(0, Math.min(5, maxCareer)) : maxCareer;
    const joinYear = year - serviceYears;

    // 年齢・勤続に応じた級（1〜10級）を決定
    let targetGrade = 1;
    let prefRole = 'general';
    if (typeof opts.grade === 'number') {
      targetGrade = opts.grade;
      prefRole = opts.roleType || (targetGrade >= 6 ? 'line_manager' : 'general');
    } else if (isNewGrad) {
      targetGrade = isGradSchool ? 2 : 1;
    } else if (age >= 55 && serviceYears >= 26) {
      targetGrade = Math.random() < 0.25 ? 9 : Math.random() < 0.5 ? 8 : 7;
      prefRole = Math.random() < 0.65 ? 'line_manager' : 'specialist';
    } else if (age >= 47 && serviceYears >= 18) {
      targetGrade = Math.random() < 0.35 ? 7 : Math.random() < 0.6 ? 6 : 5;
      prefRole = Math.random() < 0.55 ? 'line_manager' : 'specialist';
    } else if (age >= 38 && serviceYears >= 11) {
      targetGrade = Math.random() < 0.45 ? 5 : 4;
      prefRole = Math.random() < 0.5 ? 'line_manager' : 'specialist';
    } else if (age >= 30 && serviceYears >= 6) {
      targetGrade = Math.random() < 0.45 ? 4 : 3;
    } else if (age >= 25 && serviceYears >= 2) {
      targetGrade = 2;
    }

    const pos = opts.positionId
      ? getPositionById(org, opts.positionId)
      : findDefaultPositionForGrade(org, targetGrade, prefRole);

    // 得意分野
    const matchingDomains = Data.DOMAINS.filter((d) => d.jobTypes.indexOf(jobType) !== -1);
    const otherDomains = Data.DOMAINS.filter((d) => d.jobTypes.indexOf(jobType) === -1);
    const specialties = [];
    specialties.push((matchingDomains.length > 0 ? pick(matchingDomains) : pick(Data.DOMAINS)).id);
    if (Math.random() < 0.6) {
      const pool = Math.random() < 0.7 && matchingDomains.length > 1 ? matchingDomains : otherDomains;
      const secId = pick(pool).id;
      if (specialties.indexOf(secId) === -1) specialties.push(secId);
    }

    // 資格
    const candidateQuals = Data.QUALIFICATIONS.filter((q) => q.jobTypes.indexOf(jobType) !== -1);
    const qualifications = [];
    const qualChance =
      (jobType === 'medical' || jobType === 'welfare' || jobType === 'civil' ? 0.70 : 0.40) + (isGradSchool ? 0.14 : 0);
    if (candidateQuals.length > 0 && Math.random() < qualChance) {
      qualifications.push(pick(candidateQuals).id);
      if (age >= 31 && candidateQuals.length > 1 && Math.random() < 0.25) {
        const q2 = pick(candidateQuals).id;
        if (qualifications.indexOf(q2) === -1) qualifications.push(q2);
      }
    }

    const expBoost = Math.min(20, Math.floor(serviceYears * 0.62));
    const gradBoost = isGradSchool ? 5 : 0;
    const baseMin = 42 + Math.floor(qualityBonus * 0.5);
    const baseMax = 72 + Math.floor(qualityBonus * 0.7);

    const clerical = clamp(randInt(baseMin, baseMax) + expBoost, 32, 97);
    const policy = clamp(randInt(baseMin - 4, baseMax) + gradBoost + Math.floor(expBoost * 0.8), 28, 97);
    const coordination = clamp(randInt(baseMin - 4, baseMax - 1) + expBoost + Math.floor(pos.grade * 1.6), 28, 97);
    const expertise = clamp(
      randInt(baseMin, baseMax + 4) + qualifications.length * 6 + gradBoost + Math.floor(expBoost * 0.75),
      35,
      98
    );

    const id = nextId(state, 'st');
    const unitId = opts.unitId || null;
    const unitName = unitId ? getUnitNameById(org, unitId) : '人事待機枠';

    const careerLog = [];
    if (!isNewGrad && joinYear < year) {
      careerLog.push({ dateStr: `${joinYear}年4月`, text: `${org.name}入庁（${Data.JOB_TYPE_MAP[jobType].name}）` });
    }
    careerLog.push({
      dateStr: `${year}年${state.date.month}月`,
      text: `${unitName}（${pos.name}）`
    });

    return {
      id,
      name,
      age,
      joinYear,
      serviceYears,
      jobType,
      positionId: pos.id,
      lockedUnit: false, // trueなら自動異動対象外（専任ロック）
      education,
      qualifications,
      specialties,
      stats: { clerical, policy, coordination, expertise },
      morale: randInt(73, 88),
      fatigue: isNewGrad ? randInt(5, 14) : randInt(10, 24),
      familiarity: isNewGrad || opts.midCareer ? 48 : randInt(75, 96),
      tenureMonths: isNewGrad || opts.midCareer ? 0 : randInt(6, 48),
      unitId,
      careerLog
    };
  }

  // 初期ツリー再帰生成
  function buildInitialUnits(state, org, node, parentId) {
    const id = nextId(state, 'u');
    const hasChildren = node.children && node.children.length > 0;
    const typeLabel = node.unitType || (parentId === null ? '本省・本庁' : hasChildren ? '課' : '係');
    const meta = Data.getUnitTypeMeta(typeLabel);

    // 上位統括部局にも局長・部長・課長ポスト用の直属枠（1〜2名）を持たせるとリアル！
    const managerSlot = parentId === null ? 2 : hasChildren ? (meta.overheadTier === 'large' ? 2 : 1) : 0;
    const quota = hasChildren ? managerSlot : node.quota || 12;

    const unit = {
      id,
      name: node.name,
      parentId: parentId || null,
      unitType: typeLabel,
      overheadTier: parentId === null ? 'root' : meta.overheadTier,
      quota,
      domains: node.domains ? node.domains.slice() : [],
      foundedDate: formatYearMonth(state.date),
      lineage: [
        {
          dateStr: formatYearMonth(state.date),
          type: 'create',
          text:
            parentId === null
              ? `${node.name} 初期編成`
              : `初期設置（区分:${typeLabel} ／ 直属定員:${quota}名）`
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
    if (org.history.length > 350) org.history.length = 350;
  }

  function captureSnapshot(state, org, label, triggerType) {
    if (GovSim.Sim && GovSim.Sim.recalculateOrg) {
      GovSim.Sim.recalculateOrg(state, org);
    }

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
        unitType: u.unitType || '部署',
        headcount: agg.headcount,
        quota: agg.quota,
        domains: (u.domains || []).slice(),
        children
      };
    }

    const rootTree = serializeNode(org.rootUnitId);
    const totalQuota = rootTree ? rootTree.quota : 0;
    const staffCount = org.staff.length;
    const sectionCount = org.units.filter((u) => isOperationalUnit(org, u)).length;
    const deptCount = org.units.filter((u) => u.parentId !== null && !isOperationalUnit(org, u)).length;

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
        sectionCount,
        deptCount,
        dissatisfaction: Math.round(org.dissatisfaction * 10) / 10,
        fulfillmentAvg,
        fund: Math.round(org.finance.fund),
        monthlyBalance: Math.round(org.finance.lastMonthlyBalance || 0)
      },
      tree: rootTree
    };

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
      if (org.snapshots.length > 80) {
        const oldest = org.snapshots[org.snapshots.length - 1];
        org.snapshots.length = 79;
        org.snapshots.push(oldest);
      }
    }
    return snap;
  }

  // 組織（Organization）インスタンス生成
  function createOrganization(state, template, aiControlled) {
    const presetKey = template.positionPreset || 'local';
    const basePositions = (Data.DEFAULT_POSITIONS_BY_TIER[presetKey] || Data.DEFAULT_POSITIONS_BY_TIER.local).map((p) =>
      Object.assign({}, p)
    );

    const org = {
      id: `org_${template.tier}`,
      tier: template.tier,
      tierLabel: template.tierLabel,
      icon: template.icon,
      name: template.name,
      subtitle: template.subtitle,
      desc: template.desc,
      domainWeights: Object.assign({}, template.domainWeights),
      aiControlled: Boolean(aiControlled),
      positions: basePositions,
      automation: {
        autoStaffAssign: true, // デフォルトON：マイクロマネジメント不要で自動適材配置！手動こだわり時はOFF可
        autoAnnualRecruit: true,
        autoPromote: true,
        autoQuotaTune: false
      },
      rootUnitId: null,
      units: [],
      abolishedUnits: [],
      staff: [],
      demandScale: 1.0,
      baseAnnualGrant: 100000,
      hrPolicy: {
        salaryIndex: 100,
        annualRecruitCount: 25,
        recruitFocusJob: 'auto',
        welfare: {
          housing: true,
          mental_care: false,
          training_center: state.date.year >= 1980,
          childcare_balance: false,
          office_it: state.date.year >= 2005,
          flex_telework: false,
          busy_allowance: false
        }
      },
      finance: {
        fund: 50000,
        lastMonthlyRevenue: 0,
        lastMonthlySalary: 0,
        lastMonthlyWelfare: 0,
        lastMonthlyOverhead: 0,
        lastMonthlyOperations: 0,
        lastMonthlyBalance: 0,
        economyGrowthBonus: 0
      },
      dissatisfaction: 11.0,
      trustRating: 76.0,
      domainStats: {},
      metricsHistory: [],
      history: [],
      snapshots: []
    };

    sortPositions(org);
    org.rootUnitId = buildInitialUnits(state, org, template.initialTree, null);

    // 各部署（最上位・局長・部長・課長ポスト＋末端各係の係員）に初期職員を生成配置
    org.units.forEach((u) => {
      const children = getChildrenUnits(org, u.id);
      if (u.parentId === null) {
        // 次官・副知事・副市長クラス 2名
        for (let i = 0; i < (u.quota || 2); i++) {
          org.staff.push(generateStaff(state, org, { jobType: 'admin', unitId: u.id, age: randInt(54, 59), grade: 10, roleType: 'line_manager' }));
        }
      } else if (children.length > 0) {
        // 局長・部長・課長・室長ポスト
        const headGrade = u.overheadTier === 'large' ? 9 : 7;
        const count = Math.max(1, u.quota || 1);
        for (let i = 0; i < count; i++) {
          const g = i === 0 ? headGrade : headGrade - 1;
          org.staff.push(
            generateStaff(state, org, {
              jobType: pick(['admin', 'finance']),
              unitId: u.id,
              age: randInt(46, 57),
              grade: g,
              roleType: i === 0 ? 'line_manager' : 'specialist'
            })
          );
        }
      } else {
        // 実働係メンバー（定員の約95〜100%を配置）
        const primaryDomainId = (u.domains && u.domains[0]) || 'civil_reg';
        const domDef = Data.DOMAIN_MAP[primaryDomainId] || Data.DOMAINS[0];
        const count = Math.max(3, Math.round((u.quota || 12) * (0.94 + Math.random() * 0.06)));
        for (let c = 0; c < count; c++) {
          const prefJob = c % 4 === 3 ? pick(Data.JOB_TYPES).id : pick(domDef.jobTypes);
          // 先頭1名は係長（4級）、次1〜2名は主査・主任（4〜3級）、残りは一般職
          let gradeOpt;
          let ageOpt;
          if (c === 0) {
            gradeOpt = 4;
            ageOpt = randInt(34, 46);
          } else if (c <= Math.floor(count * 0.25)) {
            gradeOpt = Math.random() < 0.45 ? 4 : 3;
            ageOpt = randInt(29, 42);
          }
          const st = generateStaff(state, org, {
            jobType: prefJob,
            unitId: u.id,
            grade: gradeOpt,
            age: ageOpt
          });
          if (st.specialties.indexOf(primaryDomainId) === -1 && Math.random() < 0.72) {
            st.specialties[0] = primaryDomainId;
          }
          org.staff.push(st);
        }
      }
    });

    // 初期人員規模に合わせて需要スケールと年間基礎財源を精密キャリブレーション
    const initialStaffCount = org.staff.length;
    org.demandScale = Math.round((initialStaffCount / 56) * 100) / 100;
    // 1人あたり年間総予算（人件費＋事業費＋管理費見合い）約740万円ベース
    org.baseAnnualGrant = Math.round(initialStaffCount * 745);
    org.finance.fund = Math.round(org.baseAnnualGrant * 0.42);
    org.hrPolicy.annualRecruitCount = Math.max(4, Math.round(initialStaffCount * 0.036));

    Data.DOMAINS.forEach((d) => {
      const baseD = Math.round(d.baseDemand * (org.domainWeights[d.id] || 1) * org.demandScale);
      org.domainStats[d.id] = {
        demand: baseD,
        capacity: baseD,
        fulfillment: 100,
        backlog: 0,
        assignedUnits: 1
      };
    });

    addHistory(state, org, {
      category: 'event',
      subType: 'founding',
      title: `${org.name} 運営開始（${Data.getEraForYear(state.date.year).name}）`,
      detail: `初期職員数 ${org.staff.length.toLocaleString()}名・全 ${org.units.length - 1} 部署体制で発足しました。`
    });

    return org;
  }

  // ====== 自由階層 組織改編アクション群 ======

  // 1. 新部署の設置（親部署の種別に関わらず任意の種別・独自種別を設置可能！）
  function createUnitAction(state, org, params) {
    const parent = getUnitById(org, params.parentId);
    if (!parent) return { ok: false, error: '上位部署が見つかりません。' };
    const name = String(params.name || '').trim();
    if (!name) return { ok: false, error: '部署名を入力してください。' };
    if (getUnitDepth(org, parent.id) >= 8) {
      return { ok: false, error: '階層が深すぎます（最大8階層まで）。' };
    }

    const customType = String(params.customUnitType || '').trim();
    const unitType = customType || String(params.unitType || '係').trim() || '係';
    const meta = Data.getUnitTypeMeta(unitType);
    const overheadTier = params.overheadTier || meta.overheadTier || 'small';
    const domains = Array.isArray(params.domains) ? params.domains.slice() : [];
    const defaultQuota = domains.length > 0 ? 12 : overheadTier === 'large' ? 2 : 1;
    const quota = clamp(parseInt(params.quota, 10) >= 0 ? parseInt(params.quota, 10) : defaultQuota, 0, 200);
    const memo = String(params.memo || '').trim();

    const newUnit = {
      id: nextId(state, 'u'),
      name,
      parentId: parent.id,
      unitType,
      overheadTier,
      quota,
      domains,
      foundedDate: formatYearMonth(state.date),
      lineage: [
        {
          dateStr: formatYearMonth(state.date),
          type: 'create',
          text: `「${parent.name}」傘下に新設（区分:${unitType} ／ 定員:${quota}名）${memo ? ' ― ' + memo : ''}`
        }
      ]
    };
    org.units.push(newUnit);

    const domainNames = domains.map((id) => (Data.DOMAIN_MAP[id] ? Data.DOMAIN_MAP[id].shortName : id)).join('・');
    addHistory(state, org, {
      category: 'reorg',
      subType: 'create',
      title: `【新設】${parent.name}の下に「${name}」（${unitType}）を設置`,
      detail: `定員 ${quota}名${domainNames ? ' ／ 所掌：' + domainNames : '（統括・管理部署）'}`,
      memo
    });

    // 自動職員配置がONまたは即時補充指定なら適材配置を実行
    if ((org.automation && org.automation.autoStaffAssign) || params.autoFillIdle) {
      autoBalanceUnitStaff(state, org, newUnit.id);
    }

    if (GovSim.Sim && GovSim.Sim.recalculateOrg) GovSim.Sim.recalculateOrg(state, org);
    captureSnapshot(state, org, `「${name}」新設`, 'reorg');
    return { ok: true, unit: newUnit };
  }

  // 2. 部署の編集（名称・部署種別［係⇔室⇔課⇔部⇔局⇔独自区分］・定員・所掌業務）
  function updateUnitAction(state, org, unitId, params) {
    const unit = getUnitById(org, unitId);
    if (!unit) return { ok: false, error: '対象の部署が見つかりません。' };

    const oldName = unit.name;
    const newName = params.name !== undefined ? String(params.name).trim() : unit.name;
    if (!newName) return { ok: false, error: '部署名を空にはできません。' };

    const changes = [];
    if (newName !== oldName) {
      unit.name = newName;
      if (unit.parentId === null) org.name = newName;
      changes.push(`名称を「${oldName}」→「${newName}」へ改称`);
    }

    if (unit.parentId !== null) {
      const customType = String(params.customUnitType || '').trim();
      const nextType = customType || (params.unitType ? String(params.unitType).trim() : unit.unitType);
      if (nextType && nextType !== unit.unitType) {
        changes.push(`組織区分を「${unit.unitType}」→「${nextType}」へ改組`);
        unit.unitType = nextType;
        const meta = Data.getUnitTypeMeta(nextType);
        unit.overheadTier = params.overheadTier || meta.overheadTier || 'medium';
      }

      if (params.quota !== undefined) {
        const newQuota = clamp(parseInt(params.quota, 10) || 0, 0, 250);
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
          changes.push(`所掌業務を［${label}］へ変更`);
          org.staff.forEach((s) => {
            if (s.unitId === unit.id) s.familiarity = Math.max(50, Math.round(s.familiarity * 0.9));
          });
        }
      }
    }

    if (changes.length === 0) return { ok: true, unchanged: true, unit };

    const memo = String(params.memo || '').trim();
    const changeText = changes.join(' ／ ');
    unit.lineage.push({
      dateStr: formatYearMonth(state.date),
      type: 'edit',
      text: `${changeText}${memo ? ' ― ' + memo : ''}`
    });

    addHistory(state, org, {
      category: 'reorg',
      subType: newName !== oldName ? 'rename' : 'update',
      title: `【改編】「${unit.name}」（${unit.unitType}）の編成を改定`,
      detail: changeText,
      memo
    });

    if (org.automation && org.automation.autoStaffAssign) {
      autoBalanceUnitStaff(state, org, unit.id);
    }

    if (GovSim.Sim && GovSim.Sim.recalculateOrg) GovSim.Sim.recalculateOrg(state, org);
    captureSnapshot(state, org, `「${unit.name}」改編`, 'reorg');
    return { ok: true, unit };
  }

  // 3. 部署の移管（階層縛りなし！循環参照のみ防止して自由な親子構造を実現）
  function moveUnitAction(state, org, unitId, newParentId, memo) {
    const unit = getUnitById(org, unitId);
    const newParent = getUnitById(org, newParentId);
    if (!unit || !newParent) return { ok: false, error: '移動元または移動先部署が見つかりません。' };
    if (unit.parentId === null) return { ok: false, error: '最上位機関自体は移管できません。' };
    if (unit.id === newParent.id) return { ok: false, error: '自分自身の下には移管できません。' };

    const desc = getDescendantUnitIds(org, unit.id);
    if (desc.indexOf(newParent.id) !== -1) {
      return { ok: false, error: '自身の傘下にある子孫部署の下へは移管できません。' };
    }
    if (unit.parentId === newParent.id) {
      return { ok: false, error: 'すでにその上位部署の傘下にあります。' };
    }

    const oldParentName = getUnitNameById(org, unit.parentId);
    unit.parentId = newParent.id;

    const cleanMemo = String(memo || '').trim();
    unit.lineage.push({
      dateStr: formatYearMonth(state.date),
      type: 'move',
      text: `上位組織を「${oldParentName}」から「${newParent.name}」へ移管${cleanMemo ? ' ― ' + cleanMemo : ''}`
    });

    addHistory(state, org, {
      category: 'reorg',
      subType: 'move',
      title: `【移管】「${unit.name}」（${unit.unitType}）を「${oldParentName}」から「${newParent.name}」傘下へ移管`,
      detail: `新所属経路：${getUnitPathNames(org, unit.id)}`,
      memo: cleanMemo
    });

    if (GovSim.Sim && GovSim.Sim.recalculateOrg) GovSim.Sim.recalculateOrg(state, org);
    captureSnapshot(state, org, `「${unit.name}」移管`, 'reorg');
    return { ok: true, unit };
  }

  // 4. 部署の分割（1つの部署をA・Bの2部署に分割改組！）
  function splitUnitAction(state, org, unitId, params) {
    const unitA = getUnitById(org, unitId);
    if (!unitA || unitA.parentId === null) {
      return { ok: false, error: 'この部署は分割できません。' };
    }

    const oldName = unitA.name;
    const nameA = String(params.nameA || '').trim() || `${oldName}第一`;
    const nameB = String(params.nameB || '').trim();
    if (!nameB) return { ok: false, error: '分割して新設する部署（B側）の名称を入力してください。' };

    const unitTypeA = String(params.unitTypeA || unitA.unitType).trim();
    const unitTypeB = String(params.unitTypeB || unitA.unitType).trim();
    const domainsA = Array.isArray(params.domainsA) ? params.domainsA.slice() : [];
    const domainsB = Array.isArray(params.domainsB) ? params.domainsB.slice() : [];
    const quotaA = clamp(parseInt(params.quotaA, 10) >= 0 ? parseInt(params.quotaA, 10) : Math.ceil(unitA.quota / 2), 0, 200);
    const quotaB = clamp(parseInt(params.quotaB, 10) >= 0 ? parseInt(params.quotaB, 10) : Math.floor(unitA.quota / 2), 0, 200);
    const placeUnderA = Boolean(params.placeUnderA); // trueならAの傘下にBを分離、falseなら同格並列
    const cleanMemo = String(params.memo || '').trim();

    // A側を更新
    unitA.name = nameA;
    unitA.unitType = unitTypeA;
    unitA.overheadTier = Data.getUnitTypeMeta(unitTypeA).overheadTier || 'medium';
    unitA.quota = quotaA;
    unitA.domains = domainsA;

    // B側を生成
    const metaB = Data.getUnitTypeMeta(unitTypeB);
    const unitB = {
      id: nextId(state, 'u'),
      name: nameB,
      parentId: placeUnderA ? unitA.id : unitA.parentId,
      unitType: unitTypeB,
      overheadTier: metaB.overheadTier || 'medium',
      quota: quotaB,
      domains: domainsB,
      foundedDate: formatYearMonth(state.date),
      lineage: [
        {
          dateStr: formatYearMonth(state.date),
          type: 'split',
          text: `旧「${oldName}」（設置:${unitA.foundedDate}）からの分割独立により発足（定員:${quotaB}名）${cleanMemo ? ' ― ' + cleanMemo : ''}`
        }
      ]
    };
    org.units.push(unitB);

    // 傘下子部署の移管指定がある場合
    if (Array.isArray(params.moveChildUnitIds)) {
      params.moveChildUnitIds.forEach((cid) => {
        const ch = getUnitById(org, cid);
        if (ch && ch.parentId === unitA.id && ch.id !== unitB.id) {
          ch.parentId = unitB.id;
          ch.lineage.push({
            dateStr: formatYearMonth(state.date),
            type: 'move',
            text: `「${oldName}」分割に伴い「${nameB}」傘下へ編入`
          });
        }
      });
    }

    // 直属職員を業務適性と定員比に応じてAとBへスマート振り分け
    const directStaff = org.staff.filter((s) => s.unitId === unitA.id);
    const totalQ = Math.max(1, quotaA + quotaB);
    const targetMoveCount = Math.min(
      directStaff.length,
      Math.max(0, Math.round(directStaff.length * (quotaB / totalQ)))
    );

    const scored = directStaff.map((st) => ({
      st,
      diff: scoreStaffForUnit(org, st, unitB) - scoreStaffForUnit(org, st, unitA)
    }));
    scored.sort((a, b) => b.diff - a.diff);

    let movedStaffCount = 0;
    for (let i = 0; i < scored.length && movedStaffCount < targetMoveCount; i++) {
      const s = scored[i].st;
      if (s.lockedUnit) continue;
      s.unitId = unitB.id;
      s.familiarity = Math.max(58, Math.round(s.familiarity * 0.88));
      s.careerLog.push({
        dateStr: formatYearMonth(state.date),
        text: `組織分割により旧「${oldName}」から「${nameB}」へ配属`
      });
      movedStaffCount++;
    }

    unitA.lineage.push({
      dateStr: formatYearMonth(state.date),
      type: 'split',
      text: `旧「${oldName}」から「${nameB}」（${unitTypeB}）を分割し、「${nameA}」（定員:${quotaA}名）へ改組${cleanMemo ? ' ― ' + cleanMemo : ''}`
    });

    addHistory(state, org, {
      category: 'reorg',
      subType: 'split',
      title: `【分割】「${oldName}」を「${nameA}」（${unitTypeA}）と「${nameB}」（${unitTypeB}）に分割改組`,
      detail: `定員配分：${nameA} ${quotaA}名 ／ ${nameB} ${quotaB}名（職員${movedStaffCount}名を${nameB}へ移籍）`,
      memo: cleanMemo
    });

    if (org.automation && org.automation.autoStaffAssign) {
      autoBalanceUnitStaff(state, org, unitA.id);
      autoBalanceUnitStaff(state, org, unitB.id);
    }

    if (GovSim.Sim && GovSim.Sim.recalculateOrg) GovSim.Sim.recalculateOrg(state, org);
    captureSnapshot(state, org, `「${nameA}・${nameB}」分割`, 'reorg');
    return { ok: true, unitA, unitB };
  }

  // 5. 2部署の統合
  function mergeUnitsAction(state, org, primaryUnitId, secondaryUnitId, newName, newUnitType, memo) {
    if (primaryUnitId === secondaryUnitId) {
      return { ok: false, error: '同じ部署同士は統合できません。' };
    }
    const unitA = getUnitById(org, primaryUnitId);
    const unitB = getUnitById(org, secondaryUnitId);
    if (!unitA || !unitB || unitA.parentId === null || unitB.parentId === null) {
      return { ok: false, error: '統合対象の部署が不正です。' };
    }
    const descA = getDescendantUnitIds(org, unitA.id);
    const descB = getDescendantUnitIds(org, unitB.id);
    if (descA.indexOf(unitB.id) !== -1 || descB.indexOf(unitA.id) !== -1) {
      return { ok: false, error: '親子関係にある部署同士の統合には「廃止」または「移管」を使用してください。' };
    }

    const oldNameA = unitA.name;
    const oldNameB = unitB.name;
    const finalName = String(newName || '').trim() || oldNameA;
    const finalType = String(newUnitType || '').trim() || unitA.unitType;
    const cleanMemo = String(memo || '').trim();

    const mergedDomains = (unitA.domains || []).slice();
    (unitB.domains || []).forEach((d) => {
      if (mergedDomains.indexOf(d) === -1) mergedDomains.push(d);
    });

    unitA.name = finalName;
    unitA.unitType = finalType;
    unitA.overheadTier = Data.getUnitTypeMeta(finalType).overheadTier || unitA.overheadTier;
    unitA.domains = mergedDomains;
    unitA.quota = clamp((unitA.quota || 0) + (unitB.quota || 0), 0, 300);

    const childrenB = getChildrenUnits(org, unitB.id);
    childrenB.forEach((child) => {
      child.parentId = unitA.id;
      child.lineage.push({
        dateStr: formatYearMonth(state.date),
        type: 'move',
        text: `「${oldNameB}」統合に伴い「${finalName}」傘下へ編入`
      });
    });

    let movedStaffCount = 0;
    org.staff.forEach((s) => {
      if (s.unitId === unitB.id) {
        s.unitId = unitA.id;
        s.familiarity = Math.max(55, Math.round(s.familiarity * 0.88));
        s.careerLog.push({
          dateStr: formatYearMonth(state.date),
          text: `組織統合により「${oldNameB}」から「${finalName}」へ配置換`
        });
        movedStaffCount++;
      }
    });

    unitA.lineage.push({
      dateStr: formatYearMonth(state.date),
      type: 'merge',
      text: `「${oldNameA}」と「${oldNameB}」（旧設:${unitB.foundedDate}）を統合し「${finalName}」（${finalType}）へ再編${cleanMemo ? ' ― ' + cleanMemo : ''}`
    });

    const archivedB = Object.assign({}, unitB, {
      abolishedDate: formatYearMonth(state.date),
      abolishedReason: `「${oldNameA}」と統合し「${finalName}」へ発展的解消`,
      successorName: finalName
    });
    archivedB.lineage = unitB.lineage.concat([
      { dateStr: formatYearMonth(state.date), type: 'abolish', text: `「${finalName}」への統合により廃止・継承` }
    ]);
    org.abolishedUnits.unshift(archivedB);
    org.units = org.units.filter((u) => u.id !== unitB.id);

    addHistory(state, org, {
      category: 'reorg',
      subType: 'merge',
      title: `【統合】「${oldNameA}」と「${oldNameB}」を統合し「${finalName}」（${finalType}）を発足`,
      detail: `職員 ${movedStaffCount}名・傘下 ${childrenB.length}部署を継承（新定員 ${unitA.quota}名）`,
      memo: cleanMemo
    });

    if (GovSim.Sim && GovSim.Sim.recalculateOrg) GovSim.Sim.recalculateOrg(state, org);
    captureSnapshot(state, org, `「${finalName}」統合`, 'reorg');
    return { ok: true, unit: unitA };
  }

  // 6. 部署の廃止
  function abolishUnitAction(state, org, unitId, memo) {
    const unit = getUnitById(org, unitId);
    if (!unit || unit.parentId === null) {
      return { ok: false, error: '最上位機関自体は廃止できません。' };
    }
    const targetIds = [unit.id].concat(getDescendantUnitIds(org, unit.id));
    const idSet = {};
    targetIds.forEach((id) => {
      idSet[id] = true;
    });

    const remainingUnits = org.units.filter((u) => !idSet[u.id]);
    if (remainingUnits.length <= 1) {
      return { ok: false, error: 'すべての実働部署を廃止することはできません。' };
    }

    let releasedStaff = 0;
    org.staff.forEach((s) => {
      if (s.unitId && idSet[s.unitId]) {
        const prevName = getUnitNameById(org, s.unitId);
        s.unitId = null;
        s.lockedUnit = false;
        s.tenureMonths = 0;
        s.careerLog.push({
          dateStr: formatYearMonth(state.date),
          text: `「${prevName}」廃止に伴い人事待機枠へ異動`
        });
        releasedStaff++;
      }
    });

    const cleanMemo = String(memo || '').trim();
    targetIds.forEach((id) => {
      const u = getUnitById(org, id);
      if (u) {
        const archived = Object.assign({}, u, {
          abolishedDate: formatYearMonth(state.date),
          abolishedReason: id === unit.id ? cleanMemo || '組織改編による廃止' : `上位「${unit.name}」廃止に伴う廃止`,
          successorName: '（廃止・再配置）'
        });
        archived.lineage = u.lineage.concat([
          { dateStr: formatYearMonth(state.date), type: 'abolish', text: `廃止${cleanMemo ? ' ― ' + cleanMemo : ''}` }
        ]);
        org.abolishedUnits.unshift(archived);
      }
    });

    org.units = remainingUnits;

    addHistory(state, org, {
      category: 'reorg',
      subType: 'abolish',
      title: `【廃止】「${unit.name}」${targetIds.length > 1 ? `（ほか傘下${targetIds.length - 1}部署）` : ''}を廃止`,
      detail: `旧所属職員 ${releasedStaff}名を再配置対象へ移しました。`,
      memo: cleanMemo
    });

    if (org.automation && org.automation.autoStaffAssign && releasedStaff > 0) {
      autoAssignStaffAction(state, org, true, true);
    }

    if (GovSim.Sim && GovSim.Sim.recalculateOrg) GovSim.Sim.recalculateOrg(state, org);
    captureSnapshot(state, org, `「${unit.name}」廃止`, 'reorg');
    return { ok: true, releasedStaff };
  }

  // ====== 人事異動・一括異動・自動配置アクション ======

  function scoreStaffForUnit(org, staff, unit) {
    const domains = unit.domains || [];
    const pos = getPositionById(org, staff.positionId);
    const grade = pos ? pos.grade : 2;
    if (domains.length === 0) {
      return staff.stats.coordination * 0.55 + staff.stats.policy * 0.45 + grade * 4;
    }
    let best = 0;
    for (let i = 0; i < domains.length; i++) {
      const dom = Data.DOMAIN_MAP[domains[i]];
      if (!dom) continue;
      let sc = (staff.stats.clerical + staff.stats.expertise) * 0.5;
      if (dom.jobTypes.indexOf(staff.jobType) !== -1) sc += 32;
      if (staff.specialties.indexOf(dom.id) !== -1) sc += 18;
      for (let q = 0; q < staff.qualifications.length; q++) {
        if (dom.quals.indexOf(staff.qualifications[q]) !== -1) sc += 18;
      }
      if (sc > best) best = sc;
    }
    return best;
  }

  // 個別異動
  function transferStaffAction(state, org, staffId, targetUnitId, silent) {
    const staff = org.staff.find((s) => s.id === staffId);
    if (!staff) return { ok: false, error: '職員が見つかりません。' };
    const normTarget = targetUnitId || null;
    if (staff.unitId === normTarget) return { ok: true, unchanged: true };

    const oldUnitName = getUnitNameById(org, staff.unitId);
    const newUnit = normTarget ? getUnitById(org, normTarget) : null;
    if (normTarget && !newUnit) return { ok: false, error: '異動先部署が見つかりません。' };

    staff.unitId = normTarget;
    staff.tenureMonths = 0;
    staff.familiarity = normTarget ? Math.max(45, Math.round(staff.familiarity * 0.68)) : staff.familiarity;

    const newUnitName = newUnit ? newUnit.name : '人事待機枠';
    staff.careerLog.push({
      dateStr: formatYearMonth(state.date),
      text: `「${oldUnitName}」から「${newUnitName}」へ異動`
    });

    if (!silent) {
      const pos = getPositionById(org, staff.positionId);
      addHistory(state, org, {
        category: 'hr',
        subType: 'transfer',
        title: `【異動発令】${staff.name}（${pos ? pos.name : ''}）を「${newUnitName}」へ異動`,
        detail: `旧所属：${oldUnitName}`
      });
      if (GovSim.Sim && GovSim.Sim.recalculateOrg) GovSim.Sim.recalculateOrg(state, org);
    }
    return { ok: true, staff };
  }

  // 複数職員のまとめて一括異動
  function transferMultipleStaffAction(state, org, staffIds, targetUnitId) {
    if (!Array.isArray(staffIds) || staffIds.length === 0) {
      return { ok: false, error: '異動させる職員を選択してください。' };
    }
    const normTarget = targetUnitId || null;
    const newUnit = normTarget ? getUnitById(org, normTarget) : null;
    if (normTarget && !newUnit) return { ok: false, error: '異動先部署が見つかりません。' };

    let count = 0;
    let firstPerson = '';
    staffIds.forEach((id) => {
      const res = transferStaffAction(state, org, id, normTarget, true);
      if (res.ok && !res.unchanged) {
        count++;
        if (!firstPerson && res.staff) firstPerson = res.staff.name;
      }
    });

    if (count > 0) {
      const destName = newUnit ? newUnit.name : '人事待機枠';
      addHistory(state, org, {
        category: 'hr',
        subType: 'bulk_transfer',
        title: `【一括異動】${firstPerson}${count > 1 ? ` ほか計${count}名` : ''}を「${destName}」へ異動発令`,
        detail: '人事ボードから一括配置転換を実施しました。'
      });
      if (GovSim.Sim && GovSim.Sim.recalculateOrg) GovSim.Sim.recalculateOrg(state, org);
    }
    return { ok: true, movedCount: count };
  }

  // 専任ロック（自動異動除外ピン留め）切替
  function toggleStaffLockAction(org, staffId) {
    const st = org.staff.find((s) => s.id === staffId);
    if (!st) return { ok: false };
    st.lockedUnit = !st.lockedUnit;
    return { ok: true, locked: st.lockedUnit, staff: st };
  }

  // 特定部署の新設・増員時に欠員をスマート補充する高速ロジック
  function autoBalanceUnitStaff(state, org, targetUnitId) {
    const target = getUnitById(org, targetUnitId);
    if (!target || target.parentId === null || (target.quota || 0) <= 0) return 0;

    const currentInTarget = org.staff.filter((s) => s.unitId === target.id).length;
    const needed = target.quota - currentInTarget;
    if (needed <= 0) return 0;

    // 1. まず待機職員から補充、2. 足りなければ定員超過部署・余裕部署から非ロック職員を補充
    const unitCounts = {};
    org.staff.forEach((s) => {
      if (s.unitId) unitCounts[s.unitId] = (unitCounts[s.unitId] || 0) + 1;
    });

    const candidates = [];
    org.staff.forEach((st) => {
      if (st.unitId === target.id || st.lockedUnit) return;
      if (st.unitId === null) {
        candidates.push({ st, priority: 300 + scoreStaffForUnit(org, st, target) });
      } else {
        const curU = getUnitById(org, st.unitId);
        const cnt = unitCounts[st.unitId] || 0;
        const q = curU ? curU.quota || 0 : 0;
        if (cnt > q || (cnt > 4 && cnt >= q)) {
          const surplusBonus = cnt > q ? 140 : 0;
          candidates.push({ st, priority: surplusBonus + scoreStaffForUnit(org, st, target) });
        }
      }
    });

    candidates.sort((a, b) => b.priority - a.priority);
    let moved = 0;
    for (let i = 0; i < candidates.length && moved < needed; i++) {
      const c = candidates[i].st;
      if (c.unitId) {
        unitCounts[c.unitId]--;
      }
      transferStaffAction(state, org, c.id, target.id, true);
      moved++;
    }
    return moved;
  }

  // 大規模組織でも高速（数ミリ秒）に動作する自動配置エンジン
  function autoAssignStaffAction(state, org, onlyIdle, silent) {
    const targetUnits = org.units.filter((u) => u.parentId !== null && (u.quota > 0 || isOperationalUnit(org, u)));
    if (targetUnits.length === 0) {
      return { ok: false, error: '配属先となる部署がありません。' };
    }

    const unitCounts = {};
    org.units.forEach((u) => {
      unitCounts[u.id] = 0;
    });
    org.staff.forEach((s) => {
      if (s.unitId && unitCounts[s.unitId] !== undefined) unitCounts[s.unitId]++;
    });

    let movedCount = 0;

    if (onlyIdle) {
      const idleList = org.staff.filter((s) => s.unitId === null && !s.lockedUnit);
      if (idleList.length === 0) {
        return { ok: true, movedCount: 0 };
      }
      idleList.forEach((st) => {
        let bestU = null;
        let bestScore = -99999;
        for (let i = 0; i < targetUnits.length; i++) {
          const u = targetUnits[i];
          const vacancy = (u.quota || 0) - (unitCounts[u.id] || 0);
          let urgency = 0;
          (u.domains || []).forEach((dId) => {
            const ds = org.domainStats && org.domainStats[dId];
            if (ds && ds.fulfillment < 100) urgency += 100 - ds.fulfillment;
          });
          const sc = vacancy * 26 + urgency * 0.7 + scoreStaffForUnit(org, st, u);
          if (sc > bestScore) {
            bestScore = sc;
            bestU = u;
          }
        }
        if (bestU) {
          transferStaffAction(state, org, st.id, bestU.id, true);
          unitCounts[bestU.id]++;
          movedCount++;
        }
      });

      if (!silent && movedCount > 0) {
        addHistory(state, org, {
          category: 'hr',
          subType: 'auto_idle',
          title: `【自動配属】待機職員 ${movedCount}名を各部署へ適材配置`,
          detail: '定員の空き状況と保有資格・職種に基づき発令しました。'
        });
      }
    } else {
      // 全庁リバランス（過員部署・不適合配置から欠員・逼迫部署へ高速再配分、ピン留め職員は固定）
      // まず定員超過分の職員と待機職員をプールに出し、さらに各部署で職種不一致の職員を交換候補にする
      const pool = [];
      targetUnits.forEach((u) => {
        const members = org.staff.filter((s) => s.unitId === u.id && !s.lockedUnit);
        members.sort((a, b) => scoreStaffForUnit(org, a, u) - scoreStaffForUnit(org, b, u));
        const excess = Math.max(0, (unitCounts[u.id] || 0) - (u.quota || 0));
        // 定員超過分＋最も適性の低い約15%をシャッフル対象に出す（組織全体の混乱を最小限に抑えつつ最適化！）
        const releaseCount = Math.min(members.length, excess + Math.floor(members.length * 0.16));
        for (let i = 0; i < releaseCount; i++) {
          pool.push(members[i]);
          unitCounts[u.id]--;
        }
      });
      org.staff.forEach((s) => {
        if (s.unitId === null && !s.lockedUnit) pool.push(s);
      });

      // プール職員を高適性順に欠員・逼迫部署へ割り当て
      pool.forEach((st) => {
        let bestU = null;
        let bestSc = -99999;
        for (let i = 0; i < targetUnits.length; i++) {
          const u = targetUnits[i];
          const vacancy = (u.quota || 0) - (unitCounts[u.id] || 0);
          const vacancyBonus = vacancy > 0 ? Math.min(180, vacancy * 28) : vacancy * 18;
          let urgency = 0;
          (u.domains || []).forEach((dId) => {
            const ds = org.domainStats && org.domainStats[dId];
            if (ds && ds.fulfillment < 100) urgency += 100 - ds.fulfillment;
          });
          const stayBonus = st.unitId === u.id ? 14 : 0;
          const sc = vacancyBonus + urgency * 0.7 + scoreStaffForUnit(org, st, u) + stayBonus;
          if (sc > bestSc) {
            bestSc = sc;
            bestU = u;
          }
        }
        if (bestU) {
          if (st.unitId !== bestU.id) {
            transferStaffAction(state, org, st.id, bestU.id, true);
            movedCount++;
          }
          unitCounts[bestU.id]++;
        }
      });

      if (!silent) {
        addHistory(state, org, {
          category: 'hr',
          subType: 'reshuffle',
          title: `【全庁適材適所異動】計 ${movedCount}名の配置転換を発令`,
          detail: '専任ロック職員を維持しつつ、定員過不足と職種適性を全庁で最適化しました。'
        });
      }
    }

    if (GovSim.Sim && GovSim.Sim.recalculateOrg) GovSim.Sim.recalculateOrg(state, org);
    return { ok: true, movedCount };
  }

  // 即戦力中途採用（大規模対応：1〜50名まで一度に採用可能）
  function emergencyRecruitAction(state, org, jobType, count, targetUnitId) {
    const num = clamp(parseInt(count, 10) || 1, 1, 50);
    const costPerHead = 260;
    const totalCost = num * costPerHead;
    if (org.finance.fund < totalCost) {
      return { ok: false, error: `財政基金が不足しています（必要: ${Data.formatMoney(totalCost)}）。` };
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
        age: randInt(25, 43),
        midCareer: true,
        qualityBonus,
        unitId: targetUnitId || null
      });
      org.staff.push(st);
      hired.push(st);
    }

    if (!targetUnitId && org.automation && org.automation.autoStaffAssign) {
      autoAssignStaffAction(state, org, true, true);
    }

    const jtLabel = jobType && Data.JOB_TYPE_MAP[jobType] ? Data.JOB_TYPE_MAP[jobType].name : '総合職種';
    const destLabel = targetUnitId ? getUnitNameById(org, targetUnitId) : org.automation.autoStaffAssign ? '自動適材配属' : '人事待機枠';
    addHistory(state, org, {
      category: 'hr',
      subType: 'recruit',
      title: `【中途・即戦力採用】${jtLabel} ${num}名を採用（配属：${destLabel}）`,
      detail: `採用研修経費 ${Data.formatMoney(totalCost)}（代表：${hired[0].name} ほか）`
    });

    if (GovSim.Sim && GovSim.Sim.recalculateOrg) GovSim.Sim.recalculateOrg(state, org);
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
    sortPositions,
    getPositionById,
    findDefaultPositionForGrade,
    createPositionAction,
    updatePositionAction,
    deletePositionAction,
    assignStaffPositionAction,
    generateStaff,
    getUnitById,
    getUnitNameById,
    getUnitPathNames,
    getUnitDepth,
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
    splitUnitAction,
    mergeUnitsAction,
    abolishUnitAction,
    scoreStaffForUnit,
    transferStaffAction,
    transferMultipleStaffAction,
    toggleStaffLockAction,
    autoBalanceUnitStaff,
    autoAssignStaffAction,
    emergencyRecruitAction
  };
})();
