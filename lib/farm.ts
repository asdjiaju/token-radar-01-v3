// Farm plans for the token radar (radar-3): every step is derived from the
// protocol's own snapshot record (category, chains, TVL, age). No protocol name
// is ever special-cased, and no plan is written by hand for a single protocol.
//
// A plan has seven steps. Each step states the action, what it costs and how
// long it takes, because a plan without a cost and a time is a slogan, not a
// plan. The gas is priced off the chain the position actually runs on, and the
// fourth step names the risk the category itself carries, because a plan that
// never says what can go wrong is not a plan either.

export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

export interface FarmSubject {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  age_days: number | null;
}

/** The first chain a protocol names, or a neutral phrase when it names none. */
export function firstChain(p: FarmSubject): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** The capital one farm position needs, from the protocol's own TVL. */
export function capitalFor(p: FarmSubject): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer window. */
export function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

const lower = (s: string | null): string => (s ?? '').toLowerCase();
const has = (c: string, ...words: string[]): boolean => words.some((w) => c.includes(w));

/**
 * What one transaction costs on a chain, in dollars, from the chain's name.
 * Ethereum mainnet is the expensive one; the rollups and the fast chains cost
 * cents. A chain this table does not name is priced at $2, an overestimate on
 * purpose: a plan should never promise cheaper gas than the chain charges.
 */
export function gasUsd(chain: string): number {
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

/** How the gas reads in a step: "$15 of gas on Ethereum", "$0.10 of gas on Base". */
export function gasText(chain: string): string {
  const g = gasUsd(chain);
  return g >= 1 ? `$${g} of gas on ${chain}` : `$${g.toFixed(2)} of gas on ${chain}`;
}

/** The main action for the protocol's category, in the words a farmer can follow. */
export function mainAction(p: FarmSubject, capital: number, chain: string): string {
  const c = lower(p.category);
  const name = p.name;
  if (has(c, 'lend', 'cdp', 'collateral')) return `Supply $${capital} of USDC to ${name} on ${chain} and keep the position open.`;
  if (has(c, 'dex', 'liquidity manager')) return `Provide $${capital} of liquidity to ${name}'s main pool on ${chain} and keep the position open.`;
  if (has(c, 'leveraged farm', 'yield aggregator', 'yield')) return `Deposit $${capital} of USDC into ${name}'s highest-yield vault on ${chain} and keep the shares.`;
  if (has(c, 'bridge')) return `Bridge $${capital} of USDC to ${chain} through ${name} and use the bridged funds in its app.`;
  if (has(c, 'staking', 'restak')) return `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt token.`;
  if (has(c, 'perpetual', 'derivative', 'options')) return `Deposit $${capital} of USDC as margin on ${name} and open one small hedged position.`;
  if (has(c, 'prediction')) return `Fund $${capital} and place one position on a ${name} market that settles after this month.`;
  if (has(c, 'curator', 'allocator', 'risk')) return `Deposit $${capital} into a ${name} vault on ${chain} and keep the shares.`;
  if (has(c, 'stable', 'algo-stable', 'dual-token')) return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain}.`;
  if (has(c, 'rwa', 'onchain capital')) return `Mint $${capital} of the protocol's yield-bearing asset on ${chain} and hold it.`;
  if (has(c, 'insurance')) return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy.`;
  if (has(c, 'launchpad')) return `Stake $${capital} of USDC in ${name}'s launch pool on ${chain} and join one sale.`;
  if (has(c, 'index')) return `Buy $${capital} of the ${name} index token on ${chain} and hold it.`;
  if (has(c, 'payment', 'card')) return `Load $${capital} of USDC onto ${name} on ${chain} and spend once through it.`;
  if (has(c, 'chain')) return `Bridge $${capital} of USDC to the ${name} chain and deposit it in its flagship app.`;
  if (has(c, 'governance')) return `Deposit $${capital} of USDC into ${name} on ${chain} and vote once on an open proposal.`;
  if (has(c, 'synthetic', 'synthetics')) return `Mint $${capital} of the synthetic asset on ${name} and hold the position.`;
  if (has(c, 'farm')) return `Deposit $${capital} of USDC into ${name}'s farm on ${chain} and keep the position open.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`;
}

/** The recurring weekly action, matched to what the protocol actually does. */
export function weeklyAction(p: FarmSubject): string {
  const c = lower(p.category);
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

/** What can go wrong with this category, in one sentence, before any money moves. */
export function riskAction(p: FarmSubject): string {
  const c = lower(p.category);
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

/**
 * A protocol's farm plan: seven steps, each an action with a cost and a time.
 * The plan is derived from the protocol's own record, never from a list of names.
 */
export function farmSteps(p: FarmSubject): FarmStep[] {
  const chain = firstChain(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(p.age_days);
  const gas = gasText(chain);
  return [
    {
      text: 'Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.',
      cost: 'under $3 of gas for the first transaction',
      time: '5 minutes',
    },
    {
      text: mainAction(p, capital, chain),
      cost: `$${capital} of capital and about ${gas}`,
      time: '15 minutes to set up',
    },
    {
      text: weeklyAction(p),
      cost: `about ${gas} a week`,
      time: '10 minutes a week',
    },
    {
      text: riskAction(p),
      cost: 'nothing to pay, time to read',
      time: '10 minutes',
    },
    {
      text: `Hold the position for at least ${hold} days so the activity is counted in more than one snapshot.`,
      cost: `the $${capital} stays in the position`,
      time: `${hold} days`,
    },
    {
      text: `Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes.`,
      cost: 'no fee to check, and never pay to claim',
      time: '10 minutes',
    },
    {
      text: 'Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it.',
      cost: 'nothing but the log',
      time: '5 minutes',
    },
  ];
}

/** One step as a single string: action, then cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** The whole plan as the board carries it: one string per step. */
export function planStrings(p: FarmSubject): string[] {
  return farmSteps(p).map(stepText);
}
