"""Bounded, read-only SQLite access to a trusted project database."""
import json
import math
from pathlib import Path
import re
import sqlite3
import sys
import time

FUNCTIONS = frozenset("abs avg coalesce count date datetime group_concat ifnull instr julianday "
                      "length lower ltrim max min nullif quote replace round rtrim strftime substr "
                      "substring sum time total trim typeof unixepoch upper like glob".split())


def authorize(action, one, two, database, origin):
    if action == sqlite3.SQLITE_SELECT:
        return sqlite3.SQLITE_OK
    if action == sqlite3.SQLITE_READ and database in ("main", None):
        return sqlite3.SQLITE_OK
    if action == sqlite3.SQLITE_FUNCTION and two in FUNCTIONS:
        return sqlite3.SQLITE_OK
    return sqlite3.SQLITE_DENY


def database_path(raw):
    if not isinstance(raw, str) or not re.search(r"\.(?:db|sqlite|sqlite3)\Z", raw, re.I):
        raise ValueError("Expected a project SQLite file")
    path = Path.cwd().resolve()
    for part in raw.split("/"):
        if (part.lower() in ("", ".", "..", ".git", ".rpi", ".deploy", "node_modules", "target")
                or part.lower().startswith(".env") or part.endswith((" ", "."))
                or re.search(r"[:\\\x00-\x1f\x7f]", part)):
            raise ValueError("Invalid path")
        path /= part
        if path.is_symlink():
            raise ValueError("Links are not supported")
    if not path.is_file() or not path.resolve().is_relative_to(Path.cwd().resolve()):
        raise ValueError("Database is not a regular project file")
    for suffix in ("-wal", "-journal", "-shm"):
        if Path(str(path) + suffix).is_symlink():
            raise ValueError("Linked sidecar file")
    return path


def cell(value):
    if isinstance(value, bytes):
        return {"blobBytes": len(value)}
    if isinstance(value, str) and len(value) > 512:
        return {"excerpt": value[:512], "truncated": True}
    if type(value) is int and abs(value) > 9007199254740991:
        return {"integer": str(value)}
    return value


def result(cur, limit, budget=24000):
    data = {"columns": [c[0] for c in cur.description], "rows": [], "truncated": False}
    remaining = budget - len(json.dumps(data).encode())
    if remaining < 0:
        raise ValueError("Column names exceed the output limit")
    for row in cur:
        if len(data["rows"]) == limit:
            data["truncated"] = True
            break
        entry = list(map(cell, row))
        remaining -= len(json.dumps(entry, allow_nan=False).encode()) + 2
        if remaining < 0:
            data["truncated"] = True
            break
        data["rows"].append(entry)
    return data


def describe(conn, table):
    # Only fixed, parameterized metadata queries may use table-valued PRAGMAs.
    record = conn.execute("SELECT sql FROM main.sqlite_schema WHERE type='table' AND name=?",
                          (table,)).fetchone()
    if not record or not record[0] or re.match(r"CREATE\s+VIRTUAL\b", record[0], re.I):
        raise ValueError("Select an existing ordinary table using its exact name")
    fields = result(conn.execute('SELECT cid,name,type,"notnull",dflt_value,pk,hidden '
                                 "FROM pragma_table_xinfo(?, 'main') ORDER BY cid", (table,)), 100, 10000)
    indexes = result(conn.execute('SELECT i.name,i."unique",i.origin,i.partial,x.seqno,x.name AS column_name,'
                                  'x.cid,x."desc",x.coll FROM pragma_index_list(?, \'main\') i '
                                  "JOIN pragma_index_xinfo(i.name, 'main') x WHERE x.key=1 "
                                  "ORDER BY i.seq,x.seqno", (table,)), 100, 7000)
    references = result(conn.execute('SELECT id,seq,"table","from","to",on_update,on_delete '
                                     "FROM pragma_foreign_key_list(?, 'main') ORDER BY id,seq", (table,)), 100, 6500)
    return {"fields": fields, "indexes": indexes, "foreignKeys": references,
            "truncated": any(d["truncated"] for d in (fields, indexes, references))}


def query(req):
    if not isinstance(req, dict):
        raise ValueError("Expected object")
    path = database_path(req.get("path"))
    mode = req.get("mode")
    params = []
    if mode == "schema" and set(req) == {"mode", "path"}:
        sql = "SELECT name, type, sql FROM sqlite_schema WHERE type IN ('table','view') ORDER BY name"
        limit = 100
    elif mode == "table" and set(req) == {"mode", "path", "table"}:
        table = req["table"]
        if (not isinstance(table, str) or not table.strip() or len(table.encode()) > 256
                or re.search(r"[\x00-\x1f\x7f]", table)):
            raise ValueError("Invalid table name")
    elif mode in ("query", "plan") and set(req) - {"params"} == {"mode", "path", "sql", "limit"}:
        sql, limit = req["sql"], req["limit"]
        if not isinstance(sql, str) or not re.match(r"^(select|with)\b", sql, re.I):
            raise ValueError("Expected SELECT or WITH")
        if type(limit) is not int or not 1 <= limit <= 100:
            raise ValueError("Invalid row limit")
        params = req.get("params", [])
        if not isinstance(params, list) or len(params) > 32:
            raise ValueError("Expected a list of at most 32 parameters")
        for value in params:
            if (isinstance(value, (dict, list)) or
                    (isinstance(value, (int, float)) and
                     (abs(value) > 9007199254740991 or not math.isfinite(value)))):
                raise ValueError("Invalid parameter value")
        if mode == "plan":
            sql = "EXPLAIN QUERY PLAN " + sql
    else:
        raise ValueError("Unsupported operation")
    conn = sqlite3.connect(path.as_uri() + "?mode=ro", uri=True, timeout=1)
    try:
        conn.execute("PRAGMA query_only=ON")
        conn.execute("PRAGMA trusted_schema=OFF")
        conn.execute("PRAGMA temp_store=MEMORY")
        conn.setlimit(sqlite3.SQLITE_LIMIT_LENGTH, 1024 * 1024)
        conn.setlimit(sqlite3.SQLITE_LIMIT_SQL_LENGTH, 4096)
        conn.setlimit(sqlite3.SQLITE_LIMIT_COLUMN, 64)
        conn.setlimit(sqlite3.SQLITE_LIMIT_ATTACHED, 0)
        conn.setlimit(sqlite3.SQLITE_LIMIT_VARIABLE_NUMBER, 32)
        end = time.monotonic() + 3
        conn.set_progress_handler(lambda: int(time.monotonic() > end), 1000)
        conn.execute("BEGIN")
        if mode == "table":
            return describe(conn, table)
        conn.set_authorizer(authorize)
        return result(conn.execute(sql, params), limit)
    finally:
        conn.close()


if __name__ == "__main__":
    try:
        payload = sys.stdin.buffer.read(4097)
        if len(payload) > 4096:
            raise ValueError("Request too large")
        print(json.dumps(query(json.loads(payload)), ensure_ascii=False, allow_nan=False))
    except (OSError, ValueError, sqlite3.Error, RecursionError) as exc:
        print(json.dumps({"error": str(exc)[:200]}), file=sys.stderr)
        sys.exit(1)
