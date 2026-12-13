(function () {
  'use strict';

  // ====== v1.3 機関別専門職体系カスタマイズ ＆ 採用試験・倍率・人気度・競合定員割れエンジン ======
  const GovSim = (window.GovSim = window.GovSim || {});
  const Data = GovSim.Data;
  const Models = GovSim.Models;

  const { clamp, pick, randInt, nextId, addHistory, getPositionById } = Models;

  // ====== 1. 機関別の専門職種（細分化・有無・独自職種） ======
  function ensureOrgJobConfig(org) {
    if (!org) return ['admin'];
    if (!Array.isArray(org.customJobTypes)) org.customJobTypes = [];
    if (!Array.isArray(org.enabledJobTypes) || org.enabledJobTypes.length === 0) {
      const preset = (Data.DEFAULT_ORG_JOB_PRESETS && Data.DEFAULT_ORG_JOB_PRESETS[org.tier]) || ['admin', 'finance', 'civil', 'medical', 'welfare', 'it'];
      org.enabledJobTypes = preset.slice();
    }
    if (org.enabledJobTypes.indexOf('admin') === -1) {
      org.enabledJobTypes.unshift('admin');
    }
    return org.enabledJobTypes;
  }

  function getEnabledJobTypesForOrg(org) {
    const ids = ensureOrgJobConfig(org);
    const out = [];
    const seen = {};
    ids.forEach((id) => {
      if (seen[id]) return;
      const info = Data.getJobTypeInfo ? Data.getJobTypeInfo(id, org) : Data.JOB_TYPE_MAP[id];
      if (info) {
        seen[id] = true;
        out.push(info);
      }
    });
    return out;
  }

  // ある分野・部署名に対して、この機関で有効な最適な専門職種IDを選ぶ（該当なしなら 'admin'）
  function pickEnabledJobForDomain(org, domainId, unitName) {
    const enabled = getEnabledJobTypesForOrg(org);
    const domDef = Data.DOMAIN_MAP[domainId];
    if (!domDef) return 'admin';
    const nameStr = String(unitName || '');

    // 1. 部署名と細分化職種の明確な一致を最優先（建築課→建築職、農林課→農林水産技術職、保育課→保育士 等）
    const nameHints = [
      { re: /建築|営繕|住宅/, ids: ['arch_eng', 'civil'] },
      { re: /土木|道路|橋梁|河川|砂防|下水|水道|都市計画|街路/, ids: ['civil_eng', 'civil'] },
      { re: /農|林|水産|漁|畜産|農業/, ids: ['agri_eng', 'civil'] },
      { re: /環境|公害|清掃|廃棄|脱炭素|衛生検査/, ids: ['env_eng', 'civil'] },
      { re: /税|徴収|課税|収納|財政|予算|会計|出納/, ids: ['tax_spec', 'finance'] },
      { re: /法務|法制|例規|監査|争訟/, ids: ['legal_spec', 'finance'] },
      { re: /病院|医師|診療|薬事|獣医|食肉|食品衛生/, ids: ['doctor_vet', 'medical', 'health_nurse'] },
      { re: /保健|感染|予防接種|健康|看護|母子保健/, ids: ['health_nurse', 'medical', 'doctor_vet'] },
      { re: /保育|児童|こども|青少年|家庭相談/, ids: ['childcare_psych', 'welfare', 'social_worker'] },
      { re: /生活保護|福祉|介護|障害|高齢|援護|包括/, ids: ['social_worker', 'welfare'] },
      { re: /情報|デジタル|DX|電算|システム|セキュリティ/, ids: ['it'] }
    ];
    for (let i = 0; i < nameHints.length; i++) {
      if (nameHints[i].re.test(nameStr)) {
        for (let k = 0; k < nameHints[i].ids.length; k++) {
          const cid = nameHints[i].ids[k];
          if (enabled.some((e) => e.id === cid)) return cid;
        }
      }
    }

    // 2. 有効な専門職のうち domains に domainId を直接含むもの（一般行政職以外）
    const directSpecs = enabled.filter((j) => j.id !== 'admin' && Array.isArray(j.domains) && j.domains.indexOf(domainId) !== -1);
    if (directSpecs.length > 0) return pick(directSpecs).id;

    // 3. 基本系統 (domDef.jobTypes) と baseGroup が一致する専門職
    const specGroups = (domDef.jobTypes || []).filter((g) => g !== 'admin');
    const groupSpecs = enabled.filter((j) => j.id !== 'admin' && specGroups.indexOf(j.baseGroup) !== -1);
    if (groupSpecs.length > 0) return pick(groupSpecs).id;

    return 'admin';
  }

  function getFamilyModeForOrg(org, familyId) {
    const enabled = ensureOrgJobConfig(org);
    const fam = (Data.JOB_TYPE_FAMILIES || []).find((f) => f.id === familyId);
    if (!fam) return 'none';
    const hasGranular = fam.granularIds.some((id) => id !== fam.combinedId && enabled.indexOf(id) !== -1);
    if (hasGranular) return 'granular';
    if (enabled.indexOf(fam.combinedId) !== -1) return fam.granularIds.length === 1 ? 'granular' : 'combined';
    return 'none';
  }

  function toggleOrgJobTypeAction(state, org, jobId) {
    if (!org || jobId === 'admin') return { ok: false, error: '一般行政職は無効化できません。' };
    const enabled = ensureOrgJobConfig(org);
    const info = Data.getJobTypeInfo(jobId, org);
    if (!info) return { ok: false, error: '指定された職種が見つかりません。' };

    const idx = enabled.indexOf(jobId);
    let enabledNow = false;
    if (idx !== -1) {
      enabled.splice(idx, 1);
      enabledNow = false;
    } else {
      enabled.push(jobId);
      enabledNow = true;
    }
    syncRecruitPlanEnabledJobs(state, org);
    addHistory(state, org, {
      category: 'hr',
      subType: 'job_config',
      title: `【専門職区分変更】「${info.name}」を${enabledNow ? '設置（採用対象化）' : '廃止（一般行政職等へ統合）'}`,
      detail: `現在の有効職種数：${org.enabledJobTypes.length}職種`
    });
    return { ok: true, enabledNow, job: info };
  }

  function setOrgJobFamilyModeAction(state, org, familyId, mode) {
    const fam = (Data.JOB_TYPE_FAMILIES || []).find((f) => f.id === familyId);
    if (!fam) return { ok: false, error: '職種系統が見つかりません。' };
    const enabled = ensureOrgJobConfig(org);
    const removeSet = {};
    removeSet[fam.combinedId] = true;
    fam.granularIds.forEach((id) => { removeSet[id] = true; });
    org.enabledJobTypes = enabled.filter((id) => !removeSet[id]);

    if (mode === 'combined') {
      org.enabledJobTypes.push(fam.combinedId);
    } else if (mode === 'granular') {
      fam.granularIds.forEach((id) => {
        if (org.enabledJobTypes.indexOf(id) === -1) org.enabledJobTypes.push(id);
      });
    }
    syncRecruitPlanEnabledJobs(state, org);
    const modeLabel = mode === 'granular' ? '細分化設置' : mode === 'combined' ? '統合職として設置' : '設置なし（一般行政職代替）';
    addHistory(state, org, {
      category: 'hr',
      subType: 'job_config',
      title: `【専門職体系改定】${fam.label}を「${modeLabel}」へ切替`,
      detail: `有効職種：${getEnabledJobTypesForOrg(org).map((j) => j.name).join('・')}`
    });
    return { ok: true, mode, family: fam };
  }

  function addCustomJobTypeAction(state, org, params) {
    ensureOrgJobConfig(org);
    const name = String(params.name || '').trim();
    if (!name) return { ok: false, error: '専門職名を入力してください。' };
    const baseGroup = params.baseGroup || 'admin';
    const baseInfo = Data.JOB_TYPE_MAP[baseGroup] || Data.JOB_TYPE_MAP.admin;
    const domains = Array.isArray(params.domains) && params.domains.length > 0 ? params.domains.slice() : baseInfo.domains.slice(0, 2);
    const scarcity = clamp(parseFloat(params.marketScarcity) || 1.35, 0.9, 2.2);
    const id = nextId(state, 'cjob');
    const custom = {
      id,
      name,
      clearLabel: `職種:${name.slice(0, 6)}`,
      color: baseInfo.color || '#0284c7',
      baseGroup,
      isGranular: true,
      isCustom: true,
      marketScarcity: scarcity,
      domains,
      desc: `${org.name}が独自に設けた専門職区分です。`
    };
    org.customJobTypes.push(custom);
    org.enabledJobTypes.push(id);
    addHistory(state, org, {
      category: 'hr',
      subType: 'job_config',
      title: `【独自専門職新設】「${name}」（系統:${baseInfo.name}）を設置`,
      detail: `募集対象職種に追加されました。`
    });
    return { ok: true, job: custom };
  }

  function deleteCustomJobTypeAction(state, org, jobId) {
    ensureOrgJobConfig(org);
    const idx = org.customJobTypes.findIndex((c) => c.id === jobId);
    if (idx === -1) return { ok: false, error: '独自専門職が見つかりません。' };
    const removed = org.customJobTypes.splice(idx, 1)[0];
    org.enabledJobTypes = org.enabledJobTypes.filter((id) => id !== jobId);
    syncRecruitPlanEnabledJobs(state, org);
    return { ok: true, job: removed };
  }

  // ====== 2. 採用試験・募集計画 (org.recruitPlan) ======
  const EXAM_DEFAULT_GRADE = {
    upper: 2,
    middle: 1,
    lower: 1,
    experienced: 3
  };

  function getRecruitPlanTotal(org) {
    if (!org || !org.recruitPlan || !Array.isArray(org.recruitPlan.slots)) {
      return (org && org.hrPolicy && org.hrPolicy.annualRecruitCount) || 10;
    }
    return org.recruitPlan.slots.reduce((s, sl) => s + Math.max(0, parseInt(sl.count, 10) || 0), 0);
  }

  // 現状の定員不足・職種比率から推奨の募集計画枠を自動編成（一般行政職約65%＋不足専門職約35%）
  function buildRecommendedRecruitSlots(state, org, desiredTotal) {
    ensureOrgJobConfig(org);
    const enabledJobs = getEnabledJobTypesForOrg(org);
    const total = clamp(Math.round(desiredTotal || (org.hrPolicy && org.hrPolicy.annualRecruitCount) || 16), 2, 120);

    // 一般行政職：全体の約62〜68%（上級2級 + 中級/初級1級）
    const adminTotal = enabledJobs.length <= 1 ? total : Math.max(1, Math.round(total * 0.65));
    const adminUpper = Math.max(1, Math.round(adminTotal * (org.tier === 'ministry' ? 0.45 : 0.62)));
    const adminLower = Math.max(0, adminTotal - adminUpper);

    const slots = [];
    let seq = 1;
    slots.push({ id: `rs_${seq++}`, jobType: 'admin', examCategory: 'upper', targetGrade: 2, count: adminUpper });
    if (adminLower > 0) {
      const lowCat = org.tier === 'ministry' ? 'middle' : 'lower';
      slots.push({ id: `rs_${seq++}`, jobType: 'admin', examCategory: lowCat, targetGrade: 1, count: adminLower });
    }

    let remSpec = Math.max(0, total - adminTotal);
    const specJobs = enabledJobs.filter((j) => j.id !== 'admin');
    if (remSpec > 0 && specJobs.length > 0) {
      // 不足している分野に対応する有効専門職を優先度順にソート
      const scored = specJobs.map((j) => {
        let urgency = 0;
        (j.domains || []).forEach((dId) => {
          const ds = org.domainStats && org.domainStats[dId];
          const f = ds ? ds.fulfillment : 100;
          if (f < 100) urgency += 100 - f;
        });
        const curCnt = org.staff.filter((s) => s.jobType === j.id).length;
        return { job: j, score: urgency + Math.max(0, 12 - curCnt * 0.5) };
      });
      scored.sort((a, b) => b.score - a.score);

      const allocMap = {};
      const pickN = Math.min(scored.length, Math.max(2, Math.min(5, remSpec)));
      for (let i = 0; i < remSpec; i++) {
        const target = scored[i % pickN].job;
        allocMap[target.id] = (allocMap[target.id] || 0) + 1;
      }
      Object.keys(allocMap).forEach((jId) => {
        const cnt = allocMap[jId];
        if (cnt <= 0) return;
        const isExperienced = jId === 'it' || jId === 'doctor_vet' || (cnt >= 3 && Math.random() < 0.35);
        slots.push({
          id: `rs_${seq++}`,
          jobType: jId,
          examCategory: isExperienced ? 'experienced' : 'upper',
          targetGrade: isExperienced ? 3 : 2,
          count: cnt
        });
      });
    }

    return slots;
  }

  function ensureRecruitPlan(state, org) {
    ensureOrgJobConfig(org);
    if (!org.recruitPlan) {
      const initTotal = (org.hrPolicy && org.hrPolicy.annualRecruitCount) || Math.max(6, Math.round(org.staff.length * 0.04));
      org.recruitPlan = {
        mode: org.automation && org.automation.autoAnnualRecruit === false ? 'manual' : 'auto',
        prLevel: 0,
        slots: buildRecommendedRecruitSlots(state, org, initTotal)
      };
    }
    if (!Array.isArray(org.recruitPlan.slots) || org.recruitPlan.slots.length === 0) {
      org.recruitPlan.slots = buildRecommendedRecruitSlots(state, org, (org.hrPolicy && org.hrPolicy.annualRecruitCount) || 10);
    }
    if (typeof org.recruitPlan.prLevel !== 'number') org.recruitPlan.prLevel = 0;
    org.hrPolicy.annualRecruitCount = getRecruitPlanTotal(org);
    return org.recruitPlan;
  }

  function syncRecruitPlanEnabledJobs(state, org) {
    const plan = ensureRecruitPlan(state, org);
    const enabled = ensureOrgJobConfig(org);
    plan.slots = plan.slots.filter((sl) => enabled.indexOf(sl.jobType) !== -1);
    if (plan.slots.length === 0) {
      plan.slots.push({ id: 'rs_1', jobType: 'admin', examCategory: 'upper', targetGrade: 2, count: Math.max(4, org.hrPolicy.annualRecruitCount || 8) });
    }
    org.hrPolicy.annualRecruitCount = getRecruitPlanTotal(org);
  }

  function syncRecruitPlanWithAuto(state, org, desiredTotal) {
    const plan = ensureRecruitPlan(state, org);
    plan.slots = buildRecommendedRecruitSlots(state, org, desiredTotal);
    org.hrPolicy.annualRecruitCount = getRecruitPlanTotal(org);
    return plan;
  }

  function addRecruitSlotAction(state, org, params) {
    const plan = ensureRecruitPlan(state, org);
    const enabled = ensureOrgJobConfig(org);
    const jobType = enabled.indexOf(params.jobType) !== -1 ? params.jobType : 'admin';
    const examCategory = Data.EXAM_MAP[params.examCategory] ? params.examCategory : 'upper';
    const defG = EXAM_DEFAULT_GRADE[examCategory] || 2;
    const targetGrade = clamp(parseInt(params.targetGrade, 10) || defG, 1, 4);
    const count = clamp(parseInt(params.count, 10) || 2, 1, 40);

    // 同一条件（職種・区分・初任級）があれば合算
    const existing = plan.slots.find((s) => s.jobType === jobType && s.examCategory === examCategory && s.targetGrade === targetGrade);
    if (existing) {
      existing.count = clamp(existing.count + count, 1, 60);
    } else {
      plan.slots.push({ id: nextId(state, 'rslot'), jobType, examCategory, targetGrade, count });
    }
    plan.mode = 'manual';
    if (org.automation) org.automation.autoAnnualRecruit = false;
    org.hrPolicy.annualRecruitCount = getRecruitPlanTotal(org);
    return { ok: true, plan };
  }

  function updateRecruitSlotAction(state, org, slotId, patch) {
    const plan = ensureRecruitPlan(state, org);
    const slot = plan.slots.find((s) => s.id === slotId);
    if (!slot) return { ok: false, error: '募集枠が見つかりません。' };
    if (patch.delta !== undefined) {
      slot.count = clamp((slot.count || 0) + parseInt(patch.delta, 10), 0, 60);
    }
    if (patch.count !== undefined) {
      slot.count = clamp(parseInt(patch.count, 10) || 0, 0, 60);
    }
    if (patch.examCategory && Data.EXAM_MAP[patch.examCategory]) {
      slot.examCategory = patch.examCategory;
      if (patch.targetGrade === undefined) {
        slot.targetGrade = EXAM_DEFAULT_GRADE[patch.examCategory] || slot.targetGrade;
      }
    }
    if (patch.targetGrade !== undefined) {
      slot.targetGrade = clamp(parseInt(patch.targetGrade, 10) || 1, 1, 4);
    }
    if (patch.jobType && ensureOrgJobConfig(org).indexOf(patch.jobType) !== -1) {
      slot.jobType = patch.jobType;
    }
    plan.mode = 'manual';
    if (org.automation) org.automation.autoAnnualRecruit = false;
    org.hrPolicy.annualRecruitCount = getRecruitPlanTotal(org);
    return { ok: true, slot };
  }

  function removeRecruitSlotAction(state, org, slotId) {
    const plan = ensureRecruitPlan(state, org);
    plan.slots = plan.slots.filter((s) => s.id !== slotId);
    plan.mode = 'manual';
    if (org.automation) org.automation.autoAnnualRecruit = false;
    org.hrPolicy.annualRecruitCount = getRecruitPlanTotal(org);
    return { ok: true };
  }

  function setRecruitPrLevelAction(state, org, level) {
    const plan = ensureRecruitPlan(state, org);
    plan.prLevel = clamp(parseInt(level, 10) || 0, 0, 2);
    return { ok: true, prLevel: plan.prLevel };
  }

  function applyRecommendedRecruitPlanAction(state, org) {
    const rootAgg = Models.getUnitAggregate(org, org.rootUnitId);
    let totalSectionQuota = 0;
    org.units.forEach((u) => {
      if (Models.getUnitRoleLevel(org, u) === 'section') totalSectionQuota += u.quota || 0;
    });
    let curSectionStaff = 0;
    org.staff.forEach((st) => {
      const p = getPositionById(org, st.positionId);
      if (!p || p.grade <= 4) curSectionStaff++;
    });
    const desired = clamp(Math.max(totalSectionQuota - curSectionStaff + 8, Math.round((rootAgg.quota || 200) * 0.042)), 4, 48);
    syncRecruitPlanWithAuto(state, org, desired);
    return { ok: true, total: org.hrPolicy.annualRecruitCount };
  }

  // ====== 3. 採用市場・人気度・試験倍率・競合奪い合い評価エンジン ======
  function computeOrgPopularity(state, org) {
    const tierBase = { ministry: 64, prefecture: 59, municipality: 55, agency: 49 }[org.tier] || 54;
    const salaryIdx = (org.hrPolicy && org.hrPolicy.salaryIndex) || 100;
    const salaryMod = Math.round((salaryIdx - 100) * 1.45);

    const welfare = (org.hrPolicy && org.hrPolicy.welfare) || {};
    let welfareMod = 0;
    if (welfare.housing) welfareMod += 3;
    if (welfare.mental_care) welfareMod += 3;
    if (welfare.training_center) welfareMod += 3;
    if (welfare.childcare_balance) welfareMod += 4;
    if (welfare.office_it) welfareMod += 2;
    if (welfare.flex_telework) welfareMod += 5;
    if (welfare.busy_allowance) welfareMod += 2;
    welfareMod = Math.min(18, welfareMod);

    let avgFatigue = 20;
    if (org.staff && org.staff.length > 0) {
      avgFatigue = Math.round(org.staff.reduce((s, st) => s + (st.fatigue || 0), 0) / org.staff.length);
    }
    const worklifeMod = avgFatigue <= 30 ? 5 : avgFatigue <= 42 ? 0 : -Math.round((avgFatigue - 42) * 0.65);

    const trust = org.trustRating !== undefined ? org.trustRating : 75;
    const trustMod = Math.round((trust - 68) * 0.25);

    let fiscalMod = 0;
    if (org.crisisState && org.crisisState.fiscalReconstruction) fiscalMod = -16;
    else if (org.finance && org.finance.fund < 0) fiscalMod = -8;

    const prLevel = (org.recruitPlan && org.recruitPlan.prLevel) || 0;
    const prMod = Math.round(prLevel * 6.5);

    const era = Data.getEraForYear((state && state.date && state.date.year) || 2025);
    const eraMod = Math.round(((era && era.recruitmentEase) || 1.0 - 1.0) * 28);

    const score = clamp(Math.round(tierBase + salaryMod + welfareMod + worklifeMod + trustMod + fiscalMod + prMod + eraMod), 12, 98);
    return {
      score,
      avgFatigue,
      factors: { tierBase, salaryMod, welfareMod, worklifeMod, trustMod, fiscalMod, prMod, eraMod }
    };
  }

  function evaluateRecruitmentMarket(state, org) {
    const plan = ensureRecruitPlan(state, org);
    const selfPop = computeOrgPopularity(state, org);
    const era = Data.getEraForYear((state && state.date && state.date.year) || 2025);
    const eraEase = (era && era.recruitmentEase) || 1.0;

    // 他機関の人気度・募集圧力を集計（人材の奪い合いを再現！）
    const rivals = (state && state.organizations ? state.organizations : [])
      .filter((o) => o.id !== org.id)
      .map((o) => {
        const pop = computeOrgPopularity(state, o);
        const rPlan = o.recruitPlan;
        const rSlots = rPlan && Array.isArray(rPlan.slots) ? rPlan.slots : [];
        return { org: o, pop: pop.score, slots: rSlots };
      });

    let totalRequested = 0;
    let totalApplicants = 0;
    let totalExpectedHires = 0;
    const slotForecasts = [];

    plan.slots.forEach((slot) => {
      const count = Math.max(0, parseInt(slot.count, 10) || 0);
      const jobInfo = Data.getJobTypeInfo(slot.jobType, org);
      const baseGroup = Data.getJobBaseGroup(slot.jobType, org);
      const scarcity = (jobInfo && jobInfo.marketScarcity) || 1.1;

      // 採用区分別の応募市場ボリューム係数（経験者即戦力・高卒初級は応募母数が少なめ、大卒上級は標準）
      const examMult =
        slot.examCategory === 'upper'
          ? 1.05
          : slot.examCategory === 'middle'
          ? 0.96
          : slot.examCategory === 'lower'
          ? 0.84
          : 0.72; // experienced（中途即戦力）は民間と激しく競合

      // 民間企業との競合（IT・医師獣医・建築・土木・経験者枠は民間へ流れやすい）
      const privatePull = scarcity > 1.2 ? (scarcity - 1.0) * (slot.examCategory === 'experienced' ? 0.55 : 0.36) : 0;

      // 他機関との奪い合い（同じ系統で他機関の方が高人気＆募集していると応募者が流出）
      let rivalPressure = 0;
      let topRivalName = '';
      let topRivalGap = -999;
      rivals.forEach((rv) => {
        const sameGroupDemand = rv.slots
          .filter((rs) => Data.getJobBaseGroup(rs.jobType, rv.org) === baseGroup)
          .reduce((s, rs) => s + (rs.count || 0), 0);
        const gap = rv.pop - selfPop.score;
        if (gap > -4 && (sameGroupDemand > 0 || baseGroup === 'admin')) {
          const pull = Math.max(0, (gap + 4) * 0.014) * (1 + Math.min(0.6, sameGroupDemand * 0.03));
          rivalPressure += pull;
          if (gap > topRivalGap && gap > 2) {
            topRivalGap = gap;
            topRivalName = rv.org.name;
          }
        }
      });

      // 基準応募倍率（人気度60・一般行政・時代1.0でおよそ 3.2倍前後）
      const popFactor = Math.max(0.28, (selfPop.score / 56) * (selfPop.score >= 55 ? 1.05 : 0.86));
      // 募集枠が極端に大きくなると1枠あたりの倍率が希釈される
      const scaleDilution = count > 8 ? 1 / (1 + (count - 8) * 0.035) : 1.0;
      const rawRatio =
        (3.4 * popFactor * examMult * eraEase * scaleDilution) /
        (Math.pow(scarcity, 1.35) * (1 + privatePull + Math.min(0.85, rivalPressure)));

      const ratio = count > 0 ? Math.max(0.2, Math.round(rawRatio * 10) / 10) : 0;
      const applicants = count > 0 ? Math.max(0, Math.round(count * ratio)) : 0;

      // 内定辞退率：倍率が低く他機関/民間に押されているほど内定辞退も発生して定員割れが顕在化
      const declineRate = ratio < 1.0 ? 0.14 : ratio < 1.5 ? 0.08 : 0.02;
      const effectivePool = Math.floor(applicants * (1 - declineRate) + 0.35);
      const expectedHires = count > 0 ? Math.min(count, Math.max(0, effectivePool)) : 0;
      const shortfall = Math.max(0, count - expectedHires);

      const qualityBonus =
        ratio >= 4.0 ? 10 : ratio >= 2.8 ? 6 : ratio >= 1.8 ? 2 : ratio >= 1.1 ? 0 : -4;

      let status = 'healthy';
      if (count === 0) status = 'zero';
      else if (expectedHires < count || ratio < 1.0) status = 'shortage';
      else if (ratio < 1.4) status = 'tight';
      else if (ratio >= 3.0) status = 'hot';

      let rivalNote = '安定確保見込み';
      if (status === 'hot') rivalNote = '応募殺到（優秀人材を厳選可）';
      else if (status === 'shortage') {
        if (topRivalName && scarcity >= 1.45) rivalNote = `民間・${topRivalName}へ流出（定員割れ懸念）`;
        else if (topRivalName) rivalNote = `${topRivalName}へ応募流出（定員割れ懸念）`;
        else if (scarcity >= 1.45) rivalNote = '民間企業との競合激化（定員割れ懸念）';
        else rivalNote = '応募不足（給与・福利・広報強化を推奨）';
      } else if (status === 'tight') {
        rivalNote = topRivalName ? `${topRivalName}と競合中（やや薄氷）` : '倍率低下気味（辞退注意）';
      }

      totalRequested += count;
      totalApplicants += applicants;
      totalExpectedHires += expectedHires;

      slotForecasts.push({
        slot,
        jobInfo,
        count,
        applicants,
        ratio,
        expectedHires,
        shortfall,
        qualityBonus,
        status,
        rivalNote
      });
    });

    const avgRatio = totalRequested > 0 ? Math.round((totalApplicants / totalRequested) * 10) / 10 : 0;
    const totalShortfall = Math.max(0, totalRequested - totalExpectedHires);
    const prMonthlyCost = plan.prLevel === 2 ? Math.round(org.personnelBudgetUnitScale * 2.2) : plan.prLevel === 1 ? Math.round(org.personnelBudgetUnitScale * 0.9) : 0;

    return {
      popularity: selfPop.score,
      avgFatigue: selfPop.avgFatigue,
      factors: selfPop.factors,
      prLevel: plan.prLevel,
      prMonthlyCost,
      totalRequested,
      totalApplicants,
      totalExpectedHires,
      totalShortfall,
      avgRatio,
      slotForecasts
    };
  }

  // 4月1日の実際の定期採用執行（倍率・競合・定員割れ・職種/級指定を反映！）
  function executeAnnualRecruitment(state, org, baseQualityBonus) {
    const market = evaluateRecruitmentMarket(state, org);
    const hiredStaff = [];
    const slotResults = [];
    let totalRequested = 0;
    let totalApplicants = 0;
    let totalHired = 0;
    let totalShortfall = 0;

    // 易しい難易度やAI自動時は極端な定員割れだけ緩和（通常のmanual/normal/hardではリアルに定員割れ発生！）
    const softFloor = org.aiControlled || (state.difficulty === 'easy' && org.recruitPlan && org.recruitPlan.mode === 'auto');

    market.slotForecasts.forEach((fc) => {
      if (fc.count <= 0) return;
      totalRequested += fc.count;
      // 試験当日の応募者数に±8%の自然なゆらぎ
      const actualApplicants = Math.max(0, Math.round(fc.applicants * (0.92 + Math.random() * 0.16)));
      const actualRatio = Math.max(0.1, Math.round((actualApplicants / fc.count) * 10) / 10);
      const declineRate = actualRatio < 1.0 ? 0.12 : actualRatio < 1.4 ? 0.06 : 0.02;
      let actualHired = Math.min(fc.count, Math.max(0, Math.floor(actualApplicants * (1 - declineRate) + 0.45)));
      if (softFloor) {
        actualHired = Math.max(actualHired, Math.ceil(fc.count * 0.85));
      }
      const shortfall = Math.max(0, fc.count - actualHired);
      totalApplicants += actualApplicants;
      totalHired += actualHired;
      totalShortfall += shortfall;

      const isExp = fc.slot.examCategory === 'experienced';
      const slotQuality = Math.round((baseQualityBonus || 0) + fc.qualityBonus);

      for (let i = 0; i < actualHired; i++) {
        const st = Models.generateStaff(state, org, {
          jobType: fc.slot.jobType,
          examCategory: fc.slot.examCategory,
          grade: fc.slot.targetGrade,
          isNewGrad: !isExp,
          midCareer: isExp,
          age: isExp ? randInt(27, 41) : undefined,
          qualityBonus: slotQuality,
          unitId: null
        });
        org.staff.push(st);
        hiredStaff.push(st);
      }

      slotResults.push({
        jobType: fc.slot.jobType,
        jobName: fc.jobInfo ? fc.jobInfo.name : fc.slot.jobType,
        examCategory: fc.slot.examCategory,
        targetGrade: fc.slot.targetGrade,
        requested: fc.count,
        applicants: actualApplicants,
        ratio: actualRatio,
        hired: actualHired,
        shortfall,
        rivalNote: fc.rivalNote
      });
    });

    const report = {
      year: state.date.year,
      popularity: market.popularity,
      totalRequested,
      totalApplicants,
      totalHired,
      totalShortfall,
      avgRatio: totalRequested > 0 ? Math.round((totalApplicants / totalRequested) * 10) / 10 : 0,
      slotResults
    };
    org.lastRecruitReport = report;
    return { hiredStaff, report };
  }

  Object.assign(Models, {
    ensureOrgJobConfig,
    getEnabledJobTypesForOrg,
    pickEnabledJobForDomain,
    getFamilyModeForOrg,
    toggleOrgJobTypeAction,
    setOrgJobFamilyModeAction,
    addCustomJobTypeAction,
    deleteCustomJobTypeAction,
    ensureRecruitPlan,
    getRecruitPlanTotal,
    buildRecommendedRecruitSlots,
    syncRecruitPlanEnabledJobs,
    syncRecruitPlanWithAuto,
    addRecruitSlotAction,
    updateRecruitSlotAction,
    removeRecruitSlotAction,
    setRecruitPrLevelAction,
    applyRecommendedRecruitPlanAction,
    computeOrgPopularity,
    evaluateRecruitmentMarket,
    executeAnnualRecruitment
  });
})();
