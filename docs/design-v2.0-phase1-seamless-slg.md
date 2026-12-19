# 『庁舎の系譜』v2.0.0 Phase 1 設計仕様書
# ― PC `.exe` 専用化・地図主役 現代SLGレイアウト刷新・1枚の連続空間シームレスLOD地図＆他自治体比較 ―

作成日: 2026-12-19  
対象計画: `docs/plan-v2.0-grand-overhaul.md` Phase 1

---

## 1. Phase 1 のゴールと設計方針

v1.5 以前の「14枚の浮遊ウィンドウが画面を埋め尽くすデスクトップOS風UI」および「国土全図・県域図・市町村域図が別タブで完全に分断された地図」を刷新し、以下の3本柱を実装した。

1. **PC `.exe` 専用デスクトップアプリへの一本化**
   - 実行対象を [`src/gov-org-sim/庁舎の系譜.exe`](../src/gov-org-sim/庁舎の系譜.exe)（Windows標準環境・`/api/saves` による `saves/` 直接保存・最大20MB・アトミック書込）に一本化。
   - 狭画面・モバイル妥協や「Webブラウザ直開き版」前提の設計・文言を整理し、PC大画面（`1280×720`〜`2560×1440` WQHD）と **60fps HiDPI Canvas 2D 描画**を正式採用。
2. **地図主役の現代グランドストラテジーSLGレイアウト刷新**
   - 全面シームレス行政地図（`#seamless-map-host`）を常時稼働のメインステージに配置。
   - **上部2段スリムHUD**（1段目：タイトル `v2.0.0`・時代・日時/進行速度・文字倍率/保存/新規、2段目：機関タブ・AI切替・7KPIチップ＋緊急アラート）。
   - **左6カテゴリ縦ナビゲーションレール**（`#slg-nav-rail`：`🗺️ 地図` / `🏛️ 組織` / `📊 需要` / `⚖️ 財政` / `👥 人事` / `📜 記録`、ショートカット `M/O/D/B/H/A`＋未カバー数・改編案数・議会アラート等のライブバッジ）。
   - **スライドイン統合ワークスペースドロワー**（`#slg-drawer`：カテゴリ内サブタブ切替・標準/ワイド幅切替・`Esc` で即地図復帰）および **中央モーダル**（`#slg-modal-root`：職員カード・ローカル保存/読込・新規スタート・操作ガイド）。
   - 既存 `UI.openWindow(app, type)` および `#body-win_<type>` との完全後方互換を維持。
3. **1枚の連続空間シームレスLOD地図（全国→全県市町村→自市地区）＆他県・他市町村比較**
   - `GeoMap.ensureSeamlessWorld(state)` により、単一の連続国土ポリゴンを隙間なく3階層に入れ子分割（決定論的シード生成・セーブ時は `_seamless` / `_seamlessSig` を除外して肥大化0バイト）：
     - **Level 0 (`national`, zoom `< 2.15`)**：全国 16〜20 都道府県
     - **Level 1 (`prefecture`, `2.15 <= zoom < 6.5`)**：全 16〜20 都道府県すべてを各 6〜10 市町村（全国計 約 110〜160 市町村）へ Voronoi 分割＋Lloyd 緩和（他県の市町村人口合計は親県人口と完全一致）
     - **Level 2 (`municipality`, zoom `>= 6.5`)**：プレイヤー市町村のポリゴン内を 6〜9 地区へ 1:1 分割
   - 全3階層に T字接合頂点（`insertTJunctions`）を挿入し、同一シードの `organicizeWorldPolygon` で有機的フラクタル境界を生成するため、県境・市町村境・地区境が1ピクセルもズレずに完全一致する。
   - **他県・他市町村の比較ドシエ**：自県以外の都道府県・市町村をクリックすると、右サイドドシエ（`#map-dossier-panel`）に **`📊 自県／自市町村との比較`** カード（人口規模比バー・高齢化率差・災害リスク差・推定年間歳出規模・管内市町村一覧・ズーム移動）を表示。

---

## 2. 主な変更ファイルと実装内容

| ファイル | 変更概要 |
|---|---|
| `src/gov-org-sim/js/models-map.js` | `ensureSeamlessWorld`, `subdivideConvexPolyVoronoi`, `insertTJunctions`, `organicizeWorldPolygon`, `getSeamlessLodForZoom`, `hitTestSeamlessWorld`, `getCameraTargetFor`, `buildComparisonMetrics` を追加 |
| `src/gov-org-sim/js/ui-map.js` | HiDPI Canvas 2D シームレスLOD地図エンジン（`GovSim.SeamlessMap`：カーソル中心ホイールズーム `0.95x〜18.0x`・ドラッグパン・ダブルクリック拡大・滑らかなカメラグライド `flyTo`・斜線ハッチング・幹線道路・拠点ピン・震源リング）、上部フローティングHUD、下部KPI＆凡例バー、右サイド地域＆他自治体比較ドシエを実装 |
| `src/gov-org-sim/index.html` | `v2.0.0` タイトル、`#slg-nav-rail`、`#map-viewport-stage`（`#seamless-map-host` + `#slg-drawer`）、`#slg-modal-root` の現代SLG骨格へ刷新 |
| `src/gov-org-sim/js/ui.js` | 6カテゴリ統合ドロワー＆中央モーダル管理（`NAV_CATEGORIES`, `openNavCategory`, `closeDrawer`, `closeModal`）、上部2段スリムHUD、PC `.exe` ローカル保存モーダル表記、v2.0 操作ガイド、`UI.renderAll` での `SeamlessMap.syncState` 連動を実装 |
| `src/gov-org-sim/css/style.css` | `v2.0.0` PC大画面・WQHD向けダークネイビーHUD・左ナビレール・ガラスモーフィズム地図HUD＆右ドシエ・他自治体比較カード・スライドインドロワー・中央モーダルスタイルを追加 |
| `src/gov-org-sim/js/main.js` | `serializeStateForSave` での `_seamless` / `_seamlessSig` キャッシュ除外、`nav-select`/`drawer-*`/`modal-close` ハンドラ、機関切替時のカメラ自動 `flyTo`、地図主役の起動フロー、`A` ホットキー追加 |
| `src/gov-org-sim/js/simulation.js` | `state.version` を `'2.0.0'` へ更新 |

---

## 3. 検証結果

- **単体地図テスト（`tests/unit_map.js`）**: 89/89 PASS（既存3階層データ契約・人口保存・50シード耐性・`< 35 KB` セーブ容量すべて維持）
- **常設回帰テスト（`tests/run_all.js`）**: 全13セクション（Section 13 新設）100% PASS（シームレス3階層生成・他県人口厳密保存・LOD切替・他市町村比較・6カテゴリドロワー＆モーダル・`_seamless` キャッシュ除外・5年セーブ `1,752 KB < 2,400 KB`・旧 `saves/autosave.json` 移行）
- **4階層 E2E テスト（`tests/e2e/run_e2e.js --tier all`）**: **57/57 PASS**（Tier 1: 21/21, Tier 2: 20/20, Tier 3: 9/9, Tier 4 Real Playwright Chromium: 7/7、デスクトップ `1440×900` & WQHD `2560×1440`、ホイールズーム自動LOD遷移、他市町村クリック比較、全6ドロワー操作、コンソール／ページエラー 0 件、実画面スクリーンショット目視確認済み）
