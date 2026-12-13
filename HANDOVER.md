# 作業引き継ぎメモ (HANDOVER.md)

最終更新日: 2026-12-12

## 現在のステータス
- **役所組織運営ゲーム『庁舎の系譜』v1.3.0** を実装・公開（`v1.2.0` に加え、福祉名称是正・改編前後シームレス対照D&D編集・連続追加区分保持・中間管理課の職種適性修正・一般行政職比率適正化・機関別専門職細分化カスタマイズ・職種/級指定＆試験倍率/人気度/競合定員割れ付き採用試験システムの7項目を反映）。
- 常設回帰テスト `tests/run_all.js`（全10セクション・80項目）に **全項目合格（0 failures）** し、`origin/main` へプッシュ済み。
- ※ `src/launcher/Program.cs` にセキュリティ＆安定化修正（パストラバーサル厳密化・20MB制限・アトミック保存・65秒ハートビート）を反映済みのため、Windows実機で **`src/launcher/build-exe.bat`** を1回実行すると `src/gov-org-sim/庁舎の系譜.exe` にも最新版ランチャーが反映されます（Web本体は既存 `.exe` からも即座に `v1.3.0` で動作します）。

## 完了したこと（関連ファイルパス付き）
- **v1.3.0 改善（ユーザー要望7件への対応）**:
  - `src/gov-org-sim/js/data.js`・`src/gov-org-sim/js/jurisdiction.js`
    - 福祉分野（`elder_welfare`）を **`社会福祉・生活支援`（略称：`社会福祉`・アイコン `🤝`）** へ改称し、生活保護・母子/生活困窮・障害・介護を包含
    - 細分化専門職カタログ（`SPECIALIST_JOB_CATALOG`：`tax_spec` / `legal_spec` / `civil_eng` / `arch_eng` / `agri_eng` / `env_eng` / `health_nurse` / `doctor_vet` / `social_worker` / `childcare_psych` / `it`）と機関階層別プリセット（`DEFAULT_ORG_JOB_PRESETS`）を追加
  - `src/gov-org-sim/js/models-recruit.js`（新規）・`src/gov-org-sim/js/simulation.js`・`src/gov-org-sim/js/ui.js`・`src/gov-org-sim/js/charts.js`
    - 機関別専門職体系カスタマイズ（系統ごとの細分化/統合/設置なし切替・個別ON/OFF・独自専門職新設）を実装（`🎖️ 職制` → **`🧪 専門職の細分化・有無`** タブ）
    - **採用試験・募集計画・採用市場エンジン** を実装（職種×採用区分×初任1〜4級の枠編集、給与・福利・残業・広報PR・他機関＆民間企業との競合による **機関人気度・予想試験倍率・高倍率厳選ボーナス・1.0倍未満の採用定員割れ**、4月1日入庁反映＆結果レポート）
  - `src/gov-org-sim/js/models.js`
    - 初期職員の職種比率を **一般行政職 約62〜75% 主体** へ適正化
    - 所掌未選択の中間管理部署でも傘下係・部署名・親部局名から有効所掌を自動推定する `getEffectiveUnitDomains`・`getJobDomainMatchLevel` を導入し、税務課へ土木職が入る等の畑違い配置を −95 点ペナルティで根絶
  - `src/gov-org-sim/js/ui-org-editor.js`・`src/gov-org-sim/js/models-reorg.js`・`src/gov-org-sim/js/ui-reorg.js`・`src/gov-org-sim/js/main.js`
    - 組織構造エディタの標準画面を **改編前（左） ⇄ 改編後（右） シームレス対照D&D編集ワークベンチ** へ統合（右側予想図でのホイール＆端自動スクロールD&D、新設予定部署の0Pt設置先変更、`➕`設置先選択・`🗑️`廃止・`↩️`取消、**⚡ クイック連続新設バー**）
    - 連続追加時に選んだ区分（例：`課`）と定員を `lastCreateUnitType` / `lastCreateQuota` に保持し、毎回「係」へ戻る問題を解消
