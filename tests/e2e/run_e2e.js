#!/usr/bin/env node
'use strict';

const { cleanupActiveResources } = require('./helpers');
const { buildTier1Suite } = require('./tier1_features');
const { buildTier2Suite } = require('./tier2_boundaries');
const { buildTier3Suite } = require('./tier3_combinations');
const { buildTier4Runner } = require('./tier4_scenarios');

const TIER_LABELS = {
  1: 'Tier 1 — Isolated Feature Coverage',
  2: 'Tier 2 — Boundary, Edge & Anti-Exploit Cases',
  3: 'Tier 3 — Cross-Feature Pairwise Combinations',
  4: 'Tier 4 — Real-World Application Scenarios (Chromium + Multi-Year Campaign)'
};

function printHelp() {
  console.log(`GovSim v1.4.0 Opaque-Box E2E Test Runner

Usage:
  node tests/e2e/run_e2e.js [options]

Options:
  --tier <1|2|3|4|all>   Tiers to execute (supports comma-separated, e.g. 1,3). Default: all
  --filter <substring>   Run only tests whose ID or name contains substring (case-insensitive)
  --json                 Emit machine-readable JSON report to stdout
  --verbose              Print full stack traces on test failures
  -h, --help             Show this help message

Exit codes:
  0  All executed tests passed (total > 0 && failed === 0)
  1  One or more tests failed (or 0 tests matched filter)
  2  Invalid CLI arguments`);
}

function parseArgs(argv) {
  const opts = {
    tiers: [1, 2, 3, 4],
    filter: null,
    json: false,
    verbose: false,
    help: false
  };

  let i = 0;
  while (i < argv.length) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') {
      opts.help = true;
      return opts;
    }
    if (arg === '--json') {
      opts.json = true;
      i++;
      continue;
    }
    if (arg === '--verbose' || arg === '-v') {
      opts.verbose = true;
      i++;
      continue;
    }
    if (arg === '--tier' || arg.startsWith('--tier=')) {
      const val = arg.includes('=') ? arg.slice('--tier='.length) : argv[++i];
      if (!val || val.startsWith('--')) {
        throw new Error('Missing value for --tier (expected 1|2|3|4|all)');
      }
      if (val.toLowerCase() === 'all') {
        opts.tiers = [1, 2, 3, 4];
      } else {
        const parts = val.split(',').map((s) => s.trim()).filter(Boolean);
        if (parts.length === 0) {
          throw new Error(`Invalid --tier value: ${val}`);
        }
        const parsed = [];
        for (const p of parts) {
          if (!/^[1-4]$/.test(p)) {
            throw new Error(`Invalid --tier value: ${p} (allowed: 1, 2, 3, 4, all)`);
          }
          const n = Number(p);
          if (!parsed.includes(n)) parsed.push(n);
        }
        parsed.sort((a, b) => a - b);
        opts.tiers = parsed;
      }
      i++;
      continue;
    }
    if (arg === '--filter' || arg.startsWith('--filter=')) {
      const val = arg.includes('=') ? arg.slice('--filter='.length) : argv[++i];
      if (!val || val.startsWith('--')) {
        throw new Error('Missing value for --filter');
      }
      opts.filter = val;
      i++;
      continue;
    }
    throw new Error(`Unknown CLI argument: ${arg}`);
  }
  return opts;
}

function getTierRunner(tier) {
  if (tier === 1) return buildTier1Suite();
  if (tier === 2) return buildTier2Suite();
  if (tier === 3) return buildTier3Suite();
  if (tier === 4) return buildTier4Runner();
  throw new Error(`Unsupported tier: ${tier}`);
}

async function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`CLI Error: ${err.message}`);
    console.error('Run with --help for usage.');
    process.exit(2);
  }

  if (opts.help) {
    printHelp();
    process.exit(0);
  }

  const startMs = Date.now();
  const allResults = [];
  const tierSummaries = [];

  try {
    for (const tier of opts.tiers) {
      if (!opts.json) {
        console.log(`\n=== ${TIER_LABELS[tier]} ===`);
      }
      const runner = getTierRunner(tier);
      const t0 = Date.now();
      const tierResults = await runner.run({
        filter: opts.filter,
        onResult: (rec) => {
          if (!opts.json) {
            const status = rec.ok ? 'PASS' : 'FAIL';
            const line = `[T${rec.tier}] ${status} ${rec.id} ${rec.name} (${rec.durationMs}ms)`;
            console.log(line);
            if (!rec.ok && rec.error) {
              console.log(`       -> ${rec.error}`);
              if (opts.verbose && rec.stack) {
                const indented = rec.stack.split('\n').map((l) => `          ${l}`).join('\n');
                console.log(indented);
              }
            }
          }
        }
      });

      const passed = tierResults.filter((r) => r.ok).length;
      const failed = tierResults.length - passed;
      tierSummaries.push({
        tier,
        label: TIER_LABELS[tier],
        total: tierResults.length,
        passed,
        failed,
        durationMs: Date.now() - t0
      });
      allResults.push(...tierResults);
    }
  } finally {
    await cleanupActiveResources();
  }

  const total = allResults.length;
  const passed = allResults.filter((r) => r.ok).length;
  const failed = total - passed;
  const elapsedMs = Date.now() - startMs;

  const summary = {
    ok: total > 0 && failed === 0,
    tiersRequested: opts.tiers,
    filter: opts.filter,
    total,
    passed,
    failed,
    elapsedMs,
    tiers: tierSummaries,
    results: allResults.map(({ id, name, tier, ok, error, durationMs }) => ({
      id, name, tier, ok, error: error || null, durationMs
    }))
  };

  if (opts.json) {
    console.log(JSON.stringify(summary, null, 2));
  } else {
    console.log('\n========================================');
    console.log('E2E Test Summary');
    console.log('========================================');
    for (const ts of tierSummaries) {
      console.log(`  Tier ${ts.tier}: ${ts.passed}/${ts.total} passed, ${ts.failed} failed (${ts.durationMs}ms)`);
    }
    console.log('----------------------------------------');
    console.log(`  TOTAL : ${passed}/${total} passed, ${failed} failed (${(elapsedMs / 1000).toFixed(2)}s)`);
    if (total === 0) {
      console.log('  STATUS: FAIL (0 tests matched filter)');
    } else {
      console.log(`  STATUS: ${failed === 0 ? 'PASS' : 'FAIL'}`);
    }
    console.log('========================================');
  }

  process.exit(summary.ok ? 0 : 1);
}

main().catch(async (err) => {
  await cleanupActiveResources();
  console.error(`Fatal E2E runner error: ${err && err.stack ? err.stack : err}`);
  process.exit(1);
});
