import { redirect } from "next/navigation";

export default function CoachStandardsPage() {
  redirect("/coach/meets?tab=cuts");
}
