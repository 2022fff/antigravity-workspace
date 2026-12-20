'use strict';

const fs = require('fs');
const vm = require('vm');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');

const E2E_DIR = __dirname;
const ROOT = path.resolve(E2E_DIR, '../..');
const SIM_DIR = path.join(ROOT, 'src/gov-org-sim');
const SAVES_DIR = path.join(ROOT, 'saves');
const STORAGE_KEY = 'gov_org_sim_save_v3';

// Precise stale fiscal regex (per Explorer 3) avoiding false positives on unrelated comments/achievements.
const STALE_FISCAL_REGEX = /正職員比48%|48%報酬|報酬48%|正職員比72%|72%報酬|報酬72%|65%出力|処理力\s*65%|90%出力|処理力\s*90%/;

// Contract 2 domain spatial sensitivity classification (9 field + 3 moderate + 5 hq = 17).
const FIELD_DOMAINS = [
  'civil_reg', 'disaster', 'infra_urban', 'health_infect',
  'medical_hosp', 'elder_welfare', 'child_edu', 'env_sanitation', 'agri_region'
];
const MODERATE_DOMAINS = ['tax_rev', 'industry_tour', 'pr_citizen'];
const HQ_DOMAINS = ['budget_fin', 'hr_labor', 'legal_audit', 'digital_dx', 'general_affairs'];

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8'
};

// Track active servers & child process groups for guaranteed teardown on SIGINT/SIGTERM.
const activeServers = new Set();
const activeChildren = new Set();
let signalHandlersInstalled = false;

function killProcessGroup(pid, sig) {
  if (!pid) return;
  try {
    process.kill(-pid, sig);
  } catch (_) {
    try {
      process.kill(pid, sig);
    } catch (__) {
      // already exited
    }
  }
}

async function cleanupActiveResources() {
  for (const child of Array.from(activeChildren)) {
    killProcessGroup(child.pid, 'SIGKILL');
    activeChildren.delete(child);
  }
  const closers = Array.from(activeServers).map((srv) => srv.close().catch(() => {}));
  await Promise.all(closers);
}

function ensureSignalHandlers() {
  if (signalHandlersInstalled) return;
  signalHandlersInstalled = true;
  const onSignal = (sig) => {
    for (const child of Array.from(activeChildren)) {
      killProcessGroup(child.pid, 'SIGKILL');
    }
    for (const srv of Array.from(activeServers)) {
      try { srv.destroySync(); } catch (_) {}
    }
    process.exit(sig === 'SIGINT' ? 130 : 143);
  };
  process.on('SIGINT', () => onSignal('SIGINT'));
  process.on('SIGTERM', () => onSignal('SIGTERM'));
}

/* =========================
   Assertions
   ========================= */

class AssertionError extends Error {
  constructor(message) {
    super(message);
    this.name = 'AssertionError';
  }
}

function assert(cond, msg) {
  if (!cond) {
    throw new AssertionError(msg || 'Assertion failed');
  }
}

