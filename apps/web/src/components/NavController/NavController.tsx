"use client";

import { usePathname } from "next/navigation";

import { useSession } from "@/components/Providers";
import CoachNav from "@/components/CoachNav";
import ParentNav from "@/components/ParentNav";
import SiteNav from "@/components/SiteNav";

interface NavControllerProps {
  // Whether at least one public leaderboard qualifies today. When false,
  // every nav surface drops its "Leaderboards" link so the public never
  // lands on an empty board. Fetched at the root layout.
  hasAnyBoard: boolean;
}

export default function NavController({ hasAnyBoard }: NavControllerProps) {
  const { isSignedIn, role, sessionState } = useSession();
  const pathname = usePathname();

  // While our server is down we don't know the role, but the page address
  // tells us which menu belongs here. Keep it, so nobody looks signed out.
  if (sessionState === "unavailable") {
    if (/^\/(dashboard|household)(\/|$)/.test(pathname)) {
      return <ParentNav hasAnyBoard={hasAnyBoard} />;
    }
    if (/^\/coach(\/|$)/.test(pathname)) return <CoachNav />;
  }
  if (!isSignedIn) return <SiteNav />;
  if (role === "parent") return <ParentNav hasAnyBoard={hasAnyBoard} />;
  if (role === "coach") return <CoachNav />;
  return <SiteNav />;
}
