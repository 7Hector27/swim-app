import { redirect } from "next/navigation";

export default function CoachTimesPage() {
  redirect("/coach/meets?tab=times");
}
