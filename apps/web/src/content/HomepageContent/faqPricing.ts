import { hourlyRateCents, priceForLesson } from "@swim-app/shared";

// Headline numbers used in the FAQ prose. All derived from the shared
// rate card so there is no duplicated math anywhere in the web app.
export const PRIVATE_HOURLY_CENTS = hourlyRateCents(1);
export const LESSON_30_MIN_CENTS = priceForLesson(30, 1);
export const LESSON_45_MIN_CENTS = priceForLesson(45, 1);
export const LESSON_60_MIN_CENTS = priceForLesson(60, 1);
