"""Reader backend: the shared library (books, their text, reading positions) and the built app.

Every device keeps a working copy in its browser (IndexedDB) and syncs with this. Positions are
last-write-wins on the client's timestamp, so reading on the phone and then the Mac continues where
you were. Served on 127.0.0.1; Tailscale Serve maps it to https://<tailnet host>/reader/ (prefix stripped).
"""
from __future__ import annotations

import json
import os
import sqlite3
import threading
import time
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / "dist"
DB_PATH = Path(os.environ.get("READER_DB", ROOT / "data" / "reader.db"))
ALLOWED = {"localhost", "127.0.0.1", "testserver", *filter(None, os.environ.get("READER_ALLOWED_HOSTS", "").split(","))}

SCHEMA = """
CREATE TABLE IF NOT EXISTS books (
  id INTEGER PRIMARY KEY, title TEXT NOT NULL, author TEXT, added_at INTEGER, last_opened_at INTEGER,
  word_count INTEGER, chapter_count INTEGER, progress_chapter INTEGER DEFAULT 0, progress_word INTEGER DEFAULT 0,
  progress_at INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS chapters (
  book_id INTEGER REFERENCES books(id) ON DELETE CASCADE, idx INTEGER, title TEXT, word_count INTEGER,
  word_offset INTEGER, text TEXT, PRIMARY KEY (book_id, idx)
);
"""
BOOK_COLS = ("id", "title", "author", "added_at", "last_opened_at", "word_count", "chapter_count",
             "progress_chapter", "progress_word", "progress_at")


def camel(row: sqlite3.Row) -> dict:
    keys = {"added_at": "addedAt", "last_opened_at": "lastOpenedAt", "word_count": "wordCount",
            "chapter_count": "chapterCount", "progress_chapter": "progressChapter",
            "progress_word": "progressWord", "progress_at": "progressAt"}
    return {keys.get(k, k): row[k] for k in row.keys()}


class Library:
    def __init__(self, path: Path):
        path.parent.mkdir(parents=True, exist_ok=True)
        self.conn = sqlite3.connect(path, check_same_thread=False, isolation_level=None)
        self.conn.row_factory = sqlite3.Row
        self.conn.execute("PRAGMA journal_mode=WAL")
        self.conn.execute("PRAGMA foreign_keys=ON")
        self.conn.executescript(SCHEMA)
        self.lock = threading.Lock()

    def list(self) -> list[dict]:
        with self.lock:
            rows = self.conn.execute(f"SELECT {','.join(BOOK_COLS)} FROM books ORDER BY COALESCE(last_opened_at, 0) DESC, added_at DESC").fetchall()
        return [camel(r) for r in rows]

    def get(self, book_id: int) -> dict:
        with self.lock:
            b = self.conn.execute(f"SELECT {','.join(BOOK_COLS)} FROM books WHERE id=?", (book_id,)).fetchone()
            if not b:
                raise HTTPException(404, "no such book")
            chs = self.conn.execute("SELECT idx, title, word_count, word_offset, text FROM chapters WHERE book_id=? ORDER BY idx",
                                    (book_id,)).fetchall()
        out = camel(b)
        out["chapters"] = [{"index": c["idx"], "title": c["title"], "wordCount": c["word_count"],
                            "wordOffset": c["word_offset"], "text": c["text"]} for c in chs]
        return out

    def add(self, book: dict) -> int:
        chapters = book.get("chapters") or []
        if not book.get("title") or not chapters:
            raise HTTPException(400, "a book needs a title and chapters")
        now = int(time.time() * 1000)
        with self.lock:
            # Same title + same length = the same book (re-import, or the same book from two devices)
            dup = self.conn.execute("SELECT id FROM books WHERE title=? AND word_count=?",
                                    (book["title"], book.get("wordCount"))).fetchone()
            if dup:
                return dup["id"]
            cur = self.conn.execute(
                "INSERT INTO books (title, author, added_at, last_opened_at, word_count, chapter_count, progress_chapter, progress_word, progress_at) "
                "VALUES (?,?,?,?,?,?,?,?,?)",
                (str(book["title"])[:500], (book.get("author") or None), book.get("addedAt") or now, book.get("lastOpenedAt"),
                 int(book.get("wordCount") or sum(c.get("wordCount") or 0 for c in chapters)), len(chapters),
                 int(book.get("progressChapter") or 0), int(book.get("progressWord") or 0), int(book.get("progressAt") or 0)))
            bid = cur.lastrowid
            self.conn.executemany(
                "INSERT INTO chapters (book_id, idx, title, word_count, word_offset, text) VALUES (?,?,?,?,?,?)",
                [(bid, int(c["index"]), str(c.get("title") or "")[:500], int(c.get("wordCount") or 0),
                  int(c.get("wordOffset") or 0), str(c.get("text") or "")) for c in chapters])
        return bid

    def progress(self, book_id: int, chapter: int, word: int, at: int, opened: int | None) -> dict:
        with self.lock:
            cur = self.conn.execute(
                "UPDATE books SET progress_chapter=?, progress_word=?, progress_at=?, last_opened_at=COALESCE(?, last_opened_at) "
                "WHERE id=? AND progress_at < ?", (chapter, word, at, opened, book_id, at))
            if not cur.rowcount and not self.conn.execute("SELECT 1 FROM books WHERE id=?", (book_id,)).fetchone():
                raise HTTPException(404, "no such book")
        return {"updated": bool(cur.rowcount)}

    def delete(self, book_id: int) -> None:
        with self.lock:
            self.conn.execute("DELETE FROM books WHERE id=?", (book_id,))


