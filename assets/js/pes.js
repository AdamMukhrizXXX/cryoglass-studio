// pes.js — Pustaka format PES/Football (alat sebenar, bukan mock).
//
// Merangkumi:
//   1. Penyahzip ZIP tulen (central directory + DEFLATE melalui DecompressionStream)
//   2. Parser CRIWARE CPK: header "CPK " → UTF table → TOC / ITOC / ETOC → CRILAYLA
//   3. Parser CRI UTF table (rows/columns, storage & datatype)
//   4. Penyahmampat CRILAYLA (bit-stream songsang)
//   5. Parser Fox Engine FMDL → geometri Three.js
//   6. Penukar Fox Engine FTEX (+ .ftexs) → DDS
//   7. Penyahkod DDS (DXT1/DXT3/DXT5/RGBA/Luminance) → RGBA untuk pratonton
//
// Semua algoritma mengikut sumber rujukan sebenar:
//   - CriPakTools (esperknight)         → CPK / UTF / CRILAYLA
//   - Blender ImportFMDL                 → FMDL block & vertex format
//   - Atvaark FtexTool                   → FTEX / Ftexs / DDS
//
// Rujukan format ringkas ada pada setiap seksyen.

import * as THREE from "three";

/* =========================================================================
 * 0. Pembantu bait
 * ========================================================================= */

function viewOf(buf) {
  if (buf instanceof DataView) return buf;
  if (buf instanceof ArrayBuffer) return new DataView(buf);
  return new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
}

function asU8(buf) {
  if (buf instanceof Uint8Array) return buf;
  if (buf instanceof ArrayBuffer) return new Uint8Array(buf);
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
}

const u8 = (v, i) => v.getUint8(i);
const i8 = (v, i) => v.getInt8(i);
const u16 = (v, i) => v.getUint16(i, true);
const i16 = (v, i) => v.getInt16(i, true);
const u32 = (v, i) => v.getUint32(i, true);
const i32 = (v, i) => v.getInt32(i, true);
const f32 = (v, i) => v.getFloat32(i, true);
const u64 = (v, i) => v.getBigUint64(i, true);

/** Tukar nilai u64 (BigInt) kepada Number selamat. */
function num(x) {
  return typeof x === "bigint" ? Number(x) : x;
}

const SENTINEL_U64 = 0xffffffffffffffffn;
const isSentinel = (x) => x === SENTINEL_U64;

/** Baca rentetan ASCII sehingga NUL. */
function cstr(bytes, offset) {
  let end = offset;
  while (end < bytes.length && bytes[end] !== 0) end++;
  let s = "";
  for (let i = offset; i < end; i++) s += String.fromCharCode(bytes[i]);
  return s;
}

function ascii(bytes, offset, len) {
  let s = "";
  for (let i = 0; i < len; i++) s += String.fromCharCode(bytes[offset + i] ?? 0);
  return s;
}

function concatBytes(parts) {
  let total = 0;
  for (const p of parts) total += p.length;
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

/* =========================================================================
 * 1. DEFLATE / zlib  (DecompressionStream asli pelayar)
 * ========================================================================= */

async function streamThrough(bytes, format) {
  const ds = new DecompressionStream(format);
  const writer = ds.writable.getWriter();
  writer.write(bytes);
  writer.close();
  const chunks = [];
  const reader = ds.readable.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
  }
  return concatBytes(chunks);
}

/** Inflate DEFLATE mentah (tiada header) — digunakan oleh ZIP. */
export function inflateRaw(bytes) {
  return streamThrough(asU8(bytes), "deflate-raw");
}

/** Inflate zlib (header 0x78) — digunakan oleh chunk .ftexs. */
export async function inflateZlib(bytes) {
  const b = asU8(bytes);
  try {
    return await streamThrough(b, "deflate");
  } catch {
    // sebahagian alat menulis DEFLATE mentah
    return await streamThrough(b, "deflate-raw");
  }
}

/* =========================================================================
 * 2. ZIP  (End of Central Directory + Central Directory + local header)
 * ========================================================================= */

const ZIP_LOCAL = 0x04034b50;
const ZIP_CENTRAL = 0x02014b50;
const ZIP_EOCD = 0x06054b50;
const ZIP64_EOCD = 0x06064b50;

function findEOCD(v, bytes) {
  const min = Math.max(0, bytes.length - 0x10000 - 22);
  for (let i = bytes.length - 22; i >= min; i--) {
    if (v.getUint32(i, true) === ZIP_EOCD) return i;
  }
  return -1;
}

/**
 * Baca senarai entri ZIP.
 * @returns {Promise<Array<{name:string, data:Uint8Array, method:number, compressedSize:number, size:number}>>}
 */
