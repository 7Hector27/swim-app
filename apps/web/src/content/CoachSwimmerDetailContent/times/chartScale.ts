// Smaller values (faster times, lower golf scores) always draw higher.

const TICK_STEPS = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300];
const TARGET_TICKS = 4;

export interface ChartScale {
  min: number;
  max: number;
  ticks: number[];
  step: number;
}

export function chartScale(values: number[]): ChartScale {
  // A flat series sits in the middle instead of on the edge.
  const isFlat = Math.min(...values) === Math.max(...values);
  const lowest = Math.min(...values) - (isFlat ? 1 : 0);
  const highest = Math.max(...values) + (isFlat ? 1 : 0);
  const span = Math.max(highest - lowest, 1);
  const step =
    TICK_STEPS.find((candidate) => candidate >= span / TARGET_TICKS) ??
    TICK_STEPS[TICK_STEPS.length - 1]!;
  const min = Math.floor(lowest / step) * step;
  const max = Math.ceil(highest / step) * step;
  const ticks = Array.from(
    { length: Math.round((max - min) / step) + 1 },
    (_, index) => min + index * step,
  );
  return { min, max, ticks, step };
}

// "28", "65.5". For golf scores, which are never clock times.
export function formatScoreTick(value: number, step: number): string {
  return value.toFixed(step < 1 ? 1 : 0);
}

// "21.5", "28", "1:05", "1:02.5"
export function formatTimeTick(value: number, step: number): string {
  if (value < 60) return formatScoreTick(value, step);
  const minutes = Math.floor(value / 60);
  const seconds = formatScoreTick(value - minutes * 60, step);
  return `${minutes}:${seconds.padStart(step < 1 ? 4 : 2, "0")}`;
}


// Always keeps the newest label.
export function showsDateLabel(index: number, count: number, maxLabels: number): boolean {
  const labelStep = Math.ceil(count / maxLabels);
  return (count - 1 - index) % labelStep === 0;
}
