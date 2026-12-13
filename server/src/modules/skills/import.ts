import type { SkillImportPreview } from '@devdigest/shared';
import { ValidationError } from '../../platform/errors.js';
import { SKILL_LIMITS } from './constants.js';
import { extractEntry, listZipEntries, type ZipEntry } from './zip.js';

const MAX_FILE_BYTES = 512 * 1024;
const MAX_SKILL_MD_BYTES = 100 * 1024;

const stem = (path: string) => path.replace(/^.*\//, '').replace(/\.[^.]+$/, '');

function decodeUtf8(bytes: Uint8Array, what: string): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new ValidationError(`${what} is not valid UTF-8 text`);
  }
}

const unquote = (v: string) => v.trim().replace(/^(["'])(.*)\1$/, '$2');

/** `fallbackName` gets the first `#` heading and decides when frontmatter has no name. */
function parseMarkdown(
  text: string,
  fallbackName: (heading: string | undefined) => string,
  ignored: string[],
): SkillImportPreview {
  const fm = /^---\r?\n(?:([\s\S]*?)\r?\n)?---[ \t]*(?:\r?\n|$)/.exec(text);
  const fields: Record<string, string> = {};
  for (const line of fm?.[1]?.split(/\r?\n/) ?? []) {
    const m = /^(name|description):(.*)$/.exec(line);
    if (m) fields[m[1]!] = unquote(m[2]!);
  }
  const body = (fm ? text.slice(fm[0].length) : text).trim();
  if (!body) throw new ValidationError('The skill body is empty');
  if (body.length > SKILL_LIMITS.body) {
    throw new ValidationError(`The skill body is longer than ${SKILL_LIMITS.body.toLocaleString('en')} characters`);
  }
  const heading = /^#[ \t]+(.+)$/m.exec(body)?.[1]?.trim();
  return {
    name: fields.name || fallbackName(heading),
    description: fields.description ?? '',
    type: 'custom',
    body,
    ignored,
  };
}

function pickSkillMd(entries: ZipEntry[]): ZipEntry {
  const candidates = entries.filter((e) => !e.isDir && /(^|\/)skill\.md$/i.test(e.path));
  if (candidates.length === 0) throw new ValidationError('The archive has no SKILL.md');
  const depth = (e: ZipEntry) => e.path.split('/').length;
  const min = Math.min(...candidates.map(depth));
  const shallowest = candidates.filter((e) => depth(e) === min);
  if (shallowest.length > 1) throw new ValidationError('Archive has more than one SKILL.md at the same level');
  return shallowest[0]!;
}

export function parseSkillFile(filename: string, bytes: Buffer): SkillImportPreview {
  if (bytes.length > MAX_FILE_BYTES) throw new ValidationError('The file is larger than 512 KB');
  const ext = /\.([^.]+)$/.exec(filename)?.[1]?.toLowerCase();
  if (ext === 'md') {
    return parseMarkdown(decodeUtf8(bytes, filename), (heading) => heading || stem(filename), []);
  }
  if (ext !== 'zip') throw new ValidationError('Only .md and .zip files can be imported');

  const entries = listZipEntries(bytes);
  const core = pickSkillMd(entries);
  const text = decodeUtf8(extractEntry(bytes, core, MAX_SKILL_MD_BYTES), core.path);
  const folder = core.path.split('/').slice(-2, -1)[0];
  const ignored = entries.filter((e) => e !== core && !e.isDir).map((e) => e.path);
  return parseMarkdown(text, () => folder ?? stem(filename), ignored);
}
