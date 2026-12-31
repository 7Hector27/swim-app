"use client";

import { useEffect, useRef, useState } from "react";

interface RemovedSwimmerNoticeProps {
  swimmers: { id: string; firstName: string }[];
}

// Removing a swimmer takes the card, its menu button and keyboard focus with
// it. Say what happened and move focus to that message.
export default function RemovedSwimmerNotice({ swimmers }: RemovedSwimmerNoticeProps) {
  const noticeRef = useRef<HTMLParagraphElement>(null);
  const previousSwimmersRef = useRef(swimmers);
  const [removedName, setRemovedName] = useState<string | null>(null);

  useEffect(() => {
    const removed = previousSwimmersRef.current.find(
      (previous) => !swimmers.some((swimmer) => swimmer.id === previous.id),
    );
    previousSwimmersRef.current = swimmers;
    if (removed) setRemovedName(removed.firstName);
  }, [swimmers]);

  useEffect(() => {
    if (removedName !== null) noticeRef.current?.focus();
  }, [removedName]);

  if (removedName === null) return null;
  return (
    <p
      ref={noticeRef}
      tabIndex={-1}
      role="status"
      className="mb-2.5 text-sm text-success break-words outline-none"
    >
      {removedName} was removed.
    </p>
  );
}
