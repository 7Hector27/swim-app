#!/usr/bin/env python3
"""Patch drizzle snapshots 0101-0104 to match the real DB state produced by the
hand-written custom migrations added for the time-standards Phase 1 schema
reshape. `drizzle-kit generate --custom` only copies the previous snapshot — it
does not re-diff schema.ts — so the snapshots after custom SQL have to be
patched by hand to stay in sync with reality.

Run from the repo root: python3 scripts/patch-standards-snapshots.py
"""

from __future__ import annotations

import copy
import json
import sys
import uuid
from pathlib import Path

META = Path("apps/api/src/db/migrations/meta")


def load(idx: int) -> dict:
    return json.loads((META / f"{idx:04d}_snapshot.json").read_text(encoding="utf-8"))


def dump(idx: int, snap: dict) -> None:
    out = META / f"{idx:04d}_snapshot.json"
    out.write_text(json.dumps(snap, indent=2) + "\n", encoding="utf-8", newline="\n")


def apply_0101(snap: dict) -> dict:
    """0101: add 6 new tables + standard_set_kind enum, meet_entries."""
    s = copy.deepcopy(snap)

    s["enums"]["public.standard_set_kind"] = {
        "name": "standard_set_kind",
        "schema": "public",
        "values": ["levels", "qualifying"],
    }

    def col(name: str, type_: str, *, primary_key: bool = False, not_null: bool = True,
            default: str | None = None, type_schema: str | None = None) -> dict:
        c: dict = {
            "name": name,
            "type": type_,
            "primaryKey": primary_key,
            "notNull": not_null,
        }
        if type_schema is not None:
            c["typeSchema"] = type_schema
        if default is not None:
            c["default"] = default
        return c

    def fk(name: str, table_from: str, cols_from: list[str], table_to: str, cols_to: list[str],
           on_delete: str = "no action") -> dict:
        return {
            "name": name,
            "tableFrom": table_from,
            "tableTo": table_to,
            "columnsFrom": cols_from,
            "columnsTo": cols_to,
            "onDelete": on_delete,
            "onUpdate": "no action",
        }

    def unique_idx(name: str, cols: list[str]) -> dict:
        return {
            "name": name,
            "columns": [
                {"expression": c, "isExpression": False, "asc": True, "nulls": "last"}
                for c in cols
            ],
            "isUnique": True,
            "concurrently": False,
            "method": "btree",
            "with": {},
        }

    def plain_idx(name: str, cols: list[str]) -> dict:
        return {
            "name": name,
            "columns": [
                {"expression": c, "isExpression": False, "asc": True, "nulls": "last"}
                for c in cols
            ],
            "isUnique": False,
            "concurrently": False,
            "method": "btree",
            "with": {},
        }

    # standard_sets
    s["tables"]["public.standard_sets"] = {
        "name": "standard_sets",
        "schema": "",
        "columns": {
            "id": col("id", "uuid", primary_key=True, default="gen_random_uuid()"),
            "key": col("key", "text"),
            "name": col("name", "text"),
            "kind": col("kind", "standard_set_kind", type_schema="public"),
            "valid_from": col("valid_from", "date"),
            "valid_to": col("valid_to", "date"),
            "created_by": col("created_by", "uuid", not_null=False),
            "created_at": col("created_at", "timestamp with time zone", default="now()"),
            "updated_at": col("updated_at", "timestamp with time zone", default="now()"),
        },
        "indexes": {
            "standard_sets_key_valid_from_uniq": unique_idx(
                "standard_sets_key_valid_from_uniq", ["key", "valid_from"],
            ),
        },
        "foreignKeys": {
            "standard_sets_created_by_profiles_id_fk": fk(
                "standard_sets_created_by_profiles_id_fk",
                "standard_sets", ["created_by"], "profiles", ["id"], on_delete="restrict",
            ),
        },
        "compositePrimaryKeys": {},
        "uniqueConstraints": {},
        "policies": {},
        "checkConstraints": {
            "standard_sets_valid_range": {
                "name": "standard_sets_valid_range",
                "value": "\"standard_sets\".\"valid_to\" >= \"standard_sets\".\"valid_from\"",
            },
        },
        "isRLSEnabled": True,
    }

    # standard_set_levels
    s["tables"]["public.standard_set_levels"] = {
        "name": "standard_set_levels",
        "schema": "",
        "columns": {
            "id": col("id", "uuid", primary_key=True, default="gen_random_uuid()"),
            "standard_set_id": col("standard_set_id", "uuid"),
            "name": col("name", "text"),
            "display_order": col("display_order", "integer"),
            "created_at": col("created_at", "timestamp with time zone", default="now()"),
            "updated_at": col("updated_at", "timestamp with time zone", default="now()"),
        },
        "indexes": {
            "standard_set_levels_name_uniq": unique_idx(
                "standard_set_levels_name_uniq", ["standard_set_id", "name"],
            ),
            "standard_set_levels_order_uniq": unique_idx(
                "standard_set_levels_order_uniq", ["standard_set_id", "display_order"],
            ),
        },
        "foreignKeys": {
            "standard_set_levels_standard_set_id_standard_sets_id_fk": fk(
                "standard_set_levels_standard_set_id_standard_sets_id_fk",
                "standard_set_levels", ["standard_set_id"], "standard_sets", ["id"],
                on_delete="cascade",
            ),
        },
        "compositePrimaryKeys": {},
        "uniqueConstraints": {},
        "policies": {},
        "checkConstraints": {},
        "isRLSEnabled": True,
    }

    # standard_set_age_groups
    s["tables"]["public.standard_set_age_groups"] = {
        "name": "standard_set_age_groups",
        "schema": "",
        "columns": {
            "id": col("id", "uuid", primary_key=True, default="gen_random_uuid()"),
            "standard_set_id": col("standard_set_id", "uuid"),
            "key": col("key", "text"),
            "label": col("label", "text"),
            "min_age": col("min_age", "integer", not_null=False),
            "max_age": col("max_age", "integer", not_null=False),
            "display_order": col("display_order", "integer"),
            "created_at": col("created_at", "timestamp with time zone", default="now()"),
            "updated_at": col("updated_at", "timestamp with time zone", default="now()"),
        },
        "indexes": {
            "standard_set_age_groups_key_uniq": unique_idx(
                "standard_set_age_groups_key_uniq", ["standard_set_id", "key"],
            ),
        },
        "foreignKeys": {
            "standard_set_age_groups_standard_set_id_standard_sets_id_fk": fk(
                "standard_set_age_groups_standard_set_id_standard_sets_id_fk",
                "standard_set_age_groups", ["standard_set_id"], "standard_sets", ["id"],
                on_delete="cascade",
            ),
        },
        "compositePrimaryKeys": {},
        "uniqueConstraints": {},
        "policies": {},
        "checkConstraints": {},
        "isRLSEnabled": True,
    }

    # standard_cuts
    s["tables"]["public.standard_cuts"] = {
        "name": "standard_cuts",
        "schema": "",
        "columns": {
            "id": col("id", "uuid", primary_key=True, default="gen_random_uuid()"),
            "standard_set_id": col("standard_set_id", "uuid"),
            "standard_level_id": col("standard_level_id", "uuid"),
            "age_group_id": col("age_group_id", "uuid"),
            "event_distance": col("event_distance", "integer"),
            "event_stroke": col("event_stroke", "swim_stroke", type_schema="public"),
            "course": col("course", "course", type_schema="public"),
            "sex": col("sex", "sex", type_schema="public"),
            "cut_time_hundredths": col("cut_time_hundredths", "integer"),
            "created_by": col("created_by", "uuid", not_null=False),
            "created_at": col("created_at", "timestamp with time zone", default="now()"),
            "updated_at": col("updated_at", "timestamp with time zone", default="now()"),
        },
        "indexes": {
            "standard_cuts_uniq": unique_idx(
                "standard_cuts_uniq",
                [
                    "standard_set_id", "standard_level_id", "age_group_id",
                    "event_distance", "event_stroke", "course", "sex",
                ],
            ),
        },
        "foreignKeys": {
            "standard_cuts_standard_set_id_standard_sets_id_fk": fk(
                "standard_cuts_standard_set_id_standard_sets_id_fk",
                "standard_cuts", ["standard_set_id"], "standard_sets", ["id"],
                on_delete="cascade",
            ),
            "standard_cuts_standard_level_id_standard_set_levels_id_fk": fk(
                "standard_cuts_standard_level_id_standard_set_levels_id_fk",
                "standard_cuts", ["standard_level_id"], "standard_set_levels", ["id"],
                on_delete="restrict",
            ),
            "standard_cuts_age_group_id_standard_set_age_groups_id_fk": fk(
                "standard_cuts_age_group_id_standard_set_age_groups_id_fk",
                "standard_cuts", ["age_group_id"], "standard_set_age_groups", ["id"],
                on_delete="restrict",
            ),
            "standard_cuts_created_by_profiles_id_fk": fk(
                "standard_cuts_created_by_profiles_id_fk",
                "standard_cuts", ["created_by"], "profiles", ["id"], on_delete="restrict",
            ),
        },
        "compositePrimaryKeys": {},
        "uniqueConstraints": {},
        "policies": {},
        "checkConstraints": {
            "standard_cuts_time_positive": {
                "name": "standard_cuts_time_positive",
                "value": "\"standard_cuts\".\"cut_time_hundredths\" > 0",
            },
        },
        "isRLSEnabled": True,
    }

    # standard_cuts_audit
    s["tables"]["public.standard_cuts_audit"] = {
        "name": "standard_cuts_audit",
        "schema": "",
        "columns": {
            "id": col("id", "uuid", primary_key=True, default="gen_random_uuid()"),
            "standard_cut_id": col("standard_cut_id", "uuid"),
            "previous_cut_hundredths": col("previous_cut_hundredths", "integer"),
            "new_cut_hundredths": col("new_cut_hundredths", "integer"),
            "changed_by": col("changed_by", "uuid", not_null=False),
            "changed_at": col("changed_at", "timestamp with time zone", default="now()"),
            "reason": col("reason", "text", not_null=False),
        },
        "indexes": {},
        "foreignKeys": {
            "standard_cuts_audit_standard_cut_id_standard_cuts_id_fk": fk(
                "standard_cuts_audit_standard_cut_id_standard_cuts_id_fk",
                "standard_cuts_audit", ["standard_cut_id"], "standard_cuts", ["id"],
                on_delete="cascade",
            ),
            "standard_cuts_audit_changed_by_profiles_id_fk": fk(
                "standard_cuts_audit_changed_by_profiles_id_fk",
                "standard_cuts_audit", ["changed_by"], "profiles", ["id"], on_delete="restrict",
            ),
        },
        "compositePrimaryKeys": {},
        "uniqueConstraints": {},
        "policies": {},
        "checkConstraints": {},
        "isRLSEnabled": True,
    }

    # meet_entries
    s["tables"]["public.meet_entries"] = {
        "name": "meet_entries",
        "schema": "",
        "columns": {
            "id": col("id", "uuid", primary_key=True, default="gen_random_uuid()"),
            "meet_id": col("meet_id", "uuid"),
            "swimmer_id": col("swimmer_id", "uuid"),
            "created_by": col("created_by", "uuid"),
            "created_at": col("created_at", "timestamp with time zone", default="now()"),
            "updated_at": col("updated_at", "timestamp with time zone", default="now()"),
        },
        "indexes": {
            "meet_entries_meet_swimmer_uniq": unique_idx(
                "meet_entries_meet_swimmer_uniq", ["meet_id", "swimmer_id"],
            ),
            "meet_entries_meet_idx": plain_idx("meet_entries_meet_idx", ["meet_id"]),
        },
        "foreignKeys": {
            "meet_entries_meet_id_meets_id_fk": fk(
                "meet_entries_meet_id_meets_id_fk",
                "meet_entries", ["meet_id"], "meets", ["id"], on_delete="cascade",
            ),
            "meet_entries_swimmer_id_swimmers_id_fk": fk(
                "meet_entries_swimmer_id_swimmers_id_fk",
                "meet_entries", ["swimmer_id"], "swimmers", ["id"], on_delete="restrict",
            ),
            "meet_entries_created_by_profiles_id_fk": fk(
                "meet_entries_created_by_profiles_id_fk",
                "meet_entries", ["created_by"], "profiles", ["id"], on_delete="restrict",
            ),
        },
        "compositePrimaryKeys": {},
        "uniqueConstraints": {},
        "policies": {},
        "checkConstraints": {},
        "isRLSEnabled": True,
    }

    return s


