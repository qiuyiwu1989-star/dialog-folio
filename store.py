"""One versioned notebook per discussion. All writes are transactional."""
import datetime as dt
import json
import sqlite3
import uuid
import ink
from contextlib import contextmanager
from pathlib import Path

from sources import message, parse, tail


def uid():
    return uuid.uuid4().hex


def now():
    return dt.datetime.now().astimezone().isoformat(timespec="milliseconds")


def need(value, limit=120):
    if not isinstance(value, str) or not value.strip() or len(value) > limit:
        raise ValueError(f"请填写 1 到 {limit} 个字符")
    return value.strip()


def find(items, key):
    return next((item for item in items if item["id"] == key), None)


class Conflict(ValueError):
    pass


def new(title):
    return dict(id=uid(), title=need(title), version=0, messages=[], notes=[], draft="",
                updated=now(), following=False, error="")


def add(doc, rows):
    for row in rows:
        row["id"] = uid()
        row["time"] = row["time"] or now()
        doc["messages"].append(row)


def change(doc, data):
    op = data["op"]
    rows = doc["messages"]
    if op == "append":
        row = message(data["role"], data["text"], topic=data.get("topic"), author=data.get("author"))
        if not row:
            raise ValueError("请填写发言")
        add(doc, [row])
    elif op == "import":
        incoming = parse(data["raw"])
        # Match a complete exported prefix, even after a title/topic edit.
        def keys(items):
            return [(r["role"], r["text"], r["author"]) for r in items]
        before, after = keys(rows), keys(incoming)
        if before[:len(after)] == after:
            raise ValueError("这些消息已经在本对话里")
        if after[:len(before)] == before:
            incoming = incoming[len(before):]
        elif before and after and before[0] == after[0]:
            raise ValueError("历史内容已分叉，请新建对话或只追加新发言")
        elif before[-len(after):] == after:
            raise ValueError("这些消息已经在本对话里")
        add(doc, incoming)
    elif op == "label":
        row = find(rows, data["mid"])
        if not row:
            raise ValueError("找不到原文")
        row.update(title=need(data["title"]), topic=data["topic"].strip()[:60])
    elif op == "rename":
        doc["title"] = need(data["title"])
    elif op == "draft":
        if not isinstance(data["text"], str):
            raise ValueError("书稿须为文字")
        doc["draft"] = data["text"]
    elif op == "note":
        old = find(doc["notes"], data.get("nid"))
        if data.get("nid") and not old:
            raise ValueError("找不到批注")
        if not old:
            row = find(rows, data["mid"])
            a, b = data["start"], data["end"]
            if not row or not isinstance(a, int) or not isinstance(b, int) or a < 0 or b <= a:
                raise ValueError("请重新选取原文")
            encoded = row["text"].encode("utf-16-le")
            if b * 2 > len(encoded) or encoded[2*a:2*b].decode("utf-16-le") != data["quote"]:
                raise ValueError("选区与原文不符")
            old = dict(id=uid(), mid=row["id"], start=a, end=b, quote=data["quote"],
                       replies=[], created=now())
            doc["notes"].append(old)
        if data["kind"] not in ("重点", "认同", "存疑", "想法") or not isinstance(data["text"], str):
            raise ValueError("批注格式错误")
        old.update(kind=data["kind"], text=data["text"], carry=bool(data.get("carry")),
                   circle=bool(data.get("circle")), updated=now())
    elif op == "remove":
        note = find(doc["notes"], data["nid"])
        if not note:
            raise ValueError("找不到批注")
        doc["notes"].remove(note)
    elif op == "reply":
        note = find(doc["notes"], data["nid"])
        if not note:
            raise ValueError("找不到批注")
        note["replies"].append(dict(id=uid(), author=need(data["author"], 40),
                                    text=need(data["text"], 200000), time=now()))
    else:
        raise ValueError("未知操作")


