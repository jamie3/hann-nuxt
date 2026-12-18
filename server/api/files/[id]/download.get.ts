import { getFileService } from '../../../service';

export default defineEventHandler(async (event) => {
  const fileId = event.context.params?.id;

  if (!fileId) {
    throw createError({
      statusCode: 400,
      message: 'File ID is required',
    });
  }

  const fileService = getFileService();
  const file = await fileService.getFileById(fileId);

  if (!file) {
    throw createError({
      statusCode: 404,
      message: 'File not found',
    });
  }

  // Set response headers for file download
  // The stored file name and MIME type come from the uploader: sanitize the
  // name for the header and stop browsers from sniffing/rendering the content.
  const asciiName = file.file_name.replace(/[^\x20-\x7E]|["\\]/g, '_') || 'download';
  const encodedName = encodeURIComponent(file.file_name);

  setResponseHeaders(event, {
    'Content-Type': file.mime_type || 'application/octet-stream',
    'Content-Disposition': `attachment; filename="${asciiName}"; filename*=UTF-8''${encodedName}`,
    'Content-Length': file.file_size.toString(),
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; sandbox",
  });

  return file.file_data;
});
