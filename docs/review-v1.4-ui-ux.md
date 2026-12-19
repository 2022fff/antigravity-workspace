# 『庁舎の系譜 v1.4.0』UI/UX・実装コードレビュー

* **対象プロジェクト:** 庁舎の系譜 ― 行政組織運営シミュレーション v1.4.0（`src/gov-org-sim/`）

* **ジャンル / プラットフォーム:** 行政組織運営シミュレーション / PC（JavaScript / HTML / CSS）

* **レビュー観点:** 情報優先度・視認性 / 操作性・フロー / フィードバック・手触り / アクセシビリティ・エッジケース / UIアーキテクチャ・パフォーマンス

## 1. 全体評価（サマリー）

### 良い点（維持すべき設計）

* **上部バーのDOM骨格再利用と差分更新（`js/ui.js`: `ensureChromeSkeleton` / `renderChrome`）**
  速度切替ボタンや日付表示を毎ティック `innerHTML` で作り直さず、`_lastHtml` 比較で変更時のみ更新しているため、高倍速時でもクリックイベントの取りこぼしを防げている。

* **バックグラウンドティックの再描画スロットリングとIME保護（`js/ui.js`: `renderSingleWindow` L2338-2365、`js/main.js`: L2270-2338）**
  入力フォームにフォーカスがある間は再描画をスキップし、重いウィンドウは月初・5日ごとに間引く設計、さらに日本語IMEの `compositionstart` / `compositionend` ガードとデバウンスは、WebベースSLGとして非常に堅実な実装。

* **解像度連動スケーリングと `tabular-nums` の徹底（`css/style.css`: L31-48, L133, L1171）**
  WQHD（2560x1440）環境を想定した `--base-font-size` のブレイクポイントと `rem` ベース設計、および数値の横ブレを防ぐ `font-variant-numeric: tabular-nums` の適用はシミュレーションゲームとして適切。

### 最優先で改善すべきボトルネック（3点）

1. **情報アーキテクチャの崩壊（上部5段バー＋14個の並列ランチャー＋ラベルなしKPI）**
   `js/ui.js` の `ensureChromeSkeleton` / `renderChrome` により、画面上部だけで5段（ヘッダー・機関切替・KPI・ドック・オンボーディング）を占有しているうえ、14個のウィンドウボタンが階層化されず横一列に並び、KPIチップもアイコン＋数値のみのため「どこに何があり、今何が問題なのか」が一目で把握できない。

2. **地図の表現力不足と操作性の制約（直線ボロノイ多角形＋パン/ホイールズーム不可）**
   `js/models-map.js` の `relaxAndBuildCells` で生成した直線辺の凸多角形をそのまま `js/ui-map.js` の `<polygon>` で描画しているため、海の中に亀の甲羅が浮いたような幾何学図形に見えている。地形・河川・道路などの地理的文脈がなく、ドラッグ移動やホイールズームにも対応していない。

3. **`innerHTML` 全置換によるUI構造の限界と `main.js` の密結合**
   `js/ui.js` の `renderSingleWindow`（L2412）が毎回ウィンドウ内DOMを全破棄して再構築しているため、アニメーションや手触り（Juice）を入れにくく、スクロール位置やフォーカスを手動復元するパッチ処理が増殖している。また `js/main.js` の `switch (action)` が1,100行超に肥大化している。

## 2. 詳細レビュー（優先度順：高 / 中 / 低）

### 【優先度：高】1. 上部クロームの情報過多・ドック14並列・KPIラベル欠如

* **該当箇所:** `src/gov-org-sim/js/ui.js`（`ensureChromeSkeleton` L583-636、`renderChrome` L730-838）、`src/gov-org-sim/css/style.css`（`.kpi-status-row` L240、`.kpi-chip` L1161）

