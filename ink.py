"""Freehand paths have their own write path so a stroke cannot replace a draft."""
import json
import math
import re


def valid_id(value):
    return isinstance(value, str) and re.fullmatch("[a-f0-9]{32}", value)


def initialise(db):
    db.execute("""CREATE TABLE IF NOT EXISTS ink (
        book TEXT NOT NULL, page TEXT NOT NULL, id TEXT NOT NULL, path TEXT NOT NULL,
        PRIMARY KEY(book,page,id))""")


def paths(store, book, page):
    with store.db() as db:
        return [json.loads(row[0]) for row in db.execute(
            "SELECT path FROM ink WHERE book=? AND page=? ORDER BY rowid", (book, page))]


def number(value):
    return type(value) in (int, float) and abs(value) < 1e7 and math.isfinite(value)


def update(store, data):
    book, page, key = data["book"], data["page"], data["id"]
    if not all(valid_id(v) for v in (book, page, key)):
        raise ValueError("无效的笔迹标识")
    with store.db(True) as db:
        if data["op"] == "erase":
            db.execute("DELETE FROM ink WHERE book=? AND page=? AND id=?", (book, page, key))
            return {"id": key}
        doc = store.get(book, db)
        first = next((i for i, r in enumerate(doc["messages"]) if r["id"] == page), None)
        if first is None or first and doc["messages"][first]["role"] != "user":
            raise ValueError("无法定位到原讨论")
        path = data["path"]
        if data["op"] != "draw" or path.get("type") not in ("pen", "circle"):
            raise ValueError("无效的画笔")
        if path["color"] not in ("rust", "leaf", "blue", "ink") or path["width"] not in (2, 4, 7):
            raise ValueError("无效的颜色或笔宽")
        coords = path["points"]
        if not isinstance(coords, list) or not 2 <= len(coords) <= 24000 or len(coords) % 2 or not all(map(number, coords)):
            raise ValueError("笔迹坐标无效或过长")
        if path["type"] == "circle" and len(coords) != 4:
            raise ValueError("无效的圈选")
        if not all(number(path[k]) for k in ("x", "y", "w")) or path["w"] <= 0:
            raise ValueError("无效的定位")
        mid, offset = path["mid"], path["offset"]
        length = 0
        if mid:
            for j, row in enumerate(doc["messages"][first:]):
                if j and row["role"] == "user":
                    break
                if row["id"] == mid:
                    length = len(row["text"].encode("utf-16-le")) // 2
                    break
            if type(offset) is not int or not 0 <= offset < length:
                raise ValueError("无效的原文位置")
        elif mid != "" or offset != 0:
            raise ValueError("无效的空白定位")
        clean = {k: path[k] for k in ("type","color","width","points","x","y","w","mid","offset")}
        if path.get("bounds"):
            a, b = path["bounds"]
            if path["type"] != "circle" or type(a) is not int or type(b) is not int or not 0 <= a < b <= length:
                raise ValueError("无效的圈选范围")
            clean["bounds"] = [a, b]
        clean["id"] = key
        db.execute("INSERT OR IGNORE INTO ink VALUES(?,?,?,?)",
                   (book, page, key, json.dumps(clean, separators=(",", ":"))))
    return {"id": key}