export async function unzip(buffer) {
  const bytes = asU8(buffer);
  const v = viewOf(bytes);
  const eocd = findEOCD(v, bytes);
  if (eocd < 0) throw new Error("ZIP tidak sah: EOCD tidak dijumpai");

  let entryCount = v.getUint16(eocd + 10, true);
  let cdOffset = v.getUint32(eocd + 16, true);
  let cdSize = v.getUint32(eocd + 12, true);

  // ZIP64
  if (cdOffset === 0xffffffff || entryCount === 0xffff) {
    const loc = eocd - 20;
    if (loc >= 0 && v.getUint32(loc, true) === ZIP64_EOCD) {
      entryCount = Number(v.getBigUint64(loc + 32, true));
      cdOffset = Number(v.getBigUint64(loc + 48, true));
      cdSize = Number(v.getBigUint64(loc + 40, true));
    }
  }

  const out = [];
  let p = cdOffset;
  for (let i = 0; i < entryCount; i++) {
    if (v.getUint32(p, true) !== ZIP_CENTRAL) break;
    const method = v.getUint16(p + 10, true);
    let compSize = v.getUint32(p + 20, true);
    let size = v.getUint32(p + 24, true);
    const nameLen = v.getUint16(p + 28, true);
    const extraLen = v.getUint16(p + 30, true);
    const commentLen = v.getUint16(p + 32, true);
    let localOffset = v.getUint32(p + 42, true);
    const name = ascii(bytes, p + 46, nameLen);

    // ZIP64 extra field (0x0001)
    if (size === 0xffffffff || compSize === 0xffffffff || localOffset === 0xffffffff) {
      let ep = p + 46 + nameLen;
      const epEnd = ep + extraLen;
      while (ep + 4 <= epEnd) {
        const hid = v.getUint16(ep, true);
        const hsz = v.getUint16(ep + 2, true);
        if (hid === 0x0001) {
          let q = ep + 4;
          if (size === 0xffffffff) { size = Number(v.getBigUint64(q, true)); q += 8; }
          if (compSize === 0xffffffff) { compSize = Number(v.getBigUint64(q, true)); q += 8; }
          if (localOffset === 0xffffffff) { localOffset = Number(v.getBigUint64(q, true)); q += 8; }
        }
        ep += 4 + hsz;
      }
    }

    // Local header
    const lNameLen = v.getUint16(localOffset + 26, true);
    const lExtraLen = v.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + lNameLen + lExtraLen;
    const raw = bytes.subarray(dataStart, dataStart + compSize);

    let data;
    if (method === 0) {
      data = raw.slice();
    } else if (method === 8) {
      data = await inflateRaw(raw);
      if (size && data.length !== size) {
        // potong/pelapik kepada saiz yang diisytiharkan
        data = data.length >= size ? data.subarray(0, size) : data;
      }
    } else {
      throw new Error(`Kaedah ZIP tidak disokong: ${method} (${name})`);
    }

    out.push({ name, data, method, compressedSize: compSize, size });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

/* =========================================================================
 * 3. CRILAYLA  (decompression)
 *    Header: "CRILAYLA"(8) + uncompressedSize(i32@8) + uncompressedHeaderOffset(i32@0xC)
 *    0x100 bait taktermampat disalin dari input[headerOffset+0x10].
 *    Bit-stream dibaca SONGSANG dari hujung fail.
 * ========================================================================= */

export function decompressCRILAYLA(input) {
  const src = asU8(input);
  const v = viewOf(src);
  if (ascii(src, 0, 8) !== "CRILAYLA") throw new Error("Bukan CRILAYLA");

  const uncompressedSize = v.getInt32(8, true);
  const headerOffset = v.getInt32(12, true);

  const result = new Uint8Array(uncompressedSize + 0x100);
  const copyFrom = headerOffset + 0x10;
  result.set(src.subarray(copyFrom, copyFrom + 0x100), 0);

  const state = { offset: src.length - 0x100 - 1, bit_pool: 0, bits_left: 0 };
  const outputEnd = 0x100 + uncompressedSize - 1;
  const vleLens = [2, 3, 5, 8];
  let bytesOut = 0;

  const nextBits = (count) => {
    let outBits = 0;
    let produced = 0;
    while (produced < count) {
      if (state.bits_left === 0) {
        state.bit_pool = src[state.offset];
        state.bits_left = 8;
        state.offset--;
      }
      const thisRound = Math.min(state.bits_left, count - produced);
      outBits = (outBits << thisRound) >>> 0;
      outBits |= (state.bit_pool >> (state.bits_left - thisRound)) & ((1 << thisRound) - 1);
      state.bits_left -= thisRound;
      produced += thisRound;
    }
    return outBits >>> 0;
  };

  while (bytesOut < uncompressedSize) {
    if (nextBits(1) > 0) {
      let backrefOffset = outputEnd - bytesOut + nextBits(13) + 3;
      let backrefLength = 3;
      let level;
      for (level = 0; level < vleLens.length; level++) {
        const thisLevel = nextBits(vleLens[level]);
        backrefLength += thisLevel;
        if (thisLevel !== (1 << vleLens[level]) - 1) break;
      }
      if (level === vleLens.length) {
        let thisLevel;
        do {
          thisLevel = nextBits(8);
          backrefLength += thisLevel;
        } while (thisLevel === 255);
      }
      for (let i = 0; i < backrefLength; i++) {
        result[outputEnd - bytesOut] = result[backrefOffset--];
        bytesOut++;
      }
    } else {
      result[outputEnd - bytesOut] = nextBits(8) & 0xff;
      bytesOut++;
    }
  }

  return result;
}

/* =========================================================================
 * 4. CRI UTF table
 *    "@UTF"(4) + tableSize(u32) + rowsOffset(u32) + stringsOffset(u32)
 *    + dataOffset(u32) + tableName(u32) + numColumns(i16) + rowLength(i16)
 *    + numRows(i32). Offsets relatif kepada packet+8.
 *    Column schema: flags(u8) [+skip3+flags] + nameOffset(u32).
 *    storage = flags & 0xF0, datatype = flags & 0x0F.
 * ========================================================================= */

const STORAGE_NONE = 0x00;
const STORAGE_ZERO = 0x10;
const STORAGE_CONSTANT = 0x30;
const STORAGE_PERROW = 0x50;

function decryptUTF(input) {
  const out = new Uint8Array(input.length);
  let m = 0x0000655f;
  const t = 0x00004115;
  for (let i = 0; i < input.length; i++) {
    out[i] = input[i] ^ (m & 0xff);
    m = Math.imul(m, t) >>> 0;
  }
  return out;
}

/**
 * Baca packet UTF dari `buf` pada `pos` (posisi selepas ID seperti "CPK "/"TOC ").
 * Struktur: unk1(i32) + utfSize(i64) + packet.
 */
function readUTFData(buf, pos) {
  const v = viewOf(buf);
  const utfSize = Number(v.getBigInt64(pos + 4, true));
  let packet = asU8(buf).subarray(pos + 12, pos + 12 + utfSize);
  packet = packet.slice();
  let encrypted = false;
  if (!(packet[0] === 0x40 && packet[1] === 0x55 && packet[2] === 0x54 && packet[3] === 0x46)) {
    packet = decryptUTF(packet);
    encrypted = true;
  }
  return { packet, encrypted };
}

/**
 * Parse UTF table (packet bermula dengan "@UTF").
 * @returns {{columns:string[], rows:Object[], columnInfo:Array}}
 */
function parseUTF(packet) {
  const v = viewOf(packet);
  if (ascii(packet, 0, 4) !== "@UTF") throw new Error("UTF: tanda @UTF tidak sah");

  let p = 4;
  const tableSize = u32(v, p); p += 4;
  const rowsOffset = u32(v, p) + 8; p += 4;
  const stringsOffset = u32(v, p) + 8; p += 4;
  const dataOffset = u32(v, p) + 8; p += 4;
  const tableName = u32(v, p); p += 4;
  const numColumns = i16(v, p); p += 2;
  const rowLength = i16(v, p); p += 2;
  const numRows = i32(v, p); p += 4;

  const columns = [];
  for (let i = 0; i < numColumns; i++) {
    let flags = u8(v, p); p += 1;
    if (flags === 0) {
      p += 3;
      flags = u8(v, p); p += 1;
    }
    const nameOff = u32(v, p) + stringsOffset; p += 4;
    const name = cstr(packet, nameOff);
    columns.push({ name, flags, storage: flags & 0xf0, datatype: flags & 0x0f });
  }

  const rows = [];
  for (let j = 0; j < numRows; j++) {
    let cur = rowsOffset + j * rowLength;
    const row = {};
    for (let i = 0; i < numColumns; i++) {
      const col = columns[i];
      if (col.storage === STORAGE_NONE) { row[col.name] = null; continue; }
      if (col.storage === STORAGE_ZERO) { row[col.name] = 0; continue; }
      if (col.storage === STORAGE_CONSTANT) { row[col.name] = null; continue; }

      switch (col.datatype) {
        case 0x00:
        case 0x01:
          row[col.name] = u8(v, cur); cur += 1; break;
        case 0x02:
        case 0x03:
          row[col.name] = u16(v, cur); cur += 2; break;
        case 0x04:
        case 0x05:
          row[col.name] = u32(v, cur); cur += 4; break;
        case 0x06:
        case 0x07:
          row[col.name] = u64(v, cur); cur += 8; break;
        case 0x08:
          row[col.name] = f32(v, cur); cur += 4; break;
        case 0x0a: {
          const off = u32(v, cur) + stringsOffset; cur += 4;
          row[col.name] = cstr(packet, off); break;
        }
        case 0x0b: {
          const off = u32(v, cur) + dataOffset; cur += 4;
          const len = u32(v, cur); cur += 4;
          row[col.name] = packet.subarray(off, off + len); break;
        }
        default:
          row[col.name] = null;
      }
    }
    rows.push(row);
  }

  return { columns: columns.map((c) => c.name), rows, columnInfo: columns, tableName, tableSize };
}

/* =========================================================================
 * 5. CPK  (container CRIWARE FileMajik)
 * ========================================================================= */

export function isCPK(bytes) {
  return bytes.length >= 4 && ascii(bytes, 0, 4) === "CPK ";
}

function readTOC(buf, tocOffset, contentOffset) {
  const pos = num(tocOffset);
  if (ascii(asU8(buf), pos, 4) !== "TOC ") throw new Error("CPK: tanda TOC tidak sah");
  const { packet, encrypted } = readUTFData(buf, pos + 4);
  const table = parseUTF(packet);

  let addOffset;
  if (isSentinel(contentOffset)) addOffset = tocOffset;
  else if (isSentinel(tocOffset)) addOffset = contentOffset;
  else addOffset = contentOffset < tocOffset ? contentOffset : tocOffset;
  addOffset = num(addOffset);

  const files = [];
  for (const r of table.rows) {
    const dir = r.DirName == null ? "" : String(r.DirName);
    const fname = r.FileName == null ? "" : String(r.FileName);
    files.push({
      dirName: dir,
      fileName: fname,
      name: dir + fname,
      size: num(r.FileSize) || 0,
      extractSize: r.ExtractSize == null ? null : num(r.ExtractSize),
      offset: num(r.FileOffset) + addOffset,
      id: num(r.ID),
      userString: r.UserString == null ? null : String(r.UserString),
      tocName: "TOC",
      encrypted,
    });
  }
  return files;
}

function readITOC(buf, itocOffset, contentOffset, align) {
  const pos = num(itocOffset);
  if (ascii(asU8(buf), pos, 4) !== "ITOC") throw new Error("CPK: tanda ITOC tidak sah");
  const { packet } = readUTFData(buf, pos + 4);
  const table = parseUTF(packet);
  const head = table.rows[0] || {};

  const sizes = new Map();
  const extractSizes = new Map();

  const digest = (dataBytes, isLow) => {
    if (!dataBytes) return;
    let sub;
    try {
      sub = parseUTF(dataBytes);
    } catch {
      return;
    }
    for (const r of sub.rows) {
      const id = num(r.ID);
      if (r.FileSize != null) sizes.set(id, num(r.FileSize));
      if (r.ExtractSize != null) extractSizes.set(id, num(r.ExtractSize));
    }
  };
  digest(head.DataL, true);
  digest(head.DataH, false);

  const ids = [...sizes.keys()].sort((a, b) => a - b);
  let base = num(contentOffset);
  const a = align || 0;
  const files = [];
  for (const id of ids) {
    const size = sizes.get(id);
    files.push({
      dirName: null,
      fileName: String(id).padStart(4, "0"),
      name: String(id).padStart(4, "0"),
      size,
      extractSize: extractSizes.has(id) ? extractSizes.get(id) : null,
      offset: base,
      id,
      tocName: "ITOC",
      encrypted: true,
    });
    if (a > 0 && size % a > 0) base += size + (a - (size % a));
    else base += size;
  }
  return files;
}

/**
 * Parse CPK dan pulangkan senarai fail dalamannya.
 * @returns {{files:Array, tocOffset:BigInt, contentOffset:BigInt, align:number, filesCount:number}}
 */
export function parseCPK(buffer) {
  const bytes = asU8(buffer);
  if (!isCPK(bytes)) throw new Error("Bukan CPK");
  const { packet: cpkPacket } = readUTFData(bytes, 4);
  const cpkTable = parseUTF(cpkPacket);
  const cpk = cpkTable.rows[0] || {};

  const TocOffset = cpk.TocOffset ?? SENTINEL_U64;
  const EtocOffset = cpk.EtocOffset ?? SENTINEL_U64;
  const ItocOffset = cpk.ItocOffset ?? SENTINEL_U64;
  const GtocOffset = cpk.GtocOffset ?? SENTINEL_U64;
  const ContentOffset = cpk.ContentOffset ?? SENTINEL_U64;
  const align = num(cpk.Align) || 0;
  const filesCount = num(cpk.Files) || 0;

  let files = [];
  if (!isSentinel(TocOffset)) {
    try {
      files = files.concat(readTOC(bytes, TocOffset, ContentOffset));
    } catch (e) {
      console.warn("CPK TOC gagal:", e);
    }
  }
  if (!isSentinel(ItocOffset)) {
    try {
      files = files.concat(readITOC(bytes, ItocOffset, ContentOffset, align));
    } catch (e) {
      console.warn("CPK ITOC gagal:", e);
    }
  }
  // ETOC memberi LocalDir sahaja — diabaikan untuk ekstrak isi.

  return {
    files,
    tocOffset: TocOffset,
    etocOffset: EtocOffset,
    itocOffset: ItocOffset,
    gtocOffset: GtocOffset,
    contentOffset: ContentOffset,
    align,
    filesCount,
  };
}

/** Ekstrak satu entri CPK (nyahmampat CRILAYLA jika perlu). */
export function extractCPKEntry(buffer, entry) {
  const bytes = asU8(buffer);
  let slice = bytes.subarray(entry.offset, entry.offset + entry.size);
  if (slice.length >= 8 && ascii(slice, 0, 8) === "CRILAYLA") {
    return decompressCRILAYLA(slice);
  }
  if (entry.extractSize && entry.extractSize !== entry.size && slice.length >= 8) {
    try {
      return decompressCRILAYLA(slice);
    } catch {
      /* biar kekal mentah */
    }
  }
  return slice.slice();
}

/* =========================================================================
 * 6. FMDL  (Fox Engine model)
 *    Header: "FMDL" + version(f32@4) + blocksOffset(u64@8)
 *    + section0_bflags(u64@0x10) + section1_bflags(u64@0x18)
 *    + section0_bcount(u32@0x20) + section1_bcount(u32@0x24)
 *    + section0_offset(u32@0x28) + section0_length(u32@0x2C)
 *    + section1_offset(u32@0x30) + section1_length(u32@0x34)
 * ========================================================================= */

export function isFMDL(bytes) {
  return bytes.length >= 4 && ascii(bytes, 0, 4) === "FMDL";
}

/** Kembangkan separuh-presisi IEEE 754 (half float). */
function halfToFloat(h) {
  const s = (h >> 15) & 0x1;
  let e = (h >> 10) & 0x1f;
  let f = h & 0x3ff;
  if (e === 0) {
    if (f === 0) return s ? -0 : 0;
    while (!(f & 0x400)) { f <<= 1; e -= 1; }
    e += 1;
    f &= ~0x400;
  } else if (e === 31) {
    return f === 0 ? (s ? -Infinity : Infinity) : NaN;
  }
  e = e + (127 - 15);
  f = f << 13;
  const bits = (s << 31) | (e << 23) | f;
  const dv = new DataView(new ArrayBuffer(4));
  dv.setUint32(0, bits >>> 0, true);
  return dv.getFloat32(0, true);
}

function readVertexBuffer(data, bufferOffsetDefs) {
  const buffers = [];
  for (const def of bufferOffsetDefs) {
    const [, length, offset] = def; // [eof, length, offset]
    buffers.push(data.subarray(offset, offset + length));
  }
  return buffers;
}

function readStringsBlock(data, stringDefs) {
  const list = [];
  for (const sd of stringDefs) {
    const [, length, offset] = sd; // [block_id, length, offset]
    const slice = data.subarray(offset, offset + length);
    // buang bait NUL dan hurai sebagai ASCII
    let s = "";
    for (let i = 0; i < slice.length && slice[i] !== 0; i++) s += String.fromCharCode(slice[i]);
    list.push(s);
  }
  return list;
}

/**
 * Parse FMDL → THREE.Group (satu mesh bagi setiap mesh_information).
 * @param {Uint8Array|ArrayBuffer} buffer
 * @param {{rotateX?:boolean, smooth?:boolean}} [opts]
 */
export function parseFMDL(buffer, opts = {}) {
  const data = asU8(buffer);
  const v = viewOf(data);
  if (!isFMDL(data)) throw new Error("Bukan FMDL");

  const version = f32(v, 4);
  const blocksOffset = Number(u64(v, 8));
  const section0BCount = u32(v, 0x20);
  const section1BCount = u32(v, 0x24);
  const section0Offset = u32(v, 0x28);
  const section1Offset = u32(v, 0x30);

  // section 0 block table (8 bait: id u16, entries u16, offset u32)
  const section0Blocks = [];
  for (let i = 1; i <= section0BCount; i++) {
    const o = blocksOffset + 8 * (i - 1);
    section0Blocks.push([u16(v, o), u16(v, o + 2), u32(v, o + 4)]);
  }
  // section 1 block table (12 bait: id u32, offset u32, length u32)
  const section1Blocks = [];
  for (let i = 1; i <= section1BCount; i++) {
    const o = blocksOffset + section0BCount * 8 + 12 * (i - 1);
    section1Blocks.push([u32(v, o), u32(v, o + 4), u32(v, o + 8)]);
  }

  const meshGroupDefinitions = [];
  const meshGroupAssignments = [];
  const meshInformation = [];
  const materialInstance = [];
  const meshFormatAssignments = [];
  const meshFormatDefinitions = [];
  const vertexFormatDefinitions = [];
  const stringDefinitions = [];
  const bufferOffsetDefinitions = [];
  let vertexBuffer = [];
  let strings = [];

  for (const [blockId, count, blockOffset] of section0Blocks) {
    const base = section0Offset + blockOffset;
    for (let i = 1; i <= count; i++) {
      switch (blockId) {
        case 1: {
          const o = base + 8 * (i - 1);
          meshGroupDefinitions.push([u16(v, o), u16(v, o + 2), u16(v, o + 4), u16(v, o + 6)]);
          break;
        }
        case 2: {
          const o = base + 0x20 * (i - 1);
          meshGroupAssignments.push([
            u16(v, o + 4), u16(v, o + 6), u16(v, o + 8), u16(v, o + 0xa), u16(v, o + 0x10),
          ]);
          break;
        }
        case 3: {
          const o = base + 0x30 * (i - 1);
          meshInformation.push([
            u8(v, o), u8(v, o + 1),
            u16(v, o + 4), u16(v, o + 6), u16(v, o + 8), u16(v, o + 0xa),
            u32(v, o + 0x10), u32(v, o + 0x14), Number(u64(v, o + 0x18)),
          ]);
          break;
        }
        case 4: {
          const o = base + 0x10 * (i - 1);
          materialInstance.push([
            u16(v, o), u16(v, o + 4), u8(v, o + 6), u8(v, o + 7), u16(v, o + 8), u16(v, o + 0xa),
          ]);
          break;
        }
        case 9: {
          const o = base + 8 * (i - 1);
          meshFormatAssignments.push([
            u8(v, o), u8(v, o + 1), u16(v, o + 2), u16(v, o + 4), u16(v, o + 6),
          ]);
          break;
        }
        case 10: {
          const o = base + 8 * (i - 1);
          meshFormatDefinitions.push([
            u8(v, o), u8(v, o + 1), u8(v, o + 2), u8(v, o + 3), u32(v, o + 4),
          ]);
          break;
        }
        case 11: {
          const o = base + 4 * (i - 1);
          vertexFormatDefinitions.push([u8(v, o), u8(v, o + 1), u16(v, o + 2)]);
          break;
        }
        case 12: {
          const o = base + 8 * (i - 1);
          stringDefinitions.push([u16(v, o), u16(v, o + 2), u32(v, o + 4)]);
          break;
        }
        case 14: {
          const o = base + 0x10 * (i - 1);
          bufferOffsetDefinitions.push([u32(v, o), u32(v, o + 4), u32(v, o + 8)]);
          break;
        }
        default:
          break;
      }
    }
  }

  for (const [blockId, blockOffset, length] of section1Blocks) {
    const o = section1Offset + blockOffset;
    if (blockId === 2) {
      vertexBuffer = readVertexBuffer(data.subarray(o, o + length), bufferOffsetDefinitions);
    } else if (blockId === 3) {
      strings = readStringsBlock(data.subarray(o, o + length), stringDefinitions);
    }
  }

  const group = new THREE.Group();
  group.name = "FMDL";
  group.userData.fmdl = { version };

  const matNames = materialInstance.map((mi) => strings[mi[0]] || `mat_${mi[0]}`);

  for (let i = 0; i < meshInformation.length; i++) {
    const mi = meshInformation[i];
    const vertexCount = mi[5];
    const faceCount = mi[7];
    const faceStart = mi[6];

    const mfa = meshFormatAssignments[i] || [0, 0, 0, 0, 0];
    const meshFormatCount = mfa[0];
    let meshFormatStart = mfa[3];
    let vertexFormatStart = mfa[4];

    const positions = [];
    const uv0 = [];
    const faces = [];

    for (let z = meshFormatStart; z < meshFormatStart + meshFormatCount; z++) {
      const def = meshFormatDefinitions[z];
      if (!def) continue;
      const chunk = def[0];
      const entryCount = def[1];
      const entryLen = def[2];
      const entryOffset = def[4];
      const buf = vertexBuffer[chunk];
      if (!buf) continue;
      const bv = viewOf(buf);

      for (let j = vertexFormatStart; j < vertexFormatStart + entryCount; j++) {
        const vd = vertexFormatDefinitions[j];
        if (!vd) continue;
        const usage = vd[0];
        const type = vd[1];
        const offset = vd[2];

        for (let ver = 0; ver < vertexCount; ver++) {
          const at = entryOffset + ver * entryLen + offset;
          if (at + 4 > buf.length) continue;
          switch (usage) {
            case 0:
              positions.push(f32(bv, at), f32(bv, at + 4), f32(bv, at + 8));
              break;
            case 8:
              if (type === 2) {
                uv0.push(f32(bv, at), f32(bv, at + 4) * -1);
              } else {
                uv0.push(halfToFloat(u16(bv, at)), halfToFloat(u16(bv, at + 2)) * -1);
              }
              break;
            default:
              break;
          }
        }
      }
      vertexFormatStart += entryCount;
    }

    // Indeks: dari vertex buffer ke-2
    const faceBuf = vertexBuffer[2];
    if (faceBuf) {
      const fv = viewOf(faceBuf);
      const tris = Math.floor(faceCount / 3);
      for (let f = 0; f < tris; f++) {
        const p = faceStart * 2 + 6 * f;
        if (p + 6 > faceBuf.length) break;
        faces.push(u16(fv, p), u16(fv, p + 2), u16(fv, p + 4));
      }
    }

    if (positions.length === 0) continue;

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    if (uv0.length === positions.length / 3 * 2) {
      geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv0, 2));
    }
    if (faces.length) geometry.setIndex(faces);
    geometry.computeVertexNormals();
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();

    const matName = matNames[mi[2]] || `material_${mi[2]}`;
    const material = new THREE.MeshStandardMaterial({
      name: matName,
      color: 0xb9c6d6,
      roughness: 0.72,
      metalness: 0.05,
      side: THREE.DoubleSide,
    });

    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = `${String(i).padStart(4, "0")}_mesh`;
    group.add(mesh);
  }

  return group;
}

