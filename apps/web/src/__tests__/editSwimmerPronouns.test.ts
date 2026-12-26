// Covers the pronoun helper that feeds the Edit swimmer page's privacy
// card copy ("Turn it on to show her best meet times…"). Also pins the
// null / undefined fallback to they/them/their so a future schema value
// doesn't silently render "undefined" into visible copy.

import { describe, it, expect } from "vitest";

import { pronounsFor } from "../content/EditSwimmerContent/pronouns";

describe("pronounsFor", () => {
  it("maps female to she / her / her", () => {
    expect(pronounsFor({ sex: "female" })).toEqual({
      subject: "she",
      object: "her",
      possessive: "her",
    });
  });

  it("maps male to he / him / his", () => {
    expect(pronounsFor({ sex: "male" })).toEqual({
      subject: "he",
      object: "him",
      possessive: "his",
    });
  });

  it("falls back to they / them / their when sex is null", () => {
    expect(pronounsFor({ sex: null })).toEqual({
      subject: "they",
      object: "them",
      possessive: "their",
    });
  });

  it("falls back to they / them / their when sex is undefined", () => {
    expect(pronounsFor({ sex: undefined })).toEqual({
      subject: "they",
      object: "them",
      possessive: "their",
    });
  });

  it("returns a stable three-key shape in every branch", () => {
    for (const sex of ["female", "male", null, undefined] as const) {
      const pronouns = pronounsFor({ sex });
      expect(Object.keys(pronouns).sort()).toEqual(["object", "possessive", "subject"]);
    }
  });
});
