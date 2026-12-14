export const agentVideoAttachmentMaxBytes = 50 * 1024 * 1024;

export function agentVideoAttachmentContentType(contentType: string, filename: string) {
  const mime = contentType.toLowerCase();
  if (mime === 'video/x-m4v') return 'video/mp4';
  if (mime === 'video/mp4' || mime === 'video/quicktime' || mime === 'video/webm') return mime;
  if (mime && mime !== 'application/octet-stream') return null;
  if (/\.(mp4|m4v)$/i.test(filename)) return 'video/mp4';
  if (/\.mov$/i.test(filename)) return 'video/quicktime';
  if (/\.webm$/i.test(filename)) return 'video/webm';
  return null;
}
