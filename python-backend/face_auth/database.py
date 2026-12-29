"""SQLite3 storage for enrolled face profiles.

Each profile stores ``id``, ``name``, ``age`` and a facial embedding vector
serialised with :mod:`json`. Only the Python standard library is used.
"""

from __future__ import annotations

import json
import os
import sqlite3
from typing import Any, Dict, List, Optional

DB_PATH = os.environ.get("FACE_AUTH_DB_PATH", "face_auth.db")


def get_connection(db_path: str = DB_PATH) -> sqlite3.Connection:
    conn = sqlite3.connect(db_path)
    conn.row_factory = sqlite3.Row
    return conn


def init_db(db_path: str = DB_PATH) -> None:
    """Create the ``users`` table if it does not already exist."""
    conn = get_connection(db_path)
    try:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                age INTEGER NOT NULL,
                embedding TEXT NOT NULL
            )
            """
        )
        conn.commit()
    finally:
        conn.close()


def save_user(
    name: str,
    age: int,
    embedding: List[float],
    db_path: str = DB_PATH,
) -> int:
    """Insert a new enrolled profile and return its database id."""
    conn = get_connection(db_path)
    try:
        cur = conn.execute(
            "INSERT INTO users (name, age, embedding) VALUES (?, ?, ?)",
            (name, int(age), json.dumps([float(x) for x in embedding])),
        )
        conn.commit()
        return int(cur.lastrowid)
    finally:
        conn.close()


def get_all_users(db_path: str = DB_PATH) -> List[Dict[str, Any]]:
    """Return every enrolled profile with its embedding deserialised to a list."""
    conn = get_connection(db_path)
    try:
        rows = conn.execute(
            "SELECT id, name, age, embedding FROM users ORDER BY id"
        ).fetchall()
        users: List[Dict[str, Any]] = []
        for row in rows:
            users.append(
                {
                    "id": row["id"],
                    "name": row["name"],
                    "age": row["age"],
                    "embedding": json.loads(row["embedding"]),
                }
            )
        return users
    finally:
        conn.close()


def get_user_by_id(
    user_id: int,
    db_path: str = DB_PATH,
) -> Optional[Dict[str, Any]]:
    """Fetch a single profile by id, or ``None`` when it does not exist."""
    conn = get_connection(db_path)
    try:
        row = conn.execute(
            "SELECT id, name, age, embedding FROM users WHERE id = ?",
            (user_id,),
        ).fetchone()
        if row is None:
            return None
        return {
            "id": row["id"],
            "name": row["name"],
            "age": row["age"],
            "embedding": json.loads(row["embedding"]),
        }
    finally:
        conn.close()


def delete_user(user_id: int, db_path: str = DB_PATH) -> bool:
    """Delete a profile by id. Returns ``True`` when a row was removed."""
    conn = get_connection(db_path)
    try:
        cur = conn.execute("DELETE FROM users WHERE id = ?", (user_id,))
        conn.commit()
        return cur.rowcount > 0
    finally:
        conn.close()
