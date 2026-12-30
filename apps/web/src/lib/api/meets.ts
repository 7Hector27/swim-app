import {
  MeetEntriesResponseSchema,
  MeetGroupsResponseSchema,
  MeetListItemSchema,
  MeetResultsResponseSchema,
  MeetWithSwimsResponseSchema,
  MeetSwimsResponseSchema,
  MeetSwimmerAgeGroupsResponseSchema,
  PbsBeforeMeetResponseSchema,
  StandardSetDetailSchema,
  StandardSetListResponseSchema,
  SwimmerBestsResponseSchema,
  TimesViewResponseSchema,
  type MeetEntriesResponse,
  type MeetGroup,
  type MeetListItem,
  type MeetResultsResponse,
  type MeetWithSwimsResponse,
  type MeetSwimsResponse,
  type MeetSwimmerAgeGroupsResponse,
  type PbsBeforeMeetResponse,
  type StandardSetDetail,
  type StandardSetSummary,
  type SwimmerBestsResponse,
  type TimesViewResponse,
} from "@swim-app/shared";

export type FetchMeetsResult = { ok: true; meets: MeetListItem[] } | { ok: false; status: number };

export async function fetchMeets(accessToken: string): Promise<FetchMeetsResult> {
  try {
    const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/coach/meets`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!response.ok) return { ok: false, status: response.status };
    const body: unknown = await response.json();
    const parsed = MeetListItemSchema.array().safeParse(body);
    if (!parsed.success) {
      console.warn("fetchMeets: 200 response did not match MeetListItemSchema");
      return { ok: false, status: 500 };
    }
    return { ok: true, meets: parsed.data };
  } catch {
    return { ok: false, status: 500 };
  }
}

export type FetchMeetGroupsResult =
  | { ok: true; groups: MeetGroup[] }
  | { ok: false; status: number };

export async function fetchMeetGroups(accessToken: string): Promise<FetchMeetGroupsResult> {
  try {
    const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/coach/meet-groups`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!response.ok) return { ok: false, status: response.status };
    const body: unknown = await response.json();
    const parsed = MeetGroupsResponseSchema.safeParse(body);
    if (!parsed.success) {
      console.warn("fetchMeetGroups: 200 response did not match schema");
      return { ok: false, status: 500 };
    }
    return { ok: true, groups: parsed.data.groups };
  } catch {
    return { ok: false, status: 500 };
  }
}

export type FetchMeetDetailResult =
  | { ok: true; meet: MeetWithSwimsResponse }
  | { ok: false; status: number };

export async function fetchMeetDetail(
  meetId: string,
  accessToken: string,
): Promise<FetchMeetDetailResult> {
  try {
    const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/coach/meets/${meetId}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!response.ok) return { ok: false, status: response.status };
    const body: unknown = await response.json();
    const parsed = MeetWithSwimsResponseSchema.safeParse(body);
    if (!parsed.success) {
      console.warn("fetchMeetDetail: 200 response did not match MeetWithSwimsResponseSchema");
      return { ok: false, status: 500 };
    }
    return { ok: true, meet: parsed.data };
  } catch {
    return { ok: false, status: 500 };
  }
}

export type FetchSwimmerMeetSwimsResult =
  | { ok: true; data: MeetSwimsResponse }
  | { ok: false; status: number };

export async function fetchSwimmerMeetSwims(
  swimmerId: string,
  accessToken: string,
): Promise<FetchSwimmerMeetSwimsResult> {
  try {
    const response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/coach/swimmers/${swimmerId}/meet-swims`,
      { headers: { Authorization: `Bearer ${accessToken}` } },
    );
    if (!response.ok) return { ok: false, status: response.status };
    const body: unknown = await response.json();
    const parsed = MeetSwimsResponseSchema.safeParse(body);
    if (!parsed.success) {
      console.warn("fetchSwimmerMeetSwims: 200 response did not match MeetSwimsResponseSchema");
      return { ok: false, status: 500 };
    }
    return { ok: true, data: parsed.data };
  } catch {
    return { ok: false, status: 500 };
  }
}

export type FetchStandardSetsResult =
  | { ok: true; sets: StandardSetSummary[] }
  | { ok: false; status: number };

export async function fetchStandardSets(
  accessToken: string,
  onDate?: string,
): Promise<FetchStandardSetsResult> {
  try {
    const url = new URL(`${process.env.NEXT_PUBLIC_API_URL}/coach/standards/sets`);
    if (onDate) url.searchParams.set("onDate", onDate);
    const response = await fetch(url.toString(), {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!response.ok) return { ok: false, status: response.status };
    const body: unknown = await response.json();
    const parsed = StandardSetListResponseSchema.safeParse(body);
    if (!parsed.success) {
      console.warn("fetchStandardSets: 200 response did not match schema");
      return { ok: false, status: 500 };
    }
    return { ok: true, sets: parsed.data.sets };
  } catch {
    return { ok: false, status: 500 };
  }
}

export type FetchStandardSetDetailResult =
  | { ok: true; set: StandardSetDetail }
  | { ok: false; status: number };

export async function fetchStandardSetDetail(
  setId: string,
  accessToken: string,
): Promise<FetchStandardSetDetailResult> {
  try {
    const response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/coach/standards/sets/${setId}`,
      { headers: { Authorization: `Bearer ${accessToken}` } },
    );
    if (!response.ok) return { ok: false, status: response.status };
    const body: unknown = await response.json();
    const parsed = StandardSetDetailSchema.safeParse(body);
    if (!parsed.success) {
      console.warn("fetchStandardSetDetail: 200 response did not match schema");
      return { ok: false, status: 500 };
    }
    return { ok: true, set: parsed.data };
  } catch {
    return { ok: false, status: 500 };
  }
}

