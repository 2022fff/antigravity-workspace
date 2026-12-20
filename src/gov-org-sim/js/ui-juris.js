(function () {
  "use strict";
  const GovSim = (window.GovSim = window.GovSim || {});
  const Data = GovSim.Data;
  const Models = GovSim.Models;
  const Sim = GovSim.Sim;
  const Juris = GovSim.Juris;
  const UI = GovSim.UI;
  const { esc, uiState } = UI;
  const Panes = (GovSim.UIPanes = GovSim.UIPanes || {});

  function renderJurisWindowBody(state, org) {
    if (!Juris) return '<div>所掌データが読み込まれていません。</div>';
    Juris.ensureJurisdictionState(state);

    const curPower = Juris.computePower(state, org);
    const basePower = typeof org.basePower === 'number' ? org.basePower : curPower;
    const powerDiff = curPower - basePower;
    const jFin = Juris.computeJurisdictionFinance(state, org);
    const powerPct = Math.round((jFin.powerMult - 1) * 1000) / 10;

    // 他機関との関係チップ
    const relPills = state.organizations
      .filter((o) => o.id !== org.id)
      .map((o) => {
        const rel = Math.round(Juris.getRelation(state, org.id, o.id));
        const cls = rel >= 70 ? 'good' : rel <= 45 ? 'bad' : '';
        const meta = Juris.TIER_META[o.tier];
        return `<span class="rel-pill ${cls}" data-tip="${esc(o.name)}との協力関係（0〜100）。高いほど業務移管に合意しやすく、上位機関との関係は歳入にも影響します。"><span class="tier-tag ${o.tier}">${meta.short}</span> ${esc(o.name)} <strong>🤝${rel}</strong></span>`;
      })
      .join('');

    // AI機関からの協議依頼
    const inbox = (state.juriInbox || []).filter((p) => p.toTier === org.tier);
    const inboxHtml =
      inbox.length > 0
        ? `
          <div class="inbox-box">
            <strong style="color:#92400e; font-size:0.86rem;">📨 他機関からの業務移管 協議依頼（${inbox.length}件）</strong>
            ${inbox
              .map((prop) => {
                const sub = Juris.SUB_MAP[prop.subId];
                const fromOrg = Juris.getOrgByTier(state, prop.fromTier);
                if (!sub || !fromOrg) return '';
                const remDays = Math.max(0, prop.expiresAt - state.totalDays);
                return `
                  <div class="inbox-item">
                    <div>
                      <span class="tier-tag ${prop.fromTier}">${Juris.TIER_META[prop.fromTier].short}</span>
                      <strong>${esc(fromOrg.name)}</strong> → <strong>「${esc(sub.name)}」</strong>
                      <span class="mini-pill purple">👑+${sub.power}</span>
                      ${prop.funded ? `<span class="mini-pill good">💰財源付 +${esc(Data.formatMoney(prop.grantAmount))}/月</span>` : '<span class="mini-pill danger">💸財源なし</span>'}
                      <span style="font-size:0.76rem; color:#64748b;">(あと${remDays}日)</span>
                    </div>
                    <div style="display:flex; gap:0.35rem;">
                      <button type="button" class="btn btn-sm btn-primary" data-action="answer-juris-proposal" data-proposal-id="${esc(prop.id)}" data-accept="1">✅ 受諾(0Pt)</button>
                      <button type="button" class="btn btn-sm btn-danger" data-action="answer-juris-proposal" data-proposal-id="${esc(prop.id)}" data-accept="0">❌ 拒否</button>
                    </div>
                  </div>
                `;
              })
              .join('')}
          </div>
        `
        : '';

    // 選択中の細目を確定
    if (!uiState.jurisSubId || !Juris.SUB_MAP[uiState.jurisSubId]) {
      const ownFirst = Juris.getOwnedSubs(state, org)[0];
      uiState.jurisSubId = ownFirst ? ownFirst.id : Juris.SUB_ITEMS[0].id;
    }

    // 17分野 × 4機関マトリクス
    const headerCols = Juris.TIERS.map((t) => {
      const o = Juris.getOrgByTier(state, t);
      const m = Juris.TIER_META[t];
      const pw = o ? Juris.computePower(state, o) : 0;
      const isAct = t === org.tier;
      return `<th class="${isAct ? 'active-col' : ''}"><span class="tier-tag ${t}">${m.short}</span> ${esc(m.label)} <span style="color:#7c3aed; font-size:0.75rem;">👑${pw}</span></th>`;
    }).join('');

    const curYear = (state && state.date && state.date.year) || 2025;
    const activeSubsAll = Juris.SUB_ITEMS.filter((s) => !Juris.isSubActiveForYear || Juris.isSubActiveForYear(s, curYear));
    const jSearch = (uiState.jurisSearch || '').trim().toLowerCase();
    const jCat = uiState.jurisCatFilter || 'all';
    const catList = ['all', '総務・財政', '都市・防災', '保健・医療', '市民・福祉', '産業・未来'];
    const allBtnLabel = activeSubsAll.length < Juris.SUB_ITEMS.length
      ? `全分野 (${activeSubsAll.length}/${Juris.SUB_ITEMS.length}細目・時代解禁)`
      : `全分野 (${activeSubsAll.length}細目)`;
    const jurisFilterBar = `
      <div style="display:flex; justify-content:space-between; align-items:center; gap:0.4rem; margin-bottom:0.45rem; flex-wrap:wrap;">
        <div style="display:flex; gap:0.25rem; flex-wrap:wrap;">
          ${catList
            .map((cat) => `<button type="button" class="btn btn-sm ${jCat === cat ? 'btn-primary' : ''}" data-action="set-juris-cat" data-cat="${esc(cat)}">${cat === 'all' ? allBtnLabel : esc(cat)}</button>`)
            .join('')}
        </div>
        <input type="text" class="form-input" id="juris-search-input" style="max-width:14rem; padding:0.22rem 0.5rem; font-size:0.82rem;" placeholder="🔍 細目名で絞り込み..." value="${esc(uiState.jurisSearch)}">
      </div>
    `;

    const matrixRows = Data.DOMAINS.filter((d) => jCat === 'all' || d.category === jCat)
      .map((d) => {
      const subs = (Juris.SUBS_BY_DOMAIN[d.id] || []).filter(
        (sub) =>
          (!Juris.isSubActiveForYear || Juris.isSubActiveForYear(sub, curYear)) &&
          (!jSearch || sub.name.toLowerCase().indexOf(jSearch) !== -1 || d.name.toLowerCase().indexOf(jSearch) !== -1)
      );
      if (jSearch && subs.length === 0) return '';
      const icon = Juris.DOMAIN_ICONS[d.id] || '📌';
      const cells = Juris.TIERS.map((t) => {
        const list = subs.filter((sub) => Juris.getOwnerTier(state, sub.id) === t);
        const chips = list
          .map((sub) => {
            const isSel = uiState.jurisSubId === sub.id;
            const isMine = t === org.tier;
            const pending = Juris.isSubPending(state, sub.id);
            const allowStr = sub.allowed.map((x) => Juris.TIER_META[x].short).join('・');
            const entMark = sub.enterpriseEligible
              ? org.enterpriseSubItems && org.enterpriseSubItems[sub.id]
                ? '<span title="公営企業（特別会計）で運営中">🏭</span>'
                : '<span style="opacity:0.75;" title="公営企業へ法適用移管可">🏭</span>'
              : '';
            return `
              <button type="button" class="juris-chip ${isMine ? 'mine' : ''} ${isSel ? 'selected' : ''} ${pending ? 'pending' : ''}" data-action="select-juris-sub" data-sub-id="${esc(sub.id)}" data-tip="業務量 ${sub.w.toFixed(2)} ／ 権限 ★${sub.power} ／ 移管可能先: ${allowStr}${sub.enterpriseEligible ? ' ／ 🏭公営企業化可' : ''}">
                <span>${esc(sub.name)}</span>
                <span class="juris-stars">★${sub.power}</span>
                ${entMark}
                ${pending ? '<span>📋</span>' : ''}
              </button>
            `;
          })
          .join('');
        return `<td class="${t === org.tier ? 'active-col' : ''}">${chips || '<span style="color:#cbd5e1;">—</span>'}</td>`;
      }).join('');
      return `<tr><td class="juris-domain-cell">${icon} ${esc(d.shortName)}</td>${cells}</tr>`;
    }).join('');

    // 右ペイン：選択細目の移管協議パネル
    const selSub = Juris.SUB_MAP[uiState.jurisSubId];
    const ownerTier = selSub ? Juris.getOwnerTier(state, selSub.id) : null;
    const ownerOrg = ownerTier ? Juris.getOrgByTier(state, ownerTier) : null;
    const domDef = selSub ? Data.DOMAIN_MAP[selSub.domainId] : null;
    const isPending = selSub ? Juris.isSubPending(state, selSub.id) : false;

    // 選択可能な移管先（自機関が関わる移管のみ）
    const candidateTiers = selSub
      ? selSub.allowed.filter((t) => t !== ownerTier && (ownerTier === org.tier || t === org.tier))
      : [];
    if (uiState.jurisTargetTier && candidateTiers.indexOf(uiState.jurisTargetTier) === -1) {
      uiState.jurisTargetTier = null;
    }
    if (!uiState.jurisTargetTier && candidateTiers.length > 0) {
      uiState.jurisTargetTier = candidateTiers[0];
    }

    let detailHtml = '';
    if (selSub && ownerOrg) {
      const targetBtns =
        candidateTiers.length > 0
          ? candidateTiers
              .map((t) => {
                const toO = Juris.getOrgByTier(state, t);
                const meta = Juris.TIER_META[t];
                const act = uiState.jurisTargetTier === t ? 'btn-primary' : '';
                const dir = ownerTier === org.tier ? 'へ移譲' : 'へ引き上げ';
                return `<button type="button" class="btn btn-sm ${act}" data-action="set-juris-target" data-tier="${esc(t)}"><span class="tier-tag ${t}">${meta.short}</span> ${esc(toO ? toO.name : meta.label)}${dir}</button>`;
              })
              .join('')
          : `<div style="font-size:0.8rem; color:#64748b;">※ 自機関（${esc(org.name)}）はこの業務の所掌範囲外です（可能先: ${selSub.allowed.map((x) => Juris.TIER_META[x].short).join('・')}）。</div>`;

      let negoHtml = '';
      if (isPending) {
        negoHtml = `<div style="margin-top:0.55rem; padding:0.45rem 0.6rem; background:#dbeafe; border-radius:0.36rem; color:#1e40af; font-weight:700; font-size:0.82rem;">📋 この業務は次期定期機構改革の改編案に予約済みです。</div>`;
      } else if (uiState.jurisTargetTier) {
        const ev = Juris.evaluateTransfer(state, org, selSub.id, uiState.jurisTargetTier, uiState.jurisFunded);
        if (ev.ok) {
          const barColor = ev.score >= 50 ? '#059669' : ev.canForce ? '#d97706' : '#dc2626';
          const factorsHtml = ev.factors
            .map((f) => `<span class="mini-pill ${f.v > 0 ? 'good' : 'danger'}">${esc(f.label)} ${f.v > 0 ? '+' : ''}${f.v}</span>`)
            .join(' ');
          const myCostDelta = ev.giving ? -ev.fromCost + ev.grantAmount : ev.toCost - ev.grantAmount;
          const nextInfo = Models.getNextReorgDateInfo(state.date, org);
          const canAct = !org.aiControlled;

          let actionBtn = '';
          if (!canAct) {
            actionBtn = `<button type="button" class="btn btn-sm" disabled>🤖 AI運営中のため操作不可</button>`;
          } else if (ev.accepted) {
            actionBtn = `<button type="button" class="btn btn-primary" style="width:100%;" data-action="propose-transfer" data-force="0">🤝 合意・改編案に登録（−${ev.cost}Pt ／ ${esc(nextInfo.shortLabel)}発令）</button>`;
          } else if (ev.canForce) {
            actionBtn = `<button type="button" class="btn btn-danger" style="width:100%;" data-action="propose-transfer" data-force="1">⚡ 法令で義務付け・強行（−${ev.forceCost}Pt ／ 関係−20）</button>`;
          } else {
            actionBtn = `<button type="button" class="btn" style="width:100%;" disabled>❌ 協議不調（スコア ${ev.score}/50・財源付与や関係改善が必要）</button>`;
          }

          negoHtml = `
            <div style="margin-top:0.55rem; padding-top:0.5rem; border-top:1px dashed #cbd5e1;">
              <div style="display:flex; justify-content:space-between; align-items:center; gap:0.4rem; margin-bottom:0.45rem;">
                <span style="font-weight:700; font-size:0.82rem;">財源（交付金）の扱い</span>
                <button type="button" class="btn btn-sm ${uiState.jurisFunded ? 'btn-primary' : ''}" data-action="toggle-juris-funded">
                  ${uiState.jurisFunded ? `💰 財源付き（${esc(Data.formatMoney(ev.grantAmount))}/月）` : '💸 財源なし（0円）'}
                </button>
              </div>

              <div style="display:flex; justify-content:space-between; align-items:center; font-size:0.82rem;">
                <strong>🤝 相手の合意スコア</strong>
                <strong style="color:${barColor}; font-size:0.95rem;">${ev.score} / 100 <span style="font-size:0.76rem; color:#64748b;">(合意ライン 50)</span></strong>
              </div>
              <div class="score-gauge-track">
                <div class="score-gauge-fill" style="width:${ev.score}%; background:${barColor};"></div>
                <div class="score-gauge-threshold"></div>
              </div>
              <div style="display:flex; flex-wrap:wrap; gap:0.25rem; margin:0.35rem 0 0.55rem 0;">${factorsHtml}</div>

              <div style="display:grid; grid-template-columns:1fr 1fr; gap:0.35rem; margin-bottom:0.6rem; font-size:0.8rem;">
                <div style="background:#fff; border:1px solid #e2e8f0; border-radius:0.32rem; padding:0.32rem 0.48rem;">
                  <div style="color:#64748b; font-size:0.74rem;">自機関の権限変化</div>
                  <strong style="color:${ev.powerDelta > 0 ? '#7c3aed' : '#b45309'};">👑 ${ev.powerDelta > 0 ? '+' : ''}${ev.powerDelta}</strong>
                </div>
                <div style="background:#fff; border:1px solid #e2e8f0; border-radius:0.32rem; padding:0.32rem 0.48rem;">
                  <div style="color:#64748b; font-size:0.74rem;">自機関の月次収支変化</div>
                  <strong style="color:${myCostDelta <= 0 ? '#059669' : '#dc2626'};">${myCostDelta <= 0 ? '+' : '−'}${esc(Data.formatMoney(Math.abs(myCostDelta)))}/月</strong>
                </div>
              </div>

              ${actionBtn}
            </div>
          `;
        }
      }

      detailHtml = `
        <div class="juris-detail-card">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:0.4rem;">
            <span class="mini-pill">${Juris.DOMAIN_ICONS[selSub.domainId] || ''} ${esc(domDef ? domDef.shortName : '')}</span>
            <span class="mini-pill purple">👑 権限 ★${selSub.power}</span>
          </div>
          <div style="font-size:1.02rem; font-weight:800; color:#0f172a; margin:0.32rem 0;">${esc(selSub.name)}</div>
          <div style="display:flex; flex-wrap:wrap; gap:0.35rem; font-size:0.8rem; margin-bottom:0.55rem;">
            <span class="mini-pill">現所掌: <span class="tier-tag ${ownerTier}" style="margin-left:0.2rem;">${Juris.TIER_META[ownerTier].short}</span> ${esc(ownerOrg.name)}</span>
            <span class="mini-pill">業務量 ${selSub.w.toFixed(2)}</span>
            <span class="mini-pill">事業費 ${esc(Data.formatMoney(Juris.subMonthlyCost(ownerOrg, selSub)))}/月</span>
            ${selSub.enterpriseEligible ? '<span class="enterprise-chip">🏭 公営企業化可</span>' : ''}
          </div>
          ${
            selSub.enterpriseEligible && ownerTier === org.tier && org.tier !== 'ministry'
              ? (() => {
                  const inEnt = Boolean(org.enterpriseSubItems && org.enterpriseSubItems[selSub.id]);
                  return `
                    <div style="margin-bottom:0.55rem; padding:0.42rem 0.55rem; background:#f0fdfa; border:1px solid #99f6e4; border-radius:0.36rem; display:flex; justify-content:space-between; align-items:center; gap:0.4rem; flex-wrap:wrap;">
                      <span style="font-size:0.78rem; color:#115e59;"><strong>${inEnt ? '🏭 公営企業（特別会計）で運営中' : '🏛️ 一般会計直営（公営企業へ法適用移管可）'}</strong></span>
                      <button type="button" class="btn btn-sm ${inEnt ? '' : 'btn-primary'}" data-action="transfer-sub-enterprise" data-sub-id="${esc(selSub.id)}" ${org.aiControlled ? 'disabled' : ''}>
                        ${inEnt ? '↩ 一般会計へ戻す (-3Pt)' : '🏭 公営企業へ移管 (-4Pt)'}
                      </button>
                    </div>
                  `;
                })()
              : ''
          }
          <div style="font-weight:700; font-size:0.8rem; color:#334155; margin-bottom:0.3rem;">移管先を選択</div>
          <div style="display:flex; flex-wrap:wrap; gap:0.35rem;">${targetBtns}</div>
          ${negoHtml}
        </div>
      `;
    }

    return `
      <div class="juris-topbar">
        <div style="display:flex; align-items:center; gap:0.55rem; flex-wrap:wrap;">
          <strong style="font-size:0.95rem;"><span class="tier-tag ${org.tier}">${Juris.TIER_META[org.tier].short}</span> ${esc(org.name)}</strong>
          <span class="mini-pill purple" data-tip="${esc(Data.HELP_TOOLTIPS.kpi_power || '')}">👑 権限 ${curPower}（基準${basePower} / ${powerDiff >= 0 ? '+' : ''}${powerDiff}・歳入 ${powerPct >= 0 ? '+' : ''}${powerPct}%）</span>
        </div>
        <div class="rel-pill-row">${relPills}</div>
      </div>
      <div class="hint-text">業務細目をクリックして移管・引き上げを協議できます。財源付きなら合意しやすく、業務を抱え込むほど権限👑が増して歳入と影響力が強まります。</div>
      ${inboxHtml}
      ${jurisFilterBar}
      <div class="juris-layout">
        <div class="juris-matrix-wrap">
          <table class="juris-matrix">
            <thead>
              <tr><th>分野</th>${headerCols}</tr>
            </thead>
            <tbody>${matrixRows}</tbody>
          </table>
          ${
            org.tier !== 'ministry' && Data.ENTERPRISE_DOMAINS && Data.ENTERPRISE_DOMAINS.length > 0
              ? `
                <div class="ent-domain-strip" style="margin-top:0.55rem;">
                  <div class="ent-domain-strip-head">
                    <strong style="font-size:0.8rem; color:#0f766e;">🏭 地方公営企業 専用業務（5事業・特別会計）</strong>
                    <button type="button" class="btn btn-sm" data-action="open-enterprise-tab">🏭 公営企業会計で管理</button>
                  </div>
                  <div style="display:flex; flex-wrap:wrap; gap:0.32rem;">
                    ${Data.ENTERPRISE_DOMAINS.map((ed) => {
                      const est = org.enterpriseDomainStats && org.enterpriseDomainStats[ed.id];
                      const cnt = est ? est.assignedUnits : 0;
                      const kindMeta = Data.ENTERPRISE_KINDS && Data.ENTERPRISE_KINDS[ed.kind];
                      const duties = kindMeta && kindMeta.subDuties ? kindMeta.subDuties.join(' ／ ') : ed.desc;
                      return `<span class="enterprise-chip" title="${esc(duties)}">${ed.icon} ${esc(ed.shortName)}（${cnt > 0 ? `${cnt}係稼働・充足${est.fulfillment}%` : '未設置'}）</span>`;
                    }).join('')}
                  </div>
                  <div class="hint-text" style="margin-top:0.25rem;">※ 改編画面の「所掌業務」から上記5事業を係へ割り当てられるほか、表の 🏭 付き一般細目も公営企業へ法適用移管できます。</div>
                </div>
              `
              : ''
          }
        </div>
        <div>${detailHtml}</div>
      </div>
    `;
  }

  // ====== [3.8] 議会・予算・選挙ウィンドウ（国会・県議会・市議会・理事会） ======

  Panes.renderJurisWindowBody = renderJurisWindowBody;
})();
