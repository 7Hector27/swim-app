# USA Swimming motivational standards: raw source files

Drop the published USA Swimming Age Group Motivational Time Standards here.

This folder is **gitignored**. The raw files are copyrighted and often large; only the parsed CSVs under `../parsed/` get committed. Prod seeds from those.

## What to drop here

USA Swimming publishes standards **per quad** (currently 2024-2028), covering all three courses in one PDF. One file covers four seasons.

Accepted formats:

- `.pdf` — USA Swimming's published standards sheet (what's in here today).
- `.xlsx` / `.xls` — the machine-readable version if USA Swimming releases one.
- `.csv` — if someone has already transcribed the PDF.

Filename convention (so the import script can infer defaults):

```
usa-swimming-2024-2028-motivational-standards.pdf
```

## Expected content

Every row needs (after parsing) these dimensions:

| Field | Values |
|---|---|
| `standard_set` | `usa-swimming` (fixed for USA Swimming's sheet) |
| `valid_from_year` | first season the quad covers (e.g., `2024`) |
| `valid_to_year` | last season the quad covers (e.g., `2028`) |
| `standard_name` | `B`, `BB`, `A`, `AA`, `AAA`, `AAAA` |
| `event_distance` | integer: 50, 100, 200, 400, 500, 800, 1000, 1500, 1650 |
| `event_stroke` | `free`, `back`, `breast`, `fly`, `im` |
| `course` | `scy`, `scm`, `lcm` |
| `sex` | `female`, `male` |
| `age_group` | `10-under`, `11-12`, `13-14`, `15-16`, `17-18` |
| `cut_time_hundredths` | integer, hundredths of a second |

## Parser notes (for the 2024-28 PDF)

- Three courses in one file: SCY pp 1-4, SCM pp 4-8, LCM pp 8-12. Detect by page header, not fixed page numbers.
- Girls cuts run `B BB A AA AAA AAAA` left to right; boys cuts run `AAAA AAA AA A BB B` on the right side (reversed). Parser flips the boys side before emitting.
- Trailing `*` on most times. Strip before converting to hundredths.
- Relay rows (`FR-R`, `MED-R`) are skipped. Some relay event names wrap across two lines — join wrapped lines before deciding.
- Not every age group has every event (10 & under has no 1000 / 1650, no 200 Back / Breast / Fly, no 400 IM). Emit only rows that exist.
- Per age-group block, girls row count must equal boys row count. The parser fails loudly otherwise.

## Next step

After the file is in place, run:

```
pnpm --filter api standards:parse -- \
  --file data/time-standards/source/usa-swimming-2024-2028-motivational-standards.pdf \
  --set usa-swimming --valid-from 2024 --valid-to 2028
```

That writes three deterministic CSVs to `../parsed/` (one per course). Prod ingests the parsed CSVs.
