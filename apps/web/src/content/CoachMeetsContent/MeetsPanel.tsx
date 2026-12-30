"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { MeetListItem } from "@swim-app/shared";

import ConfirmDialog from "@/components/ConfirmDialog";
import SearchField from "@/components/SearchField";

import { deleteMeet } from "./actions";
import EditMeetDialog from "./EditMeetDialog";
import { listedMeets, meetNeedingTimes } from "./helpers";
import MeetRow from "./MeetRow";
import TimesNeededCard from "./TimesNeededCard";

interface MeetsPanelProps {
  meets: MeetListItem[];
  todayIso: string;
}

interface DeleteMeetDialogProps {
  meet: MeetListItem;
  onClose: () => void;
}

function DeleteMeetDialog({ meet, onClose }: DeleteMeetDialogProps) {
  const router = useRouter();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isDeleting, startDeleting] = useTransition();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog === null) return;
    dialog.showModal();
    dialog.addEventListener("close", onClose);
    return () => dialog.removeEventListener("close", onClose);
  }, [onClose]);

  function handleDelete(): void {
    setErrorMessage(null);
    startDeleting(async () => {
      const result = await deleteMeet(meet.id, { status: "idle" });
      if (result.status === "error") {
        setErrorMessage(result.message);
        return;
      }
      router.refresh();
      onClose();
    });
  }

  return (
    <ConfirmDialog
      dialogRef={dialogRef}
      title="Delete meet?"
      description={
        meet.swimCount > 0
          ? `"${meet.name}" and its ${meet.swimCount} recorded swim${meet.swimCount === 1 ? "" : "s"} will be permanently deleted.`
          : `"${meet.name}" will be permanently deleted.`
      }
      onConfirm={handleDelete}
      confirmLabel="Delete"
      confirmPendingLabel="Deleting…"
      confirmDanger
      isPending={isDeleting}
      {...(errorMessage !== null && { errorMessage })}
      onCancel={onClose}
    />
  );
}

export default function MeetsPanel({ meets, todayIso }: MeetsPanelProps) {
  const [query, setQuery] = useState("");
  const [dialog, setDialog] = useState<{ kind: "edit" | "delete"; meet: MeetListItem } | null>(
    null,
  );
  const closeDialog = useCallback(() => setDialog(null), []);

  const highlighted = meetNeedingTimes(meets, todayIso);
  const listed = listedMeets(meets, highlighted, query);

  if (meets.length === 0) {
    return (
      <p className="rounded-card border border-border bg-surface-raised p-6 text-text-secondary">
        No meets yet. Create one to start recording times.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-6 tablet:gap-8">
      {highlighted !== null && <TimesNeededCard meet={highlighted} />}

      <section className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-4">
          <h2 className="flex-none text-2xl text-heading">All meets</h2>
          <SearchField
            label="Search meets"
            shortPlaceholder="Search"
            value={query}
            onChange={setQuery}
            className="w-full max-w-36 tablet:max-w-68"
          />
        </div>
        {listed.length === 0 ? (
          <p className="rounded-card border border-border bg-surface-raised p-6 text-text-secondary">
            {query.trim() === "" ? "No other meets yet." : `No meets match "${query.trim()}".`}
          </p>
        ) : (
          <ul className="divide-y divide-border rounded-card border border-border bg-surface-raised px-4 py-1 tablet:px-6 tablet:py-2">
            {listed.map((meet) => (
              <MeetRow
                key={meet.id}
                meet={meet}
                onEdit={() => setDialog({ kind: "edit", meet })}
                onDelete={() => setDialog({ kind: "delete", meet })}
              />
            ))}
          </ul>
        )}
      </section>

      {dialog?.kind === "edit" && <EditMeetDialog meet={dialog.meet} onClose={closeDialog} />}
      {dialog?.kind === "delete" && <DeleteMeetDialog meet={dialog.meet} onClose={closeDialog} />}
    </div>
  );
}
