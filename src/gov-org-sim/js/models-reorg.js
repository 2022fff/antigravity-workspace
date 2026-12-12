(function () {
  "use strict";
  const GovSim = (window.GovSim = window.GovSim || {});
  const Data = GovSim.Data;
  const Models = GovSim.Models;
  const {
    nextId, clamp, formatDateFull, getUnitById, getUnitNameById, getDescendantUnitIds,
    isOperationalUnit, addHistory, captureSnapshot, createUnitAction, updateUnitAction,
    moveUnitAction, splitUnitAction, mergeUnitsAction, abolishUnitAction, bulkReorgAction,
    autoAssignStaffAction
  } = Models;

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
    if (GovSim.Campaigns && !org.aiControlled) GovSim.Campaigns.markOnboardingStep(state, 'stepReorgOrFiscal');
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

  Object.assign(Models, {
    ensureOrgReorgState,
    isScheduledReorgDay,
    getNextReorgDateInfo,
    estimateBulkAffectedCount,
    getProjectedUnits,
    getProjectedUnitById,
    getProjectedChildrenUnits,
    getProjectedUnitDepth,
    getProjectedDescendantUnitIds,
    calcReorgCost,
    queueReorgPlanAction,
    cancelReorgPlanAction,
    clearPendingReorgsAction,
    executePendingReorgsAction,
    generateUniqueUnitName
  });
})();
