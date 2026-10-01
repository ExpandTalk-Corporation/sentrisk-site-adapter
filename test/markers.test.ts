import { describe, expect, it } from 'vitest';
import { applyFormChange, formMarker, parseFormMarkers, renderSentriskMarkers } from '../src/markers.js';
import { ContractError } from '../src/errors.js';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';

describe('markers', () => {
  it('formats the marker with a lowercase id', () => {
    expect(formMarker(A.toUpperCase())).toBe(`<!-- sentrisk:form id="${A}" -->`);
  });

  it('parses markers in order', () => {
    expect(parseFormMarkers(`x ${formMarker(B)} y ${formMarker(A)}`)).toEqual([B, A]);
  });

  it('appends a marker and round-trips byte for byte on removal', () => {
    for (const original of ['', 'Hello', 'Hello\n', '<p>Hi</p>\r\n']) {
      const added = applyFormChange(original, A, false);
      expect(added.changed).toBe(true);
      expect(added.html).toBe(original + '\n\n' + formMarker(A));
      const removed = applyFormChange(added.html, null, true);
      expect(removed.html).toBe(original);
    }
  });

  it('is a no-op when the same form is already present', () => {
    const html = 'x' + '\n\n' + formMarker(A);
    expect(applyFormChange(html, A, false)).toEqual({ html, changed: false });
  });

  it('refuses a second, different form without replace', () => {
    const html = 'x\n\n' + formMarker(A);
    expect(() => applyFormChange(html, B, false)).toThrowError(ContractError);
    try { applyFormChange(html, B, false); } catch (e) { expect((e as ContractError).code).toBe('form_exists'); }
  });

  it('replaces the existing form when replace is true', () => {
    const r = applyFormChange('x\n\n' + formMarker(A), B, true);
    expect(r.html).toBe('x\n\n' + formMarker(B));
  });

  it('rejects removal without replace', () => {
    try { applyFormChange('x', null, false); throw new Error('no throw'); }
    catch (e) { expect((e as ContractError).code).toBe('invalid_body'); }
  });

  it('removal of nothing is a no-op', () => {
    expect(applyFormChange('x', null, true)).toEqual({ html: 'x', changed: false });
  });

  it('renders markers with the default data-attribute container', () => {
    expect(renderSentriskMarkers(`<p>a</p>${formMarker(A)}`)).toBe(`<p>a</p><div data-sentrisk-form="${A}"></div>`);
  });

  it('renders markers with a custom renderer', () => {
    expect(renderSentriskMarkers(formMarker(A), (id) => `[${id}]`)).toBe(`[${A}]`);
  });
});
