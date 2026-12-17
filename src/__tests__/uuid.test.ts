import { describe, expect, it } from 'vitest';

import { generateUuidV7, isUuidV7 } from '../utils/uuid';

describe('uuid v7 utilities', () => {
  it('generates valid monotonic RFC 9562 UUID v7 values', () => {
    const ids: string[] = [];
    for (let i = 0; i < 50; i += 1) {
      ids.push(generateUuidV7());
    }

    for (let i = 0; i < ids.length; i += 1) {
      const id = ids[i];
      expect(id).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
      );
      expect(isUuidV7(id)).toBe(true);
      if (i > 0) {
        expect(id > ids[i - 1]).toBe(true);
      }
    }
  });

  it('rejects UUID v4 and invalid strings', () => {
    expect(isUuidV7('550e8400-e29b-41d4-a716-446655440000')).toBe(false);
    expect(isUuidV7('not-a-uuid')).toBe(false);
    expect(isUuidV7('')).toBe(false);
    expect(isUuidV7(null)).toBe(false);
    expect(isUuidV7(undefined)).toBe(false);
  });
});
