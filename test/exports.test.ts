import { describe, expect, it } from 'vitest';
import * as api from '../src/index.js';

describe('public API', () => {
  it('exports the documented names', () => {
    for (const name of ['createSentriskHandler', 'createTableStorage', 'runContractSuite', 'renderSentriskMarkers', 'applyFormChange', 'parseFormMarkers', 'formMarker', 'buildEmbedUrl', 'ContractError', 'CONTRACT_VERSION', 'ADAPTER_VERSION', 'DEFAULT_APP_URL', 'DEFAULT_API_URL']) {
      expect(api, name).toHaveProperty(name);
    }
  });
});
