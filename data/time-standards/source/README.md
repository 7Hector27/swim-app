# Standards source files (gitignored)

Drop raw published standards here, one file per `standard_sets` row. The folder is **gitignored** because the raw files are often copyrighted and large.

Supported today (grows as sheets arrive):

- **USA Swimming motivational standards** (quad, currently 2024-2028). All three courses in one PDF. Levels kind.
- **SCS 8 & Under standards** (annual, Sep to Aug). Qualifying kind.
- **SCS Championship cuts** (JAG, WAG, SumAG, annual Sep to Aug). Qualifying kind.
- **Irvine Swim League** — format TBD.

Filename convention (lets the parser infer defaults, nothing is enforced):

```
usa-swimming-2024-2028-motivational-standards.pdf
scs-8u-2026-2027.pdf
scs-championship-2026-2027.pdf
isl-2026-2027.<ext>
```

## How the data gets to the DB

Each set has:

1. A `standard_sets` row (plus its `standard_set_levels` + `standard_set_age_groups` rows) seeded by a **migration**. The set is identity + validity + kind.
2. Its cut times loaded from a **parsed CSV** under `../parsed/`, keyed by the set's `key`, level `name`, and age-group `key`.

Prod only ever sees step 1's migration and step 2's committed CSVs. Nothing in this folder is read in prod.

## Workflow

1. Drop the raw file here.
2. Confirm or add a seed migration for the `standard_sets` row (id, key, name, kind, valid_from, valid_to) plus its levels and age-group buckets. This defines the "shape" the parser emits against.
3. Run the parser:

```
pnpm --filter api standards:parse -- \
  --file data/time-standards/source/<file> \
  --set-key <standard_sets.key>
```

4. Review the parsed CSV(s) under `../parsed/` — one per course emitted by the file. Commit them.
5. Load each CSV:

```
pnpm --filter api standards:load -- --file data/time-standards/parsed/<file>.csv
```

## Parser notes (USA Swimming 2024-28 PDF)

- Three courses in one file: SCY pp 1-4, SCM pp 4-8, LCM pp 8-12. Detect by page header, not fixed page numbers.
- Girls cuts run `B BB A AA AAA AAAA` left to right; boys cuts run `AAAA AAA AA A BB B` on the right side (reversed). Parser flips the boys side before emitting.
- Trailing `*` on most times. Strip before converting to hundredths.
- Relay rows (`FR-R`, `MED-R`) are skipped. Some relay event names wrap across two lines — join wrapped lines before deciding.
- Not every age group has every event (10 & under has no 1000 / 1650, no 200 Back / Breast / Fly, no 400 IM). Emit only rows that exist.
- Per age-group block, girls row count must equal boys row count. The parser fails loudly otherwise.

Parser notes for SCS and ISL get added here when their source files land.
