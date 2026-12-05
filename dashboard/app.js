// The token launch radar (radar-3) dashboard. It reads one dataset (data.js),
// renders the board, the live set, the detail view and the model, and runs in
// the browser with no fetch and no network call of any kind.
//
// The page recomputes every row from the snapshot figures it carries, so the
// sandbox sliders re-price the whole board live: the multiple comes from the
// peer median the row carries, the growth from its 7-day change, the maturity
// from its age, the breadth from its chains. The farm plan is generated in the
// page from the same rules as the board's farm_steps, so the plan the detail
// view shows is the plan board.json carries.

'use strict';
const D = window.RADAR;
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const r4 = (n) => Math.round(n * 1e4) / 1e4;
const money = (n) => {
  if (n >= 1e9) return `$${(n / 1e9).toFixed(1)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
  return `$${n}`;
};
const moneyFull = (n) => `$${Number(n).toLocaleString('en-US')}`;
const pct = (n) => `${n >= 0 ? '+' : ''}${n.toFixed(1)}%`;
const changeHtml = (n) => (n === null || n === undefined ? '<span>—</span>' : `<span class="${n >= 0 ? 'up' : 'down'}">${pct(n)}</span>`);
const chainsText = (row) => (row.chains && row.chains.length ? row.chains.slice(0, 3).join(', ') + (row.chains.length > 3 ? ` +${row.chains.length - 3}` : '') : '—');

// ---------------------------------------------------------------- state ----
const DEFAULTS = { tab: 'board', q: '', cat: '', sort: 'implied', dir: 'desc', p: '', discount: D.model.pretoken_discount, growth: D.model.growth_weight, breadth: D.model.breadth_per_chain };
let state = { ...DEFAULTS };
function readHash() {
  const h = new URLSearchParams(location.hash.slice(1));
  const s = { ...DEFAULTS };
  if (h.get('tab')) s.tab = h.get('tab');
  if (h.get('q')) s.q = h.get('q');
  if (h.get('cat')) s.cat = h.get('cat');
  if (h.get('sort')) s.sort = h.get('sort');
  if (h.get('dir')) s.dir = h.get('dir');
  if (h.get('p')) s.p = h.get('p');
  if (h.get('discount')) s.discount = clamp(parseFloat(h.get('discount')) || DEFAULTS.discount, 0.5, 0.9);
  if (h.get('growth')) s.growth = clamp(parseFloat(h.get('growth')) || DEFAULTS.growth, 0, 1);
  if (h.get('breadth')) s.breadth = clamp(parseFloat(h.get('breadth')) || DEFAULTS.breadth, 0, 0.1);
  return s;
}
function writeHash() {
  const h = new URLSearchParams();
  if (state.tab !== 'board') h.set('tab', state.tab);
  if (state.q) h.set('q', state.q);
  if (state.cat) h.set('cat', state.cat);
  if (state.sort !== 'implied') h.set('sort', state.sort);
  if (state.dir !== 'desc') h.set('dir', state.dir);
  if (state.p) h.set('p', state.p);
  if (state.discount !== DEFAULTS.discount) h.set('discount', String(state.discount));
  if (state.growth !== DEFAULTS.growth) h.set('growth', String(state.growth));
  if (state.breadth !== DEFAULTS.breadth) h.set('breadth', String(state.breadth));
  const next = `#${h.toString()}`;
  if (location.hash !== next) history.replaceState(null, '', next || location.pathname);
}
function sandboxActive() {
  return state.discount !== DEFAULTS.discount || state.growth !== DEFAULTS.growth || state.breadth !== DEFAULTS.breadth;
}

