// Pronoun helper for the Edit swimmer page's privacy card copy.
//
// `sex` is a required swimmer field today (female / male), but the
// helper keeps a `they / them / their` fallback for any future value
// or a null slip. Callers that want to avoid pronouns entirely still
// fall back to the swimmer's first name — the brief says
// "pronouns come from the swimmer's gender field; fall back to the
// name or 'they'," so this function owns the pronoun half of that
// contract and leaves name-fallback to the caller.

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
