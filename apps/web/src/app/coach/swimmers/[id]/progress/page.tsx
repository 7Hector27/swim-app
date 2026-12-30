import { redirect } from "next/navigation";

interface ProgressPageProps {
  params: Promise<{ id: string }>;
}

// The progress page became the Skills tab. Old links and bookmarks land there.
export default async function SwimmerProgressPage({ params }: ProgressPageProps) {
  const { id } = await params;
  redirect(`/coach/swimmers/${id}?tab=skills`);
}
