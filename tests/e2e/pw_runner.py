#!/usr/bin/env python3
"""Reusable Playwright Chromium session & error-collector harness for GovSim E2E tests."""

import json
import signal
import sys
import time
import traceback
from contextlib import contextmanager
from playwright.sync_api import sync_playwright


DEFAULT_TIMEOUT_MS = 5000


def _is_expected_ping_404_console(msg) -> bool:
    """Ignore ONLY the expected /api/ping 404 console error emitted by main.js disk-API probe."""
    try:
        loc = msg.location or {}
        url = loc.get("url", "") or ""
        text = msg.text or ""
        if url.endswith("/api/ping") and "404" in text:
            return True
    except Exception:
        pass
    return False


def _is_expected_http_noise(url: str, status: int) -> bool:
    """Ignore ONLY /api/ping 404 and /favicon.ico 204/404."""
    if url.endswith("/api/ping") and status == 404:
        return True
    if url.endswith("/favicon.ico") and status in (204, 404):
        return True
    return False


class PageHandle:
    """Isolated BrowserContext + Page wrapper with strict runtime/network error collection."""

    def __init__(self, context, page):
        self.context = context
        self.page = page
        self.pageerrors = []
        self.console_errors = []
        self.request_failures = []
        self.bad_responses = []
        self._closed = False

        page.set_default_timeout(DEFAULT_TIMEOUT_MS)
        page.set_default_navigation_timeout(15000)

        page.on("pageerror", self._on_pageerror)
        page.on("console", self._on_console)
        page.on("requestfailed", self._on_requestfailed)
        page.on("response", self._on_response)

    def _on_pageerror(self, err):
        self.pageerrors.append(str(err))

    def _on_console(self, msg):
        if msg.type == "error":
            if _is_expected_ping_404_console(msg):
                return
            loc = msg.location or {}
            self.console_errors.append(
                f"{msg.text} (url={loc.get('url', '')}, line={loc.get('lineNumber', '')})"
            )

    def _on_requestfailed(self, req):
        url = req.url or ""
        if url.endswith("/api/ping") or url.endswith("/favicon.ico"):
            return
        failure = req.failure
        self.request_failures.append(f"{req.method} {url} ({failure})")

    def _on_response(self, res):
        status = res.status
        url = res.url or ""
        if status >= 400:
            if _is_expected_http_noise(url, status):
                return
            self.bad_responses.append(f"HTTP {status} {url}")

    def assert_no_errors(self, label: str = ""):
        problems = []
        if self.pageerrors:
            problems.append(f"pageerrors={self.pageerrors}")
        if self.console_errors:
            problems.append(f"console_errors={self.console_errors}")
        if self.request_failures:
            problems.append(f"request_failures={self.request_failures}")
        if self.bad_responses:
            problems.append(f"bad_responses={self.bad_responses}")
        if problems:
            prefix = f"[{label}] " if label else ""
            raise AssertionError(f"{prefix}Browser runtime/network errors detected: " + "; ".join(problems))

    def close(self):
        if self._closed:
            return
        self._closed = True
        try:
            self.page.close()
        except Exception:
            pass
        try:
            self.context.close()
        except Exception:
            pass


