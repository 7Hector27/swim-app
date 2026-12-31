import { describe, expect, it } from "vitest";

import { BALANCE_HISTORY_FILTER_ENTRY_TYPES, BalanceEntryTypeSchema } from "../index";

describe("BALANCE_HISTORY_FILTER_ENTRY_TYPES", () => {
  it("puts every ledger row type under exactly one filter", () => {
    const filtered = Object.values(BALANCE_HISTORY_FILTER_ENTRY_TYPES).flat();
    expect([...filtered].sort()).toEqual([...BalanceEntryTypeSchema.options].sort());
  });
});
