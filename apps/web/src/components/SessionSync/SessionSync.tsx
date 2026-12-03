"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import type { SupabaseClient } from "@supabase/supabase-js";

import { createClient } from "@/lib/supabase/client";

interface SessionSyncProps {
  // Whether the server considered the viewer signed in at the moment this
  // layout render was produced. The component compares this against the
  // browser's live session and triggers a router refresh on mismatch so the
  // nav (rendered by the layout) matches reality.
  isSignedIn: boolean;
  supabaseUrl: string;
  supabaseKey: string;
}

export default function SessionSync({ isSignedIn, supabaseUrl, supabaseKey }: SessionSyncProps) {
  const router = useRouter();
  const serverSignedInRef = useRef(isSignedIn);
  const refreshingRef = useRef(false);

  // Keep the ref in sync so checks triggered by late events compare against
  // the latest server render, not the one captured on mount.
  useEffect(() => {
    serverSignedInRef.current = isSignedIn;
    refreshingRef.current = false;
  }, [isSignedIn]);

  useEffect(() => {
    const supabase: SupabaseClient = createClient(supabaseUrl, supabaseKey);

    const refreshIfChanged = (hasSession: boolean) => {
      if (refreshingRef.current) return;
      if (hasSession === serverSignedInRef.current) return;
      refreshingRef.current = true;
      router.refresh();
    };

    const checkNow = async () => {
      const { data } = await supabase.auth.getSession();
      refreshIfChanged(data.session !== null);
    };

    const { data: authListener } = supabase.auth.onAuthStateChange((_event, session) => {
      refreshIfChanged(session !== null);
    });

    const onVisible = () => {
      if (document.visibilityState === "visible") {
        void checkNow();
      }
    };
    const onFocus = () => {
      void checkNow();
    };

    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onFocus);

    return () => {
      authListener.subscription.unsubscribe();
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onFocus);
    };
  }, [router, supabaseUrl, supabaseKey]);

  return null;
}
