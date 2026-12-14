const BARS = ['▁', '▂', '▃', '▄', '▅', '▆', '▇', '█'];

/**
 * Render a compact sparkline. Long series are bucketed into `width` slots,
 * which keeps the shape without widening the dashboard.
 */
export function sparkline(
  values: readonly number[],
  options: { width?: number } = {},
): string {
  if (values.length === 0) return '';

  const width = Math.max(1, options.width ?? values.length);
  let series: number[];

  if (values.length <= width) {
    series = [...values];
  } else {
    series = [];
    for (let slot = 0; slot < width; slot += 1) {
      const from = Math.floor((slot * values.length) / width);
      const to = Math.max(from + 1, Math.floor(((slot + 1) * values.length) / width));
      let sum = 0;
      for (let index = from; index < to; index += 1) sum += values[index] ?? 0;
      series.push(sum / (to - from));
    }
  }

  const max = Math.max(0, ...series);
  if (max === 0) return BARS[0].repeat(series.length);

  return series
    .map((value) => {
      if (value <= 0) return BARS[0];
      const index = Math.min(
        BARS.length - 1,
        Math.max(1, Math.round((value / max) * (BARS.length - 1))),
      );
      return BARS[index];
    })
    .join('');
}

/** Map a series to 0..4 levels for small inline bars. */
export function levels(values: readonly number[]): number[] {
  const max = Math.max(0, ...values);
  if (max === 0) return values.map(() => 0);
  return values.map((value) => (value === 0 ? 0 : Math.ceil((value / max) * 4)));
}