function assertEqual(actual, expected, msg) {
  if (actual !== expected) {
    const prefix = msg ? `${msg}: ` : '';
    throw new AssertionError(`${prefix}expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

function assertRange(val, min, max, msg) {
  if (typeof val !== 'number' || Number.isNaN(val) || !Number.isFinite(val) || val < min || val > max) {
    const prefix = msg ? `${msg}: ` : '';
    throw new AssertionError(`${prefix}expected finite number in [${min}, ${max}], got ${val}`);
  }
}

function assertIncludes(haystack, needle, msg) {
  const ok = typeof haystack === 'string'
    ? haystack.includes(needle)
    : Array.isArray(haystack) && haystack.includes(needle);
  if (!ok) {
    const prefix = msg ? `${msg}: ` : '';
    throw new AssertionError(`${prefix}expected to include ${JSON.stringify(needle)}`);
  }
}

function assertNotIncludes(haystack, needle, msg) {
  const found = typeof haystack === 'string'
    ? haystack.includes(needle)
    : Array.isArray(haystack) && haystack.includes(needle);
  if (found) {
    const prefix = msg ? `${msg}: ` : '';
    throw new AssertionError(`${prefix}expected NOT to include ${JSON.stringify(needle)}`);
  }
}

function assertFinite(val, msg) {
  if (typeof val !== 'number' || !Number.isFinite(val)) {
    const prefix = msg ? `${msg}: ` : '';
    throw new AssertionError(`${prefix}expected finite number, got ${val}`);
  }
}

function assertNoNaN(obj, label = 'value') {
  const seen = new WeakSet();
  function walk(val, pathStr) {
    if (typeof val === 'number') {
      if (Number.isNaN(val) || !Number.isFinite(val)) {
        throw new AssertionError(`Non-finite number (${val}) at ${pathStr}`);
      }
      return;
    }
    if (!val || typeof val !== 'object') return;
    if (seen.has(val)) return;
    seen.add(val);
    if (Array.isArray(val)) {
      for (let i = 0; i < val.length; i++) {
        walk(val[i], `${pathStr}[${i}]`);
      }
    } else {
      for (const k of Object.keys(val)) {
        walk(val[k], `${pathStr}.${k}`);
      }
    }
  }
  walk(obj, label);
}

/**
 * Normalizes a GeoMap.FIELD_SENSITIVITY[domainId] entry regardless of whether the
 * implementation uses { category, weight }, { type, weight }, { sensitivity, weight },
 * or a plain category string ('field' | 'moderate' | 'hq').
 */
function normalizeFieldSensitivityEntry(entry) {
  if (typeof entry === 'string') {
    const weightMap = { field: 1.0, moderate: 0.45, hq: 0.0 };
    return { category: entry, weight: weightMap[entry] };
  }
  if (entry && typeof entry === 'object') {
    const category = entry.category || entry.type || entry.kind || entry.level || entry.sensitivity || null;
    const weight = typeof entry.weight === 'number'
      ? entry.weight
      : (typeof entry.decay === 'number' ? entry.decay : undefined);
    return { category, weight };
  }
  return { category: null, weight: undefined };
}

/* =========================
   Script Discovery & VM Loader
   ========================= */

function discoverScriptsFromHtml(simDir = SIM_DIR) {
  const htmlPath = path.join(simDir, 'index.html');
  const html = fs.readFileSync(htmlPath, 'utf8');
  const scripts = [...html.matchAll(/<script\s+[^>]*src=["']([^"']+)["'][^>]*>\s*<\/script>/gi)].map((m) => m[1]);
  const missing = scripts.filter((s) => !fs.existsSync(path.join(simDir, s)));
  return { html, scripts, missing };
}

function createMemoryStorage(initial = {}) {
  const store = new Map();
  for (const [k, v] of Object.entries(initial || {})) {
    store.set(String(k), String(v));
  }
  return {
    get length() {
      return store.size;
    },
    getItem(k) {
      const key = String(k);
      return store.has(key) ? store.get(key) : null;
    },
    setItem(k, v) {
      store.set(String(k), String(v));
    },
    removeItem(k) {
      store.delete(String(k));
    },
    clear() {
      store.clear();
    },
    key(idx) {
      const keys = Array.from(store.keys());
      return idx >= 0 && idx < keys.length ? keys[idx] : null;
    },
    _dump() {
      return Object.fromEntries(store.entries());
    }
  };
}

function createMockElement(id, tagName = 'DIV') {
  const classes = new Set();
  const attrs = Object.create(null);
  const styleProps = Object.create(null);
  const el = {
    id: id || '',
    tagName: String(tagName || 'DIV').toUpperCase(),
    innerHTML: '',
    textContent: '',
    value: '',
    checked: false,
    disabled: false,
    clientWidth: 1440,
    clientHeight: 900,
    scrollWidth: 1440,
    scrollHeight: 900,
    scrollTop: 0,
    scrollLeft: 0,
    parentNode: null,
    children: [],
    dataset: Object.create(null),
    attrs,
    style: new Proxy(styleProps, {
      get(target, prop) {
        if (prop === 'setProperty') return (k, v) => { target[k] = String(v); };
        if (prop === 'getPropertyValue') return (k) => target[k] || '';
        if (prop === 'removeProperty') return (k) => { delete target[k]; };
        return target[prop] !== undefined ? target[prop] : '';
      },
      set(target, prop, val) {
        target[prop] = val;
        return true;
      }
    }),
    classList: {
      add(...names) { names.forEach((n) => n && classes.add(String(n))); },
      remove(...names) { names.forEach((n) => classes.delete(String(n))); },
      toggle(name, force) {
        const key = String(name);
        if (force === true) { classes.add(key); return true; }
        if (force === false) { classes.delete(key); return false; }
        if (classes.has(key)) { classes.delete(key); return false; }
        classes.add(key);
        return true;
      },
      contains(name) { return classes.has(String(name)); }
    },
    setAttribute(k, v) {
      attrs[String(k)] = String(v);
      if (k === 'class') {
        classes.clear();
        String(v).split(/\s+/).filter(Boolean).forEach((c) => classes.add(c));
      }
    },
    getAttribute(k) {
      return Object.prototype.hasOwnProperty.call(attrs, String(k)) ? attrs[String(k)] : null;
    },
    removeAttribute(k) {
      delete attrs[String(k)];
    },
    appendChild(child) {
      if (child && typeof child === 'object') {
        if (child.parentNode && child.parentNode !== el) {
          child.parentNode.removeChild(child);
        }
        child.parentNode = el;
        el.children.push(child);
      }
      return child;
    },
    removeChild(child) {
      const idx = el.children.indexOf(child);
      if (idx >= 0) {
        el.children.splice(idx, 1);
        if (child) child.parentNode = null;
      }
      return child;
    },
    remove() {
      if (el.parentNode) el.parentNode.removeChild(el);
    },
    getBoundingClientRect() {
      return { left: 0, top: 0, width: 120, height: 32, right: 120, bottom: 32 };
    },
    closest() { return null; },
    click() {},
    focus() {},
    blur() {},
    addEventListener() {},
    removeEventListener() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
    contains(other) {
      if (other === el) return true;
      return el.children.some((c) => c === other || (typeof c.contains === 'function' && c.contains(other)));
    }
  };
  return el;
}

async function loadAppInVm(opts = {}) {
  const {
    initialStorage = {},
    innerWidth = 1440,
    innerHeight = 900,
    skipInit = false,
    simDir = SIM_DIR
  } = opts;

  const { html, scripts, missing } = discoverScriptsFromHtml(simDir);
  if (missing.length > 0) {
    throw new Error(`index.html references missing script(s): ${missing.join(', ')}`);
  }

  const elMap = Object.create(null);
  const localStorage = createMemoryStorage(initialStorage);
  const timeouts = new Set();
  const intervals = new Set();
  let fakeTimerId = 1;

  const docEl = createMockElement('html', 'HTML');
  docEl.clientWidth = innerWidth;
  docEl.clientHeight = innerHeight;
  const bodyEl = createMockElement('body', 'BODY');
  bodyEl.clientWidth = innerWidth;
  bodyEl.clientHeight = innerHeight;

  const ctx = {
    console,
    Math,
    Date,
    JSON,
    Intl,
    structuredClone: typeof structuredClone === 'function'
      ? structuredClone
      : (v) => JSON.parse(JSON.stringify(v)),
    Blob: typeof Blob !== 'undefined' ? Blob : class MockBlob {
      constructor(parts, options) {
        this.parts = parts || [];
        this.type = (options && options.type) || '';
        this.size = this.parts.reduce((acc, p) => acc + Buffer.byteLength(String(p), 'utf8'), 0);
      }
    },
    URL: {
      createObjectURL: () => 'blob:mock-url',
      revokeObjectURL: () => {}
    },
    performance: { now: () => Date.now() },
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    setTimeout: () => {
      const id = fakeTimerId++;
      timeouts.add(id);
      return id;
    },
    clearTimeout: (id) => { timeouts.delete(id); },
    setInterval: () => {
      const id = fakeTimerId++;
      intervals.add(id);
      return id;
    },
    clearInterval: (id) => { intervals.delete(id); },
    location: { protocol: 'http:', href: 'http://127.0.0.1/index.html', origin: 'http://127.0.0.1' },
    fetch: () => Promise.resolve({ ok: false, status: 404, json: async () => ({}) }),
    localStorage,
    indexedDB: undefined,
    innerWidth,
    innerHeight,
    _onLoad: null,
    addEventListener: (ev, fn) => {
      if (ev === 'DOMContentLoaded') ctx._onLoad = fn;
    },
    removeEventListener: () => {},
    document: {
      documentElement: docEl,
      body: bodyEl,
      activeElement: null,
      getElementById: (id) => {
        if (!elMap[id]) {
          const el = createMockElement(id);
          el.clientWidth = innerWidth;
          el.clientHeight = innerHeight;
          elMap[id] = el;
        }
        return elMap[id];
      },
      createElement: (tag) => createMockElement('', tag),
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener: () => {},
      removeEventListener: () => {}
    }
  };

  ctx.window = ctx;
  ctx.self = ctx;
  ctx.globalThis = ctx;

  vm.createContext(ctx);
  for (const s of scripts) {
    const code = fs.readFileSync(path.join(simDir, s), 'utf8');
    vm.runInContext(code, ctx, { filename: s });
  }

  if (!skipInit && typeof ctx._onLoad === 'function') {
    await ctx._onLoad();
  }

  let destroyed = false;
  function destroy() {
    if (destroyed) return;
    destroyed = true;
    try {
      if (ctx.GovSim && ctx.GovSim.App && typeof ctx.GovSim.App.setSpeed === 'function') {
        ctx.GovSim.App.setSpeed(0);
      }
    } catch (_) {
      // ignore teardown errors
    }
    timeouts.clear();
    intervals.clear();
  }

  return {
    ctx,
    GovSim: ctx.GovSim || {},
    elMap,
    scripts,
    html,
    localStorage,
    destroy
  };
}

/* =========================
   Static HTTP Server (127.0.0.1:0)
   ========================= */

async function startStaticServer(opts = {}) {
  ensureSignalHandlers();
  const rootDir = path.resolve(opts.rootDir || SIM_DIR);
  const sockets = new Set();

  const server = http.createServer((req, res) => {
    const rawUrl = (req.url || '/').split('?')[0];
    let pathname;
    try {
      pathname = decodeURIComponent(rawUrl);
    } catch (_) {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Bad Request');
      return;
    }

    if (pathname === '/favicon.ico') {
      res.writeHead(204);
      res.end();
      return;
    }

    if (pathname === '/api' || pathname.startsWith('/api/')) {
      res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end('{"error":"not_found"}');
      return;
    }

    if (pathname === '/') pathname = '/index.html';

    const rel = pathname.replace(/^\/+/, '');
    const resolved = path.resolve(rootDir, rel);
    if (resolved !== rootDir && !resolved.startsWith(rootDir + path.sep)) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Forbidden');
      return;
    }

    fs.stat(resolved, (err, stat) => {
      if (err || !stat.isFile()) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
        return;
      }
      const ext = path.extname(resolved).toLowerCase();
      const ct = MIME_TYPES[ext] || 'application/octet-stream';
      res.writeHead(200, {
        'Content-Type': ct,
        'Cache-Control': 'no-store'
      });
      const stream = fs.createReadStream(resolved);
      stream.on('error', () => {
        if (!res.headersSent) res.writeHead(500);
        res.end();
      });
      stream.pipe(res);
    });
  });

  server.on('connection', (sock) => {
    sockets.add(sock);
    sock.on('close', () => sockets.delete(sock));
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.removeListener('error', reject);
      resolve();
    });
  });

  const addr = server.address();
  const handle = {
    url: `http://127.0.0.1:${addr.port}`,
    port: addr.port,
    destroySync() {
      for (const s of Array.from(sockets)) {
        try { s.destroy(); } catch (_) {}
      }
      sockets.clear();
      try { server.close(); } catch (_) {}
      activeServers.delete(handle);
    },
    close() {
      activeServers.delete(handle);
      for (const s of Array.from(sockets)) {
        try { s.destroy(); } catch (_) {}
      }
      sockets.clear();
      return new Promise((resolve) => {
        try {
          server.close(() => resolve());
        } catch (_) {
          resolve();
        }
      });
    }
  };
  activeServers.add(handle);
  return handle;
}

/* =========================
   Node -> Python Playwright Bridge
   ========================= */

async function runBrowserSuite(pyScriptPath, opts = {}) {
  ensureSignalHandlers();
  const timeoutMs = opts.timeoutMs || 150_000;
  const server = await startStaticServer({ rootDir: opts.rootDir || SIM_DIR });

  try {
    const args = [pyScriptPath, '--base-url', server.url, '--root', ROOT];
    if (opts.filter) {
      args.push('--filter', String(opts.filter));
    }
    if (Array.isArray(opts.extraArgs) && opts.extraArgs.length > 0) {
      args.push(...opts.extraArgs);
    }

    const child = spawn('python3', args, {
      cwd: ROOT,
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, PYTHONUNBUFFERED: '1' }
    });
    activeChildren.add(child);

    let stdout = '';
    let stderr = '';
    let timedOut = false;
    let killTimer = null;

    child.stdout.on('data', (chunk) => { stdout += chunk.toString('utf8'); });
    child.stderr.on('data', (chunk) => { stderr += chunk.toString('utf8'); });

    const timeoutHandle = setTimeout(() => {
      timedOut = true;
      killProcessGroup(child.pid, 'SIGTERM');
      killTimer = setTimeout(() => {
        killProcessGroup(child.pid, 'SIGKILL');
      }, 2000);
    }, timeoutMs);

    const exitCode = await new Promise((resolve) => {
      child.on('error', (err) => {
        stderr += `\nSpawn error: ${err.message}`;
        resolve(-1);
      });
      child.on('close', (code, signal) => {
        resolve(code !== null ? code : (signal ? 128 : 1));
      });
    });

    clearTimeout(timeoutHandle);
    if (killTimer) clearTimeout(killTimer);
    activeChildren.delete(child);

    // Extract last @@E2E_JSON@@ line
    const marker = '@@E2E_JSON@@';
    const lines = stdout.split(/\r?\n/);
    let parsed = null;
    for (let i = lines.length - 1; i >= 0; i--) {
      const idx = lines[i].indexOf(marker);
      if (idx !== -1) {
        const jsonPart = lines[i].slice(idx + marker.length).trim();
        try {
          parsed = JSON.parse(jsonPart);
          break;
        } catch (_) {
          // keep searching earlier lines
        }
      }
    }

    if (parsed && Array.isArray(parsed.results)) {
      return { results: parsed.results, exitCode, stdout, stderr, timedOut };
    }

    const snippet = [
      timedOut ? `Timed out after ${timeoutMs}ms.` : `Python exited with code ${exitCode} without @@E2E_JSON@@ output.`,
      stderr.trim() ? `stderr:\n${stderr.trim().slice(-1200)}` : '',
      stdout.trim() ? `stdout:\n${stdout.trim().slice(-800)}` : ''
    ].filter(Boolean).join('\n');

    return {
      results: [{
        id: opts.fallbackId || 'T4-HARNESS',
        name: opts.fallbackName || `Browser suite (${path.basename(pyScriptPath)})`,
        tier: opts.tier || 4,
        ok: false,
        error: snippet,
        durationMs: 0
      }],
      exitCode,
      stdout,
      stderr,
      timedOut
    };
  } finally {
    await server.close();
  }
}