// ------------------------------------------------------- value recompute ----
function multipleFor(row, discount) {
  return r4(clamp(row.median * discount, D.model.multiple_floor, D.model.multiple_cap));
}
function impliedOf(row, c) {
  const multiple = multipleFor(row, c.discount);
  const growthPct = clamp(row.change_7d ?? 0, D.model.growth_floor, D.model.growth_cap);
  const growthMult = 1 + (growthPct / 100) * c.growth;
  const age = row.age_days ?? D.model.unknown_age_days;
  const maturityMult = D.model.maturity_floor + (Math.min(Math.max(age, 0), D.model.maturity_days) / D.model.maturity_days) * D.model.maturity_range;
  const breadthMult = 1 + c.breadth * Math.min(row.chains.length, D.model.breadth_cap_chains);
  return { implied: Math.max(1, Math.round(row.tvl_usd * multiple * growthMult * maturityMult * breadthMult)), multiple, growthPct, growthMult, maturityMult, breadthMult };
}

// ------------------------------------------------------------ farm plans ----
const lc = (s) => (s || '').toLowerCase();
const has = (c, ...ws) => ws.some((w) => c.includes(w));
function gasUsd(chain) {
  const c = chain.toLowerCase();
  if (c.includes('ethereum')) return 15;
  if (c.includes('arbitrum') || c.includes('optimism') || c.includes('avalanche')) return 0.5;
  if (c.includes('base') || c.includes('polygon') || c.includes('gnosis')) return 0.1;
  if (c.includes('solana') || c.includes('sui') || c.includes('aptos')) return 0.05;
  if (c.includes('binance') || c.includes('bnb')) return 0.3;
  if (c.includes('fantom')) return 0.2;
  if (c.includes('tron')) return 1;
  return 2;
}
function gasText(chain) {
  const g = gasUsd(chain);
  return g >= 1 ? `$${g} of gas on ${chain}` : `$${g.toFixed(2)} of gas on ${chain}`;
}
function capitalFor(tvl) {
  if (tvl >= 5e9) return 250;
  if (tvl >= 1e9) return 150;
  if (tvl >= 1e8) return 100;
  return 50;
}
function holdFor(age) {
  if (age === null || age === undefined) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}
