import type { RuleDocument, RulesDocument, Storage } from './contract.js';
import { addCapabilities } from './capabilities.js';

export interface RulesInput { name: string; documents: RuleDocument[] }

const RULE_ID = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const MAX_DOCUMENTS = 20;
const MAX_MARKDOWN = 200_000;

// Fingerprint of the documents: lowercase hex sha-256 of
// JSON.stringify(documents.map(({ id, title, markdown }) => ({ id, title, markdown }))), UTF-8 encoded.
// The name is not part of it. Any change to an id, title, markdown or the order gives a new version.
export async function rulesVersion(documents: RuleDocument[]): Promise<string> {
  const canonical = JSON.stringify(documents.map(({ id, title, markdown }) => ({ id, title, markdown })));
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function validate(rules: RulesInput): void {
  if (typeof rules.name !== 'string' || !rules.name.trim() || rules.name.length > 100) throw new Error('withRules: name must be 1-100 characters');
  if (!Array.isArray(rules.documents) || rules.documents.length === 0 || rules.documents.length > MAX_DOCUMENTS) {
    throw new Error(`withRules: documents must hold 1-${MAX_DOCUMENTS} documents`);
  }
  const seen = new Set<string>();
  for (const d of rules.documents) {
    if (typeof d.id !== 'string' || !RULE_ID.test(d.id)) throw new Error(`withRules: invalid document id "${String(d.id)}" (use a-z, 0-9, . _ -)`);
    if (seen.has(d.id)) throw new Error(`withRules: duplicate document id "${d.id}"`);
    seen.add(d.id);
    if (typeof d.title !== 'string' || !d.title.trim() || d.title.length > 200) throw new Error(`withRules: document "${d.id}" needs a title of 1-200 characters`);
    if (typeof d.markdown !== 'string' || !d.markdown.trim() || d.markdown.length > MAX_MARKDOWN) {
      throw new Error(`withRules: document "${d.id}" needs markdown of 1-${MAX_MARKDOWN} characters`);
    }
  }
}

// Adds the 'rules' capability: GET /ci/rules serves the site's own content rules (style guide,
// honesty rules) so SentriSK can check its proposals against them. The documents are passed as
// strings, typically embedded at build time; a change in the rules needs a new deploy.
// Throws at startup on an invalid configuration.
export function withRules(inner: Storage, rules: RulesInput): Storage {
  validate(rules);
  const name = rules.name.trim();
  const documents: RuleDocument[] = rules.documents.map(({ id, title, markdown }) => ({ id, title, markdown }));
  let cached: Promise<RulesDocument> | null = null;
  return {
    ...inner,
    capabilities: addCapabilities(inner.capabilities, 'rules'),
    getRules() {
      cached ??= rulesVersion(documents).then((version) => ({ name, version, documents }));
      return cached;
    },
  };
}
