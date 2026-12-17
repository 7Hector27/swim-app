# USA Swimming motivational standards: raw source files

Drop the published USA Swimming Age Group Motivational Time Standards here.

This folder is **gitignored**. The raw files are copyrighted and often large; only the parsed CSVs under `../parsed/` get committed. Prod seeds from those.

## What to drop here

One file per course the club uses, or a single combined file if USA Swimming publishes them together. SCY and LCM are the priority; SCM is optional.

Accepted formats:

- `.pdf` — USA Swimming's published standards sheet.
- `.xlsx` / `.xls` — the machine-readable version if USA Swimming releases one.
- `.csv` — if someone has already transcribed the PDF.

Filename convention (so the import script can infer defaults):

```
usa-swimming-2026-scy.<ext>    # 2026-27 season, short course yards
usa-swimming-2026-lcm.<ext>    # 2026-27 season, long course meters
usa-swimming-2026-scm.<ext>    # optional
```

## Expected content

Every row needs (after parsing) these dimensions:

| Field | Values |
|---|---|
| `standard_set` | `usa-swimming` (fixed for USA Swimming's sheet) |
| `season_start_year` | e.g., `2026` for the 2026-27 season |
| `standard_name` | `B`, `BB`, `A`, `AA`, `AAA`, `AAAA` |
| `event_distance` | integer: 50, 100, 200, 400, 500, 800, 1000, 1500, 1650 |
| `event_stroke` | `free`, `back`, `breast`, `fly`, `im` |
| `course` | `scy`, `scm`, `lcm` |
| `sex` | `female`, `male` |
| `age_group` | `10-under`, `11-12`, `13-14`, `15-16`, `17-18` |
| `cut_time_hundredths` | integer, hundredths of a second |

## Next step

After files are in place, run:

```
pnpm --filter api standards:parse -- --file data/time-standards/source/<file> \
  --set usa-swimming --season 2026 --course scy
```

That writes a deterministic CSV to `../parsed/` which **does** get committed. Prod ingests the parsed CSV.
