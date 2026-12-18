import type { Course, SwimStroke } from "../schemas/meets";

export type ValidEventStroke = SwimStroke;

// Standard competitive swimming event distances by stroke (course-agnostic).
// Used by the inline "add swim" picker where the course is already known.
const FREE_DISTANCES = [25, 50, 100, 200, 400, 500, 800, 1000, 1500, 1650] as const;
const BACK_DISTANCES = [25, 50, 100, 200] as const;
const BREAST_DISTANCES = [25, 50, 100, 200] as const;
const FLY_DISTANCES = [25, 50, 100, 200] as const;
const IM_DISTANCES = [100, 200, 400] as const;

export const VALID_EVENTS: Record<ValidEventStroke, readonly number[]> = {
  free: FREE_DISTANCES,
  back: BACK_DISTANCES,
  breast: BREAST_DISTANCES,
  fly: FLY_DISTANCES,
  im: IM_DISTANCES,
};

export function isValidEvent(distance: number, stroke: string): boolean {
  const distances = VALID_EVENTS[stroke as ValidEventStroke];
  if (!distances) return false;
  return (distances as readonly number[]).includes(distance);
}

// Course-aware distances: what Jason's swimmers actually race at each course.
// Yards (SCY) use 500/1000/1650 for the mile family; meters (SCM/LCM) use
// 400/800/1500. 100 IM exists in SCY and SCM but not LCM.
type DistancesByStroke = Record<SwimStroke, readonly number[]>;

export const DISTANCES_BY_COURSE: Record<Course, DistancesByStroke> = {
  scy: {
    free: [25, 50, 100, 200, 500, 1000, 1650],
    back: [25, 50, 100, 200],
    breast: [25, 50, 100, 200],
    fly: [25, 50, 100, 200],
    im: [100, 200, 400],
  },
  scm: {
    free: [25, 50, 100, 200, 400, 800, 1500],
    back: [25, 50, 100, 200],
    breast: [25, 50, 100, 200],
    fly: [25, 50, 100, 200],
    im: [100, 200, 400],
  },
  lcm: {
    free: [25, 50, 100, 200, 400, 800, 1500],
    back: [25, 50, 100, 200],
    breast: [25, 50, 100, 200],
    fly: [25, 50, 100, 200],
    im: [200, 400],
  },
};

export function isValidEventForCourse(
  distance: number,
  stroke: string,
  course: Course,
): boolean {
  const byStroke = DISTANCES_BY_COURSE[course];
  const list = byStroke[stroke as SwimStroke];
  if (!list) return false;
  return (list as readonly number[]).includes(distance);
}

// Chip labels for the "Distances you'll be able to enter" strip. A distance
// that exists only in IM gets "{d} IM" so coaches don't misread it as a free
// distance (e.g. 400 in SCY only exists as 400 IM). Distances shared with any
// non-IM stroke are shown unlabeled.
export interface DistanceChip {
  distance: number;
  // Present only when this distance is exclusive to IM in this course.
  imOnly: boolean;
  label: string;
}

const STROKE_ORDER: readonly SwimStroke[] = ["free", "back", "breast", "fly", "im"];

export function distanceChipsForCourse(course: Course): DistanceChip[] {
  const byStroke = DISTANCES_BY_COURSE[course];
  const strokesByDistance = new Map<number, Set<SwimStroke>>();
  for (const stroke of STROKE_ORDER) {
    for (const distance of byStroke[stroke]) {
      let set = strokesByDistance.get(distance);
      if (!set) {
        set = new Set();
        strokesByDistance.set(distance, set);
      }
      set.add(stroke);
    }
  }
  return [...strokesByDistance.keys()]
    .sort((a, b) => a - b)
    .map((distance) => {
      const strokes = strokesByDistance.get(distance)!;
      const imOnly = strokes.size === 1 && strokes.has("im");
      return { distance, imOnly, label: imOnly ? `${distance} IM` : `${distance}` };
    });
}
