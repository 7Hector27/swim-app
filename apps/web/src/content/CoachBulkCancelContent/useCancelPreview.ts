import { useEffect, useState } from "react";
import type { BulkCancelPreviewBody, BulkCancelPreviewResponse } from "@swim-app/shared";
import { postBulkCancelPreview } from "@/lib/api/coachBulkCancel";

interface Settled {
  key: string;
  failed: boolean;
}

interface CancelPreview {
  // The last loaded preview. Kept on screen while a newer one loads.
  preview: BulkCancelPreviewResponse | null;
  // True only when `preview` matches the form as it stands now.
  isCurrent: boolean;
  isLoading: boolean;
  hasFailed: boolean;
  retry: () => void;
}

const PREVIEW_DEBOUNCE_MS = 300;

// Loads the dry-run preview whenever `body` changes, debounced. A null body
// means the form isn't valid, so nothing is requested.
export function useCancelPreview(
  accessToken: string,
  body: BulkCancelPreviewBody | null,
): CancelPreview {
  const [preview, setPreview] = useState<BulkCancelPreviewResponse | null>(null);
  const [settled, setSettled] = useState<Settled | null>(null);
  const [attempt, setAttempt] = useState(0);
  const bodyJson = body === null ? null : JSON.stringify(body);
  const key = bodyJson === null ? null : `${attempt}:${bodyJson}`;

  useEffect(() => {
    if (bodyJson === null || key === null) return;
    let isStale = false;
    const timer = window.setTimeout(async () => {
      const result = await postBulkCancelPreview(
        accessToken,
        JSON.parse(bodyJson) as BulkCancelPreviewBody,
      );
      if (isStale) return;
      if (result.ok) setPreview(result.data);
      setSettled({ key, failed: !result.ok });
    }, PREVIEW_DEBOUNCE_MS);
    return () => {
      isStale = true;
      window.clearTimeout(timer);
    };
  }, [accessToken, bodyJson, key]);

  const isSettled = key !== null && settled?.key === key;
  const hasFailed = isSettled && settled.failed;
  return {
    preview,
    isCurrent: isSettled && !settled.failed,
    isLoading: key !== null && !isSettled,
    hasFailed,
    retry: () => setAttempt((current) => current + 1),
  };
}
