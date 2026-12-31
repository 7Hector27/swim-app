import { vi, describe, it, expect, beforeEach } from "vitest";
import { render, screen, fireEvent, within, act, waitFor } from "@testing-library/react";

import type {
  CashRefundNeedsAttentionEntry,
  CoachHouseholdBalanceListResponse,
  CoachHouseholdBalanceSummary,
} from "@swim-app/shared";

const { mockMarkHandled, mockRouterPush } = vi.hoisted(() => ({
  mockMarkHandled: vi.fn(),
  mockRouterPush: vi.fn(),
}));

vi.mock("../content/CoachFamiliesContent/actions", () => ({
  markCashRefundHandledAction: (...args: unknown[]) =>
    mockMarkHandled(...args),
}));

// Server-driven paging reads / writes the URL through next/navigation.
// The hoisted mockRouterPush captures every push so tests can assert the
// URL the content component built (sort / search / page query string).
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockRouterPush, replace: vi.fn() }),
  usePathname: () => "/coach/families",
  useSearchParams: () => new URLSearchParams(),
}));

import CoachFamiliesContent from "../content/CoachFamiliesContent/CoachFamiliesContent";

// Wrap a bare row list in the new paged-response shape. Low-balance
// callout count is passed explicitly so tests can set it independently
// of the fixture (the server computes it over the whole filtered set,
// not just the page).
function makePage(
  items: CoachHouseholdBalanceSummary[],
  lowBalanceCount = items.filter((row) => row.balanceCents < 6_000).length,
): CoachHouseholdBalanceListResponse {
  return {
    items,
    page: 1,
    pageSize: 20,
    total: items.length,
    lowBalanceCount,
  };
}

// Three families with distinct balances so sort-by-balance has a definite
// order, plus one zero-ledger family (lastActivityAt null) so the "—"
// fallback is also exercised.
const FAMILIES: CoachHouseholdBalanceSummary[] = [
  {
    householdId: "11111111-1111-1111-1111-111111111111",
    householdName: "Smith household",
    memberFullNames: ["Jane Smith", "Dana Smith"],
    ownerFullName: "Jane Smith",
    activeSwimmerCount: 2,
    activeSwimmers: [
      { id: "aaa11111-1111-1111-1111-111111111111", firstName: "Lily" },
      { id: "aaa22222-2222-2222-2222-222222222222", firstName: "Timmy" },
    ],
    balanceCents: 2000, // $20 → under one-lesson threshold → "Low"
    lastActivityAt: "2026-11-01T12:00:00.000Z",
    lastActivityType: "lesson_charge",
  },
  {
    householdId: "22222222-2222-2222-2222-222222222222",
    householdName: "Garcia household",
    memberFullNames: ["Rosa Garcia"],
    ownerFullName: "Rosa Garcia",
    activeSwimmerCount: 1,
    activeSwimmers: [
      { id: "bbb11111-1111-1111-1111-111111111111", firstName: "Mia" },
    ],
    balanceCents: 15000, // $150 → not low
    lastActivityAt: "2026-11-03T12:00:00.000Z",
    lastActivityType: "card_topup",
  },
  {
    householdId: "33333333-3333-3333-3333-333333333333",
    householdName: "Nguyen household",
    memberFullNames: ["Minh Nguyen"],
    ownerFullName: "Minh Nguyen",
    activeSwimmerCount: 1,
    activeSwimmers: [
      { id: "ccc11111-1111-1111-1111-111111111111", firstName: "Sofia" },
    ],
    balanceCents: 108000, // $1,080 → not low
    lastActivityAt: "2026-11-02T12:00:00.000Z",
    lastActivityType: "package_purchase",
  },
  {
    householdId: "44444444-4444-4444-4444-444444444444",
    householdName: "Okafor household",
    memberFullNames: [],
    ownerFullName: null,
    activeSwimmerCount: 0,
    activeSwimmers: [],
    balanceCents: 0, // $0 → low
    lastActivityAt: null,
    lastActivityType: null,
  },
];