/* =========================
   Suite Runner & Sim Helpers
   ========================= */

function createSuite(tier) {
  const cases = [];
  return {
    test(id, name, fn) {
      cases.push({ id, name, fn });
    },
    async run(options = {}) {
      const filter = options.filter ? String(options.filter).toLowerCase() : '';
      const onResult = typeof options.onResult === 'function' ? options.onResult : null;
      const results = [];

      for (const tc of cases) {
        if (filter) {
          const hay = `${tc.id} ${tc.name}`.toLowerCase();
          if (!hay.includes(filter)) continue;
        }
        const t0 = Date.now();
        let ok = true;
        let error = null;
        let stack = null;
        try {
          await tc.fn();
        } catch (err) {
          ok = false;
          error = err && err.message ? err.message : String(err);
          stack = err && err.stack ? err.stack : null;
        }
        const durationMs = Date.now() - t0;
        const rec = { id: tc.id, name: tc.name, tier, ok, error, stack, durationMs };
        results.push(rec);
        if (onResult) onResult(rec);
      }
      return results;
    }
  };
}

/**
 * Advances simulation by N days, optionally auto-approving player budgets when due
 * so multi-year runs test the intended feature rather than stalling on provisional mode.
 */
function advanceDays(GovSim, state, days, opts = {}) {
  const autoBudget = opts.autoBudget !== false;
  const { Sim, Parliament } = GovSim;
  for (let i = 0; i < days; i++) {
    if (autoBudget && Parliament) {
      for (const org of state.organizations) {
        if (!org.aiControlled && org.parliament && org.parliament.needsBudgetApprovalSoon) {
          if (typeof Parliament.submitBudgetVoteAction === 'function') {
            const res = Parliament.submitBudgetVoteAction(state, org);
            if (!res || !res.passed) {
              // Ensure draft is balanced and submit again if rejected
              if (org.parliament.draftBudget) {
                org.parliament.draftBudget.publicWorksPct = Math.min(30, org.parliament.draftBudget.publicWorksPct || 24);
                org.parliament.draftBudget.welfareMedPct = Math.min(30, org.parliament.draftBudget.welfareMedPct || 26);
                org.parliament.draftBudget.industryDxPct = Math.min(20, org.parliament.draftBudget.industryDxPct || 16);
              }
              Parliament.submitBudgetVoteAction(state, org);
            }
          }
        }
      }
    }
    Sim.stepDay(state);
  }
}

