// New photos: decoded by the browser as an <img> (which applies the EXIF orientation, so the
// photo stands upright), drawn onto a canvas at most 1200 px wide (a photo taken upright becomes
// 1200×1600) and encoded again: WebP where the browser can, JPEG (quality 0.82) otherwise. Safari's
// canvas cannot encode WebP (through iOS 27): asked for it, toBlob quietly hands back a PNG, so the
// type that came back is checked, and the file name says the real format. The new file has no
// metadata at all: no position, camera or time. Stored in PocketBase's photos collection (5 MB
// max, JPG / PNG / WebP only — the same limits PocketBase enforces; it also refuses photos that
// still carry a GPS position, pb_hooks/photos.pb.js).
import { uploadPhoto } from '../api.js';

const MAX_W = 1200;
const MAX_H = 2400; // very tall images (a long screenshot, a panorama) stay within this too
const QUALITY = 0.82;
const MAX_BYTES = 5 * 1024 * 1024;
const TYPES = ['image/jpeg', 'image/png', 'image/webp'];

/**
 * @param {HTMLCanvasElement} canvas
 * @param {string} type
 * @param {number} quality
 * @returns {Promise<Blob | null>}
 */
const toBlob = (canvas, type, quality) => new Promise((resolve) => { canvas.toBlob(resolve, type, quality); });

/**
 * The photo, decoded and upright: an <img> applies the EXIF orientation to its natural size and
 * to what drawImage draws (createImageBitmap does not in every browser).
 * @param {File} file
 * @returns {Promise<HTMLImageElement>}
 */
async function decode(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * @param {File} file
 * @returns {Promise<Blob>}
 */
export async function shrink(file) {
  if (!TYPES.includes(file.type)) throw new Error(`${file.name}：只收 JPG、PNG、WebP`);
  /** @type {HTMLImageElement} */
  let img;
  try {
    img = await decode(file);
  } catch {
    throw new Error(`${file.name}：讀不出這張照片`);
  }
  const scale = Math.min(1, MAX_W / img.naturalWidth, MAX_H / img.naturalHeight);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('這個瀏覽器無法處理照片');
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  let blob = await toBlob(canvas, 'image/webp', QUALITY);
  // Safari (and any browser without a WebP encoder) answers with a PNG here: use JPEG instead
  if (!blob || blob.type !== 'image/webp') blob = await toBlob(canvas, 'image/jpeg', QUALITY);
  if (!blob) throw new Error(`${file.name}：無法轉換`);
  if (blob.size > MAX_BYTES) throw new Error(`${file.name}：縮小後仍超過 5 MB`);
  return blob;
}

/**
 * Shrink and upload one photo; returns its path for a place's img list.
 * @param {File} file
 */
export async function addPhoto(file) {
  const blob = await shrink(file);
  return uploadPhoto(blob, blob.type === 'image/webp' ? 'photo.webp' : 'photo.jpg');
}
