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
    elder_welfare: true,
    ent_water: true,
    ent_sewerage: true,
    ent_transit: true,
    ent_hospital: true,
    ent_utility: true
  };

  function inferEnterpriseKind(u, fallbackKind) {
    if (fallbackKind && Data.ENTERPRISE_KINDS && Data.ENTERPRISE_KINDS[fallbackKind]) return fallbackKind;
    const doms = (u && u.domains) || [];
    for (let i = 0; i < doms.length; i++) {
      const ed = Data.ENTERPRISE_DOMAIN_MAP && Data.ENTERPRISE_DOMAIN_MAP[doms[i]];
      if (ed && ed.kind) return ed.kind;
    }
    const name = (u && u.name) || '';
    if (/下水|処理場|清掃/.test(name)) return 'sewerage';
    if (/水道/.test(name)) return 'water';
    if (/病院|医療|診療/.test(name)) return 'hospital';
    if (/交通|バス|鉄道|軌道/.test(name)) return 'transit';
    if (/企業|電気|ガス|工業用水/.test(name)) return 'utility';
    return 'general';
  }

  function ensureEnterpriseConfig(org, u, fallbackKind) {
    if (!u || !u.isEnterprise) return null;
    if (!u.enterpriseConfig) {
      u.enterpriseConfig = {
        kind: inferEnterpriseKind(u, fallbackKind),
        feeIndex: 100,
        reserveFund: Math.round(((org && org.annualBudgetManYen) || 14400000) * 0.008),
        lastRevenue: 0,
        lastExpense: 0,
        lastBalance: 0,
        lastTransferToGeneral: 0
      };
    }
    const cfg = u.enterpriseConfig;
    if (!cfg.kind || (Data.ENTERPRISE_KINDS && !Data.ENTERPRISE_KINDS[cfg.kind])) cfg.kind = inferEnterpriseKind(u, fallbackKind);
    if (typeof cfg.agingPct !== 'number' || !Number.isFinite(cfg.agingPct)) cfg.agingPct = 28;
    if (cfg.managementMode !== 'outsourced' && cfg.managementMode !== 'consortium') cfg.managementMode = 'direct';
    if (cfg.subsidyMode !== 'support') cfg.subsidyMode = 'auto';
    if (typeof cfg.incidentCount !== 'number') cfg.incidentCount = 0;
    if (typeof cfg.accidentRiskPct !== 'number') cfg.accidentRiskPct = 0;
    if (typeof cfg.lastRenewalCost !== 'number') cfg.lastRenewalCost = 0;
    return cfg;
  }

  function getEnterpriseSubItems(org, unitId) {
    const map = (org && org.enterpriseSubItems) || {};
    return Object.keys(map).filter((subId) => !unitId || map[subId] === unitId);
  }

  function calcEnterpriseRenewalCost(org, u) {
    const cfg = ensureEnterpriseConfig(org, u);
    const kd = (Data.ENTERPRISE_KINDS && Data.ENTERPRISE_KINDS[cfg.kind]) || { renewalCostMult: 1.8, consortiumCostSave: 0.25 };
    const monthlyBase = ((org && org.annualBudgetManYen) || 14400000) / 12;
    const base = Math.max(800, Math.round(monthlyBase * 0.012 * (kd.renewalCostMult || 1.8)));
    const save = cfg.managementMode === 'consortium' ? 1 - (kd.consortiumCostSave || 0.25) : 1.0;
    return Math.max(500, Math.round(base * save));
  }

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
      if (org.enterpriseSubItems) {
        Object.keys(org.enterpriseSubItems).forEach((sid) => {
          if (org.enterpriseSubItems[sid] === u.id) delete org.enterpriseSubItems[sid];
        });
      }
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
      u.enterpriseConfig = null;
      ensureEnterpriseConfig(org, u, kind);
      u.unitType = '公営企業局';
      u.lineage.push({ dateStr: formatYearMonth(state.date), type: 'edit', text: '地方公営企業法適用（独立採算・公営企業会計）へ移行' });
      addHistory(state, org, { category: 'reorg', subType: 'enterprise', title: `【地方公営企業化】「${u.name}」を独立採算制へ移行`, detail: '料金収入による独立採算会計へ分離（一般会計の予算制約対象外）' });
    }
    if (GovSim.Sim && GovSim.Sim.recalculateOrg) GovSim.Sim.recalculateOrg(state, org);
    return { ok: true, unit: u, isEnterprise: u.isEnterprise };
  }

  function adjustEnterpriseFeeAction(state, org, unitId, delta) {
    const u = getUnitById(org, unitId);
    if (!u || !u.isEnterprise) return { ok: false, error: '対象の地方公営企業が見つかりません。' };
    const cfg = ensureEnterpriseConfig(org, u);
    const minFee = cfg.managementMode === 'consortium' ? 90 : 80;
    const maxFee = cfg.managementMode === 'consortium' ? 115 : 130;
    cfg.feeIndex = clamp((cfg.feeIndex || 100) + delta, minFee, maxFee);
    if (GovSim.Sim && GovSim.Sim.recalculateOrg) GovSim.Sim.recalculateOrg(state, org);
    return { ok: true, feeIndex: cfg.feeIndex, unit: u };
  }

  function investEnterpriseRenewalAction(state, org, unitId) {
    const u = getUnitById(org, unitId);
    if (!u || !u.isEnterprise) return { ok: false, error: '対象の地方公営企業が見つかりません。' };
    const cfg = ensureEnterpriseConfig(org, u);
    if (cfg.agingPct <= 8) return { ok: false, error: `「${u.name}」の施設はすでに最新状態です（老朽化度 ${Math.round(cfg.agingPct)}%）。` };
    const cost = calcEnterpriseRenewalCost(org, u);
    const fromReserve = Math.min(cfg.reserveFund || 0, cost);
    const fromGeneral = cost - fromReserve;
    if ((org.finance.fund || 0) < fromGeneral) {
      return { ok: false, error: `施設更新費が不足しています（必要 ${Data.formatMoney(cost)} ／ 留保金 ${Data.formatMoney(fromReserve)}＋一般基金不足）。` };
    }
    const beforeAging = Math.round(cfg.agingPct);
    cfg.reserveFund = Math.max(0, (cfg.reserveFund || 0) - fromReserve);
    if (fromGeneral > 0) org.finance.fund -= fromGeneral;
    cfg.agingPct = Math.max(5, Math.round((cfg.agingPct - 35) * 10) / 10);
    cfg.lastRenewalCost = cost;
    const afterAging = Math.round(cfg.agingPct);
    u.lineage.push({
      dateStr: formatYearMonth(state.date),
      type: 'edit',
      text: `施設・管路更新投資を実施（老朽化 ${beforeAging}% → ${afterAging}% ／ 投資額 ${Data.formatMoney(cost)}）`
    });
    addHistory(state, org, {
      category: 'reorg',
      subType: 'enterprise',
      title: `【施設更新】「${u.name}」の設備更新投資を実施`,
      detail: `老朽化度 ${beforeAging}% → ${afterAging}%（留保金 ${Data.formatMoney(fromReserve)}${fromGeneral > 0 ? `＋一般会計繰出 ${Data.formatMoney(fromGeneral)}` : ''}）`
    });
    if (GovSim.Sim && GovSim.Sim.recalculateOrg) GovSim.Sim.recalculateOrg(state, org);
    if (GovSim.Campaigns && GovSim.Campaigns.pushDramaCard && !org.aiControlled) {
      GovSim.Campaigns.pushDramaCard(state, {
        kind: 'enterprise_renewal',
        badge: '🔧 施設更新完了',
        title: `${u.name} の老朽設備を更新しました`,
        before: `老朽化 ${beforeAging}%`,
        after: `老朽化 ${afterAging}%（事故リスク解消）`,
        detail: `投資額 ${Data.formatMoney(cost)}（企業留保 ${Data.formatMoney(fromReserve)}${fromGeneral > 0 ? `＋一般基金 ${Data.formatMoney(fromGeneral)}` : ''}）`,
        action: 'open-enterprise-tab',
        actionLabel: '🏭 公営企業会計を見る'
      });
    }
    return { ok: true, unit: u, cost, beforeAging, afterAging };
  }

  function setEnterpriseManagementModeAction(state, org, unitId, mode) {
    ensureOrgReorgState(org);
    const u = getUnitById(org, unitId);
    if (!u || !u.isEnterprise) return { ok: false, error: '対象の地方公営企業が見つかりません。' };
    if (mode !== 'direct' && mode !== 'outsourced' && mode !== 'consortium') {
      return { ok: false, error: '不正な経営形態です。' };
    }
    const cfg = ensureEnterpriseConfig(org, u);
    if (cfg.managementMode === mode) return { ok: false, error: 'すでにその経営形態で運営されています。' };
    const costPt = mode === 'consortium' ? 8 : 5;
    if (org.reorgPoints < costPt) {
      return { ok: false, error: `経営形態の変更には行革ポイント ${costPt}Pt が必要です。` };
    }
    if (mode === 'consortium' && GovSim.Parliament && GovSim.Parliament.evaluateBudgetBill) {
      const ev = GovSim.Parliament.evaluateBudgetBill(state, org, org.budgetPolicy);
      if (!ev.passed) {
        return { ok: false, error: `広域企業団の設立協定には${org.parliament ? org.parliament.assemblyName : '議会'}の過半数承認が必要です（現在 賛成 ${ev.yesSeats}/${ev.majority}）。` };
      }
    }
    const modeLabel = { direct: '自治体直営', outsourced: '民間委託（指定管理者/コンセッション）', consortium: '広域企業団（県市共同運営）' };
    const prevMode = cfg.managementMode;
    const beforePower = GovSim.Juris ? GovSim.Juris.computePower(state, org) : 0;
    org.reorgPoints -= costPt;
    cfg.managementMode = mode;
    if (mode === 'consortium') {
      cfg.feeIndex = clamp(cfg.feeIndex || 100, 90, 115);
    }
    const afterPower = GovSim.Juris ? GovSim.Juris.computePower(state, org) : 0;
    u.lineage.push({
      dateStr: formatYearMonth(state.date),
      type: 'edit',
      text: `経営形態を「${modeLabel[prevMode]}」→「${modeLabel[mode]}」へ移行（-${costPt}Pt）`
    });
    addHistory(state, org, {
      category: 'reorg',
      subType: 'enterprise',
      title: `【公営企業改革】「${u.name}」を${modeLabel[mode]}へ移行`,
      detail: `行革-${costPt}Pt${afterPower !== beforePower ? ` ／ 単独権限 ${beforePower}→${afterPower}` : ''}`
    });
    if (GovSim.Sim && GovSim.Sim.recalculateOrg) GovSim.Sim.recalculateOrg(state, org);
    if (GovSim.Campaigns && GovSim.Campaigns.pushDramaCard && !org.aiControlled) {
      const kd = (Data.ENTERPRISE_KINDS && Data.ENTERPRISE_KINDS[cfg.kind]) || {};
      const afterNote =
        mode === 'consortium'
          ? `広域企業団（固定・更新費-${Math.round((kd.consortiumCostSave || 0.25) * 100)}% ／ 権限${beforePower}→${afterPower}）`
          : mode === 'outsourced'
          ? `民間委託（人件費大幅圧縮 ／ 監督責任・委託費発生）`
          : '自治体単独直営（独自料金＆権限回復）';
      GovSim.Campaigns.pushDramaCard(state, {
        kind: 'enterprise_mode',
        badge: mode === 'consortium' ? '🌐 広域企業団発足' : mode === 'outsourced' ? '🤝 民間委託移行' : '🏛️ 直営復帰',
        title: `${u.name} の経営体制を刷新しました`,
        before: modeLabel[prevMode],
        after: afterNote,
        detail: `行革ポイント -${costPt}Pt を消費し、特別会計の経営構造を切り替えました。`,
        action: 'open-enterprise-tab',
        actionLabel: '🏭 公営企業会計を確認'
      });
    }
    return { ok: true, unit: u, prevMode, mode, costPt };
  }

  function toggleEnterpriseSubsidyAction(state, org, unitId) {
    const u = getUnitById(org, unitId);
    if (!u || !u.isEnterprise) return { ok: false, error: '対象の地方公営企業が見つかりません。' };
    const cfg = ensureEnterpriseConfig(org, u);
    cfg.subsidyMode = cfg.subsidyMode === 'support' ? 'auto' : 'support';
    if (GovSim.Sim && GovSim.Sim.recalculateOrg) GovSim.Sim.recalculateOrg(state, org);
    return { ok: true, unit: u, subsidyMode: cfg.subsidyMode };
  }

  function transferSubItemEnterpriseAction(state, org, subId, enterpriseUnitId) {
    ensureOrgReorgState(org);
    const Juris = GovSim.Juris;
    const sub = Juris && Juris.SUB_MAP ? Juris.SUB_MAP[subId] : null;
    if (!sub || !sub.enterpriseEligible) {
      return { ok: false, error: 'この細目は公営企業（特別会計）への移管対象外です。' };
    }
    if (org.tier === 'ministry') {
      return { ok: false, error: '中央省庁では地方公営企業への事業移管はできません。' };
    }
    if (Juris.getOwnerTier(state, subId) !== org.tier) {
      return { ok: false, error: '自機関が所掌していない細目は移管できません。' };
    }
    if (!org.enterpriseSubItems) org.enterpriseSubItems = {};
    const curEntId = org.enterpriseSubItems[subId] || null;
    if (curEntId) {
      if (org.reorgPoints < 3) return { ok: false, error: '一般会計直営への戻し入れには行革ポイント 3Pt が必要です。' };
      org.reorgPoints -= 3;
      delete org.enterpriseSubItems[subId];
      addHistory(state, org, {
        category: 'reorg',
        subType: 'enterprise',
        title: `【一般会計戻し】「${sub.name}」を公営企業から直営へ復帰`,
        detail: '特別会計から一般会計直営事業へ再移管（-3Pt）'
      });
      if (GovSim.Sim && GovSim.Sim.recalculateOrg) GovSim.Sim.recalculateOrg(state, org);
      return { ok: true, transferred: false, sub };
    }
    const entUnits = getEnterpriseUnits(org);
    const targetEnt =
      (enterpriseUnitId && entUnits.find((u) => u.id === enterpriseUnitId)) ||
      entUnits.find((u) => u.enterpriseConfig && u.enterpriseConfig.kind === sub.enterpriseKind) ||
      entUnits[0];
    if (!targetEnt) {
      return { ok: false, error: '移管先の公営企業局がありません。先に「公営企業会計」で部局を公営企業化してください。' };
    }
    if (org.reorgPoints < 4) return { ok: false, error: '公営企業への事業移管（法適用）には行革ポイント 4Pt が必要です。' };
    if (GovSim.Parliament && GovSim.Parliament.evaluateBudgetBill) {
      const ev = GovSim.Parliament.evaluateBudgetBill(state, org, org.budgetPolicy);
      if (!ev.passed) {
        return { ok: false, error: `事業移管条例には${org.parliament ? org.parliament.assemblyName : '議会'}の過半数承認が必要です（現在 賛成 ${ev.yesSeats}/${ev.majority}）。` };
      }
    }
    org.reorgPoints -= 4;
    org.enterpriseSubItems[subId] = targetEnt.id;
    addHistory(state, org, {
      category: 'reorg',
      subType: 'enterprise',
      title: `【公営企業移管】「${sub.name}」を「${targetEnt.name}」へ法適用移管`,
      detail: '独立採算の特別会計事業へ編入（-4Pt・一般会計の予算制約から分離）'
    });
    if (GovSim.Sim && GovSim.Sim.recalculateOrg) GovSim.Sim.recalculateOrg(state, org);
    return { ok: true, transferred: true, sub, enterprise: targetEnt };
  }

  Object.assign(Models, {
    ensureUnitSortOrders,
    reorderUnitAction,
    reorderUnitToPositionAction,
    getEnterpriseUnits,
    getEnterpriseRootForUnit,
    ENTERPRISE_ELIGIBLE_DOMAINS,
    inferEnterpriseKind,
    ensureEnterpriseConfig,
    getEnterpriseSubItems,
    calcEnterpriseRenewalCost,
    toggleEnterpriseAction,
    adjustEnterpriseFeeAction,
    investEnterpriseRenewalAction,
    setEnterpriseManagementModeAction,
    toggleEnterpriseSubsidyAction,
    transferSubItemEnterpriseAction
  });
})();
