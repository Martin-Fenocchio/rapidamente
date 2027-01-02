import { describe, expect, it } from 'vitest';
import { restoreArchive, splitArchive } from './archive';

describe('legacy archive chunks', () => {
  it('round trips a large document containing multibyte characters', () => {
    const original = JSON.stringify({ history: 'ñ😀'.repeat(100_000), other: { raw: 'preserved' } });
    const archive = splitArchive(original);
    expect(archive.chunks.length).toBeGreaterThan(1);
    expect(archive.chunks.every(chunk => chunk.byteLength <= 240 * 1024)).toBe(true);
    expect(restoreArchive(archive)).toBe(original);
  });
  it('rejects missing, corrupted, and reordered chunks', () => {
    const archive = splitArchive('a'.repeat(250_000) + 'b'.repeat(350_000));
    expect(() => restoreArchive({ ...archive, chunks: archive.chunks.slice(1) })).toThrow('ARCHIVE_INTEGRITY_ERROR');
    expect(() => restoreArchive({ ...archive, chunks: [...archive.chunks].reverse() })).toThrow('ARCHIVE_INTEGRITY_ERROR');
    const corrupted = archive.chunks.map(chunk => Buffer.from(chunk));
    corrupted[0][0] ^= 1;
    expect(() => restoreArchive({ ...archive, chunks: corrupted })).toThrow('ARCHIVE_INTEGRITY_ERROR');
  });
});
