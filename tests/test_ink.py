from pathlib import Path
import tempfile
import unittest
import uuid

import ink
from store import Store


class InkTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.folder = Path(temp.name)
        self.store = Store(self.folder)
        self.doc = self.store.apply({"op": "create", "title": "试读", "raw": "我：出门\nAI：去哪里？\n我：去看海"})
        self.book = self.doc["id"]
        self.page, self.reply, self.other = [m["id"] for m in self.doc["messages"]]
        self.stroke = dict(type="circle", x=2, y=11, w=630, color="leaf", width=2,
                           points=[0, 0, 36, 22], mid=self.reply, offset=1, bounds=[0, 3])
        self.request = dict(book=self.book, page=self.page, id=uuid.uuid4().hex, path=self.stroke, op="draw")

    def test_isolated_persistent_and_idempotent(self):
        ink.update(self.store, self.request)
        ink.update(self.store, self.request)
        reopened = Store(self.folder)
        self.assertEqual(ink.paths(reopened, self.book, self.page), [dict(self.stroke, id=self.request["id"])])
        self.assertEqual(ink.paths(reopened, self.book, self.other), [])
        self.assertEqual(reopened.get(self.book), self.doc)
        ink.update(self.store, dict(self.request, page=self.other, op="erase"))
        self.assertEqual(len(ink.paths(self.store, self.book, self.page)), 1)
        ink.update(self.store, dict(self.request, op="erase"))
        self.assertEqual(ink.paths(self.store, self.book, self.page), [])

    def test_invalid_anchor_and_path(self):
        for bad in (dict(mid=self.other), dict(offset=900), dict(color="bad"), dict(bounds=[2, 30]),
                    dict(points=[1, 2, 3]), dict(points=[0, 0, float("nan"), 3])):
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                ink.update(self.store, dict(self.request, path={**self.stroke, **bad}))
        self.assertFalse(ink.paths(self.store, self.book, self.page))

    def test_freehand_in_margin(self):
        self.stroke.update(type="pen", mid="", offset=0, points=[0, 0, 0.5, 12, 23, 9])
        del self.stroke["bounds"]
        ink.update(self.store, self.request)
        self.assertEqual(ink.paths(self.store, self.book, self.page)[0]["points"], self.stroke["points"])