/* =========================================================================
 * 7. FTEX → DDS
 *    Header 64 bait:
 *      magic(u64) + PixelFormatType/Width/Height/Depth (i16)
 *      + MipMapCount(u8) + NrtFlag(u8) + UnknownFlags(i16)
 *      + [i32=1][i32=0] + TextureType(i32) + FtexsFileCount(u8)
 *      + AdditionalFtexsFileCount(u8) + [u8,u8] + [i32,i32,i32] + Hash(16)
 *    MipMapInfo 16 bait: Offset i32, DecompressedFileSize i32, Size i32,
 *      Index u8, FtexsFileNumber u8, ChunkCount i16.
 *    Ftexs chunk index 8 bait: CompressedChunkSize i16, ChunkSize i16,
 *      EncodedDataOffset u32 (RelativeOffsetValue = 0x80000000).
 * ========================================================================= */

export function isFTEX(bytes) {
  if (bytes.length < 8) return false;
  const v = viewOf(bytes);
  return v.getBigUint64(0, true) === 4612226451348214854n;
}

const FTEX_MAGIC = 4612226451348214854n;

/**
 * Tukar FTEX (+ ftexs tambahan) → DDS.
 * @param {Uint8Array} buffer  Data .ftex
 * @param {{ftexsFiles?: Object}} [opts]  peta { [fileNumber]: Uint8Array }
 * @returns {Promise<Uint8Array>} DDS
 */