* **課題:**

  * KPIチップが `😠 10.5%` `👑 111` `💼 19.2%` のようにアイコンと数値のみで構成されており、ホバー（`data-tip`）するまで指標の意味が判別できない。プレイヤーの認知負荷が極めて高い。

  * ウィンドウランチャー（`#chrome-dock-launchers`）に14個のボタンがフラットに並んでおり、`組織図`・`構造編集`・`改編案`・`一括改編` といった同一目的（組織改編）の機能が散らばっている。

  * 上部固定バーが4〜5段重なり、PC画面でもプレイ領域の縦幅を圧迫している。

* **改善案:**

  * **KPIチップに短い2〜3文字ラベルを常時併記**し、重要度が高い指標（財政・住民不満・行政充足率）を視覚的に強調する。

  * **ドックを4〜5の業務ドメインにグルーピング**（例：`組織`〔組織図/構造編集/改編案/一括改編〕、`地域・所掌`〔地図/所掌・権限/需要・時事〕、`財政・議会`〔議会・予算/予算・統計〕、`人事・制度`〔人事/職制/政策〕、`記録`〔改編史/任期・実績〕）し、タブまたはドロップダウン/サイドバー化する。

  * 1段目と2段目（機関切替）を統合するか、機関切替をコンパクトなドロップダウン＋バッジにして垂直スペースを1段分回収する。

* **修正コード例:**

```
// js/ui.js (renderChrome 内 kpiHtml の抜粋改善)
const kpiHtml = `
  <div class="kpi-chip kpi-primary" data-tip="${esc(tips.kpi_budget)} 年間予算規模: ${esc(Data.formatMoney(annualScale))}">
    <span class="kpi-chip-icon">💰</span>
    <span class="kpi-chip-label">基金</span>
    <strong>${esc(Data.formatMoney(org.finance.fund))}</strong>
    <span class="kpi-delta ${bal >= 0 ? 'val-good' : 'val-bad'}">${bal >= 0 ? '▲' : '▼'}${esc(Data.formatMoney(Math.abs(bal)))}</span>
  </div>
  <div class="kpi-chip ${org.dissatisfaction >= 48 ? 'kpi-alert' : ''}" data-tip="${esc(tips.kpi_dissat)}">
    <span class="kpi-chip-icon">😠</span>
    <span class="kpi-chip-label">不満</span>
    <strong class="${org.dissatisfaction < 22 ? 'val-good' : org.dissatisfaction < 48 ? 'val-warn' : 'val-bad'}">${org.dissatisfaction.toFixed(1)}%</strong>
  </div>
  <div class="kpi-chip" data-tip="${esc(tips.kpi_fulfillment)}">
    <span class="kpi-chip-icon">📊</span>
    <span class="kpi-chip-label">充足</span>
    <strong class="${avgFulfill >= 95 ? 'val-good' : avgFulfill >= 80 ? 'val-warn' : 'val-bad'}">${avgFulfill}%</strong>
    ${shortageDomains > 0 ? `<span class="val-bad">不足${shortageDomains}</span>` : ''}
  </div>
  <!-- 権限・行革Pt・人件費率も同様に kpi-chip-label を付与 -->
`;

```

```
/* css/style.css */
.kpi-chip-label {
  font-size: 0.74rem;
  color: #94a3b8;
  font-weight: 600;
  margin-right: 0.1rem;
}
.kpi-chip.kpi-alert {
  border-color: rgba(248, 113, 113, 0.85);
  background: rgba(127, 29, 29, 0.45);
}

```

### 【優先度：高】2. 地図が幾何学的・単調でリアルさがない（描画表現・構図・操作性）

* **該当箇所:** `src/gov-org-sim/js/models-map.js`（`relaxAndBuildCells` L359-372、`generateOrganicSites` L710-777、`snapAndCleanPolygons` L467）、`src/gov-org-sim/js/ui-map.js`（`computeZoomViewBox` L104-117、`renderMapWindowBody` L215-313, L527-547）

