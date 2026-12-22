const VARIABLE_REGEX = /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g;

export function extractTemplateVariables(body: string): string[] {
  const found = new Set<string>();
  let match: RegExpExecArray | null;
  const regex = new RegExp(VARIABLE_REGEX.source, 'g');
  while ((match = regex.exec(body)) !== null) {
    found.add(match[1]);
  }
  return Array.from(found);
}

export interface TemplateRenderResult {
  rendered: string;
  missingVariables: string[];
  valid: boolean;
}

export function renderTemplateBody(
  body: string,
  variables: Record<string, string | number | null | undefined>
): TemplateRenderResult {
  const required = extractTemplateVariables(body);
  const missingVariables: string[] = [];

  for (const key of required) {
    const val = variables[key];
    if (val === undefined || val === null || String(val).trim() === '') {
      missingVariables.push(key);
    }
  }

  const rendered = body.replace(new RegExp(VARIABLE_REGEX.source, 'g'), (_full, key: string) => {
    const val = variables[key];
    return val !== undefined && val !== null && String(val).trim() !== ''
      ? String(val)
      : `{{${key}}}`;
  });

  return {
    rendered,
    missingVariables,
    valid: missingVariables.length === 0,
  };
}