export async function ftexToDds(buffer, opts = {}) {
  const data = asU8(buffer);
  const v = viewOf(data);
  if (v.getBigUint64(0, true) !== FTEX_MAGIC) throw new Error("Bukan FTEX");

  const pixelFormatType = i16(v, 8);
  const width = i16(v, 10);
  const height = i16(v, 12);
  let depth = i16(v, 14);
  const mipMapCount = u8(v, 16);
  const headerSize = 64;

  const mipInfos = [];
  for (let i = 0; i < mipMapCount; i++) {
    const o = headerSize + i * 16;
    mipInfos.push({
      offset: i32(v, o),
      decompressedSize: i32(v, o + 4),
      size: i32(v, o + 8),
      index: u8(v, o + 12),
      ftexsFileNumber: u8(v, o + 13),
      chunkCount: i16(v, o + 14),
    });
  }

  const ftexsMap = opts.ftexsFiles || {};
  const mipData = [];
  for (const info of mipInfos) {
    let src;
    if (info.ftexsFileNumber === 0) {
      src = data; // data ftexs tertanam dalam fail .ftex
    } else {
      src = ftexsMap[info.ftexsFileNumber];
    }
    if (!src) throw new Error(`Fail .ftexs #${info.ftexsFileNumber} tidak dijumpai`);
    const decoded = await readFtexsMipMap(src, info.offset, info.chunkCount, info.decompressedSize);
    mipData.push(decoded);
  }

  const texData = concatBytes(mipData);
  return buildDDS(width, height, depth, pixelFormatType, mipMapCount, texData);
}

