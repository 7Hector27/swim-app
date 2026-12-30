import {
  useEffect,
  useId,
  useRef,
  useState,
  useTransition,
  type FormEvent,
} from "react";
import { useRouter } from "next/navigation";
import type { MeetListItem } from "@swim-app/shared";

import ConfirmDialog from "@/components/ConfirmDialog";
import MeetDetailsFields from "@/components/MeetDetailsFields";
import {
  meetDetailsError,
  useMeetDetails,
} from "@/components/MeetDetailsFields/useMeetDetails";
import { patchMeetHeader } from "@/content/CoachMeetDetailContent/actions";
import { loadCutSets } from "@/lib/actions/cutSets";

interface EditMeetDialogProps {
  meet: MeetListItem;
  onClose: () => void;
}

export default function EditMeetDialog({ meet, onClose }: EditMeetDialogProps) {
  const router = useRouter();
  const formId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSaving, startSaving] = useTransition();
  const ownSet = {
    id: meet.standardSetId,
    key: "",
    name: meet.standardSetName,
    validTo: null,
  };
  const state = useMeetDetails(
    {
      name: meet.name,
      startDate: meet.startDate,
      endDate: meet.endDate,
      course: meet.course,
      standardSetId: meet.standardSetId,
    },
    [ownSet],
    false,
  );
  const { addSets } = state;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog === null) return;
    dialog.showModal();
    // Escape closes the native dialog without going through Cancel.
    dialog.addEventListener("close", onClose);
    return () => dialog.removeEventListener("close", onClose);
  }, [onClose]);

  useEffect(() => {
    let isCurrent = true;
    void loadCutSets(meet.startDate)
      .catch(() => null)
      .then((sets) => {
        if (isCurrent && sets !== null) addSets(sets);
      });
    return () => {
      isCurrent = false;
    };
  }, [addSets, meet.startDate]);

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const problem = meetDetailsError(state.details);
    setErrorMessage(problem);
    if (problem !== null) return;

    const { course, ...header } = state.details;
    startSaving(async () => {
      const result = await patchMeetHeader(meet.id, {
        ...header,
        name: header.name.trim(),
        // The server refuses a pool change on a meet with swims.
        ...(course !== meet.course && { course }),
      });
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
      title="Edit meet"
      description="Changing the date or cuts updates each swimmer's cuts for this meet."
      formId={formId}
      confirmLabel="Save changes"
      confirmPendingLabel="Saving…"
      isPending={isSaving}
      {...(errorMessage !== null && { errorMessage })}
      onCancel={onClose}
    >
      <form id={formId} onSubmit={handleSubmit}>
        <MeetDetailsFields state={state} isCourseLocked={meet.swimCount > 0} />
      </form>
    </ConfirmDialog>
  );
}
