import { describe, expect, it } from 'vitest';
import { copyToClipboard } from '../src/cli/clipboard.js';

describe('copyToClipboard', () => {
  it('writes the text with the injected writer', async () => {
    const written: string[] = [];
    const result = await copyToClipboard('standup text', async (text) => {
      written.push(text);
    });

    expect(result).toEqual({ ok: true });
    expect(written).toEqual(['standup text']);
  });

  it('returns a clean failure when the platform has no clipboard helper', async () => {
    const result = await copyToClipboard('standup text', async () => {
      throw new Error('xclip is not installed');
    });

    expect(result.ok).toBe(false);
    expect(result.error).toContain('xclip');
  });

  it('does not call the clipboard for empty text', async () => {
    let called = false;
    const result = await copyToClipboard('   ', async () => {
      called = true;
    });

    expect(called).toBe(false);
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/nothing to copy/i);
  });
});
