"""Idempotent additive MySQL migration runner for SignConnect AI."""

import json
import sys
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parent.parent.parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from backend.config import Config  # noqa: E402
from backend.database.db import get_db_connection, init_database  # noqa: E402


MIGRATIONS_DIR = Path(__file__).resolve().parent / "migrations"


def run_additive_migrations():
    """Apply all additive SQL migrations safely without altering existing user rows."""
    init_database()

    migration_files = sorted(MIGRATIONS_DIR.glob("*.sql"))

    conn = get_db_connection(use_database=True)
    try:
        with conn.cursor() as cursor:
            for mf in migration_files:
                sql_text = mf.read_text(encoding="utf-8")
                statements = [stmt.strip() for stmt in sql_text.split(";") if stmt.strip()]
                for stmt in statements:
                    cursor.execute(stmt)
        conn.commit()

        with conn.cursor() as cursor:
            cursor.execute("SHOW TABLES")
            raw_tables = cursor.fetchall()
            table_names = [list(r.values())[0] if isinstance(r, dict) else r[0] for r in raw_tables]
            counts = {}
            for table_name in sorted(table_names):
                cursor.execute(f"SELECT COUNT(*) AS cnt FROM `{table_name}`")
                row = cursor.fetchone()
                counts[table_name] = int(row["cnt"] if isinstance(row, dict) else row[0])

        return {
            "success": True,
            "database": Config.DB_NAME,
            "tables": sorted(table_names),
            "record_counts": counts,
        }
    finally:
        conn.close()


if __name__ == "__main__":
    print(json.dumps(run_additive_migrations(), indent=2))
