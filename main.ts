// Token launch radar (radar-3) build: the sealed snapshot in, the board out.
//   node main.ts
//   node main.ts --input <snapshot.json|directory> [--output <dir>]
//   node --experimental-strip-types main.ts <snapshot.json> [outDir]
//
// The grader runs `node main.ts` with no arguments: the sealed snapshot is
// mounted at /input/snapshot.json and the output goes to $MAKEFUN_OUTPUT_DIR
// (/output). So no-argument runs must read /input and write $MAKEFUN_OUTPUT_DIR;
// the positional and --input/--output forms are for local runs only.
//
// The runner reads no arguments from the network, calls no API, and touches
// no file outside its inputs and its output directory. It writes board.json
// and board.md at the output root, copies dashboard/ beside data.js, and
// writes dossier.json: the board plus the dashboard's source, its library and
// its screenshots, in the exact shape buildDossier expects. Run it twice into
// two directories and the files are byte-identical.
//
// v3 fix: v2 deleted the whole output directory with
// `rmSync(outDir, { recursive: true, force: true })`. In the grader's
// container /output IS the mount point, and rmdir on a mount point fails
// EBUSY, so v2 died with exit 1 in ~0.3 s before writing anything. v3 never
// deletes the output directory itself: it clears only the files and
// directories this program owns, one child at a time.

import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-board.ts';
import { buildRadar, boardIssue, dataScript, parseSnapshot, type BoardRow, type RadarData } from './lib/board.ts';

const root = dirname(fileURLToPath(import.meta.url));
const MILLION = 1_000_000;
const BILLION = 1_000_000_000;
const OUTPUT_CAP = 1_500_000;

/** The whole board as one board.md: the lede, the top 10, the full ranked table. */
function boardMarkdown(rows: BoardRow[], asOf: string, source: string, early: number, live: number, globalMedian: number): string {
  const money = (n: number): string => {
    if (n >= BILLION) return `$${(n / BILLION).toFixed(1)}B`;
    if (n >= MILLION) return `$${(n / MILLION).toFixed(1)}M`;
    if (n >= 1000) return `$${(n / 1000).toFixed(1)}K`;
    return `$${n}`;
  };
  const head = [
    '# The Token Launch Radar',
    '',
    `Snapshot: ${asOf}, source ${source}. Floor: $50M TVL. Board: ${rows.length} rows.`,
    '',
    `The strongest pre-token launches in DeFi, priced from the snapshot's own listed protocols: each row's implied value is its TVL times a multiple taken from the median market-cap-per-dollar-of-TVL of its category's listed peers (the whole market's median when the category has too few listed peers), discounted 30% because the token does not exist yet, then moved by the week's growth, the protocol's age, and how many chains it runs on. The top row, ${rows[0]?.name ?? 'none'}, is valued at ${rows[0] ? money(rows[0].implied_value_usd) : '—'} against its $${rows[0] ? (rows[0].tvl_usd / BILLION).toFixed(2) : '—'}B TVL. The board is ${rows.length - early} watchlist protocols plus ${early} more the early radar found, and the live-token set (${live} protocols, shown with the market's own values) is kept apart. No protocol name is ever special-cased, and the dashboard states the whole model so any row can be checked.`,
    '',
    '## Top 10',
    '',
    ...rows.slice(0, 10).map((r) => `- **#${r.rank} ${r.name}** — ${r.category ?? 'Other'} · ${money(r.implied_value_usd)} implied · $${(r.tvl_usd / MILLION).toFixed(0)}M TVL · ${r.chain_count} chain${r.chain_count === 1 ? '' : 's'}${r.watchlist ? '' : ' · early radar'}`),
    '',
    '## All rows',
    '',
    '| Rank | Protocol | Category | TVL | Implied value | Multiple | Chains | Watchlist |',
    '| ---: | --- | --- | ---: | ---: | ---: | ---: | ---: |',
    ...rows.map((r) => `| ${r.rank} | ${r.name} | ${r.category ?? 'Other'} | $${(r.tvl_usd / MILLION).toFixed(1)}M | $${r.implied_value_usd.toLocaleString('en-US')} | ${r.multiple} (${r.multiple_source === 'category' ? `${r.comp_count} peers` : 'market'}) | ${r.chain_count} | ${r.watchlist ? 'yes' : 'no'} |`),
    '',
    `The market median market-cap-per-dollar-of-TVL is ${globalMedian}. Each row's farm plan is in board.json.`,
    '',
  ].join('\n');
  return head;
}

/** board.json: the ranked board, in rank order, as the gate reads it. */
function boardJson(rows: BoardRow[], asOf: string, source: string, live: number, floorUsd: number): string {
  return `${JSON.stringify(
    {
      version: 1,
      as_of: asOf,
      source,
      floor_usd: floorUsd,
      board_size: rows.length,
      rows,
    },
    null,
    2,
  )}\n`;
}

function fail(message: string): never {
  console.error(`token-radar: ${message}`);
  process.exit(1);
}

/** The value of `--name <value>` or `--name=<value>`, else `fallback`. */
function flag(name: string, fallback: string): string {
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (a === `--${name}` && i + 1 < args.length) return args[i + 1]!;
    if (a.startsWith(`--${name}=`)) return a.slice(name.length + 3);
  }
  return fallback;
}