- **v1.2.0 改善（ユーザー要望4件への対応）**:
  - `src/gov-org-sim/js/main.js`・`src/gov-org-sim/js/ui-org-editor.js`・`src/gov-org-sim/css/style.css`
    - 組織構造エディタのドラッグ＆ドロップをHTML5 `draggable` から **カスタムPointer/Mouse D&D** へ刷新し、**ドラッグ中のマウスホイールスクロール**・**上下端 `requestAnimationFrame` 自動スクロール**・操作プレビュー付きゴーストカード・`Esc`中断に対応
  - `src/gov-org-sim/js/models-reorg.js`・`src/gov-org-sim/js/ui-org-editor.js`・`src/gov-org-sim/js/ui-reorg.js`・`src/gov-org-sim/js/ui.js`
    - **`buildProjectedPreviewTree(org)`** と **`🪞 改編前 ⇄ 改編後 予想対照比較`** 画面を実装（現行組織図と予約改編発令後の予想図を左右2列並列表示、新設/廃止/移管元/移管先/分割/改定の色分けタグ・増減サマリー・変更箇所のみ表示フィルター）
  - `src/gov-org-sim/js/models.js`・`src/gov-org-sim/js/simulation.js`・`src/gov-org-sim/js/ui.js`
    - 部・課・所・首長層の直属管理職定員を3名へ拡充し初期配置も管理職3名＋実働係4〜7名フル配置へ増強（市役所 451/451名開始）
    - 組織図・構造エディタに **`👔直属X/Y (計A/B)`** と **筆頭管理職／空席警告バッジ**（`⚠管理職不在(-12%)`）を表示し、管理職充足による傘下疲労軽減シールド（最大−12%）と空席時の疲労悪化を導入
  - `src/gov-org-sim/js/simulation.js`
    - 放置時に残務爆発・赤字拡大・全庁定員割れが起きていた原因を根本修正（4→5級昇任を管理職空席数で上限管理／自動新卒採用を実働係の欠員数ベースで算出／残務蓄積を充足率90%未満から＆上限キャップ設定／疲労閾値適正化）
- **v1.1.0 改善（ユーザー要望7件への対応）**:
  - `src/gov-org-sim/js/ui.js`・`src/gov-org-sim/js/ui-reorg.js`・`src/gov-org-sim/js/main.js`
    - 移管先ピッカーに **課・室・所・事務所単位の第2段フィルター（`vtpDivFilter`）** を追加し、改編ウィンドウ（`780x720`）＆ピッカーリストを大型化
    - 分割＋移管時に移管先やフィルターを変えても入力内容・係名が消えない **分割フォームドラフト保持（`captureReorgFormDraft` / `splitFormDraft`）** を実装
    - 組織図右パネルに目立つ **`📦 所属移管`** ボタンを追加し、右クリック・タブの「上位組織へ移管」文言を実態に合わせて「別の部課へ移管 / 所属移管」へ修正
    - 新規採用予定数・職員給与水準・福利厚生制度を「⚙️ 政策」→「👥 人事」ウィンドウの **`💴 採用・給与・福利厚生`** タブへ移設し、「⚙️ 政策」を自動化・改革スケジュールへ整理
  - `src/gov-org-sim/js/ui-org-editor.js`（新規）・`src/gov-org-sim/js/models-enterprise.js`・`src/gov-org-sim/css/style.css`
    - ドラッグ＆ドロップで **所属移管（中央ドロップ）** と **建制順任意並べ替え（兄弟の上端/下端ドロップ・`reorderUnitToPositionAction`）** が行える専用ウィンドウ **`🧭 組織構造エディタ`** を新設
  - `src/gov-org-sim/js/models.js`・`src/gov-org-sim/js/ui.js`
    - 課・所・部・局など傘下を持つ中間部署へ **`getUnitSubtreeFulfillment`** による集計充足率％バッジ（`📊 平均XX% ⚠最低YY%`）を常時表示（課まで折りたたんだ状態でも不足が一目瞭然）
  - `src/gov-org-sim/js/data.js`
    - 初期配置テンプレートをリアル化：市役所に **福祉事務所（4係）・保健所（4係）・土木事務所（4係）**、県庁に **中央保健所（3係）・中央福祉事務所（3係）・中央土木事務所（5係）** を配置
