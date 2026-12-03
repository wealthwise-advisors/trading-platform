"""connect() sets a database file up once per process, not on every request (audit, 2026-12-03)."""

from db import connection
from db.users import create_user


def test_schema_runs_once_per_file_and_again_for_a_new_file(tmp_path, monkeypatch):
    calls = []
    real = connection._init
    monkeypatch.setattr(connection, "_init", lambda conn, path=None: (calls.append(path), real(conn, path)))
    db = tmp_path / "a.db"
    connection.connect(db).close()                  # new file, no account: set up
    connection.connect(db).close()                  # still no account: ownerless rows may wait, so again
    create_user("someone", "!", has_password=False, db=db)
    connection.connect(db).close()                  # first look with an account: set up, marked ready
    n = len(calls)
    connection.connect(db).close()
    connection.connect(db).close()
    assert len(calls) == n                          # has an account and was set up: skipped
    db.unlink(missing_ok=True)
    for extra in ("-wal", "-shm"):
        (tmp_path / f"a.db{extra}").unlink(missing_ok=True)
    conn = connection.connect(db)                   # deleted and made again: set up again
    assert conn.execute("SELECT name FROM sqlite_master WHERE name = 'users'").fetchone()
    conn.close()
