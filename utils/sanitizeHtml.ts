import DOMPurify from 'dompurify';

/**
 * Sanitize untrusted HTML before inserting it into the live DOM (innerHTML /
 * v-html). Strips scripts, event handler attributes, javascript: URLs, etc.
 *
 * Client-side only: DOMPurify needs a DOM. On the server it returns an empty
 * string rather than passing unsanitized HTML through.
 */
export function sanitizeHtml(html: string | null | undefined): string {
  if (!html) return '';
  if (!import.meta.client || !DOMPurify.isSupported) return '';
  return DOMPurify.sanitize(html);
}
