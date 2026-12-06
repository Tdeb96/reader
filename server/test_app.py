import os
os.environ["READER_NO_AUTOAPP"] = "1"
from fastapi.testclient import TestClient  # noqa: E402
from app import Library, create_app  # noqa: E402

J = {"content-type": "application/json"}
BOOK = {"title": "T", "author": "A", "wordCount": 10, "chapters": [{"index": 0, "title": "C", "wordCount": 10, "wordOffset": 0, "text": "w " * 10}]}


def client(tmp_path):
    return TestClient(create_app(Library(tmp_path / "r.db")))


def test_add_list_get_and_dedupe(tmp_path):
    c = client(tmp_path)
    bid = c.post("/api/books", json=BOOK, headers=J).json()["id"]
    assert c.post("/api/books", json=BOOK, headers=J).json()["id"] == bid
    assert [b["title"] for b in c.get("/api/books").json()] == ["T"]
    assert c.get(f"/api/books/{bid}").json()["chapters"][0]["text"].startswith("w")


def test_progress_last_write_wins(tmp_path):
    c = client(tmp_path)
    bid = c.post("/api/books", json=BOOK, headers=J).json()["id"]
    assert c.put(f"/api/books/{bid}/progress", json={"progressChapter": 0, "progressWord": 5, "progressAt": 200}, headers=J).json()["updated"]
    assert not c.put(f"/api/books/{bid}/progress", json={"progressChapter": 0, "progressWord": 2, "progressAt": 100}, headers=J).json()["updated"]
    assert c.get("/api/books").json()[0]["progressWord"] == 5


def test_bloc_import_and_delete(tmp_path):
    c = client(tmp_path)
    r = c.post("/api/import", json={"format": "reader-books", "books": [{**BOOK, "progressChapter": 0, "progressWord": 3}]}, headers=J).json()
    assert r["imported"] == 1
    assert c.get("/api/books").json()[0]["progressWord"] == 3
    c.delete(f"/api/books/{r['ids'][0]}", headers=J)
    assert c.get("/api/books").json() == []


def test_cross_site_and_form_posts_refused(tmp_path):
    c = client(tmp_path)
    assert c.post("/api/books", json=BOOK, headers={**J, "origin": "https://evil.com"}).status_code == 403
    assert c.post("/api/books", data="x", headers={"content-type": "text/plain"}).status_code == 403
