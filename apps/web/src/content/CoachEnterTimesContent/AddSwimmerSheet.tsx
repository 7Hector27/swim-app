import { useState } from "react";
import type { CoachSwimmer } from "@swim-app/shared";

import SearchField from "@/components/SearchField";
import SideSheet from "@/components/SideSheet";

interface AddSwimmerSheetProps {
  open: boolean;
  // Everyone who isn't on the meet yet, in name order.
  swimmers: CoachSwimmer[];
  onPick: (swimmerId: string) => void;
  onClose: () => void;
}

export default function AddSwimmerSheet({
  open,
  swimmers,
  onPick,
  onClose,
}: AddSwimmerSheetProps) {
  const [query, setQuery] = useState("");
  const words = query.trim().toLowerCase();
  const matches = swimmers.filter((swimmer) =>
    `${swimmer.firstName} ${swimmer.lastName}`.toLowerCase().includes(words),
  );

  return (
    <SideSheet
      open={open}
      onClose={onClose}
      title="Add a swimmer"
      subtitle="They join this meet when you save their times."
    >
      <SearchField
        label="Search swimmers"
        value={query}
        onChange={setQuery}
        shape="box"
      />
      {matches.length === 0 && (
        <p className="py-6 text-sm text-text-secondary">No swimmers match.</p>
      )}
      <ul className="mt-2 divide-y divide-border">
        {matches.map((swimmer) => (
          <li key={swimmer.id}>
            <button
              type="button"
              onClick={() => onPick(swimmer.id)}
              className="min-h-12 w-full text-left font-semibold text-text hover:text-link"
            >
              {swimmer.firstName} {swimmer.lastName}
            </button>
          </li>
        ))}
      </ul>
    </SideSheet>
  );
}
