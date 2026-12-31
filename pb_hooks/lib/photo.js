/// <reference path="../../types/pocketbase-0.43.3.d.ts" />
// Photos are public (anyone can view one by its id), so they must not say where they were
// taken. The editor re-encodes every photo in the browser, which leaves no metadata at all
// (site/js/edit/photos.js); photos.pb.js refuses any upload that still has a position, whichever
// way it came in (the Dashboard, the API). gpsIn is a pure function: npm run data and
// npm run audit:public use it on the site's own photos and on the uploaded ones.

const MAX_BYTES = 6 * 1024 * 1024; // the photos collection takes 5 MB at most
const XMP_GPS = /GPS ?(?:Lat|Long)itude|GPSCoordinates/i;

/**
 * Whether an image file still says where it was taken: GPS latitude or longitude in its EXIF
 * (JPEG APP1, PNG eXIf, WebP EXIF) or in its XMP. JPEG, PNG and WebP, the types the photos
 * collection takes; anything else is left to PocketBase's own type check.
 * @param {ArrayLike<number>} b  the file's bytes
 * @returns {string}  what was found ('' when nothing)
 */
function gpsIn(b) {
  const n = b.length;
  /** @param {number} i @param {number} len */
  const ascii = (i, len) => {
    let s = '';
    for (let k = i; k < i + len && k < n; k += 1) s += String.fromCharCode(b[k]);
    return s;
  };
  /** @param {number} i */
  const u16be = (i) => (b[i] << 8) | b[i + 1];
  /** @param {number} i */
  const u32be = (i) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
  /** @param {number} i */
  const u32le = (i) => (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0;

  /**
   * A TIFF block (EXIF): does its GPS IFD hold a latitude or longitude? A block that cannot be
   * read counts as having one: better refused than leaked.
   * @param {number} start
   * @param {number} end
   * @returns {string}
   */
  function tiffGps(start, end) {
    end = Math.min(end, n);
    const order = ascii(start, 2);
    if (order !== 'II' && order !== 'MM') return 'unreadable EXIF';
    const le = order === 'II';
    /** @param {number} i */
    const r16 = (i) => (le ? b[i] | (b[i + 1] << 8) : (b[i] << 8) | b[i + 1]);
    /** @param {number} i */
    const r32 = (i) => (le ? u32le(i) : u32be(i));
    /**
     * The entries of the IFD at `off` (relative to the block): tag, and where its value field is.
     * @param {number} off
     * @returns {{ tag: number, value: number }[] | null}
     */
    const ifd = (off) => {
      const at = start + off;
      if (off < 8 || at + 2 > end) return null;
      const count = r16(at);
      if (at + 2 + count * 12 > end) return null;
      /** @type {{ tag: number, value: number }[]} */
      const out = [];
      for (let k = 0; k < count; k += 1) out.push({ tag: r16(at + 2 + k * 12), value: at + 2 + k * 12 + 8 });
      return out;
    };
    const ifd0 = ifd(r32(start + 4));
    if (!ifd0) return 'unreadable EXIF';
    const ptr = ifd0.find((x) => x.tag === 0x8825); // GPSInfo: the offset of the GPS IFD
    if (!ptr) return '';
    const gps = ifd(r32(ptr.value));
    if (!gps) return 'unreadable GPS data in EXIF';
    // 1–4: latitude ref, latitude, longitude ref, longitude
    return gps.some((x) => x.tag >= 1 && x.tag <= 4) ? 'GPS position in EXIF' : '';
  }

  /** @param {number} start @param {number} end */
  const xmpGps = (start, end) => (XMP_GPS.test(ascii(start, Math.min(end, n) - start)) ? 'GPS position in XMP' : '');

  // JPEG: segments up to the image data
  if (b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 4 <= n && b[i] === 0xff) {
      const m = b[i + 1];
      if (m === 0xd9 || m === 0xda) break; // end, or the image data: no metadata after this
      if (m === 0x01 || (m >= 0xd0 && m <= 0xd7) || m === 0xff) { i += m === 0xff ? 1 : 2; continue; }
      const end = i + 2 + u16be(i + 2);
      if (m === 0xe1) {
        const why = ascii(i + 4, 6) === 'Exif\0\0' ? tiffGps(i + 10, end) : xmpGps(i + 4, end);
        if (why) return why;
      }
      i = end;
    }
    return '';
  }
  // PNG: chunks
  if (b[0] === 0x89 && ascii(1, 3) === 'PNG') {
    let i = 8;
    while (i + 8 <= n) {
      const len = u32be(i);
      const type = ascii(i + 4, 4);
      const start = i + 8;
      const end = start + len;
      if (type === 'eXIf') { const why = tiffGps(start, end); if (why) return why; }
      if (type === 'iTXt' || type === 'tEXt' || type === 'zTXt') {
        const key = ascii(start, 18);
        // zTXt and compressed iTXt cannot be searched without inflating: refuse compressed XMP
        if (key === 'XML:com.adobe.xmp\0' && (type === 'zTXt' || (type === 'iTXt' && b[start + 18] === 1))) return 'compressed XMP (cannot be checked)';
        const why = xmpGps(start, end);
        if (why) return why;
      }
      if (type === 'IEND') break;
      i = end + 4; // CRC
    }
    return '';
  }
  // WebP: RIFF chunks
  if (ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') {
    let i = 12;
    while (i + 8 <= n) {
      const type = ascii(i, 4);
      const len = u32le(i + 4);
      const start = i + 8;
      const end = start + len;
      if (type === 'EXIF') { const why = tiffGps(ascii(start, 6) === 'Exif\0\0' ? start + 6 : start, end); if (why) return why; }
      if (type === 'XMP ') { const why = xmpGps(start, end); if (why) return why; }
      i = end + (len & 1);
    }
    return '';
  }
  return '';
}

/**
 * Refuse a photo upload that still says where it was taken (photos.pb.js).
 * @param {core.RecordRequestEvent} e
 */
function refuseGps(e) {
  const rec = e.record;
  if (!rec) return;
  for (const f of rec.getUnsavedFiles('file')) {
    if (!f) continue;
    const r = f.reader.open();
    /** @type {number[]} */
    let bytes;
    try { bytes = toBytes(r, MAX_BYTES); } finally { r.close(); }
    const why = gpsIn(bytes);
    if (why) throw new BadRequestError(`這張照片帶有拍攝位置（${why}），請先去掉位置資訊再上傳；網頁編輯（EDIT MODE）的上傳會自動去掉`);
  }
}

module.exports = { gpsIn, refuseGps };