function mainAction(row, capital, chain) {
  const c = lc(row.category);
  const n = row.name;
  if (has(c, 'lend', 'cdp', 'collateral')) return `Supply $${capital} of USDC to ${n} on ${chain} and keep the position open.`;
  if (has(c, 'dex', 'liquidity manager')) return `Provide $${capital} of liquidity to ${n}'s main pool on ${chain} and keep the position open.`;
  if (has(c, 'leveraged farm', 'yield aggregator', 'yield')) return `Deposit $${capital} of USDC into ${n}'s highest-yield vault on ${chain} and keep the shares.`;
  if (has(c, 'bridge')) return `Bridge $${capital} of USDC to ${chain} through ${n} and use the bridged funds in its app.`;
  if (has(c, 'staking', 'restak')) return `Stake $${capital} of the chain's staking asset through ${n} and keep the receipt token.`;
  if (has(c, 'perpetual', 'derivative', 'options')) return `Deposit $${capital} of USDC as margin on ${n} and open one small hedged position.`;
  if (has(c, 'prediction')) return `Fund $${capital} and place one position on a ${n} market that settles after this month.`;
  if (has(c, 'curator', 'allocator', 'risk')) return `Deposit $${capital} into a ${n} vault on ${chain} and keep the shares.`;
  if (has(c, 'stable', 'algo-stable', 'dual-token')) return `Mint or deposit $${capital} of the stable asset through ${n} on ${chain}.`;
  if (has(c, 'rwa', 'onchain capital')) return `Mint $${capital} of the protocol's yield-bearing asset on ${chain} and hold it.`;
  if (has(c, 'insurance')) return `Buy $${capital} of cover from ${n} on ${chain} and keep the policy.`;
  if (has(c, 'launchpad')) return `Stake $${capital} of USDC in ${n}'s launch pool on ${chain} and join one sale.`;
  if (has(c, 'index')) return `Buy $${capital} of the ${n} index token on ${chain} and hold it.`;
  if (has(c, 'payment', 'card')) return `Load $${capital} of USDC onto ${n} on ${chain} and spend once through it.`;
  if (has(c, 'chain')) return `Bridge $${capital} of USDC to the ${n} chain and deposit it in its flagship app.`;
  if (has(c, 'governance')) return `Deposit $${capital} of USDC into ${n} on ${chain} and vote once on an open proposal.`;
  if (has(c, 'synthetic', 'synthetics')) return `Mint $${capital} of the synthetic asset on ${n} and hold the position.`;
  if (has(c, 'farm')) return `Deposit $${capital} of USDC into ${n}'s farm on ${chain} and keep the position open.`;
  return `Deposit $${capital} of USDC into ${n} on ${chain} and keep the position open.`;
}
function weeklyAction(row) {
  const c = lc(row.category);
  if (has(c, 'lend', 'cdp', 'collateral')) return 'Supply once more and borrow 30% of your supply, then repay it inside the week.';
  if (has(c, 'dex', 'liquidity manager')) return 'Swap once through the pool and add a little more liquidity.';
  if (has(c, 'leveraged farm', 'yield aggregator', 'yield')) return 'Claim the vault yield once and redeposit it.';
  if (has(c, 'bridge')) return 'Bridge a small amount back and forth once.';
  if (has(c, 'staking', 'restak')) return 'Restake the staking rewards once.';
  if (has(c, 'perpetual', 'derivative', 'options')) return 'Close and reopen one small hedged position.';
  if (has(c, 'prediction')) return 'Place one more position on a market that is still open.';
  if (has(c, 'curator', 'allocator', 'risk')) return 'Move a small amount between two of its vaults.';
  if (has(c, 'stable', 'algo-stable', 'dual-token')) return 'Mint a small amount of the stable asset once more.';
  if (has(c, 'rwa', 'onchain capital')) return 'Claim the yield the asset paid and hold it.';
  if (has(c, 'insurance')) return 'Check the cover terms once and top the policy up if it lapsed.';
  if (has(c, 'launchpad')) return 'Vote once on the next sale listing.';
  if (has(c, 'index')) return 'Rebalance the index holding once.';
  if (has(c, 'payment', 'card')) return 'Spend once more through the card or app.';
  if (has(c, 'chain')) return 'Use one flagship app on the chain once.';
  if (has(c, 'governance')) return 'Vote once on any open proposal.';
  if (has(c, 'synthetic', 'synthetics')) return 'Adjust the synthetic position once.';
  if (has(c, 'farm')) return 'Harvest the farm rewards once and redeposit them.';
  return 'Make one qualifying action, such as a deposit, a swap or a vote.';
}
function riskAction(row) {
  const c = lc(row.category);
  if (has(c, 'dex', 'liquidity manager')) return 'The pool can lose value to impermanent loss if the two assets move apart, so keep the position small enough to lose.';
  if (has(c, 'lend', 'cdp', 'collateral')) return 'A borrow can be liquidated if the collateral falls, so keep the loan well below the limit and check the health factor weekly.';
  if (has(c, 'perpetual', 'derivative', 'options')) return 'Leverage can wipe out margin fast, so keep the position small, use no more than 2x, and set a stop before you open it.';
  if (has(c, 'bridge')) return 'Bridges carry smart-contract and custodian risk, so move a small test amount first and never bridge everything at once.';
  if (has(c, 'staking', 'restak')) return 'Staked assets can be slashed or locked through an unbonding window, so read the unbonding time before you stake.';
  if (has(c, 'stable', 'algo-stable', 'dual-token')) return 'A stable asset can depeg, so check what backs it and how it held its peg in past stress before you mint.';
  if (has(c, 'rwa', 'onchain capital')) return 'Yield-bearing real-world assets depend on their issuer and custodian, so read who holds the underlying before you mint.';
  if (has(c, 'insurance')) return 'Cover pays only on the policy terms, so read the exclusions before you buy, or a claim can be refused.';
  if (has(c, 'launchpad')) return 'A sale can sell out or fall below its listing price, so join only with funds you can afford to lose.';
  if (has(c, 'leveraged farm', 'yield aggregator', 'yield')) return 'Vault yields can fall and leveraged positions can be liquidated, so read the strategy before you deposit.';
  return 'Smart contracts can fail, so read the protocol audits and keep the position small enough to lose.';
}
function farmSteps(row) {
  const chain = row.chains && row.chains.length ? row.chains[0] : 'its main chain';
  const capital = capitalFor(row.tvl_usd);
  const hold = holdFor(row.age_days);
  const gas = gasText(chain);
  return [
    { text: 'Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.', cost: 'under $3 of gas for the first transaction', time: '5 minutes' },
    { text: mainAction(row, capital, chain), cost: `$${capital} of capital and about ${gas}`, time: '15 minutes to set up' },
    { text: weeklyAction(row), cost: `about ${gas} a week`, time: '10 minutes a week' },
    { text: riskAction(row), cost: 'nothing to pay, time to read', time: '10 minutes' },
    { text: `Hold the position for at least ${hold} days so the activity is counted in more than one snapshot.`, cost: `the $${capital} stays in the position`, time: `${hold} days` },
    { text: `Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes.`, cost: 'no fee to check, and never pay to claim', time: '10 minutes' },
    { text: 'Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it.', cost: 'nothing but the log', time: '5 minutes' },
  ];
}