* **課題:**

  * `computeVoronoiCells`＋2回のロイド緩和で生成された直線エッジの多角形をそのまま `<polygon>` 描画しているため、自治体境界や海岸線が定規で引いたような六角形クラスターに見えてしまう。

  * `generateOrganicSites` で `rx=245, ry=178` に配置し周囲を海サイトで囲んでいるため、800×560 の水色矩形の中央に陸地が小さくポツンと浮き、余白の海が多すぎる。

  * データ上は `terrain`（山間部・盆地・沿岸平野など）や `adj`（隣接関係）を持っているにもかかわらず、等高線・山岳表現・幹線道路・河川・周辺県シルエットなどの地理レイヤーが一切描画されていない。

  * ズームが `＋`/`－` ボタンの段階切替のみで、選択中地域を中心に固定されるため、PCの地図UIとして標準的な**ホイールズーム・ドラッグパン**ができない。

* **改善案:**

  1. **共有エッジ単位のフラクタル細分化（Midpoint Displacement）:** `models-map.js` のポリゴン確定後、2頂点 `(p1, p2)` の共有エッジごとにシード付き乱数で2〜3段階の中点変位を加える。共有エッジは両ゾーンで同じ変位系列を使うことで隙間（ギャップ）ゼロのまま自然な海岸線・市町村界を生成できる。

  2. **地理レイヤーの追加:** `ui-map.js` のSVG内に、①陸地全体のドロップシャドウ＋浅瀬の海岸線リング（`<filter>` / 太めの半透明ストローク）、②`adj` グラフに基づく本庁からの幹線道路（破線・細線）、③`terrain === 'mountain'` への等高線/山アイコン表現、④県域図での周辺県シルエット（半透明グレー）を追加する。

  3. **オートフィット `viewBox`＋ドラッグパン＆ホイールズーム:** 全ポリゴンのバウンディングボックスから初期 `viewBox` を算出して余白の海を適正化し、`wheel` / `pointerdown`〜`pointermove` で滑らかにパン・ズームできるようにする。

* **修正コード例:**

```
// js/models-map.js に追加：共有エッジの隙間を防ぎつつ有機的な境界線を生成するユーティリティ
function jitterSharedEdge(p1, p2, seed, depth, roughness) {
  // 頂点ペアの順序に依存しない正規化キーで両隣接ポリゴンの形状を完全一致させる
  const swapped = p1[0] > p2[0] || (p1[0] === p2[0] && p1[1] > p2[1]);
  const a = swapped ? p2 : p1;
  const b = swapped ? p1 : p2;
  const edgeHash = Math.abs(
    Math.imul(Math.round(a[0] * 10), 73856093) ^
    Math.imul(Math.round(a[1] * 10), 19349663) ^
    Math.imul(Math.round(b[0] * 10), 83492791) ^
    seed
  );
  const localRng = createPRNG(edgeHash || 1);

  function subdivide(ptA, ptB, d, amp) {
    if (d <= 0) return [ptA];
    const mx = (ptA[0] + ptB[0]) * 0.5;
    const my = (ptA[1] + ptB[1]) * 0.5;
    const dx = ptB[0] - ptA[0];
    const dy = ptB[1] - ptA[1];
    const len = Math.hypot(dx, dy);
    if (len < 12) return [ptA];
    const nx = -dy / len;
    const ny = dx / len;
    const offset = (localRng() - 0.5) * 2 * len * amp;
    const mid = [mx + nx * offset, my + ny * offset];
    return subdivide(ptA, mid, d - 1, amp * 0.55)
      .concat(subdivide(mid, ptB, d - 1, amp * 0.55));
  }

  const pts = subdivide(a, b, depth, roughness).concat([b]);
  return swapped ? pts.reverse() : pts;
}

```

```
<!-- js/ui-map.js: SVG <defs> に海岸線の立体感（ドロップシャドウ＋浅瀬）と幹線道路レイヤーを追加 -->
<defs>
  <filter id="geo-land-shadow" x="-10%" y="-10%" width="120%" height="120%">
    <feDropShadow dx="0" dy="3" stdDeviation="4" flood-color="#0369a1" flood-opacity="0.22" />
  </filter>
  <pattern id="geo-hatch-uncovered" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
    <line x1="0" y1="0" x2="0" y2="6" stroke="rgba(185,28,28,0.45)" stroke-width="2" />
  </pattern>
</defs>
<g class="map-polygons" filter="url(#geo-land-shadow)">${polygonsSvg}</g>
<g class="map-roads" style="pointer-events:none;">${roadsSvg}</g>

```

