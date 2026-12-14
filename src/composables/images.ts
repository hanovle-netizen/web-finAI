// Фото чеков: уменьшение перед отправкой и загрузка с сервера по токену.
import { reactive } from 'vue';
import { api, BASE_URL } from '../api';

const MAX_SIDE = 1600;

/** Уменьшаем до 1600 px, как мобильное приложение: чек читается, а запрос лёгкий. */
export async function prepareImage(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('Прикрепить можно только фото');
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error('Не удалось прочитать фото');
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
  // Прозрачный PNG без подложки стал бы в JPEG чёрным.
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL('image/jpeg', 0.82);
}

const cache = reactive(new Map<string, string>());

/** Картинки из истории закрыты авторизацией — их нельзя поставить прямо в src. */
export function imageSrc(path: string): string {
  if (path.startsWith('data:')) return path;
  const known = cache.get(path);
  if (known !== undefined) return known;
  // Загрузка начинается вне отрисовки, чтобы не менять реактивные данные во время неё.
  queueMicrotask(() => {
    if (cache.has(path)) return;
    cache.set(path, '');
    void api.chatImage(path).then(
      (blob) => cache.set(path, URL.createObjectURL(blob)),
      () => cache.delete(path),
    );
  });
  return '';
}

/** Сервер и модель принимают только data-URL: при повторе фото из истории читаем обратно. */
export async function asDataUrl(path: string): Promise<string | null> {
  if (path.startsWith('data:')) return path;
  try {
    const blob = await api.chatImage(path.replace(BASE_URL, ''));
    return await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}
