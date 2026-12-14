import clipboard from 'clipboardy';

export type ClipboardWriter = (text: string) => Promise<void>;

export interface ClipboardResult {
  ok: boolean;
  error?: string;
}

/**
 * Copy text without crashing on headless machines. Clipboardy needs xclip,
 * xsel or another platform helper; a missing helper is a normal result here.
 */
export async function copyToClipboard(
  text: string,
  writer: ClipboardWriter = (value) => clipboard.write(value),
): Promise<ClipboardResult> {
  if (!text.trim()) return { ok: false, error: 'There is nothing to copy.' };

  try {
    await writer(text);
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
