/**
 * Reduce una imagen subida por el usuario y la devuelve como data URL. En Neon no hay almacenamiento de
 * archivos: el logo y el fondo del negocio viajan dentro de businesses (logo_url / background_url), por eso se
 * reducen antes de guardarlos. El PNG conserva la transparencia (logos); el JPEG pesa menos (fondos).
 */
export async function imageFileToDataUrl(
  file: File,
  opts: { maxSide: number; type?: 'image/png' | 'image/jpeg'; quality?: number; maxChars?: number }
): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('El archivo no es una imagen.');
  const bitmap = await loadBitmap(file);
  const scale = Math.min(1, opts.maxSide / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('No se pudo procesar la imagen.');
  ctx.drawImage(bitmap, 0, 0, width, height);
  const type = opts.type ?? 'image/jpeg';
  let quality = opts.quality ?? 0.85;
  let dataUrl = canvas.toDataURL(type, quality);
  const maxChars = opts.maxChars ?? 900_000;
  // JPEG: si aun así pesa demasiado, se baja la calidad hasta que quepa.
  while (type === 'image/jpeg' && dataUrl.length > maxChars && quality > 0.4) {
    quality -= 0.1;
    dataUrl = canvas.toDataURL(type, quality);
  }
  if (dataUrl.length > maxChars) throw new Error('La imagen es demasiado pesada. Prueba con una más pequeña.');
  return dataUrl;
}

function loadBitmap(file: File): Promise<{ width: number; height: number } & CanvasImageSource> {
  const url = URL.createObjectURL(file);
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('No se pudo leer la imagen.'));
    };
    img.src = url;
  });
}
