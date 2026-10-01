import { describe, expect, it } from 'vitest';
import { DraftSchema, PatchSchema } from '../src/contract.js';
import { ContractError, errorResponse } from '../src/errors.js';

describe('schemas', () => {
  it('PatchSchema accepts null form_id with replace_form', () => {
    expect(PatchSchema.safeParse({ form_id: null, replace_form: true }).success).toBe(true);
  });
  it('PatchSchema rejects a non-uuid form_id', () => {
    expect(PatchSchema.safeParse({ form_id: 'abc' }).success).toBe(false);
  });
  it('PatchSchema rejects a numeric seo_title', () => {
    expect(PatchSchema.safeParse({ seo_title: 123 }).success).toBe(false);
  });
  it('DraftSchema coerces numeric post_id to string and strips unknown keys', () => {
    const r = DraftSchema.parse({ post_id: 42, extra: 'x' });
    expect(r.post_id).toBe('42');
    expect('extra' in r).toBe(false);
  });
});

describe('errorResponse', () => {
  it('maps code to status and never includes a message', async () => {
    const res = errorResponse(new ContractError('queue_only'));
    expect(res.status).toBe(405);
    expect(await res.json()).toEqual({ error: 'queue_only' });
  });
});
