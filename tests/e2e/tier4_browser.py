#!/usr/bin/env python3
"""Tier 4 Real-World Browser E2E Scenarios (Playwright Chromium — v2.0.0 Seamless SLG)."""

import argparse
import json
import os
import re
import sys

# Ensure sibling pw_runner.py is importable regardless of cwd
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from pw_runner import BrowserSession, run_suite, emit_results  # noqa: E402

STORAGE_KEY = "gov_org_sim_save_v3"
STALE_FISCAL_RE = re.compile(
    r"48%|正職員比72%|72%報酬|報酬72%|65%出力|処理力\s*65%|90%出力|処理力\s*90%"
)


def require_locator(page, selector: str, msg: str, timeout: int = 4500):
    loc = page.locator(selector)
    try:
        loc.first.wait_for(state="visible", timeout=timeout)
    except Exception as exc:
        raise AssertionError(f"{msg} (selector={selector!r} not visible within {timeout}ms)") from exc
    return loc


def open_nav_panel(page, nav_cat: str, tab_type: str = None):
    """Open a v2.0 Left Nav Rail category and optionally switch to a specific sub-tab."""
    nav_btn = require_locator(
        page,
        f'#slg-nav-rail [data-action="nav-select"][data-nav="{nav_cat}"]',
        f"Left Nav button {nav_cat!r} missing",
    )
    # If drawer is already open on this category, don't toggle it closed
    is_open_same = page.evaluate(
        "(cat) => Boolean(window.GovSim && window.GovSim.UI && window.GovSim.UI.uiState.activeNavCategory === cat && window.GovSim.UI.uiState.activeDrawerTab)",
        nav_cat,
    )
    if not is_open_same:
        nav_btn.first.click()
    if nav_cat != "map":
        require_locator(page, "#slg-drawer.open", f"SLG drawer did not open for category {nav_cat!r}")
        if tab_type:
            tab_btn = require_locator(
                page,
                f'#slg-drawer [data-action="drawer-switch-tab"][data-win-type="{tab_type}"]',
                f"Drawer sub-tab {tab_type!r} missing in {nav_cat!r}",
            )
            tab_btn.first.click()
            require_locator(page, f"#body-win_{tab_type}", f"Drawer body #body-win_{tab_type} not visible")


