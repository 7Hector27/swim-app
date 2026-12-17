# Parsed motivational-standards CSVs

Committed intermediate between the copyrighted raw files in `../source/` (gitignored) and the `motivational_standards` database table. Prod seeds from here.

## File shape

One CSV per `(standard_set, season_start_year, course)`:

```
usa-swimming-2026-scy.csv
usa-swimming-2026-lcm.csv
```

Columns (header required, in this order):

```
standard_set,season_start_year,standard_name,event_distance,event_stroke,course,sex,age_group,cut_time_hundredths
```

Rows are sorted by `(sex, age_group, event_stroke, event_distance, standard_name)` for reviewable diffs across seasons. The parser handles the sort; don't hand-edit.

## Values

- `standard_set`: `usa-swimming` (future sets can add their own string).
- `season_start_year`: integer; `2026` means the 2026-27 season.
- `standard_name`: `B` | `BB` | `A` | `AA` | `AAA` | `AAAA`.
- `event_distance`: integer (e.g. `50`, `100`, `1650`).
- `event_stroke`: `free` | `back` | `breast` | `fly` | `im`.
- `course`: `scy` | `scm` | `lcm` (one value per file, repeated on every row).
- `sex`: `female` | `male`.
- `age_group`: `10-under` | `11-12` | `13-14` | `15-16` | `17-18`.
- `cut_time_hundredths`: integer hundredths. `36.99` seconds → `3699`.

## How to generate / update

```
pnpm --filter api standards:parse -- \
  --file data/time-standards/source/usa-swimming-2026-scy.pdf \
  --set usa-swimming --season 2026 --course scy
```

Writes/overwrites `usa-swimming-2026-scy.csv`. Commit the CSV. Loading into the DB:

```
pnpm --filter api standards:load -- --file data/time-standards/parsed/usa-swimming-2026-scy.csv
```

Idempotent: upserts by `(standard_set, season_start_year, standard_name, event_distance, event_stroke, course, sex, age_group)`.
