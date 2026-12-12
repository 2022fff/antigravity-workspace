(function () {
  'use strict';

  const GovSim = (window.GovSim = window.GovSim || {});
  const Data = GovSim.Data;
  const Models = GovSim.Models;
  const Parliament = GovSim.Parliament;
  const Campaigns = GovSim.Campaigns;
  const UI = GovSim.UI;
  const { esc } = UI;
  const Panes = (GovSim.UIPanes = GovSim.UIPanes || {});

  function rankColor(rank) {
    if (rank === 'S') return '#f59e0b';
    if (rank === 'A') return '#10b981';
    if (rank === 'B') return '#3b82f6';
    if (rank === 'C') return '#f97316';
    return '#dc2626';
  }

  function renderAwardsWindowBody(state, org) {
    if (!Campaigns) return '<div class="empty-msg">任期評価モジュールが未読込です。</div>';
    const crisis = Campaigns.ensureCampaignState(state, org);
    const live = Campaigns.computeTermScore(state, org);
    const parl = Parliament ? Parliament.ensureParliamentState(state, org) : { nextElectionYear: state.date.year + 4, termYears: 4 };
    const unlockedMap = {};
    (org.achievements || []).forEach((a) => {
      unlockedMap[a.id] = a;
    });
    const unlockedCount = Object.keys(unlockedMap).length;
    const totalAch = Campaigns.ACHIEVEMENT_DEFS.length;

    const crisisBanner = crisis.fiscalReconstruction
      ? `<div class="notice-banner" style="background:#fef2f2; border-color:#ef4444; color:#991b1b; margin-bottom:0.55rem;">
           <strong>🚨 財政再生団体指定中（${esc(crisis.fiscalReconSince || '')}〜）</strong>：基金がプラスに回復するまで給与上限95%・福利水準1・緊急正規採用停止が適用されます。
         </div>`
      : crisis.highDissatDays >= 10
      ? `<div class="notice-banner" style="background:#fff7ed; border-color:#f97316; color:#9a3412; margin-bottom:0.55rem;">
           <strong>⚠️ 不信任決議警戒（不満度85%超 ${crisis.highDissatDays}/30日）</strong>：30日継続すると強制改選・行革Pt -20となります！
         </div>`
      : `<div class="notice-banner" style="background:#f0fdf4; border-color:#86efac; color:#166534; margin-bottom:0.55rem;">
           <strong>✅ 行政統治は安定圏内</strong>（連続黒字: ${crisis.consecutiveSurplusMonths || 0}か月 ／ 不信任回数: ${crisis.noConfidenceCount || 0}回）
         </div>`;

    const evalCards = (org.termEvaluations || []).length === 0
      ? '<div class="empty-msg" style="padding:0.75rem;">まだ任期満了の評価履歴がありません。次の改選（' + parl.nextElectionYear + '年4月）で最初のS〜D評価が確定します。</div>'
      : org.termEvaluations.map((ev) => `
          <div class="card" style="padding:0.55rem 0.7rem; margin-bottom:0.45rem; border-left:4px solid ${rankColor(ev.rank)};">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:0.5rem;">
              <div style="display:flex; align-items:center; gap:0.5rem;">
                <span style="display:inline-flex; align-items:center; justify-content:center; width:2rem; height:2rem; border-radius:8px; background:${rankColor(ev.rank)}; color:#fff; font-weight:900; font-size:1.1rem;">${esc(ev.rank)}</span>
                <div>
                  <div style="font-weight:800; font-size:0.9rem;">第${ev.termNo}期（${ev.year}年${ev.month}月）― ${esc(ev.title)}</div>
                  <div style="font-size:0.78rem; color:#475569;">総合 ${ev.total}点（充足${ev.avgFulfill}% / 不満${ev.dissat}% / 権限${ev.powerDelta >= 0 ? '+' : ''}${ev.powerDelta} / 基金${esc(Data.formatMoney(ev.fund || 0))}）</div>
                </div>
              </div>
            </div>
            <div style="font-size:0.8rem; color:#334155; margin-top:0.35rem;">${esc(ev.comment)}</div>
          </div>
        `).join('');

    const achHtml = Campaigns.ACHIEVEMENT_DEFS.map((def) => {
      const hit = unlockedMap[def.id];
      return `
        <div class="card" style="padding:0.5rem 0.65rem; background:${hit ? '#fefce8' : '#f8fafc'}; border-color:${hit ? '#facc15' : '#e2e8f0'}; opacity:${hit ? '1' : '0.68'};">
          <div style="display:flex; align-items:center; gap:0.45rem;">
            <span style="font-size:1.25rem;">${hit ? def.icon : '🔒'}</span>
            <div style="min-width:0;">
              <div style="font-weight:800; font-size:0.84rem; color:${hit ? '#854d0e' : '#475569'};">
                ${esc(def.title)} ${hit ? `<span style="font-size:0.72rem; font-weight:600; color:#a16207;">(${esc(hit.dateStr)})</span>` : ''}
              </div>
              <div style="font-size:0.75rem; color:#64748b;">${esc(def.desc)}</div>
            </div>
          </div>
        </div>
      `;
    }).join('');

    return `
      ${crisisBanner}

      <div class="card" style="padding:0.7rem 0.85rem; margin-bottom:0.65rem; background:linear-gradient(135deg,#f8fafc,#eef2ff);">
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:0.6rem;">
          <div style="display:flex; align-items:center; gap:0.7rem;">
            <div style="width:3rem; height:3rem; border-radius:12px; background:${rankColor(live.rank)}; color:#fff; display:flex; align-items:center; justify-content:center; font-size:1.6rem; font-weight:900;">
              ${esc(live.rank)}
            </div>
            <div>
              <div style="font-size:0.76rem; color:#64748b; font-weight:700;">現在の任期予想評価（次回査定：${parl.nextElectionYear}年4月）</div>
              <div style="font-size:1rem; font-weight:800; color:#0f172a;">${live.total}点 ― ${esc(live.title)}</div>
              <div style="font-size:0.78rem; color:#475569;">${esc(live.comment)}</div>
            </div>
          </div>
          <div style="display:flex; gap:0.4rem; flex-wrap:wrap; font-size:0.78rem;">
            <span class="tag-pill">充足 ${live.breakdown.fulfillScore}/35</span>
            <span class="tag-pill">信任 ${live.breakdown.trustScore}/25</span>
            <span class="tag-pill">財政 ${live.breakdown.fiscalScore}/25</span>
            <span class="tag-pill">統治 ${live.breakdown.govScore}/15</span>
          </div>
        </div>
      </div>

      <div class="panel-grid-2" style="gap:0.7rem; align-items:start;">
        <div>
          <div class="section-heading" style="margin-bottom:0.4rem;">📜 任期評価履歴（S〜Dランク）</div>
          ${evalCards}
        </div>
        <div>
          <div class="section-heading" style="margin-bottom:0.4rem;">🏅 実績マイルストーン（${unlockedCount}/${totalAch} 達成）</div>
          <div style="display:grid; grid-template-columns:1fr; gap:0.4rem;">
            ${achHtml}
          </div>
        </div>
      </div>
    `;
  }

  Panes.renderAwardsWindowBody = renderAwardsWindowBody;
})();
