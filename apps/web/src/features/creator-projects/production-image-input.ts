const maxEncodedImageBytes = 112_500;
const maxUploadImageBytes = 20 * 1024 * 1024;

export async function encodeProductionImage(file: File): Promise<string> {
  if (file.size > maxUploadImageBytes || !['image/jpeg','image/png'].includes(file.type)) {
    throw new Error('Choose a PNG or JPEG of up to 20 MB.');
  }

  let prepared: Blob = file;
  if (file.size > maxEncodedImageBytes) {
    const bitmap = await createImageBitmap(file);
    try {
      const canvas = document.createElement('canvas');
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Image compression is unavailable in this browser.');
      for (const size of [1350,1080,800,600]) {
        const scale = Math.min(1, size / Math.max(bitmap.width,bitmap.height));
        canvas.width = Math.max(1, Math.round(bitmap.width * scale));
        canvas.height = Math.max(1, Math.round(bitmap.height * scale));
        context.fillStyle = '#fff';
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        const compressed = await new Promise<Blob>((resolve,reject) => {
          canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Image compression failed.')), 'image/jpeg', 0.75);
        });
        if (compressed.size <= maxEncodedImageBytes) {
          prepared = compressed;
          break;
        }
      }
    } finally {
      bitmap.close();
    }
  }
  if (prepared.size > maxEncodedImageBytes) throw new Error('This image could not be compressed. Choose a different image.');
  const bytes = new Uint8Array(await prepared.arrayBuffer());
  let raw = '';
  for (let offset = 0; offset < bytes.length; offset += 8192) {
    raw += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  }
  return btoa(raw);
}