// ---------------------------------------------------------------- rows ------
function baseRows() {
  if (state.tab === 'watchlist') return D.rows.filter((r) => r.watchlist);
  if (state.tab === 'early') return D.rows.filter((r) => !r.watchlist);
  return D.rows;
}
function filteredRows() {
  const c = { discount: state.discount, growth: state.growth, breadth: state.breadth };
  let rows = baseRows().map((r) => ({ ...r, calc: impliedOf(r, c) }));
  if (state.cat) rows = rows.filter((r) => (r.category || 'Other') === state.cat);
  if (state.q) {
    const q = state.q.toLowerCase();
    rows = rows.filter((r) => r.name.toLowerCase().includes(q) || r.slug.toLowerCase().includes(q) || (r.category || '').toLowerCase().includes(q));
  }
  const key = state.sort;
  const val = (r) => (key === 'implied' ? r.calc.implied : key === 'tvl' ? r.tvl_usd : key === 'multiple' ? r.calc.multiple : key === 'chains' ? r.chains.length : key === 'change' ? (r.change_7d ?? -Infinity) : r.rank);
  rows.sort((a, b) => {
    const d = val(a) - val(b);
    if (d !== 0) return state.dir === 'asc' ? d : -d;
    return a.rank - b.rank;
  });
  return rows;
}
const CATEGORIES = [...new Set(D.rows.map((r) => r.category || 'Other'))].sort();

