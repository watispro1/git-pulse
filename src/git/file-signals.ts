import { open, stat } from 'node:fs/promises';
import { resolve } from 'node:path';

const MAX_BYTES = 2_000_000;
const SAMPLE_BYTES = 256_000;

async function countLines(filePath: string): Promise<number | undefined> {
  try {
    const info = await stat(filePath);
    if (!info.isFile() || info.size === 0 || info.size > MAX_BYTES) return undefined;

    const handle = await open(filePath, 'r');
    try {
      const length = Math.min(info.size, SAMPLE_BYTES);
      const buffer = Buffer.alloc(length);
      await handle.read(buffer, 0, length, 0);
      if (buffer.includes(0)) return undefined; // binary file
      const text = buffer.toString('utf8');
      const lines = (text.match(/\n/g)?.length ?? 0) + (text.endsWith('\n') ? 0 : 1);
      // Scale the sample back to the whole file when it is large.
      return info.size > length ? Math.round((lines * info.size) / length) : lines;
    } finally {
      await handle.close();
    }
  } catch {
    return undefined;
  }
}

/**
 * Read line counts for candidate paths with a small concurrency limit.
 * Missing, binary and huge files are skipped instead of failing the command.
 */
export async function readFileSizes(
  root: string,
  paths: readonly string[],
  concurrency = 8,
): Promise<Map<string, number>> {
  const sizes = new Map<string, number>();
  let cursor = 0;

  const workers = Array.from({ length: Math.min(concurrency, paths.length) }, async () => {
    while (cursor < paths.length) {
      const path = paths[cursor];
      cursor += 1;
      const lines = await countLines(resolve(root, path));
      if (typeof lines === 'number' && lines > 0) sizes.set(path, lines);
    }
  });

  await Promise.all(workers);
  return sizes;
}
