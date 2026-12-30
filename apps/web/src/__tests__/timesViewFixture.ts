import type {
  TimesViewEventCard,
  TimesViewEventSetChip,
  TimesViewResponse,
  TimesViewSetSummary,
} from "@swim-app/shared";

// Static fixture for the Progress chart / Best times section tests.
// Models a Girls 10 & under swimmer with three 50 Free SCY swims
// (36.80 → 35.00 → 34.12, each a PB at the time), plus a 50 Back
// DQ-only entry that the chart should exclude. One USA Swimming
// (levels) set is applicable with reached=B, next=BB, future=A.

const USA_SET_ID = "11111111-1111-1111-1111-111111111111";

export const usaSetSummary: TimesViewSetSummary = {
  id: USA_SET_ID,
  key: "usa-swimming",
  name: "USA Swimming",
  kind: "levels",
  validFrom: "2024-09-01",
  validTo: "2028-08-31",
  ageGroupKey: "10-under",
  ageGroupLabel: "Girls 10 & under",
  agingUp: null,
};

const usaChip50Free: TimesViewEventSetChip = {
  setId: USA_SET_ID,
  setKind: "levels",
  hasCut: true,
  reachedLevelName: "B",
  nextLevelName: "BB",
  nextLevelCutHundredths: 3400,
  nextLevelCutString: "34.00",
  previousLevelCutHundredths: 3600,
  previousLevelCutString: "36.00",
  secondsAwayToNext: 0.12,
  progressPercent: 94,
  qualifiedLevelName: null,
  qualifiedCutHundredths: null,
  qualifiedCutString: null,
  secondsAwayToQualify: null,
  ladder: [
    { levelName: "B", cutHundredths: 3600, cutString: "36.00" },
    { levelName: "BB", cutHundredths: 3400, cutString: "34.00" },
    { levelName: "A", cutHundredths: 3200, cutString: "32.00" },
    { levelName: "AA", cutHundredths: 3100, cutString: "31.00" },
  ],
  chartCutLines: [
    { levelName: "B", cutHundredths: 3600, cutString: "36.00" },
    { levelName: "BB", cutHundredths: 3400, cutString: "34.00" },
    { levelName: "A", cutHundredths: 3200, cutString: "32.00" },
  ],
};

export const fiftyFreeCard: TimesViewEventCard = {
  eventDistance: 50,
  eventStroke: "free",
  course: "scy",
  bestTimeHundredths: 3412,
  bestTimeString: "34.12",
  bestMeetId: "meet-3",
  bestMeetName: "Winter Invite",
  bestSwumOn: "2026-12-06",
  perSet: [usaChip50Free],
  history: [
    {
      swimId: "swim-3",
      meetId: "meet-3",
      meetName: "Winter Invite",
      swumOn: "2026-12-06",
      timeHundredths: 3412,
      timeString: "34.12",
      isDq: false,
      isPb: true,
      newCutLabel: null,
    },
    {
      swimId: "swim-2",
      meetId: "meet-2",
      meetName: "Pumpkin Splash",
      swumOn: "2026-10-25",
      timeHundredths: 3500,
      timeString: "35.00",
      isDq: false,
      isPb: true,
      newCutLabel: "B",
    },
    {
      swimId: "swim-1",
      meetId: "meet-1",
      meetName: "Season Opener",
      swumOn: "2026-09-13",
      timeHundredths: 3680,
      timeString: "36.80",
      isDq: false,
      isPb: false,
      newCutLabel: null,
    },
  ],
};

// 50 Back has only a DQ. The Best times card still renders (header +
// history) but the Progress chart picker must omit this event.
export const fiftyBackDqOnlyCard: TimesViewEventCard = {
  eventDistance: 50,
  eventStroke: "back",
  course: "scy",
  bestTimeHundredths: null,
  bestTimeString: null,
  bestMeetId: null,
  bestMeetName: null,
  bestSwumOn: null,
  perSet: [],
  history: [
    {
      swimId: "swim-dq-1",
      meetId: "meet-3",
      meetName: "Winter Invite",
      swumOn: "2026-12-06",
      timeHundredths: null,
      timeString: "DQ",
      isDq: true,
      isPb: false,
      newCutLabel: null,
    },
  ],
};

export const timesViewFixture: TimesViewResponse = {
  swimmer: {
    id: "99999999-9999-9999-9999-999999999999",
    firstName: "Lily",
    lastName: "Marsh",
    sex: "female",
    ageTodayLabel: "Girls 10 & under",
  },
  defaultCourse: "scy",
  courses: [
    {
      course: "scy",
      swimCount: 3,
      sets: [usaSetSummary],
      events: [fiftyFreeCard, fiftyBackDqOnlyCard],
      focusEvents: [
        {
          setId: USA_SET_ID,
          setName: "USA Swimming",
          eventDistance: 50,
          eventStroke: "free",
          label: "0.12 s to BB",
          secondsAway: 0.12,
          percentAway: 0.35,
        },
      ],
    },
  ],
};

// Empty fixture: swimmer with no meet swims. Both the chart section and
// the parent Best times section should render without crashing.
export const emptyTimesViewFixture: TimesViewResponse = {
  swimmer: {
    id: "99999999-9999-9999-9999-999999999999",
    firstName: "Lily",
    lastName: "Marsh",
    sex: "female",
    ageTodayLabel: "Girls 10 & under",
  },
  defaultCourse: "scy",
  courses: [],
};
