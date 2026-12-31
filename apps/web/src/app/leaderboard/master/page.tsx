import { redirect } from "next/navigation";

// The boards now share one page. Old links land on the matching board.
export default function LegacyLeaderboardPage() {
  redirect("/leaderboard?board=master");
}