class Store:
    def __init__(self, folder):
        folder = Path(folder)
        folder.mkdir(parents=True, exist_ok=True)
        self.path = folder / "folio.sqlite3"
        with self.db() as db:
            ink.initialise(db)
            db.execute("""CREATE TABLE IF NOT EXISTS books(
                id TEXT PRIMARY KEY, updated TEXT, content TEXT, source TEXT UNIQUE,
                position INTEGER DEFAULT 0, identity TEXT DEFAULT '')""")

    @contextmanager
    def db(self, write=False):
        db = sqlite3.connect(self.path, timeout=10)
        db.row_factory = sqlite3.Row
        try:
            with db:
                if write:
                    db.execute("BEGIN IMMEDIATE")
                yield db
        finally:
            db.close()

    def put(self, db, doc):
        doc["version"] += 1
        doc["updated"] = now()
        db.execute("""INSERT INTO books(id,updated,content) VALUES(?,?,?)
            ON CONFLICT(id) DO UPDATE SET content=excluded.content,updated=excluded.updated""",
                   (doc["id"], doc["updated"], json.dumps(doc, ensure_ascii=False)))
        return doc

    def list(self):
        with self.db() as db:
            return [dict(row) for row in db.execute("""SELECT id, updated,
                json_extract(content,'$.title') title, json_extract(content,'$.version') version,
                json_array_length(content,'$.messages') amount, source IS NOT NULL following
                FROM books ORDER BY updated DESC, rowid DESC""")]

    def get(self, key, db=None):
        if db is None:
            with self.db() as conn:
                return self.get(key, conn)
        row = db.execute("SELECT content FROM books WHERE id=?", (key,)).fetchone()
        if not row:
            raise ValueError("没有此对话")
        return json.loads(row[0])

    def apply(self, data):
        with self.db(True) as db:
            if data["op"] == "create":
                doc = new(data["title"])
                if data.get("raw", "").strip():
                    add(doc, parse(data["raw"]))
            else:
                doc = self.get(data["id"], db)
                if doc["version"] != data["version"]:
                    raise Conflict("对话已更新，输入仍在。请复制未保存文字后刷新再试。")
                if data["op"] == "detach":
                    db.execute("UPDATE books SET source=NULL WHERE id=?", (doc["id"],))
                    doc.update(following=False, error="")
                else:
                    change(doc, data)
            return self.put(db, doc)

    def attach(self, path, title):
        path = path.expanduser().resolve(strict=True)
        if not path.is_file() or path.suffix.lower() != ".jsonl":
            raise ValueError("请选择 JSONL 会话文件")
        rows, pos, identity = tail(path, 0, "")
        with self.db(True) as db:
            existing = db.execute("SELECT id FROM books WHERE source=?", (str(path),)).fetchone()
            if existing:
                return existing[0]
            doc = new(title)
            doc.update(following=True)
            add(doc, rows)
            self.put(db, doc)
            db.execute("UPDATE books SET source=?,position=?,identity=? WHERE id=?",
                       (str(path), pos, identity, doc["id"]))
            return doc["id"]

    def refresh(self):
        with self.db() as db:
            active = db.execute("SELECT id,source,position,identity FROM books WHERE source IS NOT NULL").fetchall()
        for rec in active:
            pos, error, rows = rec["position"], "", []
            try:
                rows, pos, _ = tail(Path(rec["source"]), pos, rec["identity"])
            except OSError:
                error = "源文件暂不可用，已保留历史记录"
            except ValueError as exc:
                error = str(exc)
            with self.db(True) as db:
                doc = self.get(rec["id"], db)
                if not doc["following"] or (pos == rec["position"] and not rows and error == doc["error"]):
                    continue
                changed = db.execute("UPDATE books SET position=? WHERE id=? AND position=? AND source=?",
                                     (pos, doc["id"], rec["position"], rec["source"]))
                if changed.rowcount and (rows or error != doc["error"]):
                    add(doc, rows)
                    doc["error"] = error
                    self.put(db, doc)
