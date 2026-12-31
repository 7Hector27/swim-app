import Link from "next/link";

interface SwimmerTimesLinkProps {
  swimmer: { swimmerId: string; firstName: string; lastName: string };
}

// Opens the swimmer's Times tab. It covers the nearest `relative` parent.
export default function SwimmerTimesLink({ swimmer }: SwimmerTimesLinkProps) {
  return (
    <Link
      href={`/coach/swimmers/${swimmer.swimmerId}?tab=times`}
      className="text-sm font-bold break-words text-text group-hover:text-link after:absolute after:inset-0"
    >
      {swimmer.firstName} {swimmer.lastName}
    </Link>
  );
}