async function readFtexsMipMap(src, baseOffset, chunkCount, decompressedSize) {
  const s = asU8(src);
  const v = viewOf(s);
  if (chunkCount === 0) {
    return s.slice(baseOffset, baseOffset + decompressedSize);
  }
  const chunks = [];
  let cursor = baseOffset;
  for (let i = 0; i < chunkCount; i++) {
    const compressedChunkSize = i16(v, cursor);
    const chunkSize = i16(v, cursor + 2);
    const encodedOffset = u32(v, cursor + 4);
    cursor += 8;
    const dataOffset =
      encodedOffset > 0x80000000
        ? baseOffset + (encodedOffset - 0x80000000)
        : baseOffset + encodedOffset;
    let chunk = s.slice(dataOffset, dataOffset + compressedChunkSize);
    if (compressedChunkSize !== chunkSize) {
      chunk = await inflateZlib(chunk);
    }
    chunks.push(chunk);
  }
  return concatBytes(chunks);
}

const DXT1_FOURCC = 0x31545844;
const DXT2_FOURCC = 0x32545844;
const DXT3_FOURCC = 0x33545844;
const DXT4_FOURCC = 0x34545844;
const DXT5_FOURCC = 0x35545844;
const DX10_FOURCC = 0x30315844;

function buildDDS(width, height, depth, pixelFormatType, mipMapCountIn, texData) {
  const size = 128 + texData.length;
  const out = new Uint8Array(size);
  const v = new DataView(out.buffer);

  v.setUint32(0, 0x20534444, true); // "DDS "
  v.setInt32(4, 124, true); // header size
  let flags = 0x00001007; // CAPS|HEIGHT|WIDTH|PIXELFORMAT

  let d = depth;
  if (d === 1) d = 0;
  else if (d > 1) flags |= 0x00800000; // VOLUME

  let mipCount = mipMapCountIn;
  let caps = 0x00001000; // TEXTURE
  if (mipCount === 1) mipCount = 0;
  else if (mipCount > 1) {
    flags |= 0x00020000; // MIPMAPCOUNT
    caps |= 0x00400008; // COMPLEX|MIPMAP
  }

  v.setUint32(8, flags, true);
  v.setInt32(12, height, true);
  v.setInt32(16, width, true);
  v.setInt32(20, 0, true); // pitch / linear size
  v.setInt32(24, d, true);
  v.setInt32(28, mipCount, true);

  // PixelFormat bermula @76
  v.setInt32(76, 32, true); // pf size
  switch (pixelFormatType) {
    case 0: // A8R8G8B8
      v.setUint32(80, 0x41, true); // RGBA
      v.setUint32(84, 0, true);
      v.setInt32(88, 32, true);
      v.setUint32(92, 0x00ff0000, true);
      v.setUint32(96, 0x0000ff00, true);
      v.setUint32(100, 0x000000ff, true);
      v.setUint32(104, 0xff000000, true);
      break;
    case 1: // Luminance
      v.setUint32(80, 0x00020000, true);
      v.setInt32(88, 8, true);
      v.setUint32(92, 0x000000ff, true);
      break;
    case 2: // DXT1
      v.setUint32(80, 0x4, true);
      v.setUint32(84, DXT1_FOURCC, true);
      break;
    case 4: // DXT5
      v.setUint32(80, 0x4, true);
      v.setUint32(84, DXT5_FOURCC, true);
      break;
    default:
      v.setUint32(80, 0x4, true);
      v.setUint32(84, DXT1_FOURCC, true);
  }

  v.setUint32(108, caps, true);
  v.setUint32(112, 0, true);
  v.setUint32(116, 0, true);
  v.setUint32(120, 0, true);
  v.setUint32(124, 0, true);

  out.set(texData, 128);
  return out;
}

