# Time standards and cuts: mocks

Live canvas (best way to view them): https://claude.ai/artifact/FMTJ7xHLJETNT6HAJVN6hW

The .html files here are the canvas source. They need the canvas runtime to render, so treat them as layout and copy reference. Build with the app's own components and tokens, not the inline styles in these files. All names and cut times in them are sample data.

| File | Screen | Where it lives in the app |
|---|---|---|
| 1-times-board.html | Times & cuts board: everyone at once, closest to a cut, aging up soon | New /coach/times page in coach nav |
| 2-swimmer-times.html | One swimmer: best per event, level, next cut, chart, meet history | Quick view on the Times tab of /coach/swimmers/[id]; chart and history on the progress page |
| 3-enter-times.html | Enter times swimmer by swimmer, live PB and cut chips, DQ | From a meet's page ("Enter times") |
| 4-standards.html | Time standards table by event and level | New /coach/standards page |
| 5-new-meet.html | New meet: name, first and last day, course, who's swimming | Replaces the current meet create form |
| 6-meet-results.html | Meet results grouped by swimmer, chips, focus events | Replaces the current meet detail page |

## Decisions

- Rework the existing motivational_standards table (don't add a second one). Use USA Swimming age groups and add standard sets so a new season's cuts don't overwrite the old ones.
- Meets: rename meet_date to start_date and add end_date (end on or after start). A swimmer's age for cuts is their age on the first day of the meet.
- Add a "who's swimming" list per meet (new table). It powers "X of Y entered" and the swimmer order on the entry screen.
- Add a DQ flag to meet swims. DQ swims are saved and shown but never count toward PBs or cuts.
- Cuts only count meet swims (swim_type 'meet'), never practice swims, never DQs.
- The meet's course filters which distances can be entered (yards vs meters).
- Time entry stays typed (min : sec . hundredths). No +/- steppers.
- Results are grouped by swimmer, not by event. Edit and delete live behind a tap on the event, not a button on every row. Dates are readable ("Dec 6 to 7"), never raw ISO.
- Focus events: each swimmer's 2 or 3 closest next cuts, ranked by percent gap.
- Edited standards keep the original value plus an audit entry.
- Relays are out of scope.
- Import results file (Hy-Tek) is in scope as the last phase, with a preview before anything saves.

## Not building (even though some show in the mocks)

- Practice goal card, "skill moved up" marker on the chart
- Seahawks / summer league standards set
- "Copy last season" and "Import CSV" on the standards page (standards come from the USA Swimming source files)
