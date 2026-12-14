export class RangeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RangeError';
  }
}

export interface ParsedSince {
  date: Date;
  label: string;
}

const RELATIVE = /^(\d+)\s*(h|hr|hour|hours|d|day|days|w|week|weeks)$/i;

/**
 * Accept `24h`, `7d`, `2w`, `today`, `yesterday`, an ISO date or any date
 * string that JavaScript understands. Relative values are not calendar
 * aligned: 7d means the last 168 hours.
 */
export function parseSince(input: string, now = new Date()): ParsedSince {
  const value = input.trim();
  if (!value) throw new RangeError('The --since value is empty.');

  const relative = RELATIVE.exec(value);
  if (relative) {
    const amount = Number.parseInt(relative[1], 10);
    if (amount <= 0) throw new RangeError(`The --since value must be positive: ${input}`);
    const unit = relative[2].toLowerCase();
    const hours = unit.startsWith('h') ? amount : unit.startsWith('d') ? amount * 24 : amount * 168;
    const date = new Date(now.getTime() - hours * 3_600_000);
    const noun = unit.startsWith('h') ? 'hour' : unit.startsWith('d') ? 'day' : 'week';
    return {
      date,
      label: `last ${amount} ${noun}${amount === 1 ? '' : 's'}`,
    };
  }

  if (/^today$/i.test(value)) {
    return {
      date: new Date(now.getFullYear(), now.getMonth(), now.getDate()),
      label: 'today',
    };
  }

  if (/^yesterday$/i.test(value)) {
    return {
      date: new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1),
      label: 'since yesterday',
    };
  }

  const timestamp = Date.parse(value);
  if (Number.isNaN(timestamp)) {
    throw new RangeError(
      `Cannot read --since value "${input}". Use 24h, 7d, a date like 2026-01-01, or a tag.`,
    );
  }
  if (timestamp > now.getTime() + 60_000) {
    throw new RangeError(`The --since date is in the future: ${value}`);
  }

  const date = new Date(timestamp);
  return { date, label: `since ${date.toISOString().slice(0, 10)}` };
}

/** Number of days covered by a window, at least 1, for "active on X of Y days". */
export function windowDays(since: Date, until: Date): number {
  const diff = until.getTime() - since.getTime();
  return Math.max(1, Math.ceil(diff / 86_400_000));
}