class BrowserSession:
    """Context manager managing a single Chromium process and isolated per-test BrowserContexts."""

    def __init__(self, base_url: str, viewport=(1440, 900)):
        self.base_url = base_url.rstrip("/")
        self.default_viewport = {"width": viewport[0], "height": viewport[1]}
        self._pw = None
        self._browser = None
        self._handles = []
        self._prev_sigterm = None
        self._prev_sigint = None

    def _handle_signal(self, signum, _frame):
        self.close()
        sys.exit(128 + signum)

    def __enter__(self):
        self._prev_sigterm = signal.signal(signal.SIGTERM, self._handle_signal)
        self._prev_sigint = signal.signal(signal.SIGINT, self._handle_signal)
        self._pw = sync_playwright().start()
        try:
            self._browser = self._pw.chromium.launch(headless=True)
        except Exception:
            self._browser = self._pw.chromium.launch(
                headless=True,
                args=["--no-sandbox", "--disable-dev-shm-usage"],
            )
        return self

    def __exit__(self, _exc_type, _exc, _tb):
        self.close()
        try:
            if self._prev_sigterm is not None:
                signal.signal(signal.SIGTERM, self._prev_sigterm)
            if self._prev_sigint is not None:
                signal.signal(signal.SIGINT, self._prev_sigint)
        except Exception:
            pass
        return False

    def close(self):
        for h in list(self._handles):
            try:
                h.close()
            except Exception:
                pass
        self._handles.clear()
        if self._browser is not None:
            try:
                self._browser.close()
            except Exception:
                pass
            self._browser = None
        if self._pw is not None:
            try:
                self._pw.stop()
            except Exception:
                pass
            self._pw = None

    def new_page(
        self,
        viewport=None,
        dismiss_newgame: bool = False,
        tier: str = None,
        mode: str = None,
        difficulty: str = "normal",
        start_year: int = 2025,
        initial_storage: dict = None,
    ) -> PageHandle:
        vp = (
            {"width": viewport[0], "height": viewport[1]}
            if viewport is not None
            else dict(self.default_viewport)
        )
        context = self._browser.new_context(viewport=vp)
        if initial_storage:
            serialized = json.dumps(initial_storage)
            context.add_init_script(
                f"""(() => {{
                    const data = {serialized};
                    for (const [k, v] of Object.entries(data)) {{
                        window.localStorage.setItem(k, String(v));
                    }}
                }})();"""
            )

        page = context.new_page()
        handle = PageHandle(context, page)
        self._handles.append(handle)

        page.goto(f"{self.base_url}/index.html", wait_until="networkidle")
        page.wait_for_function(
            "() => Boolean(window.GovSim && window.GovSim.App && window.GovSim.App.state)"
        )
        page.wait_for_function(
            "() => { const el = document.getElementById('chrome-date-display'); return Boolean(el && el.textContent && el.textContent.trim().length > 0); }"
        )

        if dismiss_newgame:
            ng = page.locator("#dom-win_newgame")
            if ng.count() > 0 and ng.is_visible():
                if difficulty:
                    btn = page.locator(
                        f'#ng-diff-grid [data-action="pick-ng-difficulty"][data-difficulty="{difficulty}"]'
                    )
                    if btn.count() > 0:
                        btn.first.click()
                if tier:
                    btn = page.locator(
                        f'#ng-org-grid [data-action="pick-ng-org"][data-tier="{tier}"]'
                    )
                    if btn.count() > 0:
                        btn.first.click()
                if mode:
                    btn = page.locator(
                        f'#newgame-form-box [data-action="pick-ng-mode"][data-mode="{mode}"]'
                    )
                    if btn.count() > 0:
                        btn.first.click()
                if start_year:
                    btn = page.locator(
                        f'#ng-year-grid [data-action="pick-ng-year"][data-year="{start_year}"]'
                    )
                    if btn.count() > 0:
                        btn.first.click()
                start_btn = page.locator('[data-action="start-newgame-confirm"]')
                if start_btn.count() > 0:
                    start_btn.first.click()
                    page.wait_for_function(
                        "() => { const el = document.getElementById('dom-win_newgame'); return !el || el.style.display === 'none'; }"
                    )
                else:
                    close_btn = page.locator('#dom-win_newgame [data-action="win-close"]')
                    if close_btn.count() > 0:
                        close_btn.first.click()

        return handle

    @contextmanager
    def open_page(self, **kwargs):
        handle = self.new_page(**kwargs)
        try:
            yield handle
        finally:
            handle.close()
            if handle in self._handles:
                self._handles.remove(handle)


def run_suite(tier: int, tests, filter_str: str = None):
    """Execute a list of (id, name, fn) tuples and return normalized result dicts."""
    flt = (filter_str or "").strip().lower()
    results = []
    for tid, name, fn in tests:
        if flt and flt not in f"{tid} {name}".lower():
            continue
        t0 = time.monotonic()
        ok = True
        error = None
        stack = None
        try:
            fn()
        except Exception as exc:
            ok = False
            error = str(exc) or exc.__class__.__name__
            stack = traceback.format_exc()
        duration_ms = int((time.monotonic() - t0) * 1000)
        results.append(
            {
                "id": tid,
                "name": name,
                "tier": tier,
                "ok": ok,
                "error": error,
                "stack": stack,
                "durationMs": duration_ms,
            }
        )
    return results


def emit_results(results):
    """Emit structured @@E2E_JSON@@ payload and return process exit code."""
    payload = {"results": results}
    print("@@E2E_JSON@@" + json.dumps(payload, ensure_ascii=False), flush=True)
    return 0 if (len(results) > 0 and all(r["ok"] for r in results)) else 1
