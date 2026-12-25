#!/bin/zsh
set -eu
cd "${0:A:h}"
umask 077
source_file=$(/usr/bin/osascript <<'APPLESCRIPT'
set homePath to POSIX path of (path to home folder)
set folderPath to homePath
set selectedSource to button returned of (display dialog "选择要持续接入的那一个会话文件。共读只在本机保存文字，可在「更多」中停止接入。" buttons {"其他位置", "Claude Code", "Codex"} default button "Codex")
if selectedSource is "Codex" then set folderPath to homePath & ".codex/sessions/"
if selectedSource is "Claude Code" then set folderPath to homePath & ".claude/projects/"
try
  set startFolder to (POSIX file folderPath) as alias
on error
  set startFolder to path to home folder
end try
return POSIX path of (choose file with prompt "选择 .jsonl 会话文件" default location startFolder)
APPLESCRIPT
)
name=$(/usr/bin/osascript -e 'text returned of (display dialog "给这段对话取个名字" default answer "新对话")')
target=$(/usr/bin/python3 -B app.py attach "$source_file" --title "$name")
./打开共读.command --no-open
/usr/bin/open "$target"
