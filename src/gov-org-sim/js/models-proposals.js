(function () {
  "use strict";
  const GovSim = (window.GovSim = window.GovSim || {});
  const Data = GovSim.Data;
  const Models = GovSim.Models;
  const {
    clamp, getUnitById, getChildrenUnits, getUnitRoleLevel, isOperationalUnit, getUnitAggregate,
    ensureOrgReorgState, getProjectedUnits, calcReorgCost, generateUniqueUnitName,
    FISCAL_TYPES, ensureFiscalStaffState
  } = Models;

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

    // 5b. 地図連動：カバレッジ不足の遠隔地域へ地方機関（出先拠点）を設置する提案
    const spatial = org.spatialSummary;
    if (spatial && spatial.uncoveredZoneIds && spatial.uncoveredZoneIds.length > 0 && GovSim.GeoMap) {
      const layer = GovSim.GeoMap.getMapLayerForOrg(state, org);
      const targetZoneId = spatial.uncoveredZoneIds[0];
      const targetZone = layer ? GovSim.GeoMap.getZoneById(layer, targetZoneId) : null;
      const alreadyPlannedForZone = (org.pendingReorgs || []).some(
        (pr) => pr.opType === 'create' && pr.params && pr.params.regionId === targetZoneId
      );
      if (targetZone && !alreadyPlannedForZone) {
        const preset = GovSim.GeoMap.suggestRegionalOfficePreset(org, targetZone);
        const zInfo = spatial.zones && spatial.zones[targetZoneId];
        const covPct = zInfo ? zInfo.coveragePct : 50;
        const params = {
          parentId: preset.parentId || org.rootUnitId,
          unitType: preset.unitType,
          name: preset.name,
          quota: preset.quota || 5,
          domains: preset.domains,
          regionId: preset.regionId,
          isRegionalOffice: true,
          memo: `提案採用：行政サービス希薄地域「${targetZone.name}」の現場対応強化`
        };
        pushProp({
          key: `regional_office_${targetZoneId}`,
          priority: covPct < 58 ? 'critical' : 'high',
          badge: '🗾 地方機関設置',
          title: `「${targetZone.name}」に地方機関「${preset.name}」を設置`,
          reason: `「${targetZone.name}」（人口${(targetZone.population || 0).toLocaleString()}人）のカバレッジが ${covPct}% と低く、遠隔地域の現場処理力・不満度に影響しています。`,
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


  Object.assign(Models, {
    generateReorgProposals
  });
})();
