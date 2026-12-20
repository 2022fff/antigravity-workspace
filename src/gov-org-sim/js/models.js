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
    if (hasChildren) return 'division';
    if (unit.domains && unit.domains.length > 0) return 'section';
    if (meta.roleLevel === 'division') return 'division';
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

  // 傘下すべての係・実働部署が所掌する分野の充足率（平均・最低・不足数）を集計（課・部・事務所の折りたたみ表示用）
  function getUnitSubtreeFulfillment(org, unitId) {
    const ids = [unitId].concat(getDescendantUnitIds(org, unitId));
    const domSet = {};
    for (let i = 0; i < ids.length; i++) {
      const u = getUnitById(org, ids[i]);
      if (!u || !u.domains || u.domains.length === 0) continue;
      for (let j = 0; j < u.domains.length; j++) {
        domSet[u.domains[j]] = true;
      }
    }
    const domIds = Object.keys(domSet);
    if (domIds.length === 0) return null;
    let sum = 0;
    let minF = 999;
    let worstDomainId = null;
    let shortageCount = 0;
    domIds.forEach((dId) => {
      const st =
        (org.domainStats && org.domainStats[dId]) ||
        (org.enterpriseDomainStats && org.enterpriseDomainStats[dId]);
      const f = st ? st.fulfillment : 100;
      sum += f;
      if (f < minF) {
        minF = f;
        worstDomainId = dId;
      }
      if (f < 85) shortageCount++;
    });
    const worstDef = worstDomainId && (Data.getAnyDomain ? Data.getAnyDomain(worstDomainId) : Data.DOMAIN_MAP[worstDomainId]);
    return {
      avgFulfillment: Math.round(sum / domIds.length),
      minFulfillment: minF,
      shortageCount,
      domainCount: domIds.length,
      worstDomainName: worstDef ? worstDef.shortName : ''
    };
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
        const dom = Data.getAnyDomain ? Data.getAnyDomain(dId) : Data.DOMAIN_MAP[dId];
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
    } else if (
      uDomains.some((dId) => {
        const ds =
          (org.domainStats && org.domainStats[dId]) ||
          (org.enterpriseDomainStats && org.enterpriseDomainStats[dId]);
        return ds && ds.fulfillment < 80;
      })
    ) {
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
    const jobType = opts.jobType || 'admin';
    const jobInfo = Data.getJobTypeInfo ? Data.getJobTypeInfo(jobType, org) : Data.JOB_TYPE_MAP[jobType] || Data.JOB_TYPE_MAP.admin;
    const baseGroup = Data.getJobBaseGroup ? Data.getJobBaseGroup(jobType, org) : jobType;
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
      (Data.SCHOOLS_BY_EXAM[schoolTierKey] && Data.SCHOOLS_BY_EXAM[schoolTierKey][baseGroup]) ||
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

    // 得意分野（細分化職種の対象分野を最優先）
    const matchingDomains =
      jobInfo && Array.isArray(jobInfo.domains) && jobInfo.domains.length > 0
        ? Data.DOMAINS.filter((d) => jobInfo.domains.indexOf(d.id) !== -1)
        : Data.DOMAINS.filter((d) => d.jobTypes.indexOf(baseGroup) !== -1);
    const otherDomains = Data.DOMAINS.filter((d) => matchingDomains.indexOf(d) === -1);
    const specialties = [(matchingDomains.length > 0 ? pick(matchingDomains) : pick(Data.DOMAINS)).id];
    if (Math.random() < 0.6) {
      const pool = Math.random() < 0.7 && matchingDomains.length > 1 ? matchingDomains : otherDomains;
      const secId = pick(pool).id;
      if (specialties.indexOf(secId) === -1) specialties.push(secId);
    }

    // 資格
    const candidateQuals = Data.QUALIFICATIONS.filter((q) => q.jobTypes.indexOf(baseGroup) !== -1);
    const qualifications = [];
    const qualChance =
      (baseGroup === 'medical' || baseGroup === 'welfare' || baseGroup === 'civil' ? 0.72 : 0.40) +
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
      careerLog.push({ dateStr: `${joinYear}年4月`, text: `${org.name}入庁（${examLabel}・${jobInfo.name}）` });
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

    // 管理職配置用の直属ポスト定員（本庁3名、局・官房・部3名、課・室・所3名、末端係は4〜7名！）
    let quota;
    if (parentId === null) quota = 3;
    else if (hasChildren) quota = 3;
    else quota = clamp(node.quota || 5, 4, 7);

    const siblingCount = org.units.filter((u) => u.parentId === (parentId || null)).length;
    const isEnt = Boolean(node.isEnterprise || typeLabel === '公営企業局' || meta.isEnterprise);
    const entKind = node.enterpriseKind || (isEnt ? 'general' : null);
    const unitName = parentId === null
      ? node.name
      : Data.localizeUnitNameForYear
      ? Data.localizeUnitNameForYear(node.name, state && state.date ? state.date.year : 2025)
      : node.name;
    const unit = {
      id,
      name: unitName,
      parentId: parentId || null,
      unitType: typeLabel,
      overheadTier: parentId === null ? 'root' : meta.overheadTier,
      sortOrder: (siblingCount + 1) * 10,
      isEnterprise: isEnt,
      enterpriseConfig: isEnt
        ? { kind: entKind || 'general', feeIndex: 100, reserveFund: 0, lastRevenue: 0, lastExpense: 0, lastBalance: 0, lastTransferToGeneral: 0 }
        : null,
      regionId: node.regionId || null,
      isRegionalOffice: Boolean(node.isRegionalOffice || node.regionId),
      quota,
      domains: node.domains ? node.domains.slice() : [],
      customDuties: [],
      foundedDate: formatYearMonth(state.date),
      lineage: [
        {
          dateStr: formatYearMonth(state.date),
          type: 'create',
          text: parentId === null ? `${unitName} 発足` : `初期設置（区分:${typeLabel} ／ 定員:${quota}名）`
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

    // 機関別の専門職体系を初期化（国・県・市・公社ごとに細分化・有無を最適化）
    if (GovSim.Models && GovSim.Models.ensureOrgJobConfig) {
      GovSim.Models.ensureOrgJobConfig(org);
    } else {
      org.enabledJobTypes = ((Data.DEFAULT_ORG_JOB_PRESETS && Data.DEFAULT_ORG_JOB_PRESETS[org.tier]) || ['admin', 'finance', 'civil', 'medical', 'welfare', 'it']).slice();
      org.customJobTypes = [];
    }

    const pickSpecJob = (domId, uName) =>
      GovSim.Models && GovSim.Models.pickEnabledJobForDomain ? GovSim.Models.pickEnabledJobForDomain(org, domId, uName) : 'admin';

    // 厳格な階層別ポスト配置！（一般行政職約65〜72%・専門職約28〜35%のリアル構成、管理職3名・末端係4〜7名）
    const SPECIALIST_HEAVY_DOMAINS = {
      infra_urban: 0.62,
      env_sanitation: 0.55,
      health_infect: 0.64,
      medical_hosp: 0.62,
      elder_welfare: 0.55,
      child_edu: 0.48,
      agri_region: 0.52,
      digital_dx: 0.65
    };
    const LIGHT_SPEC_DOMAINS = {
      tax_rev: 0.24,
      budget_fin: 0.22,
      legal_audit: 0.25,
      disaster: 0.22
    };

    org.units.forEach((u) => {
      const roleLvl = getUnitRoleLevel(org, u);
      const effDoms = getEffectiveUnitDomains(org, u);
      const primaryEffDom = effDoms[0] || 'civil_reg';
      const isTechBranch = effDoms.some((d) => SPECIALIST_HEAVY_DOMAINS[d]);

      if (roleLvl === 'top') {
        // 事務次官 / 副知事・副市長・技監 3名（一般行政2名＋技術系筆頭1名）
        const topSpec = pickSpecJob('infra_urban', '技監');
        org.staff.push(generateStaff(state, org, { jobType: 'admin', examCategory: 'upper', unitId: u.id, age: randInt(55, 60), grade: 10, roleType: 'line_manager' }));
        org.staff.push(generateStaff(state, org, { jobType: 'admin', examCategory: 'upper', unitId: u.id, age: randInt(53, 58), grade: 10, roleType: 'line_manager' }));
        org.staff.push(generateStaff(state, org, { jobType: topSpec !== 'admin' ? topSpec : 'admin', examCategory: 'upper', unitId: u.id, age: randInt(52, 57), grade: 9, roleType: 'specialist' }));
      } else if (roleLvl === 'bureau') {
        // 官房長・局長 ＋ 審議官・次長 ＋ 参事官（基本は一般行政、専門局のみ専門職1名）
        const g1 = org.tier === 'ministry' ? 10 : 9;
        const g2 = org.tier === 'ministry' ? 9 : 8;
        const g3 = org.tier === 'ministry' ? 8 : 7;
        const specSlot = isTechBranch ? pickSpecJob(primaryEffDom, u.name) : 'admin';
        org.staff.push(generateStaff(state, org, { jobType: 'admin', examCategory: 'upper', unitId: u.id, age: randInt(52, 58), grade: g1, roleType: 'line_manager' }));
        org.staff.push(generateStaff(state, org, { jobType: specSlot, examCategory: 'upper', unitId: u.id, age: randInt(49, 55), grade: g2, roleType: 'line_manager' }));
        org.staff.push(generateStaff(state, org, { jobType: 'admin', examCategory: 'upper', unitId: u.id, age: randInt(46, 53), grade: g3, roleType: 'specialist' }));
      } else if (roleLvl === 'dept') {
        // 部長（9級）＋ 部次長・参事（8級）＋ 副参事（7級）：一般行政2名＋専門部局なら該当専門職1名
        const specSlot = isTechBranch ? pickSpecJob(primaryEffDom, u.name) : 'admin';
        org.staff.push(generateStaff(state, org, { jobType: 'admin', examCategory: 'upper', unitId: u.id, age: randInt(50, 57), grade: 9, roleType: 'line_manager' }));
        org.staff.push(generateStaff(state, org, { jobType: specSlot, unitId: u.id, age: randInt(47, 54), grade: 8, roleType: 'line_manager' }));
        org.staff.push(generateStaff(state, org, { jobType: 'admin', unitId: u.id, age: randInt(44, 51), grade: 7, roleType: 'specialist' }));
      } else if (roleLvl === 'division') {
        // 課長・室長・所長（7〜8級）＋ 課長補佐（6級）＋ 主幹（5級）：専門課は該当専門職1名＋一般行政2名、事務系課は一般行政主体
        const divHeadGrade = u.unitType === '課' || /所|事務所/.test(u.unitType) ? (org.tier === 'ministry' ? 8 : 7) : (org.tier === 'ministry' ? 7 : 6);
        const deputyGrade = 6;
        const staffMgrGrade = 5;
        const specCandidate = isTechBranch ? pickSpecJob(primaryEffDom, u.name) : 'admin';
        const isPureSpecOffice = /保健所|土木事務所|病院|衛生/.test(u.name);
        org.staff.push(generateStaff(state, org, { jobType: isPureSpecOffice ? specCandidate : 'admin', examCategory: 'upper', unitId: u.id, age: randInt(45, 54), grade: divHeadGrade, roleType: 'line_manager' }));
        org.staff.push(generateStaff(state, org, { jobType: isTechBranch && !isPureSpecOffice ? specCandidate : 'admin', unitId: u.id, age: randInt(39, 48), grade: deputyGrade, roleType: 'line_manager' }));
        org.staff.push(generateStaff(state, org, { jobType: 'admin', unitId: u.id, age: randInt(36, 44), grade: staffMgrGrade, roleType: 'specialist' }));
      } else {
        // 末端の係・班：係長（4級）1名 ＋ 主査/主任（3〜4級）1名 ＋ 係員（1〜2級）2〜5名
        const primaryDomainId = (u.domains && u.domains[0]) || 'civil_reg';
        const count = clamp(u.quota || 5, 4, 7);
        const specRatio = SPECIALIST_HEAVY_DOMAINS[primaryDomainId] || LIGHT_SPEC_DOMAINS[primaryDomainId] || 0;
        const specJobId = specRatio > 0 ? pickSpecJob(primaryDomainId, u.name) : 'admin';
        const specHeadTarget = specJobId !== 'admin' ? Math.round(count * specRatio) : 0;

        for (let c = 0; c < count; c++) {
          // 専門職枠の人数分だけ専門職を配属し、残りは一般行政職（事務・調整担当）とする
          const prefJob = c < specHeadTarget ? specJobId : 'admin';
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
    if (GovSim.Models && GovSim.Models.ensureRecruitPlan) GovSim.Models.ensureRecruitPlan(state, org);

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
    if (getUnitDepth(org, parent.id) >= 7) return { ok: false, error: '階層が深すぎます（最大8階層まで）。' };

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
    const regionId = params.regionId ? String(params.regionId).trim() : null;
    const isRegionalOffice = Boolean(params.isRegionalOffice || regionId);
    const regionZone =
      regionId && GovSim.GeoMap && state
        ? GovSim.GeoMap.getZoneById(GovSim.GeoMap.getMapLayerForOrg(state, org), regionId)
        : null;
    const regionNote = regionZone ? ` ／ 所管地域:${regionZone.name}` : regionId ? ` ／ 所管地域:${regionId}` : '';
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
      regionId,
      isRegionalOffice,
      supervisorUnitId: params.supervisorUnitId || null,
      staffPriority: params.staffPriority || 'normal',
      preferredJobType: params.preferredJobType || null,
      staffLocked: Boolean(params.staffLocked),
      quota,
      domains,
      customDuties: [],
      foundedDate: formatYearMonth(state.date),
      lineage: [
        {
          dateStr: formatYearMonth(state.date),
          type: 'create',
          text: `「${parent.name}」傘下に新設（区分:${unitType} ／ 定員:${quota}名${regionNote}）${memo ? ' ― ' + memo : ''}`
        }
      ]
    };
    if (isRegionalOffice && !newUnit.supervisorUnitId) {
      newUnit.supervisorUnitId = inferSupervisorUnitId(org, newUnit);
    }
    org.units.push(newUnit);

    const domainNames = domains
      .map((id) => {
        const dm = Data.getAnyDomain ? Data.getAnyDomain(id) : Data.DOMAIN_MAP[id];
        return dm ? dm.shortName : id;
      })
      .join('・');
    addHistory(state, org, {
      category: 'reorg',
      subType: 'create',
      title: `【新設】${parent.name}の下に「${name}」（${unitType}・定員${quota}名${regionNote}）を設置`,
      detail: domainNames ? `所掌分野：${domainNames}` : isRegionalOffice ? '地方機関（出先拠点）として設置' : '中間統括・管理部署として設置',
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
            ? newDomains
                .map((d) => {
                  const dm = Data.getAnyDomain ? Data.getAnyDomain(d) : Data.DOMAIN_MAP[d];
                  return dm ? dm.shortName : d;
                })
                .join('・')
            : '所掌なし';
          changes.push(`所掌業務を［${label}］へ変更`);
        }
      }

      if (params.regionId !== undefined) {
        const nextRegion = params.regionId ? String(params.regionId).trim() : null;
        if ((unit.regionId || null) !== nextRegion) {
          unit.regionId = nextRegion;
          unit.isRegionalOffice = Boolean(params.isRegionalOffice || nextRegion);
          const z =
            nextRegion && GovSim.GeoMap && state
              ? GovSim.GeoMap.getZoneById(GovSim.GeoMap.getMapLayerForOrg(state, org), nextRegion)
              : null;
          changes.push(`管轄地域を［${z ? z.name : nextRegion || '本庁（指定なし）'}］へ変更`);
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
        const dest = GovSim.Models.pickTargetUnitForFiscal ? GovSim.Models.pickTargetUnitForFiscal(org, f.domainId, null) : null;
        f.unitId = dest ? dest.id : org.rootUnitId;
      }
    });
    org.units.forEach((u) => {
      if (u.supervisorUnitId && removedMap[u.supervisorUnitId]) {
        u.supervisorUnitId = inferSupervisorUnitId(org, u);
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

  // 部署名からの所掌分野推定（所掌未選択で新設された中間管理課でも税務課に土木職が入るのを防止！）
  function inferDomainsFromName(nameStr) {
    const s = String(nameStr || '');
    if (!s) return [];
    const rules = [
      { re: /税|徴収|課税|収納|資産評価|納税/, doms: ['tax_rev'] },
      { re: /財政|予算|管財|出納|会計|行革|財産/, doms: ['budget_fin'] },
      { re: /庶務|契約|入札|用度|総務|秘書|行政管理/, doms: ['general_affairs', 'hr_labor'] },
      { re: /人事|職員|労務|給与|研修|厚生/, doms: ['hr_labor'] },
      { re: /法務|法制|例規|監査|議会|選挙|コンプラ|文書/, doms: ['legal_audit'] },
      { re: /戸籍|住民|市民課|窓口|パスポート|マイナンバー/, doms: ['civil_reg'] },
      { re: /防災|危機|消防|減災|避難/, doms: ['disaster'] },
      { re: /土木|建設|道路|河川|橋梁|都市|建築|住宅|水道|下水|街路|営繕|公園/, doms: ['infra_urban'] },
      { re: /環境|清掃|廃棄|ごみ|公害|脱炭素|リサイクル/, doms: ['env_sanitation'] },
      { re: /保健|衛生|感染|食品|予防接種|健康/, doms: ['health_infect'] },
      { re: /医療|病院|診療|救急|国保|看護/, doms: ['medical_hosp'] },
      { re: /福祉|生活保護|介護|高齢|障害|援護|包括/, doms: ['elder_welfare'] },
      { re: /児童|保育|子育|こども|教育|学校|学童|青少/, doms: ['child_edu'] },
      { re: /商工|産業|観光|労働|経済|企業|商業/, doms: ['industry_tour'] },
      { re: /農|林|水産|漁|農業|過疎|移住/, doms: ['agri_region'] },
      { re: /広報|広聴|協働|国際|男女/, doms: ['pr_citizen'] },
      { re: /情報|デジタル|DX|電算|システム|クラウド|セキュリティ/, doms: ['digital_dx'] }
    ];
    const out = [];
    for (let i = 0; i < rules.length; i++) {
      if (rules[i].re.test(s)) {
        rules[i].doms.forEach((d) => {
          if (out.indexOf(d) === -1) out.push(d);
        });
      }
    }
    return out;
  }

  // 中間管理部署（所掌未選択）でも傘下係の所掌・部署名・親部局名から有効な所掌分野を自動導出
  function getEffectiveUnitDomains(org, unit) {
    if (!unit) return [];
    if (unit.domains && unit.domains.length > 0) return unit.domains.slice();
    const domSet = {};
    const desc = getDescendantUnitIds(org, unit.id);
    for (let i = 0; i < desc.length; i++) {
      const cu = getUnitById(org, desc[i]);
      if (!cu || !cu.domains) continue;
      for (let j = 0; j < cu.domains.length; j++) domSet[cu.domains[j]] = true;
    }
    const fromChildren = Object.keys(domSet);
    if (fromChildren.length > 0) return fromChildren;

    const fromSelfName = inferDomainsFromName(unit.name);
    if (fromSelfName.length > 0) return fromSelfName;

    if (unit.parentId) {
      const parent = getUnitById(org, unit.parentId);
      if (parent && parent.parentId !== null) {
        const fromParent = inferDomainsFromName(parent.name);
        if (fromParent.length > 0) return fromParent;
      }
    }
    return [];
  }

  // 職種（細分化専門職・カスタム職種含む）と行政分野の適合度判定
  function getJobDomainMatchLevel(org, jobType, domainId) {
    const dom = Data.getAnyDomain ? Data.getAnyDomain(domainId) : Data.DOMAIN_MAP[domainId];
    if (!dom) return jobType === 'admin' ? 'admin_support' : 'mismatch';
    if (jobType === 'admin') {
      return dom.jobTypes.indexOf('admin') !== -1 ? 'admin_fit' : 'admin_support';
    }
    const jobInfo = Data.getJobTypeInfo ? Data.getJobTypeInfo(jobType, org) : Data.JOB_TYPE_MAP[jobType];
    const baseGroup = Data.getJobBaseGroup ? Data.getJobBaseGroup(jobType, org) : jobType;
    if (
      jobInfo &&
      Array.isArray(jobInfo.domains) &&
      (jobInfo.domains.indexOf(domainId) !== -1 ||
        (dom.isEnterpriseDomain && dom.relatedDomain && jobInfo.domains.indexOf(dom.relatedDomain) !== -1))
    ) {
      return 'exact';
    }
    if (dom.jobTypes.indexOf(baseGroup) !== -1) {
      return 'group';
    }
    return 'mismatch';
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

    const explicitDomains = unit.domains || [];
    const effectiveDomains = getEffectiveUnitDomains(org, unit);

    // 中間管理組織（所掌未選択の部・課・所）：一般行政職を基本軸とし、傘下/部署名と無関係な専門職は強く除外！
    if (explicitDomains.length === 0) {
      const baseMgmt = staff.stats.coordination * 0.52 + staff.stats.policy * 0.44;
      if (staff.jobType === 'admin') {
        const specBonus = effectiveDomains.some((d) => staff.specialties.indexOf(d) !== -1) ? 12 : 0;
        return gradeFit + baseMgmt + 26 + specBonus;
      }
      if (effectiveDomains.length === 0) {
        // 完全に中立な新設管理課には一般行政職を優先し、専門職は安易に送り込まない
        return gradeFit + baseMgmt - 55;
      }
      let bestMatch = 'mismatch';
      let specHit = false;
      for (let i = 0; i < effectiveDomains.length; i++) {
        const dId = effectiveDomains[i];
        const m = getJobDomainMatchLevel(org, staff.jobType, dId);
        if (m === 'exact') bestMatch = 'exact';
        else if (m === 'group' && bestMatch !== 'exact') bestMatch = 'group';
        if (staff.specialties.indexOf(dId) !== -1) specHit = true;
      }
      if (bestMatch === 'exact') return gradeFit + baseMgmt + 30 + (specHit ? 10 : 0);
      if (bestMatch === 'group') return gradeFit + baseMgmt + 20 + (specHit ? 8 : 0);
      // 税務課に土木職、総務部に保健師など明確な畑違いを強力に防止
      return gradeFit + baseMgmt - 95;
    }

    let best = -999;
    for (let i = 0; i < explicitDomains.length; i++) {
      const dom = Data.getAnyDomain ? Data.getAnyDomain(explicitDomains[i]) : Data.DOMAIN_MAP[explicitDomains[i]];
      if (!dom) continue;
      let sc = (staff.stats.clerical + staff.stats.expertise) * 0.5;
      const match = getJobDomainMatchLevel(org, staff.jobType, dom.id);
      if (match === 'exact') sc += 38;
      else if (match === 'group') sc += 30;
      else if (match === 'admin_fit') sc += 28;
      else if (match === 'admin_support') sc += 14;
      else sc -= 85; // 畑違いの専門職は配置しない

      if (
        staff.specialties.indexOf(dom.id) !== -1 ||
        (dom.isEnterpriseDomain && dom.relatedDomain && staff.specialties.indexOf(dom.relatedDomain) !== -1)
      ) {
        sc += 18;
      }
      for (let q = 0; q < staff.qualifications.length; q++) {
        if (dom.quals && dom.quals.indexOf(staff.qualifications[q]) !== -1) sc += 18;
      }
      if (sc > best) best = sc;
    }
    const prefJobBonus = unit && unit.preferredJobType && staff.jobType === unit.preferredJobType ? 32 : 0;
    return gradeFit + prefJobBonus + (best > -999 ? best : 0);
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
        if (curU && curU.staffLocked) return;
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

  // 管理職階層と係階層を厳格に区別し、配属優先度・ロック・幹部手動(generalOnly)を厳守する自動人事エンジン
  function autoAssignStaffAction(state, org, onlyIdle, silent, opts) {
    opts = opts || {};
    const generalOnly = Boolean(opts.generalOnly || (org.automation && org.automation.macroGeneralAutoAssign && !org.aiControlled));
    const allUnits = org.units.filter((u) => u.quota > 0);
    if (allUnits.length === 0) return { ok: false, error: '配属先がありません。' };

    const unitCounts = {};
    const unitRoleMap = {};
    const unitLockedMap = {};
    org.units.forEach((u) => {
      unitCounts[u.id] = 0;
      unitRoleMap[u.id] = getUnitRoleLevel(org, u);
      unitLockedMap[u.id] = Boolean(u.staffLocked);
    });
    org.staff.forEach((s) => {
      if (s.unitId && unitCounts[s.unitId] !== undefined) unitCounts[s.unitId]++;
    });

    function isStaffMovable(st) {
      if (st.lockedUnit) return false;
      if (st.unitId && unitLockedMap[st.unitId]) return false;
      if (generalOnly) {
        const p = getPositionById(org, st.positionId);
        if (p && p.grade >= 5) return false;
      }
      return true;
    }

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
        const prioBoost = u.staffPriority === 'high' ? 95 : u.staffPriority === 'low' ? -75 : 0;
        const stayBonus = st.unitId === u.id ? 16 : 0;
        const sc = vacancy * 32 + prioBoost + urgency * 0.7 + scoreStaffForUnit(org, st, u) + stayBonus;
        if (sc > bestSc) {
          bestSc = sc;
          bestU = u;
        }
      }
      return bestU;
    }

    if (onlyIdle) {
      const idleList = org.staff.filter((s) => s.unitId === null && isStaffMovable(s));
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
      // 1. 階層不適合者＋定員超過者＋抑制部署余剰＋一部ローテーション対象を抽出（ロック職員・ロック部署・幹部手動時は除外）
      org.units.forEach((u) => {
        if (u.staffLocked) return;
        const rLvl = unitRoleMap[u.id];
        const members = org.staff.filter((s) => s.unitId === u.id && isStaffMovable(s));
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
        const lowSpare = u.staffPriority === 'low' && stayMembers.length > 2 ? Math.ceil((stayMembers.length - 2) * 0.5) : 0;
        const rot = u.staffPriority === 'high' ? 0 : rLvl === 'section' ? Math.floor(stayMembers.length * 0.14) : 0;
        const releaseCount = Math.min(stayMembers.length, excess + lowSpare + rot);
        for (let i = 0; i < releaseCount; i++) {
          pool.push(stayMembers[i]);
          unitCounts[u.id]--;
        }
      });

      org.staff.forEach((s) => {
        if (s.unitId === null && isStaffMovable(s)) pool.push(s);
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
          detail: generalOnly
            ? '幹部（5級以上）を固定したまま、一般職員の定員・配属優先度・専門適性を最適化しました。'
            : '配属優先度・ロック設定を守りつつ各部署の定員・専門適性を最適化しました。'
        });
      }
    }

    if (GovSim.Sim && GovSim.Sim.recalculateOrg) GovSim.Sim.recalculateOrg(state, org);
    return { ok: true, movedCount };
  }

  // ====== Phase 2: 主務課・主管課リンク ＆ 意図厳守ハイブリッド人事アクション ======
  function inferSupervisorUnitId(org, unit) {
    if (!org || !Array.isArray(org.units) || !unit) return null;
    const uDomains = getEffectiveUnitDomains(org, unit);
    const hqCandidates = org.units.filter((c) => {
      if (!c || c.id === unit.id || c.parentId === null || c.abolishedDate) return false;
      if (c.isRegionalOffice || c.regionId) return false;
      // 本庁の課・室・部・局レベルを主管候補にする
      return /課|室|部|局|官房/.test(c.unitType || '') || getChildrenUnits(org, c.id).length > 0;
    });
    if (hqCandidates.length === 0) return null;

    let best = null;
    let bestScore = -1;
    for (let i = 0; i < hqCandidates.length; i++) {
      const c = hqCandidates[i];
      const cDoms = getEffectiveUnitDomains(org, c);
      let overlap = 0;
      for (let k = 0; k < uDomains.length; k++) {
        if (cDoms.indexOf(uDomains[k]) !== -1) overlap++;
      }
      // 課・室（実務主管課）を部・局より優先
      const isDiv = /課|室/.test(c.unitType || '');
      const sc = overlap * 20 + (isDiv ? 8 : 2) + (c.id === unit.parentId ? 6 : 0);
      if (sc > bestScore) {
        bestScore = sc;
        best = c;
      }
    }
    return best ? best.id : hqCandidates[0].id;
  }

  function getSupervisedRegionalOffices(org, supervisorUnitId) {
    if (!org || !Array.isArray(org.units) || !supervisorUnitId) return [];
    return org.units.filter((u) => u && !u.abolishedDate && (u.isRegionalOffice || u.regionId) && u.supervisorUnitId === supervisorUnitId);
  }

  function setUnitSupervisorAction(state, org, unitId, supervisorUnitId) {
    const unit = getUnitById(org, unitId);
    if (!unit || unit.parentId === null) return { ok: false, error: '対象部署が見つかりません。' };
    if (!supervisorUnitId) {
      unit.supervisorUnitId = null;
      if (GovSim.Sim && GovSim.Sim.recalculateOrg) GovSim.Sim.recalculateOrg(state, org);
      return { ok: true, unit, supervisor: null };
    }
    const sup = getUnitById(org, supervisorUnitId);
    if (!sup || sup.id === unit.id || sup.parentId === null || sup.isRegionalOffice || sup.regionId) {
      return { ok: false, error: '主管課には本庁の部・課・室を指定してください。' };
    }
    unit.supervisorUnitId = sup.id;
    addHistory(state, org, {
      category: 'reorg',
      subType: 'supervisor',
      title: `【主管課指定】「${unit.name}」の主務課を「${sup.name}」へ設定`,
      detail: `${sup.name}の管理職統率力が当拠点の現場効率へ連動します。`
    });
    if (GovSim.Sim && GovSim.Sim.recalculateOrg) GovSim.Sim.recalculateOrg(state, org);
    return { ok: true, unit, supervisor: sup };
  }

  function setUnitHrPrefsAction(state, org, unitId, prefs) {
    const unit = getUnitById(org, unitId);
    if (!unit || unit.parentId === null) return { ok: false, error: '対象部署が見つかりません。' };
    prefs = prefs || {};
    if (prefs.staffPriority && (prefs.staffPriority === 'high' || prefs.staffPriority === 'normal' || prefs.staffPriority === 'low')) {
      unit.staffPriority = prefs.staffPriority;
    }
    if (prefs.preferredJobType !== undefined) {
      unit.preferredJobType = prefs.preferredJobType && prefs.preferredJobType !== 'auto' ? String(prefs.preferredJobType) : null;
    }
    if (prefs.staffLocked !== undefined) {
      unit.staffLocked = Boolean(prefs.staffLocked);
    }
    return { ok: true, unit };
  }

  function quickReinforceUnitAction(state, org, unitId) {
    const target = getUnitById(org, unitId);
    if (!target || target.parentId === null) return { ok: false, error: '対象部署が見つかりません。' };
    const quota = Math.max(1, target.quota || 0);
    const curCount = org.staff.filter((s) => s.unitId === target.id).length;
    const needed = quota - curCount;
    if (needed <= 0) return { ok: false, error: `「${target.name}」はすでに定員（${curCount}/${quota}名）を満たしています。` };

    const roleLvl = getUnitRoleLevel(org, target);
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
        candidates.push({ st, priority: 400 + scoreStaffForUnit(org, st, target) });
        return;
      }
      const curU = getUnitById(org, st.unitId);
      if (!curU || curU.staffLocked) return;
      const cnt = unitCounts[st.unitId] || 0;
      const q = curU.quota || 0;
      // 優先度「抑制」または定員超過または十分な余裕(3名以上)がある非ロック部署から適正職員を抽出
      if (cnt > q) {
        candidates.push({ st, priority: 240 + scoreStaffForUnit(org, st, target) });
      } else if (curU.staffPriority === 'low' && cnt >= 2) {
        candidates.push({ st, priority: 180 + scoreStaffForUnit(org, st, target) });
      } else if (curU.staffPriority !== 'high' && cnt >= 3) {
        candidates.push({ st, priority: 60 + scoreStaffForUnit(org, st, target) });
      }
    });

    candidates.sort((a, b) => b.priority - a.priority);
    let moved = 0;
    const movedNames = [];
    for (let i = 0; i < candidates.length && moved < needed; i++) {
      const c = candidates[i].st;
      const fromId = c.unitId;
      if (fromId) {
        const fromU = getUnitById(org, fromId);
        const minKeep = fromU && fromU.staffPriority === 'low' ? 1 : 2;
        if ((unitCounts[fromId] || 0) <= minKeep) continue;
        unitCounts[fromId]--;
      }
      transferStaffAction(state, org, c.id, target.id, true);
      moved++;
      movedNames.push(c.name);
    }

    if (moved === 0) {
      return { ok: false, error: '補充可能な待機・余剰職員が見つかりませんでした（採用または他部署の優先度を「抑制」にしてください）。' };
    }

    addHistory(state, org, {
      category: 'hr',
      subType: 'reinforce',
      title: `【1クリック適正補充】「${target.name}」へ ${moved}名を緊急補充`,
      detail: `配属職員：${movedNames.slice(0, 3).join('・')}${moved > 3 ? ` ほか` : ''}（現員 ${curCount + moved}/${quota}名）`
    });
    if (GovSim.Sim && GovSim.Sim.recalculateOrg) GovSim.Sim.recalculateOrg(state, org);
    return { ok: true, movedCount: moved, movedNames, unit: target };
  }

  function emergencyRecruitAction(state, org, jobType, count, targetUnitId) {
    if (org.crisisState && org.crisisState.fiscalReconstruction) {
      return { ok: false, error: '財政再生団体に指定されているため、基金が黒字回復するまで緊急正規採用は停止されています。' };
    }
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
      const enabledIds = GovSim.Models && GovSim.Models.ensureOrgJobConfig ? GovSim.Models.ensureOrgJobConfig(org) : ['admin'];
      const jt = jobType === 'auto' || !jobType ? pick(enabledIds) : jobType;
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

    const jtInfo = jobType && Data.getJobTypeInfo ? Data.getJobTypeInfo(jobType, org) : null;
    const jtLabel = jtInfo ? jtInfo.name : '総合職種';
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
    getUnitSubtreeFulfillment,
    getUnitDutiesAndStatus,
    inferDomainsFromName,
    getEffectiveUnitDomains,
    getJobDomainMatchLevel,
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
    isGradeCompatibleWithUnit,
    scoreStaffForUnit,
    transferStaffAction,
    transferMultipleStaffAction,
    toggleStaffLockAction,
    autoBalanceUnitStaff,
    autoAssignStaffAction,
    inferSupervisorUnitId,
    getSupervisedRegionalOffices,
    setUnitSupervisorAction,
    setUnitHrPrefsAction,
    quickReinforceUnitAction,
    emergencyRecruitAction
  };
})();
