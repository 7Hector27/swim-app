import { redirect } from "next/navigation";

export default function CoachPoolsPage() {
  redirect("/coach/availability?tab=pools");
}
