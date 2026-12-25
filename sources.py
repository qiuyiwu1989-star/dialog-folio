"""Adapters for explicit local imports. Never interpret HTML, tools or hidden reasoning."""
import datetime as dt
import json
import re
import os


def date(value):
    if not value:
        return ""
    try:
        parsed = dt.datetime.fromisoformat(str(value).replace("Z", "+00:00"))
        return parsed.astimezone().isoformat(timespec="milliseconds")
    except (ValueError, OverflowError):
        raise ValueError("日期请用 ISO 格式，如 2026-01-01 10:00")


def message(role, body, when="", topic="", title="", author=""):
    if role not in ("user", "assistant", "peer"):
        return
    if isinstance(body, list):
        body = "\n".join(part["text"] for part in body if isinstance(part, dict)
                         and part.get("type") in ("text", "input_text", "output_text")
                         and isinstance(part.get("text"), str))
    if not isinstance(body, str) or not body.strip():
        return
    body = body.replace("\r\n", "\n").replace("\r", "\n")
    return dict(role=role, text=body, time=date(when), topic=str(topic or "").strip()[:60],
                title=str(title or "").strip()[:120], author=str(author or "").strip()[:40])


def event(item):
    if not isinstance(item, dict):
        return
    when = item.get("timestamp") or item.get("time")
    kind = item.get("type")
    if kind == "response_item":
        part = item.get("payload", {})
        if not isinstance(part, dict) or part.get("type") != "message":
            return
        role = part.get("role")
        if role == "assistant" and part.get("phase") != "final_answer":
            return
        row = message(role, part.get("content"), when)
        if not row:
            return
        text = row["text"].strip()
        if text.startswith(("# AGENTS.md instructions", "<environment_context>", "<turn_aborted>",
                            "<permissions instructions>", "<app-context>", "<INSTRUCTIONS>",
                            "<collaboration_mode>", "<image ")):
            return
        if text.startswith("# Files mentioned") and "## My request:" in text:
            text = text.split("## My request:", 1)[1].strip()
        if text.startswith("<send_user_message_question_reply>"):
            answers = json.loads(text.split(">", 1)[1].split("</", 1)[0])
            text = "\n".join("> " + a["question"] + "\n\n" + a["answer"] for a in answers)
        text = re.sub(r'<image name=\[Image #\d+\] path="[^"]+">\s*</image>', "", text)
        text = re.sub(r"<oai-mem-citation>.*?</oai-mem-citation>", "", text, flags=re.S).strip()
        return message(role, text, when)
    if kind in ("user", "assistant") and isinstance(item.get("message"), dict):
        if item.get("isMeta"):
            return
        return message(kind, item["message"].get("content"), when)
    if "role" in item:
        return message(item["role"], item.get("text", item.get("raw", item.get("content"))),
                       when, item.get("topic"), item.get("title"), item.get("author"))


def parse(raw):
    raw = raw.lstrip("\ufeff").strip()
    if not raw:
        raise ValueError("请先写下第一句话或导入对话")
    if raw.startswith(("[", "{")):
        try:
            obj = json.loads(raw)
        except json.JSONDecodeError:
            try:
                obj = [json.loads(line) for line in raw.splitlines() if line.strip()]
            except json.JSONDecodeError:
                raise ValueError("无法识别 JSON 或 JSONL，请检查格式")
        if isinstance(obj, dict):
            obj = obj.get("messages", obj.get("rows", [obj]))
        if not isinstance(obj, list):
            raise ValueError("请提供消息列表")
        records = [event(i) for i in obj]
    else:
        parts = re.split(r"^(我|用户|User|AI|助手|Assistant|Codex|Claude|同伴)[：:][ \t]*",
                         raw, flags=re.M | re.I)
        records = [message("user", parts[0].strip())]
        for label, body in zip(parts[1::2], parts[2::2]):
            role = ("user" if label.lower() in ("我", "用户", "user")
                    else "peer" if label == "同伴" else "assistant")
            records.append(message(role, body.strip(), author=label))
    rows = [r for r in records if r]
    if not rows:
        raise ValueError("没有可读对话，请导入文字或包含 role 和 content 的消息")
    return rows


def tail(path, pos, fingerprint):
    """Read complete JSONL records only. Stop if the watched source is rotated."""
    with path.open("rb") as stream:
        info = os.fstat(stream.fileno())
        identity = f"{info.st_dev}:{info.st_ino}"
        if fingerprint and (identity != fingerprint or info.st_size < pos):
            raise ValueError("源文件已替换或缩短，请重新接入新对话")
        stream.seek(pos)
        rows = []
        for line in stream:
            if not line.endswith(b"\n"):
                break
            pos += len(line)
            if not line.strip():
                continue
            try:
                row = event(json.loads(line))
            except (ValueError, TypeError, AttributeError, KeyError, RecursionError):
                raise ValueError("源文件存在格式异常，已暂停接入")
            if row:
                rows.append(row)
    return rows, pos, identity
