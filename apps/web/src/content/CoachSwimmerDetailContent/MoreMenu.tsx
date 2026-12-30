import ActionMenu from "./ActionMenu";
import { swimmerTabHref } from "./swimmerTabs";

interface MoreMenuProps {
  swimmerId: string;
  householdId: string | null;
}

export default function MoreMenu({ swimmerId, householdId }: MoreMenuProps) {
  return (
    <ActionMenu
      label="More actions"
      surface="section"
      items={[
        { label: "Add a meet time", href: `${swimmerTabHref(swimmerId, "times")}&add=1` },
        { label: "Write a note", href: swimmerTabHref(swimmerId, "notes") },
        ...(householdId !== null
          ? [{ label: "Open family", href: `/coach/families/${householdId}` }]
          : []),
      ]}
    />
  );
}
