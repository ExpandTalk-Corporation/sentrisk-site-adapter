import { describe, expect, it } from 'vitest';
import * as api from '../src/index.js';

describe('public API', () => {
  it('exports the documented names', () => {
    for (const name of ['createSentriskHandler', 'createTableStorage', 'withStaticPages', 'withRules', 'withSources', 'rulesVersion', 'SOURCE_RELIABILITY', 'SOURCE_RIGHTS', 'SOURCE_BLOCK_REASONS', 'runContractSuite', 'renderSentriskMarkers', 'applyFormChange', 'parseFormMarkers', 'formMarker', 'buildEmbedUrl', 'ContractError', 'CONTRACT_VERSION', 'ADAPTER_VERSION', 'DEFAULT_APP_URL', 'DEFAULT_API_URL']) {
      expect(api, name).toHaveProperty(name);
    }
  });
});
