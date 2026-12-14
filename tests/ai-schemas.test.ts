import { describe, expect, it } from 'vitest';
import { AIUnavailableError } from '../src/ai/provider.js';
import {
  changelogOutputSchema,
  parseModelJson,
  standupOutputSchema,
} from '../src/ai/schemas.js';

describe('standup model JSON', () => {
  it('accepts valid bullets', () => {
    const output = parseModelJson(
      '{"bullets":["Added a dashboard","Fixed empty repositories"]}',
      standupOutputSchema,
    );
    expect(output.bullets).toEqual(['Added a dashboard', 'Fixed empty repositories']);
  });

  it('accepts fenced JSON and extra prose around it', () => {
    const fenced = parseModelJson(
      '```json\n{"bullets":["First","Second"]}\n```',
      standupOutputSchema,
    );
    expect(fenced.bullets).toHaveLength(2);

    const prose = parseModelJson(
      'Here is the draft: {"bullets":["One bullet"]} Thanks.',
      standupOutputSchema,
    );
    expect(prose.bullets).toEqual(['One bullet']);
  });

  it('rejects invalid JSON', () => {
    expect(() => parseModelJson('not json', standupOutputSchema)).toThrow(AIUnavailableError);
    expect(() => parseModelJson('not json', standupOutputSchema)).toThrow(/invalid JSON/);
  });

  it('rejects the wrong shape and multiline bullets', () => {
    expect(() => parseModelJson('{"bullets":"nope"}', standupOutputSchema)).toThrow(
      /unexpected JSON/,
    );
    expect(() => parseModelJson('{"bullets":[]}', standupOutputSchema)).toThrow(
      /unexpected JSON/,
    );
    expect(() =>
      parseModelJson('{"bullets":["line one\\nline two"]}', standupOutputSchema),
    ).toThrow(/unexpected JSON/);
  });
});

describe('changelog model JSON', () => {
  it('accepts known section titles', () => {
    const output = parseModelJson(
      '{"sections":[{"title":"Added","entries":["Added JSON output"]},{"title":"Fixed","entries":["Fixed a crash"]}]}',
      changelogOutputSchema,
    );
    expect(output.sections.map((section) => section.title)).toEqual(['Added', 'Fixed']);
  });

  it('rejects an unknown section title', () => {
    expect(() =>
      parseModelJson(
        '{"sections":[{"title":"Improvements","entries":["Something"]}]}',
        changelogOutputSchema,
      ),
    ).toThrow(/unexpected JSON/);
  });

  it('rejects empty sections', () => {
    expect(() =>
      parseModelJson('{"sections":[]}', changelogOutputSchema),
    ).toThrow(/unexpected JSON/);
  });
});