// ------------------------------------------------------------- rendering ----
function renderHeader() {
  const top = D.rows[0];
  $('#lede').textContent = `The strongest pre-token launches in DeFi, priced from the snapshot's own listed protocols. ${D.rows.length} protocols ranked from a ${D.as_of} snapshot of the protocols the market already watches, plus the early radar's finds. The top row, ${top ? top.name : 'none'}, is valued at ${top ? money(top.implied_value_usd) : '—'} against its ${top ? money(top.tvl_usd) : '—'} TVL.`;
  $('#meta').innerHTML = `<dl>
    <div><dt>Snapshot</dt><dd>${esc(D.as_of)}</dd></div>
    <div><dt>Source</dt><dd>${esc(D.source.split(' ')[0])}</dd></div>
    <div><dt>Floor</dt><dd>${money(D.floor_usd)} TVL</dd></div>
    <div><dt>Board</dt><dd>${D.board_size} rows</dd></div>
    <div><dt>Watchlist</dt><dd>${D.watchlist_size} protocols</dd></div>
    <div><dt>Early radar</dt><dd>${D.early_size} rows</dd></div>
    <div><dt>Live tokens</dt><dd>${D.live_size} shown</dd></div>
    <div><dt>Model</dt><dd>${esc(D.model_version)}</dd></div>
  </dl>`;
}
function renderTabs() {
  const tabs = [
    ['board', `The board (${D.board_size})`],
    ['live', `Live tokens (${D.live_size})`],
    ['early', `Early radar (${D.early_size})`],
    ['watchlist', `Watchlist only (${D.watchlist_size})`],
  ];
  $('#tabs').innerHTML = tabs.map(([k, label]) => `<button role="tab" data-tab="${k}" aria-selected="${state.tab === k}">${label}</button>`).join('');
  $('#tabs').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
    state.tab = b.dataset.tab; state.p = ''; render();
  }));
}
function sortButton(key, label) {
  const arrow = state.sort === key ? (state.dir === 'asc' ? ' ▲' : ' ▼') : '';
  return `<button data-sort="${key}">${label}${arrow}</button>`;
}
function renderBoard() {
  const rows = filteredRows();
  const sandboxNote = sandboxActive() ? '<p class="pill">Sandbox active: values and order are recomputed from your settings below; ranks are the published ranks.</p>' : '';
  const table = rows.length ? `<table class="board"><thead><tr>
    <th class="num">Rank</th><th>Protocol</th><th>Category</th>
    <th class="num">${sortButton('implied', 'Implied value')}</th>
    <th class="num">${sortButton('multiple', 'Multiple')}</th>
    <th class="num">${sortButton('tvl', 'TVL')}</th>
    <th class="num">${sortButton('chains', 'Chains')}</th>
    <th class="num">${sortButton('change', '7d')}</th>
  </tr></thead><tbody>
  ${rows.map((r) => `<tr data-slug="${esc(r.slug)}">
    <td class="num rank">#${r.rank}</td>
    <td><span class="name">${esc(r.name)}</span><span class="sub">${esc(r.slug)}${r.watchlist ? '' : ' · early radar'}</span></td>
    <td><span class="cat">${esc(r.category || 'Other')}</span></td>
    <td class="num"><strong>${money(r.calc.implied)}</strong><span class="sub">${r.calc.implied !== r.implied_value_usd ? 'sandbox' : ''}</span></td>
    <td class="num">${r.calc.multiple.toFixed(2)}<span class="sub">${r.multiple_source === 'category' ? `${r.comp_count} peers` : 'market'}</span></td>
    <td class="num">${money(r.tvl_usd)}</td>
    <td class="num">${r.chains.length}<span class="sub">${esc(chainsText(r))}</span></td>
    <td class="num">${changeHtml(r.change_7d)}</td>
  </tr>`).join('')}
  </tbody></table>` : '<div class="empty">No protocols match this filter.</div>';
  $('#view').innerHTML = `<div class="controls">
    <input type="search" id="q" placeholder="Search a protocol, a slug or a category" value="${esc(state.q)}" aria-label="Search protocols">
    <select id="cat" aria-label="Filter by category"><option value="">All categories</option>${CATEGORIES.map((c) => `<option value="${esc(c)}" ${state.cat === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
    <span class="count">${rows.length} of ${baseRows().length} shown</span>
  </div>${sandboxNote}${table}`;
  $('#q').addEventListener('input', (e) => { state.q = e.target.value; writeHash(); renderBoardOnly(); });
  $('#cat').addEventListener('change', (e) => { state.cat = e.target.value; render(); });
  $('#view').querySelectorAll('[data-sort]').forEach((b) => b.addEventListener('click', () => {
    const k = b.dataset.sort;
    if (state.sort === k) state.dir = state.dir === 'asc' ? 'desc' : 'asc';
    else { state.sort = k; state.dir = 'desc'; }
    render();
  }));
  $('#view').querySelectorAll('tbody tr').forEach((tr) => tr.addEventListener('click', () => { state.p = tr.dataset.slug; render(); }));
}
function renderBoardOnly() {
  // Re-render the table without rebuilding the tabs, so typing in the search box keeps focus.
  const q = $('#q') ? $('#q').value : state.q;
  const pos = $('#q') ? $('#q').selectionStart : 0;
  renderBoard();
  const input = $('#q');
  if (input) { input.value = q; input.focus(); input.setSelectionRange(pos, pos); }
}
function renderLive() {
  $('#view').innerHTML = `<p style="color:var(--dim);max-width:78ch">These protocols already trade, so the board shows the market's own values instead of an implied one. They are kept apart from the ranking: a token that exists is not a launch to wait for. Centralised exchanges are left out.</p>
  <table class="board"><thead><tr><th>Protocol</th><th>Category</th><th class="num">Market cap</th><th class="num">TVL</th><th class="num">7d</th></tr></thead><tbody>
  ${D.live.map((r) => `<tr><td><span class="name">${esc(r.name)}</span><span class="sub">${esc(r.slug)}</span></td>
    <td><span class="cat">${esc(r.category || 'Other')}</span></td>
    <td class="num"><strong>${r.mcap_usd ? money(r.mcap_usd) : '—'}</strong></td>
    <td class="num">${money(r.tvl_usd)}</td>
    <td class="num">${changeHtml(r.change_7d)}</td></tr>`).join('')}
  </tbody></table>`;
}
function renderDetail() {
  const row = D.rows.find((r) => r.slug === state.p);
  if (!row) return;
  const c = { discount: state.discount, growth: state.growth, breadth: state.breadth };
  const calc = impliedOf(row, c);
  const same = calc.implied === row.implied_value_usd;
  const sourceText = row.multiple_source === 'category'
    ? `the median of ${row.comp_count} listed ${esc(row.category || 'Other')} peers`
    : `the whole market's median (only ${row.comp_count} listed ${esc(row.category || 'Other')} peer${row.comp_count === 1 ? '' : 's'} in this snapshot, too few to price from)`;
  const why = `Ranked #${row.rank} at ${moneyFull(row.implied_value_usd)} implied: ${money(row.tvl_usd)} of TVL times a multiple of ${row.multiple} from ${sourceText}, then moved by the week's ${row.change_7d === null ? 'unknown' : pct(row.change_7d)} change, ${row.age_days === null ? 'an unknown listing age' : `${row.age_days} days since listing`}, and ${row.chains.length} chain${row.chains.length === 1 ? '' : 's'}.`;
  const steps = farmSteps(row);
  const existing = document.querySelector('.detail');
  if (existing) existing.remove();
  const div = document.createElement('div');
  div.className = 'detail';
  div.setAttribute('role', 'dialog');
  div.setAttribute('aria-modal', 'true');
  div.innerHTML = `<div class="card">
    <button class="close" id="closeDetail">Close ✕</button>
    <h2>${esc(row.name)}</h2>
    <div class="facts">
      <span class="pill">Rank #${row.rank}</span>
      <span class="pill">${esc(row.category || 'Other')}</span>
      <span class="pill">${money(row.tvl_usd)} TVL</span>
      <span class="pill">${row.chains.length} chain${row.chains.length === 1 ? '' : 's'}: ${esc(chainsText(row))}</span>
      <span class="pill">${row.listed_at ? `listed ${esc(row.listed_at)}` : 'listing date unknown'}</span>
      <span class="pill">${row.watchlist ? 'on the watchlist' : 'early radar'}</span>
    </div>
    <p class="why">${why}</p>
    <div class="cols">
      <div>
        <h3>Value breakdown</h3>
        <dl>
          <div><dt>TVL</dt><dd>${moneyFull(row.tvl_usd)}</dd></div>
          <div><dt>Peer multiple</dt><dd>${row.multiple} (${row.multiple_source === 'category' ? `${row.comp_count} listed peers` : 'market median'})</dd></div>
          <div><dt>Growth (7d ${row.change_7d === null ? '—' : pct(row.change_7d)})</dt><dd>× ${calc.growthMult.toFixed(4)}</dd></div>
          <div><dt>Maturity (${row.age_days === null ? 'age unknown' : `${row.age_days} days`})</dt><dd>× ${calc.maturityMult.toFixed(4)}</dd></div>
          <div><dt>Breadth (${row.chains.length} chains)</dt><dd>× ${calc.breadthMult.toFixed(4)}</dd></div>
          <div><dt>Implied value</dt><dd><strong>${moneyFull(calc.implied)}</strong></dd></div>
        </dl>
        <p style="color:var(--faint);font-size:13px;margin:10px 0 0">${same ? `This page recomputes the row as ${moneyFull(calc.implied)} — the same number board.json carries.` : `Under your sandbox settings this page recomputes the row as ${moneyFull(calc.implied)}; board.json carries ${moneyFull(row.implied_value_usd)}.`}</p>
      </div>
      <div>
        <h3>Farm plan</h3>
        <ol class="farm">${steps.map((s) => `<li>${esc(s.text)}<span class="step-cost">Cost: ${esc(s.cost)}. Time: ${esc(s.time)}.</span></li>`).join('')}</ol>
      </div>
    </div>
  </div>`;
  document.body.appendChild(div);
  $('#closeDetail').addEventListener('click', () => { state.p = ''; render(); });
  div.addEventListener('click', (e) => { if (e.target === div) { state.p = ''; render(); } });
}
function renderModel() {
  const compRows = D.comps.map((c) => `<tr><td>${esc(c.category)}</td><td class="num">${c.comp_count}</td><td class="num">${c.median.toFixed(3)}</td><td class="num">${c.multiple.toFixed(2)}</td><td>${c.source === 'category' ? 'category median' : 'market median'}</td></tr>`).join('');
  $('#model').innerHTML = `<h2>How the radar is priced</h2>
  <p>The model is called ${esc(D.model_version)}. A token that does not exist yet is priced from the tokens that do: each row's implied value is its TVL times a multiple taken from the median market-cap-per-dollar-of-TVL of its category's listed peers. The median is used because the mean is skewed by a few protocols whose market cap is many times their TVL. A category with fewer than ${D.model.comp_min_count} listed peers is priced off the whole market's median instead — the market median is ${D.global_median} from ${D.global_comp_count} listed protocols — and the row says which one priced it. A token that does not exist yet is worth less than one that trades, so the model takes ${Math.round(D.model.pretoken_discount * 100)}% of the peer multiple, clamped to ${D.model.multiple_floor}–${D.model.multiple_cap}.</p>
  <p><strong>Implied value = TVL × multiple × growth × maturity × breadth.</strong> Growth moves the value by half the week's change (clamped to ${D.model.growth_floor}%…${D.model.growth_cap}%). Maturity runs from ${D.model.maturity_floor} for a new protocol to 1.00 after ${D.model.maturity_days} days, because a protocol that has held its TVL for years is a safer bet than one that arrived last week. Breadth adds ${D.model.breadth_per_chain * 100}% per chain, up to ${D.model.breadth_cap_chains} chains, because each chain widens the launch's reach. Nothing about any protocol is special-cased: the same function scores every row, and the multiples are computed from this snapshot at run time.</p>
  <h3 style="margin:14px 0 6px;font-size:15px;text-transform:uppercase;letter-spacing:.06em;color:var(--dim)">Comparable multiples</h3>
  <table><thead><tr><th>Category</th><th class="num">Listed peers</th><th class="num">Median mcap / TVL</th><th class="num">Multiple used</th><th>Priced from</th></tr></thead><tbody>${compRows}</tbody></table>
  <h3 style="margin:16px 0 6px;font-size:15px;text-transform:uppercase;letter-spacing:.06em;color:var(--dim)">Try the model yourself</h3>
  <div class="sandbox">
    <label>Pre-token discount <output id="outDiscount">${state.discount.toFixed(2)}</output><input type="range" id="inDiscount" min="0.5" max="0.9" step="0.05" value="${state.discount}"></label>
    <label>Growth weight <output id="outGrowth">${state.growth.toFixed(1)}</output><input type="range" id="inGrowth" min="0" max="1" step="0.1" value="${state.growth}"></label>
    <label>Breadth per chain <output id="outBreadth">${state.breadth.toFixed(2)}</output><input type="range" id="inBreadth" min="0" max="0.1" step="0.01" value="${state.breadth}"></label>
    <p class="note">Moving a slider recomputes every row on this page from the snapshot figures it carries. The published board keeps the defaults (discount ${DEFAULTS.discount}, growth ${DEFAULTS.growth}, breadth ${DEFAULTS.breadth}).</p>
  </div>`;
  const bind = (id, out, key, fmt) => {
    const input = $(id);
    input.addEventListener('input', () => {
      state[key] = parseFloat(input.value);
      $(out).textContent = fmt(state[key]);
      writeHash();
      if (state.tab === 'board' || state.tab === 'watchlist' || state.tab === 'early') renderBoardOnly();
      if (state.p) renderDetail();
    });
  };
  bind('#inDiscount', '#outDiscount', 'discount', (v) => v.toFixed(2));
  bind('#inGrowth', '#outGrowth', 'growth', (v) => v.toFixed(1));
  bind('#inBreadth', '#outBreadth', 'breadth', (v) => v.toFixed(2));
}
function renderReading() {
  $('#reading').innerHTML = `<h2>How to read it</h2>
  <ul>
    <li><strong>Rank is value, not size.</strong> A protocol with a huge TVL but no listed peers in its category is priced off the market median, so it can rank below a smaller protocol whose category has rich listed comps. Open any row to see the derivation.</li>
    <li><strong>The board is the watchlist first.</strong> All ${D.watchlist_size} watchlist protocols are ranked; the ${D.early_size} early-radar rows are pre-token protocols the watchlist leaves out that could plausibly launch a token of their own. Wrapped, staked and bridged products of tokens that already trade are left out of the early set.</li>
    <li><strong>Implied value is a launch estimate, not a price.</strong> It says what a token would be worth if it listed at its peers' valuation, not what it will list at. A launch can open far above or far below its peers.</li>
    <li><strong>Farm plans are starting points, not advice.</strong> Every plan states its capital, its gas and its risk before any money moves, and every step names the protocol's own page as the only place to claim from. Never pay to claim, and never send funds to an address a plan names.</li>
    <li><strong>What this radar cannot do.</strong> It cannot see a protocol's team, its audits, its points program or its launch date — the snapshot carries none of those. A row can rank first on value and still never launch.</li>
  </ul>`;
  $('#footer').textContent = `Snapshot ${D.as_of} · source ${D.source} · floor ${money(D.floor_usd)} TVL · model ${D.model_version} · ${D.board_size} rows ranked · built offline from the sealed snapshot, no network calls.`;
}
function render() {
  writeHash();
  renderHeader();
  renderTabs();
  if (state.tab === 'live') renderLive();
  else renderBoard();
  renderModel();
  renderReading();
  const old = document.querySelector('.detail');
  if (old) old.remove();
  if (state.p) renderDetail();
}
state = readHash();
render();
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && state.p) { state.p = ''; render(); }
});
window.addEventListener('hashchange', () => { state = readHash(); render(); });
