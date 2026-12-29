"use client";

// Keeps the server's check of a Several dates or Weekly booking in step with
// what's on screen. The last answer stays available while a new one loads so
// the list doesn't flash; `isCurrent` says whether it matches the inputs.

import { useEffect, useState } from "react";
import type { CoachBatchPreviewBody, CoachBatchPreviewResponse } from "@swim-app/shared";

import { previewCoachBatchAction } from "./actions";

const DEBOUNCE_MS = 200;

interface PreviewState {
  key: string;
  data: CoachBatchPreviewResponse | null;
  hasError: boolean;
}

export interface BatchPreview {
  data: CoachBatchPreviewResponse | null;
  isCurrent: boolean;
  hasError: boolean;
  retry: () => void;
}

export function useBatchPreview(
  body: CoachBatchPreviewBody | null,
  refreshToken: number,
): BatchPreview {
  const [preview, setPreview] = useState<PreviewState | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  // The body is rebuilt on every render; its JSON is the stable identity.
  const serializedBody = body === null ? null : JSON.stringify(body);
  const key = `${refreshToken}|${retryCount}|${serializedBody}`;

  useEffect(() => {
    if (serializedBody === null) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      const result = await previewCoachBatchAction(
        JSON.parse(serializedBody) as CoachBatchPreviewBody,
      ).catch(() => null);
      if (cancelled) return;
      const isOk = result?.kind === "ok";
      setPreview({ key, data: isOk ? result.data : null, hasError: !isOk });
    }, DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [serializedBody, key]);

  const isCurrent = serializedBody !== null && preview?.key === key;
  return {
    data: serializedBody === null ? null : (preview?.data ?? null),
    isCurrent,
    hasError: isCurrent && preview.hasError,
    retry: () => setRetryCount((count) => count + 1),
  };
}