describe("CoachFamiliesContent", () => {
  // mockRouterPush is captured across tests; clear it so each URL-push
  // assertion sees only its own navigation.
  beforeEach(() => {
    mockRouterPush.mockClear();
  });

  it("shows a 'running low' callout when at least one family is under a lesson's balance", () => {
    render(
      <CoachFamiliesContent
        page={makePage(FAMILIES)}
        sort="activity_desc"
        search=""
        initialNeedsAttention={[]}
      />,
    );
    const callout = screen.getByTestId("families-low-callout");
    // Smith ($20) + Okafor ($0) are both below the threshold.
    expect(callout.textContent).toMatch(/^\s*2\s+families are running low/i);
  });

  it("keeps the desktop columns lined up for a family with no swimmers", () => {
    render(
      <CoachFamiliesContent
        page={makePage([FAMILIES[0]!, FAMILIES[3]!])}
        sort="activity_desc"
        search=""
        initialNeedsAttention={[]}
      />,
    );
    // Both rows fill the same grid cells, so Balance never slides under
    // the Swimmers header.
    const cellCounts = screen
      .getAllByTestId("families-row")
      .map((row) => row.firstElementChild?.childElementCount);
    expect(cellCounts).toEqual([5, 5]);
  });

  it("hides the low callout when nobody is low", () => {
    render(
      <CoachFamiliesContent
        page={makePage([FAMILIES[1]!])}
        sort="activity_desc"
        search=""
        initialNeedsAttention={[]}
      />,
    );
    expect(screen.queryByTestId("families-low-callout")).toBeNull();
  });

  it("badges low-balance rows with the 'Low on funds' label (and skips it for non-low rows)", () => {
    render(
      <CoachFamiliesContent
        page={makePage(FAMILIES)}
        sort="activity_desc"
        search=""
        initialNeedsAttention={[]}
      />,
    );
    const rows = screen.getAllByTestId("families-row");
    const smithRow = rows.find((row) =>
      row.textContent?.includes("Smith household"),
    )!;
    const garciaRow = rows.find((row) =>
      row.textContent?.includes("Garcia household"),
    )!;
    expect(within(smithRow).getAllByText(/low on funds/i).length).toBeGreaterThan(0);
    expect(within(garciaRow).queryByText(/low on funds/i)).toBeNull();
  });

  // Sort + search now round-trip through the URL — the server re-renders
  // the paged list. The content component's job here is to translate UI
  // input (sort dropdown, search form) into the right URL push, and to
  // render the server-returned rows / empty-state. Each test below
  // asserts one piece of that contract.

  it("pushes ?sort=name_asc when the Sort dropdown switches to family name (and resets page)", () => {
    render(
      <CoachFamiliesContent
        page={{ ...makePage(FAMILIES), page: 3 }}
        sort="activity_desc"
        search=""
        initialNeedsAttention={[]}
      />,
    );
    fireEvent.change(screen.getByLabelText(/sort by/i), {
      target: { value: "name_asc" },
    });
    // Push contains sort=name_asc; page is dropped (page=1 is the default
    // and stays off the URL so refresh lands on the first page).
    expect(mockRouterPush).toHaveBeenCalled();
    const href = mockRouterPush.mock.calls.at(-1)?.[0] as string;
    expect(href).toMatch(/\?.*sort=name_asc/);
    expect(href).not.toMatch(/page=/);
  });

  it("pushes ?sort=balance_asc when the Sort dropdown switches to balance ascending", () => {
    render(
      <CoachFamiliesContent
        page={makePage(FAMILIES)}
        sort="activity_desc"
        search=""
        initialNeedsAttention={[]}
      />,
    );
    fireEvent.change(screen.getByLabelText(/sort by/i), {
      target: { value: "balance_asc" },
    });
    const href = mockRouterPush.mock.calls.at(-1)?.[0] as string;
    expect(href).toMatch(/\?.*sort=balance_asc/);
  });

  it("pushes ?search=<term> when the search form is submitted (and resets page)", () => {
    render(
      <CoachFamiliesContent
        page={{ ...makePage(FAMILIES), page: 2 }}
        sort="activity_desc"
        search=""
        initialNeedsAttention={[]}
      />,
    );
    const input = screen.getByTestId("families-search-input");
    fireEvent.change(input, { target: { value: "garcia" } });
    // The input is inside a <form>; submitting fires the push.
    fireEvent.submit(input.closest("form")!);
    const href = mockRouterPush.mock.calls.at(-1)?.[0] as string;
    expect(href).toMatch(/\?.*search=garcia/);
    expect(href).not.toMatch(/page=/);
  });

  it("renders the 'No families match that search' empty-state when the server returns zero items for a search", () => {
    render(
      <CoachFamiliesContent
        page={{
          items: [],
          page: 1,
          pageSize: 20,
          total: 0,
          lowBalanceCount: 0,
        }}
        sort="activity_desc"
        search="noone"
        initialNeedsAttention={[]}
      />,
    );
    expect(screen.queryAllByTestId("families-row")).toHaveLength(0);
    expect(
      screen.getByText(/no families match that search/i),
    ).toBeInTheDocument();
  });

  it("each row links to /coach/families/[id]", () => {
    render(
      <CoachFamiliesContent
        page={makePage(FAMILIES)}
        sort="activity_desc"
        search=""
        initialNeedsAttention={[]}
      />,
    );
    const smithRow = screen
      .getAllByTestId("families-row")
      .find((row) => row.textContent?.includes("Smith household"))!;
    expect(smithRow.getAttribute("href")).toBe(
      "/coach/families/11111111-1111-1111-1111-111111111111",
    );
  });

  it("renders 'Show N more' only when more pages exist, and omits it on the last page", () => {
    // 4 rows at pageSize=20 → totalPages=1 → no "Show more" link.
    // Pad the response so there are three pages and exercise both
    // boundaries of the Show-more affordance (replaces the old numbered
    // pager).
    const threePages = {
      items: FAMILIES,
      page: 1,
      pageSize: 2,
      total: 6, // 3 pages
      lowBalanceCount: 0,
    };
    const { rerender } = render(
      <CoachFamiliesContent
        page={threePages}
        sort="activity_desc"
        search=""
        initialNeedsAttention={[]}
      />,
    );
    // Page 1 of 3 → 4 more rows to show.
    const showMore = screen.getByTestId("families-show-more");
    expect(showMore.textContent).toMatch(/show\s+2\s+more/i);

    rerender(
      <CoachFamiliesContent
        page={{ ...threePages, page: 3 }}
        sort="activity_desc"
        search=""
        initialNeedsAttention={[]}
      />,
    );
    // Last page → no Show-more affordance.
    expect(screen.queryByTestId("families-show-more")).toBeNull();
  });

  it("renders rows in the exact order the server returned (no client-side sort)", () => {
    // The fixture balances are intentionally non-monotonic so a client
    // sort by balance / name / activity would re-order them. The DOM
    // rows must match FAMILIES index-for-index — the server picked the
    // page and the sort; the client just draws it.
    render(
      <CoachFamiliesContent
        page={makePage(FAMILIES)}
        sort="activity_desc"
        search=""
        initialNeedsAttention={[]}
      />,
    );
    const renderedNames = screen
      .getAllByTestId("families-row")
      .map((row) => {
        for (const family of FAMILIES) {
          if (row.textContent?.includes(family.householdName)) {
            return family.householdName;
          }
        }
        return "";
      });
    expect(renderedNames).toEqual(FAMILIES.map((family) => family.householdName));
  });

  it("search submitted while on page 3 drops page= from the URL (resets to page 1)", () => {
    // This is the "search across pages" case: a parent user types a
    // query while deep in the roster — the server returns page 1 of
    // the filtered set, and the URL must reflect that so a refresh
    // doesn't 404 on a non-existent page 3 of the filtered results.
    render(
      <CoachFamiliesContent
        page={{ ...makePage(FAMILIES), page: 3 }}
        sort="activity_desc"
        search=""
        initialNeedsAttention={[]}
      />,
    );
    const input = screen.getByTestId("families-search-input");
    fireEvent.change(input, { target: { value: "garcia" } });
    fireEvent.submit(input.closest("form")!);

    const href = mockRouterPush.mock.calls.at(-1)?.[0] as string;
    expect(href).toMatch(/\?.*search=garcia/);
    expect(href).not.toMatch(/page=/);
  });
});