- **v1.0.0 Phase 3（ゲームループ完成・危機・政治ドラマ・時代考証）**:
  - `src/gov-org-sim/js/campaigns.js`（新規）・`src/gov-org-sim/js/ui-awards.js`（新規）
    - 定期改選時の **4年任期評価（S〜Dランク・スコア内訳・コメント・ボーナスPt）** と **8種の実績マイルストーン**、`🏆 任期・実績` ウィンドウを実装
    - **不信任決議・強制改選**（不満85%超30日継続で解散・行革Pt -20）および **財政再生団体指定**（基金赤字が年間予算15%超で給与上限95%・福利水準1・緊急採用停止・事業費緊縮、黒字回復で解除）を実装
    - 初回起動時の **3ステップ・オンボーディングバー**（自動チェック＆自動非表示）を実装
  - `src/gov-org-sim/js/parliament.js`・`src/gov-org-sim/js/ui-parliament.js`
    - 政党別 **付帯要求（2Ptで条件反映＋合意ボーナス+14）** と接戦会派（スコア46〜54）の **±4議場ムード揺らぎ** を実装
    - 予算制約の基準比率を昭和（28/22/19）〜現代（21/29/19）で時代自動補間化（1965年 `easy` 初日の誤制約もゼロ化）
  - `src/gov-org-sim/js/data.js`・`src/gov-org-sim/js/jurisdiction.js`・`src/gov-org-sim/js/ui-juris.js`・`src/gov-org-sim/js/simulation.js`
    - 1965年（昭和）・1995年（平成）開始時の時代考証部署名ローカライズ（`電子計算室`・`公害対策係` 等）と、現代制度細目（マイナンバー・介護保険・自治体DX等）の年代解禁＆1月1日通知を実装
- **v0.9.0 Phase 2（モジュール分割・描画最適化・IndexedDB・Launcher堅牢化）**:
  - `models.js` を5ファイル（`models.js` + `models-reorg.js` / `models-enterprise.js` / `models-fiscal.js` / `models-proposals.js`）、`ui.js` を6ファイル（`ui.js` + `ui-reorg.js` / `ui-juris.js` / `ui-parliament.js` / `ui-demand.js` / `ui-awards.js`）へ分割
  - `renderChrome` の2〜4段目にHTML差分キャッシュを導入し、無変化tickでのDOM再生成を完全排除
  - `src/gov-org-sim/js/main.js` に `IndexedDB`（`gov_org_sim_db`）優先保存＋`localStorage` フォールバックを実装
  - `src/launcher/Program.cs` のパストラバーサル末尾区切りチェック・20MB制限（413）・`.tmp` アトミック保存＋ロック・スレッドセーフな65秒ハートビート監視を実装
- **v0.8.1 Phase 1（経済エクスプロイト修正・AI/初期バランス修正・IME＆バグ一掃・常設テスト）**:
  - `docs/review-v0.8-director-critique.md`（外部批評レポート保存）、`tests/run_all.js`（常設テスト新設）
  - 公営企業の需要ベース収益化＆対象部局制限（12Pt＋議会過半数）、会計年度任用職員の法定福利費＆ノウハウ希薄化＆赤字時任用禁止、年度判定バグ・AI暫定予算スパイラル・AIスナップショット肥大化・孤児臨任・連鎖取消漏れ・IME検索破壊・古い表記の一掃、セーブ時キャッシュ除外を実装
