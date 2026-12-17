(function () {
  "use strict";
  const GovSim = (window.GovSim = window.GovSim || {});
  const Data = GovSim.Data;
  const Models = GovSim.Models;
  const {
    nextId, pick, randInt, clamp, formatYearMonth, getUnitById, getChildrenUnits, addHistory
  } = Models;

  const FISCAL_TYPES = {
    part_time: {
      id: 'part_time',
      label: '第1号（パート）',
      shortLabel: '1号パート',
      workHours: 29,
      baseMonthlyWage: 16,
      outputMult: 0.60,
      welfareRate: 0.10,
      color: '#0284c7',
      desc: '週29時間勤務。月額報酬の目安は約16万円（給与水準連動）、処理能力は正職員の約60%。'
    },
    full_time: {
      id: 'full_time',
      label: '第2号（フル）',
      shortLabel: '2号フル',
      workHours: 38.75,
      baseMonthlyWage: 24,
      outputMult: 0.85,
      welfareRate: 0.14,
      color: '#0d9488',
      desc: '週38.75時間勤務。月額報酬の目安は約24万円（給与水準連動）、処理能力は正職員の約85%。'
    }
  };

  function getFiscalTypeDef(fiscalType) {
    return Object.prototype.hasOwnProperty.call(FISCAL_TYPES, fiscalType)
      ? FISCAL_TYPES[fiscalType]
      : FISCAL_TYPES.part_time;
  }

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
    else org.fiscalStaff = org.fiscalStaff.filter((f) => f && typeof f === 'object');
    if (!org.automation) org.automation = { autoStaffAssign: true, autoAnnualRecruit: true, autoPromote: true, autoQuotaTune: false };
    if (typeof org.automation.autoFiscalHire !== 'boolean') org.automation.autoFiscalHire = false;
    if (typeof org.automation.autoFiscalRenew !== 'boolean') org.automation.autoFiscalRenew = true;
    if (!org.automation.autoFiscalType || !Object.prototype.hasOwnProperty.call(FISCAL_TYPES, org.automation.autoFiscalType)) {
      org.automation.autoFiscalType = 'part_time';
    }
    if (typeof org.automation.fiscalTriggerPct !== 'number') org.automation.fiscalTriggerPct = 88;

    // 旧v0.7の数字データがあれば、実名・所属部署・1号/2号区分を自動補完する
    org.fiscalStaff.forEach((f, idx) => {
      if (!f.id) f.id = `fs_legacy_${idx}`;
      if (!f.fiscalType || !Object.prototype.hasOwnProperty.call(FISCAL_TYPES, f.fiscalType)) f.fiscalType = 'part_time';
      const ft = FISCAL_TYPES[f.fiscalType];
      if (!f.domainId || !Data.DOMAIN_MAP[f.domainId]) f.domainId = (Data.DOMAINS[0] && Data.DOMAINS[0].id) || 'civil_reg';
      if (!f.workHours) f.workHours = ft.workHours;
      if (!f.name) {
        const ident = generateFiscalPersonIdentity(f.domainId);
        f.name = ident.name;
        f.furigana = ident.furigana;
        f.age = ident.age;
        f.jobType = ident.jobType;
      }
      if (typeof f.age !== 'number' || isNaN(f.age)) f.age = 35;
      if (!f.jobType) f.jobType = 'admin';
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
    const ft = getFiscalTypeDef(fiscalType);
    const rawIdx = org && org.hrPolicy ? Number(org.hrPolicy.salaryIndex) : NaN;
    const salaryRatio = (Number.isFinite(rawIdx) && rawIdx !== 0 ? rawIdx : 100) / 100;
    return Math.max(8, Math.round(ft.baseMonthlyWage * salaryRatio));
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

    const fiscalType = Object.prototype.hasOwnProperty.call(FISCAL_TYPES, opts.fiscalType)
      ? opts.fiscalType
      : (org.automation && Object.prototype.hasOwnProperty.call(FISCAL_TYPES, org.automation.autoFiscalType)
        ? org.automation.autoFiscalType
        : 'part_time');
    const ft = FISCAL_TYPES[fiscalType];
    const n = clamp(parseInt(count, 10) || 1, 1, 20);
    const cap = getFiscalStaffCap(org);
    const avail = cap - org.fiscalStaff.length;
    if (avail <= 0) {
      return { ok: false, error: `会計年度任用職員の上限（${cap}名）に達しています。` };
    }
    const actual = Math.min(n, avail);
    const wage = getFiscalStaffMonthlyWageFor(org, fiscalType);
    const hireFee = Math.max(5, Math.round(wage * 0.35 * actual));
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
    if (org.finance) org.finance.fund -= hireFee;
    if (GovSim.Sim && GovSim.Sim.recalculateOrg) GovSim.Sim.recalculateOrg(state, org);
    if (GovSim.Campaigns && !org.aiControlled) GovSim.Campaigns.markOnboardingStep(state, 'stepReorgOrFiscal');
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

  Object.assign(Models, {
    FISCAL_TYPES,
    pickTargetUnitForFiscal,
    ensureFiscalStaffState,
    getFiscalStaffCap,
    getFiscalStaffMonthlyWageFor,
    getFiscalStaffMonthlyWage,
    getFiscalStaffCountByDomain,
    getFiscalStaffByUnit,
    hireFiscalStaffAction,
    releaseFiscalStaffAction,
    releaseSingleFiscalStaffAction,
    runAutoFiscalStaff,
    expireFiscalStaffOnAprilFirst
  });
})();
