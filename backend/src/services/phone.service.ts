export interface PhoneNormalizationResult {
  valid: boolean;
  normalized: string;
  reason?: string;
}

/**
 * Normalizes phone numbers as strings, defaulting 10-digit Indian mobile numbers
 * (starting with 6-9) or 0-prefixed 11-digit numbers to +91 format.
 */
export function normalizePhoneNumber(rawInput: unknown): PhoneNormalizationResult {
  if (rawInput === null || rawInput === undefined) {
    return { valid: false, normalized: '', reason: 'Phone number is required' };
  }

  const raw = String(rawInput).trim();
  if (!raw) {
    return { valid: false, normalized: '', reason: 'Phone number is empty' };
  }

  const hasPlus = raw.startsWith('+');
  const digits = raw.replace(/\D/g, '');

  if (!digits) {
    return { valid: false, normalized: '', reason: 'No digits found in phone number' };
  }

  // Case 1: Already international with +
  if (hasPlus) {
    if (digits.length < 10 || digits.length > 15) {
      return { valid: false, normalized: '', reason: 'International number must be 10 to 15 digits' };
    }
    return { valid: true, normalized: `+${digits}` };
  }

  // Case 2: 10-digit Indian mobile number (starts with 6, 7, 8, or 9)
  if (digits.length === 10 && /^[6-9]\d{9}$/.test(digits)) {
    return { valid: true, normalized: `+91${digits}` };
  }

  // Case 3: 11-digit Indian number with leading 0
  if (digits.length === 11 && digits.startsWith('0') && /^0[6-9]\d{9}$/.test(digits)) {
    return { valid: true, normalized: `+91${digits.slice(1)}` };
  }

  // Case 4: 12-digit Indian number starting with 91
  if (digits.length === 12 && digits.startsWith('91') && /^91[6-9]\d{9}$/.test(digits)) {
    return { valid: true, normalized: `+${digits}` };
  }

  // Case 5: Other valid E.164 lengths without +
  if (digits.length >= 11 && digits.length <= 15) {
    return { valid: true, normalized: `+${digits}` };
  }

  return { valid: false, normalized: '', reason: 'Invalid Indian or international phone number format' };
}
