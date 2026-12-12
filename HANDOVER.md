# 作業引き継ぎメモ (HANDOVER.md)

最終更新日: 2026-12-12

## 現在のステータス
- **役所組織運営ゲーム『庁舎の系譜』v0.5（所掌・権限移譲・難易度・すっきりUI版）** を実装。全JSの構文チェック・Node.jsによる43項目の自動検証（64細目整合・3難易度バランス・財源付き/なし移管・4月発令・権限/交付金/財政連動・上位強行・AI協議依頼・全12ウィンドウ描画・旧v0.3.0セーブ互換）にすべて合格。
- ※ ブラウザ画面での目視検証は、検証用ブラウザサブエージェントのクォータ上限のため未実施。Windows実機（またはブラウザ）でプレイしながら見た目・バランスを確認すること。
- Web本体（HTML/CSS/JS）の変更は既存 `src/gov-org-sim/庁舎の系譜.exe` 起動時にも即座に反映される（`src/launcher/Program.cs` の初期起動ウィンドウサイズ自動計算も更新済みのため、必要に応じWindows環境で `src/launcher/build-exe.bat` を実行すると初期ウィンドウサイズもWQHD向けに拡大される）。

## 完了したこと（関連ファイルパス付き）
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
- チャット履歴は各PCローカル保持のため、仕様変更やフィードバック対応時は必ず `docs/` と本 `HANDOVER.md` を更新してコミット＆プッシュする。

## 次回やるべきタスク
0. v0.5の画面確認（難易度別の開始感・所掌マップの移管操作・16分野タイルUI・解説トグル・イベント中の速度変更）と、移管コスト・合意スコア・権限効果のバランス調整
1. Windows実機の27型WQHDモニターで表示感・文字倍率・ワイド3列整列・時事イベント推移を確認する（必要に応じて `src/launcher/build-exe.bat` で `.exe` 再ビルド）
2. 実際にプレイしながら出てきた追加要望やバランス調整、次期新機能（議会・首長・組合イベント、複数省庁・複数自治体の同時展開、出向人事や庁舎設備など）を検討・実装する