def build_scenarios(session: BrowserSession, repo_root: str, five_year_save_path: str = None):
    def s1_boot_responsive():
        # 1. Desktop 1440x900 clean boot -> Centered NewGame Modal -> Map-First SLG Stage
        with session.open_page(viewport=(1440, 900), dismiss_newgame=False) as h:
            p = h.page
            title = p.title()
            assert "v2.0.0" in title, f"document.title must include v2.0.0, got {title!r}"
            brand = p.locator("#chrome-root .brand-title").first.text_content() or ""
            assert "v2.0.0" in brand, f".brand-title must include v2.0.0, got {brand!r}"

            require_locator(p, "#body-win_newgame", "New Game modal must appear on clean startup")

            fs_desktop = p.evaluate("() => parseFloat(getComputedStyle(document.documentElement).fontSize)")
            assert 12.0 <= fs_desktop <= 15.0, f"1440x900 html font-size expected ~13.5px, got {fs_desktop}px"

            # Start new game via real UI (municipality, normal, full_control)
            p.locator('#ng-diff-grid [data-action="pick-ng-difficulty"][data-difficulty="normal"]').first.click()
            p.locator('#ng-org-grid [data-action="pick-ng-org"][data-tier="municipality"]').first.click()
            p.locator('#newgame-form-box [data-action="pick-ng-mode"][data-mode="full_control"]').first.click()
            p.locator('[data-action="start-newgame-confirm"]').first.click()
            p.wait_for_function("() => !document.getElementById('body-win_newgame')")

            # Map-First SLG stage must be visible & full-bleed with Left Nav Rail + Right Dossier
            canvas = require_locator(p, "#seamless-map-canvas", "Seamless map canvas missing after game start")
            cbox = canvas.first.bounding_box()
            assert cbox and cbox["width"] > 900 and cbox["height"] > 600, f"Map canvas not full-bleed: {cbox}"
            require_locator(p, "#map-floating-hud", "Floating Map HUD missing")
            require_locator(p, "#map-dossier-panel", "Right Region Dossier panel missing")

            # Verify 7 KPI labels & 6 Left Nav Rail categories
            kpi_labels = p.evaluate(
                "() => Array.from(document.querySelectorAll('#chrome-kpi-row .kpi-chip-label')).map(e => e.textContent.trim())"
            )
            for lbl in ("基金", "充足", "不満", "職員", "権限", "行革", "人件費"):
                assert lbl in kpi_labels, f"Missing KPI label {lbl!r} in {kpi_labels}"

            nav_count = p.locator("#slg-nav-rail .slg-nav-btn").count()
            assert nav_count == 6, f"Expected 6 Left Nav Rail categories, got {nav_count}"

            # Exercise all 5 drawer categories + sub-tabs, then Escape back to map
            open_nav_panel(p, "org", "org")
            open_nav_panel(p, "org", "org_editor")
            open_nav_panel(p, "org", "reorg")
            open_nav_panel(p, "demand", "demand")
            open_nav_panel(p, "demand", "juris")
            open_nav_panel(p, "parliament", "parliament")
            open_nav_panel(p, "parliament", "stats")
            open_nav_panel(p, "hr", "hr")
            open_nav_panel(p, "archive", "archive")
            open_nav_panel(p, "archive", "awards")

            # Press Escape -> Drawer closes, returning to clean full-bleed map
            p.keyboard.press("Escape")
            p.wait_for_function("() => !document.getElementById('slg-drawer').classList.contains('open')")

            # Press hotkey 'o' -> opens Org drawer; press 'm' -> returns to Map
            p.keyboard.press("o")
            require_locator(p, "#body-win_org", "Hotkey 'o' must open Org drawer")
            p.keyboard.press("m")
            p.wait_for_function("() => !document.getElementById('slg-drawer').classList.contains('open')")
            h.assert_no_errors("T4-S1 desktop 1440x900")

        # 2. WQHD 2560x1440 responsive scaling + full-bleed canvas + zero horizontal overflow
        with session.open_page(
            viewport=(2560, 1440),
            dismiss_newgame=True,
            tier="municipality",
            mode="full_control",
            difficulty="normal",
        ) as h:
            p = h.page
            fs_wqhd = p.evaluate("() => parseFloat(getComputedStyle(document.documentElement).fontSize)")
            assert 15.5 <= fs_wqhd <= 18.0, f"2560x1440 WQHD html font-size expected ~16.5px, got {fs_wqhd}px"

            canvas = require_locator(p, "#seamless-map-canvas", "Seamless map canvas missing on WQHD")
            box = canvas.first.bounding_box()
            assert box and box["width"] > 2000 and box["height"] > 1100, f"WQHD canvas not full-bleed: {box}"

            # Verify wheel zoom directly updates live camera zoom
            z_before = p.evaluate("() => window.GovSim.SeamlessMap.getCamera().zoom")
            p.mouse.move(box["x"] + box["width"] * 0.42, box["y"] + box["height"] * 0.5)
            p.mouse.wheel(0, -240)
            p.wait_for_timeout(120)
            z_after = p.evaluate("() => window.GovSim.SeamlessMap.getCamera().zoom")
            assert z_after != z_before, f"Wheel zoom must update SeamlessMap camera zoom ({z_before} -> {z_after})"

            overflow = p.evaluate("() => document.documentElement.scrollWidth - window.innerWidth")
            assert overflow <= 2, f"Unexpected horizontal overflow on WQHD: scrollWidth-innerWidth={overflow}px"
            h.assert_no_errors("T4-S1 WQHD 2560x1440")

    def s2_seamless_lod_and_foreign_comparison():
        with session.open_page(
            viewport=(1440, 900),
            dismiss_newgame=True,
            tier="municipality",
            mode="full_control",
            difficulty="normal",
        ) as h:
            p = h.page
            canvas = require_locator(p, "#seamless-map-canvas", "Seamless map canvas missing")
            cbox = canvas.first.bounding_box()
            assert cbox and cbox["width"] > 800 and cbox["height"] > 500, f"Canvas too small: {cbox}"

            # 1. Verify quick-jump & automatic LOD transitions: national -> prefecture -> municipality
            for scale, expected_lod_txt in (
                ("national", "全国（都道府県）"),
                ("prefecture", "広域（全市町村）"),
                ("municipality", "詳細（管内地区）"),
            ):
                p.locator(f'#map-floating-hud [data-action="map-set-scale"][data-scale="{scale}"]').first.click()
                p.wait_for_function(
                    "(exp) => { const el = document.getElementById('map-lod-badge'); return el && el.textContent.includes(exp); }",
                    arg=expected_lod_txt,
                    timeout=3500,
                )

            # 2. Verify continuous mouse wheel zoom crosses LOD boundaries automatically (national -> prefecture)
            p.locator('#map-floating-hud [data-action="map-set-scale"][data-scale="national"]').first.click()
            p.wait_for_function(
                "() => window.GovSim.SeamlessMap.getCamera().lod === 'national'",
                timeout=3500,
            )
            p.mouse.move(cbox["x"] + cbox["width"] * 0.4, cbox["y"] + cbox["height"] * 0.5)
            for _ in range(7):
                p.mouse.wheel(0, -180)
                p.wait_for_timeout(45)
            lod_after_wheel = p.evaluate("() => window.GovSim.SeamlessMap.getCamera().lod")
            assert lod_after_wheel in ("prefecture", "municipality"), (
                f"Continuous wheel zoom-in from national must cross into prefecture/municipality LOD, got {lod_after_wheel!r}"
            )

            # 3. Click a FOREIGN municipality directly on the live Canvas -> Cross-Municipality Comparison Dossier!
            foreign_info = p.evaluate(
                """() => {
                    const st = window.GovSim.App.state;
                    const w = window.GovSim.GeoMap.ensureSeamlessWorld(st);
                    const fm = w.municipalities.find(m => !m.isPlayerPref);
                    // Focus camera directly on foreign municipality at prefecture LOD (zoom=4.0)
                    window.GovSim.SeamlessMap.setCameraForTest(window.GovSim.App, fm.worldCx, fm.worldCy, 4.0);
                    const pt = window.GovSim.SeamlessMap.worldToScreenForTest(window.GovSim.App, fm.worldCx, fm.worldCy);
                    return { id: fm.id, name: fm.name, parentPrefName: fm.parentPrefName, sx: pt[0], sy: pt[1] };
                }"""
            )
            p.mouse.click(cbox["x"] + foreign_info["sx"], cbox["y"] + foreign_info["sy"])
            p.wait_for_function(
                "(nm) => { const el = document.getElementById('map-dossier-panel'); return el && el.textContent.includes(nm); }",
                arg=foreign_info["name"],
                timeout=3000,
            )
            dossier_txt = p.locator("#map-dossier-panel").first.text_content() or ""
            assert "他市町村（比較対象）" in dossier_txt, f"Foreign municipality badge missing in dossier: {dossier_txt[:220]}"
            assert "との比較" in dossier_txt and "人口規模比" in dossier_txt, (
                f"Cross-municipality comparison card missing in dossier: {dossier_txt[:300]}"
            )

            # 4. Switch all 4 choropleth layers & domain filter
            for layer in ("demand", "population", "coverage", "deficit"):
                btn = require_locator(
                    p,
                    f'#map-floating-hud [data-action="map-set-layer"][data-layer="{layer}"]',
                    f"Layer button {layer} missing",
                )
                btn.first.click()
                cur_layer = p.evaluate("() => window.GovSim.UI.uiState.mapLayer")
                assert cur_layer == layer, f"Layer state did not update to {layer}: got {cur_layer}"

            sel = require_locator(p, "#map-floating-hud select[data-map-domain-filter]", "Domain filter <select> missing")
            opt_count = sel.first.locator("option").count()
            assert opt_count >= 18, f"Domain filter must have 'all' + 17 domains (>=18 options), got {opt_count}"
            sel.first.select_option("disaster")
            sel.first.select_option("all")

            # 5. Zoom buttons & Map regenerate confirmation modal (cancel keeps seed; OK regenerates seed)
            z0 = p.evaluate("() => window.GovSim.SeamlessMap.getCamera().zoom")
            p.locator('#map-floating-hud [data-action="map-zoom"][data-dir="in"]').first.click()
            p.wait_for_timeout(80)
            z1 = p.evaluate("() => window.GovSim.SeamlessMap.getCamera().zoom")
            assert z1 > z0, f"Zoom-in button did not increase zoom ({z0} -> {z1})"
            p.locator('#map-floating-hud [data-action="map-zoom"][data-dir="reset"]').first.click()
            p.wait_for_function("() => window.GovSim.SeamlessMap.getCamera().lod === 'national'", timeout=3500)

            seed_before = p.evaluate("() => window.GovSim.App.state.geoMap && window.GovSim.App.state.geoMap.seed")
            p.locator('#map-floating-hud [data-action="map-regenerate"]').first.click()
            require_locator(p, "#confirm-modal-root .confirm-dialog", "Confirm dialog must appear on map-regenerate")
            p.locator('#confirm-modal-root button[data-confirm-cancel="1"]').first.click()
            seed_after_cancel = p.evaluate("() => window.GovSim.App.state.geoMap && window.GovSim.App.state.geoMap.seed")
            assert seed_after_cancel == seed_before, "Cancelling map-regenerate must preserve seed"

            p.locator('#map-floating-hud [data-action="map-regenerate"]').first.click()
            require_locator(p, '#confirm-modal-root [data-confirm-ok="1"]', "Confirm OK missing").first.click()
            p.wait_for_function(
                "(prev) => window.GovSim.App.state.geoMap && window.GovSim.App.state.geoMap.seed !== prev",
                arg=seed_before,
            )

            h.assert_no_errors("T4-S2 seamless LOD and foreign comparison")

    def s3_dossier_placement_reorg_persistence():
        with session.open_page(
            viewport=(1440, 900),
            dismiss_newgame=True,
            tier="municipality",
            mode="full_control",
            difficulty="normal",
        ) as h:
            p = h.page
            require_locator(p, "#seamless-map-canvas", "Seamless map canvas missing")

            # Pick an uncovered remote district of player municipality
            remote_info = p.evaluate(
                """() => {
                    const st = window.GovSim.App.state;
                    const org = window.GovSim.UI.getActiveOrg(st);
                    const layer = window.GovSim.GeoMap.getMapLayerForOrg(st, org);
                    const sp = org.spatialSummary || {};
                    const uncov = new Set(sp.uncoveredZoneIds || []);
                    const cands = layer.zones.filter(z => !z.isHq);
                    const pool = cands.filter(z => uncov.has(z.id));
                    const chosen = (pool.length ? pool : cands).sort((a, b) => (b.distanceFromHq || 0) - (a.distanceFromHq || 0))[0];
                    return {
                        id: chosen.id,
                        name: chosen.name,
                        seed: st.geoMap.seed,
                        pendingBefore: (org.pendingReorgs || []).length,
                        reorgPtsBefore: org.reorgPoints,
                        avgCovBefore: sp.avgCoveragePct
                    };
                }"""
            )

            # Click the zone in the right-hand Region Dossier zone list
            zone_row = require_locator(
                p,
                f'#map-dossier-panel [data-action="map-select-region"][data-region-id="{remote_info["id"]}"]',
                f"Zone row {remote_info['id']} missing in dossier",
            )
            zone_row.first.click()
            p.wait_for_function(
                "(nm) => { const el = document.getElementById('map-dossier-panel'); return el && el.textContent.includes(nm); }",
                arg=remote_info["name"],
            )

            # 1-click regional office placement
            place_btn = require_locator(
                p,
                f'#map-dossier-panel [data-action="map-create-regional-office"][data-region-id="{remote_info["id"]}"]',
                "1-click regional office placement button missing",
            )
            place_btn.first.click()

            after_place = p.evaluate(
                """() => {
                    const st = window.GovSim.App.state;
                    const org = window.GovSim.UI.getActiveOrg(st);
                    const lastPlan = org.pendingReorgs[org.pendingReorgs.length - 1] || null;
                    return {
                        pendingAfter: org.pendingReorgs.length,
                        reorgPtsAfter: org.reorgPoints,
                        toastCount: document.querySelectorAll('#toast-root .toast-item').length,
                        planRegionId: lastPlan && lastPlan.params ? lastPlan.params.regionId : null,
                        planIsRegional: lastPlan && lastPlan.params ? Boolean(lastPlan.params.isRegionalOffice) : false
                    };
                }"""
            )
            assert after_place["pendingAfter"] == remote_info["pendingBefore"] + 1
            assert after_place["reorgPtsAfter"] < remote_info["reorgPtsBefore"]
            assert after_place["planRegionId"] == remote_info["id"]
            assert after_place["planIsRegional"]
            assert after_place["toastCount"] >= 1

            # Open Org -> Reorg sub-tab in Slide-in Drawer & execute pending reorgs
            open_nav_panel(p, "org", "reorg")
            require_locator(p, "#body-win_reorg .reorg-plan-list .reorg-plan-item", "Queued plan not listed in Reorg drawer")
            require_locator(p, '#body-win_reorg [data-action="exec-pending-reorgs"]', "Execute pending reorgs button missing").first.click()

            created_office_id = p.evaluate(
                """(regionId) => {
                    const st = window.GovSim.App.state;
                    const org = window.GovSim.UI.getActiveOrg(st);
                    const u = org.units.find(x => x.regionId === regionId && x.isRegionalOffice);
                    return u ? u.id : null;
                }""",
                remote_info["id"],
            )
            assert created_office_id, "Executing reorg did not create regional office unit"

            # Staff office if needed
            p.evaluate(
                """(uid) => {
                    const st = window.GovSim.App.state;
                    const org = window.GovSim.UI.getActiveOrg(st);
                    if (org.staff.filter(s => s.unitId === uid).length === 0) {
                        for (let i = 0; i < 4; i++) {
                            org.staff.push(window.GovSim.Models.generateStaff(st, org, { unitId: uid, grade: 2 }));
                        }
                        window.GovSim.Sim.recalculateOrg(st, org);
                        window.GovSim.UI.renderAll(window.GovSim.App, false);
                    }
                }""",
                created_office_id,
            )
            avg_cov_after = p.evaluate(
                "() => window.GovSim.UI.getActiveOrg(window.GovSim.App.state).spatialSummary.avgCoveragePct"
            )
            assert avg_cov_after > remote_info["avgCovBefore"], (
                f"Staffed regional office must lift avgCoveragePct ({remote_info['avgCovBefore']} -> {avg_cov_after})"
            )

            # Return to Map, select zone, click focus-unit-in-org -> opens Org drawer with unit selected
            open_nav_panel(p, "map")
            p.locator(f'#map-dossier-panel [data-action="map-select-region"][data-region-id="{remote_info["id"]}"]').first.click()
            focus_btn = require_locator(
                p,
                f'#map-dossier-panel [data-action="focus-unit-in-org"][data-unit-id="{created_office_id}"]',
                "focus-unit-in-org button missing in dossier",
            )
            focus_btn.first.click()
            require_locator(p, "#body-win_org", "#body-win_org must open on focus-unit-in-org")
            assert p.evaluate("() => window.GovSim.UI.uiState.selectedUnitId") == created_office_id

            # Save via centered Save/Load modal & reload page
            p.locator('#chrome-root [data-action="open-win"][data-win-type="saveload"]').first.click()
            require_locator(p, '#body-win_saveload [data-action="save-browser"]', "save-browser button missing").first.click()
            p.wait_for_function(f"() => Boolean(window.localStorage.getItem({STORAGE_KEY!r}))")

            p.reload(wait_until="networkidle")
            p.wait_for_function("() => Boolean(window.GovSim && window.GovSim.App && window.GovSim.App.state)")
            persisted = p.evaluate(
                """(uid) => {
                    const st = window.GovSim.App.state;
                    const org = window.GovSim.UI.getActiveOrg(st);
                    const u = org.units.find(x => x.id === uid);
                    return {
                        seed: st.geoMap && st.geoMap.seed,
                        found: Boolean(u),
                        regionId: u ? u.regionId : null,
                        isRegionalOffice: u ? Boolean(u.isRegionalOffice) : false
                    };
                }""",
                created_office_id,
            )
            assert persisted["seed"] == remote_info["seed"]
            assert persisted["found"] and persisted["regionId"] == remote_info["id"] and persisted["isRegionalOffice"]
            h.assert_no_errors("T4-S3 dossier placement reorg persistence")

    def s4_fiscal_ui_all_entrypoints():
        with session.open_page(
            viewport=(1440, 900),
            dismiss_newgame=True,
            tier="municipality",
            mode="full_control",
            difficulty="normal",
        ) as h:
            p = h.page

            # 1. HR Drawer -> Fiscal tab
            open_nav_panel(p, "hr", "hr")
            require_locator(p, '#body-win_hr [data-action="set-hr-sub"][data-sub="fiscal"]', "HR fiscal tab missing").first.click()

            hr_text = p.locator("#body-win_hr").first.text_content() or ""
            assert ("16万円" in hr_text or "16万" in hr_text)
            assert ("24万円" in hr_text or "24万" in hr_text)
            assert ("60%" in hr_text and "85%" in hr_text)
            assert not STALE_FISCAL_RE.search(hr_text), "HR fiscal tab contains stale text"

            cnt_before = p.evaluate("() => window.GovSim.UI.getActiveOrg(window.GovSim.App.state).fiscalStaff.length")
            p.locator('#body-win_hr [data-action="hire-fiscal-staff"][data-domain-id="civil_reg"][data-fiscal-type="part_time"]').first.click()
            p.locator('#body-win_hr [data-action="hire-fiscal-staff"][data-domain-id="civil_reg"][data-fiscal-type="full_time"]').first.click()
            cnt_after = p.evaluate("() => window.GovSim.UI.getActiveOrg(window.GovSim.App.state).fiscalStaff.length")
            assert cnt_after == cnt_before + 2

            # 2. Demand Drawer -> civil_reg breakdown + spatialAccessMult
            open_nav_panel(p, "demand", "demand")
            p.locator('#body-win_demand .domain-tile[data-action="select-demand-domain"][data-domain-id="civil_reg"]').first.click()
            summary_el = p.locator('#body-win_demand summary[data-action="toggle-demand-breakdown"]')
            if summary_el.count() > 0:
                if not p.evaluate("() => Boolean(document.querySelector('#body-win_demand details.game-details[open]'))"):
                    summary_el.first.click()
            demand_text = p.locator("#body-win_demand").first.text_content() or ""
            assert any(k in demand_text for k in ("地域カバー", "地理アクセス", "空間", "距離", "出先"))

            # 3. Org Drawer -> unit containing hired fiscal staff
            hired_unit_id = p.evaluate("() => window.GovSim.UI.getActiveOrg(window.GovSim.App.state).fiscalStaff[0].unitId")
            open_nav_panel(p, "org", "org")
            p.evaluate(
                """(uid) => {
                    window.GovSim.UI.uiState.selectedUnitId = uid;
                    window.GovSim.UI.renderAll(window.GovSim.App, false);
                }""",
                hired_unit_id,
            )
            org_text = p.locator("#body-win_org").first.text_content() or ""
            assert ("16万円/月" in org_text or "24万円/月" in org_text)

            # 4. Parliament/Finance -> Stats sub-tab -> Budget donut chart
            open_nav_panel(p, "parliament", "stats")
            budget_tab = p.locator('#body-win_stats [data-action="set-stats-sub"][data-sub="budget"]')
            if budget_tab.count() > 0:
                budget_tab.first.click()
            require_locator(p, "#body-win_stats svg.chart-donut-lg", "Budget donut chart missing")
            stats_text = p.locator("#body-win_stats").first.text_content() or ""
            assert ("会計年度任用職員報酬" in stats_text and "定員外" in stats_text)

            # 5. Switch to org_ministry -> wages MUST still be 16/24万円/月
            p.locator('#chrome-org-tabs [data-action="switch-org"][data-org-id="org_ministry"]').first.click()
            open_nav_panel(p, "hr", "hr")
            p.locator('#body-win_hr [data-action="set-hr-sub"][data-sub="fiscal"]').first.click()
            min_wages = p.evaluate(
                """() => {
                    const org = window.GovSim.UI.getActiveOrg(window.GovSim.App.state);
                    return {
                        id: org.id,
                        part: window.GovSim.Models.getFiscalStaffMonthlyWageFor(org, 'part_time'),
                        full: window.GovSim.Models.getFiscalStaffMonthlyWageFor(org, 'full_time')
                    };
                }"""
            )
            assert min_wages["id"] == "org_ministry" and min_wages["part"] == 16 and min_wages["full"] == 24
            h.assert_no_errors("T4-S4 fiscal UI across all 3 entrypoints & ministry")

    def s5_legacy_autosave_import():
        autosave_path = os.path.join(repo_root, "saves", "autosave.json")
        assert os.path.isfile(autosave_path), f"Fixture missing: {autosave_path}"

        with session.open_page(
            viewport=(1440, 900),
            dismiss_newgame=True,
            tier="municipality",
            difficulty="normal",
        ) as h:
            p = h.page
            p.locator("#save-file-input").set_input_files(autosave_path)
            p.wait_for_function(
                "() => window.GovSim.App.state && window.GovSim.App.state.activeOrgId === 'org_prefecture'",
                timeout=8000,
            )

            gm_check = p.evaluate(
                """() => {
                    const st = window.GovSim.App.state;
                    const w = window.GovSim.GeoMap.ensureSeamlessWorld(st);
                    return {
                        hasGeoMap: Boolean(st.geoMap && st.geoMap.national && st.geoMap.prefecture && st.geoMap.municipality),
                        seamlessMunis: w ? w.municipalities.length : 0
                    };
                }"""
            )
            assert gm_check["hasGeoMap"] and gm_check["seamlessMunis"] >= 96, f"Legacy migration failed: {gm_check}"

            require_locator(p, "#seamless-map-canvas", "Seamless map canvas missing after legacy import")
            require_locator(p, "#map-dossier-panel", "Dossier panel missing after legacy import")

            p.locator('#chrome-root [data-action="open-win"][data-win-type="saveload"]').first.click()
            require_locator(p, '#body-win_saveload [data-action="save-browser"]', "save-browser button missing").first.click()
            raw = p.evaluate(f"() => window.localStorage.getItem({STORAGE_KEY!r})")
            assert raw and len(raw) > 1000
            size_kb = len(raw.encode("utf-8")) / 1024.0
            assert size_kb < 2400.0, f"Migrated save size {size_kb:.1f} KB exceeds 2400 KB"
            parsed = json.loads(raw)
            assert "_seamless" not in parsed.get("geoMap", {}), "_seamless must be stripped from saved geoMap"
            assert "mapRuntime" not in parsed
            for o in parsed.get("organizations", []):
                for banned in ("spatialSummary", "zoneDemands", "mapRuntime", "domainBreakdowns"):
                    assert banned not in o, f"Derived key {banned!r} not stripped"
            h.assert_no_errors("T4-S5 legacy v0.3.0 autosave import")

    def s6b_five_year_browser_reload():
        assert five_year_save_path and os.path.isfile(five_year_save_path), "5-year save artifact missing"
        with open(five_year_save_path, "r", encoding="utf-8") as fh:
            raw_save = fh.read()
        parsed = json.loads(raw_save)
        expected_year = str(parsed["date"]["year"])

        with session.open_page(
            viewport=(1440, 900),
            dismiss_newgame=False,
            initial_storage={STORAGE_KEY: raw_save},
        ) as h:
            p = h.page
            date_text = p.locator("#chrome-date-display").first.text_content() or ""
            assert expected_year in date_text, f"Expected Year {expected_year}, got {date_text!r}"

            canvas = require_locator(p, "#seamless-map-canvas", "Seamless map canvas missing on 5y save")
            box = canvas.first.bounding_box()
            assert box and box["width"] > 800 and box["height"] > 500

            open_nav_panel(p, "parliament", "stats")
            trend_tab = p.locator('#body-win_stats [data-action="set-stats-sub"][data-sub="trend"]')
            if trend_tab.count() > 0:
                trend_tab.first.click()
            require_locator(p, "#body-win_stats svg", "Stats trend SVG missing on 5y save")
            h.assert_no_errors("T4-S6B 5-year campaign browser reload")

    def s7_phase2_regional_supervisor_hybrid_hr():
        with session.open_page(
            viewport=(1440, 900),
            dismiss_newgame=True,
            tier="municipality",
            difficulty="normal",
        ) as h:
            p = h.page

            # 1. Verify realistic regional office counts across all 4 tiers
            tier_counts = p.evaluate(
                """() => {
                    const out = {};
                    window.GovSim.App.state.organizations.forEach((o) => {
                        out[o.tier] = window.GovSim.GeoMap.getRegionalOffices(o).length;
                    });
                    return out;
                }"""
            )
            assert 15 <= tier_counts["ministry"] <= 25, f"ministry hubs out of range: {tier_counts}"
            assert 15 <= tier_counts["prefecture"] <= 25, f"prefecture hubs out of range: {tier_counts}"
            assert 10 <= tier_counts["municipality"] <= 15, f"municipality hubs out of range: {tier_counts}"
            assert 6 <= tier_counts["agency"] <= 10, f"agency hubs out of range: {tier_counts}"

            # 2. Org Chart HQ/Regional split, filter pills, 1-click reinforce & supervisor jump
            open_nav_panel(p, "org", "org")
            require_locator(p, "#org-tree-nodes-root .org-area-header", "HQ area header missing")
            require_locator(p, "#org-tree-nodes-root .org-area-header.regional", "Regional area header missing")
            p.locator('#body-win_org [data-action="set-org-area-filter"][data-area="regional"]').first.click()
            assert p.locator("#org-tree-nodes-root .org-area-header.regional").count() == 1
            assert p.locator("#org-tree-nodes-root .org-area-header:not(.regional)").count() == 0

            # Select a vacant regional office and click 1-click reinforce
            vacant_office_id = p.evaluate(
                """() => {
                    const org = window.GovSim.UI.getActiveOrg(window.GovSim.App.state);
                    const off = window.GovSim.GeoMap.getRegionalOffices(org).find(
                        (u) => u.domains && u.domains.length > 0 && window.GovSim.Models.getUnitAggregate(org, u.id).directHeadcount < u.quota
                    );
                    return off ? off.id : null;
                }"""
            )
            assert vacant_office_id, "Expected a vacant initial regional office"
            p.locator(f'#org-tree-nodes-root .unit-node-card[data-unit-id="{vacant_office_id}"]').first.click()
            require_locator(p, '#body-win_org [data-action-change="set-unit-supervisor"]', "Supervisor select missing")
            before_cnt = p.evaluate(
                """(uid) => {
                    const org = window.GovSim.UI.getActiveOrg(window.GovSim.App.state);
                    return window.GovSim.Models.getUnitAggregate(org, uid).directHeadcount;
                }""",
                vacant_office_id,
            )
            p.locator(f'#body-win_org [data-action="quick-reinforce-unit"][data-unit-id="{vacant_office_id}"]').first.click()
            after_cnt = p.evaluate(
                """(uid) => {
                    const org = window.GovSim.UI.getActiveOrg(window.GovSim.App.state);
                    return window.GovSim.Models.getUnitAggregate(org, uid).directHeadcount;
                }""",
                vacant_office_id,
            )
            assert after_cnt > before_cnt, f"1-click reinforce did not add staff: {before_cnt} -> {after_cnt}"

            # Jump from regional office to its HQ supervisor division
            p.locator('#body-win_org .org-dossier-scroll button:has-text("主管課へ")').first.click()
            dossier_txt = p.locator("#body-win_org .org-dossier-scroll").first.text_content() or ""
            assert "所管する地方機関" in dossier_txt, f"HQ supervisor dossier missing supervised list: {dossier_txt[:200]}"

            # 3. Map dossier direct regional office controls (priority cycle)
            p.locator('[data-action="drawer-close"]').first.click()
            hq_id = p.evaluate(
                "() => window.GovSim.UI.getActiveOrg(window.GovSim.App.state).spatialSummary.hqZoneId"
            )
            p.evaluate(
                """(zid) => {
                    window.GovSim.UI.uiState.mapSelectedRegionId = zid;
                    window.GovSim.UI.uiState.mapDossierCollapsed = false;
                    window.GovSim.UI.renderAll(window.GovSim.App, false);
                }""",
                hq_id,
            )
            prio_btn = require_locator(p, '#map-dossier-panel [data-action="cycle-unit-priority"]', "Map dossier priority button missing").first
            before_lbl = (prio_btn.text_content() or "").strip()
            prio_btn.click()
            after_lbl = (p.locator('#map-dossier-panel [data-action="cycle-unit-priority"]').first.text_content() or "").strip()
            assert before_lbl != after_lbl, f"Priority button did not cycle: {before_lbl!r}"

            # 4. Hybrid HR macro-general toggle synced between HR & Policy drawers
            open_nav_panel(p, "hr", "hr")
            hr_chk = require_locator(
                p,
                '#body-win_hr input[data-action="toggle-automation"][data-auto-key="macroGeneralAutoAssign"]',
                "HR hybrid toggle missing",
            ).first
            hr_chk.click()
            assert p.evaluate("() => window.GovSim.UI.getActiveOrg(window.GovSim.App.state).automation.macroGeneralAutoAssign === true")
            open_nav_panel(p, "hr", "policy")
            pol_chk = require_locator(
                p,
                '#body-win_policy input[data-action="toggle-automation"][data-auto-key="macroGeneralAutoAssign"]',
                "Policy hybrid toggle missing",
            ).first
            assert pol_chk.is_checked(), "Policy hybrid toggle should reflect HR toggle"

            h.assert_no_errors("T4-S7 Phase 2 regional network, supervisor & hybrid HR")

    def s8_phase3_enterprise_causal_drama():
        with session.open_page(
            viewport=(1440, 900),
            dismiss_newgame=True,
            tier="municipality",
            difficulty="normal",
        ) as h:
            p = h.page

            # 1. Open HUD causal diagnostic popover and verify top-3 root causes + 1-click fix
            diag_btn = require_locator(p, '#chrome-kpi-row [data-action="toggle-causal-panel"]', "HUD causal diagnostic button missing").first
            diag_btn.click()
            require_locator(p, "#causal-diag-root .causal-popover", "Causal popover did not open")
            first_fix = require_locator(p, "#causal-diag-root .causal-item button[data-action]", "1-click fix button missing in causal popover").first
            first_fix.click()
            assert p.locator("#causal-diag-root .causal-popover").count() == 0, "Causal popover should close after clicking 1-click fix"

            # 2. Open Public Enterprise Accounting tab & verify Phase 3 controls
            open_nav_panel(p, "parliament", "stats")
            p.locator('#body-win_stats [data-action="set-stats-sub"][data-sub="enterprise"]').first.click()
            require_locator(p, '#body-win_stats [data-action="invest-enterprise-renewal"]', "Enterprise renewal button missing")
            require_locator(p, '#body-win_stats [data-action="set-enterprise-mode"][data-mode="outsourced"]', "Outsourced mode button missing")
            require_locator(p, '#body-win_stats [data-action="set-enterprise-mode"][data-mode="consortium"]', "Consortium mode button missing")

            # 3. Switch to outsourced mode -> verify state update & Before/After Drama Card pops up
            p.locator('#body-win_stats [data-action="set-enterprise-mode"][data-mode="outsourced"]').first.click()
            mode_now = p.evaluate(
                """() => {
                    const org = window.GovSim.UI.getActiveOrg(window.GovSim.App.state);
                    const eu = window.GovSim.Models.getEnterpriseUnits(org)[0];
                    return eu && eu.enterpriseConfig ? eu.enterpriseConfig.managementMode : null;
                }"""
            )
            assert mode_now == "outsourced", f"Expected outsourced mode, got {mode_now!r}"
            require_locator(p, "#drama-card-root .drama-card", "Drama outcome card missing after enterprise mode change")

            # 4. Run facility renewal investment -> aging drops cleanly
            aging_before = p.evaluate(
                """() => {
                    const org = window.GovSim.UI.getActiveOrg(window.GovSim.App.state);
                    const eu = window.GovSim.Models.getEnterpriseUnits(org)[0];
                    return eu.enterpriseConfig.agingPct;
                }"""
            )
            p.locator('#body-win_stats [data-action="invest-enterprise-renewal"]').first.click()
            aging_after = p.evaluate(
                """() => {
                    const org = window.GovSim.UI.getActiveOrg(window.GovSim.App.state);
                    const eu = window.GovSim.Models.getEnterpriseUnits(org)[0];
                    return eu.enterpriseConfig.agingPct;
                }"""
            )
            assert aging_after < aging_before, f"Renewal did not reduce aging: {aging_before} -> {aging_after}"

            # 5. Transfer eligible general sub-item into public enterprise (special account)
            # Ensure parliament majority for clean approval in test
            p.evaluate(
                """() => {
                    const st = window.GovSim.App.state;
                    const org = window.GovSim.UI.getActiveOrg(st);
                    const parl = window.GovSim.Parliament.ensureParliamentState(st, org);
                    parl.parties.forEach((pt, idx) => { pt.seats = idx === 0 ? parl.totalSeats : 0; });
                }"""
            )
            xfer_btn = require_locator(p, '#body-win_stats [data-action="transfer-sub-enterprise"]', "Sub-item enterprise transfer button missing").first
            sub_id = xfer_btn.get_attribute("data-sub-id")
            xfer_btn.click()
            in_ent = p.evaluate(
                """(sid) => {
                    const org = window.GovSim.UI.getActiveOrg(window.GovSim.App.state);
                    return Boolean(org.enterpriseSubItems && org.enterpriseSubItems[sid]);
                }""",
                sub_id,
            )
            assert in_ent, f"Sub-item {sub_id} was not transferred to enterprise special account"

            # 6. Dismiss drama cards cleanly
            while p.locator('#drama-card-root [data-action="dismiss-drama-card"]').count() > 0:
                p.locator('#drama-card-root [data-action="dismiss-drama-card"]').first.click()
            assert p.locator("#drama-card-root .drama-card").count() == 0

            h.assert_no_errors("T4-S8 Phase 3 enterprise reform, causal diagnostics & drama cards")

    return [
        ("T4-S1", "Desktop (1440x900) & WQHD (2560x1440) v2.0 Map-First SLG boot, 6-nav drawers, hotkeys & 0 errors", s1_boot_responsive),
        ("T4-S2", "Seamless Canvas LOD transitions (national->prefecture->municipality), foreign city comparison & map controls", s2_seamless_lod_and_foreign_comparison),
        ("T4-S3", "Dossier 1-click regional office placement, reorg drawer, focus-unit-in-org & reload persistence", s3_dossier_placement_reorg_persistence),
        ("T4-S4", "Fiscal staff hiring UI across HR/Demand/Org drawers, org_ministry wages & Stats donut chart", s4_fiscal_ui_all_entrypoints),
        ("T4-S5", "Real legacy saves/autosave.json (v0.3.0) browser import, seamless world lazy-init & save cache strip", s5_legacy_autosave_import),
        ("T4-S6B", "5-year campaign save browser reload spot-check (date +5y, seamless canvas, stats trend, 0 errors)", s6b_five_year_browser_reload),
        ("T4-S7", "Phase 2 realistic regional hubs, HQ/Regional org split, supervisor links, map direct controls & hybrid HR", s7_phase2_regional_supervisor_hybrid_hr),
        ("T4-S8", "Phase 3 public enterprise reform (aging/outsource/consortium/sub-item), causal diagnostics & drama cards", s8_phase3_enterprise_causal_drama),
    ]


def main():
    parser = argparse.ArgumentParser(description="Tier 4 Playwright browser E2E scenarios for GovSim v2.0")
    parser.add_argument("--base-url", required=True, help="Local static server base URL")
    parser.add_argument("--root", required=True, help="Repository root directory")
    parser.add_argument("--filter", default=None, help="Optional test ID/name substring filter")
    parser.add_argument("--five-year-save", default=None, help="Optional path to 5-year serialized save JSON from T4-S6A")
    args = parser.parse_args()

    with BrowserSession(args.base_url, viewport=(1440, 900)) as session:
        scenarios = build_scenarios(session, args.root, args.five_year_save)
        results = run_suite(4, scenarios, filter_str=args.filter)
    sys.exit(emit_results(results))


if __name__ == "__main__":
    main()
