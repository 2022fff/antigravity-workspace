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

  // ====== 職制（Position）ヘルパー ======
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
      const diff =
        Math.abs(p.grade - g) * 10 + (preferredRole && p.roleType === preferredRole ? 0 : 3) + (p.isCustom ? 1 : 0);
      if (diff < bestDiff) {
        bestDiff = diff;
        best = p;
      }
    }
    return best || org.positions[org.positions.length - 1];
  }

  function createPositionAction(state, org, params) {
    const name = String(params.name || '').trim();
    if (!name) return { ok: false, error: '職名を入力してください。' };
    if (org.positions.some((p) => p.name === name)) {
      return { ok: false, error: '同名の職がすでに存在します。' };
    }
    const grade = clamp(parseInt(params.grade, 10) || 6, 1, 10);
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
      title: `【職制創設】独自職「${name}」（${grade}級・${roleLabel}・給与倍率×${newPos.salaryMult}）を創設`,
      detail: grade >= 5 ? '課・部・局などの上位部署ポストとして任命可能です。' : '係・班などの現場ポストとして任命可能です。'
    });

    if (GovSim.Sim && GovSim.Sim.recalculateOrg) GovSim.Sim.recalculateOrg(state, org);
    return { ok: true, position: newPos };
  }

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
          : `【職制改定】「${pos.name}」（${pos.grade}級・×${pos.salaryMult}）を改定`,
      detail: ''
    });

    if (GovSim.Sim && GovSim.Sim.recalculateOrg) GovSim.Sim.recalculateOrg(state, org);
    return { ok: true, position: pos };
  }

  function deletePositionAction(state, org, posId) {
    const pos = getPositionById(org, posId);
    if (!pos || !pos.isCustom) return { ok: false, error: '基本標準職は削除できません（名称変更は可能です）。' };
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

  function assignStaffPositionAction(state, org, staffId, positionId) {
    const st = org.staff.find((s) => s.id === staffId);
    const pos = getPositionById(org, positionId);
    if (!st || !pos) return { ok: false, error: '職員または職名が見つかりません。' };
    if (st.positionId === pos.id) return { ok: true, unchanged: true };

    const oldPos = getPositionById(org, st.positionId);
    st.positionId = pos.id;

    // もし係・班にいる職員が5級以上の管理職（課長補佐・課長・参事等）に昇任発令された場合、自動的に親の課・部へ引き上げる！（Point 6：係に管理職が残らない自然さ）
    let promotedMoveNote = '';
    if (pos.grade >= 5 && st.unitId) {
      const curU = getUnitById(org, st.unitId);
      if (curU && getUnitRoleLevel(org, curU) === 'section' && curU.parentId) {
        const parentDiv = getUnitById(org, curU.parentId);
        if (parentDiv) {
          st.unitId = parentDiv.id;
          promotedMoveNote = `（上位「${parentDiv.name}」直属ポストへ昇格配置）`;
        }
      }
    }

    st.careerLog.push({
      dateStr: formatYearMonth(state.date),
      text: `「${oldPos ? oldPos.name : '旧職'}」から「${pos.name}」（${pos.grade}級）へ発令${promotedMoveNote}`
    });

    addHistory(state, org, {
      category: 'hr',
      subType: 'appoint',
      title: `【補職発令】${st.name} を「${pos.name}」（${pos.grade}級）に任命`,
      detail: `配属：${getUnitNameById(org, st.unitId)}${promotedMoveNote}`
    });

    if (GovSim.Sim && GovSim.Sim.recalculateOrg) GovSim.Sim.recalculateOrg(state, org);
    return { ok: true, staff: st };
  }

  // ====== 部署階層・役割レベル判定（Point 6：管理職配置ルール用） ======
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
    return org.units
      .filter((u) => u.parentId === parentId)
      .sort((a, b) => {
        const sa = typeof a.sortOrder === 'number' ? a.sortOrder : 999999;
        const sb = typeof b.sortOrder === 'number' ? b.sortOrder : 999999;
        return sa - sb;
      });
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

  // 部署が「本庁トップ(top)」「局・官房(bureau)」「部(dept)」「課・室・所(division)」「係・班(section)」のどれに該当するか判定
  function getUnitRoleLevel(org, unit) {
    if (!unit || unit.parentId === null) return 'top';
    const meta = Data.getUnitTypeMeta(unit.unitType);
    if (meta.roleLevel === 'bureau' || meta.roleLevel === 'dept') return meta.roleLevel;
    const hasChildren = getChildrenUnits(org, unit.id).length > 0;
    if (hasChildren || meta.roleLevel === 'division') return 'division';
    return 'section';
  }

  function isOperationalUnit(org, unit) {
    if (!unit || unit.parentId === null) return false;
    if (unit.domains && unit.domains.length > 0) return true;
    return getChildrenUnits(org, unit.id).length === 0;
  }

  function getUnitAggregate(org, unitId) {
    const u = getUnitById(org, unitId);
    if (!u) return { headcount: 0, quota: 0, directHeadcount: 0, totalSalaryCost: 0 };
    if (u.agg) return u.agg;
    return { headcount: 0, quota: u.quota || 0, directHeadcount: 0, totalSalaryCost: 0 };
  }

  // 部署の具体的な分掌事務リスト＆現場の生き物感実況を生成（Point 5）
  function getUnitDutiesAndStatus(org, unit) {
    if (!unit) return { clauses: [], vibeText: '', vibeColor: '#64748b' };
    const clauses = [];

    if (unit.customDuties && unit.customDuties.length > 0) {
      unit.customDuties.forEach((c) => clauses.push(c));
    }

    const uDomains = unit.domains || [];
    if (uDomains.length > 0) {
      uDomains.forEach((dId) => {
        const dom = Data.DOMAIN_MAP[dId];
        if (!dom || !dom.dutyClauses) return;
        // 部署IDから決定論的に2〜3条文を選択しつつ部署名フレーバーを添える
        const seed = parseInt(String(unit.id).replace(/\D/g, ''), 10) || 1;
        const count = uDomains.length === 1 ? 3 : 2;
        for (let i = 0; i < count && i < dom.dutyClauses.length; i++) {
          const idx = (seed + i) % dom.dutyClauses.length;
          if (clauses.indexOf(dom.dutyClauses[idx]) === -1) {
            clauses.push(dom.dutyClauses[idx]);
          }
        }
      });
    } else if (unit.parentId === null) {
      clauses.push(`${org.name}全体の行政運営の最高意思決定及び総合統括に関すること。`);
      clauses.push('各部局間の重要政策調整及び特命事項の統理に関すること。');
    } else {
      const ch = getChildrenUnits(org, unit.id);
      const chNames = ch.slice(0, 4).map((c) => c.name).join('、');
      clauses.push(`${unit.name}内の所掌事務の総合調整、予算要求及び進行管理に関すること。`);
      if (chNames) {
        clauses.push(`傘下組織（${chNames}${ch.length > 4 ? ' ほか' : ''}）の業務統括、人事管理及び決裁に関すること。`);
      }
      clauses.push('関係行政機関・議会及び外部団体との重要折衝に関すること。');
    }

    // 現場の空気感メッセージ生成
    const diag = unit.diagnostics || {};
    const agg = getUnitAggregate(org, unit.id);
    let vibeText = '🟢 順調稼働：業務量と人員のバランスが取れており、落ち着いた執務環境です。';
    let vibeColor = '#059669';

    if (agg.headcount === 0) {
      vibeText = '🔴 職員不在：現在この部署に職員が配置されていません！早急な人事配置が必要です。';
      vibeColor = '#dc2626';
    } else if (!diag.hasLeader && unit.parentId !== null) {
      vibeText = '🟠 長が不在：統括する管理監督職（課長・係長等）が空席のため、決裁書類の確認に遅れが出ています。';
      vibeColor = '#d97706';
    } else if (diag.avgFatigue >= 68) {
      vibeText = '🔴 過労警報：連日の深夜残業で職員の疲労が限界に近づいています！増員・係の分割・応援異動が急務です。';
      vibeColor = '#dc2626';
    } else if (uDomains.some((dId) => org.domainStats[dId] && org.domainStats[dId].fulfillment < 80)) {
      vibeText = '🟠 繁忙・案件山積：電話や窓口・審査案件がひっきりなしに舞い込み、職員たちが奔走しています。';
      vibeColor = '#d97706';
    } else if (getUnitRoleLevel(org, unit) === 'section' && agg.directHeadcount >= 8) {
      vibeText = '🟡 大所帯化：1係の人数が8名を超えて手狭になっています。2つの係へ分割すると動きやすくなります。';
      vibeColor = '#ca8a04';
    }

    return { clauses, vibeText, vibeColor };
  }

  // ====== 職員生成（採用区分・世代別氏名・名刺情報・学歴完全連動：Points 8, 9, 10） ======
  function generateStaff(state, org, opts) {
    opts = opts || {};
    const year = state.date.year;
    const jobType = opts.jobType || pick(Data.JOB_TYPES).id;
    const isNewGrad = Boolean(opts.isNewGrad);
    const qualityBonus = opts.qualityBonus || 0;

    // 採用試験区分の決定
    let examCategory = opts.examCategory;
    if (!examCategory) {
      if (opts.midCareer) {
        examCategory = 'experienced';
      } else if (opts.grade && opts.grade >= 8) {
        examCategory = Math.random() < 0.72 ? 'upper' : 'middle';
      } else {
        const r = Math.random();
        if (org.tier === 'ministry') {
          examCategory = r < 0.26 ? 'upper' : r < 0.74 ? 'middle' : r < 0.92 ? 'lower' : 'experienced';
        } else {
          examCategory = r < 0.44 ? 'upper' : r < 0.72 ? 'middle' : r < 0.92 ? 'lower' : 'experienced';
        }
      }
    }

    // 採用区分に整合した学歴を選択
    const schoolTierKey = examCategory === 'lower' ? 'lower' : examCategory === 'middle' ? 'middle' : 'upper';
    const schoolPool =
      (Data.SCHOOLS_BY_EXAM[schoolTierKey] && Data.SCHOOLS_BY_EXAM[schoolTierKey][jobType]) ||
      Data.SCHOOLS_BY_EXAM.upper.admin;
    const education = pick(schoolPool);
    const isGradSchool = education.indexOf('大学院') !== -1;
    const baseJoinAge = examCategory === 'lower' ? 18 : examCategory === 'middle' ? 20 : isGradSchool ? 24 : 22;

    let age;
    if (isNewGrad) {
      age = baseJoinAge;
    } else if (typeof opts.age === 'number') {
      age = Math.max(baseJoinAge, opts.age);
    } else {
      age = randInt(baseJoinAge, 58);
    }

    const maxCareer = Math.max(0, age - baseJoinAge);
    const serviceYears = isNewGrad ? 0 : examCategory === 'experienced' && opts.midCareer ? randInt(0, Math.min(3, maxCareer)) : maxCareer;
    const joinYear = year - serviceYears;

    // 年齢世代に合った自然な名前・ふりがな・ローマ字を生成（Point 9）
    const sEntry = pick(Data.SURNAME_ENTRIES);
    const gPool =
      age >= 48 ? Data.GIVEN_NAME_POOLS.senior : age >= 33 ? Data.GIVEN_NAME_POOLS.mid : Data.GIVEN_NAME_POOLS.young;
    const gEntry = pick(gPool);
    const name = `${sEntry[0]} ${gEntry[0]}`;
    const kana = `${sEntry[1]} ${gEntry[1]}`;
    const romaji = `${gEntry[2]} ${sEntry[2]}`;

    // 職位級の決定
    let targetGrade = typeof opts.grade === 'number' ? opts.grade : 2;
    if (typeof opts.grade !== 'number') {
      if (isNewGrad) {
        targetGrade = examCategory === 'upper' && isGradSchool ? 2 : 1;
      } else {
        // 係配属用の標準職員は1〜4級の範囲に収める
        const maxG = opts.maxGrade || 4;
        if (age >= 36 && serviceYears >= 11) targetGrade = Math.min(maxG, 4);
        else if (age >= 29 && serviceYears >= 5) targetGrade = Math.min(maxG, 3);
        else if (age >= 24 && serviceYears >= 2) targetGrade = Math.min(maxG, 2);
        else targetGrade = 1;
      }
    }

    const pos = opts.positionId
      ? getPositionById(org, opts.positionId)
      : findDefaultPositionForGrade(org, targetGrade, opts.roleType || 'general');

    // 得意分野
    const matchingDomains = Data.DOMAINS.filter((d) => d.jobTypes.indexOf(jobType) !== -1);
    const otherDomains = Data.DOMAINS.filter((d) => d.jobTypes.indexOf(jobType) === -1);
    const specialties = [(matchingDomains.length > 0 ? pick(matchingDomains) : pick(Data.DOMAINS)).id];
    if (Math.random() < 0.6) {
      const pool = Math.random() < 0.7 && matchingDomains.length > 1 ? matchingDomains : otherDomains;
      const secId = pick(pool).id;
      if (specialties.indexOf(secId) === -1) specialties.push(secId);
    }

    // 資格
    const candidateQuals = Data.QUALIFICATIONS.filter((q) => q.jobTypes.indexOf(jobType) !== -1);
    const qualifications = [];
    const qualChance =
      (jobType === 'medical' || jobType === 'welfare' || jobType === 'civil' ? 0.72 : 0.40) +
      (examCategory === 'experienced' ? 0.22 : 0);
    if (candidateQuals.length > 0 && Math.random() < qualChance) {
      qualifications.push(pick(candidateQuals).id);
      if (age >= 31 && candidateQuals.length > 1 && Math.random() < 0.25) {
        const q2 = pick(candidateQuals).id;
        if (qualifications.indexOf(q2) === -1) qualifications.push(q2);
      }
    }

    // 採用区分ごとの強み補正を反映した4能力
    const expBoost = Math.min(20, Math.floor(serviceYears * 0.6));
    const baseMin = 43 + Math.floor(qualityBonus * 0.5);
    const baseMax = 71 + Math.floor(qualityBonus * 0.65);

    const upperBoost = examCategory === 'upper' ? 8 : 0;
    const lowerClericalBoost = examCategory === 'lower' ? 6 : 0;
    const expSpecBoost = examCategory === 'experienced' ? 9 : 0;

    const clerical = clamp(randInt(baseMin, baseMax) + expBoost + lowerClericalBoost, 34, 97);
    const policy = clamp(randInt(baseMin - 3, baseMax) + upperBoost + Math.floor(expBoost * 0.8), 30, 97);
    const coordination = clamp(randInt(baseMin - 3, baseMax) + Math.floor(upperBoost * 0.6) + expBoost + pos.grade, 30, 97);
    const expertise = clamp(
      randInt(baseMin, baseMax + 3) + expSpecBoost + qualifications.length * 6 + Math.floor(expBoost * 0.75),
      36,
      98
    );

    const id = nextId(state, 'st');
    const unitId = opts.unitId || null;
    const unitName = unitId ? getUnitNameById(org, unitId) : '人事待機枠';
    const examDef = Data.EXAM_MAP[examCategory] || Data.EXAM_CATEGORIES[0];
    const examLabel = org.tier === 'ministry' ? examDef.labelMinistry : examDef.labelLocal;

    const careerLog = [];
    if (!isNewGrad && joinYear < year) {
      careerLog.push({ dateStr: `${joinYear}年4月`, text: `${org.name}入庁（${examLabel}・${Data.JOB_TYPE_MAP[jobType].name}）` });
    }
    careerLog.push({
      dateStr: `${year}年${state.date.month}月`,
      text: `${unitName}（${pos.name}）`
    });

    return {
      id,
      name,
      kana,
      romaji,
      extension: String(randInt(2101, 8999)), // 名刺用内線番号
      age,
      joinYear,
      serviceYears,
      jobType,
      examCategory,
      positionId: pos.id,
      lockedUnit: false,
      education,
      qualifications,
      specialties,
      stats: { clerical, policy, coordination, expertise },
      morale: randInt(74, 89),
      fatigue: isNewGrad ? randInt(5, 14) : randInt(9, 23),
      familiarity: isNewGrad || opts.midCareer ? 48 : randInt(76, 96),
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

    // 管理職配置用の直属ポスト定員（本庁2名、局・官房2名、部2名、課・室2名、末端係は4〜6名！）
    let quota;
    if (parentId === null) quota = 2;
    else if (hasChildren) quota = 2;
    else quota = clamp(node.quota || 5, 3, 7);

    const siblingCount = org.units.filter((u) => u.parentId === (parentId || null)).length;
    const isEnt = Boolean(node.isEnterprise || typeLabel === '公営企業局' || meta.isEnterprise);
    const entKind = node.enterpriseKind || (isEnt ? 'general' : null);
    const unit = {
      id,
      name: node.name,
      parentId: parentId || null,
      unitType: typeLabel,
      overheadTier: parentId === null ? 'root' : meta.overheadTier,
      sortOrder: (siblingCount + 1) * 10,
      isEnterprise: isEnt,
      enterpriseConfig: isEnt
        ? { kind: entKind || 'general', feeIndex: 100, reserveFund: 0, lastRevenue: 0, lastExpense: 0, lastBalance: 0, lastTransferToGeneral: 0 }
        : null,
      quota,
      domains: node.domains ? node.domains.slice() : [],
      customDuties: [],
      foundedDate: formatYearMonth(state.date),
      lineage: [
        {
          dateStr: formatYearMonth(state.date),
          type: 'create',
          text: parentId === null ? `${node.name} 発足` : `初期設置（区分:${typeLabel} ／ 定員:${quota}名）`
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

  // 組織生成（管理職を課・部・局へ厳格配置、係には係長以下のみ4〜6名配置！公会計予算スケール対応！）
  function createOrganization(state, template, aiControlled, namingStyle, options) {
    options = options || {};
    const doRandomize = options.randomize !== false;
    const initOrgName = doRandomize && Data.pickRandomOrgName ? Data.pickRandomOrgName(template.tier) : template.name;
    const presetKey = template.positionPreset || 'local';
    const basePositions = (Data.DEFAULT_POSITIONS_BY_TIER[presetKey] || Data.DEFAULT_POSITIONS_BY_TIER.local).map((p) =>
      Object.assign({}, p)
    );
    const isShowa = state.date.year < 1985;

    const org = {
      id: `org_${template.tier}`,
      tier: template.tier,
      tierLabel: template.tierLabel,
      icon: template.icon,
      name: initOrgName,
      subtitle: template.subtitle,
      desc: template.desc,
      namingStyle: namingStyle || 'functional',
      domainWeights: Object.assign({}, template.domainWeights),
      aiControlled: Boolean(aiControlled),
      positions: basePositions,
      automation: {
        autoStaffAssign: true,
        autoAnnualRecruit: true,
        autoPromote: true,
        autoQuotaTune: false,
        autoFiscalHire: false,
        autoFiscalRenew: true,
        autoFiscalType: 'part_time',
        fiscalTriggerPct: 88
      },
      // 政策予算配分スライダー（歳入に対する事業費目標配分%：Point 7）
      budgetPolicy: {
        publicWorksPct: isShowa ? 28 : 21, // 土木・公共事業・防災インフラ費
        welfareMedPct: isShowa ? 22 : 29, // 社会保障・医療・子育て扶助費
        industryDxPct: isShowa ? 19 : 19 // 産業振興・環境・DX推進事業費
      },
      // 行革ポイント（組織改編リソース）と定期機構改革予約キュー（定例改編は減額適用）
      reorgPoints: 80,
      reorgPointsCap: 150,
      reorgSchedule: 'april', // 'april'（毎年4月1日） | 'april_october'（4月・10月1日）
      pendingReorgs: [],
      lastMonthlyReorgGain: { total: 10, base: 7, trustBonus: 2, adminBonus: 1, fiscalMod: 0 },
      // 会計年度任用職員（繁忙期・定員外人員）
      fiscalStaff: [],
      rootUnitId: null,
      units: [],
      abolishedUnits: [],
      staff: [],
      demandScale: 1.0,
      initialStaffCount: 500,
      annualBudgetManYen: template.annualBudgetManYen || 14400000,
      personnelBudgetUnitScale: 1.0,
      hrPolicy: {
        salaryIndex: 100,
        annualRecruitCount: 20,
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
        fund: Math.round((template.annualBudgetManYen || 14400000) * 0.14), // 一般会計の約14%相当の財政調整基金
        lastMonthlyRevenue: 0,
        lastMonthlySalary: 0,
        lastMonthlyWelfare: 0,
        lastMonthlyPublicWorks: 0,
        lastMonthlySocialWelfare: 0,
        lastMonthlyIndustryDx: 0,
        lastMonthlyOverhead: 0,
        lastMonthlyBalance: 0,
        personnelRatioPct: 17.5,
        economyGrowthBonus: 0
      },
      dissatisfaction: 10.5,
      trustRating: 78.0,
      domainStats: {},
      metricsHistory: [],
      history: [],
      snapshots: []
    };

    sortPositions(org);
    const expandedTree = Data.expandTreeWithNamingStyle(template.treeSpec, org.namingStyle, { randomize: doRandomize });
    expandedTree.name = org.name;
    org.rootUnitId = buildInitialUnits(state, org, expandedTree, null);

    // 厳格な階層別ポスト配置！
    org.units.forEach((u) => {
      const roleLvl = getUnitRoleLevel(org, u);
      if (roleLvl === 'top') {
        // 事務次官 / 副知事・副市長 2名（10級）
        org.staff.push(generateStaff(state, org, { jobType: 'admin', examCategory: 'upper', unitId: u.id, age: randInt(55, 60), grade: 10, roleType: 'line_manager' }));
        org.staff.push(generateStaff(state, org, { jobType: 'civil', examCategory: 'upper', unitId: u.id, age: randInt(54, 59), grade: 10, roleType: 'line_manager' }));
      } else if (roleLvl === 'bureau') {
        // 官房長・局長（10級または9級）＋ 審議官・次長（9級または8級）
        const g1 = org.tier === 'ministry' ? 10 : 9;
        const g2 = org.tier === 'ministry' ? 9 : 8;
        org.staff.push(generateStaff(state, org, { jobType: 'admin', examCategory: 'upper', unitId: u.id, age: randInt(52, 58), grade: g1, roleType: 'line_manager' }));
        org.staff.push(generateStaff(state, org, { jobType: 'finance', examCategory: 'upper', unitId: u.id, age: randInt(49, 55), grade: g2, roleType: 'specialist' }));
      } else if (roleLvl === 'dept') {
        // 部長（9級）＋ 部次長・参事（8級）
        org.staff.push(generateStaff(state, org, { jobType: 'admin', examCategory: 'upper', unitId: u.id, age: randInt(50, 57), grade: 9, roleType: 'line_manager' }));
        org.staff.push(generateStaff(state, org, { jobType: 'admin', unitId: u.id, age: randInt(47, 54), grade: 8, roleType: 'line_manager' }));
      } else if (roleLvl === 'division') {
        // 課長・室長・所長（7〜8級）1名 ＋ 課長補佐・企画官（5〜6級）1名
        const divHeadGrade = u.unitType === '課' ? (org.tier === 'ministry' ? 8 : 7) : (org.tier === 'ministry' ? 7 : 6);
        const deputyGrade = org.tier === 'ministry' ? 6 : 5;
        // 傘下係の主たる職種に合わせる
        const childSecs = getChildrenUnits(org, u.id);
        const sampleDomId = (childSecs[0] && childSecs[0].domains && childSecs[0].domains[0]) || 'civil_reg';
        const sampleDom = Data.DOMAIN_MAP[sampleDomId] || Data.DOMAINS[0];
        org.staff.push(generateStaff(state, org, { jobType: sampleDom.jobTypes[0], examCategory: 'upper', unitId: u.id, age: randInt(44, 53), grade: divHeadGrade, roleType: 'line_manager' }));
        org.staff.push(generateStaff(state, org, { jobType: sampleDom.jobTypes[0], unitId: u.id, age: randInt(37, 45), grade: deputyGrade, roleType: 'line_manager' }));
      } else {
        // 末端の係・班：必ず「係長（4級）1名 ＋ 主査/主任（3〜4級）1名 ＋ 係員（1〜2級）2〜4名」のみ！管理職（5級以上）は絶対に配置しない！
        const primaryDomainId = (u.domains && u.domains[0]) || 'civil_reg';
        const domDef = Data.DOMAIN_MAP[primaryDomainId] || Data.DOMAINS[0];
        const count = clamp(u.quota || 5, 3, 6);
        for (let c = 0; c < count; c++) {
          const prefJob = c === count - 1 && Math.random() < 0.25 ? 'admin' : pick(domDef.jobTypes);
          let gradeOpt;
          let roleOpt = 'general';
          let ageOpt;
          if (c === 0) {
            // 係長・班長（4級）
            gradeOpt = 4;
            roleOpt = 'line_manager';
            ageOpt = randInt(33, 44);
          } else if (c === 1) {
            // 主任または主査（3〜4級）
            gradeOpt = Math.random() < 0.35 ? 4 : 3;
            roleOpt = gradeOpt === 4 ? 'specialist' : 'general';
            ageOpt = randInt(28, 38);
          } else {
            // 一般係員（1〜2級）
            gradeOpt = Math.random() < 0.65 ? 2 : 1;
            ageOpt = gradeOpt === 2 ? randInt(24, 31) : randInt(19, 24);
          }
          const st = generateStaff(state, org, {
            jobType: prefJob,
            unitId: u.id,
            grade: gradeOpt,
            roleType: roleOpt,
            age: ageOpt,
            maxGrade: 4
          });
          if (st.specialties.indexOf(primaryDomainId) === -1 && Math.random() < 0.75) {
            st.specialties[0] = primaryDomainId;
          }
          org.staff.push(st);
        }
      }
    });

    org.initialStaffCount = org.staff.length;
    // 実働係の職員数合計に合わせて初期需要スケールを精密キャリブレーション
    const sectionStaffCount = org.staff.filter((s) => {
      const u = getUnitById(org, s.unitId);
      return u && isOperationalUnit(org, u);
    }).length;
    org.demandScale = Math.round((sectionStaffCount / 49) * 100) / 100;
    org.hrPolicy.annualRecruitCount = Math.max(4, Math.round(org.staff.length * 0.036));

    // 公会計における人件費比率が初期時点で歳入の約17.5%になるようスケーリング係数を算出
    let rawSalaryUnits = 0;
    org.staff.forEach((s) => {
      const p = getPositionById(org, s.positionId);
      rawSalaryUnits += p ? p.salaryMult : 1.0;
    });
    const monthlyBudget = org.annualBudgetManYen / 12;
    const targetInitialSalary = monthlyBudget * 0.162; // 福利厚生約1.5%と合わせて約17.7%
    org.personnelBudgetUnitScale = rawSalaryUnits > 0 ? targetInitialSalary / rawSalaryUnits : 45;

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

    const styleObj = Data.NAMING_STYLES.find((ns) => ns.id === org.namingStyle);
    addHistory(state, org, {
      category: 'event',
      subType: 'founding',
      title: `${org.name} 運営開始（${styleObj ? styleObj.title : ''}）`,
      detail: `初期職員数 ${org.staff.length.toLocaleString()}名・全 ${org.units.length - 1} 部署・当初年間予算規模 ${Data.formatMoney(org.annualBudgetManYen)}`
    });

    return org;
  }

  // ====== 組織改編アクション群（個別 ＆ 一括組織改編！） ======

  function createUnitAction(state, org, params) {
    const parent = getUnitById(org, params.parentId);
    if (!parent) return { ok: false, error: '上位部署が見つかりません。' };
    const name = String(params.name || '').trim();
    if (!name) return { ok: false, error: '部署名を入力してください。' };
    if (getUnitDepth(org, parent.id) >= 8) return { ok: false, error: '階層が深すぎます（最大8階層まで）。' };

    const customType = String(params.customUnitType || '').trim();
    const unitType = customType || String(params.unitType || '係').trim() || '係';
    const meta = Data.getUnitTypeMeta(unitType);
    const domains = Array.isArray(params.domains) ? params.domains.slice() : [];
    const defaultQuota = domains.length > 0 ? 5 : 2;
    const quota = clamp(parseInt(params.quota, 10) >= 0 ? parseInt(params.quota, 10) : defaultQuota, 0, 50);
    const memo = String(params.memo || '').trim();

    const siblings = getChildrenUnits(org, parent.id);
    const maxOrder = siblings.reduce((m, u) => Math.max(m, typeof u.sortOrder === 'number' ? u.sortOrder : 0), 0);
    const isEnt = Boolean(params.isEnterprise || unitType === '公営企業局' || meta.isEnterprise);
    const newUnit = {
      id: params.plannedId || nextId(state, 'u'),
      name,
      parentId: parent.id,
      unitType,
      overheadTier: meta.overheadTier || 'small',
      sortOrder: maxOrder + 10,
      isEnterprise: isEnt,
      enterpriseConfig: isEnt
        ? { kind: params.enterpriseKind || 'general', feeIndex: 100, reserveFund: 0, lastRevenue: 0, lastExpense: 0, lastBalance: 0, lastTransferToGeneral: 0 }
        : null,
      quota,
      domains,
      customDuties: [],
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
      title: `【新設】${parent.name}の下に「${name}」（${unitType}・定員${quota}名）を設置`,
      detail: domainNames ? `所掌分野：${domainNames}` : '中間統括・管理部署として設置',
      memo
    });

    if (org.automation && org.automation.autoStaffAssign) {
      autoBalanceUnitStaff(state, org, newUnit.id);
    }

    if (!params.skipRecalc && GovSim.Sim && GovSim.Sim.recalculateOrg) GovSim.Sim.recalculateOrg(state, org);
    if (!params.skipSnapshot) captureSnapshot(state, org, `「${name}」新設`, 'reorg');
    return { ok: true, unit: newUnit };
  }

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

    if (params.customDutiesText !== undefined) {
      const lines = String(params.customDutiesText)
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);
      unit.customDuties = lines;
      changes.push('独自事務分掌規程を更新');
    }

    if (unit.parentId !== null) {
      const customType = String(params.customUnitType || '').trim();
      const nextType = customType || (params.unitType ? String(params.unitType).trim() : unit.unitType);
      if (nextType && nextType !== unit.unitType) {
        changes.push(`組織区分を「${unit.unitType}」→「${nextType}」へ改組`);
        unit.unitType = nextType;
        unit.overheadTier = Data.getUnitTypeMeta(nextType).overheadTier || 'medium';
      }

      if (params.quota !== undefined) {
        const newQuota = clamp(parseInt(params.quota, 10) || 0, 0, 50);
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

    if (!params.skipRecalc && GovSim.Sim && GovSim.Sim.recalculateOrg) GovSim.Sim.recalculateOrg(state, org);
    if (!params.skipSnapshot) captureSnapshot(state, org, `「${unit.name}」改編`, 'reorg');
    return { ok: true, unit };
  }

  function moveUnitAction(state, org, unitId, newParentId, memo, opts) {
    opts = opts || {};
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

    if (!opts.skipRecalc && GovSim.Sim && GovSim.Sim.recalculateOrg) GovSim.Sim.recalculateOrg(state, org);
    if (!opts.skipSnapshot) captureSnapshot(state, org, `「${unit.name}」移管`, 'reorg');
    return { ok: true, unit };
  }

  function splitUnitAction(state, org, unitId, params) {
    const unitA = getUnitById(org, unitId);
    if (!unitA || unitA.parentId === null) return { ok: false, error: 'この部署は分割できません。' };

    const oldName = unitA.name;
    const nameA = String(params.nameA || '').trim() || `${oldName}第一`;
    const nameB = String(params.nameB || '').trim();
    if (!nameB) return { ok: false, error: '分割して新設する部署（B側）の名称を入力してください。' };

    const unitTypeA = String(params.unitTypeA || unitA.unitType).trim();
    const unitTypeB = String(params.unitTypeB || unitA.unitType).trim();
    const domainsA = Array.isArray(params.domainsA) ? params.domainsA.slice() : [];
    const domainsB = Array.isArray(params.domainsB) ? params.domainsB.slice() : [];
    const quotaA = clamp(parseInt(params.quotaA, 10) >= 0 ? parseInt(params.quotaA, 10) : Math.ceil(unitA.quota / 2), 0, 50);
    const quotaB = clamp(parseInt(params.quotaB, 10) >= 0 ? parseInt(params.quotaB, 10) : Math.max(2, Math.floor(unitA.quota / 2)), 0, 50);
    const placeUnderA = Boolean(params.placeUnderA);
    const cleanMemo = String(params.memo || '').trim();

    unitA.name = nameA;
    unitA.unitType = unitTypeA;
    unitA.overheadTier = Data.getUnitTypeMeta(unitTypeA).overheadTier || 'small';
    unitA.quota = quotaA;
    unitA.domains = domainsA;

    let targetParentBId = placeUnderA ? unitA.id : unitA.parentId;
    let movedParentName = '';
    if (params.parentIdB) {
      const candidateParent = getUnitById(org, params.parentIdB);
      if (candidateParent && candidateParent.id !== params.plannedIdB) {
        targetParentBId = candidateParent.id;
        if (candidateParent.id !== unitA.parentId) movedParentName = candidateParent.name;
      }
    }

    const metaB = Data.getUnitTypeMeta(unitTypeB);
    const unitB = {
      id: params.plannedIdB || nextId(state, 'u'),
      name: nameB,
      parentId: targetParentBId,
      unitType: unitTypeB,
      overheadTier: metaB.overheadTier || 'small',
      quota: quotaB,
      domains: domainsB,
      customDuties: [],
      foundedDate: formatYearMonth(state.date),
      lineage: [
        {
          dateStr: formatYearMonth(state.date),
          type: 'split',
          text: `旧「${oldName}」（設置:${unitA.foundedDate}）からの分割独立により${movedParentName ? `「${movedParentName}」傘下へ` : ''}発足（定員:${quotaB}名）${cleanMemo ? ' ― ' + cleanMemo : ''}`
        }
      ]
    };
    org.units.push(unitB);

    if (Array.isArray(params.moveChildUnitIds)) {
      params.moveChildUnitIds.forEach((cid) => {
        const ch = getUnitById(org, cid);
        if (ch && ch.parentId === unitA.id && ch.id !== unitB.id) {
          ch.parentId = unitB.id;
          ch.lineage.push({ dateStr: formatYearMonth(state.date), type: 'move', text: `「${oldName}」分割に伴い「${nameB}」傘下へ編入` });
        }
      });
    }

    const directStaff = org.staff.filter((s) => s.unitId === unitA.id && !s.lockedUnit);
    const totalQ = Math.max(1, quotaA + quotaB);
    const targetMoveCount = Math.min(directStaff.length, Math.max(0, Math.round(directStaff.length * (quotaB / totalQ))));

    const scored = directStaff.map((st) => ({
      st,
      diff: scoreStaffForUnit(org, st, unitB) - scoreStaffForUnit(org, st, unitA)
    }));
    scored.sort((a, b) => b.diff - a.diff);

    let movedStaffCount = 0;
    for (let i = 0; i < scored.length && movedStaffCount < targetMoveCount; i++) {
      const s = scored[i].st;
      s.unitId = unitB.id;
      s.familiarity = Math.max(60, Math.round(s.familiarity * 0.88));
      s.careerLog.push({ dateStr: formatYearMonth(state.date), text: `組織分割により旧「${oldName}」から「${nameB}」へ配属` });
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
      title: `【分割】「${oldName}」を「${nameA}」と「${nameB}」に分割改組`,
      detail: `定員：${nameA} ${quotaA}名 ／ ${nameB} ${quotaB}名（職員${movedStaffCount}名を移籍）`,
      memo: cleanMemo
    });

    if (org.automation && org.automation.autoStaffAssign) {
      autoBalanceUnitStaff(state, org, unitA.id);
      autoBalanceUnitStaff(state, org, unitB.id);
    }

    if (!params.skipRecalc && GovSim.Sim && GovSim.Sim.recalculateOrg) GovSim.Sim.recalculateOrg(state, org);
    if (!params.skipSnapshot) captureSnapshot(state, org, `「${nameA}・${nameB}」分割`, 'reorg');
    return { ok: true, unitA, unitB };
  }

  function mergeUnitsAction(state, org, primaryUnitId, secondaryUnitId, newName, newUnitType, memo, opts) {
    opts = opts || {};
    if (primaryUnitId === secondaryUnitId) return { ok: false, error: '同じ部署同士は統合できません。' };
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
    unitA.quota = opts.targetQuota ? clamp(opts.targetQuota, 2, 12) : clamp((unitA.quota || 0) + (unitB.quota || 0), 0, 50);
    // 吸収部署にいた会計年度任用職員を統合先へ異動（孤児化防止）
    (org.fiscalStaff || []).forEach((f) => {
      if (f.unitId === unitB.id) f.unitId = unitA.id;
    });

    const childrenB = getChildrenUnits(org, unitB.id);
    childrenB.forEach((child) => {
      child.parentId = unitA.id;
      child.lineage.push({ dateStr: formatYearMonth(state.date), type: 'move', text: `「${oldNameB}」統合に伴い「${finalName}」傘下へ編入` });
    });

    let movedStaffCount = 0;
    org.staff.forEach((s) => {
      if (s.unitId === unitB.id) {
        s.unitId = unitA.id;
        s.familiarity = Math.max(58, Math.round(s.familiarity * 0.88));
        s.careerLog.push({ dateStr: formatYearMonth(state.date), text: `組織統合により「${oldNameB}」から「${finalName}」へ配置換` });
        movedStaffCount++;
      }
    });

    unitA.lineage.push({
      dateStr: formatYearMonth(state.date),
      type: 'merge',
      text: `「${oldNameA}」と「${oldNameB}」（旧設:${unitB.foundedDate}）を統合し「${finalName}」へ再編${cleanMemo ? ' ― ' + cleanMemo : ''}`
    });

    const archivedB = Object.assign({}, unitB, {
      abolishedDate: formatYearMonth(state.date),
      abolishedReason: `「${oldNameA}」と統合し「${finalName}」へ発展的解消`,
      successorName: finalName
    });
    archivedB.lineage = unitB.lineage.concat([{ dateStr: formatYearMonth(state.date), type: 'abolish', text: `「${finalName}」への統合により廃止` }]);
    org.abolishedUnits.unshift(archivedB);
    org.units = org.units.filter((u) => u.id !== unitB.id);

    addHistory(state, org, {
      category: 'reorg',
      subType: 'merge',
      title: `【統合】「${oldNameA}」と「${oldNameB}」を統合し「${finalName}」を発足`,
      detail: `職員 ${movedStaffCount}名・傘下 ${childrenB.length}部署を継承（新定員 ${unitA.quota}名）`,
      memo: cleanMemo
    });

    if (!opts.skipRecalc && GovSim.Sim && GovSim.Sim.recalculateOrg) GovSim.Sim.recalculateOrg(state, org);
    if (!opts.skipSnapshot) captureSnapshot(state, org, `「${finalName}」統合`, 'reorg');
    return { ok: true, unit: unitA };
  }

  function abolishUnitAction(state, org, unitId, memo, opts) {
    opts = opts || {};
    const unit = getUnitById(org, unitId);
    if (!unit || unit.parentId === null) return { ok: false, error: '最上位機関自体は廃止できません。' };
    const targetIds = [unit.id].concat(getDescendantUnitIds(org, unit.id));
    const idSet = {};
    targetIds.forEach((id) => {
      idSet[id] = true;
    });

    const remainingUnits = org.units.filter((u) => !idSet[u.id]);
    if (remainingUnits.length <= 1) return { ok: false, error: 'すべての部署を廃止することはできません。' };

    let releasedStaff = 0;
    org.staff.forEach((s) => {
      if (s.unitId && idSet[s.unitId]) {
        const prevName = getUnitNameById(org, s.unitId);
        s.unitId = null;
        s.lockedUnit = false;
        s.tenureMonths = 0;
        s.careerLog.push({ dateStr: formatYearMonth(state.date), text: `「${prevName}」廃止に伴い待機・再配置対象へ異動` });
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
        archived.lineage = u.lineage.concat([{ dateStr: formatYearMonth(state.date), type: 'abolish', text: `廃止${cleanMemo ? ' ― ' + cleanMemo : ''}` }]);
        org.abolishedUnits.unshift(archived);
      }
    });

    org.units = remainingUnits;
    // 廃止部署群にいた会計年度任用職員を他部署へ再配属（孤児化防止）
    const removedMap = {};
    targetIds.forEach((id) => {
      removedMap[id] = true;
    });
    (org.fiscalStaff || []).forEach((f) => {
      if (removedMap[f.unitId]) {
        const dest = pickTargetUnitForFiscal(org, f.domainId, null);
        f.unitId = dest ? dest.id : org.rootUnitId;
      }
    });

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

    if (!opts.skipRecalc && GovSim.Sim && GovSim.Sim.recalculateOrg) GovSim.Sim.recalculateOrg(state, org);
    if (!opts.skipSnapshot) captureSnapshot(state, org, `「${unit.name}」廃止`, 'reorg');
    return { ok: true, releasedStaff };
  }

  // 一括組織改編（Point 11：全庁または指定部局配下の「係→班」一括改組、名称一括置換、一律定数査定！）
  function bulkReorgAction(state, org, params) {
    // params: { scopeUnitId ('all' or unitId), mode ('convert_type' | 'rename_keyword' | 'adjust_quota'), ... }
    const scopeId = params.scopeUnitId || 'all';
    let allowedSet = null;
    if (scopeId !== 'all') {
      allowedSet = {};
      allowedSet[scopeId] = true;
      getDescendantUnitIds(org, scopeId).forEach((id) => {
        allowedSet[id] = true;
      });
    }

    const scopeLabel = scopeId === 'all' ? '全庁' : `「${getUnitNameById(org, scopeId)}」傘下`;
    const memo = String(params.memo || '').trim();
    let changedCount = 0;

    if (params.mode === 'convert_type') {
      const fromType = String(params.fromType || '係').trim();
      const toType = String(params.customToType || params.toType || '班').trim();
      if (!fromType || !toType || fromType === toType) {
        return { ok: false, error: '変換元と変換先の組織区分を異なるものにしてください。' };
      }
      const replaceSuffix = Boolean(params.replaceSuffix);
      const toMeta = Data.getUnitTypeMeta(toType);

      org.units.forEach((u) => {
        if (u.parentId === null) return;
        if (allowedSet && !allowedSet[u.id]) return;
        if (u.unitType !== fromType) return;

        const oldName = u.name;
        u.unitType = toType;
        u.overheadTier = toMeta.overheadTier || u.overheadTier;
        if (replaceSuffix && u.name.endsWith(fromType)) {
          u.name = u.name.slice(0, u.name.length - fromType.length) + toType;
        }
        u.lineage.push({
          dateStr: formatYearMonth(state.date),
          type: 'bulk',
          text: `一括機構改革により区分「${fromType}」→「${toType}」へ改組${u.name !== oldName ? `（新称:${u.name}）` : ''}`
        });
        changedCount++;
      });

      if (changedCount === 0) return { ok: false, error: `指定範囲内に区分「${fromType}」の部署が見つかりませんでした。` };

      addHistory(state, org, {
        category: 'reorg',
        subType: 'bulk_type',
        title: `【大機構改革】${scopeLabel}の「${fromType}」計 ${changedCount} 部署を「${toType}」制へ一括改組`,
        detail: replaceSuffix ? `部署名末尾の「〜${fromType}」も「〜${toType}」へ一括改称しました。` : '組織区分を一括変更しました。',
        memo
      });
    } else if (params.mode === 'rename_keyword') {
      const findStr = String(params.findStr || '').trim();
      const replaceStr = String(params.replaceStr || '').trim();
      if (!findStr) return { ok: false, error: '置換前のキーワードを入力してください。' };

      org.units.forEach((u) => {
        if (u.parentId === null) return;
        if (allowedSet && !allowedSet[u.id]) return;
        if (u.name.indexOf(findStr) === -1) return;

        const oldName = u.name;
        u.name = u.name.split(findStr).join(replaceStr);
        u.lineage.push({
          dateStr: formatYearMonth(state.date),
          type: 'rename',
          text: `一括名称改定により「${oldName}」→「${u.name}」へ改称`
        });
        changedCount++;
      });

      if (changedCount === 0) return { ok: false, error: `「${findStr}」を含む部署が見つかりませんでした。` };

      addHistory(state, org, {
        category: 'reorg',
        subType: 'bulk_rename',
        title: `【一括名称改定】${scopeLabel}で「${findStr}」→「${replaceStr}」へ計 ${changedCount} 部署を一括改称`,
        detail: '',
        memo
      });
    } else if (params.mode === 'adjust_quota') {
      const delta = parseInt(params.quotaDelta, 10) || 0;
      if (delta === 0) return { ok: false, error: '増減数を指定してください。' };

      org.units.forEach((u) => {
        if (u.parentId === null) return;
        if (allowedSet && !allowedSet[u.id]) return;
        if (!isOperationalUnit(org, u)) return;

        const prevQ = u.quota || 4;
        const nextQ = clamp(prevQ + delta, 2, 15);
        if (nextQ !== prevQ) {
          u.quota = nextQ;
          changedCount++;
        }
      });

      if (changedCount === 0) return { ok: false, error: '対象となる実働部署がありませんでした。' };

      addHistory(state, org, {
        category: 'reorg',
        subType: 'bulk_quota',
        title: `【一括定数査定】${scopeLabel}の実働 ${changedCount} 部署の定員を一律 ${delta > 0 ? '+' + delta : delta}名 改定`,
        detail: delta < 0 ? '行財政改革シーリングによる定数スリム化を実施' : '体制強化のため一斉増員枠を設定',
        memo
      });

      if (org.automation && org.automation.autoStaffAssign) {
        autoAssignStaffAction(state, org, false, true);
      }
    }

    if (!params.skipRecalc && GovSim.Sim && GovSim.Sim.recalculateOrg) GovSim.Sim.recalculateOrg(state, org);
    if (!params.skipSnapshot) captureSnapshot(state, org, `一括機構改革（${changedCount}部署）`, 'reorg');
    return { ok: true, changedCount };
  }

  // ====== 人事異動・厳格管理職階層対応オートバランス ======

  function isGradeCompatibleWithUnit(org, grade, roleLvl) {
    if (roleLvl === 'top') return grade >= 9;
    if (roleLvl === 'bureau' || roleLvl === 'dept') return grade >= 7;
    if (roleLvl === 'division') return grade >= 5 && grade <= 8;
    // 'section'（係・班）には4級（係長・主査）以下のみ配置する！
    return grade <= 4;
  }

  function scoreStaffForUnit(org, staff, unit) {
    const pos = getPositionById(org, staff.positionId);
    const grade = pos ? pos.grade : 2;
    const roleLvl = getUnitRoleLevel(org, unit);

    // 階層不適合（例：部長が係に入る、新人が局長席に入る）には大幅減点を与え自然な階層配置を保つ
    let gradeFit = 0;
    if (!isGradeCompatibleWithUnit(org, grade, roleLvl)) {
      gradeFit = -250;
    } else if (roleLvl === 'division' && grade >= 6 && pos.roleType === 'line_manager') {
      gradeFit = 45;
    } else if ((roleLvl === 'bureau' || roleLvl === 'dept') && grade >= 8) {
      gradeFit = 50;
    }

    const domains = unit.domains || [];
    if (domains.length === 0) {
      return gradeFit + staff.stats.coordination * 0.55 + staff.stats.policy * 0.45;
    }
    let best = 0;
    for (let i = 0; i < domains.length; i++) {
      const dom = Data.DOMAIN_MAP[domains[i]];
      if (!dom) continue;
      let sc = (staff.stats.clerical + staff.stats.expertise) * 0.5;
      if (dom.jobTypes.indexOf(staff.jobType) !== -1) sc += 34;
      if (staff.specialties.indexOf(dom.id) !== -1) sc += 18;
      for (let q = 0; q < staff.qualifications.length; q++) {
        if (dom.quals.indexOf(staff.qualifications[q]) !== -1) sc += 18;
      }
      if (sc > best) best = sc;
    }
    return gradeFit + best;
  }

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
    staff.familiarity = normTarget ? Math.max(48, Math.round(staff.familiarity * 0.70)) : staff.familiarity;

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
        title: `【異動発令】${staff.name}（${pos ? pos.name : ''}）を「${newUnitName}」へ発令`,
        detail: `旧所属：${oldUnitName}`
      });
      if (GovSim.Sim && GovSim.Sim.recalculateOrg) GovSim.Sim.recalculateOrg(state, org);
    }
    return { ok: true, staff };
  }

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
        detail: ''
      });
      if (GovSim.Sim && GovSim.Sim.recalculateOrg) GovSim.Sim.recalculateOrg(state, org);
    }
    return { ok: true, movedCount: count };
  }

  function toggleStaffLockAction(org, staffId) {
    const st = org.staff.find((s) => s.id === staffId);
    if (!st) return { ok: false };
    st.lockedUnit = !st.lockedUnit;
    return { ok: true, locked: st.lockedUnit, staff: st };
  }

  function autoBalanceUnitStaff(state, org, targetUnitId) {
    const target = getUnitById(org, targetUnitId);
    if (!target || target.parentId === null || (target.quota || 0) <= 0) return 0;

    const roleLvl = getUnitRoleLevel(org, target);
    const currentInTarget = org.staff.filter((s) => s.unitId === target.id).length;
    const needed = target.quota - currentInTarget;
    if (needed <= 0) return 0;

    const unitCounts = {};
    org.staff.forEach((s) => {
      if (s.unitId) unitCounts[s.unitId] = (unitCounts[s.unitId] || 0) + 1;
    });

    const candidates = [];
    org.staff.forEach((st) => {
      if (st.unitId === target.id || st.lockedUnit) return;
      const pos = getPositionById(org, st.positionId);
      const grade = pos ? pos.grade : 2;
      if (!isGradeCompatibleWithUnit(org, grade, roleLvl)) return;

      if (st.unitId === null) {
        candidates.push({ st, priority: 300 + scoreStaffForUnit(org, st, target) });
      } else {
        const curU = getUnitById(org, st.unitId);
        const cnt = unitCounts[st.unitId] || 0;
        const q = curU ? curU.quota || 0 : 0;
        if (cnt > q || (cnt >= 5 && cnt >= q)) {
          candidates.push({ st, priority: (cnt > q ? 140 : 0) + scoreStaffForUnit(org, st, target) });
        }
      }
    });

    candidates.sort((a, b) => b.priority - a.priority);
    let moved = 0;
    for (let i = 0; i < candidates.length && moved < needed; i++) {
      const c = candidates[i].st;
      if (c.unitId) unitCounts[c.unitId]--;
      transferStaffAction(state, org, c.id, target.id, true);
      moved++;
    }
    return moved;
  }

  // 管理職階層と係階層を厳格に区別して配置する自動人事エンジン
  function autoAssignStaffAction(state, org, onlyIdle, silent) {
    const allUnits = org.units.filter((u) => u.quota > 0);
    if (allUnits.length === 0) return { ok: false, error: '配属先がありません。' };

    const unitCounts = {};
    const unitRoleMap = {};
    org.units.forEach((u) => {
      unitCounts[u.id] = 0;
      unitRoleMap[u.id] = getUnitRoleLevel(org, u);
    });
    org.staff.forEach((s) => {
      if (s.unitId && unitCounts[s.unitId] !== undefined) unitCounts[s.unitId]++;
    });

    let movedCount = 0;

    function pickBestCompatibleUnit(st) {
      const pos = getPositionById(org, st.positionId);
      const grade = pos ? pos.grade : 2;
      let bestU = null;
      let bestSc = -99999;

      for (let i = 0; i < allUnits.length; i++) {
        const u = allUnits[i];
        const rLvl = unitRoleMap[u.id];
        if (!isGradeCompatibleWithUnit(org, grade, rLvl)) continue;

        const cnt = unitCounts[u.id] || 0;
        const vacancy = (u.quota || 0) - cnt;
        // 係が7名を超えないよう強く制御
        if (rLvl === 'section' && cnt >= 7 && vacancy <= 0) continue;

        let urgency = 0;
        (u.domains || []).forEach((dId) => {
          const ds = org.domainStats && org.domainStats[dId];
          if (ds && ds.fulfillment < 100) urgency += 100 - ds.fulfillment;
        });
        const stayBonus = st.unitId === u.id ? 16 : 0;
        const sc = vacancy * 32 + urgency * 0.7 + scoreStaffForUnit(org, st, u) + stayBonus;
        if (sc > bestSc) {
          bestSc = sc;
          bestU = u;
        }
      }
      return bestU;
    }

    if (onlyIdle) {
      const idleList = org.staff.filter((s) => s.unitId === null && !s.lockedUnit);
      idleList.forEach((st) => {
        const bestU = pickBestCompatibleUnit(st);
        if (bestU) {
          transferStaffAction(state, org, st.id, bestU.id, true);
          unitCounts[bestU.id]++;
          movedCount++;
        }
      });
    } else {
      const pool = [];
      // 1. 階層不適合者（昇任したのに係に残っている管理職など）＋定員超過者＋一部ローテーション対象を抽出
      org.units.forEach((u) => {
        const rLvl = unitRoleMap[u.id];
        const members = org.staff.filter((s) => s.unitId === u.id && !s.lockedUnit);
        const stayMembers = [];
        members.forEach((m) => {
          const pos = getPositionById(org, m.positionId);
          const g = pos ? pos.grade : 2;
          if (!isGradeCompatibleWithUnit(org, g, rLvl)) {
            pool.push(m);
            unitCounts[u.id]--;
          } else {
            stayMembers.push(m);
          }
        });

        stayMembers.sort((a, b) => scoreStaffForUnit(org, a, u) - scoreStaffForUnit(org, b, u));
        const excess = Math.max(0, (unitCounts[u.id] || 0) - (u.quota || 0));
        const rot = rLvl === 'section' ? Math.floor(stayMembers.length * 0.14) : 0;
        const releaseCount = Math.min(stayMembers.length, excess + rot);
        for (let i = 0; i < releaseCount; i++) {
          pool.push(stayMembers[i]);
          unitCounts[u.id]--;
        }
      });

      org.staff.forEach((s) => {
        if (s.unitId === null && !s.lockedUnit) pool.push(s);
      });

      pool.forEach((st) => {
        const bestU = pickBestCompatibleUnit(st);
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
          detail: '管理職の部課配置および各係の定員・専門適性を最適化しました。'
        });
      }
    }

    if (GovSim.Sim && GovSim.Sim.recalculateOrg) GovSim.Sim.recalculateOrg(state, org);
    return { ok: true, movedCount };
  }

  function emergencyRecruitAction(state, org, jobType, count, targetUnitId) {
    const num = clamp(parseInt(count, 10) || 1, 1, 50);
    const costPerHead = Math.round(org.personnelBudgetUnitScale * 2.5);
    const totalCost = num * costPerHead;
    if (org.finance.fund < totalCost) {
      return { ok: false, error: `財政調整基金が不足しています（必要: ${Data.formatMoney(totalCost)}）。` };
    }

    org.finance.fund -= totalCost;
    const era = Data.getEraForYear(state.date.year);
    const qualityBonus = Math.round((org.hrPolicy.salaryIndex - 100) * 0.45 + (era.recruitmentEase - 1) * 15);

    const hired = [];
    for (let i = 0; i < num; i++) {
      const jt = jobType === 'auto' || !jobType ? pick(Data.JOB_TYPES).id : jobType;
      const st = generateStaff(state, org, {
        jobType: jt,
        examCategory: 'experienced',
        age: randInt(26, 42),
        midCareer: true,
        grade: Math.random() < 0.35 ? 3 : 2,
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
    const destLabel = targetUnitId ? getUnitNameById(org, targetUnitId) : '自動適材配属';
    addHistory(state, org, {
      category: 'hr',
      subType: 'recruit',
      title: `【経験者・専門職採用】${jtLabel} ${num}名を中途採用（配属：${destLabel}）`,
      detail: `採用研修経費 ${Data.formatMoney(totalCost)}（代表：${hired[0].name} ほか）`
    });

    if (GovSim.Sim && GovSim.Sim.recalculateOrg) GovSim.Sim.recalculateOrg(state, org);
    return { ok: true, hired, totalCost };
  }

  // ====== 行革ポイント（改編Pt）＆ 4月定期機構改革（予約一斉発令） ======

  function ensureOrgReorgState(org) {
    if (typeof org.reorgPoints !== 'number' || isNaN(org.reorgPoints)) org.reorgPoints = 80;
    if (typeof org.reorgPointsCap !== 'number' || isNaN(org.reorgPointsCap) || org.reorgPointsCap < 150) org.reorgPointsCap = 150;
    if (!Array.isArray(org.fiscalStaff)) org.fiscalStaff = [];
    if (!org.reorgSchedule) org.reorgSchedule = 'april';
    if (!Array.isArray(org.pendingReorgs)) org.pendingReorgs = [];
    if (!org.lastMonthlyReorgGain) {
      org.lastMonthlyReorgGain = { total: 8, base: 5, trustBonus: 2, adminBonus: 1, fiscalMod: 0 };
    }
  }

  function isScheduledReorgDay(date, org) {
    ensureOrgReorgState(org);
    if (!date) return false;
    if (date.month === 4 && date.day === 1) return true;
    if (org.reorgSchedule === 'april_october' && date.month === 10 && date.day === 1) return true;
    return false;
  }

  function getNextReorgDateInfo(date, org) {
    ensureOrgReorgState(org);
    const cur = new Date(Date.UTC(date.year, (date.month || 1) - 1, date.day || 1));
    const candidates = [];
    const months = org.reorgSchedule === 'april_october' ? [4, 10] : [4];
    for (let y = date.year; y <= date.year + 1; y++) {
      months.forEach((m) => {
        const dt = new Date(Date.UTC(y, m - 1, 1));
        if (dt.getTime() > cur.getTime()) {
          candidates.push({ year: y, month: m, day: 1, dt });
        }
      });
    }
    candidates.sort((a, b) => a.dt.getTime() - b.dt.getTime());
    const next = candidates[0] || { year: date.year + 1, month: 4, day: 1, dt: new Date(Date.UTC(date.year + 1, 3, 1)) };
    const daysLeft = Math.max(1, Math.round((next.dt.getTime() - cur.getTime()) / 86400000));
    const isToday = isScheduledReorgDay(date, org);
    return {
      year: next.year,
      month: next.month,
      day: next.day,
      daysLeft,
      isToday,
      shortLabel: `${next.year}年${next.month}月1日`,
      fullLabel: isToday
        ? `本日（${date.year}年${date.month}月1日・定期発令日）`
        : `${next.year}年${next.month}月1日（あと${daysLeft}日）`
    };
  }

  function estimateBulkAffectedCount(org, params) {
    const scopeId = params.scopeUnitId || 'all';
    const targetIds = scopeId === 'all' ? org.units.map((u) => u.id) : getDescendantUnitIds(org, scopeId);
    const idSet = {};
    targetIds.forEach((id) => {
      idSet[id] = true;
    });
    let count = 0;
    org.units.forEach((u) => {
      if (u.parentId === null || !idSet[u.id]) return;
      if (params.mode === 'convert_type') {
        if (u.unitType === params.fromType) count++;
      } else if (params.mode === 'rename_keyword') {
        if (params.findStr && u.name.indexOf(params.findStr) !== -1) count++;
      } else if (params.mode === 'adjust_quota') {
        if (isOperationalUnit(org, u)) count++;
      }
    });
    return count;
  }

  // 予約済みの新設・分割部署を含めた「発令後プレビュー組織一覧」を返す（連鎖改編用）
  function getProjectedUnits(org) {
    const list = (org.units || []).slice();
    const seen = {};
    list.forEach((u) => {
      seen[u.id] = true;
    });
    (org.pendingReorgs || []).forEach((p) => {
      (p.createdUnits || []).forEach((cu) => {
        if (!cu || !cu.id || seen[cu.id]) return;
        seen[cu.id] = true;
        list.push(
          Object.assign({}, cu, {
            isPlanned: true,
            planId: p.id,
            sourceOpType: p.opType,
            agg: { directHeadcount: 0, headcount: 0, directQuota: cu.quota || 0, quota: cu.quota || 0, directSalaryCost: 0, totalSalaryCost: 0 },
            lineage: [],
            customDuties: []
          })
        );
      });
    });
    return list;
  }

  function getProjectedUnitById(org, unitId) {
    const existing = getUnitById(org, unitId);
    if (existing) return existing;
    const all = getProjectedUnits(org);
    return all.find((u) => u.id === unitId) || null;
  }

  function getProjectedChildrenUnits(org, parentId) {
    return getProjectedUnits(org)
      .filter((u) => u.parentId === parentId)
      .sort((a, b) => {
        const sa = typeof a.sortOrder === 'number' ? a.sortOrder : 999999;
        const sb = typeof b.sortOrder === 'number' ? b.sortOrder : 999999;
        return sa - sb;
      });
  }

  function getProjectedUnitDepth(org, unitId) {
    let depth = 0;
    let cur = getProjectedUnitById(org, unitId);
    while (cur && cur.parentId && depth < 12) {
      depth++;
      cur = getProjectedUnitById(org, cur.parentId);
    }
    return depth;
  }

  function getProjectedDescendantUnitIds(org, unitId) {
    const res = [];
    const stack = [unitId];
    while (stack.length > 0) {
      const cid = stack.pop();
      const ch = getProjectedChildrenUnits(org, cid);
      for (let i = 0; i < ch.length; i++) {
        res.push(ch[i].id);
        stack.push(ch[i].id);
      }
    }
    return res;
  }

  // 定例機構改革（4月・10月）の大幅減額コスト（臨時即時発令時は +100% 割増）
  function calcReorgCost(org, opType, params) {
    params = params || {};
    if (opType === 'create') {
      const unitType = String(params.customUnitType || params.unitType || '係').trim();
      const tier = Data.getUnitTypeMeta(unitType).overheadTier || 'small';
      if (tier === 'large') return 10;
      if (tier === 'medium') return 7;
      return 4;
    }
    if (opType === 'edit') {
      const unit = getUnitById(org, params.unitId);
      if (!unit) return 2;
      const nameChanged = params.name !== undefined && String(params.name).trim() !== unit.name;
      const typeVal = String(params.customUnitType || params.unitType || unit.unitType).trim();
      const typeChanged = unit.parentId !== null && typeVal !== unit.unitType;
      const quotaChanged = unit.parentId !== null && params.quota !== undefined && parseInt(params.quota, 10) !== unit.quota;
      const oldDom = (unit.domains || []).slice().sort().join(',');
      const newDom = Array.isArray(params.domains) ? params.domains.slice().sort().join(',') : oldDom;
      const domChanged = unit.parentId !== null && oldDom !== newDom;
      if (!nameChanged && !typeChanged && !quotaChanged && !domChanged) return 1; // 事務分掌メモ追記のみ
      return 2;
    }
    if (opType === 'split') {
      const unitA = getUnitById(org, params.unitId);
      const movedOther = params.parentIdB && unitA && params.parentIdB !== unitA.parentId && params.parentIdB !== unitA.id;
      return movedOther ? 6 : 5;
    }
    if (opType === 'move') return 3;
    if (opType === 'merge') return 4;
    if (opType === 'abolish') return 2;
    if (opType === 'bulk') {
      const est = estimateBulkAffectedCount(org, params);
      return clamp(6 + Math.ceil(est * 0.2), 7, 18);
    }
    return 4;
  }

  function queueReorgPlanAction(state, org, opType, params) {
    ensureOrgReorgState(org);
    params = Object.assign({}, params);
    let targetUnitId = null;
    let targetUnitName = '';
    let summary = '';
    let createdUnits = [];

    if (opType === 'create') {
      const parent = getProjectedUnitById(org, params.parentId);
      if (!parent) return { ok: false, error: '上位部署が見つかりません。' };
      const name = String(params.name || '').trim();
      if (!name) return { ok: false, error: '新設する部署名を入力してください。' };
      if (getProjectedUnitDepth(org, parent.id) >= 8) return { ok: false, error: '階層が深すぎます（最大8階層まで）。' };
      const unitType = String(params.customUnitType || params.unitType || '係').trim() || '係';
      const meta = Data.getUnitTypeMeta(unitType);
      const domains = Array.isArray(params.domains) ? params.domains.slice() : [];
      const quota = clamp(parseInt(params.quota, 10) >= 0 ? parseInt(params.quota, 10) : (domains.length > 0 ? 5 : 2), 0, 50);
      const plannedId = nextId(state, 'u');
      params.plannedId = plannedId;
      createdUnits.push({
        id: plannedId,
        parentId: parent.id,
        name,
        unitType,
        overheadTier: meta.overheadTier || 'small',
        quota,
        domains
      });
      targetUnitId = parent.id;
      targetUnitName = parent.name;
      summary = `➕ 新設：「${parent.name}${parent.isPlanned ? '(予定)' : ''}」の下に「${name}」（${unitType}・定員${quota}名）`;
    } else if (opType === 'edit') {
      const unit = getUnitById(org, params.unitId);
      if (!unit) return { ok: false, error: '対象の部署が見つかりません。' };
      const newName = String(params.name || '').trim();
      if (!newName) return { ok: false, error: '部署名を空にはできません。' };
      targetUnitId = unit.id;
      targetUnitName = unit.name;
      const parts = [];
      if (newName !== unit.name) parts.push(`改称→${newName}`);
      if (unit.parentId !== null) {
        const nextType = String(params.customUnitType || params.unitType || unit.unitType).trim();
        if (nextType !== unit.unitType) parts.push(`区分→${nextType}`);
        if (params.quota !== undefined && parseInt(params.quota, 10) !== unit.quota) parts.push(`定員${unit.quota}→${parseInt(params.quota, 10)}名`);
        if (Array.isArray(params.domains)) {
          const oldK = (unit.domains || []).slice().sort().join(',');
          const newK = params.domains.slice().sort().join(',');
          if (oldK !== newK) parts.push('所掌変更');
        }
      }
      if (params.customDutiesText !== undefined) {
        const oldText = (unit.customDuties || []).join('\n').trim();
        if (String(params.customDutiesText).trim() !== oldText) parts.push('分掌更新');
      }
      if (parts.length === 0) return { ok: false, error: '変更内容がありません。名称・区分・定員・所掌・分掌のいずれかを変更してください。' };
      summary = `✏️ 改定：「${unit.name}」（${parts.join('・')}）`;
    } else if (opType === 'split') {
      const unitA = getUnitById(org, params.unitId);
      if (!unitA || unitA.parentId === null) return { ok: false, error: 'この部署は分割できません。' };
      const nameA = String(params.nameA || '').trim() || `${unitA.name}第一`;
      const nameB = String(params.nameB || '').trim();
      if (!nameB) return { ok: false, error: '分割して新設する部署（B側）の名称を入力してください。' };
      const unitTypeB = String(params.unitTypeB || unitA.unitType).trim();
      const metaB = Data.getUnitTypeMeta(unitTypeB);
      const domainsB = Array.isArray(params.domainsB) ? params.domainsB.slice() : [];
      const quotaB = clamp(parseInt(params.quotaB, 10) >= 0 ? parseInt(params.quotaB, 10) : Math.max(2, Math.floor((unitA.quota || 5) / 2)), 0, 50);
      const plannedIdB = nextId(state, 'u');
      params.plannedIdB = plannedIdB;
      let parentBId = params.placeUnderA ? unitA.id : unitA.parentId;
      let parentBNote = '';
      if (params.parentIdB) {
        const pB = getProjectedUnitById(org, params.parentIdB);
        if (!pB) return { ok: false, error: 'B側の設置先（移管先）部署が見つかりません。' };
        if (getProjectedUnitDepth(org, pB.id) >= 8) return { ok: false, error: '移管先の階層が深すぎます（最大8階層まで）。' };
        parentBId = pB.id;
        if (pB.id !== unitA.parentId) parentBNote = `（B→「${pB.name}${pB.isPlanned ? '(予定)' : ''}」傘下）`;
      }
      createdUnits.push({
        id: plannedIdB,
        parentId: parentBId,
        name: nameB,
        unitType: unitTypeB,
        overheadTier: metaB.overheadTier || 'small',
        quota: quotaB,
        domains: domainsB
      });
      targetUnitId = unitA.id;
      targetUnitName = unitA.name;
      summary = `✂️ 2分割：「${unitA.name}」→「${nameA}」＆「${nameB}」${parentBNote}`;
    } else if (opType === 'move') {
      const unit = getUnitById(org, params.unitId);
      const newParent = getProjectedUnitById(org, params.newParentId);
      if (!unit || !newParent) return { ok: false, error: '移管元または移管先部署を選択してください。' };
      if (unit.parentId === null) return { ok: false, error: '最上位機関自体は移管できません。' };
      if (unit.id === newParent.id || getProjectedDescendantUnitIds(org, unit.id).indexOf(newParent.id) !== -1) {
        return { ok: false, error: '自身または自身の傘下部署へは移管できません。' };
      }
      if (unit.parentId === newParent.id) return { ok: false, error: 'すでにその上位部署の傘下にあります。' };
      targetUnitId = unit.id;
      targetUnitName = unit.name;
      summary = `🔀 移管：「${unit.name}」を「${newParent.name}${newParent.isPlanned ? '(予定)' : ''}」傘下へ`;
    } else if (opType === 'merge') {
      const keepU = getUnitById(org, params.keepUnitId);
      const absorbU = getUnitById(org, params.absorbUnitId);
      if (!keepU || !absorbU) return { ok: false, error: '統合先部署を選択してください。' };
      if (keepU.parentId === null || absorbU.parentId === null || keepU.id === absorbU.id) {
        return { ok: false, error: 'この組み合わせでは統合できません。' };
      }
      targetUnitId = keepU.id;
      targetUnitName = keepU.name;
      const mergedName = String(params.newName || keepU.name).trim() || keepU.name;
      summary = `🔗 統合：「${keepU.name}」＋「${absorbU.name}」→「${mergedName}」`;
    } else if (opType === 'abolish') {
      const unit = getUnitById(org, params.unitId);
      if (!unit || unit.parentId === null) return { ok: false, error: 'この部署は廃止できません。' };
      targetUnitId = unit.id;
      targetUnitName = unit.name;
      summary = `🗑️ 廃止：「${unit.name}」（${unit.unitType}）`;
    } else if (opType === 'bulk') {
      const estCount = estimateBulkAffectedCount(org, params);
      if (estCount === 0) return { ok: false, error: '条件に該当する対象部署が0件です。' };
      targetUnitId = params.scopeUnitId || 'all';
      const scopeName = targetUnitId === 'all' ? '全庁' : getUnitNameById(org, targetUnitId);
      if (params.mode === 'convert_type') {
        const toType = String(params.customToType || params.toType || '班').trim();
        summary = `🔄 一括改組（${scopeName}）：「${params.fromType}」→「${toType}」（対象 ${estCount}部署）`;
      } else if (params.mode === 'rename_keyword') {
        summary = `🔄 一括改称（${scopeName}）：「${params.findStr}」→「${params.replaceStr || ''}」（対象 ${estCount}部署）`;
      } else {
        const d = parseInt(params.quotaDelta, 10) || 0;
        summary = `🔄 一括定数査定（${scopeName}）：一律 ${d > 0 ? '+' : ''}${d}名（対象 ${estCount}部署）`;
      }
    } else {
      return { ok: false, error: '不明な改編種別です。' };
    }

    const cost = calcReorgCost(org, opType, params);
    if (org.reorgPoints < cost) {
      return {
        ok: false,
        error: `行革ポイントが不足しています（必要: ${cost} Pt ／ 保有: ${org.reorgPoints} Pt）。毎月1日に自動回復します。`
      };
    }

    org.reorgPoints -= cost;
    const plan = {
      id: nextId(state, 'plan'),
      opType,
      targetUnitId,
      targetUnitName,
      params,
      createdUnits,
      summary,
      cost,
      createdDate: formatDateFull(state.date)
    };
    org.pendingReorgs.push(plan);
    return { ok: true, plan, cost };
  }

  function cancelReorgPlanAction(state, org, planId) {
    ensureOrgReorgState(org);
    const idx = org.pendingReorgs.findIndex((p) => p.id === planId);
    if (idx === -1) return { ok: false, error: '対象の改編案が見つかりません。' };
    const removed = org.pendingReorgs.splice(idx, 1)[0];
    let refunded = removed.cost || 0;
    const deadUnitIds = {};
    (removed.createdUnits || []).forEach((cu) => {
      if (cu && cu.id) deadUnitIds[cu.id] = true;
    });

    // 削除された新設/分割予定部署に依存する後続の改編案も連動取消＆全額返還
    let cascadedCount = 0;
    let changed = Object.keys(deadUnitIds).length > 0;
    while (changed) {
      changed = false;
      const keep = [];
      for (let i = 0; i < org.pendingReorgs.length; i++) {
        const p = org.pendingReorgs[i];
        const pr = p.params || {};
        const depends =
          (pr.parentId && deadUnitIds[pr.parentId]) ||
          (pr.parentIdB && deadUnitIds[pr.parentIdB]) ||
          (pr.newParentId && deadUnitIds[pr.newParentId]) ||
          (pr.unitId && deadUnitIds[pr.unitId]) ||
          (pr.keepUnitId && deadUnitIds[pr.keepUnitId]) ||
          (pr.absorbUnitId && deadUnitIds[pr.absorbUnitId]);
        if (depends) {
          refunded += p.cost || 0;
          cascadedCount++;
          (p.createdUnits || []).forEach((cu) => {
            if (cu && cu.id) deadUnitIds[cu.id] = true;
          });
          changed = true;
        } else {
          keep.push(p);
        }
      }
      org.pendingReorgs = keep;
    }

    org.reorgPoints = clamp(org.reorgPoints + refunded, 0, org.reorgPointsCap || 150);
    return { ok: true, removed, cascadedCount, refunded };
  }

  function clearPendingReorgsAction(state, org) {
    ensureOrgReorgState(org);
    let refunded = 0;
    org.pendingReorgs.forEach((p) => {
      refunded += p.cost || 0;
    });
    const count = org.pendingReorgs.length;
    org.pendingReorgs = [];
    org.reorgPoints = clamp(org.reorgPoints + refunded, 0, org.reorgPointsCap || 150);
    return { ok: true, count, refunded };
  }

  function executePendingReorgsAction(state, org, triggerMode) {
    ensureOrgReorgState(org);
    const plans = org.pendingReorgs.slice();
    if (plans.length === 0) return { ok: false, error: '発令待ちの改編案はありません。' };

    const isScheduledDay = isScheduledReorgDay(state.date, org);
    const totalBaseCost = plans.reduce((acc, p) => acc + (p.cost || 0), 0);
    const extraCost = triggerMode === 'emergency' && !isScheduledDay ? totalBaseCost : 0;

    if (extraCost > 0 && org.reorgPoints < extraCost) {
      return {
        ok: false,
        error: `臨時即時発令の追加ポイントが不足しています（追加必要: ${extraCost} Pt ／ 保有: ${org.reorgPoints} Pt）。定期改編日まで待つと追加コストなしで発令されます。`
      };
    }

    if (extraCost > 0) {
      org.reorgPoints -= extraCost;
    }

    org.pendingReorgs = [];
    let executed = 0;
    let skipped = 0;
    let refunded = 0;
    const summaryLines = [];

    for (let i = 0; i < plans.length; i++) {
      const p = plans[i];
      let res = { ok: false };
      try {
        const batchOpts = { skipRecalc: true, skipSnapshot: true };
        if (p.opType === 'create') {
          res = createUnitAction(state, org, Object.assign({}, p.params, batchOpts));
        } else if (p.opType === 'edit') {
          res = updateUnitAction(state, org, p.params.unitId, Object.assign({}, p.params, batchOpts));
        } else if (p.opType === 'split') {
          res = splitUnitAction(state, org, p.params.unitId, Object.assign({}, p.params, batchOpts));
        } else if (p.opType === 'move') {
          res = moveUnitAction(state, org, p.params.unitId, p.params.newParentId, p.params.memo, batchOpts);
        } else if (p.opType === 'merge') {
          res = mergeUnitsAction(
            state,
            org,
            p.params.keepUnitId,
            p.params.absorbUnitId,
            p.params.newName,
            p.params.newUnitType,
            p.params.memo,
            Object.assign({ targetQuota: p.params.targetQuota }, batchOpts)
          );
        } else if (p.opType === 'abolish') {
          res = abolishUnitAction(state, org, p.params.unitId, p.params.memo, batchOpts);
        } else if (p.opType === 'bulk') {
          res = bulkReorgAction(state, org, Object.assign({}, p.params, batchOpts));
        } else if (p.opType === 'transfer' && GovSim.Juris) {
          res = GovSim.Juris.executeTransfer(state, p.params);
        }
      } catch (_) {
        res = { ok: false };
      }

      if (res && res.ok) {
        executed++;
        summaryLines.push(p.summary);
      } else {
        skipped++;
        refunded += p.cost || 0;
      }
    }

    if (refunded > 0) {
      org.reorgPoints = clamp(org.reorgPoints + refunded, 0, org.reorgPointsCap || 150);
    }

    if (executed > 0) {
      const label =
        triggerMode === 'scheduled'
          ? `【${Data.toWareki(state.date.year)}${state.date.month}月 定期機構改革 一斉発令】計 ${executed}件の組織改編を断行`
          : isScheduledDay
          ? `【${Data.toWareki(state.date.year)}${state.date.month}月 機構改革 一斉発令】計 ${executed}件の組織改編を断行`
          : `【臨時機構改革 一斉発令】計 ${executed}件の組織改編を緊急断行（追加行革Pt ${extraCost}）`;

      addHistory(state, org, {
        category: 'reorg',
        subType: 'batch',
        title: label,
        detail: summaryLines.slice(0, 5).join(' ／ ') + (summaryLines.length > 5 ? ` ほか${summaryLines.length - 5}件` : '')
      });

      if (org.automation && org.automation.autoStaffAssign) {
        autoAssignStaffAction(state, org, false, true);
      }
      if (GovSim.Sim && GovSim.Sim.recalculateOrg) {
        GovSim.Sim.recalculateOrg(state, org);
      }
      captureSnapshot(
        state,
        org,
        `${state.date.year}年${state.date.month}月 機構改革（${executed}件一斉発令）`,
        'reorg'
      );
    }

    return { ok: true, executed, skipped, refunded, extraCost, summaryLines };
  }

  // ====== v0.7 多様な部署名自動生成（AI・提案・新規係用：重複ゼロ保証） ======
  const DOMAIN_NAME_STEMS = {
    civil_reg: ['総合窓口', '住民記録', '戸籍交付', 'マイナンバー支援', '証明発行', '市民サービス', '届出審査'],
    tax_rev: ['課税調査', '収納整理', '資産評価', '納税相談', '徴収推進', '税制企画', '債権管理'],
    budget_fin: ['財政企画', '予算調整', '決算審査', '公有資産', '行革推進', '基金運用', '事業評価'],
    hr_labor: ['人事企画', '任用給与', '職員育成', '労務安全', '人材活用', '組織定員', '福利厚生'],
    legal_audit: ['法制審査', '例規調整', '文書公開', '行政監察', 'コンプラ推進', '不服審査', '監査支援'],
    disaster: ['危機管理', '防災計画', '応急対策', '避難支援', '広域応援', '減災推進', '消防連携'],
    infra_urban: ['道路保全', '街路整備', '橋梁維持', '都市計画', '建築指導', '河川治水', '上下水道整備'],
    env_sanitation: ['環境保全', '脱炭素推進', '資源循環', '廃棄物対策', '公害監視', '清掃指導', '自然共生'],
    health_infect: ['感染症対策', '疫学監視', '予防接種', '地域保健', '健康増進', '検診推進', '衛生管理'],
    medical_hosp: ['地域医療', '病院支援', '救急医療', '医師確保', '医療連携', '周産期支援', '看護確保'],
    elder_welfare: ['高齢支援', '介護認定', '地域包括', '認知症支援', '障害福祉', '生活援護', '福祉施設指導'],
    child_edu: ['こども企画', '保育支援', '子育て相談', '就学支援', '学校施設', '児童家庭', '青少育成'],
    industry_tour: ['産業振興', '企業誘致', '創業支援', '観光推進', '商業活性', '中小金融', '地域ブランド'],
    agri_region: ['農政企画', '農村整備', '林業水産', '移住定住', '地域おこし', '鳥獣対策', '地産地消'],
    pr_citizen: ['広報企画', '広聴相談', '市民協働', '情報発信', '地域交流', '報道連絡', '住民対話'],
    digital_dx: ['行政DX', 'システム標準化', 'オンライン推進', '情報保全', 'データ活用', '業務改革BPR', 'クラウド基盤'],
    general_affairs: ['庶務集中', '契約入札', '出納経理', '管財調達', '庁舎管理', '文書出納', '事業庶務']
  };

  function generateUniqueUnitName(org, domainId, unitType) {
    const suffix = String(unitType || '係').trim() || '係';
    const existing = {};
    getProjectedUnits(org).forEach((u) => {
      existing[u.name] = true;
    });
    const stems = (DOMAIN_NAME_STEMS[domainId] || ['行政企画', '業務推進', '総合調整', '実務担当']).slice();
    for (let i = stems.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = stems[i];
      stems[i] = stems[j];
      stems[j] = tmp;
    }
    const variants = ['', '推進', '支援', '調整', '企画', '管理'];
    for (let v = 0; v < variants.length; v++) {
      for (let i = 0; i < stems.length; i++) {
        const stem = stems[i];
        const vPart = variants[v] && stem.indexOf(variants[v]) === -1 ? variants[v] : '';
        const cand = `${stem}${vPart}${suffix}`;
        if (!existing[cand]) return cand;
      }
    }
    const base = stems[0] || (Data.DOMAIN_MAP[domainId] ? Data.DOMAIN_MAP[domainId].shortName : '業務');
    for (let n = 2; n <= 30; n++) {
      const cand = `${base}第${n}${suffix}`;
      if (!existing[cand]) return cand;
    }
    return `${base}特命${suffix}`;
  }

  // ====== v0.8 建制順（並び順）変更 ＆ 地方公営企業（独立採算会計） ======
  function ensureUnitSortOrders(org) {
    const byParent = {};
    (org.units || []).forEach((u) => {
      const k = u.parentId || '__root__';
      if (!byParent[k]) byParent[k] = [];
      byParent[k].push(u);
    });
    Object.keys(byParent).forEach((k) => {
      const list = byParent[k];
      const hasAny = list.some((u) => typeof u.sortOrder === 'number');
      if (!hasAny) {
        list.forEach((u, idx) => {
          u.sortOrder = (idx + 1) * 10;
        });
      } else {
        list.sort((a, b) => (typeof a.sortOrder === 'number' ? a.sortOrder : 999999) - (typeof b.sortOrder === 'number' ? b.sortOrder : 999999));
        list.forEach((u, idx) => {
          u.sortOrder = (idx + 1) * 10;
        });
      }
    });
  }

  function reorderUnitAction(state, org, unitId, direction) {
    const unit = getUnitById(org, unitId);
    if (!unit || unit.parentId === null) return { ok: false, error: '最上位機関の建制順は変更できません。' };
    ensureUnitSortOrders(org);
    const siblings = getChildrenUnits(org, unit.parentId);
    const idx = siblings.findIndex((u) => u.id === unit.id);
    if (idx === -1) return { ok: false, error: '対象部署が見つかりません。' };

    let nextIdx = idx;
    if (direction === 'up') nextIdx = Math.max(0, idx - 1);
    else if (direction === 'down') nextIdx = Math.min(siblings.length - 1, idx + 1);
    else if (direction === 'top') nextIdx = 0;
    else if (direction === 'bottom') nextIdx = siblings.length - 1;

    if (nextIdx === idx) return { ok: false, error: 'すでにその端（先頭または末尾）にあります。' };
    siblings.splice(idx, 1);
    siblings.splice(nextIdx, 0, unit);
    siblings.forEach((u, i) => {
      u.sortOrder = (i + 1) * 10;
    });
    return { ok: true, unit, newRank: nextIdx + 1, total: siblings.length };
  }

  function getEnterpriseUnits(org) {
    return (org.units || []).filter((u) => Boolean(u.isEnterprise));
  }

  function getEnterpriseRootForUnit(org, unitId) {
    let cur = getUnitById(org, unitId);
    let guard = 0;
    while (cur && guard++ < 12) {
      if (cur.isEnterprise) return cur;
      cur = cur.parentId ? getUnitById(org, cur.parentId) : null;
    }
    return null;
  }

  const ENTERPRISE_ELIGIBLE_DOMAINS = {
    infra_urban: true,
    env_sanitation: true,
    medical_hosp: true,
    industry_tour: true,
    agri_region: true,
    elder_welfare: true
  };

  function toggleEnterpriseAction(state, org, unitId, kind) {
    ensureOrgReorgState(org);
    const u = getUnitById(org, unitId);
    if (!u || u.parentId !== org.rootUnitId) {
      return { ok: false, error: '地方公営企業化（独立採算化）は本庁直轄の局・部に対して行えます。' };
    }
    if (u.isEnterprise) {
      if (org.reorgPoints < 6) return { ok: false, error: '一般会計への直営化には行革ポイント 6Pt が必要です。' };
      org.reorgPoints -= 6;
      u.isEnterprise = false;
      u.enterpriseConfig = null;
      if (u.unitType === '公営企業局') u.unitType = '局';
      u.lineage.push({ dateStr: formatYearMonth(state.date), type: 'edit', text: '地方公営企業（特別会計）から一般会計直営へ移行' });
      addHistory(state, org, { category: 'reorg', subType: 'enterprise', title: `【直営化】「${u.name}」を一般会計へ編入`, detail: '独立採算制を終了し一般会計予算へ統合（-6Pt）' });
    } else {
      if (org.tier === 'ministry') {
        return { ok: false, error: '中央省庁は地方公営企業法の対象外です（県庁・市役所・公社で設置できます）。' };
      }
      const desc = [u.id].concat(getDescendantUnitIds(org, u.id)).map((id) => getUnitById(org, id)).filter(Boolean);
      const doms = [];
      desc.forEach((x) => (x.domains || []).forEach((d) => doms.push(d)));
      const eligibleCnt = doms.filter((d) => ENTERPRISE_ELIGIBLE_DOMAINS[d]).length;
      if (/官房|公室|総務|財政|税務|委員会|監査|防災/.test(u.name) || doms.length === 0 || eligibleCnt / doms.length < 0.5) {
        return { ok: false, error: '公営企業化できるのは水道・土木・環境・医療・産業・福祉施設等の料金事業系部局のみです（総務・税務・法務等は不可）。' };
      }
      if (org.reorgPoints < 12) {
        return { ok: false, error: '地方公営企業への移行には条例制定のため行革ポイント 12Pt が必要です。' };
      }
      if (GovSim.Parliament && GovSim.Parliament.evaluateBudgetBill) {
        const ev = GovSim.Parliament.evaluateBudgetBill(state, org, org.budgetPolicy);
        if (!ev.passed) {
          return { ok: false, error: `公営企業化条例には${org.parliament ? org.parliament.assemblyName : '議会'}の過半数支持が必要です（現在 賛成 ${ev.yesSeats}/${ev.majority}）。` };
        }
      }
      org.reorgPoints -= 12;
      u.isEnterprise = true;
      const inferredKind =
        kind ||
        (/水道/.test(u.name)
          ? 'water'
          : /病院|医療/.test(u.name)
          ? 'hospital'
          : /交通|バス|鉄道/.test(u.name)
          ? 'transit'
          : /企業|電気/.test(u.name)
          ? 'utility'
          : 'general');
      u.enterpriseConfig = {
        kind: inferredKind,
        feeIndex: 100,
        reserveFund: Math.round((org.annualBudgetManYen || 14400000) * 0.008),
        lastRevenue: 0,
        lastExpense: 0,
        lastBalance: 0,
        lastTransferToGeneral: 0
      };
      u.unitType = '公営企業局';
      u.lineage.push({ dateStr: formatYearMonth(state.date), type: 'edit', text: '地方公営企業法適用（独立採算・公営企業会計）へ移行' });
      addHistory(state, org, { category: 'reorg', subType: 'enterprise', title: `【地方公営企業化】「${u.name}」を独立採算制へ移行`, detail: '料金収入による独立採算会計へ分離（一般会計の予算制約対象外）' });
    }
    if (GovSim.Sim && GovSim.Sim.recalculateOrg) GovSim.Sim.recalculateOrg(state, org);
    return { ok: true, unit: u, isEnterprise: u.isEnterprise };
  }

  function adjustEnterpriseFeeAction(state, org, unitId, delta) {
    const u = getUnitById(org, unitId);
    if (!u || !u.isEnterprise || !u.enterpriseConfig) return { ok: false, error: '対象の地方公営企業が見つかりません。' };
    u.enterpriseConfig.feeIndex = clamp((u.enterpriseConfig.feeIndex || 100) + delta, 80, 130);
    if (GovSim.Sim && GovSim.Sim.recalculateOrg) GovSim.Sim.recalculateOrg(state, org);
    return { ok: true, feeIndex: u.enterpriseConfig.feeIndex, unit: u };
  }

  // ====== v0.8 実在する会計年度任用職員（第1号パート／第2号フルタイム・実名＆所属部署付き） ======
  const FISCAL_TYPES = {
    part_time: {
      id: 'part_time',
      label: '第1号(パート)',
      shortLabel: '1号パート',
      workHours: 29,
      wageMult: 0.48,
      outputMult: 0.65,
      color: '#0284c7',
      desc: '週29時間勤務。報酬は正職員の約48%と安いが、短時間のため処理能力は約65%。'
    },
    full_time: {
      id: 'full_time',
      label: '第2号(フル)',
      shortLabel: '2号フル',
      workHours: 38.75,
      wageMult: 0.72,
      outputMult: 0.9,
      color: '#0d9488',
      desc: '週38.75時間勤務。報酬は正職員の約72%、処理能力は約90%の即戦力。'
    }
  };

  function generateFiscalPersonIdentity(domainId) {
    const age = randInt(23, 64);
    const sEntry = pick(Data.SURNAME_ENTRIES);
    const gPool =
      age >= 48 ? Data.GIVEN_NAME_POOLS.senior : age >= 33 ? Data.GIVEN_NAME_POOLS.mid : Data.GIVEN_NAME_POOLS.young;
    const gEntry = pick(gPool);
    const dom = Data.DOMAIN_MAP[domainId];
    const jobType = dom && dom.jobTypes && dom.jobTypes[0] ? dom.jobTypes[0] : 'admin';
    return {
      name: `${sEntry[0]} ${gEntry[0]}`,
      furigana: `${sEntry[1]} ${gEntry[1]}`,
      age,
      jobType
    };
  }

  function pickTargetUnitForFiscal(org, domainId, preferredUnitId) {
    if (preferredUnitId) {
      const pu = getUnitById(org, preferredUnitId);
      if (pu) return pu;
    }
    const candidates = (org.units || []).filter((u) => u.parentId !== null && u.domains && u.domains.indexOf(domainId) !== -1);
    if (candidates.length > 0) {
      // 既存の会計年度任用職員が少ない係へバランス配属
      candidates.sort((a, b) => {
        const ca = (org.fiscalStaff || []).filter((f) => f.unitId === a.id).length;
        const cb = (org.fiscalStaff || []).filter((f) => f.unitId === b.id).length;
        return ca - cb;
      });
      return candidates[0];
    }
    const firstChild = getChildrenUnits(org, org.rootUnitId)[0];
    return firstChild || getUnitById(org, org.rootUnitId);
  }

  function ensureFiscalStaffState(org) {
    if (!Array.isArray(org.fiscalStaff)) org.fiscalStaff = [];
    if (!org.automation) org.automation = { autoStaffAssign: true, autoAnnualRecruit: true, autoPromote: true, autoQuotaTune: false };
    if (typeof org.automation.autoFiscalHire !== 'boolean') org.automation.autoFiscalHire = false;
    if (typeof org.automation.autoFiscalRenew !== 'boolean') org.automation.autoFiscalRenew = true;
    if (!org.automation.autoFiscalType || !FISCAL_TYPES[org.automation.autoFiscalType]) org.automation.autoFiscalType = 'part_time';
    if (typeof org.automation.fiscalTriggerPct !== 'number') org.automation.fiscalTriggerPct = 88;

    // 旧v0.7の数字データがあれば、実名・所属部署・1号/2号区分を自動補完する
    org.fiscalStaff.forEach((f) => {
      if (!f.fiscalType || !FISCAL_TYPES[f.fiscalType]) f.fiscalType = 'part_time';
      const ft = FISCAL_TYPES[f.fiscalType];
      if (!f.workHours) f.workHours = ft.workHours;
      if (!f.name) {
        const ident = generateFiscalPersonIdentity(f.domainId);
        f.name = ident.name;
        f.furigana = ident.furigana;
        f.age = ident.age;
        f.jobType = ident.jobType;
      }
      if (!f.unitId || !getUnitById(org, f.unitId)) {
        const u = pickTargetUnitForFiscal(org, f.domainId, null);
        f.unitId = u ? u.id : org.rootUnitId;
      }
    });
  }

  function getFiscalStaffCap(org) {
    const base = org.initialStaffCount || (org.staff && org.staff.length) || 100;
    return Math.max(18, Math.round(base * 0.3));
  }

  function getFiscalStaffMonthlyWageFor(org, fiscalType) {
    const ft = FISCAL_TYPES[fiscalType] || FISCAL_TYPES.part_time;
    const unitScale = org.personnelBudgetUnitScale || 45;
    const salaryRatio = ((org.hrPolicy && org.hrPolicy.salaryIndex) || 100) / 100;
    return Math.max(10, Math.round(unitScale * ft.wageMult * salaryRatio));
  }

  function getFiscalStaffMonthlyWage(org) {
    return getFiscalStaffMonthlyWageFor(org, 'part_time');
  }

  function getFiscalStaffCountByDomain(org, domainId) {
    ensureFiscalStaffState(org);
    let cnt = 0;
    for (let i = 0; i < org.fiscalStaff.length; i++) {
      if (!domainId || org.fiscalStaff[i].domainId === domainId) cnt++;
    }
    return cnt;
  }

  function getFiscalStaffByUnit(org, unitId) {
    ensureFiscalStaffState(org);
    return org.fiscalStaff.filter((f) => f.unitId === unitId);
  }

  function hireFiscalStaffAction(state, org, domainId, count, reason, opts) {
    ensureFiscalStaffState(org);
    opts = opts || {};
    let targetDomainId = domainId;
    if (!targetDomainId && opts.unitId) {
      const pu = getUnitById(org, opts.unitId);
      if (pu && pu.domains && pu.domains.length > 0) targetDomainId = pu.domains[0];
    }
    const dom = Data.DOMAIN_MAP[targetDomainId] || Data.DOMAINS[0];
    if (!dom) return { ok: false, error: '対象分野が見つかりません。' };

    const fiscalType = FISCAL_TYPES[opts.fiscalType] ? opts.fiscalType : (org.automation && org.automation.autoFiscalType) || 'part_time';
    const ft = FISCAL_TYPES[fiscalType];
    const n = clamp(parseInt(count, 10) || 1, 1, 20);
    const cap = getFiscalStaffCap(org);
    const avail = cap - org.fiscalStaff.length;
    if (avail <= 0) {
      return { ok: false, error: `会計年度任用職員の上限（${cap}名）に達しています。` };
    }
    const actual = Math.min(n, avail);
    const wage = getFiscalStaffMonthlyWageFor(org, fiscalType);
    const hireFee = Math.round(wage * 0.35 * actual);
    if (org.finance && org.finance.fund < hireFee) {
      return { ok: false, error: `財政調整基金が不足しているため任用できません（必要初期費: ${Data.formatMoney(hireFee)}）。` };
    }
    const endYear = state.date.month >= 4 ? state.date.year + 1 : state.date.year;
    const hiredPeople = [];

    for (let i = 0; i < actual; i++) {
      const targetUnit = pickTargetUnitForFiscal(org, dom.id, opts.unitId);
      const ident = generateFiscalPersonIdentity(dom.id);
      const person = {
        id: nextId(state, 'fs'),
        name: ident.name,
        furigana: ident.furigana,
        age: ident.age,
        jobType: ident.jobType,
        fiscalType,
        workHours: ft.workHours,
        unitId: targetUnit ? targetUnit.id : org.rootUnitId,
        domainId: dom.id,
        hiredDate: formatYearMonth(state.date),
        termEndYear: endYear,
        reason: reason || '繁忙期対応'
      };
      org.fiscalStaff.push(person);
      hiredPeople.push(person);
    }
    org.finance.fund -= hireFee;
    if (GovSim.Sim && GovSim.Sim.recalculateOrg) GovSim.Sim.recalculateOrg(state, org);
    return { ok: true, count: actual, hireFee, wage, domainName: dom.shortName, fiscalTypeLabel: ft.label, hiredPeople };
  }

  function releaseFiscalStaffAction(state, org, domainId, count) {
    ensureFiscalStaffState(org);
    const n = clamp(parseInt(count, 10) || 1, 1, 50);
    let removed = 0;
    const kept = [];
    for (let i = 0; i < org.fiscalStaff.length; i++) {
      const f = org.fiscalStaff[i];
      if ((!domainId || f.domainId === domainId) && removed < n) {
        removed++;
      } else {
        kept.push(f);
      }
    }
    if (removed === 0) return { ok: false, error: '解除対象の会計年度任用職員がいません。' };
    org.fiscalStaff = kept;
    if (GovSim.Sim && GovSim.Sim.recalculateOrg) GovSim.Sim.recalculateOrg(state, org);
    return { ok: true, removed };
  }

  function releaseSingleFiscalStaffAction(state, org, fiscalId) {
    ensureFiscalStaffState(org);
    const idx = org.fiscalStaff.findIndex((f) => f.id === fiscalId);
    if (idx === -1) return { ok: false, error: '対象の会計年度任用職員が見つかりません。' };
    const removed = org.fiscalStaff.splice(idx, 1)[0];
    if (GovSim.Sim && GovSim.Sim.recalculateOrg) GovSim.Sim.recalculateOrg(state, org);
    return { ok: true, removed };
  }

  function runAutoFiscalStaff(state, org, isEventTrigger) {
    ensureFiscalStaffState(org);
    if (!org.automation.autoFiscalHire) return { hired: 0, released: 0 };
    if (org.finance && org.finance.fund < 0) return { hired: 0, released: 0 };

    const triggerPct = clamp(org.automation.fiscalTriggerPct || 88, 65, 100);
    const fiscalType = org.automation.autoFiscalType || 'part_time';
    let hired = 0;
    let released = 0;

    const shortageList = Data.DOMAINS.map((d) => ({
      d,
      st: org.domainStats && org.domainStats[d.id]
    }))
      .filter((x) => x.st && x.st.fulfillment < triggerPct && !x.st.budgetConstrained)
      .sort((a, b) => a.st.fulfillment - b.st.fulfillment);

    for (let i = 0; i < shortageList.length && i < 4; i++) {
      const item = shortageList[i];
      const gapPct = triggerPct - item.st.fulfillment;
      const want = isEventTrigger ? clamp(Math.ceil(gapPct / 10), 1, 4) : clamp(Math.ceil(gapPct / 12), 1, 3);
      const r = hireFiscalStaffAction(state, org, item.d.id, want, isEventTrigger ? '時事繁忙の自動任用' : '月次自動任用', { fiscalType });
      if (r.ok) hired += r.count;
    }

    if (!isEventTrigger && org.fiscalStaff.length > 0 && !org.automation.autoFiscalRenew) {
      Data.DOMAINS.forEach((d) => {
        const st = org.domainStats && org.domainStats[d.id];
        const curCnt = getFiscalStaffCountByDomain(org, d.id);
        if (curCnt > 0 && st && st.fulfillment >= 108 && !(st.eventAddPct > 0)) {
          const r = releaseFiscalStaffAction(state, org, d.id, Math.min(curCnt, 2));
          if (r.ok) released += r.removed;
        }
      });
    }

    return { hired, released };
  }

  function expireFiscalStaffOnAprilFirst(state, org) {
    ensureFiscalStaffState(org);
    const total = org.fiscalStaff.length;
    if (total === 0) return 0;

    if (org.automation && org.automation.autoFiscalRenew) {
      // 継続雇用（自動再任用）：正職員より人件費を抑えつつ戦力を維持！
      org.fiscalStaff.forEach((f) => {
        f.age = Math.min(68, (f.age || 35) + 1);
        f.termEndYear = state.date.year + 1;
      });
      addHistory(state, org, {
        category: 'hr',
        subType: 'fiscal_renew',
        title: `【年度更新 再任用】会計年度任用職員 ${total}名を継続任用`,
        detail: '年度末満了に伴い自動再任用を実施しました（正職員より人件費を抑制）。'
      });
      return 0;
    }

    org.fiscalStaff = [];
    addHistory(state, org, {
      category: 'hr',
      subType: 'fiscal_expire',
      title: `【年度末 任期満了】会計年度任用職員 ${total}名が任期満了`,
      detail: '自動再任用OFFのため任期終了しました。必要に応じて再任用してください。'
    });
    return total;
  }

  // ====== v0.8 多彩な現状診断 ＆ 改編案の自動提案エンジン（課・事務所の新設・分割・移管・統合・公営企業・1号/2号任用） ======
  function generateReorgProposals(state, org) {
    ensureOrgReorgState(org);
    ensureFiscalStaffState(org);
    const proposals = [];
    const seenKey = {};
    const styleUnitType = org.namingStyle === 'team' ? '班' : '係';

    const pushProp = (item) => {
      if (seenKey[item.key] || proposals.length >= 9) return;
      seenKey[item.key] = true;
      proposals.push(item);
    };

    const findBestParentForDomain = (domainId) => {
      const sameDom = org.units.find((u) => u.parentId && u.domains && u.domains.indexOf(domainId) !== -1);
      if (sameDom && sameDom.parentId) {
        const par = getUnitById(org, sameDom.parentId);
        if (par) return par;
      }
      if (domainId === 'general_affairs') {
        const central = getChildrenUnits(org, org.rootUnitId).find((u) => /官房|総務|管理|経営/.test(u.name));
        if (central) {
          const ch = getChildrenUnits(org, central.id)[0];
          return ch || central;
        }
      }
      const firstDept = getChildrenUnits(org, org.rootUnitId)[0];
      return firstDept || getUnitById(org, org.rootUnitId);
    };

    // 1. 担当0部署の分野（最優先）
    Data.DOMAINS.forEach((d) => {
      const st = org.domainStats && org.domainStats[d.id];
      if (!st || st.assignedUnits > 0) return;
      const par = findBestParentForDomain(d.id);
      const name = generateUniqueUnitName(org, d.id, styleUnitType);
      const params = { parentId: par.id, unitType: styleUnitType, name, quota: 5, domains: [d.id], memo: `提案採用：「${d.shortName}」担当不在の解消` };
      pushProp({
        key: `zero_${d.id}`,
        priority: 'critical',
        badge: '🚨 緊急・新設',
        title: `「${par.name}」の下に「${name}」を新設`,
        reason: `「${d.name}」の担当部署が0件で業務が止まっています。`,
        actionType: 'queue_reorg',
        opType: 'create',
        params,
        cost: calcReorgCost(org, 'create', params)
      });
    });

    // 2. 肥大化した課（傘下に5係以上）の「課の2分割（子係を自動振分）」
    const bigDiv = org.units.find((u) => {
      if (!u.parentId || u.parentId === org.rootUnitId) return false;
      const lvl = getUnitRoleLevel(org, u);
      return lvl === 'division' && getChildrenUnits(org, u.id).length >= 5;
    });
    if (bigDiv) {
      const ch = getChildrenUnits(org, bigDiv.id);
      const moveHalf = ch.slice(Math.ceil(ch.length / 2)).map((c) => c.id);
      const baseClean = bigDiv.name.replace(/(課|室|所|事務所|センター)$/, '');
      const nameA = `${baseClean}第一課`;
      const nameB = `${baseClean}第二課`;
      const params = {
        unitId: bigDiv.id,
        nameA,
        nameB,
        unitTypeA: '課',
        unitTypeB: '課',
        quotaA: 2,
        quotaB: 2,
        domainsA: [],
        domainsB: [],
        moveChildUnitIds: moveHalf,
        memo: '提案採用：肥大化した課の2分割による統率強化'
      };
      pushProp({
        key: `split_div_${bigDiv.id}`,
        priority: 'warn',
        badge: '✂️ 課の分割',
        title: `肥大化した「${bigDiv.name}」（傘下${ch.length}係）を2課に分割`,
        reason: `1つの課に${ch.length}係が集中しており決裁負荷が高い状態です。子係${moveHalf.length}件を「${nameB}」へ移管します。`,
        actionType: 'queue_reorg',
        opType: 'split',
        params,
        cost: calcReorgCost(org, 'split', params)
      });
    }

    // 3. 過密係（所属8名以上）の2分割
    org.units.forEach((u) => {
      if (!u.parentId || !isOperationalUnit(org, u)) return;
      const agg = getUnitAggregate(org, u.id);
      if (agg.directHeadcount >= 8) {
        const baseClean = u.name.replace(/(係|班|課|室)$/, '');
        const params = {
          unitId: u.id,
          nameA: `${baseClean}第一${u.unitType}`,
          nameB: `${baseClean}第二${u.unitType}`,
          unitTypeA: u.unitType,
          unitTypeB: u.unitType,
          quotaA: Math.ceil(agg.directHeadcount / 2),
          quotaB: Math.floor(agg.directHeadcount / 2),
          domainsA: (u.domains || []).slice(),
          domainsB: (u.domains || []).slice(),
          memo: '提案採用：過密ロスの解消'
        };
        pushProp({
          key: `overcrowd_${u.id}`,
          priority: 'warn',
          badge: '✂️ 過密分割',
          title: `「${u.name}」（${agg.directHeadcount}名）を2分割`,
          reason: '1係8名以上で過密効率ロスが発生中。分割すると適正規模へ回復します。',
          actionType: 'queue_reorg',
          opType: 'split',
          params,
          cost: calcReorgCost(org, 'split', params)
        });
      }
    });

    // 4. 多業務兼務係（3業務以上）の分離（別課への直接移管付きも活用）
    org.units.forEach((u) => {
      if (!u.parentId || !u.domains || u.domains.length < 3) return;
      const half = Math.ceil(u.domains.length / 2);
      const domA = u.domains.slice(0, half);
      const domB = u.domains.slice(half);
      const nameB = generateUniqueUnitName(org, domB[0], u.unitType);
      const bestParB = findBestParentForDomain(domB[0]);
      const params = {
        unitId: u.id,
        nameA: u.name,
        nameB,
        unitTypeA: u.unitType,
        unitTypeB: u.unitType,
        quotaA: Math.max(3, Math.ceil((u.quota || 6) / 2)),
        quotaB: Math.max(3, Math.floor((u.quota || 6) / 2)),
        domainsA: domA,
        domainsB: domB,
        parentIdB: bestParB ? bestParB.id : u.parentId,
        memo: '提案採用：多業務兼務ロスの解消'
      };
      pushProp({
        key: `multi_${u.id}`,
        priority: 'warn',
        badge: '✂️ 分離移管',
        title: `「${u.name}」から「${nameB}」を分離${bestParB && bestParB.id !== u.parentId ? `→「${bestParB.name}」へ移管` : ''}`,
        reason: `${u.domains.length}業務兼務による効率低下（-16%〜）を専任化で改善します。`,
        actionType: 'queue_reorg',
        opType: 'split',
        params,
        cost: calcReorgCost(org, 'split', params)
      });
    });

    // 5. 現場・地域対応が逼迫している分野への「事務所／推進課」の新設提案
    const severeShort = Data.DOMAINS.map((d) => ({ d, st: org.domainStats && org.domainStats[d.id] }))
      .filter((x) => x.st && x.st.fulfillment < 76 && !x.st.budgetConstrained && x.d.id !== 'general_affairs')
      .sort((a, b) => a.st.fulfillment - b.st.fulfillment);

    if (severeShort.length > 0) {
      const top = severeShort[0];
      const parDiv = findBestParentForDomain(top.d.id);
      const parDept = parDiv && parDiv.parentId && parDiv.parentId !== org.rootUnitId ? getUnitById(org, parDiv.parentId) : parDiv;
      const isFieldDom =
        org.tier !== 'ministry' && ['infra_urban', 'disaster', 'agri_region', 'health_infect'].indexOf(top.d.id) !== -1;
      const newDivType = isFieldDom ? '所・支所・事務所' : '課';
      const newDivName = isFieldDom ? `${top.d.shortName}事務所` : `${top.d.shortName}推進課`;
      const existingSame = getProjectedUnits(org).some((u) => u.name === newDivName);
      if (parDept && !existingSame) {
        const params = {
          parentId: parDept.id,
          unitType: newDivType,
          name: newDivName,
          quota: 2,
          domains: [],
          memo: `提案採用：「${top.d.name}」の抜本強化に向けた${newDivType}新設`
        };
        pushProp({
          key: `new_div_${top.d.id}`,
          priority: 'critical',
          badge: isFieldDom ? '🏢 事務所新設' : '🏛️ 課の新設',
          title: `「${parDept.name}」に「${newDivName}」を新設`,
          reason: `「${top.d.name}」が充足${top.st.fulfillment}%と深刻な不足。新設後に「➕傘下に新設」で専門係をぶら下げられます。`,
          actionType: 'queue_reorg',
          opType: 'create',
          params,
          cost: calcReorgCost(org, 'create', params)
        });
      }
    }

    // 6. 庶務・契約・経理の不足対策（集中 vs 現場分散）
    const gaSt = org.domainStats && org.domainStats.general_affairs;
    if (gaSt && gaSt.fulfillment < 92) {
      const par = findBestParentForDomain('general_affairs');
      const name = generateUniqueUnitName(org, 'general_affairs', styleUnitType);
      const params = { parentId: par.id, unitType: styleUnitType, name, quota: 5, domains: ['general_affairs'], memo: '提案採用：庶務ボトルネック解消' };
      pushProp({
        key: 'ga_shortage',
        priority: 'critical',
        badge: '📎 庶務集中',
        title: `「${par.name}」に「${name}」を新設（集中効率+18%）`,
        reason: `庶務・契約・経理が充足${gaSt.fulfillment}%で全庁の執行が滞っています。`,
        actionType: 'queue_reorg',
        opType: 'create',
        params,
        cost: calcReorgCost(org, 'create', params)
      });
    } else if (org.affairsSummary && org.affairsSummary.regime === 'centralized') {
      // 集中型のみのとき、最も忙しい事業部局へ現場庶務係（+7%現場支援）を分散設置する戦略提案
      const lineDepts = getChildrenUnits(org, org.rootUnitId).filter((u) => !/官房|総務|管理|経営/.test(u.name));
      if (lineDepts.length > 0) {
        const targetDept = lineDepts[0];
        const targetDiv = getChildrenUnits(org, targetDept.id)[0] || targetDept;
        const name = generateUniqueUnitName(org, 'general_affairs', styleUnitType);
        const params = { parentId: targetDiv.id, unitType: styleUnitType, name, quota: 4, domains: ['general_affairs'], memo: '提案採用：現場密着の分散庶務による部局+7%ブースト' };
        pushProp({
          key: `ga_local_${targetDept.id}`,
          priority: 'tip',
          badge: '📎 分散庶務',
          title: `「${targetDiv.name}」へ「${name}」を配置（部局出力+7%）`,
          reason: `現在「集中型」のみです。「${targetDept.name}」内に庶務係を置くと同部局の事業係すべてが+7%強化されます。`,
          actionType: 'queue_reorg',
          opType: 'create',
          params,
          cost: calcReorgCost(org, 'create', params)
        });
      }
    }

    // 7. 人手不足分野（充足<84%）への係新設 / 予算増額 / 1号・2号会計年度任用
    const shortages = Data.DOMAINS.map((d) => ({ d, st: org.domainStats && org.domainStats[d.id] }))
      .filter((x) => x.st && x.st.fulfillment < 84)
      .sort((a, b) => a.st.fulfillment - b.st.fulfillment);

    shortages.slice(0, 3).forEach(({ d, st }) => {
      if (st.budgetConstrained) {
        pushProp({
          key: `bud_${d.id}`,
          priority: 'critical',
          badge: '💸 予算制約',
          title: `議会で「${d.shortName}」向け事業予算を増額（または公営企業化・移管）`,
          reason: `職員は足りていますが事業予算上限（資金充足${Math.round((st.fundingRatio || 0) * 100)}%）で頭打ちです。`,
          actionType: 'open_parliament',
          domainId: d.id,
          cost: 0
        });
      } else if (st.eventAddPct > 0 || (org.finance && org.finance.personnelRatioPct > 21)) {
        const fType = st.fulfillment < 72 ? 'full_time' : 'part_time';
        const fLbl = FISCAL_TYPES[fType].label;
        pushProp({
          key: `fisc_${d.id}`,
          priority: 'warn',
          badge: '🕒 会計年度任用',
          title: `「${d.shortName}」へ${fLbl}職員を2名任用（定員外・0Pt）`,
          reason:
            st.eventAddPct > 0
              ? `時事繁忙（+${st.eventAddPct}%）へ即日対応できます。`
              : `人件費率${org.finance.personnelRatioPct}%を抑えつつ人手不足（充足${st.fulfillment}%）を補えます。`,
          actionType: 'hire_fiscal',
          domainId: d.id,
          fiscalType: fType,
          count: 2,
          cost: 0
        });
      } else {
        const par = findBestParentForDomain(d.id);
        const name = generateUniqueUnitName(org, d.id, styleUnitType);
        const params = { parentId: par.id, unitType: styleUnitType, name, quota: 5, domains: [d.id], memo: `提案採用：「${d.shortName}」慢性不足の解消` };
        pushProp({
          key: `short_${d.id}`,
          priority: st.fulfillment < 72 ? 'critical' : 'warn',
          badge: st.fulfillment < 72 ? '🚨 係増設' : '⚠️ 体制強化',
          title: `「${par.name}」の下に「${name}」を新設`,
          reason: `「${d.name}」が充足${st.fulfillment}%と慢性不足（残務${Math.round(st.backlog || 0)}）。`,
          actionType: 'queue_reorg',
          opType: 'create',
          params,
          cost: calcReorgCost(org, 'create', params)
        });
      }
    });

    // 8. 係の移管提案（同一課内に1係だけ異分野が混ざっており、本家の課が別にある場合）
    const misplaced = org.units.find((u) => {
      if (!u.parentId || !u.domains || u.domains.length !== 1) return false;
      const sibs = getChildrenUnits(org, u.parentId);
      if (sibs.length < 2) return false;
      const sameInSibs = sibs.filter((x) => x.domains && x.domains.indexOf(u.domains[0]) !== -1).length;
      if (sameInSibs > 1) return false;
      const otherHome = org.units.find((x) => x.id !== u.id && x.parentId && x.parentId !== u.parentId && x.domains && x.domains.indexOf(u.domains[0]) !== -1);
      return Boolean(otherHome && otherHome.parentId);
    });
    if (misplaced) {
      const otherHome = org.units.find((x) => x.id !== misplaced.id && x.parentId && x.parentId !== misplaced.parentId && x.domains && x.domains.indexOf(misplaced.domains[0]) !== -1);
      const destDiv = otherHome && getUnitById(org, otherHome.parentId);
      if (destDiv) {
        const params = { unitId: misplaced.id, newParentId: destDiv.id, memo: '提案採用：同分野部署の集約移管' };
        pushProp({
          key: `move_${misplaced.id}`,
          priority: 'tip',
          badge: '🔀 係の移管',
          title: `「${misplaced.name}」を「${destDiv.name}」傘下へ移管`,
          reason: `関連業務を扱う「${destDiv.name}」へ集約することで管理統率と連携がわかりやすくなります。`,
          actionType: 'queue_reorg',
          opType: 'move',
          params,
          cost: calcReorgCost(org, 'move', params)
        });
      }
    }

    // 9. 大幅余剰分野（充足>135%）の統合（merge）またはスリム化
    const surpluses = Data.DOMAINS.map((d) => ({ d, st: org.domainStats && org.domainStats[d.id] }))
      .filter((x) => x.st && x.st.fulfillment >= 135 && x.st.assignedUnits >= 2)
      .sort((a, b) => b.st.fulfillment - a.st.fulfillment);

    if (surpluses.length > 0) {
      const top = surpluses[0];
      const sameDomSecs = org.units.filter((x) => x.parentId && x.domains && x.domains.length === 1 && x.domains[0] === top.d.id);
      if (sameDomSecs.length >= 2 && (sameDomSecs[0].quota || 5) + (sameDomSecs[1].quota || 5) <= 10) {
        const keepU = sameDomSecs[0];
        const absU = sameDomSecs[1];
        const targetQuota = clamp(Math.ceil(((keepU.quota || 5) + (absU.quota || 5)) * 0.65), 4, 7);
        const params = { keepUnitId: keepU.id, absorbUnitId: absU.id, newName: keepU.name, newUnitType: keepU.unitType, targetQuota, memo: '提案採用：余剰係の統廃合（定数適正化）' };
        pushProp({
          key: `merge_${keepU.id}`,
          priority: 'tip',
          badge: '🔗 係の統合',
          title: `余剰の「${keepU.name}」と「${absU.name}」を統合`,
          reason: `「${top.d.shortName}」が充足${top.st.fulfillment}%と過剰。統廃合で人件費と人員を不足分野へ回せます。`,
          actionType: 'queue_reorg',
          opType: 'merge',
          params,
          cost: calcReorgCost(org, 'merge', params)
        });
      } else if (sameDomSecs.length > 0 && (sameDomSecs[0].quota || 0) >= 5) {
        const u = sameDomSecs[0];
        const params = { unitId: u.id, name: u.name, unitType: u.unitType, quota: u.quota - 1, domains: u.domains.slice(), memo: '提案採用：余剰分野の定員スリム化' };
        pushProp({
          key: `slim_${u.id}`,
          priority: 'tip',
          badge: '💡 定員調整',
          title: `「${u.name}」の定員を ${u.quota}→${u.quota - 1}名 へ縮減`,
          reason: `「${top.d.shortName}」が充足${top.st.fulfillment}%と余剰。人員を不足分野へ回せます。`,
          actionType: 'queue_reorg',
          opType: 'edit',
          params,
          cost: calcReorgCost(org, 'edit', params)
        });
      }
    }

    return proposals;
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
    getUnitRoleLevel,
    isOperationalUnit,
    getUnitAggregate,
    getUnitDutiesAndStatus,
    addHistory,
    captureSnapshot,
    createOrganization,
    createUnitAction,
    updateUnitAction,
    moveUnitAction,
    splitUnitAction,
    mergeUnitsAction,
    abolishUnitAction,
    bulkReorgAction,
    ensureOrgReorgState,
    isScheduledReorgDay,
    getNextReorgDateInfo,
    estimateBulkAffectedCount,
    getProjectedUnits,
    getProjectedUnitById,
    getProjectedChildrenUnits,
    getProjectedUnitDepth,
    calcReorgCost,
    queueReorgPlanAction,
    cancelReorgPlanAction,
    clearPendingReorgsAction,
    executePendingReorgsAction,
    generateUniqueUnitName,
    FISCAL_TYPES,
    ensureUnitSortOrders,
    reorderUnitAction,
    getEnterpriseUnits,
    getEnterpriseRootForUnit,
    toggleEnterpriseAction,
    adjustEnterpriseFeeAction,
    ensureFiscalStaffState,
    getFiscalStaffByUnit,
    getFiscalStaffMonthlyWageFor,
    releaseSingleFiscalStaffAction,
    getFiscalStaffCap,
    getFiscalStaffMonthlyWage,
    getFiscalStaffCountByDomain,
    hireFiscalStaffAction,
    releaseFiscalStaffAction,
    runAutoFiscalStaff,
    expireFiscalStaffOnAprilFirst,
    generateReorgProposals,
    isGradeCompatibleWithUnit,
    scoreStaffForUnit,
    transferStaffAction,
    transferMultipleStaffAction,
    toggleStaffLockAction,
    autoBalanceUnitStaff,
    autoAssignStaffAction,
    emergencyRecruitAction
  };
})();
