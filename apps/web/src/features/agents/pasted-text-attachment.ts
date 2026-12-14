import { agentInputAttachmentMaxBytes, agentVideoAttachmentContentType, agentVideoAttachmentMaxBytes } from '@maxsocial/shared';

export const pastedTextAttachmentThresholdBytes = 64 * 1024;
export const pastedTextAttachmentMaxBytes = agentInputAttachmentMaxBytes;
export const pastedTextAttachmentMaxCount = 3;

export const imageAutoCompressMaxDimension = 2048;
export const imageAutoCompressThresholdBytes = 1.5 * 1024 * 1024;
export const imageAutoCompressTargetBytes = 2 * 1024 * 1024;

export type PendingAttachment = {
  id: string;
  filename: string;
  contentType: string;
  content?: string;
  contentBase64?: string;
  videoFile?: File;
  byteSize: number;
};

export type PendingTextAttachment = PendingAttachment & {contentType:'text/plain';content:string};

export function getUtf8ByteSize(value: string) {
  return new TextEncoder().encode(value).byteLength;
}

export function shouldConvertPasteToAttachment(value: string) {
  return getUtf8ByteSize(value) >= pastedTextAttachmentThresholdBytes;
}

export function createPendingTextAttachment(value: string, sequence: number): PendingTextAttachment {
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');

  return {
    id: `paste-${timestamp}-${sequence}`,
    filename: `pasted-text-${timestamp}-${sequence}.txt`,
    contentType: 'text/plain',
    content: value,
    byteSize: getUtf8ByteSize(value)
  };
}

/**
 * Extracts pasted files reliably across macOS/Electron/Chrome/Safari by checking both
 * `clipboardData.files` and `clipboardData.items` (deduplicated) and ensuring screenshots get a filename.
 */
export function extractClipboardFiles(clipboardData: DataTransfer | null | undefined): File[] {
  if (!clipboardData) return [];
  const collected: File[] = [];
  const seen = new Set<string>();
  const add = (file: File | null, index: number) => {
    if (!file || !file.size) return;
    const key = `${file.name}:${file.type}:${file.size}:${file.lastModified}`;
    if (seen.has(key)) return;
    seen.add(key);
    if (!file.name || file.name === 'image.png') {
      const ext = file.type === 'image/jpeg' ? 'jpg' : file.type === 'image/webp' ? 'webp' : file.type.startsWith('image/') ? 'png' : 'bin';
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      collected.push(new File([file], `pasted-${stamp}-${index + 1}.${ext}`, { type: file.type || 'application/octet-stream', lastModified: file.lastModified }));
    } else {
      collected.push(file);
    }
  };

  Array.from(clipboardData.files ?? []).forEach((file, idx) => add(file, idx));
  if (clipboardData.items) {
    Array.from(clipboardData.items).forEach((item, idx) => {
      if (item.kind === 'file') add(item.getAsFile(), idx);
    });
  }
  return collected;
}

const compressibleImageTypes = new Set(['image/png', 'image/jpeg', 'image/webp']);

/**
 * Automatically downscales and compresses large raster images client-side (PNG/JPEG/WebP)
 * so pasted 4K Retina screenshots and large phone photos upload fast and stay within size limits.
 * Non-images, animated GIFs, SVGs, and already-small images are returned untouched.
 */
export async function compressImageFileIfNeeded(
  file: File,
  options?: { maxDimension?: number; thresholdBytes?: number; targetBytes?: number }
): Promise<File> {
  if (typeof document === 'undefined' || typeof URL === 'undefined' || !compressibleImageTypes.has(file.type)) {
    return file;
  }
  const maxDim = options?.maxDimension ?? imageAutoCompressMaxDimension;
  const thresholdBytes = options?.thresholdBytes ?? imageAutoCompressThresholdBytes;
  const targetBytes = options?.targetBytes ?? imageAutoCompressTargetBytes;

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('image_decode_failed'));
      el.src = objectUrl;
    });

    const needsResize = img.naturalWidth > maxDim || img.naturalHeight > maxDim;
    const needsCompress = file.size > thresholdBytes;
    if (!needsResize && !needsCompress) return file;

    const scale = needsResize ? Math.min(maxDim / img.naturalWidth, maxDim / img.naturalHeight) : 1;
    const width = Math.max(1, Math.round(img.naturalWidth * scale));
    const height = Math.max(1, Math.round(img.naturalHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;
    ctx.drawImage(img, 0, 0, width, height);

    const qualities = [0.86, 0.74, 0.62];
    let bestBlob: Blob | null = null;
    for (const quality of qualities) {
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
      if (!blob) continue;
      bestBlob = blob;
      if (blob.size <= targetBytes) break;
    }

    if (!bestBlob || bestBlob.size >= file.size) return file;
    const baseName = file.name.replace(/\.[^.]+$/u, '') || 'image';
    return new File([bestBlob], `${baseName}.jpg`, { type: 'image/jpeg', lastModified: file.lastModified });
  } catch {
    return file;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function prepareAttachmentFiles(files: readonly File[]): Promise<File[]> {
  return Promise.all(files.map((file) => compressImageFileIfNeeded(file)));
}

export async function createPendingFileAttachment(file:File,sequence:number, useBinaryVideo = false):Promise<PendingAttachment>{
  const videoType = agentVideoAttachmentContentType(file.type, file.name);
  if (useBinaryVideo && videoType) return { id: `file-${crypto.randomUUID()}`, filename: file.name || `video-${sequence}`,
    contentType: videoType, byteSize: file.size, videoFile: file };
  const bytes=new Uint8Array(await file.arrayBuffer());
  let binary='';
  for(let offset=0;offset<bytes.length;offset+=0x8000)binary+=String.fromCharCode(...bytes.subarray(offset,offset+0x8000));
  return {
    id:`file-${crypto.randomUUID()}`,
    filename:file.name||`attachment-${sequence}`,
    contentType:file.type||'application/octet-stream',
    contentBase64:btoa(binary),
    byteSize:bytes.byteLength
  };
}

export function formatAttachmentByteSize(byteSize: number) {
  if (byteSize < 1024) {
    return `${byteSize} B`;
  }

  if (byteSize < 1024 * 1024) {
    return `${Math.max(1, Math.round(byteSize / 1024))} KB`;
  }

  return `${(byteSize / (1024 * 1024)).toFixed(1)} MB`;
}

export function inputAttachmentIssue(file: File, zh: boolean) {
  if (!file.size) return zh ? '附件不能为空。' : 'The attachment is empty.';
  const video = agentVideoAttachmentContentType(file.type, file.name);
  if (video) return file.size <= agentVideoAttachmentMaxBytes ? null : (zh ? '单个视频最多 50 MB。' : 'Each video can be up to 50 MB.');
  if (file.type.startsWith('video/')) return zh ? '请选择 MP4、MOV 或 WebM 视频。' : 'Choose an MP4, MOV, or WebM video.';
  return file.size <= pastedTextAttachmentMaxBytes ? null : (zh ? '图片及其他附件单个最多 20 MB。' : 'Each image or other attachment can be up to 20 MB.');
}