### 【優先度：高】3. 破壊的操作の確認ダイアログ欠如（誤操作リスク）

* **該当箇所:** `src/gov-org-sim/js/main.js`（`case 'map-regenerate'` L1632-1665、`action === 'start-newgame-confirm'` L1029-1057、`case 'delete-custom-job'` L2176-2182）

* **課題:**
  コード全体で `confirm` やカスタム確認モーダルが一切使われていない。特に `🎲 再生成` ボタン（`map-regenerate`）は拡大・縮小ボタンのすぐ隣にあり（`ui-map.js` L508-511）、ズーム操作のつもりで誤クリックすると即座にマップが再生成され、配置済みの地方機関の `regionId` が強制再バインドされて元に戻せない。

* **改善案:**
  非同期の軽量カスタム確認モーダル（`UI.confirmDialog({ title, message, confirmText, danger })`）を実装し、地図再生成・新規ゲーム開始（既存進行の上書き）・部署廃止・独自職種削除の直前に必ずワンクッション挟む。さらに `🎲 再生成` ボタンはズームコントロール群から物理的に離して配置する。

* **修正コード例:**

```
// js/main.js: map-regenerate の保護例
case 'map-regenerate': {
  if (!GovSim.GeoMap) break;
  UI.confirmDialog({
    title: '地図を再生成しますか？',
    message: '現在の地形と地域配置が破棄され、設置済み地方機関の所管地域が再割り当てされます。この操作は元に戻せません。',
    confirmText: '再生成する',
    danger: true
  }).then((ok) => {
    if (!ok) return;
    const newSeed = (Date.now() ^ Math.floor(Math.random() * 0x7fffffff)) >>> 0;
    app.state.geoMap = null;
    GovSim.GeoMap.ensureMapState(app.state, newSeed || 123456);
    // ...既存の再バインド・再描画処理
  });
  break;
}

```

### 【優先度：中】4. キーボード操作・Escape挙動・フォーカス可視性の欠如

* **該当箇所:** `src/gov-org-sim/js/main.js`（`keydown` リスナー L2340-2363）、`src/gov-org-sim/css/style.css`（`:focus-visible` 定義が0件）

* **課題:**

  * `Escape` キーが `UI.closeContextMenu()` しか実行せず（L2341-2344）、コンテキストメニューが開いていないときに `Esc` を押しても「最前面ウィンドウを閉じる」「検索ボックスのフォーカスを外す」といったPCゲーム標準のキャンセル操作が機能しない。

  * CSSに `:focus` / `:focus-visible` が1件も定義されていないため、キーボードで `Tab` 移動した際にどのボタンにフォーカスがあるか視認できない。

  * ウィンドウを開くショートカットがなく、14個のドックボタンを毎回マウスで探してクリックする必要がある。

* **改善案:**

  * `Escape` の優先順位を「①コンテキストメニューを閉じる → ②確認モーダルを閉じる → ③D&D中断 → ④最前面のサブウィンドウを閉じる」の順に一貫実装する。

  * よく使うウィンドウに数字キー以外のショートカット（例：`M` 地図、`O` 組織図、`D` 需要・時事、`B` 議会・予算、`H` 人事、`/` 検索フォーカス）を割り当て、ツールチップに `(M)` のように併記する。

  * `css/style.css` に統一された `:focus-visible` リングを追加する。

* **修正コード例:**