- **v0.8 改善（ユーザー要望7点への対応）**:
  - `src/gov-org-sim/js/data.js`
    - 不自然な部署名（`地域産業プラザ所`→`地域産業支援センター`、`監査事務局課`→`監査総務課` 等）を修正し、`公営企業局` 区分と `ENTERPRISE_KINDS`、県庁の `県営企業局`・市役所の `上下水道局`（公営企業）を追加
  - `src/gov-org-sim/js/models.js`、`src/gov-org-sim/js/simulation.js`、`src/gov-org-sim/js/charts.js`
    - 建制順変更（`sortOrder`・`reorderUnitAction`）、地方公営企業（特別会計・料金水準調整・黒字繰出/赤字補填・一般会計予算制約対象外、`renderEnterprisesHtml`）を実装
    - 会計年度任用職員を実名・所属部署・第1号(パート29h：報酬48%/出力65%)/第2号(フル38.75h：報酬72%/出力90%)の実在職員へ刷新し、年度継続再任用（`autoFiscalRenew`）を追加
    - `generateReorgProposals` を課の2分割・事務所新設・移管・統合・分散庶務・1号/2号任用など多彩化
  - `src/gov-org-sim/js/ui.js`、`src/gov-org-sim/js/main.js`、`src/gov-org-sim/css/style.css`、`src/gov-org-sim/index.html`
    - 改編提案キャッシュによる提案名と登録名の一致修正、時間進行中の需要算出内訳開閉保持（`demandBreakdownOpen`）、所掌細目ボックス・タイルの固定最小高さによる画面揺れ防止、組織図の会計年度任用職員実名表示・建制順ボタン・右クリック建制順・公営企業タブを実装
  - `docs/design-v0.8-enterprise-fiscal-protocol.md`（新規）、`docs/game-design.md`、`docs/how-to-play.md` をv0.8へ更新
- **v0.7 改善（ユーザー要望7点への対応）**:
  - `src/gov-org-sim/js/jurisdiction.js`、`src/gov-org-sim/js/ui.js`、`src/gov-org-sim/js/main.js`
    - 所掌業務の細項目を68項目→**133項目**（17分野×7〜8細目）へ大幅拡充し、所掌マップに検索枠＆カテゴリ絞込バーを追加
  - `src/gov-org-sim/js/models.js`、`src/gov-org-sim/js/simulation.js`、`src/gov-org-sim/js/parliament.js`、`src/gov-org-sim/js/ui.js`
    - 2分割時のB側を別の課・部・新設予定部署へ直接移管できる `parentIdB`＆ピッカーを追加
    - 行革Ptを定例改編向けに約半減（係新設4Pt・編集2Pt・分割5Pt等、初期80/上限150、月次基本+7Pt）し、臨時即時発令は+100%割増に調整
    - 現状診断＆おすすめ改編案自動提案エンジン `generateReorgProposals` と **`💡 現状提案`** タブを実装
    - 繁忙期向け **会計年度任用職員（定員外・3月末満了・0Pt）** と **自動任用／自動解除（`autoFiscalHire`）** を実装（需要・人事・政策・予算グラフへ統合）
  - `src/gov-org-sim/js/data.js`、`src/gov-org-sim/js/models.js`、`src/gov-org-sim/js/simulation.js`
    - 開始時ランダム要素（機関名プール・部局/係名バリエーション・特命室や分散庶務の構造ゆらぎ）と、AI組織改編の重複ゼロ命名 `generateUniqueUnitName` を実装
  - `docs/design-v0.7-fiscal-proposals-random.md`（新規）、`docs/game-design.md`、`docs/how-to-play.md` をv0.7へ更新
