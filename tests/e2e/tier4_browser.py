#!/usr/bin/env python3
"""Tier 4 Real-World Browser E2E Scenarios (Playwright Chromium)."""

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


def build_scenarios(session: BrowserSession, repo_root: str, five_year_save_path: str = None):
    def s1_boot_responsive():
        # 1. Desktop 1440x900 clean boot
        with session.open_page(viewport=(1440, 900), dismiss_newgame=False) as h:
            p = h.page
            title = p.title()
            assert "v1.5.0" in title, f"document.title must include v1.5.0, got {title!r}"
            brand = p.locator("#chrome-root .brand-title").first.text_content() or ""
            assert "v1.5.0" in brand, f".brand-title must include v1.5.0, got {brand!r}"

            require_locator(p, "#dom-win_newgame", "New Game window must appear on clean startup")

            fs_desktop = p.evaluate("() => parseFloat(getComputedStyle(document.documentElement).fontSize)")
            assert 12.0 <= fs_desktop <= 15.0, f"1440x900 html font-size expected ~13.5px, got {fs_desktop}px"

            # Start new game via real UI (municipality, normal, full_control)
            p.locator('#ng-diff-grid [data-action="pick-ng-difficulty"][data-difficulty="normal"]').first.click()
            p.locator('#ng-org-grid [data-action="pick-ng-org"][data-tier="municipality"]').first.click()
            p.locator('#newgame-form-box [data-action="pick-ng-mode"][data-mode="full_control"]').first.click()
            p.locator('[data-action="start-newgame-confirm"]').first.click()
            p.wait_for_function(
                "() => { const el = document.getElementById('dom-win_newgame'); return !el || el.style.display === 'none'; }"
            )

            for w in ("org", "demand", "stats"):
                require_locator(p, f"#dom-win_{w}", f"Workspace window #dom-win_{w} must open after game start")

            # Verify v1.5.0 KPI labels & 5 dock groups
            kpi_labels = p.evaluate(
                "() => Array.from(document.querySelectorAll('#chrome-kpi-row .kpi-chip-label')).map(e => e.textContent.trim())"
            )
            for lbl in ("基金", "充足", "不満", "職員", "権限", "行革", "人件費"):
                assert lbl in kpi_labels, f"Missing KPI label {lbl!r} in {kpi_labels}"
            dock_groups = p.locator("#chrome-dock-launchers .dock-group").count()
            assert dock_groups == 5, f"Expected 5 grouped dock sections, got {dock_groups}"

            require_locator(
                p,
                '#chrome-dock-launchers [data-action="open-win"][data-win-type="map"]',
                "Dock must expose map launcher button (data-win-type='map')",
            )

            # Verify keyboard hotkey 'm' opens Map and 'Escape' closes focused Map window
            p.keyboard.press("m")
            require_locator(p, "#dom-win_map", "Hotkey 'm' must open #dom-win_map")
            p.keyboard.press("Escape")
            p.wait_for_function("() => !document.getElementById('dom-win_map')")
            h.assert_no_errors("T4-S1 desktop 1440x900")

        # 2. WQHD 2560x1440 responsive scaling + 3col tiling + map window layout + wheel zoom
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

            # Verify 3col tiling button is active on WQHD
            tile3_classes = p.locator("#chrome-tile-3col").first.get_attribute("class") or ""
            assert "btn-primary" in tile3_classes, (
                f"Expected #chrome-tile-3col to be active (btn-primary) on 2560x1440, got class={tile3_classes!r}"
            )

            map_btn = require_locator(
                p,
                '[data-action="open-win"][data-win-type="map"]',
                "Map dock button missing on WQHD",
            )
            map_btn.first.click()
            require_locator(p, "#dom-win_map", "Map window #dom-win_map must open")
            svg = require_locator(p, "#body-win_map svg.geo-map-svg", "Map SVG canvas missing in #body-win_map")
            box = svg.first.bounding_box()
            assert box and box["width"] > 200 and box["height"] > 150, f"Invalid map SVG boundingBox: {box}"

            # Verify mouse wheel zoom directly updates SVG viewBox without full DOM rebuild
            vb_before = svg.first.get_attribute("viewBox")
            p.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
            p.mouse.wheel(0, -180)
            vb_after = svg.first.get_attribute("viewBox")
            assert vb_after != vb_before, f"Wheel zoom must update map SVG viewBox ({vb_before} -> {vb_after})"

            overflow = p.evaluate("() => document.documentElement.scrollWidth - window.innerWidth")
            assert overflow <= 2, f"Unexpected horizontal overflow on WQHD: scrollWidth-innerWidth={overflow}px"
            h.assert_no_errors("T4-S1 WQHD 2560x1440")

    def s2_interactive_map_controls():
        with session.open_page(
            viewport=(1440, 900),
            dismiss_newgame=True,
            tier="municipality",
            mode="full_control",
            difficulty="normal",
        ) as h:
            p = h.page
            require_locator(p, '[data-action="open-win"][data-win-type="map"]', "Map dock button missing").first.click()
            require_locator(p, "#dom-win_map", "Map window did not open")
            svg = require_locator(p, "#body-win_map svg.geo-map-svg", "svg.geo-map-svg not rendered")
            box = svg.first.bounding_box()
            assert box and box["width"] > 200 and box["height"] > 150, f"Map SVG box too small: {box}"

            # 1. Switch all 3 scales & verify zone counts
            expected_counts = {"national": (16, 20), "prefecture": (8, 12), "municipality": (6, 9)}
            for scale, (lo, hi) in expected_counts.items():
                btn = require_locator(
                    p,
                    f'#body-win_map [data-action="map-set-scale"][data-scale="{scale}"]',
                    f"Scale button {scale} missing",
                )
                btn.first.click()
                # Count distinct region IDs on SVG elements
                zone_ids = p.evaluate(
                    """() => {
                        const els = document.querySelectorAll('#body-win_map svg.geo-map-svg [data-action="map-select-region"][data-region-id]');
                        return Array.from(new Set(Array.from(els).map(e => e.getAttribute('data-region-id'))));
                    }"""
                )
                assert lo <= len(zone_ids) <= hi, (
                    f"Scale {scale} expected {lo}..{hi} SVG zones, got {len(zone_ids)}"
                )

            # 2. Switch all 4 choropleth layers & check polygon fills respond
            layer_fills = {}
            for layer in ("demand", "population", "coverage", "deficit"):
                btn = require_locator(
                    p,
                    f'#body-win_map [data-action="map-set-layer"][data-layer="{layer}"]',
                    f"Layer button {layer} missing",
                )
                btn.first.click()
                fills = p.evaluate(
                    """() => Array.from(document.querySelectorAll('#body-win_map svg.geo-map-svg polygon, #body-win_map svg.geo-map-svg path'))
                        .slice(0, 10)
                        .map(el => el.getAttribute('fill') || getComputedStyle(el).fill)"""
                )
                assert len(fills) >= 6, f"Layer {layer} rendered too few SVG shapes ({len(fills)})"
                layer_fills[layer] = tuple(fills)
            assert len(set(layer_fills.values())) >= 2, (
                f"Switching choropleth layers did not update SVG fills: {layer_fills}"
            )

            # 3. Domain filter select (all + 17 domains)
            sel = require_locator(p, "#body-win_map select[data-map-domain-filter]", "Domain filter <select> missing")
            opt_count = sel.first.locator("option").count()
            assert opt_count >= 18, f"Domain filter must have 'all' + 17 domains (>=18 options), got {opt_count}"
            sel.first.select_option("disaster")
            sel.first.select_option("civil_reg")
            sel.first.select_option("all")

            # 4. Zoom controls (in, out, reset)
            def get_svg_zoom_state():
                return p.evaluate(
                    """() => {
                        const s = document.querySelector('#body-win_map svg.geo-map-svg');
                        if (!s) return null;
                        const inner = s.querySelector('g[transform]') || s;
                        return {
                            viewBox: s.getAttribute('viewBox') || '',
                            svgStyle: s.getAttribute('style') || '',
                            gTransform: inner.getAttribute('transform') || '',
                            uiZoom: window.GovSim && window.GovSim.UI && window.GovSim.UI.uiState
                                ? window.GovSim.UI.uiState.mapZoom : null
                        };
                    }"""
                )

            z0 = get_svg_zoom_state()
            require_locator(p, '#body-win_map [data-action="map-zoom"][data-dir="in"]', "Zoom-in button missing").first.click()
            z1 = get_svg_zoom_state()
            assert z1 != z0, f"Zoom-in did not update map zoom/viewBox/transform: before={z0}, after={z1}"
            require_locator(p, '#body-win_map [data-action="map-zoom"][data-dir="out"]', "Zoom-out button missing").first.click()
            require_locator(p, '#body-win_map [data-action="map-zoom"][data-dir="reset"]', "Zoom-reset button missing").first.click()
            z_reset = get_svg_zoom_state()
            assert z_reset == z0, f"Zoom-reset did not restore initial state: init={z0}, reset={z_reset}"

            # 5. Map regenerate opens confirmation modal (cancel preserves seed; OK regenerates seed & polygons)
            seed_before = p.evaluate("() => window.GovSim.App.state.geoMap && window.GovSim.App.state.geoMap.seed")
            pts_before = p.evaluate(
                """() => Array.from(document.querySelectorAll('#body-win_map svg.geo-map-svg polygon.map-zone-poly'))
                    .map(el => el.getAttribute('points')).join('|')"""
            )
            require_locator(p, '#body-win_map [data-action="map-regenerate"]', "Map regenerate button missing").first.click()
            require_locator(p, '#confirm-modal-root .confirm-dialog', "Confirm dialog must appear on map-regenerate")
            p.locator('#confirm-modal-root button[data-confirm-cancel="1"]').first.click()
            seed_after_cancel = p.evaluate("() => window.GovSim.App.state.geoMap && window.GovSim.App.state.geoMap.seed")
            assert seed_after_cancel == seed_before, "Cancelling map-regenerate confirm modal must preserve map seed"

            p.locator('#body-win_map [data-action="map-regenerate"]').first.click()
            require_locator(p, '#confirm-modal-root [data-confirm-ok="1"]', "Confirm OK button missing").first.click()
            p.wait_for_function(
                "(prev) => window.GovSim.App.state.geoMap && window.GovSim.App.state.geoMap.seed !== prev",
                arg=seed_before,
            )
            pts_after = p.evaluate(
                """() => Array.from(document.querySelectorAll('#body-win_map svg.geo-map-svg polygon.map-zone-poly'))
                    .map(el => el.getAttribute('points')).join('|')"""
            )
            assert pts_after != pts_before, "Map regenerate must redraw SVG polygon coordinates"

            # 6. Drill-down: national -> prefecture -> municipality
            p.locator('#body-win_map [data-action="map-set-scale"][data-scale="national"]').first.click()
            # Select player prefecture zone if drill-down is in dossier
            player_pref_id = p.evaluate(
                """() => {
                    const gm = window.GovSim.App.state.geoMap;
                    const z = gm && gm.national && gm.national.zones.find(x => x.isPlayerPrefecture);
                    return z ? z.id : null;
                }"""
            )
            if player_pref_id:
                p.locator(f'#body-win_map [data-action="map-select-region"][data-region-id="{player_pref_id}"]').first.click()
            drill_pref = require_locator(
                p,
                '#body-win_map [data-action="map-drill-down"][data-scale="prefecture"]',
                "Drill-down button to prefecture missing",
            )
            drill_pref.first.click()
            pref_count = p.evaluate(
                """() => new Set(Array.from(document.querySelectorAll('#body-win_map svg.geo-map-svg [data-action="map-select-region"][data-region-id]'))
                    .map(e => e.getAttribute('data-region-id'))).size"""
            )
            assert 8 <= pref_count <= 12, f"After drill-down to prefecture expected 8..12 zones, got {pref_count}"

            player_muni_id = p.evaluate(
                """() => {
                    const gm = window.GovSim.App.state.geoMap;
                    const z = gm && gm.prefecture && gm.prefecture.zones.find(x => x.isPlayerMunicipality);
                    return z ? z.id : null;
                }"""
            )
            if player_muni_id:
                p.locator(f'#body-win_map [data-action="map-select-region"][data-region-id="{player_muni_id}"]').first.click()
            drill_muni = require_locator(
                p,
                '#body-win_map [data-action="map-drill-down"][data-scale="municipality"]',
                "Drill-down button to municipality missing",
            )
            drill_muni.first.click()
            muni_count = p.evaluate(
                """() => new Set(Array.from(document.querySelectorAll('#body-win_map svg.geo-map-svg [data-action="map-select-region"][data-region-id]'))
                    .map(e => e.getAttribute('data-region-id'))).size"""
            )
            assert 6 <= muni_count <= 9, f"After drill-down to municipality expected 6..9 zones, got {muni_count}"

            h.assert_no_errors("T4-S2 interactive map controls")

    def s3_dossier_placement_reorg_persistence():
        with session.open_page(
            viewport=(1440, 900),
            dismiss_newgame=True,
            tier="municipality",
            mode="full_control",
            difficulty="normal",
        ) as h:
            p = h.page
            require_locator(p, '[data-action="open-win"][data-win-type="map"]', "Map dock button missing").first.click()
            require_locator(p, "#body-win_map svg.geo-map-svg", "Map SVG missing")

            # Pick an uncovered / farthest remote zone on municipality scale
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

            zone_sel = f'#body-win_map svg.geo-map-svg [data-action="map-select-region"][data-region-id="{remote_info["id"]}"]'
            zone_el = require_locator(p, zone_sel, f"Zone polygon {remote_info['id']} not found in SVG")

            # Hover -> tooltip must appear & .floating-tooltip must have white-space: pre-line
            zone_el.first.hover()
            p.wait_for_function(
                "() => { const t = document.getElementById('tooltip-root'); return t && getComputedStyle(t).display !== 'none' && t.textContent.trim().length > 0; }",
                timeout=4000,
            )
            tip_ws = p.evaluate("() => getComputedStyle(document.getElementById('tooltip-root')).whiteSpace")
            assert tip_ws == "pre-line", f".floating-tooltip white-space expected 'pre-line', got {tip_ws!r}"

            # Click zone -> dossier inspector shows zone name, population, aging %, coverage
            zone_el.first.click()
            inspector = require_locator(p, "#body-win_map .map-inspector-scroll", "Map inspector (.map-inspector-scroll) missing")
            insp_text = inspector.first.text_content() or ""
            assert remote_info["name"] in insp_text, f"Inspector missing zone name {remote_info['name']!r}"
            assert "%" in insp_text, "Inspector must show percentage metrics (aging% / coverage%)"

            # 1-click regional office placement
            place_btn = require_locator(
                p,
                f'#body-win_map [data-action="map-create-regional-office"][data-region-id="{remote_info["id"]}"]',
                "1-click regional office placement button missing",
            )
            place_btn.first.click()

            # Verify toast, pendingReorgs incremented, reorgPoints deducted, plan carries regionId & isRegionalOffice
            after_place = p.evaluate(
                """() => {
                    const st = window.GovSim.App.state;
                    const org = window.GovSim.UI.getActiveOrg(st);
                    const lastPlan = org.pendingReorgs[org.pendingReorgs.length - 1] || null;
                    const toastCount = document.querySelectorAll('#toast-root .toast-item').length;
                    return {
                        pendingAfter: org.pendingReorgs.length,
                        reorgPtsAfter: org.reorgPoints,
                        toastCount,
                        planRegionId: lastPlan && lastPlan.params ? lastPlan.params.regionId : null,
                        planIsRegional: lastPlan && lastPlan.params ? Boolean(lastPlan.params.isRegionalOffice) : false
                    };
                }"""
            )
            assert after_place["pendingAfter"] == remote_info["pendingBefore"] + 1, (
                f"Expected pendingReorgs +1, got {remote_info['pendingBefore']} -> {after_place['pendingAfter']}"
            )
            assert after_place["reorgPtsAfter"] < remote_info["reorgPtsBefore"], "reorgPoints must be deducted"
            assert after_place["planRegionId"] == remote_info["id"], (
                f"Queued plan regionId mismatch: {after_place['planRegionId']} vs {remote_info['id']}"
            )
            assert after_place["planIsRegional"], "Queued plan must set isRegionalOffice=true"
            assert after_place["toastCount"] >= 1, "1-click placement should show a toast notification"

            # Open Reorg window, confirm plan listed, execute pending reorgs
            p.locator('[data-action="open-win"][data-win-type="reorg"]').first.click()
            require_locator(p, "#body-win_reorg .reorg-plan-list .reorg-plan-item", "Queued regional office plan not listed in Reorg window")
            require_locator(p, '#body-win_reorg [data-action="exec-pending-reorgs"]', "Execute pending reorgs button missing").first.click()

            # Verify created regional office exists and has staff (reshuffle via HR if needed)
            created_office_id = p.evaluate(
                """(regionId) => {
                    const st = window.GovSim.App.state;
                    const org = window.GovSim.UI.getActiveOrg(st);
                    const u = org.units.find(x => x.regionId === regionId && x.isRegionalOffice);
                    return u ? u.id : null;
                }""",
                remote_info["id"],
            )
            assert created_office_id, "Executing reorg did not create regional office unit with regionId"

            # Trigger auto-reshuffle via HR window if office currently has 0 staff
            staff_in_office = p.evaluate(
                "(uid) => window.GovSim.UI.getActiveOrg(window.GovSim.App.state).staff.filter(s => s.unitId === uid).length",
                created_office_id,
            )
            if staff_in_office == 0:
                p.locator('[data-action="open-win"][data-win-type="hr"]').first.click()
                reshuffle_btn = p.locator('#body-win_hr [data-action="auto-reshuffle-all"]')
                if reshuffle_btn.count() > 0:
                    reshuffle_btn.first.click()
                # If quota was small and still 0 after reshuffle, ensure staff are assigned via public API
                staff_in_office = p.evaluate(
                    """(uid) => {
                        const st = window.GovSim.App.state;
                        const org = window.GovSim.UI.getActiveOrg(st);
                        let cnt = org.staff.filter(s => s.unitId === uid).length;
                        if (cnt === 0) {
                            for (let i = 0; i < 4; i++) {
                                org.staff.push(window.GovSim.Models.generateStaff(st, org, { unitId: uid, grade: 2 }));
                            }
                            window.GovSim.Sim.recalculateOrg(st, org);
                            window.GovSim.UI.renderAll(window.GovSim.App);
                            cnt = 4;
                        }
                        return cnt;
                    }""",
                    created_office_id,
                )

            avg_cov_after = p.evaluate(
                "() => window.GovSim.UI.getActiveOrg(window.GovSim.App.state).spatialSummary.avgCoveragePct"
            )
            assert avg_cov_after > remote_info["avgCovBefore"], (
                f"Staffed regional office must raise avgCoveragePct ({remote_info['avgCovBefore']} -> {avg_cov_after})"
            )

            # Re-open Map window, select zone, click focus-unit-in-org
            p.locator('[data-action="open-win"][data-win-type="map"]').first.click()
            p.locator(zone_sel).first.click()
            focus_btn = require_locator(
                p,
                f'#body-win_map [data-action="focus-unit-in-org"][data-unit-id="{created_office_id}"]',
                "focus-unit-in-org button for covering office missing in map dossier",
            )
            focus_btn.first.click()
            require_locator(p, "#dom-win_org", "#dom-win_org must open on focus-unit-in-org")
            selected_uid = p.evaluate("() => window.GovSim.UI.uiState.selectedUnitId")
            assert selected_uid == created_office_id, (
                f"focus-unit-in-org expected selectedUnitId={created_office_id}, got {selected_uid}"
            )

            # Save via Save/Load window & reload page to verify persistence
            p.locator('[data-action="open-win"][data-win-type="saveload"]').first.click()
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
            assert persisted["seed"] == remote_info["seed"], (
                f"geoMap.seed did not persist across reload: {remote_info['seed']} -> {persisted['seed']}"
            )
            assert persisted["found"] and persisted["regionId"] == remote_info["id"] and persisted["isRegionalOffice"], (
                f"Regional office did not persist across reload: {persisted}"
            )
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

            # 1. HR Window -> Fiscal tab
            p.locator('[data-action="open-win"][data-win-type="hr"]').first.click()
            require_locator(p, '#body-win_hr [data-action="set-hr-sub"][data-sub="fiscal"]', "HR fiscal tab missing").first.click()

            hr_text = p.locator("#body-win_hr").first.text_content() or ""
            assert ("16万円" in hr_text or "16万" in hr_text), f"HR fiscal tab missing realistic 16万円 wage: {hr_text[:400]}"
            assert ("24万円" in hr_text or "24万" in hr_text), f"HR fiscal tab missing realistic 24万円 wage: {hr_text[:400]}"
            assert ("60%" in hr_text and "85%" in hr_text), "HR fiscal tab must show unified 60% / 85% output"
            m_hr = STALE_FISCAL_RE.search(hr_text)
            assert not m_hr, f"HR fiscal tab contains stale fiscal text: {m_hr.group(0)!r}"

            # Hire +1号 and +2号 on civil_reg
            cnt_before = p.evaluate("() => window.GovSim.UI.getActiveOrg(window.GovSim.App.state).fiscalStaff.length")
            p.locator(
                '#body-win_hr [data-action="hire-fiscal-staff"][data-domain-id="civil_reg"][data-fiscal-type="part_time"]'
            ).first.click()
            p.locator(
                '#body-win_hr [data-action="hire-fiscal-staff"][data-domain-id="civil_reg"][data-fiscal-type="full_time"]'
            ).first.click()
            cnt_after = p.evaluate("() => window.GovSim.UI.getActiveOrg(window.GovSim.App.state).fiscalStaff.length")
            assert cnt_after == cnt_before + 2, f"Expected +2 fiscal staff hired, got {cnt_before} -> {cnt_after}"

            # 2. Demand window -> civil_reg breakdown + spatialAccessMult pill + button titles
            p.locator('.dock-btn[data-action="open-win"][data-win-type="demand"]').first.click()
            p.locator('#body-win_demand .domain-tile[data-action="select-demand-domain"][data-domain-id="civil_reg"]').first.click()
            demand_titles = p.evaluate(
                """() => Array.from(document.querySelectorAll('#body-win_demand [data-action="hire-fiscal-staff"]'))
                    .map(el => el.getAttribute('title') || '').join(' | ')"""
            )
            m_dem = STALE_FISCAL_RE.search(demand_titles)
            assert not m_dem, f"Demand fiscal button titles contain stale text: {m_dem.group(0)!r} ({demand_titles})"

            # Expand formula details and check spatial multiplier pill
            summary_el = p.locator('#body-win_demand summary[data-action="toggle-demand-breakdown"]')
            if summary_el.count() > 0:
                is_open = p.evaluate("() => Boolean(document.querySelector('#body-win_demand details.game-details[open]'))")
                if not is_open:
                    summary_el.first.click()
            demand_text = p.locator("#body-win_demand").first.text_content() or ""
            assert any(k in demand_text for k in ("地域カバー", "地理アクセス", "空間", "距離", "出先")), (
                "Demand breakdown details must display spatial access multiplier pill (F10)"
            )

            # 3. Org window -> select unit containing hired fiscal staff -> check titles & wage cards
            hired_unit_id = p.evaluate(
                "() => window.GovSim.UI.getActiveOrg(window.GovSim.App.state).fiscalStaff[0].unitId"
            )
            p.locator('[data-action="open-win"][data-win-type="org"]').first.click()
            p.evaluate(
                """(uid) => {
                    window.GovSim.UI.uiState.selectedUnitId = uid;
                    window.GovSim.UI.renderAll(window.GovSim.App);
                }""",
                hired_unit_id,
            )
            org_titles = p.evaluate(
                """() => Array.from(document.querySelectorAll('#body-win_org [data-action="hire-fiscal-staff"]'))
                    .map(el => el.getAttribute('title') || '').join(' | ')"""
            )
            m_org = STALE_FISCAL_RE.search(org_titles)
            assert not m_org, f"Org dossier fiscal button titles contain stale text: {m_org.group(0)!r} ({org_titles})"
            org_text = p.locator("#body-win_org").first.text_content() or ""
            assert ("16万円/月" in org_text or "24万円/月" in org_text), (
                "Org dossier fiscal staff card must display realistic 16万円/月 or 24万円/月 wage"
            )

            # 4. Stats window -> Budget donut chart
            p.locator('[data-action="open-win"][data-win-type="stats"]').first.click()
            budget_tab = p.locator('#body-win_stats [data-action="set-stats-sub"][data-sub="budget"]')
            if budget_tab.count() > 0:
                budget_tab.first.click()
            require_locator(p, "#body-win_stats svg.chart-donut-lg", "Budget donut chart svg.chart-donut-lg missing")
            stats_text = p.locator("#body-win_stats").first.text_content() or ""
            assert ("会計年度任用職員報酬" in stats_text and "定員外" in stats_text), (
                "Budget chart legend must include 会計年度任用職員報酬（定員外...）"
            )
            fiscal_monthly_cost = p.evaluate(
                """() => {
                    const st = window.GovSim.App.state;
                    const org = window.GovSim.UI.getActiveOrg(st);
                    return window.GovSim.Sim.computeMonthlyFinance(st, org).fiscalStaffCost;
                }"""
            )
            assert 30 <= fiscal_monthly_cost <= 80, (
                f"2 fiscal staff monthly cost expected ~40万円/月, got {fiscal_monthly_cost}"
            )

            # 5. Switch to org_ministry -> wages MUST still be 16万円 / 24万円 (not macro-inflated 5,327万円!)
            p.locator('#chrome-org-tabs [data-action="switch-org"][data-org-id="org_ministry"]').first.click()
            p.locator('[data-action="open-win"][data-win-type="hr"]').first.click()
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
            assert min_wages["id"] == "org_ministry", f"Failed to switch to org_ministry: {min_wages}"
            assert min_wages["part"] == 16 and min_wages["full"] == 24, (
                f"org_ministry fiscal wages must be 16/24万円/月, got {min_wages}"
            )
            min_hr_text = p.locator("#body-win_hr").first.text_content() or ""
            assert ("16万円" in min_hr_text or "16万" in min_hr_text) and ("24万円" in min_hr_text or "24万" in min_hr_text), (
                "org_ministry HR fiscal tab must display realistic 16万円 & 24万円 wages"
            )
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
            # Import real v0.3.0 autosave.json via #save-file-input (read-only fixture)
            p.locator("#save-file-input").set_input_files(autosave_path)
            p.wait_for_function(
                "() => window.GovSim.App.state && window.GovSim.App.state.activeOrgId === 'org_prefecture'",
                timeout=8000,
            )

            # Verify toast & lazy geoMap initialization
            toast_text = p.locator("#toast-root").first.text_content() or ""
            assert "読込" in toast_text or "ロード" in toast_text, f"Expected load toast, got {toast_text!r}"

            gm_check = p.evaluate(
                """() => {
                    const st = window.GovSim.App.state;
                    const gm = st.geoMap;
                    return {
                        hasGeoMap: Boolean(gm && gm.national && gm.prefecture && gm.municipality),
                        natCount: gm && gm.national ? gm.national.zones.length : 0,
                        prefCount: gm && gm.prefecture ? gm.prefecture.zones.length : 0,
                        muniCount: gm && gm.municipality ? gm.municipality.zones.length : 0
                    };
                }"""
            )
            assert gm_check["hasGeoMap"], f"Legacy v0.3.0 import must lazily initialize geoMap: {gm_check}"

            # Open map window & click a zone
            require_locator(p, '[data-action="open-win"][data-win-type="map"]', "Map dock button missing").first.click()
            require_locator(p, "#body-win_map svg.geo-map-svg", "Map SVG missing after legacy import")
            first_zone = require_locator(
                p,
                '#body-win_map svg.geo-map-svg [data-action="map-select-region"][data-region-id]',
                "Clickable zone missing in SVG after legacy import",
            )
            first_zone.first.click()
            insp = require_locator(p, "#body-win_map .map-inspector-scroll", "Map inspector missing after zone click")
            assert len((insp.first.text_content() or "").strip()) > 20, "Map inspector empty after clicking zone"

            # Save to browser & verify stripped derived caches + compact geoMap + size < 2400 KB
            p.locator('[data-action="open-win"][data-win-type="saveload"]').first.click()
            require_locator(p, '#body-win_saveload [data-action="save-browser"]', "save-browser button missing").first.click()
            raw = p.evaluate(f"() => window.localStorage.getItem({STORAGE_KEY!r})")
            assert raw and len(raw) > 1000, "localStorage save payload missing after save-browser"

            size_kb = len(raw.encode("utf-8")) / 1024.0
            assert size_kb < 2400.0, f"Migrated save size {size_kb:.1f} KB exceeds 2400 KB"
            parsed = json.loads(raw)
            assert "geoMap" in parsed and parsed["geoMap"], "Saved payload must preserve geoMap"
            gm_bytes = len(json.dumps(parsed["geoMap"], ensure_ascii=False).encode("utf-8"))
            assert gm_bytes < 45000, f"Serialized geoMap too large: {gm_bytes} bytes"
            assert "mapRuntime" not in parsed, "Top-level mapRuntime must be stripped"
            for o in parsed.get("organizations", []):
                for banned in ("spatialSummary", "zoneDemands", "mapRuntime", "domainBreakdowns"):
                    assert banned not in o, f"Derived key {banned!r} was not stripped from org {o.get('id')}"
                for u in o.get("units", []):
                    assert "agg" not in u and "diagnostics" not in u, "Derived unit caches not stripped"

            h.assert_no_errors("T4-S5 legacy v0.3.0 autosave import")

    def s6b_five_year_browser_reload():
        assert five_year_save_path and os.path.isfile(five_year_save_path), (
            "5-year serialized save artifact from T4-S6A was not generated (likely failed in T4-S6A due to unimplemented v1.4.0 GeoMap)"
        )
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
            assert expected_year in date_text, (
                f"#chrome-date-display expected Year {expected_year} (+5y), got {date_text!r}"
            )

            # Open Map window and verify SVG renders cleanly on 5-year save
            require_locator(p, '[data-action="open-win"][data-win-type="map"]', "Map dock button missing on 5y save").first.click()
            svg = require_locator(p, "#body-win_map svg.geo-map-svg", "Map SVG missing on 5y save")
            box = svg.first.bounding_box()
            assert box and box["width"] > 200 and box["height"] > 150, f"Invalid 5y map SVG box: {box}"

            # Open Stats window and verify long-term trend chart renders cleanly
            p.locator('[data-action="open-win"][data-win-type="stats"]').first.click()
            trend_tab = p.locator('#body-win_stats [data-action="set-stats-sub"][data-sub="trend"]')
            if trend_tab.count() > 0:
                trend_tab.first.click()
            require_locator(p, "#body-win_stats svg", "Stats trend SVG missing on 5y save")

            h.assert_no_errors("T4-S6B 5-year campaign browser reload")

    return [
        ("T4-S1", "Desktop (1440x900) & WQHD (2560x1440) boot, rem scaling, tiling & zero-error workspace", s1_boot_responsive),
        ("T4-S2", "3-scale map navigation, choropleth layers, domain filter, zoom, regenerate & drill-down", s2_interactive_map_controls),
        ("T4-S3", "Zone dossier, pre-line tooltip, 1-click regional office placement, reorg, focus & reload persistence", s3_dossier_placement_reorg_persistence),
        ("T4-S4", "Fiscal staff hiring UI across all 3 entrypoints, org_ministry wages, tooltips & budget donut chart", s4_fiscal_ui_all_entrypoints),
        ("T4-S5", "Real legacy saves/autosave.json (v0.3.0) browser import, map lazy-init & save cache strip", s5_legacy_autosave_import),
        ("T4-S6B", "5-year campaign save browser reload spot-check (date +5y, map SVG, stats trend, 0 errors)", s6b_five_year_browser_reload),
    ]


def main():
    parser = argparse.ArgumentParser(description="Tier 4 Playwright browser E2E scenarios for GovSim")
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
