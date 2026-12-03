import zlib from 'node:zlib';
import { ValidationError } from '../../platform/errors.js';

/**
 * Minimal reader for untrusted skill archives. Reads only the central
 * directory, then inflates a single chosen entry with a hard output cap —
 * no zip64, no encryption, no data descriptors beyond what the directory says.
 */

export interface ZipEntry {
  path: string;
  isDir: boolean;
  method: number;
  compressedSize: number;
  size: number;
  crc: number;
  localOffset: number;
}

const EOCD_SIG = 0x06054b50;
const CENTRAL_SIG = 0x02014b50;
const LOCAL_SIG = 0x04034b50;
const MAX_ENTRIES = 256;
const MAX_EOCD_SCAN = 22 + 0xffff;
const ZIP64_MARK = 0xffffffff;

const broken = () => new ValidationError('The archive is damaged or not a zip file');

function findEocd(buf: Buffer): number {
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - MAX_EOCD_SCAN); i--) {
    if (buf.readUInt32LE(i) === EOCD_SIG) return i;
  }
  throw broken();
}

function normalizePath(raw: string): { path: string; isDir: boolean } {
  const path = raw.replaceAll('\\', '/');
  const isDir = path.endsWith('/');
  const segments = (isDir ? path.slice(0, -1) : path).split('/');
  const unsafe =
    /\p{Cc}/u.test(path) ||
    /^[a-zA-Z]:/.test(path) ||
    segments.some((s) => s === '' || s === '.' || s === '..');
  if (unsafe) throw new ValidationError(`Unsafe path in archive: ${JSON.stringify(raw)}`);
  return { path, isDir };
}

export function listZipEntries(buf: Buffer): ZipEntry[] {
  if (buf.length < 22) throw broken();
  const eocd = findEocd(buf);
  const count = buf.readUInt16LE(eocd + 10);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  if (count > MAX_ENTRIES) throw new ValidationError(`Too many files in archive (max ${MAX_ENTRIES})`);
  if (count === 0xffff || cdOffset === ZIP64_MARK) throw new ValidationError('zip64 archives are not supported');

  const entries: ZipEntry[] = [];
  let p = cdOffset;
  for (let i = 0; i < count; i++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== CENTRAL_SIG) throw broken();
    const flags = buf.readUInt16LE(p + 8);
    const compressedSize = buf.readUInt32LE(p + 20);
    const size = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localOffset = buf.readUInt32LE(p + 42);
    if (flags & 1) throw new ValidationError('Encrypted archives are not supported');
    if ([compressedSize, size, localOffset].includes(ZIP64_MARK)) {
      throw new ValidationError('zip64 archives are not supported');
    }
    const end = p + 46 + nameLen;
    if (end > buf.length) throw broken();
    entries.push({
      ...normalizePath(buf.toString('utf8', p + 46, end)),
      method: buf.readUInt16LE(p + 10),
      compressedSize,
      size,
      crc: buf.readUInt32LE(p + 16),
      localOffset,
    });
    p = end + extraLen + commentLen;
  }
  return entries;
}

export function extractEntry(buf: Buffer, entry: ZipEntry, maxBytes: number): Buffer {
  const at = entry.localOffset;
  if (at + 30 > buf.length || buf.readUInt32LE(at) !== LOCAL_SIG) throw broken();
  const start = at + 30 + buf.readUInt16LE(at + 26) + buf.readUInt16LE(at + 28);
  const data = buf.subarray(start, start + entry.compressedSize);
  if (data.length !== entry.compressedSize) throw broken();

  const tooLarge = new ValidationError(`${entry.path} is larger than ${Math.floor(maxBytes / 1024)} KB`);
  let out: Buffer;
  if (entry.method === 0) {
    out = data;
  } else if (entry.method === 8) {
    try {
      out = zlib.inflateRawSync(data, { maxOutputLength: maxBytes });
    } catch (err) {
      throw (err as { code?: string }).code === 'ERR_BUFFER_TOO_LARGE' || err instanceof RangeError ? tooLarge : broken();
    }
  } else {
    throw new ValidationError(`Unsupported compression in ${entry.path}`);
  }
  if (out.length > maxBytes) throw tooLarge;
  if (out.length !== entry.size || zlib.crc32(out) !== entry.crc) throw broken();
  return out;
}
