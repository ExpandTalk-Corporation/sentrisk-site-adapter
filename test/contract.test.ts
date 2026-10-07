import { describe, expect, it } from 'vitest';
import { CAPABILITIES, DraftSchema, PatchSchema } from '../src/contract.js';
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

describe('0.2.0 additions', () => {
  it('CAPABILITIES lists rules, sources, h1 and body', () => {
    expect(CAPABILITIES).toEqual(expect.arrayContaining(['rules', 'sources', 'h1', 'body']));
  });
  it('PatchSchema accepts h1 and expected.h1', () => {
    const r = PatchSchema.parse({ h1: 'Ledung', expected: { h1: 'Ledungen' } });
    expect(r).toEqual({ h1: 'Ledung', expected: { h1: 'Ledungen' } });
  });
  it('PatchSchema rejects a numeric h1', () => {
    expect(PatchSchema.safeParse({ h1: 1 }).success).toBe(false);
  });
  it('DraftSchema accepts body_html per language and expected.body_html', () => {
    const r = DraftSchema.parse({ post_id: 'sv:/ledung', body_html: { sv: '<p>A</p>', en: '<p>B</p>' }, expected: { body_html: { sv: '<p>old</p>' } } });
    expect(r.body_html).toEqual({ sv: '<p>A</p>', en: '<p>B</p>' });
    expect(r.expected?.body_html).toEqual({ sv: '<p>old</p>' });
  });
  it('DraftSchema rejects an empty body_html, a bad language key and a non-string value', () => {
    expect(DraftSchema.safeParse({ post_id: 'x', body_html: {} }).success).toBe(false);
    expect(DraftSchema.safeParse({ post_id: 'x', body_html: { SV: '<p>A</p>' } }).success).toBe(false);
    expect(DraftSchema.safeParse({ post_id: 'x', body_html: { sv: 1 } }).success).toBe(false);
  });
  it('DraftSchema rejects an empty-string body_html value for a language', () => {
    expect(DraftSchema.safeParse({ post_id: 'x', body_html: { sv: '' } }).success).toBe(false);
  });
  it('DraftSchema still accepts an empty-string expected.body_html value', () => {
    const r = DraftSchema.parse({ post_id: 'x', body_html: { sv: '<p>A</p>' }, expected: { body_html: { sv: '' } } });
    expect(r.expected?.body_html).toEqual({ sv: '' });
  });
  it('source_blocked is 403', async () => {
    const res = errorResponse(new ContractError('source_blocked'));
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: 'source_blocked' });
  });
});
