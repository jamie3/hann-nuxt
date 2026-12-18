/**
 * Reject oversized request bodies before any handler buffers them into memory.
 *
 * h3's readBody/readMultipartFormData read the whole body into memory with no
 * limit, so without this a single request could exhaust server memory.
 */

const MB = 1024 * 1024;

// Default limit for JSON/form API requests
const DEFAULT_BODY_LIMIT = 2 * MB;

// File uploads (referral documents)
const UPLOAD_BODY_LIMIT = 50 * MB;

const UPLOAD_PATH = /^\/api\/referral\/[^/]+\/files\/upload\/?$/;

const METHODS_WITH_BODY = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export default defineEventHandler((event) => {
  const method = (event.node.req.method || 'GET').toUpperCase();
  if (!METHODS_WITH_BODY.has(method)) {
    return;
  }

  const contentLengthHeader = event.node.req.headers['content-length'];
  const transferEncoding = event.node.req.headers['transfer-encoding'];

  // Streaming (chunked) bodies have no declared length we can check up front.
  if (contentLengthHeader === undefined) {
    if (transferEncoding) {
      throw createError({
        statusCode: 411,
        statusMessage: 'Length Required',
      });
    }
    return; // no body
  }

  const contentLength = Number(contentLengthHeader);
  if (!Number.isFinite(contentLength) || contentLength < 0) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid Content-Length' });
  }

  const path = (event.node.req.url || '').split('?')[0];
  const limit = UPLOAD_PATH.test(path) ? UPLOAD_BODY_LIMIT : DEFAULT_BODY_LIMIT;

  if (contentLength > limit) {
    throw createError({
      statusCode: 413,
      statusMessage: 'Payload Too Large',
      message: `Request body exceeds the ${Math.round(limit / MB)} MB limit`,
    });
  }
});
