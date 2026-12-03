import { createBrowserClient } from "@supabase/ssr";

export function createClient(supabaseUrl: string, supabaseKey: string) {
  return createBrowserClient(supabaseUrl, supabaseKey);
}
