(function () {
  "use strict";
  const GovSim = (window.GovSim = window.GovSim || {});
  const Data = GovSim.Data;
  const Models = GovSim.Models;
  const {
    clamp, formatYearMonth, getUnitById, getChildrenUnits, getDescendantUnitIds,
    addHistory, ensureOrgReorgState
  } = Models;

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

  function reorderUnitToPositionAction(state, org, unitId, targetSiblingId, position) {
    const unit = getUnitById(org, unitId);
    const target = getUnitById(org, targetSiblingId);
    if (!unit || !target || unit.id === target.id) return { ok: false, error: '並べ替え対象が不正です。' };
    if (unit.parentId !== target.parentId) return { ok: false, error: '同じ上位組織内の兄弟部署同士でのみ建制順を並べ替えできます。' };
    ensureUnitSortOrders(org);
    const siblings = getChildrenUnits(org, unit.parentId);
    const fromIdx = siblings.findIndex((u) => u.id === unit.id);
    if (fromIdx === -1) return { ok: false, error: '対象部署が見つかりません。' };
    siblings.splice(fromIdx, 1);
    let targetIdx = siblings.findIndex((u) => u.id === target.id);
    if (targetIdx === -1) return { ok: false, error: '移動先部署が見つかりません。' };
    if (position === 'after') targetIdx += 1;
    siblings.splice(targetIdx, 0, unit);
    siblings.forEach((u, i) => {
      u.sortOrder = (i + 1) * 10;
    });
    return { ok: true, unit, newRank: targetIdx + 1, total: siblings.length };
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

  Object.assign(Models, {
    ensureUnitSortOrders,
    reorderUnitAction,
    reorderUnitToPositionAction,
    getEnterpriseUnits,
    getEnterpriseRootForUnit,
    ENTERPRISE_ELIGIBLE_DOMAINS,
    toggleEnterpriseAction,
    adjustEnterpriseFeeAction
  });
})();
