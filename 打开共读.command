#!/bin/zsh
set -eu
cd "${0:A:h}"
umask 077
url="http://127.0.0.1:19427"
is_folio_running() {
  [[ "$(/usr/bin/curl -fs --max-time 2 "$url/health" || true)" == dialog-folio-v1 ]]
}
if ! is_folio_running; then
  /usr/bin/python3 -B - <<'PY'
import subprocess, sys
from pathlib import Path
folder = Path.cwd().parent / "dialog-folio-data"
folder.mkdir(exist_ok=True)
with (folder / "service.log").open("a") as out:
    proc = subprocess.Popen([sys.executable, "-B", str(Path("app.py").resolve())],
                            stdout=out, stderr=out, stdin=subprocess.DEVNULL,
                            start_new_session=True, close_fds=True)
    (folder / "service.pid").write_text(str(proc.pid))
PY
  for i in {1..40}; do is_folio_running && break; sleep .2; done
fi
if ! is_folio_running; then
  echo "启动失败，请检查相邻的 dialog-folio-data/service.log"
  exit 1
fi
echo "共读已启动　$url/"
if [[ "${1:-}" != "--no-open" ]]; then /usr/bin/open "$url/"; fi