- **v0.6 改善（ユーザー要望5点への対応）**:
  - `src/gov-org-sim/js/ui.js`
    - 所掌・権限マップ等でクリック時にスクロールが先頭に戻る不具合を修正（`.juris-matrix-wrap` ほか全内部スクロール領域の `scrollTop`/`scrollLeft` を保持）
    - 連鎖改編UI（組織図への `🆕新設予定` 表示・改編案一覧の `➕ 傘下に新設` ボタン）、`🏛️ 議会・予算・選挙` ウィンドウ（半円議席図・政党別賛否・根回し・選挙履歴）、需要タイル/内訳の `💸予算` 制約表示・`📎 庶務体制` バッジを実装
  - `src/gov-org-sim/js/models.js`
    - `create` / `split` の事前採番（`plannedId`/`plannedIdB`）、`getProjectedUnits` 系ヘルパー、予定部署の下への連続予約＆移管、親案取消時の依存子案連動取消＆Pt全額返還を実装
  - `src/gov-org-sim/js/data.js`、`src/gov-org-sim/js/jurisdiction.js`
    - 17番目の行政分野 `general_affairs`（庶務・契約・経理）および4細目（計68細目）と各機関初期テンプレートの庶務・契約係を追加
  - `src/gov-org-sim/js/parliament.js`（新規）、`src/gov-org-sim/js/simulation.js`、`src/gov-org-sim/js/charts.js`、`src/gov-org-sim/js/main.js`、`src/gov-org-sim/css/style.css`、`src/gov-org-sim/index.html`
    - 機関別議会（国会/県議会/市議会/理事会）・5政党/会派・予算案編成＆過半数採決・暫定予算（−12%）・定期選挙（4年/2年）を実装
    - 予算制約（必要事業費 vs 承認配分による処理力上限・DX効率化抑制）と、庶務・契約・経理の集中管理（+18%）vs 部課分散（現場+7%）vs ボトルネックを実装
  - `docs/design-v0.6-parliament-affairs.md`（新規）、`docs/game-design.md`、`docs/how-to-play.md` をv0.6へ更新
- **v0.5 改善（難易度・64業務細目の所掌と業務移管・権限/関係・すっきりゲームUI）**:
  - `src/gov-org-sim/js/jurisdiction.js`（新規）
    - 16分野×4業務細目（計64）と初期所掌・所掌可能範囲・業務量・権限値を定義
    - 難易度3種（`easy`/`normal`/`hard`）の地域特性キャリブレーション、権限👑による歳入・交渉影響力ボーナス、機関間関係🤝、合意スコア算出、財源付き/なし移管、上位機関の法令義務付け（強行）、AIからの協議依頼を実装
  - `src/gov-org-sim/js/simulation.js`、`src/gov-org-sim/js/models.js`、`src/gov-org-sim/js/charts.js`
    - 所掌業務量と地域特性を需要計算へ統合、事業費差分・交付金受払・権限歳入補正を公会計収支・予算チャートへ反映、4月1日の定期機構改革で業務移管を一斉発令
  - `src/gov-org-sim/js/ui.js`、`src/gov-org-sim/js/main.js`、`src/gov-org-sim/js/data.js`、`src/gov-org-sim/css/style.css`、`src/gov-org-sim/index.html`
    - 新ウィンドウ「🗺️ 所掌・権限マップ」（16分野×4機関マトリクス、合意スコアゲージ、財源トグル、協議依頼インボックス）を追加
    - ヘッダーKPIのアイコンチップ化（👑権限含む）、需要ウィンドウの16分野タイル化＋所掌細目＋折りたたみ内訳、新規開始画面の難易度選択、`💬 解説` トグル（長い文章を既定非表示）を実装
  - `docs/design-v0.5-jurisdiction.md`（新規）、`docs/game-design.md`、`docs/how-to-play.md` をv0.5へ更新
- **v0.4 改善（ユーザー要望5件への対応）**:
  - `src/gov-org-sim/js/ui.js`、`src/gov-org-sim/js/main.js`
    - 時事イベント中に速度変更できない不具合を修正（ヘッダーDOMを毎tick再生成していたのを差分更新化／全ウィンドウの毎tick二重フル再描画を解消）。キーボード速度切替（0/1/2/3・4/Space）を追加
  - `src/gov-org-sim/js/simulation.js`
    - 時事イベントの自然発生を「同時1件・前回発生から240日＆収束から90日以上・日次0.45%」に抑制（試算 約0.67回/年）
    - 行革Ptの月次回復 `computeMonthlyReorgPointGain`、4月1日（任意で10月1日も）の予約改編一斉発令、分野別の需要・処理力内訳 `org.domainBreakdowns` を追加
  - `src/gov-org-sim/js/models.js`
    - 行革Pt（初期60・上限120）、改編コスト `calcReorgCost`、予約キュー `queueReorgPlanAction` / `cancelReorgPlanAction` / `executePendingReorgsAction`（臨時発令は+50%Pt）
  - `src/gov-org-sim/js/ui.js`、`src/gov-org-sim/css/style.css`
    - 改編案キュー表示・行革Pt/改編案KPI・組織図の改編予定バッジ・需要行クリックで開く算出内訳パネル
  - `docs/game-design.md`、`docs/how-to-play.md` をv0.4へ更新
