import { describe, it, expect } from 'vitest';
import { normalizePhoneNumber } from '../services/phone.service.js';
import { encryptSecret, decryptSecret } from '../services/crypto.service.js';

describe('Phone Normalization Service', () => {
  it('normalizes 10-digit Indian mobile numbers to +91', () => {
    expect(normalizePhoneNumber('9845012345')).toEqual({
      valid: true,
      normalized: '+919845012345',
    });
  });

  it('normalizes 0-prefixed 11-digit Indian mobile numbers to +91', () => {
    expect(normalizePhoneNumber('09845012345')).toEqual({
      valid: true,
      normalized: '+919845012345',
    });
  });

  it('preserves international + numbers and strips formatting', () => {
    expect(normalizePhoneNumber('+91 98450-12345')).toEqual({
      valid: true,
      normalized: '+919845012345',
    });
    expect(normalizePhoneNumber('+1 (415) 555-2671')).toEqual({
      valid: true,
      normalized: '+14155552671',
    });
  });

  it('rejects invalid phone numbers', () => {
    expect(normalizePhoneNumber('12345').valid).toBe(false);
    expect(normalizePhoneNumber('').valid).toBe(false);
  });
});

describe('Crypto Service', () => {
  it('encrypts and decrypts secrets symmetrically with AES-256-GCM', () => {
    const secret = 'ya29.a0AfH6SMBx_refresh_token_sample';
    const encrypted = encryptSecret(secret);
    expect(encrypted).not.toContain(secret);
    expect(decryptSecret(encrypted)).toBe(secret);
  });
});
