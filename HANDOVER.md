# 作業引き継ぎメモ (HANDOVER.md)

最終更新日: 2026-12-12

## 現在のステータス
- **役所組織運営ゲーム『庁舎の系譜』v0.3.1（27型WQHD最適化・リアル需要波形版）** の改修・ブラウザ（2560×1440）表示検証・数値シミュレーション検証まで完了。
- Web本体（HTML/CSS/JS）の変更は既存 `src/gov-org-sim/庁舎の系譜.exe` 起動時にも即座に反映される（`src/launcher/Program.cs` の初期起動ウィンドウサイズ自動計算も更新済みのため、必要に応じWindows環境で `src/launcher/build-exe.bat` を実行すると初期ウィンドウサイズもWQHD向けに拡大される）。

## 完了したこと（関連ファイルパス付き）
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
1. Windows実機の27型WQHDモニターで表示感・文字倍率・ワイド3列整列・時事イベント推移を確認する（必要に応じて `src/launcher/build-exe.bat` で `.exe` 再ビルド）
2. 実際にプレイしながら出てきた追加要望やバランス調整、次期新機能（議会・首長・組合イベント、複数省庁・複数自治体の同時展開、出向人事や庁舎設備など）を検討・実装する
