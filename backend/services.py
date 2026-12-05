"""Business logic: users, sessions, projects and stored models. No web framework in here."""
import json
import re
import sqlite3
import uuid
from datetime import datetime, timedelta, timezone

import db
from security import DUMMY_HASH, hash_password, hash_token, new_token, verify_password

SESSION_DAYS = 30
MAX_PROJECT_BYTES = 5 * 1024 * 1024
MAX_THUMBNAIL_CHARS = 300_000
MAX_MODEL_BYTES = 60 * 1024 * 1024
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
MODEL_ID_RE = re.compile(r"^[0-9a-f]{32}$")


class ApiError(Exception):
    def __init__(self, status: int, detail: str):
        super().__init__(detail)
        self.status = status
        self.detail = detail


def _now() -> datetime:
    return datetime.now(timezone.utc)


def now_iso(dt: datetime | None = None) -> str:
    return (dt or _now()).isoformat(timespec="seconds").replace("+00:00", "Z")


# ---------------------------------------------------------------- users
def user_public(row) -> dict:
    return {"id": row["id"], "email": row["email"], "name": row["name"], "created_at": row["created_at"]}


def create_user(conn: sqlite3.Connection, email: str, name: str, password: str) -> dict:
    email = email.strip().lower()
    name = name.strip()
    if not EMAIL_RE.match(email):
        raise ApiError(422, "Enter a valid e-mail address")
    if not 1 <= len(name) <= 60:
        raise ApiError(422, "Name must be 1 to 60 characters")
    if not 8 <= len(password) <= 128:
        raise ApiError(422, "Password must be 8 to 128 characters")
    if conn.execute("SELECT 1 FROM users WHERE email = ?", (email,)).fetchone():
        raise ApiError(409, "An account with this e-mail already exists")
    cur = conn.execute(
        "INSERT INTO users (email, name, password_hash, created_at) VALUES (?, ?, ?, ?)",
        (email, name, hash_password(password), now_iso()),
    )
    return user_public(conn.execute("SELECT * FROM users WHERE id = ?", (cur.lastrowid,)).fetchone())


def authenticate(conn: sqlite3.Connection, email: str, password: str) -> dict:
    row = conn.execute("SELECT * FROM users WHERE email = ?", (email.strip().lower(),)).fetchone()
    ok = verify_password(password, row["password_hash"] if row else DUMMY_HASH)
    if not row or not ok:
        raise ApiError(401, "Incorrect e-mail or password")
    return user_public(row)


def create_session(conn: sqlite3.Connection, user_id: int) -> str:
    conn.execute("DELETE FROM sessions WHERE expires_at < ?", (now_iso(),))
    token = new_token()
    conn.execute(
        "INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)",
        (hash_token(token), user_id, now_iso(), now_iso(_now() + timedelta(days=SESSION_DAYS))),
    )
    return token


def user_from_token(conn: sqlite3.Connection, token: str) -> dict | None:
    row = conn.execute(
        "SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id "
        "WHERE s.token_hash = ? AND s.expires_at > ?",
        (hash_token(token), now_iso()),
    ).fetchone()
    return user_public(row) if row else None


def end_session(conn: sqlite3.Connection, token: str) -> None:
    conn.execute("DELETE FROM sessions WHERE token_hash = ?", (hash_token(token),))


def rename_user(conn: sqlite3.Connection, user_id: int, name: str) -> dict:
    name = name.strip()
    if not 1 <= len(name) <= 60:
        raise ApiError(422, "Name must be 1 to 60 characters")
    conn.execute("UPDATE users SET name = ? WHERE id = ?", (name, user_id))
    return user_public(conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone())


def user_stats(conn: sqlite3.Connection, user_id: int) -> dict:
    projects = conn.execute("SELECT COUNT(*) FROM projects WHERE user_id = ?", (user_id,)).fetchone()[0]
    models = conn.execute("SELECT COUNT(*), COALESCE(SUM(size), 0) FROM models WHERE user_id = ?", (user_id,)).fetchone()
    return {"projects": projects, "models": models[0], "model_bytes": models[1]}


