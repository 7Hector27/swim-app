"use server";

import type { StandardSetSummary } from "@swim-app/shared";

import { fetchStandardSets } from "@/lib/api/meets";
import { createClient } from "@/lib/supabase/server";

// The cut sets that are valid on a meet's first day. Null when they couldn't
// be loaded, so the form can keep the ones it has.
export async function loadCutSets(
  onDate: string,
): Promise<StandardSetSummary[] | null> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getSession();
  const accessToken = data.session?.access_token;
  if (!accessToken) return null;
  const result = await fetchStandardSets(accessToken, onDate);
  return result.ok ? result.sets : null;
}
