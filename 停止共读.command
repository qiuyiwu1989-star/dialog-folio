#!/bin/zsh
set -eu
cd "${0:A:h}"
pidfile=../dialog-folio-data/service.pid
if [[ -s "$pidfile" ]]; then
  pid=$(cat "$pidfile")
  if [[ "$pid" == <-> ]] && [[ "$(/bin/ps -p "$pid" -o command= || true)" == *"$PWD/app.py" ]]; then
    kill -TERM "$pid"
    echo "共读已停止，历史记录已保留。"
  else
    echo "没有找到该项目启动的进程。"
  fi
fi
