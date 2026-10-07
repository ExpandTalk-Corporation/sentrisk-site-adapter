import type { Capability } from './contract.js';

// Returns caps plus each of add that is missing, in order, without duplicates.
export function addCapabilities(caps: readonly Capability[], ...add: Capability[]): Capability[] {
  const out: Capability[] = [...caps];
  for (const c of add) if (!out.includes(c)) out.push(c);
  return out;
}
