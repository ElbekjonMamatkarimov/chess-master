// Pure TypeScript PKZIP Builder & PNG Icon Generator (Zero external dependencies)
// Generates valid Manifest V3 Chrome Extension ZIP packages directly in the browser.

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function adler32(bytes: Uint8Array): number {
  let a = 1;
  let b = 0;
  for (let i = 0; i < bytes.length; i++) {
    a = (a + bytes[i]) % 65521;
    b = (b + a) % 65521;
  }
  return ((b << 16) | a) >>> 0;
}

function writeU32BE(buf: Uint8Array, offset: number, val: number): void {
  buf[offset] = (val >>> 24) & 0xff;
  buf[offset + 1] = (val >>> 16) & 0xff;
  buf[offset + 2] = (val >>> 8) & 0xff;
  buf[offset + 3] = val & 0xff;
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  writeU32BE(out, 0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  const crc = crc32(out.subarray(4, 8 + data.length));
  writeU32BE(out, 8 + data.length, crc);
  return out;
}

/**
 * Generate a crisp valid RGBA PNG icon (dark obsidian rounded tile with gold crown silhouette).
 */
export function createCrownPngBytes(size: number): Uint8Array {
  const rowStride = 1 + size * 4;
  const raw = new Uint8Array(rowStride * size);

  const cornerR = size * 0.2;
  for (let y = 0; y < size; y++) {
    const rowStart = y * rowStride;
    raw[rowStart] = 0; // filter type 0
    for (let x = 0; x < size; x++) {
      const idx = rowStart + 1 + x * 4;
      // Normalized coords [0..1]
      const nx = (x + 0.5) / size;
      const ny = (y + 0.5) / size;

      // Rounded rect mask
      const dx = Math.max(0, Math.abs(x + 0.5 - size / 2) - (size / 2 - cornerR));
      const dy = Math.max(0, Math.abs(y + 0.5 - size / 2) - (size / 2 - cornerR));
      const inside = dx * dx + dy * dy <= cornerR * cornerR;

      if (!inside) {
        raw[idx] = 0;
        raw[idx + 1] = 0;
        raw[idx + 2] = 0;
        raw[idx + 3] = 0;
        continue;
      }

      // Check subtle border
      const isBorder =
        x === 0 || y === 0 || x === size - 1 || y === size - 1 || dx * dx + dy * dy > (cornerR - 1.2) * (cornerR - 1.2);

      // Crown silhouette in center
      const inBase = ny >= 0.68 && ny <= 0.76 && nx >= 0.24 && nx <= 0.76;
      let inCrownBody = false;
      if (ny >= 0.30 && ny <= 0.64 && nx >= 0.22 && nx <= 0.78) {
        // 3 peaks: x=0.25, x=0.50, x=0.75
        const leftPeak = 0.34 + Math.abs(nx - 0.26) * 0.9;
        const midPeak = 0.26 + Math.abs(nx - 0.50) * 1.1;
        const rightPeak = 0.34 + Math.abs(nx - 0.74) * 0.9;
        const topEdge = Math.min(leftPeak, midPeak, rightPeak);
        if (ny >= topEdge) inCrownBody = true;
      }

      if (inBase || inCrownBody) {
        // Gold #D4A853
        raw[idx] = 212;
        raw[idx + 1] = 168;
        raw[idx + 2] = 83;
        raw[idx + 3] = 255;
      } else if (isBorder) {
        raw[idx] = 48;
        raw[idx + 1] = 56;
        raw[idx + 2] = 68;
        raw[idx + 3] = 255;
      } else {
        // Obsidian #181B20
        raw[idx] = 24;
        raw[idx + 1] = 27;
        raw[idx + 2] = 32;
        raw[idx + 3] = 255;
      }
    }
  }

  // Wrap raw scanlines in uncompressed zlib stream (stored DEFLATE blocks)
  const maxBlock = 65535;
  const numBlocks = Math.ceil(raw.length / maxBlock);
  const zlibLen = 2 + raw.length + numBlocks * 5 + 4;
  const zlib = new Uint8Array(zlibLen);
  zlib[0] = 0x78;
  zlib[1] = 0x01;
  let zPos = 2;
  for (let offset = 0; offset < raw.length; offset += maxBlock) {
    const len = Math.min(maxBlock, raw.length - offset);
    const isFinal = offset + len >= raw.length ? 1 : 0;
    zlib[zPos++] = isFinal;
    zlib[zPos++] = len & 0xff;
    zlib[zPos++] = (len >>> 8) & 0xff;
    const nlen = ~len & 0xffff;
    zlib[zPos++] = nlen & 0xff;
    zlib[zPos++] = (nlen >>> 8) & 0xff;
    zlib.set(raw.subarray(offset, offset + len), zPos);
    zPos += len;
  }
  writeU32BE(zlib, zPos, adler32(raw));

  // IHDR
  const ihdr = new Uint8Array(13);
  writeU32BE(ihdr, 0, size);
  writeU32BE(ihdr, 4, size);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const c1 = pngChunk('IHDR', ihdr);
  const c2 = pngChunk('IDAT', zlib);
  const c3 = pngChunk('IEND', new Uint8Array(0));

  const png = new Uint8Array(sig.length + c1.length + c2.length + c3.length);
  let p = 0;
  png.set(sig, p); p += sig.length;
  png.set(c1, p); p += c1.length;
  png.set(c2, p); p += c2.length;
  png.set(c3, p);
  return png;
}

export interface ZipFileEntry {
  path: string;
  data: Uint8Array | string;
}

/**
 * Build a valid uncompressed PKZIP (.zip) archive in memory.
 */
export function buildZipArchive(entries: ZipFileEntry[]): Uint8Array {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.path);
    const dataBytes = typeof entry.data === 'string' ? encoder.encode(entry.data) : entry.data;
    const crc = crc32(dataBytes);

    // Local File Header (30 bytes + name)
    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true); // version needed
    lv.setUint16(6, 0x0800, true); // UTF-8
    lv.setUint16(8, 0, true); // stored (no compression)
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, dataBytes.length, true);
    lv.setUint32(22, dataBytes.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    localHeader.set(nameBytes, 30);

    localParts.push(localHeader, dataBytes);

    // Central Directory Header (46 bytes + name)
    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, dataBytes.length, true);
    cv.setUint32(24, dataBytes.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    centralHeader.set(nameBytes, 46);

    centralParts.push(centralHeader);
    offset += localHeader.length + dataBytes.length;
  }

  const centralSize = centralParts.reduce((s, p) => s + p.length, 0);

  // End of Central Directory Record (22 bytes)
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const totalSize = offset + centralSize + eocd.length;
  const archive = new Uint8Array(totalSize);
  let pos = 0;
  for (const part of localParts) {
    archive.set(part, pos);
    pos += part.length;
  }
  for (const part of centralParts) {
    archive.set(part, pos);
    pos += part.length;
  }
  archive.set(eocd, pos);
  return archive;
}
