import { describe, expect, it } from 'vitest';
import { constantTimeEqual } from '../src/auth.js';

describe('constantTimeEqual', () => {
  it('accepts equal strings', () => expect(constantTimeEqual('sk_ci_abc', 'sk_ci_abc')).toBe(true));
  it('rejects different strings of equal length', () => expect(constantTimeEqual('sk_ci_abc', 'sk_ci_abd')).toBe(false));
  it('rejects a prefix', () => expect(constantTimeEqual('sk_ci_ab', 'sk_ci_abc')).toBe(false));
  it('treats two empty strings as equal (callers must reject empty first)', () => expect(constantTimeEqual('', '')).toBe(true));
});