export type FetchMeetResultsResult =
  | { ok: true; data: MeetResultsResponse }
  | { ok: false; status: number };

export async function fetchMeetResults(
  meetId: string,
  accessToken: string,
): Promise<FetchMeetResultsResult> {
  try {
    const response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/coach/meets/${meetId}/results`,
      { headers: { Authorization: `Bearer ${accessToken}` } },
    );
    if (!response.ok) return { ok: false, status: response.status };
    const body: unknown = await response.json();
    const parsed = MeetResultsResponseSchema.safeParse(body);
    if (!parsed.success) {
      console.warn("fetchMeetResults: 200 response did not match schema");
      return { ok: false, status: 500 };
    }
    return { ok: true, data: parsed.data };
  } catch {
    return { ok: false, status: 500 };
  }
}

export type FetchMeetEntriesResult =
  | { ok: true; data: MeetEntriesResponse }
  | { ok: false; status: number };

export async function fetchMeetEntries(
  meetId: string,
  accessToken: string,
): Promise<FetchMeetEntriesResult> {
  try {
    const response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/coach/meets/${meetId}/entries`,
      { headers: { Authorization: `Bearer ${accessToken}` } },
    );
    if (!response.ok) return { ok: false, status: response.status };
    const body: unknown = await response.json();
    const parsed = MeetEntriesResponseSchema.safeParse(body);
    if (!parsed.success) {
      console.warn("fetchMeetEntries: 200 response did not match schema");
      return { ok: false, status: 500 };
    }
    return { ok: true, data: parsed.data };
  } catch {
    return { ok: false, status: 500 };
  }
}

export type FetchPbsBeforeMeetResult =
  | { ok: true; data: PbsBeforeMeetResponse }
  | { ok: false; status: number };

export async function fetchPbsBeforeMeet(
  meetId: string,
  accessToken: string,
): Promise<FetchPbsBeforeMeetResult> {
  try {
    const response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/coach/meets/${meetId}/pbs-before`,
      { headers: { Authorization: `Bearer ${accessToken}` } },
    );
    if (!response.ok) return { ok: false, status: response.status };
    const body: unknown = await response.json();
    const parsed = PbsBeforeMeetResponseSchema.safeParse(body);
    if (!parsed.success) {
      console.warn("fetchPbsBeforeMeet: 200 response did not match schema");
      return { ok: false, status: 500 };
    }
    return { ok: true, data: parsed.data };
  } catch {
    return { ok: false, status: 500 };
  }
}

export type FetchMeetSwimmerAgeGroupsResult =
  | { ok: true; data: MeetSwimmerAgeGroupsResponse }
  | { ok: false; status: number };

export async function fetchMeetSwimmerAgeGroups(
  meetId: string,
  accessToken: string,
): Promise<FetchMeetSwimmerAgeGroupsResult> {
  try {
    const response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/coach/meets/${meetId}/swimmer-age-groups`,
      { headers: { Authorization: `Bearer ${accessToken}` } },
    );
    if (!response.ok) return { ok: false, status: response.status };
    const body: unknown = await response.json();
    const parsed = MeetSwimmerAgeGroupsResponseSchema.safeParse(body);
    if (!parsed.success) {
      console.warn("fetchMeetSwimmerAgeGroups: 200 response did not match schema");
      return { ok: false, status: 500 };
    }
    return { ok: true, data: parsed.data };
  } catch {
    return { ok: false, status: 500 };
  }
}

export type FetchSwimmerTimesViewResult =
  | { ok: true; data: TimesViewResponse }
  | { ok: false; status: number };

export async function fetchSwimmerTimesView(
  swimmerId: string,
  accessToken: string,
): Promise<FetchSwimmerTimesViewResult> {
  try {
    const response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/coach/swimmers/${swimmerId}/times-view`,
      { headers: { Authorization: `Bearer ${accessToken}` } },
    );
    if (!response.ok) return { ok: false, status: response.status };
    const body: unknown = await response.json();
    const parsed = TimesViewResponseSchema.safeParse(body);
    if (!parsed.success) {
      console.warn("fetchSwimmerTimesView: 200 response did not match schema");
      return { ok: false, status: 500 };
    }
    return { ok: true, data: parsed.data };
  } catch {
    return { ok: false, status: 500 };
  }
}

export type FetchSwimmerBestsResult =
  | { ok: true; data: SwimmerBestsResponse }
  | { ok: false; status: number };

export async function fetchAllSwimmerBests(
  accessToken: string,
): Promise<FetchSwimmerBestsResult> {
  try {
    const response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/coach/swimmers/bests/all`,
      { headers: { Authorization: `Bearer ${accessToken}` } },
    );
    if (!response.ok) return { ok: false, status: response.status };
    const body: unknown = await response.json();
    const parsed = SwimmerBestsResponseSchema.safeParse(body);
    if (!parsed.success) {
      console.warn("fetchAllSwimmerBests: 200 response did not match schema");
      return { ok: false, status: 500 };
    }
    return { ok: true, data: parsed.data };
  } catch {
    return { ok: false, status: 500 };
  }
}
