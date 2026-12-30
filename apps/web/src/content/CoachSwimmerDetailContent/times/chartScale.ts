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

// "21.5", "28", "1:05"
export function formatTick(value: number, step: number): string {
  if (value >= 60) {
    const minutes = Math.floor(value / 60);
    return `${minutes}:${String(Math.round(value - minutes * 60)).padStart(2, "0")}`;
  }
  return value.toFixed(step < 1 ? 1 : 0);
}

// Always keeps the newest label.
export function showsDateLabel(index: number, count: number, maxLabels: number): boolean {
  const labelStep = Math.ceil(count / maxLabels);
  return (count - 1 - index) % labelStep === 0;
}