- **v0.3.1 改善（27型WQHD最適化 ＆ 時事イベントの現実的な需要変化）**:
  - `src/gov-org-sim/css/style.css`、`src/gov-org-sim/js/ui.js`、`src/gov-org-sim/js/charts.js`、`src/gov-org-sim/js/main.js`
    - 全UI・チャートを `rem` 相対サイズへ統一し、1850px以上 / 2300px以上（WQHD）で基準文字サイズを自動最適化
    - ヘッダー右上に **`A- / 100% / A+`** 表示倍率切替（80%〜140%、`localStorage` 保存）を追加
    - WQHD向け **「📐 ワイド3列」** 整列モード（組織図44%・需要28%・予算統計28%のフル高さ並列）を新設し、広画面起動時の自動適用およびウィンドウリサイズ・最大化時の自動再整列に対応
    - `src/launcher/Program.cs` の初期起動サイズを `Screen.PrimaryScreen.WorkingArea` の90%ベースへ更新
  - `src/gov-org-sim/js/data.js`、`src/gov-org-sim/js/simulation.js`、`src/gov-org-sim/js/ui.js`
    - 時事イベントのピーク倍率を現実的な行政負荷水準（危機系+45〜+65%、制度・構造系+38〜+48%）へ適正化
    - 3種の波形プロファイル（突発危機型 `acute`／流行波型 `wave`／段階進行型 `gradual`）による **立ち上がり期 ↗ → ピーク期 ━ → 収束期 ↘** の滑らかな需要推移を実装
    - 複数イベント重複時の加算上限キャップ（最大+80%）、季節性（豪雨・春の窓口混雑）、時代転換時の2年間線形補間、日次需要変動の最大幅制限（±3.5%/日）を導入
    - 需要・時事ウィンドウにイベントフェーズバッジ・現在負荷%・経過バー・分野別トレンド表示を追加
- **企画設計書・操作ガイドの整備**:
  - `docs/game-design.md`、`docs/how-to-play.md`（v0.3.1対応へ更新済み）
- **Windows実行ファイル（デスクトップ起動＆ローカル直接保存ランチャー）**:
  - `src/launcher/Program.cs`、`src/launcher/build-exe.bat`、`src/gov-org-sim/庁舎の系譜.exe`
- **セーブデータ同期**:
  - `saves/autosave.json`（後方互換性・読込動作確認済み）

## 重要な決定事項・前提
- 特別な開発環境（Node.jsやPython等）がない別PCでもそのまま遊べるよう、Windows標準環境のみで動く `庁舎の系譜.exe` ＋ バニラHTML/CSS/JS構成を維持する。
- `Program.cs` を更新した場合の `.exe` 再ビルドはWindows PC上で `src/launcher/build-exe.bat`（Windows標準 `csc.exe`）を実行して行う。
- チャット履歴は各PCローカル保持のため、仕様変更やフィードバック対応時は必ず `docs/` と本 `HANDOVER.md` を更新してコミット＆自動プッシュする（ユーザーより今後の自動プッシュ承認済み）。

## 次回やるべきタスク
1. Windows実機で `src/launcher/build-exe.bat` を実行し、セキュリティ＆安定化対応済みの `src/launcher/Program.cs` を `src/gov-org-sim/庁舎の系譜.exe` へ反映する（Web本体は既存 `.exe` からも v1.0.0 で起動可能）。
2. 実機プレイで v1.0.0 の新要素（`🏆 任期・実績` のS〜D評価と実績8種、議会の付帯要求＆接戦揺らぎ、不信任＆財政再生団体危機、1965年昭和開始の時代考証ネーミング＆年代解禁、初回3ステップガイド）のプレイ感を確認する。
3. 機能追加や調整時は `node tests/run_all.js` を必ず実行して全回帰テスト合格を確認する。