```
// js/main.js (L2340 付近の keydown 改善)
document.addEventListener('keydown', (e) => {
  if (e.code === 'Escape') {
    if (document.querySelector('#context-menu-root .context-menu')) {
      UI.closeContextMenu();
      return;
    }
    const focused = UI.uiState.windows.find((w) => w.id === UI.uiState.focusedWinId && !w.minimized);
    if (focused) {
      UI.closeWindow(app, focused.id);
      UI.renderChrome(app);
    }
    return;
  }
  if (!app.state || e.ctrlKey || e.altKey || e.metaKey) return;
  const tag = (e.target && e.target.tagName) || '';
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

  const winHotkeys = { m: 'map', o: 'org', d: 'demand', b: 'parliament', h: 'hr', s: 'stats' };
  const keyLower = e.key.toLowerCase();
  if (winHotkeys[keyLower]) {
    e.preventDefault();
    UI.openWindow(app, winHotkeys[keyLower]);
    UI.renderAll(app, false);
    return;
  }
  // ...既存の Space / 0-4 速度制御
});

```

```
/* css/style.css */
button:focus-visible,
select:focus-visible,
input:focus-visible,
.map-zone-group:focus-visible {
  outline: 2px solid #38bdf8;
  outline-offset: 2px;
}

```

### 【優先度：中】5. 操作フィードバックとアニメーション（Juice）の不足

* **該当箇所:** `src/gov-org-sim/css/style.css`（`@keyframes` が0件、`transition` が5件のみ、`.btn` L777、`.toast-item` L977）、`src/gov-org-sim/js/ui.js`（`showToast` L110-121）

* **課題:**

  * ボタン押下時の沈み込み（`:active`）や、トースト通知のスライドイン演出、重大アラート（財政再生・不信任警戒・未カバー地域）の注意喚起アニメーションが一切ない。

  * 予算採決や人事異動を行っても数値が静かに切り替わるだけで、プレイヤーが「自分の操作が世界に効いた」という手触りを得にくい。

* **改善案:**

  * `.btn:active:not(:disabled)` に `transform: translateY(1px)` を付与し、クリックの物理的な手触りを作る。

  * `.toast-item` にフェード＆スライドインの `@keyframes` を追加する。

  * KPIチップの値が変化した際に一時クラス（`.kpi-flash-up` / `.kpi-flash-down`）を付与して0.6秒間ハイライトさせる。

* **修正コード例:**

```
/* css/style.css に追加 */
@keyframes toast-in {
  from { opacity: 0; transform: translateY(8px) scale(0.98); }
  to   { opacity: 1; transform: translateY(0) scale(1); }
}
@keyframes alert-pulse {
  0%, 100% { box-shadow: 0 0 0 0 rgba(239, 68, 68, 0.45); }
  50%      { box-shadow: 0 0 0 5px rgba(239, 68, 68, 0); }
}

.toast-item {
  animation: toast-in 0.18s ease-out both;
}
.btn:active:not(:disabled),
.speed-btn:active,
.dock-btn:active {
  transform: translateY(1px);
}
.kpi-action-pill.is-urgent {
  animation: alert-pulse 1.8s infinite;
}

```

### 【優先度：中】6. 色覚多様性（色依存）と長文オーバーフロー対策の不足

* **該当箇所:** `src/gov-org-sim/js/ui-map.js`（`getChoroplethColor` L72-95、`renderMapWindowBody` L252-256）、`src/gov-org-sim/css/style.css`（`text-overflow` が3箇所のみ）

* **課題:**

  * 地図の `coverage` / `deficit` レイヤーが緑（`#10b981`）〜黄（`#fbbf24`）〜赤（`#ef4444`）の信号機配色のみで表現されており、赤緑色覚特性を持つプレイヤーには「良好」と「未カバー」の境界が判別しにくい。

  * 独自部署名や長い行政分野名を入力した際、組織図ノードやボタン内の `white-space: nowrap` 要素に `overflow: hidden; text-overflow: ellipsis; max-width` がない箇所が多く、横スクロールやボタン崩れの原因になる。

* **改善案:**

  * 地図の「未カバー」ゾーンには色だけでなく **SVG `<pattern>` による斜線ハッチング**（上記の `#geo-hatch-uncovered`）を重ね、色覚に依存せず問題地域を識別可能にする。

  * 組織図の部署名・ボタンラベルに `min-width: 0; overflow: hidden; text-overflow: ellipsis;` を徹底する。

* **修正コード例:**

