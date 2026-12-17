# Parsed motivational-standards CSVs

Committed intermediate between the copyrighted raw files in `../source/` (gitignored) and the `motivational_standards` database table. Prod seeds from here.

## File shape

One CSV per `(standard_set, valid_from_year, valid_to_year, course)`:

```
usa-swimming-2024-2028-scy.csv
usa-swimming-2024-2028-scm.csv
usa-swimming-2024-2028-lcm.csv
```

Columns (header required, in this order):

```
standard_set,valid_from_year,valid_to_year,standard_name,event_distance,event_stroke,course,sex,age_group,cut_time_hundredths
```

Rows are sorted by `(sex, age_group, event_stroke, event_distance, standard_name)` for reviewable diffs across quads. The parser handles the sort; don't hand-edit.

## Values

- `standard_set`: `usa-swimming` (future sets can add their own string).
- `valid_from_year`, `valid_to_year`: inclusive range of seasons the standards apply to. For the current USA Swimming quad: `2024`, `2028`.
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
  --file data/time-standards/source/usa-swimming-2024-2028-motivational-standards.pdf \
  --set usa-swimming --valid-from 2024 --valid-to 2028
```

Writes/overwrites all three per-course CSVs in one run. Commit them.

Loading into the DB:

```
pnpm --filter api standards:load -- --file data/time-standards/parsed/usa-swimming-2024-2028-scy.csv
pnpm --filter api standards:load -- --file data/time-standards/parsed/usa-swimming-2024-2028-scm.csv
pnpm --filter api standards:load -- --file data/time-standards/parsed/usa-swimming-2024-2028-lcm.csv
```

Idempotent: upserts by `(standard_set, valid_from_year, valid_to_year, standard_name, event_distance, event_stroke, course, sex, age_group)`.