/* =========================================================================
 * 8. DDS decode → RGBA
 * ========================================================================= */

export function isDDS(bytes) {
  return bytes.length >= 4 && viewOf(bytes).getUint32(0, true) === 0x20534444;
}

function expand565(c) {
  const r = (c >> 11) & 0x1f;
  const g = (c >> 5) & 0x3f;
  const b = c & 0x1f;
  return [
    (r << 3) | (r >> 2),
    (g << 2) | (g >> 4),
    (b << 3) | (b >> 2),
  ];
}

function decodeBC1Block(src, so, out, outW, x, y, w, h, forceFourColor, full) {
  const c0 = src[so] | (src[so + 1] << 8);
  const c1 = src[so + 2] | (src[so + 3] << 8);
  const bits = (src[so + 4] | (src[so + 5] << 8) | (src[so + 6] << 16) | (src[so + 7] << 24)) >>> 0;

  const e0 = expand565(c0);
  const e1 = expand565(c1);
  const pal = [
    [e0[0], e0[1], e0[2], 255],
    [e1[0], e1[1], e1[2], 255],
    [0, 0, 0, 255],
    [0, 0, 0, 255],
  ];
  const four = forceFourColor || c0 > c1;
  if (four) {
    pal[2] = [(2 * e0[0] + e1[0]) / 3 | 0, (2 * e0[1] + e1[1]) / 3 | 0, (2 * e0[2] + e1[2]) / 3 | 0, 255];
    pal[3] = [(e0[0] + 2 * e1[0]) / 3 | 0, (e0[1] + 2 * e1[1]) / 3 | 0, (e0[2] + 2 * e1[2]) / 3 | 0, 255];
  } else {
    pal[2] = [(e0[0] + e1[0]) / 2 | 0, (e0[1] + e1[1]) / 2 | 0, (e0[2] + e1[2]) / 2 | 0, 255];
    pal[3] = [0, 0, 0, full ? 255 : 0];
  }

  for (let i = 0; i < 16; i++) {
    const px = x + (i & 3);
    const py = y + (i >> 2);
    if (px >= w || py >= h) continue;
    const idx = (bits >> (2 * i)) & 3;
    const p = pal[idx];
    const o = (py * outW + px) * 4;
    out[o] = p[0];
    out[o + 1] = p[1];
    out[o + 2] = p[2];
    out[o + 3] = p[3];
  }
}

