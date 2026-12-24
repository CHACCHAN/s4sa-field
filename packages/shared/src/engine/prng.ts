/**
 * Pure deterministic PRNG based on mulberry32.
 * Never mutates the input state; always returns a new prngState alongside the sample.
 */

export interface PrngHolder {
  readonly prngState: number;
}

export interface PrngFloatResult {
  readonly value: number;
  readonly prngState: number;
}

export interface PrngIntResult {
  readonly value: number;
  readonly prngState: number;
}

/**
 * Normalizes any numeric seed into an unsigned 32-bit integer.
 */
export function normalizeSeed(seed: number): number {
  if (!Number.isFinite(seed)) {
    return 1;
  }
  return seed >>> 0;
}

/**
 * Advances mulberry32 by one step and returns a float in [0, 1).
 */
export function nextFloat(state: PrngHolder): PrngFloatResult {
  const nextState = (state.prngState + 0x6d2b79f5) >>> 0;
  let t = Math.imul(nextState ^ (nextState >>> 15), 1 | nextState);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  const value = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  return { value, prngState: nextState };
}

/**
 * Advances mulberry32 by one step and returns an integer in [0, max).
 * Throws if max <= 0.
 */
export function nextInt(state: PrngHolder, max: number): PrngIntResult {
  const bound = Math.floor(max);
  if (bound <= 0) {
    throw new RangeError(`nextInt max must be a positive integer, received ${max}`);
  }
  const sample = nextFloat(state);
  const value = Math.min(bound - 1, Math.floor(sample.value * bound));
  return { value, prngState: sample.prngState };
}

/**
 * Picks a weighted index from a list of non-negative weights using the seeded PRNG.
 * If all weights sum to 0, falls back to uniform selection.
 */
export function nextWeightedIndex(state: PrngHolder, weights: readonly number[]): PrngIntResult {
  if (weights.length === 0) {
    throw new RangeError("nextWeightedIndex requires at least one weight");
  }
  let total = 0;
  for (const w of weights) {
    if (w > 0) {
      total += w;
    }
  }
  if (total <= 0) {
    return nextInt(state, weights.length);
  }
  const sample = nextFloat(state);
  let threshold = sample.value * total;
  for (let i = 0; i < weights.length; i++) {
    const w = weights[i] ?? 0;
    if (w <= 0) {
      continue;
    }
    threshold -= w;
    if (threshold <= 0) {
      return { value: i, prngState: sample.prngState };
    }
  }
  return { value: weights.length - 1, prngState: sample.prngState };
}
