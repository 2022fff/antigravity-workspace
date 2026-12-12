# 作業引き継ぎメモ (HANDOVER.md)

最終更新日: 2026-12-12

## 現在のステータス
- **役所組織運営ゲーム『庁舎の系譜』v0.3（没入・リアル行政進化版）** の設計・実装・Windows実行ファイル（`src/gov-org-sim/庁舎の系譜.exe`）ビルドおよびプレイ中セーブデータ（`saves/autosave.json`）のGitHub同期を完了。
- 別PCでは `git pull` 後、`src/gov-org-sim/庁舎の系譜.exe` をダブルクリックするだけで専用ウィンドウが立ち上がり、`saves/autosave.json` から前回の続きを自動復元してプレイ可能。

## 完了したこと（関連ファイルパス付き）
- **企画設計書・操作ガイドの整備**:
  - `docs/game-design.md`（v0.3全体仕様・公会計モデル・管理職配置ルール・ロードマップ）
  - `docs/how-to-play.md`（右クリック操作・マルチウィンドウ・命名法則・一括改編等の遊び方ガイド）
- **Windows実行ファイル（デスクトップ起動＆ローカル直接保存ランチャー）**:
  - `src/launcher/Program.cs`、`src/launcher/build-exe.bat`
  - `src/gov-org-sim/庁舎の系譜.exe`（Windows標準 `.NET Framework 4.x` で動作、ローカル `saves/` 読み書きAPI内蔵）
- **ゲーム本体（v0.1 → v0.2 → v0.3 の段階的構築・改良）**:
  - `src/gov-org-sim/index.html`、`src/gov-org-sim/css/style.css`
  - `src/gov-org-sim/js/data.js`（4機関テンプレート［省庁・都道府県・市町村・公社］、1係4〜6名編成、3種の命名法則テンプレート、16行政分野と各号形式の事務分掌、ふりがな・ローマ字付き姓名・115校超の学歴・採用試験区分データ）
  - `src/gov-org-sim/js/models.js`（親子制限なしの自由階層改編、新設・改称・移管・2分割・統合・廃止、一括組織改編［係→班等］、10級職制＆独自職名創設、管理職の部課厳格配置ロジック）
  - `src/gov-org-sim/js/simulation.js`（兆円・千億円規模の公会計＆公共事業費配分、管理職統率ブースト、項目別オートメーション、時代推移・時事イベント進行エンジン）
  - `src/gov-org-sim/js/charts.js`（性質別歳出円グラフ、部局別人員・人件費棒グラフ、1〜10級ピラミッド・職種・採用区分グラフ、長期推移折れ線グラフ）
  - `src/gov-org-sim/js/main.js`、`src/gov-org-sim/js/ui.js`（非ブロッキング・マルチウィンドウUI、右クリックメニュー、部署の「生き物感」実態・分掌・沿革パネル、職員の名刺表示、ホバー解説ツールチップ）
- **セーブデータ同期**:
  - `saves/autosave.json`（別PC引き継ぎ時に `.exe` 起動で自動読込）

## 重要な決定事項・前提
- 特別な開発環境（Node.jsやPython等）がない別PCでもそのまま遊べるよう、Windows標準環境のみで動く `庁舎の系譜.exe` ＋ バニラHTML/CSS/JS構成を維持する。
- 万が一別PCで `Program.cs` を改修して再ビルドする場合は、`src/launcher/build-exe.bat`（Windows標準 `csc.exe` を使用）を実行するだけで再生成できる。
- チャット履歴は各PCローカル保持のため、仕様変更やフィードバック対応時は必ず `docs/` と本 `HANDOVER.md` を更新してコミット＆プッシュする。

## 次回やるべきタスク
1. 別PCでリポジトリを最新化（`git pull`）し、`src/gov-org-sim/庁舎の系譜.exe` を起動して動作・セーブデータ引き継ぎを確認する
2. 実際にプレイしながら出てきた追加要望やバランス調整、次期新機能（議会・首長・組合イベント、複数省庁・複数自治体の同時展開、出向人事や庁舎設備など）を検討・実装する
