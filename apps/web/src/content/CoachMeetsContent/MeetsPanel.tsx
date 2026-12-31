"use client";

import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import type { MeetListItem } from "@swim-app/shared";

import DeleteMeetDialog from "@/components/DeleteMeetDialog";
import EditMeetDialog from "@/components/EditMeetDialog";
import SearchField from "@/components/SearchField";

import { listedMeets, meetNeedingTimes } from "./helpers";
import MeetRow from "./MeetRow";
import TimesNeededCard from "./TimesNeededCard";

interface MeetsPanelProps {
  meets: MeetListItem[];
  todayIso: string;
}

export default function MeetsPanel({ meets, todayIso }: MeetsPanelProps) {
  const router = useRouter();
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

      {dialog?.kind === "edit" && (
        <EditMeetDialog
          meet={dialog.meet}
          onClose={closeDialog}
          onDelete={() => setDialog({ kind: "delete", meet: dialog.meet })}
        />
      )}
      {dialog?.kind === "delete" && (
        <DeleteMeetDialog
          meet={dialog.meet}
          onClose={closeDialog}
          onDeleted={() => {
            router.refresh();
            closeDialog();
          }}
        />
      )}
    </div>
  );
}