function decodeDXT1(data, dataOff, w, h) {
  const out = new Uint8Array(w * h * 4);
  const bw = Math.max(1, (w + 3) >> 2);
  const bh = Math.max(1, (h + 3) >> 2);
  let so = dataOff;
  for (let by = 0; by < bh; by++) {
    for (let bx = 0; bx < bw; bx++) {
      decodeBC1Block(data, so, out, w, bx * 4, by * 4, w, h, false, true);
      so += 8;
    }
  }
  return out;
}

function decodeDXT3(data, dataOff, w, h) {
  const out = new Uint8Array(w * h * 4);
  const bw = Math.max(1, (w + 3) >> 2);
  const bh = Math.max(1, (h + 3) >> 2);
  let so = dataOff;
  for (let by = 0; by < bh; by++) {
    for (let bx = 0; bx < bw; bx++) {
      // alpha 4-bit eksplisit (8 bait pertama = 16 nibble)
      for (let i = 0; i < 16; i++) {
        const px = bx * 4 + (i & 3);
        const py = by * 4 + (i >> 2);
        if (px >= w || py >= h) continue;
        const byteVal = data[so + (i >> 1)];
        const nib = i & 1 ? byteVal >> 4 : byteVal & 0x0f;
        out[(py * w + px) * 4 + 3] = nib * 17;
      }
      decodeBC1Block(data, so + 8, out, w, bx * 4, by * 4, w, h, true, true);
      so += 16;
    }
  }
  return out;
}

function decodeDXT5(data, dataOff, w, h) {
  const out = new Uint8Array(w * h * 4);
  const bw = Math.max(1, (w + 3) >> 2);
  const bh = Math.max(1, (h + 3) >> 2);
  let so = dataOff;
  for (let by = 0; by < bh; by++) {
    for (let bx = 0; bx < bw; bx++) {
      const a0 = data[so];
      const a1 = data[so + 1];
      const alphaPal = new Uint8Array(8);
      alphaPal[0] = a0;
      alphaPal[1] = a1;
      if (a0 > a1) {
        for (let i = 1; i <= 6; i++) alphaPal[i + 1] = ((7 - i) * a0 + i * a1) / 7 | 0;
      } else {
        for (let i = 1; i <= 4; i++) alphaPal[i + 1] = ((5 - i) * a0 + i * a1) / 5 | 0;
        alphaPal[6] = 0;
        alphaPal[7] = 255;
      }
      // 48 bit indeks alpha
      const abitsLo = (data[so + 2] | (data[so + 3] << 8) | (data[so + 4] << 16)) >>> 0;
      const abitsHi = (data[so + 5] | (data[so + 6] << 8) | (data[so + 7] << 16)) >>> 0;
      for (let i = 0; i < 16; i++) {
        const px = bx * 4 + (i & 3);
        const py = by * 4 + (i >> 2);
        if (px >= w || py >= h) continue;
        let code;
        if (i < 8) code = (abitsLo >> (3 * i)) & 7;
        else code = (abitsHi >> (3 * (i - 8))) & 7;
        out[(py * w + px) * 4 + 3] = alphaPal[code];
      }
      decodeBC1Block(data, so + 8, out, w, bx * 4, by * 4, w, h, true, true);
      so += 16;
    }
  }
  return out;
}

/**
 * Nyahkod DDS → RGBA.
 * @returns {{width:number, height:number, format:string, data:Uint8ClampedArray}}
 */