# ---------------------------------------------------------------- projects
def _clean_name(name: str) -> str:
    name = (name or "").strip()
    if not 1 <= len(name) <= 100:
        raise ApiError(422, "Project name must be 1 to 100 characters")
    return name


def _dump_data(data: dict) -> str:
    if not isinstance(data, dict):
        raise ApiError(422, "Project data must be an object")
    text = json.dumps(data, separators=(",", ":"))
    if len(text.encode()) > MAX_PROJECT_BYTES:
        raise ApiError(413, "Project is too large")
    return text


def _clean_thumbnail(thumb: str | None) -> str | None:
    if thumb is None:
        return None
    if not thumb.startswith("data:image/") or len(thumb) > MAX_THUMBNAIL_CHARS:
        raise ApiError(422, "Invalid thumbnail")
    return thumb


def project_summary(row) -> dict:
    return {
        "id": row["id"], "name": row["name"], "thumbnail": row["thumbnail"],
        "created_at": row["created_at"], "updated_at": row["updated_at"],
    }


def list_projects(conn, user_id: int) -> list[dict]:
    rows = conn.execute(
        "SELECT id, name, thumbnail, created_at, updated_at FROM projects "
        "WHERE user_id = ? ORDER BY updated_at DESC, id DESC", (user_id,),
    ).fetchall()
    return [project_summary(r) for r in rows]


def _owned_project(conn, user_id: int, project_id: int):
    # Always filtered by user_id: another user's project looks exactly like a missing one
    row = conn.execute("SELECT * FROM projects WHERE id = ? AND user_id = ?", (project_id, user_id)).fetchone()
    if not row:
        raise ApiError(404, "Project not found")
    return row


def get_project(conn, user_id: int, project_id: int) -> dict:
    row = _owned_project(conn, user_id, project_id)
    return {**project_summary(row), "data": json.loads(row["data"])}


def create_project(conn, user_id: int, name: str, data: dict, thumbnail: str | None = None) -> dict:
    now = now_iso()
    cur = conn.execute(
        "INSERT INTO projects (user_id, name, data, thumbnail, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
        (user_id, _clean_name(name), _dump_data(data), _clean_thumbnail(thumbnail), now, now),
    )
    return get_project(conn, user_id, cur.lastrowid)


def update_project(conn, user_id: int, project_id: int, name=None, data=None, thumbnail=None) -> dict:
    row = _owned_project(conn, user_id, project_id)
    conn.execute(
        "UPDATE projects SET name = ?, data = ?, thumbnail = ?, updated_at = ? WHERE id = ? AND user_id = ?",
        (
            _clean_name(name) if name is not None else row["name"],
            _dump_data(data) if data is not None else row["data"],
            _clean_thumbnail(thumbnail) if thumbnail is not None else row["thumbnail"],
            now_iso(), project_id, user_id,
        ),
    )
    return get_project(conn, user_id, project_id)


def duplicate_project(conn, user_id: int, project_id: int) -> dict:
    row = _owned_project(conn, user_id, project_id)
    now = now_iso()
    cur = conn.execute(
        "INSERT INTO projects (user_id, name, data, thumbnail, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
        (user_id, f"{row['name'][:92]} (copy)", row["data"], row["thumbnail"], now, now),
    )
    return get_project(conn, user_id, cur.lastrowid)


def delete_project(conn, user_id: int, project_id: int) -> None:
    _owned_project(conn, user_id, project_id)
    conn.execute("DELETE FROM projects WHERE id = ? AND user_id = ?", (project_id, user_id))


# ---------------------------------------------------------------- stored models
def model_url(model_id: str) -> str:
    return f"/storage/models/{model_id}.glb"


def validate_glb(content: bytes) -> None:
    """A binary glTF starts with 'glTF', version 2, and its header holds the exact file length."""
    if len(content) < 20 or content[:4] != b"glTF":
        raise ApiError(400, "Not a GLB file (export your model as binary glTF, .glb)")
    if int.from_bytes(content[4:8], "little") != 2:
        raise ApiError(400, "Only glTF 2.0 GLB files are supported")
    if int.from_bytes(content[8:12], "little") != len(content):
        raise ApiError(400, "The GLB file is incomplete or corrupted")


