import json
from pathlib import Path
from tempfile import TemporaryDirectory
import threading
import unittest
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from app import Handler, ThreadingHTTPServer
from sources import parse
from store import Store, Conflict


class Folio(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.folder = Path(temp.name)
        self.store = Store(self.folder)
        self.doc = self.store.apply(dict(op="create", title="散步", raw="我：🌳街道\nAI：树荫"))

    def write(self, op, **kw):
        self.doc = self.store.apply(dict(op=op, id=self.doc["id"], version=self.doc["version"], **kw))
        return self.doc

    def test_quote_and_isolation(self):
        mid = self.doc["messages"][0]["id"]
        self.write("note", mid=mid, start=2, end=4, quote="街道", text="观察", kind="重点", carry=True)
        nid = self.doc["notes"][0]["id"]
        self.write("label", mid=mid, title="路", topic="出行")
        self.write("reply", nid=nid, author="同伴", text="出门")
        self.write("draft", text="草稿")
        other = self.store.apply(dict(op="create", title="另一本"))
        self.assertFalse(other["notes"])
        self.assertEqual(other["draft"], "")
        self.assertEqual(Store(self.folder).get(self.doc["id"])["notes"][0]["replies"][0]["text"], "出门")
        with self.assertRaises(ValueError):
            self.write("note", mid=mid, start=2, end=4, quote="错字", text="观察", kind="重点")
        self.write("remove", nid=nid)
        self.assertEqual(self.doc["draft"], "草稿")
        self.assertEqual(len(self.doc["messages"]), 2)

    def test_conflict(self):
        old = self.doc["version"]
        self.write("append", role="peer", text="继续")
        with self.assertRaises(Conflict):
            self.store.apply(dict(op="draft", id=self.doc["id"], version=old, text="旧版"))
        self.assertEqual(self.store.get(self.doc["id"])["draft"], "")

    def test_repeat_import(self):
        self.write("import", raw="我：🌳街道\nAI：树荫\n我：广场")
        self.assertEqual(len(self.doc["messages"]), 3)
        for raw in ["我：广场", "我：🌳街道\nAI：树荫\n我：广场", "我：🌳街道\nAI：分叉"]:
            with self.assertRaises(ValueError):
                self.write("import", raw=raw)

    def test_sources(self):
        def packet(role, text, phase="final_answer"):
            return {"type":"response_item","payload":{"type":"message","phase":phase,
                    "role":role,"content":[{"type":"output_text","text":text}]}}
        entries = [packet("developer", "隐藏"), packet("user", "# AGENTS.md instructions"),
                   packet("assistant", "过程", "commentary"), packet("user", "问题"),
                   packet("assistant", "答复"), {"type":"assistant","message":{"content":[
                       {"type":"thinking","text":"忽略"},{"type":"text","text":"第二条"}]}}]
        self.assertEqual([r["text"] for r in parse(json.dumps(entries))], ["问题","答复","第二条"])

    def test_tail(self):
        path = self.folder / "session.jsonl"
        path.write_text('{"role":"user","text":"第一问"}\n{"role":"assistant"')
        key = self.store.attach(path, "跟进")
        self.assertEqual(self.store.attach(path, "重复"), key)
        self.assertEqual(len(self.store.get(key)["messages"]), 1)
        with path.open("a") as out:
            out.write(',"text":"后来"}\n')
        self.store.refresh()
        self.store.refresh()
        self.assertEqual(len(self.store.get(key)["messages"]), 2)
        path.write_text("")
        self.store.refresh()
        self.doc = self.store.get(key)
        self.assertTrue(self.doc["error"])
        self.assertEqual(len(self.doc["messages"]), 2)
        self.write("detach")
        self.assertFalse(self.doc["following"])

    def test_http_boundary(self):
        server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        server.store = self.store
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        url = f"http://127.0.0.1:{server.server_port}"
        for headers in ({}, {"X-Folio":"1","Origin":"https://example.com"},
                        {"X-Folio":"1","Host":"bad.example"}):
            with self.assertRaises(HTTPError) as exc:
                urlopen(Request(url+"/books", headers=headers))
            self.assertEqual(exc.exception.code, 403)
        with urlopen(Request(url+"/books", headers={"X-Folio":"1"})) as result:
            self.assertEqual(json.load(result)[0]["title"], "散步")
