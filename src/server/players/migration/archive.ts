import { createHash } from 'node:crypto';

// Account for DynamoDB's 400 KB item limit, item keys, and metadata.
const MAX_CHUNK_BYTES = 240 * 1024;

/** Split an already-serialized canonical source document without changing its bytes. */
export function splitArchive(serialized: string) {
  const bytes = Buffer.from(serialized, 'utf8');
  const chunks: Buffer[] = [];
  for (let offset = 0; offset < bytes.length; offset += MAX_CHUNK_BYTES) chunks.push(bytes.subarray(offset, offset + MAX_CHUNK_BYTES));
  if (chunks.length === 0) chunks.push(Buffer.alloc(0));
  return { sha256: createHash('sha256').update(bytes).digest('hex'), byteLength: bytes.length, chunks };
}

export function restoreArchive(archive: ReturnType<typeof splitArchive>) {
  const bytes = Buffer.concat(archive.chunks);
  if (bytes.length !== archive.byteLength || createHash('sha256').update(bytes).digest('hex') !== archive.sha256) throw new Error('ARCHIVE_INTEGRITY_ERROR');
  return bytes.toString('utf8');
}
