# Parsed standards CSVs (committed)

Committed intermediate between the copyrighted sources in `../source/` (gitignored) and the `standard_cuts` DB table. Prod seeds from here.

## File shape

One CSV per `(set, course)` the parser emits. The parser decides the filename; validity/kind/name all live on the `standard_sets` row the CSV loads into.

```
usa-swimming-2024-2028-scy.csv
usa-swimming-2024-2028-scm.csv
usa-swimming-2024-2028-lcm.csv
scs-8u-2026-2027-scy.csv
scs-championship-2026-2027-scy.csv
```

Columns (header required, in this order):

```
set_key,level_name,age_group_key,event_distance,event_stroke,course,sex,cut_time_hundredths
```

Rows are sorted by `(sex, age_group_key, event_stroke, event_distance, level_name)` for reviewable diffs across releases. The parser handles the sort; don't hand-edit.

## Values

- `set_key`: matches a row in `standard_sets.key` (e.g., `usa-swimming`, `scs-8u`, `scs-championship`, `isl`). The set, its kind, its validity range, its levels, and its age groups are all defined by migrations, not by the CSV.
- `level_name`: one of the level names defined for that set via `standard_set_levels` (e.g. `B`/`BB`/`A`/`AA`/`AAA`/`AAAA` for USA Swimming; `JAG`/`WAG`/`SumAG` for SCS; a single name like `Qualified` for SCS 8&U or ISL depending on how their sheet defines it).
- `age_group_key`: one of the `standard_set_age_groups.key` values defined for that set (e.g., `10-under`, `11-12`, `13-14`, `15-16`, `17-18` for USA Swimming; `8-under` for SCS 8&U).
- `event_distance`: integer (e.g. `50`, `100`, `1650`).
- `event_stroke`: `free` | `back` | `breast` | `fly` | `im`.
- `course`: `scy` | `scm` | `lcm` (one value per file, repeated on every row).
- `sex`: `female` | `male`.
- `cut_time_hundredths`: integer hundredths. `36.99` seconds → `3699`.

## How to generate / update

```
pnpm --filter api standards:parse -- \
  --file data/time-standards/source/usa-swimming-2024-2028-motivational-standards.pdf \
  --set-key usa-swimming
```

Writes/overwrites all per-course CSVs the file covers. Commit them.

Loading into the DB (one CSV at a time; the script is idempotent):

```
pnpm --filter api standards:load -- --file data/time-standards/parsed/usa-swimming-2024-2028-scy.csv
pnpm --filter api standards:load -- --file data/time-standards/parsed/usa-swimming-2024-2028-scm.csv
pnpm --filter api standards:load -- --file data/time-standards/parsed/usa-swimming-2024-2028-lcm.csv
```

Idempotent upsert key: `(standard_set_id, standard_level_id, age_group_id, event_distance, event_stroke, course, sex)`. If the set, level, or age-group key isn't seeded yet, the load fails loudly — add the seed migration first.
