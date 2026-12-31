import {
  StandardsAdminGridResponseSchema,
  StandardsAdminSetsResponseSchema,
  StandardsByAgeGroupResponseSchema,
  type StandardsAdminGridQuery,
  type StandardsAdminGridResponse,
  type StandardsAdminSetsResponse,
  type StandardsByAgeGroupQuery,
  type StandardsByAgeGroupResponse,
} from "@swim-app/shared";

export type FetchCoachStandardsSetsResult =
  | { ok: true; data: StandardsAdminSetsResponse }
  | { ok: false; status: number };

export type FetchCoachStandardsGridResult =
  | { ok: true; data: StandardsAdminGridResponse }
  | { ok: false; status: number };

export type FetchCoachStandardsByAgeGroupResult =
  | { ok: true; data: StandardsByAgeGroupResponse }
  | { ok: false; status: number };

// Server-side fetcher for the standards admin page. The set list drives
// the filter dropdowns; the grid holds the cut rows for the current
// (set, course, age group, sex) tuple.
export async function fetchCoachStandardsSets(
  accessToken: string,
): Promise<FetchCoachStandardsSetsResult> {
  try {
    const response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/coach/standards/sets`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
        cache: "no-store",
      },
    );
    if (!response.ok) return { ok: false, status: response.status };
    const body: unknown = await response.json();
    const parsed = StandardsAdminSetsResponseSchema.safeParse(body);
    if (!parsed.success) return { ok: false, status: 500 };
    return { ok: true, data: parsed.data };
  } catch {
    return { ok: false, status: 500 };
  }
}

export async function fetchCoachStandardsGrid(
  accessToken: string,
  query: StandardsAdminGridQuery,
): Promise<FetchCoachStandardsGridResult> {
  try {
    const params = new URLSearchParams({
      setId: query.setId,
      course: query.course,
      ageGroupId: query.ageGroupId,
      sex: query.sex,
    });
    const response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/coach/standards?${params.toString()}`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
        cache: "no-store",
      },
    );
    if (!response.ok) return { ok: false, status: response.status };
    const body: unknown = await response.json();
    const parsed = StandardsAdminGridResponseSchema.safeParse(body);
    if (!parsed.success) return { ok: false, status: 500 };
    return { ok: true, data: parsed.data };
  } catch {
    return { ok: false, status: 500 };
  }
}

// Every age group of a qualifying set at once.
export async function fetchCoachStandardsByAgeGroup(
  accessToken: string,
  query: StandardsByAgeGroupQuery,
): Promise<FetchCoachStandardsByAgeGroupResult> {
  try {
    const params = new URLSearchParams(query);
    const response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/coach/standards/by-age-group?${params.toString()}`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
        cache: "no-store",
      },
    );
    if (!response.ok) return { ok: false, status: response.status };
    const body: unknown = await response.json();
    const parsed = StandardsByAgeGroupResponseSchema.safeParse(body);
    if (!parsed.success) return { ok: false, status: 500 };
    return { ok: true, data: parsed.data };
  } catch {
    return { ok: false, status: 500 };
  }
}
