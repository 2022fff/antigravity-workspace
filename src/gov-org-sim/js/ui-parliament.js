(function () {
  "use strict";
  const GovSim = (window.GovSim = window.GovSim || {});
  const Data = GovSim.Data;
  const Models = GovSim.Models;
  const Sim = GovSim.Sim;
  const Parliament = GovSim.Parliament;
  const UI = GovSim.UI;
  const { esc, uiState } = UI;
  const Panes = (GovSim.UIPanes = GovSim.UIPanes || {});

  function renderParliamentWindowBody(state, org) {
    if (!Parliament) return '<div>議会モジュールが読み込まれていません。</div>';
    Models.ensureOrgReorgState(org);
    const parl = Parliament.ensureParliamentState(state, org);
    const ev = Parliament.evaluateBudgetBill(state, org, parl.draftBudget);
    const bc = org.budgetConstraints || Parliament.computeBudgetConstraints(state, org);
    const canEdit = !org.aiControlled;
    const fy = Parliament.getTargetFiscalYear(state.date);
    const isApproved = !parl.provisionalMode && parl.budgetApprovedYear >= fy;

    const statusBadge = parl.provisionalMode
      ? '<span class="mini-pill danger">🚨 暫定予算中（事業費 −12%）</span>'
      : isApproved
      ? `<span class="mini-pill good">✅ ${fy}年度 予算承認済</span>`
      : `<span class="mini-pill warn">📋 ${fy}年度 予算未承認（3月末期限）</span>`;

    const draftRowsHtml = Parliament.BUDGET_GROUPS.map((bg) => {
      const curVal = parl.draftBudget[bg.key] || bg.basePct;
      const approvedVal = (org.budgetPolicy && org.budgetPolicy[bg.key]) || bg.basePct;
      const g = bc.groups[bg.id];
      const reqPct = g ? g.requiredPct : bg.basePct;
      const ratio = Math.round(((curVal * bc.execMult) / Math.max(8, reqPct)) * 100);
      const col = ratio < 96 ? '#dc2626' : ratio >= 100 ? '#059669' : '#d97706';
      const fillW = Math.min(100, Math.round((curVal / Math.max(1, reqPct * 1.25)) * 100));
      return `
        <div style="border:1px solid ${ratio < 96 ? '#fca5a5' : '#e2e8f0'}; border-radius:0.42rem; padding:0.5rem 0.6rem; margin-bottom:0.48rem; background:#f8fafc;">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:0.4rem;">
            <strong style="font-size:0.86rem;">${bg.icon} ${esc(bg.label)}</strong>
            <div style="display:flex; align-items:center; gap:0.28rem;">
              <button type="button" class="btn btn-sm" data-action="adj-draft-budget" data-key="${esc(bg.key)}" data-delta="-2" ${!canEdit ? 'disabled' : ''}>−2%</button>
              <strong style="min-width:2.8rem; text-align:center; font-size:0.95rem; color:${col};">${curVal}%</strong>
              <button type="button" class="btn btn-sm" data-action="adj-draft-budget" data-key="${esc(bg.key)}" data-delta="2" ${!canEdit ? 'disabled' : ''}>＋2%</button>
            </div>
          </div>
          <div class="progress-track" style="height:0.36rem; margin:0.3rem 0;">
            <div class="progress-fill" style="width:${fillW}%; background:${col};"></div>
            <div style="position:absolute; top:0; bottom:0; left:80%; width:2px; background:#0f172a;"></div>
          </div>
          <div style="display:flex; justify-content:space-between; font-size:0.75rem; color:#64748b;">
            <span>現行承認 ${approvedVal}% ／ 必要目安 ${reqPct}%</span>
            <strong style="color:${col};">${ratio < 96 ? `💸予算不足(${ratio}%)` : `充足見込 ${ratio}%`}</strong>
          </div>
        </div>
      `;
    }).join('');

    const partyRowsHtml = ev.partyVotes
      .map((pv) => {
        const def = Parliament.PARTY_MAP[pv.id];
        const rider = Parliament.PARTY_RIDERS && Parliament.PARTY_RIDERS[pv.id];
        const reasonPills = pv.reasons
          .map((r) => `<span class="mini-pill ${r.v > 0 ? 'good' : 'danger'}">${esc(r.label)} ${r.v > 0 ? '+' : ''}${r.v}</span>`)
          .join(' ');
        const canLobby = canEdit && pv.lobbyBonus < 32 && org.reorgPoints >= Parliament.LOBBY_COST;
        const canRider = canEdit && rider && !pv.riderAccepted && org.reorgPoints >= rider.cost;
        const votePillClass = pv.isBorderline ? 'warn' : pv.support ? 'good' : 'danger';
        const votePillText = pv.isBorderline
          ? `⚖️ 接戦 (${pv.score}±4)`
          : pv.support
          ? `⭕ 賛成 (${pv.score})`
          : `❌ 反対 (${pv.score})`;
        return `
          <div class="party-row" style="border-left-color:${pv.color};" data-tip="${esc(def ? def.focusDesc : '')}">
            <div class="party-row-top">
              <div>
                <span>${pv.icon}</span>
                <strong>${esc(pv.name)}</strong>
                <span class="mini-pill">${pv.seats}${esc(parl.unitLabel)}</span>
                <span class="mini-pill" style="background:#eef2ff; color:#3730a3;">${esc(pv.shortTag)}</span>
              </div>
              <div style="display:flex; align-items:center; gap:0.28rem; flex-wrap:wrap;">
                <span class="mini-pill ${votePillClass}" title="${pv.isBorderline ? '採決時の議場ムード（±4）で賛否が揺れる接戦ゾーンです。スコア55以上で確実可決！' : ''}">${votePillText}</span>
                ${rider ? `<button type="button" class="btn btn-sm ${pv.riderAccepted ? 'btn-primary' : ''}" data-action="accept-party-rider" data-party-id="${esc(pv.id)}" ${!canRider ? 'disabled' : ''} title="付帯要求「${esc(rider.label)}」を受け入れて予算案を調整し、この会派に+14の合意ボーナスを得ます（${rider.cost}Pt）">${pv.riderAccepted ? '✅ 付帯合意済' : `📜 ${esc(rider.label)}(${rider.cost}Pt)`}</button>` : ''}
                <button type="button" class="btn btn-sm" data-action="lobby-party" data-party-id="${esc(pv.id)}" ${!canLobby ? 'disabled' : ''} title="行革${Parliament.LOBBY_COST}Ptで今会期の賛成傾向を+16します">🤝 根回し(${Parliament.LOBBY_COST}Pt)</button>
              </div>
            </div>
            ${reasonPills ? `<div style="display:flex; flex-wrap:wrap; gap:0.22rem; margin-top:0.28rem;">${reasonPills}</div>` : ''}
          </div>
        `;
      })
      .join('');

    const projBal = ev.projectedFin.balance || 0;
    const projPR = ev.projectedFin.personnelRatioPct || 18;
    const electionRows = (parl.electionHistory || [])
      .map((h) => `<div style="font-size:0.8rem; padding:0.22rem 0; border-bottom:1px dashed #e2e8f0;"><strong>${h.year}年${h.month}月</strong>：${esc(h.summary)}</div>`)
      .join('');

    return `
      <div class="parl-topbar">
        <div style="display:flex; align-items:center; gap:0.5rem; flex-wrap:wrap;">
          <strong style="font-size:1rem;">🏛️ ${esc(org.name)} ${esc(parl.assemblyName)}</strong>
          ${statusBadge}
        </div>
        <div style="display:flex; align-items:center; gap:0.4rem; flex-wrap:wrap; font-size:0.82rem;">
          <span class="mini-pill">定数 ${parl.totalSeats}${esc(parl.unitLabel)}（過半数 ${ev.majority}）</span>
          <span class="mini-pill purple">🗳️ 次回改選 ${parl.nextElectionYear}年${parl.nextElectionMonth}月</span>
        </div>
      </div>

      <div class="hint-text">各政党・会派は重視する予算が異なります。事業費を削ると「人はいるが金がない」予算制約がかかり、増やしすぎると赤字で財政規律派が反対します。毎年3月末までに過半数で予算を成立させてください。</div>

      <div class="parl-layout">
        <div class="parl-card">
          <strong style="font-size:0.9rem; display:block; margin-bottom:0.45rem;">📝 予算案編成（歳入に対する事業費配分）</strong>
          ${draftRowsHtml}

          <div style="display:grid; grid-template-columns:1fr 1fr; gap:0.4rem; margin:0.55rem 0; font-size:0.8rem;">
            <div style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:0.35rem; padding:0.36rem 0.5rem;">
              <div style="color:#64748b; font-size:0.74rem;">予算案の月次収支見込</div>
              <strong style="color:${projBal >= 0 ? '#059669' : '#dc2626'};">${projBal >= 0 ? '+' : ''}${esc(Data.formatMoney(projBal))}/月</strong>
            </div>
            <div style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:0.35rem; padding:0.36rem 0.5rem;">
              <div style="color:#64748b; font-size:0.74rem;">人件費率 ／ 事業費計</div>
              <strong style="color:${projPR > 22 ? '#dc2626' : '#0f172a'};">${projPR}% ／ 計${ev.totalProjPct}%</strong>
            </div>
          </div>

          <button type="button" class="btn ${ev.passed ? 'btn-primary' : 'btn-danger'}" style="width:100%; padding:0.5rem;" data-action="submit-budget-vote" ${!canEdit ? 'disabled' : ''}>
            🗳️ ${esc(parl.assemblyName)}で予算案を採決（賛成 ${ev.yesSeats} ／ 過半数 ${ev.majority}）
          </button>
        </div>

        <div class="parl-card">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:0.25rem;">
            <strong style="font-size:0.9rem;">🪑 議席構成 ＆ 賛否見込み</strong>
            <span style="font-size:0.78rem; color:#64748b;">保有 ⚡${org.reorgPoints}Pt</span>
          </div>
          ${Parliament.renderParliamentArcSvg(parl, ev)}
          <div class="parl-scroll" style="max-height:20rem; overflow-y:auto; margin-top:0.4rem;">
            ${partyRowsHtml}
          </div>
          <details class="game-details">
            <summary><span>🗳️ 選挙・改選履歴</span><span style="font-size:0.74rem; color:#64748b;">${(parl.electionHistory || []).length}件</span></summary>
            <div class="game-details-body">${electionRows || '履歴なし'}</div>
          </details>
        </div>
      </div>
    `;
  }

  // ====== [4] 需要・時事分析ウィンドウ（ゲーム風17タイル ＋ 所掌細目 ＋ 予算制約 ＋ 折りたたみ内訳） ======

  Panes.renderParliamentWindowBody = renderParliamentWindowBody;
})();
