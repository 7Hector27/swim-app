import { Fraunces } from "next/font/google";

// The site only loads upright Fraunces, and a slanted copy of it isn't the real
// italic. Kept here, and not preloaded, so no other page downloads it.
export const noteFont = Fraunces({
  subsets: ["latin"],
  axes: ["SOFT", "WONK", "opsz"],
  style: "italic",
  preload: false,
});