function advanceToDate(GovSim, state, targetMonth, targetDay, maxDays = 400, opts = {}) {
  for (let i = 0; i < maxDays; i++) {
    if (state.date.month === targetMonth && state.date.day === targetDay && i > 0) {
      return i;
    }
    advanceDays(GovSim, state, 1, opts);
    if (state.date.month === targetMonth && state.date.day === targetDay) {
      return i + 1;
    }
  }
  throw new AssertionError(`Failed to reach date ${targetMonth}/${targetDay} within ${maxDays} days (at ${state.date.year}/${state.date.month}/${state.date.day})`);
}

/**
 * Helper to find the farthest uncovered (or non-HQ) zone from a map layer & coverage summary.
 */
function pickRemoteZone(layer, spatialSummary) {
  assert(layer && Array.isArray(layer.zones) && layer.zones.length > 1, 'Map layer must have multiple zones');
  const uncoveredSet = new Set((spatialSummary && spatialSummary.uncoveredZoneIds) || []);
  const candidates = layer.zones.filter((z) => !z.isHq);
  assert(candidates.length > 0, 'Map layer must have at least one non-HQ zone');
  const uncovered = candidates.filter((z) => uncoveredSet.has(z.id));
  const pool = uncovered.length > 0 ? uncovered : candidates;
  pool.sort((a, b) => (b.distanceFromHq || 0) - (a.distanceFromHq || 0));
  return pool[0];
}

module.exports = {
  ROOT,
  SIM_DIR,
  SAVES_DIR,
  E2E_DIR,
  STORAGE_KEY,
  STALE_FISCAL_REGEX,
  FIELD_DOMAINS,
  MODERATE_DOMAINS,
  HQ_DOMAINS,
  AssertionError,
  assert,
  assertEqual,
  assertRange,
  assertIncludes,
  assertNotIncludes,
  assertFinite,
  assertNoNaN,
  normalizeFieldSensitivityEntry,
  discoverScriptsFromHtml,
  createMemoryStorage,
  createMockElement,
  loadAppInVm,
  startStaticServer,
  runBrowserSuite,
  cleanupActiveResources,
  createSuite,
  advanceDays,
  advanceToDate,
  pickRemoteZone
};
