import { describe, it, expect } from 'vitest';
import { extractTemplateVariables, renderTemplateBody } from '../services/template.service.js';
import { evaluateEligibility } from '../services/consent.service.js';
import { validateImportRows } from '../services/excel.service.js';

describe('Template Service', () => {
  it('extracts unique dynamic variables from template body', () => {
    const vars = extractTemplateVariables(
      'Hello {{customer_name}}, your order {{order_number}} for {{product}} is ready at {{business_name}}.'
    );
    expect(vars).toEqual(['customer_name', 'order_number', 'product', 'business_name']);
  });

  it('validates missing variables before sending', () => {
    const res = renderTemplateBody('Hello {{customer_name}}, due amount is {{amount}}.', {
      customer_name: 'Ramesh',
    });
    expect(res.valid).toBe(false);
    expect(res.missingVariables).toEqual(['amount']);
  });

  it('renders complete templates cleanly', () => {
    const res = renderTemplateBody('Hello {{customer_name}}, thank you for choosing {{business_name}}.', {
      customer_name: 'Suresh',
      business_name: 'Hindustan Saw Mill',
    });
    expect(res.valid).toBe(true);
    expect(res.rendered).toBe('Hello Suresh, thank you for choosing Hindustan Saw Mill.');
  });
});

describe('Consent & Opt-Out Enforcement', () => {
  it('blocks contacts without consent', () => {
    expect(evaluateEligibility(false, false)).toEqual({
      eligible: false,
      reason: 'No recorded customer consent',
    });
  });

  it('blocks opted-out contacts even if previously consented', () => {
    expect(evaluateEligibility(true, true)).toEqual({
      eligible: false,
      reason: 'Contact has opted out',
    });
  });

  it('allows consented contacts who have not opted out', () => {
    expect(evaluateEligibility(true, false)).toEqual({ eligible: true });
  });
});

describe('Excel Import Validation', () => {
  it('normalizes +91 numbers, flags duplicates, and never assumes consent', () => {
    const rows = [
      { Name: 'Anil', Phone: '9845011111', Consent: 'Yes' },
      { Name: 'NoConsent', Phone: '9845022222', Consent: '' },
      { Name: 'Dup', Phone: '9845011111', Consent: 'Yes' },
      { Name: 'Bad', Phone: '123', Consent: 'Yes' },
    ];
    const mapping = { customer_name: 'Name', phone_number: 'Phone', consent_status: 'Consent' };
    const result = validateImportRows(rows, mapping, new Set(['+919900099000']));

    expect(result.validRows.length).toBe(2);
    expect(result.validRows[0].phone_number).toBe('+919845011111');
    expect(result.validRows[0].consented).toBe(true);
    expect(result.validRows[1].consented).toBe(false);
    expect(result.duplicates.length).toBe(1);
    expect(result.invalidRows.length).toBe(1);
  });
});
