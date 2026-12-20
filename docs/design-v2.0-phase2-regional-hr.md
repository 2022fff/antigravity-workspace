# 『庁舎の系譜』v2.0.0 Phase 2 設計仕様書（リアル規模地方機関網・本庁/出先分離＆主管課リンク・ハイブリッド人事）

作成日: 2026-12-20  
対象計画: `docs/plan-v2.0-grand-overhaul.md`（§2.3, §2.5, §3 Phase 2）

---

## 1. リアル規模の地方機関網（初期生成＆マップ配置）
- **実装箇所**: `src/gov-org-sim/js/models-map.js`（`INITIAL_REGIONAL_ARCHETYPES`, `GeoMap.seedInitialRegionalNetwork`）、`src/gov-org-sim/js/simulation.js`（`createNewGameState`, `computeMonthlyFinance`）
- **初期拠点数ターゲット**:
  - **省庁（ministry）**: 18拠点（地方整備局・地方厚生局・地方農政局・地方環境事務所・国税局・地方運輸局・財務局・労働局 等、仕様15〜25拠点）
  - **県庁（prefecture）**: 17拠点（既存の `中央保健所`・`中央福祉事務所`・`中央土木事務所` を保持しつつ、県税事務所・地域振興局・児童相談所・農林水産事務所・教育事務所・流域下水道事務所 等を追加、仕様15〜25拠点）
  - **市役所（municipality）**: 11拠点（既存の `福祉事務所`・`保健所`・`土木事務所` を保持しつつ、支所・市民センター・地域包括支援センター・市税事務所・環境センター・消防出張所・上下水道営業所 等を追加、仕様10〜15拠点）
  - **公社（agency）**: 7拠点（地域営業所・住宅管理センター・整備事業所 等、仕様6〜10拠点）
- **配置バランス**:
  - 約38%を本庁所在地、残りを近隣の中核ゾーンへ自動配置し、最外縁の地区は初日未カバーのまま残すことで地図上の出先拡充ゲーム性を維持。
  - 各新設拠点は定員3名・初期配属2名（欠員1）で開始し、1クリック補充や優先度運用を初日から体験可能。
  - 初期地方機関網生成後に `personnelBudgetUnitScale`・`initialStaffCount` を再正規化し、本庁外拠点の施設維持費係数（`regionalOfficeOverhead`）を `0.00035`・基礎 `deptFactor` を `0.079` へ適正化。

---

## 2. 組織図の本庁／地方機関エリア分離 ＆ 主管課リンク・地図直接操作
- **データ・指揮統率モデル**:
  - `models.js`: `inferSupervisorUnitId` / `getSupervisedRegionalOffices` / `setUnitSupervisorAction` を追加。全地方機関に `supervisorUnitId`（本庁の主管課・部）を保持。
  - `simulation.js`: `recalculateOrg` にて本庁主管課の `commandMult`（主管課55%＋現地45%の加重合成）と `mgrFatigueShield` を所管地方機関およびその傘下へ伝播し、`supervisorCommandPct` に記録（セーブ時は派生キャッシュとして除外）。
- **組織図UI（`ui.js` / `css/style.css`）**:
  - 左ツリーを **`🏛️ 本庁（内部部局）`** と **`📍 地方機関（出先機関・N拠点）`** へ分離し、フィルター切替（`すべて` / `🏛️ 本庁` / `📍 地方機関`）を追加。
  - 地方機関カードにクリック可能な **`🔗主管:〇〇課`** チップ、本庁主管課カードに **`📍出先N`** チップを表示。
  - 右ドシエで主管課 `<select>` 変更・`🏛️ 主管課へ` ジャンプ・`🗺️ 地図表示`、および本庁側での **所管地方機関一覧** を双方向接続。
- **地図ドシエ直接操作（`ui-map.js`）**:
  - `#map-dossier-panel` の担当地方機関行から直接 **`⚡補充`**・**優先度切替（`🔴最優先`/`⚪標準`/`🔵抑制`）**・**`🛠️改編`**・**主管課 `<select>` 変更**・主管課ジャンプを実行可能。

---

## 3. 意図尊重×ストレスフリーのハイブリッド人事システム
- **部署ごとの配属制御（`models.js` / `ui.js` / `main.js`）**:
  - 各部署に `staffPriority`（`'high' | 'normal' | 'low'`）・`preferredJobType`・`staffLocked` を追加し、`setUnitHrPrefsAction` で永続化（旧セーブ互換は `migrateLoadedState` で自動補完）。
  - `autoAssignStaffAction` を刷新し、`lockedUnit` および `unit.staffLocked` を厳守、優先度順（`high` +95 / `normal` 0 / `low` -75）で充足、`preferredJobType` に +32 適性ボーナスを付与。
  - **`⚡ 1クリック適正補充`（`quickReinforceUnitAction`）**: 待機職員および非ロック余剰部署から適性スコア最高の職員を欠員分だけ1クリック異動。
- **幹部手動＋一般職員マクロ自動配置モード（`org.automation.macroGeneralAutoAssign`）**:
  - `👥 人事`（異動ボード上部）および `⚙️ 政策` の双方からトグル切替可能。
  - ON時は毎月の月次処理（`processMonthlyOrg`）で **`generalOnly: true`** の自動配置を実行し、**5級以上の幹部・管理職は一切自動異動させず手動任命を尊重しつつ、1〜4級の一般職員のみロック＆優先度厳守で自動最適維持**する。
