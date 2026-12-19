# v1.5.0 設計仕様書：外部UI/UXレビュー全7項目対応（上部クローム刷新・有機的地図＆パン/ズーム・確認モーダル・操作性＆Juice・ActionHandlers分割）

作成日: 2026-12-17  
対象バージョン: 『庁舎の系譜』v1.5.0  
参照レビュー: `docs/review-v1.4-ui-ux.md`

---

## 1. 背景と目的
外部UI/UXレビュー（`docs/review-v1.4-ui-ux.md`）で指摘された優先度「高・中・低」の全7項目を包括的に反映し、情報優先度・地図表現力・誤操作防止・キーボード操作性・アニメーション手触り（Juice）・色覚多様性・保守性を引き上げる。

---

## 2. 実装項目詳細

### 2.1 【優先度：高】上部クロームの情報整理・KPIラベル併記・5分類ドック（`js/ui.js`, `css/style.css`）
- **縦幅圧縮（3段構成）**：従来の「機関切替バー（2段目）」と「KPIバー（3段目）」を `.org-kpi-bar` へ統合し、プレイ領域の縦幅を拡大。
- **KPIチップの短ラベル常時併記**：`基金`（`.kpi-primary` + `▲`/`▼` 月次収支）・`充足`・`不満`・`職員`・`権限`・`行革`・`人件費` の2〜3文字ラベル（`.kpi-chip-label`）を常時表示し、ホバーなしでも意味が一目で判別可能に。
- **異常アラート＆変化フラッシュ**：充足率 80% 未満・不満度 48% 以上を `.kpi-alert` で強調し、値変化時のみ `.kpi-flash-up` / `.kpi-flash-down` を付与（無変化tickでの0回DOM書換ガードは維持）。
- **14個のドックボタンを5業務ドメインへグルーピング**（`.dock-group` / `.dock-group-label`）：
  1. `組織`：組織図 `(O)` / 構造編集 / 改編案 / 一括
  2. `地域`：地図・地域 `(M)` / 需要・時事 `(D)` / 所掌・権限
  3. `財政`：議会・予算 `(B)` / 予算・統計 `(S)`
  4. `人事`：人事 `(H)` / 職制 / 政策
  5. `記録`：改編史 / 任期・実績

### 2.2 【優先度：高】有機的フラクタル地図境界・地理レイヤー・オートフィット＆パン/ホイールズーム（`js/models-map.js`, `js/ui-map.js`, `js/main.js`）
- **共有エッジ単位の決定論的フラクタル細分化（`GeoMap.jitterSharedEdge` / `buildOrganicPolygons`）**：
  - 隣接2ポリゴンで頂点ペアを正規化キー化し、同一シードの中点変位（`depth=2`、海岸線 `roughness=0.145`・内陸境界 `0.085`）を適用。**隣接自治体間の隙間ゼロ**のまま自然な海岸線と自治体界を描画。
  - 描画時に決定論的生成するため、`state.geoMap` セーブJSONの肥大化は **0バイト**（`< 28 KB` を維持し既存 v1.4.0 セーブにも自動適用）。
- **地理レイヤー追加**：
  - 陸地ドロップシャドウ（`<filter id="geo-land-shadow">`）＋ 浅瀬の沿海リング（`.map-coast-halo`）
  - 隣接関係グラフから本庁中心に広がる幹線道路網（`GeoMap.buildTrunkRoads` → `.map-roads`）
  - 山間部・丘陵地の地形シンボル（`.map-terrain`）および県域図での周辺県シルエット（`.map-neighbor-context`）
- **オートフィット `viewBox`（`GeoMap.computeLayerBounds`）**：全ポリゴンのバウンディングボックスからアスペクト比を維持して海の余白を適正化。
- **60fps ドラッグパン＆マウスホイールズーム（`bindMapPanAndZoom` / `Panes.applyLiveMapViewBox`）**：SVG の `viewBox` 属性のみを直接更新し、`innerHTML` 再構築なしで滑らかに操作可能（ドラッグ移動後の誤クリック抑制つき）。

### 2.3 【優先度：高】破壊的操作の確認モーダル＆ `🎲 地形再生成` の物理分離（`index.html`, `js/ui.js`, `js/ui-map.js`, `js/main.js`）
- `#confirm-modal-root` と非同期Promiseベースの確認モーダル `UI.confirmDialog({ title, message, confirmText, cancelText, danger })` を実装。
- 以下の破壊的操作を保護：
  - `map-regenerate`（地図再生成）— さらにボタン自体をズーム群から `.map-toolbar-sep` で物理分離し `.btn-danger-outline` 化
  - `start-newgame-confirm`（進行中ゲーム `totalDays > 0` の上書き時のみ確認）
  - `clear-reorg-plans`（改編案の全取消）
  - `delete-custom-job`（独自専門職区分の削除）

### 2.4 【優先度：中】キーボード操作・`Esc` 階層キャンセル・`:focus-visible`（`js/main.js`, `css/style.css`）
- **`Escape` 優先順位の一貫実装**：①コンテキストメニュー閉 → ②確認モーダル取消 → ③D&D中断 → ④入力欄フォーカス解除 → ⑤最前面ウィンドウ閉。
- **ウィンドウショートカット**：`M`（地図）・`O`（組織図）・`D`（需要・時事）・`B`（議会・予算）・`H`（人事）・`S`（予算・統計）・`/`（検索ボックスへフォーカス）。
- **フォーカス可視化**：`button` / `select` / `input` / `textarea` / `.map-zone-group` / `.unit-node-card` へ統一された `:focus-visible` リングを付与（地図地域は `Tab`＋`Enter`/`Space` で選択可）。

### 2.5 【優先度：中】操作フィードバック＆アニメーション（Juice）（`css/style.css`, `js/ui.js`）
- `.toast-item` の `@keyframes toast-in` スライドイン、危機/暫定予算アラートの `@keyframes alert-pulse` 脈動、KPI増減フラッシュ（`kpi-flash-green` / `kpi-flash-red`）、ボタン押下時の `:active` 沈み込み（`translateY(1px)`）を導入。

### 2.6 【優先度：中】色覚多様性＆長文オーバーフロー対策（`js/ui-map.js`, `css/style.css`）
- 未カバー地域へ色だけでなく **SVG 斜線ハッチング（`<pattern id="geo-hatch-uncovered">`）** を重ね、色覚特性に依存せず問題地域を識別可能に。
- 組織図ノード・機関タブ・地図拠点リストに `min-width: 0; overflow: hidden; text-overflow: ellipsis;` を適用。

### 2.7 【優先度：低】`GovSim.ActionHandlers` プラグイン分割＆部分DOM更新（`js/ui-map.js`, `js/ui.js`, `js/main.js`）
- `main.js` に `GovSim.ActionHandlers` ディスパッチ基盤を導入し、地図関連8アクションを `ui-map.js` 側へ完全分離（`main.js` から約135行を削減）。
- 組織図の検索（`#org-tree-search`）を `UI.updateOrgTreeSearchOnly(app)` による `#org-tree-nodes-root` 部分DOM更新へ移行し、検索入力中のカーソル・フォーカス復元ハックを不要化。
