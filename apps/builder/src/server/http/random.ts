// Where the random part of every new id the server makes comes from: Node's
// `crypto`, not `Math.random` (the site model's `systemRandom`).

import { getRandomValues } from "node:crypto";

import type { RandomSource } from "@builder/site-model";

/** A number in [0, 1) with 53 random bits from Node's `crypto`. */
export const cryptoRandom: RandomSource = () => {
  const [high = 0, low = 0] = getRandomValues(new Uint32Array(2));
  return (high * 2 ** 21 + (low >>> 11)) / 2 ** 53;
};