def model_row_public(row) -> dict:
    return {
        "id": row["id"], "url": model_url(row["id"]), "label": row["label"],
        "kind": row["kind"], "size": row["size"], "created_at": row["created_at"],
    }


def save_model(conn, user_id: int, label: str, kind: str, content: bytes) -> dict:
    if len(content) > MAX_MODEL_BYTES:
        raise ApiError(413, f"Model is larger than {MAX_MODEL_BYTES // (1024 * 1024)} MB")
    validate_glb(content)
    if kind not in ("uploaded", "generated"):
        raise ApiError(422, "kind must be 'uploaded' or 'generated'")
    label = (label or "Model").strip()[:80] or "Model"
    model_id = uuid.uuid4().hex  # unique, unguessable file name
    db.MODELS_DIR.mkdir(parents=True, exist_ok=True)
    (db.MODELS_DIR / f"{model_id}.glb").write_bytes(content)
    try:
        conn.execute(
            "INSERT INTO models (id, user_id, label, kind, size, created_at) VALUES (?, ?, ?, ?, ?, ?)",
            (model_id, user_id, label, kind, len(content), now_iso()),
        )
    except Exception:
        (db.MODELS_DIR / f"{model_id}.glb").unlink(missing_ok=True)
        raise
    return model_row_public(conn.execute("SELECT * FROM models WHERE id = ?", (model_id,)).fetchone())


def list_models(conn, user_id: int) -> list[dict]:
    rows = conn.execute("SELECT * FROM models WHERE user_id = ? ORDER BY created_at DESC", (user_id,)).fetchall()
    return [model_row_public(r) for r in rows]


def _project_texts(conn, user_id: int) -> list[str]:
    return [r["data"] for r in conn.execute("SELECT data FROM projects WHERE user_id = ?", (user_id,))]


def model_usage(conn, user_id: int, model_id: str) -> int:
    url = model_url(model_id)
    return sum(1 for text in _project_texts(conn, user_id) if url in text)


def _remove_model(conn, model_id: str) -> int:
    path = db.MODELS_DIR / f"{model_id}.glb"
    size = path.stat().st_size if path.exists() else 0
    path.unlink(missing_ok=True)
    conn.execute("DELETE FROM models WHERE id = ?", (model_id,))
    return size


def delete_model(conn, user_id: int, model_id: str, force: bool = False) -> None:
    if not MODEL_ID_RE.match(model_id):
        raise ApiError(404, "Model not found")
    row = conn.execute("SELECT id FROM models WHERE id = ? AND user_id = ?", (model_id, user_id)).fetchone()
    if not row:
        raise ApiError(404, "Model not found")
    used = model_usage(conn, user_id, model_id)
    if used and not force:
        raise ApiError(409, f"This model is used in {used} saved project(s). Deleting it will leave a red placeholder there.")
    _remove_model(conn, model_id)


def cleanup_models(conn, user_id: int, min_age_seconds: int = 600) -> dict:
    """Delete this user's models that no saved project references. Recent uploads are kept
    so a model added to a project that has not been saved yet is not removed."""
    cutoff = now_iso(_now() - timedelta(seconds=min_age_seconds))
    blob = "\n".join(_project_texts(conn, user_id))
    removed = freed = 0
    for row in conn.execute("SELECT id FROM models WHERE user_id = ? AND created_at < ?", (user_id, cutoff)).fetchall():
        if model_url(row["id"]) not in blob:
            freed += _remove_model(conn, row["id"])
            removed += 1
    return {"removed": removed, "freed_bytes": freed}


def model_file(filename: str):
    """Path of a stored model, or None. Only exact '<32 hex>.glb' names are accepted (no path tricks)."""
    if not filename.endswith(".glb") or not MODEL_ID_RE.match(filename[:-4]):
        return None
    path = db.MODELS_DIR / filename
    return path if path.is_file() else None
