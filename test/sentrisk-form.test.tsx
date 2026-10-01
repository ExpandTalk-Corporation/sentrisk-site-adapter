// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SentriskForm } from '../src/react/index.js';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const SITE = '0601f6c3-912f-4c75-b18e-c69c42bd9003';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

function post(iframe: HTMLIFrameElement, height: number, origin = 'https://www.sentrisk.se') {
  window.dispatchEvent(new MessageEvent('message', { data: { type: 'resizeForm', height }, origin, source: iframe.contentWindow }));
}

describe('<SentriskForm id>', () => {
  it('renders the embed iframe with the parent page url', async () => {
    const { container } = render(<SentriskForm id={A} locale="en" dark />);
    await act(async () => {});
    const src = new URL(container.querySelector('iframe')!.getAttribute('src')!);
    expect(src.pathname).toBe(`/embed/${A}`);
    expect(src.searchParams.get('locale')).toBe('en');
    expect(src.searchParams.get('dark')).toBe('1');
    expect(src.searchParams.get('page')).toBe(window.location.origin + window.location.pathname);
  });

  it('renders nothing for an invalid id', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { container } = render(<SentriskForm id="not-a-uuid" />);
    await act(async () => {});
    expect(container.querySelector('iframe')).toBeNull();
  });

  it('two forms: a resize message only resizes the iframe that sent it', async () => {
    const { container } = render(<><SentriskForm id={A} /><SentriskForm id={B} /></>);
    await act(async () => {});
    const [first, second] = Array.from(container.querySelectorAll('iframe'));
    await act(async () => { post(first!, 432); });
    expect(first!.style.height).toBe('432px');
    expect(second!.style.height).toBe('780px');
  });

  it('ignores resize messages from another origin', async () => {
    const { container } = render(<SentriskForm id={A} />);
    await act(async () => {});
    const iframe = container.querySelector('iframe')!;
    await act(async () => { post(iframe, 100, 'https://evil.example'); });
    expect(iframe.style.height).toBe('780px');
  });
});

describe('<SentriskForm site slot>', () => {
  it('resolves the slot and renders the assigned form', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ form_id: A, config: {} }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const { container } = render(<SentriskForm site={SITE} slot="kontakt" />);
    await act(async () => {});
    expect(container.querySelector('iframe')!.getAttribute('src')).toContain(`/embed/${A}`);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://hpbtxvvcgjwjpbvidjef.supabase.co/functions/v1/site-components');
    expect(JSON.parse(String(init.body))).toEqual({ action: 'resolve', site: SITE, path: window.location.pathname, slot: 'kontakt' });
  });

  it('an empty slot renders nothing', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ form_id: null }), { status: 200 })));
    const { container } = render(<SentriskForm site={SITE} slot="kontakt" />);
    await act(async () => {});
    expect(container.querySelector('iframe')).toBeNull();
  });

  it('a failing lookup renders nothing and does not throw', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));
    const { container } = render(<SentriskForm site={SITE} slot="kontakt" />);
    await act(async () => {});
    expect(container.querySelector('iframe')).toBeNull();
  });
});
