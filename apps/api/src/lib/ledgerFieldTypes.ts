import type { PackageTier } from "@swim-app/shared";
import { PACKAGE_TIERS } from "@swim-app/shared";

// The DB stores packageTier as a free-form text column (nullable, with
// a CHECK on entry_type but not on value — keeping room for future
// tiers without a schema rev). On read, the balance-history routes
// narrow to the current PackageTier enum so stale values from a
// deprecated tier show as null rather than a surprise string in the
// typed response.
const PACKAGE_TIER_SET = new Set<string>(PACKAGE_TIERS);

export function isPackageTier(value: string | null): value is PackageTier {
  return value !== null && PACKAGE_TIER_SET.has(value);
}
