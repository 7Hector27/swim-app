import type { AchievementsResponse, Sex } from "@swim-app/shared";

import { pronounsFor } from "@/lib/pronouns";
import { CARD } from "../cardStyles";
import ClosestGoal from "./ClosestGoal";
import Earned from "./Earned";
import UpNext from "./UpNext";

interface AchievementsTabProps {
  swimmer: { firstName: string; sex: Sex };
  achievements: AchievementsResponse;
  // Los Angeles date.
  today: string;
}

// To remove this tab: delete this folder, its loader in SwimmerTabPanel, its
// entry in swimmerTabs.ts, lib/api/achievements.ts, the achievements schema,
// and the API's lib/achievements.ts and routes/coachAchievements.ts.
export default function AchievementsTab({ swimmer, achievements, today }: AchievementsTabProps) {
  const pronouns = pronounsFor(swimmer);
  const { closest, upNext, earned } = achievements;
  return (
    <>
      {closest === null ? (
        <p className={`${CARD} text-sm text-text-secondary`}>
          Nothing in progress yet. {swimmer.firstName}&rsquo;s next goals show up here after an
          evaluation or a meet.
        </p>
      ) : (
        <ClosestGoal goal={closest} pronouns={pronouns} />
      )}
      {upNext.length > 0 && <UpNext goals={upNext} pronouns={pronouns} />}
      <Earned earned={earned} pronouns={pronouns} today={today} />
    </>
  );
}
