import type { HouseholdRole } from "@swim-app/shared";

export interface RolePill {
  label: string;
  className: string;
}

export const ROLE_PILL: Record<HouseholdRole, RolePill> = {
  owner: {
    label: "Owner",
    className: "bg-pill-owner-background text-pill-owner-text",
  },
  manager: {
    label: "Manager",
    className: "bg-pill-manager-background text-pill-manager-text",
  },
  viewer: {
    label: "Viewer",
    className: "bg-pill-viewer-background text-pill-viewer-text",
  },
};

export function initialsFor(fullName: string | null): string {
  if (!fullName) return "?";
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  const first = parts[0]?.[0] ?? "";
  const last = parts.length > 1 ? parts[parts.length - 1]?.[0] ?? "" : "";
  return (first + last).toUpperCase() || "?";
}

export function hoursUntil(iso: string, nowMs: number): number {
  const expiresMs = new Date(iso).getTime();
  const diffMs = expiresMs - nowMs;
  return Math.max(0, Math.floor(diffMs / 3_600_000));
}

export function expiryLabel(iso: string, nowMs: number): string {
  const hours = hoursUntil(iso, nowMs);
  return `Expires in ${hours} h`;
}
