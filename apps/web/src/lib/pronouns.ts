// Pronoun helper used anywhere the UI needs to refer to a swimmer
// (Edit + Add privacy copy, shared LeaderboardConsent box).
//
// `sex` is a required swimmer field today (female / male), but the
// helper keeps a `they / them / their` fallback for any future value
// or a null slip. Callers that want to avoid pronouns entirely still
// fall back to the swimmer's first name — this function owns the
// pronoun half of that contract and leaves name-fallback to the caller.

export interface Pronouns {
  subject: "she" | "he" | "they";
  object: "her" | "him" | "them";
  possessive: "her" | "his" | "their";
}

export function pronounsFor(swimmer: { sex: "female" | "male" | null | undefined }): Pronouns {
  switch (swimmer.sex) {
    case "female":
      return { subject: "she", object: "her", possessive: "her" };
    case "male":
      return { subject: "he", object: "him", possessive: "his" };
    default:
      return { subject: "they", object: "them", possessive: "their" };
  }
}
