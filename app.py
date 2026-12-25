"""Dialog Folio local desktop service. No cloud credentials required."""
import argparse
import json
import os
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

from store import Conflict, Store
import ink

ROOT = Path(__file__).resolve().parent
ASSETS = {"/ink.js": ("web/ink.js", "text/javascript"),
          "/desk.js": ("web/desk.js", "text/javascript"),
          "/desk.css": ("web/desk.css", "text/css"),
          "/": ("web/index.html", "text/html"), "/ui.js": ("web/ui.js", "text/javascript"),
          "/style.css": ("web/style.css", "text/css"), "/demo": ("examples/demo.json", "application/json")}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def send(self, data, status=200, fmt="application/json"):
        if not isinstance(data, bytes):
            data = json.dumps(data, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", fmt + "; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Content-Security-Policy", "default-src 'self'; frame-ancestors 'none'; "
                         "object-src 'none'; base-uri 'none'; form-action 'self'")
        self.end_headers()
        self.wfile.write(data)

    def request_ok(self):
        host = f"127.0.0.1:{self.server.server_port}"
        return (self.headers.get("Host") == host and
                self.headers.get("Origin", "http://" + host) == "http://" + host and
                self.headers.get("Sec-Fetch-Site") not in ("cross-site", "same-site")
                and self.headers.get("X-Folio") == "1")

    def do_GET(self):
        path = urlsplit(self.path).path
        if path == "/health":
            return self.send(b"dialog-folio-v1", fmt="text/plain")
        if path in ASSETS:
            name, fmt = ASSETS[path]
            return self.send((ROOT / name).read_bytes(), fmt=fmt)
        if not self.request_ok():
            return self.send({"error": "只接受本地页面访问"}, 403)
        if path.startswith("/ink/") and len(path.split("/")) == 4:
            return self.send(ink.paths(self.server.store, *path.split("/")[2:]))
        if path == "/books":
            return self.send(self.server.store.list())
        if path.startswith("/books/"):
            try:
                return self.send(self.server.store.get(path[7:]))
            except ValueError as exc:
                return self.send({"error": str(exc)}, 404)
        self.send({}, 404)

    def do_POST(self):
        if not self.request_ok() or self.path not in ("/change", "/ink") or self.headers.get_content_type() != "application/json":
            return self.send({"error": "请求来源或格式不正确"}, 403)
        try:
            size = int(self.headers.get("Content-Length", 0))
            if not 0 < size <= 24 * 1024 * 1024:
                return self.send({"error": "单次导入请勿超过 24 MB，大型 JSONL 请用持续接入"}, 413)
            data = json.loads(self.rfile.read(size))
            if self.path == "/ink":
                return self.send(ink.update(self.server.store, data))
            self.send(self.server.store.apply(data))
        except Conflict as exc:
            self.send({"error": str(exc)}, 409)
        except (KeyError, TypeError, AttributeError, UnicodeError, RecursionError):
            self.send({"error": "请核对输入内容"}, 400)
        except ValueError as exc:
            self.send({"error": str(exc)}, 400)


def serve(store, port):
    server = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    server.store = store
    def sync():
        while True:
            store.refresh()
            threading.Event().wait(5)
    threading.Thread(target=sync, daemon=True).start()
    print(f"共读已启动 http://127.0.0.1:{server.server_port}/", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    os.umask(0o077)
    cli = argparse.ArgumentParser(description="共读 · Dialog Folio")
    cli.add_argument("--data", type=Path, default=ROOT.parent / "dialog-folio-data")
    cli.add_argument("--port", type=int, default=19427)
    sub = cli.add_subparsers(dest="action")
    watch = sub.add_parser("attach", help="接入指定的 JSONL 对话，后续启动自动跟进")
    watch.add_argument("file", type=Path)
    watch.add_argument("--title", required=True)
    args = cli.parse_args()
    db = Store(args.data)
    if args.action == "attach":
        try:
            key = db.attach(args.file, args.title)
            print(f"http://127.0.0.1:{args.port}/#{key}")
        except (ValueError, OSError) as exc:
            cli.error(str(exc))
    else:
        serve(db, args.port)
