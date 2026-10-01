import { describe, expect, it } from 'vitest';
import { buildEmbedUrl } from '../src/embed-url.js';

const ID = '11111111-1111-4111-8111-111111111111';

describe('buildEmbedUrl', () => {
  it('builds the plain embed url', () => {
    expect(buildEmbedUrl('https://www.sentrisk.se', ID, {})).toBe(`https://www.sentrisk.se/embed/${ID}`);
  });
  it('adds only the flags that are on, plus locale and page', () => {
    const url = new URL(buildEmbedUrl('https://www.sentrisk.se/', ID, { locale: 'en', dark: true, transparent: false, seamless: true, page: 'https://vikingage.se/om-oss' }));
    expect(url.pathname).toBe(`/embed/${ID}`);
    expect(Object.fromEntries(url.searchParams)).toEqual({ locale: 'en', dark: '1', seamless: '1', page: 'https://vikingage.se/om-oss' });
  });
});
