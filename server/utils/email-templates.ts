import { readFileSync } from 'fs';
import { join } from 'path';
import { Liquid } from 'liquidjs';

// HTML-escaping engine: every {{ output }} is escaped by default, so values
// that come from the public referral forms (names, presenting issues, ...)
// cannot inject markup or scripts into emails or the staff UI. Template
// authors can still opt out per-output with the `raw` filter.
const liquid = new Liquid({ outputEscape: 'escape' });

// Non-escaping engine, only for plain-text output such as email subjects.
const plainTextLiquid = new Liquid();

/**
 * Load and render an email template using Liquid
 * @param templateName - Name of the template file (without .html)
 * @param data - Data to inject into template
 * @returns Rendered HTML string
 */
export async function renderEmailTemplate(
  templateName: string,
  data: Record<string, any>
): Promise<string> {
  const templatePath = join(process.cwd(), 'server', 'templates', 'emails', `${templateName}.html`);
  const template = readFileSync(templatePath, 'utf-8');
  return await liquid.parseAndRender(template, data);
}

/**
 * Render a raw Liquid template string (e.g. a database-stored email template).
 * Supports nested variables such as {{ referral.first_name }}.
 * @param templateString - The raw template source
 * @param data - Data to inject into the template
 * @param options.plainText - Render without HTML escaping (only for plain-text
 *   output such as email subjects; never for HTML bodies)
 * @returns Rendered string
 */
export async function renderTemplateString(
  templateString: string,
  data: Record<string, any>,
  options: { plainText?: boolean } = {}
): Promise<string> {
  const engine = options.plainText ? plainTextLiquid : liquid;
  return await engine.parseAndRender(templateString, data);
}