def create_app(lib: Library | None = None) -> FastAPI:
    lib = lib or Library(DB_PATH)
    app = FastAPI(title="reader", docs_url=None, redoc_url=None, openapi_url=None)

    @app.middleware("http")
    async def guard(request: Request, call_next):
        host = request.headers.get("host", "").rsplit(":", 1)[0]
        if host not in ALLOWED:
            return JSONResponse({"detail": "host not allowed"}, 403)
        if request.method not in ("GET", "HEAD"):
            # changes only from this app: same origin, JSON (other sites can't send JSON without CORS)
            origin = request.headers.get("origin", "")
            if (origin and origin.split("://", 1)[-1].rsplit(":", 1)[0] != host) \
                    or "application/json" not in request.headers.get("content-type", ""):
                return JSONResponse({"detail": "cross-site request refused"}, 403)
        return await call_next(request)

    @app.get("/api/books")
    def books():
        return lib.list()

    @app.get("/api/books/{book_id}")
    def book(book_id: int):
        return lib.get(book_id)

    @app.post("/api/books")
    async def add(request: Request):
        return {"id": lib.add(await request.json())}

    @app.post("/api/import")
    async def import_bloc(request: Request):
        """Bloc's "Export books for Reader" file: {format: 'reader-books', books: [...]}"""
        data = await request.json()
        if data.get("format") != "reader-books":
            raise HTTPException(400, "not a Bloc books export")
        ids = []
        for b in data.get("books") or []:
            b.setdefault("progressAt", int(time.time() * 1000) if (b.get("progressChapter") or b.get("progressWord")) else 0)
            ids.append(lib.add(b))
        return {"imported": len(ids), "ids": ids}

    @app.put("/api/books/{book_id}/progress")
    async def progress(book_id: int, request: Request):
        p = await request.json()
        return lib.progress(book_id, int(p["progressChapter"]), int(p["progressWord"]), int(p["progressAt"]),
                            int(p["lastOpenedAt"]) if p.get("lastOpenedAt") else None)

    @app.delete("/api/books/{book_id}")
    def delete(book_id: int):
        lib.delete(book_id)
        return {"deleted": book_id}

    @app.get("/")
    def index():
        return FileResponse(DIST / "index.html", headers={"Cache-Control": "no-cache"})

    if DIST.exists():
        app.mount("/", StaticFiles(directory=DIST), name="app")
    return app


app = create_app() if os.environ.get("READER_NO_AUTOAPP") != "1" else None
