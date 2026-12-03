import { describe, it, expect } from 'vitest';
import { extractEntry, listZipEntries } from '../src/modules/skills/zip.js';
import { ValidationError } from '../src/platform/errors.js';
import { makeZip } from './helpers/zip.js';

const KB = 1024;

describe('listZipEntries', () => {
  it('lists stored and deflated entries with normalized paths', () => {
    const zip = makeZip([
      { path: 'skill/SKILL.md', data: '# Hi', method: 8 },
      { path: 'skill\\scripts\\run.sh', data: 'echo hi', method: 0 },
      { path: 'skill/docs/', data: '', method: 0 },
    ]);
    const entries = listZipEntries(zip);
    expect(entries.map((e) => [e.path, e.isDir])).toEqual([
      ['skill/SKILL.md', false],
      ['skill/scripts/run.sh', false],
      ['skill/docs/', true],
    ]);
  });

  it.each(['../SKILL.md', 'a/../SKILL.md', '/SKILL.md', 'C:/SKILL.md', 'a//SKILL.md', './SKILL.md', 'a/\u0001.md'])(
    'rejects the unsafe path %j',
    (path) => {
      expect(() => listZipEntries(makeZip([{ path, data: 'x' }]))).toThrow(ValidationError);
    },
  );

  it('rejects more than 256 entries', () => {
    const many = Array.from({ length: 257 }, (_, i) => ({ path: `f${i}.txt`, data: '', method: 0 as const }));
    expect(() => listZipEntries(makeZip(many))).toThrow(/too many/i);
  });

  it('rejects encrypted entries', () => {
    expect(() => listZipEntries(makeZip([{ path: 'SKILL.md', data: 'x', flags: 1 }]))).toThrow(ValidationError);
  });

  it('names zip64 archives as unsupported instead of "too many files"', () => {
    const zip = makeZip([{ path: 'SKILL.md', data: 'x' }]);
    const eocd = zip.length - 22;
    zip.writeUInt16LE(0xffff, eocd + 8);
    zip.writeUInt16LE(0xffff, eocd + 10);
    expect(() => listZipEntries(zip)).toThrow(/zip64/);
  });

  it('rejects a buffer that is not a zip', () => {
    expect(() => listZipEntries(Buffer.from('not a zip at all'))).toThrow(ValidationError);
  });
});

describe('extractEntry', () => {
  it('inflates a deflated entry', () => {
    const zip = makeZip([{ path: 'SKILL.md', data: '# Rule\nBody' }]);
    const [entry] = listZipEntries(zip);
    expect(extractEntry(zip, entry!, 100 * KB).toString()).toBe('# Rule\nBody');
  });

  it('stops a bomb that declares a small size at the byte limit', () => {
    const zip = makeZip([{ path: 'SKILL.md', data: Buffer.alloc(200 * KB, 'a'), declaredSize: 10 }]);
    const [entry] = listZipEntries(zip);
    expect(() => extractEntry(zip, entry!, 100 * KB)).toThrow(/larger than/i);
  });

  it('applies the byte limit to stored entries too', () => {
    const zip = makeZip([{ path: 'SKILL.md', data: Buffer.alloc(200 * KB, 'a'), method: 0 }]);
    const [entry] = listZipEntries(zip);
    expect(() => extractEntry(zip, entry!, 100 * KB)).toThrow(/larger than/i);
  });

  it('rejects an entry whose offset does not point at a local header', () => {
    const zip = makeZip([{ path: 'SKILL.md', data: '# Rule' }]);
    const [entry] = listZipEntries(zip);
    zip.writeUInt32LE(0, 0);
    expect(() => extractEntry(zip, entry!, 100 * KB)).toThrow(/damaged/);
  });

  it('rejects an entry whose data is cut short', () => {
    const zip = makeZip([{ path: 'SKILL.md', data: '# Rule' }]);
    const [entry] = listZipEntries(zip);
    expect(() => extractEntry(zip, { ...entry!, compressedSize: zip.length }, 100 * KB)).toThrow(/damaged/);
  });

  it('rejects a CRC mismatch', () => {
    const zip = makeZip([{ path: 'SKILL.md', data: '# Rule', crc: 1234 }]);
    const [entry] = listZipEntries(zip);
    expect(() => extractEntry(zip, entry!, 100 * KB)).toThrow(ValidationError);
  });

  it('rejects an unsupported compression method', () => {
    const zip = makeZip([{ path: 'SKILL.md', data: '# Rule', method: 12 }]);
    const [entry] = listZipEntries(zip);
    expect(() => extractEntry(zip, entry!, 100 * KB)).toThrow(/Unsupported compression/);
  });

  it('rejects a size mismatch', () => {
    const zip = makeZip([{ path: 'SKILL.md', data: '# Rule', declaredSize: 3 }]);
    const [entry] = listZipEntries(zip);
    expect(() => extractEntry(zip, entry!, 100 * KB)).toThrow(ValidationError);
  });
});