/**
 * The names this program owns inside the output directory. Clearing only
 * these, one child at a time, keeps a re-run's output clean without ever
 * touching the output directory itself.
 */
const OWNED_OUTPUTS = ['board.json', 'board.md', 'data.js', 'dossier.json', 'dashboard', 'screenshots', 'vendor'];

function main(): void {
  // Grader contract (competition.yaml): no arguments means read the sealed
  // snapshot at /input/snapshot.json and write to $MAKEFUN_OUTPUT_DIR (/output).
  // Positional <snapshot.json> [outDir] and --input/--output keep working locally.
  const positional = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  const inputArg = flag('input', positional[0] ?? '/input');
  const inputFile = resolve(inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json'));
  if (!existsSync(inputFile)) {
    fail(`snapshot ${inputFile} is missing: pass --input <snapshot.json|directory> or mount the sealed /input`);
  }
  const outDir = resolve(flag('output', positional[1] ?? process.env.MAKEFUN_OUTPUT_DIR ?? '/output'));
  const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));

  // The runner is a pure function of its inputs: the same inputs give the same outputs.
  const { board, radar } = buildRadar(snapshot);
  const issue = boardIssue(board, snapshot);
  if (issue !== null) fail(`the board fails the gate: ${issue}`);

  const dashboardDir = join(root, 'dashboard');
  const vendorDir = join(root, 'vendor');
  const screenshotsDir = join(root, 'screenshots');
  if (!existsSync(dashboardDir)) fail(`dashboard directory ${dashboardDir} is missing`);
  if (!existsSync(vendorDir)) fail(`vendor directory ${vendorDir} is missing`);
  const dashboardFiles = readdirSync(dashboardDir)
    .filter((f) => ['.html', '.css', '.js'].includes(extname(f)))
    .map((f) => join(dashboardDir, f));
  if (dashboardFiles.length === 0) fail('no dashboard files to copy');

  // Never delete outDir itself: in the grader's container it is the mount
  // point, and rmdir on a mount point fails EBUSY. Clear only the children
  // this program owns; each is a plain file or directory, never a mount.
  mkdirSync(outDir, { recursive: true });
  for (const name of OWNED_OUTPUTS) rmSync(join(outDir, name), { recursive: true, force: true });
  mkdirSync(join(outDir, 'dashboard'), { recursive: true });
  writeFileSync(join(outDir, 'board.json'), boardJson(board, snapshot.as_of, snapshot.source, radar.live_size, snapshot.floor_usd));
  writeFileSync(
    join(outDir, 'board.md'),
    boardMarkdown(board, snapshot.as_of, snapshot.source, radar.early_size, radar.live_size, radar.global_median),
  );
  writeFileSync(join(outDir, 'data.js'), dataScript(radar));
  cpSync(vendorDir, join(outDir, 'vendor'), { recursive: true });
  for (const f of dashboardFiles) cpSync(f, join(outDir, 'dashboard', basename(f)));
  if (!existsSync(screenshotsDir)) fail(`screenshots directory ${screenshotsDir} is missing`);
  const shotFiles = readdirSync(screenshotsDir).filter((f) => !f.startsWith('.'));
  if (shotFiles.length === 0) fail('no screenshots to bundle: take the three dashboard screenshots first');
  cpSync(screenshotsDir, join(outDir, 'screenshots'), { recursive: true });

  const textMaxBytes = 65536;
  const dossierBytes = buildDossier(outDir, { text_max_bytes: textMaxBytes, screenshots: { max: 4, max_bytes: 524288 }, dashboard: { max_files: 400, max_bytes: 4_194_304 } });
  writeFileSync(join(outDir, 'dossier.json'), dossierBytes);
  const dossier = JSON.parse(readFileSync(join(outDir, 'dossier.json'), 'utf8'));
  // The dossier is { schema, cover, images, text }: the dashboard's source and
  // its screenshots. The board itself lives in board.json, already gate-checked.
  const textBytes = typeof dossier.text === 'string' ? Buffer.byteLength(dossier.text, 'utf8') : -1;
  if (textBytes > textMaxBytes) fail(`dossier text is ${textBytes} bytes, over the ${textMaxBytes} cap`);
  if (textBytes > 64_000) console.error(`warning: dossier text is ${textBytes} bytes, close to the cap`);
  if (dossier.schema !== 'makefun/dossier/v1') fail(`dossier schema is ${dossier.schema}`);
  if (!Array.isArray(dossier.images) || dossier.images.length === 0) fail('dossier carries no screenshots');
  for (const img of dossier.images) {
    const bytes = Buffer.from(img.base64 ?? '', 'base64').length;
    if (bytes > 524288) fail(`dossier screenshot ${img.name} is ${bytes} bytes, over the 512 KiB cap`);
  }
  const dossierSize = statSync(join(outDir, 'dossier.json')).size;
  if (dossierSize > OUTPUT_CAP) fail(`dossier.json is ${dossierSize} bytes, over the ${OUTPUT_CAP} cap`);
  console.log(`token-radar: ${board.length} rows, top ${board[0]?.name ?? 'none'} $${board[0]?.implied_value_usd ?? 0}, dossier ${dossierSize} bytes, text ${textBytes} bytes, screenshots ${dossier.images.length} shot(s)`);
}

main();