export function decodeDDS(buffer) {
  const bytes = asU8(buffer);
  const v = viewOf(bytes);
  if (v.getUint32(0, true) !== 0x20534444) throw new Error("Bukan DDS");

  const height = v.getInt32(12, true);
  const width = v.getInt32(16, true);
  const pfFlags = v.getUint32(80, true);
  const fourCc = v.getUint32(84, true);
  const rgbBitCount = v.getInt32(88, true);
  const rMask = v.getUint32(92, true);
  const gMask = v.getUint32(96, true);
  const bMask = v.getUint32(100, true);
  const aMask = v.getUint32(104, true);
  const dataOff = 128;

  let rgba;
  let format;

  if (pfFlags & 0x4) {
    // FOURCC
    switch (fourCc) {
      case DXT1_FOURCC:
        rgba = decodeDXT1(bytes, dataOff, width, height);
        format = "DXT1";
        break;
      case DXT3_FOURCC:
        rgba = decodeDXT3(bytes, dataOff, width, height);
        format = "DXT3";
        break;
      case DXT5_FOURCC:
        rgba = decodeDXT5(bytes, dataOff, width, height);
        format = "DXT5";
        break;
      case DX10_FOURCC:
        // DX10 header 20 bait; sokong format yang biasa untuk tekstur muka
        rgba = decodeDX10(bytes, dataOff + 20, width, height);
        format = "DX10";
        break;
      default:
        rgba = decodeDXT1(bytes, dataOff, width, height);
        format = "DXT?";
    }
  } else if (rgbBitCount === 8) {
    // Luminance
    rgba = new Uint8ClampedArray(width * height * 4);
    const src = bytes.subarray(dataOff, dataOff + width * height);
    for (let i = 0; i < width * height; i++) {
      const l = src[i] ?? 0;
      rgba[i * 4] = l;
      rgba[i * 4 + 1] = l;
      rgba[i * 4 + 2] = l;
      rgba[i * 4 + 3] = 255;
    }
    format = "L8";
  } else {
    // 32-bit RGBA/BGRA mengikut topeng bit
    rgba = new Uint8ClampedArray(width * height * 4);
    const rs = maskShift(rMask);
    const gs = maskShift(gMask);
    const bs = maskShift(bMask);
    const as = aMask ? maskShift(aMask) : 0;
    const rm = maskMax(rMask);
    const gm = maskMax(gMask);
    const bm = maskMax(bMask);
    const am = aMask ? maskMax(aMask) : 0;
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    for (let i = 0; i < width * height; i++) {
      const px = dv.getUint32(dataOff + i * 4, true);
      rgba[i * 4] = Math.round((((px >> rs) & rm) / rm) * 255);
      rgba[i * 4 + 1] = Math.round((((px >> gs) & gm) / gm) * 255);
      rgba[i * 4 + 2] = Math.round((((px >> bs) & bm) / bm) * 255);
      rgba[i * 4 + 3] = aMask ? Math.round((((px >> as) & am) / am) * 255) : 255;
    }
    format = `RGBA${rgbBitCount}`;
  }

  return { width, height, format, data: rgba };
}

function maskShift(mask) {
  if (!mask) return 0;
  let s = 0;
  while (((mask >> s) & 1) === 0) s++;
  return s;
}

function maskMax(mask) {
  if (!mask) return 0;
  return (mask >>> maskShift(mask));
}

function decodeDX10(bytes, dataOff, w, h) {
  // DXGI format di 4 bait pertama header DX10
  const v = viewOf(bytes);
  const dxgi = v.getUint32(dataOff - 20, true);
  switch (dxgi) {
    case 71: // BC1_UNORM
    case 72: // BC1_UNORM_SRGB
      return decodeDXT1(bytes, dataOff, w, h);
    case 74: // BC2
    case 75:
      return decodeDXT3(bytes, dataOff, w, h);
    case 77: // BC3
    case 78:
      return decodeDXT5(bytes, dataOff, w, h);
    default:
      return decodeDXT1(bytes, dataOff, w, h);
  }
}

/** Tukar RGBA mentah → THREE.DataTexture untuk pratonton. */
export function textureFromRGBA(rgba, width, height, name) {
  const tex = new THREE.DataTexture(new Uint8Array(rgba), width, height, THREE.RGBAFormat);
  tex.needsUpdate = true;
  tex.flipY = true;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.name = name || "dds";
  return tex;
}

/* =========================================================================
 * 9. Auto-detect jenis fail melalui tanda sihir
 * ========================================================================= */

/**
 * Kenal pasti jenis fail melalui tanda sihir (bukan sambungan) — ini yang
 * membolehkan ekstrak dari CPK yang menggunakan nama berhash/nombor.
 */
export function detectKind(bytes) {
  const b = asU8(bytes);
  if (b.length >= 4) {
    const m4 = ascii(b, 0, 4);
    if (m4 === "CPK ") return "cpk";
    if (m4 === "FMDL") return "fmdl";
    if (m4 === "DDS ") return "dds";
    if (m4 === "glTF") return "glb";
    if (m4 === "@UTF") return "utf";
  }
  if (b.length >= 8) {
    if (ascii(b, 0, 8) === "CRILAYLA") return "crilayla";
    if (ascii(b, 0, 8) === "EFP\x01") return "efp";
    if (viewOf(b).getBigUint64(0, true) === FTEX_MAGIC) return "ftex";
  }
  if (b.length >= 3 && ascii(b, 0, 3) === "EFP") return "efp";
  return "unknown";
}

/** Tukar nama fail kepada asas tanpa sambungan. */
export function baseName(name) {
  const slash = Math.max(name.lastIndexOf("/"), name.lastIndexOf("\\"));
  const file = slash >= 0 ? name.slice(slash + 1) : name;
  const dot = file.lastIndexOf(".");
  return dot > 0 ? file.slice(0, dot) : file;
}

export function extOf(name) {
  const dot = name.lastIndexOf(".");
  return dot >= 0 ? name.slice(dot + 1).toLowerCase() : "";
}
