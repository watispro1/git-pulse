import { z } from 'zod';
import { CATEGORY_ORDER, type ChangeCategory } from '../metrics/changelog.js';
import { AIUnavailableError } from './errors.js';
import { stripCodeFence } from './text.js';

const oneLine = z
  .string()
  .trim()
  .min(1)
  .max(300)
  .regex(/^[^\r\n]+$/, 'must be one line');

export const standupOutputSchema = z.object({
  bullets: z.array(oneLine).min(1).max(10),
});

const categorySchema = z.enum(
  CATEGORY_ORDER as [ChangeCategory, ...ChangeCategory[]],
);

export const changelogOutputSchema = z.object({
  sections: z
    .array(
      z.object({
        title: categorySchema,
        entries: z.array(oneLine).min(1).max(20),
      }),
    )
    .min(1)
    .max(CATEGORY_ORDER.length),
});

export type StandupOutput = z.infer<typeof standupOutputSchema>;
export type ChangelogOutput = z.infer<typeof changelogOutputSchema>;

/**
 * Parse untrusted model JSON and validate it with Zod. Models sometimes wrap
 * JSON in a fence or a sentence, so the first object is extracted first.
 */
export function parseModelJson<T>(text: string, schema: z.ZodType<T>): T {
  const cleaned = stripCodeFence(text);
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  const candidate = start >= 0 && end > start ? cleaned.slice(start, end + 1) : cleaned;

  let value: unknown;
  try {
    value = JSON.parse(candidate);
  } catch {
    throw new AIUnavailableError('The AI returned invalid JSON.');
  }

  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const path = issue?.path.length ? issue.path.join('.') : 'root';
    throw new AIUnavailableError(
      `The AI returned unexpected JSON (${path}: ${issue?.message ?? 'validation failed'}).`,
    );
  }

  return parsed.data;
}
