import { useEffect, useRef, useState, useTransition } from "react";
import type { MeetListItem } from "@swim-app/shared";

import ConfirmDialog from "@/components/ConfirmDialog";
import { deleteMeet } from "@/lib/actions/meets";

interface DeleteMeetDialogProps {
  meet: Pick<MeetListItem, "id" | "name" | "swimCount">;
  onClose: () => void;
  onDeleted: () => void;
}

export default function DeleteMeetDialog({
  meet,
  onClose,
  onDeleted,
}: DeleteMeetDialogProps) {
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
      const result = await deleteMeet(meet.id);
      if (result.status === "error") setErrorMessage(result.message);
      else onDeleted();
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
      onCancel={() => dialogRef.current?.close()}
    />
  );
}
