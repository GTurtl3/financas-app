// Backlog: canais não são categorias; validação nunca silenciosa.
import { describe, it, expect } from 'vitest';
import { isChannelKey } from '../src/composables/useUncategorizedGroups.js';

describe('isChannelKey', () => {
  it('deteta canais/contrapartes', () => {
    for (const k of ['PAYPAL EUROPE', 'REVOLUT', 'CPR', 'MBWAY', 'CURVE']) {
      expect(isChannelKey(k)).toBe(true);
    }
  });
  it('não marca entidades normais', () => {
    for (const k of ['CONTINENTE', 'OUTROS', 'CP COMBOIOS', '']) {
      expect(isChannelKey(k)).toBe(false);
    }
  });
});