// ── Refunds needing attention (ADR 036 Phase 8 Part B) ────────────────

const LIVE_ENTRY: CashRefundNeedsAttentionEntry = {
  jobId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
  amountCents: 7_500,
  reason: "Stripe refund failed",
  createdAt: "2026-11-05T12:00:00.000Z",
  stripePaymentIntentId: "pi_live_abc123",
  household: {
    id: "22222222-2222-2222-2222-222222222222",
    name: "Garcia household",
  },
};

const DELETED_ENTRY: CashRefundNeedsAttentionEntry = {
  jobId: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb",
  amountCents: 3_000,
  reason: "No matching card payment",
  createdAt: "2026-11-04T12:00:00.000Z",
  stripePaymentIntentId: null,
  household: null,
};

describe("CoachFamiliesContent — Refunds needing attention section", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("hides the whole section when initialNeedsAttention is empty", () => {
    render(
      <CoachFamiliesContent
        page={makePage(FAMILIES)}
        sort="activity_desc"
        search=""
        initialNeedsAttention={[]}
      />,
    );
    expect(screen.queryByTestId("families-needs-attention")).toBeNull();
  });

  it("renders a row per entry, showing family name for live and 'Deleted family' for anonymized", () => {
    render(
      <CoachFamiliesContent
        page={makePage(FAMILIES)}
        sort="activity_desc"
        search=""
        initialNeedsAttention={[LIVE_ENTRY, DELETED_ENTRY]}
      />,
    );
    const section = screen.getByTestId("families-needs-attention");
    expect(section).toBeInTheDocument();
    const rows = within(section).getAllByTestId("families-needs-attention-row");
    expect(rows).toHaveLength(2);
    // Live entry links to the family page; deleted entry renders a
    // "Deleted family" label instead of a link.
    expect(within(rows[0]!).getByRole("link", { name: /garcia household/i })).toHaveAttribute(
      "href",
      "/coach/families/22222222-2222-2222-2222-222222222222",
    );
    expect(within(rows[1]!).getByTestId("families-needs-attention-deleted"))
      .toBeInTheDocument();
    // Only the live entry carries a Stripe payment id tag.
    expect(within(rows[0]!).getByTestId("families-needs-attention-pi")).toHaveTextContent(
      "pi_live_abc123",
    );
    expect(within(rows[1]!).queryByTestId("families-needs-attention-pi")).toBeNull();
  });

  it("mark-as-refunded hits the action and removes the row on success", async () => {
    mockMarkHandled.mockResolvedValue({ kind: "ok" });
    render(
      <CoachFamiliesContent
        page={makePage(FAMILIES)}
        sort="activity_desc"
        search=""
        initialNeedsAttention={[LIVE_ENTRY]}
      />,
    );
    fireEvent.click(screen.getByTestId("families-needs-attention-mark"));
    expect(screen.getByTestId("families-mark-handled-modal")).toBeInTheDocument();
    fireEvent.change(screen.getByTestId("families-mark-handled-note"), {
      target: { value: "Refunded via Stripe dashboard." },
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId("families-mark-handled-submit"));
    });
    expect(mockMarkHandled).toHaveBeenCalledWith(LIVE_ENTRY.jobId, {
      note: "Refunded via Stripe dashboard.",
    });
    await waitFor(() => {
      expect(screen.queryByTestId("families-needs-attention")).toBeNull();
    });
  });
});
