import { ContractError } from './errors.js';

const SEP = '\n\n';
const MARKER_SRC = '<!--\\s*sentrisk:form\\s+id="([0-9a-fA-F-]{36})"\\s*-->';
const markerRe = () => new RegExp(MARKER_SRC, 'g');

export function formMarker(id: string): string {
  return `<!-- sentrisk:form id="${id.toLowerCase()}" -->`;
}

export function parseFormMarkers(html: string): string[] {
  return [...html.matchAll(markerRe())].map((m) => (m[1] ?? '').toLowerCase());
}

// Removes every marker. A marker preceded by the separator we add is removed together with it,
// so add-then-remove returns the original content byte for byte.
function removeMarkers(html: string): string {
  return html.replace(new RegExp(`(?:${SEP})?${MARKER_SRC}`, 'g'), '');
}

export function applyFormChange(html: string, formId: string | null, replace: boolean): { html: string; changed: boolean } {
  const existing = parseFormMarkers(html);
  if (formId === null) {
    if (!replace) throw new ContractError('invalid_body');
    if (existing.length === 0) return { html, changed: false };
    return { html: removeMarkers(html), changed: true };
  }
  const id = formId.toLowerCase();
  if (existing.length === 1 && existing[0] === id) return { html, changed: false };
  if (existing.length > 0 && !replace) throw new ContractError('form_exists');
  const base = existing.length > 0 ? removeMarkers(html) : html;
  return { html: base + SEP + formMarker(id), changed: true };
}

export function renderSentriskMarkers(
  html: string,
  render: (formId: string) => string = (id) => `<div data-sentrisk-form="${id}"></div>`,
): string {
  return html.replace(markerRe(), (_m, id: string) => render(id.toLowerCase()));
}
