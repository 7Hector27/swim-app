import { redirect } from "next/navigation";

interface EvaluationsPageProps {
  params: Promise<{ id: string }>;
}

// The list became the Evaluations tab. Old links and bookmarks land there.
export default async function CoachSwimmerEvaluationsPage({ params }: EvaluationsPageProps) {
  const { id } = await params;
  redirect(`/coach/swimmers/${id}?tab=evaluations`);
}