def apply_0102(snap: dict) -> dict:
    """0102: data-only seed, no schema change."""
    return copy.deepcopy(snap)


def apply_0103(snap: dict) -> dict:
    """0103: meets rename meet_date → start_date, add end_date, add CHECK."""
    s = copy.deepcopy(snap)
    meets = s["tables"]["public.meets"]
    cols = meets["columns"]
    # Rename meet_date → start_date
    md = cols.pop("meet_date")
    md["name"] = "start_date"
    cols["start_date"] = md
    # Add end_date column
    cols["end_date"] = {
        "name": "end_date",
        "type": "date",
        "primaryKey": False,
        "notNull": True,
    }
    # Preserve column order: rebuild dict with same insertion order as schema.ts
    # Order in Drizzle schema: id, name, start_date, end_date, course, created_by, created_at, updated_at
    ordered = {}
    for k in ("id", "name", "start_date", "end_date", "course", "created_by", "created_at", "updated_at"):
        ordered[k] = cols[k]
    meets["columns"] = ordered
    # CHECK constraint
    meets["checkConstraints"]["meets_end_date_after_start"] = {
        "name": "meets_end_date_after_start",
        "value": "\"meets\".\"end_date\" >= \"meets\".\"start_date\"",
    }
    return s


def apply_0104(snap: dict) -> dict:
    """0104: meet_swims nullable time_hundredths + is_dq + CHECK."""
    s = copy.deepcopy(snap)
    ms = s["tables"]["public.meet_swims"]
    cols = ms["columns"]
    cols["time_hundredths"]["notNull"] = False
    cols["is_dq"] = {
        "name": "is_dq",
        "type": "boolean",
        "primaryKey": False,
        "notNull": True,
        "default": False,
    }
    # Column order in schema.ts: id, swimmer_id, meet_id, swim_type,
    # event_distance, event_stroke, course, swum_on, time_hundredths, is_dq,
    # created_by, created_at, updated_at
    order = [
        "id", "swimmer_id", "meet_id", "swim_type",
        "event_distance", "event_stroke", "course", "swum_on",
        "time_hundredths", "is_dq",
        "created_by", "created_at", "updated_at",
    ]
    ms["columns"] = {k: cols[k] for k in order}
    ms["checkConstraints"]["meet_swims_dq_or_time_required"] = {
        "name": "meet_swims_dq_or_time_required",
        "value": "\"meet_swims\".\"is_dq\" = true OR \"meet_swims\".\"time_hundredths\" IS NOT NULL",
    }
    return s


def set_meta(snap: dict, prev_id: str) -> dict:
    """Give each snapshot a fresh uuid and point prevId at the previous snapshot."""
    snap["id"] = str(uuid.uuid4())
    snap["prevId"] = prev_id
    return snap


def main() -> int:
    base = load(100)
    base_id = base["id"]

    s101 = apply_0101(base)
    s101 = set_meta(s101, base_id)
    dump(101, s101)

    s102 = apply_0102(s101)
    s102 = set_meta(s102, s101["id"])
    dump(102, s102)

    s103 = apply_0103(s102)
    s103 = set_meta(s103, s102["id"])
    dump(103, s103)

    s104 = apply_0104(s103)
    s104 = set_meta(s104, s103["id"])
    dump(104, s104)

    print("Patched snapshots 0101..0104 (prev=0100)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