```
// js/ui-map.js (polygonsSvg 生成内：未カバー地域に斜線オーバーレイを重ねる)
return `
  <g class="map-zone-group ${isSel ? 'selected' : ''} ${zs.isUncovered ? 'uncovered' : ''}" data-action="map-select-region" data-region-id="${esc(z.id)}" data-tip="${tipAttr}">
    <polygon class="map-zone-poly" points="${esc(z.points)}" fill="${fill}" stroke="${strokeColor}" stroke-width="${strokeWidth}" stroke-linejoin="round" />
    ${zs.isUncovered ? `<polygon points="${esc(z.points)}" fill="url(#geo-hatch-uncovered)" pointer-events="none" />` : ''}
  </g>
`;

```

### 【優先度：低】7. `innerHTML` 全置換アーキテクチャと `main.js` のイベントハンドラ肥大化

* **該当箇所:** `src/gov-org-sim/js/ui.js`（`renderSingleWindow` L2367-2423）、`src/gov-org-sim/js/main.js`（`bindEvents` 内の `switch (action)` L1062-2185、`applySearchInput` L2273-2317）

* **課題:**

  * 検索文字を1文字打つたびにウィンドウ全体の `innerHTML` を丸ごと再生成し、直後に `el.focus()` と `el.setSelectionRange(pos, pos)` で無理やりカーソルを戻している（`main.js` L2276-2316）。またスクロール位置を13個のクラス名リストで手動退避・復元しており（`ui.js` L2370-2389）、新しいスクロール領域を足すたびにバグの温床になる。

  * `main.js` の1つの `switch (action)` に80以上のアクションが詰め込まれており、地図・議会・人事・改編のロジックが1ファイルに密結合している。

* **改善案:**

  * ウィンドウ内の「検索バー／ツールバー」と「動的コンテンツ領域（リスト／SVG）」のDOMを分離し、検索入力時は動的コンテンツ領域のみを書き換える（これにより `focus()` / `setSelectionRange` のハックが不要になる）。

  * `main.js` の巨大 `switch` を機能別ディスパッチテーブル（`ActionHandlers` オブジェクト）へ分割し、`ui-map.js` や `ui-parliament.js` 側で自身のアクションを登録するプラグイン構造にする。

* **修正コード例:**

```
// js/main.js: 巨大 switch をハンドラマップに分割
const ActionHandlers = (GovSim.ActionHandlers = GovSim.ActionHandlers || {});

// 各モジュール（例: js/ui-map.js）で自身のアクションを登録
GovSim.ActionHandlers['map-select-region'] = ({ app, target }) => {
  const rId = target.getAttribute('data-region-id');
  if (!rId) return;
  UI.uiState.mapSelectedRegionId = rId;
  UI.uiState.windows.forEach((w) => {
    if (w.type === 'map') UI.renderSingleWindow(app, w, false);
  });
};

// main.js 側のディスパッチ（数行で完結）
const handler = GovSim.ActionHandlers[action];
if (handler) {
  handler({ app, org, target, event: e });
  return;
}

```

## 3. クイックウィン（最小の工数で効果が高い改善）

| 施策 | 対象ファイル・箇所 | 目安工数 | 期待効果 | 
| ----- | ----- | ----- | ----- | 
| **1. KPIラベル併記＋ドック区切り線追加** | `js/ui.js` (`renderChrome` L744-833) | 約30分 | 各KPIの意味と14個の機能群の分類が一目で判別可能になる | 
| **2. 地図のオートフィット `viewBox`＋ドロップシャドウ＋未カバー斜線** | `js/ui-map.js` (`renderMapWindowBody`) | 1〜2時間 | 海の余白過多を解消し、視認性と色覚バリアフリー・地図の立体感を同時に底上げできる | 
| **3. 破壊的操作の確認ガード＋`Esc`閉じる＋基本アニメーション** | `js/main.js` (`map-regenerate`, `keydown`), `css/style.css` | 約1時間 | 誤クリックによるデータ喪失を防ぎ、PCゲームらしい軽快な手触りを実現できる | 
