"use client";

import { useRef, useState } from "react";

import RemoveSwimmerDialog from "./RemoveSwimmerDialog";
import { RemoveSwimmerContext, type RemoveSwimmerRequest } from "./removeSwimmerContext";

// Owns the remove pop-up for every card. It can't live in the card, because the
// card goes away as soon as the swimmer is removed.
export default function RemovableSwimmerList({ children }: { children: React.ReactNode }) {
  const listRef = useRef<HTMLDivElement>(null);
  const [attempt, setAttempt] = useState<{ number: number; request: RemoveSwimmerRequest } | null>(
    null,
  );

  function openRemoveSwimmer(request: RemoveSwimmerRequest) {
    setAttempt((previous) => ({ number: (previous?.number ?? 0) + 1, request }));
  }

  return (
    <RemoveSwimmerContext.Provider value={openRemoveSwimmer}>
      <div
        ref={listRef}
        role="group"
        aria-label="Your swimmers"
        tabIndex={-1}
        className="flex flex-col gap-3 outline-none"
      >
        {children}
      </div>
      {attempt !== null && (
        // A new key for each try, so an earlier result never shows again.
        <RemoveSwimmerDialog
          key={attempt.number}
          swimmerId={attempt.request.id}
          firstName={attempt.request.firstName}
          onClosed={(wasRemoved) =>
            (wasRemoved ? listRef.current : attempt.request.trigger)?.focus()
          }
        />
      )}
    </RemoveSwimmerContext.Provider>
  );
}
